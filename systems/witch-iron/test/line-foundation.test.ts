import assert from "node:assert/strict";
import test from "node:test";
import type { CampaignStateV1, LineStateV1, WitchIronCommand } from "@witch-iron/contracts";
import { emptyCampaignState } from "../src/campaign-state.ts";
import { executeLineCommand, type LineCommandEnvironment } from "../src/line-commands.ts";
import { buildLineDashboard, confirmedLineageIds, emptyLineState, normalizeLineState, previewBackfill } from "../src/line-state.ts";

function actorWith(state = emptyLineState("line-1", ["player"])) {
  const actor: any = {
    documentName: "Actor", type: "line", uuid: "Actor.line", name: "Harrow Line", system: { state: structuredClone(state) },
    testUserPermission: (user: any) => (typeof user === "string" ? user : user.id) === "player",
    async update(changes: any) { this.system.state = structuredClone(changes["system.state"]); },
  };
  return actor;
}
function harness(actor = actorWith(), represented = { id: "gm", isGM: true }, campaign: CampaignStateV1 = { ...emptyCampaignState("campaign-1"), year: 12, season: "autumn", phase: "betweenAdventures", needsConfiguration: false }) {
  let id = 0;
  const env: LineCommandEnvironment = {
    user: () => represented, activeGmId: () => "gm", resolveActor: async () => actor,
    createActor: async () => actor, listActors: () => [actor], hasUser: () => true, campaign: () => campaign, createId: () => `id-${++id}`, now: () => 1000 + id, emit: () => {},
  };
  return { actor, env };
}
async function run(h: ReturnType<typeof harness>, command: WitchIronCommand) { return executeLineCommand(command as any, h.env); }

test("Line setup preserves allocation history while collapsing derived unlocks", async () => {
  const h = harness();
  const first = await run(h, { type: "line.setup.addAllocation", commandId: "a1", lineActorUuid: h.actor.uuid, expectedRevision: 0, userId: "player", lineageIds: ["veteran", "witch"] });
  assert.equal(first.ok, true); assert.equal(h.actor.system.state.revision, 1);
  assert.equal(Object.isFrozen(first.events[0]), true);
  assert.equal(Object.isFrozen(first.events[0]?.payload), true);
  const second = await run(h, { type: "line.setup.addAllocation", commandId: "a2", lineActorUuid: h.actor.uuid, expectedRevision: 1, userId: "player2", lineageIds: ["witch", "shadow"] });
  assert.equal(second.ok, true); assert.equal(h.actor.system.state.setup.allocations.length, 2);
  assert.deepEqual(new Set(confirmedLineageIds(h.actor.system.state)), new Set(["veteran", "witch", "shadow"]));
  assert.ok(h.actor.system.state.projects.regiment); assert.ok(h.actor.system.state.projects.coven);
  const invalid = await run(h, { type: "line.setup.addAllocation", commandId: "a3", lineActorUuid: h.actor.uuid, expectedRevision: 2, userId: "x", lineageIds: ["witch", "witch"] });
  assert.equal(invalid.ok, false); assert.equal(h.actor.system.state.revision, 2);
});

test("owner proposals remain advisory until active-GM confirmation", async () => {
  const h = harness(actorWith(), { id: "player", isGM: false });
  const proposed = await run(h, { type: "line.lineage.proposeUnlock", commandId: "p1", lineActorUuid: h.actor.uuid, expectedRevision: 0, lineageId: "academic", note: "Published the map" });
  assert.equal(proposed.ok, true); assert.deepEqual(confirmedLineageIds(h.actor.system.state), []);
  h.env.user = () => ({ id: "gm", isGM: true });
  const proposalId = h.actor.system.state.unlockedLineages[0].unlockId;
  const confirmed = await run(h, { type: "line.lineage.confirmUnlock", commandId: "c1", lineActorUuid: h.actor.uuid, expectedRevision: 1, lineageId: "academic", proposalId, note: "Attested" });
  assert.equal(confirmed.ok, true); assert.deepEqual(confirmedLineageIds(h.actor.system.state), ["academic"]);
  assert.deepEqual(h.actor.system.state.projects.university, { projectId: "university", rating: 0, progress: 0, contributions: [] });
});

test("Project contributions advance exactly once and never mutate silver or XP fields", async () => {
  const state = emptyLineState("line-1", ["player"]);
  state.unlockedLineages.push({ unlockId: "u", lineageId: "witch", status: "confirmed", sourceType: "setup", confirmedByUserId: "gm", timestamp: 1 });
  state.projects.coven = { projectId: "coven", rating: 2, progress: 2, contributions: [] };
  (state as any).silver = 999; (state as any).xp = 7;
  const h = harness(actorWith(state));
  const command = { type: "line.project.recordContribution" as const, commandId: "work-1", lineActorUuid: h.actor.uuid, expectedRevision: 0, projectId: "coven" as const, reportedSilverPaid: 4_000 };
  const result = await run(h, command);
  assert.equal(result.ok, true); assert.equal(h.actor.system.state.projects.coven.rating, 3); assert.equal(h.actor.system.state.projects.coven.progress, 0);
  assert.equal(h.actor.system.state.silver, 999); assert.equal(h.actor.system.state.xp, 7);
  const replay = await run(h, command); assert.equal(replay.ok, true); assert.equal(h.actor.system.state.revision, 1); assert.equal(h.actor.system.state.projects.coven.contributions.length, 1);
});

