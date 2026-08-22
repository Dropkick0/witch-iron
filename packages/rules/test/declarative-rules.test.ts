import assert from "node:assert/strict";
import test from "node:test";
import {
  ROLL_OPTIONS,
  RULE_EVALUATION_KINDS,
  RULE_KEYS,
  RULE_PHASES,
  RULE_SOURCE_ROLES,
  type RollOptionId,
  type RuleEvaluationContextV1,
  type RuleEvaluationKind,
  type RuleKey,
  type RuleSourceInstanceV1,
} from "@witch-iron/contracts";
import {
  DECLARATIVE_RULE_REGISTRY,
  evaluateDeclarativeRules,
  publicRuleRegistry,
  ruleContextDigest,
  validatePredicate,
  validateRuleRegistry,
} from "../src/index.ts";

function source(
  ruleKey: RuleKey,
  role: RuleSourceInstanceV1["role"],
  rating: number,
  extra: Partial<RuleSourceInstanceV1> = {},
): RuleSourceInstanceV1 {
  return {
    sourceInstanceId: `${ruleKey}:${extra.stableSourceId ?? "one"}`,
    kind: role === "activeCondition" ? "condition"
      : role === "selectedManeuver" ? "maneuver"
        : role === "committedInventoryResource" ? "inventoryResource"
          : role === "situationalGrant" ? "situationalGrant" : "weaponQuality",
    role, ruleKey, actorUuid: "Actor.test",
    stableSourceId: extra.stableSourceId ?? ruleKey,
    sourceRevision: extra.sourceRevision ?? "1",
    rating, label: extra.label ?? ruleKey,
    ...extra,
  };
}

function context(
  evaluationKind: RuleEvaluationKind,
  options: readonly RollOptionId[],
  sources: readonly RuleSourceInstanceV1[],
  commitmentIds: readonly string[] = [],
): RuleEvaluationContextV1 {
  const unsigned = {
    schemaVersion: 1 as const, contextId: `context-${evaluationKind}`, builtAt: 100,
    builtByUserId: "gm", actorUuid: "Actor.test",
    actionId: evaluationKind === "combatProtection" ? "combat.damage" as const
      : evaluationKind === "effectReconciliation" ? "effect.reconcile" as const
        : "combat.weaponAttack" as const,
    evaluationKind, options: [...options], sources: [...sources],
    sourceRevisions: [
      { documentUuid: "Actor.test", revisionKind: "actor" as const, revision: "1" },
      ...[...new Map(sources.filter((entry) => entry.itemUuid)
        .map((entry) => [entry.itemUuid!, {
          documentUuid: entry.itemUuid!, revisionKind: "item" as const, revision: entry.sourceRevision,
        }])).values()],
    ],
    commitmentIds: [...commitmentIds],
  };
  return { ...unsigned, contextDigest: ruleContextDigest(unsigned) };
}

test("the closed rule vocabulary and canonical registry are complete, frozen, and copy-safe", () => {
  assert.equal(RULE_KEYS.length, 11);
  assert.equal(DECLARATIVE_RULE_REGISTRY.length, 11);
  assert.deepEqual(DECLARATIVE_RULE_REGISTRY.map((entry) => entry.key), RULE_KEYS);
  for (const value of [RULE_KEYS, RULE_EVALUATION_KINDS, RULE_PHASES, ROLL_OPTIONS, RULE_SOURCE_ROLES]) {
    assert.equal(Object.isFrozen(value), true);
  }
  assert.equal(Object.isFrozen(DECLARATIVE_RULE_REGISTRY), true);
  assert.equal(Object.isFrozen(DECLARATIVE_RULE_REGISTRY[0]), true);
  const copy = publicRuleRegistry();
  assert.notEqual(copy, DECLARATIVE_RULE_REGISTRY);
  assert.throws(() => (copy as any).push({}), TypeError);
});

test("registry validation rejects changed definitions even when their shape remains valid", () => {
  const changed = structuredClone(DECLARATIVE_RULE_REGISTRY);
  (changed[0] as any).priority = 1;
  assert.throws(() => validateRuleRegistry(changed), /REGISTRY_MISMATCH/);
});

