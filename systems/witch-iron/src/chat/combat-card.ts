import type { CombatParticipant, CombatParticipantRole, CombatWorkflowRecord } from "@witch-iron/contracts";
import { renderRuleTraces } from "./rule-traces.ts";

export function renderCombatWorkflowCard(record: CombatWorkflowRecord): string {
  if ((record.defenders?.length ?? 0) > 1) return renderCombatExchangeCard(record);
  const resolution = record.resolution;
  const participant = (value: CombatParticipant) => `<span data-actor-uuid="${escape(value.actorUuid)}">${escape(value.actorName)}</span>${value.weaponName ? ` — ${escape(value.weaponName)}` : " — Unarmed"}`;
  const location = record.location;
  const wear = record.battleWear;
  const controls = phaseControls(record);
  return `<article class="witch-iron chat-card wi-chat-card combat-workflow-card" tabindex="-1" data-wi-surface="${combatSurface(record)}" data-wi-component="wi-chat-card" data-workflow-id="${escape(record.workflowId)}" data-revision="${record.revision}">
    <h2 class="wi-black-bar wi-combat-phase">${phaseBar(record)}</h2>
    <header class="wi-combat-header">${duel(record)}</header>
    ${checkStrip(record)}
    ${ruleTraceBlocks(record)}
    ${activeContext(record, participant)}
    ${coverSummary(record)}
    ${primaryOutcome(record)}
    ${proposalCard(record)}
    ${controls}
    <details class="wi-combat-disclosure" data-wi-level="debug"><summary>Combat Record</summary><dl class="wi-combat-summary">
      <dt class="wi-record-section">Opposed Checks</dt><dd class="wi-record-section-spacer"></dd>
      ${record.attack ? `<dt>Attack</dt><dd>${label(record.attack.mode)} · ${maneuverLabels(record.attack.maneuvers, record.attack.maneuver)}${record.attack.hitModifier ? ` (${signed(record.attack.hitModifier)} Hits)` : ""}${record.attack.calledShot ? ` · ${escape(record.attack.calledShot.specificLocationLabel)}` : ""}</dd>` : ""}
      <dt>Attack Action</dt><dd>${participantAudit(record.initiator, "Weapon Attack")}</dd>
      ${record.response ? `<dt>Response</dt><dd>${maneuverLabels(record.response.maneuvers, record.response.maneuver)}${record.response.hitModifier ? ` (${signed(record.response.hitModifier)} Hits)` : ""}${record.response.canCounterInjure ? " · may counter-injure" : " · avoids damage only"}</dd>` : ""}
      ${record.oppositionCheck ? `<dt>Response Action</dt><dd>${participantAudit(record.opposition, record.opposition.weaponItemId ? "Weapon Response" : "Dodge")}</dd>` : ""}
      <dt>Initiator Check</dt><dd>${check(record.initiatorCheck)}${modifiedMark(record, "initiator")}${checkAudit(record, "initiator")}${checkSetupAudit(record, "initiator")}</dd>
      <dt>Opposition Check</dt><dd>${record.oppositionCheck ? `${check(record.oppositionCheck)}${modifiedMark(record, "opposition")}${checkAudit(record, "opposition")}${checkSetupAudit(record, "opposition")}` : "Awaiting response"}</dd>
      ${record.quarrel ? `<dt>Quarrel</dt><dd>${escape(record.quarrel.outcome)}; ${signed(record.quarrel.netHits)} Net Hits</dd>` : ""}
      ${record.availableHits !== undefined ? `<dt>Available Hits</dt><dd>${record.availableHits}</dd>` : ""}
      ${record.actingAttacker ? `<dt>Acting Attacker</dt><dd>${participant(record.actingAttacker === "initiator" ? record.initiator : record.opposition)}</dd>` : ""}
      ${record.cost?.note ? `<dt>Victory at a Cost</dt><dd>${escape(record.cost.note)}</dd>` : ""}
      ${record.avoidance ? `<dt>Outcome</dt><dd>Attack avoided with ${label(record.avoidance.maneuver)}.${record.avoidance.movementInstruction ? ` ${escape(record.avoidance.movementInstruction)}` : ""}</dd>` : ""}
      ${location?.initial ? `<dt class="wi-record-section">Location &amp; Hits</dt><dd class="wi-record-section-spacer"></dd><dt>Initial Hit Location</dt><dd>${label(location.initial)}</dd>` : ""}
      ${location?.path ? `<dt>Adjustment Path</dt><dd>${location.path.map(label).join(" → ")}</dd><dt>Final Hit Location</dt><dd>${label(location.final ?? location.initial!)}</dd>` : ""}
      ${location?.hitsSpent !== undefined ? `<dt>Hits</dt><dd>${location.hitsSpent} spent; ${location.hitsRemaining} remaining</dd>` : ""}
      ${record.cover ? `<dt class="wi-record-section">Cover</dt><dd class="wi-record-section-spacer"></dd><dt>Covered Locations</dt><dd>${coveredLabels(record).join(", ") || "None"}</dd><dt>Cover Source</dt><dd>${escape(record.cover.sourceLabel ?? "Unlabeled Cover")}</dd>` : ""}
      ${record.blockedByCover ? `<dt>Cover Outcome</dt><dd>Injury blocked at ${label(record.blockedByCover.finalLocation)}; Battle Wear skipped.</dd>` : ""}
      ${wear?.attacker || wear?.defender ? `<dt class="wi-record-section">Battle Wear</dt><dd class="wi-record-section-spacer"></dd>` : ""}
      ${wear?.attacker ? `<dt>Weapon Wear</dt><dd>${wear.attacker.weaponWear}</dd>` : ""}
      ${wear?.defender ? `<dt>Armor Wear</dt><dd>${wear.defender.armorWearAllocations.map((value) => `${escape(value.armorItemName ?? "Armor")}: ${value.amount}`).join(", ") || "0"}</dd>` : ""}
      ${resolution ? `<dt class="wi-record-section">Damage &amp; Injury</dt><dd class="wi-record-section-spacer"></dd>${resolutionRows(resolution, record)}` : ""}
      ${record.cancellation ? `<dt>Cancelled</dt><dd>${record.cancellation.reason ? escape(record.cancellation.reason) : "No reason recorded"}</dd>` : ""}
      ${record.error ? `<dt>Resolution Error</dt><dd>${escape(record.error.message)}; compensation ${record.error.compensationSucceeded ? "succeeded" : "requires recovery"}</dd>` : ""}
    </dl></details>
  </article>`;
}

