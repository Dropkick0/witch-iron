import assert from "node:assert/strict";
import test from "node:test";
import type { CampaignStateV1, WorldCommand } from "@witch-iron/contracts";
import { emptyCampaignState } from "../src/campaign-state.ts";
import { executeWorldTimeCommand } from "../src/world-time-commands.ts";
import { seasonStart, worldTimeAt } from "../src/world-time.ts";

function harness(initial: CampaignStateV1 = emptyCampaignState("campaign-world")) {
  let state = structuredClone(initial); let id = 0; const emitted: unknown[] = [];
  const env = {
    user: () => ({ id: "gm", isGM: true }), activeGmId: () => "gm", read: () => state,
    write: async (value: CampaignStateV1) => { state = structuredClone(value); }, createId: () => `id-${++id}`,
    now: () => 1_000 + id, emit: (event: unknown) => emitted.push(event),
  };
  return { env, state: () => state, emitted };
}

test("World Time prepare and continue persist checkpoints, revisions, receipts, and exact clock", async () => {
  const h = harness();
  const prepare = { type: "campaign.time.prepareAdvance", schemaVersion: 1, commandId: "prepare", expectedRevision: 0, amount: 1, unit: "season" } as const;
  const prepared = await executeWorldTimeCommand(prepare, h.env);
  assert.equal(prepared.ok, true); assert.equal(h.state().revision, 1); assert.equal(h.state().worldTime?.revision, 1);
  const transaction = h.state().worldTime!.transactions[0]!;
  assert.equal(transaction.status, "awaitingInput"); assert.deepEqual(transaction.pendingCheckpointIds, ["season:campaign-world:1"]);
  assert.equal(transaction.preparedCampaignRevision, 0);
  assert.deepEqual(transaction.checkpointPlan, [{ checkpointId: "season:campaign-world:1", atTotalSeconds: 7_257_600 }]);
  assert.equal(h.state().worldTime?.instant.totalSeconds, 0);
  const continued = await executeWorldTimeCommand({ type: "campaign.time.continue", schemaVersion: 1, commandId: "continue", expectedRevision: 1, transactionId: transaction.transactionId }, h.env);
  assert.equal(continued.ok, true); assert.equal(h.state().revision, 2); assert.equal(h.state().worldTime?.instant.totalSeconds, 7_257_600);
  assert.equal(h.state().worldTime?.transactions[0]?.status, "completed"); assert.equal(h.state().events.length, 2); assert.equal(h.state().receipts.length, 2);
});

test("World Time commands are idempotent and command ID conflicts fail closed", async () => {
  const h = harness(); const command = { type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "same", expectedRevision: 0, amount: 1, unit: "minute" } as const;
  assert.equal((await executeWorldTimeCommand(command, h.env)).ok, true);
  assert.equal((await executeWorldTimeCommand(command, h.env)).ok, true); assert.equal(h.state().revision, 1);
  const conflict = await executeWorldTimeCommand({ ...command, amount: 2 }, h.env);
  assert.equal(conflict.ok, false); assert.match(conflict.error ?? "", /COMMAND_ID_CONFLICT/);
});

test("World Time correction requires the active GM, exact revision, valid instant, and audit reason", async () => {
  const h = harness(); const base = { type: "worldTime.correct", schemaVersion: 1, commandId: "correct", expectedRevision: 0, instant: worldTimeAt(12_345), reason: "Align the recorded clock" } as const;
  const denied = await executeWorldTimeCommand(base, { ...h.env, user: () => ({ id: "player", isGM: false }) });
  assert.equal(denied.ok, false); assert.equal(h.state().revision, 0);
  const noReason = await executeWorldTimeCommand({ ...base, reason: "" }, h.env);
  assert.equal(noReason.ok, false); assert.equal(h.state().revision, 0);
  assert.equal((await executeWorldTimeCommand(base, h.env)).ok, true); assert.equal(h.state().worldTime?.instant.totalSeconds, 12_345);
  const stale = await executeWorldTimeCommand({ ...base, commandId: "stale" }, h.env);
  assert.equal(stale.ok, false); assert.match(stale.error ?? "", /STALE_REVISION/);
});

