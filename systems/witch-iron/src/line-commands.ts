import {
  LINEAGE_IDS, PROJECT_IDS, WITCH_IRON_API_VERSION,
  type CampaignStateV1, type CommandResult, type LineCommandReceiptV1, type LineEventV1,
  type LineProjectStateV1, type LineStateV1, type LineageId, type ProjectId, type WitchIronCommand,
} from "@witch-iron/contracts";
import { assertHeirs, assertProjectState, elderContactQuality, getLineage, getProject, recordProjectContribution } from "@witch-iron/rules";
import { confirmedLineageIds, emptyLineState, normalizeLineState } from "./line-state.ts";

export type LineCommand = Extract<WitchIronCommand, { type: `line.${string}` }>;
export interface LineCommandEnvironment {
  user(): { id: string; isGM: boolean };
  activeGmId(): string | undefined;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  createActor(data: Record<string, unknown>): Promise<FoundryActorDocument>;
  listActors(): Iterable<FoundryActorDocument>;
  hasUser(userId: string): boolean;
  campaign(): CampaignStateV1;
  createId(): string;
  now(): number;
  emit(event: LineEventV1): void;
}

export async function executeLineCommand(command: LineCommand, env: LineCommandEnvironment): Promise<CommandResult> {
  try {
    const user = env.user();
    if (command.type === "line.create") return await createLine(command, env);
    const actor = await env.resolveActor(command.lineActorUuid);
    if (!actor || actor.type !== "line") throw new Error("LINE_NOT_FOUND");
    const current = normalizeLineState(actor.system.state, actor.uuid);
    const owner = actor.testUserPermission?.(user.id, "OWNER") === true || current.ownerUserIds.includes(user.id);
    const ownerAuthorized = [
      "line.lineage.proposeUnlock", "line.setup.addAllocation", "line.project.recordContribution",
      "line.member.add", "line.member.transition", "line.member.setTitle", "line.relationship.add",
      "line.elder.recordAnnualUse",
    ].includes(command.type);
    if (ownerAuthorized ? !(owner || user.isGM) : !user.isGM || env.activeGmId() !== user.id) throw new Error(ownerAuthorized ? "LINE_OWNERSHIP_REQUIRED" : "ACTIVE_GM_REQUIRED");
    if (command.type === "line.setup.addAllocation" && !user.isGM && command.userId !== user.id) throw new Error("OWNERS_MAY_ALLOCATE_ONLY_FOR_THEMSELVES");
    if (command.type === "line.setup.addAllocation" && !env.hasUser(command.userId)) throw new Error("ALLOCATION_USER_NOT_FOUND");
    const hash = hashCommand(command);
    const previous = current.receipts.find((receipt) => receipt.commandId === command.commandId);
    if (previous) {
      if (previous.commandHash !== hash) throw new Error("COMMAND_ID_CONFLICT");
      if (previous.status === "completed") return { ok: true, commandType: command.type, data: structuredClone(previous.result), events: [] };
      throw new Error("LINE_COMMAND_REQUIRES_RECOVERY");
    }
    if (current.revision !== command.expectedRevision) throw new Error("STALE_REVISION");
    const next = structuredClone(current);
    const now = env.now();
    const eventType = mutate(command, next, user.id, env.activeGmId() ?? user.id, now, env.createId, env.campaign());
    const revisionAfter = current.revision + 1;
    next.revision = revisionAfter;
    const event: LineEventV1 = freeze({
      eventId: env.createId(), schemaVersion: 1, type: eventType, lineId: current.lineId,
      revisionBefore: current.revision, revisionAfter, commandId: command.commandId, userId: user.id, timestamp: now,
      payload: eventPayload(command, current, next),
      ...("sourceUuid" in command && command.sourceUuid ? { sourceUuid: command.sourceUuid } : {}),
      ...("note" in command && command.note ? { publicNote: command.note.trim() } : {}),
      ...("reason" in command && command.reason ? { gmAuditNote: command.reason.trim() } : {}),
    });
    const result = { lineActorUuid: actor.uuid, lineId: next.lineId, revision: revisionAfter, eventId: event.eventId };
    const receipt: LineCommandReceiptV1 = {
      commandId: command.commandId, commandHash: hash, commandType: command.type, previousRevision: current.revision,
      resultingRevision: revisionAfter, status: "completed", createdAt: now, completedAt: now, eventIds: [event.eventId], result,
    };
    next.events.push(event); next.receipts.push(receipt);
    await actor.update({ "system.state": structuredClone(next) });
    actor.system.state = structuredClone(next);
    env.emit(event);
    return { ok: true, commandType: command.type, data: result, events: [freeze({ id: event.eventId, type: event.type, timestamp: now, contractVersion: WITCH_IRON_API_VERSION, revision: revisionAfter, actingUserId: user.id, payload: event.payload })] };
  } catch (error) {
    return { ok: false, commandType: command.type, error: error instanceof Error ? error.message : String(error), events: [] };
  }
}

