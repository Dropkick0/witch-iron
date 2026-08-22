import { ACTOR_EFFECT_SCHEMA_VERSION, ACTOR_ANATOMY_SCHEMA_VERSION, type ActorEffectState, type CombatInstinctProfile, type MobStateV1, type RatedCondition } from "@witch-iron/contracts";
import {
  ArrayField,
  NumberField,
  ObjectField,
  ratedConditionField,
  SchemaField,
  StringField,
} from "./fields.ts";
import { defaultCombatInstinctProfile } from "../combat-instincts.ts";
import { defaultMobState } from "../mob-state.ts";
import { defaultSurvivalState } from "../survival-state.ts";
import { defaultActorCastingState, defaultNpcCastingRatings } from "../casting-state.ts";

export class NpcDataModel extends foundry.abstract.TypeDataModel {
  declare hd: number;
  declare conditions: RatedCondition[];
  declare stats: { score: number; damage: number; soak: number; armorValue: number; attacks: number; speed: number };
  declare effects: ActorEffectState;
  declare combatInstincts: CombatInstinctProfile;
  declare mob: MobStateV1;
  declare survival: import("@witch-iron/contracts").ActorSurvivalStateV1;
  declare casting: import("@witch-iron/contracts").ActorCastingStateV1;
  declare castingRatings: import("@witch-iron/contracts").CastingRatingsV1;

  static defineSchema(): Record<string, unknown> {
    return {
      description: new StringField({ required: true, nullable: false, initial: "" }),
      hd: new NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
      stats: new SchemaField({
        score: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 30 }),
        damage: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 3 }),
        weaponDamage: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
        soak: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 3 }),
        armorValue: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
        attacks: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
        speed: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 30 }),
      }),
      specialized: new ArrayField(new StringField({ required: true, blank: false }), { initial: [] }),
      inept: new ArrayField(new StringField({ required: true, blank: false }), { initial: [] }),
      qualities: new ArrayField(new StringField({ required: true, blank: false }), { initial: [] }),
      flaw: new StringField({ required: true, nullable: false, initial: "" }),
      conditions: new ArrayField(ratedConditionField(), { initial: [] }),
      effects: new ObjectField({ required: true, nullable: false, initial: emptyEffectState() }),
      combatInstincts: new ObjectField({ required: true, nullable: false, initial: defaultCombatInstinctProfile() }),
      mob: new ObjectField({ required: true, nullable: false, initial: defaultMobState() }),
      inventory: new ObjectField({ required: true, nullable: false, initial: { schemaVersion: 1, revision: 0, silver: 0, legacyManualEncumbrance: 0, receipts: [], events: [], migrationWarnings: [] } }),
      survival: new ObjectField({ required: true, nullable: false, initial: defaultSurvivalState("", "npc", 0) }),
      casting: new ObjectField({ required: true, nullable: false, initial: defaultActorCastingState() }),
      castingRatings: new ObjectField({ required: true, nullable: false, initial: defaultNpcCastingRatings() }),
      alchemyEligibility: new ObjectField({ required: true, nullable: false, initial: { eligible: false, sourceId: "", grantIds: [] } }),
      alchemyEffects: new ArrayField(new ObjectField({ required: true, nullable: false }), { initial: [] }),
    };
  }
}

function emptyEffectState(): ActorEffectState {
  return { schemaVersion: ACTOR_EFFECT_SCHEMA_VERSION, revision: 0, profileId: "humanoid.v1", manualContributions: [], anatomyOverrides: [], receipts: [], anatomy: { schemaVersion: ACTOR_ANATOMY_SCHEMA_VERSION, sourceEffectRevision: 0, profileId: "humanoid.v1", parts: {}, contributionIds: [] }, statuses: [], mortalResults: [], instructions: [] };
}
