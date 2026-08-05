import assert from "node:assert/strict";
import test from "node:test";
import { WORLD_TIME_SECONDS } from "@witch-iron/rules";
import { beginNeedExposure, defaultSurvivalState, endNeedExposure, fulfillNeed, needStageAt, normalizeSurvivalState, reconcileNeedStages, setNeedTracking } from "../src/survival-state.ts";

test("new Descendants track Food, Water, and Sleep while NPCs remain exempt", () => {
  const descendant = defaultSurvivalState("Actor.d", "descendant", 100);
  assert.deepEqual(Object.entries(descendant.needs).filter(([, value]) => value.trackingMode === "active").map(([id]) => id), ["water", "food", "sleep"]);
  assert.equal(Object.values(defaultSurvivalState("Actor.n", "npc", 100).needs).every((value) => value.trackingMode === "exempt"), true);
});

test("Need thresholds are cumulative and source locked", () => {
  let state = defaultSurvivalState("Actor.d", "descendant", 0);
  state = setNeedTracking(state, "water", "suspended", 0);
  state = setNeedTracking(state, "sleep", "suspended", 0);
  state = setNeedTracking(state, "food", "active", 0);
  assert.equal(needStageAt(state.needs.food, WORLD_TIME_SECONDS.day)?.label, "Hungry");
  assert.equal(needStageAt(state.needs.food, WORLD_TIME_SECONDS.week)?.label, "Ravenous");
  assert.deepEqual(reconcileNeedStages(state, WORLD_TIME_SECONDS.week).map((entry) => entry.id), ["food.minor.hungry", "food.moderate.ravenous"]);
  state.needs.food.appliedStageIds.push("food.minor.hungry");
  assert.deepEqual(reconcileNeedStages(state, WORLD_TIME_SECONDS.week).map((entry) => entry.id), ["food.moderate.ravenous"]);
});

test("fulfillment clears manual stages without starting a hidden timer", () => {
  const state = setNeedTracking(defaultSurvivalState("Actor.d", "descendant", 0), "water", "active", 0);
  state.needs.water.appliedStageIds.push("water.minor.thirsty"); state.needs.water.currentStage = 1;
  const fulfilled = fulfillNeed(state, "water", WORLD_TIME_SECONDS.day);
  assert.equal(fulfilled.needs.water.currentStage, 0); assert.deepEqual(fulfilled.needs.water.appliedStageIds, []);
  assert.equal(fulfilled.needs.water.deprivationStartedAt, undefined);
});

test("Air and Light exposure require stable matching IDs", () => {
  let state = defaultSurvivalState("Actor.d", "descendant", 0);
  state = beginNeedExposure(state, "air", "storm:red:air", 50);
  assert.equal(state.needs.air.trackingMode, "active"); assert.equal(state.needs.air.exposureId, "storm:red:air");
  assert.throws(() => endNeedExposure(state, "air", "wrong", 60), /MISMATCH/);
  state = endNeedExposure(state, "air", "storm:red:air", 60);
  assert.equal(state.needs.air.trackingMode, "exempt"); assert.equal(state.needs.air.exposureId, undefined);
});

test("legacy Actors begin tracking at the migration anchor without retroactive deprivation", () => {
  const state = normalizeSurvivalState(undefined, "Actor.old", "descendant", 12_345);
  assert.equal(state.anchoredAt, 12_345); assert.equal(state.needs.food.deprivationStartedAt, 12_345);
  assert.deepEqual(reconcileNeedStages(state, 12_345), []);
});
