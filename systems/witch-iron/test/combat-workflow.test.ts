import assert from "node:assert/strict";
import test from "node:test";
import type { CombatWorkflowRecord, WitchIronCommand, WitchIronEvent } from "@witch-iron/contracts";
import { coverViewForWorkflow, executeCombatCommand, legalActionsForWorkflow, legalPreviewsForWorkflow, previewDamageForWorkflow, workflowForMessage, type CombatWorkflowEnvironment } from "../src/combat-workflow.ts";
import { previewCheck } from "../src/check-builder.ts";
import { specificInjuryLocations } from "@witch-iron/rules";
import { HIT_LOCATIONS, type HitLocation } from "@witch-iron/contracts";
import { defaultCombatInstinctProfile } from "../src/combat-instincts.ts";
import { defaultMobState } from "../src/mob-state.ts";

const TEST_OPERATOR_VALUE = Symbol("DataFieldOperatorValue");
class TestForcedReplacement<T> {
  constructor(value: T) { this[TEST_OPERATOR_VALUE] = value; }
  readonly [TEST_OPERATOR_VALUE]: T;
}

Object.assign(globalThis, {
  foundry: {
    data: { operators: { ForcedReplacement: {
      create: <T>(value: T) => new Proxy(new TestForcedReplacement(value), {}),
      get: <T>(value: T | TestForcedReplacement<T>) => value instanceof TestForcedReplacement ? value[TEST_OPERATOR_VALUE] : value,
    } } },
    utils: { escapeHTML: (value: string) => value.replaceAll("<", "&lt;").replaceAll(">", "&gt;") },
  },
  ChatMessage: { getSpeaker: () => ({}) },
});

