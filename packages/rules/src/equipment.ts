import {
  HIT_LOCATIONS,
  type ArmorData,
  type EquipmentWear,
  type HitLocation,
  type WeaponData,
} from "@witch-iron/contracts";

type WeaponDurability = Pick<WeaponData, "baseDamage" | "wear">;
type ArmorDurability = Pick<ArmorData, "armorValue" | "coveredLocations" | "wearByLocation">;

export interface WeaponDurabilityResult {
  wear: number;
  effectiveDamage: number;
  wearState: EquipmentWear;
  destroyed: boolean;
}

export interface ArmorDurabilityResult {
  wearByLocation: Record<HitLocation, number>;
  effectiveArmorByLocation: Record<HitLocation, number>;
  wearStateByLocation: Record<HitLocation, EquipmentWear>;
  destroyedLocations: HitLocation[];
  destroyed: boolean;
}

export interface AggregatedArmor {
  armorValueByLocation: Record<HitLocation, number>;
  wearCapacityByLocation: Record<HitLocation, EquipmentWear>;
}

export interface WeaponSelection<T> {
  selected?: T;
  ambiguousItemIds: string[];
}

export function effectiveWeaponDamage(baseDamage: number, wear: number): number {
  assertNonNegativeInteger(baseDamage, "Weapon base Damage");
  assertNonNegativeInteger(wear, "Weapon Wear");
  return Math.max(0, baseDamage - wear);
}

export function weaponDurability(input: WeaponDurability): WeaponDurabilityResult {
  const effectiveDamage = effectiveWeaponDamage(input.baseDamage, input.wear);
  const current = Math.min(input.wear, input.baseDamage);
  return {
    wear: current,
    effectiveDamage,
    wearState: wearState(current, input.baseDamage),
    destroyed: effectiveDamage === 0,
  };
}

export function applyWeaponWear(input: WeaponDurability, amount: number): WeaponDurabilityResult {
  assertNonNegativeInteger(amount, "Weapon Wear amount");
  const current = weaponDurability(input).wear;
  return weaponDurability({ baseDamage: input.baseDamage, wear: Math.min(input.baseDamage, current + amount) });
}

export function setWeaponWear(input: WeaponDurability, wear: number): WeaponDurabilityResult {
  assertNonNegativeInteger(wear, "Weapon Wear");
  return weaponDurability({ baseDamage: input.baseDamage, wear: Math.min(input.baseDamage, wear) });
}

export function effectiveArmorValue(armorValue: number, wear: number): number {
  assertNonNegativeInteger(armorValue, "Armor Value");
  assertNonNegativeInteger(wear, "Armor Wear");
  return Math.max(0, armorValue - wear);
}

export function armorDurability(input: ArmorDurability): ArmorDurabilityResult {
  assertNonNegativeInteger(input.armorValue, "Armor Value");
  const covered = normalizeLocations(input.coveredLocations);
  const wearByLocation = emptyLocationRecord();
  const effectiveArmorByLocation = emptyLocationRecord();
  const wearStateByLocation = emptyWearRecord();
  const destroyedLocations: HitLocation[] = [];

  for (const location of HIT_LOCATIONS) {
    const rawWear = input.wearByLocation[location] ?? 0;
    assertNonNegativeInteger(rawWear, `Armor Wear at ${location}`);
    if (!covered.includes(location) && rawWear !== 0) {
      throw new Error(`Armor Wear cannot be stored at uncovered location ${location}.`);
    }
    const maximum = covered.includes(location) ? input.armorValue : 0;
    const current = Math.min(rawWear, maximum);
    wearByLocation[location] = current;
    effectiveArmorByLocation[location] = covered.includes(location)
      ? effectiveArmorValue(input.armorValue, current)
      : 0;
    wearStateByLocation[location] = wearState(current, maximum);
    if (covered.includes(location) && effectiveArmorByLocation[location] === 0) destroyedLocations.push(location);
  }

  return {
    wearByLocation,
    effectiveArmorByLocation,
    wearStateByLocation,
    destroyedLocations,
    destroyed: covered.length > 0 && destroyedLocations.length === covered.length,
  };
}

