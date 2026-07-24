import assert from "node:assert/strict";
import test from "node:test";
import type { ActorInventoryProjection, InventoryItemView, ShopCart } from "@witch-iron/contracts";
import { CANONICAL_TRAPPINGS_CATALOG, previewTrappingsShop } from "../src/index.ts";

function item(overrides: Partial<InventoryItemView> = {}): InventoryItemView {
  return {
    itemId: "item-1", itemUuid: "Actor.a.Item.item-1", name: "Arrows", type: "ammunition",
    data: {
      schemaVersion: 1, catalogId: "ammunition-ammo-arrows", catalogVersion: "1.3.0",
      configurationStatus: "configured", mechanicalValueMode: "canonicalListed",
      quantity: 40, purchaseUnit: "bundle", purchaseQuantity: 20, listedCostSilver: 10,
      encumbrancePerPurchaseUnit: 1, inventoryLocation: "carried", equipped: false,
      instantAccess: false, provenance: "canonical", revision: 0, commandReceipts: [],
    },
    unitEncumbrance: 1, totalEncumbrance: 2, warnings: [], usable: true, legalActions: [],
    ...overrides,
  };
}

function inventory(overrides: Partial<ActorInventoryProjection> = {}): ActorInventoryProjection {
  const owned = item();
  return {
    actorUuid: "Actor.a", revision: 4, wallet: { silver: 500, encumbrance: 3 },
    capacity: 12, carriedEncumbrance: 5, storedEncumbrance: 0, conditionEncumbrance: 0,
    totalEncumbrance: 5, overCapacity: false, checkPenalty: 0,
    instantAccess: { used: 0, capacity: 2 },
    groups: { carried: [owned], stored: [], equipped: [], instantAccess: [] },
    warnings: [], legalActions: [],
    ...overrides,
  };
}

function cart(overrides: Partial<ShopCart> = {}): ShopCart {
  return { actorUuid: "Actor.a", expectedInventoryRevision: 4, buy: [], sell: [], services: [], ...overrides };
}

