import assert from "node:assert/strict";
import test from "node:test";
import { HIT_LOCATIONS } from "@witch-iron/contracts";
import { CANONICAL_INJURY_REGISTRY, resolveInjury, specificInjuryLocations } from "../src/index.ts";

test("the typed registry contains ten damage ranks for exactly 27 targets", () => {
  assert.equal(CANONICAL_INJURY_REGISTRY.length, 270);
  assert.equal(new Set(CANONICAL_INJURY_REGISTRY.map((entry) => entry.targetId)).size, 27);
  assert.equal(new Set(CANONICAL_INJURY_REGISTRY.map((entry) => entry.id)).size, 270);
});

test("specific Injury locations are deterministic and stable for every general location", () => {
  for (const location of HIT_LOCATIONS) {
    const labels = specificInjuryLocations(location);
    assert.equal(labels.length, 10);
    const first = resolveInjury(location, 2, { specificLocationRoll: 1 });
    const repeated = resolveInjury(location, 2, { specificLocationRoll: 1 });
    assert.deepEqual(first, repeated);
    assert.equal(first.generalLocation, location);
    assert.match(first.id, new RegExp(`^${location}-`));
  }
});

test("canonical Injury tables produce named wounds, title-cased effects, and structured Conditions", () => {
  const minor = resolveInjury("head", 2, { specificLocationRoll: 2 });
  const major = resolveInjury("torso", 5, { specificLocationRoll: 3 });
  const severe = resolveInjury("leftArm", 8, { specificLocationRoll: 4 });
  assert.equal(minor.severity, "minor");
  assert.equal(minor.name, "Missing Teeth");
  assert.equal(minor.specificLocationLabel, "Jaw");
  assert.equal(minor.effect, "Pain 2; d10 Lost");
  assert.deepEqual(minor.appliedConditions, [{ id: "pain", rating: 2 }]);
  assert.equal(major.name, "Hairline Fracture");
  assert.equal(major.treatmentType, "none");
  assert.deepEqual(major.appliedConditions, [{ id: "trauma", rating: 2, location: "torso" }]);
  assert.equal(severe.name, "Torn Artery");
  assert.deepEqual(severe.appliedConditions, [{ id: "bleed", rating: 3 }]);
});

test("canonical treatment markers resolve to Medical Aid or Surgery difficulty", () => {
  const aid = resolveInjury("head", 6, { specificLocationRoll: 5 });
  const surgery = resolveInjury("head", 5, { specificLocationRoll: 3 });
  assert.equal(aid.name, "Lid Removed");
  assert.equal(aid.treatmentType, "medical-aid");
  assert.equal(aid.treatmentDifficulty, 3);
  assert.equal(surgery.name, "Tinnitus");
  assert.equal(surgery.specificLocationLabel, "Left Ear");
  assert.equal(surgery.treatmentType, "surgery");
  assert.equal(surgery.treatmentDifficulty, 2);
});

test("severity 8 Left Eye resolves the canonical Popped Out Eye Surgery plan", () => {
  const injury = resolveInjury("head", 8, { specificLocationRoll: 5 });
  assert.equal(injury.name, "Popped Out Eye");
  assert.equal(injury.specificLocationLabel, "Left Eye");
  assert.equal(injury.effect, "Lost Eye");
  assert.equal(injury.treatmentType, "surgery");
  assert.equal(injury.treatmentProcedure, "Eye Reinsertion");
  assert.equal(injury.treatmentDifficulty, 6);
  assert.equal(injury.failedTreatment, "Permanent");
  assert.equal(injury.afterCare, "Clean Up");
  assert.equal(injury.afterCareDifficulty, 3);
  assert.equal(injury.failedAfterCare, "Consumption");
  assert.deepEqual(injury.appliedConditions, []);
  assert.equal(injury.canonicalEntryId, "head.eye.left.8");
  assert.deepEqual(injury.treatment, { requirement: "surgery", procedureId: "eyeReinsertion", difficulty: 6, failure: { type: "permanent", effectIndexes: [0] }, afterCare: { procedureId: "cleanUp", difficulty: 3, failure: { type: "disease", diseaseId: "consumption" } } });
  assert.equal(injury.resolvedEffects?.[0]?.definition.type, "anatomy");
});

test("quantity losses persist authoritative rolls and reject mismatched retry data", () => {
  const injury = resolveInjury("head", 2, { specificLocationRoll: 2, quantityRolls: [7] }, () => { throw new Error("must not reroll"); });
  const quantity = injury.resolvedEffects?.find((effect) => effect.definition.type === "quantityLoss");
  assert.deepEqual(quantity?.roll, { formula: "1d10", result: 7 });
  assert.equal(quantity?.resolvedQuantity, 7);
  assert.throws(() => resolveInjury("head", 1, { specificLocationRoll: 1, quantityRolls: [2] }), /Unexpected Injury quantity rolls/);
});

test("Injury resolution rejects deflection and invalid explicit rolls", () => {
  assert.throws(() => resolveInjury("head", 0, { specificLocationRoll: 1 }), /deflected/);
  assert.throws(() => resolveInjury("head", 2, { specificLocationRoll: 0 }), /1 to 10/);
  assert.throws(() => resolveInjury("head", 2, { specificLocationRoll: 11 }), /1 to 10/);
});
