import assert from "node:assert/strict";
import test from "node:test";
import type { CampaignStateV1, WorldCommand } from "@witch-iron/contracts";
import { SEASONAL_ACTION_REGISTRY } from "@witch-iron/rules";
import { emptyCampaignState } from "../src/campaign-state.ts";
import { executeSeasonCommand, type SeasonCommandEnvironment } from "../src/season-commands.ts";
import { worldTimeAt } from "../src/world-time.ts";
function fixture() {
  let state: CampaignStateV1 = emptyCampaignState("season-campaign"); state.phase = "betweenAdventures"; state.year = 0; state.season = "spring"; state.needsConfiguration = false;
  let id = 0; let user = { id: "gm", isGM: true };
  const actor = { uuid: "Actor.hero", name: "Hero", type: "descendant", system: { age: { years: 17, seasons: 3 } }, testUserPermission: (candidate: any) => (typeof candidate === "string" ? candidate : candidate.id) === "player", update: async (changes: Record<string, unknown>) => { for (const [key, value] of Object.entries(changes)) { if (key === "system.age.years") (actor.system.age as any).years = value; if (key === "system.age.seasons") (actor.system.age as any).seasons = value; } } } as unknown as FoundryActorDocument;
  const env: SeasonCommandEnvironment = {
    user: () => user, activeGmId: () => "gm", read: () => state, write: async (next) => { state = structuredClone(next); }, resolveActor: async (uuid) => uuid === actor.uuid ? actor : null,
    createId: () => `id-${++id}`, now: () => 1000 + id, random: () => 0.39, emit: () => undefined, validateProviderResolution: async () => true,
    advanceToNextSeason: async () => { state = structuredClone(state); state.worldTime!.instant = worldTimeAt(7_257_600); state.worldTime!.revision += 1; state.year = 0; state.season = "summer"; state.revision += 1; return { transactionId: "time-1", year: 0, season: "summer", completed: true }; },
  };
  return { env, actor, get state() { return state; }, setUser: (next: typeof user) => { user = next; } };
}
const cmd = (value: Record<string, unknown>) => value as WorldCommand & { type: `season.${string}` };

test("Season enforces one major plus one minor or three minor Actions and provider boundaries", async () => {
  const f = fixture(); f.setUser({ id: "player", isGM: false });
  const major = await executeSeasonCommand(cmd({ type: "season.action.declare", schemaVersion: 1, commandId: "major", expectedRevision: 0, actorUuid: "Actor.hero", representedOwnerUserId: "player", actionId: "recover-trauma" }), f.env); assert.equal(major.ok, true, major.error);
  const secondMajor = await executeSeasonCommand(cmd({ type: "season.action.declare", schemaVersion: 1, commandId: "major-2", expectedRevision: f.state.seasonLedger!.revision, actorUuid: "Actor.hero", representedOwnerUserId: "player", actionId: "train" }), f.env); assert.equal(secondMajor.ok, false); assert.match(secondMajor.error!, /MAJOR_BUDGET/);
  const minor = await executeSeasonCommand(cmd({ type: "season.action.declare", schemaVersion: 1, commandId: "minor", expectedRevision: f.state.seasonLedger!.revision, actorUuid: "Actor.hero", representedOwnerUserId: "player", actionId: "shop" }), f.env); assert.equal(minor.ok, true, minor.error);
  const linked = await executeSeasonCommand(cmd({ type: "season.action.linkProvider", schemaVersion: 1, commandId: "link", expectedRevision: f.state.seasonLedger!.revision, entryId: f.state.seasonLedger!.actionEntries.find((entry) => entry.actionId === "shop")!.entryId, providerResolutionId: "commerce-resolution" }), f.env); assert.equal(linked.ok, true, linked.error);
});

test("GM batch advancement creates an independent persisted action turn for every Season", async () => {
  const f = fixture(); let posted = 0; f.env.postPrivateSeasonEvent = async () => { posted += 1; };
  const advanced = await executeSeasonCommand(cmd({ type: "season.batch.advance", schemaVersion: 1, commandId: "batch", expectedRevision: 0, count: 2, activeActorUuids: ["Actor.hero"], representedOwnerUserIds: { "Actor.hero": "player" } }), f.env);
  assert.equal(advanced.ok, true, advanced.error); assert.equal(f.state.season, "autumn"); assert.equal(f.state.worldTime!.instant.season, "autumn"); assert.equal(posted, 1);
  const turns = f.state.seasonLedger!.actorBudgets[0]!.turns!; assert.deepEqual(turns.map((turn) => [turn.sequence, turn.season, turn.status]), [[1, "summer", "open"], [2, "autumn", "open"]]);
  f.setUser({ id: "player", isGM: false });
  for (const [index, actionId] of ["shop", "craft", "contacts-errands"].entries()) {
    const declared = await executeSeasonCommand(cmd({ type: "season.action.declare", schemaVersion: 1, commandId: `minor-${index}`, expectedRevision: f.state.seasonLedger!.revision, actorUuid: "Actor.hero", representedOwnerUserId: "player", actionId }), f.env); assert.equal(declared.ok, true, declared.error);
    f.state.seasonLedger!.actionEntries.at(-1)!.status = "completed";
  }
  const finished = await executeSeasonCommand(cmd({ type: "season.turn.complete", schemaVersion: 1, commandId: "finish", expectedRevision: f.state.seasonLedger!.revision, actorUuid: "Actor.hero" }), f.env); assert.equal(finished.ok, true, finished.error);
  assert.equal(f.state.seasonLedger!.actorBudgets[0]!.turns![0]!.status, "completed"); assert.equal(f.state.seasonLedger!.actorBudgets[0]!.turns![1]!.status, "open");
});

