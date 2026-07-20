import assert from "node:assert/strict";
import test from "node:test";
import type { WitchIronEvent } from "@witch-iron/contracts";
import { createCommandExecutor, type CommandEnvironment } from "../src/commands.ts";

function harness(owner = true) {
  const events: WitchIronEvent[] = [];
  const chats: unknown[] = [];
  const updates: Record<string, unknown>[] = [];
  const itemUpdates: Record<string, unknown>[] = [];
  const createdItems: Record<string, unknown>[] = [];
  const items = new Map<string, any>();
  const actor: any = {
    documentName: "Actor" as const,
    uuid: "Actor.test",
    name: "Test Descendant",
    isOwner: owner,
    system: { abilities: { muscle: { value: 56, bonus: 5 } }, conditions: [] },
    items,
    async update(changes: Record<string, unknown>) {
      updates.push(changes);
      if (Array.isArray(changes["system.conditions"])) {
        actor.system.conditions = changes["system.conditions"];
      }
    },
    async createEmbeddedDocuments(_type: "Item", data: Record<string, unknown>[]) {
      createdItems.push(...data);
      return data.map((entry, index) => ({ id: `created-${index}`, uuid: `Actor.test.Item.created-${index}`, ...entry }));
    },
  };
  const weapon: any = {
    documentName: "Item",
    id: "weapon-1",
    uuid: "Actor.test.Item.weapon-1",
    name: "Test Sword",
    type: "weapon",
    parent: actor,
    system: { baseDamage: 6, wear: 1, equipped: false },
    async update(changes: Record<string, unknown>) {
      itemUpdates.push(changes);
      for (const [key, value] of Object.entries(changes)) {
        if (key === "system.wear") weapon.system.wear = value;
        if (key === "system.equipped") weapon.system.equipped = value;
      }
    },
  };
  const armor: any = {
    documentName: "Item",
    id: "armor-1",
    uuid: "Actor.test.Item.armor-1",
    name: "Test Coat",
    type: "armor",
    parent: actor,
    system: {
      armorValue: 4,
      coveredLocations: ["torso"],
      wearByLocation: { head: 0, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 },
      equipped: true,
    },
    async update(changes: Record<string, unknown>) { itemUpdates.push(changes); },
  };
  const wrongType: any = {
    documentName: "Item",
    id: "injury-1",
    uuid: "Actor.test.Item.injury-1",
    name: "Old Wound",
    type: "injury",
    parent: actor,
    system: {},
    async update(changes: Record<string, unknown>) { itemUpdates.push(changes); },
  };
  items.set(weapon.id, weapon);
  items.set(armor.id, armor);
  items.set(wrongType.id, wrongType);
  const environment: CommandEnvironment = {
    async resolveActor(uuid) { return uuid === actor.uuid ? actor : null; },
    async postCheck(...args) { chats.push(args); },
    async postQuarrel(...args) { chats.push(args); },
    emit(value) { events.push(value); },
    createId() { return "event-1"; },
    now() { return 123; },
  };
  return {
    actor,
    armor,
    chats,
    createdItems,
    events,
    execute: createCommandExecutor(environment),
    itemUpdates,
    updates,
    weapon,
  };
}

test("check commands return structured results, chat, and immutable events", async () => {
  const { chats, events, execute } = harness();
  const result = await execute({
    type: "check.roll",
    actorUuid: "Actor.test",
    statId: "muscle",
    label: "Muscle",
    request: { target: 99, roll: 42 },
  });
  assert.equal(result.ok, true);
  assert.equal((result.data as { target: number }).target, 56);
  assert.equal(chats.length, 1);
  assert.equal(events[0]?.type, "check.resolved");
  assert.equal(events[0]?.id, "event-1");
  assert.equal(Object.isFrozen(events[0]), true);
  assert.equal(Object.isFrozen(events[0]?.payload), true);
});

