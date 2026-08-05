import { WITCH_IRON_API_VERSION, type CampaignStateV1, type CommandResult, type TerrainChallengeWorkflowV1, type WitchIronEvent, type WorldCommand, type WorldCommandReceiptV1, type WorldDomainEventV1 } from "@witch-iron/contracts";
import { TERRAIN_REGISTRY } from "@witch-iron/rules";
import { normalizeCampaignState } from "./campaign-state.ts";
import { createWorldResolution, worldResolutionKind } from "./world-resolution.ts";
import type { WorldCheckProviderResult } from "./world-check-provider.ts";

type TerrainCommand = WorldCommand & { type: `terrain.${string}` };
type User = { id: string; isGM: boolean };
export interface TerrainCommandEnvironment {
  user(): User; activeGmId(): string | undefined; read(): unknown; write(state: CampaignStateV1): Promise<void>;
  resolveToken(uuid: string): Promise<{ uuid: string; name: string; actor?: FoundryActorDocument | null } | null>;
  createId(): string; now(): number; random(): number; emit(event: WitchIronEvent): void;
  validateProviderResolution?(resolutionId: string, actorUuid: string): Promise<boolean>;
  resolveProviderCheck?(resolutionId: string, actorUuid: string): Promise<Readonly<WorldCheckProviderResult> | undefined>;
}

