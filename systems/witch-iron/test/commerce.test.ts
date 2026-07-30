import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CANONICAL_TRAPPINGS_CATALOG } from "@witch-iron/rules";
import { executeCommerceCommand } from "../src/commerce-commands.ts";
import { defaultCommerceState, ownedCommerceActorUuids } from "../src/commerce-state.ts";
import { defaultInventoryState } from "../src/inventory-state.ts";
import { catalogItemSource } from "../src/catalog-items.ts";

test("the Shop launcher is available to players and safely resolves one controlled or assigned owned Actor", async () => {
  const source = await readFile(new URL("../src/commerce-app.ts", import.meta.url), "utf8");
  const launcher = source.slice(source.indexOf("export function registerCommerceUi"), source.indexOf("function presentation"));
  assert.doesNotMatch(launcher, /if \(!game\.user\.isGM\) return/);
  assert.match(launcher, /controlled\.length > 1/);
  assert.match(launcher, /controlledActor\.testUserPermission\?\.\(game\.user, "OWNER"\)/);
  assert.match(launcher, /game\.user\.character/);
  assert.match(launcher, /actor\.testUserPermission\?\.\(game\.user, "OWNER"\)/);
  assert.match(source, /async function chooseCommerceActor/);
  assert.match(launcher, /game\.user\.isGM \? await chooseCommerceActor\(\)/);
});

test("the Shop presents hired services by canonical display name without replacing their stored ID", async () => {
  const source = await readFile(new URL("../src/commerce-app.ts", import.meta.url), "utf8");
  const template = await readFile(new URL("../templates/commerce/shop.hbs", import.meta.url), "utf8");
  assert.match(source, /serviceName: api\(\)\.commerce\.catalog\(\)\.find\(\(entry\) => entry\.id === record\.serviceCatalogId\)\?\.name/);
  assert.match(template, /\{\{serviceName\}\}/);
  assert.doesNotMatch(template, /<strong>\{\{serviceCatalogId\}\}<\/strong>/);
});

test("the Shop presents validation failures as player-facing guidance instead of contract codes", async () => {
  const source = await readFile(new URL("../src/commerce-app.ts", import.meta.url), "utf8");
  assert.match(source, /EMPTY_SHOP_CART: "Choose at least one Trapping before completing the transaction\."/);
  assert.match(source, /errors: this\.preview\.errors\.map\(shopIssueLabel\)/);
  assert.match(source, /preview\.errors\.map\(shopIssueLabel\)\.join/);
});

test("commerce ownership includes owned synthetic Token Actors for trade visibility and legal actions", () => {
  const user = { id: "player", isGM: false } as FoundryUser;
  const worldActor = { uuid: "Actor.world", testUserPermission: () => true } as unknown as FoundryActorDocument;
  const syntheticActor = { uuid: "Scene.scene.Token.token.Actor.synthetic", testUserPermission: () => true } as unknown as FoundryActorDocument;
  const foreignActor = { uuid: "Actor.foreign", testUserPermission: () => false } as unknown as FoundryActorDocument;
  assert.deepEqual(
    ownedCommerceActorUuids(user, [worldActor, foreignActor], [{ actor: syntheticActor }, { actor: worldActor }]),
    [worldActor.uuid, syntheticActor.uuid],
  );
});

test("Actor Trade includes current-scene synthetic Actors and presents participant names", async () => {
  const source = await readFile(new URL("../src/commerce-app.ts", import.meta.url), "utf8");
  const template = await readFile(new URL("../templates/commerce/shop.hbs", import.meta.url), "utf8");
  assert.match(source, /canvas\?\.tokens\?\.placeables/);
  assert.match(source, /actorsByUuid\.set\(actor\.uuid, actor\)/);
  assert.match(source, /const otherActor = actorsByUuid\.get\(otherUuid\)/);
  assert.match(source, /participantsLabel: transaction\.participants\.map/);
  assert.match(template, /\{\{participantsLabel\}\}/);
  assert.doesNotMatch(template, /<strong>\{\{transactionId\}\}<\/strong>/);
});

