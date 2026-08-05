import {
  WITCH_IRON_API_VERSION, type CampaignEventV1, type CampaignStateV1, type CommandResult,
  type TravelBandId, type TravelModeId, type TravelNavigationEntryV1, type TravelParticipantV1,
  type TravelSupplyCommitmentV1, type TravelWorkflowV1, type WitchIronEvent, type WorldCommand,
  type WorldCommandReceiptV1, type WorldDomainEventV1,
} from "@witch-iron/contracts";
import {
  TRAVEL_MODE_REGISTRY, encounterChecker, navigationOpposition, rationRequirement,
  shortageOpposition, travelDurationWithinPrintedRange, travelEncounterCount,
} from "@witch-iron/rules";
import { normalizeCampaignState } from "./campaign-state.ts";
import { buildActorInventoryProjection, normalizeInventoryItemData } from "./inventory-state.ts";
import { normalizeSurvivalState } from "./survival-state.ts";
import { worldTimeAt } from "./world-time.ts";
import { createWorldResolution, worldResolutionKind } from "./world-resolution.ts";
import type { WorldCheckProviderResult } from "./world-check-provider.ts";

type TravelCommand = WorldCommand & { type: `travel.${string}` };
type TokenDocument = { uuid: string; name: string; actor?: FoundryActorDocument | null };
type User = { id: string; isGM: boolean };

export interface TravelCommandEnvironment {
  user(): User;
  activeGmId(): string | undefined;
  read(): unknown;
  write(state: CampaignStateV1): Promise<void>;
  resolveToken(uuid: string): Promise<TokenDocument | null>;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  createId(): string;
  now(): number;
  random(): number;
  emit(event: WitchIronEvent): void;
  /** Legacy 1.8 draft provider. Travel no longer advances the Season clock. */
  advanceWorldTime?(request: { commandId: string; expectedCampaignRevision: number; seconds: number; workflowId: string; transactionId?: string }): Promise<{ transactionId: string; arrivalTime: TravelWorkflowV1["departureTime"]; completed: boolean }>;
  applyShortageDisease?(actorUuid: string, diseaseId: "gravelhack" | "dysentery" | "rotfever", workflowId: string): Promise<string>;
  validateProviderResolution?(resolutionId: string, actorUuid: string, kind: "navigation" | "gear" | "fatigue" | "shortage" | "encounter"): Promise<boolean>;
  resolveProviderCheck?(resolutionId: string, actorUuid: string): Promise<Readonly<WorldCheckProviderResult> | undefined>;
}

