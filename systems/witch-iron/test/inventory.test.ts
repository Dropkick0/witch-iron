import assert from "node:assert/strict";
import test from "node:test";
import { executeInventoryCommand } from "../src/inventory-commands.ts";
import { buildActorInventoryProjection, defaultInventoryState } from "../src/inventory-state.ts";
import { buildActorCombatProfile } from "../src/combat-profile.ts";
import { catalogPackSources } from "../src/catalog-items.ts";

function fixture(options: { gm?: boolean; owner?: boolean } = {}) {
  const items = new Map<string, any>();
  let nextId = 1;
  const actor: any = {
    documentName: "Actor", uuid: "Actor.inventory", id: "inventory", type: "descendant", name: "Quartermaster",
    isOwner: options.owner ?? true,
    system: {
      abilities: { muscle: { value: 40, bonus: 4 }, robustness: { value: 30, bonus: 3 }, finesse: { value: 40, bonus: 4 } },
      conditions: [], inventory: defaultInventoryState(), speed: 20,
    },
    items,
    testUserPermission: () => options.owner ?? true,
    async update(changes: Record<string, unknown>) { apply(actor, changes); },
    async createEmbeddedDocuments(_type: string, sources: any[]) {
      return sources.map((source) => {
        const id = source._id ?? `item-${nextId++}`;
        const item: any = { documentName: "Item", id, uuid: `Actor.inventory.Item.${id}`, name: source.name, type: source.type, parent: actor, isOwner: true, system: structuredClone(source.system),
          async update(changes: Record<string, unknown>) { apply(item, changes); } };
        items.set(id, item); return item;
      });
    },
    async deleteEmbeddedDocuments(_type: string, ids: string[]) { for (const id of ids) items.delete(id); },
  };
  const events: any[] = [];
  const env = { user: () => ({ id: options.gm ? "gm" : "owner", isGM: options.gm ?? false }), resolveActor: async () => actor,
    createId: (() => { let id = 0; return () => `event-${++id}`; })(), now: (() => { let time = 100; return () => ++time; })(), emit: (event: any) => events.push(event) };
  return { actor, items, env, events, execute: (command: any) => executeInventoryCommand(command, env) };
}

test("canonical add is revisioned, audited, idempotent, and owner permissioned", async () => {
  const f = fixture();
  const command = { type: "inventory.addCanonical", commandId: "add-1", actorUuid: f.actor.uuid, expectedRevision: 0, catalogId: "weapon.musket" } as const;
  let result = await f.execute(command);
  assert.equal(result.ok, true); assert.equal(f.items.size, 1); assert.equal(f.actor.system.inventory.revision, 1);
  const musket = [...f.items.values()][0]!;
  assert.equal(musket.system.mechanicalValueMode, "canonicalListed");
  assert.equal(musket.system.weaponUse.loadedShots, 1);
  assert.equal(f.actor.system.inventory.receipts[0].status, "completed");
  assert.equal(f.actor.system.inventory.events.length, 1);
  result = await f.execute(command);
  assert.equal(result.ok, true); assert.equal(f.items.size, 1); assert.equal(f.actor.system.inventory.revision, 1);
  await assert.rejects(() => f.execute({ ...command, catalogId: "weapon.dirk" }), /COMMAND_ID_REUSED/);
  const denied = fixture({ owner: false });
  await assert.rejects(() => denied.execute(command), /ownership/);
});

test("generated Compendium sources cover every canonical Trapping, Service, and quality", () => {
  const packs = catalogPackSources();
  assert.equal(packs.trappings.length, 152);
  assert.equal(packs.services.length, 14);
  assert.ok(packs.qualities.length >= 40);
  assert.equal(new Set([...packs.trappings, ...packs.services].map((source: any) => source.system.catalogId)).size, 166);
  assert.equal(Object.isFrozen(packs.trappings), true);
  const weapon = (id: string) => packs.trappings.find((source: any) => source.system.catalogId === id) as any;
  assert.equal(weapon("weapon.bomb").system.areaIncludesSelf, true);
  assert.equal(weapon("weapon.fire-flask").system.areaIncludesSelf, true);
  assert.equal(weapon("weapon.blunderbuss").system.areaIncludesSelf, false);
  const concoctions = packs.trappings.filter((source: any) => source.type === "concoction") as any[];
  assert.equal(concoctions.length, 15);
  assert.equal(concoctions.every((source) => source.system.alchemy.configurationStatus === "configured"), true);
  assert.equal(concoctions.every((source) => source.system.alchemy.deliveryIds.length > 0), true);
});