export async function executeTerrainCommand(command: TerrainCommand, env: TerrainCommandEnvironment): Promise<CommandResult> {
  try {
    const raw = command as TerrainCommand & Record<string, unknown>; const user = env.user(); let campaign = normalizeCampaignState(env.read()); const hash = commandHash(command);
    if (!env.activeGmId()) throw new Error("NO_ACTIVE_GM");
    if (command.type === "terrain.challenge.start") {
      activeGm(user, env); if (raw.expectedRevision !== campaign.revision) throw new Error("STALE_REVISION");
      const replay = campaign.receipts.find((entry) => entry.commandId === command.commandId); if (replay) return replayResult(replay.commandHash, hash, command.type, replay.result);
      const terrain = TERRAIN_REGISTRY.find((entry) => entry.id === raw.terrainId); const challenge = terrain?.challenges.find((entry) => entry.id === raw.challengeId);
      if (!terrain || !challenge) throw new Error("UNKNOWN_TERRAIN_CHALLENGE");
      const tokenUuids = uniqueTextArray(raw.participantTokenUuids); if (!tokenUuids.length) throw new Error("TERRAIN_REQUIRES_PARTICIPANT");
      const ownerMap = record(raw.representedOwnerUserIds); const entries: TerrainChallengeWorkflowV1["checkEntries"] = [];
      for (const tokenUuid of tokenUuids) { const token = await env.resolveToken(tokenUuid); if (!token?.actor) throw new Error(`TERRAIN_TOKEN_NOT_FOUND:${tokenUuid}`); entries.push({ tokenUuid, actorUuid: token.actor.uuid, representedOwnerUserId: requiredText(ownerMap[tokenUuid], "Represented owner") }); }
      const groupMode = raw.groupMode === "oneForGroup" ? "oneForGroup" : raw.groupMode === "individual" ? "individual" : fail("UNKNOWN_TERRAIN_GROUP_MODE");
      if (groupMode === "oneForGroup") { const checker = requiredText(raw.checkerTokenUuid, "Group checker Token"); if (!tokenUuids.includes(checker)) throw new Error("GROUP_CHECKER_NOT_IN_PARTY"); entries.splice(0, entries.length, entries.find((entry) => entry.tokenUuid === checker)!); }
      const methods = textArray(raw.methods); const exposed = textArray(raw.exposedTargetUuids);
      if (challenge.requiresExactMethod && (!methods.length || !exposed.length)) throw new Error("TERRAIN_EXACT_METHOD_AND_TARGETS_REQUIRED");
      const workflow: TerrainChallengeWorkflowV1 = { schemaVersion: 1, workflowId: env.createId(), revision: 0, status: methods.length ? "awaitingCheck" : "awaitingMethods", terrainId: terrain.id, challengeId: challenge.id,
        sceneLabel: requiredText(raw.sceneLabel, "Scene/location label"), participantTokenUuids: tokenUuids, groupMode, methods, exposedTargetUuids: exposed, checkEntries: entries, outcomeEntries: [], encounterPrompts: [], resolutionIds: [], randomReceipts: [], events: [], receipts: [] };
      campaign = structuredClone(campaign); campaign.terrainWorkflows!.push(workflow); campaign.revision += 1; return await persist(campaign, workflow, command, hash, user, env, "terrain.challenge.started");
    }
    const workflowId = requiredText(raw.workflowId, "Terrain workflow ID"); const index = campaign.terrainWorkflows!.findIndex((entry) => entry.workflowId === workflowId); if (index < 0) throw new Error("TERRAIN_WORKFLOW_NOT_FOUND");
    const current = campaign.terrainWorkflows![index]!; const replay = current.receipts.find((entry) => entry.commandId === command.commandId); if (replay) return replayResult(replay.commandHash, hash, command.type, replay.result);
    if (raw.expectedRevision !== current.revision) throw new Error("STALE_REVISION"); authorize(command.type, raw, current, user, env);
    campaign = structuredClone(campaign); const workflow = campaign.terrainWorkflows![index]!; const challenge = TERRAIN_REGISTRY.flatMap((entry) => entry.challenges).find((entry) => entry.id === workflow.challengeId)!;
    if (command.type === "terrain.challenge.updateMethods") {
      requireStatus(workflow, "awaitingMethods", "awaitingCheck"); workflow.methods = textArray(raw.methods); workflow.exposedTargetUuids = textArray(raw.exposedTargetUuids);
      if (!workflow.methods.length || (challenge.requiresExactMethod && !workflow.exposedTargetUuids.length)) throw new Error("TERRAIN_EXACT_METHOD_AND_TARGETS_REQUIRED"); workflow.status = "awaitingCheck";
    } else if (command.type === "terrain.challenge.submitCheck") {
      requireStatus(workflow, "awaitingCheck"); const tokenUuid = requiredText(raw.tokenUuid, "Checker Token UUID"); const entry = workflow.checkEntries.find((value) => value.tokenUuid === tokenUuid); if (!entry || entry.resolutionId) throw new Error(entry ? "TERRAIN_CHECK_ALREADY_SUBMITTED" : "TERRAIN_CHECKER_NOT_ELIGIBLE");
      const resolutionId = requiredText(raw.resolutionId, "Check resolution ID"); const check = env.resolveProviderCheck ? await env.resolveProviderCheck(resolutionId, entry.actorUuid) : undefined; if (!check || check.actionId !== "general.ability") throw new Error("INVALID_TERRAIN_CHECK_RESOLUTION"); const netHits = check.hits - challenge.oppositionHits;
      entry.resolutionId = resolutionId; entry.netHits = netHits; entry.outcome = netHits >= 1 ? "victory" : netHits === 0 ? "victoryAtCost" : "failure"; workflow.resolutionIds.push(resolutionId);
      if (workflow.checkEntries.every((value) => value.outcome)) workflow.status = workflow.checkEntries.every((value) => value.outcome === "victory") ? "completed" : "awaitingOutcome";
    } else if (command.type === "terrain.challenge.chooseOutcome") {
      requireStatus(workflow, "awaitingOutcome"); const tokenUuid = requiredText(raw.tokenUuid, "Affected Token UUID"); const entry = workflow.checkEntries.find((value) => value.tokenUuid === tokenUuid && value.outcome !== "victory"); if (!entry || workflow.outcomeEntries.some((value) => value.tokenUuid === tokenUuid)) throw new Error("TERRAIN_OUTCOME_NOT_AVAILABLE");
      const choiceId = requiredText(raw.choiceId, "Canonical outcome choice"); if (challenge.unresolved && choiceId === "unresolved-source-option") throw new Error(`TERRAIN_RULE_INCOMPLETE:${challenge.unresolvedReason}`);
      const providerResolutionId = requiredText(raw.providerResolutionId, "Outcome provider resolution ID"); if (env.validateProviderResolution && !await env.validateProviderResolution(providerResolutionId, entry.actorUuid)) throw new Error("INVALID_TERRAIN_OUTCOME_RESOLUTION");
      workflow.outcomeEntries.push({ tokenUuid, choiceId, providerResolutionId }); if (workflow.checkEntries.filter((value) => value.outcome !== "victory").every((value) => workflow.outcomeEntries.some((choice) => choice.tokenUuid === value.tokenUuid))) workflow.status = "completed";
    } else if (command.type === "terrain.encounter.roll") {
      activeGm(user, env); if (!["awaitingOutcome", "completed"].includes(workflow.status)) throw new Error("TERRAIN_ENCOUNTER_NOT_AVAILABLE");
      const terrain = TERRAIN_REGISTRY.find((entry) => entry.id === workflow.terrainId)!; const roll = Math.floor(env.random() * 6) + 1; const rollReceiptId = env.createId(); const promptId = env.createId();
      workflow.randomReceipts.push({ rollId: rollReceiptId, formula: "1d6", results: [roll], total: roll, createdAt: env.now(), createdByUserId: user.id, purpose: `terrain.encounter.${workflow.workflowId}` }); workflow.encounterPrompts.push({ promptId, rollReceiptId, roll, canonicalLabel: terrain.encounters[roll - 1]! });
    } else if (command.type === "terrain.encounter.markResolved") {
      activeGm(user, env); const prompt = workflow.encounterPrompts.find((entry) => entry.promptId === raw.promptId); if (!prompt || prompt.resolvedByResolutionId) throw new Error(prompt ? "TERRAIN_ENCOUNTER_ALREADY_RESOLVED" : "TERRAIN_ENCOUNTER_NOT_FOUND"); prompt.resolvedByResolutionId = requiredText(raw.resolutionId, "Encounter resolution ID");
    } else if (command.type === "terrain.challenge.cancel") { activeGm(user, env); if (["completed", "cancelled"].includes(workflow.status)) throw new Error("TERRAIN_WORKFLOW_TERMINAL"); requiredText(raw.reason, "Cancellation reason"); workflow.status = "cancelled";
    } else if (command.type === "terrain.challenge.recover") { activeGm(user, env); if (workflow.status !== "needsRecovery") throw new Error("TERRAIN_WORKFLOW_DOES_NOT_REQUIRE_RECOVERY"); requiredText(raw.reason, "Recovery reason"); workflow.status = workflow.methods.length ? "awaitingCheck" : "awaitingMethods"; delete workflow.recoveryReason;
    } else throw new Error("UNKNOWN_TERRAIN_COMMAND");
    workflow.revision += 1; campaign.revision += 1; return await persist(campaign, workflow, command, hash, user, env, `${command.type}.completed`);
  } catch (error) { return { ok: false, commandType: command.type, error: error instanceof Error ? error.message : String(error), events: [] }; }
}