async function createLine(command: Extract<LineCommand, { type: "line.create" }>, env: LineCommandEnvironment): Promise<CommandResult> {
  const user = env.user();
  if (!user.isGM || env.activeGmId() !== user.id) throw new Error("ACTIVE_GM_REQUIRED");
  if (!command.name.trim()) throw new Error("LINE_NAME_REQUIRED");
  const hash = hashCommand(command);
  for (const existing of env.listActors()) {
    if (existing.type !== "line") continue;
    const state = normalizeLineState(existing.system.state, existing.uuid);
    const receipt = state.receipts.find((entry) => entry.commandId === command.commandId);
    if (!receipt) continue;
    if (receipt.commandHash !== hash) throw new Error("COMMAND_ID_CONFLICT");
    return { ok: true, commandType: command.type, data: { lineActorUuid: existing.uuid, lineId: state.lineId, revision: state.revision }, events: [] };
  }
  const owners = [...new Set(command.ownerUserIds.filter(Boolean))];
  if (!owners.length) throw new Error("LINE_OWNER_REQUIRED");
  if (owners.some((id) => !env.hasUser(id))) throw new Error("LINE_OWNER_USER_NOT_FOUND");
  const lineId = env.createId(); const now = env.now();
  const state = emptyLineState(lineId, owners);
  const eventId = env.createId();
  const createdEvent: LineEventV1 = freeze({ eventId, schemaVersion: 1, type: "line.created", lineId, revisionBefore: 0, revisionAfter: 0, commandId: command.commandId, userId: user.id, timestamp: now, payload: freeze({ ownerUserIds: [...owners] }) });
  state.events.push(createdEvent);
  state.receipts.push({ commandId: command.commandId, commandHash: hash, commandType: command.type, previousRevision: 0, resultingRevision: 0, status: "completed", createdAt: now, completedAt: now, eventIds: [eventId], result: { lineId } });
  const ownership = Object.fromEntries(owners.map((id) => [id, 3]));
  const actor = await env.createActor({
    name: command.name.trim(), type: "line", ownership,
    flags: { witchIron: { createdByLineCommand: command.commandId } },
    system: { state: structuredClone(state) },
  });
  env.emit(createdEvent);
  return { ok: true, commandType: command.type, data: { lineActorUuid: actor.uuid, lineId, revision: 0 }, events: [freeze({ id: eventId, type: "line.created", timestamp: now, contractVersion: WITCH_IRON_API_VERSION, revision: 0, actingUserId: user.id, payload: freeze({ lineActorUuid: actor.uuid, ownerUserIds: [...owners] }) })] };
}

