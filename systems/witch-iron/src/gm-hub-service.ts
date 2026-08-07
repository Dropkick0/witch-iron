import {
  HIT_LOCATIONS,
  WITCH_IRON_API_VERSION,
  type CommandResult,
  type GmHubBatchExecuteCommand,
  type GmHubBatchRecoverCommand,
  type GmHubBatchTargetV1,
  type GmHubBatchV1,
  type GmHubCommand,
  type GmHubEventV1,
  type GmHubHistoryEntryV1,
  type GmHubHistoryFiltersV1,
  type GmHubPreviewPrepareCommand,
  type GmHubPreviewV1,
  type GmHubProviderId,
  type GmHubProcedureRequestV1,
  type GmHubRandomReceiptV1,
  type GmHubResolvedTargetV1,
  type GmHubRevisionSetV1,
  type GmHubTargetPlanV1,
  type GmHubTargetQueryV1,
  type GmHubWorldStateV1,
  type WitchIronCommand,
  type WitchIronEvent,
  type WitchIronGmHubApiV1,
} from "@witch-iron/contracts";
import {
  CANONICAL_INJURY_REGISTRY,
  injurySeverity,
  mobAttacks,
  mobScale,
  resolveCheck,
  resolveCombatDamage,
  resolveMobDamage,
  resolveQuarrel,
  resolveWeaponQualities,
  unsupportedWeaponQualityIds,
} from "@witch-iron/rules";
import { assembleCheck, previewCheck } from "./check-builder.ts";
import { buildActorCombatProfile } from "./combat-profile.ts";
import { equipmentSourceRevision } from "./commands.ts";
import { readActorEffectState } from "./effect-state.ts";
import { gmHubProcedureRegistry, gmHubProvider } from "./gm-hub-registry.ts";
import {
  ensureGmHubStore,
  locateGmHubStore,
  readGmHubStore,
  writeGmHubStore,
  type GmHubStoreDocument,
  type GmHubStoreEnvironment,
} from "./gm-hub-store.ts";
import {
  resolveGmHubTargets,
  sampleGmHubTargets,
  type GmHubTargetEnvironment,
} from "./gm-hub-targets.ts";
import { normalizeMobState } from "./mob-state.ts";

export interface GmHubServiceEnvironment {
  user(): { id: string; isGM: boolean };
  executingUserId(): string;
  activeGmId(): string | undefined;
  now(): number;
  random(): number;
  createId(): string;
  store: GmHubStoreEnvironment;
  targets: GmHubTargetEnvironment;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveItem(uuid: string): Promise<FoundryItemDocument | null>;
  resolveMessage(uuid: string): Promise<FoundryChatMessageDocument | null>;
  executeDomain(command: WitchIronCommand): Promise<CommandResult>;
  postPresentation(data: Record<string, unknown>): Promise<{ uuid: string }>;
  emit(event: WitchIronEvent): void;
}

export function createGmHubService(environment: GmHubServiceEnvironment): WitchIronGmHubApiV1 & {
  executeCommand(command: GmHubCommand): Promise<CommandResult>;
} {
  return {
    async getAvailability() {
      const activeGmUserId = environment.activeGmId();
      if (!environment.user().isGM) return freeze({ available: false, reason: "Foundry GM permission required.", ...(activeGmUserId ? { activeGmUserId } : {}) });
      if (!activeGmUserId) return freeze({ available: false, reason: "An active GM is required." });
      try {
        const store = activeGmUserId === environment.executingUserId()
          ? await ensureGmHubStore(environment.store)
          : locateGmHubStore(environment.store.journals());
        if (!store) return freeze({ available: false, reason: "The active GM has not initialized the Operations Hub.", activeGmUserId });
        return freeze({ available: true, activeGmUserId, hubRevision: readGmHubStore(store).revision });
      } catch (error) {
        return freeze({ available: false, reason: message(error), ...(activeGmUserId ? { activeGmUserId } : {}) });
      }
    },
    async getProcedureRegistry() { requireGm(environment); return gmHubProcedureRegistry(); },
    async resolveTargets(query) {
      requireGm(environment);
      return freeze(await resolveGmHubTargets(query, environment.targets));
    },
    async preview(command) { return executeAndEmit(command, environment) as Promise<CommandResult<GmHubPreviewV1>>; },
    async execute(command) { return executeAndEmit(command, environment) as Promise<CommandResult<GmHubBatchV1>>; },
    async recover(command) { return executeAndEmit(command, environment) as Promise<CommandResult<GmHubBatchV1>>; },
    async getHistory(filters = {}) {
      requireGm(environment);
      const state = await stateFor(environment);
      return freeze(projectHistory(state, filters, environment));
    },
    async getPresets() {
      requireGm(environment);
      const userId = environment.user().id;
      const state = await stateFor(environment);
      return freeze(state.presets.filter((value) => value.ownerUserId === userId || value.visibility === "allGms"));
    },
    async getSavedGroups() {
      requireGm(environment);
      const userId = environment.user().id;
      const state = await stateFor(environment);
      return freeze(state.savedGroups.filter((value) => value.ownerUserId === userId || value.visibility === "allGms"));
    },
    async executeCommand(command) { return executeAndEmit(command, environment); },
  };
}

async function executeAndEmit(command: GmHubCommand, environment: GmHubServiceEnvironment): Promise<CommandResult> {
  const result = await executeHub(command, environment);
  for (const event of result.events) environment.emit(event);
  return result;
}

export async function executeHub(command: GmHubCommand, environment: GmHubServiceEnvironment): Promise<CommandResult> {
  try {
    requireActiveGm(environment);
    const store = await ensureGmHubStore(environment.store);
    const state = readGmHubStore(store);
    if (command.type === "gmHub.preview.prepare" && state.events.some((event) => event.commandId === command.commandId && event.type === "gmHub.previewPrepared")) {
      return await preparePreview(command, store, state, environment);
    }
    if (command.type === "gmHub.batch.execute") {
      const prior = state.batches.find((value) => value.commandId === command.commandId);
      if (prior) {
        if (prior.commandHash !== stableHash(command)) throw new Error("COMMAND_ID_REUSE_CONFLICT");
        return ok(command.type, prior);
      }
    }
    if (command.expectedHubRevision !== state.revision) throw new Error("GM_HUB_REVISION_CONFLICT");
    switch (command.type) {
      case "gmHub.preview.prepare": return await preparePreview(command, store, state, environment);
      case "gmHub.preview.cancel": return await cancelPreview(command, store, state, environment);
      case "gmHub.batch.execute": return await executeBatch(command, store, state, environment);
      case "gmHub.batch.recover": return await recoverBatch(command, store, state, environment);
      case "gmHub.preset.save": return await savePreset(command, store, state, environment);
      case "gmHub.preset.delete": return await deletePreset(command, store, state, environment);
      case "gmHub.savedGroup.save": return await saveGroup(command, store, state, environment);
      case "gmHub.savedGroup.delete": return await deleteGroup(command, store, state, environment);
    }
  } catch (error) {
    return { ok: false, commandType: command.type, error: message(error), events: [] };
  }
}

async function preparePreview(
  command: GmHubPreviewPrepareCommand,
  store: GmHubStoreDocument,
  state: GmHubWorldStateV1,
  environment: GmHubServiceEnvironment,
): Promise<CommandResult<GmHubPreviewV1>> {
  const provider = gmHubProvider(command.providerId);
  if (!provider.availability.enabled) throw new Error(provider.availability.reason ?? "GM_HUB_PROVIDER_DISABLED");
  if (provider.id !== procedureProviderId(command.procedureRequest)) throw new Error("GM_HUB_PROVIDER_REQUEST_MISMATCH");
  validateProcedure(command.procedureRequest, command.overrides, provider.supportsGmOverride);
  const commandHash = stableHash(command);
  const requestHash = stableHash({
    providerId: command.providerId, targetQuery: command.targetQuery, procedureRequest: command.procedureRequest,
    overrides: command.overrides, presentationPolicy: command.presentationPolicy,
  });
  const replayEvent = state.events.find((event) => event.commandId === command.commandId && event.type === "gmHub.previewPrepared");
  if (replayEvent) {
    if (replayEvent.payload.commandHash !== commandHash) throw new Error("COMMAND_ID_REUSE_CONFLICT");
    const replay = state.previews.find((preview) => preview.previewId === replayEvent.previewId);
    if (replay) return ok(command.type, replay);
  }
  const resolution = await resolveGmHubTargets(command.targetQuery, environment.targets);
  let targets = resolution.eligible;
  const reusedPreview = command.reuseRandomReceiptsFromPreviewId
    ? state.previews.find((value) => value.previewId === command.reuseRandomReceiptsFromPreviewId)
    : undefined;
  if (command.reuseRandomReceiptsFromPreviewId && !reusedPreview) throw new Error("GM_HUB_RANDOM_RECEIPT_SOURCE_MISSING");
  if (reusedPreview && reusedPreview.requestHash !== requestHash) throw new Error("GM_HUB_RANDOM_RECEIPT_REQUEST_MISMATCH");
  const randomReceipts: GmHubRandomReceiptV1[] = structuredClone(reusedPreview?.randomReceipts ?? []);
  if (command.targetQuery.mode === "randomPlayerCharacters") {
    const reused = randomReceipts.find((value) => value.kind === "targetSelection");
    if (reused) {
      const selected = new Set(reused.selectedOptionIds);
      targets = targets.filter((target) => selected.has(target.targetId));
    } else {
      const sampled = sampleGmHubTargets(targets, command.targetQuery.randomCount ?? 0, environment.random);
      randomReceipts.push({
        receiptId: environment.createId(), kind: "targetSelection", policy: "shared",
        targetIds: sampled.selected.map((value) => value.targetId), algorithm: "sampleWithoutReplacement-v1",
        eligibleOptionIds: targets.map((value) => value.targetId), selectedOptionIds: sampled.selected.map((value) => value.targetId),
        rolls: sampled.rolls, recordedAt: environment.now(),
      });
      targets = sampled.selected;
    }
  }
  if (!targets.length) throw new Error("GM_HUB_NO_ELIGIBLE_TARGETS");
  validateCardinality(provider.id, targets, command.procedureRequest);
  const plans: GmHubTargetPlanV1[] = [];
  for (const target of targets) plans.push(await prepareTargetPlan(target, command.procedureRequest, command, randomReceipts, environment));
  const preparedAt = environment.now();
  const preview: GmHubPreviewV1 = {
    schemaVersion: 1, previewId: environment.createId(), revision: 1, state: "prepared",
    providerId: command.providerId, providerVersion: 1, requestHash,
    preparedByUserId: environment.user().id, preparedAt, targetQuery: structuredClone(command.targetQuery),
    targets: structuredClone(targets), exclusions: structuredClone(resolution.exclusions),
    randomReceipts, targetPlans: plans, warnings: plans.flatMap((plan) => plan.warnings),
    overrides: structuredClone(command.overrides),
    presentation: {
      title: provider.label,
      summary: `${provider.label} for ${targets.length} target${targets.length === 1 ? "" : "s"}.`,
      targetCount: targets.length,
      rows: plans.map((plan) => ({ actorUuid: plan.actorUuid, ...plan.expectedResult })),
      warnings: plans.flatMap((plan) => plan.warnings),
      gmModified: command.overrides.length > 0 || procedureHasGmModification(command.procedureRequest)
        || ("kind" in command.procedureRequest && command.procedureRequest.kind === "wear.correct")
        || ("mode" in command.procedureRequest && command.procedureRequest.mode === "finalNetDamage"),
    },
    presentationPolicy: command.presentationPolicy,
  };
  const event = hubEvent(environment, state.revision + 1, command.commandId, "gmHub.previewPrepared", { commandHash }, { previewId: preview.previewId });
  const persisted = await writeGmHubStore(store, state.revision, { ...state, previews: [...state.previews, preview], events: [...state.events, event] });
  return ok(command.type, preview, toEvent(event, persisted.revision));
}

