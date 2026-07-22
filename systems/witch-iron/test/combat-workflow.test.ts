import assert from "node:assert/strict";
import test from "node:test";
import type { CombatWorkflowRecord, WitchIronCommand, WitchIronEvent } from "@witch-iron/contracts";
import { executeCombatCommand, legalActionsForWorkflow, workflowForMessage, type CombatWorkflowEnvironment } from "../src/combat-workflow.ts";
import { previewCheck } from "../src/check-builder.ts";
import { specificInjuryLocations } from "@witch-iron/rules";
import { HIT_LOCATIONS, type HitLocation } from "@witch-iron/contracts";

Object.assign(globalThis, {
  foundry: { utils: { escapeHTML: (value: string) => value.replaceAll("<", "&lt;").replaceAll(">", "&gt;") } },
  ChatMessage: { getSpeaker: () => ({}) },
});

function fixture() {
  let user = { id: "initiator-user", isGM: false };
  let clock = 1000;
  let nextId = 0;
  const events: WitchIronEvent[] = [];
  const messages = new Map<string, any>();
  const failures = { weapon: false, armor: false, condition: false, injury: false, message: false, compensation: false };

  const actor = (id: string, name: string, type: "descendant" | "npc", owner: string) => {
    const itemMap = new Map<string, any>();
    const items = {
      get: (itemId: string) => itemMap.get(itemId),
      set: (itemId: string, item: any) => itemMap.set(itemId, item),
      delete: (itemId: string) => itemMap.delete(itemId),
      values: () => itemMap.values(),
      get size() { return itemMap.size; },
      [Symbol.iterator]: () => itemMap.values(),
    };
    const value: any = {
      documentName: "Actor", uuid: `Actor.${id}`, id, name, type, items, flags: { witchIron: { braceReady: false } },
      get isOwner() { return user.isGM || user.id === owner; },
      system: type === "descendant"
        ? { abilities: { muscle: { value: 60, bonus: 5 }, robustness: { value: 50, bonus: 5 }, agility: { value: 50, bonus: 5 } }, luck: { value: 10, max: 10 }, conditions: [] }
        : { stats: { score: 40, damage: 4, weaponDamage: 2, soak: 3, armorValue: 1 }, conditions: [] },
      async update(changes: Record<string, any>) {
        if (failures.condition && "system.conditions" in changes) { failures.condition = false; throw new Error("condition update failed"); }
        if ("system.conditions" in changes) value.system.conditions = structuredClone(changes["system.conditions"]);
        if ("system.effects" in changes) value.system.effects = structuredClone(changes["system.effects"]);
        if ("system.luck.value" in changes) value.system.luck.value = changes["system.luck.value"];
      },
      async createEmbeddedDocuments(_type: string, data: any[]) {
        if (failures.injury) throw new Error("injury creation failed");
        return data.map((source, index) => {
          const item = makeItem(value, `injury-${items.size + index}`, source.name, source.type, source.system);
          items.set(item.id, item); return item;
        });
      },
      async deleteEmbeddedDocuments(_type: string, ids: string[]) {
        if (failures.compensation) throw new Error("injury compensation failed");
        ids.forEach((itemId) => items.delete(itemId));
      },
    };
    return value;
  };
  function makeItem(parent: any, id: string, name: string, type: string, system: any) {
    const value: any = { documentName: "Item", id, uuid: `${parent.uuid}.Item.${id}`, name, type, parent, system: structuredClone(system),
      async update(changes: Record<string, any>) {
        if ((type === "weapon" && failures.weapon) || (type === "armor" && failures.armor)) {
          if (type === "weapon") failures.weapon = false; else failures.armor = false;
          throw new Error(`${type} update failed`);
        }
        for (const [path, data] of Object.entries(changes)) {
          const parts = path.split(".").slice(1); let target = value.system;
          while (parts.length > 1) target = target[parts.shift()!]; target[parts[0]!] = data;
        }
      } };
    return value;
  }
  const initiator = actor("initiator", "Ada <Blade>", "descendant", "initiator-user");
  const opposition = actor("opposition", "Iron Warden", "npc", "opposition-user");
  const weaponData = { schemaVersion: 3, baseDamage: 6, wear: 1, equipped: true, range: 0, attackMode: "melee", checkStatId: "muscle", catalogId: "", configurationStatus: "configured", mechanicsSource: "explicit", traitIds: [], encumbrance: 0, description: "" };
  const armorData = { schemaVersion: 1, armorValue: 4, coveredLocations: ["torso", "head"], wearByLocation: { head: 0, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 }, equipped: true, traitIds: [], encumbrance: 0, description: "" };
  initiator.items.set("sword", makeItem(initiator, "sword", "Sword", "weapon", weaponData));
  opposition.items.set("axe", makeItem(opposition, "axe", "Axe", "weapon", { ...weaponData, baseDamage: 5, wear: 0, checkStatId: "score" }));
  opposition.items.set("coat", makeItem(opposition, "coat", "Iron Coat", "armor", armorData));
  opposition.items.set("vest", makeItem(opposition, "vest", "Iron Vest", "armor", { ...armorData, armorValue: 2 }));
  const actors = new Map([[initiator.uuid, initiator], [opposition.uuid, opposition]]);
  const env: CombatWorkflowEnvironment = {
    user: () => user,
    resolveActor: async (uuid) => actors.get(uuid) ?? null,
    resolveMessage: async (uuid) => messages.get(uuid) ?? null,
    async createMessage(data) {
      const uuid = `ChatMessage.${++nextId}`;
      const message: any = { documentName: "ChatMessage", uuid, content: data.content, flags: structuredClone((data as any).flags),
        async update(changes: Record<string, any>) {
          if (failures.message && changes["flags.witchIron.combatWorkflow"]?.status === "resolved") { failures.message = false; throw new Error("message update failed"); }
          if (changes["flags.witchIron.combatWorkflow"]) message.flags.witchIron.combatWorkflow = structuredClone(changes["flags.witchIron.combatWorkflow"]);
          if (changes.content) message.content = changes.content;
        } };
      messages.set(uuid, message); return message;
    },
    emit: (event) => events.push(event), createId: () => `id-${++nextId}`, now: () => ++clock, random: () => 0.5,
  };
  const execute = (command: WitchIronCommand) => executeCombatCommand(command as any, env);
  return { actors, env, events, execute, failures, initiator, messages, opposition, setUser(id: string, isGM = false) { user = { id, isGM }; } };
}

