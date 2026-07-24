import assert from "node:assert/strict";
import test from "node:test";
import { canMergeStacks, defaultWeaponUseState, instantAccessCapacity, inventoryCapacity, itemStackEncumbrance, silverEncumbrance, weaponReady } from "../src/inventory.ts";

test("capacity, silver, stack, and Instant Access boundaries are exact", () => {
  assert.equal(inventoryCapacity(5, 2), 21);
  assert.deepEqual([0, 1, 199, 200, 201, 10_000].map(silverEncumbrance), [0, 1, 1, 1, 2, 50]);
  assert.throws(() => silverEncumbrance(-1));
  assert.equal(itemStackEncumbrance({ quantity: 1, purchaseQuantity: 20, encumbrancePerPurchaseUnit: 1 }), 1);
  assert.equal(itemStackEncumbrance({ quantity: 21, purchaseQuantity: 20, encumbrancePerPurchaseUnit: 1 }), 2);
  assert.equal(instantAccessCapacity(0), 0); assert.equal(instantAccessCapacity(5), 2);
});

test("stacking conserves only exact mechanical matches", () => {
  const left = { type: "ammunition", name: "Arrows", system: { quantity: 10, revision: 2, commandReceipts: [], catalogId: "ammunition.arrows-20", loaded: false } };
  const right = { type: "ammunition", name: "Arrows", system: { ...left.system, quantity: 7, revision: 9 } };
  assert.equal(canMergeStacks(left, right), true);
  assert.equal(canMergeStacks(left, { ...right, system: { ...right.system, catalogId: "ammunition.bolts-20" } }), false);
});

test("Multi-Barrel and Reload state is persistent and fail-closed", () => {
  const ordinary = defaultWeaponUseState([{ id: "reload", rating: 1 }], "ammunition.shot-powder-20");
  assert.deepEqual(ordinary, { ammoCatalogId: "ammunition.shot-powder-20", loadedShots: 1, shotCapacity: 1, reloadAttacksRequired: 1, reloadAttacksSpent: 0, readyAttacksRequired: 0, readyAttacksSpent: 0 });
  assert.equal(weaponReady(ordinary), true);
  const volley = defaultWeaponUseState([{ id: "multi-barrel", rating: 3 }, { id: "reload", rating: 1 }, { id: "siege" }, { id: "size", value: "Large" }], "ammunition.bolts-20");
  assert.equal(volley.shotCapacity, 4); assert.equal(volley.readyAttacksRequired, 2);
});