function mutate(command: Exclude<LineCommand, { type: "line.create" }>, state: LineStateV1, userId: string, confirmingUserId: string, now: number, createId: () => string, campaign: CampaignStateV1): string {
  switch (command.type) {
    case "line.setup.addAllocation": {
      if (state.setup.status === "complete") throw new Error("LINE_SETUP_COMPLETE_REOPEN_REQUIRED");
      if (command.lineageIds[0] === command.lineageIds[1] || command.lineageIds.some((id) => getLineage(id)?.category !== "starting")) throw new Error("TWO_DISTINCT_STARTING_LINEAGES_REQUIRED");
      const allocationId = createId();
      state.setup.allocations.push({ allocationId, userId: command.userId, lineageIds: [...command.lineageIds], confirmedByUserId: confirmingUserId, timestamp: now, ...(command.note ? { note: command.note.trim() } : {}) });
      state.setup.status = "inProgress";
      for (const lineageId of command.lineageIds) confirmLineage(state, lineageId, "setup", confirmingUserId, now, createId, undefined, command.note);
      return "line.setupAllocationAdded";
    }
    case "line.setup.complete": if (!state.setup.allocations.length) throw new Error("SETUP_ALLOCATION_REQUIRED"); state.setup.status = "complete"; return "line.setupCompleted";
    case "line.setup.reopen": requireReason(command.reason); state.setup.status = "inProgress"; return "line.setupReopened";
    case "line.lineage.proposeUnlock": {
      requireLineage(command.lineageId);
      if (confirmedLineageIds(state).includes(command.lineageId)) throw new Error("LINEAGE_ALREADY_UNLOCKED");
      state.unlockedLineages.push({ unlockId: createId(), lineageId: command.lineageId, status: "proposed", sourceType: "achievement", proposedByUserId: userId, timestamp: now, ...(command.sourceUuid ? { sourceUuid: command.sourceUuid } : {}), ...(command.note ? { publicNote: command.note.trim() } : {}) });
      return "line.lineageUnlockProposed";
    }
    case "line.lineage.confirmUnlock": if (confirmedLineageIds(state).includes(command.lineageId)) throw new Error("LINEAGE_ALREADY_UNLOCKED"); confirmLineage(state, command.lineageId, "achievement", confirmingUserId, now, createId, command.sourceUuid, command.note, command.gmAuditNote, command.proposalId); return "line.lineageUnlockConfirmed";
    case "line.lineage.revokeUnlock": {
      requireReason(command.reason); requireLineage(command.lineageId);
      if (!confirmedLineageIds(state).includes(command.lineageId)) throw new Error("LINEAGE_NOT_UNLOCKED");
      if (!command.overrideInUse && state.members.some((member) => member.lineageIds.includes(command.lineageId))) throw new Error("LINEAGE_IN_USE_REQUIRES_OVERRIDE");
      state.unlockedLineages.push({ unlockId: createId(), lineageId: command.lineageId, status: "revoked", sourceType: "gmCorrection", revokedByUserId: confirmingUserId, timestamp: now, gmAuditNote: command.reason.trim() });
      return "line.lineageUnlockRevoked";
    }
    case "line.project.recordContribution": {
      if (!Number.isInteger(command.reportedSilverPaid) || command.reportedSilverPaid < 0) throw new Error("INVALID_REPORTED_SILVER");
      const project = requireProjectState(state, command.projectId); const next = recordProjectContribution(project);
      project.contributions.push({ contributionId: createId(), progressBefore: project.progress, progressAfter: next.progress, ratingBefore: project.rating, ratingAfter: next.rating, reportedSilverPaid: command.reportedSilverPaid, confirmingUserId, timestamp: now, ...(command.sourceUuid ? { sourceUuid: command.sourceUuid } : {}), ...(command.note ? { note: command.note.trim() } : {}) });
      project.rating = next.rating; project.progress = next.progress;
      return next.rating > project.contributions.at(-1)!.ratingBefore ? "line.projectRatingAdvanced" : "line.projectContributionRecorded";
    }
    case "line.project.correct": { requireReason(command.reason); const project = requireProjectState(state, command.projectId); assertProjectState(command); project.rating = command.rating; project.progress = command.progress; return "line.projectCorrected"; }
    case "line.heirs.correct": requireReason(command.reason); assertHeirs(command.heirs); state.heirs = command.heirs; return "line.heirsCorrected";
    case "line.legacy.correct": requireReason(command.reason); if (!Number.isInteger(command.legacy) || command.legacy < 0) throw new Error("INVALID_LEGACY"); state.legacy = command.legacy; return "line.legacyCorrected";
    case "line.legacy.spend": throw new Error("LEGACY_CONSUMER_NOT_IMPLEMENTED");
    case "line.member.add": {
      if (!command.displayName.trim()) throw new Error("MEMBER_NAME_REQUIRED");
      if (command.lifecycle === "active" && state.members.some((member) => member.lifecycle === "active")) throw new Error("SECOND_ACTIVE_MEMBER_NOT_SUPPORTED");
      const lineageIds = [...new Set(command.lineageIds ?? [])]; lineageIds.forEach(requireLineage);
      if (command.tier !== undefined && (!Number.isInteger(command.tier) || command.tier < 0 || command.tier > 10)) throw new Error("INVALID_MEMBER_TIER");
      state.members.push({ memberId: createId(), ...(command.actorUuid ? { actorUuid: command.actorUuid } : {}), displayName: command.displayName.trim(), lifecycle: command.lifecycle, lineageIds, ...(command.tier !== undefined ? { tier: command.tier } : {}), ...(command.sourceUuid ? { sourceUuid: command.sourceUuid } : {}), createdAt: now, updatedAt: now, createdByUserId: confirmingUserId, updatedByUserId: confirmingUserId });
      return "line.memberAdded";
    }
    case "line.member.transition": { requireReason(command.reason); const member = memberById(state, command.memberId); if (command.lifecycle === "active" && state.members.some((entry) => entry.memberId !== member.memberId && entry.lifecycle === "active")) throw new Error("SECOND_ACTIVE_MEMBER_NOT_SUPPORTED"); member.lifecycle = command.lifecycle; member.updatedAt = now; member.updatedByUserId = confirmingUserId; if (command.lifecycle !== "active") member.exitReason = command.reason.trim(); return "line.memberTransitioned"; }
    case "line.member.setTitle": { const member = memberById(state, command.memberId); if (!command.title.trim()) throw new Error("TITLE_REQUIRED"); member.bookOfBonesTitle = command.title.trim(); member.updatedAt = now; member.updatedByUserId = confirmingUserId; return "line.memberTitled"; }
    case "line.relationship.add": validateRelationship(state, command.fromMemberId, command.toMemberId); state.relationships.push({ relationshipId: createId(), fromMemberId: command.fromMemberId, toMemberId: command.toMemberId, kind: command.kind, ...(command.note ? { note: command.note.trim() } : {}), ...(command.sourceUuid ? { sourceUuid: command.sourceUuid } : {}), createdAt: now, createdByUserId: confirmingUserId }); return "line.relationshipAdded";
    case "line.relationship.correct": { requireReason(command.reason); const prior = state.relationships.find((entry) => entry.relationshipId === command.relationshipId); if (!prior) throw new Error("RELATIONSHIP_NOT_FOUND"); validateRelationship(state, command.fromMemberId, command.toMemberId); const id = createId(); prior.supersededById = id; state.relationships.push({ relationshipId: id, fromMemberId: command.fromMemberId, toMemberId: command.toMemberId, kind: command.kind, note: command.reason.trim(), createdAt: now, createdByUserId: confirmingUserId }); return "line.relationshipCorrected"; }
    case "line.elder.register": { const member = memberById(state, command.memberId); if (member.lifecycle !== "retired") throw new Error("ELDER_MEMBER_MUST_BE_RETIRED"); elderContactQuality(command.tier); if (state.elders.some((elder) => elder.memberId === member.memberId && elder.status === "living")) throw new Error("LIVING_ELDER_ALREADY_REGISTERED"); state.elders.push({ elderId: createId(), memberId: member.memberId, ...(member.actorUuid ? { actorUuid: member.actorUuid } : {}), displayName: member.displayName, tier: command.tier, status: "living", ...(command.startYear !== undefined ? { startYear: command.startYear } : {}), createdAt: now, createdByUserId: confirmingUserId }); return "line.elderRegistered"; }
    case "line.elder.transition": { requireReason(command.reason); const elder = elderById(state, command.elderId); elder.status = command.status; if (command.status === "living") { delete elder.endYear; delete elder.endReason; } else { elder.endReason = command.reason.trim(); if (command.endYear !== undefined) elder.endYear = command.endYear; } return "line.elderTransitioned"; }
    case "line.elder.recordAnnualUse": { if (campaign.year === null) throw new Error("CAMPAIGN_YEAR_UNCONFIGURED"); const elder = elderById(state, command.elderId); if (elder.status !== "living") throw new Error("ELDER_NOT_LIVING"); if (state.annualElderUses.some((use) => use.year === campaign.year)) throw new Error("ELDER_ENTITLEMENT_ALREADY_USED"); state.annualElderUses.push({ useId: createId(), year: campaign.year, elderId: elder.elderId, quality: elderContactQuality(elder.tier), confirmingUserId, timestamp: now, ...(command.purpose ? { purpose: command.purpose.trim() } : {}), ...(command.sourceUuid ? { sourceUuid: command.sourceUuid } : {}) }); return "line.elderAnnualUseRecorded"; }
  }
}