function fixture() {
  let user = { id: "initiator-user", isGM: false };
  let clock = 1000;
  let nextId = 0;
  const events: WitchIronEvent[] = [];
  const messages = new Map<string, any>();
  const failures = { weapon: false, armor: false, condition: false, injury: false, message: false, workflowMessage: false, compensation: false, preserveReplacementProxy: false };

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
        if ("system.mob" in changes) value.system.mob = structuredClone(changes["system.mob"]);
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
          const workflowChange = changes["flags.witchIron.combatWorkflow"];
          const workflowValue = workflowChange instanceof TestForcedReplacement ? workflowChange[TEST_OPERATOR_VALUE] : workflowChange;
          if ((failures.message && workflowValue?.status === "resolved") || failures.workflowMessage) {
            failures.message = false; failures.workflowMessage = false; throw new Error("message update failed");
          }
          if (workflowChange instanceof TestForcedReplacement) {
            message.flags.witchIron.combatWorkflow = failures.preserveReplacementProxy
              ? workflowChange
              : structuredClone(workflowValue);
          }
          else if (workflowChange) message.flags.witchIron.combatWorkflow = { ...message.flags.witchIron.combatWorkflow, ...structuredClone(workflowValue) };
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

const NO_COVER = Object.freeze({ head: false, torso: false, leftArm: false, rightArm: false, leftLeg: false, rightLeg: false });

test("schema-4 Area start rolls once, creates one message, preserves same-Actor Token branches, and enforces the response barrier", async () => {
  const f = fixture();
  f.failures.preserveReplacementProxy = true;
  const weapon = f.initiator.items.get("sword");
  f.initiator.system.abilities.quickness = { value: 60, bonus: 5 };
  weapon.system.attackMode = "ranged";
  weapon.system.range = 60;
  weapon.system.checkStatId = "quickness";
  weapon.system.traitIds = ["area:2", "single-use"];
  weapon.system.areaIncludesSelf = false;
  weapon.system.weaponUse = { shotCapacity: 1, loadedShots: 1 };
  const attackerToken = { uuid: "Scene.test.Token.attacker", name: "Area Artillerist", actor: f.initiator };
  const tokenA = { uuid: "Scene.test.Token.north", name: "North Warden", actor: f.opposition };
  const tokenB = { uuid: "Scene.test.Token.south", name: "South Warden", actor: f.opposition };
  f.env.resolveToken = async (uuid) => uuid === attackerToken.uuid ? attackerToken : uuid === tokenA.uuid ? tokenA : uuid === tokenB.uuid ? tokenB : null;
  f.env.resolveAreaTargets = async () => ({
    center: { kind: "scenePoint", sceneUuid: "Scene.test", x: 100, y: 100 },
    candidates: [
      { tokenUuid: attackerToken.uuid, tokenName: attackerToken.name, actorUuid: f.initiator.uuid, actorName: f.initiator.name, hidden: false, actorKind: "individual", minimumDistanceFeet: 1 },
      { tokenUuid: tokenB.uuid, tokenName: tokenB.name, actorUuid: f.opposition.uuid, actorName: f.opposition.name, hidden: false, actorKind: "individual", minimumDistanceFeet: 10 },
      { tokenUuid: tokenA.uuid, tokenName: tokenA.name, actorUuid: f.opposition.uuid, actorName: f.opposition.name, hidden: false, actorKind: "individual", minimumDistanceFeet: 5 },
    ],
  });
  const excludesSelf = await f.execute({
    type: "combat.start", commandId: "area-no-self", initiatorActorUuid: f.initiator.uuid,
    initiatorTokenUuid: attackerToken.uuid, initiatorStatId: "quickness", initiatorWeaponItemId: "sword",
    attackMode: "ranged", areaCenter: { kind: "scenePoint", sceneUuid: "Scene.test", x: 100, y: 100 }, rollRequest: { roll: 31 },
  });
  assert.equal(excludesSelf.ok, true, excludesSelf.error);
  assert.deepEqual((excludesSelf.data as { workflow: CombatWorkflowRecord }).workflow.defenders?.map((branch) => branch.participant.tokenName), ["North Warden", "South Warden"]);
  f.messages.clear();
  weapon.system.areaIncludesSelf = true;
  const started = await f.execute({
    type: "combat.start", commandId: "area-start", initiatorActorUuid: f.initiator.uuid,
    initiatorTokenUuid: "Scene.test.Token.attacker", initiatorStatId: "quickness", initiatorWeaponItemId: "sword",
    attackMode: "ranged", areaCenter: { kind: "scenePoint", sceneUuid: "Scene.test", x: 100, y: 100 }, rollRequest: { roll: 31 },
  });
  assert.equal(started.ok, true, started.error);
  assert.equal(f.messages.size, 1);
  const data = started.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  assert.equal(data.workflow.initiatorCheck.roll, 31);
  assert.deepEqual(data.workflow.attack?.damageSnapshot, {
    actorBaseDamage: 5,
    weaponEffectiveDamage: 5,
    weaponQualityDamage: 0,
    baseDamage: 10,
  });
  assert.deepEqual(data.workflow.defenders?.map((branch) => branch.participant.tokenName), ["Area Artillerist", "North Warden", "South Warden"]);
  assert.notEqual(data.workflow.defenders?.[0]?.defenderId, data.workflow.defenders?.[1]?.defenderId);

  f.setUser("gm-user", true);
  const self = await f.execute({ type: "combat.response.gmResolve", commandId: "area-response-self", workflowMessageUuid: data.workflowMessageUuid,
    expectedRevision: data.workflow.revision, defenderId: data.workflow.defenders![0]!.defenderId,
    expectedDefenderRevision: 0, oppositionStatId: "muscle", responseManeuver: "dodge", rollRequest: { roll: 1 } });
  assert.equal(self.ok, true, self.error);
  const afterSelf = self.data as CombatWorkflowRecord;
  assert.equal(afterSelf.defenders![0]!.status, "awaitingCoverReview");

  f.setUser("opposition-user");
  const first = await f.execute({ type: "combat.respond", commandId: "area-response-north", workflowMessageUuid: data.workflowMessageUuid,
    expectedRevision: afterSelf.revision, defenderId: afterSelf.defenders![1]!.defenderId,
    expectedDefenderRevision: 0, oppositionStatId: "score", responseManeuver: "dodge", rollRequest: { roll: 52 } });
  assert.equal(first.ok, true, first.error);
  const afterFirst = first.data as CombatWorkflowRecord;
  assert.equal(afterFirst.status, "awaitingResponses");
  assert.equal(afterFirst.sharedCosts?.resources.status, "pending");
  const earlyCover = await f.execute({ type: "combat.cover.confirm", commandId: "area-early-cover", workflowMessageUuid: data.workflowMessageUuid,
    expectedRevision: afterFirst.revision, defenderId: afterFirst.defenders![1]!.defenderId,
    expectedDefenderRevision: afterFirst.defenders![1]!.revision, actingDefenderActorUuid: f.opposition.uuid, locations: NO_COVER });
  assert.equal(earlyCover.ok, false);
  assert.match(earlyCover.error ?? "", /Every defender must commit a response/);

  f.setUser("gm-user", true);
  const second = await f.execute({ type: "combat.response.gmResolve", commandId: "area-response-south", workflowMessageUuid: data.workflowMessageUuid,
    expectedRevision: afterFirst.revision, defenderId: afterFirst.defenders![2]!.defenderId,
    expectedDefenderRevision: 0, oppositionStatId: "score", responseManeuver: "dodge", rollRequest: { roll: 42 } });
  assert.equal(second.ok, true, second.error);
  const afterSecond = second.data as CombatWorkflowRecord;
  assert.equal(afterSecond.status, "awaitingBranchCover");
  assert.equal(afterSecond.sharedCosts?.resources.status, "committed");
  assert.deepEqual(afterSecond.sharedCosts?.resources.ammunition, { weaponItemUuid: weapon.uuid, before: 1, after: 0 });
  assert.equal(weapon.system.weaponUse.loadedShots, 0);
  assert.equal(f.initiator.items.get("sword"), undefined, "Single Use is destroyed once at the shared resource barrier");
  assert.equal(afterSecond.sharedCosts?.resources.singleUse?.deleted, true);
  assert.equal(afterSecond.sharedCosts?.resources.checkCostReceiptIds.length, 1);
  assert.equal(afterSecond.receipts?.find((entry) => entry.commandId === "area-response-south")?.status, "completed");
  const duplicate = await f.execute({ type: "combat.response.gmResolve", commandId: "area-response-south", workflowMessageUuid: data.workflowMessageUuid,
    expectedRevision: afterFirst.revision, defenderId: afterFirst.defenders![2]!.defenderId,
    expectedDefenderRevision: 0, oppositionStatId: "score", responseManeuver: "dodge", rollRequest: { roll: 42 } });
  assert.equal(duplicate.ok, true, duplicate.error);
  assert.equal((duplicate.data as CombatWorkflowRecord).revision, afterSecond.revision);
  assert.equal(weapon.system.weaponUse.loadedShots, 0, "an idempotent retry must not spend ammunition twice");
  assert.equal(f.initiator.items.get("sword"), undefined, "an idempotent retry must not recreate or destroy Single Use twice");

  let advanced = afterSecond;
  for (const selected of advanced.defenders!.filter((entry) => entry.status !== "resolved")) {
    const covered = await f.execute({ type: "combat.cover.confirm", commandId: `area-cover-${selected.defenderId}`,
      workflowMessageUuid: data.workflowMessageUuid, expectedRevision: advanced.revision,
      defenderId: selected.defenderId, expectedDefenderRevision: advanced.defenders!.find((entry) => entry.defenderId === selected.defenderId)!.revision,
      actingDefenderActorUuid: selected.participant.actorUuid, locations: NO_COVER });
    assert.equal(covered.ok, true, covered.error);
    advanced = covered.data as CombatWorkflowRecord;
  }
  f.setUser("initiator-user");
  const sharedWear = await f.execute({ type: "combat.commitBattleWear", commandId: "area-shared-wear",
    workflowMessageUuid: data.workflowMessageUuid, expectedRevision: advanced.revision,
    expectedSharedCostRevision: advanced.sharedCosts!.revision, role: "attacker", weaponWear: 1 });
  assert.equal(sharedWear.ok, true, sharedWear.error);
  let resolving = sharedWear.data as CombatWorkflowRecord;
  assert.equal(resolving.sharedCosts?.weaponBattleWear.amount, 1);
  assert.equal(resolving.defenders?.every((entry) => entry.status === "awaitingArmorWear"), true,
    "the compatibility bridge must project every advanced branch from its current top-level state");
  assert.equal(f.initiator.items.get("sword"), undefined, "shared Wear validates from the immutable snapshot without recreating Single Use");
  f.setUser("gm-user", true);
  while (resolving.status !== "resolved") {
    const selected = resolving.defenders!.find((entry) => entry.defenderId === resolving.currentDefenderId);
    assert.equal(selected?.status, "awaitingArmorWear");
    const resolved = await f.execute({ type: "combat.commitBattleWear", commandId: `area-armor-${selected!.defenderId}`,
      workflowMessageUuid: data.workflowMessageUuid, expectedRevision: resolving.revision,
      defenderId: selected!.defenderId, expectedDefenderRevision: selected!.revision,
      role: "defender", armorWearAllocations: [] });
    assert.equal(resolved.ok, true, resolved.error);
    resolving = resolved.data as CombatWorkflowRecord;
  }
  assert.equal(resolving.defenders?.every((entry) => entry.status === "resolved"), true);
});

async function confirmCover(
  f: ReturnType<typeof fixture>,
  workflowMessageUuid: string,
  record: CombatWorkflowRecord,
  initialLocation?: HitLocation,
) {
  const defender = record.actingDefender === "initiator" ? f.initiator : f.opposition;
  const result = await f.execute({
    type: "combat.cover.confirm", commandId: `cover-${record.revision}-${initialLocation ?? "review"}`,
    workflowMessageUuid, expectedRevision: record.revision, actingDefenderActorUuid: defender.uuid,
    locations: NO_COVER, ...(initialLocation ? { initialLocation } : {}),
  });
  assert.equal(result.ok, true, result.error);
  return result.data as CombatWorkflowRecord;
}

async function ready(f: ReturnType<typeof fixture>) {
  const started = await start(f); const response = await respond(f, started);
  f.setUser("opposition-user");
  let record = await confirmCover(f, started.workflowMessageUuid, response, "torso");
  f.setUser("initiator-user");
  let result = await f.execute({ type: "combat.adjustLocation", commandId: "adjust", workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, path: ["torso", "head"] });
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
  assert.equal(value.workflow.resolutionRecords?.length, 1);
  assert.equal(value.workflow.resolutionRecords?.[0]?.domain, "check");
  assert.equal(value.workflow.resolutionRecords?.[0]?.inputSnapshot.kind, "check");
  assert.equal(value.workflow.checkResolutionIds?.initiator, value.workflow.resolutionRecords?.[0]?.resolutionId);
});