function renderCombatExchangeCard(record: CombatWorkflowRecord): string {
  const branches = record.defenders ?? [];
  const containsHiddenBranch = branches.some((branch) => branch.participant.hidden);
  const counts = { resolved: 0, covered: 0, cancelled: 0, error: 0 };
  for (const branch of branches) {
    if (branch.status === "resolved") counts.resolved += 1;
    else if (branch.status === "blockedByCover") counts.covered += 1;
    else if (branch.status === "cancelled") counts.cancelled += 1;
    else if (branch.status === "error") counts.error += 1;
  }
  const visibleBranches = branches.filter((branch) => !branch.participant.hidden);
  const rows = visibleBranches.map((branch) => {
    const primary = branch.participant.tokenName;
    const secondary = primary !== branch.participant.actorName ? `<small>${escape(branch.participant.actorName)}</small>` : "";
    const result = branch.quarrel ? `${signed(branch.quarrel.signedNetHits)} Net Hits${branch.quarrel.areaDamageReduction ? ` · Damage −${branch.quarrel.areaDamageReduction}` : ""}` : "Awaiting opposed Check";
    const injury = branch.resolution?.injury;
    const action = branch.status === "awaitingCost" ? `<button type="button" class="wi-secondary-action" data-wi-combat-action="branchCost" data-defender-id="${escape(branch.defenderId)}" data-defender-revision="${branch.revision}">Record Cost</button>`
      : branch.status === "awaitingCoverReview" ? `<button type="button" class="wi-secondary-action" data-wi-combat-action="branchCover" data-defender-id="${escape(branch.defenderId)}" data-defender-revision="${branch.revision}">Review Cover</button>`
        : branch.status === "awaitingArmorWear" && (!record.currentDefenderId || record.currentDefenderId === branch.defenderId) ? `<button type="button" class="wi-secondary-action" data-wi-combat-action="branchArmorWear" data-defender-id="${escape(branch.defenderId)}" data-defender-revision="${branch.revision}">Armor Wear</button>` : "";
    const terminal = ["resolved", "blockedByCover", "cancelled", "error"].includes(branch.status);
    return `<article class="wi-exchange-branch" data-defender-id="${escape(branch.defenderId)}" data-state="${branch.status}">
      <span class="wi-exchange-branch__identity"><strong>${escape(primary)}</strong>${secondary}</span>
      <span class="wi-exchange-branch__metrics">
        <span class="wi-exchange-branch__response"><small>Response</small><strong>${label(branch.responseState)}</strong></span>
        <span class="wi-exchange-branch__result"><small>Result</small><strong>${escape(result)}</strong></span>
        <span class="wi-exchange-branch__status"><small>State</small><strong>${label(branch.status)}</strong></span>
        ${branch.resolution ? `<span class="wi-exchange-branch__damage"><small>Damage</small><strong class="wi-number">${branch.resolution.finalDamage}</strong></span>` : ""}
      </span>
      ${injury && branch.resolution?.injuryItemUuid ? `<button type="button" class="wi-injury-link" data-wi-injury-uuid="${escape(branch.resolution.injuryItemUuid)}">${escape(injury.name)}</button>` : ""}
      ${action}
      ${!terminal ? `<button type="button" class="wi-quiet-action" data-wi-gm-only data-wi-combat-action="branchIntervene" data-defender-id="${escape(branch.defenderId)}" data-defender-revision="${branch.revision}">GM</button>` : ""}
    </article>`;
  }).join("");
  const hiddenState = branches.some((branch) => branch.participant.hidden && !["resolved", "blockedByCover", "cancelled", "error"].includes(branch.status))
    ? `<article class="wi-exchange-branch is-redacted" data-state="awaiting-gm"><span class="wi-exchange-branch__identity"><strong>Awaiting GM</strong></span><span class="wi-exchange-branch__status">Private branch</span></article>`
    : "";
  const policy = record.targetPolicy?.id === "weaponQuality.area" ? `Area ${record.targetPolicy.rating} · ${record.targetPolicy.radiusFeet} ft · Torso` : "Single target";
  const pending = branches.filter((branch) => branch.responseState === "pending" || branch.responseState === "deferred").length;
  return `<article class="witch-iron chat-card wi-chat-card combat-workflow-card wi-combat-exchange-card" tabindex="-1" data-wi-surface="${record.status === "resolved" ? "chat-combat-exchange-terminal" : "chat-combat-exchange"}" data-wi-component="wi-chat-card" data-workflow-id="${escape(record.workflowId)}" data-revision="${record.revision}">
    <h2 class="wi-black-bar wi-combat-phase">${phaseBar(record)}</h2>
    <header class="wi-exchange-summary"><div><span class="wi-eyebrow">${escape(policy)}</span><strong>${escape(record.initiator.tokenName ?? record.initiator.actorName)}</strong>${record.initiator.tokenName && record.initiator.tokenName !== record.initiator.actorName ? `<small>${escape(record.initiator.actorName)}</small>` : ""}</div><div><b class="wi-number">${record.initiatorCheck.roll}</b> / ${record.initiatorCheck.modifiedTarget}% · <b class="wi-number">${signed(record.initiatorCheck.hits)}</b> Hits</div></header>
    <section class="wi-exchange-branches" aria-label="Affected defenders">${rows}${hiddenState}</section>
    ${pending ? `<div class="wi-combat-controls"><button type="button" class="wi-primary-action" data-wi-combat-action="openResponses" data-workflow-message-uuid="" data-expected-revision="${record.revision}"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> ${containsHiddenBranch ? "Responses required" : `Responses (${pending})`}</button></div>` : ""}
    ${record.status === "awaitingSharedWeaponWear" ? `<div class="wi-combat-controls wi-shared-wear-control"><div class="wi-wear-equation"><span>Damage</span><strong class="wi-number">${record.attack?.damageSnapshot?.baseDamage ?? "Base"}</strong><span>+</span><output class="wi-number" data-wi-weapon-wear-value>0</output><span>Battle Wear</span></div><label class="wi-wear-slider"><input type="range" min="0" step="1" value="0" data-wi-weapon-wear aria-label="Shared Weapon Battle Wear"></label><button type="button" class="wi-primary-action" data-wi-combat-action="commitSharedWear">Commit Shared Wear</button></div>` : ""}
    ${record.status === "resolved" ? `<section class="wi-exchange-terminal"><strong>Exchange resolved</strong>${containsHiddenBranch ? "" : `<div class="wi-exchange-terminal__totals" role="list" aria-label="Exchange branch totals"><span role="listitem"><span>Resolved</span><strong class="wi-number">${counts.resolved}</strong></span><span role="listitem"><span>Covered</span><strong class="wi-number">${counts.covered}</strong></span><span role="listitem"><span>Cancelled</span><strong class="wi-number">${counts.cancelled}</strong></span><span role="listitem"><span>Errors</span><strong class="wi-number">${counts.error}</strong></span></div>`}</section>` : ""}
    <details class="wi-combat-disclosure" data-wi-level="debug"><summary>Exchange Record</summary><dl class="wi-combat-summary"><dt>Workflow</dt><dd>${escape(record.workflowId)}</dd><dt>Revision</dt><dd>${record.revision}</dd>${containsHiddenBranch ? "" : `<dt>Target order</dt><dd>${record.targetOrder?.map(escape).join(", ")}</dd>`}<dt>Shared resources</dt><dd>${label(record.sharedCosts?.resources.status ?? "pending")}</dd><dt>Shared Weapon Wear</dt><dd>${record.sharedCosts?.weaponBattleWear.amount ?? 0}</dd></dl></details>
  </article>`;
}

