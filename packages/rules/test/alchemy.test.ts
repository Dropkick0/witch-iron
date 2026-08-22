import assert from "node:assert/strict";
import test from "node:test";
import {
  ALCHEMY_COMMON_CONCOCTIONS,
  ALCHEMY_CONTENT_REGISTRY,
  ALCHEMY_EFFECT_STRENGTHS,
  ALCHEMY_ESSENCES,
  ALCHEMY_GENERAL_EFFECTS,
  ALCHEMY_RANKED_EFFECTS,
  ALCHEMIST_TALENTS,
  alchemyCrudeToxicity,
  alchemyFinalToxicity,
  alchemyRecipePreview,
  validateAlchemyRegistry,
} from "../src/index.ts";
import { ALCHEMY_LIVING_DOCUMENT_FIXTURE as fixture } from "./fixtures/alchemy-living-document.fixture.ts";

test("Alchemy registry contains exactly 101 independently audited records", () => {
  assert.deepEqual(validateAlchemyRegistry(), []);
  const count = ALCHEMY_ESSENCES.length + ALCHEMY_RANKED_EFFECTS.length * 2
    + ALCHEMY_GENERAL_EFFECTS.length + ALCHEMY_EFFECT_STRENGTHS.length
    + ALCHEMY_COMMON_CONCOCTIONS.length + ALCHEMIST_TALENTS.length;
  assert.equal(count, fixture.expectedRecordCount);
  assert.equal(ALCHEMY_CONTENT_REGISTRY.registryVersion, "2.0.0");
});

test("all Essence examples and ingredients match the independent fixture", () => {
  assert.deepEqual(ALCHEMY_ESSENCES.map(({ id, name }) => [id, name]), fixture.essences);
  assert.deepEqual(ALCHEMY_RANKED_EFFECTS.map((entry) => [entry.id, entry.essenceId, entry.rank, entry.name, entry.ingredientId, entry.ingredientName, entry.ingredientPriceSilver, entry.description]), fixture.rankedEffects);
});

test("the Essence and Rank matrix accepts additional examples without changing its cells", () => {
  const extra = {
    ...ALCHEMY_RANKED_EFFECTS[0]!,
    id: "alchemy.example.bygorr.second-rank-one-example",
    name: "Second Rank One Example",
    ingredientId: "alchemy.ingredient.bygorr.second-rank-one-ingredient",
    ingredientName: "Second Rank One Ingredient",
  };
  assert.deepEqual(validateAlchemyRegistry({ ...ALCHEMY_CONTENT_REGISTRY, rankedEffects: [...ALCHEMY_RANKED_EFFECTS, extra] }), []);
});

test("all General Effects and Effect Strength bounds match the independent fixture", () => {
  assert.deepEqual(ALCHEMY_GENERAL_EFFECTS.map((entry) => [entry.id, entry.toxicityDelta, entry.ingredientCostSilver, entry.extraDoses, entry.duration, entry.range, entry.area]), fixture.generalEffects);
  assert.deepEqual(ALCHEMY_EFFECT_STRENGTHS.map((entry) => [entry.id, entry.rank, entry.quarrelHits, entry.ratedCondition, entry.directDamageDice, entry.damageOrSoak]), fixture.effectStrengths);
});

test("all existing Common Concoctions match the independent fixture", () => {
  assert.deepEqual(ALCHEMY_COMMON_CONCOCTIONS.map((entry) => [entry.id, entry.name, entry.encumbrance, entry.priceSilver, entry.toxicity, entry.description]), fixture.commonConcoctions);
});

test("all Alchemist talents and support boundaries match the independent fixture", () => {
  assert.deepEqual(ALCHEMIST_TALENTS.map((entry) => [entry.id, entry.name, entry.support]), fixture.talents);
  assert.ok(ALCHEMIST_TALENTS.filter((entry) => entry.support === "registeredInert").every((entry) => entry.failClosedReason));
});

test("recipe math keeps independent General Effect dimensions cumulative", () => {
  assert.equal(alchemyCrudeToxicity(3, { extraDosesToxicity: 2, durationToxicity: 4, rangeToxicity: 6, areaToxicity: 8 }), 23);
  assert.equal(alchemyFinalToxicity(23, 4, 6, 2), 11);
  assert.equal(alchemyFinalToxicity(3, 4, 6, 2), 0);
  assert.equal(alchemyFinalToxicity(8, -6, -2, 0), 8, "failed or negative-Hit refinement never increases or reduces Toxicity");
  assert.equal(alchemyFinalToxicity(1, 99, 99, 99), 0, "final Toxicity cannot fall below zero");
  const preview = alchemyRecipePreview({ actorTier: 5, effectRank: 5, rankedEffectId: "alchemy.example.ynir.root-bomb", deliveryId: "throwPoint", generalEffects: { extraDosesToxicity: 4, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 6 } });
  assert.equal(preview.valid, true);
  assert.equal(preview.crudeToxicity, 15);
  assert.equal(preview.doseCount, 3);
  assert.equal(preview.workWeeks, 5);
  assert.equal(preview.ingredientCostSilver, 250);
});

test("recipe preview fails closed on illegal rank and delivery", () => {
  const preview = alchemyRecipePreview({ actorTier: 1, effectRank: 5, rankedEffectId: "alchemy.example.ynir.root-bomb", deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } });
  assert.equal(preview.valid, false);
  assert.ok(preview.reasons.some((entry) => entry.includes("Tier")));
  assert.ok(preview.reasons.some((entry) => entry.includes("delivery")));
});
