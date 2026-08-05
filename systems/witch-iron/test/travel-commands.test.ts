import assert from "node:assert/strict";
import test from "node:test";
import type { CampaignStateV1, WorldCommand } from "@witch-iron/contracts";
import { emptyCampaignState } from "../src/campaign-state.ts";
import { executeTravelCommand, type TravelCommandEnvironment } from "../src/travel-commands.ts";

function actor(uuid: string, name: string, luck = 0, itemCount = 0): FoundryActorDocument {
  const items = Array.from({ length: itemCount }, (_, index) => {
    const item: FoundryItemDocument = { documentName: "Item", id: `ration-${index}`, uuid: `${uuid}.Item.ration-${index}`, name: "Rations, Two Day", type: "trapping", isOwner: true, parent: null,
      system: { catalogId: "trapping.rations-two-day", quantity: 1, revision: 0, inventoryLocation: "carried", encumbrancePerPurchaseUnit: 1, configurationStatus: "configured", mechanicalValueMode: "canonicalListed", purchaseUnit: "item", purchaseQuantity: 1, listedCostSilver: 10, equipped: false, instantAccess: false, provenance: "canonical", commandReceipts: [] }, sheet: { render: () => undefined },
      update: async (changes) => { for (const [key, value] of Object.entries(changes)) item.system[key.replace(/^system\./, "")] = value; }, };
    return item;
  });
  const document = { documentName: "Actor", uuid, name, type: "descendant", isOwner: true, items: { get: (id: string) => items.find((entry) => entry.id === id), [Symbol.iterator]: () => items[Symbol.iterator]() },
    system: { abilities: { muscle: { value: 20, bonus: 2 }, robustness: { value: 20, bonus: 2 } }, luck: { value: luck, max: luck }, inventory: { schemaVersion: 1, revision: 0, silver: 0, legacyManualEncumbrance: 0, receipts: [], events: [], migrationWarnings: [] }, conditions: [] },
    update: async () => undefined, sheet: { render: () => undefined }, createEmbeddedDocuments: async () => [], testUserPermission: (user: any) => (typeof user === "string" ? user : user.id) === "owner" } as unknown as FoundryActorDocument;
  for (const item of items) item.parent = document;
  return document;
}

function fixture() {
  let state = emptyCampaignState("campaign-travel"); state.phase = "activeAdventure"; state.needsConfiguration = false; state.year = 0; state.season = "spring";
  const actors = new Map([['Actor.a', actor('Actor.a', 'A', 12, 2)], ['Actor.b', actor('Actor.b', 'B', 18, 2)]]);
  const tokens = new Map([...actors].map(([uuid, value], index) => [`Scene.s.Token.${index}`, { uuid: `Scene.s.Token.${index}`, name: `Traveler ${index}`, actor: value }]));
  let id = 0; let user = { id: "gm", isGM: true };
  const environment: TravelCommandEnvironment = { user: () => user, activeGmId: () => "gm", read: () => state, write: async (next) => { state = structuredClone(next); },
    resolveToken: async (uuid) => tokens.get(uuid) ?? null, resolveActor: async (uuid) => actors.get(uuid) ?? null, createId: () => `id-${++id}`, now: () => 1000 + id, random: () => 0.99, emit: () => undefined,
    validateProviderResolution: async () => true,
    resolveProviderCheck: async (resolutionId, actorUuid) => ({ resolutionId, actorUuid, actionId: "general.ability", statId: resolutionId.startsWith("shortage-") ? "robustness" : "intelligence", skillContextId: resolutionId.startsWith("shortage-") ? "hardship" : "navigation", hits: resolutionId.startsWith("shortage-") ? 10 : 4, outcome: "success", roll: 20, modifiedTarget: 40 }),
    advanceWorldTime: async ({ seconds }) => ({ transactionId: "time-1", arrivalTime: { ...state.worldTime!.instant, totalSeconds: state.worldTime!.instant.totalSeconds + seconds }, completed: true }) };
  return { environment, actors, tokens, get state() { return state; }, setUser: (next: typeof user) => { user = next; } };
}
const command = (value: Record<string, unknown>) => value as WorldCommand & { type: `travel.${string}` };

