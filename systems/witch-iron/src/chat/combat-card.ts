import type { CombatParticipant, CombatParticipantRole, CombatWorkflowRecord } from "@witch-iron/contracts";

export function renderCombatWorkflowCard(record: CombatWorkflowRecord): string {
  const resolution = record.resolution;
  const participant = (value: CombatParticipant) => `<span data-actor-uuid="${escape(value.actorUuid)}">${escape(value.actorName)}</span>${value.weaponName ? ` — ${escape(value.weaponName)}` : " — Unarmed"}`;
  const location = record.location;
  const wear = record.battleWear;
  const controls = phaseControls(record);
  return `<article class="witch-iron chat-card combat-workflow-card" data-workflow-id="${escape(record.workflowId)}" data-revision="${record.revision}">
    <h2 class="wi-black-bar wi-combat-phase">${phaseBar(record)}</h2>
    <header class="wi-combat-header">${duel(record)}</header>
    ${activeContext(record, participant)}
    ${primaryOutcome(record)}
    ${controls}
    <details class="wi-combat-disclosure"><summary>Combat Record</summary><dl class="wi-combat-summary">
      <dt>Initiator Check</dt><dd>${check(record.initiatorCheck)}</dd>
      <dt>Opposition Check</dt><dd>${record.oppositionCheck ? check(record.oppositionCheck) : "Awaiting response"}</dd>
      ${record.quarrel ? `<dt>Quarrel</dt><dd>${escape(record.quarrel.outcome)}; ${signed(record.quarrel.netHits)} Net Hits</dd>` : ""}
      ${record.availableHits !== undefined ? `<dt>Available Hits</dt><dd>${record.availableHits}</dd>` : ""}
      ${record.actingAttacker ? `<dt>Acting Attacker</dt><dd>${participant(record.actingAttacker === "initiator" ? record.initiator : record.opposition)}</dd>` : ""}
      ${record.cost?.note ? `<dt>Victory at a Cost</dt><dd>${escape(record.cost.note)}</dd>` : ""}
      ${location?.initial ? `<dt>Initial Hit Location</dt><dd>${label(location.initial)}</dd>` : ""}
      ${location?.path ? `<dt>Adjustment Path</dt><dd>${location.path.map(label).join(" → ")}</dd><dt>Final Hit Location</dt><dd>${label(location.final ?? location.initial!)}</dd>` : ""}
      ${location?.hitsSpent !== undefined ? `<dt>Hits</dt><dd>${location.hitsSpent} spent; ${location.hitsRemaining} remaining</dd>` : ""}
      ${wear?.attacker ? `<dt>Weapon Wear</dt><dd>${wear.attacker.weaponWear}</dd>` : ""}
      ${wear?.defender ? `<dt>Armor Wear</dt><dd>${wear.defender.armorWearAllocations.map((value) => `${escape(value.armorItemId)}: ${value.amount}`).join(", ") || "0"}</dd>` : ""}
      ${resolution ? resolutionRows(resolution) : ""}
      ${record.cancellation ? `<dt>Cancelled</dt><dd>${record.cancellation.reason ? escape(record.cancellation.reason) : "No reason recorded"}</dd>` : ""}
      ${record.error ? `<dt>Resolution Error</dt><dd>${escape(record.error.message)}; compensation ${record.error.compensationSucceeded ? "succeeded" : "requires recovery"}</dd>` : ""}
    </dl></details>
  </article>`;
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
  return `<section class="wi-combat-duelist">
    <img src="icons/svg/mystery-man.svg" data-wi-participant-portrait data-actor-uuid="${escape(value.actorUuid)}" alt="Portrait of ${escape(value.actorName)}">
    <span class="wi-combat-role">${acting}</span>
    <strong>${escape(value.actorName)}</strong>
    <small>${value.weaponName ? escape(value.weaponName) : "Unarmed"}</small>
    ${result ? `<span class="wi-combat-roll"><b class="wi-number">${result.roll}</b> / ${result.modifiedTarget}% · <b class="wi-number">${signed(result.hits)}</b> Hits</span>` : `<span class="wi-combat-roll">Awaiting roll</span>`}
  </section>`;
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
    case "awaitingCost": return `<div class="wi-combat-controls"><label>Consequence <input data-wi-cost maxlength="1000" required></label><button type="button" class="wi-primary-action" data-wi-combat-action="recordCost" ${common}>Record Cost</button>${cancel}</div>`;
    case "awaitingLocation": return locationLauncher(record, "initial", common, cancel);
    case "awaitingAdjustment": return locationLauncher(record, "adjustment", common, cancel);
    case "awaitingBattleWear": {
      const attacker = record.battleWear?.attacker
        ? `<p class="wi-commitment-status">Attacker committed ${record.battleWear.attacker.weaponWear} Weapon Wear.</p>`
        : `<label>Weapon Wear <input type="number" min="0" step="1" value="0" data-wi-weapon-wear></label><button type="button" class="wi-primary-action" data-wi-combat-action="commitAttackerWear" ${common}>Commit Wear</button>`;
      const defender = record.battleWear?.defender
        ? `<p class="wi-commitment-status">Defender committed ${record.battleWear.defender.armorWearAllocations.reduce((sum, value) => sum + value.amount, 0)} Armor Wear.</p>`
        : `<div data-wi-armor-allocations></div><button type="button" class="${record.battleWear?.attacker ? "wi-primary-action" : "wi-secondary-action"}" data-wi-combat-action="commitDefenderWear" ${common}>Commit Wear</button>`;
      return `<div class="wi-combat-controls wi-battle-wear-controls"><section class="wi-wear-choice"><h3>Attacker · Weapon Wear</h3>${attacker}</section><section class="wi-wear-choice"><h3>Defender · Armor Wear</h3>${defender}</section>${cancel}</div>`;
    }
    case "readyToResolve": return `<div class="wi-combat-controls"><label>Armor d6 Rolls <input type="text" data-wi-armor-rolls placeholder="Blank for automatic rolls"></label><button type="button" class="wi-primary-action" data-wi-combat-action="resolve" ${common}>Resolve Combat</button>${cancel}</div>`;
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

function phaseBar(record: CombatWorkflowRecord): string {
  return ({
    awaitingResponse: "DEFENDER RESPONDS",
    awaitingCost: "VICTORY AT A COST",
    awaitingLocation: "DEFENDER CHOOSES THE INITIAL HIT LOCATION",
    awaitingAdjustment: "ATTACKER ADJUSTS THE HIT LOCATION",
    awaitingBattleWear: "COMBATANTS COMMIT BATTLE WEAR",
    readyToResolve: "GM RESOLVES COMBAT",
    resolved: "COMBAT RESOLVED",
    cancelled: "COMBAT CANCELLED",
  } as const)[record.status];
}

function primaryOutcome(record: CombatWorkflowRecord): string {
  if (!record.resolution) return "";
  const value = record.resolution;
  return `<section class="wi-combat-outcome" aria-label="Final combat result"><span>${label(value.finalLocation)}</span><strong class="wi-number">${value.finalDamage} Damage</strong><span>${label(value.severity)}</span></section>`;
}

function resolutionRows(value: NonNullable<CombatWorkflowRecord["resolution"]>): string {
  return `<dt>Damage Sources</dt><dd>${value.actorBaseDamage} base + ${value.weaponEffectiveDamage} weapon + ${value.weaponWearSpent} Wear + ${value.hitsRemaining} Hits</dd>
    <dt>Armor at ${label(value.finalLocation)}</dt><dd>${value.armorAtFinalLocation.map((item) => `${escape(item.armorName)} ${item.effectiveArmor}`).join(", ") || "None"}</dd>
    <dt>Soak</dt><dd>${value.actorBaseSoak} base + ${value.armorEffectiveSoak} armor + ${value.armorWearSoak} Wear = ${value.defenderSoak}</dd>
    <dt>Damage Result</dt><dd>${value.rawDamage} raw; ${value.finalDamage} final (${label(value.severity)})</dd>
    <dt>Armor Rolls</dt><dd>${value.armorWearRolls.join(", ") || "None"}</dd>
    ${value.injury ? `<dt>Injury</dt><dd>${escape(value.injury.name)} — ${escape(value.injury.specificLocationLabel)}; ${escape(value.injury.effect)}</dd>` : `<dt>Injury</dt><dd>Deflected; none created</dd>`}
    <dt>Applied Conditions</dt><dd>${value.appliedConditions.map((item) => `${label(item.id)} ${item.rating}${item.location ? ` (${label(item.location)})` : ""}`).join(", ") || "None"}</dd>
    <dt>Remaining Durability</dt><dd>Weapon ${value.weaponRemainingDurability ?? "—"}; Armor ${value.armorRemainingDurability.map((item) => `${escape(item.armorItemId)} ${item.remaining}`).join(", ") || "—"}</dd>`;
}

function check(value: CombatWorkflowRecord["initiatorCheck"]): string { return `${value.roll} / ${value.modifiedTarget}% — ${signed(value.hits)} Hits (${label(value.outcome)})`; }
function signed(value: number): string { return value >= 0 ? `+${value}` : String(value); }
function label(value: string): string { return escape(value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())); }
function escape(value: string): string {
  if (typeof foundry !== "undefined" && foundry.utils?.escapeHTML) return foundry.utils.escapeHTML(value);
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}