async function start(f: ReturnType<typeof fixture>, roll = 51) {
  const result = await f.execute({ type: "combat.start", commandId: "start", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword", rollRequest: { roll } });
  assert.equal(result.ok, true, result.error); return result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
}

async function respond(f: ReturnType<typeof fixture>, started: Awaited<ReturnType<typeof start>>, roll = 91) {
  f.setUser("opposition-user");
  const result = await f.execute({ type: "combat.respond", commandId: "respond", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", oppositionWeaponItemId: "axe", rollRequest: { roll } });
  assert.equal(result.ok, true); return result.data as CombatWorkflowRecord;
}

async function ready(f: ReturnType<typeof fixture>) {
  const started = await start(f); const response = await respond(f, started);
  f.setUser("opposition-user");
  let result = await f.execute({ type: "combat.chooseLocation", commandId: "location", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: response.revision, initialLocation: "torso" });
  assert.equal(result.ok, true); let record = result.data as CombatWorkflowRecord;
  f.setUser("initiator-user");
  result = await f.execute({ type: "combat.adjustLocation", commandId: "adjust", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, path: ["torso", "head"] });
  assert.equal(result.ok, true); record = result.data as CombatWorkflowRecord;
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "attack-wear", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, role: "attacker", weaponWear: 1 });
  assert.equal(result.ok, true); record = result.data as CombatWorkflowRecord;
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "armor-wear", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, role: "defender", armorWearAllocations: [{ armorItemId: "coat", amount: 1 }] });
  assert.equal(result.ok, true); return { started, record: result.data as CombatWorkflowRecord };
}

test("start creates a revision-one structured awaitingResponse workflow and immutable event", async () => {
  const f = fixture(); const value = await start(f);
  assert.equal(value.workflow.status, "awaitingResponse"); assert.equal(value.workflow.revision, 1);
  assert.equal(value.workflow.initiatorCheck.target, 60); assert.equal(value.workflow.initiator.actorName, "Ada <Blade>");
  assert.equal(f.events[0]?.type, "combat.workflowStarted"); assert.equal(Object.isFrozen(f.events[0]?.payload), true);
  assert.match(f.messages.get(value.workflowMessageUuid).content, /Ada &lt;Blade&gt;/);
});

test("immutable Check setup snapshots cross Foundry ChatMessage persistence as mutable transport data", async () => {
  const f = fixture();
  const context = { actorUuid: f.initiator.uuid, statId: "muscle" as const, purpose: "combat-initiation" as const,
    tags: ["physical", "visual", "melee"], targetActorUuid: f.opposition.uuid, weaponItemId: "sword", attackMode: "melee" as const, combatActionId: "weaponAttack" as const };
  const preview = previewCheck(f.initiator, context);
  const createMessage = f.env.createMessage;
  f.env.createMessage = async (data) => {
    const persistedContext = (data as any).flags.witchIron.combatWorkflow.checkSetups.initiator.context;
    persistedContext.actorUuid = persistedContext.actorUuid;
    return createMessage(data);
  };
  const result = await f.execute({ type: "combat.start", commandId: "immutable-setup", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword", attackMode: "melee",
    attackManeuvers: [], checkSetup: { sourceRevision: preview.sourceRevision,
      selectedModifierIds: preview.defaultModifierIds, selectedManeuverIds: [] }, rollRequest: { roll: 31 } });
  assert.equal(result.ok, true, result.error);
});

test("response resolves initiator victory, melee counter-injury, and combat ties for the initiator", async () => {
  let f = fixture(); let value = await start(f); let record = await respond(f, value, 91);
  assert.equal(record.actingAttacker, "initiator"); assert.equal(record.status, "awaitingLocation");
  f = fixture(); value = await start(f, 91); record = await respond(f, value, 31);
  assert.equal(record.actingAttacker, "opposition"); assert.equal(record.actingDefender, "initiator");
  f = fixture(); value = await start(f, 31); record = await respond(f, value, 31);
  assert.equal(record.status, "awaitingLocation"); assert.equal(record.actingAttacker, "initiator"); assert.equal(record.availableHits, 0);
});