test("move, Instant Access, split, and merge conserve state through revisions", async () => {
  const f = fixture();
  await f.execute({ type: "inventory.addCanonical", commandId: "a", actorUuid: f.actor.uuid, expectedRevision: 0, catalogId: "ammunition.arrows-20", quantity: 40 });
  const item = [...f.items.values()][0]!;
  await f.execute({ type: "inventory.instantAccess", commandId: "ia", actorUuid: f.actor.uuid, expectedRevision: 1, itemId: item.id, enabled: true });
  assert.equal(item.system.instantAccess, true);
  assert.equal(f.actor.system.inventory.receipts.at(-1).result.declaredMinutes, 10);
  await f.execute({ type: "inventory.split", commandId: "split", actorUuid: f.actor.uuid, expectedRevision: 2, itemId: item.id, quantity: 20 });
  assert.deepEqual([...f.items.values()].map((value) => value.system.quantity).sort(), [20, 20]);
  const created = [...f.items.values()].find((value) => value.id !== item.id)!;
  await f.execute({ type: "inventory.merge", commandId: "merge", actorUuid: f.actor.uuid, expectedRevision: 3, sourceItemId: created.id, targetItemId: item.id });
  assert.equal(f.items.size, 1); assert.equal(item.system.quantity, 40);
  await f.execute({ type: "inventory.move", commandId: "store", actorUuid: f.actor.uuid, expectedRevision: 4, itemId: item.id, location: "stored" });
  assert.equal(item.system.instantAccess, false); assert.equal(item.system.equipped, false);
});

test("canonical ranged Weapons keep attack Check and listed Damage bonus stats independent", async () => {
  const f = fixture();
  f.actor.system.abilities.quickness = { value: 70, bonus: 7 };
  await f.execute({ type: "inventory.addCanonical", commandId: "shortbow", actorUuid: f.actor.uuid, expectedRevision: 0, catalogId: "weapon.shortbow" });
  const shortbow = [...f.items.values()][0]!;
  assert.equal(shortbow.system.checkStatId, "quickness");
  assert.equal(shortbow.system.damageBonusStatId, "muscle");
  shortbow.system.equipped = true;
  assert.equal(buildActorCombatProfile(f.actor, shortbow.id).baseDamage, 4);

  await f.execute({ type: "inventory.addCanonical", commandId: "warbow", actorUuid: f.actor.uuid, expectedRevision: 1, catalogId: "weapon.warbow" });
  const warbow = [...f.items.values()].find((item) => item.system.catalogId === "weapon.warbow")!;
  assert.equal(warbow.system.checkStatId, "quickness");
  assert.equal(warbow.system.damageBonusStatId, "quickness");
  shortbow.system.equipped = false;
  warbow.system.equipped = true;
  assert.equal(buildActorCombatProfile(f.actor, warbow.id).baseDamage, 7);
});

test("typed inventory consumption is revisioned and GM compensation restores the exact stack", async () => {
  const f = fixture({ gm: true });
  await f.execute({ type: "inventory.addCanonical", commandId: "add-lodestone", actorUuid: f.actor.uuid, expectedRevision: 0, catalogId: "trapping.lodestone-splinter", quantity: 2 });
  const item = [...f.items.values()][0]!;
  await f.execute({ type: "inventory.consume", commandId: "consume-lodestone", actorUuid: f.actor.uuid, expectedRevision: 1, itemId: item.id, quantity: 1, reason: "Casting provider" });
  assert.equal(item.system.quantity, 1); assert.equal(f.actor.system.inventory.revision, 2);
  const consumedReceipt = f.actor.system.inventory.receipts.find((entry: any) => entry.commandId === "consume-lodestone");
  assert.equal(consumedReceipt.status, "completed");
  assert.equal(consumedReceipt.result.itemUuid, item.uuid);
  assert.equal(consumedReceipt.result.quantity, 1);
  assert.equal(consumedReceipt.result.remaining, 1);
  await f.execute({ type: "inventory.consume.compensate", commandId: "restore-lodestone", actorUuid: f.actor.uuid, expectedRevision: 2, originalCommandId: "consume-lodestone", reason: "Casting prepare failed" });
  assert.equal(item.system.quantity, 2); assert.equal(f.actor.system.inventory.revision, 3);
  assert.equal(f.actor.system.inventory.receipts.find((entry: any) => entry.commandId === "consume-lodestone").status, "compensated");
});

