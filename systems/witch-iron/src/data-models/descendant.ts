import { ABILITY_IDS, ACTOR_EFFECT_SCHEMA_VERSION, ACTOR_ANATOMY_SCHEMA_VERSION, type AbilityId, type ActorEffectState, type RatedCondition } from "@witch-iron/contracts";
import { conditionEncumbrance } from "@witch-iron/rules";
import {
  abilityField,
  ArrayField,
  NumberField,
  ObjectField,
  ratedConditionField,
  SchemaField,
  StringField,
} from "./fields.ts";
import { defaultSurvivalState } from "../survival-state.ts";
import { defaultActorCastingState } from "../casting-state.ts";

type AbilityData = { value: number; bonus: number };

export class DescendantDataModel extends foundry.abstract.TypeDataModel {
  declare abilities: Record<AbilityId, AbilityData>;
  declare conditions: RatedCondition[];
  declare encumbrance: { carried: number; capacity: number; conditions: number; total: number };
  declare effects: ActorEffectState;
  declare inventory: import("@witch-iron/contracts").InventoryStateV1;
  declare survival: import("@witch-iron/contracts").ActorSurvivalStateV1;
  declare casting: import("@witch-iron/contracts").ActorCastingStateV1;

  static defineSchema(): Record<string, unknown> {
    return {
      biography: new StringField({ required: true, nullable: false, initial: "" }),
      tier: new NumberField({ required: true, nullable: false, integer: true, min: 0, max: 10, initial: 0 }),
      xp: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      phenotypeId: new StringField({ required: true, nullable: false, initial: "" }),
      lineageIds: new ArrayField(new StringField({ required: true, blank: false }), { initial: [] }),
      age: new SchemaField({
        years: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 17 }),
        seasons: new NumberField({ required: true, nullable: false, integer: true, min: 0, max: 3, initial: 0 }),
      }),
      abilities: new SchemaField(Object.fromEntries(ABILITY_IDS.map((id) => [id, abilityField()]))),
      luck: new SchemaField({
        value: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
        max: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      }),
      speed: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 20 }),
      attacks: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      magick: new NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
      faith: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      lifespan: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 40 }),
      conditions: new ArrayField(ratedConditionField(), { initial: [] }),
      effects: new ObjectField({ required: true, nullable: false, initial: emptyEffectState() }),
      inventory: new ObjectField({ required: true, nullable: false, initial: emptyInventoryState() }),
      survival: new ObjectField({ required: true, nullable: false, initial: defaultSurvivalState("", "descendant", 0) }),
      casting: new ObjectField({ required: true, nullable: false, initial: defaultActorCastingState() }),
      alchemyEligibility: new ObjectField({ required: true, nullable: false, initial: { eligible: false, sourceId: "", grantIds: [] } }),
      alchemyEffects: new ArrayField(new ObjectField({ required: true, nullable: false }), { initial: [] }),
      encumbrance: new SchemaField({
        carried: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
        capacity: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
        conditions: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
        total: new NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      }),
    };
  }

  override prepareDerivedData(): void {
    super.prepareDerivedData();
    for (const id of ABILITY_IDS) this.abilities[id].bonus = Math.floor(this.abilities[id].value / 10);

    this.encumbrance.capacity =
      (this.abilities.muscle.bonus + this.abilities.robustness.bonus) * 3;
    this.encumbrance.conditions = conditionEncumbrance(this.conditions);
    this.encumbrance.total = this.encumbrance.carried + this.encumbrance.conditions;
  }
}

function emptyInventoryState(): import("@witch-iron/contracts").InventoryStateV1 {
  return { schemaVersion: 1, revision: 0, silver: 0, legacyManualEncumbrance: 0, receipts: [], events: [], migrationWarnings: [] };
}

function emptyEffectState(): ActorEffectState {
  return { schemaVersion: ACTOR_EFFECT_SCHEMA_VERSION, revision: 0, profileId: "humanoid.v1", manualContributions: [], anatomyOverrides: [], receipts: [], anatomy: { schemaVersion: ACTOR_ANATOMY_SCHEMA_VERSION, sourceEffectRevision: 0, profileId: "humanoid.v1", parts: {}, contributionIds: [] }, statuses: [], mortalResults: [], instructions: [] };
}