test("an active World Time transaction prevents a second prepare and can be audited cancelled", async () => {
  const h = harness();
  await executeWorldTimeCommand({ type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "one", expectedRevision: 0, amount: 1, unit: "day" }, h.env);
  const blocked = await executeWorldTimeCommand({ type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "two", expectedRevision: 1, amount: 1, unit: "day" }, h.env);
  assert.equal(blocked.ok, false); assert.match(blocked.error ?? "", /ALREADY_ACTIVE/);
  const transactionId = h.state().worldTime!.transactions[0]!.transactionId;
  const cancelled = await executeWorldTimeCommand({ type: "worldTime.cancel", schemaVersion: 1, commandId: "cancel", expectedRevision: 1, transactionId, reason: "Journey was abandoned" }, h.env);
  assert.equal(cancelled.ok, true); assert.equal(h.state().worldTime?.transactions[0]?.status, "cancelled");
});

test("season-only precision fails closed for sub-Season advancement until explicitly configured", async () => {
  const initial = emptyCampaignState("campaign-world");
  initial.worldTime!.instant = seasonStart(2, "autumn", "season");
  initial.year = 2; initial.season = "autumn"; initial.phase = "betweenAdventures";
  const h = harness(initial);
  const rejected = await executeWorldTimeCommand({ type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "sub-season", expectedRevision: 0, amount: 1, unit: "day" }, h.env);
  assert.equal(rejected.ok, false); assert.match(rejected.error ?? "", /PRECISION_CONFIGURATION_REQUIRED/);
  const configured = await executeWorldTimeCommand({ type: "worldTime.configurePrecision", schemaVersion: 1, commandId: "precision", expectedRevision: 0, precision: "day", reason: "Campaign day is known" }, h.env);
  assert.equal(configured.ok, true); assert.equal(h.state().worldTime?.instant.precision, "day");
  const prepared = await executeWorldTimeCommand({ type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "sub-season-ok", expectedRevision: 1, amount: 1, unit: "day" }, h.env);
  assert.equal(prepared.ok, true);
});

test("a blocking provider checkpoint persists its input request without advancing time", async () => {
  const h = harness();
  await executeWorldTimeCommand({ type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "prepare-blocked", expectedRevision: 0, amount: 1, unit: "season" }, h.env);
  const transactionId = h.state().worldTime!.transactions[0]!.transactionId;
  const blocked = await executeWorldTimeCommand({ type: "worldTime.continue", schemaVersion: 1, commandId: "blocked", expectedRevision: 1, transactionId }, {
    ...h.env,
    processCheckpoint: async () => ({ completed: false, pendingLabels: ["Resolve a pending Disease night"] }),
  });
  assert.equal(blocked.ok, true);
  assert.equal(h.state().worldTime!.instant.totalSeconds, 0);
  assert.deepEqual(h.state().worldTime!.transactions[0]!.pendingCheckpointIds, ["season:campaign-world:1"]);
  assert.deepEqual(h.state().worldTime!.transactions[0]!.pendingInputLabels, ["Resolve a pending Disease night"]);
  assert.equal(h.state().worldTime!.resolutionRecords?.at(-1)?.status, "prepared");
});

test("checkpoint provider results are frozen into the transaction before the clock advances", async () => {
  const h = harness();
  await executeWorldTimeCommand({ type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "prepare-provider", expectedRevision: 0, amount: 1, unit: "season" }, h.env);
  const transactionId = h.state().worldTime!.transactions[0]!.transactionId;
  const continued = await executeWorldTimeCommand({ type: "worldTime.continue", schemaVersion: 1, commandId: "provider", expectedRevision: 1, transactionId, providerResolutionIds: ["Resolution.supplied"] }, {
    ...h.env,
    validateProviderResolution: async (resolutionId) => resolutionId === "Resolution.supplied",
    processCheckpoint: async ({ providerResolutionIds }) => ({ completed: true, resolutionIds: [...providerResolutionIds, "Resolution.automatic"] }),
  });
  assert.equal(continued.ok, true);
  assert.equal(h.state().worldTime!.instant.totalSeconds, 7_257_600);
  assert.deepEqual(h.state().worldTime!.transactions[0]!.completedCheckpointIds, ["season:campaign-world:1"]);
  assert.deepEqual(h.state().worldTime!.transactions[0]!.checkpointResolutionIds, ["Resolution.supplied", "Resolution.automatic"]);
});