export async function executeTravelCommand(command: TravelCommand, environment: TravelCommandEnvironment): Promise<CommandResult> {
  try {
    const record = command as TravelCommand & Record<string, unknown>;
    const user = environment.user();
    if (!environment.activeGmId()) throw new Error("No active GM is available to validate Travel.");
    let campaign = normalizeCampaignState(environment.read());
    if (!campaign.worldTime) throw new Error("TRAVEL_REQUIRES_CONFIGURED_CAMPAIGN");
    const hash = commandHash(command);

    if (command.type === "travel.create") {
      activeGm(user, environment);
      const replay = campaign.receipts.find((entry) => entry.commandId === command.commandId);
      if (replay) return replayResult(replay.commandHash, hash, command.type, replay.result);
      if (record.expectedRevision !== campaign.revision) throw new Error("STALE_REVISION");
      const workflow = await createWorkflow(record, campaign, user, environment);
      campaign = structuredClone(campaign); campaign.travelWorkflows!.push(workflow);
      return await persistCampaignCommand(campaign, undefined, workflow, command, hash, user, environment, "travel.created", { workflowId: workflow.workflowId });
    }

    const workflowId = requiredText(record.workflowId, "Travel workflow ID");
    const index = campaign.travelWorkflows!.findIndex((entry) => entry.workflowId === workflowId);
    if (index < 0) throw new Error("TRAVEL_WORKFLOW_NOT_FOUND");
    const original = campaign.travelWorkflows![index]!;
    const replay = original.receipts.find((entry) => entry.commandId === command.commandId);
    if (replay) return replayResult(replay.commandHash, hash, command.type, replay.result);
    if (record.expectedRevision !== original.revision) throw new Error("STALE_REVISION");
    authorize(command.type, record, original, user, environment);
    campaign = structuredClone(campaign); const workflow = campaign.travelWorkflows![index]!;
    const before = workflow.revision;

    if (command.type === "travel.updatePlan") {
      activeGm(user, environment); requireStatus(workflow, "draft", "awaitingCommitments");
      updatePlan(workflow, record);
    } else if (command.type === "travel.commitSupplies") {
      activeGm(user, environment); requireStatus(workflow, "draft", "awaitingCommitments");
      await commitSupplies(workflow, record, environment); workflow.status = "awaitingCommitments";
    } else if (command.type === "travel.begin") {
      activeGm(user, environment); requireStatus(workflow, "draft", "awaitingCommitments");
      await beginTravel(workflow, record, campaign, command, hash, user, environment);
    } else if (command.type === "travel.navigation.submit") {
      requireStatus(workflow, "awaitingNavigation"); await submitNavigation(workflow, record, environment);
      advanceAfterNavigation(workflow);
    } else if (command.type === "travel.compromise.choose") {
      requireStatus(workflow, "awaitingCompromise"); await chooseCompromise(workflow, record, environment);
      if (workflow.navigationEntries.every((entry) => entry.outcome === "victory" || entry.compromise)) advanceToShortagesOrEncounters(workflow);
    } else if (command.type === "travel.shortage.submit") {
      requireStatus(workflow, "awaitingShortageChecks"); await submitShortage(workflow, record, environment);
      if (workflow.shortageEntries.every((entry) => entry.outcome)) advanceToEncounters(workflow);
    } else if (command.type === "travel.encounter.roll") {
      requireStatus(workflow, "awaitingEncounterChecks"); rollEncounter(workflow, record, user, environment);
      if (workflow.encounterEntries.every((entry) => entry.outcome)) workflow.status = workflow.encounterEntries.some((entry) => entry.outcome === "failed") ? "awaitingEncounterResolution" : "awaitingArrival";
    } else if (command.type === "travel.encounter.resolve") {
      activeGm(user, environment); requireStatus(workflow, "awaitingEncounterResolution"); await resolveEncounter(workflow, record, environment);
      if (workflow.encounterEntries.filter((entry) => entry.outcome === "failed").every((entry) => entry.resolvedByResolutionId)) workflow.status = "awaitingArrival";
    } else if (command.type === "travel.cancel") {
      activeGm(user, environment); if (terminal(workflow.status)) throw new Error("TRAVEL_WORKFLOW_TERMINAL");
      requiredText(record.reason, "Cancellation reason");
      if (!workflow.suppliesConsumed) for (const commitment of workflow.supplyCommitments) commitment.status = "released";
      workflow.status = "cancelled";
    } else if (command.type === "travel.recover") {
      activeGm(user, environment); if (workflow.status !== "needsRecovery") throw new Error("TRAVEL_WORKFLOW_DOES_NOT_REQUIRE_RECOVERY");
      requiredText(record.reason, "Recovery reason"); workflow.status = "awaitingCommitments"; delete workflow.recoveryReason;
    } else if (command.type === "travel.arrive") {
      activeGm(user, environment); requireStatus(workflow, "awaitingArrival");
      workflow.status = "completed";
      workflow.arrivalTime = structuredClone(campaign.worldTime!.instant);
    } else throw new Error("UNKNOWN_TRAVEL_COMMAND");

    workflow.revision = before + 1; campaign.revision += 1;
    return await appendAndWrite(campaign, workflow, command, hash, user, environment, `${command.type}.completed`, { workflowId, status: workflow.status });
  } catch (error) {
    return { ok: false, commandType: command.type, error: error instanceof Error ? error.message : String(error), events: [] };
  }
}