test("combat start persists authoritative Token identity and rejects an Actor-mismatched Token", async () => {
  const f = fixture();
  f.env.resolveToken = async (uuid) => uuid === "Scene.scene.Token.guard-two"
    ? { uuid, name: "South Gate Guard", actor: f.opposition }
    : uuid === "Scene.scene.Token.forged"
      ? { uuid, name: "False Guard", actor: f.initiator }
      : null;
  const command = {
    type: "combat.start", commandId: "token-label", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, oppositionTokenUuid: "Scene.scene.Token.guard-two",
    initiatorStatId: "muscle", initiatorWeaponItemId: "sword", rollRequest: { roll: 51 },
  } as const;
  const result = await f.execute(command);
  assert.equal(result.ok, true, result.error);
  const workflow = (result.data as any).workflow as CombatWorkflowRecord;
  assert.equal(workflow.opposition.tokenName, "South Gate Guard");
  assert.equal(workflow.opposition.tokenUuid, "Scene.scene.Token.guard-two");

  const forged = await f.execute({ ...command, commandId: "token-forged", oppositionTokenUuid: "Scene.scene.Token.forged" });
  assert.equal(forged.ok, false);
  assert.match(forged.error ?? "", /does not represent/);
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
  assert.equal(record.actingAttacker, "initiator"); assert.equal(record.status, "awaitingCoverAndInitialLocation");
  assert.deepEqual(record.resolutionRecords?.map((entry) => entry.domain), ["check", "check"]);
  assert.equal(record.checkResolutionIds?.opposition, record.resolutionRecords?.[1]?.resolutionId);
  f = fixture(); value = await start(f, 91); record = await respond(f, value, 31);
  assert.equal(record.actingAttacker, "opposition"); assert.equal(record.actingDefender, "initiator");
  f = fixture(); value = await start(f, 31); record = await respond(f, value, 31);
  assert.equal(record.status, "awaitingCost"); assert.equal(record.actingAttacker, "initiator"); assert.equal(record.availableHits, 0);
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
  assert.deepEqual(record.resolutionRecords?.map((entry) => entry.domain), ["check", "check", "combat"]);
  assert.equal(record.resolutionRecords?.[2]?.outputSnapshot.kind, "combat");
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
  f = fixture(); f.initiator.items.get("sword").system.traitIds = ["teleport:1"];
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
  assert.equal(record.status, "awaitingCoverReview"); assert.equal(record.location?.final, "torso");
  record = await confirmCover(f, started.workflowMessageUuid, record);
  assert.equal(record.status, "awaitingBattleWear");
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
  record = await confirmCover(f, started.workflowMessageUuid, record, "torso");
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
  assert.equal(record.status, "awaitingCoverReview");
  assert.deepEqual(record.location, { initial: "head", path: ["head"], final: "head", hitsSpent: 0, hitsRemaining: record.availableHits });
  record = await confirmCover(f, started.workflowMessageUuid, record);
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
    let record = result.data as CombatWorkflowRecord; assert.equal(record.status, "awaitingCoverReview", target.label);
    record = await confirmCover(f, started.workflowMessageUuid, record);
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
  assert.equal(record.status, "awaitingCoverAndInitialLocation"); assert.equal(record.avoidance, undefined);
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
  assert.equal(record.quarrel?.netHits, 13); assert.equal(record.status, "awaitingCoverAndInitialLocation");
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

test("a zero-Net-Hit combat tie records Victory at a Cost before Cover and location selection", async () => {
  const f = fixture(); const value = await start(f, 31); const tied = await respond(f, value, 31);
  assert.equal(tied.status, "awaitingCost"); assert.equal(tied.availableHits, 0);
  f.setUser("initiator-user");
  const recorded = await f.execute({ type: "combat.recordCost", commandId: "tie-cost", workflowMessageUuid: value.workflowMessageUuid,
    expectedRevision: tied.revision, note: "The attacker loses footing." });
  assert.equal(recorded.ok, true, recorded.error);
  const afterCost = recorded.data as CombatWorkflowRecord;
  assert.equal(afterCost.status, "awaitingCoverAndInitialLocation");
  assert.equal(afterCost.cost?.note, "The attacker loses footing.");
  f.setUser("opposition-user");
  const location = await confirmCover(f, value.workflowMessageUuid, afterCost, "head");
  assert.equal(location.location?.initial, "head");
});

test("a tied Called Shot preserves its forced location through Victory at a Cost and Cover review", async () => {
  const f = fixture();
  const startedResult = await f.execute({ type: "combat.start", commandId: "tied-called", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword",
    attackManeuvers: ["calledShot"], calledShot: { generalLocation: "head", specificLocationRoll: 5 }, rollRequest: { roll: 31 } });
  assert.equal(startedResult.ok, true, startedResult.error);
  const started = startedResult.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord };
  const tied = await respond(f, started, 51);
  assert.equal(tied.status, "awaitingCost");
  assert.equal(tied.location?.final, "head");
  f.setUser("initiator-user");
  const recorded = await f.execute({ type: "combat.recordCost", commandId: "tied-called-cost", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: tied.revision, note: "Exposed position." });
  assert.equal(recorded.ok, true, recorded.error);
  assert.equal((recorded.data as CombatWorkflowRecord).status, "awaitingCoverReview");
  assert.equal((recorded.data as CombatWorkflowRecord).location?.final, "head");
});

test("location adjustment validates one-element, adjacency, origin, and available Hits", async () => {
  const f = fixture(); const value = await start(f); const response = await respond(f, value); f.setUser("opposition-user");
  const chosen = await confirmCover(f, value.workflowMessageUuid, response, "leftArm"); f.setUser("initiator-user");
  let result;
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
    const result = await confirmCover(f, value.workflowMessageUuid, response, location);
    assert.equal(result.location?.initial, location);
  }
});

