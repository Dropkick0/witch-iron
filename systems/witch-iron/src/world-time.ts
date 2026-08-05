import type { WorldSeasonId, WorldTimeInstantV1, WorldTimeUnit } from "@witch-iron/contracts";
import { WORLD_SEASONS, WORLD_TIME_SECONDS } from "@witch-iron/rules";

const seasonSet = new Set<string>(WORLD_SEASONS);

export function worldTimeAt(totalSeconds: number, precision: "season" | "day" | "minute" = "minute"): WorldTimeInstantV1 {
  if (!Number.isSafeInteger(totalSeconds) || totalSeconds < 0) throw new Error("World time must be a non-negative safe integer.");
  const year = Math.floor(totalSeconds / WORLD_TIME_SECONDS.year);
  const withinYear = totalSeconds % WORLD_TIME_SECONDS.year;
  const seasonIndex = Math.floor(withinYear / WORLD_TIME_SECONDS.season);
  const withinSeason = withinYear % WORLD_TIME_SECONDS.season;
  const monthOfSeason = Math.floor(withinSeason / WORLD_TIME_SECONDS.month) + 1;
  const withinMonth = withinSeason % WORLD_TIME_SECONDS.month;
  const weekOfMonth = Math.floor(withinMonth / WORLD_TIME_SECONDS.week) + 1;
  const withinWeek = withinMonth % WORLD_TIME_SECONDS.week;
  const dayOfWeek = Math.floor(withinWeek / WORLD_TIME_SECONDS.day) + 1;
  const secondOfDay = withinWeek % WORLD_TIME_SECONDS.day;
  return freeze({ totalSeconds, year, season: WORLD_SEASONS[seasonIndex]!, monthOfSeason, weekOfMonth, dayOfWeek, secondOfDay, precision } as WorldTimeInstantV1);
}

export function seasonStart(year: number, season: WorldSeasonId, precision: "season" | "day" | "minute" = "season"): WorldTimeInstantV1 {
  if (!Number.isInteger(year) || year < 0) throw new Error("World Year must be a non-negative integer.");
  if (!seasonSet.has(season)) throw new Error("Unknown World Season.");
  return worldTimeAt(year * WORLD_TIME_SECONDS.year + WORLD_SEASONS.indexOf(season) * WORLD_TIME_SECONDS.season, precision);
}

export function durationSeconds(amount: number, unit: WorldTimeUnit): number {
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("Time advancement amount must be a positive integer.");
  const seconds = WORLD_TIME_SECONDS[unit];
  const result = amount * seconds;
  if (!Number.isSafeInteger(result)) throw new Error("Time advancement exceeds the safe range.");
  return result;
}

export interface TimeCheckpointV1 { id: string; kind: "hour" | "night" | "season" | "year"; at: number; }
export function enumerateTimeCheckpoints(fromSeconds: number, toSeconds: number, campaignId = "campaign"): readonly TimeCheckpointV1[] {
  if (!Number.isSafeInteger(fromSeconds) || !Number.isSafeInteger(toSeconds) || fromSeconds < 0 || toSeconds < fromSeconds) throw new Error("Invalid time checkpoint range.");
  const checkpoints = new Map<string, TimeCheckpointV1>();
  // The campaign clock is intentionally Season-only. Hourly and nightly
  // gameplay is resolved by its owning workflow, not by hidden clock queues.
  addBoundaries("season", WORLD_TIME_SECONDS.season);
  return freeze([...checkpoints.values()].sort((a, b) => a.at - b.at || checkpointOrder(a.kind) - checkpointOrder(b.kind)));
  function addBoundaries(kind: TimeCheckpointV1["kind"], interval: number): void {
    let at = Math.floor(fromSeconds / interval) * interval + interval;
    while (at <= toSeconds) { const id = `${kind}:${campaignId}:${Math.floor(at / interval)}`; checkpoints.set(id, { id, kind, at }); at += interval; }
  }
}

export function validateWorldTimeInstant(value: unknown): value is WorldTimeInstantV1 {
  if (!value || typeof value !== "object") return false;
  const raw = value as Partial<WorldTimeInstantV1>;
  if (!Number.isSafeInteger(raw.totalSeconds) || Number(raw.totalSeconds) < 0 || !["season", "day", "minute"].includes(String(raw.precision))) return false;
  try { return JSON.stringify(worldTimeAt(Number(raw.totalSeconds), raw.precision)) === JSON.stringify(raw); } catch { return false; }
}

function checkpointOrder(kind: TimeCheckpointV1["kind"]): number { return ({ hour: 0, night: 1, season: 2, year: 3 })[kind]; }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
