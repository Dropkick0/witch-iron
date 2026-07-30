import type { RuleEvaluationResultV1 } from "@witch-iron/contracts";

export function renderRuleTraces(
  evaluation: Readonly<RuleEvaluationResultV1> | undefined,
  heading = "Rule contributions",
): string {
  if (!evaluation) return "";
  const traces = evaluation.traces.map((trace) => {
    const contribution = trace.numericContribution === undefined ? "" : ` · ${signed(trace.numericContribution)}`;
    const accessible = `${trace.state} ${trace.source.label}${trace.numericContribution === undefined ? "" : ` ${signed(trace.numericContribution)}`}`;
    return `<li aria-label="${safe(accessible)}"><strong>${safe(trace.source.label)}</strong> · ${safe(humanState(trace.state))}${contribution}<small data-wi-level="debug">${safe(trace.reasonCode)}</small></li>`;
  }).join("") || "<li>No declarative contributions</li>";
  const provisional = evaluation.final ? "" : " · Provisional";
  return `<details class="wi-rule-traces" data-wi-surface="inspector-rule-traces" data-wi-level="advanced"><summary><strong>${safe(heading)}${provisional}</strong></summary><ul>${traces}</ul></details>`;
}

function signed(value: number): string { return value >= 0 ? `+${value}` : String(value); }
function humanState(value: string): string {
  return ({ applied: "Applied", suppressed: "Not applied", rejected: "Unavailable" } as Record<string, string>)[value] ?? value;
}
function safe(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