test("Cover confirmation is exact, permissioned, revisioned, atomic, and idempotent", async () => {
  const f = fixture(); const started = await start(f); const response = await respond(f, started);
  const command = { type: "combat.cover.confirm" as const, commandId: "cover-once", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, actingDefenderActorUuid: f.opposition.uuid,
    locations: { ...NO_COVER, head: true }, sourceLabel: "Stone wall", initialLocation: "torso" as const };
  f.setUser("intruder");
  const denied = await f.execute(command); assert.equal(denied.ok, false);
  assert.equal((await workflowForMessage(f.env, started.workflowMessageUuid))?.revision, response.revision);
  f.setUser("opposition-user");
  const malformed = await f.execute({ ...command, commandId: "malformed", locations: { head: true } as any });
  assert.equal(malformed.ok, false);
  const accepted = await f.execute(command); assert.equal(accepted.ok, true, accepted.error);
  const record = accepted.data as CombatWorkflowRecord;
  assert.equal(record.status, "awaitingAdjustment"); assert.equal(record.cover?.locations.head, true);
  assert.equal(record.cover?.sourceLabel, "Stone wall"); assert.equal(record.location?.initial, "torso");
  const repeat = await f.execute(command); assert.equal(repeat.ok, true, repeat.error);
  assert.equal((repeat.data as CombatWorkflowRecord).revision, record.revision);
  const stale = await f.execute({ ...command, commandId: "stale-cover" }); assert.equal(stale.ok, false);
});

