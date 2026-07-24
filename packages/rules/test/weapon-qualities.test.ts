import assert from "node:assert/strict";
import test from "node:test";
import { resolveWeaponQualities, unsupportedWeaponQualityIds } from "../src/weapon-qualities.ts";

test("stable Weapon quality IDs produce exact attack, defense, damage, area, soak, and Battle Wear effects", () => {
  const effects = resolveWeaponQualities([
    "accurate:2", "inaccurate:1", "defend:3", "brutal:2", "area:1", "shield:2", "superficial", "meteoric-iron",
  ]);
  assert.equal(effects.attackHits, 1);
  assert.equal(effects.defenseHits, 3);
  assert.equal(effects.damageBonus, 2);
  assert.equal(effects.area, 1);
  assert.equal(effects.shieldArmor, 2);
  assert.equal(effects.superficial, true);
  assert.equal(effects.battleWearAllowed, false);
});

test("quality resolution never parses prose, supports the 1.2 registry, and surfaces unknown mechanics", () => {
  assert.deepEqual(resolveWeaponQualities(["Accurate 2", "brutal", "accurate:0"]).qualities, []);
  assert.deepEqual(unsupportedWeaponQualityIds(["accurate:1", "rend:2", "pistol", "reload:1", "teleport:1"]), ["teleport:1"]);
  assert.throws(() => resolveWeaponQualities(["brutal:1", "brutal:1"]), /Duplicate/);
});
