import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { canonicalInjuryEntry, resolveInjury } from "../src/index.ts";
import { mismatches } from "../scripts/audit-injury-registry.ts";
import { INJURY_RULEBOOK_FIXTURE, INJURY_RULEBOOK_TARGETS } from "./fixtures/injury-rulebook.fixture.ts";

test("the independent rulebook fixture covers 27 targets and all 270 target/rank positions", () => {
  assert.equal(INJURY_RULEBOOK_TARGETS.length, 27);
  assert.equal(INJURY_RULEBOOK_FIXTURE.length, 270);
  assert.equal(new Set(INJURY_RULEBOOK_FIXTURE.map((entry) => `${entry.targetId}.${entry.damageRank}`)).size, 270);
  assert.equal(INJURY_RULEBOOK_FIXTURE.filter((entry) => entry.sourceStatus === "unresolved").length, 0);
  assert.equal(
    createHash("sha256").update(JSON.stringify(INJURY_RULEBOOK_FIXTURE)).digest("hex"),
    "73b190fc7b8d6e651f59c8c6c28f979a6d88c16f2cd866c212c0e68456fc1126",
  );
});

test("every resolved registry field matches the independent fixture", () => {
  assert.deepEqual(mismatches, []);
});

test("the ten authoritative Injury and Surgery spot checks remain exact", () => {
  const expected = [
    ["head.eye.left", 8, "Popped Out Eye", "eyeReinsertion", 6, "cleanUp", 3, "consumption"],
    ["head.jaw", 9, "Detached Jaw", "jawboneReattachment", 4, "cleanUp", 2, "corpseblight"],
    ["head.jaw", 2, "Missing Teeth", undefined, undefined, undefined, undefined, undefined],
    ["head.nose", 8, "Mangled Nose", "nasalReconstruction", 4, "closeUp", 2, "corpseblight"],
    ["torso.ribCage", 9, "Severed Spine", "spinalStabilization", 6, "closeUp", 3, "consumption"],
    ["arm.hand.left", 8, "Cut", undefined, undefined, undefined, undefined, undefined],
    ["arm.hand.right", 9, "Mangled Hand", "handRebuilding", 2, "closeUp", 1, "trench-bite"],
    ["arm.upperArm.left", 9, "Maimed Arm", "totalArmReconstruction", 6, "closeUp", 3, "consumption"],
    ["leg.foot.right", 8, "Hacked", undefined, undefined, undefined, undefined, undefined],
    ["leg.thigh.left", 9, "Maimed Thigh", "totalLegReconstruction", 6, "closeUp", 3, "consumption"],
  ] as const;
  for (const [targetId, rank, label, procedure, difficulty, afterCare, afterCareDifficulty, disease] of expected) {
    const entry = canonicalInjuryEntry(INJURY_RULEBOOK_FIXTURE.find((value) => value.targetId === targetId)!.generalLocation, INJURY_RULEBOOK_FIXTURE.find((value) => value.targetId === targetId)!.unitsRange[0]!, rank);
    assert.equal(entry.targetId, targetId); assert.equal(entry.name, label);
    assert.equal(entry.treatment.procedureId, procedure); assert.equal(entry.treatment.difficulty, difficulty);
    assert.equal(entry.treatment.afterCare?.procedureId, afterCare); assert.equal(entry.treatment.afterCare?.difficulty, afterCareDifficulty);
    assert.equal(entry.treatment.afterCare?.failure.diseaseId, disease);
  }
});

test("units zero selects position ten, damage caps at 10+, and absent units roll d10 once", () => {
  assert.equal(canonicalInjuryEntry("head", 0, 12).id, "head.skull.10");
  assert.equal(resolveInjury("head", 15, { specificLocationRoll: 5 }).canonicalEntryId, "head.eye.left.10");
  const values = [0.1, 0.6]; let index = 0;
  const randomInjury = resolveInjury("head", 2, {}, () => values[index++]!);
  assert.equal(randomInjury.canonicalEntryId, "head.jaw.2");
  assert.deepEqual(randomInjury.resolvedEffects?.find((effect) => effect.definition.type === "quantityLoss")?.roll, { formula: "1d10", result: 7 });
  assert.equal(index, 2);
});

test("the 24 formerly omitted leg rows are now canonical living-rulebook outcomes", () => {
  for (const location of ["leftLeg", "rightLeg"] as const) {
    for (const units of [1, 4, 8]) {
      for (const rank of [1, 4, 5, 6]) assert.doesNotThrow(() => resolveInjury(location, rank, { specificLocationRoll: units }));
    }
  }
});