test("a failed Cover ChatMessage write leaves no in-memory terminal state or event", async () => {
  const f = fixture(); const started = await start(f); const response = await respond(f, started); f.setUser("opposition-user");
  const eventCount = f.events.length; f.failures.workflowMessage = true;
  const failed = await f.execute({ type: "combat.cover.confirm", commandId: "failed-cover-write", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, actingDefenderActorUuid: f.opposition.uuid, locations: { ...NO_COVER, torso: true }, initialLocation: "torso" });
  assert.equal(failed.ok, false); const persisted = await workflowForMessage(f.env, started.workflowMessageUuid);
  assert.equal(persisted?.revision, response.revision); assert.equal(persisted?.cover, undefined); assert.equal(f.events.length, eventCount);
});

test("a covered final location terminates atomically without Battle Wear or Injury", async () => {
  const f = fixture(); const started = await start(f); const response = await respond(f, started); f.setUser("opposition-user");
  const coverResult = await f.execute({ type: "combat.cover.confirm", commandId: "covered-head", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, actingDefenderActorUuid: f.opposition.uuid,
    locations: { ...NO_COVER, head: true }, initialLocation: "torso" });
  assert.equal(coverResult.ok, true, coverResult.error);
  const chosen = coverResult.data as CombatWorkflowRecord; f.setUser("initiator-user");
  const blocked = await f.execute({ type: "combat.adjustLocation", commandId: "move-into-cover", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: chosen.revision, path: ["torso", "head"] });
  assert.equal(blocked.ok, true, blocked.error); const record = blocked.data as CombatWorkflowRecord;
  assert.equal(record.status, "blockedByCover"); assert.equal(record.blockedByCover?.finalLocation, "head");
  assert.equal(record.blockedByCover?.hitsSpent, 2); assert.equal(record.battleWear, undefined); assert.equal(record.resolution, undefined);
  assert.equal(f.initiator.items.get("sword").system.wear, 1);
  assert.equal([...f.opposition.items.values()].filter((item: any) => item.type === "injury").length, 0);
  const coverView = await coverViewForWorkflow(f.env, started.workflowMessageUuid);
  assert.equal(coverView.actingDefenderActorUuid, f.opposition.uuid);
  assert.equal(coverView.initialLocation, "torso"); assert.equal(coverView.finalLocation, "head");
  assert.equal(coverView.finalLocationCovered, true); assert.equal(Object.isFrozen(coverView), true);
  const repeat = await f.execute({ type: "combat.adjustLocation", commandId: "move-into-cover", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: chosen.revision, path: ["torso", "head"] });
  assert.equal(repeat.ok, true); assert.equal((repeat.data as CombatWorkflowRecord).revision, record.revision);
});

test("an attacker may spend the existing movement cost to leave Cover and continue to Battle Wear", async () => {
  const f = fixture(); const started = await start(f); const response = await respond(f, started); f.setUser("opposition-user");
  const cover = await f.execute({ type: "combat.cover.confirm", commandId: "covered-torso", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, actingDefenderActorUuid: f.opposition.uuid,
    locations: { ...NO_COVER, torso: true }, initialLocation: "torso" });
  const chosen = cover.data as CombatWorkflowRecord; f.setUser("initiator-user");
  const moved = await f.execute({ type: "combat.adjustLocation", commandId: "leave-cover", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: chosen.revision, path: ["torso", "leftArm"] });
  assert.equal(moved.ok, true, moved.error); const record = moved.data as CombatWorkflowRecord;
  assert.equal(record.status, "awaitingBattleWear"); assert.equal(record.location?.hitsSpent, 2);
  assert.equal(record.location?.hitsRemaining, (record.availableHits ?? 0) - 2); assert.equal(record.blockedByCover, undefined);
});

test("authoritative location previews retain Actor Damage, Weapon contribution, movement Hits, qualities, and protection", async () => {
  const previewFor = async (traits: string[]) => {
    const f = fixture(); f.initiator.items.get("sword").system.traitIds = traits;
    const started = await start(f); const response = await respond(f, started); f.setUser("opposition-user");
    await confirmCover(f, started.workflowMessageUuid, response, "torso");
    return previewDamageForWorkflow(f.env, started.workflowMessageUuid, 0, [], ["torso", "head"]);
  };
  const baseline = await previewFor([]);
  assert.equal(baseline.finalDamage, 8);
  assert.equal(baseline.effectiveProtection, 10);
  assert.equal(baseline.minimumDamage, baseline.maximumDamage);
  const brutal = await previewFor(["brutal:3"]); assert.equal(brutal.finalDamage, baseline.finalDamage + 3);
  const superficial = await previewFor(["superficial"]); assert.equal(superficial.finalDamage, 1);

  const f = fixture(); const started = await start(f); const response = await respond(f, started); f.setUser("opposition-user");
  await confirmCover(f, started.workflowMessageUuid, response, "leftArm");
  await assert.rejects(() => previewDamageForWorkflow(f.env, started.workflowMessageUuid, 0, [], ["leftArm", "head"]), /illegal Hit Location jump/);
});

