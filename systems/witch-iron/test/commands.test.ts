import assert from "node:assert/strict";
import test from "node:test";
import type { WitchIronEvent } from "@witch-iron/contracts";
import { createCommandExecutor, equipmentSourceRevision, type CommandEnvironment } from "../src/commands.ts";

function harness(owner = true, gm = true) {
  const events: WitchIronEvent[] = [];
  const chats: unknown[] = [];
  const updates: Record<string, unknown>[] = [];
  const itemUpdates: Record<string, unknown>[] = [];
  const createdItems: Record<string, unknown>[] = [];
  const createOptions: Record<string, unknown>[] = [];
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
      if (changes["system.effects"]) actor.system.effects = changes["system.effects"];
    },
    async createEmbeddedDocuments(_type: "Item", data: Record<string, unknown>[], options: Record<string, unknown> = {}) {
      createdItems.push(...data);
      createOptions.push(options);
      return data.map((entry, index) => {
        const id = String(entry._id ?? `created-${index}`);
        const document: any = { documentName: "Item", id, uuid: `Actor.test.Item.${id}`, parent: actor, ...entry };
        items.set(id, document);
        return document;
      });
    },
    async deleteEmbeddedDocuments(_type: "Item", ids: string[]) { for (const id of ids) items.delete(id); },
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
    createDocumentId() { return "document-id-0001"; },
    now() { return 123; },
    user() { return { id: gm ? "gm" : "player", isGM: gm }; },
    random() { return 0.6; },
  };
  return {
    actor,
    armor,
    chats,
    createdItems,
    createOptions,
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
    commandId: "condition-apply",
    expectedEffectRevision: 0,
    actorUuid: "Actor.test",
    condition: { id: "bleed", rating: 2 },
  });
  assert.equal(result.ok, true);
  assert.equal((updates[0]?.["system.conditions"] as any[])[0]?.id, "bleed");
  assert.equal((updates[0]?.["system.effects"] as any).revision, 1);
});

test("condition commands fail safely without ownership", async () => {
  const { events, execute, updates } = harness(false);
  const result = await execute({
    type: "condition.apply",
    commandId: "condition-denied",
    expectedEffectRevision: 0,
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
    commandId: "wear-denied",
    actorUuid: fixture.actor.uuid,
    itemUuid: fixture.weapon.uuid,
    expectedItemSourceRevision: equipmentSourceRevision(fixture.weapon),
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
    commandId: "wear-weapon",
    actorUuid: fixture.actor.uuid,
    itemUuid: fixture.weapon.uuid,
    expectedItemSourceRevision: equipmentSourceRevision(fixture.weapon),
    amount: 2,
  });
  assert.equal(weapon.ok, true);
  assert.equal((weapon.data as any).effectiveDamage, 3);
  assert.equal(fixture.itemUpdates[0]?.["system.wear"], 3);
  assert.equal(Array.isArray(fixture.itemUpdates[0]?.["system.commandReceipts"]), true);

  const armor = await fixture.execute({
    type: "equipment.applyWear",
    commandId: "wear-armor",
    actorUuid: fixture.actor.uuid,
    itemUuid: fixture.armor.uuid,
    expectedItemSourceRevision: equipmentSourceRevision(fixture.armor),
    location: "torso",
    amount: 3,
  });
  assert.equal(armor.ok, true);
  assert.equal((armor.data as any).effectiveArmorByLocation.torso, 1);
  assert.equal(fixture.itemUpdates[1]?.["system.wearByLocation.torso"], 3);
  assert.equal(Array.isArray(fixture.itemUpdates[1]?.["system.commandReceipts"]), true);
  assert.equal(Object.isFrozen((armor.events[0]?.payload as any).effectiveArmorByLocation), true);
});