async function createWorkflow(record: Record<string, unknown>, campaign: CampaignStateV1, user: User, environment: TravelCommandEnvironment): Promise<TravelWorkflowV1> {
  const modeId = travelMode(record.modeId); const bandId = travelBand(record.bandId); const lengthCount = positiveInteger(record.lengthCount, "Journey length");
  const attestation = optionalText(record.bandAttestation);
  if (!travelDurationWithinPrintedRange(bandId, lengthCount) && !attestation) throw new Error("OUT_OF_RANGE_TRAVEL_BAND_REQUIRES_ATTESTATION");
  const tokenUuids = uniqueTextArray(record.tokenUuids, "Travel participants"); if (!tokenUuids.length) throw new Error("TRAVEL_REQUIRES_PARTICIPANT");
  const ownerMap = isRecord(record.representedOwnerUserIds) ? record.representedOwnerUserIds : {};
  const pilotUuid = optionalText(record.pilotTokenUuid); const mode = TRAVEL_MODE_REGISTRY.find((entry) => entry.id === modeId)!;
  if (mode.resolution === "pilot" && (!pilotUuid || !tokenUuids.includes(pilotUuid))) throw new Error("TRAVEL_REQUIRES_PARTICIPANT_PILOT");
  if (mode.resolution === "perTraveler" && pilotUuid) throw new Error("TRAVEL_MODE_DOES_NOT_USE_PILOT");
  const participants: TravelParticipantV1[] = []; const actorUuids = new Set<string>();
  for (const tokenUuid of tokenUuids) {
    const token = await environment.resolveToken(tokenUuid); const actor = token?.actor;
    if (!token || !actor) throw new Error(`TRAVEL_TOKEN_NOT_FOUND:${tokenUuid}`);
    if (actorUuids.has(actor.uuid)) throw new Error("TRAVEL_DUPLICATE_ACTOR_REQUIRES_DISTINCT_SYNTHETIC_ACTOR"); actorUuids.add(actor.uuid);
    const size = actorSize(actor); const survival = normalizeSurvivalState(actor.system.survival, actor.uuid, String(actor.type ?? ""), campaign.worldTime!.instant.totalSeconds);
    const inventory = buildActorInventoryProjection(actor, user);
    participants.push({ tokenUuid, actorUuid: actor.uuid, tokenName: token.name, actorName: actor.name, representedOwnerUserId: requiredText(ownerMap[tokenUuid], `Represented owner for ${token.name}`), size,
      role: tokenUuid === pilotUuid ? "pilot" : "traveler", luck: Math.max(0, Number(actor.system.luck?.value ?? 0)), inventoryRevision: inventory.revision, effectRevision: Number((actor.system.effects as any)?.revision ?? 0), survivalRevision: survival.revision,
      rationUnitsRequired: rationRequirement(size, bandId, modeId), rationUnitsCommitted: 0, encumbered: inventory.overCapacity });
  }
  const seasonalDelta = safeInteger(record.seasonalEncounterDelta ?? 0, "Seasonal Encounter delta");
  const encounterCount = travelEncounterCount(bandId, modeId, seasonalDelta, participants.some((entry) => entry.encumbered));
  const secondsPer = bandId === "days" ? 86_400 : bandId === "weeks" ? 604_800 : 2_419_200;
  return { schemaVersion: 1, workflowId: environment.createId(), revision: 0, status: "draft", modeId, bandId, lengthCount, durationSeconds: lengthCount * secondsPer,
    ...(attestation ? { bandAttestation: attestation } : {}), destination: requiredText(record.destination, "Destination"), participantOrder: [...tokenUuids], participants,
    supplyCommitments: [], ...(pilotUuid ? { pilotTokenUuid: pilotUuid } : {}), departureTime: structuredClone(campaign.worldTime!.instant), navigationEntries: [], shortageEntries: [], encounterEntries: [],
    seasonalEncounterDelta: seasonalDelta, encounterCount, suppliesConsumed: false, shortageResolutionIds: [], encounterResolutionIds: [], randomReceipts: [], events: [], receipts: [] };
}

function updatePlan(workflow: TravelWorkflowV1, record: Record<string, unknown>): void {
  if (record.destination !== undefined) workflow.destination = requiredText(record.destination, "Destination");
  if (record.seasonalEncounterDelta !== undefined) workflow.seasonalEncounterDelta = safeInteger(record.seasonalEncounterDelta, "Seasonal Encounter delta");
  workflow.encounterCount = travelEncounterCount(workflow.bandId, workflow.modeId, workflow.seasonalEncounterDelta, workflow.participants.some((entry) => entry.encumbered));
}