test("modular attack and response maneuvers apply bonuses and enforce damage permissions", async () => {
  let f = fixture();
  let result = await f.execute({ type: "combat.start", commandId: "charge", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword",
    attackMode: "melee", attackManeuver: "charge", rollRequest: { roll: 31 } });
  assert.equal(result.ok, true, result.error);
  let started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  assert.equal(started.workflow.attack?.maneuver, "charge");
  assert.equal(started.workflow.initiatorCheck.hits, 5);
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.respond", commandId: "dodge", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuver: "giveGround", rollRequest: { roll: 11 } });
  assert.equal(result.ok, true, result.error);
  let record = result.data as CombatWorkflowRecord;
  assert.equal(record.response?.hitModifier, 2);
  assert.equal(record.response?.canCounterInjure, false);
  assert.equal(record.status, "resolved");
  assert.equal(record.avoidance?.maneuver, "giveGround");
  assert.match(record.avoidance?.movementInstruction ?? "", /10 feet/);

  f = fixture();
  result = await f.execute({ type: "combat.start", commandId: "ranged", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", attackMode: "ranged", rollRequest: { roll: 91 } });
  started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.respond", commandId: "illegal-melee", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuver: "melee", rollRequest: { roll: 31 } });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /identify its equipped Weapon/);
});

test("Weapon actions authoritatively supply attack fields and compatible maneuvers stack", async () => {
  let f = fixture();
  let result = await f.execute({ type: "combat.start", commandId: "stacked", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "agility", initiatorWeaponItemId: "sword", attackMode: "ranged",
    attackManeuvers: ["charge", "calledShot"], calledShot: { generalLocation: "head", specificLocationRoll: 5 }, rollRequest: { roll: 31 } });
  assert.equal(result.ok, true, result.error);
  let started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  assert.equal(started.workflow.initiator.statId, "muscle");
  assert.equal(started.workflow.attack?.mode, "melee");
  assert.deepEqual(started.workflow.attack?.maneuvers, ["charge", "calledShot"]);
  assert.equal(started.workflow.attack?.hitModifier, -2);
  assert.equal(started.workflow.initiatorCheck.hits, 1);
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.respond", commandId: "stacked-dodge", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "muscle", responseManeuver: "melee", responseManeuvers: ["giveGround"], rollRequest: { roll: 31 } });
  assert.equal(result.ok, true, result.error);
  const record = result.data as CombatWorkflowRecord;
  assert.equal(record.opposition.statId, "score");
  assert.deepEqual(record.response?.maneuvers, ["dodge", "giveGround"]);
  assert.equal(record.response?.hitModifier, 2);

  f = fixture(); started = await start(f); f.setUser("opposition-user");
  result = await f.execute({ type: "combat.respond", commandId: "bad-dodge", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuver: "lightFoot", responseManeuvers: ["brace"], rollRequest: { roll: 31 } });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /not applicable/);
});

test("ambiguous or unsupported Weapon mechanics fail closed before a combat record is created", async () => {
  let f = fixture();
  f.initiator.items.get("sword").system.configurationStatus = "needsConfiguration";
  let result = await f.execute({ type: "combat.start", commandId: "ambiguous-weapon", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword", attackManeuvers: [], rollRequest: { roll: 31 } });
  assert.equal(result.ok, false); assert.match(result.error ?? "", /needs its Attack Type/); assert.equal(f.messages.size, 0);
  f = fixture(); f.initiator.items.get("sword").system.traitIds = ["reload:1"];
  result = await f.execute({ type: "combat.start", commandId: "unsupported-quality", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword", attackManeuvers: [], rollRequest: { roll: 31 } });
  assert.equal(result.ok, false); assert.match(result.error ?? "", /unsupported Weapon qualities/); assert.equal(f.messages.size, 0);
});

test("server-read Weapon qualities affect Checks, response legality, area targeting, damage, and Battle Wear", async () => {
  let f = fixture();
  const sword = f.initiator.items.get("sword");
  sword.system.traitIds = ["accurate:2", "brutal:3", "area:1", "meteoric-iron"];
  let result = await f.execute({ type: "combat.start", commandId: "quality-attack", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "agility", initiatorWeaponItemId: "sword", attackMode: "ranged",
    attackManeuvers: [], rollRequest: { roll: 31 } });
  assert.equal(result.ok, true, result.error);
  let started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  assert.equal(started.workflow.initiatorCheck.hits, 5);
  assert.equal(started.workflow.attack?.area, true);
  assert.deepEqual(started.workflow.initiator.weaponTraitIds, ["accurate:2", "brutal:3", "area:1", "meteoric-iron"]);
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.respond", commandId: "quality-dodge", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuver: "dodge", responseManeuvers: [], rollRequest: { roll: 91 } });
  assert.equal(result.ok, true, result.error); let record = result.data as CombatWorkflowRecord;
  assert.equal(record.status, "awaitingBattleWear"); assert.equal(record.location?.final, "torso");
  f.setUser("initiator-user");
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "meteoric-wear", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "attacker", weaponWear: 1 });
  assert.equal(result.ok, false); assert.match(result.error ?? "", /cannot be damaged for Battle Wear/);

  f = fixture(); f.initiator.items.get("sword").system.attackMode = "ranged";
  result = await f.execute({ type: "combat.start", commandId: "ranged-weapon", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword", attackManeuvers: [], rollRequest: { roll: 31 } });
  started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.respond", commandId: "no-shield", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", oppositionWeaponItemId: "axe", responseManeuver: "melee", responseManeuvers: [], rollRequest: { roll: 31 } });
  assert.equal(result.ok, false); assert.match(result.error ?? "", /Shield Weapon/);
  f.opposition.items.get("axe").system.traitIds = ["shield:1", "defend:2"];
  result = await f.execute({ type: "combat.respond", commandId: "shield-defense", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "muscle", oppositionWeaponItemId: "axe", responseManeuver: "melee", responseManeuvers: [], rollRequest: { roll: 31 } });
  assert.equal(result.ok, true, result.error); record = result.data as CombatWorkflowRecord;
  assert.equal(record.oppositionCheck?.hits, 5); assert.deepEqual(record.opposition.weaponTraitIds, ["shield:1", "defend:2"]);
});

async function resolveQualityCombat(attackTraits: string[], defenseTraits: string[] = []) {
  const f = fixture();
  f.initiator.items.get("sword").system.traitIds = attackTraits;
  f.opposition.items.get("axe").system.traitIds = defenseTraits;
  let result = await f.execute({ type: "combat.start", commandId: "quality-resolution-start", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword",
    attackManeuvers: [], rollRequest: { roll: 31 } });
  assert.equal(result.ok, true, result.error);
  const started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.respond", commandId: "quality-resolution-response", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", oppositionWeaponItemId: "axe", responseManeuver: "melee",
    responseManeuvers: [], rollRequest: { roll: 91 } });
  assert.equal(result.ok, true, result.error); let record = result.data as CombatWorkflowRecord;
  result = await f.execute({ type: "combat.chooseLocation", commandId: "quality-resolution-location", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, initialLocation: "torso" });
  assert.equal(result.ok, true, result.error); record = result.data as CombatWorkflowRecord;
  f.setUser("initiator-user");
  result = await f.execute({ type: "combat.adjustLocation", commandId: "quality-resolution-adjustment", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, path: ["torso"] });
  assert.equal(result.ok, true, result.error); record = result.data as CombatWorkflowRecord;
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "quality-resolution-weapon", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "attacker", weaponWear: 0 });
  assert.equal(result.ok, true, result.error); record = result.data as CombatWorkflowRecord;
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "quality-resolution-armor", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "defender", armorWearAllocations: [] });
  assert.equal(result.ok, true, result.error); record = result.data as CombatWorkflowRecord;
  f.setUser("gm", true);
  result = await f.execute({ type: "combat.resolve", commandId: "quality-resolution-resolve", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, injuryRollRequest: { specificLocationRoll: 3 } });
  assert.equal(result.ok, true, result.error);
  return result.data as any;
}