function combatSurface(record: CombatWorkflowRecord): string {
  if (record.resolution || record.status === "resolved") return "chat-combat-resolved";
  if (record.status === "awaitingBattleWear" || record.status === "readyToResolve") return "chat-combat-battle-wear";
  if (["awaitingCoverAndInitialLocation", "awaitingCoverReview", "awaitingLocation", "awaitingAdjustment"].includes(record.status)) {
    return "chat-combat-location-phase";
  }
  return "chat-combat-workflow";
}

function ruleTraceBlocks(record: CombatWorkflowRecord): string {
  return (["initiator", "opposition"] as const).map((role) => {
    const evaluation = record.checkSetups?.[role]?.evaluation;
    return renderRuleTraces(evaluation, `${role === "initiator" ? "Initiator" : "Opposition"} rule contributions`);
  }).join("");
}

function checkStrip(record: CombatWorkflowRecord): string {
  if (!(["awaitingResponse", "awaitingCost", "awaitingLocation", "awaitingCoverAndInitialLocation", "awaitingCoverReview"].includes(record.status) || record.avoidance)) return "";
  return `<section class="wi-opposed-check-strip" aria-label="Opposed Checks">
    ${checkSummary(record, "initiator")}
    ${record.oppositionCheck ? checkSummary(record, "opposition") : `<div class="wi-check-summary is-waiting"><span>Opposition</span><strong>Awaiting response</strong></div>`}
    <small><strong>Right-Click to Modify Roll${record.checkEdits?.initiator || record.checkEdits?.opposition ? " · * Modified" : ""}</strong></small>
  </section>`;
}

