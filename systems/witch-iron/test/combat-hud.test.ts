import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const hooks = new Map<string, Array<(...args: any[]) => unknown>>();
let renders = 0;
class MockApplicationV2 { async render() { renders++; } async close() {} }
Object.assign(globalThis, {
  foundry: { applications: { api: { ApplicationV2: MockApplicationV2, HandlebarsApplicationMixin: (Base: unknown) => Base } } },
  Hooks: { once(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, [...(hooks.get(name) ?? []), callback]); }, on(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, [...(hooks.get(name) ?? []), callback]); } },
  game: { user: { character: null, isGM: false }, users: [], settings: { get(_namespace: string, key: string) { return key === "combatHudVisible" ? true : key === "combatHudPinnedActor" || key === "combatHudLastToken" ? "" : key === "combatHudMinimized" ? false : "normal"; }, async set() {} } },
  canvas: { scene: { id: "scene" }, tokens: { controlled: [] } },
});

const { CombatHud, assignedHudActor, buildCombatHudView, buildHudCastingControls, buildHudRecentCasting, buildHudResponseRows, clampHudRect, computeHudUsableHorizontalRect, eligibleHudActors, parseCombatHudTokenRef, pendingHudResponses, registerCombatHud, tokenHudActors } = await import("../src/hud/combat-hud.ts");
const { buildActorCombatProfile } = await import("../src/combat-profile.ts");
const { emptyActorEffectState } = await import("../src/effect-state.ts");
const zeroWear = { head: 0, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 };
class ItemCollection extends Map<string, any> { [Symbol.iterator](): MapIterator<any> { return this.values(); } }
function actor(uuid: string, owner = true): any {
  const value: any = { documentName: "Actor", uuid, name: uuid, img: `${uuid}.webp`, type: "npc", isOwner: owner, system: { stats: { damage: 4, weaponDamage: 1, soak: 3, armorValue: 1 }, conditions: [{ id: "trauma", rating: 2, location: "head" }, { id: "stress", rating: 0 }] }, items: new ItemCollection() };
  value.items.set("blade", { documentName: "Item", id: "blade", uuid: `${uuid}.Item.blade`, name: "Blade", type: "weapon", system: { schemaVersion: 1, baseDamage: 6, wear: 1, equipped: true, range: 0, traitIds: [], encumbrance: 0, description: "", attackMode: "melee", checkStatId: "muscle", configurationStatus: "configured" } });
  value.items.set("coat", { documentName: "Item", id: "coat", uuid: `${uuid}.Item.coat`, name: "Coat", type: "armor", system: { schemaVersion: 1, armorValue: 4, coveredLocations: ["head", "torso"], wearByLocation: { ...zeroWear, head: 1 }, equipped: true, traitIds: [], encumbrance: 0, description: "" } });
  value.items.set("helm", { documentName: "Item", id: "helm", uuid: `${uuid}.Item.helm`, name: "Helm", type: "armor", system: { schemaVersion: 1, armorValue: 2, coveredLocations: ["head"], wearByLocation: { ...zeroWear }, equipped: true, traitIds: [], encumbrance: 0, description: "" } });
  value.items.set("scar", { documentName: "Item", id: "scar", uuid: `${uuid}.Item.scar`, name: "Scar", type: "injury", system: { schemaVersion: 1, generalLocation: "head", specificLocationId: "brow", specificLocationLabel: "Brow", damage: 2, severity: "minor", description: "", effect: "Pain", appliedConditions: [], treatmentType: "chirurgy", treatmentDifficulty: 10, stabilized: false, treated: false } });
  return value;
}

test("HUD geometry clamps size and position inside compact and expanded viewports", () => {
  assert.deepEqual(
    clampHudRect({ x: -100, y: 900, width: 900, height: 900 }, { width: 1024, height: 768 }),
    { x: 8, y: 8, width: 900, height: 752 },
  );
  assert.deepEqual(
    clampHudRect({ x: 1800, y: 900, width: 320, height: 480 }, { width: 1920, height: 1080 }),
    { x: 1592, y: 592, width: 320, height: 480 },
  );
});

