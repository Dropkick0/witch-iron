import {
  ABILITY_IDS,
  EQUIPMENT_SCHEMA_VERSION,
  HIT_LOCATIONS,
  INJURY_SCHEMA_VERSION,
  INJURY_TARGET_IDS,
  DISEASE_SCHEMA_VERSION,
  type ArmorData,
  type HitLocation,
  type InventoryItemDataV1,
  type InjuryData,
  type RatedCondition,
  type WeaponData,
  POWER_ITEM_SCHEMA_VERSION,
  POWER_CONTENT_REGISTRY_VERSION,
} from "@witch-iron/contracts";
import { armorDurability, weaponDurability } from "@witch-iron/rules";
import {
  ArrayField,
  BooleanField,
  NumberField,
  ObjectField,
  ratedConditionField,
  SchemaField,
  StringField,
} from "./fields.ts";

function schemaVersionField(): unknown {
  return new NumberField({
    required: true,
    nullable: false,
    integer: true,
    min: 1,
    max: EQUIPMENT_SCHEMA_VERSION,
    initial: EQUIPMENT_SCHEMA_VERSION,
  });
}

function injurySchemaVersionField(): unknown {
  return new NumberField({ required: true, nullable: false, integer: true, min: 1, max: INJURY_SCHEMA_VERSION, initial: INJURY_SCHEMA_VERSION });
}

function idArrayField(): unknown {
  return new ArrayField(new StringField({ required: true, nullable: false, blank: false }), { initial: [] });
}

function inventoryFields(): Record<string, unknown> {
  return {
    catalogId: new StringField({ required: true, nullable: false, initial: "" }),
    catalogVersion: new StringField({ required: true, nullable: false, initial: "" }),
    configurationStatus: new StringField({ required: true, nullable: false, choices: ["configured", "needsConfiguration"], initial: "needsConfiguration" }),
    mechanicalValueMode: new StringField({ required: true, nullable: false, choices: ["canonicalListed", "legacyPreQuality", "explicitFinal", "needsConfiguration"], initial: "needsConfiguration" }),
    quantity: new NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
    purchaseUnit: new StringField({ required: true, nullable: false, choices: ["item", "pair", "bundle", "dose", "service"], initial: "item" }),
    purchaseQuantity: new NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
    listedCostSilver: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    encumbrancePerPurchaseUnit: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
    inventoryLocation: new StringField({ required: true, nullable: false, choices: ["carried", "stored"], initial: "carried" }),
    equipped: new BooleanField({ required: true, nullable: false, initial: false }),
    instantAccess: new BooleanField({ required: true, nullable: false, initial: false }),
    provenance: new StringField({ required: true, nullable: false, choices: ["canonical", "homebrew", "legacy", "gmCorrection"], initial: "legacy" }),
    revision: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    commandReceipts: new ArrayField(new ObjectField(), { initial: [] }),
  };
}

function wearByLocationField(): unknown {
  return new SchemaField(Object.fromEntries(HIT_LOCATIONS.map((location) => [
    location,
    new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
  ])));
}

export class WeaponDataModel extends foundry.abstract.TypeDataModel {
  declare schemaVersion: typeof EQUIPMENT_SCHEMA_VERSION;
  declare baseDamage: number;
  declare wear: number;
  declare equipped: boolean;
  declare range: number;
  declare attackMode: WeaponData["attackMode"];
  declare checkStatId: WeaponData["checkStatId"];
  declare damageBonusStatId: WeaponData["damageBonusStatId"];
  declare areaIncludesSelf: boolean;
  declare catalogId: string;
  declare configurationStatus: WeaponData["configurationStatus"];
  declare mechanicsSource: WeaponData["mechanicsSource"];
  declare traitIds: string[];
  declare encumbrance: number;
  declare description: string;
  declare commandReceipts: WeaponData["commandReceipts"];

