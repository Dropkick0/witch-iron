import {
  ACTOR_ANATOMY_SCHEMA_VERSION,
  ACTOR_EFFECT_SCHEMA_VERSION,
  type ActorEffectState,
  type AppliedEffectContribution,
  type EffectCommandReceipt,
  type InjuryData,
  type GmHubManualEffectSourceInputV1,
  type RatedCondition,
} from "@witch-iron/contracts";
import { HUMANOID_ANATOMY_PROFILE, buildActorEffectProjections, evaluateDeclarativeRules, ruleContextDigest, stableRuleDigest } from "@witch-iron/rules";

export interface ReconciledEffectState { state: ActorEffectState; conditions: RatedCondition[] }

export function registerEffectStateGuards(): void {
  Hooks.on("preDeleteItem", (item: FoundryItemDocument, options: Record<string, unknown>) => {
    if (item.type === "injury" && item.parent && options?.witchIronEffectCommand !== true) return false;
    return true;
  });
}

export function emptyActorEffectState(): ActorEffectState {
  const anatomy = buildActorEffectProjections(HUMANOID_ANATOMY_PROFILE, 0, []).anatomy;
  return {
    schemaVersion: ACTOR_EFFECT_SCHEMA_VERSION,
    revision: 0,
    profileId: HUMANOID_ANATOMY_PROFILE.id,
    manualContributions: [],
    anatomyOverrides: [],
    receipts: [],
    anatomy,
    statuses: [],
    mortalResults: [],
    instructions: [],
  };
}

export function readActorEffectState(actor: FoundryActorDocument): ActorEffectState {
  const source = actor.system.effects as ActorEffectState | undefined;
  if (!source || source.schemaVersion !== ACTOR_EFFECT_SCHEMA_VERSION) return emptyActorEffectState();
  return structuredClone(source);
}

export function hasCompleteAnatomyProjection(state: ActorEffectState): boolean {
  if (state.profileId !== HUMANOID_ANATOMY_PROFILE.id || state.anatomy?.profileId !== HUMANOID_ANATOMY_PROFILE.id) return false;
  const parts = state.anatomy?.parts;
  if (!parts || typeof parts !== "object") return false;
  return HUMANOID_ANATOMY_PROFILE.parts.every((definition) => {
    const value = parts[definition.instanceId];
    return Boolean(value && value.instanceId === definition.instanceId && value.integrity && value.function && value.permanence && value.replacement);
  });
}

export function assertEffectRevision(state: ActorEffectState, expected: number): void {
  if (!Number.isInteger(expected) || expected < 0) throw new RangeError("Expected effect revision must be a non-negative integer.");
  if (state.revision !== expected) throw new Error(`Stale Actor effect revision: expected ${expected}; current ${state.revision}.`);
}

export function injuryContributions(actor: FoundryActorDocument): AppliedEffectContribution[] {
  const values: AppliedEffectContribution[] = [];
  for (const item of actor.items) {
    if (item.type !== "injury") continue;
    const injury = item.system as Partial<InjuryData>;
    if (injury.schemaVersion !== 2 || !injury.canonicalEntryId || !Array.isArray(injury.resolvedEffects)) continue;
    for (const effect of injury.resolvedEffects) values.push({
      id: `${item.uuid}#${effect.effectIndex}`,
      sourceUuid: item.uuid,
      sourceType: "injury",
      canonicalEntryId: injury.canonicalEntryId,
      effectIndex: effect.effectIndex,
      lifecycle: effect.lifecycle ?? "active",
      effect: structuredClone(effect),
    });
  }
  return values;
}

export function contributionsFromInjury(sourceUuid: string, injury: Pick<InjuryData, "canonicalEntryId" | "resolvedEffects">): AppliedEffectContribution[] {
  if (!injury.canonicalEntryId) return [];
  return injury.resolvedEffects.map((effect) => ({
    id: `${sourceUuid}#${effect.effectIndex}`,
    sourceUuid,
    sourceType: "injury",
    canonicalEntryId: injury.canonicalEntryId!,
    effectIndex: effect.effectIndex,
    lifecycle: effect.lifecycle ?? "active",
    effect: structuredClone(effect),
  }));
}

