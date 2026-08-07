import {
  CASTING_ROLL_RECEIPT_SCHEMA_VERSION,
  CASTING_WORKFLOW_SCHEMA_VERSION,
  HIT_LOCATIONS,
  POWER_CONTENT_REGISTRY_VERSION,
  WITCH_IRON_API_VERSION,
  type CastingCommandEnvelopeV1,
  type CastingRollReceiptV1,
  type CastingTargetBranchV1,
  type CastingWorkflowRecordV1,
  type CastingWorldStateV1,
  type CommandResult,
  type PowerItemDataV1,
  type ResolutionRecordV1,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import { attainedSpontaneousBand, castingFaceHistogram, classifyBacklash, countDisjointCastingPairs, POWER_CONTENT_REGISTRY, POWER_REFERENCE_CONTENT, resolveCastingCheck, rollExplodingD10, stableRuleDigest } from "@witch-iron/rules";
import { buildCastingProfile, canCastListedPower, canUseSpontaneousPower, castingTotalContributions, validateMemorizationProposal } from "./casting-profile.ts";
import { normalizeActorCastingState } from "./casting-state.ts";

export interface CastingMessageDocument {
  documentName: "ChatMessage";
  uuid: string;
  flags: { witchIron?: { castingWorkflow?: CastingWorkflowRecordV1 } };
  update(changes: Record<string, unknown>): Promise<unknown>;
}

export interface CastingWorkflowEnvironment {
  user(): { id: string; isGM: boolean };
  activeGmId(): string | undefined;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveToken(uuid: string): Promise<{ uuid: string; name: string; actor?: FoundryActorDocument | null; actorUuid?: string; revision?: number } | null>;
  isTokenWithinFeet?(sourceTokenUuid: string, targetTokenUuid: string, distance: number): Promise<boolean>;
  resolveItem(uuid: string): Promise<FoundryItemDocument | null>;
  resolveMessage(uuid: string): Promise<CastingMessageDocument | null>;
  listActors?(): Iterable<FoundryActorDocument>;
  createMessage(data: Record<string, unknown>): Promise<CastingMessageDocument>;
  findWorkflowByCommandId?(commandId: string): Promise<CastingMessageDocument | null>;
  createId(): string;
  now(): number;
  random(): number;
  emit(event: WitchIronEvent): void;
  applyCondition?(actor: FoundryActorDocument, conditionId: string, amount: number, commandId: string, location?: string): Promise<readonly string[]>;
  applyDamage?(actor: FoundryActorDocument, amount: number, location: string, commandId: string): Promise<readonly string[]>;
  consumeInventoryItem?(actor: FoundryActorDocument, itemId: string, quantity: number, commandId: string, reason: string): Promise<Readonly<{ itemUuid: string; catalogId: string }>>;
  compensateInventoryConsumption?(actor: FoundryActorDocument, originalCommandId: string, commandId: string, reason: string): Promise<void>;
  resolveCheckResolution?(resolutionId: string): Promise<Readonly<ResolutionRecordV1> | undefined>;
  getWorldState?(): CastingWorldStateV1;
  setWorldState?(state: CastingWorldStateV1): Promise<void>;
}

export async function executeCastingCommand(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  try {
    assertEnvelope(command, environment.user().id);
    if (command.kind === "casting.prepare") return await prepare(command, environment);
    if (command.kind === "casting.provider.lodestoneChunk.consume") return await consumeLodestoneChunk(command, environment);
    if (command.kind === "casting.provider.anointment.create" || command.kind === "casting.provider.circleOfPower.create") return await createRerollProvider(command, environment);
    if (command.kind === "casting.provider.duration.advance") return await advanceRerollProvider(command, environment);
    if (["casting.profile.configureNpcRatings", "casting.affiliation.set", "casting.power.grantLearned", "casting.power.removeLearned", "casting.memorization.propose", "casting.memorization.approve"].includes(command.kind)) return await mutateActorCasting(command, environment);
    if (command.kind === "casting.power.configureLegacy") return await configureLegacyPower(command, environment);
    if (command.kind === "spontaneous.commit") return await prepareSpontaneous(command, environment);
    if (command.kind.startsWith("spontaneous.") || command.kind.startsWith("casting.precedent.") || command.kind === "casting.session.resetUses") return await mutateCastingWorld(command, environment);
    if (command.kind === "casting.duration.advance" || command.kind === "casting.effect.dispel") return await mutateActiveEffect(command, environment);
    const context = await workflowContext(command, environment);
    const prior = context.workflow.receipts.find((entry) => entry.commandId === command.commandId);
    if (prior) return success(command.kind, structuredClone(prior.result), []);
    switch (command.kind) {
      case "casting.roll": return await roll(command, context, environment);
      case "casting.rerollDie": return await rerollDie(command, context, environment);
      case "casting.continue": return await transition(command, context, environment, "awaitingContinuation", "awaitingCastingRoll", "casting.continued");
      case "casting.channel": return await channel(command, context, environment);
      case "casting.endIncomplete": return await endIncomplete(command, context, environment);
      case "casting.chooseBacklashPayment": return await chooseBacklash(command, context, environment);
      case "casting.useBacklashSuppression": return await useBacklashSuppression(command, context, environment);
      case "casting.resolveBacklash": return await resolveBacklash(command, context, environment);
      case "casting.submitGmInput": return await submitGmInput(command, context, environment);
      case "casting.submitTargetResponse": return await submitTargetResponse(command, context, environment);
      case "casting.cancel": return await cancel(command, context, environment);
      case "casting.recover": return await recover(command, context, environment);
      case "casting.correct": return await correct(command, context, environment);
      case "casting.commit": return await commit(command, context, environment);
      default: throw new Error(`CASTING_COMMAND_NOT_IMPLEMENTED:${command.kind}`);
    }
  } catch (error) {
    return failure(command.kind, error);
  }
}

async function advanceRerollProvider(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.user().isGM) throw new Error("CASTING_GM_REQUIRED");
  const actorUuid = required(command.actorUuid, "CASTING_ACTOR_REQUIRED"); const actor = await environment.resolveActor(actorUuid); if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND");
  const state = normalizeActorCastingState(actor.system.casting); const prior = state.receipts.find((entry) => entry.commandId === command.commandId);
  if (prior) { if (prior.payloadHash !== stableRuleDigest(command)) throw new Error("CASTING_COMMAND_ID_CONFLICT"); return success(command.kind, structuredClone(prior.result), []); }
  if (command.expectedCastingStateRevision !== state.revision) throw new Error("CASTING_STATE_REVISION_MISMATCH");
  const providerId = required(String(command.payload.providerId ?? "") || undefined, "CASTING_REROLL_PROVIDER_REQUIRED"); const amount = integer(command.payload.amount ?? 1, "CASTING_PROVIDER_DURATION_INVALID"); if (amount < 1) throw new Error("CASTING_PROVIDER_DURATION_INVALID");
  const index = state.rerollProviders.findIndex((entry) => entry.providerId === providerId); if (index < 0) throw new Error("CASTING_REROLL_PROVIDER_UNAVAILABLE"); const current = state.rerollProviders[index]!;
  if (!current.remainingRounds || current.remainingRounds < 1) throw new Error("CASTING_PROVIDER_DURATION_EXPIRED");
  const remainingRounds = Math.max(0, current.remainingRounds - amount); const updated = { ...current, remainingRounds, usesRemaining: remainingRounds === 0 ? 0 : current.usesRemaining };
  const result = freeze({ actorUuid, providerId, remainingRounds }); const next = freeze({ ...structuredClone(state), revision: state.revision + 1, rerollProviders: state.rerollProviders.map((entry, entryIndex) => entryIndex === index ? updated : entry), receipts: [...state.receipts, receiptForState(command, result)], events: [...state.events, { eventId: environment.createId(), type: command.kind, revision: state.revision + 1, timestamp: environment.now(), payload: result }] });
  await actor.update({ "system.casting": next }); const event = castingEvent(environment, command, providerId, state.revision + 1, command.kind, result); environment.emit(event); return success(command.kind, result, [event]);
}

async function createRerollProvider(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  const actorUuid = required(command.actorUuid, "CASTING_ACTOR_REQUIRED"); const actor = await environment.resolveActor(actorUuid);
  if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND"); assertOwner(actor, environment.user());
  const state = normalizeActorCastingState(actor.system.casting); const prior = state.receipts.find((entry) => entry.commandId === command.commandId);
  if (prior) { if (prior.payloadHash !== stableRuleDigest(command)) throw new Error("CASTING_COMMAND_ID_CONFLICT"); return success(command.kind, structuredClone(prior.result), []); }
  if (command.expectedCastingStateRevision !== state.revision) throw new Error("CASTING_STATE_REVISION_MISMATCH");
  const talentId = command.kind === "casting.provider.anointment.create" ? "talent.anointment" : "talent.circle-of-power";
  const talent = [...actor.items].find((entry) => entry.type === "talent" && String(entry.system.canonicalId ?? entry.system.talentId ?? "") === talentId);
  if (!talent) throw new Error("CASTING_REROLL_PROVIDER_TALENT_REQUIRED");
  const sourceTokenUuid = required(command.tokenUuid, "CASTING_TOKEN_REQUIRED"); const sourceToken = await environment.resolveToken(sourceTokenUuid);
  if (!sourceToken || (sourceToken.actor?.uuid ?? sourceToken.actorUuid) !== actor.uuid) throw new Error("CASTING_TOKEN_ACTOR_MISMATCH");
  const remainingRounds = integer(command.payload.remainingRounds ?? 1, "CASTING_PROVIDER_DURATION_INVALID"); if (remainingRounds < 1) throw new Error("CASTING_PROVIDER_DURATION_INVALID");
  const providerId = environment.createId();
  let provider: (typeof state.rerollProviders)[number];
  if (command.kind === "casting.provider.anointment.create") {
    const targetTokenUuid = required(String(command.payload.targetTokenUuid ?? "") || undefined, "CASTING_ANOINTMENT_TARGET_REQUIRED");
    if (!await environment.resolveToken(targetTokenUuid)) throw new Error("CASTING_ANOINTMENT_TARGET_NOT_FOUND");
    provider = { providerId, providerKind: "anointment", sourceId: talent.uuid, usesRemaining: 1, reset: "never", sourceTokenUuid, targetTokenUuid, remainingRounds };
  } else {
    if (!environment.isTokenWithinFeet) throw new Error("CASTING_CIRCLE_SCENE_GEOMETRY_UNAVAILABLE");
    provider = { providerId, providerKind: "circleOfPower", sourceId: talent.uuid, usesRemaining: 1, reset: "never", sourceTokenUuid, remainingRounds };
  }
  const result = freeze({ actorUuid, providerId, providerKind: provider.providerKind, sourceTokenUuid, ...(provider.targetTokenUuid ? { targetTokenUuid: provider.targetTokenUuid } : {}), remainingRounds, radiusFeet: provider.providerKind === "circleOfPower" ? 10 : undefined });
  const next = freeze({ ...structuredClone(state), revision: state.revision + 1, rerollProviders: [...state.rerollProviders, provider], receipts: [...state.receipts, receiptForState(command, result)], events: [...state.events, { eventId: environment.createId(), type: command.kind, revision: state.revision + 1, timestamp: environment.now(), payload: result }] });
  await actor.update({ "system.casting": next }); const event = castingEvent(environment, command, providerId, state.revision + 1, command.kind, result); environment.emit(event);
  return success(command.kind, result, [event]);
}