  static defineSchema(): Record<string, unknown> {
    return {
      ...inventoryFields(),
      schemaVersion: schemaVersionField(),
      baseDamage: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      wear: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      range: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      attackMode: new StringField({ required: true, nullable: false, choices: ["melee", "ranged"], initial: "melee" }),
      checkStatId: new StringField({ required: true, nullable: false, choices: [...ABILITY_IDS, "score"], initial: "muscle" }),
      damageBonusStatId: new StringField({ required: true, nullable: false, choices: ["muscle", "quickness", "none"], initial: "muscle" }),
      areaIncludesSelf: new BooleanField({ required: true, nullable: false, initial: false }),
      mechanicsSource: new StringField({ required: true, nullable: false, choices: ["catalog", "explicit", "provisional"], initial: "provisional" }),
      traitIds: idArrayField(),
      encumbrance: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      description: new StringField({ required: true, nullable: false, initial: "" }),
      weaponUse: new ObjectField({ required: true, nullable: false, initial: { loadedShots: 0, shotCapacity: 0, reloadAttacksRequired: 0, reloadAttacksSpent: 0, readyAttacksRequired: 0, readyAttacksSpent: 0 } }),
    };
  }

  static validateJoint(data: Partial<WeaponData>): void {
    if (data.baseDamage !== undefined && data.wear !== undefined && data.wear > data.baseDamage) {
      throw new Error("Weapon Wear cannot exceed base Damage.");
    }
  }

  get durability() { return weaponDurability(this as unknown as WeaponData); }
  get effectiveDamage(): number { return this.durability.effectiveDamage; }
  get maximumWear(): number { return this.durability.wearState.maximum; }
  get destroyed(): boolean { return this.durability.destroyed; }
}

export class ArmorDataModel extends foundry.abstract.TypeDataModel {
  declare schemaVersion: typeof EQUIPMENT_SCHEMA_VERSION;
  declare armorValue: number;
  declare coveredLocations: HitLocation[];
  declare wearByLocation: Record<HitLocation, number>;
  declare equipped: boolean;
  declare traitIds: string[];
  declare encumbrance: number;
  declare description: string;
  declare commandReceipts: ArmorData["commandReceipts"];

  static defineSchema(): Record<string, unknown> {
    return {
      ...inventoryFields(),
      schemaVersion: schemaVersionField(),
      armorValue: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      coveredLocations: new ArrayField(
        new StringField({ required: true, nullable: false, choices: HIT_LOCATIONS }),
        { initial: [] },
      ),
      wearByLocation: wearByLocationField(),
      traitIds: idArrayField(),
      encumbrance: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      description: new StringField({ required: true, nullable: false, initial: "" }),
    };
  }

  static validateJoint(data: Partial<ArmorData>): void {
    if (data.armorValue === undefined || !data.coveredLocations || !data.wearByLocation) return;
    for (const location of HIT_LOCATIONS) {
      const wear = data.wearByLocation[location] ?? 0;
      if (!data.coveredLocations.includes(location) && wear !== 0) {
        throw new Error(`Armor Wear cannot be stored at uncovered location ${location}.`);
      }
      if (wear > data.armorValue) throw new Error(`Armor Wear at ${location} cannot exceed Armor Value.`);
    }
  }

  get durability() { return armorDurability(this as unknown as ArmorData); }
  get effectiveArmorByLocation() { return this.durability.effectiveArmorByLocation; }
  get destroyedLocations() { return this.durability.destroyedLocations; }
  get destroyed(): boolean { return this.durability.destroyed; }
}

export class AmmunitionDataModel extends foundry.abstract.TypeDataModel {
  declare quantity: number;
  static defineSchema(): Record<string, unknown> {
    return {
      ...inventoryFields(),
      schemaVersion: schemaVersionField(),
      ammunitionType: new StringField({ required: true, nullable: false, initial: "" }),
      description: new StringField({ required: true, nullable: false, initial: "" }),
    };
  }
}

