import assert from "node:assert/strict";
import test from "node:test";
import type { CheckContext } from "@witch-iron/contracts";
import { assembleCheck, canonicalCalledShotOptions, legacySnapshotEvaluation, previewCheck } from "../src/check-builder.ts";

function actor() {
  const item: any = { id: "blade", uuid: "Actor.test.Item.blade", name: "Iron Blade", type: "weapon", system: { equipped: true, wear: 0, baseDamage: 5, attackMode: "melee", checkStatId: "muscle", configurationStatus: "configured", mechanicsSource: "explicit", traitIds: [] } };
  const items: any = { get: (id: string) => id === item.id ? item : undefined, *[Symbol.iterator]() { yield item; } };
  return { documentName: "Actor", uuid: "Actor.test", type: "descendant", name: "Test", items, flags: { witchIron: { braceReady: true } },
    system: { abilities: { muscle: { value: 60, bonus: 6 }, robustness: { value: 60, bonus: 6 } }, conditions: [{ id: "pain", rating: 2 }, { id: "blind", rating: 1 }, { id: "deaf", rating: 3 }] } } as any;
}
const context = (): CheckContext => ({ actorUuid: "Actor.test", statId: "muscle", purpose: "combat-initiation", tags: ["physical", "visual", "melee"], weaponItemId: "blade", attackMode: "melee" });

test("Called Shot selection exposes exactly 27 unique canonical Injury targets", () => {
  const options = canonicalCalledShotOptions();
  assert.equal(options.length, 27);
  assert.equal(new Set(options.map((option) => option.targetId)).size, 27);
  assert.equal(new Set(options.map((option) => option.value)).size, 27);
  assert.deepEqual(options.find((option) => option.targetId === "head.eye.left"), {
    targetId: "head.eye.left", generalLocation: "head", specificLocationRoll: 5, value: "head:5", label: "Head · Left Eye",
  });
  assert.deepEqual(options.find((option) => option.targetId === "arm.forearm.right"), {
    targetId: "arm.forearm.right", generalLocation: "rightArm", specificLocationRoll: 4, value: "rightArm:4", label: "Right Arm · Right Forearm",
  });
});

test("stored pre-1.5 Check setups render from immutable values with one explicit legacy trace", () => {
  const setup: any = {
    schemaVersion: 2, setupId: "legacy", sourceRevision: "legacy-source",
    context: context(), baseTarget: 60, finalTarget: 20, hitsDelta: 7,
    selectedModifierIds: ["legacy-modifier"], selectedModifiers: [],
  };
  const evaluation = legacySnapshotEvaluation(setup);
  assert.equal(evaluation.targetDelta, 0);
  assert.equal(evaluation.successHitsDelta, 0);
  assert.equal(evaluation.traces.length, 1);
  assert.equal(evaluation.traces[0]?.source.kind, "legacyAdapter");
  assert.equal(evaluation.traces[0]?.reasonCode, "LEGACY_SNAPSHOT_PRESERVED");
  assert.equal(Object.isFrozen(evaluation), true);
  assert.equal(setup.finalTarget, 20);
  assert.equal(setup.hitsDelta, 7);
});

test("preview discovers only applicable required Conditions, equipped Items, and legal typed Maneuvers", () => {
  const preview = previewCheck(actor(), context());
  assert.deepEqual(preview.options.map((option) => option.id), ["condition:pain:global", "condition:blind:global", "equipment:blade"]);
  assert.equal(preview.finalTarget, 30);
  assert.deepEqual(preview.legalManeuvers.map((option) => option.id), ["standard", "charge", "calledShot"]);
  assert.ok(preview.options.every((option) => option.selection === "required"));
});