test("HUD usable geometry excludes visible left and right bottom obstacles and centers exactly", () => {
  const usable = computeHudUsableHorizontalRect(
    { left: 0, width: 1440 },
    [
      { left: 0, right: 120, top: 0, bottom: 900, width: 120, height: 900 },
      { left: 1160, right: 1440, top: 0, bottom: 900, width: 280, height: 900 },
      { left: 0, right: 1440, top: 0, bottom: 100, width: 1440, height: 100 },
    ],
    720,
  );
  assert.deepEqual(usable, { left: 128, right: 1152, width: 1024, centerX: 640 });
  assert.equal(usable.centerX, (usable.left + usable.right) / 2);
});

test("HUD actor selection uses owned controlled tokens, deduplicates, and falls back to the assigned character", () => {
  const first = actor("Actor.first"); const second = actor("Actor.second"); const denied = actor("Actor.denied", false);
  assert.deepEqual(eligibleHudActors([{ actor: first }, { actor: first }, { actor: second }, { actor: denied }], actor("Actor.fallback")).map((value) => value.uuid), ["Actor.first", "Actor.second"]);
  assert.deepEqual(eligibleHudActors([], first).map((value) => value.uuid), ["Actor.first"]);
  assert.deepEqual(eligibleHudActors([], denied).map((value) => value.uuid), ["Actor.denied"]);
});

test("GM HUD follows any selected Token while player HUD remains ownership-safe", () => {
  const owned = actor("Actor.owned");
  const unowned = actor("Actor.unowned", false);
  assert.deepEqual(tokenHudActors([{ actor: unowned }, { actor: owned }], null, true).map((value) => value.uuid), ["Actor.unowned", "Actor.owned"]);
  assert.deepEqual(tokenHudActors([{ actor: unowned }, { actor: owned }], null, false).map((value) => value.uuid), ["Actor.owned"]);
});

test("dock Token references are stable scene/token identifiers and malformed values fail closed", () => {
  assert.deepEqual(parseCombatHudTokenRef('{"sceneId":"scene","tokenId":"token"}'), { sceneId: "scene", tokenId: "token" });
  assert.equal(parseCombatHudTokenRef('{"sceneId":"scene"}'), undefined);
  assert.equal(parseCombatHudTokenRef("not-json"), undefined);
});

test("listed Casting dock controls are uniquely bound to the initiating Token and exclude spontaneous Castings", () => {
  const base = {
    schemaVersion: 1,
    workflowId: "cast-a",
    revision: 2,
    status: "awaitingContinuation",
    castingMode: "listedExtended",
    casterActorUuid: "Actor.caster",
    casterTokenUuid: "Scene.scene.Token.caster-a",
    casterActorLabel: "Aether Adept",
    casterTokenLabel: "North Adept",
    sourceItemUuid: "Actor.caster.Item.spell",
    powerSnapshot: { name: "Loathsome Squall", kind: "spell" },
    accumulatedTotal: 12,
    castingHits: 25,
    backlashSteps: 1,
    rollReceipts: [{}],
  } as any;
  const rows: any[] = buildHudCastingControls([
    { messageUuid: "ChatMessage.a", record: base },
    { messageUuid: "ChatMessage.b", record: { ...base, workflowId: "cast-b", casterTokenUuid: "Scene.scene.Token.caster-b", casterTokenLabel: "South Adept" } },
    { messageUuid: "ChatMessage.spontaneous", record: { ...base, workflowId: "cast-s", castingMode: "spontaneousSingle" } },
    { messageUuid: "ChatMessage.done", record: { ...base, workflowId: "cast-done", status: "completed" } },
  ], "Actor.caster", "Scene.scene.Token.caster-a") as any[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].castingInstanceId, "Scene.scene.Token.caster-a:cast-a");
  assert.equal(rows[0].messageUuid, "ChatMessage.a");
  assert.equal(rows[0].primaryKind, "casting.continue");
  assert.equal(rows[0].stopKind, "casting.endIncomplete");
  assert.equal(rows[0].canChannel, true);
});

