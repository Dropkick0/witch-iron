import assert from "node:assert/strict";
import test from "node:test";
import { WORLD_TIME_SECONDS } from "@witch-iron/rules";
import { durationSeconds, enumerateTimeCheckpoints, seasonStart, validateWorldTimeInstant, worldTimeAt } from "../src/world-time.ts";

test("world time converts exact Witch Iron calendar boundaries", () => {
  assert.deepEqual(worldTimeAt(0), { totalSeconds: 0, year: 0, season: "spring", monthOfSeason: 1, weekOfMonth: 1, dayOfWeek: 1, secondOfDay: 0, precision: "minute" });
  assert.deepEqual(worldTimeAt(WORLD_TIME_SECONDS.season), { totalSeconds: WORLD_TIME_SECONDS.season, year: 0, season: "summer", monthOfSeason: 1, weekOfMonth: 1, dayOfWeek: 1, secondOfDay: 0, precision: "minute" });
  assert.equal(worldTimeAt(WORLD_TIME_SECONDS.year - 1).season, "winter");
  assert.equal(worldTimeAt(WORLD_TIME_SECONDS.year).year, 1);
});

test("season-only legacy anchors never invent sub-season time", () => {
  const value = seasonStart(12, "autumn");
  assert.equal(value.precision, "season");
  assert.equal(value.monthOfSeason, 1); assert.equal(value.weekOfMonth, 1); assert.equal(value.dayOfWeek, 1); assert.equal(value.secondOfDay, 0);
  assert.equal(validateWorldTimeInstant(value), true);
  assert.equal(validateWorldTimeInstant({ ...value, dayOfWeek: 2 }), false);
});

test("time durations reject fractional, zero, negative, and unsafe advances", () => {
  assert.equal(durationSeconds(2, "week"), 2 * WORLD_TIME_SECONDS.week);
  for (const amount of [0, -1, 1.5]) assert.throws(() => durationSeconds(amount, "day"));
  assert.throws(() => durationSeconds(Number.MAX_SAFE_INTEGER, "year"));
});

test("checkpoint enumeration creates only stable Season boundaries", () => {
  const values = enumerateTimeCheckpoints(WORLD_TIME_SECONDS.day - 10, WORLD_TIME_SECONDS.day + WORLD_TIME_SECONDS.hour, "campaign-1");
  assert.deepEqual(values, []);
  const year = enumerateTimeCheckpoints(WORLD_TIME_SECONDS.year - 1, WORLD_TIME_SECONDS.year, "campaign-1");
  assert.deepEqual(year.map((value) => [value.id, value.kind]), [["season:campaign-1:4", "season"]]);
});
