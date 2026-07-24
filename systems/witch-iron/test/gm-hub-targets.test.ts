import assert from "node:assert/strict";
import test from "node:test";
import { emptyLineState } from "../src/line-state.ts";
import { defaultMobState } from "../src/mob-state.ts";
import { resolveGmHubTargets, sampleGmHubTargets, type GmHubTargetActor, type GmHubTargetToken } from "../src/gm-hub-targets.ts";

function actor(uuid: string, type = "descendant", system: Record<string, any> = {}): GmHubTargetActor {
  return { uuid, name: uuid, type, img: `${uuid}.webp`, system };
}
function line(members: Array<{ uuid: string; lifecycle: any }>, complete = true) {
  const state = emptyLineState("line");
  state.setup.status = complete ? "complete" : "unconfigured";
  state.members = members.map(({ uuid, lifecycle }, index) => ({
    memberId: `m${index}`, actorUuid: uuid, displayName: uuid, lifecycle, lineageIds: [],
    createdAt: 1, updatedAt: 1, createdByUserId: "gm", updatedByUserId: "gm",
  }));
  return actor("Actor.line", "line", { state });
}
function environment(actors: GmHubTargetActor[], tokens: GmHubTargetToken[] = [], groups: any[] = []) {
  return {
    actors: () => actors,
    tokens: () => tokens,
    resolveActor: async (uuid: string) => actors.find((value) => value.uuid === uuid) ?? null,
    resolveToken: async (uuid: string) => tokens.find((value) => value.uuid === uuid) ?? null,
    savedGroups: () => groups,
  };
}
const filters = { mob: "include" as const };

test("selected linked Tokens deduplicate while unlinked synthetic Tokens retain identity", async () => {
  const descendant = actor("Actor.pc");
  const tokens: GmHubTargetToken[] = [
    { uuid: "Scene.s.Token.a", actor: descendant, document: { actorLink: true } },
    { uuid: "Scene.s.Token.b", actor: descendant, document: { actorLink: true } },
    { uuid: "Scene.s.Token.c", actor: descendant, document: { actorLink: false } },
    { uuid: "Scene.s.Token.d", actor: descendant, document: { actorLink: false } },
  ];
  const result = await resolveGmHubTargets({ schemaVersion: 1, mode: "selectedTokens", tokenUuids: tokens.map((value) => value.uuid), filters }, environment([descendant], tokens));
  assert.equal(result.eligible.length, 3);
  assert.equal(result.eligible.filter((value) => value.synthetic).length, 2);
  assert.equal(new Set(result.eligible.map((value) => value.targetId)).size, 3);
});

test("PC modes use only active members of configured Lines and never ownership fallback", async () => {
  const active = actor("Actor.active");
  const retired = actor("Actor.retired");
  const stray = actor("Actor.stray");
  const configured = line([{ uuid: active.uuid, lifecycle: "active" }, { uuid: retired.uuid, lifecycle: "retired" }]);
  const result = await resolveGmHubTargets({ schemaVersion: 1, mode: "allPlayerCharacters", filters }, environment([active, retired, stray, configured]));
  assert.deepEqual(result.eligible.map((value) => value.actorUuid), [active.uuid]);
  const disabled = await resolveGmHubTargets({ schemaVersion: 1, mode: "allPlayerCharacters", filters }, environment([active, line([{ uuid: active.uuid, lifecycle: "active" }], false)]));
  assert.equal(disabled.eligible.length, 0);
  assert.match(disabled.exclusions.at(-1)?.reason ?? "", /No configured Line/);
});

test("chosen, Scene, saved-group, missing, Mob, and Condition filters remain explicit", async () => {
  const pc = actor("Actor.pc", "descendant", { conditions: [{ id: "pain", rating: 2 }] });
  const mob = actor("Actor.mob", "npc", { mob: { ...defaultMobState("Actor.mob"), enabled: true, bodies: 10 } });
  const tokens = [{ uuid: "Scene.one.Token.pc", actor: pc, scene: { uuid: "Scene.one" }, document: { actorLink: true } }];
  const chosen = await resolveGmHubTargets({ schemaVersion: 1, mode: "chosenActors", actorUuids: [pc.uuid, "Actor.missing"], filters: { ...filters, hasCondition: { conditionId: "pain", present: true } } }, environment([pc, mob], tokens));
  assert.deepEqual(chosen.eligible.map((value) => value.actorUuid), [pc.uuid]);
  assert.equal(chosen.exclusions.length, 1);
  const onlyMob = await resolveGmHubTargets({ schemaVersion: 1, mode: "chosenActors", actorUuids: [pc.uuid, mob.uuid], filters: { mob: "only" } }, environment([pc, mob]));
  assert.deepEqual(onlyMob.eligible.map((value) => value.actorUuid), [mob.uuid]);
  const saved = await resolveGmHubTargets({ schemaVersion: 1, mode: "savedGroup", savedGroupId: "g", filters }, environment([pc], tokens, [{ groupId: "g", targets: [{ actorUuid: pc.uuid, tokenUuid: tokens[0]!.uuid }] }]));
  assert.equal(saved.eligible[0]?.tokenUuid, tokens[0]!.uuid);
});

test("mechanical revisions ignore biography but react to Conditions", async () => {
  const pc = actor("Actor.pc", "descendant", { biography: "first", conditions: [] });
  const query = { schemaVersion: 1 as const, mode: "chosenActors" as const, actorUuids: [pc.uuid], filters };
  const first = await resolveGmHubTargets(query, environment([pc]));
  pc.system.biography = "second";
  const second = await resolveGmHubTargets(query, environment([pc]));
  assert.equal(first.eligible[0]?.sourceRevision, second.eligible[0]?.sourceRevision);
  pc.system.conditions.push({ id: "pain", rating: 1 });
  const third = await resolveGmHubTargets(query, environment([pc]));
  assert.notEqual(second.eligible[0]?.sourceRevision, third.eligible[0]?.sourceRevision);
});

test("random selection is deterministic, without replacement, and validates X/source", () => {
  const eligible = [1, 2, 3].map((index) => ({ targetId: `t${index}` })) as any[];
  const rolls = [0.9, 0];
  const sample = sampleGmHubTargets(eligible, 2, () => rolls.shift()!);
  assert.deepEqual(sample.selected.map((value) => value.targetId), ["t3", "t1"]);
  assert.equal(new Set(sample.selected).size, 2);
  assert.throws(() => sampleGmHubTargets(eligible, 4, Math.random), /COUNT_INVALID/);
  assert.throws(() => sampleGmHubTargets(eligible, 1, () => 1), /SOURCE_INVALID/);
});
