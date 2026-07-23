import assert from "node:assert/strict";
import test from "node:test";
import { GroqProvider } from "../src/providers/groq.ts";

test("missing Groq credentials fail before any network request", async () => {
  let requested = false;
  const previous = globalThis.fetch;
  globalThis.fetch = async () => { requested = true; throw new Error("unexpected"); };
  try {
    const provider = new GroqProvider({ getApiKey: () => undefined });
    await assert.rejects(() => provider.generate({ messages: [], model: "test" }), /session Groq API key/);
    assert.equal(requested, false);
  } finally { globalThis.fetch = previous; }
});

test("compatible 0.9.0 contracts enable the isolated AI boundary", async () => {
  const hooks = new Map<string, (...args: any[]) => unknown>();
  const sourceCover = { phase: "awaitingCoverReview", proposals: [{ proposalId: "proposal-1" }] };
  const sourceProfile = { executionMode: "propose", coverPolicy: { mode: "none" } };
  const sourceProposal = { proposalId: "proposal-1", valid: true };
  const sourceMob = { actorUuid: "Actor.mob", bodies: 52, scale: "large", legalActions: [] };
  const sourceFormation = { layoutId: "wedge", representativeCap: 24 };
  const api: any = {
    version: "0.9.0",
    combat: { workflowForMessage() {}, legalActionsForWorkflow() {}, async coverViewForWorkflow() { return sourceCover; } },
    combatInstincts: { async profileForActor() { return sourceProfile; }, async proposalForWorkflow() { return sourceProposal; } },
    anatomy: { profileForActor() {}, legalActionsForActor() {} },
    mobs: {
      async getProfile() { return sourceMob; },
      async getAttackSequence() { return { sequenceId: "sequence-1", slots: [] }; },
      async getRoutCheckpoint() { return { id: "rout-1", state: "required" }; },
      async getFormation() { return sourceFormation; },
    },
  };
  Object.assign(globalThis, {
    Hooks: { once(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); }, on(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); } },
    game: { witchIron: { api } },
  });
  await import(`../src/main.ts?compatible=${Date.now()}`);
  hooks.get("ready")?.();
  const boundary: any = (globalThis as any).game.witchIronAiGm;
  assert.equal(boundary.version, "0.9.0"); assert.equal(boundary.compatible, true);
  assert.equal(boundary.mutationToolsEnabled, true); assert.equal(boundary.system, api);
  assert.equal(typeof boundary.system.combat.workflowForMessage, "function");
  assert.equal(typeof boundary.system.anatomy.profileForActor, "function");
  const cover = await boundary.views.coverForWorkflow("ChatMessage.1");
  const profile = await boundary.views.combatInstinctProfile("Actor.1");
  const proposal = await boundary.views.combatProposal("ChatMessage.1");
  const mob = await boundary.views.mobProfile("Actor.mob");
  const formation = await boundary.views.mobFormation("Actor.mob");
  assert.notEqual(cover, sourceCover); assert.equal(Object.isFrozen(cover), true); assert.equal(Object.isFrozen(cover.proposals), true);
  assert.notEqual(profile, sourceProfile); assert.equal(Object.isFrozen(profile), true);
  assert.notEqual(proposal, sourceProposal); assert.equal(Object.isFrozen(proposal), true);
  assert.notEqual(mob, sourceMob); assert.equal(Object.isFrozen(mob), true); assert.equal(Object.isFrozen(mob.legalActions), true);
  assert.notEqual(formation, sourceFormation); assert.equal(Object.isFrozen(formation), true);
});

test("incompatible contracts expose a clear error with mutation tools disabled", async () => {
  const hooks = new Map<string, (...args: any[]) => unknown>();
  const errors: string[] = [];
  const previous = console.error; console.error = (value) => errors.push(String(value));
  try {
    Object.assign(globalThis, {
      Hooks: { once(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); }, on(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); } },
      game: { witchIron: { api: { version: "0.5.0" } } },
    });
    await import(`../src/main.ts?incompatible=${Date.now()}`);
    hooks.get("ready")?.();
    const boundary: any = (globalThis as any).game.witchIronAiGm;
    assert.equal(boundary.compatible, false); assert.equal(boundary.mutationToolsEnabled, false);
    assert.match(boundary.compatibilityError, /requires API 0.9.0/); assert.equal(errors.length, 1);
  } finally { console.error = previous; }
});