function actor(uuid: string, silver: number, owners: string[] = ["owner"]) {
  const items = new Map<string, any>();
  let nextId = 1;
  const value: any = {
    documentName: "Actor", uuid, id: uuid.split(".").at(-1), type: "descendant", name: uuid,
    system: {
      abilities: { muscle: { value: 40, bonus: 4 }, robustness: { value: 40, bonus: 4 }, finesse: { value: 40, bonus: 4 } },
      conditions: [], inventory: { ...defaultInventoryState(), silver }, speed: 20,
    },
    items,
    testUserPermission(user: string | { id: string }) { return owners.includes(typeof user === "string" ? user : user.id); },
    async update(changes: Record<string, unknown>) { apply(value, changes); },
    async createEmbeddedDocuments(_type: string, sources: any[]) {
      return sources.map((source) => {
        const id = source._id ?? `${value.id}-item-${nextId++}`;
        const item: any = {
          documentName: "Item", id, uuid: `${uuid}.Item.${id}`, name: source.name, type: source.type,
          parent: value, system: structuredClone(source.system),
          async update(changes: Record<string, unknown>) { apply(item, changes); },
        };
        items.set(id, item);
        return item;
      });
    },
    async deleteEmbeddedDocuments(_type: string, ids: string[]) { for (const id of ids) items.delete(id); },
  };
  return value;
}

function fixture(options: { gm?: boolean; userId?: string } = {}) {
  const left = actor("Actor.left", 1000, ["left-owner", "owner"]);
  const right = actor("Actor.right", 500, ["right-owner", "owner"]);
  const actors = new Map([[left.uuid, left], [right.uuid, right]]);
  let state: any = defaultCommerceState();
  let user = { id: options.userId ?? "owner", isGM: options.gm ?? false };
  let id = 0;
  let writeCount = 0;
  let failWriteAt = -1;
  const events: any[] = [];
  const env: any = {
    user: () => user,
    resolveActor: async (uuid: string) => actors.get(uuid) ?? null,
    resolveCheckReceipt: async (uuid: string) => uuid === "check-receipt-1"
      ? { hits: -1, outcome: "failure", snapshot: { roll: 83, hits: -1, outcome: "failure" } }
      : uuid === "check-receipt-pass"
        ? { hits: 4, outcome: "success", snapshot: { roll: 41, hits: 4, outcome: "success" } }
        : null,
    read: () => state,
    write: async (next: any) => {
      writeCount += 1;
      if (writeCount === failWriteAt) throw new Error("simulated Commerce ledger persistence failure");
      state = structuredClone(next);
    },
    createId: () => `id-${++id}`,
    now: () => 1000 + id,
    worldTime: () => 42,
    campaignRevision: () => 7,
    emit: (event: any) => events.push(event),
  };
  return {
    left, right, actors, events,
    state: () => state,
    failWrite(call: number) { failWriteAt = call; },
    user(value: { id: string; isGM: boolean }) { user = value; },
    execute: (command: any) => executeCommerceCommand(command, env),
  };
}

async function addCanonical(target: any, predicate: (entry: any) => boolean, quantity?: number) {
  const entry = CANONICAL_TRAPPINGS_CATALOG.find(predicate)!;
  const [created] = await target.createEmbeddedDocuments("Item", [catalogItemSource(entry, quantity ?? entry.purchaseQuantity)]);
  return { entry, item: created! };
}

test("Shop commits mixed buys, full-price sales, silver, events, and idempotency atomically", async () => {
  const f = fixture();
  const sold = await addCanonical(f.left, (entry) => entry.type === "weapon" && entry.availability === "ordinary" && entry.priceSilver > 0);
  const bought = CANONICAL_TRAPPINGS_CATALOG.find((entry) => entry.type === "concoction" && entry.availability === "ordinary")!;
  const beforeSilver = f.left.system.inventory.silver;
  const command = {
    type: "commerce.shop.commit", commandId: "shop-1", expectedCommerceRevision: 0, transactionId: "shop-tx",
    cart: {
      actorUuid: f.left.uuid, expectedInventoryRevision: 0,
      buy: [{ lineId: "buy", catalogId: bought.id, quantity: 2 }],
      sell: [{ lineId: "sell", itemId: sold.item.id, quantity: 1 }],
      services: [],
    },
  } as const;
  const result = await f.execute(command);
  assert.equal(result.ok, true);
  assert.equal(f.left.system.inventory.silver, beforeSilver + sold.entry.priceSilver - bought.priceSilver * 2);
  assert.equal(f.left.system.inventory.revision, 1);
  assert.equal(f.left.items.has(sold.item.id), false);
  assert.ok([...f.left.items.values()].some((item) => item.system.catalogId === bought.id && item.system.quantity === 2));
  assert.equal(f.state().transactions[0].status, "completed");
  assert.equal(f.state().events.length, 1);
  assert.equal(f.events.length, 1);
  await f.execute(command);
  assert.equal(f.left.system.inventory.revision, 1);
  assert.equal(f.state().events.length, 1);
});

