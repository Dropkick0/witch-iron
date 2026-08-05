import {
  WITCH_IRON_API_VERSION, type ActorSurvivalStateV1, type AppliedEffectContribution,
  type CommandResult, type NeedId, type NeedTrackingMode, type RatedConditionId, type WitchIronEvent, type WorldCommand,
  type WorldCommandReceiptV1, type WorldDomainEventV1,
} from "@witch-iron/contracts";
import { NEED_STAGE_REGISTRY } from "@witch-iron/rules";
import { reconcileActorEffectState, readActorEffectState } from "./effect-state.ts";
import { advanceNeedStage, fulfillNeed, normalizeSurvivalState, reconcileNeedStages, setNeedTracking } from "./survival-state.ts";
import { createWorldResolution, worldResolutionKind } from "./world-resolution.ts";

type NeedsCommand = WorldCommand & { type: `needs.${string}` };
export interface NeedsCommandEnvironment {
  user(): { id: string; isGM: boolean };
  activeGmId(): string | undefined;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  worldTime(): number;
  createId(): string;
  now(): number;
  emit(event: WitchIronEvent): void;
}
const NEED_IDS = new Set<NeedId>(["air", "water", "food", "sleep", "light"]);
const CONDITION_IDS = new Set<RatedConditionId>(["aflame", "bleed", "blind", "deaf", "entangle", "fatigue", "helpless", "pain", "poison", "stress", "stun", "trauma"]);