async function cancelPreview(command: Extract<GmHubCommand, { type: "gmHub.preview.cancel" }>, store: GmHubStoreDocument, state: GmHubWorldStateV1, environment: GmHubServiceEnvironment): Promise<CommandResult> {
  const preview = state.previews.find((value) => value.previewId === command.previewId);
  if (!preview || preview.state !== "prepared") throw new Error("GM_HUB_PREVIEW_NOT_PREPARED");
  preview.state = "cancelled"; preview.revision += 1;
  const event = hubEvent(environment, state.revision + 1, command.commandId, "gmHub.previewCancelled", {}, { previewId: preview.previewId });
  await writeGmHubStore(store, state.revision, { ...state, events: [...state.events, event] });
  return ok(command.type, preview, toEvent(event, state.revision + 1));
}

async function executeBatch(
  command: GmHubBatchExecuteCommand,
  store: GmHubStoreDocument,
  state: GmHubWorldStateV1,
  environment: GmHubServiceEnvironment,
): Promise<CommandResult<GmHubBatchV1>> {
  const prior = state.batches.find((value) => value.commandId === command.commandId);
  if (prior) {
    if (prior.commandHash !== stableHash(command)) throw new Error("COMMAND_ID_REUSE_CONFLICT");
    return ok(command.type, prior);
  }
  const preview = state.previews.find((value) => value.previewId === command.previewId);
  if (!preview || preview.state !== "prepared" || preview.revision !== command.expectedPreviewRevision) throw new Error("GM_HUB_PREVIEW_STALE");
  await revalidatePreview(preview, environment);
  const now = environment.now();
  const batchReceipts = structuredClone(preview.randomReceipts);
  const executionPlans: GmHubTargetPlanV1[] = [];
  for (const plan of preview.targetPlans) executionPlans.push(materializeExecutionPlan(plan, batchReceipts, environment));
  const batch: GmHubBatchV1 = {
    schemaVersion: 1, batchId: environment.createId(), revision: 1, commandId: command.commandId,
    commandHash: stableHash(command), previewId: preview.previewId, providerId: preview.providerId,
    state: "committing", requestedByUserId: environment.user().id, executedByUserId: environment.executingUserId(),
    preparedAt: now, updatedAt: now, randomReceipts: batchReceipts,
    targets: executionPlans.map((plan, index) => ({
      index, targetId: plan.targetId, actorUuid: plan.actorUuid, state: "prepared",
      childCommandId: `${command.commandId}:${index}`, revisionsBefore: structuredClone(plan.revisions),
      eventIds: [], plan: structuredClone(plan),
    })),
    overrides: structuredClone(preview.overrides), presentationPolicy: preview.presentationPolicy,
    presentation: { state: preview.presentationPolicy === "auditOnly" ? "suppressed" : "pending" },
  };
  preview.state = "executed"; preview.revision += 1;
  let current = await writeGmHubStore(store, state.revision, {
    ...state, batches: [...state.batches, batch],
    events: [...state.events, hubEvent(environment, state.revision + 1, command.commandId, "gmHub.batchCommitting", {}, { batchId: batch.batchId, previewId: preview.previewId })],
  });
  const snapshots: ActorSnapshot[] = [];
  const snapshottedActorUuids = new Set<string>();
  let activeTargetIndex = -1;
  try {
    for (let index = 0; index < batch.targets.length; index += 1) {
      activeTargetIndex = index;
      const targetRecord = batch.targets[index]!;
      const plan = targetRecord.plan;
      const actor = await requiredActor(environment, plan.actorUuid);
      captureActorSnapshot(snapshots, snapshottedActorUuids, index, actor);
      markSnapshotTouched(snapshots, actor.uuid, index);
      const input = plan.normalizedInput as Record<string, unknown>;
      if (typeof input.attackerActorUuid === "string" && input.attackerActorUuid !== actor.uuid) {
        const attacker = await requiredActor(environment, input.attackerActorUuid);
        captureActorSnapshot(snapshots, snapshottedActorUuids, index, attacker);
        markSnapshotTouched(snapshots, attacker.uuid, index);
      }
      const result = await applyPlan(plan, targetRecord.childCommandId, batch.batchId, environment);
      if (!result.ok) throw new Error(result.error ?? "Domain command failed.");
      targetRecord.state = "applied";
      targetRecord.result = structuredClone(result.data);
      targetRecord.eventIds = result.events.map((event) => event.id);
      targetRecord.revisionsAfter = await revisionsFor(actor);
      for (const snapshot of snapshots) {
        snapshot.expectedRevisionAfter = (await revisionsFor(snapshot.actor)).actorSourceRevision;
      }
      batch.revision += 1; batch.updatedAt = environment.now();
      current = await appendBatchProgress(store, current, batch, hubEvent(environment, current.revision + 1, command.commandId, "gmHub.targetApplied", { index }, { batchId: batch.batchId, previewId: preview.previewId, targetId: targetRecord.targetId }));
    }
    batch.state = "completed"; batch.revision += 1; batch.updatedAt = environment.now();
    const finalEvents: GmHubEventV1[] = [];
    if (batch.presentation?.state === "pending") {
      try {
        const whisper = preview.presentationPolicy === "gmOnly"
          ? [...game.users].filter((user) => user.isGM).map((user) => user.id)
          : preview.presentationPolicy === "whisperAffectedOwners"
            ? await affectedOwnerIds(preview.targetPlans, environment)
            : undefined;
        const message = await environment.postPresentation({
          content: renderPresentation(preview, batch),
          ...(whisper ? { whisper } : {}),
          flags: { witchIron: { gmHubBatchId: batch.batchId } },
        });
        batch.presentation = { state: "posted", messageUuid: message.uuid };
        finalEvents.push(hubEvent(environment, current.revision + 1, command.commandId, "gmHub.presentationPosted", { messageUuid: message.uuid }, { batchId: batch.batchId, previewId: preview.previewId }));
      } catch (error) {
        batch.presentation = { state: "failed", error: message(error) };
        finalEvents.push(hubEvent(environment, current.revision + 1, command.commandId, "gmHub.presentationFailed", { error: message(error) }, { batchId: batch.batchId, previewId: preview.previewId }));
      }
    }
    const completedEvent = hubEvent(environment, current.revision + 1, command.commandId, "gmHub.batchCompleted", {}, { batchId: batch.batchId, previewId: preview.previewId });
    finalEvents.push(completedEvent);
    current = await appendBatchProgressEvents(store, current, batch, finalEvents);
    return {
      ok: true,
      commandType: command.type,
      data: freeze(structuredClone(batch)),
      events: finalEvents.map((event) => toEvent(event, current.revision)),
    };
  } catch (error) {
    batch.state = "compensating"; batch.error = { stage: "commit", message: message(error) };
    let recovery = false;
    for (let index = snapshots.length - 1; index >= 0; index -= 1) {
      const snapshot = snapshots[index]!;
      const target = batch.targets[snapshot.targetIndex]!;
      try {
        await compensateSnapshot(snapshot, snapshot.lastTouchedTargetIndex < activeTargetIndex);
        target.state = "compensated";
        target.compensation = { succeeded: true, documentUuids: [snapshot.actor.uuid], revisionBefore: target.revisionsAfter?.actorSourceRevision ?? target.revisionsBefore.actorSourceRevision, revisionAfter: (await revisionsFor(snapshot.actor)).actorSourceRevision, eventIds: [] };
      } catch (compensationError) {
        recovery = true;
        target.state = "needsRecovery";
        target.compensation = { succeeded: false, documentUuids: [snapshot.actor.uuid], revisionBefore: target.revisionsAfter?.actorSourceRevision ?? target.revisionsBefore.actorSourceRevision, eventIds: [], error: message(compensationError) };
      }
    }
    batch.state = recovery ? "needsRecovery" : "compensated";
    if (recovery) batch.recovery = {
      reason: "One or more inverse operations failed.",
      actions: batch.targets.filter((target) => target.state === "needsRecovery").map((target) => ({ actionId: environment.createId(), kind: "reconcileEffects", label: "Reconcile target effects", targetId: target.targetId, documentUuid: target.actorUuid })),
    };
    batch.revision += 1; batch.updatedAt = environment.now();
    current = await appendBatchProgress(store, current, batch, hubEvent(environment, current.revision + 1, command.commandId, recovery ? "gmHub.batchRecoveryRequired" : "gmHub.batchCompensated", { error: message(error) }, { batchId: batch.batchId, previewId: preview.previewId }));
    return { ok: false, commandType: command.type, error: message(error), data: batch, events: [] };
  }
}

async function recoverBatch(command: GmHubBatchRecoverCommand, store: GmHubStoreDocument, state: GmHubWorldStateV1, environment: GmHubServiceEnvironment): Promise<CommandResult<GmHubBatchV1>> {
  const batch = state.batches.find((value) => value.batchId === command.batchId);
  if (!batch || batch.state !== "needsRecovery" || batch.revision !== command.expectedBatchRevision || !batch.recovery) throw new Error("GM_HUB_RECOVERY_STALE");
  if (!command.reason.trim()) throw new Error("Recovery requires an audit reason.");
  const action = batch.recovery.actions.find((value) => value.actionId === command.recoveryActionId);
  if (!action) throw new Error("GM_HUB_RECOVERY_ACTION_UNKNOWN");
  if (action.kind === "reconcileEffects") {
    const actor = await requiredActor(environment, action.documentUuid);
    const result = await environment.executeDomain({ type: "anatomy.reconcile", commandId: `${command.commandId}:reconcile`, actorUuid: actor.uuid, expectedEffectRevision: readActorEffectState(actor).revision, reason: command.reason });
    if (!result.ok) throw new Error(result.error);
  }
  batch.recovery.resolvedActionId = action.actionId; batch.recovery.resolvedByUserId = environment.user().id; batch.recovery.resolvedAt = environment.now();
  batch.state = "compensated"; batch.revision += 1; batch.updatedAt = environment.now();
  const event = hubEvent(environment, state.revision + 1, command.commandId, "gmHub.batchRecovered", { reason: command.reason }, { batchId: batch.batchId });
  await writeGmHubStore(store, state.revision, { ...state, events: [...state.events, event] });
  return ok(command.type, batch, toEvent(event, state.revision + 1));
}

