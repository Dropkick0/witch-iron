import test from "node:test";
import assert from "node:assert/strict";
import { INJURY_TARGET_IDS, type AnatomyProfileDefinition, type AppliedEffectContribution } from "@witch-iron/contracts";
import { HUMANOID_ANATOMY_PROFILE, buildAnatomyProjection, resolveAnatomySelector, validateProfile } from "../src/anatomy.ts";

test("the canonical Injury targets are 27 unique table selectors, not anatomy instances", () => {
  assert.equal(INJURY_TARGET_IDS.length, 27);
  assert.equal(new Set(INJURY_TARGET_IDS).size, 27);
  assert.equal(HUMANOID_ANATOMY_PROFILE.parts.some((part) => part.partId as string === "ribCage"), false);
  assert.equal(HUMANOID_ANATOMY_PROFILE.parts.some((part) => part.partId as string === "guts"), false);
});

test("selectors resolve uniquely in stable profile order with explicit descendant propagation", () => {
  const arm = resolveAnatomySelector(HUMANOID_ANATOMY_PROFILE, { type: "matchingWithDescendants", partId: "arm", side: "left", includeDescendants: true });
  assert.deepEqual(arm, ["humanoid-012", "humanoid-013", "humanoid-014", "humanoid-015", "humanoid-016"]);
  const exact = resolveAnatomySelector(HUMANOID_ANATOMY_PROFILE, { type: "matching", partId: "arm", side: "left" });
  assert.deepEqual(exact, ["humanoid-012"]);
  assert.throws(() => resolveAnatomySelector(HUMANOID_ANATOMY_PROFILE, { type: "matching", partId: "eye", side: "none" }), /resolves to no parts/);
});

test("orthogonal contributions preserve stronger overlapping sources when one is removed", () => {
  const impaired = contribution("injury-a#0", "active", {
    type: "anatomy", selector: { type: "matching", partId: "hand", side: "right" }, function: "impaired", permanence: "temporary",
  }, ["humanoid-021"]);
  const destroyed = contribution("injury-b#0", "active", {
    type: "anatomy", selector: { type: "matchingWithDescendants", partId: "hand", side: "right", includeDescendants: true }, integrity: "missing", function: "lost", permanence: "permanent",
  }, ["humanoid-021", "humanoid-022"]);
  let projection = buildAnatomyProjection(HUMANOID_ANATOMY_PROFILE, 2, [impaired, destroyed]);
  assert.equal(projection.parts["humanoid-021"]?.integrity, "missing");
  assert.equal(projection.parts["humanoid-021"]?.function, "lost");
  assert.equal(projection.parts["humanoid-021"]?.permanence, "permanent");
  projection = buildAnatomyProjection(HUMANOID_ANATOMY_PROFILE, 3, [{ ...impaired, lifecycle: "inactive" }, destroyed]);
  assert.equal(projection.parts["humanoid-021"]?.integrity, "missing");
  assert.equal(projection.parts["humanoid-021"]?.function, "lost");
});

test("legacy unknown quantities remain mechanically inert and resolved quantities never reroll", () => {
  const unknown = contribution("legacy#0", "active", {
    type: "quantityLoss", selector: { type: "matching", partId: "finger", side: "left" }, formula: "1d4", integrity: "missing", permanence: "permanent",
  }, ["humanoid-016"], "legacyUnknown");
  const known = { ...unknown, id: "new#0", effect: { ...unknown.effect, resolution: "resolved" as const, roll: { formula: "1d4" as const, result: 3 }, resolvedQuantity: 3 } };
  assert.equal(buildAnatomyProjection(HUMANOID_ANATOMY_PROFILE, 1, [unknown]).parts["humanoid-016"]?.quantity?.present, 5);
  assert.equal(buildAnatomyProjection(HUMANOID_ANATOMY_PROFILE, 2, [known]).parts["humanoid-016"]?.quantity?.present, 2);
});

test("opaque profile instances support multiple heads without schema changes", () => {
  const profile: AnatomyProfileDefinition = {
    id: "two-headed.v1", label: "Two Headed", parts: [
      { instanceId: "creature.alpha", partId: "head", label: "First Head", generalLocation: "head", side: "none", categories: ["head", "physical"] },
      { instanceId: "creature.omega", partId: "head", label: "Second Head", generalLocation: "head", side: "none", categories: ["head", "physical"] },
    ],
  };
  validateProfile(profile);
  assert.deepEqual(resolveAnatomySelector(profile, { type: "matching", partId: "head" }), ["creature.alpha", "creature.omega"]);
});

function contribution(
  id: string,
  lifecycle: AppliedEffectContribution["lifecycle"],
  definition: AppliedEffectContribution["effect"]["definition"],
  targetInstanceIds: string[],
  resolution: "resolved" | "legacyUnknown" = "resolved",
): AppliedEffectContribution {
  return { id, sourceUuid: `Item.${id}`, sourceType: "injury", canonicalEntryId: "test.entry", effectIndex: 0, lifecycle, effect: { effectIndex: 0, definition, targetInstanceIds, resolution } };
}
