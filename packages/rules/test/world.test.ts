import assert from "node:assert/strict";
import test from "node:test";
import {
  NEED_STAGE_REGISTRY, RATION_REQUIREMENT_REGISTRY, RATION_SHORTAGE_REGISTRY, SEASONAL_ACTION_REGISTRY,
  SEASONAL_EVENT_REGISTRY, STORM_DURATION_REGISTRY, STORM_REGISTRY, STORM_ZONE_OPPOSITION, TERRAIN_REGISTRY,
  TRAVEL_BAND_REGISTRY, TRAVEL_MODE_REGISTRY, WORLD_TIME_SECONDS, assertWorldRegistryIntegrity, shortageOpposition,
  encounterChecker, navigationOpposition, rationRequirement, travelDurationWithinPrintedRange, travelEncounterCount,
} from "../src/world.ts";

test("world registries contain every authoritative fixture exactly once", () => {
  assert.doesNotThrow(assertWorldRegistryIntegrity);
  assert.equal(Object.keys(WORLD_TIME_SECONDS).length, 8);
  assert.equal(NEED_STAGE_REGISTRY.length, 15);
  assert.equal(TRAVEL_MODE_REGISTRY.length, 4);
  assert.equal(TRAVEL_BAND_REGISTRY.length, 3);
  assert.equal(RATION_REQUIREMENT_REGISTRY.length, 18);
  assert.equal(RATION_SHORTAGE_REGISTRY.length, 3);
  assert.equal(TERRAIN_REGISTRY.length, 8);
  assert.equal(TERRAIN_REGISTRY.flatMap((entry) => entry.challenges).length, 24);
  assert.equal(TERRAIN_REGISTRY.flatMap((entry) => entry.encounters).length, 48);
  assert.equal(STORM_DURATION_REGISTRY.length, 3);
  assert.equal(STORM_REGISTRY.length, 8);
  assert.equal(STORM_REGISTRY.flatMap((entry) => Object.values(entry.failures)).length, 24);
  assert.equal(SEASONAL_ACTION_REGISTRY.length, 11);
  assert.equal(SEASONAL_EVENT_REGISTRY.length, 40);
});

test("Witch Iron calendar constants preserve the 336-day year", () => {
  assert.equal(WORLD_TIME_SECONDS.round, 10);
  assert.equal(WORLD_TIME_SECONDS.week, 7 * WORLD_TIME_SECONDS.day);
  assert.equal(WORLD_TIME_SECONDS.month, 4 * WORLD_TIME_SECONDS.week);
  assert.equal(WORLD_TIME_SECONDS.season, 3 * WORLD_TIME_SECONDS.month);
  assert.equal(WORLD_TIME_SECONDS.year, 4 * WORLD_TIME_SECONDS.season);
  assert.equal(WORLD_TIME_SECONDS.year / WORLD_TIME_SECONDS.day, 336);
});

test("ration requirements preserve all six sizes and three bands", () => {
  assert.deepEqual(RATION_REQUIREMENT_REGISTRY.filter((entry) => entry.size === "medium").map((entry) => entry.units), [4, 8, 16]);
  assert.deepEqual(RATION_REQUIREMENT_REGISTRY.filter((entry) => entry.size === "gigantic").map((entry) => entry.units), [32, 64, 128]);
  assert.equal(TRAVEL_MODE_REGISTRY.find((entry) => entry.id === "ship")?.rationMultiplier, 2);
});

test("ration shortages scale Rotfever once per complete group of five", () => {
  assert.equal(shortageOpposition(0), undefined);
  assert.deepEqual(shortageOpposition(1), { diseaseId: "gravelhack", oppositionHits: 2 });
  assert.deepEqual(shortageOpposition(4), { diseaseId: "dysentery", oppositionHits: 4 });
  assert.deepEqual(shortageOpposition(5), { diseaseId: "rotfever", oppositionHits: 8 });
  assert.deepEqual(shortageOpposition(9), { diseaseId: "rotfever", oppositionHits: 8 });
  assert.deepEqual(shortageOpposition(10), { diseaseId: "rotfever", oppositionHits: 10 });
});

