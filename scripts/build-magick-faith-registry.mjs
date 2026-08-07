import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const sourcePath = process.argv[2];
const outputPath = process.argv[3] ?? "packages/rules/src/power-content.generated.ts";
if (!sourcePath) throw new Error("Usage: node scripts/build-magick-faith-registry.mjs <brief.md> [output.ts]");
const source = (await readFile(sourcePath, "utf8")).replace(/\r\n/g, "\n");

const windByHeading = new Map([
  ["Crosswind, Blue Wind", "blue.crosswind"], ["Howler, Brown Wind", "brown.howler"], ["Cairn, Yellow Wind", "yellow.cairn"],
  ["Briar, Green Wind", "green.briar"], ["Murk, Gray Wind", "gray.murk"], ["Toll, Purple Wind", "purple.toll"],
  ["Brand, Red Wind", "red.brand"], ["Lye, White Wind", "white.lye"], ["Miasma, Foul Winds", "foul.miasma"], ["Aether, First Winds", "first.aether"],
]);
const faceByHeading = new Map([
  ["Bygorr, God’s Hunter", "bygorr"], ["Corvis, God’s Thief", "corvis"], ["Dominus, God’s King", "dominus"], ["Furnos, God’s Wolf", "furnos"],
  ["Minera, God’s Tonic", "minera"], ["Nox, God’s Tomb", "nox"], ["Thonjun, God’s Whale", "thonjun"], ["Ynir, God’s Harvest", "ynir"],
]);
const records = [
  ...parseSection("## Appendix A", "## Appendix B", "spell", windByHeading),
  ...parseSection("## Appendix B", "## Appendix C", "miracle", faceByHeading),
];
if (records.length !== 105) throw new Error(`Expected 105 listed powers; generated ${records.length}.`);
const referenceContent = {
  backlash: parseReferenceSection("## Appendix C", "## Appendix D", /^\| (\d{1,2}) \| (.+) \|$/),
  spontaneous: parseReferenceSection("## Appendix D", "## Appendix E", /^\| \+(\d+) \| (.+) \|$/),
  transformations: parseReferenceSection("## Appendix E", "## Appendix F", /^\| (\d{2}) \| ([^|]+) \| (.+) \|$/),
};

const generated = `/* Generated source registry from the independently supplied 1.9.0 living-document brief.\n` +
  ` * Runtime never parses effect prose. Regenerate only through scripts/build-magick-faith-registry.mjs. */\n` +
  `import type { PowerItemDataV1 } from "@witch-iron/contracts";\n\n` +
  `export const POWER_CONTENT_REGISTRY: readonly PowerItemDataV1[] = deepFreeze(${JSON.stringify(records, null, 2)} as const);\n\n` +
  `export const POWER_REFERENCE_CONTENT = deepFreeze(${JSON.stringify(referenceContent, null, 2)} as const);\n\n` +
  `export function getPowerContent(canonicalId: string): PowerItemDataV1 | undefined {\n` +
  `  return POWER_CONTENT_REGISTRY.find((entry) => entry.canonicalId === canonicalId);\n` +
  `}\n\n` +
  `function deepFreeze<T>(value: T): T {\n` +
  `  if (value && typeof value === "object" && !Object.isFrozen(value)) {\n` +
  `    Object.freeze(value);\n` +
  `    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);\n` +
  `  }\n` +
  `  return value;\n` +
  `}\n`;
await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, generated, "utf8");
process.stdout.write(`${outputPath}\n${hash(generated)}\n`);

