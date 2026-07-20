import assert from "node:assert/strict";
import test from "node:test";
import type { CombatWorkflowRecord } from "@witch-iron/contracts";

const hooks = new Map<string, Array<(...args: any[]) => unknown>>();
Object.assign(globalThis, {
  Hooks: { on(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, [...(hooks.get(name) ?? []), callback]); } },
  foundry: { utils: { escapeHTML: (value: string) => value } },
});
const check = { target: 50, modifiedTarget: 50, originalRoll: 21, roll: 21, reversed: false, naturalHits: 2, hits: 2, outcome: "success" as const };
function record(status: CombatWorkflowRecord["status"] = "awaitingLocation"): CombatWorkflowRecord {
  return { schemaVersion: 1, workflowId: crypto.randomUUID(), revision: 3, status, createdByUserId: "gm", createdAt: "now", updatedAt: "now",
    initiator: { role: "initiator", actorUuid: "Actor.one", actorName: "One", statId: "muscle" },
    opposition: { role: "opposition", actorUuid: "Actor.two", actorName: "Two", statId: "score" }, initiatorCheck: check,
    actingAttacker: "initiator", actingDefender: "opposition", availableHits: 2 };
}
const updates = { relevant: 0, unrelated: 0, resolved: 0 };
const messages: any[] = [
  { flags: { witchIron: { combatWorkflow: record() } }, async update(changes: any) { assert.match(changes.content, /DEFENDER CHOOSES/); updates.relevant++; } },
  { flags: { witchIron: { combatWorkflow: { ...record(), initiator: { ...record().initiator, actorUuid: "Actor.other" }, opposition: { ...record().opposition, actorUuid: "Actor.other-two" } } } }, async update() { updates.unrelated++; } },
  { flags: { witchIron: { combatWorkflow: record("resolved") } }, async update() { updates.resolved++; } },
];
Object.assign(globalThis, { game: { user: { isGM: true }, messages } });
const { registerCombatCardActions, workflowReferencesActor } = await import("../src/chat/combat-actions.ts");

test("Actor and embedded Item events rerender only relevant active cards from stored workflow records", async () => {
  registerCombatCardActions();
  assert.equal(workflowReferencesActor(record(), "Actor.two"), true);
  for (const callback of hooks.get("updateActor") ?? []) callback({ uuid: "Actor.one" });
  await new Promise((resolve) => setTimeout(resolve, 110));
  assert.deepEqual(updates, { relevant: 1, unrelated: 0, resolved: 0 });
  for (const event of ["createItem", "updateItem", "deleteItem"]) for (const callback of hooks.get(event) ?? []) callback({ parent: { uuid: "Actor.two" } });
  await new Promise((resolve) => setTimeout(resolve, 110));
  assert.deepEqual(updates, { relevant: 2, unrelated: 0, resolved: 0 });
});