function confirmLineage(state: LineStateV1, lineageId: LineageId, sourceType: "setup" | "achievement", userId: string, now: number, createId: () => string, sourceUuid?: string, note?: string, gmAuditNote?: string, proposalId?: string): void {
  const lineage = requireLineage(lineageId);
  if (confirmedLineageIds(state).includes(lineageId)) return;
  if (proposalId && !state.unlockedLineages.some((entry) => entry.unlockId === proposalId && entry.status === "proposed" && entry.lineageId === lineageId)) throw new Error("UNLOCK_PROPOSAL_NOT_FOUND");
  state.unlockedLineages.push({ unlockId: createId(), lineageId, status: "confirmed", sourceType, confirmedByUserId: userId, timestamp: now, ...(sourceUuid ? { sourceUuid } : {}), ...(note ? { publicNote: note.trim() } : {}), ...(gmAuditNote ? { gmAuditNote: gmAuditNote.trim() } : {}), ...(proposalId ? { supersedesUnlockId: proposalId } : {}) });
  state.projects[lineage.projectId] ??= { projectId: lineage.projectId, rating: 0, progress: 0, contributions: [] };
}
function requireLineage(id: string) { const value = getLineage(id); if (!value || !(LINEAGE_IDS as readonly string[]).includes(id)) throw new Error("UNKNOWN_LINEAGE"); return value; }
function requireProjectState(state: LineStateV1, id: ProjectId): LineProjectStateV1 { if (!(PROJECT_IDS as readonly string[]).includes(id) || !getProject(id)) throw new Error("UNKNOWN_PROJECT"); const project = state.projects[id]; if (!project) throw new Error("PROJECT_NOT_UNLOCKED"); assertProjectState(project); return project; }
function memberById(state: LineStateV1, id: string) { const member = state.members.find((entry) => entry.memberId === id); if (!member) throw new Error("MEMBER_NOT_FOUND"); return member; }
function elderById(state: LineStateV1, id: string) { const elder = state.elders.find((entry) => entry.elderId === id); if (!elder) throw new Error("ELDER_NOT_FOUND"); return elder; }
function validateRelationship(state: LineStateV1, from: string, to: string) { if (from === to) throw new Error("RELATIONSHIP_SELF_REFERENCE"); memberById(state, from); memberById(state, to); }
function requireReason(reason: string) { if (!reason.trim()) throw new Error("AUDIT_REASON_REQUIRED"); }
function eventPayload(command: Exclude<LineCommand, { type: "line.create" }>, before: LineStateV1, after: LineStateV1): Readonly<Record<string, unknown>> {
  const payload: Record<string, unknown> = { before: summary(before), after: summary(after) };
  if ("lineageId" in command) {
    payload.lineageId = command.lineageId;
    payload.beforeStatus = latestLineageStatus(before, command.lineageId);
    payload.afterStatus = latestLineageStatus(after, command.lineageId);
  }
  if ("projectId" in command) {
    payload.projectId = command.projectId;
    payload.beforeProject = projectSummary(before.projects[command.projectId]);
    payload.afterProject = projectSummary(after.projects[command.projectId]);
    if (command.type === "line.project.recordContribution") payload.reportedSilverPaid = command.reportedSilverPaid;
  }
  if (command.type === "line.setup.addAllocation") {
    payload.userId = command.userId; payload.lineageIds = [...command.lineageIds];
    payload.allocationId = after.setup.allocations.at(-1)?.allocationId;
  }
  if (command.type === "line.heirs.correct") { payload.beforeValue = before.heirs; payload.afterValue = after.heirs; }
  if (command.type === "line.legacy.correct") { payload.beforeValue = before.legacy; payload.afterValue = after.legacy; }
  if (command.type.startsWith("line.member.")) {
    const memberId = "memberId" in command ? command.memberId : after.members.at(-1)?.memberId;
    payload.memberId = memberId; payload.beforeMember = memberPublic(before.members.find((entry) => entry.memberId === memberId)); payload.afterMember = memberPublic(after.members.find((entry) => entry.memberId === memberId));
  }
  if (command.type.startsWith("line.relationship.")) {
    const relationshipId = after.relationships.at(-1)?.relationshipId;
    payload.relationshipId = relationshipId; payload.relationship = relationshipPublic(after.relationships.find((entry) => entry.relationshipId === relationshipId));
    if (command.type === "line.relationship.correct") payload.supersedesRelationshipId = command.relationshipId;
  }
  if (command.type.startsWith("line.elder.")) {
    const elderId = "elderId" in command ? command.elderId : after.elders.at(-1)?.elderId;
    payload.elderId = elderId; payload.beforeElder = elderPublic(before.elders.find((entry) => entry.elderId === elderId)); payload.afterElder = elderPublic(after.elders.find((entry) => entry.elderId === elderId));
    if (command.type === "line.elder.recordAnnualUse") {
      const use = after.annualElderUses.at(-1);
      payload.annualUse = use ? { useId: use.useId, year: use.year, elderId: use.elderId, quality: use.quality } : null;
    }
  }
  return payload;
}
function summary(state: LineStateV1) { return { revision: state.revision, setupStatus: state.setup.status, heirs: state.heirs, legacy: state.legacy, unlockCount: confirmedLineageIds(state).length, memberCount: state.members.length, elderUseCount: state.annualElderUses.length }; }
function latestLineageStatus(state: LineStateV1, lineageId: LineageId) { return [...state.unlockedLineages].reverse().find((entry) => entry.lineageId === lineageId)?.status ?? "locked"; }
function projectSummary(project: LineProjectStateV1 | undefined) { return project ? { rating: project.rating, progress: project.progress, contributionCount: project.contributions.length } : null; }
function memberPublic(member: LineStateV1["members"][number] | undefined) { return member ? { memberId: member.memberId, displayName: member.displayName, lifecycle: member.lifecycle, bookOfBonesTitle: member.bookOfBonesTitle, lineageIds: [...member.lineageIds], tier: member.tier } : null; }
function relationshipPublic(relationship: LineStateV1["relationships"][number] | undefined) { return relationship ? { relationshipId: relationship.relationshipId, fromMemberId: relationship.fromMemberId, toMemberId: relationship.toMemberId, kind: relationship.kind } : null; }
function elderPublic(elder: LineStateV1["elders"][number] | undefined) { return elder ? { elderId: elder.elderId, memberId: elder.memberId, displayName: elder.displayName, tier: elder.tier, status: elder.status, startYear: elder.startYear, endYear: elder.endYear } : null; }
function stable(value: unknown): string { if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`; if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stable(nested)}`).join(",")}}`; return JSON.stringify(value); }
function hashCommand(value: unknown): string { const input = stable(value); let hash = 0x811c9dc5; for (let index = 0; index < input.length; index += 1) { hash ^= input.charCodeAt(index); hash = Math.imul(hash, 0x01000193); } return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`; }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