function checkSummary(record: CombatWorkflowRecord, role: CombatParticipantRole): string {
  const result = role === "initiator" ? record.initiatorCheck : record.oppositionCheck!;
  const actor = role === "initiator" ? record.initiator : record.opposition;
  const audit = record.checkEdits?.[role];
  const bonus = audit?.hitModifier ?? (result.outcome === "success" || result.outcome === "critical" ? result.hits - result.naturalHits : 0);
  return `<article class="wi-check-summary" tabindex="0" data-wi-check-role="${role}" title="Right-click to modify this Check">
    <span>${role === "initiator" ? "Initiator" : "Opposition"} · ${escape(actor.actorName)}</span>
    <strong><b class="wi-number">${result.roll}</b>${audit ? "*" : ""} / ${result.modifiedTarget}% · ${signed(result.hits)} Hits</strong>
    <small>Natural ${signed(result.naturalHits)} · +Hits ${signed(bonus)}${audit?.luckSpent ? ` · Luck ${signed(audit.luckModifier ?? 0)} (${audit.luckSpent} spent)` : ""}</small>
  </article>`;
}

function checkAudit(record: CombatWorkflowRecord, role: CombatParticipantRole): string {
  const audit = record.checkEdits?.[role];
  return audit ? ` · +Hits ${signed(audit.hitModifier ?? 0)}; Luck ${signed(audit.luckModifier ?? 0)} (${audit.luckSpent} spent); ${audit.rerolls} reroll${audit.rerolls === 1 ? "" : "s"}` : "";
}

function checkSetupAudit(record: CombatWorkflowRecord, role: CombatParticipantRole): string {
  const setup = record.checkSetups?.[role];
  if (!setup) return "";
  const sources = setup.selectedModifiers.map((option) => `${escape(option.label)} ${signed(option.targetDelta)}%/${signed(option.hitsDelta)} Hits`).join("; ") || "no numeric sources";
  const selectedManeuvers = setup.selectedManeuverIds ?? (setup.selectedManeuverId ? [setup.selectedManeuverId] : []);
  const maneuvers = selectedManeuvers.length ? `; maneuvers ${selectedManeuvers.map(label).join(" + ")}` : "";
  return ` · Setup ${setup.baseTarget}%→${setup.finalTarget}%; ${signed(setup.hitsDelta)} Hits (${sources}${maneuvers})`;
}

function duel(record: CombatWorkflowRecord): string {
  return `<div class="wi-combat-duel" aria-label="Combatants">
    ${duelist(record.initiator, "initiator", record)}
    <span class="wi-combat-versus" aria-hidden="true">VS</span>
    ${duelist(record.opposition, "opposition", record)}
  </div>`;
}

