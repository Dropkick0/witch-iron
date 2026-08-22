import assert from "node:assert/strict";
import { access, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extractPack } from "@foundryvtt/foundryvtt-cli";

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

const distRoot = process.env.WITCH_IRON_BUILD_OUT
  ? pathToFileURL(`${resolve(process.env.WITCH_IRON_BUILD_OUT)}\\`)
  : new URL("../dist/", import.meta.url);
await import(`${new URL("scripts/witch-iron.js", distRoot).href}?smoke=${Date.now()}`);
await hooks.get("init")?.();
const manifest = JSON.parse(await readFile(new URL("system.json", distRoot), "utf8"));
assert.deepEqual(manifest.packs.map((pack) => pack.name), ["witch-iron-trappings", "witch-iron-services", "witch-iron-qualities", "witch-iron-spells", "witch-iron-miracles"]);
const expectedPackCounts = {
  "witch-iron-trappings": 152,
  "witch-iron-services": 14,
  "witch-iron-qualities": 42,
  "witch-iron-spells": 57,
  "witch-iron-miracles": 48,
};
for (const pack of manifest.packs) {
  const packUrl = new URL(`${pack.path}/`, distRoot);
  await access(packUrl);
  if (expectedPackCounts[pack.name]) {
    const extracted = await mkdtemp(resolve(tmpdir(), `witch-iron-smoke-${pack.name}-`));
    try {
      await extractPack(fileURLToPath(packUrl), extracted);
      assert.equal((await readdir(extracted)).filter((name) => name.endsWith(".json")).length, expectedPackCounts[pack.name]);
    } finally {
      await rm(extracted, { recursive: true, force: true });
    }
  }
}

assert.equal(game.witchIron.api.version, "2.0.0");
assert.equal(typeof game.witchIron.api.worldTime.getState, "function");
assert.equal(typeof game.witchIron.api.worldTime.previewAdvance, "function");
assert.equal(typeof game.witchIron.api.needs.preview, "function");
assert.equal(typeof game.witchIron.api.travel.preview, "function");
assert.equal(typeof game.witchIron.api.terrain.preview, "function");
assert.equal(typeof game.witchIron.api.storms.preview, "function");
assert.equal(typeof game.witchIron.api.seasons.preview, "function");
assert.equal(typeof game.witchIron.api.needs.get, "function");
assert.equal(typeof game.witchIron.api.travel.get, "function");
assert.equal(typeof game.witchIron.api.terrain.get, "function");
assert.equal(typeof game.witchIron.api.storms.listActive, "function");
assert.equal(typeof game.witchIron.api.seasons.getLedger, "function");
assert.equal(typeof game.witchIron.api.combat.workflowForMessage, "function");
assert.equal(typeof game.witchIron.api.combat.legalActionsForWorkflow, "function");
assert.equal(typeof game.witchIron.api.combat.resolveDamagePreview, "function");
assert.equal(game.witchIron.api.combat.resolveMobDamage({ bodies: 21, netDamage: 10 }).remainingBodies, 19);
assert.equal(game.witchIron.api.combat.sizeModifier("gigantic"), 10);
assert.deepEqual(Object.keys(CONFIG.Actor.dataModels), ["descendant", "npc", "line"]);
assert.deepEqual(Object.keys(CONFIG.Item.dataModels), ["weapon", "ammunition", "armor", "concoction", "trapping", "service", "injury", "disease", "spell", "miracle"]);
assert.equal(sheets.length, 3);
assert.equal(itemSheets.length, 7);
assert.equal(sheets[0].namespace, "witch-iron");
assert.equal(game.witchIron.api.lineages.list().length, 29);
assert.equal(game.witchIron.api.projects.list().length, 29);
assert.equal(typeof game.witchIron.api.campaign.getState, "function");
assert.equal(game.witchIron.api.inventory.catalog.list().length, 166);
assert.equal(game.witchIron.api.medical.procedures.list().length, 21);
assert.equal(game.witchIron.api.medical.diseases.list().length, 6);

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