test("predicate depth, node, child, option, role, and numeric limits reject exactly", () => {
  assert.doesNotThrow(() => validatePredicate({ op: "sourceRating", comparison: "gte", value: 1 }));
  assert.throws(() => validatePredicate({ op: "sourceRating", comparison: "gte", value: 1001 }), /INVALID_PREDICATE/);
  assert.throws(() => validatePredicate({ op: "option", option: "arbitrary.option" }), /UNKNOWN_OPTION/);
  assert.throws(() => validatePredicate({ op: "sourceRole", role: "arbitraryRole" }), /SOURCE_ROLE_MISMATCH/);
  assert.throws(() => validatePredicate({ op: "all", predicates: [] }), /INVALID_PREDICATE/);
  assert.throws(() => validatePredicate({
    op: "any", predicates: Array.from({ length: 17 }, () => ({ op: "always" })),
  }), /INVALID_PREDICATE/);
  let deep: any = { op: "always" };
  for (let index = 0; index < 9; index += 1) deep = { op: "not", predicate: deep };
  assert.throws(() => validatePredicate(deep), /INVALID_PREDICATE/);
  assert.throws(() => validatePredicate({
    op: "all",
    predicates: Array.from({ length: 16 }, () => ({
      op: "all", predicates: Array.from({ length: 4 }, () => ({ op: "always" })),
    })),
  }), /INVALID_PREDICATE/);
});

test("Pain, Accurate, Inaccurate, Charge, and situational grants resolve in deterministic phases", () => {
  const sources = [
    source("condition.pain.checkTarget", "activeCondition", 3),
    source("weapon.accurate.attackHits", "selectedAttackWeapon", 2, { itemUuid: "Actor.test.Item.blade" }),
    source("weapon.inaccurate.attackHits", "selectedAttackWeapon", 1, {
      itemUuid: "Actor.test.Item.blade", stableSourceId: "inaccurate:1",
    }),
    source("maneuver.charge.attackHits", "selectedManeuver", 1),
    source("grant.situational.checkTarget", "situationalGrant", 1, { numericValue: 10, stableSourceId: "grant-target" }),
    source("grant.situational.checkHits", "situationalGrant", 1, { numericValue: 2, stableSourceId: "grant-hits" }),
  ];
  const result = evaluateDeclarativeRules(context("check", [
    "purpose.combat-initiation", "combat.action.weaponAttack", "combat.attackMode.melee",
    "combat.maneuver.charge",
  ], sources));
  assert.equal(result.valid, true);
  assert.equal(result.final, true);
  assert.equal(result.targetDelta, -20);
  assert.equal(result.successHitsDelta, 5);
  assert.deepEqual(result.phasesEvaluated, ["contextValidation", "checkTarget", "checkSuccessHits", "finalize"]);
  assert.equal(result.traces.every((entry, index) => entry.ordinal === index), true);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.traces), true);
});

test("Pain six declares Helpless immediately without mutating an effect ledger", () => {
  const result = evaluateDeclarativeRules(context("effectReconciliation", [], [
    source("condition.pain.helplessThreshold", "activeCondition", 6),
  ]));
  assert.equal(result.valid, true);
  assert.equal(result.declaredConsequences.length, 1);
  assert.deepEqual(result.declaredConsequences[0]?.consequence, {
    kind: "ensureRatedConditionMinimum", conditionId: "helpless", rating: 1, owningDomain: "effects",
  });
});

test("aggregate Pain zero through ten applies exactly across every certified Check purpose", () => {
  const purposes: RollOptionId[] = [
    "purpose.general", "purpose.combat-initiation", "purpose.combat-response",
    "purpose.initiative", "purpose.medical-aid", "purpose.surgery",
    "purpose.after-care", "purpose.quarrel", "purpose.mob-rout-steel",
    "purpose.mob-rout-leadership",
  ];
  for (let rating = 0; rating <= 10; rating += 1) {
    for (const purpose of purposes) {
      const result = evaluateDeclarativeRules(context("check", [purpose],
        rating ? [source("condition.pain.checkTarget", "activeCondition", rating)] : []));
      assert.equal(result.targetDelta, rating === 0 ? 0 : rating * -10, `${purpose} Pain ${rating}`);
      assert.equal(result.declaredConsequences.length, 0);
    }
    const consequence = evaluateDeclarativeRules(context("effectReconciliation", [],
      rating ? [source("condition.pain.helplessThreshold", "activeCondition", rating)] : []));
    assert.equal(consequence.declaredConsequences.length, rating >= 6 ? 1 : 0);
  }
});

