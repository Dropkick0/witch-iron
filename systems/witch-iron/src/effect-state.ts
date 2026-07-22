import {
  ACTOR_ANATOMY_SCHEMA_VERSION,
  ACTOR_EFFECT_SCHEMA_VERSION,
  type ActorEffectState,
  type AppliedEffectContribution,
  type EffectCommandReceipt,
  type InjuryData,
  type RatedCondition,
} from "@witch-iron/contracts";
import { HUMANOID_ANATOMY_PROFILE, buildActorEffectProjections } from "@witch-iron/rules";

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
  const revision = current.revision + (incrementRevision ? 1 : 0);
  const excluded = new Set(options.excludedSourceUuids ?? []);
  const contributionMap = new Map<string, AppliedEffectContribution>();
  for (const value of [...injuryContributions(actor).filter((entry) => !excluded.has(entry.sourceUuid)), ...(options.additionalContributions ?? []), ...current.manualContributions, ...current.anatomyOverrides]) contributionMap.set(value.id, value);
  const contributions = [...contributionMap.values()];
  const projections = buildActorEffectProjections(HUMANOID_ANATOMY_PROFILE, revision, contributions, current.instructions);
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

export async function persistReconciledEffectState(actor: FoundryActorDocument, value: ReconciledEffectState): Promise<void> {
  await actor.update({ "system.effects": structuredClone(value.state), "system.conditions": structuredClone(value.conditions) });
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

export function manualConditionContribution(id: string, condition: RatedCondition, sourceType: "manual" | "legacy", occurredAt: number): AppliedEffectContribution {
  return {
    id,
    sourceUuid: `ActorEffect.${id}`,
    sourceType,
    effectIndex: 0,
    lifecycle: "active",
    occurredAt,
    effect: { effectIndex: 0, definition: { type: "ratedCondition", conditionId: condition.id, rating: condition.rating, ...(condition.location ? { location: condition.location } : {}) }, targetInstanceIds: [], resolution: "resolved" },
  };
}

export function manualConditionAdjustment(id: string, condition: Pick<RatedCondition, "id" | "location">, delta: number, occurredAt: number): AppliedEffectContribution {
  if (!Number.isInteger(delta) || delta === 0) throw new Error("Condition adjustment must be a non-zero integer.");
  return {
    id,
    sourceUuid: `ActorEffect.${id}`,
    sourceType: "manual",
    effectIndex: 0,
    lifecycle: "active",
    occurredAt,
    effect: { effectIndex: 0, definition: { type: "conditionAdjustment", conditionId: condition.id, delta, ...(condition.location ? { location: condition.location } : {}) }, targetInstanceIds: [], resolution: "resolved" },
  };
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