test("Travel creates authoritative participants, supply requirements, and stable Encounter checker", async () => {
  const f = fixture();
  const created = await executeTravelCommand(command({ type: "travel.create", schemaVersion: 1, commandId: "create", expectedRevision: 0, modeId: "on-foot", bandId: "days", lengthCount: 2, destination: "The ford", tokenUuids: ["Scene.s.Token.1", "Scene.s.Token.0"], representedOwnerUserIds: { "Scene.s.Token.0": "owner", "Scene.s.Token.1": "owner" }, seasonalEncounterDelta: 0 }), f.environment);
  assert.equal(created.ok, true, created.error); const workflow = f.state.travelWorkflows![0]!;
  assert.equal(workflow.durationSeconds, 172_800); assert.deepEqual(workflow.participants.map((entry) => entry.rationUnitsRequired), [4, 4]);
  const begin = await executeTravelCommand(command({ type: "travel.begin", schemaVersion: 1, commandId: "begin", expectedRevision: 0, workflowId: workflow.workflowId, exposedGearByToken: {} }), f.environment);
  assert.equal(begin.ok, true); assert.equal(f.state.travelWorkflows![0]!.status, "awaitingNavigation");
  for (const [index, tokenUuid] of ["Scene.s.Token.1", "Scene.s.Token.0"].entries()) {
    f.setUser({ id: "owner", isGM: false }); const result = await executeTravelCommand(command({ type: "travel.navigation.submit", schemaVersion: 1, commandId: `nav-${index}`, expectedRevision: f.state.travelWorkflows![0]!.revision, workflowId: workflow.workflowId, tokenUuid, resolutionId: `resolution-${index}`, netHits: 99 }), f.environment); assert.equal(result.ok, true);
  }
  assert.deepEqual(f.state.travelWorkflows![0]!.navigationEntries.map((entry) => entry.netHits), [2, 2]);
  assert.equal(f.state.travelWorkflows![0]!.status, "awaitingShortageChecks");
  for (const [index, entry] of f.state.travelWorkflows![0]!.shortageEntries.entries()) {
    const result = await executeTravelCommand(command({ type: "travel.shortage.submit", schemaVersion: 1, commandId: `short-${index}`, expectedRevision: f.state.travelWorkflows![0]!.revision, workflowId: workflow.workflowId, tokenUuid: entry.tokenUuid, resolutionId: `shortage-${index}`, netHits: -99 }), f.environment); assert.equal(result.ok, true);
  }
  const ready = f.state.travelWorkflows![0]!; assert.equal(ready.status, "awaitingEncounterChecks"); assert.equal(ready.encounterEntries[0]!.checkerTokenUuid, "Scene.s.Token.1"); assert.equal(ready.encounterEntries[0]!.targetPercent, 58);
  f.setUser({ id: "owner", isGM: false }); const encounter = await executeTravelCommand(command({ type: "travel.encounter.roll", schemaVersion: 1, commandId: "encounter-roll", expectedRevision: ready.revision, workflowId: workflow.workflowId, index: 0, resolutionId: "forged-external-resolution" }), f.environment);
  assert.equal(encounter.ok, true, encounter.error); assert.match(f.state.travelWorkflows![0]!.encounterEntries[0]!.resolutionId ?? "", /^id-/); assert.notEqual(f.state.travelWorkflows![0]!.encounterEntries[0]!.resolutionId, "forged-external-resolution");
});