test("Follower hiring persists hiring cost and structured future upkeep without automatic deduction", async () => {
  const f = fixture();
  const service = CANONICAL_TRAPPINGS_CATALOG.find((entry) => entry.type === "service" && entry.service?.weeklyUpkeepText)!;
  const result = await f.execute({
    type: "commerce.shop.commit", commandId: "hire", expectedCommerceRevision: 0, transactionId: "hire-tx",
    cart: {
      actorUuid: f.left.uuid, expectedInventoryRevision: 0, buy: [], sell: [],
      services: [{ lineId: "service", serviceCatalogId: service.id, benefitingActorUuid: f.left.uuid }],
    },
  });
  assert.equal(result.ok, true);
  const record = f.state().hiredServices[0];
  assert.equal(record.hiringActorUuid, f.left.uuid);
  assert.equal(record.hiringCostSilver, service.service!.hiringCostSilver);
  assert.equal(record.hiredAtWorldTime, 42);
  assert.equal(record.hiredAtCampaignRevision, 7);
  assert.match(record.note ?? "", /No automatic deduction/);
  assert.equal(f.left.system.inventory.silver, 1000 - service.service!.hiringCostSilver);
});

test("all 14 Follower/service templates preserve exact hiring and future upkeep obligations", async () => {
  const services = CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.type === "service");
  assert.equal(services.length, 14);
  for (const service of services) {
    const f = fixture();
    f.left.system.inventory.silver = 1_000_000;
    await f.execute({
      type: "commerce.shop.commit", commandId: `hire-${service.id}`, expectedCommerceRevision: 0, transactionId: `tx-${service.id}`,
      cart: { actorUuid: f.left.uuid, expectedInventoryRevision: 0, buy: [], sell: [], services: [{ lineId: "service", serviceCatalogId: service.id }] },
    });
    const record = f.state().hiredServices[0];
    assert.equal(record.serviceCatalogId, service.id);
    assert.equal(record.hiringCostSilver, service.service!.hiringCostSilver);
    if (service.service!.weeklyUpkeepSilver !== undefined) assert.equal(record.weeklyUpkeep.silver, service.service!.weeklyUpkeepSilver);
    if (service.service!.weeklyUpkeepText === "1 Share") assert.equal(record.weeklyUpkeep.treasureShares, 1);
  }
});

test("Lodestone failure persists, retry cannot reroll, and audited GM override unlocks commit", async () => {
  const f = fixture();
  const lodestone = CANONICAL_TRAPPINGS_CATALOG.find((entry) => entry.availability === "blackMarket")!;
  await f.execute({
    type: "commerce.shop.resolveRestriction", commandId: "restriction-fail", expectedCommerceRevision: 0,
    transactionId: "restricted", actorUuid: f.left.uuid, catalogId: lodestone.id,
    resolution: "failed", checkReceiptId: "check-receipt-1",
  });
  await assert.rejects(() => f.execute({
    type: "commerce.shop.commit", commandId: "blocked", expectedCommerceRevision: 1, transactionId: "restricted",
    cart: { actorUuid: f.left.uuid, expectedInventoryRevision: 0, buy: [{ lineId: "lodestone", catalogId: lodestone.id, quantity: 1 }], sell: [], services: [] },
  }), /PURCHASE_RESTRICTION_UNRESOLVED/);
  f.user({ id: "gm", isGM: true });
  await f.execute({
    type: "commerce.shop.resolveRestriction", commandId: "override", expectedCommerceRevision: 1,
    transactionId: "restricted", actorUuid: f.left.uuid, catalogId: lodestone.id,
    resolution: "gmOverride", reason: "Black Market contact established in play.",
  });
  const result = await f.execute({
    type: "commerce.shop.commit", commandId: "allowed", expectedCommerceRevision: 2, transactionId: "restricted",
    cart: { actorUuid: f.left.uuid, expectedInventoryRevision: 0, buy: [{ lineId: "lodestone", catalogId: lodestone.id, quantity: 1 }], sell: [], services: [] },
  });
  assert.equal(result.ok, true);
});