function duelist(value: CombatParticipant, role: CombatParticipantRole, record: CombatWorkflowRecord): string {
  const acting = record.actingAttacker === role ? "Attacker" : record.actingDefender === role ? "Defender" : role === "initiator" ? "Initiator" : "Opposition";
  const result = role === "initiator" ? record.initiatorCheck : record.oppositionCheck;
  const primaryName = value.tokenName ?? value.actorName;
  const secondaryActor = value.tokenName && value.tokenName !== value.actorName ? `<small>${escape(value.actorName)}</small>` : "";
  return `<section class="wi-combat-duelist" data-wi-check-role="${role}" title="${result ? "Right-click to modify this Check" : "Awaiting Check"}">
    <img src="icons/svg/mystery-man.svg" data-wi-participant-portrait data-actor-uuid="${escape(value.actorUuid)}" alt="Portrait of ${escape(value.actorName)}">
    <span class="wi-combat-role">${acting}</span>
    <strong>${escape(primaryName)}</strong>
    ${secondaryActor}
    <small>${value.weaponName ? escape(value.weaponName) : "Unarmed"}</small>
    ${result ? `<span class="wi-combat-roll"><b class="wi-number">${result.roll}</b>${record.checkEdits?.[role] ? "*" : ""} / ${result.modifiedTarget}% · <b class="wi-number">${signed(result.hits)}</b> Hits</span>` : `<span class="wi-combat-roll">Awaiting roll</span>`}
  </section>`;
}

function participantAudit(value: CombatParticipant, action: string): string {
  const qualities = value.weaponTraitIds?.length ? value.weaponTraitIds.map(escape).join(", ") : "None";
  return `${action} · ${value.weaponName ? escape(value.weaponName) : "No Weapon"} · ${value.weaponItemUuid ? escape(value.weaponItemUuid) : "No Weapon UUID"} · ${label(value.statId)} Check · Qualities: ${qualities}`;
}

function activeContext(record: CombatWorkflowRecord, _participant: (value: CombatParticipant) => string): string {
  if (!record.actingAttacker || !record.actingDefender) return "";
  const attacker = record.actingAttacker === "initiator" ? record.initiator : record.opposition;
  const defender = record.actingDefender === "initiator" ? record.initiator : record.opposition;
  const currentLocation = record.location?.final ?? record.location?.initial;
  const hits = record.location?.hitsRemaining ?? record.availableHits;
  return `<section class="wi-combat-keyline" aria-label="Current combat context"><span class="wi-combat-direction"><b>${escape(attacker.actorName)}</b><i class="fa-solid fa-arrow-right-long" aria-hidden="true"></i><b>${escape(defender.actorName)}</b></span>${currentLocation ? `<span><b>Location</b> ${label(currentLocation)}</span>` : ""}${hits !== undefined ? `<span><b>Hits Remaining</b> <strong class="wi-number">${hits}</strong></span>` : ""}</section>`;
}

function phaseControls(record: CombatWorkflowRecord): string {
  const common = `data-workflow-message-uuid="" data-expected-revision="${record.revision}"`;
  const cancel = `<button type="button" class="wi-secondary-action" data-wi-combat-action="cancel" ${common}>Cancel Combat</button>`;
  switch (record.status) {
    case "awaitingResponse": return `<div class="wi-combat-controls"><div data-wi-response-fields></div><button type="button" class="wi-primary-action" data-wi-combat-action="respond" ${common}>Respond</button>${cancel}</div>`;
    case "awaitingCost": return `<div class="wi-combat-controls"><p>Both sides failed equally. Continue with the agreed cost.</p><button type="button" class="wi-primary-action" data-wi-combat-action="recordCost" ${common}>Continue at a Cost</button>${cancel}</div>`;
    case "awaitingCoverAndInitialLocation": return coverLauncher(record, false, common, cancel);
    case "awaitingCoverReview": return coverLauncher(record, true, common, cancel);
    case "awaitingLocation": return locationLauncher(record, "initial", common, cancel);
    case "awaitingAdjustment": return locationLauncher(record, "adjustment", common, cancel);
    case "awaitingBattleWear": {
      const attacker = record.battleWear?.attacker
        ? `<p class="wi-commitment-status">Attacker committed ${record.battleWear.attacker.weaponWear} Weapon Wear.</p>`
        : `<div class="wi-wear-equation"><span>Damage</span><strong class="wi-number" data-wi-base-damage>—</strong><span>+</span><output class="wi-number" data-wi-weapon-wear-value>0</output><span>Battle Wear</span></div><label class="wi-wear-slider"><input type="range" min="0" step="1" value="0" data-wi-weapon-wear aria-label="Weapon Battle Wear"></label><button type="button" class="wi-primary-action" data-wi-combat-action="commitAttackerWear" ${common}>Commit Wear</button>`;
      const defender = record.battleWear?.defender
        ? `<p class="wi-commitment-status">Defender committed ${record.battleWear.defender.armorWearAllocations.reduce((sum, value) => sum + value.amount, 0)} Armor Wear.</p>`
        : `<div class="wi-wear-equation"><span>Soak</span><strong class="wi-number" data-wi-base-soak>—</strong><span>+</span><output class="wi-number" data-wi-armor-dice>0d6</output><span>Battle Wear</span></div><div data-wi-armor-allocations></div><button type="button" class="${record.battleWear?.attacker ? "wi-primary-action" : "wi-secondary-action"}" data-wi-combat-action="commitDefenderWear" ${common}>Commit &amp; Resolve</button>`;
      return `<div class="wi-combat-controls wi-battle-wear-controls"><section class="wi-wear-choice"><h3>Attacker · Weapon Wear</h3>${attacker}</section><section class="wi-wear-choice"><h3>Defender · Armor Wear</h3>${defender}</section>${cancel}</div>`;
    }
    case "readyToResolve": {
      if (record.error) {
        return `<div class="wi-combat-controls wi-auto-resolve-status"><strong>Resolution paused safely.</strong><span>${escape(record.error.message)}</span><button type="button" class="wi-primary-action" data-wi-combat-action="resolve" ${common}>Retry Resolution</button>${cancel}</div>`;
      }
      return `<div class="wi-combat-controls wi-auto-resolve-status"><strong>Rolling Armor Wear and resolving damage…</strong>${cancel}</div>`;
    }
    default: return "";
  }
}