export class ConcoctionDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema(): Record<string, unknown> {
    return {
      ...inventoryFields(),
      schemaVersion: schemaVersionField(),
      toxicity: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      alchemy: new ObjectField({ required: true, nullable: false, initial: { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "needsConfiguration", deliveryIds: [], automation: "needsGmRuling", effects: [], useNotes: [] } }),
      description: new StringField({ required: true, nullable: false, initial: "" }),
    };
  }
}

export class TrappingDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema(): Record<string, unknown> {
    return {
      ...inventoryFields(),
      schemaVersion: schemaVersionField(),
      description: new StringField({ required: true, nullable: false, initial: "" }),
    };
  }
}

export class ServiceDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema(): Record<string, unknown> {
    return {
      ...inventoryFields(),
      schemaVersion: schemaVersionField(),
      hiringCostSilver: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      weeklyUpkeepText: new StringField({ required: true, nullable: false, initial: "" }),
      hd: new NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
      ability: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 30 }),
      hits: new NumberField({ required: true, nullable: false, integer: true, initial: 1 }),
      assists: new StringField({ required: true, nullable: false, initial: "" }),
      terms: new StringField({ required: true, nullable: false, initial: "" }),
      description: new StringField({ required: true, nullable: false, initial: "" }),
    };
  }
}

export class InjuryDataModel extends foundry.abstract.TypeDataModel {
  declare schemaVersion: typeof INJURY_SCHEMA_VERSION;
  declare canonicalEntryId: string | null;
  declare targetId: InjuryData["targetId"];
  declare generalLocation: HitLocation;
  declare specificLocationId: string;
  declare specificLocationLabel: string;
  declare damage: number;
  declare severity: InjuryData["severity"];
  declare description: string;
  declare effect: string;
  declare appliedConditions: RatedCondition[];
  declare treatmentType: string;
  declare treatmentDifficulty: number;
  declare treatmentProcedure: string;
  declare failedTreatment: string;
  declare afterCare: string;
  declare afterCareDifficulty: number;
  declare failedAfterCare: string;
  declare stabilized: boolean;
  declare treated: boolean;
  declare active: boolean;
  declare revision: number;
  declare resolvedEffects: InjuryData["resolvedEffects"];
  declare treatment: InjuryData["treatment"];
  declare legacy?: InjuryData["legacy"];

  static defineSchema(): Record<string, unknown> {
    return {
      schemaVersion: injurySchemaVersionField(),
      canonicalEntryId: new StringField({ required: false, nullable: true, initial: null }),
      targetId: new StringField({ required: false, nullable: true, choices: INJURY_TARGET_IDS, initial: null }),
      generalLocation: new StringField({ required: true, nullable: false, choices: HIT_LOCATIONS, initial: "torso" }),
      specificLocationId: new StringField({ required: true, nullable: false, blank: false, initial: "unspecified" }),
      specificLocationLabel: new StringField({ required: true, nullable: false, initial: "" }),
      damage: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      severity: new StringField({
        required: true,
        nullable: false,
        choices: ["deflected", "minor", "major", "severe"],
        initial: "minor",
      }),
      description: new StringField({ required: true, nullable: false, initial: "" }),
      effect: new StringField({ required: true, nullable: false, initial: "" }),
      appliedConditions: new ArrayField(ratedConditionField(), { initial: [] }),
      treatmentType: new StringField({ required: true, nullable: false, initial: "" }),
      treatmentDifficulty: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      treatmentProcedure: new StringField({ required: true, nullable: false, initial: "" }),
      failedTreatment: new StringField({ required: true, nullable: false, initial: "" }),
      afterCare: new StringField({ required: true, nullable: false, initial: "" }),
      afterCareDifficulty: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      failedAfterCare: new StringField({ required: true, nullable: false, initial: "" }),
      stabilized: new BooleanField({ required: true, nullable: false, initial: false }),
      treated: new BooleanField({ required: true, nullable: false, initial: false }),
      active: new BooleanField({ required: true, nullable: false, initial: true }),
      revision: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      resolvedEffects: new ArrayField(new ObjectField(), { initial: [] }),
      treatment: new ObjectField({ required: true, nullable: false, initial: { requirement: "none" } }),
      legacy: new ObjectField({ required: false, nullable: true, initial: null }),
    };
  }
}

