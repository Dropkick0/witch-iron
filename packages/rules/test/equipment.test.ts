import assert from "node:assert/strict";
import test from "node:test";
import type { ArmorData, HitLocation } from "@witch-iron/contracts";
import {
  aggregateEquippedArmor,
  applyArmorWear,
  applyWeaponWear,
  armorDurability,
  effectiveArmorValue,
  effectiveWeaponDamage,
  selectEquippedWeapon,
  setArmorWear,
  setWeaponWear,
  weaponDurability,
} from "../src/index.ts";

const zeroWear = (): Record<HitLocation, number> => ({
  head: 0,
  torso: 0,
  leftArm: 0,
  rightArm: 0,
  leftLeg: 0,
  rightLeg: 0,
});

function armor(overrides: Partial<ArmorData> = {}): ArmorData {
  return {
    schemaVersion: 1,
    armorValue: 4,
    coveredLocations: ["torso", "leftArm"],
    wearByLocation: zeroWear(),
    equipped: true,
    traitIds: [],
    encumbrance: 1,
    description: "",
    ...overrides,
  };
}

test("Weapon Wear reduces effective Damage and clamps at destruction", () => {
  assert.equal(effectiveWeaponDamage(8, 3), 5);
  assert.deepEqual(applyWeaponWear({ baseDamage: 8, wear: 3 }, 99), {
    wear: 8,
    effectiveDamage: 0,
    wearState: { current: 8, maximum: 8, remaining: 0 },
    destroyed: true,
  });
  assert.equal(weaponDurability({ baseDamage: 8, wear: 7 }).destroyed, false);
  assert.equal(setWeaponWear({ baseDamage: 8, wear: 7 }, 0).effectiveDamage, 8);
});

test("Armor Wear affects only its covered Hit Location", () => {
  const result = applyArmorWear(armor(), "leftArm", 2);
  assert.equal(result.effectiveArmorByLocation.leftArm, 2);
  assert.equal(result.effectiveArmorByLocation.torso, 4);
  assert.equal(result.effectiveArmorByLocation.head, 0);
  assert.deepEqual(result.destroyedLocations, []);
});

test("Armor rejects Wear at uncovered locations", () => {
  assert.throws(() => applyArmorWear(armor(), "head", 1), /does not cover head/);
  assert.throws(
    () => armorDurability(armor({ wearByLocation: { ...zeroWear(), head: 1 } })),
    /uncovered location head/,
  );
});

test("Armor destruction is tracked per location and for the complete Item", () => {
  const partial = setArmorWear(armor(), "torso", 4);
  assert.deepEqual(partial.destroyedLocations, ["torso"]);
  assert.equal(partial.destroyed, false);
  const complete = setArmorWear({ ...armor(), wearByLocation: partial.wearByLocation }, "leftArm", 12);
  assert.deepEqual(complete.destroyedLocations, ["torso", "leftArm"]);
  assert.equal(complete.destroyed, true);
  assert.equal(effectiveArmorValue(4, 12), 0);
});

test("equipped Armor aggregation combines effective AV and durability by location", () => {
  const result = aggregateEquippedArmor([
    armor({ wearByLocation: { ...zeroWear(), torso: 1 } }),
    armor({ armorValue: 2, coveredLocations: ["torso", "head"], wearByLocation: { ...zeroWear(), head: 2 } }),
    armor({ coveredLocations: ["rightArm", "rightArm"] }),
    armor({ armorValue: 50, coveredLocations: ["torso"], equipped: false }),
  ]);
  assert.equal(result.armorValueByLocation.torso, 5);
  assert.equal(result.armorValueByLocation.leftArm, 4);
  assert.equal(result.armorValueByLocation.head, 0);
  assert.equal(result.armorValueByLocation.rightArm, 4);
  assert.deepEqual(result.wearCapacityByLocation.torso, { current: 1, maximum: 6, remaining: 5 });
});

test("durability functions do not mutate their inputs", () => {
  const input = armor();
  const before = structuredClone(input);
  applyArmorWear(input, "torso", 2);
  aggregateEquippedArmor([input]);
  assert.deepEqual(input, before);
});

test("invalid Wear values are rejected", () => {
  assert.throws(() => effectiveWeaponDamage(3, -1), /non-negative integer/);
  assert.throws(() => applyWeaponWear({ baseDamage: 3, wear: 0 }, 1.5), /non-negative integer/);
  assert.throws(() => setArmorWear(armor(), "torso", -1), /non-negative integer/);
});

test("Weapon selection surfaces ambiguity unless an equipped Item ID is selected", () => {
  const weapons = [
    { itemId: "sword", equipped: true },
    { itemId: "axe", equipped: true },
    { itemId: "bow", equipped: false },
  ];
  assert.deepEqual(selectEquippedWeapon(weapons), { ambiguousItemIds: ["sword", "axe"] });
  assert.equal(selectEquippedWeapon(weapons, "axe").selected?.itemId, "axe");
  assert.throws(() => selectEquippedWeapon(weapons, "bow"), /not equipped/);
});