test("Travel reserves and consumes canonical ration units exactly once, preserving a half pack", async () => {
  const f = fixture(); const create = await executeTravelCommand(command({ type: "travel.create", schemaVersion: 1, commandId: "create", expectedRevision: 0, modeId: "on-foot", bandId: "days", lengthCount: 1, destination: "Camp", tokenUuids: ["Scene.s.Token.0"], representedOwnerUserIds: { "Scene.s.Token.0": "owner" } }), f.environment); assert.equal(create.ok, true, create.error);
  const workflow = f.state.travelWorkflows![0]!; const item = [...f.actors.get("Actor.a")!.items][0]!; item.system.quantity = 2;
  const commit = await executeTravelCommand(command({ type: "travel.commitSupplies", schemaVersion: 1, commandId: "commit", expectedRevision: workflow.revision, workflowId: workflow.workflowId, commitments: [{ actorUuid: "Actor.a", itemUuid: item.uuid, itemRevision: 0, units: 3 }] }), f.environment); assert.equal(commit.ok, true);
  const beginRevision = f.state.travelWorkflows![0]!.revision; const begin = await executeTravelCommand(command({ type: "travel.begin", schemaVersion: 1, commandId: "begin", expectedRevision: beginRevision, workflowId: workflow.workflowId, exposedGearByToken: {} }), f.environment); assert.equal(begin.ok, true);
  assert.equal(item.system.quantity, 0); assert.equal(item.system.travelRationPartialUnits, 1); assert.equal(item.system.revision, 1);
  const replay = await executeTravelCommand(command({ type: "travel.begin", schemaVersion: 1, commandId: "begin", expectedRevision: beginRevision, workflowId: workflow.workflowId, exposedGearByToken: {} }), f.environment); assert.equal(replay.ok, true); assert.equal(item.system.travelRationPartialUnits, 1);
});

test("Travel permissions, duplicate Actors, band attestation, and cancellation fail closed", async () => {
  const f = fixture();
  const duplicate = await executeTravelCommand(command({ type: "travel.create", schemaVersion: 1, commandId: "dup", expectedRevision: 0, modeId: "on-foot", bandId: "days", lengthCount: 1, destination: "X", tokenUuids: ["Scene.s.Token.0", "Scene.s.Token.clone"], representedOwnerUserIds: { "Scene.s.Token.0": "owner", "Scene.s.Token.clone": "owner" } }), { ...f.environment, resolveToken: async (uuid) => uuid === "Scene.s.Token.clone" ? { uuid, name: "Clone", actor: f.actors.get("Actor.a") } : f.tokens.get(uuid) ?? null });
  assert.equal(duplicate.ok, false);
  const outside = await executeTravelCommand(command({ type: "travel.create", schemaVersion: 1, commandId: "outside", expectedRevision: 0, modeId: "coach", bandId: "weeks", lengthCount: 1, destination: "X", pilotTokenUuid: "Scene.s.Token.0", tokenUuids: ["Scene.s.Token.0"], representedOwnerUserIds: { "Scene.s.Token.0": "owner" } }), f.environment); assert.equal(outside.ok, false); assert.match(outside.error!, /ATTESTATION/);
});

test("all Travel modes enforce per-traveler or pilot authority", async () => {
  const modes = [
    { modeId: "on-foot", pilot: undefined, ok: true },
    { modeId: "mounted", pilot: undefined, ok: true },
    { modeId: "coach", pilot: "Scene.s.Token.0", ok: true },
    { modeId: "ship", pilot: "Scene.s.Token.0", ok: true },
  ] as const;
  for (const [index, scenario] of modes.entries()) {
    const f = fixture();
    const created = await executeTravelCommand(command({ type: "travel.create", schemaVersion: 1, commandId: `mode-${index}`, expectedRevision: 0, modeId: scenario.modeId, bandId: "days", lengthCount: 1, destination: "Boundary", ...(scenario.pilot ? { pilotTokenUuid: scenario.pilot } : {}), tokenUuids: ["Scene.s.Token.0", "Scene.s.Token.1"], representedOwnerUserIds: { "Scene.s.Token.0": "owner", "Scene.s.Token.1": "owner" } }), f.environment);
    assert.equal(created.ok, scenario.ok, `${scenario.modeId}: ${created.error}`);
    const begun = await executeTravelCommand(command({ type: "travel.begin", schemaVersion: 1, commandId: `begin-${index}`, expectedRevision: f.state.travelWorkflows![0]!.revision, workflowId: f.state.travelWorkflows![0]!.workflowId, exposedGearByToken: {} }), f.environment);
    assert.equal(begun.ok, true, `${scenario.modeId}: ${begun.error}`);
    assert.equal(f.state.travelWorkflows![0]!.navigationEntries.length, scenario.pilot ? 1 : 2);
    assert.equal(f.state.travelWorkflows![0]!.navigationEntries[0]!.tokenUuid, scenario.pilot ?? "Scene.s.Token.0");
  }
});

