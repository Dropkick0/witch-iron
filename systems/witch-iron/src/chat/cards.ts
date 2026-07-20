import type { CheckResult, QuarrelResult } from "@witch-iron/contracts";

export async function postCheckCard(
  label: string,
  result: CheckResult,
  actor?: FoundryActorDocument,
): Promise<void> {
  const safeLabel = foundry.utils.escapeHTML(label);
  const outcome = foundry.utils.escapeHTML(formatOutcome(result.outcome));
  const content = `
    <article class="witch-iron chat-card check-card" data-outcome="${result.outcome}">
      <header><strong>${safeLabel}</strong></header>
      <div class="wi-roll">${result.roll}</div>
      <dl>
        <dt>Target</dt><dd>${result.modifiedTarget}%</dd>
        <dt>Hits</dt><dd>${signed(result.hits)}</dd>
        <dt>Outcome</dt><dd>${outcome}</dd>
      </dl>
    </article>`;

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker(actor ? { actor } : {}),
    content,
    flags: { "witch-iron": { type: "check", result } },
  });
}

export async function postQuarrelCard(
  initiatorLabel: string,
  oppositionLabel: string,
  result: QuarrelResult,
): Promise<void> {
  const left = foundry.utils.escapeHTML(initiatorLabel);
  const right = foundry.utils.escapeHTML(oppositionLabel);
  const outcome = foundry.utils.escapeHTML(formatOutcome(result.outcome));
  const content = `
    <article class="witch-iron chat-card quarrel-card" data-outcome="${result.outcome}">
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
