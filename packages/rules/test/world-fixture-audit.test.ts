import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  NEED_STAGE_REGISTRY, RATION_REQUIREMENT_REGISTRY, RATION_SHORTAGE_REGISTRY,
  SEASONAL_ACTION_REGISTRY, SEASONAL_EVENT_REGISTRY, STORM_DURATION_REGISTRY,
  STORM_REGISTRY, TERRAIN_REGISTRY, TRAVEL_BAND_REGISTRY, TRAVEL_MODE_REGISTRY,
  WORLD_TIME_SECONDS,
} from "../src/world.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/world-rules.fixture.json", import.meta.url), "utf8")) as any;
const ids = (values: readonly { id: string }[]) => values.map((entry) => entry.id);

test("independent World fixtures match every closed registry", () => {
  assert.deepEqual(WORLD_TIME_SECONDS, fixture.timeUnits);
  assert.deepEqual(ids(NEED_STAGE_REGISTRY), fixture.needIds);
  assert.deepEqual(ids(TRAVEL_MODE_REGISTRY), fixture.travelModes);
  assert.deepEqual(ids(TRAVEL_BAND_REGISTRY), fixture.navigationBands);
  assert.deepEqual(RATION_SHORTAGE_REGISTRY.map((entry) => entry.diseaseId), fixture.shortageDiseases);
  assert.deepEqual(TRAVEL_BAND_REGISTRY.map((entry) => entry.baseEncounterChecks), fixture.encounterBands);
  for (const [size, expected] of Object.entries(fixture.rationRequirements as Record<string, number[]>)) {
    assert.deepEqual(RATION_REQUIREMENT_REGISTRY.filter((entry) => entry.size === size).map((entry) => entry.units), expected);
  }
  assert.deepEqual(TERRAIN_REGISTRY.map((entry) => ({ id: entry.id, challenges: entry.challenges.map((row) => row.scale), encounters: entry.encounters.length })), fixture.terrain);
  assert.deepEqual(ids(STORM_DURATION_REGISTRY), fixture.stormDurations);
  assert.deepEqual(STORM_REGISTRY.map((entry) => ({ id: entry.id, gem: entry.gem, failures: Object.keys(entry.failures).length })), fixture.storms);
  assert.deepEqual(ids(SEASONAL_ACTION_REGISTRY), fixture.seasonalActions);
  assert.deepEqual(ids(SEASONAL_EVENT_REGISTRY), fixture.seasonalEvents);
  assert.equal(fixture.stormActions.length, 8);
});
