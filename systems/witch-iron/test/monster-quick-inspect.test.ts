import assert from "node:assert/strict";
import test from "node:test";

class MockApplicationV2 { async render() {} async close() {} }
Object.assign(globalThis, {
  foundry: { applications: { api: { ApplicationV2: MockApplicationV2, HandlebarsApplicationMixin: (Base: unknown) => Base } } },
  Hooks: { on() {} },
  game: { user: { id: "player", isGM: false, targets: new Set() } },
  canvas: { tokens: { controlled: [] } },
});

const { buildMonsterQuickInspectProjection } = await import("../src/monster-quick-inspect.ts");
class ItemCollection extends Map<string, any> { [Symbol.iterator](): MapIterator<any> { return this.values(); } }

function npc(owner = false): any {
  const actor: any = {
    documentName: "Actor", uuid: "Actor.monster", name: "Ashen Hound", img: "hound.webp",
    type: "npc", isOwner: owner, testUserPermission: () => owner,
    system: {
      hd: 4, stats: { score: 55, damage: 7, weaponDamage: 2, soak: 5, armorValue: 1, attacks: 2, speed: 40 },
      specialized: ["muscle", "willpower"], inept: ["finesse"], qualities: ["Undead", "Ravenous Bite"],
      flaw: "Obsessed", conditions: [{ id: "pain", rating: 2 }],
    },
    items: new ItemCollection(),
  };
  actor.items.set("bite", {
    documentName: "Item", id: "bite", uuid: "Actor.monster.Item.bite", name: "Bite", type: "weapon",
    system: { schemaVersion: 4, baseDamage: 6, wear: 0, maximumWear: 6, equipped: true, range: 0, attackMode: "melee", checkStatId: "score", configurationStatus: "configured", mechanicsSource: "explicit", traitIds: [], encumbrance: 0, description: "" },
  });
  return actor;
}

test("Monster Quick Inspect is a frozen source-backed projection and never mutates the Actor", () => {
  const actor = npc(false);
  const before = structuredClone(actor.system);
  const projection: any = buildMonsterQuickInspectProjection(actor, { id: "player", isGM: false });
  assert.equal(projection.name, "Ashen Hound");
  assert.deepEqual(projection.stats.map((entry: any) => entry.label), ["HD", "Score", "Damage", "Soak", "Speed", "Attacks"]);
  assert.equal(projection.stats[0].value, 4);
  assert.deepEqual(projection.specialized, ["muscle", "willpower"]);
  assert.equal(projection.weapon.name, "Bite");
  assert.equal(projection.canControl, false);
  assert.equal(projection.canSeeDebug, false);
  assert.equal(Object.isFrozen(projection), true);
  assert.deepEqual(actor.system, before);
});

test("Monster Quick Inspect remains read-only while exposing full-sheet navigation only to an owner or GM", () => {
  const owner: any = buildMonsterQuickInspectProjection(npc(true), { id: "player", isGM: false });
  const gm: any = buildMonsterQuickInspectProjection(npc(false), { id: "gm", isGM: true });
  const unowned: any = buildMonsterQuickInspectProjection(npc(false), { id: "player", isGM: false });
  assert.equal(owner.canControl, true);
  assert.equal(gm.canControl, true);
  assert.equal(unowned.canControl, false);
  assert.equal("canAttack" in owner, false);
  assert.equal(gm.canSeeDebug, true);
});

test("Monster Quick Inspect rejects non-NPC Actors", () => {
  const actor = npc();
  actor.type = "descendant";
  assert.throws(() => buildMonsterQuickInspectProjection(actor, { id: "player", isGM: false }), /NPC Actors only/);
});
