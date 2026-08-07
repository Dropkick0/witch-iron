import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { POWER_CONTENT_REGISTRY, POWER_REFERENCE_CONTENT } from "../src/power-content.generated.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/magick-faith-living-document.fixture.json", import.meta.url), "utf8"));

test("all 57 Spells and 48 Miracles match the independent living-document fixture", () => {
  const expected = [...fixture.spells, ...fixture.miracles];
  assert.equal(expected.length, 105);
  assert.equal(POWER_CONTENT_REGISTRY.length, 105);
  const actualById = new Map(POWER_CONTENT_REGISTRY.map((entry) => [entry.canonicalId, entry]));
  for (const entry of expected) {
    const actual = actualById.get(entry.canonicalId);
    assert.ok(actual, entry.canonicalId);
    assert.deepEqual(
      { kind: actual.kind, canonicalId: actual.canonicalId, name: actual.name, castingHits: actual.castingHits, sourceText: actual.sourceText, sourceHash: actual.sourceHash },
      { kind: entry.kind, canonicalId: entry.canonicalId, name: entry.name, castingHits: entry.castingHits, sourceText: entry.sourceText, sourceHash: entry.sourceHash },
      entry.canonicalId,
    );
  }
});

test("backlash, authoring, spontaneous, Scar, and Stain reference counts are exact", () => {
  const count = (tables: Record<string, readonly unknown[]>, names?: readonly string[]) => Object.entries(tables).filter(([name]) => !names || names.includes(name)).reduce((sum, [, rows]) => sum + rows.length, 0);
  const faces = ["Bygorr", "Corvis", "Dominus", "Furnos", "Minera", "Nox", "Thonjun", "Ynir"];
  assert.equal(count(POWER_REFERENCE_CONTENT.backlash, ["Petty Miscast", "Great Miscast", "Cataclysmic Miscast"]), 30);
  assert.equal(count(POWER_REFERENCE_CONTENT.backlash, ["Petty Divine Wrath", "Great Divine Wrath", "Cataclysmic Divine Wrath"]), 30);
  assert.equal(POWER_REFERENCE_CONTENT.backlash["Spell Surges"].length, 10);
  assert.equal(POWER_REFERENCE_CONTENT.backlash["Miracle Trials"].length, 10);
  assert.equal(Object.entries(POWER_REFERENCE_CONTENT.spontaneous).filter(([name]) => !faces.includes(name)).reduce((sum, [, rows]) => sum + rows.length, 0), 110);
  assert.equal(count(POWER_REFERENCE_CONTENT.spontaneous, faces), 88);
  assert.equal(Object.entries(POWER_REFERENCE_CONTENT.transformations).filter(([name]) => name.endsWith("Wind-Scars")).reduce((sum, [, rows]) => sum + rows.length, 0), 100);
  assert.equal(Object.entries(POWER_REFERENCE_CONTENT.transformations).filter(([name]) => name.endsWith("God-Stains")).reduce((sum, [, rows]) => sum + rows.length, 0), 80);
});

test("unsupported content fails closed with a typed reason and never parses prose at runtime", () => {
  const unsupported = POWER_CONTENT_REGISTRY.filter((entry) => entry.configurationStatus === "unsupported");
  assert.ok(unsupported.length > 0);
  for (const power of unsupported) {
    const nodes = power.effects.filter((node) => node.kind === "unsupported");
    assert.ok(nodes.length > 0, power.canonicalId ?? power.name);
    assert.ok(nodes.every((node) => node.automation === "unsupported"));
  }
  assert.equal(POWER_CONTENT_REGISTRY.some((entry) => entry.sourceText.includes("Alfame")), false);
});

test("canonical registries and reference tables are deeply immutable", () => {
  assert.equal(Object.isFrozen(POWER_CONTENT_REGISTRY), true);
  assert.equal(Object.isFrozen(POWER_CONTENT_REGISTRY[0]), true);
  assert.equal(Object.isFrozen(POWER_CONTENT_REGISTRY[0]!.effects), true);
  assert.equal(Object.isFrozen(POWER_REFERENCE_CONTENT), true);
});
