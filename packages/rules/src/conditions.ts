import {
  RATED_CONDITION_IDS,
  type RatedCondition,
  type RatedConditionId,
} from "@witch-iron/contracts";
import type {
  HitLocation,
  MortalConditionTest,
} from "@witch-iron/contracts";
import type { RandomSource } from "./checks.ts";
import { evaluateDeclarativeRules, ruleContextDigest } from "./declarative-rules.ts";

export type ConditionInterval = "round" | "hour";

export interface ConditionCheckContext {
  visual?: boolean;
  auditory?: boolean;
  locations?: HitLocation[];
}

export function applyCondition(
  conditions: readonly RatedCondition[],
  incoming: RatedCondition,
): RatedCondition[] {
  assertCondition(incoming);
  if (incoming.rating === 0) return normalizeConditions(conditions);

  const normalized = normalizeConditions(conditions);
  const index = normalized.findIndex((condition) => sameCondition(condition, incoming));
  if (index === -1) return [...normalized, copyCondition(incoming)];

  const current = normalized[index]!;
  normalized[index] = {
    ...current,
    rating: current.rating + incoming.rating,
    ...(incoming.source === undefined ? {} : { source: incoming.source }),
  };
  return normalized;
}

export function reduceCondition(
  conditions: readonly RatedCondition[],
  id: RatedConditionId,
  amount: number,
  location?: HitLocation,
): RatedCondition[] {
  assertRating(amount, "Condition reduction");
  if (amount === 0) return normalizeConditions(conditions);

  return normalizeConditions(conditions).flatMap((condition) => {
    if (condition.id !== id || (condition.location ?? undefined) !== location) return [condition];
    const rating = Math.max(0, condition.rating - amount);
    return rating === 0 ? [] : [{ ...condition, rating }];
  });
}

export function advanceConditions(
  conditions: readonly RatedCondition[],
  interval: ConditionInterval,
): RatedCondition[] {
  const decaying = interval === "round"
    ? new Set<RatedConditionId>(["entangle", "helpless", "stun"])
    : new Set<RatedConditionId>(["blind", "deaf", "pain"]);

  return normalizeConditions(conditions).flatMap((condition) => {
    if (!decaying.has(condition.id)) return [condition];
    const rating = condition.rating - 1;
    return rating <= 0 ? [] : [{ ...condition, rating }];
  });
}

export function conditionEncumbrance(conditions: readonly RatedCondition[]): number {
  return normalizeConditions(conditions).reduce((total, condition) => total + condition.rating, 0);
}

export function conditionCheckPenalty(
  conditions: readonly RatedCondition[],
  context: ConditionCheckContext = {},
): number {
  const normalized = normalizeConditions(conditions);
  const pain = normalized.filter((condition) => condition.id === "pain").reduce((sum, condition) => sum + condition.rating, 0);
  const painContextBase = {
    schemaVersion: 1 as const, contextId: "legacy-condition-penalty", builtAt: 0,
    builtByUserId: "legacyCompatibility", actorUuid: "Actor.legacy",
    actionId: "general.ability" as const, evaluationKind: "check" as const,
    options: ["purpose.general" as const],
    sources: pain > 0 ? [{
      sourceInstanceId: "legacy:pain", kind: "legacyAdapter" as const,
      role: "activeCondition" as const, ruleKey: "condition.pain.checkTarget" as const,
      actorUuid: "Actor.legacy", stableSourceId: "condition.pain",
      sourceRevision: `pain:${pain}`, rating: pain, label: `Pain ${pain}`,
    }] : [],
    sourceRevisions: [{
      documentUuid: "Actor.legacy", revisionKind: "effect" as const, revision: `pain:${pain}`,
    }], commitmentIds: [],
  };
  const painPenalty = evaluateDeclarativeRules({
    ...painContextBase, contextDigest: ruleContextDigest(painContextBase),
  }).targetDelta;
  return painPenalty + normalized.reduce((penalty, condition) => {
    if (condition.id === "pain") return penalty;
    if (condition.id === "blind" && context.visual) return penalty - condition.rating * 10;
    if (condition.id === "deaf" && context.auditory) return penalty - condition.rating * 10;
    if (condition.id !== "trauma") return penalty;

    const appliesToAll = condition.location === "head" || condition.location === "torso";
    const appliesToLocation = condition.location !== undefined
      && context.locations?.includes(condition.location);
    return appliesToAll || appliesToLocation ? penalty - condition.rating * 20 : penalty;
  }, 0);
}

export function testMortalConditions(
  conditions: readonly RatedCondition[],
  roll?: number,
  random: RandomSource = Math.random,
): MortalConditionTest {
  const total = normalizeConditions(conditions)
    .filter((condition) => condition.id === "aflame" || condition.id === "bleed" || condition.id === "poison")
    .reduce((sum, condition) => sum + condition.rating, 0);
  const die = roll ?? Math.floor(random() * 6) + 1;
  if (!Number.isInteger(die) || die < 1 || die > 6) {
    throw new RangeError(`Mortal Condition die must be an integer from 1 to 6; received ${die}`);
  }

  return {
    total,
    die,
    hardshipRequired: total > 0 && die <= total,
    hardshipHits: total,
  };
}

export function normalizeConditions(conditions: readonly RatedCondition[]): RatedCondition[] {
  const normalized: RatedCondition[] = [];
  for (const condition of conditions) {
    assertCondition(condition);
    if (condition.rating === 0) continue;
    const index = normalized.findIndex((existing) => sameCondition(existing, condition));
    if (index === -1) normalized.push(copyCondition(condition));
    else normalized[index] = {
      ...normalized[index]!,
      rating: normalized[index]!.rating + condition.rating,
    };
  }
  return normalized;
}

function sameCondition(left: RatedCondition, right: RatedCondition): boolean {
  return left.id === right.id
    && (left.location ?? undefined) === (right.location ?? undefined);
}

function copyCondition(condition: RatedCondition): RatedCondition {
  return {
    id: condition.id,
    rating: condition.rating,
    ...(condition.location == null ? {} : { location: condition.location }),
    ...(condition.source == null ? {} : { source: condition.source }),
  };
}

function assertCondition(condition: RatedCondition): void {
  if (!(RATED_CONDITION_IDS as readonly string[]).includes(condition.id)) {
    throw new Error(`Unknown Condition: ${String(condition.id)}`);
  }
  assertRating(condition.rating, condition.id);
  if (condition.id === "trauma" && !condition.location) {
    throw new Error("Trauma requires a Hit Location.");
  }
  if (condition.id !== "trauma" && condition.location) {
    throw new Error(`${condition.id} cannot have a Hit Location.`);
  }
}

function assertRating(rating: number, label: string): void {
  if (!Number.isInteger(rating) || rating < 0) {
    throw new RangeError(`${label} rating must be a non-negative integer; received ${rating}`);
  }
}