test("listed Casting dock projects every distinct active workflow for an assigned-Actor fallback", () => {
  const workflow = (id: string, status: string, receipts: unknown[] = []) => ({
    schemaVersion: 1, workflowId: id, revision: 0, status, castingMode: "listedExtended",
    casterActorUuid: "Actor.caster", casterTokenUuid: `Scene.scene.Token.${id}`,
    casterActorLabel: "Aether Adept", casterTokenLabel: id, sourceItemUuid: "Actor.caster.Item.power",
    powerSnapshot: { name: id, kind: "miracle" }, accumulatedTotal: 0, castingHits: 15,
    backlashSteps: 0, rollReceipts: receipts,
  } as any);
  const rows: any[] = buildHudCastingControls([
    { messageUuid: "ChatMessage.first", record: workflow("first", "awaitingCastingRoll") },
    { messageUuid: "ChatMessage.second", record: workflow("second", "awaitingContinuation", [{}]) },
  ], "Actor.caster") as any[];
  assert.deepEqual(rows.map((entry) => [entry.workflowId, entry.primaryKind, entry.stopKind]), [
    ["first", "casting.roll", "casting.cancel"],
    ["second", "casting.continue", "casting.endIncomplete"],
  ]);
});

test("listed Casting dock exposes one Token-bound terminal summary without restoring controls", () => {
  const record = (workflowId: string, tokenUuid: string, status: string) => ({
    schemaVersion: 1, workflowId, revision: 4, status, castingMode: "listedExtended",
    casterActorUuid: "Actor.caster", casterTokenUuid: tokenUuid,
    casterActorLabel: "Aether Adept", casterTokenLabel: tokenUuid.endsWith("north") ? "North Adept" : "South Adept",
    sourceItemUuid: "Actor.caster.Item.power", powerSnapshot: { name: "Howler's Maw", kind: "spell" },
    accumulatedTotal: 18, castingHits: 15, backlashSteps: 0, rollReceipts: [{}],
  } as any);
  const recent: any = buildHudRecentCasting([
    { messageUuid: "ChatMessage.north", record: record("cast-north", "Scene.scene.Token.north", "completed") },
    { messageUuid: "ChatMessage.south", record: record("cast-south", "Scene.scene.Token.south", "cancelled") },
  ], "Actor.caster", "Scene.scene.Token.north");
  assert.equal(recent.castingInstanceId, "Scene.scene.Token.north:cast-north");
  assert.equal(recent.statusLabel, "Casting Complete");
  assert.equal(recent.statusTone, "success");
  assert.equal("primaryKind" in recent, false);
  assert.equal("stopKind" in recent, false);
});

test("Responses tab counts every pending workflow the current user can legally answer", async () => {
  const owned = actor("Actor.owned-response");
  const denied = actor("Actor.denied-response", false);
  const workflows = [
    { status: "awaitingResponse", opposition: { actorUuid: owned.uuid } },
    { status: "awaitingResponse", opposition: { actorUuid: denied.uuid } },
    { status: "resolved", opposition: { actorUuid: owned.uuid } },
  ] as any[];
  const resolve = async (uuid: string) => uuid === owned.uuid ? owned : uuid === denied.uuid ? denied : null;
  const player = { isGM: false } as any;
  assert.equal(await pendingHudResponses(workflows, player, resolve), 1);
  assert.equal(await pendingHudResponses(workflows, { isGM: true } as any, resolve), 2);
});

