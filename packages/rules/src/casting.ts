import {
  FACE_IDS,
  WIND_IDS,
  type CastingChannelV1,
  type CastingDieChainV1,
  type CastingRatingAdjustmentV1,
  type FaceId,
  type CastingWindId,
} from "@witch-iron/contracts";

export interface CastingAffiliationDefinitionV1 {
  id: CastingWindId | FaceId;
  channel: CastingChannelV1;
  name: string;
  domainsOrOffices: readonly string[];
  favoredAbilityId: string;
  scarOrStainAbilityId: string;
  vestments?: readonly [string, string, string];
}

export const WIND_REGISTRY: readonly CastingAffiliationDefinitionV1[] = Object.freeze([
  { id: "blue.crosswind", channel: "magick", name: "Crosswind, Blue Wind", domainsOrOffices: ["Weather", "Fate"], favoredAbilityId: "quickness", scarOrStainAbilityId: "muscle" },
  { id: "brown.howler", channel: "magick", name: "Howler, Brown Wind", domainsOrOffices: ["Beasts", "Savagery"], favoredAbilityId: "muscle", scarOrStainAbilityId: "intelligence" },
  { id: "yellow.cairn", channel: "magick", name: "Cairn, Yellow Wind", domainsOrOffices: ["Stone", "Deep Memory"], favoredAbilityId: "finesse", scarOrStainAbilityId: "quickness" },
  { id: "green.briar", channel: "magick", name: "Briar, Green Wind", domainsOrOffices: ["Life", "Nature"], favoredAbilityId: "robustness", scarOrStainAbilityId: "finesse" },
  { id: "gray.murk", channel: "magick", name: "Murk, Gray Wind", domainsOrOffices: ["Shadow", "Mind"], favoredAbilityId: "agility", scarOrStainAbilityId: "robustness" },
  { id: "purple.toll", channel: "magick", name: "Toll, Purple Wind", domainsOrOffices: ["Death", "Time"], favoredAbilityId: "willpower", scarOrStainAbilityId: "agility" },
  { id: "red.brand", channel: "magick", name: "Brand, Red Wind", domainsOrOffices: ["Fire", "Passion"], favoredAbilityId: "personality", scarOrStainAbilityId: "willpower" },
  { id: "white.lye", channel: "magick", name: "Lye, White Wind", domainsOrOffices: ["Light", "Purification"], favoredAbilityId: "intelligence", scarOrStainAbilityId: "personality" },
  { id: "foul.miasma", channel: "magick", name: "Miasma, Foul Winds", domainsOrOffices: ["Every twisted Domain"], favoredAbilityId: "highest", scarOrStainAbilityId: "lowest" },
  { id: "first.aether", channel: "magick", name: "Aether, First Winds", domainsOrOffices: ["Every perfected Domain"], favoredAbilityId: "highest", scarOrStainAbilityId: "highest" },
]);

export const FACE_REGISTRY: readonly CastingAffiliationDefinitionV1[] = Object.freeze([
  { id: "bygorr", channel: "faith", name: "Bygorr, God’s Hunter", domainsOrOffices: ["Survival", "Wild Nature"], favoredAbilityId: "quickness", scarOrStainAbilityId: "intelligence", vestments: ["Claw Pendant", "Blade", "Stag Antlers"] },
  { id: "corvis", channel: "faith", name: "Corvis, God’s Thief", domainsOrOffices: ["Luck", "Trickery"], favoredAbilityId: "agility", scarOrStainAbilityId: "muscle", vestments: ["Tarnished Coin", "Cloak", "Beaked Mask"] },
  { id: "dominus", channel: "faith", name: "Dominus, God’s King", domainsOrOffices: ["Rulership", "Cleansing Corruption"], favoredAbilityId: "personality", scarOrStainAbilityId: "agility", vestments: ["Black Metal", "Heavy Chain", "Crown"] },
  { id: "furnos", channel: "faith", name: "Furnos, God’s Wolf", domainsOrOffices: ["Battle", "Bitter Winter"], favoredAbilityId: "muscle", scarOrStainAbilityId: "quickness", vestments: ["Wolf Fang", "Fur Mantle", "Axehead"] },
  { id: "minera", channel: "faith", name: "Minera, God’s Tonic", domainsOrOffices: ["Alchemy", "Charity"], favoredAbilityId: "intelligence", scarOrStainAbilityId: "finesse", vestments: ["Flask", "White Cloth", "Leather Apron"] },
  { id: "nox", channel: "faith", name: "Nox, God’s Tomb", domainsOrOffices: ["Dead", "Dreams"], favoredAbilityId: "willpower", scarOrStainAbilityId: "robustness", vestments: ["Bones", "Black Veil", "Obsidian Ring"] },
  { id: "thonjun", channel: "faith", name: "Thonjun, God’s Whale", domainsOrOffices: ["Storms", "Sea"], favoredAbilityId: "robustness", scarOrStainAbilityId: "personality", vestments: ["Scrimshaw", "Fishing Net", "Drum"] },
  { id: "ynir", channel: "faith", name: "Ynir, God’s Harvest", domainsOrOffices: ["Fertility", "Tamed Nature"], favoredAbilityId: "finesse", scarOrStainAbilityId: "willpower", vestments: ["Seed", "Woven Circlet", "Harvesting Tool"] },
]);

