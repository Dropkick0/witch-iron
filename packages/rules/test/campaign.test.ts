import assert from "node:assert/strict";
import test from "node:test";
import {
  LEGACY_SPENDS, LINEAGES, MAJOR_SEASONAL_ACTIONS, MINOR_SEASONAL_ACTIONS, PROJECTS,
  PROJECT_SILVER_COSTS, SEASONS, assertProjectState, backfillCap, elderContactQuality,
  projectSilverCost, recordProjectContribution, replacementPreview, requiredProjectProgress,
} from "../src/index.ts";

test("canonical registries contain 29 unique one-to-one Lineages and Projects", () => {
  assert.equal(LINEAGES.length, 29); assert.equal(PROJECTS.length, 29);
  assert.equal(new Set(LINEAGES.map((entry) => entry.id)).size, 29);
  assert.equal(new Set(PROJECTS.map((entry) => entry.id)).size, 29);
  assert.equal(new Set(LINEAGES.map((entry) => entry.projectId)).size, 29);
  assert.equal(LINEAGES.filter((entry) => entry.category === "starting").length, 8);
  assert.equal(LINEAGES.filter((entry) => entry.category === "unlockable").length, 21);
  for (const lineage of LINEAGES) assert.equal(PROJECTS.find((project) => project.id === lineage.projectId)?.lineageId, lineage.id);
});

test("Starting Lineage Ability bonuses are exact and stack-ready", () => {
  const expected = {
    academic: ["finesse", "intelligence", "willpower", "personality"],
    musician: ["agility", "quickness", "finesse", "personality"],
    "pit-born": ["muscle", "robustness", "agility", "quickness"],
    ordained: ["robustness", "intelligence", "willpower", "personality"],
    shadow: ["agility", "quickness", "willpower", "personality"],
    veteran: ["muscle", "robustness", "willpower", "personality"],
    witch: ["agility", "intelligence", "willpower", "personality"],
    workhorse: ["muscle", "robustness", "finesse", "willpower"],
  };
  for (const [id, bonuses] of Object.entries(expected)) assert.deepEqual(LINEAGES.find((entry) => entry.id === id)?.abilityBonuses, bonuses);
  for (const lineage of LINEAGES.filter((entry) => entry.category === "unlockable")) assert.deepEqual(lineage.abilityBonuses, []);
});

test("Project silver schedule and thresholds cover 0 through 10", () => {
  assert.deepEqual(PROJECT_SILVER_COSTS, [0, 1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000, 256_000, 512_000]);
  for (let rating = 0; rating < 10; rating += 1) {
    assert.equal(requiredProjectProgress(rating), rating + 1);
    assert.equal(projectSilverCost(rating), PROJECT_SILVER_COSTS[rating + 1]);
    const before = { projectId: "coven" as const, rating, progress: rating, contributions: [] };
    const after = recordProjectContribution(before);
    assert.equal(after.rating, rating + 1); assert.equal(after.progress, 0);
  }
  assert.equal(requiredProjectProgress(10), null); assert.equal(projectSilverCost(10), null);
  assert.throws(() => recordProjectContribution({ projectId: "coven", rating: 10, progress: 0, contributions: [] }), /PROJECT_COMPLETE/);
  assert.throws(() => assertProjectState({ rating: 4, progress: 5 }), /INVALID_PROJECT_PROGRESS/);
});

test("candidate previews exactly implement 0 through 5 Heirs", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((heirs) => replacementPreview(heirs)), [
    { mode: "distantBlood", candidateCount: 1, heirCost: 0, tier: 1, phenotypeCount: 1, backfillAvailable: false, startingStress: 3 },
    { mode: "properHeir", candidateCount: 1, heirCost: 1, phenotypeCount: 3, backfillAvailable: true },
    { mode: "properHeir", candidateCount: 2, heirCost: 2, phenotypeCount: 3, backfillAvailable: true },
    { mode: "properHeir", candidateCount: 3, heirCost: 3, phenotypeCount: 3, backfillAvailable: true },
    { mode: "properHeir", candidateCount: 3, heirCost: 3, phenotypeCount: 3, backfillAvailable: true },
    { mode: "properHeir", candidateCount: 3, heirCost: 3, phenotypeCount: 3, backfillAvailable: true },
  ]);
  assert.throws(() => replacementPreview(6), /INVALID_HEIRS/);
});

test("Backfill uses the higher unlocked Project Rating and Distant Blood disables it", () => {
  const projects = {
    regiment: { projectId: "regiment" as const, rating: 3, progress: 0, contributions: [] },
    coven: { projectId: "coven" as const, rating: 5, progress: 0, contributions: [] },
  };
  const unlocked = new Set(["veteran", "witch"]);
  assert.equal(backfillCap(projects, ["veteran", "witch"], unlocked), 5);
  assert.equal(backfillCap(projects, ["veteran", "witch"], unlocked, true), null);
  assert.throws(() => backfillCap(projects, ["witch", "witch"], unlocked), /TWO_DISTINCT/);
  assert.throws(() => backfillCap(projects, ["veteran", "shadow"], unlocked), /LINEAGE_LOCKED/);
});

test("Legacy, Elder quality, Seasons, and Seasonal Action registries are exact", () => {
  assert.deepEqual(LEGACY_SPENDS.map(({ id, cost }) => [id, cost]), [
    ["prevent-heir-loss", 1], ["extra-replacement-candidate", 1], ["gain-heir", 2], ["finish-project-early", 3], ["backfill-above-cap", 3],
  ]);
  assert.deepEqual([1, 2, 3, 5, 6, 10].map(elderContactQuality), ["adept", "adept", "professional", "professional", "master", "master"]);
  assert.deepEqual(SEASONS, ["spring", "summer", "autumn", "winter"]);
  assert.deepEqual(MAJOR_SEASONAL_ACTIONS.map((entry) => entry.id), ["train", "recover-trauma", "work-project", "season-travel", "field-heir", "retire", "fit-prosthesis"]);
  assert.deepEqual(MINOR_SEASONAL_ACTIONS.map((entry) => entry.id), ["indulge-vice", "shop", "craft", "contacts-errands"]);
});

test("canonical registry results are deeply immutable", () => {
  assert.equal(Object.isFrozen(LINEAGES), true); assert.equal(Object.isFrozen(LINEAGES[0]), true);
  assert.equal(Object.isFrozen(LINEAGES[0]!.abilityBonuses), true);
  assert.equal(Object.isFrozen(PROJECTS), true); assert.equal(Object.isFrozen(LEGACY_SPENDS), true);
});