async function consumeLodestoneChunk(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  const actorUuid = required(command.actorUuid, "CASTING_ACTOR_REQUIRED");
  const tokenUuid = required(command.tokenUuid, "CASTING_TOKEN_REQUIRED");
  const [actor, token] = await Promise.all([environment.resolveActor(actorUuid), environment.resolveToken(tokenUuid)]);
  if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND");
  assertOwner(actor, environment.user());
  if (!token || (token.actor?.uuid ?? token.actorUuid) !== actor.uuid) throw new Error("CASTING_TOKEN_ACTOR_MISMATCH");
  const state = normalizeActorCastingState(actor.system.casting);
  const prior = state.receipts.find((entry) => entry.commandId === command.commandId);
  if (prior) {
    if (prior.payloadHash !== stableRuleDigest(command)) throw new Error("CASTING_COMMAND_ID_CONFLICT");
    return success(command.kind, structuredClone(prior.result), []);
  }
  if (command.expectedCastingStateRevision !== state.revision) throw new Error("CASTING_STATE_REVISION_MISMATCH");
  const channel = String(command.payload.channel ?? "");
  if (channel !== "magick" && channel !== "faith") throw new Error("CASTING_CHANNEL_INVALID");
  if (state.activeEffects.some((entry) => entry.status === "active" && entry.effectNodeId === `provider.lodestoneChunk.${channel}`)) throw new Error("CASTING_LODESTONE_CHUNK_ALREADY_ACTIVE");
  const itemId = required(String(command.payload.itemId ?? "") || undefined, "CASTING_LODESTONE_CHUNK_REQUIRED");
  const item = [...actor.items].find((entry) => entry.id === itemId);
  if (!item || item.system.catalogId !== "trapping.lodestone-chunk" || item.system.inventoryLocation !== "carried" || Number(item.system.quantity ?? 0) < 1) throw new Error("CASTING_LODESTONE_CHUNK_UNAVAILABLE");
  if (!environment.consumeInventoryItem || !environment.compensateInventoryConsumption || !environment.applyCondition) throw new Error("CASTING_LODESTONE_CHUNK_AUTHORITY_UNAVAILABLE");
  const inventoryCommandId = `${command.commandId}:lodestone-chunk`;
  const consumed = await environment.consumeInventoryItem(actor, itemId, 1, inventoryCommandId, `Lodestone Chunk for ${channel}`);
  const durationFace = Math.floor(environment.random() * 6) + 1;
  const corruptionFace = Math.floor(environment.random() * 6) + 1;
  const durationReceiptId = environment.createId();
  const corruptionReceiptId = environment.createId();
  const effectId = environment.createId();
  let corruptionResolutionIds: readonly string[] = [];
  try {
    corruptionResolutionIds = await environment.applyCondition(actor, "corruption", corruptionFace, `${command.commandId}:corruption`);
    const effect = freeze({ schemaVersion: 1 as const, effectId, revision: 0, status: "active" as const, sourceItemUuid: consumed.itemUuid, casterTokenUuid: tokenUuid, targetTokenUuid: tokenUuid, targetActorUuid: actor.uuid, effectNodeId: `provider.lodestoneChunk.${channel}`, remaining: durationFace * 10, unit: "minutes" as const, durationReceiptId });
    const result = freeze({ actorUuid, tokenUuid, channel, effectId, durationFace, durationMinutes: durationFace * 10, durationReceiptId, corruptionFace, corruptionReceiptId, corruptionResolutionIds, inventoryCommandId });
    const activeEffects = [...state.activeEffects, effect];
    const next = freeze({ ...structuredClone(state), revision: state.revision + 1, activeEffects, activeEffectIds: activeEffects.filter((entry) => entry.status === "active").map((entry) => entry.effectId), receipts: [...state.receipts, receiptForState(command, result)], events: [...state.events, { eventId: environment.createId(), type: "casting.lodestoneChunkConsumed", revision: state.revision + 1, timestamp: environment.now(), payload: result }] });
    await actor.update({ "system.casting": next });
    const event = castingEvent(environment, command, effectId, state.revision + 1, "casting.lodestoneChunkConsumed", result); environment.emit(event);
    return success(command.kind, result, [event]);
  } catch (error) {
    if (!corruptionResolutionIds.length) await environment.compensateInventoryConsumption(actor, inventoryCommandId, `${command.commandId}:lodestone-chunk:compensate`, "Lodestone Chunk activation failed").catch(() => undefined);
    throw error;
  }
}

async function rerollDie(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  assertOwner(context.actor, environment.user());
  if (!["awaitingContinuation", "awaitingBacklashChoice", "awaitingBacklashResolution", "committingCosts", "awaitingTargetResponses"].includes(context.workflow.status)) throw new Error("CASTING_REROLL_PHASE_ILLEGAL");
  const receiptId = required(String(command.payload.receiptId ?? "") || undefined, "CASTING_ROLL_RECEIPT_REQUIRED");
  const rootDieId = required(String(command.payload.rootDieId ?? "") || undefined, "CASTING_ROOT_DIE_REQUIRED");
  const providerId = required(String(command.payload.providerId ?? "") || undefined, "CASTING_REROLL_PROVIDER_REQUIRED");
  const receiptIndex = context.workflow.rollReceipts.findIndex((entry) => entry.receiptId === receiptId);
  if (receiptIndex !== context.workflow.rollReceipts.length - 1) throw new Error("CASTING_REROLL_LATEST_RECEIPT_REQUIRED");
  const originalReceipt = context.workflow.rollReceipts[receiptIndex]!;
  const rootIndex = originalReceipt.rootDice.findIndex((entry) => entry.rootDieId === rootDieId); if (rootIndex < 0) throw new Error("CASTING_ROOT_DIE_NOT_FOUND");
  if (originalReceipt.rootDice[rootIndex]!.replacedByChainId) throw new Error("CASTING_ROOT_DIE_ALREADY_REROLLED");
  const state = normalizeActorCastingState(context.actor.system.casting); const providerIndex = state.rerollProviders.findIndex((entry) => entry.providerId === providerId && entry.usesRemaining > 0);
  if (providerIndex < 0) throw new Error("CASTING_REROLL_PROVIDER_UNAVAILABLE");
  const selectedProvider = state.rerollProviders[providerIndex]!;
  if (selectedProvider.providerKind === "anointment" && (context.workflow.powerSnapshot.kind !== "miracle" || !selectedProvider.targetTokenUuid || !context.workflow.branches.some((entry) => entry.tokenUuid === selectedProvider.targetTokenUuid))) throw new Error("CASTING_ANOINTMENT_TARGET_MISMATCH");
  if (selectedProvider.providerKind === "circleOfPower" && (!selectedProvider.sourceTokenUuid || !environment.isTokenWithinFeet || !await environment.isTokenWithinFeet(selectedProvider.sourceTokenUuid, context.workflow.casterTokenUuid, 10))) throw new Error("CASTING_CIRCLE_TOKEN_OUTSIDE");
  const replacement = rollExplodingD10(`${rootDieId}:replacement:${command.commandId}`, { d10: () => Math.floor(environment.random() * 10) + 1 });
  const rootDice = originalReceipt.rootDice.map((entry, index) => index === rootIndex ? { ...entry, replacedByChainId: replacement.rootDieId } : entry);
  const effectiveChains = rootDice.map((entry) => entry.replacedByChainId === replacement.rootDieId ? replacement : entry);
  const histogram = castingFaceHistogram(effectiveChains); const pairCount = countDisjointCastingPairs(effectiveChains);
  const eightsCount = context.workflow.powerSnapshot.kind === "spell" ? histogram["8"] ?? 0 : 0;
  const allOnes = effectiveChains.every((entry) => entry.faces.length === 1 && entry.faces[0] === 1);
  const diceTotal = effectiveChains.reduce((sum, entry) => sum + entry.total, 0); const contributionTotal = originalReceipt.contributions.reduce((sum, entry) => sum + entry.amount, 0);
  const rollTotal = diceTotal + contributionTotal; const progressAfter = originalReceipt.progressBefore + rollTotal; const backlashStepsAdded = pairCount + eightsCount + (allOnes ? 3 : 0);
  const outcome = allOnes ? "terminalAllOnes" : progressAfter >= context.workflow.castingHits ? "completed" : "incomplete";
  const receipt: CastingRollReceiptV1 = freeze({ ...structuredClone(originalReceipt), rootDice, replacementChains: [...originalReceipt.replacementChains, replacement], faceHistogram: histogram, pairCount, eightsCount, allOnes, rollTotal, progressAfter, backlashStepsAdded, outcome });
  const priorSteps = context.workflow.backlashSteps - originalReceipt.backlashStepsAdded; const backlashSteps = priorSteps + backlashStepsAdded;
  const terminalIntent = outcome === "completed" ? "complete" as const : outcome === "terminalAllOnes" ? "failedAllOnes" as const : undefined;
  const status = outcome === "incomplete" ? "awaitingContinuation" : backlashSteps > 0 ? "awaitingBacklashChoice" : nextAfterBacklash(context.workflow, terminalIntent!);
  const providers = state.rerollProviders.map((entry, index) => index === providerIndex ? { ...entry, usesRemaining: entry.usesRemaining - 1 } : entry);
  const nextState = freeze({ ...structuredClone(state), revision: state.revision + 1, rerollProviders: providers, receipts: [...state.receipts, receiptForState(command, { providerId, receiptId, rootDieId })], events: [...state.events, { eventId: environment.createId(), type: "casting.rerollUsed", revision: state.revision + 1, timestamp: environment.now(), payload: freeze({ providerId, receiptId, rootDieId }) }] });
  await context.actor.update({ "system.casting": nextState });
  try {
    return await persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status, accumulatedTotal: progressAfter, backlashSteps, ...(terminalIntent ? { terminalIntent } : {}), rollReceipts: context.workflow.rollReceipts.map((entry, index) => index === receiptIndex ? receipt : entry) }, "casting.dieRerolled", { providerId, receiptId, rootDieId, replacementChainId: replacement.rootDieId });
  } catch (error) {
    await context.actor.update({ "system.casting": state }).catch(() => undefined);
    throw error;
  }
}