test("trade proposal invalidates acceptance on amendment and commits only after both exact revisions accept", async () => {
  const f = fixture();
  const offered = await addCanonical(f.left, (entry) => entry.type === "weapon" && entry.availability === "ordinary");
  await f.execute({
    type: "commerce.trade.propose", commandId: "propose", expectedCommerceRevision: 0,
    draft: {
      transactionId: "trade", actorUuids: [f.left.uuid, f.right.uuid],
      expectedInventoryRevisions: { [f.left.uuid]: 0, [f.right.uuid]: 0 },
      itemLines: [{ lineId: "item", sourceActorUuid: f.left.uuid, destinationActorUuid: f.right.uuid, itemId: offered.item.id, quantity: 1 }],
      silverByActorUuid: { [f.left.uuid]: 0, [f.right.uuid]: 50 },
    },
  });
  f.user({ id: "left-owner", isGM: false });
  await f.execute({ type: "commerce.trade.accept", commandId: "accept-left", expectedCommerceRevision: 1, transactionId: "trade", expectedTransactionRevision: 0, acceptingActorUuid: f.left.uuid });
  f.user({ id: "owner", isGM: false });
  await f.execute({
    type: "commerce.trade.amend", commandId: "amend", expectedCommerceRevision: 2, transactionId: "trade", expectedTransactionRevision: 0,
    draft: {
      transactionId: "trade", actorUuids: [f.left.uuid, f.right.uuid],
      expectedInventoryRevisions: { [f.left.uuid]: 0, [f.right.uuid]: 0 },
      itemLines: [{ lineId: "item", sourceActorUuid: f.left.uuid, destinationActorUuid: f.right.uuid, itemId: offered.item.id, quantity: 1 }],
      silverByActorUuid: { [f.left.uuid]: 0, [f.right.uuid]: 25 },
    },
  });
  assert.deepEqual(f.state().transactions[0].acceptedRevisions, {});
  f.user({ id: "left-owner", isGM: false });
  await f.execute({ type: "commerce.trade.accept", commandId: "accept-left-2", expectedCommerceRevision: 3, transactionId: "trade", expectedTransactionRevision: 1, acceptingActorUuid: f.left.uuid });
  f.user({ id: "right-owner", isGM: false });
  const result = await f.execute({ type: "commerce.trade.accept", commandId: "accept-right", expectedCommerceRevision: 4, transactionId: "trade", expectedTransactionRevision: 1, acceptingActorUuid: f.right.uuid });
  assert.equal(result.ok, true);
  assert.equal(f.state().transactions[0].status, "completed");
  assert.equal(f.left.items.has(offered.item.id), false);
  const received = [...f.right.items.values()].find((item) => item.system.tradeProvenance?.sourceTransactionId === "trade");
  assert.equal(received.system.equipped, false);
  assert.equal(received.system.instantAccess, false);
  assert.equal(f.left.system.inventory.silver, 1025);
  assert.equal(f.right.system.inventory.silver, 475);
});

test("stale Actor revisions reject trades before any Item or silver mutation", async () => {
  const f = fixture();
  const offered = await addCanonical(f.left, (entry) => entry.type === "armor" && entry.availability === "ordinary");
  f.left.system.inventory.revision = 1;
  await assert.rejects(() => f.execute({
    type: "commerce.trade.propose", commandId: "stale", expectedCommerceRevision: 0,
    draft: {
      transactionId: "stale-trade", actorUuids: [f.left.uuid, f.right.uuid],
      expectedInventoryRevisions: { [f.left.uuid]: 0, [f.right.uuid]: 0 },
      itemLines: [{ lineId: "item", sourceActorUuid: f.left.uuid, destinationActorUuid: f.right.uuid, itemId: offered.item.id, quantity: 1 }],
      silverByActorUuid: {},
    },
  }), /INVENTORY_REVISION_CONFLICT/);
  assert.equal(f.left.items.has(offered.item.id), true);
  assert.equal(f.right.items.size, 0);
});