test("actor checks reject missing stat IDs", async () => {
  const { execute } = harness();
  const result = await execute({
    type: "check.roll",
    actorUuid: "Actor.test",
    label: "Suspicious Check",
    request: { target: 99, roll: 42 },
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /stat ID/);
});

test("NPC checks derive their target from Score", async () => {
  const fixture = harness();
  Object.assign(fixture.actor.system, { stats: { score: 43 } });
  const result = await fixture.execute({
    type: "check.roll",
    actorUuid: "Actor.test",
    statId: "score",
    label: "Score",
    request: { target: 99, roll: 31 },
    createChatMessage: false,
  });
  assert.equal(result.ok, true);
  assert.equal((result.data as { target: number }).target, 43);
});

test("condition commands mutate through an owned Actor update", async () => {
  const { execute, updates } = harness();
  const result = await execute({
    type: "condition.apply",
    actorUuid: "Actor.test",
    condition: { id: "bleed", rating: 2 },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(updates, [{ "system.conditions": [{ id: "bleed", rating: 2 }] }]);
});

test("condition commands fail safely without ownership", async () => {
  const { events, execute, updates } = harness(false);
  const result = await execute({
    type: "condition.apply",
    actorUuid: "Actor.test",
    condition: { id: "pain", rating: 1 },
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /do not own/);
  assert.equal(updates.length, 0);
  assert.equal(events.length, 0);
});

test("equipment commands enforce ownership and never partially update", async () => {
  const fixture = harness(false);
  const result = await fixture.execute({
    type: "equipment.applyWear",
    actorUuid: fixture.actor.uuid,
    itemId: fixture.weapon.id,
    amount: 2,
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /do not own/);
  assert.equal(fixture.itemUpdates.length, 0);
  assert.equal(fixture.events.length, 0);
});

test("Weapon and Armor Wear commands use deterministic durability rules", async () => {
  const fixture = harness();
  const weapon = await fixture.execute({
    type: "equipment.applyWear",
    actorUuid: fixture.actor.uuid,
    itemId: fixture.weapon.id,
    amount: 2,
  });
  assert.equal(weapon.ok, true);
  assert.equal((weapon.data as any).effectiveDamage, 3);
  assert.deepEqual(fixture.itemUpdates[0], { "system.wear": 3 });

  const armor = await fixture.execute({
    type: "equipment.applyWear",
    actorUuid: fixture.actor.uuid,
    itemId: fixture.armor.id,
    location: "torso",
    amount: 3,
  });
  assert.equal(armor.ok, true);
  assert.equal((armor.data as any).effectiveArmorByLocation.torso, 1);
  assert.deepEqual(fixture.itemUpdates[1], { "system.wearByLocation.torso": 3 });
  assert.equal(Object.isFrozen((armor.events[0]?.payload as any).effectiveArmorByLocation), true);
});

test("equipment commands reject uncovered locations, wrong types, and missing IDs", async () => {
  const fixture = harness();
  const uncovered = await fixture.execute({
    type: "equipment.applyWear",
    actorUuid: fixture.actor.uuid,
    itemId: fixture.armor.id,
    location: "head",
    amount: 1,
  });
  const wrongType = await fixture.execute({
    type: "equipment.setEquipped",
    actorUuid: fixture.actor.uuid,
    itemId: "injury-1",
    equipped: true,
  });
  const missingItem = await fixture.execute({
    type: "equipment.setWear",
    actorUuid: fixture.actor.uuid,
    itemId: "missing",
    wear: 1,
  });
  const missingActor = await fixture.execute({
    type: "equipment.setWear",
    actorUuid: "Actor.missing",
    itemId: fixture.weapon.id,
    wear: 1,
  });
  const invalidEquipped = await fixture.execute({
    type: "equipment.setEquipped",
    actorUuid: fixture.actor.uuid,
    itemId: fixture.weapon.id,
    equipped: "yes",
  } as any);
  assert.match(uncovered.error ?? "", /does not cover head/);
  assert.match(wrongType.error ?? "", /must be weapon or armor/);
  assert.match(missingItem.error ?? "", /not found/);
  assert.match(missingActor.error ?? "", /Actor not found/);
  assert.match(invalidEquipped.error ?? "", /boolean/);
  assert.equal(fixture.itemUpdates.length, 0);
});

test("injury.create validates, persists, and emits an immutable event", async () => {
  const fixture = harness();
  const result = await fixture.execute({
    type: "injury.create",
    actorUuid: fixture.actor.uuid,
    name: "Crushed Ribs",
    injury: {
      generalLocation: "torso",
      specificLocationId: "ribs",
      specificLocationLabel: "Ribs",
      damage: 5,
      severity: "major",
      description: "Blunt trauma",
      effect: "Painful breathing",
      appliedConditions: [{ id: "pain", rating: 2 }],
      treatmentType: "chirurgy",
      treatmentDifficulty: 20,
      stabilized: false,
      treated: false,
    },
  });
  assert.equal(result.ok, true);
  assert.equal((fixture.createdItems[0]?.system as any).schemaVersion, 1);
  assert.equal((fixture.createdItems[0]?.system as any).specificLocationId, "ribs");
  assert.equal(Object.isFrozen(result.events[0]), true);
  assert.equal(Object.isFrozen((result.events[0]?.payload as any).injury.appliedConditions), true);
});