export function reconcileActorEffectState(
  actor: FoundryActorDocument,
  current = readActorEffectState(actor),
  incrementRevision = true,
  options: { additionalContributions?: readonly AppliedEffectContribution[]; excludedSourceUuids?: readonly string[] } = {},
): ReconciledEffectState {
  current = structuredClone(current);
  const revision = current.revision + (incrementRevision ? 1 : 0);
  const excluded = new Set(options.excludedSourceUuids ?? []);
  const contributionMap = new Map<string, AppliedEffectContribution>();
  for (const value of [...injuryContributions(actor).filter((entry) => !excluded.has(entry.sourceUuid)), ...(options.additionalContributions ?? []), ...current.manualContributions, ...current.anatomyOverrides]) contributionMap.set(value.id, value);
  let contributions = [...contributionMap.values()];
  let projections = buildActorEffectProjections(HUMANOID_ANATOMY_PROFILE, revision, contributions, current.instructions);
  const aggregatePain = projections.conditions.filter((entry) => entry.id === "pain").reduce((sum, entry) => sum + entry.rating, 0);
  const consequenceEvaluation = painConsequenceEvaluation(actor.uuid, revision, aggregatePain, contributions);
  const derivedId = `derived:pain:helpless:${actor.uuid}`;
  const derived = current.manualContributions.find((entry) => entry.id === derivedId);
  const shouldApply = consequenceEvaluation.declaredConsequences.length > 0;
  if (shouldApply) {
    if (derived) derived.lifecycle = "active";
    else current.manualContributions.push({
      id: derivedId, sourceUuid: `ActorEffect.${actor.uuid}`, sourceType: "legacy",
      effectIndex: 0, lifecycle: "active",
      effect: {
        effectIndex: 0,
        definition: { type: "ratedCondition", conditionId: "helpless", rating: 1 },
        targetInstanceIds: [], resolution: "resolved",
      },
    });
  } else if (derived) derived.lifecycle = "inactive";
  contributionMap.clear();
  for (const value of [...injuryContributions(actor).filter((entry) => !excluded.has(entry.sourceUuid)), ...(options.additionalContributions ?? []), ...current.manualContributions, ...current.anatomyOverrides]) contributionMap.set(value.id, value);
  contributions = [...contributionMap.values()];
  projections = buildActorEffectProjections(HUMANOID_ANATOMY_PROFILE, revision, contributions, current.instructions);
  return {
    state: deepFreeze({
      ...structuredClone(current),
      schemaVersion: ACTOR_EFFECT_SCHEMA_VERSION,
      revision,
      profileId: HUMANOID_ANATOMY_PROFILE.id,
      anatomy: projections.anatomy,
      statuses: projections.statuses,
      mortalResults: projections.mortalResults,
      instructions: projections.instructions,
    }),
    conditions: projections.conditions,
  };
}

export function painConsequenceEvaluation(
  actorUuid: string,
  effectRevision: number,
  aggregatePain: number,
  contributions: readonly AppliedEffectContribution[],
) {
  const sourceRevision = `pain-${stableRuleDigest([
    effectRevision,
    contributions.filter((entry) => entry.lifecycle !== "inactive")
      .map((entry) => [entry.id, entry.effect.definition]).sort(),
  ])}`;
  const base = {
    schemaVersion: 1 as const, contextId: `pain:${actorUuid}:${effectRevision}`,
    builtAt: 0, builtByUserId: "effect-domain", actorUuid,
    actionId: "effect.reconcile" as const, evaluationKind: "effectReconciliation" as const,
    options: [], sources: aggregatePain > 0 ? [{
      sourceInstanceId: `condition:pain:${actorUuid}`, kind: "condition" as const,
      role: "activeCondition" as const, ruleKey: "condition.pain.helplessThreshold" as const,
      actorUuid, stableSourceId: "condition.pain", sourceRevision,
      rating: aggregatePain, label: `Pain ${aggregatePain}`,
    }] : [],
    sourceRevisions: [{ documentUuid: actorUuid, revisionKind: "effect" as const, revision: String(effectRevision) }],
    commitmentIds: [],
  };
  return evaluateDeclarativeRules({ ...base, contextDigest: ruleContextDigest(base) });
}

export async function persistReconciledEffectState(actor: FoundryActorDocument, value: ReconciledEffectState): Promise<void> {
  const effects = structuredClone(value.state);
  const conditions = structuredClone(value.conditions);
  if (actor.uuid.startsWith("Scene.") && actor.uuid.includes(".Token.")) {
    // Foundry V14 can retain the ActorDelta effect ledger while dropping a sibling
    // projected array from the same synthetic-Actor update. Persist the authoritative
    // ledger and its derived Conditions projection in one atomic delta update.
    // Write through the Token's durable ActorDelta instead of a synthetic Actor
    // reference, which Foundry replaces whenever the delta is materialized.
    const token = (actor as FoundryActorDocument & {
      token?: { delta?: { update(changes: Record<string, unknown>): Promise<unknown> } };
    }).token;
    if (token?.delta) {
      await token.delta.update({
        "system.effects": effects,
        "system.conditions": conditions,
      });
      return;
    }
    // Fail safely for non-runtime test doubles that expose only Actor.update.
    const updated = await actor.update({ "system.effects": effects });
    const refreshed = updated && typeof updated === "object" && typeof (updated as FoundryActorDocument).update === "function"
      ? updated as FoundryActorDocument : actor;
    await refreshed.update({ "system.conditions": conditions });
    return;
  }
  await actor.update({ "system.effects": effects, "system.conditions": conditions });
}

export function findReceipt(state: ActorEffectState, commandId: string): EffectCommandReceipt | undefined {
  return state.receipts.find((receipt) => receipt.commandId === commandId);
}