test("resources, member lifecycle, relationships, and Elder entitlement fail closed", async () => {
  const h = harness();
  assert.equal((await run(h, { type: "line.heirs.correct", commandId: "h1", lineActorUuid: h.actor.uuid, expectedRevision: 0, heirs: 6, reason: "bad" })).ok, false);
  assert.equal((await run(h, { type: "line.member.add", commandId: "m1", lineActorUuid: h.actor.uuid, expectedRevision: 0, displayName: "Iven", lifecycle: "active", tier: 4 })).ok, true);
  assert.equal((await run(h, { type: "line.member.add", commandId: "m2", lineActorUuid: h.actor.uuid, expectedRevision: 1, displayName: "Mara", lifecycle: "active" })).ok, false);
  const memberId = h.actor.system.state.members[0].memberId;
  assert.equal((await run(h, { type: "line.member.transition", commandId: "m3", lineActorUuid: h.actor.uuid, expectedRevision: 1, memberId, lifecycle: "retired", reason: "Retired" })).ok, true);
  assert.equal((await run(h, { type: "line.elder.register", commandId: "e1", lineActorUuid: h.actor.uuid, expectedRevision: 2, memberId, tier: 4 })).ok, true);
  const elderId = h.actor.system.state.elders[0].elderId;
  assert.equal((await run(h, { type: "line.elder.recordAnnualUse", commandId: "e2", lineActorUuid: h.actor.uuid, expectedRevision: 3, elderId, purpose: "Aid" })).ok, true);
  assert.equal(h.actor.system.state.annualElderUses[0].quality, "professional");
  assert.equal((await run(h, { type: "line.elder.recordAnnualUse", commandId: "e3", lineActorUuid: h.actor.uuid, expectedRevision: 4, elderId })).ok, false);
});

test("Backfill, dashboard privacy, frozen views, and malformed recovery are authoritative", () => {
  const state = emptyLineState("line-1", ["player"]);
  state.unlockedLineages.push(
    { unlockId: "v", lineageId: "veteran", status: "confirmed", sourceType: "setup", confirmedByUserId: "gm", timestamp: 1, gmAuditNote: "secret" },
    { unlockId: "w", lineageId: "witch", status: "confirmed", sourceType: "setup", confirmedByUserId: "gm", timestamp: 1 },
  );
  state.projects.regiment = { projectId: "regiment", rating: 3, progress: 0, contributions: [] };
  state.projects.coven = { projectId: "coven", rating: 5, progress: 0, contributions: [] };
  state.heirs = 1;
  assert.equal(previewBackfill(state, ["veteran", "witch"]), 5);
  const actor = actorWith(state); const campaign = { ...emptyCampaignState("campaign"), year: 12, season: "winter" as const, phase: "betweenAdventures" as const };
  const dashboard = buildLineDashboard(actor, campaign, { id: "player", isGM: false } as any);
  assert.equal((dashboard.state.unlockedLineages[0] as any).gmAuditNote, undefined);
  assert.equal(Object.isFrozen(dashboard), true); assert.equal(Object.isFrozen(dashboard.state), true);
  const malformed = normalizeLineState({ schemaVersion: 1, lineId: "bad", heirs: 99 }, "fallback");
  assert.equal(malformed.needsConfiguration, true); assert.equal(malformed.heirs, 0); assert.ok(malformed.legacyUnmapped);
});

test("Line creation is owner-validated and idempotent without duplicate Actors", async () => {
  const actors: any[] = []; let creates = 0; let ids = 0; let frozenTransport = true;
  const env: LineCommandEnvironment = {
    user: () => ({ id: "gm", isGM: true }), activeGmId: () => "gm", resolveActor: async () => null,
    listActors: () => actors, hasUser: (id) => ["player", "player2"].includes(id),
    createActor: async (data: any) => {
      creates += 1;
      frozenTransport = Object.isFrozen(data.system.state.events[0]) || Object.isFrozen(data.system.state.events[0]?.payload);
      const actor: any = { documentName: "Actor", type: "line", uuid: `Actor.${creates}`, name: data.name, system: structuredClone(data.system), testUserPermission: () => false, async update() {} };
      actors.push(actor); return actor;
    },
    campaign: () => emptyCampaignState("campaign"), createId: () => `id-${++ids}`, now: () => 100, emit: () => {},
  };
  const command = { type: "line.create" as const, commandId: "create-1", name: "Harrow Line", ownerUserIds: ["player", "player2", "player"] };
  const first = await executeLineCommand(command, env);
  assert.equal(first.ok, true); assert.equal(creates, 1); assert.equal(frozenTransport, false); assert.deepEqual(actors[0].system.state.ownerUserIds, ["player", "player2"]);
  const replay = await executeLineCommand(command, env);
  assert.equal(replay.ok, true); assert.equal(creates, 1);
  const conflict = await executeLineCommand({ ...command, name: "Changed" }, env);
  assert.equal(conflict.ok, false); assert.match(conflict.error!, /COMMAND_ID_CONFLICT/);
  const unknownOwner = await executeLineCommand({ ...command, commandId: "create-2", ownerUserIds: ["missing"] }, env);
  assert.equal(unknownOwner.ok, false); assert.equal(creates, 1);
});