test("unvalidated provider resolutions fail closed before a checkpoint mutates", async () => {
  const h = harness();
  await executeWorldTimeCommand({ type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "prepare-invalid-provider", expectedRevision: 0, amount: 1, unit: "hour" }, h.env);
  const transactionId = h.state().worldTime!.transactions[0]!.transactionId;
  const result = await executeWorldTimeCommand({ type: "worldTime.continue", schemaVersion: 1, commandId: "invalid-provider", expectedRevision: 1, transactionId, providerResolutionIds: ["Resolution.missing"] }, {
    ...h.env, validateProviderResolution: async () => false,
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /WORLD_TIME_PROVIDER_RESOLUTION_INVALID/);
  assert.equal(h.state().worldTime!.instant.totalSeconds, 0);
  assert.deepEqual(h.state().worldTime!.transactions[0]!.completedCheckpointIds, []);
});

test("additional domain checkpoints are ordered chronologically and their campaign mutation is retained", async () => {
  const h = harness();
  const prepared = await executeWorldTimeCommand({ type: "worldTime.prepareAdvance", schemaVersion: 1, commandId: "prepare-storm", expectedRevision: 0, amount: 1, unit: "hour" }, {
    ...h.env, additionalCheckpoints: () => [{ id: "storm:storm-one:1800", totalSeconds: 1_800 }],
  });
  assert.equal(prepared.ok, true);
  const transactionId = h.state().worldTime!.transactions[0]!.transactionId;
  assert.deepEqual(h.state().worldTime!.transactions[0]!.checkpointIds, ["storm:storm-one:1800"]);
  const continued = await executeWorldTimeCommand({ type: "worldTime.continue", schemaVersion: 1, commandId: "expire-storm", expectedRevision: 1, transactionId }, {
    ...h.env,
    processCheckpoint: async ({ campaignState }) => {
      const next = structuredClone(campaignState) as CampaignStateV1 & { calendarLabel?: string };
      next.calendarLabel = "Storm expired"; next.revision += 1;
      return { completed: true, resolutionIds: ["Resolution.storm-expiry"], campaignState: next };
    },
  });
  assert.equal(continued.ok, true);
  assert.equal(h.state().worldTime!.instant.totalSeconds, 3_600);
  assert.equal(h.state().calendarLabel, "Storm expired");
  assert.equal(h.state().revision, 3);
  assert.deepEqual(h.state().worldTime!.transactions[0]!.pendingCheckpointIds, []);
});

test("checkpoint mutation failures persist exact compensation or explicit recovery without advancing the clock", async () => {
  const compensated = harness();
  await executeWorldTimeCommand({ type: "campaign.time.prepareAdvance", schemaVersion: 1, commandId: "prepare-compensation", expectedRevision: 0, amount: 1, unit: "season" }, compensated.env);
  const compensatedId = compensated.state().worldTime!.transactions[0]!.transactionId;
  const restored = await executeWorldTimeCommand({ type: "campaign.time.continue", schemaVersion: 1, commandId: "compensate", expectedRevision: 1, transactionId: compensatedId }, {
    ...compensated.env, processCheckpoint: async ({ campaignState }) => ({ completed: false, compensated: true, recoveryReason: "Actor write failed and was restored", campaignState }),
  });
  assert.equal(restored.ok, true, restored.error);
  assert.equal(compensated.state().worldTime!.instant.totalSeconds, 0);
  assert.equal(compensated.state().worldTime!.transactions[0]!.status, "compensated");
  assert.equal(compensated.state().worldTime!.resolutionRecords?.at(-1)?.status, "compensated");

  const recovery = harness();
  await executeWorldTimeCommand({ type: "campaign.time.prepareAdvance", schemaVersion: 1, commandId: "prepare-recovery", expectedRevision: 0, amount: 1, unit: "season" }, recovery.env);
  const recoveryId = recovery.state().worldTime!.transactions[0]!.transactionId;
  const failed = await executeWorldTimeCommand({ type: "campaign.time.continue", schemaVersion: 1, commandId: "needs-recovery", expectedRevision: 1, transactionId: recoveryId }, {
    ...recovery.env, processCheckpoint: async () => { throw new Error("Restoration failed"); },
  });
  assert.equal(failed.ok, true, failed.error);
  assert.equal(recovery.state().worldTime!.transactions[0]!.status, "needsRecovery");
  assert.equal(recovery.state().worldTime!.instant.totalSeconds, 0);
  const resumed = await executeWorldTimeCommand({ type: "campaign.time.recover", schemaVersion: 1, commandId: "recover", expectedRevision: recovery.state().revision, transactionId: recoveryId, reason: "GM reconciled the checkpoint documents" }, recovery.env);
  assert.equal(resumed.ok, true, resumed.error);
  assert.equal(recovery.state().worldTime!.transactions[0]!.status, "awaitingInput");
});
