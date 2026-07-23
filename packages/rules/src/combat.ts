import {
  HIT_LOCATIONS,
  type CombatDamageRequest,
  type CombatDamageResult,
  type CreatureSize,
  type HitLocation,
  type InjurySeverity,
  type MobDamageRequest,
  type MobDamageResult,
  type MobScale,
} from "@witch-iron/contracts";
import type { RandomSource } from "./checks.ts";

export const HIT_LOCATION_MOVE_COST = 2;
export const MOB_DAMAGE_PER_BODY = 5;

const ADJACENT_LOCATIONS: Readonly<Record<HitLocation, readonly HitLocation[]>> = {
  head: ["torso"],
  torso: ["head", "leftArm", "rightArm", "leftLeg", "rightLeg"],
  leftArm: ["torso"],
  rightArm: ["torso"],
  leftLeg: ["torso"],
  rightLeg: ["torso"],
};

export function resolveCombatDamage(
  request: CombatDamageRequest,
  random: RandomSource = Math.random,
): CombatDamageResult {
  assertNonNegative(request.attackerDamage, "Attacker Damage");
  assertNonNegative(request.defenderSoak, "Defender Soak");
  assertInteger(request.netHits, "Net Hits");
  if (request.netHits < 0) throw new RangeError("Combat Damage requires non-negative winning Net Hits.");
  assertLocation(request.initialLocation);

  const locationPath = [...(request.locationPath ?? [])];
  let location = request.initialLocation;
  let remainingHits = request.netHits;
  for (const destination of locationPath) {
    assertLocation(destination);
    if (!ADJACENT_LOCATIONS[location].includes(destination)) {
      throw new Error(`${destination} is not adjacent to ${location}.`);
    }
    if (remainingHits < HIT_LOCATION_MOVE_COST) {
      throw new Error(`Moving a Hit Location requires ${HIT_LOCATION_MOVE_COST} remaining Hits.`);
    }
    remainingHits -= HIT_LOCATION_MOVE_COST;
    location = destination;
  }

  const weaponWearSpent = request.weaponWearSpent ?? 0;
  const armorWearSpent = request.armorWearSpent ?? 0;
  assertNonNegativeInteger(weaponWearSpent, "Weapon Battle Wear");
  assertNonNegativeInteger(armorWearSpent, "Armor Battle Wear");

  const armorRolls = request.armorRolls === undefined
    ? Array.from({ length: armorWearSpent }, () => rollD6(random))
    : [...request.armorRolls];
  if (armorRolls.length !== armorWearSpent) {
    throw new Error("Armor roll count must equal Armor Battle Wear spent.");
  }
  for (const roll of armorRolls) assertD6(roll);

  const baseDamage = Math.max(0, request.attackerDamage + remainingHits - request.defenderSoak);
  const armorWearSoak = armorRolls.reduce((total, roll) => total + roll, 0);
  const finalDamage = Math.max(0, baseDamage + weaponWearSpent - armorWearSoak);

  return {
    initialLocation: request.initialLocation,
    location,
    locationPath,
    locationHitsSpent: request.netHits - remainingHits,
    remainingHits,
    baseDamage,
    weaponWearSpent,
    weaponWearBonus: weaponWearSpent,
    armorWearSpent,
    armorRolls,
    armorWearSoak,
    finalDamage,
    severity: injurySeverity(finalDamage),
    deflected: finalDamage === 0,
  };
}

export function injurySeverity(damage: number): InjurySeverity {
  assertNonNegative(damage, "Damage");
  if (damage === 0) return "deflected";
  if (damage <= 3) return "minor";
  if (damage <= 6) return "major";
  return "severe";
}

