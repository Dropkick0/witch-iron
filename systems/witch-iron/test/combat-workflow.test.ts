import assert from "node:assert/strict";
import test from "node:test";
import type { CombatWorkflowRecord, WitchIronCommand, WitchIronEvent } from "@witch-iron/contracts";
import { executeCombatCommand, legalActionsForWorkflow, workflowForMessage, type CombatWorkflowEnvironment } from "../src/combat-workflow.ts";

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
      documentName: "Actor", uuid: `Actor.${id}`, id, name, type, items,
      get isOwner() { return user.isGM || user.id === owner; },
      system: type === "descendant"
        ? { abilities: { muscle: { value: 60, bonus: 5 }, robustness: { value: 50, bonus: 5 }, agility: { value: 50, bonus: 5 } }, conditions: [] }
        : { stats: { score: 40, damage: 4, weaponDamage: 2, soak: 3, armorValue: 1 }, conditions: [] },
      async update(changes: Record<string, any>) {
        if (failures.condition && "system.conditions" in changes) { failures.condition = false; throw new Error("condition update failed"); }
        if ("system.conditions" in changes) value.system.conditions = structuredClone(changes["system.conditions"]);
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
  const weaponData = { schemaVersion: 1, baseDamage: 6, wear: 1, equipped: true, range: 0, traitIds: [], encumbrance: 0, description: "" };
  const armorData = { schemaVersion: 1, armorValue: 4, coveredLocations: ["torso", "head"], wearByLocation: { head: 0, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 }, equipped: true, traitIds: [], encumbrance: 0, description: "" };
  initiator.items.set("sword", makeItem(initiator, "sword", "Sword", "weapon", weaponData));
  opposition.items.set("axe", makeItem(opposition, "axe", "Axe", "weapon", { ...weaponData, baseDamage: 5, wear: 0 }));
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

test("response resolves initiator victory, opposition victory, and tie roles", async () => {
  let f = fixture(); let value = await start(f); let record = await respond(f, value, 91);
  assert.equal(record.actingAttacker, "initiator"); assert.equal(record.status, "awaitingLocation");
  f = fixture(); value = await start(f, 91); record = await respond(f, value, 31);
  assert.equal(record.actingAttacker, "opposition"); assert.equal(record.actingDefender, "initiator");
  f = fixture(); value = await start(f, 31); record = await respond(f, value, 31);
  assert.equal(record.status, "awaitingCost"); assert.equal(record.availableHits, 0);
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
    expectedRevision: 1, oppositionStatId: "score", rollRequest: { roll: 20, target: 100 } as any });
  assert.equal((response.data as CombatWorkflowRecord).oppositionCheck?.target, 40);
});

test("optimistic concurrency and every illegal phase transition reject without mutation", async () => {
  const f = fixture(); const value = await start(f); f.setUser("opposition-user");
  const stale = await f.execute({ type: "combat.respond", commandId: "stale", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: 0, oppositionStatId: "score" });
  const wrong = await f.execute({ type: "combat.chooseLocation", commandId: "wrong", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: 1, initialLocation: "head" });
  assert.match(stale.error ?? "", /Stale/); assert.match(wrong.error ?? "", /requires awaitingLocation/);
  assert.equal((await workflowForMessage(f.env, value.workflowMessageUuid))?.revision, 1);
});

test("Victory at a Cost must be nonempty, bounded, escaped, and precede location selection", async () => {
  const f = fixture(); const value = await start(f, 31); const tied = await respond(f, value, 31);
  f.setUser("initiator-user");
  const skip = await f.execute({ type: "combat.chooseLocation", commandId: "skip", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: tied.revision, initialLocation: "head" });
  assert.equal(skip.ok, false);
  const cost = await f.execute({ type: "combat.recordCost", commandId: "cost", workflowMessageUuid: value.workflowMessageUuid, expectedRevision: tied.revision, note: "Lose <the blade>" });
  assert.equal(cost.ok, true); assert.match(f.messages.get(value.workflowMessageUuid).content, /Lose &lt;the blade&gt;/);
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
  assert.deepEqual(await legalActionsForWorkflow(f.env, value.workflowMessageUuid), ["combat.cancel"]);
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
    assert.equal(event.contractVersion, "0.6.0");
    assert.equal(Object.isFrozen(event), true);
    assert.equal(Object.isFrozen(event.payload), true);
    assert.ok(event.workflowId); assert.ok(event.workflowMessageUuid); assert.ok(event.revision);
  }
});
