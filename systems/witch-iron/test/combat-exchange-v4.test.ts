import assert from "node:assert/strict";
import test from "node:test";
import type { CombatWorkflowRecord, WitchIronEvent } from "@witch-iron/contracts";
import { resolveCheck } from "@witch-iron/rules";
import { applyAreaBranchResponse, createDefenderBranches, defenderIdFor, deferAreaBranch, discoverAreaTargets, initialSharedCosts, normalizeHistoricalExchange, publicExchangeView, recalculateAreaBranch, responseBarrierSatisfied } from "../src/combat-exchange-v4.ts";
import { renderCombatWorkflowCard } from "../src/chat/combat-card.ts";

const targets = [
  { tokenUuid: "Scene.s.Token.a", tokenName: "North Guard", actorUuid: "Actor.guard", actorName: "Guard", hidden: false, actorKind: "individual" as const, minimumDistanceFeet: 5 },
  { tokenUuid: "Scene.s.Token.b", tokenName: "South Guard", actorUuid: "Actor.guard", actorName: "Guard", hidden: false, actorKind: "individual" as const, minimumDistanceFeet: 10 },
  { tokenUuid: "Scene.s.Token.secret", tokenName: "Hidden Guard", actorUuid: "Actor.secret", actorName: "Secret", hidden: true, actorKind: "individual" as const, minimumDistanceFeet: 7 },
];

test("Area discovery includes footprint boundary, sorts Tokens, preserves same-Actor branches, and fails closed", () => {
  const found = discoverAreaTargets({ center: { kind: "scenePoint", sceneUuid: "Scene.s", x: 10, y: 20 }, radiusFeet: 10, candidates: targets, viewerIsGM: true });
  assert.deepEqual(found.map((entry) => entry.tokenUuid), ["Scene.s.Token.a", "Scene.s.Token.b", "Scene.s.Token.secret"]);
  assert.equal(createDefenderBranches("wf", found)[0]!.defenderId === createDefenderBranches("wf", found)[1]!.defenderId, false);
  assert.throws(() => discoverAreaTargets({ center: { kind: "scenePoint", sceneUuid: "Scene.s", x: 0, y: 0 }, radiusFeet: 5, candidates: [...targets, targets[0]!], viewerIsGM: true }), /duplicate Token/);
  assert.throws(() => discoverAreaTargets({ center: { kind: "scenePoint", sceneUuid: "Scene.s", x: 0, y: 0 }, radiusFeet: 5, candidates: [{ ...targets[0]!, actorKind: "mob" }], viewerIsGM: false }), /ask the GM/);
  assert.throws(() => discoverAreaTargets({ center: { kind: "scenePoint", sceneUuid: "Scene.s", x: 0, y: 0 }, radiusFeet: 5, candidates: Array.from({ length: 257 }, (_, index) => ({ ...targets[0]!, tokenUuid: `Token.${index}`, minimumDistanceFeet: 0 })), viewerIsGM: true }), /256-Token/);
});

test("response barrier persists Deferred and distinguishes Area win, tie, and loss branches", () => {
  const branches = createDefenderBranches("wf", targets);
  const event = (id: string): WitchIronEvent => ({ id, type: id, timestamp: 1, payload: {} });
  const receipt = (id: string) => ({ commandId: id, commandHash: id, status: "completed" as const, resultRevision: 1, timestamp: 1 });
  branches[0] = applyAreaBranchResponse(branches[0]!, resolveCheck({ target: 80, roll: 31 }), resolveCheck({ target: 80, roll: 52 }), { maneuver: "dodge", hitModifier: 0, canCounterInjure: false }, receipt("a"), event("a"));
  branches[1] = applyAreaBranchResponse(branches[1]!, resolveCheck({ target: 80, roll: 31 }), resolveCheck({ target: 80, roll: 31 }), { maneuver: "melee", hitModifier: 0, canCounterInjure: true }, receipt("b"), event("b"));
  branches[2] = deferAreaBranch(branches[2]!, receipt("c"), event("c"));
  assert.equal(branches[0]!.quarrel!.signedNetHits, -2);
  assert.equal(branches[0]!.quarrel!.areaDamageReduction, 2);
  assert.equal(branches[0]!.status, "awaitingCoverReview");
  assert.equal(branches[1]!.status, "awaitingCost");
  assert.equal(responseBarrierSatisfied(branches), false);
  assert.equal(branches[2]!.responseState, "deferred");
});

test("Check correction recalculates only an uncommitted Area branch and preserves Area no-reversal semantics", () => {
  const receipt = { commandId: "r", commandHash: "r", status: "completed" as const, resultRevision: 1, timestamp: 1 };
  const event: WitchIronEvent = { id: "e", type: "response", timestamp: 1, payload: {} };
  const committed = applyAreaBranchResponse(createDefenderBranches("wf", targets)[0]!, resolveCheck({ target: 80, roll: 31 }),
    resolveCheck({ target: 80, roll: 62 }), { maneuver: "melee", hitModifier: 0, canCounterInjure: true }, receipt, event);
  const corrected = recalculateAreaBranch(committed, resolveCheck({ target: 50, roll: 61 }), resolveCheck({ target: 80, roll: 22 }));
  assert.ok(corrected.quarrel!.signedNetHits < 0);
  assert.equal(corrected.status, "awaitingCoverReview");
  assert.ok((corrected.quarrel!.areaDamageReduction ?? 0) > 0);
  assert.equal(corrected.response!.canCounterInjure, true);
  assert.equal(corrected.location!.final, "torso");
  const resolved = { ...corrected, status: "resolved" as const, resolution: {} as any };
  assert.throws(() => recalculateAreaBranch(resolved, resolveCheck({ target: 80, roll: 31 }), resolveCheck({ target: 80, roll: 22 })), /inverse authority/);
});