async function prepareTargetPlan(
  target: GmHubResolvedTargetV1,
  request: GmHubProcedureRequestV1,
  command: GmHubPreviewPrepareCommand,
  randomReceipts: GmHubRandomReceiptV1[],
  environment: GmHubServiceEnvironment,
): Promise<GmHubTargetPlanV1> {
  const actor = await requiredActor(environment, target.actorUuid);
  const procedure = request as any;
  const revisions = await revisionsFor(actor);
  const normalizedInput = structuredClone(request) as unknown as Record<string, unknown>;
  const expectedResult: Record<string, unknown> = {};
  const steps = [];
  const warnings: string[] = [];
  if (procedure.kind === "condition.apply") {
    if (!Number.isInteger(procedure.rating) || procedure.rating < 1) throw new Error("Condition rating must be a positive integer.");
    expectedResult.condition = { id: procedure.conditionId, rating: procedure.rating, ...(procedure.location ? { location: procedure.location } : {}) };
    steps.push({ id: "condition", label: `Apply ${procedure.conditionId} ${procedure.rating}` });
  } else if (procedure.kind === "condition.reduce") {
    if (!Number.isInteger(procedure.amount) || procedure.amount < 1) throw new Error("Condition reduction must be a positive integer.");
    steps.push({ id: "condition", label: `Reduce ${procedure.conditionId} by ${procedure.amount}` });
  } else if (procedure.kind === "wear.apply" || procedure.kind === "wear.correct") {
    const item = await requiredWearItem(environment, actor, procedure);
    if (item.type === "armor" && !procedure.location) throw new Error("Choose an Armor location.");
    if (item.type === "weapon" && procedure.location) throw new Error("Weapon Wear does not use a Hit Location.");
    normalizedInput.itemUuid = item.uuid;
    normalizedInput.itemName = item.name;
    normalizedInput.itemType = item.type;
    revisions.itemRevisions = [{ itemUuid: item.uuid, sourceRevision: equipmentSourceRevision(item) }];
    expectedResult.itemName = item.name;
    expectedResult.itemType = item.type;
    if (procedure.location) expectedResult.location = procedure.location;
    if (procedure.kind === "wear.apply" && (procedure.operation ?? "apply") === "remove") {
      if (!Number.isInteger(procedure.amount) || procedure.amount < 1) throw new Error("Wear removal must be a positive integer.");
      normalizedInput.resultingWear = Math.max(0, equipmentWearAt(item, procedure.location) - procedure.amount);
      steps.push({ id: "wear", label: `Remove ${procedure.amount} Wear`, sourceUuid: item.uuid });
    } else {
      steps.push({ id: "wear", label: procedure.kind === "wear.apply" ? `Apply ${procedure.amount} Wear` : `Set Wear to ${procedure.resultingWear}`, sourceUuid: item.uuid });
    }
  } else if (procedure.mode === "canonicalInjury") {
    const entry = CANONICAL_INJURY_REGISTRY.find((candidate) => candidate.targetId === procedure.targetId && candidate.damageRank === procedure.damageRank);
    if (!entry) throw new Error("Canonical Injury target and Damage rank do not resolve to an entry.");
    normalizedInput.canonicalEntryId = entry.id;
    expectedResult.injuryName = entry.name;
    steps.push({ id: "injury", label: `Create ${entry.name}` });
  } else if (procedure.mode === "incomingDamage" || procedure.mode === "finalNetDamage") {
    const harm = await prepareHarm(actor, target, procedure, randomReceipts, revisions, environment);
    Object.assign(normalizedInput, harm.input);
    Object.assign(expectedResult, harm.result);
    steps.push(...harm.steps);
    warnings.push(...harm.warnings);
  } else if (procedure.kind === "quarrel.fixedHits") {
    const side = procedure.actingByActorUuid[actor.uuid];
    if (!side) throw new Error("Fixed-Hits Quarrel has no Check side for a target.");
    const check = prepareCheck(actor, side, environment, randomReceipts, target.targetId);
    const difficulty = procedure.difficulty.policy === "shared" ? procedure.difficulty : procedure.difficulty.byActorUuid[actor.uuid];
    if (!difficulty) throw new Error("Fixed-Hits difficulty is missing for target.");
    nonNegativeInteger(difficulty.hits, "Fixed-Hits difficulty");
    normalizedInput.preparedCheck = check;
    expectedResult.check = check.result;
    expectedResult.availableLuck = nonNegativeInteger(Number(actor.system.luck?.value ?? 0), "Available Luck");
    expectedResult.luckUnavailableReason = "Luck spending requires a shared revisioned debit/refund transaction.";
    expectedResult.netHits = check.result.hits - difficulty.hits;
    steps.push({ id: "check", label: `Check against ${difficulty.hits} Hits` });
  } else if (procedure.kind === "quarrel.opposed") {
    const initiatorActor = await requiredActor(environment, procedure.initiator.actorUuid);
    const oppositionActor = await requiredActor(environment, procedure.opposition.actorUuid);
    const initiator = prepareCheck(initiatorActor, procedure.initiator, environment, randomReceipts, "initiator");
    const opposition = prepareCheck(oppositionActor, procedure.opposition, environment, randomReceipts, "opposition");
    const result = resolveQuarrel({ initiator: initiator.checkRequest, opposition: opposition.checkRequest });
    normalizedInput.preparedQuarrel = { initiator, opposition, result };
    Object.assign(expectedResult, result);
    expectedResult.availableLuck = {
      initiator: nonNegativeInteger(Number(initiatorActor.system.luck?.value ?? 0), "Initiator Luck"),
      opposition: nonNegativeInteger(Number(oppositionActor.system.luck?.value ?? 0), "Opposition Luck"),
    };
    expectedResult.luckUnavailableReason = "Luck spending requires a shared revisioned debit/refund transaction.";
    steps.push({ id: "quarrel", label: "Resolve opposed percentile Checks" });
  } else if (procedure.kind === "mob.inspect" || procedure.kind === "mob.openRout") {
    const mob = normalizeMobState(actor.system.mob, actor.uuid);
    if (!mob.enabled) throw new Error("Target is not an enabled Mob.");
    Object.assign(expectedResult, procedure.kind === "mob.inspect" ? { mob } : { routCheckpoint: mob.routCheckpoint });
    steps.push({ id: "navigate", label: procedure.kind === "mob.inspect" ? "Open Mob sheet" : "Open Rout checkpoint" });
  } else if (procedure.kind === "effect.reconcile" || procedure.kind === "condition.removeContribution" || procedure.kind === "condition.removeReversible" || procedure.kind === "condition.acknowledgeInstruction") {
    steps.push({ id: "effect", label: "Apply validated effect-ledger operation" });
  }
  return {
    targetId: target.targetId, actorUuid: actor.uuid, revisions,
    normalizedInput: freeze(normalizedInput), randomReceiptIds: randomReceipts.filter((receipt) => receipt.targetIds.includes(target.targetId)).map((receipt) => receipt.receiptId),
    steps, expectedResult: freeze(expectedResult), warnings, legal: true,
  };
}

function materializeExecutionPlan(
  source: GmHubTargetPlanV1,
  receipts: GmHubRandomReceiptV1[],
  environment: GmHubServiceEnvironment,
): GmHubTargetPlanV1 {
  const plan = structuredClone(source);
  const input = plan.normalizedInput as Record<string, any>;
  if (input.pendingMobAreaDice !== undefined) {
    const count = positiveInteger(input.pendingMobAreaDice, "Mob Area dice");
    const rolls = Array.from({ length: count }, () => d6(environment.random));
    const receipt = diceReceipt(environment, "mobArea", [plan.targetId], rolls, count, 6);
    receipts.push(receipt);
    input.areaRolls = rolls;
    delete input.pendingMobAreaDice;
    plan.expectedResult = resolveMobDamage({
      bodies: input.mobBodiesBefore, netDamage: input.finalDamage,
      areaRadiusFeet: input.areaRadiusFeet, areaRolls: rolls,
    }) as unknown as Readonly<Record<string, unknown>>;
  }
  if (input.pendingArmorWearDice !== undefined) {
    const count = positiveInteger(input.pendingArmorWearDice, "Armor Battle Wear dice");
    const rolls = Array.from({ length: count }, () => d6(environment.random));
    const receipt = diceReceipt(environment, "armorWear", [plan.targetId], rolls, count, 6);
    receipts.push(receipt);
    input.armorRolls = rolls;
    input.finalDamage = Math.max(0, Number(input.baseFinalDamage) - rolls.reduce((sum, roll) => sum + roll, 0));
    input.damageRank = Math.min(10, Math.max(1, input.finalDamage));
    delete input.pendingArmorWearDice;
  }
  if ((input.mode === "incomingDamage" || input.mode === "finalNetDamage") && input.finalDamage > 0 && input.pendingInjurySpecific) {
    const roll = Math.floor(environment.random() * 10);
    const receipt = diceReceipt(environment, "injurySpecific", [plan.targetId], [roll], 1, 10);
    receipts.push(receipt);
    input.specificLocationRoll = roll;
    delete input.pendingInjurySpecific;
  }
  if ((input.mode === "incomingDamage" || input.mode === "finalNetDamage") && input.finalDamage > 0) {
    const entry = canonicalEntry(input.finalLocation, input.finalDamage, input.specificLocationRoll);
    input.canonicalEntryId = entry.id;
    plan.expectedResult = { ...plan.expectedResult, finalDamage: input.finalDamage, severity: injurySeverity(input.finalDamage), injuryName: entry.name };
  } else if (input.finalDamage === 0) {
    delete input.canonicalEntryId;
    plan.expectedResult = { ...plan.expectedResult, finalDamage: 0, severity: "none", injuryName: undefined };
  }
  plan.normalizedInput = freeze(input);
  plan.randomReceiptIds = receipts
    .filter((receipt) => receipt.targetIds.includes(plan.targetId))
    .map((receipt) => String(receipt.receiptId));
  return plan;
}