async function mutateCastingWorld(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.getWorldState || !environment.setWorldState) throw new Error("CASTING_WORLD_AUTHORITY_UNAVAILABLE");
  const state = environment.getWorldState();
  const prior = state.receipts.find((entry) => entry.commandId === command.commandId);
  if (prior) {
    if (prior.payloadHash !== stableRuleDigest(command)) throw new Error("CASTING_COMMAND_ID_CONFLICT");
    return success(command.kind, structuredClone(prior.result), []);
  }
  if (command.expectedWorldResolutionRevision !== state.revision) throw new Error("CASTING_WORLD_REVISION_MISMATCH");
  const user = environment.user(); let precedents = [...state.precedents]; const result: Record<string, unknown> = {}; const restoredActors: { actor: FoundryActorDocument; prior: unknown }[] = [];
  if (command.kind === "spontaneous.prepare" || command.kind === "spontaneous.propose") {
    const actorUuid = required(command.actorUuid, "CASTING_ACTOR_REQUIRED"); const actor = await environment.resolveActor(actorUuid);
    if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND"); assertOwner(actor, user);
    const existingId = command.kind === "spontaneous.propose" ? String(command.payload.precedentId ?? "") : "";
    if (existingId) {
      const index = precedents.findIndex((entry) => entry.precedentId === existingId && entry.ownerActorUuid === actorUuid); if (index < 0) throw new Error("CASTING_PRECEDENT_NOT_FOUND");
      const current = precedents[index]!; if (current.authorUserId !== user.id && !user.isGM) throw new Error("CASTING_PRECEDENT_PERMISSION_DENIED");
      if (current.status !== "draft") throw new Error("CASTING_PRECEDENT_NOT_DRAFT");
      if (integer(command.payload.expectedPrecedentRevision, "CASTING_PRECEDENT_REVISION_REQUIRED") !== current.revision) throw new Error("CASTING_PRECEDENT_REVISION_MISMATCH");
      precedents[index] = { ...current, status: "proposed", revision: current.revision + 1 }; result.precedentId = existingId; result.precedentRevision = current.revision + 1;
    } else {
    const power = typedProposedPower(command.payload.power);
    const channel = power.kind === "spell" ? "magick" : "faith";
    const affiliationId = String(command.payload.affiliationId ?? power.windId ?? power.faceId ?? "");
    if (!affiliationId) throw new Error("CASTING_AFFILIATION_REQUIRED");
    const precedentId = environment.createId(); const minimumBand = spontaneousBand(command.payload.minimumBand);
    if (power.castingHits !== minimumBand) throw new Error("CASTING_PRECEDENT_CH_BAND_MISMATCH");
    precedents.push({ schemaVersion: 1, precedentId, revision: 0, status: command.kind === "spontaneous.propose" ? "proposed" : "draft", channel, affiliationId: affiliationId as any, intent: required(String(command.payload.intent ?? "") || undefined, "CASTING_INTENT_REQUIRED"), minimumBand, power, authorUserId: user.id, ownerActorUuid: actorUuid });
    result.precedentId = precedentId;
    }
  } else if (["spontaneous.approve", "spontaneous.reject", "casting.precedent.revise", "casting.precedent.archive"].includes(command.kind)) {
    if (!user.isGM) throw new Error("CASTING_GM_REQUIRED");
    const precedentId = required(String(command.payload.precedentId ?? "") || undefined, "CASTING_PRECEDENT_REQUIRED");
    const decisionNote = required(String(command.payload.decisionNote ?? command.payload.reason ?? "") || undefined, "CASTING_PRECEDENT_DECISION_NOTE_REQUIRED");
    const index = precedents.findIndex((entry) => entry.precedentId === precedentId); if (index < 0) throw new Error("CASTING_PRECEDENT_NOT_FOUND");
    const current = precedents[index]!; const expected = integer(command.payload.expectedPrecedentRevision, "CASTING_PRECEDENT_REVISION_REQUIRED");
    if (current.revision !== expected) throw new Error("CASTING_PRECEDENT_REVISION_MISMATCH");
    if (command.kind === "spontaneous.approve" && current.status !== "proposed") throw new Error("CASTING_PRECEDENT_NOT_PROPOSED");
    if (command.kind === "spontaneous.reject" && current.status !== "proposed") throw new Error("CASTING_PRECEDENT_NOT_PROPOSED");
    const status = command.kind === "spontaneous.approve" ? "approved" : command.kind === "spontaneous.reject" ? "rejected" : command.kind === "casting.precedent.archive" ? "archived" : current.status;
    const power = command.kind === "casting.precedent.revise" ? typedProposedPower(command.payload.power) : current.power;
    precedents[index] = { ...current, status, power, revision: current.revision + 1, ...(command.kind === "spontaneous.approve" ? { approvedByUserId: user.id } : {}) };
    result.precedentId = precedentId; result.precedentRevision = current.revision + 1; result.decisionNote = decisionNote;
  } else if (command.kind === "casting.session.resetUses") {
    if (!user.isGM) throw new Error("CASTING_GM_REQUIRED");
    const auditNote = required(String(command.payload.auditNote ?? "") || undefined, "CASTING_AUDIT_NOTE_REQUIRED");
    result.currentSessionLabel = required(String(command.payload.sessionLabel ?? "") || undefined, "CASTING_SESSION_LABEL_REQUIRED"); result.auditNote = auditNote;
    if (!environment.listActors) throw new Error("CASTING_ACTOR_LIST_AUTHORITY_UNAVAILABLE");
    let resetCount = 0;
    for (const actor of environment.listActors()) {
      if (actor.type !== "descendant" && actor.type !== "npc") continue;
      const prior = normalizeActorCastingState(actor.system.casting);
      const rerollProviders = prior.rerollProviders.map((entry) => entry.reset === "session" ? { ...entry, usesRemaining: 1 } : entry);
      const suppressions = prior.suppressions.map((entry) => entry.reset === "session" ? { ...entry, usesRemaining: 1 } : entry);
      if (JSON.stringify(rerollProviders) === JSON.stringify(prior.rerollProviders) && JSON.stringify(suppressions) === JSON.stringify(prior.suppressions)) continue;
      restoredActors.push({ actor, prior: structuredClone(actor.system.casting) });
      await actor.update({ "system.casting": freeze({ ...structuredClone(prior), revision: prior.revision + 1, rerollProviders, suppressions, events: [...prior.events, { eventId: environment.createId(), type: "casting.sessionUsesReset", revision: prior.revision + 1, timestamp: environment.now(), payload: freeze({ sessionLabel: result.currentSessionLabel }) }] }) });
      resetCount += 1;
    }
    result.actorCount = resetCount;
  } else throw new Error(`CASTING_COMMAND_NOT_IMPLEMENTED:${command.kind}`);
  const revision = state.revision + 1; const timestamp = environment.now(); const eventId = environment.createId();
  const next: CastingWorldStateV1 = freeze({ ...structuredClone(state), revision, precedents, precedentIds: precedents.map((entry) => entry.precedentId), ...(result.currentSessionLabel ? { currentSessionLabel: String(result.currentSessionLabel) } : {}), events: [...state.events, { eventId, type: command.kind, revision, timestamp, payload: freeze({ ...result }) }], receipts: [...state.receipts, receipt(command, { ...result, revision })] });
  try { await environment.setWorldState(next); }
  catch (error) {
    for (const entry of restoredActors.reverse()) await entry.actor.update({ "system.casting": entry.prior }).catch(() => undefined);
    throw error;
  }
  const event = castingEvent(environment, command, "casting-world", revision, command.kind, result); environment.emit(event);
  return success(command.kind, freeze({ ...result, revision }), [event]);
}

async function mutateActiveEffect(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  const actorUuid = required(command.actorUuid, "CASTING_ACTOR_REQUIRED"); const actor = await environment.resolveActor(actorUuid);
  if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND");
  if (!environment.user().isGM) assertOwner(actor, environment.user());
  const state = normalizeActorCastingState(actor.system.casting); const prior = state.receipts.find((entry) => entry.commandId === command.commandId);
  if (prior) { if (prior.payloadHash !== stableRuleDigest(command)) throw new Error("CASTING_COMMAND_ID_CONFLICT"); return success(command.kind, structuredClone(prior.result), []); }
  if (command.expectedCastingStateRevision !== state.revision) throw new Error("CASTING_STATE_REVISION_MISMATCH");
  const effectId = required(String(command.payload.effectId ?? "") || undefined, "CASTING_ACTIVE_EFFECT_REQUIRED"); const index = state.activeEffects.findIndex((entry) => entry.effectId === effectId);
  if (index < 0) throw new Error("CASTING_ACTIVE_EFFECT_NOT_FOUND"); const current = state.activeEffects[index]!;
  if (current.status !== "active") throw new Error("CASTING_ACTIVE_EFFECT_NOT_ACTIVE");
  let updated = current;
  if (command.kind === "casting.duration.advance") {
    if (!environment.user().isGM) throw new Error("CASTING_GM_REQUIRED");
    const amount = integer(command.payload.amount, "CASTING_DURATION_AMOUNT_INVALID"); if (amount < 1) throw new Error("CASTING_DURATION_AMOUNT_INVALID");
    if (command.payload.unit !== current.unit) throw new Error("CASTING_DURATION_UNIT_MISMATCH");
    const remaining = Math.max(0, current.remaining - amount); updated = { ...current, revision: current.revision + 1, remaining, status: remaining === 0 ? "expired" : "active" };
  } else {
    const authority = String(command.payload.authority ?? ""); if (!environment.user().isGM && authority !== "owner") throw new Error("CASTING_DISPEL_AUTHORITY_REQUIRED");
    if (current.resolutionId) throw new Error("CASTING_DISPEL_DOMAIN_INVERSE_PLAN_REQUIRED");
    updated = { ...current, revision: current.revision + 1, status: "dispelled" };
  }
  const activeEffects = state.activeEffects.map((entry, entryIndex) => entryIndex === index ? updated : entry); const result = { actorUuid, effectId, status: updated.status, remaining: updated.remaining, revision: state.revision + 1 };
  const next = freeze({ ...structuredClone(state), revision: state.revision + 1, activeEffects, activeEffectIds: activeEffects.filter((entry) => entry.status === "active").map((entry) => entry.effectId), receipts: [...state.receipts, receiptForState(command, result)], events: [...state.events, { eventId: environment.createId(), type: command.kind, revision: state.revision + 1, timestamp: environment.now(), payload: freeze(result) }] });
  await actor.update({ "system.casting": next }); const event = castingEvent(environment, command, effectId, state.revision + 1, command.kind, result); environment.emit(event);
  return success(command.kind, freeze(result), [event]);
}

async function prepareSpontaneous(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.getWorldState) throw new Error("CASTING_WORLD_AUTHORITY_UNAVAILABLE");
  const existing = await environment.findWorkflowByCommandId?.(command.commandId); const existingWorkflow = existing?.flags.witchIron?.castingWorkflow;
  if (existingWorkflow) return success(command.kind, { workflowMessageUuid: existing!.uuid, workflow: freeze(existingWorkflow) }, []);
  const state = environment.getWorldState(); const precedentId = required(String(command.payload.precedentId ?? "") || undefined, "CASTING_PRECEDENT_REQUIRED");
  const precedent = state.precedents.find((entry) => entry.precedentId === precedentId && entry.status === "approved"); if (!precedent) throw new Error("CASTING_APPROVED_PRECEDENT_REQUIRED");
  const expectedPrecedentRevision = integer(command.payload.expectedPrecedentRevision, "CASTING_PRECEDENT_REVISION_REQUIRED"); if (precedent.revision !== expectedPrecedentRevision) throw new Error("CASTING_PRECEDENT_REVISION_MISMATCH");
  const actorUuid = required(command.actorUuid, "CASTING_ACTOR_REQUIRED"); const tokenUuid = required(command.tokenUuid, "CASTING_TOKEN_REQUIRED");
  const [actor, token] = await Promise.all([environment.resolveActor(actorUuid), environment.resolveToken(tokenUuid)]); if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND"); assertOwner(actor, environment.user());
  if (!token || (token.actor?.uuid ?? token.actorUuid) !== actor.uuid) throw new Error("CASTING_TOKEN_ACTOR_MISMATCH");
  const profile = buildCastingProfile(actor); const channel = precedent.channel; const affiliationIds = channel === "magick" ? profile.state.affinities : profile.state.devotions;
  if (!(affiliationIds as readonly string[]).includes(precedent.affiliationId)) throw new Error("CASTING_AFFILIATION_NOT_AVAILABLE"); const channelProfile = profile[channel]; if (channelProfile.blockers.length) throw new Error(`CASTING_PROFILE_BLOCKED:${channelProfile.blockers.join("|")}`);
  if (!canUseSpontaneousPower(actor, precedent.power)) throw new Error("CASTING_SPONTANEOUS_PROVIDER_FORBIDS_CHANNEL");
  const selectedPool = integer(command.payload.selectedPool, "CASTING_POOL_REQUIRED"); if (selectedPool < 1 || selectedPool > channelProfile.effectiveMaximum) throw new Error("CASTING_POOL_OUT_OF_RANGE");
  const targetTokenUuids = stringArray(command.payload.targetTokenUuids); const branches = await buildBranches(targetTokenUuids, precedent.power, environment, optionalDeclaredLocation(command.payload.location)); validateTargetCount(precedent.power, branches.length, tokenUuid, targetTokenUuids);
  const fallback = precedent.fallbackPrecedentId ? state.precedents.find((entry) => entry.precedentId === precedent.fallbackPrecedentId && entry.status === "approved" && entry.channel === channel && entry.affiliationId === precedent.affiliationId) : undefined;
  const workflowId = environment.createId(); const timestamp = environment.now(); const sourceItemUuid = `CastingPrecedent.${precedent.precedentId}`;
  const event = castingEvent(environment, command, workflowId, 0, "spontaneous.prepared", { actorUuid, tokenUuid, precedentId, targetCount: branches.length });
  const workflow: CastingWorkflowRecordV1 = freeze({ schemaVersion: CASTING_WORKFLOW_SCHEMA_VERSION, workflowId, revision: 0, status: "awaitingCastingRoll", representedUserId: command.representedUserId, casterActorUuid: actor.uuid, casterTokenUuid: token.uuid, casterActorLabel: actor.name, casterTokenLabel: token.name, sourceItemUuid, castingMode: "spontaneousSingle", spontaneousPrecedentId: precedentId, spontaneousPrecedentRevision: precedent.revision, ...(fallback ? { fallbackPowerSnapshot: fallback.power } : {}), powerSnapshot: precedent.power, registryVersion: POWER_CONTENT_REGISTRY_VERSION, selectedPool, effectiveMaximum: channelProfile.effectiveMaximum, castingHits: precedent.minimumBand, accumulatedTotal: 0, backlashSteps: 0, rollReceipts: [], branches, activeEffectIds: [], events: [{ eventId: event.id, type: event.type, revision: 0, timestamp, payload: event.payload }], receipts: [receipt(command, { workflowId, status: "awaitingCastingRoll" })], resolutionIds: [] });
  const message = await environment.createMessage({ content: renderCastingCard(workflow), speaker: { actor: actor.id, token: tokenUuid }, flags: { witchIron: { castingWorkflow: structuredClone(workflow) } } }); environment.emit({ ...event, workflowMessageUuid: message.uuid });
  return success(command.kind, { workflowMessageUuid: message.uuid, workflow }, [{ ...event, workflowMessageUuid: message.uuid }]);
}