test("Travel math preserves navigation, supply, encounter, and tie-break order", () => {
  assert.equal(navigationOpposition("months", "ship"), 3);
  assert.equal(rationRequirement("medium", "weeks", "ship"), 16);
  assert.equal(travelEncounterCount("months", "mounted", -1, false), 1);
  assert.equal(travelEncounterCount("months", "mounted", -1, true), 2);
  assert.equal(travelEncounterCount("days", "ship", -5, true), 0);
  assert.equal(encounterChecker([{ tokenUuid: "Token.b", luck: 12 }, { tokenUuid: "Token.a", luck: 12 }]).tokenUuid, "Token.a");
});

test("every Travel mode, band, size, shortage, seasonal delta, and Encumbrance branch is closed", () => {
  for (const band of TRAVEL_BAND_REGISTRY) for (const mode of TRAVEL_MODE_REGISTRY) {
    assert.equal(navigationOpposition(band.id, mode.id), Math.max(0, band.navigationOppositionHits - mode.navigationHitsEasier));
    for (const seasonalDelta of [-2, -1, 0, 1, 2]) {
      const unencumbered = Math.max(0, band.baseEncounterChecks + seasonalDelta - mode.encounterReduction);
      assert.equal(travelEncounterCount(band.id, mode.id, seasonalDelta, false), unencumbered);
      assert.equal(travelEncounterCount(band.id, mode.id, seasonalDelta, true), unencumbered * 2);
    }
  }
  for (const entry of RATION_REQUIREMENT_REGISTRY) for (const mode of TRAVEL_MODE_REGISTRY) {
    assert.equal(rationRequirement(entry.size, entry.band, mode.id), entry.units * mode.rationMultiplier);
  }
  for (let shortage = 1; shortage <= 20; shortage += 1) {
    const result = shortageOpposition(shortage)!;
    if (shortage <= 2) assert.deepEqual(result, { diseaseId: "gravelhack", oppositionHits: 2 });
    else if (shortage <= 4) assert.deepEqual(result, { diseaseId: "dysentery", oppositionHits: 4 });
    else assert.deepEqual(result, { diseaseId: "rotfever", oppositionHits: 6 + 2 * Math.floor(shortage / 5) });
  }
  assert.equal(encounterChecker([{ tokenUuid: "Token.c", luck: 2 }, { tokenUuid: "Token.b", luck: 8 }, { tokenUuid: "Token.a", luck: 8 }]).tokenUuid, "Token.a");
});

test("out-of-range narrative durations require explicit GM band attestation", () => {
  assert.equal(travelDurationWithinPrintedRange("days", 1), true); assert.equal(travelDurationWithinPrintedRange("days", 8), false);
  assert.equal(travelDurationWithinPrintedRange("weeks", 1), false); assert.equal(travelDurationWithinPrintedRange("weeks", 4), true);
  assert.equal(travelDurationWithinPrintedRange("months", 12), true); assert.equal(travelDurationWithinPrintedRange("months", 13), false);
});

test("Minera moderate Victory at a Cost remains explicit and fail closed", () => {
  const challenge = TERRAIN_REGISTRY.find((entry) => entry.id === "minera-swamps")?.challenges.find((entry) => entry.scale === "moderate");
  assert.equal(challenge?.unresolved, true);
  assert.match(challenge?.unresolvedReason ?? "", /omits the second/i);
});