test("consuming the final unit deletes the Item and compensation recreates the exact stack", async () => {
  const f = fixture({ gm: true });
  await f.execute({ type: "inventory.addCanonical", commandId: "add-final-dose", actorUuid: f.actor.uuid, expectedRevision: 0, catalogId: "trapping.lodestone-splinter", quantity: 1 });
  const item = [...f.items.values()][0]!;
  const original = structuredClone({ id: item.id, name: item.name, type: item.type, system: item.system });

  const consumed = await f.execute({ type: "inventory.consume", commandId: "consume-final-dose", actorUuid: f.actor.uuid, expectedRevision: 1, itemId: item.id, quantity: 1, reason: "Alchemy dose use" });
  assert.equal(consumed.data?.remaining, 0);
  assert.equal(consumed.data?.deleted, true);
  assert.equal(f.items.has(item.id), false);

  await f.execute({ type: "inventory.consume.compensate", commandId: "restore-final-dose", actorUuid: f.actor.uuid, expectedRevision: 2, originalCommandId: "consume-final-dose", reason: "Alchemy use recovery" });
  const restored = f.items.get(item.id)!;
  assert.equal(restored.name, original.name);
  assert.equal(restored.type, original.type);
  assert.deepEqual(restored.system, original.system);
  assert.equal(f.actor.system.inventory.receipts.find((entry: any) => entry.commandId === "consume-final-dose").status, "compensated");
});

test("ambiguous migrated Items require a GM to resolve configuration", async () => {
  const f = fixture();
  const [legacy] = await f.actor.createEmbeddedDocuments("Item", [{
    name: "Unmapped Blade", type: "weapon", system: {
      schemaVersion: 5, catalogId: "", catalogVersion: "", configurationStatus: "needsConfiguration",
      mechanicalValueMode: "needsConfiguration", quantity: 1, purchaseUnit: "item", purchaseQuantity: 1,
      listedCostSilver: 0, encumbrancePerPurchaseUnit: 1, inventoryLocation: "carried", equipped: false,
      instantAccess: false, provenance: "legacy", revision: 0, commandReceipts: [], baseDamage: 4,
    },
  }]);
  await assert.rejects(() => f.execute({ type: "inventory.configure", commandId: "owner-config", actorUuid: f.actor.uuid,
    expectedRevision: 0, itemId: legacy.id, data: { baseDamage: 5 } }), /Only a GM/);
  const gm = fixture({ gm: true });
  const [gmLegacy] = await gm.actor.createEmbeddedDocuments("Item", [{ name: legacy.name, type: legacy.type, system: structuredClone(legacy.system) }]);
  await gm.execute({ type: "inventory.configure", commandId: "gm-config", actorUuid: gm.actor.uuid,
    expectedRevision: 0, itemId: gmLegacy.id, data: { baseDamage: 5 }, gmOverride: true });
  assert.equal(gmLegacy.system.configurationStatus, "configured");
});

test("only a GM can explicitly bind an ambiguous Item to an exact canonical Alchemy ingredient ID", async () => {
  const player = fixture();
  const [legacy] = await player.actor.createEmbeddedDocuments("Item", [{ name: "Wolf Claw", type: "trapping", system: {
    schemaVersion: 5, catalogId: "", catalogVersion: "", configurationStatus: "needsConfiguration", mechanicalValueMode: "needsConfiguration",
    quantity: 2, purchaseUnit: "item", purchaseQuantity: 1, listedCostSilver: 0, encumbrancePerPurchaseUnit: 0,
    inventoryLocation: "carried", equipped: false, instantAccess: false, provenance: "legacy", revision: 0, commandReceipts: [],
  } }]);
  await assert.rejects(() => player.execute({ type: "inventory.configure", commandId: "player-map", actorUuid: player.actor.uuid,
    expectedRevision: 0, itemId: legacy.id, data: { catalogId: "alchemy.ingredient.bygorr.wolf-claw" } }), /Only a GM/);

  const gm = fixture({ gm: true });
  const [gmLegacy] = await gm.actor.createEmbeddedDocuments("Item", [{ name: legacy.name, type: legacy.type, system: structuredClone(legacy.system) }]);
  await assert.rejects(() => gm.execute({ type: "inventory.configure", commandId: "bad-map", actorUuid: gm.actor.uuid,
    expectedRevision: 0, itemId: gmLegacy.id, data: { catalogId: "alchemy.ingredient.fake.wolf-claw" }, gmOverride: true }), /Unknown canonical Item identity/);
  await gm.execute({ type: "inventory.configure", commandId: "gm-map", actorUuid: gm.actor.uuid,
    expectedRevision: 0, itemId: gmLegacy.id, data: { catalogId: "alchemy.ingredient.bygorr.wolf-claw" }, gmOverride: true });
  assert.equal(gmLegacy.system.catalogId, "alchemy.ingredient.bygorr.wolf-claw");
  assert.equal(gmLegacy.system.configurationStatus, "configured");
});

