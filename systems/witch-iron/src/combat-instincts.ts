import {
  COMBAT_INSTINCT_SCHEMA_VERSION,
  HIT_LOCATIONS,
  type BattleWearPolicyGoal,
  type CombatInstinctExecutionMode,
  type CombatInstinctProfile,
  type CoverPolicyMode,
  type LocationPolicy,
  type LocationTieBreaker,
} from "@witch-iron/contracts";
import { emptyCoverLocations, normalizeCoverLocations } from "@witch-iron/rules";

const EXECUTION_MODES: CombatInstinctExecutionMode[] = ["askGM", "propose", "autoCommit"];
const LOCATION_POLICIES: LocationPolicy[] = ["manual", "randomLegal", "lowestProjectedDamage", "highestEffectiveProtection", "protectHead", "preferCovered"];
const TIE_BREAKERS: LocationTieBreaker[] = ["lowestProjectedDamage", "highestEffectiveProtection", "lowestLocationSortIndex", "authoritativeRandom"];
const COVER_MODES: CoverPolicyMode[] = ["manual", "configured", "none"];
const WEAR_GOALS: BattleWearPolicyGoal[] = ["manual", "neverSpend", "minimizeFinalDamage", "preventInjuryIfPossible", "maximizeFinalDamage"];

export function defaultCombatInstinctProfile(): CombatInstinctProfile {
  return {
    schemaVersion: COMBAT_INSTINCT_SCHEMA_VERSION,
    executionMode: "propose",
    locationPolicy: "protectHead",
    locationTieBreakers: ["lowestProjectedDamage", "highestEffectiveProtection", "lowestLocationSortIndex"],
    coverPolicy: { mode: "none", locations: emptyCoverLocations() },
    battleWearPolicy: {
      offensiveGoal: "neverSpend",
      defensiveGoal: "minimizeFinalDamage",
      maximumWeaponWear: 0,
      maximumArmorWear: 0,
      neverBreakEquipment: true,
      allowZeroDamagePrevention: true,
    },
  };
}

export function normalizeCombatInstinctProfile(value: unknown): CombatInstinctProfile {
  const fallback = defaultCombatInstinctProfile();
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const source = value as Record<string, any>;
  const executionMode = member(source.executionMode ?? fallback.executionMode, EXECUTION_MODES, "execution mode");
  const locationPolicy = member(source.locationPolicy ?? fallback.locationPolicy, LOCATION_POLICIES, "location policy");
  const ties = Array.isArray(source.locationTieBreakers) ? source.locationTieBreakers.map((entry) => member(entry, TIE_BREAKERS, "location tie-breaker")) : fallback.locationTieBreakers;
  const cover = source.coverPolicy && typeof source.coverPolicy === "object" ? source.coverPolicy : fallback.coverPolicy;
  const coverMode = member(cover.mode ?? fallback.coverPolicy.mode, COVER_MODES, "Cover policy");
  const sourceLabel = typeof cover.sourceLabel === "string" ? bounded(cover.sourceLabel, 80) : undefined;
  const wear = source.battleWearPolicy && typeof source.battleWearPolicy === "object" ? source.battleWearPolicy : fallback.battleWearPolicy;
  return {
    schemaVersion: COMBAT_INSTINCT_SCHEMA_VERSION,
    executionMode,
    locationPolicy,
    locationTieBreakers: [...new Set(ties)],
    coverPolicy: { mode: coverMode, locations: normalizeCoverLocations(cover.locations ?? fallback.coverPolicy.locations), ...(sourceLabel ? { sourceLabel } : {}) },
    battleWearPolicy: {
      offensiveGoal: member(wear.offensiveGoal ?? fallback.battleWearPolicy.offensiveGoal, WEAR_GOALS, "offensive Battle Wear goal"),
      defensiveGoal: member(wear.defensiveGoal ?? fallback.battleWearPolicy.defensiveGoal, WEAR_GOALS, "defensive Battle Wear goal"),
      maximumWeaponWear: nonNegativeInteger(wear.maximumWeaponWear ?? fallback.battleWearPolicy.maximumWeaponWear, "maximum Weapon Wear"),
      maximumArmorWear: nonNegativeInteger(wear.maximumArmorWear ?? fallback.battleWearPolicy.maximumArmorWear, "maximum Armor Wear"),
      neverBreakEquipment: wear.neverBreakEquipment !== false,
      allowZeroDamagePrevention: wear.allowZeroDamagePrevention !== false,
    },
  };
}

export function combatInstinctChoices() {
  return { executionModes: EXECUTION_MODES, locationPolicies: LOCATION_POLICIES, tieBreakers: TIE_BREAKERS, coverModes: COVER_MODES, wearGoals: WEAR_GOALS, locations: HIT_LOCATIONS } as const;
}

function member<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (!allowed.includes(value as T)) throw new Error(`Unknown ${label}: ${String(value)}`);
  return value as T;
}
function nonNegativeInteger(value: unknown, label: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new Error(`${label} must be a non-negative integer.`);
  return number;
}
function bounded(value: string, maximum: number): string { return value.trim().slice(0, maximum); }