test("GM forced transfers require reasons and preserve provenance", async () => {
  const f = fixture({ gm: true, userId: "gm" });
  const offered = await addCanonical(f.left, (entry) => entry.type === "trapping" && entry.availability === "ordinary");
  const draft = {
    transactionId: "force", actorUuids: [f.left.uuid, f.right.uuid] as [string, string],
    expectedInventoryRevisions: { [f.left.uuid]: 0, [f.right.uuid]: 0 },
    itemLines: [{ lineId: "item", sourceActorUuid: f.left.uuid, destinationActorUuid: f.right.uuid, itemId: offered.item.id, quantity: 1 }],
    silverByActorUuid: {},
  };
  await assert.rejects(() => f.execute({ type: "commerce.gm.force", commandId: "bad-force", expectedCommerceRevision: 0, draft, reason: "" }), /audit reason/);
  const result = await f.execute({ type: "commerce.gm.force", commandId: "force-ok", expectedCommerceRevision: 0, draft, reason: "Corrected mistaken ownership." });
  assert.equal(result.ok, true);
  assert.equal(f.state().transactions[0].gmAuditReason, "Corrected mistaken ownership.");
  assert.ok([...f.right.items.values()].some((item) => item.system.tradeProvenance?.originalItemUuid === offered.item.uuid));
});

for (const failure of ["create", "delete", "actorUpdate", "ledgerWrite"] as const) {
  test(`Shop failure at ${failure} compensates exact Item and wallet state`, async () => {
    const f = fixture();
    const sold = await addCanonical(f.left, (entry) => entry.type === "weapon" && entry.availability === "ordinary" && entry.priceSilver > 0);
    const bought = CANONICAL_TRAPPINGS_CATALOG.find((entry) => entry.type === "concoction" && entry.availability === "ordinary")!;
    const before = {
      silver: f.left.system.inventory.silver,
      revision: f.left.system.inventory.revision,
      items: [...f.left.items.values()].map((item) => ({ id: item.id, catalogId: item.system.catalogId, quantity: item.system.quantity })),
    };
    if (failure === "create") {
      const original = f.left.createEmbeddedDocuments;
      let failed = false;
      f.left.createEmbeddedDocuments = async (...args: any[]) => {
        if (!failed) { failed = true; throw new Error("simulated create failure"); }
        return original.apply(f.left, args);
      };
    }
    if (failure === "delete") {
      const original = f.left.deleteEmbeddedDocuments;
      let failed = false;
      f.left.deleteEmbeddedDocuments = async (...args: any[]) => {
        if (!failed) { failed = true; throw new Error("simulated delete failure"); }
        return original.apply(f.left, args);
      };
    }
    if (failure === "actorUpdate") {
      const original = f.left.update;
      let failed = false;
      f.left.update = async (...args: any[]) => {
        if (!failed) { failed = true; throw new Error("simulated Actor update failure"); }
        return original.apply(f.left, args);
      };
    }
    if (failure === "ledgerWrite") f.failWrite(2);
    await assert.rejects(() => f.execute({
      type: "commerce.shop.commit", commandId: `failure-${failure}`, expectedCommerceRevision: 0, transactionId: `tx-${failure}`,
      cart: {
        actorUuid: f.left.uuid, expectedInventoryRevision: 0,
        buy: [{ lineId: "buy", catalogId: bought.id, quantity: 1 }],
        sell: [{ lineId: "sell", itemId: sold.item.id, quantity: 1 }],
        services: [],
      },
    }), /simulated/);
    assert.equal(f.left.system.inventory.silver, before.silver);
    assert.equal(f.left.system.inventory.revision, before.revision);
    assert.deepEqual(
      [...f.left.items.values()].map((item) => ({ id: item.id, catalogId: item.system.catalogId, quantity: item.system.quantity })),
      before.items,
    );
  });
}

function apply(target: any, changes: Record<string, unknown>): void {
  for (const [path, value] of Object.entries(changes)) {
    const parts = path.split(".");
    let cursor = target;
    for (let index = 0; index < parts.length - 1; index += 1) cursor = cursor[parts[index]!] ??= {};
    cursor[parts.at(-1)!] = structuredClone(value);
  }
}
