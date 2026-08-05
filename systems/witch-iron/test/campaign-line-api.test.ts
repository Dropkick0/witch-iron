import assert from "node:assert/strict";
import test from "node:test";
import { emptyCampaignState } from "../src/campaign-state.ts";
import { createSystemApi } from "../src/api.ts";
import { emptyLineState } from "../src/line-state.ts";
import { seasonStart } from "../src/world-time.ts";

test("Campaign and Line APIs return copied frozen permission-filtered views", async () => {
  const state = emptyLineState("line-1", ["player"]);
  state.unlockedLineages.push({ unlockId: "u", lineageId: "witch", status: "confirmed", sourceType: "achievement", confirmedByUserId: "gm", timestamp: 1, gmAuditNote: "secret" });
  state.projects.coven = { projectId: "coven", rating: 4, progress: 2, contributions: [] };
  const actor: any = { documentName: "Actor", type: "line", uuid: "Actor.line", name: "Harrow", system: { state }, testUserPermission: (user: any) => user.id === "player" };
  const player: any = { id: "player", isGM: false, active: true, targets: new Set() };
  const gm: any = { id: "gm", isGM: true, active: true, targets: new Set() };
  const users: any = Object.assign([player, gm], { get: (id: string) => id === "player" ? player : id === "gm" ? gm : undefined });
  const campaign = { ...emptyCampaignState("campaign-1"), revision: 1, year: 12, season: "winter" as const, phase: "betweenAdventures" as const, worldTime: { schemaVersion: 1 as const, revision: 1, instant: seasonStart(12, "winter", "minute"), transactions: [] } };
  Object.assign(globalThis, {
    game: { user: player, users, actors: [actor], settings: { get: (_namespace: string, key: string) => key === "campaignState" ? campaign : false } },
    foundry: { utils: { randomID: () => "id" } },
    fromUuid: async (uuid: string) => uuid === actor.uuid ? actor : null,
  });
  const api = createSystemApi();
  const dashboard = await api.lines.getDashboard(actor.uuid);
  assert.equal(dashboard.projects[0]?.listedSilver, 16_000);
  assert.equal((dashboard.state.unlockedLineages[0] as any).gmAuditNote, undefined);
  assert.equal(Object.isFrozen(dashboard), true); assert.equal(Object.isFrozen(dashboard.state), true);
  assert.notEqual(dashboard.state, state);
  const injectedViewer = await (api.lines.getDashboard as any)(actor.uuid, "gm");
  assert.equal((injectedViewer.state.unlockedLineages[0] as any).gmAuditNote, undefined);
  assert.equal((api.campaign.getLegalActions as any)("gm").every((entry: any) => entry.enabled === false), true);
  const clock = api.campaign.getClock(); assert.deepEqual(clock, { year: 12, season: "winter", phase: "betweenAdventures" }); assert.equal(Object.isFrozen(clock), true);
  const lineage = api.lineages.get("witch")!; assert.equal(Object.isFrozen(lineage), true); assert.equal(Object.isFrozen(lineage.abilityBonuses), true);
});