test("Deferred Seasonal providers fail closed and manual narration requires GM attestation", async () => {
  const f = fixture(); f.setUser({ id: "player", isGM: false }); const declared = await executeSeasonCommand(cmd({ type: "season.action.declare", schemaVersion: 1, commandId: "declare", expectedRevision: 0, actorUuid: "Actor.hero", representedOwnerUserId: "player", actionId: "fit-prosthesis" }), f.env); assert.equal(declared.ok, true, declared.error); const entry = f.state.seasonLedger!.actionEntries[0]!;
  f.setUser({ id: "gm", isGM: true }); const invented = await executeSeasonCommand(cmd({ type: "season.action.attestManual", schemaVersion: 1, commandId: "invent", expectedRevision: f.state.seasonLedger!.revision, entryId: entry.entryId, reason: "Narrated", mechanicsApplied: true }), f.env); assert.equal(invented.ok, false); assert.match(invented.error!, /FAIL_CLOSED/);
  const attested = await executeSeasonCommand(cmd({ type: "season.action.attestManual", schemaVersion: 1, commandId: "attest", expectedRevision: f.state.seasonLedger!.revision, entryId: entry.entryId, reason: "Narrative only" }), f.env); assert.equal(attested.ok, true, attested.error);
});

test("Season transition ages active Descendants once, advances authoritative time, and opens one persisted event", async () => {
  const f = fixture(); const prepare = await executeSeasonCommand(cmd({ type: "season.transition.prepare", schemaVersion: 1, commandId: "prepare", expectedRevision: 0, adventureOccupancy: "short", activeActorUuids: ["Actor.hero"], representedOwnerUserIds: { "Actor.hero": "player" }, playNextSeason: true }), f.env); assert.equal(prepare.ok, true, prepare.error);
  const first = await executeSeasonCommand(cmd({ type: "season.transition.continue", schemaVersion: 1, commandId: "continue-age", expectedRevision: f.state.seasonLedger!.revision }), f.env); assert.equal(first.ok, true, first.error); assert.deepEqual(f.actor.system.age, { years: 18, seasons: 0 });
  const second = await executeSeasonCommand(cmd({ type: "season.transition.continue", schemaVersion: 1, commandId: "continue-time", expectedRevision: f.state.seasonLedger!.revision }), f.env); assert.equal(second.ok, true, second.error); assert.equal(f.state.seasonHistory!.length, 1); assert.equal(f.state.seasonLedger!.season, "summer");
  const event = await executeSeasonCommand(cmd({ type: "season.event.roll", schemaVersion: 1, commandId: "event", expectedRevision: f.state.seasonLedger!.revision }), f.env); assert.equal(event.ok, true, event.error); assert.equal(f.state.seasonLedger!.activeEvent!.id, "summer.4"); const replay = await executeSeasonCommand(cmd({ type: "season.event.roll", schemaVersion: 1, commandId: "event", expectedRevision: f.state.seasonLedger!.revision - 1 }), f.env); assert.equal(replay.ok, true); assert.equal(f.state.seasonLedger!.eventRollReceipt!.total, 4);
});

test("all Seasonal Actions use their canonical provider boundary", async () => {
  for (const definition of SEASONAL_ACTION_REGISTRY) {
    const f = fixture();
    const declared = await executeSeasonCommand(cmd({ type: "season.action.declare", schemaVersion: 1, commandId: `declare-${definition.id}`, expectedRevision: 0, actorUuid: "Actor.hero", representedOwnerUserId: "player", actionId: definition.id }), f.env);
    assert.equal(declared.ok, true, `${definition.id}: ${declared.error}`);
    const entry = f.state.seasonLedger!.actionEntries[0]!;
    assert.equal(entry.status, definition.provider === "manual" || definition.provider === "manualFailClosed" ? "awaitingGmAttestation" : "awaitingProvider", definition.id);
  }
});