async function commitSupplies(workflow: TravelWorkflowV1, record: Record<string, unknown>, environment: TravelCommandEnvironment): Promise<void> {
  if (workflow.suppliesConsumed) throw new Error("TRAVEL_SUPPLIES_ALREADY_CONSUMED");
  const requested = Array.isArray(record.commitments) ? record.commitments : [];
  const commitments: TravelSupplyCommitmentV1[] = []; const perActor = new Map<string, number>(); const seen = new Set<string>();
  for (const raw of requested) {
    if (!isRecord(raw)) throw new Error("INVALID_TRAVEL_SUPPLY_COMMITMENT");
    const actorUuid = requiredText(raw.actorUuid, "Supply Actor UUID"); const itemUuid = requiredText(raw.itemUuid, "Ration Item UUID"); const units = positiveInteger(raw.units, "Ration units");
    if (seen.has(itemUuid)) throw new Error("DUPLICATE_TRAVEL_SUPPLY_ITEM"); seen.add(itemUuid);
    const participant = workflow.participants.find((entry) => entry.actorUuid === actorUuid); if (!participant) throw new Error("SUPPLY_ACTOR_NOT_IN_PARTY");
    const actor = await environment.resolveActor(actorUuid); const item = actor ? [...actor.items].find((entry) => entry.uuid === itemUuid) : undefined;
    if (!actor || !item || !isRations(item)) throw new Error("TRAVEL_SUPPLY_MUST_BE_CANONICAL_RATIONS");
    const data = normalizeInventoryItemData(item); if (data.revision !== Number(raw.itemRevision)) throw new Error("STALE_RATION_ITEM_REVISION");
    const partial = nonNegativeInteger(item.system.travelRationPartialUnits ?? 0); const available = data.quantity * 2 + partial;
    if (units > available) throw new Error("INSUFFICIENT_RATION_UNITS");
    const after = available - units;
    commitments.push({ actorUuid, itemUuid, itemRevision: data.revision, packsReserved: Math.ceil(Math.max(0, units - partial) / 2), unitsReserved: units, partialUnitsBefore: partial, partialUnitsAfter: after % 2, status: "reserved" });
    perActor.set(actorUuid, (perActor.get(actorUuid) ?? 0) + units);
  }
  workflow.supplyCommitments = commitments;
  for (const participant of workflow.participants) participant.rationUnitsCommitted = Math.min(participant.rationUnitsRequired, perActor.get(participant.actorUuid) ?? 0);
}

async function beginTravel(workflow: TravelWorkflowV1, record: Record<string, unknown>, campaign: CampaignStateV1, command: TravelCommand, hash: string, user: User, environment: TravelCommandEnvironment): Promise<void> {
  const gear = isRecord(record.exposedGearByToken) ? record.exposedGearByToken : {};
  const mode = TRAVEL_MODE_REGISTRY.find((entry) => entry.id === workflow.modeId)!;
  const navigators = mode.resolution === "pilot" ? workflow.participants.filter((entry) => entry.tokenUuid === workflow.pilotTokenUuid) : workflow.participants;
  workflow.navigationEntries = navigators.map((entry) => {
    const value = isRecord(gear[entry.tokenUuid]) ? gear[entry.tokenUuid] as Record<string, unknown> : {};
    return { tokenUuid: entry.tokenUuid, actorUuid: entry.actorUuid, exposedLowValueItemUuids: textArray(value.low), exposedHighValueItemUuids: textArray(value.high) };
  });
  const mutations: { item: FoundryItemDocument; quantity: number; partial: number; revision: number }[] = [];
  for (const commitment of workflow.supplyCommitments) {
    const actor = await environment.resolveActor(commitment.actorUuid); const item = actor ? [...actor.items].find((entry) => entry.uuid === commitment.itemUuid) : undefined;
    if (!item || !isRations(item)) throw new Error("TRAVEL_SUPPLY_CHANGED_BEFORE_DEPARTURE");
    const data = normalizeInventoryItemData(item); if (data.revision !== commitment.itemRevision) throw new Error("TRAVEL_SUPPLY_CHANGED_BEFORE_DEPARTURE");
    const partial = nonNegativeInteger(item.system.travelRationPartialUnits ?? 0); const available = data.quantity * 2 + partial; if (available < commitment.unitsReserved) throw new Error("TRAVEL_SUPPLY_CHANGED_BEFORE_DEPARTURE");
    const remaining = available - commitment.unitsReserved; mutations.push({ item, quantity: data.quantity, partial, revision: data.revision });
    try { await item.update({ "system.quantity": Math.floor(remaining / 2), "system.travelRationPartialUnits": remaining % 2, "system.revision": data.revision + 1 }); commitment.status = "consumed"; }
    catch (error) {
      let restored = true; for (const previous of mutations.slice(0, -1).reverse()) { try { await previous.item.update({ "system.quantity": previous.quantity, "system.travelRationPartialUnits": previous.partial, "system.revision": previous.revision }); } catch { restored = false; } }
      workflow.status = restored ? "compensated" : "needsRecovery"; workflow.recoveryReason = error instanceof Error ? error.message : String(error); workflow.revision += 1; campaign.revision += 1;
      await appendAndWrite(campaign, workflow, command, hash, user, environment, restored ? "travel.departureCompensated" : "travel.departureNeedsRecovery", { workflowId: workflow.workflowId }); throw error;
    }
  }
  workflow.suppliesConsumed = true;
  workflow.shortageEntries = workflow.participants.flatMap((participant) => {
    const unitsShort = Math.max(0, participant.rationUnitsRequired - participant.rationUnitsCommitted); const shortage = shortageOpposition(unitsShort);
    return shortage ? [{ tokenUuid: participant.tokenUuid, actorUuid: participant.actorUuid, unitsShort, oppositionHits: shortage.oppositionHits, diseaseId: shortage.diseaseId as "gravelhack" | "dysentery" | "rotfever" }] : [];
  });
  workflow.status = "awaitingNavigation";
}

