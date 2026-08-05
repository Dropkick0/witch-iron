import assert from "node:assert/strict";
import test from "node:test";
import { emptyCampaignState } from "../src/campaign-state.ts";
import { projectCampaign, projectSurvival, projectTravel } from "../src/world-projections.ts";
import { defaultSurvivalState } from "../src/survival-state.ts";

const player = { id: "Player.one", isGM: false };

test("World projections are copied, deeply frozen, and remove replay payloads and GM audit data", () => {
  const survival = defaultSurvivalState("Actor.one", "descendant", 0);
  survival.events.push({ eventId: "event", schemaVersion: 1, type: "needs.fulfilled", revisionBefore: 0, revisionAfter: 1, commandId: "need", userId: player.id, timestamp: 1, payload: {}, gmAuditNote: "hidden" });
  survival.receipts.push({ commandId: "need", commandHash: "hash", commandType: "needs.fulfill", previousRevision: 0, resultingRevision: 1, status: "completed", createdAt: 1, eventIds: ["event"], result: { secret: "snapshot" } });
  const view = projectSurvival(survival, player);
  assert.equal(view.events[0]!.gmAuditNote, undefined);
  assert.equal(view.receipts[0]!.result, undefined);
  assert.equal(Object.isFrozen(view), true);
  assert.equal(Object.isFrozen(view.needs.food), true);
  assert.notEqual(view, survival);
});

test("Campaign projection cannot bypass private Travel visibility or receipt filtering", () => {
  const campaign = emptyCampaignState("campaign-projection");
  const privateWorkflow = {
    schemaVersion: 1, workflowId: "private", revision: 1, status: "awaitingNavigation", modeId: "on-foot", bandId: "days", lengthCount: 1, durationSeconds: 86_400, destination: "Secret road",
    participantOrder: ["Token.other"], participants: [{ tokenUuid: "Token.other", actorUuid: "Actor.other", tokenName: "Hidden", actorName: "Hidden", representedOwnerUserId: "Player.other", size: "medium", role: "traveler", luck: 0, inventoryRevision: 0, effectRevision: 0, survivalRevision: 0, rationUnitsRequired: 4, rationUnitsCommitted: 0, encumbered: false }],
    supplyCommitments: [], departureTime: campaign.worldTime!.instant, navigationEntries: [], shortageEntries: [], encounterEntries: [], seasonalEncounterDelta: 0, encounterCount: 1, suppliesConsumed: false,
    shortageResolutionIds: [], encounterResolutionIds: [], randomReceipts: [], events: [], receipts: [{ commandId: "private", commandHash: "hash", commandType: "travel.create", previousRevision: 0, resultingRevision: 1, status: "completed", createdAt: 1, eventIds: [], result: { secret: "full workflow" } }],
  } as any;
  const ownedWorkflow = structuredClone(privateWorkflow); ownedWorkflow.workflowId = "owned"; ownedWorkflow.participants[0].representedOwnerUserId = player.id;
  campaign.travelWorkflows = [privateWorkflow, ownedWorkflow];
  campaign.receipts.push({ commandId: "campaign", commandHash: "hash", commandType: "travel.create", previousRevision: 0, resultingRevision: 1, status: "completed", createdAt: 1, eventIds: [], result: { secret: "campaign workflow" } });
  const view = projectCampaign(campaign, player);
  assert.deepEqual(view.travelWorkflows?.map((entry) => entry.workflowId), ["owned"]);
  assert.equal(view.travelWorkflows?.[0]?.receipts[0]?.result, undefined);
  assert.equal(view.receipts[0]?.result, undefined);
  assert.equal(Object.isFrozen(view.travelWorkflows?.[0]?.participants[0]), true);
  assert.equal(campaign.travelWorkflows?.length, 2);
});

test("Travel preview visibility is derived from the authenticated viewer", () => {
  const campaign = emptyCampaignState("campaign-viewer");
  const workflow = { workflowId: "journey", participants: [{ representedOwnerUserId: player.id, actorUuid: "Actor.one" }], supplyCommitments: [], events: [], receipts: [], resolutionRecords: [] } as any;
  assert.ok(projectTravel(workflow, player));
  assert.equal(projectTravel(workflow, { id: "Player.spoof", isGM: false }), undefined);
  assert.ok(projectTravel(workflow, { id: "GM", isGM: true }));
  assert.equal(campaign.travelWorkflows?.length, 0);
});
