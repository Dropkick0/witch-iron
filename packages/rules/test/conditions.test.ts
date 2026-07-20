import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceConditions,
  applyCondition,
  conditionCheckPenalty,
  conditionEncumbrance,
  reduceCondition,
  testMortalConditions,
} from "../src/index.ts";

test("applying the same Condition combines ratings without mutation", () => {
  const original = [{ id: "bleed" as const, rating: 2 }];
  const result = applyCondition(original, { id: "bleed", rating: 3 });
  assert.deepEqual(result, [{ id: "bleed", rating: 5 }]);
  assert.deepEqual(original, [{ id: "bleed", rating: 2 }]);
});

test("Trauma is tracked independently by Hit Location", () => {
  const result = applyCondition(
    [{ id: "trauma", rating: 1, location: "leftArm" }],
    { id: "trauma", rating: 2, location: "rightArm" },
  );
  assert.equal(result.length, 2);
  assert.throws(() => applyCondition([], { id: "trauma", rating: 1 }));
});

test("reducing a Condition removes it at zero", () => {
  assert.deepEqual(reduceCondition([{ id: "stun", rating: 2 }], "stun", 2), []);
});

test("Foundry null optional fields behave like omitted Condition fields", () => {
  const stored = [
    { id: "bleed", rating: 2, location: null, source: null },
  ] as unknown as Parameters<typeof reduceCondition>[0];
  assert.deepEqual(reduceCondition(stored, "bleed", 1), [{ id: "bleed", rating: 1 }]);
});

test("round and hour intervals decay only their specified Conditions", () => {
  const conditions = [
    { id: "stun" as const, rating: 2 },
    { id: "pain" as const, rating: 2 },
    { id: "bleed" as const, rating: 2 },
  ];
  assert.deepEqual(advanceConditions(conditions, "round"), [
    { id: "stun", rating: 1 },
    { id: "pain", rating: 2 },
    { id: "bleed", rating: 2 },
  ]);
  assert.deepEqual(advanceConditions(conditions, "hour"), [
    { id: "stun", rating: 2 },
    { id: "pain", rating: 1 },
    { id: "bleed", rating: 2 },
  ]);
});

test("Condition ratings occupy Encumbrance slots", () => {
  assert.equal(conditionEncumbrance([
    { id: "pain", rating: 2 },
    { id: "fatigue", rating: 3 },
  ]), 5);
});

test("Check penalties respect senses and Trauma locations", () => {
  const conditions = [
    { id: "pain" as const, rating: 1 },
    { id: "blind" as const, rating: 2 },
    { id: "trauma" as const, rating: 1, location: "leftArm" as const },
  ];
  assert.equal(conditionCheckPenalty(conditions, { visual: true, locations: ["leftArm"] }), -50);
  assert.equal(conditionCheckPenalty(conditions, { auditory: true }), -10);
});

test("Aflame, Bleed, and Poison combine for the end-round mortality trigger", () => {
  const conditions = [
    { id: "aflame" as const, rating: 1 },
    { id: "bleed" as const, rating: 2 },
    { id: "poison" as const, rating: 1 },
  ];
  assert.deepEqual(testMortalConditions(conditions, 4), {
    total: 4,
    die: 4,
    hardshipRequired: true,
    hardshipHits: 4,
  });
  assert.equal(testMortalConditions(conditions, 5).hardshipRequired, false);
});
