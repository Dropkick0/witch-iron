import {
  HIT_LOCATIONS,
  type BattleWearPolicyGoal,
  type CombatOptionPreview,
  type CoverLocationState,
  type HitLocation,
  type LocationPolicy,
  type LocationTieBreaker,
} from "@witch-iron/contracts";

export interface LocationDecisionOption {
  optionId: string;
  location: HitLocation;
  covered: boolean;
  preview: CombatOptionPreview;
}

export interface BattleWearDecisionOption {
  optionId: string;
  preview: CombatOptionPreview;
}

export function normalizeCoverLocations(value: unknown): CoverLocationState {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Cover must provide one boolean for every general Hit Location.");
  const source = value as Record<string, unknown>;
  const keys = Object.keys(source);
  if (keys.length !== HIT_LOCATIONS.length || keys.some((key) => !(HIT_LOCATIONS as readonly string[]).includes(key))) {
    throw new Error("Cover must contain exactly the six canonical general Hit Locations.");
  }
  const result = {} as Record<HitLocation, boolean>;
  for (const location of HIT_LOCATIONS) {
    if (typeof source[location] !== "boolean") throw new Error(`Cover for ${location} must be boolean.`);
    result[location] = source[location] as boolean;
  }
  return Object.freeze(result) as CoverLocationState;
}

export function emptyCoverLocations(): CoverLocationState {
  return normalizeCoverLocations(Object.fromEntries(HIT_LOCATIONS.map((location) => [location, false])));
}

export function coverBlocksInjury(cover: CoverLocationState, finalLocation: HitLocation): boolean {
  return normalizeCoverLocations(cover)[finalLocation];
}

export function rankLocationOptions(
  options: readonly LocationDecisionOption[],
  policy: LocationPolicy,
  tieBreakers: readonly LocationTieBreaker[],
  authoritativeRandomIndex?: number,
): LocationDecisionOption[] {
  if (options.length === 0) throw new Error("A location policy requires at least one legal option.");
  const unique = new Set(options.map((option) => option.optionId));
  if (unique.size !== options.length) throw new Error("Location option IDs must be unique.");
  if (policy === "manual") return [];
  if (policy === "randomLegal") {
    if (!Number.isInteger(authoritativeRandomIndex) || authoritativeRandomIndex! < 0 || authoritativeRandomIndex! >= options.length) {
      throw new Error("randomLegal requires a persisted authoritative selection index.");
    }
    const selected = options[authoritativeRandomIndex!]!;
    return [selected, ...options.filter((option) => option !== selected)];
  }
  return [...options].sort((left, right) => {
    const primary = primaryLocationComparison(left, right, policy);
    if (primary !== 0) return primary;
    for (const tieBreaker of tieBreakers) {
      const comparison = locationTieComparison(left, right, tieBreaker, authoritativeRandomIndex, options);
      if (comparison !== 0) return comparison;
    }
    return HIT_LOCATIONS.indexOf(left.location) - HIT_LOCATIONS.indexOf(right.location);
  });
}

export function rankBattleWearOptions(
  options: readonly BattleWearDecisionOption[],
  goal: BattleWearPolicyGoal,
  maximumWear: number,
  neverBreakEquipment: boolean,
  allowZeroDamagePrevention: boolean,
): BattleWearDecisionOption[] {
  if (!Number.isInteger(maximumWear) || maximumWear < 0) throw new Error("Battle Wear threshold must be a non-negative integer.");
  const legal = options.filter((option) => option.preview.wearSpent <= maximumWear
    && (!neverBreakEquipment || !option.preview.breaksEquipment)
    && (allowZeroDamagePrevention || option.preview.finalDamage > 0 || option.preview.wearSpent === 0));
  if (legal.length === 0) throw new Error("The Battle Wear policy has no legal options.");
  if (goal === "manual") return [];
  if (goal === "neverSpend") return [...legal].sort((a, b) => a.preview.wearSpent - b.preview.wearSpent || a.optionId.localeCompare(b.optionId));
  return [...legal].sort((left, right) => {
    if (goal === "maximizeFinalDamage") return right.preview.finalDamage - left.preview.finalDamage || left.preview.wearSpent - right.preview.wearSpent || left.optionId.localeCompare(right.optionId);
    if (goal === "preventInjuryIfPossible") {
      const prevention = Number(left.preview.wouldCreateInjury) - Number(right.preview.wouldCreateInjury);
      if (prevention !== 0) return prevention;
    }
    return left.preview.finalDamage - right.preview.finalDamage || left.preview.wearSpent - right.preview.wearSpent || left.optionId.localeCompare(right.optionId);
  });
}

function primaryLocationComparison(left: LocationDecisionOption, right: LocationDecisionOption, policy: LocationPolicy): number {
  if (policy === "lowestProjectedDamage") return left.preview.finalDamage - right.preview.finalDamage;
  if (policy === "highestEffectiveProtection") return right.preview.effectiveProtection - left.preview.effectiveProtection;
  if (policy === "preferCovered") return Number(right.covered) - Number(left.covered);
  if (policy === "protectHead") {
    const tier = (option: LocationDecisionOption) => option.location === "head" ? option.covered ? 3 : 2 : option.covered ? 1 : 0;
    return tier(left) - tier(right);
  }
  return 0;
}

function locationTieComparison(
  left: LocationDecisionOption,
  right: LocationDecisionOption,
  tieBreaker: LocationTieBreaker,
  authoritativeRandomIndex: number | undefined,
  options: readonly LocationDecisionOption[],
): number {
  if (tieBreaker === "lowestProjectedDamage") return left.preview.finalDamage - right.preview.finalDamage;
  if (tieBreaker === "highestEffectiveProtection") return right.preview.effectiveProtection - left.preview.effectiveProtection;
  if (tieBreaker === "lowestLocationSortIndex") return HIT_LOCATIONS.indexOf(left.location) - HIT_LOCATIONS.indexOf(right.location);
  if (tieBreaker === "authoritativeRandom") {
    if (!Number.isInteger(authoritativeRandomIndex) || authoritativeRandomIndex! < 0 || authoritativeRandomIndex! >= options.length) {
      throw new Error("An authoritative random tie-breaker requires a persisted selection index.");
    }
    const selected = options[authoritativeRandomIndex!]!;
    return left === selected ? -1 : right === selected ? 1 : 0;
  }
  throw new Error(`Unknown location tie-breaker: ${String(tieBreaker)}`);
}