async function submitNavigation(workflow: TravelWorkflowV1, record: Record<string, unknown>, environment: TravelCommandEnvironment): Promise<void> {
  const tokenUuid = requiredText(record.tokenUuid, "Navigator Token UUID"); const entry = workflow.navigationEntries.find((value) => value.tokenUuid === tokenUuid);
  if (!entry || entry.resolutionId) throw new Error(entry ? "NAVIGATION_ALREADY_SUBMITTED" : "NAVIGATOR_NOT_ELIGIBLE");
  const resolutionId = requiredText(record.resolutionId, "Navigation resolution ID");
  const check = environment.resolveProviderCheck ? await environment.resolveProviderCheck(resolutionId, entry.actorUuid) : undefined;
  if (!check || check.actionId !== "general.ability" || check.statId !== "intelligence" || check.skillContextId !== "navigation") throw new Error("INVALID_NAVIGATION_RESOLUTION");
  const netHits = check.hits - navigationOpposition(workflow.bandId, workflow.modeId);
  entry.resolutionId = resolutionId; entry.netHits = netHits; entry.outcome = netHits >= 1 ? "victory" : netHits === 0 ? "victoryAtCost" : "failure";
  workflow.navigationResolutionId ??= resolutionId;
}

function advanceAfterNavigation(workflow: TravelWorkflowV1): void {
  if (!workflow.navigationEntries.every((entry) => entry.resolutionId)) return;
  if (workflow.navigationEntries.some((entry) => entry.outcome !== "victory")) workflow.status = "awaitingCompromise";
  else advanceToShortagesOrEncounters(workflow);
}

async function chooseCompromise(workflow: TravelWorkflowV1, record: Record<string, unknown>, environment: TravelCommandEnvironment): Promise<void> {
  const tokenUuid = requiredText(record.tokenUuid, "Navigator Token UUID"); const entry = workflow.navigationEntries.find((value) => value.tokenUuid === tokenUuid);
  if (!entry || entry.outcome === "victory" || entry.compromise) throw new Error("NAVIGATION_COMPROMISE_NOT_AVAILABLE");
  const kind = String(record.kind); if (kind !== "gear" && kind !== "fatigue") throw new Error("UNKNOWN_NAVIGATION_COMPROMISE");
  const resolutionId = optionalText(record.resolutionId) ?? entry.resolutionId!;
  if (environment.validateProviderResolution && !await environment.validateProviderResolution(resolutionId, entry.actorUuid, kind)) throw new Error("INVALID_COMPROMISE_PROVIDER_RESOLUTION");
  if (kind === "gear") {
    const itemUuid = requiredText(record.itemUuid, "Exposed gear UUID"); const eligible = entry.outcome === "victoryAtCost" ? entry.exposedLowValueItemUuids : entry.exposedHighValueItemUuids;
    if (!eligible.includes(itemUuid)) throw new Error("GEAR_NOT_EXPOSED_BEFORE_NAVIGATION"); entry.compromise = { kind, itemUuid, resolutionId };
  } else entry.compromise = { kind, rating: entry.outcome === "victoryAtCost" ? 2 : 4, resolutionId };
}

