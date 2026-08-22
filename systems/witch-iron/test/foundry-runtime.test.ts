import assert from "node:assert/strict";
import test from "node:test";

test("system initializes against the Foundry V14 surface and sheet actions use the public API", async () => {
  const hooks = new Map<string, (...args: unknown[]) => unknown>();
  const sheets: Array<{ namespace: string; sheet: any; options: Record<string, unknown> }> = [];
  const itemSheets: Array<{ namespace: string; sheet: any; options: Record<string, unknown> }> = [];
  const chats: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const actorUpdates: Record<string, unknown>[] = [];
  const settings = new Map<string, Record<string, unknown>>();
  let applicationRenders = 0;

  class MockActorSheetV2 {
    actor: any;
    isEditable: boolean;

    constructor(options: { actor: any }) {
      this.actor = options.actor;
      this.isEditable = true;
    }

    async _prepareContext() { return {}; }
  }

  class MockItemSheetV2 {
    item: any;
    isEditable = true;
    constructor(options: { item: any }) { this.item = options.item; }
    async _prepareContext() { return {}; }
    _processFormData(_event: unknown, _form: unknown, formData: any) { return formData.object ?? {}; }
  }

  class MockApplicationV2 {
    async render() { applicationRenders += 1; }
    async close() {}
  }

  class MockTypeDataModel {
    prepareDerivedData() {}
  }

  class MockField {
    constructor(..._args: unknown[]) {}
  }

  const actor = {
    documentName: "Actor" as const,
    uuid: "Actor.runtime",
    name: "Runtime Descendant",
    img: "icons/svg/mystery-man.svg",
    isOwner: true,
    items: new Map(),
    system: {
      abilities: { muscle: { value: 57, bonus: 5 } },
      conditions: [],
    },
    async update(changes: Record<string, unknown>) { actorUpdates.push(changes); if (changes["system.effects"]) (actor.system as any).effects = changes["system.effects"]; if (changes["system.conditions"]) actor.system.conditions = changes["system.conditions"] as never[]; },
    async createEmbeddedDocuments() { return []; },
  };

  Object.assign(globalThis, {
    Hooks: {
      once(name: string, callback: (...args: unknown[]) => unknown) { hooks.set(name, callback); },
      on(name: string, callback: (...args: unknown[]) => unknown) { hooks.set(name, callback); },
      callAll() {},
    },
    game: {
      user: { id: "gm", isGM: true, active: true, targets: new Set() },
      users: Object.assign([{ id: "gm", isGM: true, active: true, targets: new Set() }], { get(id: string) { return this.find((user: any) => user.id === id); } }),
      socket: { on() {}, emit() {} },
      settings: {
        register(namespace: string, key: string, options: Record<string, unknown>) { settings.set(`${namespace}.${key}`, options); },
        get() { return 3; },
      },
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
        api: { ApplicationV2: MockApplicationV2, HandlebarsApplicationMixin: (Base: unknown) => Base },
        sheets: { ActorSheetV2: MockActorSheetV2, ItemSheetV2: MockItemSheetV2 },
      },
      documents: { collections: { Actors: {
        registerSheet(namespace: string, sheet: unknown, options: Record<string, unknown>) {
          sheets.push({ namespace, sheet, options });
        },
      }, Items: {
        registerSheet(namespace: string, sheet: unknown, options: Record<string, unknown>) {
          itemSheets.push({ namespace, sheet, options });
        },
      } } },
      utils: { escapeHTML: (value: string) => value },
    },
    fromUuid: async () => actor,
    ChatMessage: {
      getSpeaker: () => ({ actor: actor.uuid }),
      async create(data: Record<string, unknown>) { chats.push(data); },
    },
    ui: { notifications: {
      error(message: string) { errors.push(message); },
      info() {},
      warn() {},
    } },
    Item: { async create() { throw new Error("not used"); } },
  });

  await import(`../src/main.ts?runtime=${Date.now()}`);
  await hooks.get("init")?.();

  assert.ok((globalThis as any).game.witchIron.api);
  assert.equal((globalThis as any).game.witchIron.api.version, "2.0.0");
  assert.equal(settings.get("witch-iron.combatInstinctAutoCommit")?.default, false);
  assert.equal(typeof (globalThis as any).game.witchIron.api.combat.workflowForMessage, "function");
  assert.equal(typeof (globalThis as any).game.witchIron.api.combat.coverViewForWorkflow, "function");
  assert.equal(typeof (globalThis as any).game.witchIron.api.combat.legalPreviewsForWorkflow, "function");
  assert.equal(typeof (globalThis as any).game.witchIron.api.combat.previewDamageForWorkflow, "function");
  assert.equal(typeof (globalThis as any).game.witchIron.api.combatInstincts.profileForActor, "function");
  assert.equal(typeof (globalThis as any).game.witchIron.api.combatInstincts.proposalForWorkflow, "function");
  assert.equal((globalThis as any).game.witchIron.api.combat.overwhelmModifier(3, 1), 40);
  assert.equal((globalThis as any).game.witchIron.api.combat.sizeModifier("gigantic"), 10);
  const publicProfile = await (globalThis as any).game.witchIron.api.combat.profileForActor(actor.uuid);
  assert.equal(publicProfile.actorUuid, actor.uuid);
  assert.deepEqual(publicProfile.weapons, []);
  const anatomyProfile = await (globalThis as any).game.witchIron.api.anatomy.profileForActor(actor.uuid);
  assert.equal(anatomyProfile.actorUuid, actor.uuid);
  assert.equal(anatomyProfile.parts.length, 32);
  assert.equal(anatomyProfile.parts.find((part: any) => part.instanceId === "humanoid-007")?.partId, "eye");
  assert.equal(Object.isFrozen(anatomyProfile), true);
  assert.equal(Object.isFrozen(anatomyProfile.parts), true);
  assert.deepEqual(await (globalThis as any).game.witchIron.api.anatomy.legalActionsForActor(actor.uuid), []);
  assert.equal(Object.keys((globalThis as any).CONFIG.Actor.dataModels).length, 3);
  assert.equal(typeof (globalThis as any).game.witchIron.api.campaign.getState, "function");
  assert.equal(typeof (globalThis as any).game.witchIron.api.lines.getDashboard, "function");
  assert.equal((globalThis as any).game.witchIron.api.lineages.list().length, 29);
  assert.equal((globalThis as any).game.witchIron.api.projects.list().length, 29);
  assert.deepEqual(Object.keys((globalThis as any).CONFIG.Item.dataModels), ["weapon", "ammunition", "armor", "concoction", "trapping", "service", "injury", "disease", "spell", "miracle"]);
  assert.deepEqual(sheets.map((entry) => entry.options.types), [["descendant"], ["npc"], ["line"]]);
  assert.deepEqual(itemSheets.map((entry) => entry.options.types), [["weapon"], ["armor"], ["injury"], ["ammunition", "trapping", "service"], ["concoction"], ["disease"], ["spell", "miracle"]]);
  const LineModel = (globalThis as any).CONFIG.Actor.dataModels.line;
  assert.deepEqual(Object.keys(LineModel.defineSchema()), ["state"]);
  assert.throws(() => LineModel.validateJoint({ state: { lineId: "line", schemaVersion: 1, revision: 0, heirs: 6, legacy: 0, members: [], projects: {} } }), /Heirs/);
  const WeaponModel = (globalThis as any).CONFIG.Item.dataModels.weapon;
  const ArmorModel = (globalThis as any).CONFIG.Item.dataModels.armor;
  assert.ok(["catalogId", "catalogVersion", "mechanicalValueMode", "quantity", "inventoryLocation", "instantAccess", "revision", "weaponUse", "baseDamage", "wear", "areaIncludesSelf"].every((key) => key in WeaponModel.defineSchema()));
  assert.throws(() => WeaponModel.validateJoint({ baseDamage: 3, wear: 4 }), /cannot exceed/);
  assert.throws(() => ArmorModel.validateJoint({
    armorValue: 2,
    coveredLocations: ["torso"],
    wearByLocation: { head: 1, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 },
  }), /uncovered/);

  const DescendantSheet = sheets[0]?.sheet;
  assert.deepEqual(DescendantSheet.TABS.sheet.tabs.map((tab: any) => tab.id), ["overview", "equipment", "medicine", "casting", "alchemy"]);
  assert.equal(DescendantSheet.TABS.sheet.initial, "overview");
  assert.equal(DescendantSheet.PARTS.tabs.template, "templates/generic/tab-navigation.hbs");
  assert.deepEqual(DescendantSheet.PARTS.overview.scrollable, [""]);
  assert.deepEqual(DescendantSheet.PARTS.equipment.scrollable, [""]);
  assert.deepEqual(DescendantSheet.PARTS.medicine.scrollable, [""]);
  assert.deepEqual(DescendantSheet.PARTS.casting.scrollable, [""]);
  const sheet = new DescendantSheet({ actor });
  const action = DescendantSheet.DEFAULT_OPTIONS.actions.rollStat;
  await action.call(
    sheet,
    { preventDefault() {} },
    { dataset: { statId: "muscle", label: "Muscle" } },
  );

  assert.equal(chats.length, 0);
  assert.equal(applicationRenders, 1);
  assert.equal(errors.length, 0);

  await DescendantSheet.DEFAULT_OPTIONS.actions.applyCondition.call(
    sheet,
    { preventDefault() {} },
    { closest() { return { querySelector(selector: string) {
      if (selector === "[data-condition-id]") return { value: "pain" };
      if (selector === "[data-condition-rating]") return { value: "2" };
      if (selector === "[data-condition-location]") return { value: "" };
      return null;
    } }; } },
  );
  assert.equal((actorUpdates[0]?.["system.conditions"] as any[])[0]?.id, "pain");
  assert.equal((actorUpdates[0]?.["system.effects"] as any).revision, 1);

  const context = await sheet._prepareContext({});
  assert.deepEqual(context.equipment.weapons, []);
  assert.deepEqual(context.equipment.armor, []);

  const originalUser = (globalThis as any).game.user;
  (globalThis as any).game.user = { id: "observer", isGM: false, active: true, targets: new Set() };
  const observerNpc = {
    ...actor,
    uuid: "Actor.observer-npc",
    type: "npc",
    isOwner: false,
    testUserPermission: () => false,
    system: { ...actor.system, stats: { score: 40 }, combatInstincts: {}, mob: {} },
  };
  const NpcSheet = sheets[1]?.sheet;
  const observerContext = await new NpcSheet({ actor: observerNpc })._prepareContext({});
  assert.deepEqual(observerContext.equipment.inventory.legalActions, []);
  (globalThis as any).game.user = originalUser;

  for (const entry of itemSheets) {
    assert.ok(entry.sheet.prototype instanceof MockItemSheetV2);
  }
  const WeaponSheet = itemSheets[0]?.sheet;
  const weaponSheet = new WeaponSheet({ item: {
    id: "weapon-runtime",
    uuid: "Actor.runtime.Item.weapon-runtime",
    name: "Runtime Sword",
    type: "weapon",
    system: {
      schemaVersion: 1,
      baseDamage: 7,
      wear: 2,
      equipped: true,
      range: 0,
      traitIds: ["balanced"],
      encumbrance: 1,
      description: "",
    },
  } });
  assert.equal((await weaponSheet._prepareContext({})).durability.effectiveDamage, 5);
});
