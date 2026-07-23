import assert from "node:assert/strict";

const hooks = new Map();
const sheets = [];
const itemSheets = [];
const chats = [];
let applicationRenders = 0;

class MockActorSheetV2 {
  constructor({ actor }) {
    this.actor = actor;
    this.isEditable = true;
  }
  async _prepareContext() { return {}; }
}

class MockItemSheetV2 {
  constructor({ item }) { this.item = item; this.isEditable = true; }
  async _prepareContext() { return {}; }
  _processFormData(_event, _form, formData) { return formData.object ?? {}; }
}

class MockApplicationV2 {
  async render() { applicationRenders += 1; }
  async close() {}
}

class MockTypeDataModel {
  prepareDerivedData() {}
}

class MockField {
  constructor(..._args) {}
}

const actor = {
  documentName: "Actor",
  uuid: "Actor.dist-smoke",
  name: "Bundled Descendant",
  isOwner: true,
  items: new Map(),
  system: { abilities: { muscle: { value: 61, bonus: 6 } }, conditions: [] },
  async update() {},
  async createEmbeddedDocuments() { return []; },
};

Object.assign(globalThis, {
  Hooks: {
    once(name, callback) { hooks.set(name, callback); },
    on(name, callback) { hooks.set(name, callback); },
    callAll() {},
  },
  game: {
    user: { id: "gm", isGM: true, active: true, targets: new Set() },
    users: Object.assign([{ id: "gm", isGM: true, active: true, targets: new Set() }], { get(id) { return this.find((user) => user.id === id); } }),
    socket: { on() {}, emit() {} },
    settings: { register() {}, get() { return 3; } },
  },
  CONFIG: { Actor: { dataModels: {} }, Item: { dataModels: {} } },
  foundry: {
    abstract: { TypeDataModel: MockTypeDataModel },
    data: { fields: {
      ArrayField: MockField,
      BooleanField: MockField,
      HTMLField: MockField,
      NumberField: MockField,
      ObjectField: MockField,
      SchemaField: MockField,
      StringField: MockField,
    } },
    applications: {
      api: { ApplicationV2: MockApplicationV2, HandlebarsApplicationMixin: (Base) => Base },
      sheets: { ActorSheetV2: MockActorSheetV2, ItemSheetV2: MockItemSheetV2 },
    },
    documents: { collections: { Actors: {
      registerSheet(namespace, sheet, options) { sheets.push({ namespace, sheet, options }); },
    }, Items: {
      registerSheet(namespace, sheet, options) { itemSheets.push({ namespace, sheet, options }); },
    } } },
    utils: { escapeHTML: (value) => value },
  },
  fromUuid: async () => actor,
  ChatMessage: {
    getSpeaker: () => ({ actor: actor.uuid }),
    async create(data) { chats.push(data); },
  },
  ui: { notifications: { error(message) { throw new Error(message); } } },
  Item: { async create() { throw new Error("not used"); } },
});

await import(`../dist/scripts/witch-iron.js?smoke=${Date.now()}`);
await hooks.get("init")?.();

assert.equal(game.witchIron.api.version, "1.0.0");
assert.equal(typeof game.witchIron.api.combat.workflowForMessage, "function");
assert.equal(typeof game.witchIron.api.combat.legalActionsForWorkflow, "function");
assert.equal(typeof game.witchIron.api.combat.resolveDamagePreview, "function");
assert.equal(game.witchIron.api.combat.resolveMobDamage({ bodies: 21, netDamage: 10 }).remainingBodies, 19);
assert.equal(game.witchIron.api.combat.sizeModifier("gigantic"), 10);
assert.deepEqual(Object.keys(CONFIG.Actor.dataModels), ["descendant", "npc", "line"]);
assert.deepEqual(Object.keys(CONFIG.Item.dataModels), ["weapon", "armor", "injury"]);
assert.equal(sheets.length, 3);
assert.equal(itemSheets.length, 3);
assert.equal(sheets[0].namespace, "witch-iron");
assert.equal(game.witchIron.api.lineages.list().length, 29);
assert.equal(game.witchIron.api.projects.list().length, 29);
assert.equal(typeof game.witchIron.api.campaign.getState, "function");

const DescendantSheet = sheets[0].sheet;
const sheet = new DescendantSheet({ actor });
await DescendantSheet.DEFAULT_OPTIONS.actions.rollStat.call(
  sheet,
  { preventDefault() {} },
  { dataset: { statId: "muscle", label: "Muscle" } },
);
assert.equal(chats.length, 0);
assert.equal(applicationRenders, 1);
assert.deepEqual((await sheet._prepareContext({})).equipment.weapons, []);

console.log("Foundry V14 bundle smoke test passed.");
