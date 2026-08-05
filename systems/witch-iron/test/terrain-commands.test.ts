import assert from "node:assert/strict";
import test from "node:test";
import type { CampaignStateV1, WorldCommand } from "@witch-iron/contracts";
import { emptyCampaignState } from "../src/campaign-state.ts";
import { executeTerrainCommand, type TerrainCommandEnvironment } from "../src/terrain-commands.ts";

function fixture() {
  let state: CampaignStateV1 = emptyCampaignState("terrain-campaign"); let id = 0; let user = { id: "gm", isGM: true };
  const actor = { uuid: "Actor.hero", name: "Hero" } as FoundryActorDocument;
  const env: TerrainCommandEnvironment = { user: () => user, activeGmId: () => "gm", read: () => state, write: async (next) => { state = structuredClone(next); }, resolveToken: async (uuid) => uuid === "Scene.s.Token.hero" ? { uuid, name: "Hero Token", actor } : null, createId: () => `id-${++id}`, now: () => 1000 + id, random: () => 0.4, emit: () => undefined, validateProviderResolution: async () => true, resolveProviderCheck: async (resolutionId, actorUuid) => ({ resolutionId, actorUuid, actionId: "general.ability", statId: "intelligence", hits: resolutionId === "r" ? 4 : 2, outcome: "success", roll: 20, modifiedTarget: 40 }) };
  return { env, get state() { return state; }, setUser(value: typeof user) { user = value; } };
}
const cmd = (value: Record<string, unknown>) => value as WorldCommand & { type: `terrain.${string}` };

test("Terrain challenge persists methods, represented-user result, canonical choice, and encounter prompt", async () => {
  const f = fixture(); const start = await executeTerrainCommand(cmd({ type: "terrain.challenge.start", schemaVersion: 1, commandId: "start", expectedRevision: 0, terrainId: "bygorr-forests", challengeId: "bygorr-forests.minor", sceneLabel: "Old Road", participantTokenUuids: ["Scene.s.Token.hero"], representedOwnerUserIds: { "Scene.s.Token.hero": "player" }, groupMode: "individual", methods: ["Survival"], exposedTargetUuids: ["Actor.hero.Item.trophy"] }), f.env); assert.equal(start.ok, true, start.error);
  const workflow = f.state.terrainWorkflows![0]!; f.setUser({ id: "player", isGM: false });
  const check = await executeTerrainCommand(cmd({ type: "terrain.challenge.submitCheck", schemaVersion: 1, commandId: "check", expectedRevision: workflow.revision, workflowId: workflow.workflowId, tokenUuid: "Scene.s.Token.hero", resolutionId: "resolution-check", netHits: 99 }), f.env); assert.equal(check.ok, true, check.error); assert.equal(f.state.terrainWorkflows![0]!.status, "awaitingOutcome"); assert.equal(f.state.terrainWorkflows![0]!.checkEntries[0]!.netHits, 0);
  const choice = await executeTerrainCommand(cmd({ type: "terrain.challenge.chooseOutcome", schemaVersion: 1, commandId: "choice", expectedRevision: f.state.terrainWorkflows![0]!.revision, workflowId: workflow.workflowId, tokenUuid: "Scene.s.Token.hero", choiceId: "fatigue-1", providerResolutionId: "resolution-effect" }), f.env); assert.equal(choice.ok, true, choice.error); assert.equal(f.state.terrainWorkflows![0]!.status, "completed");
  f.setUser({ id: "gm", isGM: true }); const encounter = await executeTerrainCommand(cmd({ type: "terrain.encounter.roll", schemaVersion: 1, commandId: "encounter", expectedRevision: f.state.terrainWorkflows![0]!.revision, workflowId: workflow.workflowId }), f.env); assert.equal(encounter.ok, true, encounter.error); assert.equal(f.state.terrainWorkflows![0]!.encounterPrompts[0]!.roll, 3); assert.match(f.state.terrainWorkflows![0]!.encounterPrompts[0]!.canonicalLabel, /Blighted Treefolk/);
});

test("Terrain exact targets and Minera's missing option fail closed", async () => {
  const f = fixture(); const missing = await executeTerrainCommand(cmd({ type: "terrain.challenge.start", schemaVersion: 1, commandId: "missing", expectedRevision: 0, terrainId: "corvis-alleys", challengeId: "corvis-alleys.moderate", sceneLabel: "Alley", participantTokenUuids: ["Scene.s.Token.hero"], representedOwnerUserIds: { "Scene.s.Token.hero": "player" }, groupMode: "individual", methods: ["Cunning"] }), f.env); assert.equal(missing.ok, false); assert.match(missing.error!, /EXACT_METHOD/);
  const start = await executeTerrainCommand(cmd({ type: "terrain.challenge.start", schemaVersion: 1, commandId: "start", expectedRevision: 0, terrainId: "minera-swamps", challengeId: "minera-swamps.moderate", sceneLabel: "Swamp", participantTokenUuids: ["Scene.s.Token.hero"], representedOwnerUserIds: { "Scene.s.Token.hero": "player" }, groupMode: "individual", methods: ["Imbibe"], exposedTargetUuids: ["Actor.hero.Item.supplies"] }), f.env); assert.equal(start.ok, true, start.error);
  const workflow = f.state.terrainWorkflows![0]!; f.setUser({ id: "player", isGM: false }); await executeTerrainCommand(cmd({ type: "terrain.challenge.submitCheck", schemaVersion: 1, commandId: "check", expectedRevision: workflow.revision, workflowId: workflow.workflowId, tokenUuid: "Scene.s.Token.hero", resolutionId: "r", netHits: 0 }), f.env);
  const unresolved = await executeTerrainCommand(cmd({ type: "terrain.challenge.chooseOutcome", schemaVersion: 1, commandId: "choice", expectedRevision: f.state.terrainWorkflows![0]!.revision, workflowId: workflow.workflowId, tokenUuid: "Scene.s.Token.hero", choiceId: "unresolved-source-option", providerResolutionId: "r2" }), f.env); assert.equal(unresolved.ok, false); assert.match(unresolved.error!, /TERRAIN_RULE_INCOMPLETE/);
});
