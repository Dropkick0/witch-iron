import assert from "node:assert/strict";
import test from "node:test";
import type { RuleEvaluationResultV1 } from "@witch-iron/contracts";
import { renderRuleTraces } from "../src/chat/rule-traces.ts";

test("rule traces render compact expandable, keyboard-native, screen-reader-labeled, escaped explanations", () => {
  const evaluation: RuleEvaluationResultV1 = {
    schemaVersion: 1, evaluationId: "evaluation-1", registryVersion: "1.6.0",
    contextId: "context-1", contextDigest: "rules-1", evaluationKind: "check",
    phasesEvaluated: ["contextValidation", "checkTarget", "checkSuccessHits", "finalize"],
    valid: true, final: false, targetDelta: -20, successHitsDelta: 1, protectionAv: 0,
    permissions: [{ permission: "meleeDefenseAgainstRanged", allowed: false, traceIds: [] }],
    declaredCosts: [], declaredConsequences: [],
    traces: [{
      schemaVersion: 1, traceId: "trace-1", ordinal: 0,
      ruleKey: "condition.pain.checkTarget", ruleKind: "numeric", phase: "checkTarget",
      selector: { kind: "checkTarget", field: "percent" },
      source: {
        sourceInstanceId: "pain", kind: "condition", role: "activeCondition",
        ruleKey: "condition.pain.checkTarget", actorUuid: "Actor.test",
        stableSourceId: "pain", sourceRevision: "1", rating: 2,
        label: "Pain <unsafe>",
      },
      state: "applied", priority: 0, stackingGroup: "condition.pain.checkTarget",
      predicateResult: true, numericContribution: -20, reasonCode: "APPLIED",
      relatedTraceIds: [],
    }],
  };
  const html = renderRuleTraces(evaluation);
  assert.match(html, /<details class="wi-rule-traces"[^>]*data-wi-surface="inspector-rule-traces"[^>]*data-wi-level="advanced">/);
  assert.match(html, /Rule contributions · Provisional/);
  assert.match(html, /aria-label="applied Pain &lt;unsafe&gt; -20"/);
  assert.doesNotMatch(html, /Pain <unsafe>/);
  assert.match(html, /APPLIED/);
});