function locationLauncher(record: CombatWorkflowRecord, mode: "initial" | "adjustment", common: string, cancel: string): string {
  const role = mode === "initial" ? record.actingDefender : record.actingAttacker;
  const actor = role === "initiator" ? record.initiator : record.opposition;
  const initial = record.location?.initial;
  const hits = record.location?.hitsRemaining ?? record.availableHits ?? 0;
  return `<section class="wi-location-launcher" data-mode="${mode}">
    <div class="wi-location-launcher-copy"><span class="wi-combat-role">${mode === "initial" ? "Defender decision" : "Attacker decision"}</span><strong>${escape(actor.actorName)}</strong>
      <p>${mode === "initial" ? "Choose the first Hit Location on the defender's body." : `Move from ${label(initial ?? "unknown")} along adjacent locations for 2 Hits per step.`}</p>
      <span class="wi-location-hits"><b class="wi-number">${hits}</b> Hits available</span>
    </div>
    <button type="button" class="wi-primary-action wi-open-location" data-wi-combat-action="openLocation" data-mode="${mode}" ${common}><i class="fa-solid fa-person" aria-hidden="true"></i> ${mode === "initial" ? "Choose Hit Location" : "Adjust Hit Location"}</button>
    ${cancel}
  </section>`;
}

function coverLauncher(record: CombatWorkflowRecord, review: boolean, common: string, cancel: string): string {
  const defender = record.actingDefender === "initiator" ? record.initiator : record.opposition;
  const target = record.location?.final;
  return `<section class="wi-location-launcher wi-cover-launcher" data-mode="${review ? "coverReview" : "coverInitial"}">
    <div class="wi-location-launcher-copy"><span class="wi-combat-role">Defender decision</span><strong>${escape(defender.actorName)}</strong>
      <p>${review ? `Review Cover for the forced ${label(target ?? "unknown")} location. ${record.attack?.area ? "Area attacks" : "Called Shots"} cannot move.` : "Mark exchange-scoped Cover and choose the initial Hit Location."}</p>
      <span class="wi-location-hits"><b class="wi-number">${record.availableHits ?? 0}</b> attacker Hits · 2 per adjacent step</span>
    </div>
    <button type="button" class="wi-primary-action wi-open-location" data-wi-combat-action="openLocation" data-mode="${review ? "coverReview" : "coverInitial"}" ${common}><i class="fa-solid fa-shield" aria-hidden="true"></i> ${review ? "Review Cover" : "Cover & Location"}</button>
    ${cancel}
  </section>`;
}