test("Shield permission and protection are distinct evaluation kinds", () => {
  const permissionSource = source("weapon.shield.rangedDefensePermission", "selectedResponseWeapon", 3, {
    itemUuid: "Actor.test.Item.shield",
  });
  const permission = evaluateDeclarativeRules(context("combatResponsePermission", [
    "combat.action.weaponResponse", "combat.attackMode.ranged",
  ], [permissionSource]));
  assert.equal(permission.permissions[0]?.allowed, true);
  assert.equal(permission.protectionAv, 0);

  const protectionSource = source("weapon.shield.damageAv", "selectedResponseWeapon", 3, {
    itemUuid: "Actor.test.Item.shield",
  });
  const protection = evaluateDeclarativeRules(context("combatProtection", [
    "combat.action.weaponResponse", "workflow.actingDefender",
  ], [protectionSource]));
  assert.equal(protection.protectionAv, 3);
  assert.equal(protection.permissions[0]?.allowed, false);
});

test("breaking Surgery Tools yields a pending typed cost and never destroys the item during evaluation", () => {
  const tool = source("medical.surgeryTools.breakForHit", "committedInventoryResource", 1, {
    itemUuid: "Actor.test.Item.tools", stableSourceId: "trapping.surgery-tools",
  });
  const result = evaluateDeclarativeRules(context("check", [
    "purpose.surgery", "resource.surgeryTools.available", "resource.surgeryTools.breakCommitted",
  ], [tool], [tool.sourceInstanceId]));
  assert.equal(result.successHitsDelta, 1);
  assert.equal(result.final, false);
  assert.equal(result.declaredCosts.length, 1);
  assert.equal(result.declaredCosts[0]?.cost.owningDomain, "medical");
  assert.equal(result.declaredCosts[0]?.resourceItemUuid, "Actor.test.Item.tools");
});

test("wrong roles, foreign actors, unknown options, forged digests, and unknown rule keys fail closed", () => {
  const wrongRole = evaluateDeclarativeRules(context("check", ["purpose.general"], [
    source("condition.pain.checkTarget", "selectedManeuver", 2),
  ]));
  assert.equal(wrongRole.targetDelta, 0);
  assert.equal(wrongRole.traces[0]?.reasonCode, "SOURCE_ROLE_MISMATCH");

  const foreign = evaluateDeclarativeRules(context("check", ["purpose.general"], [
    source("condition.pain.checkTarget", "activeCondition", 2, { actorUuid: "Actor.other" }),
  ]));
  assert.equal(foreign.targetDelta, 0);
  assert.equal(foreign.traces[0]?.reasonCode, "SOURCE_UUID_MISMATCH");

  const forged = context("check", ["purpose.general"], []);
  forged.contextDigest = "rules-forged";
  assert.throws(() => evaluateDeclarativeRules(forged), /RULE_CONTEXT_DIGEST_INVALID/);
  assert.throws(() => context("check", ["not.real" as RollOptionId], [])
    && evaluateDeclarativeRules(context("check", ["not.real" as RollOptionId], [])), /UNKNOWN_OPTION/);

  const unknown = source("condition.pain.checkTarget", "activeCondition", 1) as any;
  unknown.ruleKey = "arbitrary.script";
  const unknownResult = evaluateDeclarativeRules(context("check", ["purpose.general"], [unknown]));
  assert.equal(unknownResult.valid, false);
  assert.equal(unknownResult.traces[0]?.reasonCode, "UNKNOWN_RULE_KEY");
  assert.equal((unknownResult.traces[0]?.source as any).unknownRuleKeyDigest.startsWith("unknown:"), true);
});

test("source ordering and evaluation identities are stable across input order and repeated evaluation", () => {
  const pain = source("condition.pain.checkTarget", "activeCondition", 2);
  const grant = source("grant.situational.checkTarget", "situationalGrant", 1, {
    numericValue: 20, stableSourceId: "grant",
  });
  const first = evaluateDeclarativeRules(context("check", ["purpose.general"], [pain, grant]));
  const secondContext = context("check", ["purpose.general"], [grant, pain]);
  // Context digests correctly bind source order, while trace ordering and outcomes remain deterministic.
  const second = evaluateDeclarativeRules(secondContext);
  assert.equal(first.targetDelta, second.targetDelta);
  assert.deepEqual(first.traces.map((entry) => entry.ruleKey), second.traces.map((entry) => entry.ruleKey));
  assert.equal(evaluateDeclarativeRules(context("check", ["purpose.general"], [pain, grant])).evaluationId, first.evaluationId);
});
