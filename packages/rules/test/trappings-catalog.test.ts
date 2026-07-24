import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { CANONICAL_TRAPPINGS_CATALOG, ARMOR_QUALITY_DEFINITIONS, WEAPON_QUALITY_DEFINITIONS } from "../src/trappings-catalog.ts";
import { TRAPPINGS_IMAGE_FIXTURE } from "./fixtures/trappings-image-fixture.ts";

function projection(entry: (typeof CANONICAL_TRAPPINGS_CATALOG)[number]) {
  return {
    id: entry.id, type: entry.type, subgroup: entry.subgroup, name: entry.name,
    encumbrance: entry.encumbrance, priceSilver: entry.priceSilver,
    purchaseUnit: entry.purchaseUnit, purchaseQuantity: entry.purchaseQuantity,
    availability: entry.availability, availabilityText: entry.availabilityText ?? null,
    description: entry.description, listedDamage: entry.listedDamage ?? null,
    listedArmorValue: entry.listedArmorValue ?? null, coveredLocations: entry.coveredLocations ?? [],
    range: entry.range ?? null, ammunitionType: entry.ammunitionType ?? null,
    toxicity: entry.toxicity ?? null, qualities: entry.qualities,
    faction: entry.faction ?? null, service: entry.service ?? null,
  };
}
function hash(value: unknown): string { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }

test("all 152 Trappings and 14 services match the independent seven-image transcription", () => {
  const implemented = CANONICAL_TRAPPINGS_CATALOG.map(projection);
  const counts = Object.fromEntries(Object.keys(TRAPPINGS_IMAGE_FIXTURE.counts).map((type) => [type, implemented.filter((entry) => entry.type === type).length]));
  const mismatches = [
    ...(implemented.length === TRAPPINGS_IMAGE_FIXTURE.total ? [] : [`row-count expected ${TRAPPINGS_IMAGE_FIXTURE.total}, received ${implemented.length}`]),
    ...Object.entries(TRAPPINGS_IMAGE_FIXTURE.counts).filter(([type, count]) => counts[type] !== count).map(([type, count]) => `${type} expected ${count}, received ${counts[type]}`),
    ...Object.entries(TRAPPINGS_IMAGE_FIXTURE.typeSha256).filter(([type, expected]) => hash(implemented.filter((entry) => entry.type === type)) !== expected).map(([type]) => `${type} exact-field projection mismatch`),
    ...(hash(implemented) === TRAPPINGS_IMAGE_FIXTURE.projectionSha256 ? [] : ["complete ordered exact-field projection mismatch"]),
  ];
  console.log(`# Independent Trappings Mismatch Report\nFixture entries: ${TRAPPINGS_IMAGE_FIXTURE.total}; implemented entries: ${implemented.length}; mismatches: ${mismatches.length}.${mismatches.length ? `\n${mismatches.join("\n")}` : ""}`);
  assert.deepEqual(mismatches, []);
});

test("image-authoritative conflict and representative dense rows remain explicit", () => {
  for (const [name, expected] of Object.entries(TRAPPINGS_IMAGE_FIXTURE.imageSpotChecks)) {
    const entry = CANONICAL_TRAPPINGS_CATALOG.find((candidate) => candidate.id === expected.id);
    assert.ok(entry, name);
    if (name === "delver") {
      assert.deepEqual(Object.fromEntries(Object.keys(expected).map((key) => [key, key === "id" ? entry.id : (entry.service as any)?.[key]])), expected);
    } else {
      assert.deepEqual(Object.fromEntries(Object.keys(expected).map((key) => [key, key === "coveredLocations" ? entry.coveredLocations : (entry as any)[key]])), expected);
    }
  }
});

test("catalog identities are stable and quality registries cover every referenced quality", () => {
  assert.equal(new Set(CANONICAL_TRAPPINGS_CATALOG.map((entry) => entry.id)).size, CANONICAL_TRAPPINGS_CATALOG.length);
  const weaponIds = new Set(Object.keys(WEAPON_QUALITY_DEFINITIONS));
  const armorIds = new Set(Object.keys(ARMOR_QUALITY_DEFINITIONS));
  for (const entry of CANONICAL_TRAPPINGS_CATALOG) for (const quality of entry.qualities) {
    assert.ok((entry.type === "armor" ? armorIds : weaponIds).has(quality.id), `${entry.id}: ${quality.id}`);
  }
  assert.ok(CANONICAL_TRAPPINGS_CATALOG.every(Object.isFrozen));
});
