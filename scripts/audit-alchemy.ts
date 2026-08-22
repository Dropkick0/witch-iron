import {
  ALCHEMY_COMMON_CONCOCTIONS,
  ALCHEMY_EFFECT_STRENGTHS,
  ALCHEMY_ESSENCES,
  ALCHEMY_GENERAL_EFFECTS,
  ALCHEMY_RANKED_EFFECTS,
  ALCHEMIST_TALENTS,
  validateAlchemyRegistry,
} from "../packages/rules/src/index.ts";
import { ALCHEMY_LIVING_DOCUMENT_FIXTURE as fixture } from "../packages/rules/test/fixtures/alchemy-living-document.fixture.ts";

const mismatches: string[] = [...validateAlchemyRegistry()];
function compare(label: string, actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) mismatches.push(label);
}

compare("essences", ALCHEMY_ESSENCES.map(({ id, name }) => [id, name]), fixture.essences);
compare("rankedEffects", ALCHEMY_RANKED_EFFECTS.map((entry) => [entry.id, entry.essenceId, entry.rank, entry.name, entry.ingredientId, entry.ingredientName, entry.ingredientPriceSilver, entry.description]), fixture.rankedEffects);
compare("generalEffects", ALCHEMY_GENERAL_EFFECTS.map((entry) => [entry.id, entry.toxicityDelta, entry.ingredientCostSilver, entry.extraDoses, entry.duration, entry.range, entry.area]), fixture.generalEffects);
compare("effectStrengths", ALCHEMY_EFFECT_STRENGTHS.map((entry) => [entry.id, entry.rank, entry.quarrelHits, entry.ratedCondition, entry.directDamageDice, entry.damageOrSoak]), fixture.effectStrengths);
compare("commonConcoctions", ALCHEMY_COMMON_CONCOCTIONS.map((entry) => [entry.id, entry.name, entry.encumbrance, entry.priceSilver, entry.toxicity, entry.description]), fixture.commonConcoctions);
compare("talents", ALCHEMIST_TALENTS.map((entry) => [entry.id, entry.name, entry.support]), fixture.talents);

const implementationCount = ALCHEMY_ESSENCES.length + ALCHEMY_RANKED_EFFECTS.length * 2
  + ALCHEMY_GENERAL_EFFECTS.length + ALCHEMY_EFFECT_STRENGTHS.length
  + ALCHEMY_COMMON_CONCOCTIONS.length + ALCHEMIST_TALENTS.length;
if (implementationCount !== fixture.expectedRecordCount) mismatches.push(`recordCount:${implementationCount}`);

const report = {
  sourceSha256: fixture.sourceSha256,
  fixtureEntries: fixture.expectedRecordCount,
  implementationEntries: implementationCount,
  mismatches,
};
console.log(JSON.stringify(report, null, 2));
if (mismatches.length) process.exitCode = 1;
