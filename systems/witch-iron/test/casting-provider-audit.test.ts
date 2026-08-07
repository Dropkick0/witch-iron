import assert from "node:assert/strict";
import test from "node:test";
import { CASTING_PROVIDER_REGISTRY, castingProvider } from "../src/casting-provider-registry.ts";

test("every current Casting provider has one explicit 1.9.0 treatment", () => {
  const ids = CASTING_PROVIDER_REGISTRY.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(CASTING_PROVIDER_REGISTRY.every((entry) => entry.treatment && (entry.capabilities.length || entry.reason)));
  for (const required of ["talent.true-devotion", "talent.mastering-wickedness", "talent.all-encompassing", "talent.battle-prayers", "talent.wicked-expertise", "talent.natures-conduit", "talent.void-gift", "talent.anointment", "talent.blessed-gift", "talent.mad-enlightenment", "talent.circle-of-power", "talent.fueled-by-corruption", "talent.wicked-sense", "trapping.lodestone-splinter", "trapping.lodestone-chunk", "talent.insidious-insights", "talent.rapid-spellwright", "talent.crystal-sensorium", "talent.divine-intervention", "talent.permanence", "talent.sacrifice", "talent.souls", "talent.null-brand", "talent.quietus-field", "talent.godache-presence", "talent.dark-conduit", "provider.artifact-stage"]) assert.ok(castingProvider(required), `Missing ${required}`);
});

test("deferred providers fail closed or remain reference-only instead of disappearing", () => {
  const deferred = CASTING_PROVIDER_REGISTRY.filter((entry) => entry.treatment === "referenceOnly" || entry.treatment === "failClosed");
  assert.ok(deferred.length >= 10);
  assert.ok(deferred.every((entry) => entry.capabilities.length === 0 && Boolean(entry.reason)));
});