test("Adventure occupancy enforces short, normal, and long Action budgets", async () => {
  const cases = [
    { occupancy: "short", actionId: "recover-trauma", allowLongMarchMinor: false, ok: true },
    { occupancy: "normal", actionId: "shop", allowLongMarchMinor: false, ok: true },
    { occupancy: "normal", actionId: "recover-trauma", allowLongMarchMinor: false, ok: false, error: /NORMAL_ADVENTURE/ },
    { occupancy: "long", actionId: "shop", allowLongMarchMinor: false, ok: false, error: /LONG_ADVENTURE/ },
    { occupancy: "long", actionId: "shop", allowLongMarchMinor: true, ok: true },
    { occupancy: "long", actionId: "recover-trauma", allowLongMarchMinor: true, ok: false, error: /LONG_ADVENTURE/ },
  ] as const;
  for (const [index, scenario] of cases.entries()) {
    const f = fixture();
    const declared = await executeSeasonCommand(cmd({ type: "season.action.declare", schemaVersion: 1, commandId: `declare-${index}`, expectedRevision: 0, actorUuid: "Actor.hero", representedOwnerUserId: "player", actionId: scenario.actionId }), f.env);
    assert.equal(declared.ok, true, declared.error);
    f.state.seasonLedger!.actionEntries[0]!.status = "completed";
    const prepared = await executeSeasonCommand(cmd({ type: "season.transition.prepare", schemaVersion: 1, commandId: `prepare-${index}`, expectedRevision: f.state.seasonLedger!.revision, adventureOccupancy: scenario.occupancy, allowLongMarchMinor: scenario.allowLongMarchMinor, activeActorUuids: ["Actor.hero"], representedOwnerUserIds: { "Actor.hero": "player" }, playNextSeason: true }), f.env);
    assert.equal(prepared.ok, scenario.ok, `${scenario.occupancy}/${scenario.actionId}: ${prepared.error}`);
    if (!scenario.ok) assert.match(prepared.error!, scenario.error!);
  }
});

test("skipped Seasons create no event and closing Winter records a year review", async () => {
  const skipped = fixture();
  const prepareSkipped = await executeSeasonCommand(cmd({ type: "season.transition.prepare", schemaVersion: 1, commandId: "prepare-skipped", expectedRevision: 0, adventureOccupancy: "none", activeActorUuids: ["Actor.hero"], representedOwnerUserIds: { "Actor.hero": "player" }, playNextSeason: false }), skipped.env);
  assert.equal(prepareSkipped.ok, true, prepareSkipped.error);
  assert.equal((await executeSeasonCommand(cmd({ type: "season.transition.continue", schemaVersion: 1, commandId: "age-skipped", expectedRevision: skipped.state.seasonLedger!.revision }), skipped.env)).ok, true);
  assert.equal((await executeSeasonCommand(cmd({ type: "season.transition.continue", schemaVersion: 1, commandId: "time-skipped", expectedRevision: skipped.state.seasonLedger!.revision }), skipped.env)).ok, true);
  assert.equal(skipped.state.seasonLedger!.eventMode, "skipped");
  const forbiddenRoll = await executeSeasonCommand(cmd({ type: "season.event.roll", schemaVersion: 1, commandId: "roll-skipped", expectedRevision: skipped.state.seasonLedger!.revision }), skipped.env);
  assert.equal(forbiddenRoll.ok, false); assert.match(forbiddenRoll.error!, /ALREADY_SELECTED/);

  const winter = fixture(); winter.state.season = "winter"; winter.state.worldTime!.instant = worldTimeAt(21_772_800);
  winter.env.advanceToNextSeason = async () => { winter.state.worldTime!.instant = worldTimeAt(29_030_400); winter.state.worldTime!.revision += 1; winter.state.year = 1; winter.state.season = "spring"; winter.state.revision += 1; return { transactionId: "time-winter", year: 1, season: "spring", completed: true }; };
  assert.equal((await executeSeasonCommand(cmd({ type: "season.transition.prepare", schemaVersion: 1, commandId: "prepare-winter", expectedRevision: 0, adventureOccupancy: "none", activeActorUuids: ["Actor.hero"], representedOwnerUserIds: { "Actor.hero": "player" }, playNextSeason: true }), winter.env)).ok, true);
  assert.equal(winter.state.seasonLedger!.yearReviewRequired, true);
  assert.equal((await executeSeasonCommand(cmd({ type: "season.transition.continue", schemaVersion: 1, commandId: "age-winter", expectedRevision: winter.state.seasonLedger!.revision }), winter.env)).ok, true);
  assert.equal((await executeSeasonCommand(cmd({ type: "season.transition.continue", schemaVersion: 1, commandId: "time-winter", expectedRevision: winter.state.seasonLedger!.revision }), winter.env)).ok, true);
  assert.equal(winter.state.seasonHistory!.at(-1)!.yearReviewRequired, true);
});