async function applyPlan(plan: GmHubTargetPlanV1, childCommandId: string, batchId: string, environment: GmHubServiceEnvironment): Promise<CommandResult> {
  const request = plan.normalizedInput as unknown as GmHubProcedureRequestV1 & Record<string, any>;
  const actor = await requiredActor(environment, plan.actorUuid);
  const effectRevision = readActorEffectState(actor).revision;
  if (request.kind === "condition.apply") return environment.executeDomain({ type: "condition.apply", commandId: childCommandId, actorUuid: actor.uuid, expectedEffectRevision: effectRevision, condition: { id: request.conditionId, rating: request.rating, ...(request.location ? { location: request.location } : {}) }, manualSource: request.source });
  if (request.kind === "condition.reduce") return environment.executeDomain({ type: "condition.reduce", commandId: childCommandId, actorUuid: actor.uuid, expectedEffectRevision: effectRevision, conditionId: request.conditionId, amount: request.amount, ...(request.location ? { location: request.location } : {}), manualSource: request.source });
  if (request.kind === "condition.removeContribution") return environment.executeDomain({ type: "effect.contribution.remove", commandId: childCommandId, actorUuid: actor.uuid, expectedEffectRevision: effectRevision, contributionId: request.contributionIdsByActorUuid[actor.uuid] });
  if (request.kind === "condition.removeReversible") return environment.executeDomain({ type: "effect.reversible.remove", commandId: childCommandId, actorUuid: actor.uuid, expectedEffectRevision: effectRevision, conditionId: request.conditionId, ...(request.location ? { location: request.location } : {}) });
  if (request.kind === "condition.acknowledgeInstruction") return environment.executeDomain({ type: "effect.instruction.acknowledge", commandId: childCommandId, actorUuid: actor.uuid, expectedEffectRevision: effectRevision, contributionId: request.contributionIdsByActorUuid[actor.uuid] });
  if (request.kind === "effect.reconcile") return environment.executeDomain({ type: "anatomy.reconcile", commandId: childCommandId, actorUuid: actor.uuid, expectedEffectRevision: effectRevision, reason: request.reason });
  if (request.kind === "wear.apply" && (request.operation ?? "apply") === "remove") return environment.executeDomain({ type: "equipment.setWear", commandId: childCommandId, actorUuid: actor.uuid, itemUuid: request.itemUuid!, expectedItemSourceRevision: plan.revisions.itemRevisions![0]!.sourceRevision, resultingWear: request.resultingWear, ...(request.location ? { location: request.location } : {}), reason: "GM Operations Hub Remove Wear" });
  if (request.kind === "wear.apply") return environment.executeDomain({ type: "equipment.applyWear", commandId: childCommandId, actorUuid: actor.uuid, itemUuid: request.itemUuid!, expectedItemSourceRevision: plan.revisions.itemRevisions![0]!.sourceRevision, amount: request.amount, ...(request.location ? { location: request.location } : {}) });
  if (request.kind === "wear.correct") return environment.executeDomain({ type: "equipment.setWear", commandId: childCommandId, actorUuid: actor.uuid, itemUuid: request.itemUuid, expectedItemSourceRevision: plan.revisions.itemRevisions![0]!.sourceRevision, resultingWear: request.resultingWear, ...(request.location ? { location: request.location } : {}), reason: request.reason });
  if (request.existingCombatResult) return { ok: true, commandType: "combat.resolve", data: plan.expectedResult, events: [] };
  if ((request.mode === "incomingDamage" || request.mode === "finalNetDamage") && request.mobDamage) {
    const events: WitchIronEvent[] = [];
    let weaponWear: unknown;
    if (request.weaponWearPoints > 0 && request.weaponItemUuid) {
      const sourceRevision = plan.revisions.itemRevisions?.find((entry) => entry.itemUuid === request.weaponItemUuid)?.sourceRevision;
      if (!sourceRevision) throw new Error("Missing preview revision for weapon-backed Harm.");
      const wear = await environment.executeDomain({
        type: "equipment.applyWear", commandId: `${childCommandId}:weapon-wear`,
        actorUuid: request.attackerActorUuid, itemUuid: request.weaponItemUuid,
        expectedItemSourceRevision: sourceRevision, amount: request.weaponWearPoints,
      });
      if (!wear.ok) return wear;
      weaponWear = wear.data;
      events.push(...wear.events);
    }
    const damage = await environment.executeDomain({ type: "mob.damage.applyDirect", commandId: `${childCommandId}:mob-damage`, batchId, actorUuid: actor.uuid, expectedRevision: normalizeMobState(actor.system.mob, actor.uuid).revision, finalDamage: request.finalDamage, ...(request.areaRadiusFeet ? { areaRadiusFeet: request.areaRadiusFeet } : {}), ...(request.areaRolls ? { areaRolls: request.areaRolls } : {}) });
    if (!damage.ok) return damage;
    return { ...damage, data: { mobDamage: damage.data, ...(weaponWear === undefined ? {} : { weaponWear }) }, events: [...events, ...damage.events] };
  }
  if (request.mode === "canonicalInjury" || request.mode === "incomingDamage" || request.mode === "finalNetDamage") {
    const events: WitchIronEvent[] = [];
    const results: Record<string, unknown> = {};
    const itemRevision = (itemUuid: string) => {
      const value = plan.revisions.itemRevisions?.find((entry) => entry.itemUuid === itemUuid);
      if (!value) throw new Error(`Missing preview revision for Item ${itemUuid}.`);
      return value.sourceRevision;
    };
    if (request.weaponWearPoints > 0 && request.weaponItemUuid) {
      const wear = await environment.executeDomain({
        type: "equipment.applyWear", commandId: `${childCommandId}:weapon-wear`,
        actorUuid: request.attackerActorUuid, itemUuid: request.weaponItemUuid,
        expectedItemSourceRevision: itemRevision(request.weaponItemUuid), amount: request.weaponWearPoints,
      });
      if (!wear.ok) return wear;
      results.weaponWear = wear.data;
      events.push(...wear.events);
    }
    for (const [index, allocation] of (request.armorWearAllocations ?? []).entries()) {
      const wear = await environment.executeDomain({
        type: "equipment.applyWear", commandId: `${childCommandId}:armor-wear:${index}`,
        actorUuid: actor.uuid, itemUuid: allocation.armorItemUuid,
        expectedItemSourceRevision: itemRevision(allocation.armorItemUuid),
        amount: allocation.points, location: allocation.location,
      });
      if (!wear.ok) return wear;
      const values = (results.armorWear ??= []) as unknown[];
      values.push(wear.data);
      events.push(...wear.events);
    }
    if (request.canonicalEntryId) {
      const injury = await environment.executeDomain({
        type: "injury.create", commandId: `${childCommandId}:injury`, actorUuid: actor.uuid,
        expectedEffectRevision: effectRevision, canonicalEntryId: request.canonicalEntryId,
        damage: request.damageRank ?? request.finalDamage,
      });
      if (!injury.ok) return injury;
      results.injury = injury.data;
      events.push(...injury.events);
    }
    return { ok: true, commandType: "gmHub.batch.execute", data: { ...plan.expectedResult, ...results }, events };
  }
  if (request.kind === "quarrel.opposed" || request.kind === "quarrel.fixedHits" || request.kind === "mob.inspect" || request.kind === "mob.openRout") {
    return { ok: true, commandType: request.kind as WitchIronCommand["type"], data: plan.expectedResult, events: [] };
  }
  throw new Error("GM_HUB_PLAN_UNSUPPORTED");
}

async function prepareHarm(
  actor: FoundryActorDocument,
  target: GmHubResolvedTargetV1,
  request: Extract<GmHubProcedureRequestV1, { mode: "incomingDamage" | "finalNetDamage" }>,
  receipts: GmHubRandomReceiptV1[],
  revisions: GmHubRevisionSetV1,
  environment: GmHubServiceEnvironment,
) {
  const source = await resolveDamageSource(request.source, request.damageRollPolicy, target.targetId, receipts, environment);
  if (source.attackerActorUuid === actor.uuid) throw new Error("Weapon-backed Harm cannot target its attacker.");
  if (source.existingCombatResult) {
    return {
      input: { existingCombatResult: true, workflowMessageUuid: source.workflowMessageUuid },
      result: source.result,
      steps: [{ id: "combat-result", label: "Open existing certified combat result", sourceUuid: source.workflowMessageUuid! }],
      warnings: source.unresolved ? ["The combat workflow is unresolved; no Harm will be applied."] : [],
    };
  }
  const incoming = request.mode === "incomingDamage" ? request : undefined;
  const weaponWearPoints = nonNegativeInteger(incoming?.weaponWearPoints ?? 0, "Weapon Battle Wear");
  if (weaponWearPoints > 0) {
    if (!source.weaponItemUuid) throw new Error("Weapon Battle Wear requires weapon-backed Harm.");
    if (!source.weaponBattleWearAllowed) throw new Error("Meteoric Iron prohibits Weapon Battle Wear.");
    if (weaponWearPoints > (source.weaponWearRemaining ?? 0)) throw new Error("Weapon Battle Wear exceeds remaining durability.");
  }
  let locationSelection = request.location;
  const structuredAreaRadiusFeet = source.areaRadiusFeet ?? request.areaRadiusFeet;
  if (structuredAreaRadiusFeet) {
    if (target.mob) locationSelection = { kind: "general", location: "torso" };
    else if (request.location.kind !== "general" || request.location.location !== "torso") {
      throw new Error("Structured Area Harm requires Torso.");
    }
  }
  const location = resolveLocation(locationSelection, target.targetId, receipts, environment);
  const damage = source.damage;
  if (target.mob) {
    const state = normalizeMobState(actor.system.mob, actor.uuid);
    const areaRadiusFeet = structuredAreaRadiusFeet;
    const soak = request.mode === "finalNetDamage" ? 0 : Number(actor.system.stats?.soak ?? 0);
    const finalDamage = Math.max(0, damage - soak);
    const areaPreview = resolveMobDamage({ bodies: state.bodies, netDamage: finalDamage, ...(areaRadiusFeet ? { areaRadiusFeet } : {}) });
    const areaCount = areaPreview.baseCasualties > 0 && areaRadiusFeet ? Math.floor(areaRadiusFeet / 5) : 0;
    const result = areaPreview;
    if (source.weaponItemUuid) {
      revisions.itemRevisions ??= [];
      revisions.itemRevisions.push({ itemUuid: source.weaponItemUuid, sourceRevision: source.weaponSourceRevision! });
    }
    return {
      input: {
        finalDamage, mobDamage: true, mobBodiesBefore: state.bodies,
        ...(areaCount ? { pendingMobAreaDice: areaCount } : { areaRolls: [] }),
        ...(areaRadiusFeet ? { areaRadiusFeet } : {}),
        ...(source.weaponItemUuid ? {
          weaponItemUuid: source.weaponItemUuid, attackerActorUuid: source.attackerActorUuid,
          weaponWearPoints,
        } : {}),
      },
      result, steps: [{
        id: "mobDamage", label: `Apply ${finalDamage} Net Damage as casualties`,
        ...(areaCount ? { pendingRandom: { count: areaCount, faces: 6 } } : {}),
      }],
      warnings: request.mode === "finalNetDamage" ? ["Protection already accounted for."] : [],
    };
  }
  const profile = buildActorCombatProfile(actor);
  const soak = request.mode === "finalNetDamage"
    ? 0
    : profile.baseSoakByLocation[location.location]
      + profile.armorValueByLocation[location.location] * (source.superficial ? 2 : 1);
  const allocations = incoming?.armorWearAllocationsByActorUuid?.[actor.uuid] ?? [];
  await validateArmorWear(actor, location.location, allocations, revisions, environment);
  if (source.weaponItemUuid) {
    revisions.itemRevisions ??= [];
    revisions.itemRevisions.push({ itemUuid: source.weaponItemUuid, sourceRevision: source.weaponSourceRevision! });
  }
  const armorWearSpent = allocations.reduce((sum, allocation) => sum + allocation.points, 0);
  const baseResult = request.mode === "finalNetDamage"
    ? { finalDamage: damage, severity: damage > 0 ? injurySeverity(damage) : "none" }
    : resolveCombatDamage({
      attackerDamage: damage, defenderSoak: soak, netHits: 0, initialLocation: location.location,
      weaponWearSpent: incoming?.weaponWearPoints ?? 0, armorWearSpent: 0, armorRolls: [],
    });
  const range = armorWearSpent > 0 ? {
    minimumFinalDamage: Math.max(0, baseResult.finalDamage - armorWearSpent * 6),
    averageFinalDamage: Math.max(0, baseResult.finalDamage - armorWearSpent * 3.5),
    maximumFinalDamage: Math.max(0, baseResult.finalDamage - armorWearSpent),
  } : undefined;
  const entry = armorWearSpent === 0 && baseResult.finalDamage > 0 && location.specificRoll !== undefined
    ? canonicalEntry(location.location, baseResult.finalDamage, location.specificRoll)
    : undefined;
  return {
    input: {
      finalDamage: baseResult.finalDamage, damageRank: Math.min(10, Math.max(1, baseResult.finalDamage)),
      baseFinalDamage: baseResult.finalDamage, finalLocation: location.location,
      ...(location.specificRoll === undefined ? { pendingInjurySpecific: true } : { specificLocationRoll: location.specificRoll }),
      ...(armorWearSpent > 0 ? { pendingArmorWearDice: armorWearSpent } : {}),
      armorWearAllocations: structuredClone(allocations),
      ...(source.weaponItemUuid ? {
        weaponItemUuid: source.weaponItemUuid, attackerActorUuid: source.attackerActorUuid,
        weaponWearPoints: incoming?.weaponWearPoints ?? 0,
      } : {}),
      ...(entry ? { canonicalEntryId: entry.id } : {}),
    },
    result: { ...baseResult, ...(range ? { armorWearRange: range } : {}), injuryName: entry?.name },
    steps: [
      { id: "damage", label: `${damage} Damage - ${soak} Soak` },
      ...(armorWearSpent > 0 ? [{ id: "armor-wear", label: `${armorWearSpent} Armor Battle Wear d6 pending`, pendingRandom: { count: armorWearSpent, faces: 6 } }] : []),
      ...(baseResult.finalDamage > 0 ? [{ id: "injury", label: entry ? `Create ${entry.name}` : "Canonical Injury pending", ...(entry ? {} : { pendingRandom: { count: 1, faces: 10 } }) }] : []),
    ],
    warnings: request.mode === "finalNetDamage" ? ["Protection already accounted for."] : [],
  };
}