async function mutateActorCasting(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  const actorUuid = required(command.actorUuid, "CASTING_ACTOR_REQUIRED");
  const actor = await environment.resolveActor(actorUuid); if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND");
  const user = environment.user(); const gmOnly = command.kind !== "casting.memorization.propose";
  if (gmOnly && !user.isGM) throw new Error("CASTING_GM_REQUIRED");
  if (!gmOnly) assertOwner(actor, user);
  const state = normalizeActorCastingState(actor.system.casting);
  const prior = state.receipts.find((entry) => entry.commandId === command.commandId);
  if (prior) {
    if (prior.payloadHash !== stableRuleDigest(command)) throw new Error("CASTING_COMMAND_ID_CONFLICT");
    return success(command.kind, structuredClone(prior.result), []);
  }
  if (command.expectedCastingStateRevision !== state.revision) throw new Error("CASTING_STATE_REVISION_MISMATCH");
  let next = structuredClone(state); const result: Record<string, unknown> = { actorUuid };
  if (command.kind === "casting.profile.configureNpcRatings") {
    if (actor.type !== "npc") throw new Error("CASTING_NPC_REQUIRED");
    const magick = integer(command.payload.magick, "CASTING_MAGICK_RATING_INVALID"); const faith = integer(command.payload.faith, "CASTING_FAITH_RATING_INVALID");
    if (magick < 0 || faith < 0) throw new Error("CASTING_RATING_NEGATIVE");
    result.ratings = { magick, faith };
    await actor.update({ "system.castingRatings": { magick, faith } });
  } else if (command.kind === "casting.affiliation.set") {
    const affinities = stringArray(command.payload.affinities).filter((id) => POWER_CONTENT_REGISTRY.some((power) => power.windId === id));
    const devotions = stringArray(command.payload.devotions).filter((id) => POWER_CONTENT_REGISTRY.some((power) => power.faceId === id));
    if (affinities.length !== stringArray(command.payload.affinities).length || devotions.length !== stringArray(command.payload.devotions).length) throw new Error("CASTING_AFFILIATION_UNKNOWN");
    next.affinities = [...new Set(affinities)] as typeof next.affinities; next.devotions = [...new Set(devotions)] as typeof next.devotions;
    result.affinities = next.affinities; result.devotions = next.devotions;
  } else if (command.kind === "casting.power.grantLearned") {
    const powerId = String(command.payload.powerId ?? ""); if (!POWER_CONTENT_REGISTRY.some((entry) => entry.canonicalId === powerId)) throw new Error("CASTING_POWER_UNKNOWN");
    if (!next.learnedPowers.some((entry) => entry.powerId === powerId)) next.learnedPowers = [...next.learnedPowers, { powerId, sourceId: String(command.payload.sourceId ?? "gmGrant"), grantedAtRevision: state.revision + 1 }];
    result.powerId = powerId;
  } else if (command.kind === "casting.power.removeLearned") {
    const powerId = String(command.payload.powerId ?? ""); next.learnedPowers = next.learnedPowers.filter((entry) => entry.powerId !== powerId); result.powerId = powerId;
  } else if (command.kind === "casting.memorization.propose") {
    const powerId = String(command.payload.powerId ?? ""); if (!POWER_CONTENT_REGISTRY.some((entry) => entry.canonicalId === powerId)) throw new Error("CASTING_POWER_UNKNOWN");
    validateMemorizationProposal(actor, powerId);
    const memorizationId = environment.createId(); next.memorizedPowers = [...next.memorizedPowers, { memorizationId, powerId, proposedByUserId: user.id, status: "proposed", revision: 0 }]; result.memorizationId = memorizationId;
  } else if (command.kind === "casting.memorization.approve") {
    const memorizationId = String(command.payload.memorizationId ?? ""); const index = next.memorizedPowers.findIndex((entry) => entry.memorizationId === memorizationId && entry.status === "proposed");
    if (index < 0) throw new Error("CASTING_MEMORIZATION_PROPOSAL_NOT_FOUND");
    const proposal = next.memorizedPowers[index]!;
    if (command.payload.approved !== false) validateMemorizationProposal(actor, proposal.powerId, memorizationId);
    next.memorizedPowers = next.memorizedPowers.map((entry, entryIndex) => entryIndex === index
      ? { ...proposal, status: command.payload.approved === false ? "rejected" : "approved", approvedByUserId: user.id, revision: proposal.revision + 1 }
      : entry);
    result.memorizationId = memorizationId;
  }
  const revision = state.revision + 1; const eventId = environment.createId(); const timestamp = environment.now();
  result.revision = revision; next.revision = revision;
  next.events = [...next.events, { eventId, type: command.kind, revision, timestamp, payload: freeze({ ...result }) }];
  next.receipts = [...next.receipts, receipt(command, { ...result })];
  await actor.update({ "system.casting": freeze(next) });
  const event = castingEvent(environment, command, actor.uuid, revision, command.kind, result); environment.emit(event);
  return success(command.kind, freeze(result), [event]);
}

async function configureLegacyPower(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.user().isGM) throw new Error("CASTING_GM_REQUIRED");
  const itemUuid = required(command.itemUuid, "CASTING_ITEM_REQUIRED"); const item = await environment.resolveItem(itemUuid);
  if (!item || (item.type !== "spell" && item.type !== "miracle")) throw new Error("CASTING_POWER_ITEM_NOT_FOUND");
  const prior = Array.isArray(item.system.commandReceipts) ? item.system.commandReceipts.find((entry: any) => entry.commandId === command.commandId) : undefined;
  if (prior) { if (prior.payloadHash !== stableRuleDigest(command)) throw new Error("CASTING_COMMAND_ID_CONFLICT"); return success(command.kind, structuredClone(prior.result), []); }
  const currentRevision = safeRevision(item.system); if (command.expectedItemRevision !== currentRevision) throw new Error("CASTING_ITEM_REVISION_MISMATCH");
  const proposed = command.payload.power; if (!proposed || typeof proposed !== "object") throw new Error("CASTING_TYPED_POWER_REQUIRED");
  const power = structuredClone(proposed) as PowerItemDataV1;
  if (power.schemaVersion !== 1 || power.registryVersion !== POWER_CONTENT_REGISTRY_VERSION || power.kind !== item.type || power.configurationStatus !== "configured" || power.mechanicsSource !== "approvedPrecedent") throw new Error("CASTING_POWER_CONFIGURATION_INVALID");
  if (!Array.isArray(power.effects) || power.effects.some((node) => !node.nodeId || node.automation === "unsupported")) throw new Error("CASTING_POWER_EFFECTS_INVALID");
  const next = { ...power, revision: currentRevision + 1, commandReceipts: [...(Array.isArray(item.system.commandReceipts) ? item.system.commandReceipts : []), receipt(command, { itemUuid, revision: currentRevision + 1 })] };
  await item.update(Object.fromEntries(Object.entries(next).map(([key, value]) => [`system.${key}`, value])));
  return success(command.kind, freeze({ itemUuid, revision: currentRevision + 1 }), []);
}

async function prepare(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  const existing = await environment.findWorkflowByCommandId?.(command.commandId);
  const existingWorkflow = existing?.flags.witchIron?.castingWorkflow;
  if (existingWorkflow) return success(command.kind, { workflowMessageUuid: existing!.uuid, workflow: freeze(existingWorkflow) }, []);
  const actorUuid = required(command.actorUuid, "CASTING_ACTOR_REQUIRED");
  const tokenUuid = required(command.tokenUuid, "CASTING_TOKEN_REQUIRED");
  const itemUuid = required(command.itemUuid, "CASTING_ITEM_REQUIRED");
  const [actor, token, item] = await Promise.all([environment.resolveActor(actorUuid), environment.resolveToken(tokenUuid), environment.resolveItem(itemUuid)]);
  if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND");
  assertOwner(actor, environment.user());
  if (!token || (token.actor?.uuid ?? token.actorUuid) !== actor.uuid) throw new Error("CASTING_TOKEN_ACTOR_MISMATCH");
  if (!item || (item.type !== "spell" && item.type !== "miracle")) throw new Error("CASTING_POWER_ITEM_NOT_FOUND");
  if (item.parent && item.parent.uuid !== actor.uuid) throw new Error("CASTING_POWER_NOT_OWNED");
  const power = structuredClone(item.system) as PowerItemDataV1;
  if (power.schemaVersion !== 1 || power.registryVersion !== POWER_CONTENT_REGISTRY_VERSION || power.configurationStatus !== "configured") throw new Error("CASTING_POWER_NOT_CONFIGURED");
  const profile = buildCastingProfile(actor);
  const channel = power.kind === "spell" ? "magick" : "faith";
  const channelProfile = profile[channel];
  if (channelProfile.blockers.length) throw new Error(`CASTING_PROFILE_BLOCKED:${channelProfile.blockers.join("|")}`);
  if (power.canonicalId && !profile.visiblePowerIds.includes(power.canonicalId) && !environment.user().isGM) throw new Error("CASTING_POWER_NOT_GRANTED");
  if (channel === "magick" && power.windId && !profile.state.affinities.includes(power.windId)) throw new Error("CASTING_WIND_NOT_AVAILABLE");
  if (channel === "faith" && power.faceId && !profile.state.devotions.includes(power.faceId)) throw new Error("CASTING_FACE_NOT_AVAILABLE");
  if (!canCastListedPower(actor, power)) throw new Error("CASTING_LISTED_POWER_NOT_MEMORIZED");
  const battlePrayerNoRoll = command.payload.castingMode === "battlePrayerNoRoll";
  if (battlePrayerNoRoll) {
    if (power.kind !== "miracle" || !power.canonicalId) throw new Error("CASTING_BATTLE_PRAYER_MIRACLE_REQUIRED");
    const hasProvider = [...actor.items].some((entry) => entry.type === "talent" && String(entry.system.canonicalId ?? entry.system.talentId ?? "") === "talent.battle-prayers");
    if (!hasProvider) throw new Error("CASTING_BATTLE_PRAYER_PROVIDER_REQUIRED");
    if (!profile.state.memorizedPowers.some((entry) => entry.status === "approved" && entry.powerId === power.canonicalId)) throw new Error("CASTING_BATTLE_PRAYER_MEMORIZED_REQUIRED");
    if (power.castingHits > channelProfile.effectiveMaximum * 10) throw new Error("CASTING_BATTLE_PRAYER_CH_LIMIT_EXCEEDED");
  }
  const selectedPool = battlePrayerNoRoll ? 0 : integer(command.payload.selectedPool, "CASTING_POOL_REQUIRED");
  if (!battlePrayerNoRoll && (selectedPool < 1 || selectedPool > channelProfile.effectiveMaximum)) throw new Error("CASTING_POOL_OUT_OF_RANGE");
  const targetTokenUuids = stringArray(command.payload.targetTokenUuids);
  const branches = await buildBranches(targetTokenUuids, power, environment, optionalDeclaredLocation(command.payload.location));
  validateTargetCount(power, branches.length, tokenUuid, targetTokenUuids);
  let providers: CastingWorkflowRecordV1["providers"];
  const splinterItemId = String(command.payload.lodestoneSplinterItemId ?? "");
  if (battlePrayerNoRoll && splinterItemId) throw new Error("CASTING_BATTLE_PRAYER_HAS_NO_ROLL_TO_AUGMENT");
  if (splinterItemId) {
    if (!environment.consumeInventoryItem) throw new Error("CASTING_INVENTORY_AUTHORITY_UNAVAILABLE");
    const splinter = actor.items.get(splinterItemId);
    if (!splinter || splinter.system.catalogId !== "trapping.lodestone-splinter" || Number(splinter.system.quantity ?? 0) < 1 || splinter.system.inventoryLocation !== "carried") throw new Error("CASTING_LODESTONE_SPLINTER_UNAVAILABLE");
    const inventoryCommandId = `${command.commandId}:lodestone-splinter`;
    const consumed = await environment.consumeInventoryItem(actor, splinterItemId, 1, inventoryCommandId, `Lodestone Splinter for ${power.name}`);
    providers = freeze({ lodestoneSplinter: { itemId: splinterItemId, itemUuid: consumed.itemUuid, catalogId: consumed.catalogId, inventoryCommandId, corruptionResolutionIds: [] } });
  }
  const workflowId = environment.createId();
  const timestamp = environment.now();
  const event = castingEvent(environment, command, workflowId, 0, "casting.prepared", { actorUuid, tokenUuid, itemUuid, targetCount: branches.length });
  const workflow: CastingWorkflowRecordV1 = freeze({
    schemaVersion: CASTING_WORKFLOW_SCHEMA_VERSION,
    workflowId,
    revision: 0,
    status: battlePrayerNoRoll ? (power.effects.some((node) => node.automation === "gmInput") ? "awaitingGmInput" : branches.some((branch) => branch.requiredResponseKind) ? "awaitingTargetResponses" : "committingCosts") : "awaitingCastingRoll",
    representedUserId: command.representedUserId,
    casterActorUuid: actor.uuid,
    casterTokenUuid: token.uuid,
    casterActorLabel: actor.name,
    casterTokenLabel: token.name,
    sourceItemUuid: item.uuid,
    castingMode: battlePrayerNoRoll ? "battlePrayerNoRoll" : "listedExtended",
    powerSnapshot: power,
    registryVersion: POWER_CONTENT_REGISTRY_VERSION,
    selectedPool,
    effectiveMaximum: channelProfile.effectiveMaximum,
    castingHits: power.castingHits,
    accumulatedTotal: 0,
    backlashSteps: 0,
    ...(battlePrayerNoRoll ? { terminalIntent: "complete" as const } : {}),
    rollReceipts: [],
    branches,
    activeEffectIds: [],
    events: [{ eventId: event.id, type: event.type, revision: 0, timestamp, payload: event.payload }],
    receipts: [receipt(command, { workflowId, status: battlePrayerNoRoll ? "battlePrayerNoRoll" : "awaitingCastingRoll", ...(battlePrayerNoRoll ? { attackCostDeclared: 1, diceRolled: 0 } : {}) })],
    resolutionIds: [],
    ...(providers ? { providers } : {}),
  });
  let message: CastingMessageDocument;
  try { message = await environment.createMessage({
    content: renderCastingCard(workflow),
    speaker: { actor: actor.id, token: tokenUuid },
    flags: { witchIron: { castingWorkflow: structuredClone(workflow) } },
  }); } catch (error) {
    if (providers?.lodestoneSplinter && environment.compensateInventoryConsumption) await environment.compensateInventoryConsumption(actor, providers.lodestoneSplinter.inventoryCommandId, `${command.commandId}:lodestone-splinter:compensate`, "Casting workflow creation failed").catch(() => undefined);
    throw error;
  }
  environment.emit({ ...event, workflowMessageUuid: message.uuid });
  return success(command.kind, { workflowMessageUuid: message.uuid, workflow }, [{ ...event, workflowMessageUuid: message.uuid }]);
}

