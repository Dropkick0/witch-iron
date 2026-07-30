import type { CheckResult, CheckSetupSnapshot, QuarrelResult } from "@witch-iron/contracts";
import { renderRuleTraces } from "./rule-traces.ts";

export async function postCheckCard(
  label: string,
  result: CheckResult,
  actor?: FoundryActorDocument,
): Promise<void> {
  const safeLabel = foundry.utils.escapeHTML(label);
  const outcome = foundry.utils.escapeHTML(formatOutcome(result.outcome));
  const content = `
    <article class="witch-iron chat-card check-card" data-wi-surface="chat-check" data-outcome="${result.outcome}">
      <header><strong>${safeLabel}</strong></header>
      <div class="wi-roll">${result.roll}</div>
      <dl>
        <dt>Target</dt><dd>${result.modifiedTarget}%</dd>
        <dt>Hits</dt><dd>${signed(result.hits)}</dd>
        <dt>Outcome</dt><dd>${outcome}</dd>
      </dl>
      ${result.setup ? `<details class="wi-check-modifiers"><summary>Modifiers</summary><p>Base ${result.setup.baseTarget}% → Final ${result.setup.finalTarget}% · ${signed(result.setup.hitsDelta)} Hits</p><ul>${result.setup.selectedModifiers.map((option) => `<li>${foundry.utils.escapeHTML(option.label)}: ${signed(option.targetDelta)}% · ${signed(option.hitsDelta)} Hits</li>`).join("") || "<li>No numeric modifiers</li>"}${setupManeuvers(result.setup).length ? `<li>Maneuvers: ${setupManeuvers(result.setup).map((id) => foundry.utils.escapeHTML(id)).join(" + ")}</li>` : ""}</ul></details>` : ""}
      ${renderRuleTraces(result.setup?.evaluation)}
    </article>`;

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker(actor ? { actor } : {}),
    content,
    // Foundry normalizes creation data in place. Check Builder snapshots are
    // intentionally frozen, so hand the document layer a mutable transport copy.
    flags: { "witch-iron": { type: "check", result: structuredClone(result) } },
  });
}

function setupManeuvers(setup: CheckSetupSnapshot): string[] { return setup.selectedManeuverIds ?? (setup.selectedManeuverId ? [setup.selectedManeuverId] : []); }

export async function postQuarrelCard(
  initiatorLabel: string,
  oppositionLabel: string,
  result: QuarrelResult,
): Promise<void> {
  const left = foundry.utils.escapeHTML(initiatorLabel);
  const right = foundry.utils.escapeHTML(oppositionLabel);
  const outcome = foundry.utils.escapeHTML(formatOutcome(result.outcome));
  const content = `
    <article class="witch-iron chat-card quarrel-card" data-wi-surface="chat-resolution" data-outcome="${result.outcome}">
      <header><strong>${left} vs. ${right}</strong></header>
      <div class="wi-quarrel-sides">
        <span>${result.initiator.roll} (${signed(result.initiator.hits)} Hits)</span>
        <span>${result.opposition.roll} (${signed(result.opposition.hits)} Hits)</span>
      </div>
      <dl>
        <dt>Net Hits</dt><dd>${signed(result.netHits)}</dd>
        <dt>Outcome</dt><dd>${outcome}</dd>
      </dl>
    </article>`;

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker(),
    content,
    flags: { "witch-iron": { type: "quarrel", result } },
  });
}

function signed(value: number): string {
  return value >= 0 ? `+${value}` : String(value);
}

function formatOutcome(value: string): string {
  return value
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