export class DiseaseDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema(): Record<string, unknown> {
    return {
      schemaVersion: new NumberField({ required: true, nullable: false, integer: true, min: 1, max: DISEASE_SCHEMA_VERSION, initial: DISEASE_SCHEMA_VERSION }),
      // Legacy worlds must be able to hydrate unknown prose IDs long enough for the
      // migration to preserve them as fail-closed legacyUnmapped data.
      diseaseId: new StringField({ required: true, nullable: false, initial: "trench-bite" }),
      registryVersion: new StringField({ required: true, nullable: false, initial: "1.7.0" }),
      state: new StringField({ required: true, nullable: false, choices: ["active", "broken", "cured", "needsGmRuling"], initial: "active" }),
      baselineHits: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 2 }),
      currentHits: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 2 }),
      nextNightId: new StringField({ required: false, nullable: true, initial: null }),
      lastNightId: new StringField({ required: false, nullable: true, initial: null }),
      source: new ObjectField({ required: true, nullable: false, initial: {} }),
      sourceLinks: new ArrayField(new ObjectField(), { initial: [] }),
      treatment: new ObjectField({ required: false, nullable: true, initial: null }),
      nightlyHistory: new ArrayField(new ObjectField(), { initial: [] }),
      symptomContributionIds: idArrayField(),
      temporaryDeprivations: new ArrayField(new ObjectField(), { initial: [] }),
      exposureReceipts: idArrayField(),
      revision: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      receipts: new ArrayField(new ObjectField(), { initial: [] }),
      legacy: new ObjectField({ required: false, nullable: true, initial: null }),
    };
  }
}

export class PowerDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema(): Record<string, unknown> {
    return {
      schemaVersion: new NumberField({ required: true, nullable: false, integer: true, min: 1, max: POWER_ITEM_SCHEMA_VERSION, initial: POWER_ITEM_SCHEMA_VERSION }),
      registryVersion: new StringField({ required: true, nullable: false, initial: POWER_CONTENT_REGISTRY_VERSION }),
      kind: new StringField({ required: true, nullable: false, choices: ["spell", "miracle"], initial: "spell" }),
      name: new StringField({ required: true, nullable: false, initial: "Unconfigured Power" }),
      canonicalId: new StringField({ required: false, nullable: true, initial: null }),
      configurationStatus: new StringField({ required: true, nullable: false, choices: ["configured", "needsConfiguration", "unsupported"], initial: "needsConfiguration" }),
      mechanicsSource: new StringField({ required: true, nullable: false, choices: ["canonicalRegistry", "approvedPrecedent", "legacyEnvelope"], initial: "legacyEnvelope" }),
      castingHits: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 10 }),
      windId: new StringField({ required: false, nullable: true, initial: null }),
      faceId: new StringField({ required: false, nullable: true, initial: null }),
      domains: idArrayField(),
      offices: idArrayField(),
      favoredAbilityId: new StringField({ required: false, nullable: true, initial: null }),
      target: new ObjectField({ required: true, nullable: false, initial: { kind: "narrative" } }),
      range: new ObjectField({ required: true, nullable: false, initial: { kind: "narrative" } }),
      duration: new ObjectField({ required: true, nullable: false, initial: { kind: "instant" } }),
      effects: new ArrayField(new ObjectField(), { initial: [] }),
      costs: new ArrayField(new ObjectField(), { initial: [] }),
      surgeOrTrialIds: idArrayField(),
      sourceText: new StringField({ required: true, nullable: false, initial: "" }),
      sourceCitation: new StringField({ required: true, nullable: false, initial: "" }),
      sourceHash: new StringField({ required: true, nullable: false, initial: "" }),
      legacy: new ObjectField({ required: false, nullable: true, initial: null }),
      revision: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      commandReceipts: new ArrayField(new ObjectField(), { initial: [] }),
    };
  }
}