async function roll(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  assertOwner(context.actor, environment.user());
  assertStatus(context.workflow, "awaitingCastingRoll");
  const profile = buildCastingProfile(context.actor);
  const channel = context.workflow.powerSnapshot.kind === "spell" ? "magick" : "faith";
  const channelProfile = profile[channel];
  const contributions = castingTotalContributions(context.actor, context.workflow.powerSnapshot);
  const selectedPool = command.payload.selectedPool === undefined ? context.workflow.selectedPool : integer(command.payload.selectedPool, "CASTING_POOL_REQUIRED");
  const splinter = context.workflow.providers?.lodestoneSplinter;
  const resolution = resolveCastingCheck({ channel, selectedPool, effectiveMaximum: channelProfile.effectiveMaximum, extraRootDice: splinter ? 1 : 0, contributions: contributions.map((entry) => entry.amount), random: { d10: () => Math.floor(environment.random() * 10) + 1 } });
  let providers = context.workflow.providers;
  if (splinter && splinter.corruptionResolutionIds.length === 0) {
    if (!environment.applyCondition) throw new Error("CASTING_CONDITION_AUTHORITY_UNAVAILABLE");
    const corruptionResolutionIds = await environment.applyCondition(context.actor, "corruption", 1, `${splinter.inventoryCommandId}:corruption`);
    providers = freeze({ ...structuredClone(context.workflow.providers), lodestoneSplinter: { ...structuredClone(splinter), corruptionResolutionIds } });
  }
  const revision = context.workflow.revision + 1;
  const progressAfter = context.workflow.accumulatedTotal + resolution.total;
  const outcome = resolution.allOnes ? "terminalAllOnes" : progressAfter >= context.workflow.castingHits ? "completed" : "incomplete";
  const rollReceipt: CastingRollReceiptV1 = freeze({
    schemaVersion: CASTING_ROLL_RECEIPT_SCHEMA_VERSION,
    receiptId: environment.createId(), commandId: command.commandId, workflowId: context.workflow.workflowId,
    workflowRevision: revision, authorityUserId: environment.user().id, selectedPool,
    effectiveMaximum: channelProfile.effectiveMaximum, baseRating: channelProfile.baseRating,
    adjustments: channelProfile.adjustments, blockers: channelProfile.blockers,
    rootDice: resolution.rootDice, replacementChains: [], contributions, rollTotal: resolution.total,
    progressBefore: context.workflow.accumulatedTotal, progressAfter, faceHistogram: resolution.faceHistogram,
    pairCount: resolution.pairCount, eightsCount: resolution.eightsCount, allOnes: resolution.allOnes,
    backlashStepsAdded: resolution.backlashStepsAdded, outcome, createdAt: environment.now(),
  });
  const backlashSteps = context.workflow.backlashSteps + resolution.backlashStepsAdded;
  const spontaneousBand = context.workflow.castingMode === "spontaneousSingle" ? attainedSpontaneousBand(progressAfter) : undefined;
  const fallback = spontaneousBand !== undefined && context.workflow.fallbackPowerSnapshot && context.workflow.fallbackPowerSnapshot.castingHits <= spontaneousBand ? context.workflow.fallbackPowerSnapshot : undefined;
  const effectiveRollReceipt = fallback ? freeze({ ...rollReceipt, outcome: "completed" as const }) : rollReceipt;
  const terminalIntent = outcome === "completed" || fallback ? "complete" : outcome === "terminalAllOnes" ? "failedAllOnes" : context.workflow.castingMode === "spontaneousSingle" ? "endedIncomplete" : undefined;
  const status = outcome === "incomplete" && context.workflow.castingMode !== "spontaneousSingle" ? "awaitingContinuation" : backlashSteps > 0 ? "awaitingBacklashChoice" : nextAfterBacklash(context.workflow, terminalIntent!);
  return await persist(command, context, environment, {
    ...context.workflow, revision, status, selectedPool, effectiveMaximum: channelProfile.effectiveMaximum, ...(providers ? { providers } : {}),
    accumulatedTotal: progressAfter, backlashSteps, ...(terminalIntent ? { terminalIntent } : {}), ...(fallback ? { powerSnapshot: fallback } : {}),
    rollReceipts: [...context.workflow.rollReceipts, effectiveRollReceipt],
  }, "casting.rolled", { receiptId: rollReceipt.receiptId, outcome, total: resolution.total, backlashStepsAdded: resolution.backlashStepsAdded, ...(spontaneousBand !== undefined ? { spontaneousBand, usedFallback: Boolean(fallback) } : {}) });
}

async function channel(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  assertOwner(context.actor, environment.user());
  assertStatus(context.workflow, "awaitingContinuation");
  if (context.workflow.powerSnapshot.kind !== "spell") throw new Error("CASTING_FAITH_CANNOT_CHANNEL");
  return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, backlashSteps: Math.max(0, context.workflow.backlashSteps - 1) }, "casting.channelled", {});
}

async function endIncomplete(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  assertOwner(context.actor, environment.user()); assertStatus(context.workflow, "awaitingContinuation");
  if (command.payload.confirm !== true) throw new Error("CASTING_END_CONFIRMATION_REQUIRED");
  const terminalIntent = "endedIncomplete" as const;
  const status = context.workflow.backlashSteps > 0 ? "awaitingBacklashChoice" : "endedIncomplete";
  return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status, terminalIntent }, "casting.endedIncomplete", {});
}

async function chooseBacklash(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  assertOwner(context.actor, environment.user()); assertStatus(context.workflow, "awaitingBacklashChoice");
  const choice = String(command.payload.payment ?? "") as "rollTable" | "takeCorruption" | "takeStress";
  const channel = context.workflow.powerSnapshot.kind === "spell" ? "magick" : "faith";
  const expected = channel === "magick" ? "takeCorruption" : "takeStress";
  if (choice !== "rollTable" && choice !== expected) throw new Error("CASTING_BACKLASH_PAYMENT_ILLEGAL");
  if (choice !== "rollTable") {
    if (!environment.applyCondition) throw new Error("CASTING_CONDITION_AUTHORITY_UNAVAILABLE");
    await environment.applyCondition(context.actor, choice === "takeCorruption" ? "corruption" : "stress", context.workflow.backlashSteps * 2, command.commandId);
  }
  const status = choice === "rollTable" ? "awaitingBacklashResolution" : nextAfterBacklash(context.workflow, context.workflow.terminalIntent ?? "complete");
  return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status, backlashPayment: choice }, "casting.backlashPaymentChosen", { choice });
}

async function useBacklashSuppression(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  assertOwner(context.actor, environment.user()); assertStatus(context.workflow, "awaitingBacklashChoice");
  if (context.workflow.powerSnapshot.kind !== "spell") throw new Error("CASTING_WRATH_CANNOT_BE_SUPPRESSED");
  const suppressionId = required(String(command.payload.suppressionId ?? "") || undefined, "CASTING_SUPPRESSION_REQUIRED");
  const state = normalizeActorCastingState(context.actor.system.casting); const index = state.suppressions.findIndex((entry) => entry.suppressionId === suppressionId && entry.usesRemaining > 0);
  if (index < 0) throw new Error("CASTING_SUPPRESSION_UNAVAILABLE");
  const suppressions = state.suppressions.map((entry, entryIndex) => entryIndex === index ? { ...entry, usesRemaining: entry.usesRemaining - 1 } : entry);
  const nextState = freeze({ ...structuredClone(state), revision: state.revision + 1, suppressions, receipts: [...state.receipts, receiptForState(command, { suppressionId })], events: [...state.events, { eventId: environment.createId(), type: "casting.backlashSuppressed", revision: state.revision + 1, timestamp: environment.now(), payload: freeze({ suppressionId }) }] });
  await context.actor.update({ "system.casting": nextState });
  try {
    return await persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status: nextAfterBacklash(context.workflow, context.workflow.terminalIntent ?? "complete") }, "casting.backlashSuppressed", { suppressionId });
  } catch (error) {
    await context.actor.update({ "system.casting": state }).catch(() => undefined);
    throw error;
  }
}

async function resolveBacklash(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.user().isGM || environment.activeGmId() !== environment.user().id) throw new Error("CASTING_ACTIVE_GM_REQUIRED");
  assertStatus(context.workflow, "awaitingBacklashResolution");
  const raw = Math.floor(environment.random() * 10) + 1;
  const result = classifyBacklash(context.workflow.backlashSteps, raw);
  if (result.severity === "none" || result.finalEntry === undefined) throw new Error("CASTING_BACKLASH_STATE_INVALID");
  let severity = result.severity; let finalEntry = result.finalEntry;
  const randomReceipts: { receiptId: string; severity: "petty" | "great" | "cataclysmic"; rawD10: number; modifier: number; unclamped: number; finalEntry: number }[] = [{ receiptId: environment.createId(), severity, rawD10: raw, modifier: result.modifier ?? 0, unclamped: result.unclamped ?? raw, finalEntry }];
  while (finalEntry === 10 && severity !== "cataclysmic") {
    severity = severity === "petty" ? "great" : "cataclysmic";
    const nestedRaw = Math.floor(environment.random() * 10) + 1; finalEntry = nestedRaw;
    randomReceipts.push({ receiptId: environment.createId(), severity, rawD10: nestedRaw, modifier: 0, unclamped: nestedRaw, finalEntry });
  }
  const prefix = context.workflow.powerSnapshot.kind === "spell" ? severity === "petty" ? "miscast.petty" : severity === "great" ? "miscast.great" : "miscast.cataclysmic" : severity === "petty" ? "wrath.petty" : severity === "great" ? "wrath.great" : "wrath.cataclysmic";
  const referenceId = `${prefix}.${finalEntry === 10 ? "00" : String(finalEntry).padStart(2, "0")}`;
  const reference = backlashReference(referenceId, finalEntry);
  return persist(command, context, environment, {
    ...context.workflow, revision: context.workflow.revision + 1,
    status: "awaitingGmInput",
    backlashResult: { severity, tableEntry: finalEntry, referenceId, summary: reference.result, sourceHash: reference.sourceHash, executionPolicy: reference.executionPolicy, randomReceipts },
  }, "casting.backlashResolved", { ...result, finalSeverity: severity, finalEntry, referenceId, sourceHash: reference.sourceHash, executionPolicy: reference.executionPolicy, randomReceipts });
}