test("Brutal, Shield, and Superficial apply their exact rulebook values to final damage", async () => {
  const baseline = await resolveQualityCombat([]);
  assert.equal(baseline.weaponQualityDamage, 0);
  assert.equal(baseline.weaponShieldArmor, 0);
  assert.equal(baseline.armorEffectiveSoak, 7);
  assert.equal(baseline.finalDamage, 8);

  const brutal = await resolveQualityCombat(["brutal:3"]);
  assert.equal(brutal.weaponQualityDamage, 3);
  assert.equal(brutal.finalDamage, baseline.finalDamage + 3);

  const shield = await resolveQualityCombat([], ["shield:2"]);
  assert.equal(shield.weaponShieldArmor, 2);
  assert.equal(shield.armorEffectiveSoak, baseline.armorEffectiveSoak + 2);
  assert.equal(shield.finalDamage, baseline.finalDamage - 2);

  const superficial = await resolveQualityCombat(["superficial"]);
  assert.equal(superficial.armorEffectiveSoak, baseline.armorEffectiveSoak * 2);
  assert.equal(superficial.finalDamage, 1);
});

test("Brace is unavailable until the responding Actor has a readied defensive stance", async () => {
  const f = fixture(); const started = await start(f); f.setUser("opposition-user");
  let result = await f.execute({ type: "combat.respond", commandId: "unreadied-brace", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", oppositionWeaponItemId: "axe", responseManeuver: "melee", responseManeuvers: ["brace"], rollRequest: { roll: 31 } });
  assert.equal(result.ok, false); assert.match(result.error ?? "", /readied defensive stance/);
  f.opposition.flags.witchIron.braceReady = true;
  result = await f.execute({ type: "combat.respond", commandId: "readied-brace", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "muscle", oppositionWeaponItemId: "axe", responseManeuver: "melee", responseManeuvers: ["brace"], rollRequest: { roll: 31 } });
  assert.equal(result.ok, true, result.error); assert.deepEqual((result.data as CombatWorkflowRecord).response?.maneuvers, ["melee", "brace"]);
});

test("Area attacks reject Called Shot before rolling", async () => {
  const f = fixture(); f.initiator.items.get("sword").system.traitIds = ["area:1"];
  const result = await f.execute({ type: "combat.start", commandId: "area-called-shot", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword", attackManeuvers: ["calledShot"],
    calledShot: { generalLocation: "head", specificLocationRoll: 5 }, rollRequest: { roll: 31 } });
  assert.equal(result.ok, false); assert.match(result.error ?? "", /Area attacks cannot make a Called Shot/); assert.equal(f.messages.size, 0);
});

test("Called Shot applies its penalty, bypasses defender location choice, and forces the named Injury table", async () => {
  const f = fixture();
  let result = await f.execute({ type: "combat.start", commandId: "called-shot", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword",
    attackMode: "melee", attackManeuver: "calledShot", calledShot: { generalLocation: "head", specificLocationRoll: 5 }, rollRequest: { roll: 11 } });
  assert.equal(result.ok, true, result.error);
  const started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  assert.equal(started.workflow.attack?.hitModifier, -4);
  assert.equal(started.workflow.attack?.calledShot?.specificLocationLabel, "Left Eye");
  assert.equal(started.workflow.attack?.calledShot?.targetId, "head.eye.left");
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.respond", commandId: "called-response", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuver: "dodge", rollRequest: { roll: 91 } });
  let record = result.data as CombatWorkflowRecord;
  assert.equal(record.status, "awaitingBattleWear");
  assert.deepEqual(record.location, { initial: "head", path: ["head"], final: "head", hitsSpent: 0, hitsRemaining: record.availableHits });
  f.setUser("initiator-user");
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "called-weapon", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "attacker", weaponWear: 0 }); record = result.data as CombatWorkflowRecord;
  f.setUser("opposition-user");
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "called-armor", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "defender", armorWearAllocations: [] }); record = result.data as CombatWorkflowRecord;
  f.setUser("gm", true);
  result = await f.execute({ type: "combat.resolve", commandId: "called-resolve", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, injuryRollRequest: { specificLocationRoll: 1 } });
  assert.equal(result.ok, true, result.error);
  assert.equal((result.data as any).injury.specificLocationLabel, "Left Eye");
});