function advanceToShortagesOrEncounters(workflow: TravelWorkflowV1): void { workflow.status = workflow.shortageEntries.length ? "awaitingShortageChecks" : "awaitingEncounterChecks"; if (!workflow.shortageEntries.length) initializeEncounters(workflow); }
function advanceToEncounters(workflow: TravelWorkflowV1): void { workflow.status = "awaitingEncounterChecks"; initializeEncounters(workflow); }
function initializeEncounters(workflow: TravelWorkflowV1): void {
  if (workflow.encounterEntries.length) return;
  const checker = encounterChecker(workflow.participants);
  workflow.encounterEntries = Array.from({ length: workflow.encounterCount }, (_, index) => ({ index, checkerTokenUuid: checker.tokenUuid, checkerActorUuid: checker.actorUuid, targetPercent: checker.luck + 40 }));
  if (!workflow.encounterEntries.length) workflow.status = "awaitingArrival";
}

async function submitShortage(workflow: TravelWorkflowV1, record: Record<string, unknown>, environment: TravelCommandEnvironment): Promise<void> {
  const tokenUuid = requiredText(record.tokenUuid, "Short traveler Token UUID"); const entry = workflow.shortageEntries.find((value) => value.tokenUuid === tokenUuid);
  if (!entry || entry.outcome) throw new Error(entry ? "SHORTAGE_ALREADY_SUBMITTED" : "SHORTAGE_NOT_FOUND");
  const resolutionId = requiredText(record.resolutionId, "Shortage resolution ID");
  const check = environment.resolveProviderCheck ? await environment.resolveProviderCheck(resolutionId, entry.actorUuid) : undefined;
  if (!check || check.actionId !== "general.ability" || check.statId !== "robustness" || check.skillContextId !== "hardship") throw new Error("INVALID_SHORTAGE_RESOLUTION");
  const netHits = check.hits - entry.oppositionHits;
  entry.resolutionId = resolutionId; entry.outcome = netHits >= 0 ? "passed" : "failed"; workflow.shortageResolutionIds.push(resolutionId);
  if (entry.outcome === "failed") {
    entry.medicalResolutionId = environment.applyShortageDisease
      ? await environment.applyShortageDisease(entry.actorUuid, entry.diseaseId, workflow.workflowId)
      : `travel-disease:${workflow.workflowId}:${entry.actorUuid}:${entry.diseaseId}`;
  }
}

function rollEncounter(workflow: TravelWorkflowV1, record: Record<string, unknown>, user: User, environment: TravelCommandEnvironment): void {
  const index = nonNegativeInteger(record.index); const entry = workflow.encounterEntries.find((value) => value.index === index); if (!entry || entry.outcome) throw new Error(entry ? "ENCOUNTER_ALREADY_ROLLED" : "ENCOUNTER_NOT_FOUND");
  const roll = Math.floor(environment.random() * 100) + 1; const rollId = environment.createId(); const receipt = freeze({ rollId, formula: "1d100", results: [roll], total: roll, createdAt: environment.now(), createdByUserId: user.id, purpose: `travel.encounter.${workflow.workflowId}.${index}` });
  entry.rollReceiptId = rollId; entry.outcome = roll <= entry.targetPercent ? "passed" : "failed";
  if (entry.outcome === "failed") entry.checkpointId = environment.createId(); workflow.randomReceipts.push(receipt);
}

async function resolveEncounter(workflow: TravelWorkflowV1, record: Record<string, unknown>, environment: TravelCommandEnvironment): Promise<void> {
  const index = nonNegativeInteger(record.index); const entry = workflow.encounterEntries.find((value) => value.index === index && value.outcome === "failed"); if (!entry || entry.resolvedByResolutionId) throw new Error(entry ? "ENCOUNTER_ALREADY_RESOLVED" : "FAILED_ENCOUNTER_NOT_FOUND");
  const resolutionId = requiredText(record.resolutionId, "Encounter checkpoint resolution ID");
  if (environment.validateProviderResolution && !await environment.validateProviderResolution(resolutionId, entry.checkerActorUuid, "encounter")) throw new Error("INVALID_ENCOUNTER_RESOLUTION"); entry.resolvedByResolutionId = resolutionId;
}