async function submitGmInput(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.user().isGM || environment.activeGmId() !== environment.user().id) throw new Error("CASTING_ACTIVE_GM_REQUIRED");
  assertStatus(context.workflow, "awaitingGmInput");
  const referenceId = context.workflow.backlashResult?.referenceId ?? context.workflow.powerSnapshot.canonicalId ?? context.workflow.sourceItemUuid;
  const choices = context.workflow.powerSnapshot.effects.filter((node) => node.kind === "gmChoice").flatMap((node) => node.options);
  const choice = command.payload.choice === undefined ? undefined : String(command.payload.choice);
  if (choices.length && (!choice || !choices.includes(choice))) throw new Error("CASTING_GM_INPUT_CHOICE_INVALID");
  const resolutionId = environment.createId();
  const next = nextAfterBacklash({ ...context.workflow, events: [...context.workflow.events, { eventId: "pending", type: "casting.gmInputSubmitted", revision: context.workflow.revision + 1, timestamp: environment.now(), payload: {} }] }, context.workflow.terminalIntent ?? "complete");
  return persist(command, context, environment, {
    ...context.workflow,
    revision: context.workflow.revision + 1,
    status: next,
    resolutionIds: [...context.workflow.resolutionIds, resolutionId],
  }, "casting.gmInputSubmitted", { referenceId, resolutionId, ...(choice ? { choice } : {}) });
}

async function submitTargetResponse(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  assertStatus(context.workflow, "awaitingTargetResponses");
  const branchId = required(String(command.payload.branchId ?? "") || undefined, "CASTING_BRANCH_REQUIRED");
  const branchIndex = context.workflow.branches.findIndex((branch) => branch.branchId === branchId);
  if (branchIndex < 0) throw new Error("CASTING_BRANCH_NOT_FOUND");
  const branch = context.workflow.branches[branchIndex]!;
  if (branch.status === "responseResolved") {
    const prior = context.workflow.receipts.find((entry) => entry.commandId === command.commandId);
    if (prior) return success(command.kind, structuredClone(prior.result), []);
    throw new Error("CASTING_BRANCH_ALREADY_RESPONDED");
  }
  if (branch.status !== "awaitingResponse") throw new Error("CASTING_BRANCH_NOT_AWAITING_RESPONSE");
  const defender = await environment.resolveActor(branch.actorUuid);
  if (!defender) throw new Error("CASTING_TARGET_ACTOR_NOT_FOUND");
  assertOwner(defender, environment.user());
  const resolutionId = required(String(command.payload.resolutionId ?? "") || undefined, "CASTING_RESPONSE_RESOLUTION_REQUIRED");
  if (!environment.resolveCheckResolution) throw new Error("CASTING_CHECK_AUTHORITY_UNAVAILABLE");
  const resolution = await environment.resolveCheckResolution(resolutionId);
  if (!resolution || resolution.domain !== "check" || resolution.status !== "completed" || !resolution.actorUuids.includes(branch.actorUuid)) throw new Error("CASTING_RESPONSE_RESOLUTION_INVALID");
  if (context.workflow.resolutionIds.includes(resolutionId)) throw new Error("CASTING_RESPONSE_RESOLUTION_ALREADY_CONSUMED");
  const request = context.workflow.powerSnapshot.effects.find((node) => node.kind === "quarrelRequest");
  if (!request) throw new Error("CASTING_RESPONSE_REQUEST_MISSING");
  const checkOutput = resolution.outputSnapshot;
  const responseHits = checkOutput?.kind === "check" ? checkOutput.hits : Number.NaN;
  if (!Number.isFinite(responseHits)) throw new Error("CASTING_RESPONSE_HITS_INVALID");
  const netHits = responseHits - request.fixedHits;
  const responseOutcome = netHits >= 1 ? "victory" : netHits === 0 ? "victoryAtCost" : "failure";
  const blocked = responseOutcome === "victory";
  const branches = context.workflow.branches.map((entry, index) => index === branchIndex
    ? { ...entry, status: blocked ? "blocked" as const : "responseResolved" as const, responseResolutionId: resolutionId, nodeResults: [...entry.nodeResults, freeze({ nodeId: request.nodeId, kind: request.kind, status: blocked ? "blocked" : "applies", responseHits, fixedHits: request.fixedHits, netHits, outcome: responseOutcome })], resolutionIds: [...entry.resolutionIds, resolutionId] }
    : entry);
  const allResolved = branches.every((entry) => !entry.requiredResponseKind || entry.status === "responseResolved" || entry.status === "blocked");
  return persist(command, context, environment, {
    ...context.workflow,
    revision: context.workflow.revision + 1,
    status: allResolved ? "committingCosts" : "awaitingTargetResponses",
    branches,
    resolutionIds: [...context.workflow.resolutionIds, resolutionId],
  }, "casting.targetResponseSubmitted", { branchId, resolutionId, responseHits, fixedHits: request.fixedHits, netHits, responseOutcome, blocked, allResolved });
}

async function cancel(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  assertOwner(context.actor, environment.user());
  if (context.workflow.rollReceipts.length || context.workflow.receipts.some((entry) => entry.commandId !== context.workflow.receipts[0]?.commandId)) throw new Error("CASTING_CANCEL_AFTER_IRREVERSIBLE_STEP");
  if (command.payload.confirm !== true) throw new Error("CASTING_CANCEL_CONFIRMATION_REQUIRED");
  const splinter = context.workflow.providers?.lodestoneSplinter;
  if (splinter) {
    if (!environment.compensateInventoryConsumption) throw new Error("CASTING_INVENTORY_COMPENSATION_UNAVAILABLE");
    await environment.compensateInventoryConsumption(context.actor, splinter.inventoryCommandId, `${command.commandId}:lodestone-splinter:compensate`, "Casting cancelled before its Check");
  }
  const { providers: _providers, ...workflowWithoutProviders } = context.workflow;
  return persist(command, context, environment, {
    ...(splinter ? workflowWithoutProviders : context.workflow),
    revision: context.workflow.revision + 1,
    status: "cancelled",
  }, "casting.cancelled", { splinterCompensated: Boolean(splinter) });
}

async function recover(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.user().isGM || environment.activeGmId() !== environment.user().id) throw new Error("CASTING_ACTIVE_GM_REQUIRED");
  assertStatus(context.workflow, "needsRecovery");
  const auditReason = required(String(command.payload.auditReason ?? "") || undefined, "CASTING_RECOVERY_AUDIT_REASON_REQUIRED");
  const plan = required(String(command.payload.plan ?? "") || undefined, "CASTING_RECOVERY_PLAN_REQUIRED");
  if (plan === "retry") return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status: "committingCosts", recovery: freeze({ ...structuredClone(context.workflow.recovery ?? {}), plan, auditReason, resumedAt: environment.now() }) }, "casting.recoveryResumed", { plan, auditReason });
  if (plan === "compensate") {
    const completed = Array.isArray(context.workflow.recovery?.completedResolutionIds) ? context.workflow.recovery.completedResolutionIds : [];
    if (completed.length) throw new Error("CASTING_COMPENSATION_DOMAIN_INVERSE_REQUIRED");
    return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status: "compensated", recovery: freeze({ ...structuredClone(context.workflow.recovery ?? {}), plan, auditReason, compensatedAt: environment.now() }) }, "casting.compensated", { plan, auditReason });
  }
  throw new Error("CASTING_RECOVERY_PLAN_INVALID");
}

async function correct(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.user().isGM || environment.activeGmId() !== environment.user().id) throw new Error("CASTING_ACTIVE_GM_REQUIRED");
  if (!["completed", "endedIncomplete", "failedAllOnes", "cancelled", "compensated"].includes(context.workflow.status)) throw new Error("CASTING_CORRECTION_TERMINAL_REQUIRED");
  const auditReason = required(String(command.payload.auditReason ?? "") || undefined, "CASTING_CORRECTION_AUDIT_REASON_REQUIRED");
  if (command.payload.mode !== "auditAnnotation") throw new Error("CASTING_CORRECTION_DOMAIN_INVERSE_PLAN_REQUIRED");
  const note = required(String(command.payload.note ?? "") || undefined, "CASTING_CORRECTION_NOTE_REQUIRED");
  const correction = freeze({ correctionId: environment.createId(), mode: "auditAnnotation", auditReason, note, correctedAt: environment.now(), priorRevision: context.workflow.revision });
  const prior = context.workflow.recovery && typeof context.workflow.recovery === "object" ? context.workflow.recovery : {};
  const corrections = Array.isArray(prior.corrections) ? prior.corrections : [];
  return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, recovery: freeze({ ...structuredClone(prior), corrections: [...corrections, correction] }) }, "casting.corrected", correction);
}

async function commit(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment): Promise<CommandResult> {
  if (!environment.user().isGM || environment.activeGmId() !== environment.user().id) throw new Error("CASTING_ACTIVE_GM_REQUIRED");
  assertStatus(context.workflow, "committingCosts");
  const power = context.workflow.powerSnapshot;
  if (power.effects.some((node) => node.automation === "unsupported" || node.kind === "unsupported")) throw new Error("CASTING_EFFECT_UNSUPPORTED");
  const resolutionIds = [...context.workflow.resolutionIds];
  const operationCommandId = String(context.workflow.recovery?.failedCommandId ?? command.commandId);
  try {
  if (context.workflow.terminalIntent === "complete") {
    for (const cost of power.costs.filter((entry) => entry.timing === "onSuccess" || entry.timing === "onEffect")) {
      if (cost.kind !== "corruption" && cost.kind !== "stress") throw new Error(`CASTING_COST_AUTHORITY_UNAVAILABLE:${cost.kind}`);
      if (!environment.applyCondition) throw new Error("CASTING_CONDITION_AUTHORITY_UNAVAILABLE");
      resolutionIds.push(...await environment.applyCondition(context.actor, cost.kind, cost.amount, `${operationCommandId}:cost:${cost.costId}`));
    }
  }
  const branches: CastingTargetBranchV1[] = [];
  for (const branch of context.workflow.branches) {
    if (context.workflow.terminalIntent !== "complete") { branches.push({ ...branch, status: "blocked", nodeResults: [] }); continue; }
    if (branch.status === "blocked") { branches.push(branch); continue; }
    const actor = await environment.resolveActor(branch.actorUuid); if (!actor) throw new Error("CASTING_TARGET_ACTOR_NOT_FOUND");
    const nodeResults: Readonly<Record<string, unknown>>[] = []; const branchResolutionIds = [...branch.resolutionIds];
    for (const node of power.effects) {
      let activeResolutionId: string | undefined;
      if (node.kind === "quarrelRequest") {
        if (!branch.responseResolutionId) throw new Error("CASTING_RESPONSE_BARRIER_INCOMPLETE");
        nodeResults.push(freeze({ nodeId: node.nodeId, kind: node.kind, status: "resolved", resolutionId: branch.responseResolutionId })); continue;
      }
      if (node.automation === "gmInput") {
        if (!context.workflow.events.some((event) => event.type === "casting.gmInputSubmitted")) throw new Error("CASTING_GM_INPUT_REQUIRED");
        nodeResults.push(freeze({ nodeId: node.nodeId, kind: node.kind, status: "gmResolved" })); continue;
      }
      if (node.kind === "ratedCondition") {
        if (!environment.applyCondition) throw new Error("CASTING_CONDITION_AUTHORITY_UNAVAILABLE");
        const amount = resolvePowerFormula(node.rating, context.actor, environment); const location = branchLocation(node.locationPolicy, branch);
        const ids = await environment.applyCondition(actor, node.conditionId, amount, `${operationCommandId}:branch:${branch.branchId}:node:${node.nodeId}`, location);
        activeResolutionId = ids[0];
        branchResolutionIds.push(...ids); resolutionIds.push(...ids); nodeResults.push(freeze({ nodeId: node.nodeId, kind: node.kind, status: "applied", amount, location, resolutionIds: ids }));
      } else if (node.kind === "directDamage") {
        if (!environment.applyDamage) throw new Error("CASTING_DAMAGE_AUTHORITY_UNAVAILABLE");
        const amount = resolvePowerFormula(node.damage, context.actor, environment); const location = branchLocation(node.locationPolicy, branch);
        if (!location) throw new Error("CASTING_DAMAGE_LOCATION_REQUIRED");
        const ids = await environment.applyDamage(actor, amount, location, `${operationCommandId}:branch:${branch.branchId}:node:${node.nodeId}`);
        activeResolutionId = ids[0];
        branchResolutionIds.push(...ids); resolutionIds.push(...ids); nodeResults.push(freeze({ nodeId: node.nodeId, kind: node.kind, status: "applied", amount, location, resolutionIds: ids }));
      } else if (node.kind === "forcedOutcome" || node.kind === "narrativeOnly") {
        nodeResults.push(freeze({ nodeId: node.nodeId, kind: node.kind, status: "recorded" }));
      } else {
        throw new Error(`CASTING_EFFECT_AUTHORITY_UNAVAILABLE:${node.kind}`);
      }
      const active = await createActiveEffect(power, context.workflow, branch, actor, node.nodeId, activeResolutionId, environment);
      if (active) nodeResults.push(freeze({ nodeId: `${node.nodeId}:duration`, kind: "duration", status: "active", effectId: active.effectId, remaining: active.remaining, unit: active.unit }));
    }
    branches.push({ ...branch, status: "resolved", nodeResults, resolutionIds: branchResolutionIds });
  }
  return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status: context.workflow.terminalIntent === "failedAllOnes" ? "failedAllOnes" : context.workflow.terminalIntent === "endedIncomplete" ? "endedIncomplete" : "completed", branches, resolutionIds }, "casting.completed", { branchCount: branches.length });
  } catch (error) {
    const recovery = freeze({ failedCommandId: operationCommandId, failedAt: environment.now(), reason: error instanceof Error ? error.message : String(error), completedResolutionIds: [...new Set(resolutionIds.filter((id) => !context.workflow.resolutionIds.includes(id)))], pendingBranchIds: context.workflow.branches.filter((branch) => branch.status !== "blocked" && branch.status !== "resolved").map((branch) => branch.branchId) });
    return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status: "needsRecovery", recovery }, "casting.needsRecovery", recovery);
  }
}