if (WIND_REGISTRY.length !== WIND_IDS.length || FACE_REGISTRY.length !== FACE_IDS.length) {
  throw new Error("The Casting affiliation registries are incomplete.");
}

export interface CastingRatingInputV1 {
  channel: CastingChannelV1;
  baseRating: number;
  adjustments?: readonly CastingRatingAdjustmentV1[];
  movementConditionRating?: number;
  speechOrHearingConditionRating?: number;
  mundaneArmorValue?: number;
  vestmentCount?: number;
}

export interface EffectiveCastingRatingV1 {
  channel: CastingChannelV1;
  baseRating: number;
  beforeCap: number;
  effectiveMaximum: number;
  cap: number | null;
  adjustments: readonly CastingRatingAdjustmentV1[];
  blockers: readonly string[];
}

export function effectiveCastingRating(input: CastingRatingInputV1): EffectiveCastingRatingV1 {
  assertWhole(input.baseRating, "Casting base rating", 0);
  const adjustments = [...(input.adjustments ?? [])];
  for (const adjustment of adjustments) assertWhole(adjustment.delta, "Casting adjustment");
  if (input.channel === "magick") {
    const movement = normalizePenalty(input.movementConditionRating);
    const armor = normalizePenalty(input.mundaneArmorValue);
    if (movement) adjustments.push({ adjustmentId: "condition.movement", sourceKind: "condition", label: "Movement-hampering Conditions", delta: -movement });
    if (armor) adjustments.push({ adjustmentId: "armor.mundane", sourceKind: "armor", label: "Mundane Armor", delta: -armor });
  } else {
    const senses = normalizePenalty(input.speechOrHearingConditionRating);
    if (senses) adjustments.push({ adjustmentId: "condition.speech-hearing", sourceKind: "condition", label: "Speech/hearing-hampering Conditions", delta: -senses });
  }
  const beforeCap = Math.max(0, input.baseRating + adjustments.reduce((sum, entry) => sum + entry.delta, 0));
  let cap: number | null = null;
  const blockers: string[] = [];
  if (input.channel === "faith") {
    const count = Math.max(0, Math.min(3, Math.trunc(input.vestmentCount ?? 0)));
    cap = count === 0 ? 0 : count === 1 ? 2 : count === 2 ? 4 : null;
    if (count === 0) blockers.push("No matching canonical Vestment is visible and equipped.");
  }
  const effectiveMaximum = cap === null ? beforeCap : Math.min(beforeCap, cap);
  if (effectiveMaximum === 0 && blockers.length === 0) blockers.push("Casting pool is zero after current adjustments.");
  return Object.freeze({ channel: input.channel, baseRating: input.baseRating, beforeCap, effectiveMaximum, cap, adjustments: Object.freeze(adjustments), blockers: Object.freeze(blockers) });
}

export interface CastingRollRandomSourceV1 { d10(): number; }

export function rollExplodingD10(rootDieId: string, random: CastingRollRandomSourceV1): CastingDieChainV1 {
  const faces: number[] = [];
  do {
    const face = random.d10();
    assertWhole(face, "d10 face", 1, 10);
    faces.push(face);
  } while (faces[faces.length - 1] === 10);
  return Object.freeze({ rootDieId, faces: Object.freeze(faces), total: faces.reduce((sum, face) => sum + face, 0) });
}

export function castingFaceHistogram(chains: readonly CastingDieChainV1[]): Readonly<Record<string, number>> {
  const histogram: Record<string, number> = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [String(index + 1), 0]));
  for (const chain of chains) for (const face of chain.faces) histogram[String(face)] = (histogram[String(face)] ?? 0) + 1;
  return Object.freeze(histogram);
}

export function countDisjointCastingPairs(chains: readonly CastingDieChainV1[]): number {
  return Object.values(castingFaceHistogram(chains)).reduce((sum, count) => sum + Math.floor(count / 2), 0);
}

export interface CastingCheckResolutionV1 {
  rootDice: readonly CastingDieChainV1[];
  faceHistogram: Readonly<Record<string, number>>;
  pairCount: number;
  eightsCount: number;
  allOnes: boolean;
  diceTotal: number;
  contributionTotal: number;
  total: number;
  backlashStepsAdded: number;
}

