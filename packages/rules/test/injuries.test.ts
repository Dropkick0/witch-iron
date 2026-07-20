import assert from "node:assert/strict";
import test from "node:test";
import { HIT_LOCATIONS } from "@witch-iron/contracts";
import { resolveInjury, specificInjuryLocations } from "../src/index.ts";

test("specific Injury locations are deterministic and stable for every general location", () => {
  for (const location of HIT_LOCATIONS) {
    const labels = specificInjuryLocations(location);
    assert.equal(labels.length, 10);
    const first = resolveInjury(location, 2, { specificLocationRoll: 1 });
    const repeated = resolveInjury(location, 2, { specificLocationRoll: 1 });
    assert.deepEqual(first, repeated);
    assert.equal(first.generalLocation, location);
    assert.match(first.id, new RegExp(`^${location}-`));
  }
});

test("Injury severity produces schema-ready treatment and location-aware Conditions", () => {
  const minor = resolveInjury("head", 2, { specificLocationRoll: 2 });
  const major = resolveInjury("torso", 5, { specificLocationRoll: 3 });
  const severe = resolveInjury("leftArm", 8, { specificLocationRoll: 4 });
  assert.equal(minor.severity, "minor");
  assert.deepEqual(minor.appliedConditions, [{ id: "pain", rating: 2 }]);
  assert.equal(major.treatmentType, "chirurgy");
  assert.deepEqual(major.appliedConditions, [{ id: "trauma", rating: 2, location: "torso" }]);
  assert.deepEqual(severe.appliedConditions[0], { id: "trauma", rating: 3, location: "leftArm" });
});

test("Injury resolution rejects deflection and invalid explicit rolls", () => {
  assert.throws(() => resolveInjury("head", 0, { specificLocationRoll: 1 }), /deflected/);
  assert.throws(() => resolveInjury("head", 2, { specificLocationRoll: 0 }), /1 to 10/);
  assert.throws(() => resolveInjury("head", 2, { specificLocationRoll: 11 }), /1 to 10/);
});
