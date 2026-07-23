import assert from "node:assert/strict";
import test from "node:test";
import type { MobStateV1 } from "@witch-iron/contracts";
import { assembleCheck, previewCheck } from "../src/check-builder.ts";
import { executeMobCommand } from "../src/mob-commands.ts";
import {
  assertMobDefenderProtection,
  buildMobProjection,
  commitMobDamage,
  defaultMobState,
  formationOffsets,
  normalizeMobFormation,
} from "../src/mob-state.ts";

function actor(id: string, type: "npc" | "descendant" = "npc") {
  const items = new Map<string, any>();
  items[Symbol.iterator] = items.values.bind(items);
  const value: any = {
    documentName: "Actor", id, uuid: `Actor.${id}`, name: id, type, isOwner: true, items,
    system: type === "npc"
      ? { stats: { score: 60, damage: 4, soak: 3 }, conditions: [], mob: defaultMobState(`Actor.${id}`) }
      : { abilities: { quickness: { value: 50, bonus: 5 }, muscle: { value: 40, bonus: 4 }, personality: { value: 60, bonus: 6 } }, conditions: [] },
    testUserPermission: () => true,
    async update(changes: Record<string, unknown>) { for (const [path, data] of Object.entries(changes)) setPath(value, path, structuredClone(data)); },
  };
  return value;
}

function weapon(parent: any, id = "sword", traitIds: string[] = []) {
  const value: any = { documentName: "Item", id, uuid: `${parent.uuid}.Item.${id}`, name: id, type: "weapon", parent, isOwner: true,
    system: { equipped: true, configurationStatus: "configured", attackMode: "melee", checkStatId: "score", baseDamage: 6, wear: 0, traitIds } };
  parent.items.set(id, value);
  return value;
}

function fixture() {
  const mob = actor("mob"); const target = actor("target", "descendant"); const leader = actor("leader", "descendant");
  weapon(mob);
  const actors = new Map([[mob.uuid, mob], [target.uuid, target], [leader.uuid, leader]]);
  const messages = new Map<string, any>(); const events: any[] = [];
  let id = 0; let randomCalls = 0;
  let currentUser = { id: "gm", isGM: true };
  const environment: any = {
    user: () => currentUser,
    now: () => 1000 + id,
    createId: () => `id-${++id}`,
    random: () => { randomCalls += 1; return 0.4; },
    resolveActor: async (uuid: string) => actors.get(uuid) ?? null,
    resolveMessage: async (uuid: string) => messages.get(uuid) ?? null,
    createMessage: async (data: any) => {
      const uuid = `ChatMessage.${++id}`;
      const message: any = { documentName: "ChatMessage", uuid, content: data.content, flags: structuredClone(data.flags),
        async update(changes: Record<string, unknown>) { for (const [path, value] of Object.entries(changes)) setPath(message, path, structuredClone(value)); } };
      messages.set(uuid, message); return message;
    },
    emit: (event: any) => events.push(event),
  };
  return { mob, target, leader, actors, messages, events, environment, randomCalls: () => randomCalls,
    setUser(id: string, isGM = false) { currentUser = { id, isGM }; } };
}

test("Mob profiles derive Scale and attacks, expose immutable legal actions, and fail closed while routed", () => {
  const value = actor("profile");
  value.system.mob = { ...defaultMobState(value.uuid), enabled: true, bodies: 52 };
  const profile = buildMobProjection(value, { id: "owner", isGM: false });
  assert.equal(profile.scale, "large");
  assert.equal(profile.attacks, 4);
  assert.equal(profile.generalSoak, 3);
  assert.equal(profile.legalActions.find((entry) => entry.type === "mob.attack.start")?.enabled, true);
  assert.equal(Object.isFrozen(profile), true);
  value.system.mob.routed = true;
  const routed = buildMobProjection(value, { id: "owner", isGM: false });
  assert.equal(routed.legalActions.find((entry) => entry.type === "mob.attack.start")?.enabled, false);
  assert.match(routed.legalActions.find((entry) => entry.type === "mob.attack.start")?.reason ?? "", /Rout/);
});

