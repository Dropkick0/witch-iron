import assert from "node:assert/strict";
import test from "node:test";
import type { CampaignStateV1 } from "@witch-iron/contracts";
import { emptyCampaignState, executeCampaignCommand, migrateCampaignStateV1, normalizeCampaignState } from "../src/campaign-state.ts";

function harness(initial: CampaignStateV1 = emptyCampaignState("campaign-1")) {
  let state = structuredClone(initial); let ids = 0;
  const events: unknown[] = [];
  const env = {
    user: () => ({ id: "gm", isGM: true }), activeGmId: () => "gm", read: () => state,
    write: async (next: CampaignStateV1) => { state = structuredClone(next); },
    createId: () => `id-${++ids}`, now: () => 1000 + ids, emit: (event: unknown) => events.push(event),
  };
  return { env, state: () => state, events };
}

test("Campaign configuration is revisioned, audited, and idempotent", async () => {
  const h = harness();
  const command = { type: "campaign.configure" as const, commandId: "configure-1", expectedRevision: 0, year: 12, season: "autumn" as const, phase: "betweenAdventures" as const, note: "Campaign begins" };
  const first = await executeCampaignCommand(command, h.env);
  assert.equal(first.ok, true); assert.equal(h.state().revision, 1); assert.equal(h.state().year, 12);
  assert.equal(h.state().receipts.length, 1); assert.equal(h.state().events.length, 1);
  const replay = await executeCampaignCommand(command, h.env);
  assert.equal(replay.ok, true); assert.equal(h.state().revision, 1); assert.equal(h.state().events.length, 1);
  const conflict = await executeCampaignCommand({ ...command, year: 13 }, h.env);
  assert.equal(conflict.ok, false); assert.match(conflict.error!, /COMMAND_ID_CONFLICT/);
});

test("clock corrections change only Campaign time and reject stale or unauthorized calls", async () => {
  const configured = { ...emptyCampaignState("campaign-1"), revision: 3, year: 12, season: "autumn" as const, phase: "betweenAdventures" as const, needsConfiguration: false };
  const h = harness(configured);
  const result = await executeCampaignCommand({ type: "campaign.correctClock", commandId: "clock-1", expectedRevision: 3, year: 12, season: "winter", phase: "betweenAdventures", reason: "Correct calendar" }, h.env);
  assert.equal(result.ok, true); assert.deepEqual({ year: h.state().year, season: h.state().season, revision: h.state().revision }, { year: 12, season: "winter", revision: 4 });
  const stale = await executeCampaignCommand({ type: "campaign.correctClock", commandId: "clock-2", expectedRevision: 3, year: 13, season: "spring", phase: "activeAdventure", reason: "Advance" }, h.env);
  assert.equal(stale.ok, false); assert.match(stale.error!, /STALE_REVISION/);
  const unauthorized = await executeCampaignCommand({ type: "campaign.correctClock", commandId: "clock-3", expectedRevision: 4, year: 13, season: "spring", phase: "activeAdventure", reason: "Advance" }, { ...h.env, user: () => ({ id: "player", isGM: false }) });
  assert.equal(unauthorized.ok, false); assert.equal(h.state().revision, 4);
});

test("malformed Campaign state fails closed without inventing time", () => {
  const state = normalizeCampaignState({ schemaVersion: 1, campaignId: "old", year: "twelve", season: "monsoon" });
  assert.equal(state.year, null); assert.equal(state.season, null); assert.equal(state.phase, "unconfigured");
  assert.equal(state.needsConfiguration, true); assert.ok(state.legacyUnmapped);
});

test("Campaign schema 1 migrates at the start of its known Season without rewriting history", () => {
  const receipts = [{ commandId: "old", commandHash: "hash", commandType: "campaign.configure", previousRevision: 0, resultingRevision: 1, status: "completed" as const, createdAt: 1, eventIds: [] }];
  const migrated = migrateCampaignStateV1({ schemaVersion: 1, campaignId: "old", revision: 7, year: 12, season: "autumn", phase: "betweenAdventures", receipts, events: [] });
  assert.equal(migrated.schemaVersion, 2); assert.equal(migrated.revision, 7);
  assert.equal(migrated.worldTime?.instant.precision, "season"); assert.equal(migrated.worldTime?.instant.season, "autumn");
  assert.deepEqual(migrated.receipts, receipts); assert.deepEqual(migrated.travelWorkflows, []); assert.deepEqual(migrated.activeStorms, []);
});