function prepareCheck(actor: FoundryActorDocument, side: any, environment: GmHubServiceEnvironment, receipts: GmHubRandomReceiptV1[], targetId: string) {
  const context = { ...structuredClone(side.context), situationalModifiers: [...(side.context.situationalModifiers ?? []), ...side.situationalModifiers] };
  const preview = previewCheck(actor, context);
  let selectedModifierIds = [...side.selection.selectedModifierIds];
  selectedModifierIds.push(...(side.situationalModifiers ?? []).map((modifier: { id: string }) => `situational:${modifier.id}`));
  let disabledRequiredModifierIds: string[] = [];
  if (side.override) {
    if (!side.override.reason?.trim()) throw new Error("Check modifier override requires a reason.");
    disabledRequiredModifierIds = [...new Set<string>(side.override.disabledRequiredModifierIds as string[])];
    for (const id of side.override.forcedOptionalModifierIds) {
      const option = preview.options.find((entry) => entry.id === id);
      if (!option || option.selection !== "optional") throw new Error(`Optional Check override is no longer legal: ${id}`);
    }
    selectedModifierIds = selectedModifierIds.filter((id) => !disabledRequiredModifierIds.includes(id));
    selectedModifierIds.push(...side.override.forcedOptionalModifierIds);
  }
  const setup = assembleCheck(
    actor, context, { ...side.selection, sourceRevision: preview.sourceRevision, selectedModifierIds },
    { isGM: true, disabledRequiredModifierIds },
  );
  const prior = receipts.find((receipt) => receipt.kind === "check" && receipt.targetIds.includes(targetId));
  if (prior && (prior.dice?.count !== 1 || prior.dice.faces !== 100 || prior.rolls[0] === undefined)) throw new Error("Check receipt is malformed.");
  const roll = prior?.rolls[0] ?? (side.rollMode.kind === "manual" ? side.rollMode.roll : Math.floor(environment.random() * 100) + 1);
  if (side.rollMode.kind === "manual" && !side.rollMode.reason.trim()) throw new Error("Manual Check roll requires a reason.");
  if (!prior) receipts.push(diceReceipt(environment, "check", [targetId], [roll], 1, 100));
  const checkRequest = { target: setup.finalTarget, roll, reverse: side.reverse, hitModifier: setup.hitsDelta };
  return { setup, checkRequest, result: resolveCheck(checkRequest) };
}

function validateProcedure(request: GmHubProcedureRequestV1, overrides: readonly unknown[], supportsOverride: boolean): void {
  const procedure = request as any;
  if (overrides.length && !supportsOverride) throw new Error("GM_HUB_OVERRIDE_UNSUPPORTED");
  if ((procedure.kind === "condition.apply" || procedure.kind === "condition.reduce")
    && procedure.source && procedure.source.kind !== "gmManual" && procedure.source.kind !== "environmental") {
    throw new Error("Manual source kind is invalid.");
  }
  if (procedure.mode && procedure.areaRadiusFeet !== undefined) {
    const radius = positiveInteger(procedure.areaRadiusFeet, "Area radius");
    if (radius > 500 || radius % 5 !== 0) throw new Error("Area radius must be a whole multiple of five feet up to 500.");
  }
  if ((procedure.kind === "wear.correct" || procedure.mode === "finalNetDamage" || procedure.kind === "effect.reconcile") && !procedure.reason.trim()) throw new Error("An audit reason is required.");
}

function procedureProviderId(request: GmHubProcedureRequestV1) {
  const procedure = request as any;
  if (procedure.kind) return procedure.kind;
  if (procedure.mode === "incomingDamage") return "harm.incomingDamage";
  if (procedure.mode === "finalNetDamage") return "harm.finalNetDamage";
  return "harm.createCanonicalInjury";
}

function procedureHasGmModification(request: GmHubProcedureRequestV1): boolean {
  const procedure = request as any;
  const sides = procedure.kind === "quarrel.opposed"
    ? [procedure.initiator, procedure.opposition]
    : procedure.kind === "quarrel.fixedHits"
      ? Object.values(procedure.actingByActorUuid ?? {})
      : [];
  return sides.some((side: any) => side?.rollMode?.kind === "manual" || side?.override);
}

function validateCardinality(providerId: string, targets: readonly GmHubResolvedTargetV1[], request: GmHubProcedureRequestV1): void {
  if (providerId === "quarrel.opposed" && targets.length !== 2) throw new Error("Opposed Quarrel requires exactly two targets.");
  if ((providerId === "wear.correct" || providerId.startsWith("mob.")) && targets.length !== 1) throw new Error("This provider requires exactly one target.");
  if ("source" in request && (request.source.kind === "weaponBacked" || request.source.kind === "existingCombatResult") && targets.length !== 1) {
    throw new Error("Weapon-backed and existing-combat Harm require exactly one target.");
  }
  if ("kind" in request && request.kind === "quarrel.opposed") {
    const expected = new Set([request.initiator.actorUuid, request.opposition.actorUuid]);
    if (expected.size !== 2) throw new Error("Opposed Quarrel requires two distinct Actors.");
    if (targets.some((target) => !expected.has(target.actorUuid))) throw new Error("Opposed Quarrel targets must match its Check sides.");
  }
}

async function revalidatePreview(preview: GmHubPreviewV1, environment: GmHubServiceEnvironment): Promise<void> {
  for (const plan of preview.targetPlans) {
    const actor = await requiredActor(environment, plan.actorUuid);
    const current = await revisionsFor(actor);
    if (current.actorSourceRevision !== plan.revisions.actorSourceRevision || current.effectRevision !== plan.revisions.effectRevision || current.mobRevision !== plan.revisions.mobRevision) throw new Error("GM_HUB_PREVIEW_STALE");
    for (const item of plan.revisions.itemRevisions ?? []) {
      const currentItem = await requiredItem(environment, item.itemUuid);
      if (equipmentSourceRevision(currentItem) !== item.sourceRevision) throw new Error("GM_HUB_PREVIEW_STALE");
    }
  }
}

async function revisionsFor(actor: FoundryActorDocument): Promise<GmHubRevisionSetV1> {
  const anatomyRevision = actor.system.effects?.anatomy?.sourceEffectRevision;
  return {
    actorSourceRevision: stableHash(mechanicalValue({
      system: actor.system,
      items: embeddedItems(actor).map((item) => ({ uuid: item.uuid, system: item.system })),
    })),
    effectRevision: readActorEffectState(actor).revision,
    ...(anatomyRevision === undefined ? {} : { anatomyRevision }),
    ...(actor.system.mob ? { mobRevision: normalizeMobState(actor.system.mob, actor.uuid).revision } : {}),
  };
}

async function resolveDamageSource(
  source: any,
  policy: "shared" | "perTarget",
  targetId: string,
  receipts: GmHubRandomReceiptV1[],
  environment: GmHubServiceEnvironment,
): Promise<{
  damage: number; superficial: boolean; areaRadiusFeet?: number; weaponItemUuid?: string;
  weaponSourceRevision?: string; attackerActorUuid?: string; existingCombatResult?: boolean;
  workflowMessageUuid?: string; result?: unknown; unresolved?: boolean;
  weaponWearRemaining?: number; weaponBattleWearAllowed?: boolean;
}> {
  if (source.kind === "fixed") return { damage: boundedInteger(source.value, "Damage", 0, 1_000_000), superficial: false };
  if (source.kind === "existingCombatResult") {
    const messageDocument = await environment.resolveMessage(source.workflowMessageUuid);
    const workflow = messageDocument?.flags.witchIron?.combatWorkflow;
    if (!workflow) throw new Error("Existing combat workflow was not found.");
    return {
      damage: 0, superficial: false, existingCombatResult: true, workflowMessageUuid: source.workflowMessageUuid,
      result: structuredClone(workflow.resolution ?? { status: workflow.status }),
      unresolved: workflow.status !== "resolved" && workflow.status !== "blockedByCover",
    };
  }
  if (source.kind === "weaponBacked") {
    const attacker = await requiredActor(environment, source.attackerActorUuid);
    const weapon = await requiredItem(environment, source.weaponItemUuid, attacker);
    if (weapon.type !== "weapon" || weapon.system.equipped !== true) throw new Error("Weapon-backed Harm requires the selected equipped Weapon.");
    if (weapon.system.configurationStatus !== "configured") throw new Error("Weapon-backed Harm requires a mechanically configured Weapon.");
    const unsupported = unsupportedWeaponQualityIds(weapon.system.traitIds ?? []);
    if (unsupported.length) throw new Error(`Unsupported Weapon qualities: ${unsupported.join(", ")}.`);
    const profile = buildActorCombatProfile(attacker, weapon.id);
    const selected = profile.selectedWeapon;
    if (!selected || selected.itemUuid !== weapon.uuid) throw new Error("Weapon-backed Harm could not resolve the selected Weapon.");
    const qualities = resolveWeaponQualities(selected.traitIds);
    return {
      damage: profile.baseDamage + selected.effectiveDamage + qualities.damageBonus,
      superficial: qualities.superficial,
      ...(qualities.area > 0 ? { areaRadiusFeet: qualities.area * 5 } : {}),
      weaponItemUuid: weapon.uuid, weaponSourceRevision: equipmentSourceRevision(weapon),
      attackerActorUuid: attacker.uuid, weaponWearRemaining: selected.wearState.remaining,
      weaponBattleWearAllowed: qualities.battleWearAllowed,
    };
  }
  const count = boundedInteger(source.count, "Damage dice count", 1, 100);
  const faces = boundedInteger(source.faces, "Damage die faces", 2, 1_000);
  const reused = receipts.find((receipt) => receipt.kind === "damage"
    && receipt.policy === policy && (policy === "shared" || receipt.targetIds.includes(targetId)));
  if (reused) {
    if (reused.dice?.count !== count || reused.dice.faces !== faces) throw new Error("Damage receipt does not match the current dice source.");
    if (!reused.targetIds.includes(targetId)) reused.targetIds.push(targetId);
    const total = reused.rolls.reduce((sum, roll) => sum + roll, 0);
    return { damage: (source.kind === "fixedPlusDice" ? boundedInteger(source.fixed, "Fixed Damage", 0, 1_000_000) : 0) + total, superficial: false };
  }
  const rolls = Array.from({ length: count }, () => Math.floor(environment.random() * faces) + 1);
  receipts.push({ ...diceReceipt(environment, "damage", [targetId], rolls, count, faces), policy });
  return {
    damage: (source.kind === "fixedPlusDice" ? boundedInteger(source.fixed, "Fixed Damage", 0, 1_000_000) : 0) + rolls.reduce((sum, roll) => sum + roll, 0),
    superficial: false,
  };
}