test("reload rollback restores consumed ammunition if the Weapon update fails", async () => {
  const f = fixture();
  await f.execute({ type: "inventory.addCanonical", commandId: "weapon", actorUuid: f.actor.uuid, expectedRevision: 0, catalogId: "weapon.musket" });
  await f.execute({ type: "inventory.addCanonical", commandId: "ammo", actorUuid: f.actor.uuid, expectedRevision: 1, catalogId: "ammunition.shot-powder-20", quantity: 1 });
  const weapon = [...f.items.values()].find((item) => item.type === "weapon")!;
  weapon.system.weaponUse.loadedShots = 0;
  await f.execute({ type: "inventory.reload.begin", commandId: "begin", actorUuid: f.actor.uuid, expectedRevision: 2, itemId: weapon.id });
  const originalUpdate = weapon.update;
  weapon.update = async () => { throw new Error("simulated weapon persistence failure"); };
  await assert.rejects(() => f.execute({ type: "inventory.reload.advance", commandId: "advance", actorUuid: f.actor.uuid, expectedRevision: 3, itemId: weapon.id, attacks: 3 }), /simulated/);
  weapon.update = originalUpdate;
  const restored = [...f.items.values()].find((item) => item.type === "ammunition");
  assert.equal(restored?.system.quantity, 1);
  assert.equal(f.actor.system.inventory.revision, 3);
  assert.equal(f.actor.system.inventory.receipts.at(-1).status, "compensated");
});

test("reload completion atomically consumes matching carried ammunition and retries once", async () => {
  const f = fixture();
  await f.execute({ type: "inventory.addCanonical", commandId: "weapon", actorUuid: f.actor.uuid, expectedRevision: 0, catalogId: "weapon.musket" });
  await f.execute({ type: "inventory.addCanonical", commandId: "ammo", actorUuid: f.actor.uuid, expectedRevision: 1, catalogId: "ammunition.shot-powder-20", quantity: 20 });
  const weapon = [...f.items.values()].find((item) => item.type === "weapon")!;
  const ammo = [...f.items.values()].find((item) => item.type === "ammunition")!;
  weapon.system.weaponUse.loadedShots = 0;
  const begin = { type: "inventory.reload.begin", commandId: "reload-begin", actorUuid: f.actor.uuid, expectedRevision: 2, itemId: weapon.id } as const;
  await f.execute(begin);
  const advance = { type: "inventory.reload.advance", commandId: "reload-advance", actorUuid: f.actor.uuid, expectedRevision: 3, itemId: weapon.id, attacks: 3 } as const;
  await f.execute(advance);
  assert.equal(weapon.system.weaponUse.loadedShots, 1); assert.equal(ammo.system.quantity, 19);
  await f.execute(advance);
  assert.equal(ammo.system.quantity, 19);
});

test("projection excludes stored Items, includes silver and Conditions, and applies over-capacity consequences", async () => {
  const f = fixture();
  f.actor.system.inventory.silver = 201;
  f.actor.system.inventory.legacyManualEncumbrance = 19;
  f.actor.system.conditions = [{ id: "pain", rating: 2 }];
  const projection = buildActorInventoryProjection(f.actor, { id: "owner", isGM: false });
  assert.equal(projection.wallet.encumbrance, 2);
  assert.equal(projection.capacity, 21);
  assert.equal(projection.totalEncumbrance, 23);
  assert.equal(projection.overCapacity, true);
  assert.equal(projection.effectiveSpeed, 5);
  assert.equal(projection.checkPenalty, -40);
  assert.equal(Object.isFrozen(projection.groups), true);
});

test("only a GM can correct silver and stale revisions mutate nothing", async () => {
  const f = fixture();
  await assert.rejects(() => f.execute({ type: "inventory.silver.correct", commandId: "silver", actorUuid: f.actor.uuid, expectedRevision: 0, silver: 100, reason: "setup" }), /Only a GM/);
  assert.equal(f.actor.system.inventory.silver, 0);
  const gm = fixture({ gm: true });
  await gm.execute({ type: "inventory.silver.correct", commandId: "silver", actorUuid: gm.actor.uuid, expectedRevision: 0, silver: 100, reason: "setup" });
  assert.equal(gm.actor.system.inventory.silver, 100);
  await assert.rejects(() => gm.execute({ type: "inventory.reconcile", commandId: "stale", actorUuid: gm.actor.uuid, expectedRevision: 0, reason: "review" }), /REVISION_CONFLICT/);
  assert.equal(gm.actor.system.inventory.revision, 1);
});

function apply(document: any, changes: Record<string, unknown>): void {
  for (const [path, value] of Object.entries(changes)) {
    const parts = path.split(".");
    let target = document;
    for (const part of parts.slice(0, -1)) target = target[part] ??= {};
    target[parts.at(-1)!] = structuredClone(value);
  }
}
