import assert from "node:assert/strict";
import test from "node:test";
import {
  hitLocationsAdjacent,
  mobAttacks,
  mobScale,
  overwhelmModifier,
  resolveCombatDamage,
  resolveMobDamage,
  sizeModifier,
} from "../src/index.ts";

test("combat damage uses remaining Hits and location Soak", () => {
  const result = resolveCombatDamage({
    attackerDamage: 10,
    defenderSoak: 7,
    netHits: 4,
    initialLocation: "torso",
  });
  assert.equal(result.baseDamage, 7);
  assert.equal(result.finalDamage, 7);
  assert.equal(result.severity, "severe");
});

test("moving an attack to an adjacent Hit Location costs two Hits per step", () => {
  const result = resolveCombatDamage({
    attackerDamage: 10,
    defenderSoak: 7,
    netHits: 5,
    initialLocation: "leftArm",
    locationPath: ["torso", "head"],
  });
  assert.equal(result.location, "head");
  assert.equal(result.locationHitsSpent, 4);
  assert.equal(result.remainingHits, 1);
  assert.equal(result.finalDamage, 4);
});

test("invalid Hit Location jumps and overspending Hits are rejected", () => {
  assert.throws(() => resolveCombatDamage({
    attackerDamage: 5, defenderSoak: 2, netHits: 4, initialLocation: "leftArm", locationPath: ["head"],
  }), /not adjacent/);
  assert.throws(() => resolveCombatDamage({
    attackerDamage: 5, defenderSoak: 2, netHits: 1, initialLocation: "torso", locationPath: ["head"],
  }), /requires 2 remaining Hits/);
  assert.equal(hitLocationsAdjacent("torso", "rightLeg"), true);
});

test("the canonical body graph exposes every symmetric adjacency", () => {
  for (const limb of ["head", "leftArm", "rightArm", "leftLeg", "rightLeg"] as const) {
    assert.equal(hitLocationsAdjacent("torso", limb), true);
    assert.equal(hitLocationsAdjacent(limb, "torso"), true);
  }
  assert.equal(hitLocationsAdjacent("leftArm", "rightArm"), false);
});

test("Damage bands cover deflected, minor, major, and severe outcomes", () => {
  const result = (damage: number) => resolveCombatDamage({ attackerDamage: damage, defenderSoak: 0, netHits: 0, initialLocation: "torso" }).severity;
  assert.deepEqual([0, 1, 4, 7].map(result), ["deflected", "minor", "major", "severe"]);
});

test("Battle Wear trades weapon durability for Damage and armor durability for d6 Soak", () => {
  const result = resolveCombatDamage({
    attackerDamage: 10,
    defenderSoak: 6,
    netHits: 2,
    initialLocation: "torso",
    weaponWearSpent: 2,
    armorWearSpent: 2,
    armorRolls: [3, 5],
  });
  assert.equal(result.baseDamage, 6);
  assert.equal(result.weaponWearBonus, 2);
  assert.equal(result.armorWearSoak, 8);
  assert.equal(result.finalDamage, 0);
  assert.equal(result.severity, "deflected");
});

test("armor dice are injectable for deterministic simulations", () => {
  const result = resolveCombatDamage({
    attackerDamage: 10, defenderSoak: 5, netHits: 0, initialLocation: "head", armorWearSpent: 2,
  }, () => 0);
  assert.deepEqual(result.armorRolls, [1, 1]);
  assert.equal(result.finalDamage, 3);
});

test("mob scale and attacks follow the legacy body thresholds", () => {
  assert.equal(mobScale(4), "none");
  assert.equal(mobScale(5), "small");
  assert.equal(mobScale(20), "medium");
  assert.equal(mobScale(50), "large");
  assert.equal(mobScale(100), "huge");
  assert.deepEqual([4, 5, 20, 50, 100].map(mobAttacks), [0, 2, 3, 4, 5]);
});

test("mobs lose one body per five net Damage and test Rout on a surviving scale drop", () => {
  assert.deepEqual(resolveMobDamage({ bodies: 52, netDamage: 15 }), {
    previousBodies: 52,
    bodiesKilled: 3,
    remainingBodies: 49,
    previousScale: "large",
    scale: "medium",
    scaleDropped: true,
    routRequired: true,
    attacks: 3,
  });
  assert.equal(resolveMobDamage({ bodies: 5, netDamage: 50 }).routRequired, false);
});

test("Overwhelm uses the established 2:1, 3:1, and 4:1 modifiers", () => {
  assert.equal(overwhelmModifier(3, 2), 0);
  assert.equal(overwhelmModifier(2, 1), 20);
  assert.equal(overwhelmModifier(3, 1), 40);
  assert.equal(overwhelmModifier(40, 10), 60);
  assert.equal(overwhelmModifier(100, 1), 60);
});

test("Huge and Gigantic creatures both use the revised +10 combat modifier", () => {
  assert.equal(sizeModifier("huge"), 10);
  assert.equal(sizeModifier("gigantic"), 10);
});
