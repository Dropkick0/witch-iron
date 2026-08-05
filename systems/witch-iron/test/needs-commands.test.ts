import assert from "node:assert/strict";
import test from "node:test";
import { emptyActorEffectState } from "../src/effect-state.ts";
import { executeNeedsCommand } from "../src/needs-commands.ts";
import { defaultSurvivalState } from "../src/survival-state.ts";

function harness(actorType = "descendant") {
  let id = 0; let time = 0; const emitted: unknown[] = [];
  const actor: any = {
    uuid: "Actor.patient", type: actorType, items: [],
    system: { survival: defaultSurvivalState("Actor.patient", actorType, 0), effects: emptyActorEffectState(), conditions: [] },
    testUserPermission: (user: any) => user.id === "owner",
    update: async (patch: Record<string, unknown>) => { for (const [key, value] of Object.entries(patch)) actor.system[key.replace("system.", "")] = structuredClone(value); },
  };
  const env = {
    user: () => ({ id: "gm", isGM: true }), activeGmId: () => "gm", resolveActor: async (uuid: string) => uuid === actor.uuid ? actor : null,
    worldTime: () => time, createId: () => `id-${++id}`, now: () => 1_000 + id, emit: (event: unknown) => emitted.push(event),
  };
  return { actor, env, setTime: (value: number) => { time = value; }, emitted };
}

test("Need configuration is GM-only, revisioned, and idempotent", async () => {
  const h = harness(); const command: any = { type: "needs.configure", schemaVersion: 1, commandId: "configure", expectedRevision: 0, actorUuid: h.actor.uuid, needId: "food", trackingMode: "active", anchorTime: 0 };
  const denied = await executeNeedsCommand(command, { ...h.env, user: () => ({ id: "owner", isGM: false }) });
  assert.equal(denied.ok, false); assert.equal(h.actor.system.survival.revision, 0);
  assert.equal((await executeNeedsCommand(command, h.env)).ok, true); assert.equal(h.actor.system.survival.revision, 1);
  assert.equal((await executeNeedsCommand(command, h.env)).ok, true); assert.equal(h.actor.system.survival.receipts.length, 1);
});

test("owners may fulfill ordinary Needs without entering provider resolution IDs", async () => {
  const h = harness(); h.actor.system.survival.needs.food.deprivationStartedAt = 0; h.actor.system.survival.needs.food.currentStage = 1;
  const playerEnv = { ...h.env, user: () => ({ id: "owner", isGM: false }) };
  const base: any = { type: "needs.fulfill", schemaVersion: 1, commandId: "fulfill", expectedRevision: 0, actorUuid: h.actor.uuid, needId: "food", sourceMode: "inventory" };
  const result = await executeNeedsCommand(base, playerEnv);
  assert.equal(result.ok, true); assert.equal(h.actor.system.survival.needs.food.currentStage, 0); assert.equal(h.actor.system.survival.needs.food.sourceMode, "inventory");
});

test("legacy exposure commands fail closed in favor of manual stages", async () => {
  const h = harness(); const playerEnv = { ...h.env, user: () => ({ id: "owner", isGM: false }) };
  const start: any = { type: "needs.exposure.start", schemaVersion: 1, commandId: "start", expectedRevision: 0, actorUuid: h.actor.uuid, needId: "light", exposureId: "terrain:nox:1", sourceMode: "terrain" };
  const result = await executeNeedsCommand(start, playerEnv);
  assert.equal(result.ok, false); assert.match(result.error ?? "", /replaced by Increase Stage/);
  assert.equal(h.actor.system.survival.revision, 0);
});

test("Need reconciliation applies cumulative source-locked Conditions exactly once", async () => {
  const h = harness();
  h.actor.system.survival.needs.water.trackingMode = "exempt"; h.actor.system.survival.needs.sleep.trackingMode = "exempt";
  h.actor.system.survival.needs.food.trackingMode = "active"; h.actor.system.survival.needs.food.deprivationStartedAt = 0; h.setTime(604_800);
  const command: any = { type: "needs.reconcile", schemaVersion: 1, commandId: "reconcile", expectedRevision: 0, actorUuid: h.actor.uuid, needId: "food" };
  assert.equal((await executeNeedsCommand(command, h.env)).ok, true);
  assert.deepEqual(h.actor.system.conditions.map((entry: any) => [entry.id, entry.rating]), [["fatigue", 3], ["pain", 1]]);
  assert.deepEqual(h.actor.system.survival.needs.food.appliedStageIds, ["food.minor.hungry", "food.moderate.ravenous"]);
  assert.equal((await executeNeedsCommand(command, h.env)).ok, true); assert.equal(h.actor.system.effects.manualContributions.length, 3);
});