function phaseBar(record: CombatWorkflowRecord): string {
  if (record.status === "blockedByCover") return "COVER BLOCKED THE INJURY";
  if (record.avoidance) return "ATTACK AVOIDED";
  return ({
    awaitingResponses: "DEFENDERS RESPOND",
    awaitingAttackResources: "COMMITTING ATTACK RESOURCES",
    awaitingBranchCover: "DEFENDERS REVIEW COVER",
    awaitingSharedWeaponWear: "ATTACKER COMMITS WEAPON WEAR",
    active: "RESOLVING EXCHANGE",
    error: "EXCHANGE ERROR",
    needsRecovery: "RECOVERY REQUIRED",
    awaitingResponse: "DEFENDER RESPONDS",
    awaitingCost: "VICTORY AT A COST",
    awaitingCoverAndInitialLocation: "DEFENDER DECLARES COVER AND CHOOSES LOCATION",
    awaitingCoverReview: "DEFENDER REVIEWS COVER",
    awaitingLocation: "DEFENDER CHOOSES THE INITIAL HIT LOCATION",
    awaitingAdjustment: "ATTACKER ADJUSTS THE HIT LOCATION",
    awaitingBattleWear: "COMBATANTS COMMIT BATTLE WEAR",
    readyToResolve: "GM RESOLVES COMBAT",
    resolved: "COMBAT RESOLVED",
    blockedByCover: "COVER BLOCKED THE INJURY",
    cancelled: "COMBAT CANCELLED",
  } as const)[record.status];
}

function primaryOutcome(record: CombatWorkflowRecord): string {
  if (record.blockedByCover) return `<section class="wi-combat-outcome wi-cover-blocked" aria-label="Cover blocked the Injury"><span>${label(record.blockedByCover.finalLocation)}</span><strong><i class="fa-solid fa-shield" aria-hidden="true"></i> Cover Blocked the Injury</strong><span>Battle Wear skipped</span></section>`;
  if (record.avoidance) return `<section class="wi-combat-outcome" aria-label="Final combat result"><span>${label(record.avoidance.maneuver)}</span><strong>Attack Avoided</strong><span>${signed(record.avoidance.netHits)} Net Hits</span></section>${record.avoidance.movementInstruction ? `<p class="wi-maneuver-consequence">${escape(record.avoidance.movementInstruction)}</p>` : ""}`;
  if (!record.resolution) return "";
  const value = record.resolution;
  if (value.mobDamage) {
    const mob = value.mobDamage.result;
    const area = mob.areaRolls.length ? ` · Area ${mob.areaRolls.join(" + ")} = ${mob.areaCasualties}` : "";
    return `<section class="wi-combat-outcome wi-mob-casualty-result" aria-label="Mob casualty result"><span>${mob.previousBodies} → ${mob.remainingBodies} Bodies</span><strong class="wi-number">${mob.bodiesKilled} Casualties</strong><span>${label(mob.previousScale)} → ${label(mob.scale)}${area}</span></section>`;
  }
  const injury = value.injury
    ? `<section class="wi-combat-injury-result" aria-label="Resolved Injury"><span>Injury</span><button type="button" class="wi-injury-link" data-wi-injury-uuid="${escape(value.injuryItemUuid ?? "")}"><i class="fa-solid fa-bone" aria-hidden="true"></i> ${escape(value.injury.name)}</button><small>${escape(value.injury.specificLocationLabel)} · ${escape(value.injury.effect)}</small></section>`
    : "";
  return `<section class="wi-combat-outcome" aria-label="Final combat result"><span>${label(value.finalLocation!)}</span><strong class="wi-number">${value.finalDamage} Damage</strong><span>${label(value.severity)}</span></section>${injury}`;
}

function coverSummary(record: CombatWorkflowRecord): string {
  if (!record.cover) return "";
  const covered = coveredLabels(record);
  return `<section class="wi-cover-summary" aria-label="Confirmed Cover"><strong><i class="fa-solid fa-shield" aria-hidden="true"></i> Cover</strong><span>${covered.join(", ") || "No covered locations"}</span>${record.cover.sourceLabel ? `<small>${escape(record.cover.sourceLabel)}</small>` : ""}</section>`;
}

function coveredLabels(record: CombatWorkflowRecord): string[] {
  return record.cover ? Object.entries(record.cover.locations).filter(([, covered]) => covered).map(([location]) => label(location)) : [];
}

function proposalCard(record: CombatWorkflowRecord): string {
  const proposal = [...(record.proposals ?? [])].reverse().find((value) => value.valid);
  if (!proposal) return "";
  const selected = proposal.rankedAlternatives.find((value) => value.optionId === proposal.selectedOptionId);
  return `<aside class="wi-instinct-proposal" aria-label="Combat Instinct proposal" data-proposal-id="${escape(proposal.proposalId)}">
    <span class="wi-combat-role">Combat Instincts · Proposal</span><strong>${label(proposal.decisionType)}</strong>
    <p>${escape(selected?.reason ?? "A legal option is ready for review.")}</p>
    <div class="wi-instinct-proposal-actions"><button type="button" class="wi-primary-action" data-wi-combat-action="approveProposal" data-proposal-id="${escape(proposal.proposalId)}">Approve</button><button type="button" class="wi-secondary-action" data-wi-combat-action="changeProposal">Change</button><button type="button" class="wi-secondary-action" data-wi-combat-action="disableInstinct" data-actor-uuid="${escape(proposal.actorUuid)}">Disable for this Combat</button></div>
  </aside>`;
}

