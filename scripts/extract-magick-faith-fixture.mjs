import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const sourcePath = process.argv[2];
const outputPath = process.argv[3] ?? "packages/rules/test/fixtures/magick-faith-living-document.fixture.json";
if (!sourcePath) throw new Error("Usage: node scripts/extract-magick-faith-fixture.mjs <brief.md> [output.json]");

const source = await readFile(sourcePath, "utf8");
const normalized = source.replace(/\r\n/g, "\n");

const spells = parsePowerSection(slice("## Appendix A", "## Appendix B"), "spell");
const miracles = parsePowerSection(slice("## Appendix B", "## Appendix C"), "miracle");
const backlash = parseBacklash(slice("## Appendix C", "## Appendix D"));
const spontaneous = parseNamedRows(slice("## Appendix D", "## Appendix E"), /^\| \+(\d+) \| (.+) \|$/);
const transformations = parseNamedRows(slice("## Appendix E", "## Appendix F"), /^\| (\d{2}) \| ([^|]+) \| (.+) \|$/);
const effectRankText = slice("## Appendix F", undefined).trim();

const fixture = {
  source: {
    fileName: path.basename(sourcePath),
    sha256: hash(normalized),
    policy: "Independent transcription from the current living-document implementation brief; runtime registries are audited separately.",
  },
  expectedCounts: {
    winds: 10, faces: 8, spells: 57, miracles: 48,
    miscastEntries: 30, wrathEntries: 30, spellSurges: 10, miracleTrials: 10,
    windSpontaneousRows: 110, faceSpontaneousRows: 88,
    windScars: 100, godStains: 80,
  },
  spells,
  miracles,
  backlash,
  spontaneous,
  transformations,
  effectRankReferenceSha256: hash(effectRankText),
};

validateFixture(fixture);
await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(fixture, null, 2)}\n`, "utf8");
process.stdout.write(`${outputPath}\n${hash(JSON.stringify(fixture))}\n`);

function slice(startHeading, endHeading) {
  const start = normalized.indexOf(startHeading);
  if (start < 0) throw new Error(`Missing ${startHeading}`);
  const end = endHeading ? normalized.indexOf(endHeading, start + startHeading.length) : normalized.length;
  if (end < 0) throw new Error(`Missing ${endHeading}`);
  return normalized.slice(start, end);
}

function parsePowerSection(section, kind) {
  const entries = [];
  let group = "";
  for (const line of section.split("\n")) {
    const heading = /^### (.+)$/.exec(line);
    if (heading) { group = heading[1].trim(); continue; }
    const match = /^\| ([a-z0-9.]+) \| ([^|]+) \| (\d+) \| (.+) \|$/.exec(line);
    if (!match) continue;
    const [, canonicalId, name, castingHits, sourceText] = match;
    const correctedSourceText = sourceText.trim().replace(/\bAlfame\b/g, "Aflame");
    entries.push({ kind, canonicalId, group, name: name.trim(), castingHits: Number(castingHits), sourceText: correctedSourceText, sourceHash: hash(correctedSourceText) });
  }
  return entries;
}

function parseBacklash(section) {
  const tables = {};
  let name = "";
  for (const line of section.split("\n")) {
    const heading = /^### (.+)$/.exec(line);
    if (heading) { name = heading[1].trim(); tables[name] ??= []; continue; }
    const match = /^\| (\d{1,2}) \| (.+) \|$/.exec(line);
    if (!match || !name) continue;
    tables[name].push({ roll: Number(match[1]), result: match[2].trim(), sourceHash: hash(match[2].trim()) });
  }
  return tables;
}

function parseNamedRows(section, pattern) {
  const tables = {};
  let name = "";
  for (const line of section.split("\n")) {
    const heading = /^### (.+)$/.exec(line);
    if (heading) { name = heading[1].trim(); tables[name] ??= []; continue; }
    const match = pattern.exec(line);
    if (!match || !name) continue;
    const values = match.slice(1).map((entry) => entry.trim());
    tables[name].push(values.length === 2
      ? { value: Number(values[0]), text: values[1], sourceHash: hash(values[1]) }
      : { value: Number(values[0]), name: values[1], text: values[2], sourceHash: hash(`${values[1]}|${values[2]}`) });
  }
  return tables;
}

function validateFixture(value) {
  const count = (tables) => Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
  const expected = value.expectedCounts;
  const actual = {
    spells: value.spells.length,
    miracles: value.miracles.length,
    miscastEntries: ["Petty Miscast", "Great Miscast", "Cataclysmic Miscast"].reduce((sum, key) => sum + (value.backlash[key]?.length ?? 0), 0),
    wrathEntries: ["Petty Divine Wrath", "Great Divine Wrath", "Cataclysmic Divine Wrath"].reduce((sum, key) => sum + (value.backlash[key]?.length ?? 0), 0),
    spellSurges: value.backlash["Spell Surges"]?.length ?? 0,
    miracleTrials: value.backlash["Miracle Trials"]?.length ?? 0,
    windSpontaneousRows: Object.entries(value.spontaneous).filter(([name]) => !["Bygorr", "Corvis", "Dominus", "Furnos", "Minera", "Nox", "Thonjun", "Ynir"].includes(name)).reduce((sum, [, rows]) => sum + rows.length, 0),
    faceSpontaneousRows: Object.entries(value.spontaneous).filter(([name]) => ["Bygorr", "Corvis", "Dominus", "Furnos", "Minera", "Nox", "Thonjun", "Ynir"].includes(name)).reduce((sum, [, rows]) => sum + rows.length, 0),
    windScars: Object.entries(value.transformations).filter(([name]) => name.endsWith("Wind-Scars")).reduce((sum, [, rows]) => sum + rows.length, 0),
    godStains: Object.entries(value.transformations).filter(([name]) => name.endsWith("God-Stains")).reduce((sum, [, rows]) => sum + rows.length, 0),
  };
  for (const [key, expectedValue] of Object.entries(expected)) {
    if (!(key in actual)) continue;
    if (actual[key] !== expectedValue) throw new Error(`${key}: expected ${expectedValue}; extracted ${actual[key]}`);
  }
  if (new Set([...value.spells, ...value.miracles].map((entry) => entry.canonicalId)).size !== value.spells.length + value.miracles.length) throw new Error("Power canonical IDs are not unique.");
  if (count(value.spontaneous) !== expected.windSpontaneousRows + expected.faceSpontaneousRows) throw new Error("Spontaneous rows are incomplete.");
}

function hash(value) { return createHash("sha256").update(value, "utf8").digest("hex").toUpperCase(); }