test("schema-4 Responses tab counts and projects every pending or deferred Token branch", async () => {
  const shared = actor("Actor.shared-defender");
  shared.name = "Gate Watch";
  shared.testUserPermission = (user: any) => user.id === "player";
  const record = {
    status: "awaitingResponses",
    initiator: { actorName: "Bombardier", tokenName: "East Battery" },
    opposition: { actorUuid: shared.uuid, actorName: shared.name },
    attack: { maneuver: "standard", mode: "ranged" },
    defenders: [
      { defenderId: "north", revision: 2, responseState: "pending", participant: { actorUuid: shared.uuid, actorName: shared.name, tokenName: "North Gate Warden" } },
      { defenderId: "south", revision: 4, responseState: "deferred", participant: { actorUuid: shared.uuid, actorName: shared.name, tokenName: "South Gate Warden" } },
      { defenderId: "done", revision: 5, responseState: "committed", participant: { actorUuid: shared.uuid, actorName: shared.name, tokenName: "West Gate Warden" } },
    ],
  } as any;
  const resolve = async (uuid: string) => uuid === shared.uuid ? shared : null;
  assert.equal(await pendingHudResponses([record], { id: "player", isGM: false } as any, resolve), 2);
  assert.equal(await pendingHudResponses([record], { id: "gm", isGM: true } as any, resolve), 2);
  const rows: any = await buildHudResponseRows([{ messageUuid: "ChatMessage.area", record }], { id: "player", isGM: false } as any, resolve, []);
  assert.deepEqual(rows.map((entry: any) => [entry.defenderId, entry.defenderRevision, entry.defenderName, entry.defenderActorName, entry.stateLabel]), [
    ["north", 2, "North Gate Warden", "Gate Watch", "Pending"],
    ["south", 4, "South Gate Warden", "Gate Watch", "Deferred"],
  ]);
});

test("Responses drawer preserves distinct Token labels and secondary Actor identity across reload", async () => {
  const northDefender = actor("Actor.north-defender");
  northDefender.name = "Gate Watch";
  northDefender.testUserPermission = (user: any) => user.id === "player";
  const southDefender = actor("Actor.south-defender");
  southDefender.name = "Reserve Watch";
  southDefender.testUserPermission = (user: any) => user.id === "player";
  const workflows = [
    {
      messageUuid: "ChatMessage.exchange-north",
      record: {
        status: "awaitingResponse",
        initiator: { actorName: "Attacker" },
        opposition: { actorUuid: northDefender.uuid, actorName: northDefender.name, tokenName: "North Door Sentinel" },
        attack: { maneuver: "standard", mode: "melee" },
      },
    },
    {
      messageUuid: "ChatMessage.exchange-south",
      record: {
        status: "awaitingResponse",
        initiator: { actorName: "Attacker" },
        opposition: { actorUuid: southDefender.uuid, actorName: southDefender.name, tokenName: "South Stair Sentinel" },
        attack: { maneuver: "standard", mode: "melee" },
      },
    },
  ] as any[];
  const resolve = async (uuid: string) => uuid === northDefender.uuid ? northDefender : uuid === southDefender.uuid ? southDefender : null;
  const playerRows: any = await buildHudResponseRows(structuredClone(workflows), { id: "player", isGM: false } as any, resolve, []);
  assert.equal(playerRows.length, 2);
  assert.equal(playerRows[0].defenderName, "North Door Sentinel");
  assert.equal(playerRows[0].defenderActorName, "Gate Watch");
  assert.equal(playerRows[1].defenderName, "South Stair Sentinel");
  assert.equal(playerRows[1].defenderActorName, "Reserve Watch");
  assert.equal(playerRows[0].stateLabel, "Pending");
  assert.deepEqual(playerRows[0].options.map((option: any) => option.value), ["dodge", "weapon:blade"]);
  const reloadedRows: any = await buildHudResponseRows(structuredClone(workflows), { id: "player", isGM: false } as any, resolve, []);
  assert.deepEqual(
    reloadedRows.map((row: any) => [row.workflowMessageUuid, row.defenderName, row.defenderActorName]),
    playerRows.map((row: any) => [row.workflowMessageUuid, row.defenderName, row.defenderActorName]),
  );
  const gmRows: any = await buildHudResponseRows(
    structuredClone(workflows),
    { id: "gm", isGM: true } as any,
    resolve,
    [{ id: "player", name: "Player2", active: true, isGM: false } as any],
  );
  assert.equal(gmRows[0].canRespond, false);
  assert.equal(gmRows[0].stateLabel, "Awaiting Player2");
});

test("HUD resolves the assigned character from persisted User source data during reload hydration", () => {
  const assigned = actor("Actor.assigned");
  assigned.id = "assigned";
  const actors = Object.assign([assigned], { get(id: string) { return id === assigned.id ? assigned : undefined; } });
  assert.equal(assignedHudActor({ character: null, _source: { character: "assigned" } } as any, actors), assigned);
  assert.equal(assignedHudActor({ character: assigned, _source: { character: "stale" } } as any, actors), assigned);
  assert.equal(assignedHudActor({ character: null } as any, actors), assigned);
  assert.equal(assignedHudActor({ character: null } as any, Object.assign([assigned, actor("Actor.other")], { get() { return undefined; } })), null);
});

