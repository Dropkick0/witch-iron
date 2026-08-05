import {
  WITCH_IRON_API_VERSION, type CampaignCommandReceiptV1, type CampaignEventV1, type CampaignStateV1,
  type CommandResult, type WitchIronEvent, type WorldCommand, type WorldTimeTransactionV1,
} from "@witch-iron/contracts";
import { campaignClock, normalizeCampaignState } from "./campaign-state.ts";
import { durationSeconds, enumerateTimeCheckpoints, validateWorldTimeInstant, worldTimeAt } from "./world-time.ts";
import { createWorldResolution, worldResolutionKind } from "./world-resolution.ts";

type TimeCommand = WorldCommand & { type: `campaign.time.${string}` | `worldTime.${string}` };
export interface WorldTimeCommandEnvironment {
  user(): { id: string; isGM: boolean };
  activeGmId(): string | undefined;
  read(): unknown;
  write(state: CampaignStateV1): Promise<void>;
  createId(): string;
  now(): number;
  emit(event: WitchIronEvent): void;
  additionalCheckpoints?(from: number, to: number): readonly Readonly<{ id: string; totalSeconds: number }>[];
  validateProviderResolution?(resolutionId: string): Promise<boolean>;
  processCheckpoint?(request: {
    checkpointId: string; checkpointAt: number; transaction: Readonly<WorldTimeTransactionV1>;
    providerResolutionIds: readonly string[];
    campaignState: Readonly<CampaignStateV1>;
  }): Promise<{ completed: boolean; resolutionIds?: readonly string[]; pendingLabels?: readonly string[]; campaignState?: CampaignStateV1; compensated?: boolean; needsRecovery?: boolean; recoveryReason?: string }>;
}

