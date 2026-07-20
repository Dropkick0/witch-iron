import assert from "node:assert/strict";
import test from "node:test";
import type { HitLocation } from "@witch-iron/contracts";
import { buildActorCombatProfile } from "../src/combat-profile.ts";

const zeroWear = (): Record<HitLocation, number> => ({
  head: 0,
  torso: 0,
  leftArm: 0,
  rightArm: 0,
  leftLeg: 0,
  rightLeg: 0,
});

function item(id: string, type: string, system: Record<string, unknown>): any {
  return { documentName: "Item", id, uuid: `Actor.profile.Item.${id}`, name: id, type, system };
}

function actor(items: any[]): any {
  return {
    documentName: "Actor",
    uuid: "Actor.profile",
    name: "Profile Actor",
    type: "npc",
    items,
    system: {
      stats: { damage: 4, weaponDamage: 2, soak: 3, armorValue: 1 },
      conditions: [{ id: "trauma", rating: 2, location: "leftArm" }, { id: "pain", rating: 1 }],
    },
  };
}

test("combat profiles expose equipment, Soak, Injuries, Trauma, and ambiguity without mutation", () => {
  const items = [
    item("sword", "weapon", {
      schemaVersion: 1, baseDamage: 7, wear: 2, equipped: true, range: 0, traitIds: ["balanced"], encumbrance: 1, description: "",
    }),
    item("axe", "weapon", {
      schemaVersion: 1, baseDamage: 9, wear: 0, equipped: true, range: 0, traitIds: [], encumbrance: 2, description: "",
    }),
    item("coat", "armor", {
      schemaVersion: 1, armorValue: 4, coveredLocations: ["torso", "leftArm"], wearByLocation: { ...zeroWear(), leftArm: 1 }, equipped: true, traitIds: [], encumbrance: 2, description: "",
    }),
    item("helm", "armor", {
      schemaVersion: 1, armorValue: 2, coveredLocations: ["head"], wearByLocation: zeroWear(), equipped: true, traitIds: [], encumbrance: 1, description: "",
    }),
    item("ribs", "injury", {
      schemaVersion: 1, generalLocation: "torso", specificLocationId: "ribs", specificLocationLabel: "Ribs", damage: 5, severity: "major", description: "", effect: "Pain", appliedConditions: [{ id: "pain", rating: 2 }], treatmentType: "chirurgy", treatmentDifficulty: 20, stabilized: false, treated: false,
    }),
  ];
  const before = structuredClone(items);
  const profile = buildActorCombatProfile(actor(items));
  assert.deepEqual(profile.ambiguousWeaponItemIds, ["sword", "axe"]);
  assert.equal(profile.selectedWeapon, undefined);
  assert.equal(profile.weapons[0]?.effectiveDamage, 5);
  assert.equal(profile.baseDamage, 4);
  assert.equal(profile.legacyWeaponDamageFallback, 2);
  assert.equal(profile.armorValueByLocation.torso, 5);
  assert.equal(profile.armorValueByLocation.head, 3);
  assert.equal(profile.finalSoakByLocation.leftArm, 7);
  assert.equal(profile.injuries[0]?.specificLocationId, "ribs");
  assert.deepEqual(profile.trauma, [{ id: "trauma", rating: 2, location: "leftArm" }]);
  assert.equal(Object.isFrozen(profile), true);
  assert.equal(Object.isFrozen(profile.armorValueByLocation), true);
  assert.deepEqual(items, before);
});

test("Descendant profiles derive base Damage and Soak from Muscle and Robustness Bonuses", () => {
  const value: any = actor([]);
  value.type = "descendant";
  value.system = { abilities: { muscle: { value: 67, bonus: 6 }, robustness: { value: 54, bonus: 5 } }, conditions: [] };
  const profile = buildActorCombatProfile(value);
  assert.equal(profile.baseDamage, 6);
  assert.equal(profile.baseSoakByLocation.head, 5);
  assert.equal(profile.finalSoakByLocation.torso, 5);
  assert.equal(profile.legacyWeaponDamageFallback, 0);
});

test("combat profiles select only an explicitly equipped Weapon ID", () => {
  const fixture = actor([
    item("sword", "weapon", {
      schemaVersion: 1, baseDamage: 7, wear: 2, equipped: true, range: 0, traitIds: [], encumbrance: 1, description: "",
    }),
    item("bow", "weapon", {
      schemaVersion: 1, baseDamage: 5, wear: 0, equipped: false, range: 30, traitIds: [], encumbrance: 1, description: "",
    }),
  ]);
  assert.equal(buildActorCombatProfile(fixture, "sword").selectedWeapon?.itemId, "sword");
  assert.throws(() => buildActorCombatProfile(fixture, "bow"), /not equipped/);
});