async function persist(campaign: CampaignStateV1, workflow: TerrainChallengeWorkflowV1, command: TerrainCommand, hash: string, user: User, env: TerrainCommandEnvironment, type: string): Promise<CommandResult> {
  const now = env.now(); const event: WorldDomainEventV1 = freeze({ eventId: env.createId(), schemaVersion: 1, type, revisionBefore: Math.max(0, workflow.revision - 1), revisionAfter: workflow.revision, commandId: command.commandId, userId: user.id, timestamp: now, payload: freeze({ workflowId: workflow.workflowId, status: workflow.status }) });
  const result = freeze({ workflowId: workflow.workflowId, revision: workflow.revision, status: workflow.status, workflow: structuredClone(workflow) }); const receipt: WorldCommandReceiptV1 = freeze({ commandId: command.commandId, commandHash: hash, commandType: command.type, previousRevision: event.revisionBefore, resultingRevision: workflow.revision, status: "completed", createdAt: now, completedAt: now, eventIds: [event.eventId], result });
  workflow.events.push(event); workflow.receipts.push(receipt); campaign.events.push({ eventId: event.eventId, schemaVersion: 1, type, campaignId: campaign.campaignId, revisionBefore: Math.max(0, campaign.revision - 1), revisionAfter: campaign.revision, commandId: command.commandId, userId: user.id, timestamp: now, payload: event.payload }); campaign.receipts.push({ commandId: receipt.commandId, commandHash: receipt.commandHash, commandType: receipt.commandType, previousRevision: Math.max(0, campaign.revision - 1), resultingRevision: campaign.revision, status: "completed", createdAt: now, completedAt: now, eventIds: [...receipt.eventIds], result });
  const resolutionKind = worldResolutionKind(command.type); if (resolutionKind) (workflow.resolutionRecords ??= []).push(createWorldResolution({ id: env.createId(), kind: resolutionKind, stateId: workflow.workflowId, expectedRevision: event.revisionBefore, stateRevision: workflow.revision, status: "completed", resultCode: type, command, userId: user.id, now, actorUuids: workflow.checkEntries.map((entry) => entry.actorUuid), providerResolutionIds: [...workflow.resolutionIds], randomRollReceiptIds: workflow.randomReceipts.map((entry) => entry.rollId), eventIds: [event.eventId], receiptIds: [command.commandId], workflowId: workflow.workflowId }));
  await env.write(campaign); const systemEvent = freeze({ id: event.eventId, type, timestamp: now, contractVersion: WITCH_IRON_API_VERSION, revision: workflow.revision, actingUserId: user.id, payload: event.payload }); env.emit(systemEvent); return { ok: true, commandType: command.type, data: result, events: [systemEvent] };
}
function authorize(type: string, raw: Record<string, unknown>, workflow: TerrainChallengeWorkflowV1, user: User, env: TerrainCommandEnvironment): void { if (["terrain.challenge.submitCheck", "terrain.challenge.chooseOutcome"].includes(type)) { const entry = workflow.checkEntries.find((value) => value.tokenUuid === raw.tokenUuid); if (!user.isGM && entry?.representedOwnerUserId !== user.id) throw new Error("TERRAIN_PERMISSION_DENIED"); } else activeGm(user, env); }
function activeGm(user: User, env: TerrainCommandEnvironment): void { if (!user.isGM || env.activeGmId() !== user.id) throw new Error("Only the deterministic active GM may perform this Terrain operation."); }
function requireStatus(workflow: TerrainChallengeWorkflowV1, ...statuses: TerrainChallengeWorkflowV1["status"][]): void { if (!statuses.includes(workflow.status)) throw new Error(`TERRAIN_STATUS_REQUIRES:${statuses.join("|")}`); }
function replayResult(existing: string, hash: string, type: TerrainCommand["type"], result: unknown): CommandResult { if (existing !== hash) throw new Error("COMMAND_ID_CONFLICT"); return { ok: true, commandType: type, data: structuredClone(result), events: [] }; }
function requiredText(value: unknown, label: string): string { if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`); return value.trim(); }
function textArray(value: unknown): string[] { return Array.isArray(value) ? value.map(String).filter(Boolean) : []; }
function uniqueTextArray(value: unknown): string[] { const values = textArray(value); if (new Set(values).size !== values.length) throw new Error("Duplicate Terrain participant Token."); return values; }
function integer(value: unknown, label: string): number { if (!Number.isSafeInteger(value)) throw new Error(`${label} must be an integer.`); return Number(value); }
function record(value: unknown): Record<string, any> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {}; }
function fail(message: string): never { throw new Error(message); }
function commandHash(value: unknown): string { return fnv1a(stable(value)); } function stable(value: unknown): string { if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`; if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stable(nested)}`).join(",")}}`; return JSON.stringify(value); } function fnv1a(value: string): string { let hash = 0x811c9dc5; for (let index = 0; index < value.length; index += 1) { hash ^= value.charCodeAt(index); hash = Math.imul(hash, 0x01000193); } return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`; }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