test("all 27 canonical Called Shot targets preserve side labels, force their table, and apply −4 Hits once", async () => {
  const targets: Array<{ location: HitLocation; roll: number; label: string }> = [];
  for (const location of HIT_LOCATIONS) {
    const seen = new Set<string>();
    specificInjuryLocations(location).forEach((label, index) => { if (!seen.has(label)) { seen.add(label); targets.push({ location, roll: index + 1, label }); } });
  }
  assert.equal(targets.length, 27);
  for (const target of targets) {
    const f = fixture();
    let result = await f.execute({ type: "combat.start", commandId: `start-${target.location}-${target.roll}`, initiatorActorUuid: f.initiator.uuid,
      oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword", attackMode: "melee", attackManeuver: "calledShot",
      calledShot: { generalLocation: target.location, specificLocationRoll: target.roll }, rollRequest: { roll: 11 } });
    const started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
    assert.equal(started.workflow.initiatorCheck.hits, 2, target.label);
    assert.equal(started.workflow.attack?.calledShot?.specificLocationLabel, target.label);
    f.setUser("opposition-user");
    result = await f.execute({ type: "combat.respond", commandId: `respond-${target.location}-${target.roll}`, workflowMessageUuid: started.workflowMessageUuid,
      expectedRevision: 1, oppositionStatId: "score", responseManeuver: "dodge", rollRequest: { roll: 91 } });
    let record = result.data as CombatWorkflowRecord; assert.equal(record.status, "awaitingBattleWear", target.label);
    f.setUser("initiator-user"); result = await f.execute({ type: "combat.commitBattleWear", commandId: `weapon-${target.location}-${target.roll}`,
      workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, role: "attacker", weaponWear: 0 }); record = result.data as CombatWorkflowRecord;
    f.setUser("opposition-user"); result = await f.execute({ type: "combat.commitBattleWear", commandId: `armor-${target.location}-${target.roll}`,
      workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, role: "defender", armorWearAllocations: [] }); record = result.data as CombatWorkflowRecord;
    f.setUser("gm", true); result = await f.execute({ type: "combat.resolve", commandId: `resolve-${target.location}-${target.roll}`,
      workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, injuryRollRequest: { specificLocationRoll: target.roll === 1 ? 10 : 1 } });
    assert.equal(result.ok, true, result.error); assert.equal((result.data as any).injury.specificLocationLabel, target.label);
  }
});

test("an avoided attack remains right-click editable and can reopen into a landed hit", async () => {
  const f = fixture(); const started = await start(f, 91);
  f.setUser("opposition-user");
  let result = await f.execute({ type: "combat.respond", commandId: "light-foot", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuver: "lightFoot", rollRequest: { roll: 31 } });
  let record = result.data as CombatWorkflowRecord;
  assert.equal(record.status, "resolved"); assert.ok(record.avoidance);
  f.setUser("initiator-user");
  result = await f.execute({ type: "combat.editCheck", commandId: "edit-avoided", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "initiator", roll: 11 });
  assert.equal(result.ok, true, result.error);
  record = result.data as CombatWorkflowRecord;
  assert.equal(record.status, "awaitingLocation"); assert.equal(record.avoidance, undefined);
});

test("owned opposed Checks can be edited or rerolled and recalculate the synchronized Quarrel", async () => {
  const f = fixture(); const started = await start(f, 31); const response = await respond(f, started, 91);
  f.setUser("initiator-user");
  let result = await f.execute({ type: "combat.editCheck", commandId: "edit-check", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, role: "initiator", roll: 11, modifiedTarget: 70, hitModifier: 2, reverse: false, luckModifier: 0 });
  assert.equal(result.ok, true, result.error);
  let record = result.data as CombatWorkflowRecord;
  assert.equal(record.initiatorCheck.roll, 11); assert.equal(record.initiatorCheck.modifiedTarget, 70); assert.equal(record.initiatorCheck.hits, 8);
  assert.deepEqual(record.checkEdits?.initiator?.originalCheck, response.initiatorCheck);
  assert.deepEqual({ ...record.checkEdits?.initiator, originalCheck: undefined }, { originalCheck: undefined, luckSpent: 0, luckModifier: 0, hitModifier: 2, rerolls: 0, updatedByUserId: "initiator-user" });
  assert.equal(record.quarrel?.netHits, 13); assert.equal(record.status, "awaitingLocation");
  const denied = await f.execute({ type: "combat.editCheck", commandId: "wrong-owner", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "opposition", roll: 20 });
  assert.equal(denied.ok, false);
  result = await f.execute({ type: "combat.editCheck", commandId: "reroll", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "initiator", reroll: true, modifiedTarget: 70, hitModifier: 2, luckModifier: 0 });
  assert.equal(result.ok, true, result.error); record = result.data as CombatWorkflowRecord;
  assert.equal(record.checkEdits?.initiator?.rerolls, 1);
  assert.equal(f.events.at(-1)?.type, "combat.checkEdited");
  result = await f.execute({ type: "combat.editCheck", commandId: "reset-check", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "initiator", reset: true });
  assert.equal(result.ok, true, result.error); record = result.data as CombatWorkflowRecord;
  assert.deepEqual(record.initiatorCheck, response.initiatorCheck);
  assert.equal(record.checkEdits?.initiator, undefined);
});

test("post-roll edits preserve assembled Maneuver Hits and treat editor +Hits as additional", async () => {
  const f = fixture();
  const context = { actorUuid: f.initiator.uuid, statId: "muscle" as const, purpose: "combat-initiation" as const,
    tags: ["physical", "visual", "melee"], targetActorUuid: f.opposition.uuid, weaponItemId: "sword", attackMode: "melee" as const, combatActionId: "weaponAttack" as const };
  const preview = previewCheck(f.initiator, context);
  let result = await f.execute({ type: "combat.start", commandId: "charge-edit-start", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword", attackMode: "melee",
    attackManeuver: "charge", checkSetup: { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds,
      selectedManeuverId: "charge" }, rollRequest: { roll: 91 } });
  const started = result.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  assert.equal(started.workflow.initiatorCheck.hits, -3);
  result = await f.execute({ type: "combat.editCheck", commandId: "charge-edit-target", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: started.workflow.revision, role: "initiator", roll: 91, modifiedTarget: 100, hitModifier: 0 });
  assert.equal(result.ok, true, result.error);
  const record = result.data as CombatWorkflowRecord;
  assert.equal(record.initiatorCheck.naturalHits, 9);
  assert.equal(record.initiatorCheck.hits, 11);
  assert.equal(record.initiatorCheck.setup?.hitsDelta, 2);
  assert.equal(record.checkEdits?.initiator?.hitModifier, 0);
});

