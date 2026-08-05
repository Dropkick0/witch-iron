import assert from "node:assert/strict";
import test from "node:test";
import type { WorldCommand, WorldResolutionKindV1 } from "@witch-iron/contracts";
import { validateResolutionRecord } from "../src/resolution-state.ts";
import { createWorldResolution, worldResolutionKind } from "../src/world-resolution.ts";

const cases: readonly [string, WorldResolutionKindV1][] = [
  ["campaign.time.continue", "worldTimeSegment"],
  ["worldTime.continue", "worldTimeSegment"],
  ["needs.reconcile", "needStage"],
  ["travel.navigation.submit", "travelNavigation"],
  ["travel.shortage.submit", "travelShortage"],
  ["travel.encounter.roll", "encounterCheck"],
  ["terrain.challenge.submitCheck", "terrainChallenge"],
  ["storm.action.submit", "stormAction"],
  ["storm.harvest.commit", "stormHarvest"],
  ["season.action.linkProvider", "seasonalAction"],
  ["season.transition.continue", "seasonTransition"],
];

test("every World resolution kind produces a bounded immutable valid record", () => {
  for (const [type, kind] of cases) {
    const command = { type, schemaVersion: 1, commandId: `command-${kind}`, expectedRevision: 3 } as WorldCommand;
    const record = createWorldResolution({
      id: `resolution-${kind}`, kind, stateId: `state-${kind}`, expectedRevision: 3,
      stateRevision: 4, status: "completed", resultCode: `${type}.completed`, command,
      userId: "gm", now: 1_000, actorUuids: ["Actor.a"],
      providerResolutionIds: ["Resolution.provider"], randomRollReceiptIds: ["Roll.one"],
      eventIds: ["Event.one"], receiptIds: [command.commandId], workflowId: `Workflow.${kind}`,
    });
    assert.equal(worldResolutionKind(type), kind);
    assert.deepEqual(validateResolutionRecord(structuredClone(record)), record);
    assert.equal(Object.isFrozen(record), true);
    assert.equal(Object.isFrozen(record.inputSnapshot), true);
    assert.equal(Object.isFrozen(record.outputSnapshot), true);
  }
});

test("non-resolution World commands do not manufacture records", () => {
  for (const type of ["worldTime.prepareAdvance", "needs.fulfill", "travel.create", "terrain.challenge.start", "storm.create", "season.event.roll"]) {
    assert.equal(worldResolutionKind(type), undefined);
  }
});