test("rejected Line commands create no receipt, event, or revision and owner routes stay permissioned", async () => {
  const h = harness(actorWith(), { id: "stranger", isGM: false });
  const denied = await run(h, { type: "line.lineage.proposeUnlock", commandId: "no", lineActorUuid: h.actor.uuid, expectedRevision: 0, lineageId: "academic" });
  assert.equal(denied.ok, false); assert.equal(h.actor.system.state.revision, 0); assert.equal(h.actor.system.state.receipts.length, 0);
  h.env.user = () => ({ id: "player", isGM: false });
  const badAllocation = await run(h, { type: "line.setup.addAllocation", commandId: "allocation", lineActorUuid: h.actor.uuid, expectedRevision: 0, userId: "someone-else", lineageIds: ["witch", "veteran"] });
  assert.equal(badAllocation.ok, false); assert.equal(h.actor.system.state.receipts.length, 0);
  const legacy = await run(h, { type: "line.legacy.spend", commandId: "spend", lineActorUuid: h.actor.uuid, expectedRevision: 0, spendId: "gain-heir" });
  assert.equal(legacy.ok, false); assert.match(legacy.error!, /ACTIVE_GM_REQUIRED/);
  h.env.user = () => ({ id: "gm", isGM: true });
  const deferred = await run(h, { type: "line.legacy.spend", commandId: "spend-gm", lineActorUuid: h.actor.uuid, expectedRevision: 0, spendId: "gain-heir" });
  assert.equal(deferred.ok, false); assert.match(deferred.error!, /LEGACY_CONSUMER_NOT_IMPLEMENTED/); assert.equal(h.actor.system.state.receipts.length, 0);
});

test("setup reopen, unknown relationships, and unconfigured Elder use retain explicit audit state", async () => {
  const h = harness();
  await run(h, { type: "line.setup.addAllocation", commandId: "s1", lineActorUuid: h.actor.uuid, expectedRevision: 0, userId: "player", lineageIds: ["witch", "veteran"] });
  await run(h, { type: "line.setup.complete", commandId: "s2", lineActorUuid: h.actor.uuid, expectedRevision: 1 });
  assert.equal(h.actor.system.state.setup.status, "complete");
  const closed = await run(h, { type: "line.setup.addAllocation", commandId: "s-closed", lineActorUuid: h.actor.uuid, expectedRevision: 2, userId: "player", lineageIds: ["shadow", "workhorse"] });
  assert.equal(closed.ok, false); assert.match(closed.error!, /LINE_SETUP_COMPLETE_REOPEN_REQUIRED/); assert.equal(h.actor.system.state.revision, 2);
  await run(h, { type: "line.setup.reopen", commandId: "s3", lineActorUuid: h.actor.uuid, expectedRevision: 2, reason: "Late player" });
  assert.equal(h.actor.system.state.setup.status, "inProgress");
  await run(h, { type: "line.member.add", commandId: "ma", lineActorUuid: h.actor.uuid, expectedRevision: 3, displayName: "A", lifecycle: "retired", tier: 3 });
  await run(h, { type: "line.member.add", commandId: "mb", lineActorUuid: h.actor.uuid, expectedRevision: 4, displayName: "B", lifecycle: "missing" });
  const [a, b] = h.actor.system.state.members;
  const relationship = await run(h, { type: "line.relationship.add", commandId: "r1", lineActorUuid: h.actor.uuid, expectedRevision: 5, fromMemberId: a.memberId, toMemberId: b.memberId, kind: "unknownBlood" });
  assert.equal(relationship.ok, true); assert.equal(h.actor.system.state.relationships[0].kind, "unknownBlood");
  await run(h, { type: "line.elder.register", commandId: "er", lineActorUuid: h.actor.uuid, expectedRevision: 6, memberId: a.memberId, tier: 3 });
  h.env.campaign = () => emptyCampaignState("unconfigured");
  const use = await run(h, { type: "line.elder.recordAnnualUse", commandId: "eu", lineActorUuid: h.actor.uuid, expectedRevision: 7, elderId: h.actor.system.state.elders[0].elderId });
  assert.equal(use.ok, false); assert.match(use.error!, /CAMPAIGN_YEAR_UNCONFIGURED/); assert.equal(h.actor.system.state.revision, 7);
});
