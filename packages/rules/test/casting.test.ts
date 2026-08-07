import assert from "node:assert/strict";
import test from "node:test";
import {
  EFFECT_RANKS,
  FACE_REGISTRY,
  SPONTANEOUS_BANDS,
  WIND_REGISTRY,
  attainedSpontaneousBand,
  authoredPowerCastingHits,
  backlashAlternativeCost,
  castingFaceHistogram,
  channelFaith,
  channelMagick,
  classifyBacklash,
  countDisjointCastingPairs,
  effectiveCastingRating,
  favoredAbilityBonus,
  resolveCastingCheck,
  spellWritingIngredientCost,
} from "../src/casting.ts";
import { POWER_CONTENT_REGISTRY } from "../src/power-content.generated.ts";

function randomFaces(...faces: number[]) {
  let index = 0;
  return { d10: () => {
    const value = faces[index++];
    if (value === undefined) throw new Error("Test random source exhausted.");
    return value;
  } };
}

test("the exact ten Winds and eight Faces expose current favored and scar/stain Abilities", () => {
  assert.equal(WIND_REGISTRY.length, 10);
  assert.equal(FACE_REGISTRY.length, 8);
  assert.deepEqual(WIND_REGISTRY.map((entry) => entry.id), [
    "blue.crosswind", "brown.howler", "yellow.cairn", "green.briar", "gray.murk",
    "purple.toll", "red.brand", "white.lye", "foul.miasma", "first.aether",
  ]);
  assert.deepEqual(FACE_REGISTRY.map((entry) => entry.id), ["bygorr", "corvis", "dominus", "furnos", "minera", "nox", "thonjun", "ynir"]);
  assert.deepEqual(FACE_REGISTRY.map((entry) => entry.vestments?.length), Array(8).fill(3));
});

test("exploding d10 chains contribute every face and Magick counts eights", () => {
  const result = resolveCastingCheck({ channel: "magick", selectedPool: 2, effectiveMaximum: 2, random: randomFaces(10, 10, 8, 4) });
  assert.deepEqual(result.rootDice.map((chain) => chain.faces), [[10, 10, 8], [4]]);
  assert.equal(result.diceTotal, 32);
  assert.equal(result.eightsCount, 1);
  assert.equal(result.pairCount, 1);
  assert.equal(result.backlashStepsAdded, 2);
});

test("Faith never counts eights as Wrath", () => {
  const result = resolveCastingCheck({ channel: "faith", selectedPool: 3, effectiveMaximum: 3, random: randomFaces(8, 8, 8) });
  assert.equal(result.pairCount, 1);
  assert.equal(result.eightsCount, 0);
  assert.equal(result.backlashStepsAdded, 1);
});

test("pairs are disjoint per face across root and explosion faces", () => {
  const chains = [
    { rootDieId: "a", faces: [3, 3, 3, 3], total: 12 },
    { rootDieId: "b", faces: [3, 8, 8], total: 19 },
    { rootDieId: "c", faces: [8], total: 8 },
  ] as const;
  assert.deepEqual(castingFaceHistogram(chains), { "1": 0, "2": 0, "3": 5, "4": 0, "5": 0, "6": 0, "7": 0, "8": 3, "9": 0, "10": 0 });
  assert.equal(countDisjointCastingPairs(chains), 3);
});

test("all root dice being initial one terminates and adds three backlash steps", () => {
  const result = resolveCastingCheck({ channel: "faith", selectedPool: 3, effectiveMaximum: 3, random: randomFaces(1, 1, 1) });
  assert.equal(result.allOnes, true);
  assert.equal(result.pairCount, 1);
  assert.equal(result.backlashStepsAdded, 4);
});

test("an extra Lodestone root die participates beyond the selected maximum", () => {
  const result = resolveCastingCheck({ channel: "magick", selectedPool: 2, effectiveMaximum: 2, extraRootDice: 1, random: randomFaces(2, 2, 8) });
  assert.equal(result.rootDice.length, 3);
  assert.equal(result.pairCount, 1);
  assert.equal(result.eightsCount, 1);
});