test("formation layouts are deterministic, capped, sanitized, and contain no document state", () => {
  const formation = normalizeMobFormation({ ...defaultMobState().formation, layoutId: "wedge", seed: "same", representativeCap: 24 });
  const first = formationOffsets(formation, 120);
  const second = formationOffsets(formation, 120);
  assert.deepEqual(first, second);
  assert.equal(first.length, 24);
  assert.equal(Object.isFrozen(first), true);
  assert.throws(() => normalizeMobFormation({ ...formation, representativeCap: 51 }), /cannot exceed 50/);
  assert.throws(() => normalizeMobFormation({ ...formation, layoutId: "phalanx" }), /Unknown Mob formation/);
});

test("authoritative Mob casualties receipt Area dice once, create one Rout checkpoint, and retry idempotently", async () => {
  const f = fixture();
  f.mob.system.mob = { ...defaultMobState(f.mob.uuid), enabled: true, revision: 3, bodies: 52, maximumBodies: 60 };
  const first = await commitMobDamage(f.mob, { commandId: "damage-1", expectedRevision: 3, finalDamage: 15, areaRadiusFeet: 10 }, f.environment);
  assert.equal(first.result.baseCasualties, 3);
  assert.deepEqual(first.result.areaRolls, [3, 3]);
  assert.equal(first.result.remainingBodies, 43);
  assert.equal(first.result.routRequired, true);
  assert.equal(first.routCheckpoint?.state, "required");
  assert.equal(f.randomCalls(), 2);
  const retry = await commitMobDamage(f.mob, { commandId: "damage-1", expectedRevision: 3, finalDamage: 999, areaRadiusFeet: 10 }, f.environment);
  assert.deepEqual(retry, first);
  assert.equal(f.randomCalls(), 2);
  assert.equal(f.mob.system.mob.commandReceipts.length, 1);
  assert.equal(f.mob.system.mob.events.length, 1);
});

test("Mob commands enforce GM correction, revision checks, and stored GM Leader attestation", async () => {
  const f = fixture();
  const configured = await executeMobCommand({ type: "mob.configure", commandId: "configure", actorUuid: f.mob.uuid,
    expectedRevision: 0, enabled: true, bodies: 52, maximumBodies: 60, steelStatId: "score", origin: { sourceType: "manual" } }, f.environment);
  assert.equal(configured.ok, true);
  await assert.rejects(() => executeMobCommand({ type: "mob.bodies.correct", commandId: "stale", actorUuid: f.mob.uuid,
    expectedRevision: 0, bodies: 40, reason: "test" }, f.environment), /Stale Mob revision/);
  await commitMobDamage(f.mob, { commandId: "damage", expectedRevision: 1, finalDamage: 15 }, f.environment);
  const revision = (f.mob.system.mob as MobStateV1).revision;
  const routed = await executeMobCommand({ type: "mob.rout.choose", commandId: "rout", actorUuid: f.mob.uuid,
    expectedRevision: revision, source: "leaderLeadership", rollRequest: { roll: 42 },
    leaderAttestation: { leaderActorUuid: f.leader.uuid, leadershipStatId: "personality", note: "GM confirms nearby" } }, f.environment);
  assert.equal(routed.ok, true);
  assert.equal(f.mob.system.mob.routCheckpoint.state, "passed");
  assert.equal(f.mob.system.mob.routCheckpoint.leaderAttestation.attestedByUserId, "gm");
  assert.equal(f.mob.system.mob.routed, false);
});

