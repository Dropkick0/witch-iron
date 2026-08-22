import {
  EQUIPMENT_SCHEMA_VERSION,
  INJURY_SCHEMA_VERSION,
  HIT_LOCATIONS,
  type ActorCombatProfile,
  type ArmorData,
  type ArmorProfile,
  type EquipmentWear,
  type HitLocation,
  type InjuryData,
  type InjuryProfile,
  type RatedCondition,
  type WeaponData,
  type WeaponProfile,
} from "@witch-iron/contracts";
import {
  aggregateEquippedArmor,
  armorDurability,
  selectEquippedWeapon,
  weaponDurability,
} from "@witch-iron/rules";
import { normalizeInventoryItemData } from "./inventory-state.ts";
import { alchemyActorAdjustments } from "./alchemy-effects.ts";

export function buildActorCombatProfile(
  actor: FoundryActorDocument,
  selectedWeaponItemId?: string,
): ActorCombatProfile {
  const weapons: WeaponProfile[] = [];
  const armor: ArmorProfile[] = [];
  const injuries: InjuryProfile[] = [];

  for (const entry of actor.items) {
    const item = (Array.isArray(entry) ? entry[1] : entry) as FoundryItemDocument;
    if (item.type === "weapon") weapons.push(weaponProfile(item));
    else if (item.type === "armor") armor.push(armorProfile(item));
    else if (item.type === "injury") injuries.push(injuryProfile(item));
  }

  const equippedWeapons = weapons.filter((weapon) => weapon.equipped);
  const selection = selectEquippedWeapon(equippedWeapons, selectedWeaponItemId);
  const aggregated = aggregateEquippedArmor(armor);
  const actorType = actor.type ?? (actor.system.abilities ? "descendant" : "npc");
  const descendant = actorType === "descendant";
  const alchemy = alchemyActorAdjustments(actor);
  const damageBonusStatId = selection.selected?.damageBonusStatId ?? "muscle";
  const baseDamage = descendant
    ? (damageBonusStatId === "none" ? 0 : nonNegativeNumber(actor.system.abilities?.[damageBonusStatId]?.bonus ?? 0)) + alchemy.damage
    : nonNegativeNumber(actor.system.stats?.damage ?? 0) + alchemy.damage;
  const baseSoak = descendant
    ? nonNegativeNumber(actor.system.abilities?.robustness?.bonus ?? 0) + alchemy.soak
    : nonNegativeNumber(actor.system.stats?.soak ?? 0) + alchemy.soak;
  const legacyArmorValue = descendant ? 0 : nonNegativeNumber(actor.system.stats?.armorValue ?? 0);
  const legacyWeaponDamageFallback = descendant ? 0 : nonNegativeNumber(actor.system.stats?.weaponDamage ?? 0);
  const armorValueByLocation = locationNumbers((location) =>
    aggregated.armorValueByLocation[location] + legacyArmorValue
  );
  const baseSoakByLocation = locationNumbers(() => baseSoak);
  const finalSoakByLocation = locationNumbers((location) =>
    baseSoakByLocation[location] + armorValueByLocation[location]
  );
  const trauma = copyConditions(actor.system.conditions ?? []).filter((condition) => condition.id === "trauma");

  const result: ActorCombatProfile = {
    actorUuid: actor.uuid,
    actorName: actor.name,
    actorType,
    baseDamage,
    legacyWeaponDamageFallback,
    weapons,
    equippedWeapons,
    ambiguousWeaponItemIds: selection.ambiguousItemIds,
    armor,
    armorValueByLocation,
    baseSoakByLocation,
    finalSoakByLocation,
    armorWearCapacityByLocation: aggregated.wearCapacityByLocation,
    injuries,
    trauma,
    ...(selection.selected === undefined ? {} : {
      selectedWeapon: selection.selected,
      weaponWearCapacity: selection.selected.wearState,
    }),
  };
  return freezeDeep(result);
}

