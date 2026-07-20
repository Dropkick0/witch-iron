import assert from "node:assert/strict";
import test from "node:test";
import type { CheckContext } from "@witch-iron/contracts";
import { assembleCheck, previewCheck } from "../src/check-builder.ts";

function actor() {
  const item: any = { id: "blade", uuid: "Actor.test.Item.blade", name: "Iron Blade", type: "weapon", system: { equipped: true, wear: 0, baseDamage: 5 } };
  const items: any = { get: (id: string) => id === item.id ? item : undefined, *[Symbol.iterator]() { yield item; } };
  return { documentName: "Actor", uuid: "Actor.test", name: "Test", items,
    system: { abilities: { muscle: { value: 60 } }, conditions: [{ id: "pain", rating: 2 }, { id: "blind", rating: 1 }, { id: "deaf", rating: 3 }] } } as any;
}
const context = (): CheckContext => ({ actorUuid: "Actor.test", statId: "muscle", purpose: "combat-initiation", tags: ["physical", "visual", "melee"], weaponItemId: "blade", attackMode: "melee" });

test("preview discovers only applicable required Conditions, equipped Items, and legal typed Maneuvers", () => {
  const preview = previewCheck(actor(), context());
  assert.deepEqual(preview.options.map((option) => option.id), ["condition:pain:global", "condition:blind:global", "equipment:blade"]);
  assert.equal(preview.finalTarget, 30);
  assert.deepEqual(preview.legalManeuvers.map((option) => option.id), ["standard", "charge", "calledShot"]);
  assert.ok(preview.options.every((option) => option.selection === "required"));
});

test("assembly rejects missing required sources and stale or unequipped previews", () => {
  const value = actor(); const preview = previewCheck(value, context());
  assert.throws(() => assembleCheck(value, context(), { sourceRevision: preview.sourceRevision, selectedModifierIds: [] }, { isGM: false }), /required/);
  assert.throws(() => assembleCheck(value, context(), { sourceRevision: "stale", selectedModifierIds: preview.defaultModifierIds }, { isGM: false }), /stale/);
  value.items.get("blade").system.equipped = false;
  assert.throws(() => assembleCheck(value, context(), { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds }, { isGM: false }), /unequipped/);
});

test("Maneuver and GM situational providers assemble exactly once with immutable provenance", () => {
  const value = actor(); const adjusted = { ...context(), situationalModifiers: [{ id: "mud", label: "Deep Mud", targetDelta: -20, hitsDelta: 1 }] };
  const preview = previewCheck(value, adjusted);
  const ids = [...preview.defaultModifierIds, "situational:mud"];
  assert.throws(() => assembleCheck(value, adjusted, { sourceRevision: preview.sourceRevision, selectedModifierIds: ids, selectedManeuverId: "charge" }, { isGM: false }), /Only a GM/);
  const setup = assembleCheck(value, adjusted, { sourceRevision: preview.sourceRevision, selectedModifierIds: ids, selectedManeuverId: "charge" }, { isGM: true });
  assert.equal(setup.finalTarget, 10); assert.equal(setup.hitsDelta, 3);
  assert.equal(Object.isFrozen(setup), true); assert.equal(Object.isFrozen(setup.selectedModifiers), true);
});

test("stacked penalties clamp the authoritative target at zero", () => {
  const value = actor();
  value.system.conditions = [{ id: "pain", rating: 8 }, { id: "blind", rating: 4 }];
  const preview = previewCheck(value, context());
  assert.equal(preview.finalTarget, 0);
  const setup = assembleCheck(value, context(), { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds, selectedManeuverId: "standard" }, { isGM: false });
  assert.equal(setup.finalTarget, 0);
});

test("transport-only UUID normalization does not stale a Check setup", () => {
  const value = actor();
  const playerContext = { ...context(), targetActorUuid: "Scene.player.Token.target.Actor.target" };
  const preview = previewCheck(value, playerContext);
  const gmContext = { ...playerContext, targetActorUuid: "Actor.target", workflowMessageUuid: "ChatMessage.workflow" };
  const setup = assembleCheck(value, gmContext, { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds, selectedManeuverId: "standard" }, { isGM: true });
  assert.equal(setup.sourceRevision, preview.sourceRevision);
});
