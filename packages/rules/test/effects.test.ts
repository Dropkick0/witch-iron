import test from "node:test";
import assert from "node:assert/strict";
import type { AppliedEffectContribution, InjuryEffectDefinition } from "@witch-iron/contracts";
import { HUMANOID_ANATOMY_PROFILE, buildActorEffectProjections } from "../src/index.ts";

test("effect projections keep Conditions, statuses, mortality, and one-time instructions separate", () => {
  const values = [
    contribution("pain", { type: "ratedCondition", conditionId: "pain", rating: 2 }),
    contribution("speech", { type: "status", statusId: "speechless" }),
    contribution("death", { type: "mortalResult", result: "dead" }),
    contribution("prone", { type: "immediateInstruction", instructionId: "fallProne" }, "historical"),
  ];
  const projection = buildActorEffectProjections(HUMANOID_ANATOMY_PROFILE, 1, values);
  assert.equal(projection.conditions[0]?.rating, 2);
  assert.deepEqual(projection.statuses, [{ statusId: "speechless", contributionIds: ["speech"] }]);
  assert.deepEqual(projection.mortalResults, [{ result: "dead", contributionIds: ["death"] }]);
  assert.equal(projection.instructions[0]?.state, "historical");
  const repeated = buildActorEffectProjections(HUMANOID_ANATOMY_PROFILE, 2, values, projection.instructions);
  assert.equal(repeated.instructions.length, 1);
});

test("condition adjustments share provenance and clamp the derived projection", () => {
  const projection = buildActorEffectProjections(HUMANOID_ANATOMY_PROFILE, 2, [
    contribution("injury", { type: "ratedCondition", conditionId: "bleed", rating: 3 }),
    contribution("manual-reduce", { type: "conditionAdjustment", conditionId: "bleed", delta: -2 }),
  ]);
  assert.equal(projection.conditions[0]?.rating, 1);
  assert.deepEqual(projection.conditions[0]?.sources, ["injury", "manual-reduce"]);
});

function contribution(id: string, definition: InjuryEffectDefinition, instructionState?: "historical"): AppliedEffectContribution {
  return { id, sourceUuid: `Item.${id}`, sourceType: "injury", canonicalEntryId: "test", effectIndex: 0, lifecycle: "active", effect: { effectIndex: 0, definition, targetInstanceIds: [], resolution: "resolved", ...(instructionState ? { instructionState } : {}) } };
}
