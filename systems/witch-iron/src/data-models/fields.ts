import { HIT_LOCATIONS, RATED_CONDITION_IDS } from "@witch-iron/contracts";

const {
  ArrayField,
  BooleanField,
  HTMLField,
  NumberField,
  ObjectField,
  SchemaField,
  StringField,
} = foundry.data.fields;

export {
  ArrayField,
  BooleanField,
  HTMLField,
  NumberField,
  ObjectField,
  SchemaField,
  StringField,
};

export function ratedConditionField(): unknown {
  return new SchemaField({
    id: new StringField({ required: true, blank: false, choices: RATED_CONDITION_IDS }),
    rating: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
    location: new StringField({ required: false, nullable: true, choices: HIT_LOCATIONS, initial: null }),
    source: new StringField({ required: false, nullable: true, initial: null }),
    sources: new ArrayField(new StringField({ required: true, nullable: false, blank: false }), { required: false, initial: [] }),
  });
}

export function abilityField(initial = 20): unknown {
  return new SchemaField({
    value: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial }),
    bonus: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 2 }),
  });
}
