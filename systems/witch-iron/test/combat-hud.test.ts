import assert from "node:assert/strict";
import test from "node:test";

const hooks = new Map<string, Array<(...args: any[]) => unknown>>();
let renders = 0;
class MockApplicationV2 { async render() { renders++; } async close() {} }
Object.assign(globalThis, {
  foundry: { applications: { api: { ApplicationV2: MockApplicationV2, HandlebarsApplicationMixin: (Base: unknown) => Base } } },
  Hooks: { once(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, [...(hooks.get(name) ?? []), callback]); }, on(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, [...(hooks.get(name) ?? []), callback]); } },
  game: { user: { character: null }, settings: { get(_namespace: string, key: string) { return key === "combatHudVisible" ? true : key === "combatHudPinnedActor" ? "" : key === "combatHudMinimized" ? false : "normal"; } } },
  canvas: { tokens: { controlled: [] } },
});

const { CombatHud, assignedHudActor, buildCombatHudView, eligibleHudActors, registerCombatHud } = await import("../src/hud/combat-hud.ts");
const { buildActorCombatProfile } = await import("../src/combat-profile.ts");
const { emptyActorEffectState } = await import("../src/effect-state.ts");
const zeroWear = { head: 0, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 };
class ItemCollection extends Map<string, any> { [Symbol.iterator](): MapIterator<any> { return this.values(); } }
function actor(uuid: string, owner = true): any {
  const value: any = { documentName: "Actor", uuid, name: uuid, img: `${uuid}.webp`, type: "npc", isOwner: owner, system: { stats: { damage: 4, weaponDamage: 1, soak: 3, armorValue: 1 }, conditions: [{ id: "trauma", rating: 2, location: "head" }, { id: "stress", rating: 0 }] }, items: new ItemCollection() };
  value.items.set("blade", { documentName: "Item", id: "blade", uuid: `${uuid}.Item.blade`, name: "Blade", type: "weapon", system: { schemaVersion: 1, baseDamage: 6, wear: 1, equipped: true, range: 0, traitIds: [], encumbrance: 0, description: "" } });
  value.items.set("coat", { documentName: "Item", id: "coat", uuid: `${uuid}.Item.coat`, name: "Coat", type: "armor", system: { schemaVersion: 1, armorValue: 4, coveredLocations: ["head", "torso"], wearByLocation: { ...zeroWear, head: 1 }, equipped: true, traitIds: [], encumbrance: 0, description: "" } });
  value.items.set("helm", { documentName: "Item", id: "helm", uuid: `${uuid}.Item.helm`, name: "Helm", type: "armor", system: { schemaVersion: 1, armorValue: 2, coveredLocations: ["head"], wearByLocation: { ...zeroWear }, equipped: true, traitIds: [], encumbrance: 0, description: "" } });
  value.items.set("scar", { documentName: "Item", id: "scar", uuid: `${uuid}.Item.scar`, name: "Scar", type: "injury", system: { schemaVersion: 1, generalLocation: "head", specificLocationId: "brow", specificLocationLabel: "Brow", damage: 2, severity: "minor", description: "", effect: "Pain", appliedConditions: [], treatmentType: "chirurgy", treatmentDifficulty: 10, stabilized: false, treated: false } });
  return value;
}

test("HUD actor selection uses owned controlled tokens, deduplicates, and falls back to the assigned character", () => {
  const first = actor("Actor.first"); const second = actor("Actor.second"); const denied = actor("Actor.denied", false);
  assert.deepEqual(eligibleHudActors([{ actor: first }, { actor: first }, { actor: second }, { actor: denied }], actor("Actor.fallback")).map((value) => value.uuid), ["Actor.first", "Actor.second"]);
  assert.deepEqual(eligibleHudActors([], first).map((value) => value.uuid), ["Actor.first"]);
  assert.deepEqual(eligibleHudActors([], denied).map((value) => value.uuid), ["Actor.denied"]);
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
  (CombatHud as any).DEFAULT_OPTIONS.actions.openInjury.call(application, {}, { dataset: { itemId: "scar" } });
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

test("HUD accepts token-backed synthetic Actor UUIDs as pinned movement locks", async () => {
  const synthetic = actor("Scene.scene.Token.token.Actor.synthetic");
  (globalThis as any).canvas.tokens.controlled = [{ actor: synthetic }];
  const priorGet = (globalThis as any).game.settings.get;
  (globalThis as any).game.settings.get = (_namespace: string, key: string) => key === "combatHudPinnedActor" ? synthetic.uuid : key === "combatHudVisible" ? true : key === "combatHudMinimized" ? false : "normal";
  const context: any = await new CombatHud()._prepareContext();
  assert.equal(context.actorUuid, synthetic.uuid);
  assert.equal(context.pinned, true);
  (globalThis as any).game.settings.get = priorGet;
});

test("HUD refresh hooks debounce bursts into one render", async () => {
  renders = 0;
  registerCombatHud();
  for (const callback of hooks.get("ready") ?? []) callback();
  for (const event of ["canvasReady", "controlToken", "updateActor", "createItem", "updateItem", "deleteItem", "createToken", "updateToken", "deleteToken", "updateScene", "updateUser"]) {
    assert.ok(hooks.get(event)?.length, `${event} refresh hook was not registered`);
    for (const callback of hooks.get(event) ?? []) callback();
  }
  await new Promise((resolve) => setTimeout(resolve, 110));
  assert.equal(renders, 1);
});
