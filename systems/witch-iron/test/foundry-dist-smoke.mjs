import assert from "node:assert/strict";

const hooks = new Map();
const sheets = [];
const chats = [];

class MockActorSheetV2 {
  constructor({ actor }) {
    this.actor = actor;
    this.isEditable = true;
  }
  async _prepareContext() { return {}; }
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
  system: { abilities: { muscle: { value: 61, bonus: 6 } }, conditions: [] },
  async update() {},
};

Object.assign(globalThis, {
  Hooks: {
    once(name, callback) { hooks.set(name, callback); },
    callAll() {},
  },
  game: { settings: { register() {}, get() { return 3; } } },
  CONFIG: { Actor: { dataModels: {} } },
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
      api: { HandlebarsApplicationMixin: (Base) => Base },
      sheets: { ActorSheetV2: MockActorSheetV2 },
    },
    documents: { collections: { Actors: {
      registerSheet(namespace, sheet, options) { sheets.push({ namespace, sheet, options }); },
    } } },
    utils: { escapeHTML: (value) => value },
  },
  fromUuid: async () => actor,
  ChatMessage: {
    getSpeaker: () => ({ actor: actor.uuid }),
    async create(data) { chats.push(data); },
  },
  ui: { notifications: { error(message) { throw new Error(message); } } },
});

await import(`../dist/scripts/witch-iron.js?smoke=${Date.now()}`);
await hooks.get("init")?.();

assert.equal(game.witchIron.api.version, "0.4.0");
assert.equal(game.witchIron.api.combat.resolveMobDamage({ bodies: 21, netDamage: 10 }).remainingBodies, 19);
assert.equal(game.witchIron.api.combat.sizeModifier("gigantic"), 10);
assert.deepEqual(Object.keys(CONFIG.Actor.dataModels), ["descendant", "npc"]);
assert.equal(sheets.length, 2);
assert.equal(sheets[0].namespace, "witch-iron");

const DescendantSheet = sheets[0].sheet;
const sheet = new DescendantSheet({ actor });
await DescendantSheet.DEFAULT_OPTIONS.actions.rollStat.call(
  sheet,
  { preventDefault() {} },
  { dataset: { statId: "muscle", label: "Muscle" } },
);
assert.equal(chats.length, 1);

console.log("Foundry V14 bundle smoke test passed.");