test("role reversal transfers Cover authority to the original attacker", async () => {
  const f = fixture(); const started = await start(f, 91); const response = await respond(f, started, 31);
  assert.equal(response.actingDefender, "initiator");
  f.setUser("opposition-user");
  const wrongOwner = await f.execute({ type: "combat.cover.confirm", commandId: "wrong-role-cover", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, actingDefenderActorUuid: f.opposition.uuid, locations: NO_COVER, initialLocation: "head" });
  assert.equal(wrongOwner.ok, false); assert.equal((await workflowForMessage(f.env, started.workflowMessageUuid))?.revision, response.revision);
  f.setUser("initiator-user");
  const correct = await f.execute({ type: "combat.cover.confirm", commandId: "reversed-cover", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, actingDefenderActorUuid: f.initiator.uuid, locations: { ...NO_COVER, leftArm: true }, initialLocation: "leftArm" });
  assert.equal(correct.ok, true, correct.error); assert.equal((correct.data as CombatWorkflowRecord).cover?.actingDefenderActorUuid, f.initiator.uuid);
});

test("Called Shot receives defender Cover review and covered forced locations skip resolution", async () => {
  const f = fixture();
  const startResult = await f.execute({ type: "combat.start", commandId: "called-cover", initiatorActorUuid: f.initiator.uuid,
    oppositionActorUuid: f.opposition.uuid, initiatorStatId: "muscle", initiatorWeaponItemId: "sword",
    attackManeuvers: ["calledShot"], calledShot: { generalLocation: "head", specificLocationRoll: 5 }, rollRequest: { roll: 11 } });
  const started = startResult.data as { workflowMessageUuid: string; workflow: CombatWorkflowRecord }; f.setUser("opposition-user");
  const responseResult = await f.execute({ type: "combat.respond", commandId: "called-cover-response", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuver: "dodge", rollRequest: { roll: 91 } });
  const response = responseResult.data as CombatWorkflowRecord; assert.equal(response.status, "awaitingCoverReview");
  const forcedPreviews = await legalPreviewsForWorkflow(f.env, started.workflowMessageUuid);
  assert.equal(forcedPreviews.length, 1); assert.equal(forcedPreviews[0]?.optionId, "location:head");
  const result = await f.execute({ type: "combat.cover.confirm", commandId: "block-called", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: response.revision, actingDefenderActorUuid: f.opposition.uuid, locations: { ...NO_COVER, head: true } });
  assert.equal(result.ok, true, result.error); const blocked = result.data as CombatWorkflowRecord;
  assert.equal(blocked.status, "blockedByCover"); assert.equal(blocked.location?.final, "head");
  assert.equal(blocked.attack?.calledShot?.specificLocationLabel, "Left Eye"); assert.equal(blocked.battleWear, undefined);
});

test("NPC Combat Instinct proposals persist, revalidate, approve through the same Cover transition, and can be disabled", async () => {
  const f = fixture(); const started = await start(f); await respond(f, started); f.setUser("gm", true);
  const proposed = await f.execute({ type: "combat.instinct.propose", commandId: "propose-cover", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 2, actorUuid: f.opposition.uuid, decisionType: "coverAndInitialLocation" });
  assert.equal(proposed.ok, true, proposed.error); let record = proposed.data as CombatWorkflowRecord;
  const proposal = record.proposals?.at(-1); assert.equal(proposal?.decisionType, "coverAndInitialLocation");
  assert.equal(proposal?.createdRevision, record.revision); assert.equal(proposal?.valid, true);
  const approved = await f.execute({ type: "combat.instinct.approve", commandId: "approve-cover", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, proposalId: proposal!.proposalId });
  assert.equal(approved.ok, true, approved.error); record = approved.data as CombatWorkflowRecord;
  assert.equal(record.status, "awaitingAdjustment"); assert.ok(record.cover); assert.ok(record.location?.initial);

  const f2 = fixture(); const started2 = await start(f2); await respond(f2, started2); f2.setUser("gm", true);
  const disabled = await f2.execute({ type: "combat.instinct.disable", commandId: "disable-instinct", workflowMessageUuid: started2.workflowMessageUuid,
    expectedRevision: 2, actorUuid: f2.opposition.uuid });
  assert.equal(disabled.ok, true, disabled.error); const disabledRecord = disabled.data as CombatWorkflowRecord;
  const rejected = await f2.execute({ type: "combat.instinct.propose", commandId: "propose-disabled", workflowMessageUuid: started2.workflowMessageUuid,
    expectedRevision: disabledRecord.revision, actorUuid: f2.opposition.uuid, decisionType: "coverAndInitialLocation" });
  assert.equal(rejected.ok, false); assert.match(rejected.error ?? "", /disabled/);
});