test("Ability Bonus never becomes a Check +Hits bonus", () => {
  const value = actor();
  value.system.conditions = [];
  const preview = previewCheck(value, context());
  assert.equal(value.system.abilities.muscle.value, 60);
  assert.equal(value.system.abilities.muscle.bonus, 6);
  assert.equal(preview.baseTarget, 60);
  assert.equal(preview.hitsDelta, 0);
  assert.equal(preview.evaluation.successHitsDelta, 0);
  const setup = assembleCheck(value, context(), {
    sourceRevision: preview.sourceRevision,
    selectedModifierIds: preview.defaultModifierIds,
    selectedManeuverId: "standard",
  }, { isGM: false });
  assert.equal(setup.hitsDelta, 0);
  assert.equal(setup.evaluation.successHitsDelta, 0);
});

test("NPC Checks always use NPC Score while preserving the selected conceptual Ability", () => {
  const value = actor();
  value.type = "npc";
  value.system.stats = { score: 63 };
  value.system.conditions = [];
  const npcContext: CheckContext = {
    actorUuid: value.uuid,
    statId: "score",
    requestedStatId: "intelligence",
    purpose: "quarrel",
    tags: ["mental"],
  };
  const preview = previewCheck(value, npcContext);
  assert.equal(preview.baseTarget, 63);
  assert.equal(preview.finalTarget, 63);
  const setup = assembleCheck(value, npcContext, {
    sourceRevision: preview.sourceRevision,
    selectedModifierIds: preview.defaultModifierIds,
  }, { isGM: true });
  assert.equal(setup.context.statId, "score");
  assert.equal(setup.context.requestedStatId, "intelligence");
});