export function resolveMobDamage(request: MobDamageRequest): MobDamageResult {
  assertNonNegativeInteger(request.bodies, "Mob bodies");
  assertNonNegative(request.netDamage, "Net Damage");

  const baseCasualties = Math.floor(request.netDamage / MOB_DAMAGE_PER_BODY);
  const areaDiceCount = request.areaRadiusFeet === undefined ? 0 : areaDiceForRadius(request.areaRadiusFeet);
  const areaRolls = [...(request.areaRolls ?? [])];
  if (areaDiceCount === 0 && areaRolls.length) throw new Error("Area casualty rolls require a supported Area radius.");
  if (baseCasualties === 0 && areaRolls.length) throw new Error("Area casualty dice cannot be rolled unless the attack causes at least one base casualty.");
  if (areaRolls.length && areaRolls.length !== areaDiceCount) throw new Error("Area casualty roll count must equal Area radius divided by five feet.");
  for (const roll of areaRolls) assertD6(roll, "Area casualty");
  const areaPending = baseCasualties > 0 && areaDiceCount > 0 && areaRolls.length === 0;
  const areaCasualties = areaRolls.reduce((total, roll) => total + roll, 0);
  const totalCasualties = baseCasualties + areaCasualties;
  const bodiesKilled = Math.min(request.bodies, totalCasualties);
  const remainingBodies = request.bodies - bodiesKilled;
  const previousScale = mobScale(request.bodies);
  const scale = mobScale(remainingBodies);
  const scaleDropped = mobScaleRank(scale) < mobScaleRank(previousScale);

  return {
    previousBodies: request.bodies,
    baseCasualties,
    ...(request.areaRadiusFeet === undefined ? {} : { areaRadiusFeet: request.areaRadiusFeet }),
    areaDiceCount,
    areaPending,
    areaRolls,
    areaCasualties,
    totalCasualties,
    bodiesKilled,
    remainingBodies,
    previousScale,
    scale,
    scaleDropped,
    routRequired: scaleDropped && remainingBodies > 0,
    attacks: mobAttacks(remainingBodies),
  };
}

export function areaDiceForRadius(radiusFeet: number): number {
  if (!Number.isFinite(radiusFeet) || radiusFeet <= 0 || !Number.isInteger(radiusFeet) || radiusFeet % 5 !== 0) {
    throw new RangeError(`Area radius must be a positive whole multiple of five feet; received ${radiusFeet}`);
  }
  return radiusFeet / 5;
}

export function mobScale(bodies: number): MobScale {
  assertNonNegativeInteger(bodies, "Mob bodies");
  if (bodies >= 100) return "huge";
  if (bodies >= 50) return "large";
  if (bodies >= 20) return "medium";
  if (bodies >= 5) return "small";
  return "none";
}

export function mobAttacks(bodies: number): number {
  const scale = mobScale(bodies);
  return scale === "huge" ? 5 : scale === "large" ? 4 : scale === "medium" ? 3 : scale === "small" ? 2 : 0;
}

export function overwhelmModifier(attackers: number, defenders: number): number {
  assertNonNegativeInteger(attackers, "Attackers");
  assertNonNegativeInteger(defenders, "Defenders");
  if (defenders === 0) throw new RangeError("Overwhelm requires at least one defender.");
  const ratio = attackers / defenders;
  if (ratio >= 4) return 60;
  if (ratio >= 3) return 40;
  if (ratio >= 2) return 20;
  return 0;
}

export function sizeModifier(size: CreatureSize): number {
  const modifiers: Record<CreatureSize, number> = {
    tiny: -5,
    small: -2,
    medium: 0,
    large: 5,
    huge: 10,
    gigantic: 10,
  };
  const value = modifiers[size];
  if (value === undefined) throw new Error(`Unknown Creature Size: ${String(size)}`);
  return value;
}

export function hitLocationsAdjacent(from: HitLocation, to: HitLocation): boolean {
  assertLocation(from);
  assertLocation(to);
  return ADJACENT_LOCATIONS[from].includes(to);
}

function mobScaleRank(scale: MobScale): number {
  return ["none", "small", "medium", "large", "huge"].indexOf(scale);
}

function rollD6(random: RandomSource): number {
  return Math.floor(random() * 6) + 1;
}

function assertLocation(location: string): asserts location is HitLocation {
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
}

function assertD6(roll: number, label = "Armor Battle Wear"): void {
  if (!Number.isInteger(roll) || roll < 1 || roll > 6) {
    throw new RangeError(`${label} roll must be an integer from 1 to 6; received ${roll}`);
  }
}

function assertNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label} must be non-negative; received ${value}`);
}

function assertInteger(value: number, label: string): void {
  if (!Number.isInteger(value)) throw new RangeError(`${label} must be an integer; received ${value}`);
}

function assertNonNegativeInteger(value: number, label: string): void {
  assertInteger(value, label);
  assertNonNegative(value, label);
}
