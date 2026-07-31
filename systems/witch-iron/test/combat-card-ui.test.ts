import assert from "node:assert/strict";
import test from "node:test";
import type { CombatWorkflowRecord } from "@witch-iron/contracts";

Object.assign(globalThis, { foundry: { utils: { escapeHTML: (value: string) => value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!) } } });
const { renderCombatWorkflowCard } = await import("../src/chat/combat-card.ts");

const check = { target: 60, modifiedTarget: 60, originalRoll: 21, roll: 21, reversed: false, naturalHits: 2, hits: 2, outcome: "success" as const };
function workflow(status: CombatWorkflowRecord["status"]): CombatWorkflowRecord {
  return {
    schemaVersion: 1, workflowId: "workflow-1", revision: 5, status,
    createdByUserId: "user-1", createdAt: "now", updatedAt: "now",
    initiator: { role: "initiator", actorUuid: "Actor.initiator", actorName: "Ada <Blade>", statId: "muscle", weaponName: "Sword & Buckler" },
    opposition: { role: "opposition", actorUuid: "Actor.opposition", actorName: "Iron Warden", statId: "score", weaponName: "Axe" },
    initiatorCheck: check, oppositionCheck: check,
    quarrel: { initiator: check, opposition: check, netHits: 4, outcome: "victory" },
    actingAttacker: "initiator", actingDefender: "opposition", availableHits: 4,
    ...(status === "awaitingAdjustment" ? { location: { initial: "torso" } } : {}),
  };
}

test("defender and attacker phases open the dedicated anatomical dialog with exact phase bars", () => {
  const defender = renderCombatWorkflowCard(workflow("awaitingLocation"));
  assert.match(defender, /DEFENDER CHOOSES THE INITIAL HIT LOCATION/);
  assert.match(defender, /data-mode="initial"/);
  assert.doesNotMatch(defender, /data-mode="adjustment"/);
  assert.match(defender, /data-wi-combat-action="openLocation"/);
  assert.match(defender, />[^<]*Choose Hit Location</);
  assert.doesNotMatch(defender, /data-wi-anatomical-selector/);
  const attacker = renderCombatWorkflowCard(workflow("awaitingAdjustment"));
  assert.match(attacker, /ATTACKER ADJUSTS THE HIT LOCATION/);
  assert.match(attacker, /data-mode="adjustment"/);
  assert.doesNotMatch(attacker, /data-mode="initial"/);
  assert.match(attacker, />[^<]*Adjust Hit Location</);
  assert.match(attacker, /Hits Remaining/);
});

test("role reversal uses structured acting roles for the decision surface", () => {
  const value = workflow("awaitingAdjustment"); value.actingAttacker = "opposition"; value.actingDefender = "initiator";
  const html = renderCombatWorkflowCard(value);
  assert.match(html, /data-mode="adjustment"[\s\S]*?<strong>Iron Warden<\/strong>/);
});

test("combat card presents actor portraits and roll summaries without relying on names for identity", () => {
  const html = renderCombatWorkflowCard(workflow("awaitingLocation"));
  assert.equal((html.match(/data-wi-participant-portrait/g) ?? []).length, 2);
  assert.match(html, /data-actor-uuid="Actor\.initiator"/);
  assert.match(html, /data-actor-uuid="Actor\.opposition"/);
  assert.match(html, /21 \/ 60%/);
  assert.match(html, /\+2<\/b> Hits/);
  assert.equal((html.match(/data-wi-check-role=/g) ?? []).length, 4);
  assert.match(html, /Natural \+2 · \+Hits \+0/);
  assert.match(html, /<strong>Right-Click to Modify Roll<\/strong>/);
  assert.doesNotMatch(html, /data-wi-combat-action="editCheck"/);
  assert.doesNotMatch(html, /type="number"/);
});

test("combat card presents Token identity first and Actor identity second when they differ", () => {
  const value = workflow("awaitingResponse");
  value.opposition.tokenName = "North Gate Sentinel";
  value.opposition.actorName = "Iron Warden";
  const html = renderCombatWorkflowCard(value);
  assert.match(html, /<strong>North Gate Sentinel<\/strong>\s*<small>Iron Warden<\/small>/);
  assert.match(html, /tabindex="-1"/);
});

test("active card controls carry the current revision and user-authored text is escaped", () => {
  const value = workflow("awaitingLocation"); value.cost = { required: true, note: "Lose <the blade> & flee" };
  const html = renderCombatWorkflowCard(value);
  assert.match(html, /data-expected-revision="5"/);
  assert.match(html, /Ada &lt;Blade&gt;/);
  assert.match(html, /Sword &amp; Buckler/);
  assert.match(html, /Lose &lt;the blade&gt; &amp; flee/);
  assert.doesNotMatch(html, /style=/);
  assert.match(html.trim(), /^<article\b[\s\S]*<\/article>$/);
});