export function withPreparedReceipt(state: ActorEffectState, commandId: string, commandType: string, rolls: readonly number[], createdAt: number, documentId?: string): ActorEffectState {
  if (!commandId.trim()) throw new Error("Effect commands require a command ID.");
  if (findReceipt(state, commandId)) return structuredClone(state);
  const receipt: EffectCommandReceipt = { commandId, commandType, state: "prepared", rolls: [...rolls], createdAt, ...(documentId ? { documentId } : {}) };
  return { ...structuredClone(state), receipts: [...state.receipts.map((value) => structuredClone(value)), receipt] };
}

export function completeReceipt(state: ActorEffectState, commandId: string, result: Readonly<Record<string, unknown>>): ActorEffectState {
  const next = structuredClone(state);
  const receipt = next.receipts.find((value) => value.commandId === commandId);
  if (!receipt) throw new Error(`Missing prepared command receipt: ${commandId}`);
  receipt.state = "applied";
  receipt.result = structuredClone(result);
  return next;
}

export function manualConditionContribution(
  id: string,
  condition: RatedCondition,
  sourceType: "manual" | "legacy",
  occurredAt: number,
  source?: GmHubManualEffectSourceInputV1,
  authoredByUserId?: string,
): AppliedEffectContribution {
  return {
    id,
    sourceUuid: `ActorEffect.${id}`,
    sourceType,
    effectIndex: 0,
    lifecycle: "active",
    occurredAt,
    ...(sourceType === "manual" ? {
      manualSource: {
        kind: source?.kind ?? "gmManual",
        label: source?.label?.trim() || "GM Manual",
        sourceUuid: `ActorEffect.${id}`,
        authoredByUserId: authoredByUserId ?? "migration",
        reversible: true as const,
      },
    } : {}),
    effect: { effectIndex: 0, definition: { type: "ratedCondition", conditionId: condition.id, rating: condition.rating, ...(condition.location ? { location: condition.location } : {}) }, targetInstanceIds: [], resolution: "resolved" },
  };
}

export function manualConditionAdjustment(
  id: string,
  condition: Pick<RatedCondition, "id" | "location">,
  delta: number,
  occurredAt: number,
  source?: GmHubManualEffectSourceInputV1,
  authoredByUserId?: string,
): AppliedEffectContribution {
  if (!Number.isInteger(delta) || delta === 0) throw new Error("Condition adjustment must be a non-zero integer.");
  return {
    id,
    sourceUuid: `ActorEffect.${id}`,
    sourceType: "manual",
    effectIndex: 0,
    lifecycle: "active",
    occurredAt,
    manualSource: {
      kind: source?.kind ?? "gmManual",
      label: source?.label?.trim() || "GM Manual",
      sourceUuid: `ActorEffect.${id}`,
      authoredByUserId: authoredByUserId ?? "migration",
      reversible: true,
    },
    effect: { effectIndex: 0, definition: { type: "conditionAdjustment", conditionId: condition.id, delta, ...(condition.location ? { location: condition.location } : {}) }, targetInstanceIds: [], resolution: "resolved" },
  };
}

export function deactivateManualContribution(state: ActorEffectState, contributionId: string): ActorEffectState {
  const next = structuredClone(state);
  const contribution = next.manualContributions.find((entry) => entry.id === contributionId);
  if (!contribution || contribution.sourceType !== "manual" || contribution.lifecycle !== "active" || contribution.manualSource?.reversible !== true) {
    throw new Error("Only an active reversible manual contribution may be removed.");
  }
  contribution.lifecycle = "inactive";
  return next;
}

export function deactivateReversibleConditionContributions(
  state: ActorEffectState,
  conditionId: RatedCondition["id"],
  location?: RatedCondition["location"],
): { state: ActorEffectState; contributionIds: string[] } {
  const next = structuredClone(state);
  const ids: string[] = [];
  for (const contribution of next.manualContributions) {
    const definition = contribution.effect.definition;
    if (contribution.sourceType !== "manual" || contribution.lifecycle !== "active" || contribution.manualSource?.reversible !== true) continue;
    if (definition.type !== "ratedCondition" && definition.type !== "conditionAdjustment") continue;
    if (definition.conditionId !== conditionId || (definition.location ?? undefined) !== location) continue;
    contribution.lifecycle = "inactive";
    ids.push(contribution.id);
  }
  if (!ids.length) throw new Error("No active reversible manual contributions match this Condition.");
  return { state: next, contributionIds: ids };
}

export function acknowledgeInstruction(state: ActorEffectState, contributionId: string): ActorEffectState {
  const next = structuredClone(state);
  const record = next.instructions.find((entry) => entry.contributionId === contributionId);
  if (!record) throw new Error("Immediate instruction not found.");
  if (record.state === "historical") throw new Error("Historical immediate instructions cannot be acknowledged.");
  record.state = "acknowledged";
  return next;
}

export function emptyLegacyAnatomyProjection() {
  return { schemaVersion: ACTOR_ANATOMY_SCHEMA_VERSION, sourceEffectRevision: 0, profileId: HUMANOID_ANATOMY_PROFILE.id, parts: {}, contributionIds: [] } as const;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}