test("combat Check Luck is capped, debited, refundable, and applied after Reverse", async () => {
  const f = fixture(); const started = await start(f, 63); const response = await respond(f, started, 91);
  f.setUser("initiator-user");
  let result = await f.execute({ type: "combat.editCheck", commandId: "lucky-check", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, role: "initiator", roll: 63, reverse: true, luckModifier: 2, hitModifier: 3 });
  assert.equal(result.ok, true, result.error);
  let record = result.data as CombatWorkflowRecord;
  assert.equal(record.initiatorCheck.roll, 38);
  assert.equal(record.initiatorCheck.hits, 6);
  assert.equal(record.checkEdits?.initiator?.luckSpent, 2);
  assert.equal(f.initiator.system.luck.value, 8);
  result = await f.execute({ type: "combat.editCheck", commandId: "refund-luck", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "initiator", roll: 63, reverse: true, luckModifier: 0, hitModifier: 3 });
  assert.equal(result.ok, true, result.error);
  record = result.data as CombatWorkflowRecord;
  assert.equal(record.initiatorCheck.roll, 36);
  assert.equal(f.initiator.system.luck.value, 10);
  result = await f.execute({ type: "combat.editCheck", commandId: "overspend-luck", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, role: "initiator", luckModifier: 11 });
  assert.equal(result.ok, false);
  assert.equal(f.initiator.system.luck.value, 10);
});