export function resolveCastingCheck(input: {
  channel: CastingChannelV1;
  selectedPool: number;
  effectiveMaximum: number;
  random: CastingRollRandomSourceV1;
  contributions?: readonly number[];
  extraRootDice?: number;
}): CastingCheckResolutionV1 {
  assertWhole(input.selectedPool, "Selected Casting pool", 1);
  assertWhole(input.effectiveMaximum, "Effective Casting maximum", 1);
  if (input.selectedPool > input.effectiveMaximum) throw new Error("Selected Casting pool exceeds the effective maximum.");
  const extra = input.extraRootDice ?? 0;
  assertWhole(extra, "Extra Casting root dice", 0, 1);
  const rootDice = Array.from({ length: input.selectedPool + extra }, (_, index) => rollExplodingD10(`root-${index + 1}`, input.random));
  const histogram = castingFaceHistogram(rootDice);
  const pairCount = countDisjointCastingPairs(rootDice);
  const eightsCount = input.channel === "magick" ? histogram["8"] ?? 0 : 0;
  const allOnes = rootDice.every((chain) => chain.faces.length === 1 && chain.faces[0] === 1);
  const diceTotal = rootDice.reduce((sum, chain) => sum + chain.total, 0);
  const contributionTotal = (input.contributions ?? []).reduce((sum, value) => {
    assertWhole(value, "Casting-total contribution");
    return sum + value;
  }, 0);
  const backlashStepsAdded = pairCount + eightsCount + (allOnes ? 3 : 0);
  return Object.freeze({ rootDice: Object.freeze(rootDice), faceHistogram: histogram, pairCount, eightsCount, allOnes, diceTotal, contributionTotal, total: diceTotal + contributionTotal, backlashStepsAdded });
}

export type BacklashSeverityV1 = "none" | "petty" | "great" | "cataclysmic";

export interface BacklashResolutionV1 {
  steps: number;
  severity: BacklashSeverityV1;
  overflow: number;
  rawD10?: number;
  modifier?: number;
  unclamped?: number;
  finalEntry?: number;
}

export function classifyBacklash(steps: number, rawD10?: number): BacklashResolutionV1 {
  assertWhole(steps, "Backlash steps", 0);
  const severity: BacklashSeverityV1 = steps === 0 ? "none" : steps === 1 ? "petty" : steps === 2 ? "great" : "cataclysmic";
  const overflow = Math.max(0, steps - 3);
  if (rawD10 === undefined) return Object.freeze({ steps, severity, overflow });
  assertWhole(rawD10, "Backlash d10", 1, 10);
  const modifier = overflow * 5;
  const unclamped = rawD10 + modifier;
  return Object.freeze({ steps, severity, overflow, rawD10, modifier, unclamped, finalEntry: Math.min(10, unclamped) });
}

export function backlashAlternativeCost(channel: CastingChannelV1, steps: number): { kind: "corruption" | "stress"; amount: number } {
  assertWhole(steps, "Backlash steps", 0);
  return Object.freeze({ kind: channel === "magick" ? "corruption" : "stress", amount: steps * 2 });
}

export function channelMagick(currentSteps: number): number {
  assertWhole(currentSteps, "Miscast steps", 0);
  return Math.max(0, currentSteps - 1);
}

export function channelFaith(): never {
  throw new Error("Faith cannot Channel.");
}

export const SPONTANEOUS_BANDS = Object.freeze([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50] as const);

export function attainedSpontaneousBand(total: number): typeof SPONTANEOUS_BANDS[number] {
  assertWhole(total, "Spontaneous Casting total");
  return Math.min(50, Math.floor(Math.max(0, total) / 5) * 5) as typeof SPONTANEOUS_BANDS[number];
}

export const EFFECT_RANKS = Object.freeze([1, 3, 5, 8] as const);
export type EffectRankV1 = typeof EFFECT_RANKS[number];

export function spellWritingIngredientCost(rank: EffectRankV1): number {
  if (!(EFFECT_RANKS as readonly number[]).includes(rank)) throw new Error("Effect Rank must be 1, 3, 5, or 8.");
  return rank * 100;
}

export function authoredPowerCastingHits(rank: EffectRankV1, selectedGeneralAdjustments: readonly number[] = []): number {
  if (!(EFFECT_RANKS as readonly number[]).includes(rank)) throw new Error("Effect Rank must be 1, 3, 5, or 8.");
  const rankAdjustment = rank === 1 ? 0 : rank === 3 ? 5 : rank === 5 ? 10 : 15;
  return 10 + rankAdjustment + selectedGeneralAdjustments.reduce((sum, value) => {
    if (![0, 5, 10, 15, 20, 25].includes(value)) throw new Error("General Power adjustment is not a current closed row.");
    return sum + value;
  }, 0);
}

export function favoredAbilityBonus(score: number): number {
  assertWhole(score, "Favored Ability score", 0);
  return Math.floor(score / 10);
}

function normalizePenalty(value: number | undefined): number {
  const normalized = value ?? 0;
  assertWhole(normalized, "Casting penalty", 0);
  return normalized;
}

function assertWhole(value: number, label: string, minimum?: number, maximum?: number): void {
  if (!Number.isSafeInteger(value) || (minimum !== undefined && value < minimum) || (maximum !== undefined && value > maximum)) {
    throw new Error(`${label} is invalid.`);
  }
}
