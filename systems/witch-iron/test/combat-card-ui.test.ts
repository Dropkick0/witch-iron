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

test("Battle Wear exposes one dominant action and advances dominance after one commitment", () => {
  const value = workflow("awaitingBattleWear");
  value.location = { initial: "torso", path: ["torso"], final: "torso", hitsSpent: 0, hitsRemaining: 4 };
  let html = renderCombatWorkflowCard(value);
  assert.equal((html.match(/class="wi-primary-action"/g) ?? []).length, 1);
  assert.match(html, /Location<\/b> Torso/);
  value.battleWear = { attacker: { role: "attacker", weaponWear: 0, committedByUserId: "user-1" } };
  html = renderCombatWorkflowCard(value);
  assert.equal((html.match(/class="wi-primary-action"/g) ?? []).length, 1);
  assert.match(html, /data-wi-combat-action="commitDefenderWear"/);
});
