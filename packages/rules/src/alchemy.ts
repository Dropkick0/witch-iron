import {
  ALCHEMY_CONTENT_REGISTRY_VERSION,
  type AlchemyAutomationLevelV1,
  type AlchemyCommonConcoctionDefinitionV1,
  type AlchemyContentRegistryV1,
  type AlchemyDeliveryIdV1,
  type AlchemyEffectNodeV1,
  type AlchemyEffectRankV1,
  type AlchemyEffectStrengthDefinitionV1,
  type AlchemyEssenceDefinitionV1,
  type AlchemyEssenceIdV1,
  type AlchemyGeneralEffectDefinitionV1,
  type AlchemyRankedEffectDefinitionV1,
  type AlchemistTalentDefinitionV1,
  type AlchemyRecipeGeneralEffectsV1,
  type AlchemyRecipePreviewV1,
} from "@witch-iron/contracts";

type SourceFields = { sourceLocator: string; contentHash: string };
type DefinitionInput<T extends SourceFields> = Omit<T, keyof SourceFields>;

function stableHash(value: unknown): string {
  const text = JSON.stringify(value, Object.keys(value as Record<string, unknown>).sort());
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a32:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function define<T extends SourceFields>(category: string, value: DefinitionInput<T>): T {
  const input = value as DefinitionInput<T> & { id: string };
  return Object.freeze({
    ...value,
    sourceLocator: `witch-iron-living-rulebook:alchemy:${category}:${input.id}`,
    contentHash: stableHash(value),
  }) as T;
}

function node(value: AlchemyEffectNodeV1): AlchemyEffectNodeV1 { return Object.freeze(value); }
const instant = Object.freeze({ kind: "instant" } as const);
const rounds = (formula: string) => Object.freeze({ kind: "rounds", formula } as const);
const minutes = (formula: string) => Object.freeze({ kind: "minutes", formula } as const);
const hours = (formula: string) => Object.freeze({ kind: "hours", formula } as const);
const days = (formula: string) => Object.freeze({ kind: "days", formula } as const);

export const ALCHEMY_ESSENCES: readonly AlchemyEssenceDefinitionV1[] = Object.freeze(([
  ["bygorr", "Bygorr", "Beasts, pursuit, flesh, and predatory transformation."],
  ["corvis", "Corvis", "Secrets, deception, notice, and stolen identity."],
  ["dominus", "Dominus", "Authority, courage, restraint, and forbidden law."],
  ["furnos", "Furnos", "Pain, battle fury, cold fire, and violence."],
  ["minera", "Minera", "Medicine, poison, surgery, and bodily preservation."],
  ["nox", "Nox", "Death, darkness, stasis, and corpse-work."],
  ["thonjun", "Thonjun", "Sea, drowning, endurance, and salt."],
  ["ynir", "Ynir", "Growth, husbandry, roots, and harvest."],
] as const).map(([id, name, identity]) => define<AlchemyEssenceDefinitionV1>("essence", { id, name, identity })));

type RankedInput = {
  essenceId: AlchemyEssenceIdV1; rank: AlchemyEffectRankV1; slug: string; name: string; description: string;
  ingredientSlug: string; ingredientName: string; ingredientPriceSilver: number;
  deliveryIds: readonly AlchemyDeliveryIdV1[]; automation: AlchemyAutomationLevelV1; effects: readonly AlchemyEffectNodeV1[];
  baseRangeFeet?: number; baseAreaRadiusFeet?: number;
};

function ranked(input: RankedInput): AlchemyRankedEffectDefinitionV1 {
  return define<AlchemyRankedEffectDefinitionV1>("ranked-effect", {
    id: `alchemy.example.${input.essenceId}.${input.slug}`,
    essenceId: input.essenceId,
    rank: input.rank,
    name: input.name,
    ingredientId: `alchemy.ingredient.${input.essenceId}.${input.ingredientSlug}`,
    ingredientName: input.ingredientName,
    ingredientPriceSilver: input.ingredientPriceSilver,
    deliveryIds: input.deliveryIds,
    automation: input.automation,
    description: input.description,
    effects: input.effects,
    ...(input.baseRangeFeet !== undefined ? { baseRangeFeet: input.baseRangeFeet } : {}),
    ...(input.baseAreaRadiusFeet !== undefined ? { baseAreaRadiusFeet: input.baseAreaRadiusFeet } : {}),
  });
}

export const ALCHEMY_RANKED_EFFECTS: readonly AlchemyRankedEffectDefinitionV1[] = Object.freeze([
  ranked({ essenceId: "bygorr", rank: 1, slug: "feral-fury", name: "Feral Fury", description: "Claws become a 2d6 Damage weapon.", ingredientSlug: "wolf-claw", ingredientName: "Wolf Claw", ingredientPriceSilver: 25, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "assisted", effects: [node({ nodeId: "claws", kind: "temporaryWeapon", automation: "assisted", duration: minutes("declared"), publicText: "Gain beast-like claws dealing 2d6 Damage.", name: "Feral Fury Claws", damageFormula: "2d6" })] }),
  ranked({ essenceId: "bygorr", rank: 3, slug: "wyrm-tongue", name: "Wyrm Tongue", description: "Speak with reptiles, draken, dragons, etc.", ingredientSlug: "serpent-tongue", ingredientName: "Serpent Tongue", ingredientPriceSilver: 50, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", effects: [node({ nodeId: "reptile-speech", kind: "statusAdjust", automation: "automatic", duration: hours("declared"), publicText: "Can speak with reptiles, draken, and dragons.", statusId: "communication.reptiles", operation: "apply" })] }),
  ranked({ essenceId: "bygorr", rank: 5, slug: "last-trail-oil", name: "Last Trail Oil", description: "+2 Hits to track one scented target.", ingredientSlug: "stag-heart", ingredientName: "Stag Heart", ingredientPriceSilver: 100, deliveryIds: ["contactTarget", "gmAdjudicated"], automation: "automatic", effects: [node({ nodeId: "track-target", kind: "checkAdjust", automation: "automatic", duration: days("declared"), publicText: "+2 Hits to track the bound scented target.", hitsDelta: 2, tags: ["tracking"] })] }),
  ranked({ essenceId: "bygorr", rank: 8, slug: "bloodhorizon", name: "Bloodhorizon", description: "Taste blood; know the target’s exact location.", ingredientSlug: "beast-king-skull", ingredientName: "Beast King Skull", ingredientPriceSilver: 200, deliveryIds: ["ingestSelf", "gmAdjudicated"], automation: "needsGmRuling", effects: [node({ nodeId: "exact-location", kind: "informationRequest", automation: "needsGmRuling", duration: instant, publicText: "Ask the GM for the blood source’s exact location.", prompt: "Reveal the target's exact location if the tasted blood is authoritative." })] }),

  ranked({ essenceId: "corvis", rank: 1, slug: "rats-reprieve", name: "Rat’s Reprieve", description: "Rodents cannot notice you.", ingredientSlug: "rat-whiskers", ingredientName: "Rat Whiskers", ingredientPriceSilver: 25, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "assisted", effects: [node({ nodeId: "rodent-unnoticed", kind: "statusAdjust", automation: "assisted", duration: minutes("declared"), publicText: "Rodents cannot notice the affected creature.", statusId: "unnoticed.rodents", operation: "apply" })] }),
  ranked({ essenceId: "corvis", rank: 3, slug: "false-key-grease", name: "False-Key Grease", description: "Opens one mundane lock, latch, or shackle.", ingredientSlug: "lock-filings", ingredientName: "Lock Filings", ingredientPriceSilver: 50, deliveryIds: ["applyToObject"], automation: "assisted", effects: [node({ nodeId: "open-mundane-lock", kind: "objectInstruction", automation: "assisted", duration: instant, publicText: "Open one GM-attested mundane lock, latch, or shackle.", instruction: "Open the selected object after the GM attests it is mundane." })] }),
  ranked({ essenceId: "corvis", rank: 5, slug: "alibi-ink", name: "Alibi Ink", description: "False proof; scrutiny requires 6 Hits.", ingredientSlug: "stolen-signature", ingredientName: "Stolen Signature", ingredientPriceSilver: 100, deliveryIds: ["applyToObject", "gmAdjudicated"], automation: "automatic", effects: [node({ nodeId: "scrutiny-six", kind: "gmInstruction", automation: "automatic", duration: Object.freeze({ kind: "permanent", explicit: true }), publicText: "Scrutiny of the named false proof requires 6 Hits.", instruction: "Bind a fixed 6-Hit scrutiny threshold to the GM-named proof." })] }),
  ranked({ essenceId: "corvis", rank: 8, slug: "unperson-smoke", name: "Unperson Smoke", description: "Ignored; noticing requires 8 Hits.", ingredientSlug: "royal-blackmail", ingredientName: "Royal Blackmail", ingredientPriceSilver: 200, deliveryIds: ["ingestSelf", "splashTarget", "environment"], automation: "assisted", effects: [node({ nodeId: "notice-eight", kind: "statusAdjust", automation: "assisted", duration: minutes("declared"), publicText: "The affected creature is ignored; noticing requires 8 Hits.", statusId: "ignored.notice-8", operation: "apply" })] }),

  ranked({ essenceId: "dominus", rank: 1, slug: "lanterns-glow", name: "Lantern’s Glow", description: "Glow 30 ft; splash inflicts Blind 1.", ingredientSlug: "court-candle", ingredientName: "Court Candle", ingredientPriceSilver: 25, deliveryIds: ["ingestSelf", "ingestTarget", "splashTarget"], automation: "automatic", effects: [node({ nodeId: "glow", kind: "light", automation: "automatic", duration: hours("declared"), publicText: "Glow brightly in a 30-foot radius.", radiusFeet: 30 }), node({ nodeId: "splash-blind", kind: "conditionAdjust", automation: "automatic", duration: instant, publicText: "A splashed target suffers Blind 1.", conditionId: "blind", amountFormula: "1", operation: "apply" })] }),
  ranked({ essenceId: "dominus", rank: 3, slug: "liquid-courage", name: "Liquid Courage", description: "Cannot Rout.", ingredientSlug: "soldiers-tooth", ingredientName: "Soldier’s Tooth", ingredientPriceSilver: 50, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", effects: [node({ nodeId: "cannot-rout", kind: "routAdjust", automation: "automatic", duration: hours("declared"), publicText: "Cannot Rout.", operation: "prevent" })] }),
  ranked({ essenceId: "dominus", rank: 5, slug: "chain-tar", name: "Chain Tar", description: "Next weapon hit inflicts Entangle 4.", ingredientSlug: "lodestone-nails", ingredientName: "Lodestone Nails", ingredientPriceSilver: 100, deliveryIds: ["applyToWeapon"], automation: "automatic", effects: [node({ nodeId: "entangle-next-hit", kind: "weaponOnNextHit", automation: "automatic", duration: Object.freeze({ kind: "untilNextHit" }), publicText: "The selected weapon’s next successful hit inflicts Entangle 4.", conditionId: "entangle", rating: 4 })] }),
  ranked({ essenceId: "dominus", rank: 8, slug: "black-warrant-incense", name: "Black Warrant Incense", description: "Forbidden act triggers Stun 6.", ingredientSlug: "burned-warrant", ingredientName: "Burned Warrant", ingredientPriceSilver: 200, deliveryIds: ["environment", "gmAdjudicated"], automation: "needsGmRuling", effects: [node({ nodeId: "forbidden-act", kind: "delayedConsequence", automation: "needsGmRuling", duration: hours("declared"), publicText: "A GM-attested forbidden act triggers Stun 6.", trigger: "GM attests a forbidden act", consequence: "Apply Stun 6" })] }),

  ranked({ essenceId: "furnos", rank: 1, slug: "frostbite-oil", name: "Frostbite Oil", description: "Weapon hits inflict Pain 1.", ingredientSlug: "frozen-fat", ingredientName: "Frozen Fat", ingredientPriceSilver: 25, deliveryIds: ["applyToWeapon"], automation: "automatic", effects: [node({ nodeId: "pain-on-hit", kind: "weaponOnNextHit", automation: "automatic", duration: Object.freeze({ kind: "untilNextHit" }), publicText: "The selected weapon’s next successful hit inflicts Pain 1.", conditionId: "pain", rating: 1 })] }),
  ranked({ essenceId: "furnos", rank: 3, slug: "bitter-wolf-liquor", name: "Bitter Wolf Liquor", description: "Ignore Pain; the creature can still become Helpless at Pain 6.", ingredientSlug: "wolf-heart", ingredientName: "Wolf Heart", ingredientPriceSilver: 50, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", effects: [node({ nodeId: "ignore-pain-penalty", kind: "conditionAdjust", automation: "automatic", duration: hours("declared"), publicText: "Suppress Pain Check penalties; Pain remains and may still cause Helpless at 6.", conditionId: "pain", amountFormula: "all", operation: "suppress" })] }),
  ranked({ essenceId: "furnos", rank: 5, slug: "war-heart-mash", name: "War-Heart Mash", description: "Charge gains +2 Hits and knocks Prone.", ingredientSlug: "ancient-axehead", ingredientName: "Ancient Axehead", ingredientPriceSilver: 100, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", effects: [node({ nodeId: "charge-hits", kind: "checkAdjust", automation: "automatic", duration: hours("declared"), publicText: "Charge gains +2 Hits.", hitsDelta: 2, tags: ["charge"] }), node({ nodeId: "charge-prone", kind: "statusAdjust", automation: "automatic", duration: instant, publicText: "A successful Charge knocks the target Prone.", statusId: "prone", operation: "apply" })] }),
  ranked({ essenceId: "furnos", rank: 8, slug: "white-furnace", name: "White Furnace", description: "Ignore Pain; melee hits inflict Pain 2.", ingredientSlug: "frostfang-lung", ingredientName: "Frostfang Lung", ingredientPriceSilver: 200, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", effects: [node({ nodeId: "ignore-pain-penalty", kind: "conditionAdjust", automation: "automatic", duration: hours("declared"), publicText: "Suppress Pain Check penalties; Pain remains.", conditionId: "pain", amountFormula: "all", operation: "suppress" }), node({ nodeId: "melee-pain", kind: "weaponOnNextHit", automation: "automatic", duration: hours("declared"), publicText: "Melee hits inflict Pain 2.", conditionId: "pain", rating: 2 })] }),

  ranked({ essenceId: "minera", rank: 1, slug: "scar-serum", name: "Scar Serum", description: "Remove 1 Bleed.", ingredientSlug: "clean-leeches", ingredientName: "Clean Leeches", ingredientPriceSilver: 25, deliveryIds: ["applyToWound"], automation: "automatic", effects: [node({ nodeId: "remove-bleed", kind: "conditionAdjust", automation: "automatic", duration: instant, publicText: "Remove 1 Bleed.", conditionId: "bleed", amountFormula: "1", operation: "remove" })] }),
  ranked({ essenceId: "minera", rank: 3, slug: "iron-gut", name: "Iron Gut", description: "Immune to ingested poison.", ingredientSlug: "snake-gall", ingredientName: "Snake Gall", ingredientPriceSilver: 50, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", effects: [node({ nodeId: "ingested-poison-immunity", kind: "immunity", automation: "automatic", duration: hours("declared"), publicText: "Immune to ingested poison; existing Poison remains.", immunityId: "poison.ingested" })] }),
  ranked({ essenceId: "minera", rank: 5, slug: "white-apron-wash", name: "White Apron Wash", description: "Surgery is 2 Hits easier; no infection.", ingredientSlug: "sterile-apron", ingredientName: "Sterile Apron", ingredientPriceSilver: 100, deliveryIds: ["applyToWound", "applyToObject"], automation: "automatic", effects: [node({ nodeId: "surgery-easier", kind: "checkAdjust", automation: "automatic", duration: hours("declared"), publicText: "Surgery is 2 Hits easier.", hitsDelta: 2, tags: ["surgery"] }), node({ nodeId: "infection-immunity", kind: "immunity", automation: "automatic", duration: hours("declared"), publicText: "The treated Surgery cannot cause infection.", immunityId: "infection.after-surgery" })] }),
  ranked({ essenceId: "minera", rank: 8, slug: "last-door-tonic", name: "Last-Door Tonic", description: "Die within d6 hours; return Helpless 6.", ingredientSlug: "saints-drop", ingredientName: "Saint’s Drop", ingredientPriceSilver: 200, deliveryIds: ["ingestSelf", "ingestTarget", "gmAdjudicated"], automation: "needsGmRuling", effects: [node({ nodeId: "death-return", kind: "gmInstruction", automation: "needsGmRuling", duration: hours("d6"), publicText: "The GM resolves the stated death and return timing; no automatic outcome is inferred.", instruction: "Adjudicate death within d6 hours and return with Helpless 6 from the rule text." })] }),

  ranked({ essenceId: "nox", rank: 1, slug: "grave-salt", name: "Grave Salt", description: "Preserve corpse d6 days; undead suffer Stun 1.", ingredientSlug: "grave-salt", ingredientName: "Grave Salt", ingredientPriceSilver: 25, deliveryIds: ["applyToCorpse", "splashTarget"], automation: "assisted", effects: [node({ nodeId: "preserve-corpse", kind: "statusAdjust", automation: "automatic", duration: days("d6"), publicText: "Preserve the selected corpse for d6 days.", statusId: "corpse.preserved", operation: "apply" }), node({ nodeId: "stun-undead", kind: "conditionAdjust", automation: "assisted", duration: instant, publicText: "A known undead target suffers Stun 1.", conditionId: "stun", amountFormula: "1", operation: "apply" })] }),
  ranked({ essenceId: "nox", rank: 3, slug: "nightseer-brew", name: "Nightseer Brew", description: "See in darkness 60 ft.", ingredientSlug: "sealed-eyelid", ingredientName: "Sealed Eyelid", ingredientPriceSilver: 50, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", effects: [node({ nodeId: "darkvision", kind: "statusAdjust", automation: "automatic", duration: hours("declared"), publicText: "See in darkness out to 60 feet.", statusId: "vision.darkness-60", operation: "apply" })] }),
  ranked({ essenceId: "nox", rank: 5, slug: "corpse-wax-sleep", name: "Corpse-Wax Sleep", description: "Helpless stasis; ignore disease and aging.", ingredientSlug: "corpse-wax", ingredientName: "Corpse Wax", ingredientPriceSilver: 100, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", effects: [node({ nodeId: "helpless-stasis", kind: "statusAdjust", automation: "automatic", duration: Object.freeze({ kind: "permanent", explicit: true }), publicText: "Enter Helpless stasis until a GM-authorized ending.", statusId: "stasis.helpless", operation: "apply" }), node({ nodeId: "stasis-immunity", kind: "immunity", automation: "automatic", duration: Object.freeze({ kind: "permanent", explicit: true }), publicText: "Ignore disease and aging while in stasis.", immunityId: "disease-and-aging" })] }),
  ranked({ essenceId: "nox", rank: 8, slug: "death-mask-oil", name: "Death-Mask Oil", description: "Appear dead; scrutiny requires 8 Hits.", ingredientSlug: "dreaming-skull", ingredientName: "Dreaming Skull", ingredientPriceSilver: 200, deliveryIds: ["contactTarget", "ingestSelf", "ingestTarget"], automation: "assisted", effects: [node({ nodeId: "appear-dead", kind: "statusAdjust", automation: "assisted", duration: hours("declared"), publicText: "Appear dead; scrutiny requires 8 Hits.", statusId: "appearance.dead-scrutiny-8", operation: "apply" })] }),

  ranked({ essenceId: "thonjun", rank: 1, slug: "brine-cough", name: "Brine Cough", description: "Splash on face; inflict Deaf 1.", ingredientSlug: "sea-salt", ingredientName: "Sea Salt", ingredientPriceSilver: 25, deliveryIds: ["splashTarget"], automation: "automatic", effects: [node({ nodeId: "deaf", kind: "conditionAdjust", automation: "automatic", duration: instant, publicText: "The splashed target suffers Deaf 1.", conditionId: "deaf", amountFormula: "1", operation: "apply" })] }),
  ranked({ essenceId: "thonjun", rank: 3, slug: "whalehide-salve", name: "Whalehide Salve", description: "Gain +4 Soak.", ingredientSlug: "whale-tallow", ingredientName: "Whale Tallow", ingredientPriceSilver: 50, deliveryIds: ["contactTarget", "applyToWound"], automation: "automatic", effects: [node({ nodeId: "soak", kind: "damageOrSoak", automation: "automatic", duration: hours("declared"), publicText: "Gain +4 Soak.", statistic: "soak", amountFormula: "4" })] }),
  ranked({ essenceId: "thonjun", rank: 5, slug: "unsinking-oil", name: "Unsinking Oil", description: "Cannot sink.", ingredientSlug: "drowned-rope", ingredientName: "Drowned Rope", ingredientPriceSilver: 100, deliveryIds: ["contactTarget", "applyToObject"], automation: "automatic", effects: [node({ nodeId: "cannot-sink", kind: "statusAdjust", automation: "automatic", duration: hours("declared"), publicText: "Cannot sink; movement remains externally adjudicated.", statusId: "buoyancy.cannot-sink", operation: "apply" })] }),
  ranked({ essenceId: "thonjun", rank: 8, slug: "sea-coffin-brine", name: "Sea-Coffin Brine", description: "Suffer Air Deprived.", ingredientSlug: "leviathan-lung", ingredientName: "Leviathan Lung", ingredientPriceSilver: 200, deliveryIds: ["ingestTarget", "splashTarget"], automation: "needsGmRuling", effects: [node({ nodeId: "air-deprived", kind: "statusAdjust", automation: "needsGmRuling", duration: instant, publicText: "Apply Air Deprived only when a canonical status ID is available.", statusId: "needs.air-deprived", operation: "apply" })] }),

  ranked({ essenceId: "ynir", rank: 1, slug: "seedmeal", name: "Seedmeal", description: "Make 2 rations by dawn.", ingredientSlug: "seed-corn", ingredientName: "Seed Corn", ingredientPriceSilver: 25, deliveryIds: ["environment"], automation: "assisted", effects: [node({ nodeId: "rations", kind: "inventoryOutput", automation: "assisted", duration: Object.freeze({ kind: "untilDawn" }), publicText: "At an attested dawn, create 2 rations.", catalogId: "trapping.rations-two-day", name: "Rations", quantityFormula: "2" })] }),
  ranked({ essenceId: "ynir", rank: 3, slug: "cattle-calm-mash", name: "Cattle-Calm Mash", description: "Fed livestock listen to your commands.", ingredientSlug: "honeycomb", ingredientName: "Honeycomb", ingredientPriceSilver: 50, deliveryIds: ["feedCreature", "gmAdjudicated"], automation: "needsGmRuling", effects: [node({ nodeId: "livestock-command", kind: "gmInstruction", automation: "needsGmRuling", duration: hours("declared"), publicText: "GM-attested livestock listen to the user’s commands.", instruction: "Confirm livestock eligibility and command scope." })] }),
  ranked({ essenceId: "ynir", rank: 5, slug: "root-bomb", name: "Root-Bomb", description: "10 ft radius suffers Entangle 4.", ingredientSlug: "calving-cord", ingredientName: "Calving Cord", ingredientPriceSilver: 100, deliveryIds: ["throwPoint"], automation: "automatic", baseAreaRadiusFeet: 10, effects: [node({ nodeId: "area-entangle", kind: "conditionAdjust", automation: "automatic", duration: instant, publicText: "Creatures in the 10-foot radius suffer Entangle 4.", conditionId: "entangle", amountFormula: "4", operation: "apply" })] }),
  ranked({ essenceId: "ynir", rank: 8, slug: "harvest-wake", name: "Harvest Wake", description: "Dead field blooms; Entangle 6, create d6 x 10 rations.", ingredientSlug: "horror-straw", ingredientName: "Horror Straw", ingredientPriceSilver: 200, deliveryIds: ["environment", "gmAdjudicated"], automation: "assisted", effects: [node({ nodeId: "field-entangle", kind: "conditionAdjust", automation: "assisted", duration: instant, publicText: "A GM-attested dead field blooms and suffers Entangle 6.", conditionId: "entangle", amountFormula: "6", operation: "apply" }), node({ nodeId: "field-rations", kind: "inventoryOutput", automation: "assisted", duration: instant, publicText: "Create d6 × 10 rations.", catalogId: "trapping.rations-two-day", name: "Rations", quantityFormula: "d6*10" })] }),
]);

export const ALCHEMY_GENERAL_EFFECTS: readonly AlchemyGeneralEffectDefinitionV1[] = Object.freeze([
  define<AlchemyGeneralEffectDefinitionV1>("general-effect", { id: "alchemy.general.2", toxicityDelta: 2, ingredientCostSilver: 10, extraDoses: 1, duration: "d6 rounds", range: "30 ft", area: "5 ft" }),
  define<AlchemyGeneralEffectDefinitionV1>("general-effect", { id: "alchemy.general.4", toxicityDelta: 4, ingredientCostSilver: 50, extraDoses: 2, duration: "d6 minutes", range: "60 ft", area: "10 ft" }),
  define<AlchemyGeneralEffectDefinitionV1>("general-effect", { id: "alchemy.general.6", toxicityDelta: 6, ingredientCostSilver: 100, extraDoses: 3, duration: "d6 x 10 minutes", range: "90 ft", area: "20 ft" }),
  define<AlchemyGeneralEffectDefinitionV1>("general-effect", { id: "alchemy.general.8", toxicityDelta: 8, ingredientCostSilver: 250, extraDoses: 4, duration: "d6 hours", range: "120 ft", area: "40 ft" }),
  define<AlchemyGeneralEffectDefinitionV1>("general-effect", { id: "alchemy.general.10", toxicityDelta: 10, ingredientCostSilver: 500, extraDoses: 5, duration: "d6 days", range: "1/2 mile", area: "80 ft" }),
]);

export const ALCHEMY_EFFECT_STRENGTHS: readonly AlchemyEffectStrengthDefinitionV1[] = Object.freeze([
  define<AlchemyEffectStrengthDefinitionV1>("effect-strength", { id: "alchemy.strength.1", rank: 1, quarrelHits: 2, ratedCondition: 1, directDamageDice: "2d6", damageOrSoak: 2 }),
  define<AlchemyEffectStrengthDefinitionV1>("effect-strength", { id: "alchemy.strength.3", rank: 3, quarrelHits: 4, ratedCondition: 2, directDamageDice: "3d6", damageOrSoak: 4 }),
  define<AlchemyEffectStrengthDefinitionV1>("effect-strength", { id: "alchemy.strength.5", rank: 5, quarrelHits: 6, ratedCondition: 4, directDamageDice: "4d6", damageOrSoak: 6 }),
  define<AlchemyEffectStrengthDefinitionV1>("effect-strength", { id: "alchemy.strength.8", rank: 8, quarrelHits: 8, ratedCondition: 6, directDamageDice: "5d6", damageOrSoak: 8 }),
]);

type CommonInput = Omit<DefinitionInput<AlchemyCommonConcoctionDefinitionV1>, "id"> & { slug: string };
function common(value: CommonInput): AlchemyCommonConcoctionDefinitionV1 {
  const { slug, ...rest } = value;
  return define<AlchemyCommonConcoctionDefinitionV1>("common-concoction", { id: `concoction.${slug}`, ...rest });
}

export const ALCHEMY_COMMON_CONCOCTIONS: readonly AlchemyCommonConcoctionDefinitionV1[] = Object.freeze([
  common({ slug: "feral-fury", name: "Feral Fury", encumbrance: 1, priceSilver: 100, toxicity: 2, deliveryIds: ["ingestSelf"], automation: "assisted", description: "Hands become beast-like claws dealing 2d6 Damage for d6 × 10 minutes.", effects: [node({ nodeId: "claws", kind: "temporaryWeapon", automation: "assisted", duration: minutes("d6*10"), publicText: "Gain claws dealing 2d6 Damage.", name: "Feral Fury Claws", damageFormula: "2d6" })] }),
  common({ slug: "wyrm-tongue", name: "Wyrm Tongue", encumbrance: 1, priceSilver: 150, toxicity: 3, deliveryIds: ["ingestSelf"], automation: "automatic", description: "Communicate with reptiles for d6 hours.", effects: [node({ nodeId: "reptile-speech", kind: "statusAdjust", automation: "automatic", duration: hours("d6"), publicText: "Communicate with reptiles.", statusId: "communication.reptiles", operation: "apply" })] }),
  common({ slug: "nerve-toxin", name: "Nerve Toxin", encumbrance: 1, priceSilver: 100, toxicity: 2, deliveryIds: ["applyToWeapon"], automation: "automatic", description: "Applied to a weapon; target suffers Poison 2.", effects: [node({ nodeId: "poison-next-hit", kind: "weaponOnNextHit", automation: "automatic", duration: Object.freeze({ kind: "untilNextHit" }), publicText: "The selected weapon’s next successful hit inflicts Poison 2; GM expiry is required otherwise.", conditionId: "poison", rating: 2 })] }),
  common({ slug: "rats-reprieve", name: "Rat’s Reprieve", encumbrance: 1, priceSilver: 50, toxicity: 1, deliveryIds: ["ingestSelf"], automation: "assisted", description: "Undetectable to rodents for d6 minutes.", effects: [node({ nodeId: "rodent-unnoticed", kind: "statusAdjust", automation: "assisted", duration: minutes("d6"), publicText: "Rodents cannot notice the drinker.", statusId: "unnoticed.rodents", operation: "apply" })] }),
  common({ slug: "gale-sprint", name: "Gale Sprint", encumbrance: 1, priceSilver: 150, toxicity: 3, deliveryIds: ["ingestSelf"], automation: "automatic", description: "Double Speed for d6 × 10 minutes.", effects: [node({ nodeId: "double-speed", kind: "speedAdjust", automation: "automatic", duration: minutes("d6*10"), publicText: "Double Speed.", multiplier: 2 })] }),
  common({ slug: "stonehide-salve", name: "Stonehide Salve", encumbrance: 1, priceSilver: 100, toxicity: 2, deliveryIds: ["ingestSelf"], automation: "automatic", description: "Gain +d6 Soak for 1 hour.", effects: [node({ nodeId: "soak", kind: "damageOrSoak", automation: "automatic", duration: hours("1"), publicText: "Gain +d6 Soak.", statistic: "soak", amountFormula: "d6" })] }),
  common({ slug: "rat-killer", name: "Rat Killer", encumbrance: 1, priceSilver: 50, toxicity: 1, deliveryIds: ["ingestTarget"], automation: "automatic", description: "Consumer suffers Poison 1.", effects: [node({ nodeId: "poison", kind: "conditionAdjust", automation: "automatic", duration: instant, publicText: "The consumer suffers Poison 1.", conditionId: "poison", amountFormula: "1", operation: "apply" })] }),
  common({ slug: "iron-gut", name: "Iron Gut", encumbrance: 1, priceSilver: 100, toxicity: 2, deliveryIds: ["ingestSelf"], automation: "automatic", description: "Immune to ingested poisons for d6 hours.", effects: [node({ nodeId: "immunity", kind: "immunity", automation: "automatic", duration: hours("d6"), publicText: "Immune to ingested poisons.", immunityId: "poison.ingested" })] }),
  common({ slug: "scar-serum", name: "Scar Serum", encumbrance: 1, priceSilver: 50, toxicity: 1, deliveryIds: ["applyToWound"], automation: "automatic", description: "Remove d6 Bleed when applied to wounds.", effects: [node({ nodeId: "remove-bleed", kind: "conditionAdjust", automation: "automatic", duration: instant, publicText: "Remove d6 Bleed.", conditionId: "bleed", amountFormula: "d6", operation: "remove" })] }),
  common({ slug: "venoms-bane", name: "Venom’s Bane", encumbrance: 1, priceSilver: 100, toxicity: 2, deliveryIds: ["ingestSelf", "ingestTarget"], automation: "automatic", description: "Remove d6 Poison when consumed.", effects: [node({ nodeId: "remove-poison", kind: "conditionAdjust", automation: "automatic", duration: instant, publicText: "Remove d6 Poison.", conditionId: "poison", amountFormula: "d6", operation: "remove" })] }),
  common({ slug: "serpents-kiss", name: "Serpent’s Kiss", encumbrance: 1, priceSilver: 150, toxicity: 3, deliveryIds: ["ingestSelf"], automation: "assisted", description: "Tongue becomes a venomous snake weapon dealing Poison 2 for 1 hour.", effects: [node({ nodeId: "snake-tongue", kind: "temporaryWeapon", automation: "assisted", duration: hours("1"), publicText: "Gain a snake-tongue weapon that inflicts Poison 2; select a legal Melee Check before use.", name: "Serpent’s Kiss", damageFormula: "unstated", qualities: ["poison:2"] })] }),
  common({ slug: "lanterns-glow", name: "Lantern’s Glow", encumbrance: 1, priceSilver: 50, toxicity: 1, deliveryIds: ["ingestSelf"], automation: "automatic", description: "Body illuminates a 30-foot radius for d6 hours.", effects: [node({ nodeId: "light", kind: "light", automation: "automatic", duration: hours("d6"), publicText: "Illuminate a 30-foot radius.", radiusFeet: 30 })] }),
  common({ slug: "nightseer-brew", name: "Nightseer Brew", encumbrance: 1, priceSilver: 150, toxicity: 3, deliveryIds: ["ingestSelf"], automation: "automatic", description: "See at night as clearly as day for d6 hours.", effects: [node({ nodeId: "night-vision", kind: "statusAdjust", automation: "automatic", duration: hours("d6"), publicText: "See at night as clearly as day.", statusId: "vision.night", operation: "apply" })] }),
  common({ slug: "gorgons-glare", name: "Gorgon’s Glare", encumbrance: 1, priceSilver: 150, toxicity: 3, deliveryIds: ["ingestSelf"], automation: "needsGmRuling", description: "Gaze petrifies Tiny or Small creatures for d6 minutes.", effects: [node({ nodeId: "petrify", kind: "statusAdjust", automation: "needsGmRuling", duration: minutes("d6"), publicText: "A Tiny or Small target may be petrified; use pauses until a canonical petrified status is available.", statusId: "petrified", operation: "apply" })] }),
  common({ slug: "liquid-courage", name: "Liquid Courage", encumbrance: 1, priceSilver: 100, toxicity: 2, deliveryIds: ["ingestSelf"], automation: "automatic", description: "Immune to fear for d6 hours.", effects: [node({ nodeId: "fear-immunity", kind: "immunity", automation: "automatic", duration: hours("d6"), publicText: "Immune to fear effects.", immunityId: "fear" })] }),
]);

export const ALCHEMIST_TALENTS: readonly AlchemistTalentDefinitionV1[] = Object.freeze([
  define<AlchemistTalentDefinitionV1>("talent", { id: "devils-brew", name: "Devil’s Brew", support: "supported", description: "Add Tier in +Hits to refinement and suffer Stress 1 plus one per previous use.", failClosedReason: "Automatic use requires a GM-attested prior-use count until a session reset boundary exists." }),
  define<AlchemistTalentDefinitionV1>("talent", { id: "rapid-alchemy", name: "Rapid Alchemy", support: "supported", description: "Work takes one minute per Effect Rank instead of one week and applies Stress 1 once when rapid work begins." }),
  define<AlchemistTalentDefinitionV1>("talent", { id: "alchemic-graft", name: "Alchemic Graft", support: "registeredInert", description: "Registered for a later Prosthesis and session-boundary release.", failClosedReason: "Prosthesis installation and session boundaries are not authoritative in 2.0.0." }),
  define<AlchemistTalentDefinitionV1>("talent", { id: "hidden-stockpile", name: "Hidden Stockpile", support: "registeredInert", description: "Registered for a later authoritative session-boundary release.", failClosedReason: "Three uses per session cannot be enforced without an authoritative session boundary." }),
  define<AlchemistTalentDefinitionV1>("talent", { id: "precise-dilution", name: "Precise Dilution", support: "supported", description: "Copy an approved known recipe below Tier after one week and one GM-approved relevant ingredient per copy, retaining its exact revision and final Toxicity." }),
]);

export const ALCHEMY_CONTENT_REGISTRY: Readonly<AlchemyContentRegistryV1> = Object.freeze({
  registryVersion: ALCHEMY_CONTENT_REGISTRY_VERSION,
  essences: ALCHEMY_ESSENCES,
  rankedEffects: ALCHEMY_RANKED_EFFECTS,
  generalEffects: ALCHEMY_GENERAL_EFFECTS,
  effectStrengths: ALCHEMY_EFFECT_STRENGTHS,
  commonConcoctions: ALCHEMY_COMMON_CONCOCTIONS,
  talents: ALCHEMIST_TALENTS,
});

export function alchemyRankedEffect(id: string): Readonly<AlchemyRankedEffectDefinitionV1> | undefined {
  return ALCHEMY_RANKED_EFFECTS.find((entry) => entry.id === id);
}

export function alchemyCommonConcoction(catalogId: string): Readonly<AlchemyCommonConcoctionDefinitionV1> | undefined {
  const canonicalId = COMMON_CONCOCTION_CATALOG_ALIASES[catalogId] ?? catalogId;
  return ALCHEMY_COMMON_CONCOCTIONS.find((entry) => entry.id === canonicalId);
}

// The Trappings catalog's punctuation-safe IDs retain the possessive as `-s-`,
// while the pre-existing Alchemy registry IDs intentionally remain stable.
// Keep that boundary explicit so canonical Compendium Items resolve without
// changing any public Alchemy IDs or inferring mechanics from display names.
const COMMON_CONCOCTION_CATALOG_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  "concoction.gorgon-s-glare": "concoction.gorgons-glare",
  "concoction.lantern-s-glow": "concoction.lanterns-glow",
  "concoction.rat-s-reprieve": "concoction.rats-reprieve",
  "concoction.serpent-s-kiss": "concoction.serpents-kiss",
  "concoction.venom-s-bane": "concoction.venoms-bane",
});

export function alchemyGeneralEffect(toxicityDelta: number): Readonly<AlchemyGeneralEffectDefinitionV1> | undefined {
  return ALCHEMY_GENERAL_EFFECTS.find((entry) => entry.toxicityDelta === toxicityDelta);
}

export function alchemyCrudeToxicity(rank: AlchemyEffectRankV1, general: AlchemyRecipeGeneralEffectsV1): number {
  return rank + general.extraDosesToxicity + general.durationToxicity + general.rangeToxicity + general.areaToxicity;
}

export function alchemyFinalToxicity(crude: number, researchHits: number, tradeHits: number, talentReduction = 0): number {
  return Math.max(0, Math.trunc(crude) - Math.max(0, Math.trunc(researchHits)) - Math.max(0, Math.trunc(tradeHits)) - Math.max(0, Math.trunc(talentReduction)));
}

export function alchemyRecipePreview(input: Readonly<{
  actorTier: number;
  effectRank: AlchemyEffectRankV1;
  rankedEffectId: string;
  deliveryId: AlchemyDeliveryIdV1;
  generalEffects: AlchemyRecipeGeneralEffectsV1;
}>): AlchemyRecipePreviewV1 {
  const effect = alchemyRankedEffect(input.rankedEffectId);
  const reasons: string[] = [];
  if (!effect) reasons.push("Choose a canonical Alchemy effect.");
  if (input.effectRank > input.actorTier) reasons.push("Effect Rank cannot exceed the crafter’s Tier.");
  if (effect && effect.rank !== input.effectRank) reasons.push("Effect Rank does not match the selected effect.");
  if (effect && !effect.deliveryIds.includes(input.deliveryId)) reasons.push("The selected delivery is not legal for this effect.");
  const selected = Object.values(input.generalEffects).map((value) => alchemyGeneralEffect(value)).filter(Boolean) as AlchemyGeneralEffectDefinitionV1[];
  const crudeToxicity = alchemyCrudeToxicity(input.effectRank, input.generalEffects);
  return Object.freeze({
    valid: reasons.length === 0,
    reasons: Object.freeze(reasons),
    crudeToxicity,
    workWeeks: input.effectRank,
    doseCount: 1 + (alchemyGeneralEffect(input.generalEffects.extraDosesToxicity)?.extraDoses ?? 0),
    ingredientCostSilver: (effect?.ingredientPriceSilver ?? 0) + selected.reduce((sum, entry) => sum + entry.ingredientCostSilver, 0),
    automation: effect?.automation ?? "needsGmRuling",
  });
}

export function validateAlchemyRegistry(registry: Readonly<AlchemyContentRegistryV1> = ALCHEMY_CONTENT_REGISTRY): readonly string[] {
  const errors: string[] = [];
  if (registry.registryVersion !== ALCHEMY_CONTENT_REGISTRY_VERSION) errors.push("Registry version mismatch.");
  const collections = [registry.essences, registry.rankedEffects, registry.generalEffects, registry.effectStrengths, registry.commonConcoctions, registry.talents] as const;
  const ids = collections.flatMap((entries) => entries.map((entry) => entry.id));
  if (new Set(ids).size !== ids.length) errors.push("Alchemy registry IDs must be globally unique.");
  for (const entries of collections) for (const entry of entries) {
    if (!entry.sourceLocator || !entry.contentHash) errors.push(`${entry.id} lacks source or content hash.`);
  }
  if (registry.essences.length !== 8) errors.push("Expected 8 Essence definitions.");
  for (const essence of registry.essences) for (const rank of [1, 3, 5, 8] as const) {
    if (!registry.rankedEffects.some((entry) => entry.essenceId === essence.id && entry.rank === rank)) errors.push(`Expected at least one ${essence.name} Rank ${rank} example.`);
  }
  if (new Set(registry.rankedEffects.map((entry) => entry.ingredientId)).size !== registry.rankedEffects.length) errors.push("Every ranked example must retain a distinct named ingredient.");
  if (registry.generalEffects.length !== 5) errors.push("Expected 5 General Effect rows.");
  if (registry.effectStrengths.length !== 4) errors.push("Expected 4 Effect Strength rows.");
  if (registry.commonConcoctions.length !== 15) errors.push("Expected 15 Common Concoctions.");
  if (registry.talents.length !== 5) errors.push("Expected 5 Alchemist Talents.");
  return Object.freeze(errors);
}
