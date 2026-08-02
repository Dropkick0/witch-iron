import assert from "node:assert/strict";
import test from "node:test";
import { areaRadiusFeet, CANONICAL_TRAPPINGS_CATALOG, combatTargetPolicyRegistry, resolveAreaDamageBasis, resolveCombatTargetPolicy } from "../src/index.ts";
import { CANONICAL_AREA_FIXTURE, TARGET_POLICY_FIXTURE } from "./fixtures/combat-target-policies.fixture.ts";

test("closed combat target-policy registry matches the independent fixture", () => {
  assert.deepEqual(combatTargetPolicyRegistry(), TARGET_POLICY_FIXTURE);
  assert.equal(Object.isFrozen(combatTargetPolicyRegistry()), true);
  assert.equal(Object.isFrozen(combatTargetPolicyRegistry()[1]!.allowedTargetKinds), true);
});
test("Area rating determines exact radius while Multi-Barrel remains single-target", () => {
  for (const entry of CANONICAL_AREA_FIXTURE) {
    assert.equal(resolveCombatTargetPolicy([entry.trait as `area:${number}`]).id, "weaponQuality.area", entry.name);
    assert.equal(areaRadiusFeet([entry.trait as `area:${number}`]), entry.radiusFeet, entry.name);
  }
  assert.equal(resolveCombatTargetPolicy(["multi-barrel:3"]).id, "single");
  assert.equal(areaRadiusFeet(["multi-barrel:3"]), undefined);
  assert.throws(() => resolveCombatTargetPolicy(["area:0" as `area:${number}`]), /positive integer|rating/i);
});
test("canonical Area catalog entries match the independent fixture and every other catalog item stays single-target", () => {
  const expected = new Map(CANONICAL_AREA_FIXTURE.map((entry) => [entry.name, entry]));
  const implementedArea = CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.qualities.some((quality) => quality.id === "area"));
  assert.equal(implementedArea.length, expected.size);
  for (const entry of CANONICAL_TRAPPINGS_CATALOG) {
    const area = entry.qualities.find((quality) => quality.id === "area");
    const traits = entry.qualities.flatMap((quality) => quality.rating === undefined ? [] : [`${quality.id}:${quality.rating}` as const]);
    if (!area) {
      assert.equal(resolveCombatTargetPolicy(traits as any).id, "single", entry.name);
      continue;
    }
    const fixture = expected.get(entry.name);
    assert.ok(fixture, `unexpected canonical Area entry ${entry.name}`);
    assert.equal(area.rating, Number(fixture.trait.split(":")[1]), entry.name);
    assert.equal(areaRadiusFeet(traits as any), fixture.radiusFeet, entry.name);
  }
});
test("lost Area Quarrels reduce the Damage basis without role reversal", () => {
  assert.deepEqual(resolveAreaDamageBasis(7, 3), { attackerDamage: 7, netHits: 3, reduction: 0 });
  assert.deepEqual(resolveAreaDamageBasis(7, 0), { attackerDamage: 7, netHits: 0, reduction: 0 });
  assert.deepEqual(resolveAreaDamageBasis(7, -2), { attackerDamage: 5, netHits: 0, reduction: 2 });
  assert.deepEqual(resolveAreaDamageBasis(1, -8), { attackerDamage: 0, netHits: 0, reduction: 8 });
});