test("HUD derives Damage, anatomy, armor details, Trauma, Conditions, and Injuries without mutation", () => {
  const value = actor("Actor.profile"); const before = structuredClone(value.system); const itemSystems = [...value.items].map((item: any) => structuredClone(item.system));
  const view: any = buildCombatHudView(value);
  const profile = buildActorCombatProfile(value);
  assert.equal(view.weapon.effectiveDamage, profile.selectedWeapon?.effectiveDamage);
  assert.equal(view.weapon.wear, 1);
  assert.equal(view.anatomy.find((entry: any) => entry.id === "head").finalSoak, profile.finalSoakByLocation.head);
  assert.equal(view.anatomy.find((entry: any) => entry.id === "head").trauma, 2);
  assert.equal(view.anatomy.find((entry: any) => entry.id === "head").armor[0].name, "Coat");
  assert.equal(view.anatomy.find((entry: any) => entry.id === "head").armor[1].name, "Helm");
  assert.equal(view.conditions[0].location, "Head");
  assert.equal(view.conditions.length, 1);
  assert.equal(view.injuries[0].itemId, "scar");
  assert.equal(view.injuries[0].location, "Brow");
  assert.equal(Object.isFrozen(view), true);
  assert.deepEqual(value.system, before);
  assert.deepEqual([...value.items].map((item: any) => item.system), itemSystems);
});

test("HUD Injury links open the selected Actor's embedded Injury sheet", async () => {
  let opened = 0;
  const value = actor("Actor.injury-link");
  value.items.get("scar").sheet = { render(force: boolean) { assert.equal(force, true); opened++; } };
  (globalThis as any).canvas.tokens.controlled = [{ actor: value }];
  (globalThis as any).game.user.character = null;
  const application = new CombatHud();
  await application._prepareContext();
  await (CombatHud as any).DEFAULT_OPTIONS.actions.openInjury.call(application, {}, {
    dataset: { itemId: "scar" },
    closest() { return null; },
  });
  assert.equal(opened, 1);
});

test("HUD repairs an incomplete stored anatomy projection for its read-only view", () => {
  const value = actor("Actor.partial-profile");
  const effects: any = structuredClone(emptyActorEffectState());
  effects.revision = 2;
  delete effects.anatomy.parts["humanoid-007"];
  value.system.effects = effects;
  const view: any = buildCombatHudView(value);
  assert.equal(view.anatomy.find((entry: any) => entry.id === "head").stateLabel, "");
  assert.equal(Object.prototype.hasOwnProperty.call(value.system.effects.anatomy.parts, "humanoid-007"), false);
});

test("HUD prepares a safe empty state without an eligible Actor", async () => {
  (globalThis as any).canvas.tokens.controlled = [];
  (globalThis as any).game.user.character = null;
  const context = await new CombatHud()._prepareContext();
  assert.equal(context.empty, true);
  assert.deepEqual(context.actors, []);
});

test("GM HUD retains the last selected Token Actor after control clears", async () => {
  const selected = actor("Actor.gm-last");
  const priorFromUuid = (globalThis as any).fromUuid;
  (globalThis as any).fromUuid = async (uuid: string) => uuid === "Scene.scene.Token.last" ? { documentName: "Token", actor: selected } : null;
  const priorGet = (globalThis as any).game.settings.get;
  (globalThis as any).game.settings.get = (_namespace: string, key: string) => key === "combatHudLastToken" ? '{"sceneId":"scene","tokenId":"last"}' : key === "combatHudPinnedActor" ? "" : key === "combatHudMinimized" ? false : "normal";
  (globalThis as any).game.user.isGM = true;
  (globalThis as any).game.user.character = null;
  const application = new CombatHud();
  (globalThis as any).canvas.tokens.controlled = [];
  const context: any = await application._prepareContext();
  assert.equal(context.actorUuid, selected.uuid);
  assert.equal(context.empty, false);
  (globalThis as any).game.user.isGM = false;
  (globalThis as any).game.settings.get = priorGet;
  (globalThis as any).fromUuid = priorFromUuid;
});