function parseSection(startHeading, endHeading, kind, affiliationMap) {
  const start = source.indexOf(startHeading);
  const end = source.indexOf(endHeading, start + startHeading.length);
  if (start < 0 || end < 0) throw new Error(`Missing ${startHeading} or ${endHeading}.`);
  const rows = [];
  let heading = "";
  for (const line of source.slice(start, end).split("\n")) {
    const title = /^### (.+)$/.exec(line);
    if (title) { heading = title[1].trim(); continue; }
    const match = /^\| ([a-z0-9.]+) \| ([^|]+) \| (\d+) \| (.+) \|$/.exec(line);
    if (!match) continue;
    const [, canonicalId, rawName, rawCh, rawText] = match;
    const name = rawName.trim();
    const sourceText = rawText.trim().replace(/\bAlfame\b/g, "Aflame");
    const affiliationId = affiliationMap.get(heading);
    if (!affiliationId) throw new Error(`Unknown ${kind} heading ${heading}.`);
    const typed = classify(canonicalId, sourceText);
    rows.push({
      schemaVersion: 1,
      registryVersion: "1.9.0",
      kind,
      canonicalId,
      configurationStatus: typed.unsupported ? "unsupported" : "configured",
      mechanicsSource: "canonicalRegistry",
      name,
      castingHits: Number(rawCh),
      ...(kind === "spell" ? { windId: affiliationId } : { faceId: affiliationId }),
      target: typed.target,
      range: typed.range,
      duration: typed.duration,
      effects: typed.effects,
      costs: affiliationId === "foul.miasma" ? [{ costId: `${canonicalId}.foul-corruption`, timing: "onSuccess", kind: "corruption", amount: 1 }] : [],
      surgeOrTrialIds: [],
      sourceText,
      sourceCitation: `${startHeading} / ${heading}`,
      sourceHash: hash(sourceText),
    });
  }
  return rows;
}

function parseReferenceSection(startHeading, endHeading, rowPattern) {
  const start = source.indexOf(startHeading);
  const end = source.indexOf(endHeading, start + startHeading.length);
  if (start < 0 || end < 0) throw new Error(`Missing ${startHeading} or ${endHeading}.`);
  const tables = {};
  let heading = "";
  for (const line of source.slice(start, end).split("\n")) {
    const title = /^### (.+)$/.exec(line);
    if (title) { heading = title[1].trim(); tables[heading] ??= []; continue; }
    const match = rowPattern.exec(line);
    if (!match || !heading) continue;
    const parts = match.slice(1).map((entry) => entry.trim());
    tables[heading].push(parts.length === 2
      ? { value: Number(parts[0]), text: parts[1], sourceHash: hash(parts[1]) }
      : { value: Number(parts[0]), name: parts[1], text: parts[2], sourceHash: hash(`${parts[1]}|${parts[2]}`) });
  }
  return tables;
}

function classify(id, text) {
  const effects = [];
  let index = 0;
  const add = (effect) => effects.push({ nodeId: `${id}.effect.${++index}`, timing: "onEffect", targetRef: "branch", automation: "automatic", visibility: "public", sourceTextRef: id, ...effect });
  const damage = /(\d+)d6E\s+(?:dmg|damage)/i.exec(text);
  if (damage) add({ kind: "directDamage", damage: { kind: "dice", count: Number(damage[1]), faces: 6, exploding: true }, protectionPolicy: "declared", locationPolicy: "declared" });
  const quarrel = /Quarrel (?:using|against)\s+(\d+)\s+Hits/i.exec(text) ?? /Quarrel vs\s+(\d+)\s+Hits/i.exec(text);
  if (quarrel) add({ kind: "quarrelRequest", statId: "contextual", fixedHits: Number(quarrel[1]) });
  if (/Fall Prone|fall Prone|knocks? all standing targets Prone/i.test(text)) add({ kind: "forcedOutcome", outcome: "fallProne" });
  for (const match of text.matchAll(/(?:inflict(?:s|ing)?|suffer(?:s|ing)?|gain(?:s|ing)?)\s+(?:one|Two|three|four|five|six|a random\s+)?(\d+)?\s*(Aflame|Bleed|Blind|Deaf|Entangle|Fatigue|Helpless|Pain|Poison|Stress|Stun|Trauma)(?:\s+Conditions?)?/gi)) {
    const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const prefix = match[0].toLowerCase();
    const rating = match[1] ? Number(match[1]) : Object.entries(words).find(([word]) => prefix.includes(word))?.[1] ?? 1;
    add({ kind: "ratedCondition", conditionId: match[2].toLowerCase(), rating: { kind: "fixed", value: rating }, locationPolicy: "none" });
  }
  const unsupportedReason = unsupportedReasonFor(text);
  if (unsupportedReason) effects.push({ nodeId: `${id}.effect.${++index}`, timing: "onEffect", targetRef: "gmChoice", automation: "unsupported", visibility: "ownersAndGm", sourceTextRef: id, kind: "unsupported", reasonCode: unsupportedReason });
  if (effects.length === 0) effects.push({ nodeId: `${id}.effect.${++index}`, timing: "onEffect", targetRef: "gmChoice", automation: "gmInput", visibility: "ownersAndGm", sourceTextRef: id, kind: "gmChoice", choiceId: `${id}.canonical-ruling`, options: ["Apply canonical narrative outcome", "Record external content"] });
  return { target: targetPolicy(text), range: rangePolicy(text), duration: durationPolicy(text), effects, unsupported: Boolean(unsupportedReason) };
}