export async function executeWorldTimeCommand(command: TimeCommand, environment: WorldTimeCommandEnvironment): Promise<CommandResult> {
  try {
    const user = environment.user();
    if (!user.isGM || environment.activeGmId() !== user.id) throw new Error("Only the deterministic active GM may change World Time.");
    const state = normalizeCampaignState(environment.read());
    if (!state.worldTime) throw new Error("WORLD_TIME_NOT_CONFIGURED");
    const hash = commandHash(command);
    const replay = state.receipts.find((entry) => entry.commandId === command.commandId);
    if (replay) {
      if (replay.commandHash !== hash) throw new Error("COMMAND_ID_CONFLICT");
      if (replay.status === "completed") return { ok: true, commandType: command.type, data: structuredClone(replay.result), events: [] };
      throw new Error("WORLD_TIME_COMMAND_REQUIRES_RECOVERY");
    }
    if (command.expectedRevision !== state.revision) throw new Error("STALE_REVISION");
    const before = state.revision;
    const now = environment.now();
    let next = structuredClone(state);
    let worldTime = next.worldTime!;
    let payload!: Readonly<Record<string, unknown>>;
    let result!: Readonly<Record<string, unknown>>;
    let eventType!: string;
    let resolutionStatus: "prepared" | "completed" | "compensated" | "needsRecovery" = "completed";

    if (command.type === "campaign.time.prepareAdvance" || command.type === "worldTime.prepareAdvance") {
      if (state.worldTime.transactions.some((entry) => !["completed", "compensated", "cancelled"].includes(entry.status))) throw new Error("WORLD_TIME_TRANSACTION_ALREADY_ACTIVE");
      const seconds = durationSeconds(command.amount, command.unit);
      const allowedByPrecision = state.worldTime.instant.precision === "minute"
        || (state.worldTime.instant.precision === "day" && !["round", "minute", "hour"].includes(command.unit))
        || (state.worldTime.instant.precision === "season" && ["season", "year"].includes(command.unit));
      if (!allowedByPrecision) throw new Error("WORLD_TIME_PRECISION_CONFIGURATION_REQUIRED");
      const target = worldTimeAt(state.worldTime.instant.totalSeconds + seconds, state.worldTime.instant.precision);
      const checkpoints = [...enumerateTimeCheckpoints(state.worldTime.instant.totalSeconds, target.totalSeconds, state.campaignId).map((entry) => ({ id: entry.id, totalSeconds: entry.at })), ...(environment.additionalCheckpoints?.(state.worldTime.instant.totalSeconds, target.totalSeconds) ?? [])]
        .filter((entry, index, values) => values.findIndex((candidate) => candidate.id === entry.id) === index)
        .sort((left, right) => left.totalSeconds - right.totalSeconds || left.id.localeCompare(right.id));
      const transaction: WorldTimeTransactionV1 = freeze({
        transactionId: environment.createId(), revision: 0, status: checkpoints.length ? "awaitingInput" : "prepared", commandId: command.commandId,
        requestedSeconds: seconds, from: state.worldTime.instant, to: target, preparedCampaignRevision: state.revision,
        checkpointPlan: checkpoints.map((entry) => ({ checkpointId: entry.id, atTotalSeconds: entry.totalSeconds })), checkpointIds: checkpoints.map((entry) => entry.id),
        pendingCheckpointIds: checkpoints.map((entry) => entry.id), completedCheckpointIds: [], checkpointResolutionIds: [], pendingInputLabels: [], createdAt: now, updatedAt: now,
        ...(command.publicNote?.trim() ? { publicNote: command.publicNote.trim() } : {}),
      });
      worldTime.transactions.push(transaction);
      worldTime.revision += 1;
      payload = freeze({ transactionId: transaction.transactionId, requestedSeconds: seconds, checkpointIds: [...transaction.checkpointIds] });
      result = freeze({ transaction }); eventType = "worldTime.advancePrepared";
    } else if (command.type === "campaign.time.continue" || command.type === "worldTime.continue") {
      let transaction = requireTransaction(next, command.transactionId);
      if (!["prepared", "awaitingInput", "committing"].includes(transaction.status)) throw new Error("WORLD_TIME_TRANSACTION_NOT_CONTINUABLE");
      for (const resolutionId of [...new Set(command.providerResolutionIds ?? [])]) {
        if (!environment.validateProviderResolution || !await environment.validateProviderResolution(resolutionId)) throw new Error(`WORLD_TIME_PROVIDER_RESOLUTION_INVALID:${resolutionId}`);
      }
      const checkpointId = transaction.pendingCheckpointIds[0];
      let completedCheckpointId: string | undefined;
      let awaitingCheckpointInput = false;
      if (checkpointId) {
        const checkpointSeconds = checkpointAbsoluteSeconds(checkpointId, transaction.from.totalSeconds, transaction.to.totalSeconds);
        let processed: Awaited<ReturnType<NonNullable<WorldTimeCommandEnvironment["processCheckpoint"]>>>;
        try {
          processed = environment.processCheckpoint
            ? await environment.processCheckpoint({ checkpointId, checkpointAt: checkpointSeconds, transaction: structuredClone(transaction), providerResolutionIds: command.providerResolutionIds ?? [], campaignState: structuredClone(next) })
            : { completed: true, resolutionIds: command.providerResolutionIds ?? [], pendingLabels: [] };
        } catch (error) {
          processed = { completed: false, needsRecovery: true, recoveryReason: error instanceof Error ? error.message : String(error), pendingLabels: ["Checkpoint recovery is required."] };
        }
        if (processed.campaignState) { next = structuredClone(processed.campaignState); worldTime = next.worldTime!; transaction = requireTransaction(next, command.transactionId); }
        transaction.revision += 1; transaction.updatedAt = now;
        transaction.pendingInputLabels = [...new Set(processed.pendingLabels ?? [])];
        if (processed.compensated || processed.needsRecovery) {
          transaction.status = processed.compensated ? "compensated" : "needsRecovery";
          transaction.recoveryReason = processed.recoveryReason ?? "Checkpoint mutation did not complete.";
          resolutionStatus = processed.compensated ? "compensated" : "needsRecovery";
          awaitingCheckpointInput = true;
          payload = freeze({ transactionId: transaction.transactionId, checkpointId, status: transaction.status });
          result = freeze({ transaction }); eventType = processed.compensated ? "worldTime.checkpointCompensated" : "worldTime.checkpointNeedsRecovery";
        } else if (!processed.completed) {
          transaction.status = "awaitingInput"; resolutionStatus = "prepared"; awaitingCheckpointInput = true;
          payload = freeze({ transactionId: transaction.transactionId, checkpointId, pendingInputLabels: [...transaction.pendingInputLabels] });
          result = freeze({ transaction }); eventType = "worldTime.checkpointAwaitingInput";
        } else {
          completedCheckpointId = transaction.pendingCheckpointIds.shift();
          transaction.completedCheckpointIds ??= []; transaction.completedCheckpointIds.push(checkpointId);
          transaction.checkpointResolutionIds ??= []; transaction.checkpointResolutionIds.push(...new Set(processed.resolutionIds ?? []));
          transaction.pendingInputLabels = [];
          worldTime.instant = worldTimeAt(checkpointSeconds, transaction.to.precision);
          next.year = worldTime.instant.year; next.season = worldTime.instant.season;
        }
      } else {
        transaction.revision += 1; transaction.updatedAt = now;
      }
      if (!awaitingCheckpointInput) {
        if (transaction.pendingCheckpointIds.length) transaction.status = "awaitingInput";
        else {
          transaction.status = "completed"; worldTime.instant = transaction.to;
          next.year = transaction.to.year; next.season = transaction.to.season; next.needsConfiguration = false;
          if (next.phase === "unconfigured") next.phase = "betweenAdventures";
        }
        payload = freeze({ transactionId: transaction.transactionId, ...(completedCheckpointId ? { completedCheckpointId } : {}), remainingCheckpointIds: [...transaction.pendingCheckpointIds], clock: worldTime.instant });
        result = freeze({ transaction }); eventType = transaction.status === "completed" ? "worldTime.advanceCompleted" : "worldTime.checkpointCompleted";
      }
      worldTime.revision += 1;
    } else if (command.type === "campaign.time.cancel" || command.type === "worldTime.cancel") {
      const transaction = requireTransaction(next, command.transactionId);
      if (["completed", "compensated", "cancelled"].includes(transaction.status)) throw new Error("WORLD_TIME_TRANSACTION_TERMINAL");
      transaction.status = "cancelled"; transaction.reason = requiredReason(command.reason); transaction.revision += 1; transaction.updatedAt = now;
      worldTime.revision += 1; payload = freeze({ transactionId: transaction.transactionId }); result = freeze({ transaction }); eventType = "worldTime.advanceCancelled";
    } else if (command.type === "campaign.time.correct" || command.type === "worldTime.correct") {
      if (!validateWorldTimeInstant(command.instant)) throw new Error("INVALID_WORLD_TIME_INSTANT");
      const reason = requiredReason(command.reason); const old = worldTime.instant;
      worldTime.instant = structuredClone(command.instant); worldTime.revision += 1; next.year = command.instant.year; next.season = command.instant.season; next.needsConfiguration = false;
      if (next.phase === "unconfigured") next.phase = "betweenAdventures";
      payload = freeze({ before: old, after: command.instant }); result = freeze({ clock: command.instant }); eventType = "worldTime.corrected";
      void reason;
    } else if (command.type === "campaign.time.configurePrecision" || command.type === "worldTime.configurePrecision") {
      const reason = requiredReason(command.reason); const old = worldTime.instant;
      if (command.precision === "season" && (old.totalSeconds % durationSeconds(1, "season")) !== 0) throw new Error("SEASON_PRECISION_REQUIRES_SEASON_BOUNDARY");
      if (command.precision === "day" && old.secondOfDay !== 0) throw new Error("DAY_PRECISION_REQUIRES_DAY_BOUNDARY");
      worldTime.instant = worldTimeAt(old.totalSeconds, command.precision); worldTime.revision += 1;
      payload = freeze({ before: old.precision, after: command.precision }); result = freeze({ clock: worldTime.instant }); eventType = "worldTime.precisionConfigured";
      void reason;
    } else if (command.type === "campaign.time.recover" || command.type === "worldTime.recover") {
      const transaction = requireTransaction(next, command.transactionId);
      if (transaction.status !== "needsRecovery") throw new Error("WORLD_TIME_TRANSACTION_DOES_NOT_REQUIRE_RECOVERY");
      transaction.recoveryReason = requiredReason(command.reason); transaction.status = "awaitingInput"; transaction.revision += 1; transaction.updatedAt = now;
      worldTime.revision += 1; payload = freeze({ transactionId: transaction.transactionId }); result = freeze({ transaction }); eventType = "worldTime.recovered";
    } else throw new Error("UNKNOWN_WORLD_TIME_COMMAND");

    const commitBefore = next.revision;
    next.revision = commitBefore + 1;
    const event: CampaignEventV1 = freeze({
      eventId: environment.createId(), schemaVersion: 1, type: eventType, campaignId: state.campaignId, revisionBefore: commitBefore, revisionAfter: next.revision,
      commandId: command.commandId, userId: user.id, timestamp: now, payload,
      ...("reason" in command ? { gmAuditNote: String(command.reason).trim() } : {}),
      ...("publicNote" in command && typeof command.publicNote === "string" && command.publicNote.trim() ? { publicNote: command.publicNote.trim() } : {}),
    });
    const receipt: CampaignCommandReceiptV1 = freeze({ commandId: command.commandId, commandHash: hash, commandType: command.type, previousRevision: before, resultingRevision: next.revision, status: "completed", createdAt: now, completedAt: now, eventIds: [event.eventId], result });
    next.events.push(event); next.receipts.push(receipt);
    const resolutionKind = worldResolutionKind(command.type);
    if (resolutionKind) (worldTime.resolutionRecords ??= []).push(createWorldResolution({ id: environment.createId(), kind: resolutionKind, stateId: (result.transaction as WorldTimeTransactionV1 | undefined)?.transactionId ?? state.campaignId, expectedRevision: before, stateRevision: worldTime.revision, status: resolutionStatus, resultCode: eventType, command, userId: user.id, now, ...((command.type === "campaign.time.continue" || command.type === "worldTime.continue") && command.providerResolutionIds ? { providerResolutionIds: command.providerResolutionIds } : {}), eventIds: [event.eventId], receiptIds: [command.commandId] }));
    await environment.write(next);
    const systemEvent = freeze({ id: event.eventId, type: event.type, timestamp: event.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: event.revisionAfter, actingUserId: event.userId, payload: event.payload });
    environment.emit(systemEvent);
    return { ok: true, commandType: command.type, data: result, events: [systemEvent] };
  } catch (error) {
    return { ok: false, commandType: command.type, error: error instanceof Error ? error.message : String(error), events: [] };
  }
}

