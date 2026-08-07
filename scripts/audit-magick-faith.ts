import { readFile } from "node:fs/promises";
import { POWER_CONTENT_REGISTRY, POWER_REFERENCE_CONTENT } from "../packages/rules/src/power-content.generated.ts";

interface FixturePower { kind: "spell" | "miracle"; canonicalId: string; name: string; castingHits: number; sourceText: string; sourceHash: string; }
interface Fixture {
  expectedCounts: Record<string, number>;
  spells: FixturePower[];
  miracles: FixturePower[];
  backlash: Record<string, unknown[]>;
  spontaneous: Record<string, unknown[]>;
  transformations: Record<string, unknown[]>;
}

const fixture = JSON.parse(await readFile(new URL("../packages/rules/test/fixtures/magick-faith-living-document.fixture.json", import.meta.url), "utf8")) as Fixture;
const fixturePowers = [...fixture.spells, ...fixture.miracles];
const mismatches: string[] = [];

const implementationById = new Map(POWER_CONTENT_REGISTRY.map((entry) => [entry.canonicalId, entry]));
for (const expected of fixturePowers) {
  const actual = implementationById.get(expected.canonicalId);
  if (!actual) { mismatches.push(`${expected.canonicalId}: missing implementation`); continue; }
  for (const field of ["kind", "name", "castingHits", "sourceText", "sourceHash"] as const) {
    if (actual[field] !== expected[field]) mismatches.push(`${expected.canonicalId}.${field}: fixture=${JSON.stringify(expected[field])}; implementation=${JSON.stringify(actual[field])}`);
  }
}
for (const entry of POWER_CONTENT_REGISTRY) if (!fixturePowers.some((candidate) => candidate.canonicalId === entry.canonicalId)) mismatches.push(`${entry.canonicalId}: implementation is not in fixture`);

const count = (tables: Record<string, readonly unknown[]>, names?: readonly string[]) => Object.entries(tables).filter(([name]) => !names || names.includes(name)).reduce((sum, [, rows]) => sum + rows.length, 0);
const miscastNames = ["Petty Miscast", "Great Miscast", "Cataclysmic Miscast"];
const wrathNames = ["Petty Divine Wrath", "Great Divine Wrath", "Cataclysmic Divine Wrath"];
const faceNames = ["Bygorr", "Corvis", "Dominus", "Furnos", "Minera", "Nox", "Thonjun", "Ynir"];
const actualCounts = {
  spells: POWER_CONTENT_REGISTRY.filter((entry) => entry.kind === "spell").length,
  miracles: POWER_CONTENT_REGISTRY.filter((entry) => entry.kind === "miracle").length,
  miscastEntries: count(POWER_REFERENCE_CONTENT.backlash, miscastNames),
  wrathEntries: count(POWER_REFERENCE_CONTENT.backlash, wrathNames),
  spellSurges: POWER_REFERENCE_CONTENT.backlash["Spell Surges"]?.length ?? 0,
  miracleTrials: POWER_REFERENCE_CONTENT.backlash["Miracle Trials"]?.length ?? 0,
  windSpontaneousRows: Object.entries(POWER_REFERENCE_CONTENT.spontaneous).filter(([name]) => !faceNames.includes(name)).reduce((sum, [, rows]) => sum + rows.length, 0),
  faceSpontaneousRows: count(POWER_REFERENCE_CONTENT.spontaneous, faceNames),
  windScars: Object.entries(POWER_REFERENCE_CONTENT.transformations).filter(([name]) => name.endsWith("Wind-Scars")).reduce((sum, [, rows]) => sum + rows.length, 0),
  godStains: Object.entries(POWER_REFERENCE_CONTENT.transformations).filter(([name]) => name.endsWith("God-Stains")).reduce((sum, [, rows]) => sum + rows.length, 0),
};
for (const [key, expected] of Object.entries(fixture.expectedCounts)) {
  if (!(key in actualCounts)) continue;
  const actual = actualCounts[key as keyof typeof actualCounts];
  if (actual !== expected) mismatches.push(`count.${key}: fixture=${expected}; implementation=${actual}`);
}

const staleVocabulary = ["Faith Channeling", "Gold Wind", "GodId", "presenceIds", "Tier × 5 CH", "AB-derived Area"];
const sourceCorpus = POWER_CONTENT_REGISTRY.map((entry) => entry.sourceText).join("\n");
for (const stale of staleVocabulary) if (sourceCorpus.includes(stale)) mismatches.push(`stale-vocabulary: ${stale}`);

const configured = POWER_CONTENT_REGISTRY.filter((entry) => entry.configurationStatus === "configured").length;
const unsupported = POWER_CONTENT_REGISTRY.length - configured;
process.stdout.write("# Independent Magick & Faith Registry Mismatch Report\n");
process.stdout.write(`Fixture powers: ${fixturePowers.length}; implementation powers: ${POWER_CONTENT_REGISTRY.length}; mismatches: ${mismatches.length}.\n`);
process.stdout.write(`Configured listed powers: ${configured}; explicit fail-closed powers: ${unsupported}.\n`);
process.stdout.write(`${JSON.stringify(actualCounts)}\n`);
if (mismatches.length) {
  process.stdout.write(`${mismatches.join("\n")}\n`);
  process.exitCode = 1;
}