function resolutionRows(value: NonNullable<CombatWorkflowRecord["resolution"]>, record: CombatWorkflowRecord): string {
  if (value.mobDamage) {
    const mob = value.mobDamage.result;
    return `<dt>Damage Sources</dt><dd>${value.actorBaseDamage} base + ${value.weaponEffectiveDamage} weapon + ${value.weaponWearSpent} Wear + ${value.hitsRemaining} Hits</dd>
      <dt>General Protection</dt><dd>${value.actorBaseSoak} monster Soak + ${value.weaponShieldArmor ?? 0} Shield = ${value.defenderSoak}</dd>
      <dt>Damage Result</dt><dd>${value.rawDamage} raw; ${value.finalDamage} final</dd>
      <dt>Casualties</dt><dd>${mob.baseCasualties} base${mob.areaDiceCount ? ` + ${mob.areaDiceCount}d6 Area (${mob.areaRolls.join(", ")})` : ""} = ${mob.bodiesKilled}; Bodies ${mob.previousBodies} → ${mob.remainingBodies}</dd>
      <dt>Scale</dt><dd>${label(mob.previousScale)} → ${label(mob.scale)}${mob.routRequired ? "; Rout required" : ""}</dd>
      <dt>Injury</dt><dd>Mob casualties replace Injury; no anatomy was selected.</dd>`;
  }
  return `<dt>Damage Sources</dt><dd>${value.actorBaseDamage} base + ${value.weaponEffectiveDamage} weapon + ${value.weaponWearSpent} Wear + ${value.hitsRemaining} Hits</dd>
    <dt>Armor at ${label(value.finalLocation!)}</dt><dd>${value.armorAtFinalLocation.map((item) => `${escape(item.armorName)} ${item.effectiveArmor}`).join(", ") || "None"}</dd>
    <dt>Soak</dt><dd>${value.actorBaseSoak} base + ${value.armorEffectiveSoak} armor + ${value.armorWearSoak} Wear = ${value.defenderSoak}</dd>
    <dt>Damage Result</dt><dd>${value.rawDamage} raw; ${value.finalDamage} final (${label(value.severity)})</dd>
    <dt>Armor Rolls</dt><dd>${value.armorWearRolls.join(", ") || "None"}</dd>
    ${value.injury ? `<dt>Injury</dt><dd><button type="button" class="wi-injury-link" data-wi-injury-uuid="${escape(value.injuryItemUuid ?? "")}"><i class="fa-solid fa-bone" aria-hidden="true"></i> ${escape(value.injury.name)}</button> — ${escape(value.injury.specificLocationLabel)}; ${escape(value.injury.effect)}</dd>` : `<dt>Injury</dt><dd>Deflected; none created</dd>`}
    <dt>Applied Conditions</dt><dd>${value.appliedConditions.map((item) => `${label(item.id)} ${item.rating}${item.location ? ` (${label(item.location)})` : ""}`).join(", ") || "None"}</dd>
    <dt>Remaining Durability</dt><dd>Weapon ${record.actingAttacker ? escape((record.actingAttacker === "initiator" ? record.initiator : record.opposition).weaponName ?? "Unarmed") : "—"}: ${value.weaponRemainingDurability ?? "—"}; Armor ${value.armorRemainingDurability.map((item) => `${escape(item.armorItemName ?? value.armorAtFinalLocation.find((armor) => armor.armorItemId === item.armorItemId)?.armorName ?? "Armor")}: ${item.remaining}`).join(", ") || "—"}</dd>`;
}

function check(value: CombatWorkflowRecord["initiatorCheck"]): string { return `${value.roll} / ${value.modifiedTarget}% — ${signed(value.hits)} Hits (${label(value.outcome)})`; }
function modifiedMark(record: CombatWorkflowRecord, role: CombatParticipantRole): string { return record.checkEdits?.[role] ? " *" : ""; }
function signed(value: number): string { return value >= 0 ? `+${value}` : String(value); }
function maneuverLabels(values: readonly string[] | undefined, fallback: string): string { return (values?.length ? values : [fallback]).map(label).join(" + "); }
function label(value: string): string { return escape(value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())); }
function escape(value: string): string {
  if (typeof foundry !== "undefined" && foundry.utils?.escapeHTML) return foundry.utils.escapeHTML(value);
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}