export function applyArmorWear(input: ArmorDurability, location: HitLocation, amount: number): ArmorDurabilityResult {
  assertLocation(location);
  assertNonNegativeInteger(amount, "Armor Wear amount");
  const current = armorDurability(input);
  if (!input.coveredLocations.includes(location)) throw new Error(`Armor does not cover ${location}.`);
  return armorDurability({
    ...input,
    wearByLocation: {
      ...current.wearByLocation,
      [location]: Math.min(input.armorValue, current.wearByLocation[location] + amount),
    },
  });
}

export function setArmorWear(input: ArmorDurability, location: HitLocation, wear: number): ArmorDurabilityResult {
  assertLocation(location);
  assertNonNegativeInteger(wear, "Armor Wear");
  const current = armorDurability(input);
  if (!input.coveredLocations.includes(location)) throw new Error(`Armor does not cover ${location}.`);
  return armorDurability({
    ...input,
    wearByLocation: { ...current.wearByLocation, [location]: Math.min(input.armorValue, wear) },
  });
}

export function aggregateEquippedArmor(
  armorItems: readonly Pick<ArmorData, "armorValue" | "coveredLocations" | "wearByLocation" | "equipped">[],
): AggregatedArmor {
  const armorValueByLocation = emptyLocationRecord();
  const wearCapacityByLocation = emptyWearRecord();
  for (const armor of armorItems) {
    if (!armor.equipped) continue;
    const profile = armorDurability(armor);
    for (const location of HIT_LOCATIONS) {
      if (!armor.coveredLocations.includes(location)) continue;
      armorValueByLocation[location] += profile.effectiveArmorByLocation[location];
      const current = wearCapacityByLocation[location];
      wearCapacityByLocation[location] = wearState(
        current.current + profile.wearStateByLocation[location].current,
        current.maximum + profile.wearStateByLocation[location].maximum,
      );
    }
  }
  return { armorValueByLocation, wearCapacityByLocation };
}

export function selectEquippedWeapon<T extends { itemId: string; equipped: boolean }>(
  weapons: readonly T[],
  selectedWeaponItemId?: string,
): WeaponSelection<T> {
  const equipped = weapons.filter((weapon) => weapon.equipped);
  if (selectedWeaponItemId !== undefined) {
    const selected = equipped.find((weapon) => weapon.itemId === selectedWeaponItemId);
    if (!selected) throw new Error(`Selected Weapon is not equipped: ${selectedWeaponItemId}`);
    return { selected, ambiguousItemIds: [] };
  }
  if (equipped.length === 1) return { selected: equipped[0]!, ambiguousItemIds: [] };
  return { ambiguousItemIds: equipped.map((weapon) => weapon.itemId) };
}

function wearState(current: number, maximum: number): EquipmentWear {
  return { current, maximum, remaining: Math.max(0, maximum - current) };
}

function normalizeLocations(locations: readonly HitLocation[]): HitLocation[] {
  const result: HitLocation[] = [];
  for (const location of locations) {
    assertLocation(location);
    if (!result.includes(location)) result.push(location);
  }
  return result;
}

function emptyLocationRecord(): Record<HitLocation, number> {
  return Object.fromEntries(HIT_LOCATIONS.map((location) => [location, 0])) as Record<HitLocation, number>;
}

function emptyWearRecord(): Record<HitLocation, EquipmentWear> {
  return Object.fromEntries(HIT_LOCATIONS.map((location) => [location, wearState(0, 0)])) as Record<HitLocation, EquipmentWear>;
}

function assertLocation(location: string): asserts location is HitLocation {
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer; received ${value}`);
  }
}