function targetPolicy(text) {
  const area = /(\d+)\s*ft\s*(?:area\(r\)|\(r\)\s*area|area\s*\(r\)|radius)/i.exec(text);
  if (area) return { kind: "area", radiusFeet: Number(area[1]), includesCasterToken: /you\s*(?:&|and)\s*everyone|yourself included|area\(r\) around you/i.test(text) };
  const many = /(?:Two|Four) targets/i.exec(text);
  if (many) return { kind: "multipleTokens", maximum: /^Two/i.test(many[0]) ? 2 : 4 };
  if (/\byou\b|yourself/i.test(text) && !/target/i.test(text)) return { kind: "self" };
  if (/Mob/i.test(text)) return { kind: "mob" };
  if (/target|creature|someone|ally|enemy/i.test(text)) return { kind: "singleToken" };
  return { kind: "narrative" };
}

function rangePolicy(text) {
  if (/touch|holding|you’re wearing|your weapon/i.test(text) && !/range/i.test(text)) return { kind: "touch" };
  const exact = /(?:range\s*\()?\b(30|60|90|120)\s*ft/i.exec(text);
  if (exact) return { kind: "feet", feet: Number(exact[1]) };
  if (/½ mile|1\/2 mile/i.test(text)) return { kind: "miles", miles: 0.5 };
  if (/1 mile/i.test(text)) return { kind: "miles", miles: 1 };
  if (/location you’ve been/i.test(text)) return { kind: "knownLocation" };
  return { kind: "narrative" };
}

function durationPolicy(text) {
  const roll = /d6\s*(?:x|×)\s*10\s*(rounds?|min(?:utes?)?|hours?|days?|years?)/i.exec(text);
  if (roll) return { kind: "dice", count: 1, faces: 6, multiplier: 10, unit: normalizeUnit(roll[1]) };
  const simple = /d6\s*(rounds?|min(?:utes?)?|hours?|days?|years?)/i.exec(text);
  if (simple) return { kind: "dice", count: 1, faces: 6, multiplier: 1, unit: normalizeUnit(simple[1]) };
  if (/permanent/i.test(text)) return { kind: "permanent" };
  return { kind: "instant" };
}

function normalizeUnit(value) {
  const lower = value.toLowerCase();
  if (lower.startsWith("min")) return "minutes";
  if (lower.startsWith("round")) return "rounds";
  if (lower.startsWith("hour")) return "hours";
  if (lower.startsWith("day")) return "days";
  return "years";
}

function unsupportedReasonFor(text) {
  const tests = [
    [/\b(?:Demon|Treefolk|Mob|summon|Transform|become a .* HD|Mutation|Genetic Phenotype|Concoction|Rune)\b/i, "external-content-required"],
    [/\b(?:destroyed|destroys anything|break anything|lose all items|taken to the nearest holy location)\b/i, "inventory-policy-requires-configuration"],
    [/\b(?:years old|aged by|revives?|death|die within|permanent|regrow|offspring)\b/i, "advanced-state-authority-required"],
  ];
  return tests.find(([pattern]) => pattern.test(text))?.[1];
}

function hash(value) { return createHash("sha256").update(value, "utf8").digest("hex").toUpperCase(); }