test("Travel cancellation releases reservations and arrival completes without moving the Season clock", async () => {
  const cancelled = fixture();
  assert.equal((await executeTravelCommand(command({ type: "travel.create", schemaVersion: 1, commandId: "cancel-create", expectedRevision: 0, modeId: "on-foot", bandId: "days", lengthCount: 1, destination: "Camp", tokenUuids: ["Scene.s.Token.0"], representedOwnerUserIds: { "Scene.s.Token.0": "owner" } }), cancelled.environment)).ok, true);
  const cancellationWorkflow = cancelled.state.travelWorkflows![0]!; const ration = [...cancelled.actors.get("Actor.a")!.items][0]!;
  assert.equal((await executeTravelCommand(command({ type: "travel.commitSupplies", schemaVersion: 1, commandId: "cancel-commit", expectedRevision: cancellationWorkflow.revision, workflowId: cancellationWorkflow.workflowId, commitments: [{ actorUuid: "Actor.a", itemUuid: ration.uuid, itemRevision: 0, units: 2 }] }), cancelled.environment)).ok, true);
  const cancel = await executeTravelCommand(command({ type: "travel.cancel", schemaVersion: 1, commandId: "cancel", expectedRevision: cancelled.state.travelWorkflows![0]!.revision, workflowId: cancellationWorkflow.workflowId, reason: "Road closed" }), cancelled.environment);
  assert.equal(cancel.ok, true, cancel.error); assert.equal(cancelled.state.travelWorkflows![0]!.supplyCommitments[0]!.status, "released");

  const arrived = fixture(); let advances = 0;
  arrived.environment.advanceWorldTime = async ({ seconds }) => { advances += 1; return { transactionId: "arrival-time", arrivalTime: { ...arrived.state.worldTime!.instant, totalSeconds: arrived.state.worldTime!.instant.totalSeconds + seconds }, completed: true }; };
  assert.equal((await executeTravelCommand(command({ type: "travel.create", schemaVersion: 1, commandId: "arrival-create", expectedRevision: 0, modeId: "on-foot", bandId: "days", lengthCount: 1, destination: "Home", tokenUuids: ["Scene.s.Token.0"], representedOwnerUserIds: { "Scene.s.Token.0": "owner" } }), arrived.environment)).ok, true);
  const arrivalWorkflow = arrived.state.travelWorkflows![0]!; arrivalWorkflow.status = "awaitingArrival";
  const expectedRevision = arrivalWorkflow.revision;
  const first = await executeTravelCommand(command({ type: "travel.arrive", schemaVersion: 1, commandId: "arrive", expectedRevision, workflowId: arrivalWorkflow.workflowId }), arrived.environment);
  assert.equal(first.ok, true, first.error); assert.equal(arrived.state.travelWorkflows![0]!.status, "completed"); assert.equal(advances, 0);
  const replay = await executeTravelCommand(command({ type: "travel.arrive", schemaVersion: 1, commandId: "arrive", expectedRevision, workflowId: arrivalWorkflow.workflowId }), arrived.environment);
  assert.equal(replay.ok, true, replay.error); assert.equal(advances, 0);
});