test("unlimited mixed carts price arbitrary quantities without finite stock", () => {
  const sword = CANONICAL_TRAPPINGS_CATALOG.find((entry) => entry.type === "weapon" && entry.priceSilver > 0)!;
  const armor = CANONICAL_TRAPPINGS_CATALOG.find((entry) => entry.type === "armor" && entry.priceSilver > 0)!;
  const preview = previewTrappingsShop({
    cart: cart({ buy: [
      { lineId: "swords", catalogId: sword.id, quantity: 3 },
      { lineId: "armor", catalogId: armor.id, quantity: 2 },
    ] }),
    inventory: inventory({ wallet: { silver: 100000, encumbrance: 500 } }),
    catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.equal(preview.valid, true);
  assert.equal(preview.purchaseSilver, sword.priceSilver * 3 + armor.priceSilver * 2);
  assert.equal(preview.lines.length, 2);
});

test("selling uses full listed cost and complete catalog sale units", () => {
  const valid = previewTrappingsShop({
    cart: cart({ sell: [{ lineId: "sell", itemId: "item-1", quantity: 20 }] }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.saleSilver, 10);
  const partial = previewTrappingsShop({
    cart: cart({ sell: [{ lineId: "sell", itemId: "item-1", quantity: 1 }] }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.ok(partial.errors.includes("INCOMPLETE_CATALOG_SALE_UNIT:sell"));
});

test("zero-cost goods remain zero and GM prices require authorization", () => {
  const zero = CANONICAL_TRAPPINGS_CATALOG.find((entry) => entry.type !== "service" && entry.availability !== "notPurchasable" && entry.priceSilver === 0)!;
  const free = previewTrappingsShop({
    cart: cart({ buy: [{ lineId: "free", catalogId: zero.id, quantity: 5 }] }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.equal(free.purchaseSilver, 0);
  const unauthorized = previewTrappingsShop({
    cart: cart({ buy: [{ lineId: "priced", catalogId: zero.id, quantity: 1, gmUnitPriceSilver: 5 }] }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.ok(unauthorized.errors.includes("GM_PRICE_AUTHORIZATION_REQUIRED:priced"));
});

test("one service is accepted and two services fail closed", () => {
  const [first, second] = CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.type === "service");
  const one = previewTrappingsShop({
    cart: cart({ services: [{ lineId: "one", serviceCatalogId: first!.id }] }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.equal(one.valid, true);
  assert.equal(one.serviceSilver, first!.service!.hiringCostSilver);
  const two = previewTrappingsShop({
    cart: cart({ services: [
      { lineId: "one", serviceCatalogId: first!.id },
      { lineId: "two", serviceCatalogId: second!.id },
    ] }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.ok(two.errors.includes("SHOP_SINGLE_SERVICE_LIMIT"));
});

test("restrictions fail closed, persist failure, and accept audited resolution", () => {
  const lodestone = CANONICAL_TRAPPINGS_CATALOG.find((entry) => entry.availability === "blackMarket")!;
  const pending = previewTrappingsShop({
    cart: cart({ buy: [{ lineId: "lodestone", catalogId: lodestone.id, quantity: 1 }] }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.equal(pending.valid, false);
  const failed = previewTrappingsShop({
    cart: cart({
      buy: [{ lineId: "lodestone", catalogId: lodestone.id, quantity: 1 }],
      restrictionResolutions: [{ restrictionId: "r", catalogId: lodestone.id, status: "failed", checkReceiptId: "check-1" }],
    }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.equal(failed.valid, false);
  const passed = previewTrappingsShop({
    cart: cart({
      buy: [{ lineId: "lodestone", catalogId: lodestone.id, quantity: 1 }],
      restrictionResolutions: [{ restrictionId: "r", catalogId: lodestone.id, status: "passed", checkReceiptId: "check-1" }],
    }),
    inventory: inventory(), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.equal(passed.valid, true);
});

test("insufficient silver blocks while intentional over-capacity remains legal", () => {
  const costly = CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.type !== "service" && entry.availability === "ordinary").sort((a, b) => b.priceSilver - a.priceSilver)[0]!;
  const poor = previewTrappingsShop({
    cart: cart({ buy: [{ lineId: "costly", catalogId: costly.id, quantity: 1 }] }),
    inventory: inventory({ wallet: { silver: 0, encumbrance: 0 } }), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  if (costly.priceSilver > 0) assert.ok(poor.errors.includes("INSUFFICIENT_SILVER"));
  const heavy = CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.type !== "service" && entry.availability === "ordinary").sort((a, b) => b.encumbrance - a.encumbrance)[0]!;
  const burdened = previewTrappingsShop({
    cart: cart({ buy: [{ lineId: "many", catalogId: heavy.id, quantity: 100 }] }),
    inventory: inventory({ wallet: { silver: 1000000000, encumbrance: 5000000 } }), catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.equal(burdened.valid, true);
  assert.equal(burdened.overCapacity, true);
});

test("equipped, loaded, and Instant Access sales disclose removed state", () => {
  const stateful = item({ data: {
    ...item().data, purchaseQuantity: 1, quantity: 1, equipped: true, instantAccess: true,
    weaponUse: { loadedShots: 1, shotCapacity: 1, reloadAttacksRequired: 1, reloadAttacksSpent: 0, readyAttacksRequired: 0, readyAttacksSpent: 0 },
  } });
  const preview = previewTrappingsShop({
    cart: cart({ sell: [{ lineId: "stateful", itemId: "item-1", quantity: 1 }] }),
    inventory: inventory({ groups: { carried: [stateful], stored: [], equipped: [stateful], instantAccess: [stateful] } }),
    catalog: CANONICAL_TRAPPINGS_CATALOG,
  });
  assert.match(preview.lines[0]!.warnings.join(" "), /Equipped/);
  assert.match(preview.lines[0]!.warnings.join(" "), /Instant Access/);
  assert.match(preview.lines[0]!.warnings.join(" "), /Loaded/);
});