function weaponProfile(item: FoundryItemDocument): WeaponProfile {
  const system = item.system as WeaponData;
  const inventory = normalizeInventoryItemData(item);
  const durability = weaponDurability(system);
  return {
    itemId: item.id,
    itemUuid: item.uuid,
    name: item.name,
    ...inventory,
    weaponUse: inventory.weaponUse ?? { loadedShots: 0, shotCapacity: 0, reloadAttacksRequired: 0, reloadAttacksSpent: 0, readyAttacksRequired: 0, readyAttacksSpent: 0 },
    schemaVersion: EQUIPMENT_SCHEMA_VERSION,
    baseDamage: system.baseDamage,
    wear: durability.wear,
    effectiveDamage: durability.effectiveDamage,
    wearState: durability.wearState,
    equipped: system.equipped,
    destroyed: durability.destroyed,
    range: system.range,
    attackMode: system.attackMode ?? "melee",
    checkStatId: system.checkStatId ?? "muscle",
    damageBonusStatId: system.damageBonusStatId ?? "muscle",
    areaIncludesSelf: system.areaIncludesSelf === true,
    catalogId: system.catalogId ?? "",
    configurationStatus: system.configurationStatus ?? "needsConfiguration",
    mechanicsSource: system.mechanicsSource ?? "provisional",
    traitIds: [...system.traitIds],
    encumbrance: system.encumbrance,
    description: system.description,
    commandReceipts: structuredClone(system.commandReceipts ?? []),
  };
}

function armorProfile(item: FoundryItemDocument): ArmorProfile {
  const system = item.system as ArmorData;
  const inventory = normalizeInventoryItemData(item);
  const durability = armorDurability(system);
  return {
    itemId: item.id,
    itemUuid: item.uuid,
    name: item.name,
    ...inventory,
    schemaVersion: EQUIPMENT_SCHEMA_VERSION,
    armorValue: system.armorValue,
    coveredLocations: [...system.coveredLocations],
    wearByLocation: { ...durability.wearByLocation },
    effectiveArmorByLocation: { ...durability.effectiveArmorByLocation },
    wearStateByLocation: structuredClone(durability.wearStateByLocation),
    equipped: system.equipped,
    destroyedLocations: [...durability.destroyedLocations],
    destroyed: durability.destroyed,
    traitIds: [...system.traitIds],
    encumbrance: system.encumbrance,
    description: system.description,
    commandReceipts: structuredClone(system.commandReceipts ?? []),
  };
}

function injuryProfile(item: FoundryItemDocument): InjuryProfile {
  const system = item.system as InjuryData;
  return {
    itemId: item.id,
    itemUuid: item.uuid,
    name: item.name,
    schemaVersion: INJURY_SCHEMA_VERSION,
    canonicalEntryId: system.canonicalEntryId ?? null,
    targetId: system.targetId ?? null,
    generalLocation: system.generalLocation,
    specificLocationId: system.specificLocationId,
    specificLocationLabel: system.specificLocationLabel,
    damage: system.damage,
    severity: system.severity,
    description: system.description,
    effect: system.effect,
    appliedConditions: copyConditions(system.appliedConditions),
    treatmentType: system.treatmentType,
    treatmentDifficulty: system.treatmentDifficulty,
    stabilized: system.stabilized,
    treated: system.treated,
    resolvedEffects: structuredClone(system.resolvedEffects ?? []),
    treatment: structuredClone(system.treatment ?? { requirement: "none" }),
    ...(system.legacy ? { legacy: structuredClone(system.legacy) } : {}),
  };
}

function copyConditions(conditions: readonly RatedCondition[]): RatedCondition[] {
  return conditions.map((condition) => ({
    id: condition.id,
    rating: condition.rating,
    ...(condition.location == null ? {} : { location: condition.location }),
    ...(condition.source == null ? {} : { source: condition.source }),
  }));
}

function locationNumbers(value: (location: HitLocation) => number): Record<HitLocation, number> {
  return Object.fromEntries(HIT_LOCATIONS.map((location) => [location, value(location)])) as Record<HitLocation, number>;
}

function nonNegativeNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}
