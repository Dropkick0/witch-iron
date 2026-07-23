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
  assert.deepEqual([0, 4, 5, 19, 20, 49, 50, 99, 100].map((bodies) => [bodies, mobScale(bodies), mobAttacks(bodies)]), [
    [0, "none", 0], [4, "none", 0], [5, "small", 2], [19, "small", 2],
    [20, "medium", 3], [49, "medium", 3], [50, "large", 4], [99, "large", 4], [100, "huge", 5],
  ]);
  assert.throws(() => mobScale(-1), /non-negative/);
});

test("mobs lose one body per five net Damage and test Rout on a surviving scale drop", () => {
  assert.deepEqual([0, 4, 5, 9, 10, 15].map((damage) => resolveMobDamage({ bodies: 52, netDamage: damage }).baseCasualties), [0, 0, 1, 1, 2, 3]);
  assert.deepEqual(resolveMobDamage({ bodies: 52, netDamage: 15 }), {
    previousBodies: 52,
    baseCasualties: 3,
    areaDiceCount: 0,
    areaPending: false,
    areaRolls: [],
    areaCasualties: 0,
    totalCasualties: 3,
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

test("Mob Area casualties require base casualties, exact radius dice, and persist their explicit rolls", () => {
  const pending = resolveMobDamage({ bodies: 52, netDamage: 15, areaRadiusFeet: 10 });
  assert.equal(pending.areaDiceCount, 2);
  assert.equal(pending.areaPending, true);
  assert.equal(pending.bodiesKilled, 3);
  const resolved = resolveMobDamage({ bodies: 52, netDamage: 15, areaRadiusFeet: 10, areaRolls: [3, 2] });
  assert.deepEqual(resolved.areaRolls, [3, 2]);
  assert.equal(resolved.areaCasualties, 5);
  assert.equal(resolved.totalCasualties, 8);
  assert.equal(resolved.remainingBodies, 44);
  assert.throws(() => resolveMobDamage({ bodies: 10, netDamage: 4, areaRadiusFeet: 5, areaRolls: [6] }), /at least one base casualty/);
  assert.throws(() => resolveMobDamage({ bodies: 10, netDamage: 5, areaRadiusFeet: 7.5 }), /whole multiple of five/);
});

test("Overwhelm uses the established 2:1, 3:1, and 4:1 modifiers", () => {
  assert.equal(overwhelmModifier(3, 2), 0);
  assert.equal(overwhelmModifier(2, 1), 20);
  assert.equal(overwhelmModifier(3, 1), 40);
  assert.equal(overwhelmModifier(40, 10), 60);
  assert.equal(overwhelmModifier(100, 1), 60);
  assert.throws(() => overwhelmModifier(10, 0), /at least one defender/);
});

test("Huge and Gigantic creatures both use the revised +10 combat modifier", () => {
  assert.equal(sizeModifier("huge"), 10);
  assert.equal(sizeModifier("gigantic"), 10);
});
