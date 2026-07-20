import type { RatedCondition } from "@witch-iron/contracts";
import {
  ArrayField,
  NumberField,
  ratedConditionField,
  SchemaField,
  StringField,
} from "./fields.ts";

export class NpcDataModel extends foundry.abstract.TypeDataModel {
  declare hd: number;
  declare conditions: RatedCondition[];
  declare stats: { score: number; damage: number; soak: number; armorValue: number; attacks: number; speed: number };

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
    };
  }
}
