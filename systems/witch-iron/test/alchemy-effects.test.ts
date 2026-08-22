import assert from "node:assert/strict";
import test from "node:test";
import { activeAlchemyImmunityIds, alchemyImmunityForEffect, alchemyWeaponHitEffects } from "../src/alchemy-effects.ts";

function actor(entries: unknown[]): any { return { system: { alchemyEffects: entries } }; }
function active(receiptId: string, node: Record<string, unknown>, context: Record<string, unknown> = {}): any {
  return { receiptId, commandId: `command-${receiptId}`, active: true, node, context, createdAt: 1 };
}

test("Alchemy immunities prevent only qualifying new contributions", () => {
  const target = actor([
    active("iron-gut", { nodeId: "immunity", kind: "immunity", automation: "automatic", duration: { kind: "hours", formula: "d6" }, publicText: "Immune to ingested poison.", immunityId: "poison.ingested" }),
    active("courage", { nodeId: "fear", kind: "immunity", automation: "automatic", duration: { kind: "hours", formula: "d6" }, publicText: "Immune to fear.", immunityId: "fear" }),
  ]);
  assert.deepEqual(activeAlchemyImmunityIds(target), ["fear", "poison.ingested"]);
  const poison: any = { nodeId: "poison", kind: "conditionAdjust", automation: "automatic", duration: { kind: "instant" }, publicText: "Poison 1", conditionId: "poison", amountFormula: "1", operation: "apply" };
  assert.equal(alchemyImmunityForEffect(target, poison, { deliveryId: "ingestTarget" }), "poison.ingested");
  assert.equal(alchemyImmunityForEffect(target, poison, { deliveryId: "splashTarget" }), undefined);
  const pain = { ...poison, conditionId: "pain" }; assert.equal(alchemyImmunityForEffect(target, pain, { deliveryId: "ingestTarget" }), undefined);
});

test("weapon coatings bind to the exact Item and one-use nodes expose consumption", () => {
  const owner = actor([
    active("coating", { nodeId: "poison-hit", kind: "weaponOnNextHit", automation: "automatic", duration: { kind: "untilNextHit" }, publicText: "Poison 2", conditionId: "poison", rating: 2 }, { targetItemUuid: "Actor.a.Item.weapon-a" }),
    active("furnace", { nodeId: "melee-pain", kind: "weaponOnNextHit", automation: "automatic", duration: { kind: "hours", formula: "1" }, publicText: "Pain 2", conditionId: "pain", rating: 2 }),
  ]);
  assert.deepEqual(alchemyWeaponHitEffects(owner, "Actor.a.Item.weapon-b", "ranged"), []);
  assert.deepEqual(alchemyWeaponHitEffects(owner, "Actor.a.Item.weapon-b", "melee").map((entry) => entry.receiptId), ["furnace"]);
  const selected = alchemyWeaponHitEffects(owner, "Actor.a.Item.weapon-a", "melee");
  assert.deepEqual(selected.map((entry) => [entry.receiptId, entry.consumeOnHit]), [["coating", true], ["furnace", false]]);
  assert.equal(Object.isFrozen(selected), true);
});
