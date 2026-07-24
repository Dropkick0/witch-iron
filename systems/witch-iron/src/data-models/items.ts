import {
  ABILITY_IDS,
  EQUIPMENT_SCHEMA_VERSION,
  HIT_LOCATIONS,
  INJURY_SCHEMA_VERSION,
  INJURY_TARGET_IDS,
  type ArmorData,
  type HitLocation,
  type InjuryData,
  type RatedCondition,
  type WeaponData,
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
  declare catalogId: string;
  declare configurationStatus: WeaponData["configurationStatus"];
  declare mechanicsSource: WeaponData["mechanicsSource"];
  declare traitIds: string[];
  declare encumbrance: number;
  declare description: string;
  declare commandReceipts: WeaponData["commandReceipts"];

  static defineSchema(): Record<string, unknown> {
    return {
      schemaVersion: schemaVersionField(),
      baseDamage: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      wear: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      equipped: new BooleanField({ required: true, nullable: false, initial: false }),
      range: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      attackMode: new StringField({ required: true, nullable: false, choices: ["melee", "ranged"], initial: "melee" }),
      checkStatId: new StringField({ required: true, nullable: false, choices: [...ABILITY_IDS, "score"], initial: "muscle" }),
      catalogId: new StringField({ required: true, nullable: false, initial: "" }),
      configurationStatus: new StringField({ required: true, nullable: false, choices: ["configured", "needsConfiguration"], initial: "needsConfiguration" }),
      mechanicsSource: new StringField({ required: true, nullable: false, choices: ["catalog", "explicit", "provisional"], initial: "provisional" }),
      traitIds: idArrayField(),
      encumbrance: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      description: new StringField({ required: true, nullable: false, initial: "" }),
      commandReceipts: new ArrayField(new ObjectField(), { initial: [] }),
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
      schemaVersion: schemaVersionField(),
      armorValue: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      coveredLocations: new ArrayField(
        new StringField({ required: true, nullable: false, choices: HIT_LOCATIONS }),
        { initial: [] },
      ),
      wearByLocation: wearByLocationField(),
      equipped: new BooleanField({ required: true, nullable: false, initial: false }),
      traitIds: idArrayField(),
      encumbrance: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      description: new StringField({ required: true, nullable: false, initial: "" }),
      commandReceipts: new ArrayField(new ObjectField(), { initial: [] }),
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
      resolvedEffects: new ArrayField(new ObjectField(), { initial: [] }),
      treatment: new ObjectField({ required: true, nullable: false, initial: { requirement: "none" } }),
      legacy: new ObjectField({ required: false, nullable: true, initial: null }),
    };
  }
}