test("medical Check purposes discover carried tools and Advanced Surgery fails closed without Surgery Tools", () => {
  const value = actor();
  const blade = value.items.get("blade");
  const tools: any = { id: "tools", uuid: "Actor.test.Item.tools", name: "Surgery Tools", type: "trapping", system: { catalogId: "trapping.surgery-tools", inventoryLocation: "carried" } };
  value.items = { get: (id: string) => id === "tools" ? tools : id === "blade" ? blade : undefined, *[Symbol.iterator]() { yield blade; yield tools; } } as any;
  const medical: CheckContext = { actorUuid: value.uuid, statId: "intelligence", purpose: "surgery", tags: ["mental", "treatment", "advanced-surgery"] };
  value.system.abilities.intelligence = { value: 50, bonus: 5 };
  const preview = previewCheck(value, medical);
  assert.ok(preview.defaultModifierIds.includes("medical-tool:tools"));
  assert.equal(preview.options.find((entry) => entry.id === "medical-tool-break:tools")?.hitsDelta, 1);
  const setup = assembleCheck(value, medical, {
    sourceRevision: preview.sourceRevision,
    selectedModifierIds: [...preview.defaultModifierIds, "medical-tool-break:tools"],
  }, { isGM: false });
  assert.equal(setup.hitsDelta, 1);
  value.items = { get: (id: string) => id === "blade" ? blade : undefined, *[Symbol.iterator]() { yield blade; } } as any;
  assert.throws(() => previewCheck(value, medical), /requires carried Surgery Tools/);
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

test("action-scoped combat maneuvers stack while inapplicable maneuvers stay unavailable", () => {
  const value = actor();
  const attack = { ...context(), combatActionId: "weaponAttack" as const };
  const preview = previewCheck(value, attack);
  assert.deepEqual(preview.legalManeuvers.map((option) => option.id), ["charge", "calledShot"]);
  const setup = assembleCheck(value, attack, { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds,
    selectedManeuverIds: ["charge", "calledShot"], calledShot: { generalLocation: "head", specificLocationRoll: 5 } }, { isGM: false });
  assert.deepEqual(setup.selectedManeuverIds, ["charge", "calledShot"]);
  assert.equal(setup.hitsDelta, -2);
  const dodge: CheckContext = { ...context(), purpose: "combat-response", combatActionId: "dodge" };
  assert.deepEqual(previewCheck(value, dodge).legalManeuvers.map((option) => option.id), ["giveGround"]);
  const weaponResponse: CheckContext = { ...dodge, combatActionId: "weaponResponse" };
  assert.deepEqual(previewCheck(value, weaponResponse).legalManeuvers.map((option) => option.id), ["brace"]);
});

test("Mob targets remove Called Shot and required Overwhelm cannot be omitted", () => {
  const value = actor();
  const mobContext: CheckContext = {
    ...context(),
    combatActionId: "weaponAttack",
    targetIsMob: true,
    situationalModifiers: [{ id: "overwhelm", label: "Overwhelm (20:1)", targetDelta: 60, hitsDelta: 0, required: true }],
  };
  const preview = previewCheck(value, mobContext);
  assert.equal(preview.legalManeuvers.some((option) => option.id === "calledShot"), false);
  assert.ok(preview.defaultModifierIds.includes("situational:overwhelm"));
  assert.throws(() => assembleCheck(value, mobContext, {
    sourceRevision: preview.sourceRevision,
    selectedModifierIds: preview.defaultModifierIds.filter((id) => id !== "situational:overwhelm"),
  }, { isGM: true }), /required Check effect/);
});

test("stacked penalties clamp the authoritative target at zero", () => {
  const value = actor();
  value.system.conditions = [{ id: "pain", rating: 8 }, { id: "blind", rating: 4 }];
  const preview = previewCheck(value, context());
  assert.equal(preview.finalTarget, 0);
  const setup = assembleCheck(value, context(), { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds, selectedManeuverId: "standard" }, { isGM: false });
  assert.equal(setup.finalTarget, 0);
});

test("over-capacity is a mandatory −40 Check modifier", () => {
  const value = actor();
  value.system.abilities.muscle.bonus = 0;
  value.system.abilities.robustness = { value: 10, bonus: 0 };
  value.system.inventory = { schemaVersion: 1, revision: 0, silver: 201, legacyManualEncumbrance: 0, migrationWarnings: [], receipts: [], events: [] };
  const preview = previewCheck(value, context());
  const overCapacity = preview.options.find((option) => option.id === "inventory:over-capacity");
  assert.deepEqual({ targetDelta: overCapacity?.targetDelta, selection: overCapacity?.selection }, { targetDelta: -40, selection: "required" });
  assert.ok(preview.defaultModifierIds.includes("inventory:over-capacity"));
});

test("transport-only UUID normalization does not stale a Check setup", () => {
  const value = actor();
  const playerContext = { ...context(), targetActorUuid: "Scene.player.Token.target.Actor.target" };
  const preview = previewCheck(value, playerContext);
  const gmContext = { ...playerContext, targetActorUuid: "Actor.target", workflowMessageUuid: "ChatMessage.workflow" };
  const setup = assembleCheck(value, gmContext, { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds, selectedManeuverId: "standard" }, { isGM: true });
  assert.equal(setup.sourceRevision, preview.sourceRevision);
});

test("Weapon qualities enter immutable Check assembly and constrain Maneuver visibility", () => {
  const value = actor();
  value.items.get("blade").system.traitIds = ["accurate:2", "inaccurate:1"];
  const attack = { ...context(), combatActionId: "weaponAttack" as const };
  let preview = previewCheck(value, attack);
  assert.deepEqual(preview.options.filter((option) => option.id.startsWith("quality:")).map((option) => [option.label, option.hitsDelta]),
    [["Accurate 2", 2], ["Inaccurate 1", -1]]);
  const setup = assembleCheck(value, attack, { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds }, { isGM: false });
  assert.equal(setup.hitsDelta, 1);

  const defense = { ...context(), purpose: "combat-response" as const, combatActionId: "weaponResponse" as const };
  assert.deepEqual(previewCheck(value, defense).options.filter((option) => option.id.startsWith("quality:")), []);

  value.items.get("blade").system.traitIds = ["area:1"];
  preview = previewCheck(value, attack);
  assert.deepEqual(preview.legalManeuvers.map((option) => option.id), ["charge"]);
  value.flags.witchIron.braceReady = false;
  assert.deepEqual(previewCheck(value, defense).legalManeuvers, []);
});