test("dock ignores a last Token from another Scene and GM falls back to the thin empty state", async () => {
  const priorGet = (globalThis as any).game.settings.get;
  (globalThis as any).game.settings.get = (_namespace: string, key: string) => key === "combatHudLastToken" ? '{"sceneId":"other","tokenId":"last"}' : key === "combatHudPinnedActor" ? "" : key === "combatHudMinimized" ? false : "normal";
  (globalThis as any).game.user.isGM = true;
  (globalThis as any).canvas.tokens.controlled = [];
  const context: any = await new CombatHud()._prepareContext();
  assert.equal(context.empty, true);
  (globalThis as any).game.user.isGM = false;
  (globalThis as any).game.settings.get = priorGet;
});

test("persistent dock follows the complete GM and player selection policy without leaking unowned Actors", async () => {
  const gmA = actor("Actor.gm-a", false);
  const gmB = actor("Actor.gm-b", false);
  const playerOwned = actor("Actor.player-owned");
  const playerAssigned = actor("Actor.player-assigned");
  const playerDenied = actor("Actor.player-denied", false);
  playerAssigned.id = "player-assigned";
  const priorGet = (globalThis as any).game.settings.get;
  const priorFromUuid = (globalThis as any).fromUuid;
  const priorActors = (globalThis as any).game.actors;
  const priorCharacter = (globalThis as any).game.user.character;
  let storedRef = "";
  let resolvedLastToken: any = null;
  (globalThis as any).game.settings.get = (_namespace: string, key: string) =>
    key === "combatHudLastToken" ? storedRef
      : key === "combatHudPinnedActor" ? ""
        : key === "combatHudMinimized" ? false
          : "normal";
  (globalThis as any).fromUuid = async (uuid: string) =>
    uuid === "Scene.scene.Token.gm-b" ? resolvedLastToken : null;
  (globalThis as any).game.actors = Object.assign([playerAssigned], {
    get(id: string) { return id === playerAssigned.id ? playerAssigned : undefined; },
  });

  const application = new CombatHud();
  (globalThis as any).game.user.isGM = true;
  (globalThis as any).game.user.character = null;
  (globalThis as any).canvas.tokens.controlled = [{ id: "gm-a", actor: gmA }];
  let context: any = await application._prepareContext();
  assert.equal(context.actorUuid, gmA.uuid, "GM binds to Actor A");

  storedRef = '{"sceneId":"scene","tokenId":"gm-b"}';
  (globalThis as any).canvas.tokens.controlled = [{ id: "gm-a", actor: gmA }, { id: "gm-b", actor: gmB }];
  context = await application._prepareContext();
  assert.equal(context.actorUuid, gmB.uuid, "most recently selected Actor B wins");

  resolvedLastToken = { documentName: "Token", actor: gmB };
  (globalThis as any).canvas.tokens.controlled = [];
  context = await application._prepareContext();
  assert.equal(context.actorUuid, gmB.uuid, "clearing selection retains valid Actor B");

  resolvedLastToken = null;
  context = await application._prepareContext();
  assert.equal(context.empty, true, "invalid last Token produces the safe GM no-Actor state");

  (globalThis as any).game.user.isGM = false;
  storedRef = "";
  (globalThis as any).game.user.character = playerAssigned;
  (globalThis as any).canvas.tokens.controlled = [{ id: "owned", actor: playerOwned }];
  context = await application._prepareContext();
  assert.equal(context.actorUuid, playerOwned.uuid, "owned controlled Token takes priority");

  (globalThis as any).canvas.tokens.controlled = [{ id: "denied", actor: playerDenied }];
  context = await application._prepareContext();
  assert.equal(context.actorUuid, playerAssigned.uuid, "unowned Token is ignored and assigned character is used");
  assert.ok(!context.actors.some((candidate: any) => candidate.uuid === playerDenied.uuid), "unowned Actor is never projected");

  (globalThis as any).game.user.character = null;
  (globalThis as any).game.user._source = { character: null };
  (globalThis as any).game.actors = Object.assign([], { get() { return undefined; } });
  (globalThis as any).canvas.tokens.controlled = [];
  context = await application._prepareContext();
  assert.equal(context.empty, true, "player without an owned or assigned Actor gets the safe no-Actor state");

  (globalThis as any).game.user.isGM = false;
  (globalThis as any).game.user.character = priorCharacter;
  delete (globalThis as any).game.user._source;
  (globalThis as any).game.actors = priorActors;
  (globalThis as any).game.settings.get = priorGet;
  (globalThis as any).fromUuid = priorFromUuid;
});