test("Casting totals accept explicit providers but not generic Check Hits", () => {
  const result = resolveCastingCheck({ channel: "faith", selectedPool: 1, effectiveMaximum: 1, contributions: [2, 3], random: randomFaces(4) });
  assert.equal(result.diceTotal, 4);
  assert.equal(result.contributionTotal, 5);
  assert.equal(result.total, 9);
});

test("Magick penalties and Faith Vestment caps are applied in authoritative order", () => {
  const magick = effectiveCastingRating({ channel: "magick", baseRating: 6, movementConditionRating: 2, mundaneArmorValue: 3, adjustments: [{ adjustmentId: "talent", sourceKind: "talent", label: "Talent", delta: 1 }] });
  assert.equal(magick.beforeCap, 2);
  assert.equal(magick.effectiveMaximum, 2);
  const none = effectiveCastingRating({ channel: "faith", baseRating: 8, vestmentCount: 0 });
  const one = effectiveCastingRating({ channel: "faith", baseRating: 8, vestmentCount: 1 });
  const two = effectiveCastingRating({ channel: "faith", baseRating: 8, vestmentCount: 2 });
  const three = effectiveCastingRating({ channel: "faith", baseRating: 8, vestmentCount: 3 });
  assert.deepEqual([none.effectiveMaximum, one.effectiveMaximum, two.effectiveMaximum, three.effectiveMaximum], [0, 2, 4, 8]);
  assert.match(none.blockers[0]!, /Vestment/);
});

test("zero pools and pools over the effective maximum fail before randomness", () => {
  assert.throws(() => resolveCastingCheck({ channel: "magick", selectedPool: 0, effectiveMaximum: 0, random: randomFaces(5) }), /invalid/);
  assert.throws(() => resolveCastingCheck({ channel: "magick", selectedPool: 3, effectiveMaximum: 2, random: randomFaces(5, 5, 5) }), /exceeds/);
});

test("backlash severity and Cataclysmic overflow clamp exactly", () => {
  assert.deepEqual(classifyBacklash(0), { steps: 0, severity: "none", overflow: 0 });
  assert.equal(classifyBacklash(1).severity, "petty");
  assert.equal(classifyBacklash(2).severity, "great");
  assert.equal(classifyBacklash(3).severity, "cataclysmic");
  assert.deepEqual(classifyBacklash(5, 4), { steps: 5, severity: "cataclysmic", overflow: 2, rawD10: 4, modifier: 10, unclamped: 14, finalEntry: 10 });
});

test("alternate payment, Channel, and the Faith rejection are exact", () => {
  assert.deepEqual(backlashAlternativeCost("magick", 3), { kind: "corruption", amount: 6 });
  assert.deepEqual(backlashAlternativeCost("faith", 3), { kind: "stress", amount: 6 });
  assert.equal(channelMagick(2), 1);
  assert.equal(channelMagick(0), 0);
  assert.throws(() => channelFaith(), /cannot Channel/);
});

test("spontaneous bands clamp at 0 and 50 in five-point rows", () => {
  assert.deepEqual(SPONTANEOUS_BANDS, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
  assert.deepEqual([-4, 0, 4, 5, 49, 50, 99].map(attainedSpontaneousBand), [0, 0, 0, 5, 45, 50, 50]);
});

test("current Effect Ranks, costs, authoring CH, and FAB are closed", () => {
  assert.deepEqual(EFFECT_RANKS, [1, 3, 5, 8]);
  assert.deepEqual(EFFECT_RANKS.map(spellWritingIngredientCost), [100, 300, 500, 800]);
  assert.deepEqual(EFFECT_RANKS.map((rank) => authoredPowerCastingHits(rank)), [10, 15, 20, 25]);
  assert.equal(authoredPowerCastingHits(8, [5, 25]), 55);
  assert.equal(favoredAbilityBonus(99), 9);
  assert.throws(() => authoredPowerCastingHits(2 as never), /Effect Rank/);
});

test("every Foul Spell carries exactly one one-point Corruption cost", () => {
  const foul = POWER_CONTENT_REGISTRY.filter((entry) => entry.kind === "spell" && entry.windId === "foul.miasma");
  assert.ok(foul.length > 0);
  for (const power of foul) assert.deepEqual(power.costs.filter((entry) => entry.kind === "corruption" && entry.timing === "onSuccess").map((entry) => entry.amount), [1], power.canonicalId ?? power.name);
});