test("a compensated resolution exposes an explicit safe retry instead of appearing to roll forever", () => {
  const value = workflow("readyToResolve");
  value.error = { code: "resolution-failed", message: "Repair <required>", occurredAt: "now", compensationSucceeded: true };
  value.resolutionReceipt = { commandId: "original-resolution-command", armorWearRolls: [], specificLocationRoll: 10, quantityRolls: [] };
  const html = renderCombatWorkflowCard(value);
  assert.match(html, /Resolution paused safely/);
  assert.match(html, /Repair &lt;required&gt;/);
  assert.match(html, /data-wi-combat-action="resolve"/);
  assert.match(html, />Retry Resolution</);
  assert.doesNotMatch(html, /Rolling Armor Wear and resolving damage/);
});

test("Battle Wear exposes one dominant action and advances dominance after one commitment", () => {
  const value = workflow("awaitingBattleWear");
  value.location = { initial: "torso", path: ["torso"], final: "torso", hitsSpent: 0, hitsRemaining: 4 };
  let html = renderCombatWorkflowCard(value);
  assert.equal((html.match(/class="wi-primary-action"/g) ?? []).length, 1);
  assert.match(html, /Location<\/b> Torso/);
  assert.match(html, /type="range"[^>]*data-wi-weapon-wear/);
  assert.match(html, /data-wi-base-damage/);
  assert.match(html, /data-wi-base-soak/);
  assert.match(html, /data-wi-armor-dice/);
  assert.doesNotMatch(html, /<span class="sr-only">Weapon Battle Wear<\/span>/);
  assert.match(html, /aria-label="Weapon Battle Wear"/);
  value.battleWear = { attacker: { role: "attacker", weaponWear: 0, committedByUserId: "user-1" } };
  html = renderCombatWorkflowCard(value);
  assert.equal((html.match(/class="wi-primary-action"/g) ?? []).length, 1);
  assert.match(html, /data-wi-combat-action="commitDefenderWear"/);
  assert.match(html, /Commit &amp; Resolve/);
  assert.doesNotMatch(html, /Armor d6 Rolls/);
});

test("modified Checks are visibly marked in every summary", () => {
  const value = workflow("awaitingLocation");
  value.checkEdits = { initiator: { originalCheck: structuredClone(check), luckSpent: 0, luckModifier: 0, hitModifier: 1, rerolls: 0, updatedByUserId: "user-1" } };
  const html = renderCombatWorkflowCard(value);
  assert.match(html, /21<\/b>\*/);
  assert.match(html, /\* Modified/);
});

test("Combat Record uses readable equipment names instead of internal Item IDs", () => {
  const value = workflow("resolved");
  value.location = { initial: "torso", path: ["torso"], final: "torso", hitsSpent: 0, hitsRemaining: 4 };
  value.battleWear = { attacker: { role: "attacker", weaponWear: 1, committedByUserId: "user-1" }, defender: { role: "defender", committedByUserId: "user-2", armorWearAllocations: [{ armorItemId: "opaque-id", armorItemName: "Iron Coat", amount: 1 }] } };
  const html = renderCombatWorkflowCard(value);
  assert.match(html, /Iron Coat: 1/);
  assert.doesNotMatch(html, /opaque-id/);
  assert.match(html, /Opposed Checks/);
  assert.match(html, /Battle Wear/);
});

test("resolved combat surfaces a clickable Injury above the collapsed Combat Record", () => {
  const value = workflow("resolved");
  value.location = { initial: "leftArm", path: ["leftArm"], final: "leftArm", hitsSpent: 0, hitsRemaining: 4 };
  value.resolution = {
    finalLocation: "leftArm", finalDamage: 5, severity: "major", injuryItemUuid: "Actor.opposition.Item.injury-1",
    injury: { name: "Torn Artery", specificLocationLabel: "Left Forearm", effect: "Bleed 3", appliedConditions: [] },
    armorAtFinalLocation: [], armorWearAllocations: [], armorWearRolls: [], appliedConditions: [], armorRemainingDurability: [],
  } as any;
  const html = renderCombatWorkflowCard(value);
  assert.match(html, /wi-combat-injury-result/);
  assert.match(html, /data-wi-injury-uuid="Actor\.opposition\.Item\.injury-1"/);
  assert.match(html, /Torn Artery/);
  assert.match(html, /Left Forearm · Bleed 3/);
  assert.ok(html.indexOf("wi-combat-injury-result") < html.indexOf("Combat Record"));
});

test("a Cover terminal result takes precedence over stale avoidance display data", () => {
  const value = workflow("blockedByCover");
  value.avoidance = { avoidedBy: "opposition", maneuver: "dodge", netHits: -1 } as any;
  value.blockedByCover = { finalLocation: "torso" } as any;
  const html = renderCombatWorkflowCard(value);
  assert.match(html, /COVER BLOCKED THE INJURY/);
  assert.match(html, /Cover Blocked the Injury/);
  assert.doesNotMatch(html, /ATTACK AVOIDED|Attack Avoided/);
});
