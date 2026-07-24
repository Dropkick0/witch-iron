import assert from "node:assert/strict";
import test from "node:test";
import {
  acknowledgeInstruction,
  deactivateManualContribution,
  deactivateReversibleConditionContributions,
  emptyActorEffectState,
  manualConditionAdjustment,
  manualConditionContribution,
} from "../src/effect-state.ts";

test("manual Condition provenance is server-authored and reversible without client authority fields", () => {
  const contribution = manualConditionContribution(
    "manual:one", { id: "pain", rating: 2 }, "manual", 100,
    { kind: "environmental", label: "  Freezing rain  " }, "gm",
  );
  assert.deepEqual(contribution.manualSource, {
    kind: "environmental", label: "Freezing rain", sourceUuid: "ActorEffect.manual:one",
    authoredByUserId: "gm", reversible: true,
  });
  const state = emptyActorEffectState();
  state.manualContributions.push(contribution);
  const removed = deactivateManualContribution(state, contribution.id);
  assert.equal(removed.manualContributions[0]?.lifecycle, "inactive");
  assert.equal(state.manualContributions[0]?.lifecycle, "active");
});

test("exact and aggregate removal preserve Injury, legacy, and permanent contributions", () => {
  const state = emptyActorEffectState();
  state.manualContributions.push(
    manualConditionContribution("manual:a", { id: "pain", rating: 2 }, "manual", 1, { kind: "gmManual", label: "A" }, "gm"),
    manualConditionAdjustment("manual:b", { id: "pain" }, -1, 2, { kind: "gmManual", label: "B" }, "gm"),
    { ...manualConditionContribution("legacy", { id: "pain", rating: 3 }, "legacy", 0), sourceType: "legacy" },
  );
  const injury: any = {
    id: "injury", sourceUuid: "Item.injury", sourceType: "injury", effectIndex: 0, lifecycle: "active",
    effect: { effectIndex: 0, definition: { type: "ratedCondition", conditionId: "pain", rating: 4 }, targetInstanceIds: [], resolution: "resolved" },
  };
  state.manualContributions.push(injury);
  assert.throws(() => deactivateManualContribution(state, "injury"), /Only an active reversible manual/);
  const result = deactivateReversibleConditionContributions(state, "pain");
  assert.deepEqual(new Set(result.contributionIds), new Set(["manual:a", "manual:b"]));
  assert.equal(result.state.manualContributions.find((value) => value.id === "legacy")?.lifecycle, "active");
  assert.equal(result.state.manualContributions.find((value) => value.id === "injury")?.lifecycle, "active");
});

test("only recorded immediate instructions may be acknowledged", () => {
  const state = emptyActorEffectState();
  state.instructions.push({ contributionId: "instruction", sourceUuid: "Item.injury", occurredAt: 1, state: "recorded", instructionId: "fallProne" });
  const acknowledged = acknowledgeInstruction(state, "instruction");
  assert.equal(acknowledged.instructions[0]?.state, "acknowledged");
  assert.equal(state.instructions[0]?.state, "recorded");
  acknowledged.instructions[0]!.state = "historical";
  assert.throws(() => acknowledgeInstruction(acknowledged, "instruction"), /Historical/);
});