function requireTransaction(state: CampaignStateV1, id: string): WorldTimeTransactionV1 {
  const value = state.worldTime?.transactions.find((entry) => entry.transactionId === id);
  if (!value) throw new Error("WORLD_TIME_TRANSACTION_NOT_FOUND");
  return value;
}
function requiredReason(value: string): string { const result = value.trim(); if (!result) throw new Error("An audit reason is required."); return result; }
function checkpointAbsoluteSeconds(checkpointId: string, from: number, to: number): number {
  const [kind, , indexText] = checkpointId.split(":"); const index = Number(indexText);
  const unit = kind === "hour" ? "hour" : kind === "night" ? "day" : kind === "season" ? "season" : kind === "year" ? "year" : undefined;
  const value = kind === "storm" ? index : unit ? index * durationSeconds(1, unit) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < 1) throw new Error("WORLD_TIME_CHECKPOINT_ID_INVALID");
  if (value <= from || value > to) throw new Error("WORLD_TIME_CHECKPOINT_OUT_OF_RANGE");
  return value;
}
function commandHash(command: TimeCommand): string { return fnv1a(stable(command)); }
function stable(value: unknown): string { if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`; if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stable(nested)}`).join(",")}}`; return JSON.stringify(value); }
function fnv1a(value: string): string { let hash = 0x811c9dc5; for (let index = 0; index < value.length; index += 1) { hash ^= value.charCodeAt(index); hash = Math.imul(hash, 0x01000193); } return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`; }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
