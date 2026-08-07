import {
  CASTING_STATE_SCHEMA_VERSION,
  POWER_CONTENT_REGISTRY_VERSION,
  type ActorCastingStateV1,
  type CastingRatingsV1,
  type CastingWorldStateV1,
} from "@witch-iron/contracts";

export const CASTING_WORLD_SETTING = "castingWorldState";

export function defaultActorCastingState(): ActorCastingStateV1 {
  return {
    schemaVersion: CASTING_STATE_SCHEMA_VERSION,
    revision: 0,
    affinities: [],
    devotions: [],
    learnedPowers: [],
    memorizedPowers: [],
    spontaneousPrecedentIds: [],
    adjustments: [],
    rerollProviders: [],
    suppressions: [],
    activeEffects: [],
    activeEffectIds: [],
    receipts: [],
    events: [],
    warnings: [],
  };
}

export function defaultNpcCastingRatings(): CastingRatingsV1 {
  return { magick: 0, faith: 0 };
}

export function defaultCastingWorldState(): CastingWorldStateV1 {
  return { schemaVersion: 1, registryVersion: POWER_CONTENT_REGISTRY_VERSION, revision: 0, currentSessionLabel: "Initial campaign session", precedents: [], precedentIds: [], activeEffectIds: [], events: [], receipts: [], migrationReceipts: [] };
}

export function normalizeActorCastingState(value: unknown): ActorCastingStateV1 {
  const source = value && typeof value === "object" ? value as Partial<ActorCastingStateV1> : {};
  const base = defaultActorCastingState();
  return {
    ...base,
    ...structuredClone(source),
    schemaVersion: CASTING_STATE_SCHEMA_VERSION,
    revision: safeWhole(source.revision, 0),
    affinities: Array.isArray(source.affinities) ? [...new Set(source.affinities)] : [],
    devotions: Array.isArray(source.devotions) ? [...new Set(source.devotions)] : [],
    learnedPowers: Array.isArray(source.learnedPowers) ? source.learnedPowers.map((entry) => structuredClone(entry)) : [],
    memorizedPowers: Array.isArray(source.memorizedPowers) ? source.memorizedPowers.map((entry) => structuredClone(entry)) : [],
    spontaneousPrecedentIds: Array.isArray(source.spontaneousPrecedentIds) ? [...new Set(source.spontaneousPrecedentIds)] : [],
    adjustments: Array.isArray(source.adjustments) ? source.adjustments.map((entry) => structuredClone(entry)) : [],
    rerollProviders: Array.isArray(source.rerollProviders) ? source.rerollProviders.map((entry) => structuredClone(entry)) : [],
    suppressions: Array.isArray(source.suppressions) ? source.suppressions.map((entry) => structuredClone(entry)) : [],
    activeEffects: Array.isArray(source.activeEffects) ? source.activeEffects.map((entry) => structuredClone(entry)) : [],
    activeEffectIds: Array.isArray(source.activeEffectIds) ? [...new Set(source.activeEffectIds)] : [],
    receipts: Array.isArray(source.receipts) ? source.receipts.map((entry) => structuredClone(entry)) : [],
    events: Array.isArray(source.events) ? source.events.map((entry) => structuredClone(entry)) : [],
    warnings: Array.isArray(source.warnings) ? [...new Set(source.warnings)] : [],
  };
}

export function normalizeCastingWorldState(value: unknown): CastingWorldStateV1 {
  const source = value && typeof value === "object" ? value as Partial<CastingWorldStateV1> : {};
  return {
    ...defaultCastingWorldState(),
    ...structuredClone(source),
    schemaVersion: 1,
    registryVersion: POWER_CONTENT_REGISTRY_VERSION,
    revision: safeWhole(source.revision, 0),
    currentSessionLabel: typeof source.currentSessionLabel === "string" && source.currentSessionLabel.trim() ? source.currentSessionLabel.trim() : "Initial campaign session",
    precedents: Array.isArray(source.precedents) ? source.precedents.map((entry) => structuredClone(entry)) : [],
    precedentIds: Array.isArray(source.precedentIds) ? [...new Set(source.precedentIds)] : [],
    activeEffectIds: Array.isArray(source.activeEffectIds) ? [...new Set(source.activeEffectIds)] : [],
    events: Array.isArray(source.events) ? source.events.map((entry) => structuredClone(entry)) : [],
    receipts: Array.isArray(source.receipts) ? source.receipts.map((entry) => structuredClone(entry)) : [],
    migrationReceipts: Array.isArray(source.migrationReceipts) ? source.migrationReceipts.map((entry) => structuredClone(entry)) : [],
  };
}

function safeWhole(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : fallback;
}