async function transition(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment, expected: CastingWorkflowRecordV1["status"], next: CastingWorkflowRecordV1["status"], type: string): Promise<CommandResult> {
  assertOwner(context.actor, environment.user()); assertStatus(context.workflow, expected);
  if (command.payload.selectedPool !== undefined) {
    const selectedPool = integer(command.payload.selectedPool, "CASTING_POOL_REQUIRED");
    if (selectedPool < 1 || selectedPool > buildCastingProfile(context.actor)[context.workflow.powerSnapshot.kind === "spell" ? "magick" : "faith"].effectiveMaximum) throw new Error("CASTING_POOL_OUT_OF_RANGE");
    return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status: next, selectedPool }, type, {});
  }
  return persist(command, context, environment, { ...context.workflow, revision: context.workflow.revision + 1, status: next }, type, {});
}

interface WorkflowContext { message: CastingMessageDocument; workflow: CastingWorkflowRecordV1; actor: FoundryActorDocument }
async function workflowContext(command: CastingCommandEnvelopeV1, environment: CastingWorkflowEnvironment): Promise<WorkflowContext> {
  const uuid = required(command.workflowMessageUuid, "CASTING_WORKFLOW_REQUIRED");
  const message = await environment.resolveMessage(uuid); const workflow = message?.flags.witchIron?.castingWorkflow;
  if (!message || !workflow) throw new Error("CASTING_WORKFLOW_NOT_FOUND");
  if (command.expectedWorkflowRevision !== workflow.revision) throw new Error("CASTING_WORKFLOW_REVISION_MISMATCH");
  const actor = await environment.resolveActor(workflow.casterActorUuid); if (!actor) throw new Error("CASTING_ACTOR_NOT_FOUND");
  return { message, workflow, actor };
}

async function persist(command: CastingCommandEnvelopeV1, context: WorkflowContext, environment: CastingWorkflowEnvironment, nextValue: CastingWorkflowRecordV1, eventType: string, payload: Record<string, unknown>): Promise<CommandResult> {
  const event = castingEvent(environment, command, nextValue.workflowId, nextValue.revision, eventType, payload);
  const workflow = freeze({
    ...structuredClone(nextValue),
    events: [...nextValue.events, { eventId: event.id, type: event.type, revision: nextValue.revision, timestamp: event.timestamp, payload: event.payload }],
    receipts: [...nextValue.receipts, receipt(command, { status: nextValue.status, revision: nextValue.revision })],
  });
  await context.message.update({ "flags.witchIron.castingWorkflow": workflow, content: renderCastingCard(workflow) });
  environment.emit({ ...event, workflowMessageUuid: context.message.uuid });
  return success(command.kind, { workflowMessageUuid: context.message.uuid, workflow }, [{ ...event, workflowMessageUuid: context.message.uuid }]);
}

function nextAfterBacklash(workflow: CastingWorkflowRecordV1, terminalIntent: NonNullable<CastingWorkflowRecordV1["terminalIntent"]>): CastingWorkflowRecordV1["status"] {
  if (terminalIntent === "failedAllOnes") return "failedAllOnes";
  if (terminalIntent === "endedIncomplete") return "endedIncomplete";
  if (workflow.powerSnapshot.effects.some((node) => node.automation === "gmInput") && !workflow.events.some((event) => event.type === "casting.gmInputSubmitted")) return "awaitingGmInput";
  if (workflow.branches.some((branch) => branch.requiredResponseKind)) return "awaitingTargetResponses";
  return "committingCosts";
}

async function buildBranches(tokenUuids: readonly string[], power: PowerItemDataV1, environment: CastingWorkflowEnvironment, location?: CastingTargetBranchV1["declaredLocation"]): Promise<readonly CastingTargetBranchV1[]> {
  const responseKind = power.effects.some((node) => node.kind === "quarrelRequest") ? "quarrel" as const : undefined;
  if (power.effects.some((node) => "locationPolicy" in node && node.locationPolicy === "declared") && !location) throw new Error("CASTING_LOCATION_REQUIRED");
  const branches: CastingTargetBranchV1[] = [];
  for (const [order, tokenUuid] of tokenUuids.entries()) {
    const token = await environment.resolveToken(tokenUuid); const actor = token?.actor;
    if (!token || !actor) throw new Error(`CASTING_TARGET_TOKEN_NOT_FOUND:${tokenUuid}`);
    branches.push({ branchId: environment.createId(), order, tokenUuid, actorUuid: actor.uuid, tokenLabel: token.name, actorLabel: actor.name, expectedTokenRevision: token.revision ?? 0, expectedActorRevision: safeRevision(actor.system), expectedEffectRevision: safeRevision(actor.system.effects), expectedInventoryRevision: safeRevision(actor.system.inventory), ...(responseKind ? { requiredResponseKind: responseKind } : {}), ...(location ? { declaredLocation: location } : {}), status: responseKind ? "awaitingResponse" : "ready", nodeResults: [], resolutionIds: [] });
  }
  return Object.freeze(branches.map(freeze));
}

function validateTargetCount(power: PowerItemDataV1, count: number, casterTokenUuid: string, targets: readonly string[]): void {
  if (new Set(targets).size !== targets.length) throw new Error("CASTING_DUPLICATE_TARGET_TOKEN");
  if (power.target.kind === "self" && (count !== 1 || targets[0] !== casterTokenUuid)) throw new Error("CASTING_SELF_TARGET_REQUIRED");
  if (power.target.kind === "singleToken" && count !== 1) throw new Error("CASTING_SINGLE_TARGET_REQUIRED");
  if (power.target.kind === "multipleTokens" && (count < 1 || count > power.target.maximum)) throw new Error("CASTING_TARGET_COUNT_INVALID");
  if (power.target.kind === "fixedTokenCount" && count !== power.target.count) throw new Error("CASTING_TARGET_COUNT_INVALID");
  if (power.target.kind === "formulaTokenCount") throw new Error("CASTING_TARGET_COUNT_FORMULA_RECEIPT_REQUIRED");
  if (["area", "mob"].includes(power.target.kind) && count < 1) throw new Error("CASTING_TARGET_REQUIRED");
  if (["object", "carriedItem", "location", "corpse", "gmChoice", "narrative"].includes(power.target.kind) && count > 0) throw new Error("CASTING_TOKEN_TARGET_NOT_ALLOWED");
}

function renderCastingCard(workflow: CastingWorkflowRecordV1): string {
  const title = escapeHtml(workflow.powerSnapshot.name); const status = escapeHtml(castingStatusLabel(workflow.status));
  const controls = workflow.status === "awaitingCastingRoll" ? button("casting.roll", "Roll Casting Check")
    : workflow.status === "awaitingContinuation" ? `${workflow.powerSnapshot.kind === "spell" ? button("casting.channel", "Channel −1 Miscast") : ""}${button("casting.continue", "Continue")}${button("casting.endIncomplete", "End Casting", "confirm", "true")}`
    : workflow.status === "awaitingBacklashChoice" ? `${button("casting.chooseBacklashPayment", "Roll Backlash", "payment", "rollTable")}${button("casting.chooseBacklashPayment", workflow.powerSnapshot.kind === "spell" ? "Take Corruption" : "Take Stress", "payment", workflow.powerSnapshot.kind === "spell" ? "takeCorruption" : "takeStress")}`
    : workflow.status === "awaitingBacklashResolution" ? button("casting.resolveBacklash", "Resolve Backlash")
    : workflow.status === "awaitingGmInput" ? `${renderGmChoice(workflow)}${button("casting.submitGmInput", "Confirm GM Resolution")}`
    : workflow.status === "awaitingTargetResponses" ? workflow.branches.filter((branch) => branch.status === "awaitingResponse").map((branch) => button("casting.submitTargetResponse", `Respond: ${branch.tokenLabel}`, "branch-id", branch.branchId)).join("")
    : workflow.status === "committingCosts" ? button("casting.commit", "Commit Power") : "";
  const recoveryControl = workflow.status === "needsRecovery" ? button("casting.recover", "Recover Casting") : "";
  const surface = castingCardSurface(workflow);
  const branches = workflow.branches.length ? `<section class="wi-casting-card__branches" aria-label="Power targets">${workflow.branches.map((branch) => `<article><span><strong>${escapeHtml(branch.tokenLabel)}</strong>${branch.tokenLabel === branch.actorLabel ? "" : `<small>${escapeHtml(branch.actorLabel)}</small>`}</span><span>${escapeHtml(castingBranchStatusLabel(branch.status))}</span></article>`).join("")}</section>` : "";
  return `<article class="wi-casting-card" data-wi-surface="${surface}" data-casting-workflow-id="${escapeHtml(workflow.workflowId)}"><header><span><small>${escapeHtml(workflow.powerSnapshot.kind === "spell" ? "Spell" : "Miracle")}</small><strong>${title}</strong></span><span class="wi-chip">${status}</span></header><section class="wi-casting-card__summary"><p><strong>${escapeHtml(workflow.casterTokenLabel)}</strong>${workflow.casterTokenLabel === workflow.casterActorLabel ? "" : `<small>${escapeHtml(workflow.casterActorLabel)}</small>`}</p><dl><div><dt>Progress</dt><dd>${workflow.accumulatedTotal}/${workflow.castingHits}</dd></div><div><dt>Backlash</dt><dd>${workflow.backlashSteps}</dd></div><div><dt>Pool</dt><dd>${workflow.selectedPool}</dd></div></dl></section>${branches}${workflow.backlashResult ? `<section class="wi-callout is-warning"><strong>${escapeHtml(workflow.backlashResult.referenceId)}</strong><p>${escapeHtml(workflow.backlashResult.summary)}</p></section>` : ""}${workflow.status === "needsRecovery" ? `<section class="wi-callout is-warning"><strong>Recovery required</strong><p>${escapeHtml(String(workflow.recovery?.reason ?? "A committed step needs GM review."))}</p></section>` : ""}<footer>${controls}${recoveryControl}</footer><details class="wi-local-disclosure"><summary>Advanced / Audit</summary><dl><dt>Workflow</dt><dd>${escapeHtml(workflow.workflowId)}</dd><dt>Revision</dt><dd>${workflow.revision}</dd></dl></details></article>`;
}