async function validateArmorWear(
  actor: FoundryActorDocument,
  location: typeof HIT_LOCATIONS[number],
  allocations: readonly { armorItemUuid: string; location: typeof HIT_LOCATIONS[number]; points: number }[],
  revisions: GmHubRevisionSetV1,
  environment: GmHubServiceEnvironment,
): Promise<void> {
  const seen = new Set<string>();
  const profile = buildActorCombatProfile(actor);
  for (const allocation of allocations) {
    const key = `${allocation.armorItemUuid}:${allocation.location}`;
    if (seen.has(key)) throw new Error("Duplicate Armor Battle Wear allocation.");
    seen.add(key);
    if (allocation.location !== location) throw new Error("Armor Battle Wear must use the final location.");
    const points = nonNegativeInteger(allocation.points, "Armor Battle Wear");
    const item = await requiredItem(environment, allocation.armorItemUuid, actor);
    const armor = profile.armor.find((entry) => entry.itemUuid === item.uuid);
    if (!armor || !armor.equipped || !armor.coveredLocations.includes(location)) throw new Error("Armor Battle Wear requires equipped Armor covering the final location.");
    if (points > armor.wearStateByLocation[location].remaining) throw new Error("Armor Battle Wear exceeds remaining location durability.");
    revisions.itemRevisions ??= [];
    revisions.itemRevisions.push({ itemUuid: item.uuid, sourceRevision: equipmentSourceRevision(item) });
  }
}

function resolveLocation(selection: any, targetId: string, receipts: GmHubRandomReceiptV1[], environment: GmHubServiceEnvironment): { location: typeof HIT_LOCATIONS[number]; specificRoll?: number } {
  if (selection.kind === "general") return { location: selection.location };
  if (selection.kind === "canonicalTarget") {
    const entry = CANONICAL_INJURY_REGISTRY.find((candidate) => candidate.targetId === selection.targetId);
    if (!entry) throw new Error("Unknown canonical Injury target.");
    const specificRoll = entry.unitsRange[0];
    return { location: entry.generalLocation, ...(specificRoll === undefined ? {} : { specificRoll }) };
  }
  if (selection.kind === "randomSpecific") {
    const reused = receipts.find((receipt) => receipt.kind === "injurySpecific"
      && receipt.policy === selection.policy && (selection.policy === "shared" || receipt.targetIds.includes(targetId)));
    if (reused) {
      if (!reused.targetIds.includes(targetId)) reused.targetIds.push(targetId);
      const roll = reused.rolls[0];
      if (roll === undefined) throw new Error("Shared Injury-location receipt is empty.");
      return { location: selection.generalLocation, specificRoll: roll };
    }
    const roll = Math.floor(environment.random() * 10);
    receipts.push({ ...diceReceipt(environment, "injurySpecific", [targetId], [roll], 1, 10), policy: selection.policy });
    return { location: selection.generalLocation, specificRoll: roll };
  }
  const reused = receipts.find((receipt) => receipt.kind === "location"
    && receipt.policy === selection.policy && (selection.policy === "shared" || receipt.targetIds.includes(targetId)));
  if (reused) {
    if (!reused.targetIds.includes(targetId)) reused.targetIds.push(targetId);
    const location = reused.selectedOptionIds?.[0] as typeof HIT_LOCATIONS[number] | undefined;
    if (!location || !HIT_LOCATIONS.includes(location)) throw new Error("Shared location receipt is malformed.");
    return { location };
  }
  const roll = Math.floor(environment.random() * HIT_LOCATIONS.length);
  receipts.push({ receiptId: environment.createId(), kind: "location", policy: selection.policy, targetIds: [targetId], algorithm: "uniformIndex-v1", eligibleOptionIds: [...HIT_LOCATIONS], selectedOptionIds: [HIT_LOCATIONS[roll]!], rolls: [roll], recordedAt: environment.now() });
  return { location: HIT_LOCATIONS[roll]! };
}

function canonicalEntry(location: typeof HIT_LOCATIONS[number], damage: number, specificRoll?: number) {
  const rank = Math.min(10, Math.max(1, Math.floor(damage)));
  const entries = CANONICAL_INJURY_REGISTRY.filter((entry) => entry.generalLocation === location && entry.damageRank === rank);
  if (!entries.length) throw new Error("Canonical Injury table has no entry for this location and Damage rank.");
  if (specificRoll !== undefined) {
    const entry = entries.find((candidate) => candidate.unitsRange.includes(specificRoll));
    if (!entry) throw new Error("Canonical Injury table entry is unresolved; Harm fails closed.");
    return entry;
  }
  return entries[0]!;
}

function diceReceipt(environment: GmHubServiceEnvironment, kind: GmHubRandomReceiptV1["kind"], targetIds: string[], rolls: number[], count: number, faces: number): GmHubRandomReceiptV1 {
  return { receiptId: environment.createId(), kind, policy: "perTarget", targetIds, algorithm: "dice-v1", dice: { count, faces }, rolls, recordedAt: environment.now() };
}

async function appendBatchProgress(store: GmHubStoreDocument, state: GmHubWorldStateV1, batch: GmHubBatchV1, event: GmHubEventV1): Promise<GmHubWorldStateV1> {
  return appendBatchProgressEvents(store, state, batch, [event]);
}

async function appendBatchProgressEvents(store: GmHubStoreDocument, state: GmHubWorldStateV1, batch: GmHubBatchV1, events: GmHubEventV1[]): Promise<GmHubWorldStateV1> {
  const batches = state.batches.map((value) => value.batchId === batch.batchId ? structuredClone(batch) : value);
  return writeGmHubStore(store, state.revision, { ...state, batches, events: [...state.events, ...events] });
}

interface ActorSnapshot {
  targetIndex: number;
  actor: FoundryActorDocument;
  system: unknown;
  items: Array<{ id: string; system: unknown; item: FoundryItemDocument }>;
  lastTouchedTargetIndex: number;
  expectedRevisionAfter?: string;
}

async function compensateSnapshot(snapshot: ActorSnapshot, requireExpectedRevision: boolean): Promise<void> {
  if (requireExpectedRevision && snapshot.expectedRevisionAfter) {
    const currentRevision = (await revisionsFor(snapshot.actor)).actorSourceRevision;
    if (currentRevision !== snapshot.expectedRevisionAfter) {
      throw new Error("GM_HUB_COMPENSATION_REVISION_CONFLICT");
    }
  }
  const priorIds = snapshot.items.map((entry) => entry.id);
  const created = embeddedItems(snapshot.actor).map((item) => item.id).filter((id) => !priorIds.includes(id));
  if (created.length && snapshot.actor.deleteEmbeddedDocuments) await snapshot.actor.deleteEmbeddedDocuments("Item", created, { witchIronGmHubCompensation: true });
  for (const entry of snapshot.items) {
    await entry.item.update({ system: structuredClone(entry.system) });
    entry.item.system = structuredClone(entry.system) as FoundryItemDocument["system"];
  }
  await snapshot.actor.update({ system: structuredClone(snapshot.system) });
  snapshot.actor.system = structuredClone(snapshot.system) as FoundryActorDocument["system"];
}

function captureActorSnapshot(
  snapshots: ActorSnapshot[],
  seenActorUuids: Set<string>,
  targetIndex: number,
  actor: FoundryActorDocument,
): void {
  if (seenActorUuids.has(actor.uuid)) return;
  seenActorUuids.add(actor.uuid);
  snapshots.push({
    targetIndex,
    actor,
    system: structuredClone(actor.system),
    items: embeddedItems(actor).map((item) => ({ id: item.id, system: structuredClone(item.system), item })),
    lastTouchedTargetIndex: targetIndex,
  });
}

function markSnapshotTouched(snapshots: ActorSnapshot[], actorUuid: string, targetIndex: number): void {
  const snapshot = snapshots.find((entry) => entry.actor.uuid === actorUuid);
  if (snapshot) snapshot.lastTouchedTargetIndex = targetIndex;
}

function embeddedItems(actor: FoundryActorDocument): FoundryItemDocument[] {
  return [...actor.items].map((entry) => (Array.isArray(entry) ? entry[1] : entry)) as FoundryItemDocument[];
}

function projectHistory(state: GmHubWorldStateV1, filters: GmHubHistoryFiltersV1, environment: GmHubServiceEnvironment): GmHubHistoryEntryV1[] {
  let values = state.batches.map((batch) => {
    const preview = state.previews.find((entry) => entry.previewId === batch.previewId);
    return {
    batchId: batch.batchId, commandId: batch.commandId, providerId: batch.providerId, state: batch.state,
    requestedByUserId: batch.requestedByUserId, executedByUserId: batch.executedByUserId, timestamp: batch.updatedAt,
    targets: batch.targets.map((target) => ({
      actorUuid: target.actorUuid,
      displayName: preview?.targets.find((entry) => entry.targetId === target.targetId)?.actorName ?? target.actorUuid,
      state: target.state, summary: historyTargetSummary(batch.providerId, target),
      documentLinks: [target.actorUuid], eventIds: target.eventIds,
    })),
    overrides: batch.overrides, randomReceipts: batch.randomReceipts, ...(batch.recovery ? { recovery: batch.recovery } : {}), ...(batch.presentation?.messageUuid ? { presentationMessageUuid: batch.presentation.messageUuid } : {}),
  }; });
  if (filters.providerIds?.length) values = values.filter((value) => filters.providerIds!.includes(value.providerId));
  if (filters.states?.length) values = values.filter((value) => filters.states!.includes(value.state));
  if (filters.actorUuid) values = values.filter((value) => value.targets.some((target) => target.actorUuid === filters.actorUuid));
  if (filters.requestedByUserId) values = values.filter((value) => value.requestedByUserId === filters.requestedByUserId);
  if (filters.executedByUserId) values = values.filter((value) => value.executedByUserId === filters.executedByUserId);
  if (filters.fromTimestamp) values = values.filter((value) => value.timestamp >= filters.fromTimestamp!);
  if (filters.toTimestamp) values = values.filter((value) => value.timestamp <= filters.toTimestamp!);
  if (filters.gmModified !== undefined) values = values.filter((value) => (value.overrides.length > 0) === filters.gmModified);
  if (filters.recoveryRequired !== undefined) values = values.filter((value) => Boolean(value.recovery) === filters.recoveryRequired);
  return values.sort((a, b) => b.timestamp - a.timestamp).slice(0, filters.limit ?? 100);
}