test("ordered Mob attacks snapshot slots, open a breach, remove later response Checks, pause on Rout, and cancel at zero Bodies", async () => {
  const f = fixture();
  await executeMobCommand({ type: "mob.configure", commandId: "configure", actorUuid: f.mob.uuid,
    expectedRevision: 0, enabled: true, bodies: 52, maximumBodies: 60, origin: { sourceType: "manual" } }, f.environment);
  const started: any = await executeMobCommand({ type: "mob.attack.start", commandId: "start", mobActorUuid: f.mob.uuid,
    targetActorUuid: f.target.uuid, weaponItemId: "sword", expectedRevision: f.mob.system.mob.revision }, f.environment);
  const messageUuid = started.data.workflowMessageUuid;
  assert.equal(started.data.sequence.declaredAttackCount, 4);
  const startRetry: any = await executeMobCommand({ type: "mob.attack.start", commandId: "start", mobActorUuid: f.mob.uuid,
    targetActorUuid: f.target.uuid, weaponItemId: "sword", expectedRevision: 1 }, f.environment);
  assert.equal(startRetry.data.workflowMessageUuid, messageUuid);
  assert.equal(f.messages.size, 1);
  let sequence = f.messages.get(messageUuid).flags.witchIron.mobAttackSequence;
  await executeMobCommand({ type: "mob.attack.advance", commandId: "slot-1-attack", workflowMessageUuid: messageUuid,
    expectedRevision: sequence.revision, attackRollRequest: { roll: 10 } }, f.environment);
  sequence = f.messages.get(messageUuid).flags.witchIron.mobAttackSequence;
  assert.equal(sequence.slots[0].state, "awaitingResponse");
  const responseContext = {
    actorUuid: f.target.uuid,
    statId: "quickness" as const,
    purpose: "combat-response" as const,
    tags: ["physical", "visual", "combat-response", "melee"],
    targetActorUuid: f.mob.uuid,
    attackMode: "melee" as const,
    combatActionId: "dodge" as const,
  };
  const responsePreview = previewCheck(f.target, responseContext);
  const responseSetup = assembleCheck(f.target, responseContext, {
    sourceRevision: responsePreview.sourceRevision,
    selectedModifierIds: responsePreview.defaultModifierIds,
    selectedManeuverIds: [],
  }, { isGM: false });
  await executeMobCommand({ type: "mob.attack.advance", commandId: "slot-1-response", workflowMessageUuid: messageUuid,
    expectedRevision: sequence.revision, responseRollRequest: { roll: 40 }, responseSetup }, f.environment);
  sequence = f.messages.get(messageUuid).flags.witchIron.mobAttackSequence;
  assert.equal(sequence.slots[0].state, "blocked");
  assert.equal(sequence.breachIndex, undefined);
  const slotRetry: any = await executeMobCommand({ type: "mob.attack.advance", commandId: "slot-1-response", workflowMessageUuid: messageUuid,
    expectedRevision: 1, responseRollRequest: { roll: 1 } }, f.environment);
  assert.equal(slotRetry.data.revision, sequence.revision);
  assert.equal(slotRetry.data.slots[0].attackCheck.roll, 10);
  await executeMobCommand({ type: "mob.attack.advance", commandId: "slot-2-attack", workflowMessageUuid: messageUuid,
    expectedRevision: sequence.revision, attackRollRequest: { roll: 40 } }, f.environment);
  sequence = f.messages.get(messageUuid).flags.witchIron.mobAttackSequence;
  await executeMobCommand({ type: "mob.attack.advance", commandId: "slot-2-response", workflowMessageUuid: messageUuid,
    expectedRevision: sequence.revision, responseRollRequest: { roll: 10 } }, f.environment);
  sequence = f.messages.get(messageUuid).flags.witchIron.mobAttackSequence;
  assert.equal(sequence.breachIndex, 1);
  assert.equal(sequence.slots[2].mode, "uncontested");
  assert.match(sequence.slots[1].combatWorkflowId, /^ChatMessage\./);
  assert.equal(f.messages.get(sequence.slots[1].combatWorkflowId).flags.witchIron.combatWorkflow.status, "awaitingCoverAndInitialLocation");
  await executeMobCommand({ type: "mob.attack.advance", commandId: "slot-3", workflowMessageUuid: messageUuid,
    expectedRevision: sequence.revision, attackRollRequest: { roll: 30 } }, f.environment);
  sequence = f.messages.get(messageUuid).flags.witchIron.mobAttackSequence;
  assert.equal(sequence.slots[2].state, "unblocked");
  assert.equal(sequence.slots[2].responseCheck, undefined);
  assert.match(sequence.slots[2].combatWorkflowId, /^ChatMessage\./);
  f.mob.system.mob.routed = true;
  await executeMobCommand({ type: "mob.attack.advance", commandId: "pause", workflowMessageUuid: messageUuid,
    expectedRevision: sequence.revision, attackRollRequest: { roll: 30 } }, f.environment);
  sequence = f.messages.get(messageUuid).flags.witchIron.mobAttackSequence;
  assert.equal(sequence.state, "needsGmRuling");

  f.mob.system.mob.routed = false;
  const second: any = await executeMobCommand({ type: "mob.attack.start", commandId: "start-2", mobActorUuid: f.mob.uuid,
    targetActorUuid: f.target.uuid, weaponItemId: "sword", expectedRevision: f.mob.system.mob.revision }, f.environment);
  f.mob.system.mob.bodies = 0;
  const cancelled: any = await executeMobCommand({ type: "mob.attack.advance", commandId: "zero",
    workflowMessageUuid: second.data.workflowMessageUuid, expectedRevision: 1, attackRollRequest: { roll: 30 } }, f.environment);
  assert.equal(cancelled.data.state, "cancelled");
  assert.equal(cancelled.data.slots.every((slot: any) => slot.state === "cancelled"), true);
});