export async function executeNeedsCommand(command: NeedsCommand, environment: NeedsCommandEnvironment): Promise<CommandResult> {
  try {
    const record = command as NeedsCommand & Record<string, unknown>; const user = environment.user();
    if (environment.activeGmId() === undefined) throw new Error("No active GM is available to validate this Need command.");
    const actorUuid = text(record.actorUuid, "Actor UUID"); const actor = await environment.resolveActor(actorUuid);
    if (!actor) throw new Error("ACTOR_NOT_FOUND");
    const owner = user.isGM || actor.testUserPermission?.(user as any, "OWNER") === true;
    const gmOnly = command.type === "needs.configure" || command.type === "needs.reconcile" || command.type === "needs.reset";
    if ((gmOnly && !user.isGM) || (!gmOnly && !owner)) throw new Error("NEEDS_PERMISSION_DENIED");
    const at = environment.worldTime();
    let state = normalizeSurvivalState(actor.system.survival, actor.uuid, String(actor.type ?? ""), at);
    const hash = commandHash(command); const replay = state.receipts.find((entry) => entry.commandId === command.commandId);
    if (replay) { if (replay.commandHash !== hash) throw new Error("COMMAND_ID_CONFLICT"); return { ok: true, commandType: command.type, data: structuredClone(replay.result), events: [] }; }
    if (record.expectedRevision !== state.revision) throw new Error("STALE_REVISION");
    const needId = need(record.needId); const before = state.revision; const additional: AppliedEffectContribution[] = []; let payload: Record<string, unknown> = { actorUuid, needId };

    if (command.type === "needs.configure") {
      const mode = trackingMode(record.trackingMode); state = setNeedTracking(state, needId, mode, integer(record.anchorTime ?? at, "Initialization anchor")); payload = { ...payload, mode, anchorTime: state.needs[needId].deprivationStartedAt ?? null };
    } else if (command.type === "needs.advance") {
      const advanced = advanceNeedStage(state, needId); state = advanced.state; const stage = advanced.stage;
      if (stage.consequence.kind === "conditions") for (let index = 0; index < (stage.consequence.conditions?.length ?? 0); index += 1) {
        const value = stage.consequence.conditions![index]!; if (!CONDITION_IDS.has(value.conditionId as RatedConditionId)) throw new Error("UNKNOWN_NEED_CONDITION");
        additional.push(conditionContribution(actor.uuid, stage.id, value.conditionId as RatedConditionId, value.rating, index, at, user.id));
      } else if (stage.consequence.kind === "death") additional.push(mortalContribution(actor.uuid, stage.id, at));
      payload = { ...payload, stageId: stage.id, stage: stage.rank };
    } else if (command.type === "needs.fulfill" || command.type === "needs.reset") {
      const sourceMode = command.type === "needs.reset" ? "gmAttested" : source(record.sourceMode ?? (user.isGM ? "gmAttested" : "environment"));
      state = fulfillNeed(state, needId, at); state.needs[needId].sourceMode = sourceMode; payload = { ...payload, sourceMode, stage: 0, ...(command.type === "needs.reset" ? { reason: text(record.reason, "Reset reason") } : {}) };
    } else if (command.type === "needs.exposure.start" || command.type === "needs.exposure.end") {
      throw new Error("Need exposure tracking has been replaced by Increase Stage, Fulfill, and Reset.");
    } else if (command.type === "needs.choice.resolve") {
      const pending = state.needs[needId].pendingChoiceId; if (!pending) throw new Error("NEED_CHOICE_NOT_PENDING");
      const selection = text(record.selection, "Choice");
      if (selection === "stress") additional.push(conditionContribution(actor.uuid, pending, "stress", 3, 0, at, user.id));
      else if (pending === "sleep.major.corpse-like" && selection === "sleep") { state.needs[needId].lockedReduction = true; state.needs[needId].forcedCommitment = { kind: "sleep", startedAt: at, requiredSeconds: 43_200 }; }
      else if (pending === "light.major.pitch-black" && selection === "hide") { state.needs[needId].lockedReduction = true; state.needs[needId].forcedCommitment = { kind: "hide", startedAt: at, requiredSeconds: 172_800 }; }
      else throw new Error("NEED_CHOICE_INVALID");
      state.needs[needId].appliedStageIds.push(pending); delete state.needs[needId].pendingChoiceId; state.revision += 1; payload = { ...payload, stageId: pending, selection };
    } else if (command.type === "needs.reconcile") {
      const stages = reconcileNeedStages(state, at).filter((stage) => stage.needId === needId);
      for (const stage of stages) {
        if (stage.consequence.kind === "choice") { state.needs[stage.needId].pendingChoiceId = stage.id; }
        else if (stage.consequence.kind === "conditions") for (let index = 0; index < (stage.consequence.conditions?.length ?? 0); index += 1) {
          const value = stage.consequence.conditions![index]!; if (!CONDITION_IDS.has(value.conditionId as RatedConditionId)) throw new Error("UNKNOWN_NEED_CONDITION");
          additional.push(conditionContribution(actor.uuid, stage.id, value.conditionId as RatedConditionId, value.rating, index, at, user.id));
        } else additional.push(mortalContribution(actor.uuid, stage.id, at));
        if (stage.consequence.kind !== "choice") state.needs[stage.needId].appliedStageIds.push(stage.id);
        state.needs[stage.needId].currentStage = Math.max(state.needs[stage.needId].currentStage, stage.rank) as 0 | 1 | 2 | 3;
      }
      state.revision += 1; payload = { ...payload, stageIds: stages.map((entry) => entry.id) };
    } else throw new Error("UNKNOWN_NEEDS_COMMAND");

    const now = environment.now(); const event: WorldDomainEventV1 = freeze({ eventId: environment.createId(), schemaVersion: 1, type: `${command.type}.completed`, revisionBefore: before, revisionAfter: state.revision, commandId: command.commandId, userId: user.id, timestamp: now, payload: freeze(payload) });
    const result = freeze({ actorUuid, revision: state.revision, need: structuredClone(state.needs[needId]), contributionIds: additional.map((entry) => entry.id) });
    const receipt: WorldCommandReceiptV1 = freeze({ commandId: command.commandId, commandHash: hash, commandType: command.type, previousRevision: before, resultingRevision: state.revision, status: "completed", createdAt: now, completedAt: now, eventIds: [event.eventId], result });
    state.events.push(event); state.receipts.push(receipt);
    const resolutionKind = worldResolutionKind(command.type);
    if (resolutionKind) (state.resolutionRecords ??= []).push(createWorldResolution({ id: environment.createId(), kind: resolutionKind, stateId: `${actor.uuid}:${needId}`, expectedRevision: before, stateRevision: state.revision, status: "completed", resultCode: command.type, command, userId: user.id, now, actorUuids: [actor.uuid], providerResolutionIds: typeof record.sourceResolutionId === "string" ? [record.sourceResolutionId] : [], eventIds: [event.eventId], receiptIds: [command.commandId] }));
    if (additional.length) {
      const effects = readActorEffectState(actor); effects.manualContributions.push(...additional);
      const reconciled = reconcileActorEffectState(actor, effects, true);
      await actor.update({ "system.survival": structuredClone(state), "system.effects": structuredClone(reconciled.state), "system.conditions": structuredClone(reconciled.conditions) });
    } else await actor.update({ "system.survival": structuredClone(state) });
    const systemEvent = freeze({ id: event.eventId, type: event.type, timestamp: event.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: event.revisionAfter, actingUserId: event.userId, payload: event.payload }); environment.emit(systemEvent);
    return { ok: true, commandType: command.type, data: result, events: [systemEvent] };
  } catch (error) { return { ok: false, commandType: command.type, error: error instanceof Error ? error.message : String(error), events: [] }; }
}