test("authoritative random proposals persist their receipt, retry without rerolling, and reject stale approval", async () => {
  const f = fixture();
  f.opposition.system.combatInstincts = { ...defaultCombatInstinctProfile(), locationPolicy: "randomLegal", locationTieBreakers: ["authoritativeRandom"] };
  const started = await start(f); await respond(f, started); f.setUser("gm", true);
  let randomCalls = 0; f.env.random = () => { randomCalls += 1; return 0.75; };
  const command = { type: "combat.instinct.propose" as const, commandId: "random-proposal", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 2, actorUuid: f.opposition.uuid, decisionType: "coverAndInitialLocation" as const };
  const first = await f.execute(command); assert.equal(first.ok, true, first.error); const record = first.data as CombatWorkflowRecord;
  const proposal = record.proposals?.at(-1); assert.ok(proposal?.randomReceipt); assert.equal(proposal?.randomReceipt?.selectedIndex, 4);
  assert.equal(proposal?.selectedOptionId, proposal?.randomReceipt?.optionIds[4]); assert.equal(randomCalls, 1);
  const retry = await f.execute(command); assert.equal(retry.ok, true); assert.equal(randomCalls, 1);
  assert.equal((retry.data as CombatWorkflowRecord).proposals?.length, 1);
  const disabled = await f.execute({ type: "combat.instinct.disable", commandId: "invalidate-random", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, actorUuid: f.opposition.uuid });
  const stale = await f.execute({ type: "combat.instinct.approve", commandId: "approve-stale", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: (disabled.data as CombatWorkflowRecord).revision, proposalId: proposal!.proposalId });
  assert.equal(stale.ok, false); assert.match(stale.error ?? "", /missing or expired/);
});

test("authoritative random tie-breaking selects uniformly from the highest-ranked tie group", async () => {
  const f = fixture();
  f.opposition.system.combatInstincts = { ...defaultCombatInstinctProfile(), locationPolicy: "protectHead", locationTieBreakers: ["authoritativeRandom"] };
  const started = await start(f); await respond(f, started); f.setUser("gm", true);
  f.env.random = () => 0;
  const result = await f.execute({ type: "combat.instinct.propose", commandId: "random-tie", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 2, actorUuid: f.opposition.uuid, decisionType: "coverAndInitialLocation" });
  assert.equal(result.ok, true, result.error);
  const proposal = (result.data as CombatWorkflowRecord).proposals?.at(-1);
  assert.equal(proposal?.randomReceipt?.selectedIndex, 1);
  assert.equal(proposal?.selectedOptionId, "location:torso");
});

test("Battle Wear proposals retain typed Item allocations and authoritative preview references", async () => {
  const f = fixture(); const started = await start(f); const response = await respond(f, started); f.setUser("opposition-user");
  let record = await confirmCover(f, started.workflowMessageUuid, response, "torso"); f.setUser("initiator-user");
  const adjusted = await f.execute({ type: "combat.adjustLocation", commandId: "proposal-location", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, path: ["torso", "head"] }); record = adjusted.data as CombatWorkflowRecord;
  f.setUser("gm", true);
  const proposed = await f.execute({ type: "combat.instinct.propose", commandId: "wear-proposal", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, actorUuid: f.opposition.uuid, decisionType: "battleWearAllocation" });
  assert.equal(proposed.ok, true, proposed.error); const proposal = (proposed.data as CombatWorkflowRecord).proposals?.at(-1);
  assert.equal(proposal?.decisionType, "battleWearAllocation");
  if (proposal?.decisionType !== "battleWearAllocation") throw new Error("Expected a Battle Wear proposal.");
  assert.equal(proposal.payload.role, "defender"); assert.ok(proposal.payload.allocations.length > 0);
  const selectedPreview = proposal.rankedAlternatives.find((value) => value.optionId === proposal.selectedOptionId)?.preview;
  const selectedPreviewId = selectedPreview?.previewId;
  const authoritative = await previewDamageForWorkflow(f.env, started.workflowMessageUuid, 0, [], record.location?.path);
  const pathless = await previewDamageForWorkflow(f.env, started.workflowMessageUuid, 0, [], ["head"]);
  assert.equal(selectedPreview?.finalDamage, authoritative.finalDamage);
  assert.equal(pathless.finalDamage, authoritative.finalDamage + 2);
  for (const allocation of proposal.payload.allocations) {
    assert.match(allocation.itemUuid, /^Actor\.opposition\.Item\./); assert.equal(allocation.location, "head");
    assert.equal(allocation.legalOptionId, proposal.selectedOptionId); assert.equal(allocation.previewId, selectedPreviewId);
  }
});