function historyTargetSummary(providerId: GmHubProviderId, target: GmHubBatchV1["targets"][number]): string {
  if (!target.result) return target.state === "compensated" ? "Compensated; no state retained." : labelText(target.state);
  const result = target.result as any;
  const expected = target.plan.expectedResult as any;
  if (providerId.startsWith("condition.")) {
    if (!Array.isArray(result)) return "Condition state updated.";
    return result.length
      ? result.map((condition: any) => `${labelText(String(condition.id))} ${condition.rating}${condition.location ? ` (${labelText(String(condition.location))})` : ""}`).join(", ")
      : "No rated Conditions remain.";
  }
  if (providerId === "effect.reconcile") return "Effects reconciled.";
  if (providerId === "quarrel.opposed") return `${labelText(String(result.outcome ?? "resolved"))} · ${signedText(result.netHits)} Net Hits`;
  if (providerId === "quarrel.fixedHits") {
    const outcome = Number(result.netHits) >= 1 ? "Victory" : Number(result.netHits) === 0 ? "Victory at a Cost" : "Failure";
    return `${outcome} · ${signedText(result.netHits)} Net Hits`;
  }
  if (providerId.startsWith("harm.")) {
    const damage = Number(result.finalDamage ?? expected.finalDamage ?? 0);
    const location = result.location ?? expected.location;
    const injuryName = expected.injuryName ?? result.injuryName;
    return `${damage} Damage · ${labelText(String(result.severity ?? expected.severity ?? "none"))}`
      + `${location ? ` · ${labelText(String(location))}` : ""}${injuryName ? ` · ${injuryName}` : damage === 0 ? " · Deflected" : ""}`;
  }
  if (providerId.startsWith("wear.")) {
    const location = result.location ?? expected.location;
    const wear = result.wear ?? (location ? result.wearByLocation?.[location] : undefined);
    const remaining = result.remaining ?? (location ? result.remainingByLocation?.[location] : undefined);
    return `${expected.itemName ?? result.itemUuid ?? "Equipment"}${location ? ` · ${labelText(String(location))}` : ""}`
      + `${wear === undefined ? " · Wear updated" : ` · Wear ${wear}${remaining === undefined ? "" : ` · ${remaining} remaining`}`}`;
  }
  if (providerId === "mob.inspect") {
    const mob = result.mob ?? expected.mob;
    const bodies = Number(mob?.bodies ?? 0);
    return `${bodies} Bodies · ${labelText(mobScale(bodies))} · ${mobAttacks(bodies)} Attacks · ${mob?.routed ? "Routed" : mob?.routCheckpoint ? "Rout Pending" : "Steady"}`;
  }
  if (providerId === "mob.openRout") {
    const checkpoint = result.routCheckpoint ?? expected.routCheckpoint;
    return checkpoint ? `Rout checkpoint · ${labelText(String(checkpoint.state ?? "unresolved"))}` : "No unresolved Rout checkpoint.";
  }
  return labelText(target.state);
}

async function savePreset(command: Extract<GmHubCommand, { type: "gmHub.preset.save" }>, store: GmHubStoreDocument, state: GmHubWorldStateV1, environment: GmHubServiceEnvironment): Promise<CommandResult> {
  const existing = state.presets.find((value) => value.presetId === command.preset.presetId);
  const provider = gmHubProvider(command.preset.providerId);
  if (!provider.availability.enabled || command.preset.providerVersion !== provider.version) throw new Error("GM_HUB_PRESET_PROVIDER_MISMATCH");
  if (command.preset.ownerUserId !== environment.user().id || !command.preset.name.trim()) throw new Error("GM_HUB_PRESET_PERMISSION_DENIED");
  assertPresetSafe(command.preset.procedureDefaults);
  if (existing && (existing.ownerUserId !== environment.user().id || existing.revision !== command.expectedPresetRevision)) throw new Error("GM_HUB_PRESET_REVISION_CONFLICT");
  if (!existing && command.expectedPresetRevision !== undefined) throw new Error("GM_HUB_PRESET_REVISION_CONFLICT");
  const now = environment.now();
  const value = { ...structuredClone(command.preset), revision: (existing?.revision ?? 0) + 1, createdAt: existing?.createdAt ?? now, updatedAt: now };
  const presets = [...state.presets.filter((entry) => entry.presetId !== value.presetId), value];
  const event = hubEvent(environment, state.revision + 1, command.commandId, "gmHub.presetSaved", { presetId: value.presetId });
  await writeGmHubStore(store, state.revision, { ...state, presets, events: [...state.events, event] });
  return ok(command.type, value, toEvent(event, state.revision + 1));
}

async function deletePreset(command: Extract<GmHubCommand, { type: "gmHub.preset.delete" }>, store: GmHubStoreDocument, state: GmHubWorldStateV1, environment: GmHubServiceEnvironment): Promise<CommandResult> {
  const value = state.presets.find((entry) => entry.presetId === command.presetId);
  if (!value || value.ownerUserId !== environment.user().id || value.revision !== command.expectedPresetRevision) throw new Error("GM_HUB_PRESET_REVISION_CONFLICT");
  const event = hubEvent(environment, state.revision + 1, command.commandId, "gmHub.presetDeleted", { presetId: value.presetId });
  await writeGmHubStore(store, state.revision, { ...state, presets: state.presets.filter((entry) => entry.presetId !== value.presetId), events: [...state.events, event] });
  return ok(command.type, { presetId: value.presetId }, toEvent(event, state.revision + 1));
}

async function saveGroup(command: Extract<GmHubCommand, { type: "gmHub.savedGroup.save" }>, store: GmHubStoreDocument, state: GmHubWorldStateV1, environment: GmHubServiceEnvironment): Promise<CommandResult> {
  const existing = state.savedGroups.find((value) => value.groupId === command.group.groupId);
  if (command.group.ownerUserId !== environment.user().id || !command.group.name.trim()) throw new Error("GM_HUB_GROUP_PERMISSION_DENIED");
  if (existing && (existing.ownerUserId !== environment.user().id || existing.revision !== command.expectedGroupRevision)) throw new Error("GM_HUB_GROUP_REVISION_CONFLICT");
  if (!existing && command.expectedGroupRevision !== undefined) throw new Error("GM_HUB_GROUP_REVISION_CONFLICT");
  const unique = new Set(command.group.targets.map((target) => target.tokenUuid ?? target.actorUuid));
  if (!command.group.targets.length || unique.size !== command.group.targets.length) throw new Error("GM_HUB_GROUP_TARGETS_INVALID");
  const now = environment.now();
  const value = { ...structuredClone(command.group), revision: (existing?.revision ?? 0) + 1, createdAt: existing?.createdAt ?? now, updatedAt: now };
  const savedGroups = [...state.savedGroups.filter((entry) => entry.groupId !== value.groupId), value];
  const event = hubEvent(environment, state.revision + 1, command.commandId, "gmHub.savedGroupSaved", { groupId: value.groupId });
  await writeGmHubStore(store, state.revision, { ...state, savedGroups, events: [...state.events, event] });
  return ok(command.type, value, toEvent(event, state.revision + 1));
}

async function deleteGroup(command: Extract<GmHubCommand, { type: "gmHub.savedGroup.delete" }>, store: GmHubStoreDocument, state: GmHubWorldStateV1, environment: GmHubServiceEnvironment): Promise<CommandResult> {
  const value = state.savedGroups.find((entry) => entry.groupId === command.groupId);
  if (!value || value.ownerUserId !== environment.user().id || value.revision !== command.expectedGroupRevision) throw new Error("GM_HUB_GROUP_REVISION_CONFLICT");
  const event = hubEvent(environment, state.revision + 1, command.commandId, "gmHub.savedGroupDeleted", { groupId: value.groupId });
  await writeGmHubStore(store, state.revision, { ...state, savedGroups: state.savedGroups.filter((entry) => entry.groupId !== value.groupId), events: [...state.events, event] });
  return ok(command.type, { groupId: value.groupId }, toEvent(event, state.revision + 1));
}