test("multiple controlled Tokens prioritize the most recently stored Token without mutating Actors", async () => {
  const first = actor("Actor.first-choice");
  const recent = actor("Actor.recent-choice");
  const before = [structuredClone(first.system), structuredClone(recent.system)];
  const priorGet = (globalThis as any).game.settings.get;
  (globalThis as any).game.settings.get = (_namespace: string, key: string) => key === "combatHudLastToken" ? '{"sceneId":"scene","tokenId":"recent"}' : key === "combatHudPinnedActor" ? "" : key === "combatHudMinimized" ? false : "normal";
  (globalThis as any).game.user.isGM = true;
  (globalThis as any).canvas.tokens.controlled = [{ id: "first", actor: first }, { id: "recent", actor: recent }];
  const context: any = await new CombatHud()._prepareContext();
  assert.equal(context.actorUuid, recent.uuid);
  assert.deepEqual([first.system, recent.system], before);
  (globalThis as any).game.user.isGM = false;
  (globalThis as any).game.settings.get = priorGet;
});

test("HUD context follows controlled Actors, supports local tab switching, and does not open a sheet", async () => {
  let sheetsOpened = 0;
  const first = actor("Actor.controlled-one"); const second = actor("Actor.controlled-two");
  first.sheet = { render() { sheetsOpened++; } }; second.sheet = { render() { sheetsOpened++; } };
  (globalThis as any).canvas.tokens.controlled = [{ actor: first }, { actor: second }];
  (globalThis as any).game.user.character = actor("Actor.fallback");
  const application = new CombatHud();
  let context: any = await application._prepareContext();
  assert.equal(context.actorUuid, first.uuid);
  assert.equal(context.actors.length, 2);
  (CombatHud as any).DEFAULT_OPTIONS.actions.selectActor.call(application, {}, { dataset: { actorUuid: second.uuid } });
  context = await application._prepareContext();
  assert.equal(context.actorUuid, second.uuid);
  assert.equal(sheetsOpened, 0);
});

test("HUD accepts token-backed synthetic Actor UUIDs as current controlled context", async () => {
  const synthetic = actor("Scene.scene.Token.token.Actor.synthetic");
  (globalThis as any).canvas.tokens.controlled = [{ actor: synthetic }];
  const context: any = await new CombatHud()._prepareContext();
  assert.equal(context.actorUuid, synthetic.uuid);
});

test("HUD refresh hooks debounce bursts into one render", async () => {
  renders = 0;
  registerCombatHud();
  for (const callback of hooks.get("ready") ?? []) callback();
  assert.equal(renders, 1);
  for (const event of ["canvasReady", "controlToken", "updateActor", "createItem", "updateItem", "deleteItem", "createToken", "updateToken", "deleteToken", "updateScene", "updateUser"]) {
    assert.ok(hooks.get(event)?.length, `${event} refresh hook was not registered`);
    for (const callback of hooks.get(event) ?? []) callback();
  }
  await new Promise((resolve) => setTimeout(resolve, 110));
  assert.equal(renders, 2);
});

test("persistent dock rendering ignores the legacy visibility toggle", async () => {
  renders = 0;
  const priorGet = (globalThis as any).game.settings.get;
  (globalThis as any).game.settings.get = (_namespace: string, key: string) => key === "combatHudVisible" ? false : key === "combatHudPinnedActor" ? "" : key === "combatHudMinimized" ? false : "normal";
  for (const callback of hooks.get("updateActor") ?? []) callback();
  await new Promise((resolve) => setTimeout(resolve, 110));
  assert.equal(renders, 1);
  (globalThis as any).game.settings.get = priorGet;
});