test("Mob defenders reject anatomical Armor and defensive Armor Battle Wear", () => {
  const value = actor("armored");
  value.items.set("armor", { id: "armor", type: "armor", system: { equipped: true } });
  assert.throws(() => assertMobDefenderProtection(value, []), /Anatomical Armor/);
  value.items.delete("armor");
  assert.throws(() => assertMobDefenderProtection(value, [{ armorItemId: "armor", amount: 1 }]), /not legal/);
});

test("Mob Attack Checks and defender responses preserve separate owner permissions", async () => {
  const f = fixture();
  await executeMobCommand({ type: "mob.configure", commandId: "configure-permissions", actorUuid: f.mob.uuid,
    expectedRevision: 0, enabled: true, bodies: 20, steelStatId: "score", origin: { sourceType: "manual" } }, f.environment);
  f.mob.isOwner = false;
  f.target.isOwner = false;
  f.mob.testUserPermission = (userId: string) => userId === "mob-owner";
  f.target.testUserPermission = (userId: string) => userId === "defender-owner";
  f.setUser("mob-owner");
  const started: any = await executeMobCommand({ type: "mob.attack.start", commandId: "permission-start",
    mobActorUuid: f.mob.uuid, targetActorUuid: f.target.uuid, weaponItemId: "sword", expectedRevision: 1 }, f.environment);
  await executeMobCommand({ type: "mob.attack.advance", commandId: "permission-attack",
    workflowMessageUuid: started.data.workflowMessageUuid, expectedRevision: 1, attackRollRequest: { roll: 20 } }, f.environment);
  await assert.rejects(() => executeMobCommand({ type: "mob.attack.advance", commandId: "unauthorized-response",
    workflowMessageUuid: started.data.workflowMessageUuid, expectedRevision: 2, responseRollRequest: { roll: 30 } }, f.environment), /Owner permission/);
  f.setUser("defender-owner");
  const response: any = await executeMobCommand({ type: "mob.attack.advance", commandId: "authorized-response",
    workflowMessageUuid: started.data.workflowMessageUuid, expectedRevision: 2, responseRollRequest: { roll: 30 } }, f.environment);
  assert.equal(response.ok, true);
});

function setPath(target: any, path: string, value: unknown): void {
  const parts = path.split(".");
  let cursor = target;
  for (const part of parts.slice(0, -1)) cursor = cursor[part] ??= {};
  cursor[parts.at(-1)!] = value;
}