test("all 24 Terrain rows and 48 Encounter entries preserve their closed preparation contract", () => {
  for (const terrain of TERRAIN_REGISTRY) {
    assert.equal(terrain.challenges.length, 3);
    assert.equal(terrain.encounters.length, 6);
    assert.deepEqual(terrain.challenges.map((row) => row.oppositionHits), [2, 4, 6]);
    for (const [index, row] of terrain.challenges.entries()) {
      assert.equal(row.id, `${terrain.id}.${["minor", "moderate", "major"][index]}`);
      assert.equal(Boolean(row.trigger.trim() && row.failure.trim() && row.victoryAtCost.trim()), true);
      const exactText = /exact|named|half current|all carried|d6|2d6/i.test(`${row.failure} ${row.victoryAtCost}`);
      assert.equal(row.requiresExactMethod, exactText);
      assert.equal(row.unresolved, terrain.id === "minera-swamps" && row.scale === "moderate");
    }
    assert.equal(new Set(terrain.encounters).size, 6);
  }
});

test("storm opposition and gem mapping are exact", () => {
  assert.deepEqual(STORM_ZONE_OPPOSITION, { edge: 2, body: 4, heart: 6 });
  assert.equal(STORM_REGISTRY.find((entry) => entry.windId === "blue")?.gem, "Sapphire");
  assert.equal(STORM_REGISTRY.find((entry) => entry.windId === "white")?.gem, "Diamond");
});

test("all Storm durations, zones, outcomes, action guidance, failures, and gems are explicit", () => {
  assert.deepEqual(STORM_DURATION_REGISTRY.map((entry) => [entry.id, entry.rollMinimum, entry.rollMaximum, entry.unit]), [
    ["passing", 1, 3, "round"], ["hunting", 4, 5, "hour"], ["settled", 6, 6, "day"],
  ]);
  assert.equal(new Set(STORM_REGISTRY.map((entry) => entry.gem)).size, 8);
  for (const storm of STORM_REGISTRY) {
    assert.equal(Boolean(storm.goal.trim() && storm.draw.trim() && storm.gem.trim()), true);
    for (const zone of ["edge", "body", "heart"] as const) {
      assert.equal([2, 4, 6].includes(STORM_ZONE_OPPOSITION[zone]), true);
      assert.equal(storm.failures[zone].trim().length > 0, true);
      assert.match(storm.failures[zone], /Corruption [123]/);
    }
  }
  assert.equal(STORM_REGISTRY.length, 8, "the eight canonical Storms provide all eight action-guidance contexts");
});

test("seasonal numeric effects are closed to their named scope", () => {
  assert.deepEqual(SEASONAL_EVENT_REGISTRY.find((entry) => entry.id === "spring.2")?.numericEffects, { roadTravelLengthSteps: 1, riverEncounterChecks: -1 });
  assert.deepEqual(SEASONAL_EVENT_REGISTRY.find((entry) => entry.id === "winter.2")?.numericEffects, { overlandTravelLengthSteps: 1 });
  assert.deepEqual(SEASONAL_EVENT_REGISTRY.find((entry) => entry.id === "winter.9")?.numericEffects, {});
});

test("every Seasonal Action and all 40 Season/roll Event positions are unique and bounded", () => {
  assert.equal(SEASONAL_ACTION_REGISTRY.filter((entry) => entry.size === "major").length, 7);
  assert.equal(SEASONAL_ACTION_REGISTRY.filter((entry) => entry.size === "minor").length, 4);
  for (const action of SEASONAL_ACTION_REGISTRY) assert.equal(Boolean(action.id && action.label && action.outcome && action.provider), true);
  for (const season of ["spring", "summer", "autumn", "winter"] as const) {
    const events = SEASONAL_EVENT_REGISTRY.filter((entry) => entry.season === season).sort((a, b) => a.roll - b.roll);
    assert.deepEqual(events.map((entry) => entry.roll), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const event of events) {
      assert.equal(event.id, `${season}.${event.roll}`);
      assert.equal(Boolean(event.label.trim() && event.description.trim()), true);
      assert.equal(Object.values(event.numericEffects).every(Number.isFinite), true);
    }
  }
});