test("Weapon selection supports explicit, automatic, ambiguous, and unarmed participants", async () => {
  let f = fixture();
  let result = await f.execute({ type: "combat.start", commandId: "auto", initiatorActorUuid: f.initiator.uuid, oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", rollRequest: { roll: 31 } });
  assert.equal((result.data as any).workflow.initiator.weaponItemId, "sword");
  f = fixture();
  const original = f.initiator.items.get("sword");
  const second = { ...original, id: "sword-2", uuid: `${f.initiator.uuid}.Item.sword-2`, parent: f.initiator, system: structuredClone(original.system) };
  f.initiator.items.set(second.id, second);
  result = await f.execute({ type: "combat.start", commandId: "ambiguous", initiatorActorUuid: f.initiator.uuid, oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", rollRequest: { roll: 31 } });
  assert.match(result.error ?? "", /Multiple equipped Weapons/);
  f = fixture(); f.initiator.items.delete("sword");
  result = await f.execute({ type: "combat.start", commandId: "unarmed", initiatorActorUuid: f.initiator.uuid, oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", rollRequest: { roll: 31 } });
  assert.equal((result.data as any).workflow.initiator.weaponItemId, undefined);
});

test("Actor-backed targets ignore caller tampering and invalid responders cannot mutate", async () => {
  const f = fixture(); const value = await start(f);
  f.setUser("intruder");
  const denied = await f.execute({ type: "combat.respond", commandId: "bad", workflowMessageUuid: value.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", rollRequest: { roll: 20, target: 100 } as any });
  assert.equal(denied.ok, false); assert.equal((await workflowForMessage(f.env, value.workflowMessageUuid))?.revision, 1);
  f.setUser("opposition-user");
  const response = await f.execute({ type: "combat.respond", commandId: "good", workflowMessageUuid: value.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuver: "dodge", rollRequest: { roll: 20, target: 100 } as any });
  assert.equal((response.data as CombatWorkflowRecord).oppositionCheck?.target, 40);
});

test("optimistic concurrency and every illegal phase transition reject without mutation", async () => {
  const f = fixture(); const value = await start(f); f.setUser("opposition-user");
  const stale = await f.execute({ type: "combat.respond", commandId: "stale", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: 0, oppositionStatId: "score" });
  const wrong = await f.execute({ type: "combat.chooseLocation", commandId: "wrong", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: 1, initialLocation: "head" });
  assert.match(stale.error ?? "", /Stale/); assert.match(wrong.error ?? "", /requires awaitingLocation/);
  assert.equal((await workflowForMessage(f.env, value.workflowMessageUuid))?.revision, 1);
});

test("a zero-Net-Hit combat tie proceeds directly to location selection", async () => {
  const f = fixture(); const value = await start(f, 31); const tied = await respond(f, value, 31);
  assert.equal(tied.status, "awaitingLocation"); assert.equal(tied.availableHits, 0);
  f.setUser("opposition-user");
  const location = await f.execute({ type: "combat.chooseLocation", commandId: "tie-location", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: tied.revision, initialLocation: "head" });
  assert.equal(location.ok, true, location.error);
});

test("location adjustment validates one-element, adjacency, origin, and available Hits", async () => {
  const f = fixture(); const value = await start(f); const response = await respond(f, value); f.setUser("opposition-user");
  let result = await f.execute({ type: "combat.chooseLocation", commandId: "loc", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: response.revision, initialLocation: "leftArm" });
  const chosen = result.data as CombatWorkflowRecord; f.setUser("initiator-user");
  assert.equal(chosen.status, "awaitingAdjustment");
  assert.match(f.messages.get(value.workflowMessageUuid).content, /ATTACKER ADJUSTS THE HIT LOCATION/);
  for (const path of [["torso"], ["leftArm", "head"], ["leftArm", "torso", "head", "torso", "head", "torso", "head"]] as any[]) {
    result = await f.execute({ type: "combat.adjustLocation", commandId: "bad", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: chosen.revision, path });
    assert.equal(result.ok, false);
  }
  result = await f.execute({ type: "combat.adjustLocation", commandId: "good", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: chosen.revision, path: ["leftArm"] });
  assert.equal(result.ok, true); assert.equal((result.data as CombatWorkflowRecord).location?.hitsSpent, 0);
});

test("the acting defender may choose every canonical general Hit Location", async () => {
  for (const location of ["head", "torso", "leftArm", "rightArm", "leftLeg", "rightLeg"] as const) {
    const f = fixture(); const value = await start(f); const response = await respond(f, value); f.setUser("opposition-user");
    const result = await f.execute({ type: "combat.chooseLocation", commandId: location, workflowMessageUuid: value.workflowMessageUuid, expectedRevision: response.revision, initialLocation: location });
    assert.equal((result.data as CombatWorkflowRecord).location?.initial, location);
  }
});

test("Battle Wear commitments validate role, durability, coverage, duplicates, and explicit zero", async () => {
  const f = fixture(); const { started, record } = await ready(f);
  assert.equal(record.status, "readyToResolve"); assert.equal(record.battleWear?.defender?.armorWearAllocations[0]?.amount, 1);
  const f2 = fixture(); const s2 = await start(f2); const r2 = await respond(f2, s2); f2.setUser("opposition-user");
  let result = await f2.execute({ type: "combat.chooseLocation", commandId: "loc", workflowMessageUuid: s2.workflowMessageUuid, expectedRevision: r2.revision, initialLocation: "torso" });
  let state = result.data as CombatWorkflowRecord; f2.setUser("initiator-user");
  result = await f2.execute({ type: "combat.adjustLocation", commandId: "adj", workflowMessageUuid: s2.workflowMessageUuid, expectedRevision: state.revision, path: ["torso"] }); state = result.data as CombatWorkflowRecord;
  result = await f2.execute({ type: "combat.commitBattleWear", commandId: "zero", workflowMessageUuid: s2.workflowMessageUuid, expectedRevision: state.revision, role: "attacker", weaponWear: 0 });
  assert.equal(result.ok, true); state = result.data as CombatWorkflowRecord; f2.setUser("opposition-user");
  const duplicate = await f2.execute({ type: "combat.commitBattleWear", commandId: "dup", workflowMessageUuid: s2.workflowMessageUuid, expectedRevision: state.revision, role: "defender", armorWearAllocations: [{ armorItemId: "coat", amount: 1 }, { armorItemId: "coat", amount: 1 }] });
  assert.match(duplicate.error ?? "", /Duplicate/);
  const coat = f2.opposition.items.get("coat");
  coat.system.coveredLocations = ["head"];
  const uncovered = await f2.execute({ type: "combat.commitBattleWear", commandId: "uncovered", workflowMessageUuid: s2.workflowMessageUuid, expectedRevision: state.revision, role: "defender", armorWearAllocations: [{ armorItemId: "coat", amount: 1 }] });
  assert.match(uncovered.error ?? "", /does not cover/);
  coat.system.coveredLocations = ["torso"]; coat.system.equipped = false;
  const unequipped = await f2.execute({ type: "combat.commitBattleWear", commandId: "unequipped", workflowMessageUuid: s2.workflowMessageUuid, expectedRevision: state.revision, role: "defender", armorWearAllocations: [{ armorItemId: "coat", amount: 1 }] });
  assert.match(unequipped.error ?? "", /not equipped/);
  coat.system.equipped = true;
  const excess = await f2.execute({ type: "combat.commitBattleWear", commandId: "excess", workflowMessageUuid: s2.workflowMessageUuid, expectedRevision: state.revision, role: "defender", armorWearAllocations: [{ armorItemId: "coat", amount: 5 }] });
  assert.match(excess.error ?? "", /exceeds remaining/);
  const multiple = await f2.execute({ type: "combat.commitBattleWear", commandId: "multiple", workflowMessageUuid: s2.workflowMessageUuid, expectedRevision: state.revision, role: "defender", armorWearAllocations: [{ armorItemId: "coat", amount: 1 }, { armorItemId: "vest", amount: 1 }] });
  assert.equal(multiple.ok, true);
});

test("GM resolution persists Wear, Injury, Conditions and is idempotent", async () => {
  const f = fixture(); const { started, record } = await ready(f); f.setUser("gm", true);
  const result = await f.execute({ type: "combat.resolve", commandId: "resolve", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, armorWearRolls: [1], injuryRollRequest: { specificLocationRoll: 1 } });
  assert.equal(result.ok, true); const resolution: any = result.data;
  assert.equal(f.initiator.items.get("sword").system.wear, 2); assert.equal(f.opposition.items.get("coat").system.wearByLocation.head, 1);
  assert.ok(resolution.injuryItemUuid); assert.ok([...f.opposition.items.values()].some((item: any) => item.type === "injury"));
  assert.match(f.messages.get(started.workflowMessageUuid).content, /data-wi-injury-uuid=/);
  assert.ok(f.messages.get(started.workflowMessageUuid).content.includes(resolution.injury.name));
  assert.equal(f.opposition.items.get("axe").system.wear, 0);
  assert.ok(f.opposition.system.conditions.length > 0); assert.equal(f.events.at(-1)?.type, "combat.resolved");
  const repeat = await f.execute({ type: "combat.resolve", commandId: "retry", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, armorWearRolls: [6] });
  assert.equal(repeat.ok, true); assert.equal(f.initiator.items.get("sword").system.wear, 2);
  assert.equal([...f.opposition.items.values()].filter((item: any) => item.type === "injury").length, 1);
});

test("when opposition wins it uses and wears only its own selected Weapon", async () => {
  const f = fixture(); const started = await start(f, 91); const response = await respond(f, started, 31);
  assert.equal(response.actingAttacker, "opposition");
  f.setUser("initiator-user");
  let result = await f.execute({ type: "combat.chooseLocation", commandId: "loc", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: response.revision, initialLocation: "torso" });
  let record = result.data as CombatWorkflowRecord; f.setUser("opposition-user");
  result = await f.execute({ type: "combat.adjustLocation", commandId: "path", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, path: ["torso"] }); record = result.data as CombatWorkflowRecord;
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "axe-wear", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, role: "attacker", weaponWear: 1 }); record = result.data as CombatWorkflowRecord;
  f.setUser("initiator-user");
  result = await f.execute({ type: "combat.commitBattleWear", commandId: "no-armor", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, role: "defender", armorWearAllocations: [] }); record = result.data as CombatWorkflowRecord;
  f.setUser("gm", true);
  result = await f.execute({ type: "combat.resolve", commandId: "reverse-resolve", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, armorWearRolls: [], injuryRollRequest: { specificLocationRoll: 2 } });
  assert.equal(result.ok, true); assert.equal(f.opposition.items.get("axe").system.wear, 1); assert.equal(f.initiator.items.get("sword").system.wear, 1);
});

test("a deflected result still persists committed Wear without Injury or Conditions", async () => {
  const f = fixture(); f.opposition.system.stats.soak = 50;
  const { started, record } = await ready(f); f.setUser("gm", true);
  const result = await f.execute({ type: "combat.resolve", commandId: "deflect", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, armorWearRolls: [6] });
  assert.equal(result.ok, true); assert.equal((result.data as any).finalDamage, 0);
  assert.equal(f.initiator.items.get("sword").system.wear, 2);
  assert.equal(f.opposition.items.get("coat").system.wearByLocation.head, 1);
  assert.equal([...f.opposition.items.values()].filter((item: any) => item.type === "injury").length, 0);
  assert.deepEqual(f.opposition.system.conditions, []);
});

test("resolution validates rolls before mutation and compensates update failures", async () => {
  let f = fixture(); let value = await ready(f); f.setUser("gm", true);
  const invalid = await f.execute({ type: "combat.resolve", commandId: "invalid", workflowMessageUuid: value.started.workflowMessageUuid, expectedRevision: value.record.revision, armorWearRolls: [7] });
  assert.equal(invalid.ok, false); assert.equal(f.initiator.items.get("sword").system.wear, 1);
  f = fixture(); value = await ready(f); f.setUser("gm", true); f.failures.armor = true;
  const failed = await f.execute({ type: "combat.resolve", commandId: "failed", workflowMessageUuid: value.started.workflowMessageUuid, expectedRevision: value.record.revision, armorWearRolls: [1] });
  assert.equal(failed.ok, false); assert.equal((failed.data as any).compensationSucceeded, true);
  assert.equal(f.events.some((event) => event.type === "combat.resolved"), false);
  assert.equal((await workflowForMessage(f.env, value.started.workflowMessageUuid))?.status, "readyToResolve");
});

test("compensated combat retries reuse the persisted authoritative randomness receipt", async () => {
  const f = fixture(); const value = await ready(f); f.setUser("gm", true); f.failures.armor = true;
  const command = { type: "combat.resolve" as const, commandId: "same-retry", workflowMessageUuid: value.started.workflowMessageUuid, expectedRevision: value.record.revision, armorWearRolls: [2] };
  const failed = await f.execute(command);
  assert.equal(failed.ok, false);
  const afterFailure = await workflowForMessage(f.env, value.started.workflowMessageUuid);
  assert.equal(afterFailure?.resolutionReceipt?.commandId, "same-retry");
  const originalReceipt = structuredClone(afterFailure?.resolutionReceipt);
  f.env.random = () => 0.99;
  const retried = await f.execute(command);
  assert.equal(retried.ok, true, retried.error);
  const resolved = await workflowForMessage(f.env, value.started.workflowMessageUuid);
  assert.deepEqual(resolved?.resolutionReceipt, originalReceipt);
});

test("Injury and Condition failures compensate; failed compensation records recovery details", async () => {
  for (const kind of ["weapon", "injury", "condition", "message"] as const) {
    const f = fixture(); const value = await ready(f); f.setUser("gm", true); f.failures[kind] = true;
    const failed = await f.execute({ type: "combat.resolve", commandId: kind, workflowMessageUuid: value.started.workflowMessageUuid, expectedRevision: value.record.revision, armorWearRolls: [1] });
    assert.equal(failed.ok, false); assert.equal((failed.data as any).compensationSucceeded, true);
    assert.equal(f.initiator.items.get("sword").system.wear, 1);
    assert.equal(f.opposition.items.get("coat").system.wearByLocation.head, 0);
  }
  const f = fixture(); const value = await ready(f); f.setUser("gm", true);
  f.failures.condition = true; f.failures.compensation = true;
  const failed = await f.execute({ type: "combat.resolve", commandId: "recovery", workflowMessageUuid: value.started.workflowMessageUuid, expectedRevision: value.record.revision, armorWearRolls: [1] });
  assert.equal((failed.data as any).compensationSucceeded, false);
  assert.ok((failed.data as any).recovery.failedCompensations.length > 0);
});

test("cancellation permissions, terminal rejection, workflow lookup, and legal actions", async () => {
  const f = fixture(); const value = await start(f);
  assert.deepEqual(await legalActionsForWorkflow(f.env, value.workflowMessageUuid), ["combat.editCheck", "combat.cancel"]);
  f.setUser("intruder"); const denied = await f.execute({ type: "combat.cancel", commandId: "bad", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: 1 });
  assert.equal(denied.ok, false); f.setUser("initiator-user");
  const cancelled = await f.execute({ type: "combat.cancel", commandId: "cancel", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: 1, reason: "Withdraw" });
  assert.equal(cancelled.ok, true); const terminal = await f.execute({ type: "combat.cancel", commandId: "again", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: 2 });
  assert.match(terminal.error ?? "", /cancelled/); const snapshot = await workflowForMessage(f.env, value.workflowMessageUuid);
  assert.equal(Object.isFrozen(snapshot), true); assert.equal(snapshot?.status, "cancelled");
});

test("every successful workflow transition emits a deeply immutable structured event", async () => {
  const f = fixture(); await ready(f);
  assert.deepEqual(f.events.map((event) => event.type), [
    "combat.workflowStarted", "combat.responseRecorded", "combat.locationChosen",
    "combat.locationAdjusted", "combat.battleWearCommitted", "combat.battleWearCommitted",
  ]);
  for (const event of f.events) {
    assert.equal(event.contractVersion, "0.7.0");
    assert.equal(Object.isFrozen(event), true);
    assert.equal(Object.isFrozen(event.payload), true);
    assert.ok(event.workflowId); assert.ok(event.workflowMessageUuid); assert.ok(event.revision);
  }
});