async function persistCampaignCommand(campaign: CampaignStateV1, _before: number | undefined, workflow: TravelWorkflowV1, command: TravelCommand, hash: string, user: User, environment: TravelCommandEnvironment, type: string, payload: Record<string, unknown>): Promise<CommandResult> {
  campaign.revision += 1; return await appendAndWrite(campaign, workflow, command, hash, user, environment, type, payload);
}

async function appendAndWrite(campaign: CampaignStateV1, workflow: TravelWorkflowV1, command: TravelCommand, hash: string, user: User, environment: TravelCommandEnvironment, type: string, payload: Record<string, unknown>, receiptStatus: "prepared" | "completed" = "completed"): Promise<CommandResult> {
  const now = environment.now(); const revisionBefore = Math.max(0, workflow.revision - 1);
  const event: WorldDomainEventV1 = freeze({ eventId: environment.createId(), schemaVersion: 1, type, revisionBefore, revisionAfter: workflow.revision, commandId: command.commandId, userId: user.id, timestamp: now, payload: freeze(payload) });
  const resolutionKind = worldResolutionKind(command.type);
  if (resolutionKind) {
    const resolution = createWorldResolution({ id: environment.createId(), kind: resolutionKind, stateId: workflow.workflowId, expectedRevision: revisionBefore, stateRevision: workflow.revision, status: receiptStatus === "prepared" ? "prepared" : "completed", resultCode: type, command, userId: user.id, now, actorUuids: workflow.participants.map((entry) => entry.actorUuid), providerResolutionIds: [...workflow.navigationEntries.flatMap((entry) => entry.resolutionId ? [entry.resolutionId] : []), ...workflow.shortageResolutionIds, ...workflow.encounterResolutionIds], randomRollReceiptIds: workflow.randomReceipts.map((entry) => entry.rollId), eventIds: [event.eventId], receiptIds: [command.commandId], workflowId: workflow.workflowId });
    (workflow.resolutionRecords ??= []).push(resolution);
    if (command.type === "travel.encounter.roll") {
      const entry = workflow.encounterEntries.find((value) => value.index === Number((command as TravelCommand & Record<string, unknown>).index));
      if (entry) { entry.resolutionId = resolution.resolutionId; workflow.encounterResolutionIds.push(resolution.resolutionId); }
    }
  }
  const result = freeze({ workflowId: workflow.workflowId, revision: workflow.revision, status: workflow.status, workflow: structuredClone(workflow) });
  const receipt: WorldCommandReceiptV1 = freeze({ commandId: command.commandId, commandHash: hash, commandType: command.type, previousRevision: revisionBefore, resultingRevision: workflow.revision, status: receiptStatus, createdAt: now, ...(receiptStatus === "completed" ? { completedAt: now } : {}), eventIds: [event.eventId], result });
  workflow.events.push(event); workflow.receipts.push(receipt);
  const campaignEvent: CampaignEventV1 = freeze({ eventId: event.eventId, schemaVersion: 1, type, campaignId: campaign.campaignId, revisionBefore: Math.max(0, campaign.revision - 1), revisionAfter: campaign.revision, commandId: command.commandId, userId: user.id, timestamp: now, payload: event.payload });
  campaign.events.push(campaignEvent); campaign.receipts.push({
    commandId: receipt.commandId, commandHash: receipt.commandHash, commandType: receipt.commandType,
    previousRevision: campaignEvent.revisionBefore, resultingRevision: campaignEvent.revisionAfter,
    status: receiptStatus, createdAt: receipt.createdAt, ...(receipt.completedAt !== undefined ? { completedAt: receipt.completedAt } : {}),
    eventIds: [...receipt.eventIds], ...(receipt.result ? { result: receipt.result } : {}),
  });
  await environment.write(campaign); const systemEvent = freeze({ id: event.eventId, type, timestamp: now, contractVersion: WITCH_IRON_API_VERSION, revision: workflow.revision, actingUserId: user.id, payload: event.payload }); environment.emit(systemEvent);
  return { ok: true, commandType: command.type, data: result, events: [systemEvent] };
}

