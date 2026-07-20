import assert from "node:assert/strict";
import test from "node:test";
import type { WitchIronEvent } from "@witch-iron/contracts";
import { createCommandExecutor, type CommandEnvironment } from "../src/commands.ts";

function harness(owner = true) {
  const events: WitchIronEvent[] = [];
  const chats: unknown[] = [];
  const updates: Record<string, unknown>[] = [];
  const actor = {
    documentName: "Actor" as const,
    uuid: "Actor.test",
    name: "Test Descendant",
    isOwner: owner,
    system: { abilities: { muscle: { value: 56, bonus: 5 } }, conditions: [] },
    async update(changes: Record<string, unknown>) {
      updates.push(changes);
      if (Array.isArray(changes["system.conditions"])) {
        actor.system.conditions = changes["system.conditions"];
      }
    },
  };
  const environment: CommandEnvironment = {
    async resolveActor() { return actor; },
    async postCheck(...args) { chats.push(args); },
    async postQuarrel(...args) { chats.push(args); },
    emit(value) { events.push(value); },
    createId() { return "event-1"; },
    now() { return 123; },
  };
  return { actor, chats, events, execute: createCommandExecutor(environment), updates };
}

test("check commands return structured results, chat, and immutable events", async () => {
  const { chats, events, execute } = harness();
  const result = await execute({
    type: "check.roll",
    actorUuid: "Actor.test",
    statId: "muscle",
    label: "Muscle",
    request: { target: 99, roll: 42 },
  });
  assert.equal(result.ok, true);
  assert.equal((result.data as { target: number }).target, 56);
  assert.equal(chats.length, 1);
  assert.equal(events[0]?.type, "check.resolved");
  assert.equal(events[0]?.id, "event-1");
  assert.equal(Object.isFrozen(events[0]), true);
  assert.equal(Object.isFrozen(events[0]?.payload), true);
});

test("actor checks reject missing stat IDs", async () => {
  const { execute } = harness();
  const result = await execute({
    type: "check.roll",
    actorUuid: "Actor.test",
    label: "Suspicious Check",
    request: { target: 99, roll: 42 },
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /stat ID/);
});

test("NPC checks derive their target from Score", async () => {
  const fixture = harness();
  Object.assign(fixture.actor.system, { stats: { score: 43 } });
  const result = await fixture.execute({
    type: "check.roll",
    actorUuid: "Actor.test",
    statId: "score",
    label: "Score",
    request: { target: 99, roll: 31 },
    createChatMessage: false,
  });
  assert.equal(result.ok, true);
  assert.equal((result.data as { target: number }).target, 43);
});

test("condition commands mutate through an owned Actor update", async () => {
  const { execute, updates } = harness();
  const result = await execute({
    type: "condition.apply",
    actorUuid: "Actor.test",
    condition: { id: "bleed", rating: 2 },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(updates, [{ "system.conditions": [{ id: "bleed", rating: 2 }] }]);
});

test("condition commands fail safely without ownership", async () => {
  const { events, execute, updates } = harness(false);
  const result = await execute({
    type: "condition.apply",
    actorUuid: "Actor.test",
    condition: { id: "pain", rating: 1 },
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /do not own/);
  assert.equal(updates.length, 0);
  assert.equal(events.length, 0);
});