test("minimized dock preserves an explicit, labeled recovery control", () => {
  const template = readFileSync(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../styles/components/prototypes.css", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/hud/combat-hud.ts", import.meta.url), "utf8");
  assert.match(template, /Expand Witch Iron dock/);
  assert.match(template, /<span>Expand Dock<\/span>/);
  assert.match(styles, /\.witch-iron-combat-hud\.wi-hud-minimized \.wi-action-dock__minimize-toggle/);
  assert.match(styles, /#hotbar > \.wi-dock-recovery-control/);
  assert.match(styles, /\.wi-action-dock__hotbar-reserve \{[^}]*min-height: 5\.5rem/s);
  assert.match(source, /nativeHotbar\.append\(minimizeToggle\)/);
  assert.doesNotMatch(source, /document\.body\.append\(minimizeToggle\)/);
});

test("no-Actor dock stays one thin row while Foundry's real hotbar remains independent", () => {
  const template = readFileSync(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../styles/components/prototypes.css", import.meta.url), "utf8");
  assert.match(template, /wi-action-dock__core\{\{#if empty\}\} is-empty\{\{\/if\}\}/);
  assert.match(styles, /\.wi-action-dock__core\.is-empty\s*\{[^}]*min-height:\s*2\.5rem/s);
  assert.match(styles, /body\.wi-integrated-hotbar #hotbar/);
});

test("compact integrated dock keeps Foundry's sidebar in the visible ui-right row", () => {
  const styles = readFileSync(new URL("../styles/components/prototypes.css", import.meta.url), "utf8");
  assert.match(styles, /@media \(max-width: 680px\)[\s\S]*body\.wi-integrated-hotbar #ui-right \{ flex-wrap: nowrap; \}/);
  assert.match(styles, /body\.wi-integrated-hotbar #ui-right > #ui-right-column-1 \{ min-width: 0; \}/);
  assert.match(styles, /body\.wi-integrated-hotbar #sidebar \{ max-width: calc\(100vw - 2\.25rem\); \}/);
});

test("drawer tabs delegate from the stable Application shell across part replacement", () => {
  const template = readFileSync(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/hud/combat-hud.ts", import.meta.url), "utf8");
  assert.match(template, /data-dock-drawer data-drawer="responses"/);
  assert.match(template, /data-drawer-panel="responses"/);
  assert.doesNotMatch(template, /data-action="toggleDockDrawer"/);
  assert.match(source, /let activeHudDrawer = ""/);
  assert.match(source, /element\.addEventListener\("click"/);
  assert.match(source, /closest<HTMLButtonElement>\("\[data-dock-drawer\]"\)/);
  assert.match(source, /root\.dataset\.activeDrawer = activeHudDrawer/);
});

test("every world drawer has a visible panel contract", () => {
  const template = readFileSync(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../styles/components/prototypes.css", import.meta.url), "utf8");
  for (const drawer of ["needs", "journey", "storm", "season"]) {
    assert.match(template, new RegExp(`data-drawer-panel="${drawer}"`));
    assert.match(styles, new RegExp(`data-active-drawer="${drawer}"\\] \\[data-drawer-panel="${drawer}"\\]`));
  }
});

test("dock minimize and restore redraw immediately after persisting the client preference", async () => {
  const priorGet = (globalThis as any).game.settings.get;
  const priorSet = (globalThis as any).game.settings.set;
  let minimized = true;
  (globalThis as any).game.settings.get = (_namespace: string, key: string) => key === "combatHudMinimized" ? minimized : "";
  (globalThis as any).game.settings.set = async (_namespace: string, key: string, value: boolean) => {
    assert.equal(key, "combatHudMinimized");
    minimized = value;
  };
  renders = 0;
  const application = new CombatHud();
  await (CombatHud as any).DEFAULT_OPTIONS.actions.toggleMinimize.call(application);
  assert.equal(minimized, false);
  assert.equal(renders, 1);
  (globalThis as any).game.settings.get = priorGet;
  (globalThis as any).game.settings.set = priorSet;
});