test("historical schemas 1–3 normalize in memory to one schema-4 branch without rewriting outcomes", () => {
  for (const schemaVersion of [1, 2, 3]) {
    const legacy = baseRecord() as CombatWorkflowRecord;
    (legacy as unknown as { schemaVersion: number }).schemaVersion = schemaVersion;
    legacy.status = "resolved";
    const before = structuredClone(legacy);
    const normalized = normalizeHistoricalExchange(legacy);
    assert.equal(normalized.schemaVersion, 4);
    assert.equal(normalized.targetPolicy?.id, "single");
    assert.equal(normalized.defenders?.length, 1);
    assert.equal(normalized.defenders?.[0]?.status, "resolved");
    assert.equal(normalized.opposition.actorName, legacy.opposition.actorName);
    assert.deepEqual(legacy, before, `schema ${schemaVersion} source was mutated`);
  }
});

test("viewer projection deeply freezes data and redacts hidden branches without leaking counts or identity", () => {
  const record = baseRecord();
  record.targetPolicy = { id: "weaponQuality.area", mode: "areaPoint", minimumTargets: 1, maximumTargets: 256, allowedTargetKinds: ["individual"], source: "weaponQuality", sourceQualityId: "area", rating: 2, radiusPerRatingFeet: 5, radiusFeet: 10, forcedGeneralLocation: "torso", damageOnLostQuarrel: true };
  record.sharedCosts = initialSharedCosts();
  record.defenders = createDefenderBranches(record.workflowId, targets);
  record.targetOrder = record.defenders.map((branch) => branch.defenderId);
  const player = publicExchangeView(record, { userId: "p", isGM: false, ownsActor: (uuid) => uuid === "Actor.guard", canObserveToken: (uuid) => !uuid.endsWith("secret") }) as any;
  assert.equal(player.defenders.length, 2);
  assert.equal(JSON.stringify(player).includes("Hidden Guard"), false);
  assert.equal(player.hiddenExchangeState, "Awaiting GM");
  assert.equal(Object.isFrozen(player), true);
  assert.equal(Object.isFrozen(player.defenders), true);
  const gm = publicExchangeView(record, { userId: "gm", isGM: true, ownsActor: () => true, canObserveToken: () => true }) as any;
  assert.equal(gm.defenders.length, 3);
});

test("server-rendered exchange HTML never bakes hidden Token identity or target counts into public chat", () => {
  const record = baseRecord();
  record.targetPolicy = { id: "weaponQuality.area", mode: "areaPoint", minimumTargets: 1, maximumTargets: 256, allowedTargetKinds: ["individual"], source: "weaponQuality", sourceQualityId: "area", rating: 2, radiusPerRatingFeet: 5, radiusFeet: 10, forcedGeneralLocation: "torso", damageOnLostQuarrel: true };
  record.sharedCosts = initialSharedCosts();
  record.defenders = createDefenderBranches(record.workflowId, targets);
  record.targetOrder = record.defenders.map((branch) => branch.defenderId);
  const html = renderCombatWorkflowCard(record);
  assert.equal(html.includes("Hidden Guard"), false);
  assert.equal(html.includes("Actor.secret"), false);
  assert.equal(html.includes(record.defenders[2]!.defenderId), false);
  assert.match(html, /Awaiting GM/);
  assert.match(html, /Responses required/);
  assert.doesNotMatch(html, /Responses \(3\)/);
});

test("defender identity is deterministic per workflow and Token", () => {
  assert.equal(defenderIdFor("wf", "Token.a"), defenderIdFor("wf", "Token.a"));
  assert.notEqual(defenderIdFor("wf", "Token.a"), defenderIdFor("wf", "Token.b"));
});

function baseRecord(): CombatWorkflowRecord {
  return {
    schemaVersion: 4, workflowId: "wf", revision: 1, status: "awaitingResponses", createdByUserId: "u",
    createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(),
    initiator: { role: "initiator", actorUuid: "Actor.attacker", actorName: "Attacker", tokenUuid: "Token.attacker", tokenName: "Bombardier", statId: "quickness" },
    opposition: { role: "opposition", actorUuid: "Actor.guard", actorName: "Guard", tokenUuid: "Scene.s.Token.a", tokenName: "North Guard", statId: "score" },
    attack: { mode: "ranged", maneuver: "standard", maneuvers: [], hitModifier: 0, area: true, areaRadiusFeet: 10 },
    initiatorCheck: resolveCheck({ target: 80, roll: 31 }),
  };
}