function castingCardSurface(workflow: CastingWorkflowRecordV1): string {
  if (["awaitingBacklashChoice", "awaitingBacklashResolution"].includes(workflow.status)) return "chat-casting-backlash";
  if (workflow.status === "awaitingGmInput") return "chat-casting-gm-input";
  if (workflow.status === "awaitingTargetResponses") return "chat-casting-target-response";
  return "chat-casting-extended";
}

function castingStatusLabel(status: CastingWorkflowRecordV1["status"]): string {
  return status.replace(/([A-Z])/g, " $1").replace(/^./, (character) => character.toUpperCase());
}

function castingBranchStatusLabel(status: CastingTargetBranchV1["status"]): string {
  return status.replace(/([A-Z])/g, " $1").replace(/^./, (character) => character.toUpperCase());
}

function backlashReference(referenceId: string, entry: number): { result: string; sourceHash: string; executionPolicy: "gmInput" | "externalContent" } {
  const tableName = referenceId.startsWith("miscast.petty") ? "Petty Miscast" : referenceId.startsWith("miscast.great") ? "Great Miscast" : referenceId.startsWith("miscast.cataclysmic") ? "Cataclysmic Miscast" : referenceId.startsWith("wrath.petty") ? "Petty Divine Wrath" : referenceId.startsWith("wrath.great") ? "Great Divine Wrath" : "Cataclysmic Divine Wrath";
  const row = (POWER_REFERENCE_CONTENT.backlash[tableName] as readonly { value: number; text: string; sourceHash: string }[] | undefined)?.find((candidate) => candidate.value === (entry === 10 ? 0 : entry));
  if (!row) throw new Error(`CASTING_BACKLASH_REFERENCE_MISSING:${referenceId}`);
  const externalIds = new Set(["miscast.great.08", "miscast.cataclysmic.09", "miscast.cataclysmic.00", "wrath.great.08", "wrath.cataclysmic.09", "wrath.cataclysmic.00"]);
  return { result: row.text, sourceHash: row.sourceHash, executionPolicy: externalIds.has(referenceId) ? "externalContent" : "gmInput" };
}
function button(action: string, label: string, key?: string, value?: string): string { return `<button type="button" data-wi-casting-action="${action}"${key ? ` data-${key}="${value}"` : ""}>${label}</button>`; }
function renderGmChoice(workflow: CastingWorkflowRecordV1): string {
  const options = [...new Set(workflow.powerSnapshot.effects.filter((node) => node.kind === "gmChoice").flatMap((node) => node.options))];
  return options.length ? `<label>Required choice<select data-wi-gm-choice>${options.map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join("")}</select></label>` : "";
}
function assertEnvelope(command: CastingCommandEnvelopeV1, authenticatedUserId: string): void {
  if (command.schemaVersion !== 1) throw new Error("CASTING_COMMAND_SCHEMA_UNSUPPORTED");
  if (!command.commandId) throw new Error("CASTING_COMMAND_ID_REQUIRED");
  if (command.representedUserId !== authenticatedUserId) throw new Error("CASTING_REPRESENTED_USER_MISMATCH");
}
function assertOwner(actor: FoundryActorDocument, user: { id: string; isGM: boolean }): void { if (!user.isGM && actor.testUserPermission?.(user as unknown as FoundryUser, "OWNER") !== true) throw new Error("CASTING_PERMISSION_DENIED"); }
function assertStatus(workflow: CastingWorkflowRecordV1, expected: CastingWorkflowRecordV1["status"]): void { if (workflow.status !== expected) throw new Error(`CASTING_STATUS_REQUIRES:${expected}`); }
function receipt(command: CastingCommandEnvelopeV1, result: Record<string, unknown>): import("@witch-iron/contracts").CastingStateReceiptV1 { return freeze({ receiptId: command.commandId, commandId: command.commandId, payloadHash: stableRuleDigest(command), status: "completed", result: freeze(result) }); }
function receiptForState(command: CastingCommandEnvelopeV1, result: Record<string, unknown>): import("@witch-iron/contracts").CastingStateReceiptV1 { return receipt(command, result); }
function castingEvent(environment: CastingWorkflowEnvironment, command: CastingCommandEnvelopeV1, workflowId: string, revision: number, type: string, payload: Record<string, unknown>): WitchIronEvent { return { id: environment.createId(), type, timestamp: environment.now(), contractVersion: WITCH_IRON_API_VERSION, workflowId, revision, actingUserId: command.representedUserId, payload: freeze(payload) }; }
function success(kind: CastingCommandEnvelopeV1["kind"], data: unknown, events: WitchIronEvent[]): CommandResult { return { ok: true, commandType: kind as CommandResult["commandType"], data, events }; }
function failure(kind: CastingCommandEnvelopeV1["kind"], error: unknown): CommandResult { return { ok: false, commandType: kind as CommandResult["commandType"], error: error instanceof Error ? error.message : String(error), events: [] }; }
function integer(value: unknown, code: string): number { const result = Number(value); if (!Number.isSafeInteger(result)) throw new Error(code); return result; }
function required(value: string | undefined, code: string): string { if (!value) throw new Error(code); return value; }
function stringArray(value: unknown): string[] { if (value === undefined) return []; if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || !entry)) throw new Error("CASTING_TARGETS_INVALID"); return [...value]; }
function typedProposedPower(value: unknown): PowerItemDataV1 {
  if (!value || typeof value !== "object") throw new Error("CASTING_TYPED_POWER_REQUIRED");
  const power = structuredClone(value) as PowerItemDataV1;
  if (power.schemaVersion !== 1 || power.registryVersion !== POWER_CONTENT_REGISTRY_VERSION || !["spell", "miracle"].includes(power.kind)) throw new Error("CASTING_POWER_CONFIGURATION_INVALID");
  if (power.configurationStatus !== "configured" || power.mechanicsSource !== "approvedPrecedent") throw new Error("CASTING_PRECEDENT_MECHANICS_REQUIRED");
  if (!Array.isArray(power.effects) || power.effects.some((node) => !node.nodeId || node.automation === "unsupported" || node.kind === "unsupported")) throw new Error("CASTING_POWER_EFFECTS_INVALID");
  if (!Number.isSafeInteger(power.castingHits) || power.castingHits < 0 || power.castingHits > 50 || power.castingHits % 5 !== 0) throw new Error("CASTING_SPONTANEOUS_BAND_INVALID");
  return freeze(power);
}
function resolvePowerFormula(formula: import("@witch-iron/contracts").PowerFormulaV1, actor: FoundryActorDocument, environment: CastingWorkflowEnvironment): number {
  if (formula.kind === "fixed") return formula.value;
  if (formula.kind === "dice") {
    let total = 0;
    for (let die = 0; die < formula.count; die += 1) {
      let face = 0;
      do { face = Math.floor(environment.random() * formula.faces) + 1; total += face; } while (formula.exploding && face === formula.faces);
    }
    return total * (formula.multiplier ?? 1);
  }
  if (formula.kind === "tier") return Math.max(0, Math.floor(Number(actor.system.tier ?? 0)) * (formula.multiplier ?? 1) + (formula.offset ?? 0));
  if (formula.kind === "effectRank") return Math.max(0, formula.rank * (formula.multiplier ?? 1) + (formula.offset ?? 0));
  if (formula.kind === "rolledDuration") throw new Error("CASTING_ROLLED_DURATION_RECEIPT_REQUIRED");
  const abilities = actor.system.abilities && typeof actor.system.abilities === "object" ? actor.system.abilities as Record<string, any> : {};
  const scores = Object.values(abilities).map((entry: any) => Number(entry?.value ?? entry?.score ?? 0)).filter((entry) => Number.isFinite(entry));
  const favoredAbility = String(actor.system.castingFavoredAbilityId ?? "");
  const ability = formula.kind === "favoredAbilityBonus" ? favoredAbility : formula.ability;
  if (!ability) throw new Error("CASTING_FAVORED_ABILITY_REQUIRED");
  const score = ability === "highest" ? Math.max(0, ...scores) : Number(abilities[ability]?.value ?? abilities[ability]?.score ?? 0);
  return Math.max(0, Math.floor(score / 10) * (formula.multiplier ?? 1) + (formula.offset ?? 0));
}
function branchLocation(policy: "none" | "declared" | "randomGeneral" | "randomSpecific" | undefined, branch: CastingTargetBranchV1): string | undefined {
  if (!policy || policy === "none") return undefined;
  if (policy === "declared") return required(branch.declaredLocation, "CASTING_LOCATION_REQUIRED");
  throw new Error(`CASTING_LOCATION_AUTHORITY_REQUIRED:${policy}`);
}
function optionalDeclaredLocation(value: unknown): CastingTargetBranchV1["declaredLocation"] | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const location = String(value);
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error("CASTING_LOCATION_INVALID");
  return location as CastingTargetBranchV1["declaredLocation"];
}
async function createActiveEffect(power: PowerItemDataV1, workflow: CastingWorkflowRecordV1, branch: CastingTargetBranchV1, actor: FoundryActorDocument, effectNodeId: string, resolutionId: string | undefined, environment: CastingWorkflowEnvironment): Promise<import("@witch-iron/contracts").ActivePowerEffectV1 | undefined> {
  let remaining: number; let unit: import("@witch-iron/contracts").ActivePowerEffectV1["unit"]; let durationFaces: number[] | undefined; let durationReceiptId: string | undefined;
  if (power.duration.kind === "fixedRounds") { remaining = power.duration.rounds; unit = "rounds"; }
  else if (power.duration.kind === "fixed") { remaining = power.duration.amount; unit = power.duration.unit; }
  else if (power.duration.kind === "dice") {
    if (power.duration.unit === "years") throw new Error("CASTING_DURATION_EXTERNAL_TIME_AUTHORITY_REQUIRED");
    const { count, faces, multiplier } = power.duration;
    durationFaces = Array.from({ length: count }, () => Math.floor(environment.random() * faces) + 1); durationReceiptId = environment.createId();
    remaining = durationFaces.reduce((sum, face) => sum + face, 0) * multiplier;
    unit = power.duration.unit;
  } else return undefined;
  const state = normalizeActorCastingState(actor.system.casting); const effectId = environment.createId();
  const effect: import("@witch-iron/contracts").ActivePowerEffectV1 = freeze({ schemaVersion: 1, effectId, revision: 0, status: "active", ...(resolutionId ? { resolutionId } : {}), ...(durationReceiptId ? { durationReceiptId } : {}), sourceItemUuid: workflow.sourceItemUuid, casterTokenUuid: workflow.casterTokenUuid, targetTokenUuid: branch.tokenUuid, targetActorUuid: branch.actorUuid, effectNodeId, remaining, unit });
  const activeEffects = [...state.activeEffects, effect];
  await actor.update({ "system.casting": freeze({ ...structuredClone(state), revision: state.revision + 1, activeEffects, activeEffectIds: activeEffects.filter((entry) => entry.status === "active").map((entry) => entry.effectId), events: [...state.events, { eventId: environment.createId(), type: "casting.activeEffectCreated", revision: state.revision + 1, timestamp: environment.now(), payload: freeze({ effectId, resolutionId, effectNodeId, ...(durationReceiptId ? { durationReceiptId, durationFaces, multiplier: power.duration.kind === "dice" ? power.duration.multiplier : undefined } : {}) }) }] }) });
  return effect;
}
function spontaneousBand(value: unknown): 0 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | 40 | 45 | 50 {
  const band = integer(value, "CASTING_SPONTANEOUS_BAND_INVALID");
  if (band < 0 || band > 50 || band % 5 !== 0) throw new Error("CASTING_SPONTANEOUS_BAND_INVALID");
  return band as 0 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | 40 | 45 | 50;
}
function safeRevision(value: unknown): number { const revision = Number((value as { revision?: unknown } | undefined)?.revision ?? 0); return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0; }
function escapeHtml(value: string): string { return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!); }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const child of Object.values(value as Record<string, unknown>)) freeze(child); Object.freeze(value); } return value; }
