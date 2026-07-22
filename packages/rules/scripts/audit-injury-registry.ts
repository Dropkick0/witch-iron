import { CANONICAL_INJURY_REGISTRY } from "../src/injury-registry.ts";
import { INJURY_RULEBOOK_FIXTURE, type ExpandedFixtureEntry } from "../test/fixtures/injury-rulebook.fixture.ts";

interface Difference { field: string; book: unknown; implemented: unknown; correction: string; }
interface Mismatch { targetId: string; damageRank: number; differences: Difference[]; }

const clean = <T>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
const sorted = <T>(values: readonly T[]): T[] => [...values].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

function implementationView(entry: (typeof CANONICAL_INJURY_REGISTRY)[number]) {
  const conditions: unknown[] = []; const statuses: string[] = []; const instructions: string[] = []; const mortality: string[] = [];
  const anatomy: unknown[] = []; const quantities: unknown[] = [];
  for (const effect of entry.effects) {
    if (effect.type === "ratedCondition") conditions.push(effect.location ? [effect.conditionId, effect.rating, effect.location] : [effect.conditionId, effect.rating]);
    else if (effect.type === "status") statuses.push(effect.statusId);
    else if (effect.type === "immediateInstruction") instructions.push(effect.instructionId);
    else if (effect.type === "mortalResult") mortality.push(effect.result);
    else if (effect.type === "anatomy") anatomy.push({
      partId: effect.selector.partId, ...(effect.selector.side && effect.selector.side !== "none" ? { side: effect.selector.side } : {}),
      ...(effect.selector.includeDescendants ? { includeDescendants: true } : {}), ...(effect.integrity ? { integrity: effect.integrity } : {}),
      ...(effect.function ? { function: effect.function } : {}), ...(effect.permanence ? { permanence: effect.permanence } : {}),
    });
    else if (effect.type === "quantityLoss") quantities.push({
      partId: effect.selector.partId, ...(effect.selector.side && effect.selector.side !== "none" ? { side: effect.selector.side } : {}), formula: effect.formula,
    });
  }
  const treatment = entry.treatment.requirement === "none" ? undefined : {
    requirement: entry.treatment.requirement,
    procedure: entry.treatment.procedureId,
    difficulty: entry.treatment.difficulty,
    ...(entry.treatment.failure ? { failedSurgery: entry.treatment.failure.type } : {}),
    ...(entry.treatment.afterCare ? { afterCare: {
      procedure: entry.treatment.afterCare.procedureId, difficulty: entry.treatment.afterCare.difficulty,
      disease: entry.treatment.afterCare.failure.diseaseId,
    } } : {}),
  };
  return { label: entry.name, generalLocation: entry.generalLocation, unitsRange: [...entry.unitsRange], conditions: sorted(conditions), statuses: sorted(statuses), instructions: sorted(instructions), mortality: sorted(mortality), anatomy: sorted(anatomy), quantities: sorted(quantities), treatment };
}

function fixtureView(entry: ExpandedFixtureEntry) {
  return {
    label: entry.label, generalLocation: entry.generalLocation, unitsRange: [...entry.unitsRange], conditions: sorted(entry.conditions ?? []),
    statuses: sorted(entry.statuses ?? []), instructions: sorted(entry.instructions ?? []), mortality: sorted(entry.mortality ?? []),
    anatomy: sorted(entry.anatomy ?? []), quantities: sorted(entry.quantities ?? []), treatment: entry.treatment,
  };
}

const mismatches: Mismatch[] = [];
for (const expected of INJURY_RULEBOOK_FIXTURE) {
  const actual = CANONICAL_INJURY_REGISTRY.find((entry) => entry.targetId === expected.targetId && entry.damageRank === expected.damageRank);
  const differences: Difference[] = [];
  if (expected.sourceStatus === "unresolved") {
    if (!actual || actual.sourceStatus !== "unresolved") differences.push({ field: "sourceStatus", book: "Unresolved: source row omitted", implemented: actual ? implementationView(actual) : "Missing", correction: "Do not infer an arm-table row; preserve this rank as an explicit unresolved rulebook entry and fail closed." });
  } else if (!actual) {
    differences.push({ field: "entry", book: fixtureView(expected), implemented: "Missing", correction: "Add the independently transcribed rulebook entry." });
  } else {
    const book = fixtureView(expected); const implemented = implementationView(actual);
    for (const field of Object.keys(book) as (keyof typeof book)[]) {
      if (!same(clean(book[field]), clean(implemented[field]))) differences.push({ field, book: book[field], implemented: implemented[field], correction: `Replace ${field} with the independently transcribed book value.` });
    }
  }
  if (differences.length) mismatches.push({ targetId: expected.targetId, damageRank: expected.damageRank, differences });
}

console.log("# Independent Injury Registry Mismatch Report\n");
console.log(`Fixture entries: ${INJURY_RULEBOOK_FIXTURE.length}; implemented entries: ${CANONICAL_INJURY_REGISTRY.length}; mismatched entries: ${mismatches.length}.\n`);
for (const mismatch of mismatches) {
  console.log(`## ${mismatch.targetId} — rank ${mismatch.damageRank}`);
  for (const difference of mismatch.differences) {
    console.log(`- **${difference.field}**`);
    console.log(`  - Book: \`${JSON.stringify(difference.book)}\``);
    console.log(`  - Implemented: \`${JSON.stringify(difference.implemented)}\``);
    console.log(`  - Required correction: ${difference.correction}`);
  }
  console.log();
}

export { mismatches };