async function stateFor(environment: GmHubServiceEnvironment): Promise<GmHubWorldStateV1> {
  const document = environment.activeGmId() === environment.executingUserId()
    ? await ensureGmHubStore(environment.store)
    : locateGmHubStore(environment.store.journals());
  if (!document) throw new Error("GM_HUB_STORE_UNAVAILABLE");
  return readGmHubStore(document);
}
async function requiredActor(environment: GmHubServiceEnvironment, uuid: string) {
  const actor = await environment.resolveActor(uuid); if (!actor) throw new Error(`Actor not found: ${uuid}`); return actor;
}
async function requiredItem(environment: GmHubServiceEnvironment, uuid: string, actor?: FoundryActorDocument) {
  const item = await environment.resolveItem(uuid); if (!item || (actor && item.parent !== actor)) throw new Error(`Item not found on target: ${uuid}`); return item;
}
async function requiredWearItem(environment: GmHubServiceEnvironment, actor: FoundryActorDocument, request: {
  itemUuid?: string; itemName?: string; itemType?: "weapon" | "armor";
}) {
  if (request.itemUuid) {
    const item = await requiredItem(environment, request.itemUuid, actor);
    if (item.type !== "weapon" && item.type !== "armor") throw new Error("Only Weapons and Armor can receive Wear.");
    return item;
  }
  if (!request.itemName?.trim() || (request.itemType !== "weapon" && request.itemType !== "armor")) throw new Error("Choose a Weapon or Armor shared by every target.");
  const ownedItems = typeof (actor.items as any).values === "function"
    ? [...(actor.items as any).values()]
    : [...actor.items];
  const matches = ownedItems.filter((item: FoundryItemDocument) => item.type === request.itemType && item.name === request.itemName);
  if (matches.length !== 1) throw new Error(`${actor.name} must have exactly one ${request.itemName} ${request.itemType} to use grouped Wear.`);
  return matches[0]!;
}
function equipmentWearAt(item: FoundryItemDocument, location?: string): number {
  if (item.type === "weapon") return Number(item.system.wear ?? 0);
  if (!location) throw new Error("Choose an Armor location.");
  return Number(item.system.wearByLocation?.[location] ?? 0);
}
function requireGm(environment: GmHubServiceEnvironment) { if (!environment.user().isGM) throw new Error("GM_HUB_PERMISSION_DENIED"); }
function requireActiveGm(environment: GmHubServiceEnvironment) {
  requireGm(environment);
  if (environment.activeGmId() !== environment.executingUserId()) throw new Error("GM_HUB_ACTIVE_GM_REQUIRED");
}
function hubEvent(environment: GmHubServiceEnvironment, hubRevision: number, commandId: string, type: GmHubEventV1["type"], payload: Record<string, unknown>, ids: { batchId?: string; previewId?: string; targetId?: string } = {}): GmHubEventV1 {
  return freeze({
    eventId: environment.createId(), contractVersion: "1.8.0", type, timestamp: environment.now(),
    actingUserId: environment.executingUserId(), hubRevision, commandId, ...ids,
    payload: freeze({ ...structuredClone(payload), requestedByUserId: environment.user().id }),
  });
}
function toEvent(event: GmHubEventV1, revision: number): WitchIronEvent {
  return { id: event.eventId, type: event.type, timestamp: event.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision, actingUserId: event.actingUserId, payload: event.payload };
}
function ok<T>(commandType: WitchIronCommand["type"], data: T, event?: WitchIronEvent): CommandResult<T> { return { ok: true, commandType, data: freeze(structuredClone(data)), events: event ? [event] : [] }; }
function message(error: unknown) { return error instanceof Error ? error.message : String(error); }
function stableHash(value: unknown) { let hash = 2166136261; const input = stableStringify(value); for (let i = 0; i < input.length; i += 1) { hash ^= input.charCodeAt(i); hash = Math.imul(hash, 16777619); } return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`; }
function stableStringify(value: unknown): string { if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`; if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).filter(([key]) => key !== "receipts" && key !== "events").sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`).join(",")}}`; return JSON.stringify(value); }
function mechanicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(mechanicalValue);
  if (!value || typeof value !== "object") return value;
  const ignored = new Set(["biography", "description", "notes", "publicNote", "gmAuditNote"]);
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !ignored.has(key))
    .map(([key, nested]) => [key, mechanicalValue(nested)]));
}
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
function d6(random: () => number) { return Math.floor(random() * 6) + 1; }
function nonNegative(value: unknown, label: string) { const number = Number(value); if (!Number.isFinite(number) || number < 0) throw new Error(`${label} must be non-negative.`); return number; }
function nonNegativeInteger(value: unknown, label: string) { const number = nonNegative(value, label); if (!Number.isInteger(number)) throw new Error(`${label} must be an integer.`); return number; }
function positiveInteger(value: unknown, label: string) { const number = nonNegativeInteger(value, label); if (number < 1) throw new Error(`${label} must be positive.`); return number; }
function boundedInteger(value: unknown, label: string, minimum: number, maximum: number) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${label} must be a safe integer from ${minimum} through ${maximum}.`);
  }
  return number;
}
function renderPresentation(preview: GmHubPreviewV1, batch: GmHubBatchV1) {
  if (preview.providerId === "quarrel.opposed") return renderOpposedQuarrelPresentation(preview, batch);
  if (preview.providerId === "quarrel.fixedHits") return renderFixedHitsQuarrelPresentation(preview, batch);
  if (preview.providerId.startsWith("harm.")) return renderHarmPresentation(preview, batch);
  if (preview.providerId.startsWith("wear.")) return renderWearPresentation(preview, batch);
  const rows = batch.targets.map((target) => `<li><strong>${escapeHtml(target.actorUuid)}</strong>: ${escapeHtml(target.state)}</li>`).join("");
  return `<section class="witch-iron-card gm-hub-result"><h3>${escapeHtml(preview.presentation.title)}</h3><p>${escapeHtml(preview.presentation.summary)}</p><ul>${rows}</ul><p><strong>Batch:</strong> ${escapeHtml(batch.batchId)}</p></section>`;
}
function renderOpposedQuarrelPresentation(preview: GmHubPreviewV1, batch: GmHubBatchV1) {
  const result = batch.targets.find((target) => target.result)?.result as any;
  const participantIds = preview.targetQuery.actorUuids ?? preview.targets.map((target) => target.actorUuid);
  const initiatorId = participantIds[0] ?? "Unknown initiator";
  const oppositionId = participantIds[1] ?? "Unknown opposition";
  const names = new Map(preview.targets.map((target) => [target.actorUuid, target.actorName]));
  const outcome = result?.outcome === "victory"
    ? "Initiator Victory"
    : result?.outcome === "victory-at-cost"
      ? "Victory at a Cost"
      : "Opposition Victory — Role Reversal";
  const luck = result?.availableLuck;
  return `<section class="witch-iron-card gm-hub-result"><h3>Opposed Quarrel</h3>`
    + `<p><strong>${escapeHtml(outcome)}</strong> · Net Hits ${signed(result?.netHits)}</p>`
    + `<dl><dt>Initiator — ${escapeHtml(names.get(initiatorId) ?? initiatorId)}</dt><dd>${checkSummary(result?.initiator)}</dd>`
    + `<dt>Opposition — ${escapeHtml(names.get(oppositionId) ?? oppositionId)}</dt><dd>${checkSummary(result?.opposition)}</dd></dl>`
    + (luck ? `<p>Available Luck: ${escapeHtml(String(luck.initiator))} / ${escapeHtml(String(luck.opposition))} · Luck unavailable for spending.</p>` : "")
    + (preview.presentation.gmModified ? "<p><strong>GM Modified</strong></p>" : "")
    + `<p><strong>Batch:</strong> ${escapeHtml(batch.batchId)}</p></section>`;
}
function renderFixedHitsQuarrelPresentation(preview: GmHubPreviewV1, batch: GmHubBatchV1) {
  const names = new Map(preview.targets.map((target) => [target.actorUuid, target.actorName]));
  const rows = batch.targets.map((target) => {
    const result = target.result as any;
    const outcome = result?.netHits >= 1 ? "Victory" : result?.netHits === 0 ? "Victory at a Cost" : "Failure";
    return `<li><strong>${escapeHtml(names.get(target.actorUuid) ?? target.actorUuid)}</strong>: ${checkSummary(result?.check)} · ${escapeHtml(outcome)} (${signed(result?.netHits)} Net Hits)</li>`;
  }).join("");
  return `<section class="witch-iron-card gm-hub-result"><h3>${escapeHtml(preview.presentation.title)}</h3><ul>${rows}</ul>`
    + (preview.presentation.gmModified ? "<p><strong>GM Modified</strong></p>" : "")
    + `<p><strong>Batch:</strong> ${escapeHtml(batch.batchId)}</p></section>`;
}
function renderHarmPresentation(preview: GmHubPreviewV1, batch: GmHubBatchV1) {
  const names = new Map(preview.targets.map((target) => [target.actorUuid, target.actorName]));
  const rows = batch.targets.map((target) => {
    const result = target.result as any;
    const expected = target.plan.expectedResult as any;
    const input = target.plan.normalizedInput as any;
    const damage = Number(result?.finalDamage ?? expected?.finalDamage ?? 0);
    const severity = String(result?.severity ?? expected?.severity ?? (damage > 0 ? "injury" : "none"));
    const location = input.finalLocation ? ` · ${labelText(String(input.finalLocation))}` : "";
    const injuryUuid = result?.injury?.itemUuid;
    const injuryName = expected?.injuryName ?? result?.injuryName;
    const injury = injuryUuid && injuryName
      ? ` · <button type="button" class="wi-injury-link" data-wi-injury-uuid="${escapeHtml(String(injuryUuid))}"><i class="fa-solid fa-bone" aria-hidden="true"></i> ${escapeHtml(String(injuryName))}</button>`
      : damage > 0 && injuryName ? ` · ${escapeHtml(String(injuryName))}` : " · Deflected; no Injury";
    return `<li><strong>${escapeHtml(names.get(target.actorUuid) ?? target.actorUuid)}</strong>: ${escapeHtml(String(damage))} Damage · ${escapeHtml(labelText(severity))}${escapeHtml(location)}${injury}</li>`;
  }).join("");
  return `<section class="witch-iron-card gm-hub-result"><h3>${escapeHtml(preview.presentation.title)}</h3><ul>${rows}</ul>`
    + (preview.presentation.gmModified ? "<p><strong>GM Modified</strong></p>" : "")
    + `<p><strong>Batch:</strong> ${escapeHtml(batch.batchId)}</p></section>`;
}
function renderWearPresentation(preview: GmHubPreviewV1, batch: GmHubBatchV1) {
  const names = new Map(preview.targets.map((target) => [target.actorUuid, target.actorName]));
  const rows = batch.targets.map((target) => {
    const result = target.result as any;
    const expected = target.plan.expectedResult as any;
    const location = result?.location ?? expected?.location;
    const wear = result?.wear ?? (location ? result?.wearByLocation?.[location] : undefined);
    const remaining = result?.remaining ?? (location ? result?.remainingByLocation?.[location] : undefined);
    const durability = wear === undefined ? "Wear updated" : `Wear ${wear}${remaining === undefined ? "" : ` · ${remaining} remaining`}`;
    return `<li><strong>${escapeHtml(names.get(target.actorUuid) ?? target.actorUuid)}</strong>: ${escapeHtml(String(expected?.itemName ?? result?.itemUuid ?? "Equipment"))}`
      + `${location ? ` · ${escapeHtml(labelText(String(location)))}` : ""} · ${escapeHtml(durability)}${result?.destroyed ? " · Destroyed" : ""}</li>`;
  }).join("");
  return `<section class="witch-iron-card gm-hub-result"><h3>${escapeHtml(preview.presentation.title)}</h3><ul>${rows}</ul>`
    + (preview.presentation.gmModified ? "<p><strong>GM Modified</strong></p>" : "")
    + `<p><strong>Batch:</strong> ${escapeHtml(batch.batchId)}</p></section>`;
}
function checkSummary(result: any) {
  if (!result) return "No Check result";
  const changed = result.reversed || result.roll !== result.originalRoll ? "*" : "";
  return `${escapeHtml(String(result.roll))}${changed} / ${escapeHtml(String(result.target))}% · ${signed(result.hits)} Hits (${escapeHtml(String(result.outcome))})`;
}
function signed(value: unknown) {
  const number = Number(value);
  return escapeHtml(`${number >= 0 ? "+" : ""}${Number.isFinite(number) ? number : 0}`);
}
function signedText(value: unknown) {
  const number = Number(value);
  return `${number >= 0 ? "+" : ""}${Number.isFinite(number) ? number : 0}`;
}
function labelText(value: string) { return value.replace(/([A-Z])/g, " $1").replace(/^./, (entry) => entry.toUpperCase()); }
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]!); }
function assertPresetSafe(value: unknown): void {
  if (Array.isArray(value)) return value.forEach(assertPresetSafe);
  if (!value || typeof value !== "object") return;
  const forbidden = /(^|_)(revision|receipt|rolls?|final|outcome|result)(_|$)/i;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (forbidden.test(key) || key === "sourceRevision" || key.startsWith("expected")) throw new Error("GM_HUB_PRESET_RUNTIME_DATA_FORBIDDEN");
    assertPresetSafe(nested);
  }
}

async function affectedOwnerIds(plans: readonly GmHubTargetPlanV1[], environment: GmHubServiceEnvironment): Promise<string[]> {
  const ids = new Set<string>();
  for (const plan of plans) {
    const actor = await requiredActor(environment, plan.actorUuid);
    const ownership = (actor as unknown as { ownership?: Record<string, number> }).ownership ?? {};
    for (const [userId, level] of Object.entries(ownership)) if (userId !== "default" && level >= 3) ids.add(userId);
  }
  if (!ids.size) for (const user of game.users) if (user.isGM) ids.add(user.id);
  return [...ids].sort();
}