test("Battle Wear commitments validate role, durability, coverage, duplicates, and explicit zero", async () => {
  const f = fixture(); const { started, record } = await ready(f);
  assert.equal(record.status, "readyToResolve"); assert.equal(record.battleWear?.defender?.armorWearAllocations[0]?.amount, 1);
  const f2 = fixture(); const s2 = await start(f2); const r2 = await respond(f2, s2); f2.setUser("opposition-user");
  let state = await confirmCover(f2, s2.workflowMessageUuid, r2, "torso"); f2.setUser("initiator-user");
  let result;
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

test("Weapon quality Conditions, Exhaust, and pending movement instructions persist through the effect ledger", async () => {
  const f = fixture();
  f.initiator.items.get("sword").system.traitIds = ["aflame:2", "entangle:1", "bleed:3", "stun:2", "exhaust:1", "disrupt:2"];
  const { started, record } = await ready(f);
  f.setUser("gm", true);
  const result = await f.execute({ type: "combat.resolve", commandId: "quality-effects", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision, armorWearRolls: [1], injuryRollRequest: { specificLocationRoll: 1 } });
  assert.equal(result.ok, true, result.error);
  const resolution: any = result.data;
  assert.deepEqual(f.opposition.system.conditions.filter((condition: any) => ["aflame", "entangle", "bleed", "stun"].includes(condition.id))
    .map((condition: any) => [condition.id, condition.rating]).sort(), [["aflame", 2], ["bleed", 3], ["entangle", 1], ["stun", 2]]);
  assert.deepEqual(f.initiator.system.conditions.map((condition: any) => [condition.id, condition.rating]), [["fatigue", 1]]);
  assert.ok(f.opposition.system.effects.manualContributions.some((value: any) => value.manualSource.label === "Sword quality"));
  assert.match(resolution.pendingInstructions.join(" "), /10 feet/);
});

test("when opposition wins it uses and wears only its own selected Weapon", async () => {
  const f = fixture(); const started = await start(f, 91); const response = await respond(f, started, 31);
  assert.equal(response.actingAttacker, "opposition");
  f.setUser("initiator-user");
  let record = await confirmCover(f, started.workflowMessageUuid, response, "torso"); f.setUser("opposition-user");
  let result;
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
    "combat.workflowStarted", "combat.responseRecorded", "combat.coverConfirmed",
    "combat.locationAdjusted", "combat.battleWearCommitted", "combat.battleWearCommitted",
  ]);
  for (const event of f.events) {
    assert.equal(event.contractVersion, "1.7.0");
    assert.equal(Object.isFrozen(event), true);
    assert.equal(Object.isFrozen(event.payload), true);
    assert.ok(event.workflowId); assert.ok(event.workflowMessageUuid); assert.ok(event.revision);
  }
});

test("attacks against Mobs skip location, Cover, Injury, and anatomical Armor while committing casualties and Rout receipts once", async () => {
  const f = fixture();
  f.opposition.items.delete("coat");
  f.opposition.items.delete("vest");
  f.opposition.system.mob = { ...defaultMobState(f.opposition.uuid), enabled: true, bodies: 52, maximumBodies: 60 };
  const started = await start(f, 31);
  assert.equal(started.workflow.mobParticipants?.opposition?.bodies, 52);
  f.setUser("opposition-user");
  const response = await f.execute({ type: "combat.respond", commandId: "mob-response", workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: 1, oppositionStatId: "score", responseManeuvers: [], rollRequest: { roll: 91 } });
  assert.equal(response.ok, true, response.error);
  let record = response.data as CombatWorkflowRecord;
  assert.ok(record.mobParticipants?.opposition, JSON.stringify(record));
  assert.equal(record.status, "awaitingBattleWear");
  assert.equal(record.location, undefined);
  assert.deepEqual(record.battleWear?.defender?.armorWearAllocations, []);
  f.setUser("initiator-user");
  const wear = await f.execute({ type: "combat.commitBattleWear", commandId: "mob-weapon-wear",
    workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision, role: "attacker", weaponWear: 0 });
  assert.equal(wear.ok, true, wear.error);
  record = wear.data as CombatWorkflowRecord;
  assert.equal(record.status, "readyToResolve");
  f.setUser("gm", true);
  const resolved = await f.execute({ type: "combat.resolve", commandId: "mob-resolve",
    workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision });
  assert.equal(resolved.ok, true, resolved.error);
  const result = resolved.data as NonNullable<CombatWorkflowRecord["resolution"]>;
  assert.equal(result.finalLocation, undefined);
  assert.equal(result.injury, undefined);
  assert.ok(result.mobDamage);
  assert.equal(result.mobDamage.result.bodiesKilled, Math.floor(result.finalDamage / 5));
  assert.equal(f.opposition.system.mob.bodies, result.mobDamage.result.remainingBodies);
  assert.equal([...f.opposition.items].some((item: any) => item.type === "injury"), false);
  const receiptCount = f.opposition.system.mob.commandReceipts.length;
  const retry = await f.execute({ type: "combat.resolve", commandId: "mob-resolve",
    workflowMessageUuid: started.workflowMessageUuid, expectedRevision: record.revision });
  assert.equal(retry.ok, true);
  assert.equal(f.opposition.system.mob.commandReceipts.length, receiptCount);
});

test("routed Mobs suspend Combat Instinct proposal and auto-commit commands", async () => {
  const f = fixture();
  const started = await start(f, 31);
  const record = await respond(f, started, 91);
  f.opposition.system.mob = { ...defaultMobState(f.opposition.uuid), enabled: true, bodies: 20, routed: true };
  f.setUser("gm", true);
  const proposed = await f.execute({
    type: "combat.instinct.propose",
    commandId: "routed-instinct",
    workflowMessageUuid: started.workflowMessageUuid,
    expectedRevision: record.revision,
    actorUuid: f.opposition.uuid,
    decisionType: "coverAndInitialLocation",
  });
  assert.equal(proposed.ok, false);
  assert.match(proposed.error ?? "", /suspended while this Mob is routed/);
});