test("equipment commands reject uncovered locations, wrong types, and missing IDs", async () => {
  const fixture = harness();
  const uncovered = await fixture.execute({
    type: "equipment.applyWear",
    commandId: "wear-uncovered",
    actorUuid: fixture.actor.uuid,
    itemUuid: fixture.armor.uuid,
    expectedItemSourceRevision: equipmentSourceRevision(fixture.armor),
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
    commandId: "wear-missing-item",
    actorUuid: fixture.actor.uuid,
    itemUuid: "missing",
    expectedItemSourceRevision: "missing",
    resultingWear: 1,
    reason: "test",
  });
  const missingActor = await fixture.execute({
    type: "equipment.setWear",
    commandId: "wear-missing-actor",
    actorUuid: "Actor.missing",
    itemUuid: fixture.weapon.uuid,
    expectedItemSourceRevision: equipmentSourceRevision(fixture.weapon),
    resultingWear: 1,
    reason: "test",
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
  assert.equal((fixture.createdItems[0]?.system as any).schemaVersion, 2);
  assert.equal((fixture.createdItems[0]?.system as any).specificLocationId, "ribs");
  assert.equal(Object.isFrozen(result.events[0]), true);
  assert.equal(Object.isFrozen((result.events[0]?.payload as any).injury.appliedConditions), true);
});

test("canonical Injury creation records authoritative quantity rolls and retries without duplication", async () => {
  const fixture = harness();
  const command = { type: "injury.create" as const, actorUuid: fixture.actor.uuid, name: "Ignored", commandId: "canonical-teeth", expectedEffectRevision: 0, canonicalEntryId: "head.jaw.2", damage: 2 };
  const first = await fixture.execute(command);
  assert.equal(first.ok, true);
  assert.equal(fixture.createdItems.length, 1);
  assert.equal(fixture.createdItems[0]?._id, "document-id-0001");
  assert.deepEqual(fixture.createOptions[0], { keepId: true });
  assert.deepEqual(fixture.actor.system.effects.receipts[0].rolls, [7]);
  assert.equal(fixture.actor.system.conditions[0].rating, 2);
  const quantity = (fixture.createdItems[0]?.system as any).resolvedEffects.find((value: any) => value.definition.type === "quantityLoss");
  assert.equal(quantity.resolvedQuantity, 7);
  const retry = await fixture.execute(command);
  assert.equal(retry.ok, true);
  assert.equal(retry.events.length, 0);
  assert.equal(fixture.createdItems.length, 1);
});

test("GM anatomy correction is reasoned, revision checked, audited, and excluded from player authority", async () => {
  const fixture = harness();
  const effect: any = { effectIndex: 0, definition: { type: "anatomy", selector: { type: "matching", partId: "eye", side: "left" }, function: "lost", permanence: "permanent" }, targetInstanceIds: ["humanoid-007"], resolution: "resolved" };
  const forged = await fixture.execute({ type: "anatomy.correct", commandId: "forged", actorUuid: fixture.actor.uuid, expectedEffectRevision: 0, reason: "Imported campaign ruling", effect: { ...effect, targetInstanceIds: ["humanoid-008"] } });
  assert.match(forged.error ?? "", /authoritative selector/);
  const corrected = await fixture.execute({ type: "anatomy.correct", commandId: "correction", actorUuid: fixture.actor.uuid, expectedEffectRevision: 0, reason: "Imported campaign ruling", effect });
  assert.equal(corrected.ok, true);
  assert.equal(fixture.actor.system.effects.anatomy.parts["humanoid-007"].function, "lost");
  assert.equal(fixture.events.at(-1)?.type, "anatomy.corrected");
  const stale = await fixture.execute({ type: "anatomy.reconcile", commandId: "stale", actorUuid: fixture.actor.uuid, expectedEffectRevision: 0, reason: "test" });
  assert.match(stale.error ?? "", /Stale Actor effect revision/);
  const player = harness(true, false);
  const denied = await player.execute({ type: "anatomy.correct", commandId: "denied", actorUuid: player.actor.uuid, expectedEffectRevision: 0, reason: "no", effect });
  assert.match(denied.error ?? "", /Only a GM/);
});

test("Injury removal can preserve permanent contributions without restoring the part", async () => {
  const fixture = harness();
  const created = await fixture.execute({ type: "injury.create", actorUuid: fixture.actor.uuid, name: "Destroyed", commandId: "destroy-eye", expectedEffectRevision: 0, canonicalEntryId: "head.eye.left.9", damage: 9 });
  const itemId = (created.data as any).itemId;
  assert.equal(fixture.actor.system.effects.anatomy.parts["humanoid-007"].integrity, "missing");
  const removed = await fixture.execute({ type: "injury.remove", commandId: "remove-eye", actorUuid: fixture.actor.uuid, injuryItemId: itemId, expectedEffectRevision: 1, reason: "Treatment completed", disposition: "preservePermanentEffects" });
  assert.equal(removed.ok, true);
  assert.equal(fixture.actor.system.effects.anatomy.parts["humanoid-007"].integrity, "missing");
  assert.equal(fixture.actor.system.effects.manualContributions.some((value: any) => value.lifecycle === "preservedPermanent"), true);
});
