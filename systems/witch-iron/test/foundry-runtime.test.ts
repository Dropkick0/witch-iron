import assert from "node:assert/strict";
import test from "node:test";

test("system initializes against the Foundry V14 surface and sheet actions use the public API", async () => {
  const hooks = new Map<string, (...args: unknown[]) => unknown>();
  const sheets: Array<{ namespace: string; sheet: any; options: Record<string, unknown> }> = [];
  const chats: Record<string, unknown>[] = [];
  const errors: string[] = [];

  class MockActorSheetV2 {
    actor: any;
    isEditable: boolean;

    constructor(options: { actor: any }) {
      this.actor = options.actor;
      this.isEditable = true;
    }

    async _prepareContext() { return {}; }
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
    system: {
      abilities: { muscle: { value: 57, bonus: 5 } },
      conditions: [],
    },
    async update() {},
  };

  Object.assign(globalThis, {
    Hooks: {
      once(name: string, callback: (...args: unknown[]) => unknown) { hooks.set(name, callback); },
      callAll() {},
    },
    game: {
      settings: {
        register() {},
        get() { return 3; },
      },
    },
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
        api: { HandlebarsApplicationMixin: (Base: unknown) => Base },
        sheets: { ActorSheetV2: MockActorSheetV2 },
      },
      documents: { collections: { Actors: {
        registerSheet(namespace: string, sheet: unknown, options: Record<string, unknown>) {
          sheets.push({ namespace, sheet, options });
        },
      } } },
      utils: { escapeHTML: (value: string) => value },
    },
    fromUuid: async () => actor,
    ChatMessage: {
      getSpeaker: () => ({ actor: actor.uuid }),
      async create(data: Record<string, unknown>) { chats.push(data); },
    },
    ui: { notifications: { error(message: string) { errors.push(message); } } },
  });

  await import(`../src/main.ts?runtime=${Date.now()}`);
  await hooks.get("init")?.();

  assert.ok((globalThis as any).game.witchIron.api);
  assert.equal((globalThis as any).game.witchIron.api.combat.overwhelmModifier(3, 1), 40);
  assert.equal((globalThis as any).game.witchIron.api.combat.sizeModifier("gigantic"), 10);
  assert.equal(Object.keys((globalThis as any).CONFIG.Actor.dataModels).length, 2);
  assert.deepEqual(sheets.map((entry) => entry.options.types), [["descendant"], ["npc"]]);

  const DescendantSheet = sheets[0]?.sheet;
  const sheet = new DescendantSheet({ actor });
  const action = DescendantSheet.DEFAULT_OPTIONS.actions.rollStat;
  await action.call(
    sheet,
    { preventDefault() {} },
    { dataset: { statId: "muscle", label: "Muscle" } },
  );

  assert.equal(chats.length, 1);
  assert.equal(errors.length, 0);
});