function authorize(type: string, record: Record<string, unknown>, workflow: TravelWorkflowV1, user: User, environment: TravelCommandEnvironment): void {
  if (type === "travel.navigation.submit" || type === "travel.compromise.choose" || type === "travel.shortage.submit" || type === "travel.encounter.roll") {
    const tokenUuid = type === "travel.encounter.roll" ? workflow.encounterEntries.find((entry) => entry.index === Number(record.index))?.checkerTokenUuid : String(record.tokenUuid ?? "");
    const participant = workflow.participants.find((entry) => entry.tokenUuid === tokenUuid);
    if (!user.isGM && participant?.representedOwnerUserId !== user.id) throw new Error("TRAVEL_PERMISSION_DENIED"); return;
  }
  activeGm(user, environment);
}
function activeGm(user: User, environment: TravelCommandEnvironment): void { if (!user.isGM || environment.activeGmId() !== user.id) throw new Error("Only the deterministic active GM may perform this Travel operation."); }
function requireStatus(workflow: TravelWorkflowV1, ...statuses: TravelWorkflowV1["status"][]): void { if (!statuses.includes(workflow.status)) throw new Error(`TRAVEL_STATUS_REQUIRES:${statuses.join("|")}`); }
function terminal(status: TravelWorkflowV1["status"]): boolean { return ["completed", "cancelled", "compensated"].includes(status); }
function travelMode(value: unknown): TravelModeId { const id = String(value); if (!TRAVEL_MODE_REGISTRY.some((entry) => entry.id === id)) throw new Error("UNKNOWN_TRAVEL_MODE"); return id as TravelModeId; }
function travelBand(value: unknown): TravelBandId { const id = String(value); if (!["days", "weeks", "months"].includes(id)) throw new Error("UNKNOWN_TRAVEL_BAND"); return id as TravelBandId; }
function actorSize(actor: FoundryActorDocument): TravelParticipantV1["size"] { const value = String((actor.system.stats as any)?.size ?? (actor.system as any).size ?? "medium").toLowerCase(); return ["tiny", "small", "medium", "large", "huge", "gigantic"].includes(value) ? value as TravelParticipantV1["size"] : "medium"; }
function isRations(item: FoundryItemDocument): boolean { return item.name === "Rations, Two Day" || item.system.catalogId === "trapping.rations-two-day"; }
function replayResult(existingHash: string, hash: string, type: TravelCommand["type"], result: unknown): CommandResult { if (existingHash !== hash) throw new Error("COMMAND_ID_CONFLICT"); return { ok: true, commandType: type, data: structuredClone(result), events: [] }; }
function requiredText(value: unknown, label: string): string { if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`); return value.trim(); }
function optionalText(value: unknown): string | undefined { return typeof value === "string" && value.trim() ? value.trim() : undefined; }
function textArray(value: unknown): string[] { return Array.isArray(value) ? value.map(String).filter(Boolean) : []; }
function uniqueTextArray(value: unknown, label: string): string[] { const values = textArray(value); if (new Set(values).size !== values.length) throw new Error(`${label} contain duplicates.`); return values; }
function positiveInteger(value: unknown, label: string): number { if (!Number.isSafeInteger(value) || Number(value) < 1) throw new Error(`${label} must be a positive integer.`); return Number(value); }
function nonNegativeInteger(value: unknown): number { return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0; }
function safeInteger(value: unknown, label: string): number { if (!Number.isSafeInteger(value)) throw new Error(`${label} must be an integer.`); return Number(value); }
function isRecord(value: unknown): value is Record<string, any> { return Boolean(value && typeof value === "object" && !Array.isArray(value)); }
function commandHash(value: unknown): string { return fnv1a(stable(value)); }
function stable(value: unknown): string { if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`; if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stable(nested)}`).join(",")}}`; return JSON.stringify(value); }
function fnv1a(value: string): string { let hash = 0x811c9dc5; for (let index = 0; index < value.length; index += 1) { hash ^= value.charCodeAt(index); hash = Math.imul(hash, 0x01000193); } return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`; }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