function conditionContribution(actorUuid: string, stageId: string, id: RatedConditionId, rating: number, index: number, at: number, userId: string): AppliedEffectContribution { return { id: `need:${actorUuid}:${stageId}:${at}:${index}`, sourceUuid: `NeedStage.${actorUuid}.${stageId}`, sourceType: "manual", effectIndex: index, lifecycle: "active", occurredAt: at, manualSource: { kind: "gmManual", label: `Need: ${stageId}`, sourceUuid: `NeedStage.${actorUuid}.${stageId}`, authoredByUserId: userId, reversible: false }, effect: { effectIndex: index, definition: { type: "ratedCondition", conditionId: id, rating }, targetInstanceIds: [], resolution: "resolved" } }; }
function mortalContribution(actorUuid: string, stageId: string, at: number): AppliedEffectContribution { return { id: `need:${actorUuid}:${stageId}:${at}:death`, sourceUuid: `NeedStage.${actorUuid}.${stageId}`, sourceType: "manual", effectIndex: 0, lifecycle: "active", occurredAt: at, manualSource: { kind: "gmManual", label: `Need: ${stageId}`, sourceUuid: `NeedStage.${actorUuid}.${stageId}`, authoredByUserId: "system", reversible: false }, effect: { effectIndex: 0, definition: { type: "mortalResult", result: "dead" }, targetInstanceIds: [], resolution: "resolved" } }; }
function need(value: unknown): NeedId { const result = String(value); if (!NEED_IDS.has(result as NeedId)) throw new Error("UNKNOWN_NEED"); return result as NeedId; }
function trackingMode(value: unknown): NeedTrackingMode { const result = String(value); if (!["active", "suspended", "exempt"].includes(result)) throw new Error("UNKNOWN_NEED_TRACKING_MODE"); return result as NeedTrackingMode; }
function source(value: unknown): NonNullable<ActorSurvivalStateV1["needs"][NeedId]["sourceMode"]> { const result = String(value); if (!["inventory", "environment", "gmAttested", "combat", "terrain", "storm", "migration"].includes(result)) throw new Error("UNKNOWN_NEED_SOURCE"); return result as any; }
function text(value: unknown, label: string): string { if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`); return value.trim(); }
function integer(value: unknown, label: string): number { if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error(`${label} must be a non-negative integer.`); return Number(value); }
function commandHash(value: unknown): string { return fnv1a(stable(value)); } function stable(value: unknown): string { if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`; if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stable(nested)}`).join(",")}}`; return JSON.stringify(value); } function fnv1a(value: string): string { let hash = 0x811c9dc5; for (let index = 0; index < value.length; index += 1) { hash ^= value.charCodeAt(index); hash = Math.imul(hash, 0x01000193); } return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`; }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