test("fulfillment preserves suffered Conditions and manual advancement starts a later cycle", async () => {
  const h = harness();
  h.actor.system.survival.needs.water.trackingMode = "exempt"; h.actor.system.survival.needs.sleep.trackingMode = "exempt";
  h.actor.system.survival.needs.food.deprivationStartedAt = 0; h.setTime(604_800);
  assert.equal((await executeNeedsCommand({ type: "needs.reconcile", commandId: "first", expectedRevision: 0, actorUuid: h.actor.uuid, needId: "food" } as any, h.env)).ok, true);
  h.actor.system.effects.manualContributions.push({
    ...structuredClone(h.actor.system.effects.manualContributions[0]), id: "independent-fatigue",
    sourceUuid: "Item.independent", effect: { effectIndex: 0, definition: { type: "ratedCondition", conditionId: "fatigue", rating: 2 }, targetInstanceIds: [], resolution: "resolved" },
  });
  assert.equal((await executeNeedsCommand({ type: "needs.fulfill", commandId: "meal", expectedRevision: 1, actorUuid: h.actor.uuid, needId: "food", sourceMode: "gmAttested" } as any, h.env)).ok, true);
  assert.deepEqual(h.actor.system.conditions.map((entry: any) => [entry.id, entry.rating]), [["fatigue", 3], ["pain", 1]]);
  assert.deepEqual(h.actor.system.survival.needs.food.appliedStageIds, []);
  assert.equal((await executeNeedsCommand({ type: "needs.advance", commandId: "second", expectedRevision: 2, actorUuid: h.actor.uuid, needId: "food" } as any, h.env)).ok, true);
  assert.deepEqual(h.actor.system.conditions.map((entry: any) => [entry.id, entry.rating]), [["fatigue", 5], ["pain", 1]]);
});

test("Need reconciliation applies only the requested Need", async () => {
  const h = harness();
  h.actor.system.survival.needs.food.deprivationStartedAt = 0;
  h.actor.system.survival.needs.water.deprivationStartedAt = 0;
  h.setTime(604_800);
  assert.equal((await executeNeedsCommand({ type: "needs.reconcile", commandId: "food-only", expectedRevision: 0, actorUuid: h.actor.uuid, needId: "food" } as any, h.env)).ok, true);
  assert.deepEqual(h.actor.system.survival.needs.food.appliedStageIds, ["food.minor.hungry", "food.moderate.ravenous"]);
  assert.deepEqual(h.actor.system.survival.needs.water.appliedStageIds, []);
});

test("mandatory choices persist while manual fulfillment never depends on browser time", async () => {
  const sleep = harness(); sleep.setTime(259_200); sleep.actor.system.survival.needs.sleep.pendingChoiceId = "sleep.major.corpse-like";
  const chosen = await executeNeedsCommand({ type: "needs.choice.resolve", commandId: "sleep-choice", expectedRevision: 0, actorUuid: sleep.actor.uuid, needId: "sleep", selection: "sleep" } as any, sleep.env);
  assert.equal(chosen.ok, true); assert.deepEqual(sleep.actor.system.survival.needs.sleep.forcedCommitment, { kind: "sleep", startedAt: 259_200, requiredSeconds: 43_200 });
  sleep.setTime(302_399); assert.equal((await executeNeedsCommand({ type: "needs.fulfill", commandId: "complete", expectedRevision: 1, actorUuid: sleep.actor.uuid, needId: "sleep", sourceMode: "gmAttested" } as any, sleep.env)).ok, true);
  assert.equal(sleep.actor.system.survival.needs.sleep.forcedCommitment, undefined);

  const light = harness(); light.setTime(86_400); Object.assign(light.actor.system.survival.needs.light, { trackingMode: "active", exposureId: "dark:1", deprivationStartedAt: 0, pendingChoiceId: "light.major.pitch-black" });
  assert.equal((await executeNeedsCommand({ type: "needs.choice.resolve", commandId: "hide-choice", expectedRevision: 0, actorUuid: light.actor.uuid, needId: "light", selection: "hide" } as any, light.env)).ok, true);
  light.setTime(259_199); assert.equal((await executeNeedsCommand({ type: "needs.fulfill", commandId: "hide-complete", expectedRevision: 1, actorUuid: light.actor.uuid, needId: "light", sourceMode: "gmAttested" } as any, light.env)).ok, true);
  assert.equal(light.actor.system.survival.needs.light.forcedCommitment, undefined);
});
