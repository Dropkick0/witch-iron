import assert from "node:assert/strict";
import test from "node:test";
import type { CombatOptionPreview } from "@witch-iron/contracts";
import {
  coverBlocksInjury,
  emptyCoverLocations,
  normalizeCoverLocations,
  rankBattleWearOptions,
  rankLocationOptions,
} from "../src/combat-instincts.ts";

const preview = (id: string, finalDamage: number, effectiveProtection: number, wearSpent = 0, breaksEquipment = false): CombatOptionPreview => ({
  previewId: id, finalDamage, minimumDamage: finalDamage, averageDamage: finalDamage,
  maximumDamage: finalDamage, effectiveProtection, wouldCreateInjury: finalDamage > 0,
  wearSpent, breaksEquipment,
});

test("Cover is an exact immutable six-location boolean map", () => {
  const empty = emptyCoverLocations();
  assert.deepEqual(empty, { head: false, torso: false, leftArm: false, rightArm: false, leftLeg: false, rightLeg: false });
  assert.equal(Object.isFrozen(empty), true);
  const covered = normalizeCoverLocations({ ...empty, leftArm: true });
  assert.equal(coverBlocksInjury(covered, "leftArm"), true);
  assert.equal(coverBlocksInjury(covered, "rightArm"), false);
  assert.throws(() => normalizeCoverLocations({ ...empty, wings: false }), /exactly the six/);
  assert.throws(() => normalizeCoverLocations({ ...empty, head: 1 }), /must be boolean/);
});

test("location policies rank only authoritative injected previews and fail closed around randomness", () => {
  const options = [
    { optionId: "head", location: "head" as const, covered: true, preview: preview("head", 7, 2) },
    { optionId: "torso", location: "torso" as const, covered: false, preview: preview("torso", 2, 6) },
    { optionId: "arm", location: "leftArm" as const, covered: true, preview: preview("arm", 4, 4) },
  ];
  assert.equal(rankLocationOptions(options, "lowestProjectedDamage", ["lowestLocationSortIndex"])[0]?.optionId, "torso");
  assert.equal(rankLocationOptions(options, "highestEffectiveProtection", ["lowestLocationSortIndex"])[0]?.optionId, "torso");
  assert.equal(rankLocationOptions(options, "preferCovered", ["lowestProjectedDamage"])[0]?.optionId, "arm");
  assert.equal(rankLocationOptions(options, "protectHead", ["lowestLocationSortIndex"])[0]?.optionId, "torso");
  assert.deepEqual(rankLocationOptions(options, "manual", []), []);
  assert.equal(rankLocationOptions(options, "randomLegal", [], 2)[0]?.optionId, "arm");
  assert.throws(() => rankLocationOptions(options, "randomLegal", []), /persisted authoritative/);
  assert.throws(() => rankLocationOptions([options[0]!, { ...options[1]!, optionId: "head" }], "preferCovered", []), /unique/);
});

test("Battle Wear policies honor limits, break protection, injury prevention, and manual control", () => {
  const options = [
    { optionId: "none", preview: preview("none", 8, 0, 0) },
    { optionId: "one", preview: preview("one", 4, 0, 1) },
    { optionId: "safe", preview: preview("safe", 0, 0, 2) },
    { optionId: "break", preview: preview("break", 0, 0, 1, true) },
  ];
  assert.equal(rankBattleWearOptions(options, "neverSpend", 2, true, true)[0]?.optionId, "none");
  assert.equal(rankBattleWearOptions(options, "minimizeFinalDamage", 2, true, true)[0]?.optionId, "safe");
  assert.equal(rankBattleWearOptions(options, "preventInjuryIfPossible", 2, true, true)[0]?.optionId, "safe");
  assert.equal(rankBattleWearOptions(options, "maximizeFinalDamage", 2, true, true)[0]?.optionId, "none");
  assert.deepEqual(rankBattleWearOptions(options, "manual", 2, true, true), []);
  assert.equal(rankBattleWearOptions(options, "minimizeFinalDamage", 1, true, true)[0]?.optionId, "one");
  assert.throws(() => rankBattleWearOptions(options, "minimizeFinalDamage", -1, true, true), /non-negative/);
});
