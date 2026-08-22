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

test("compatible 2.0.0 contracts enable the isolated AI boundary", async () => {
  const hooks = new Map<string, (...args: any[]) => unknown>();
  const sourceCover = { phase: "awaitingCoverReview", proposals: [{ proposalId: "proposal-1" }] };
  const sourceProfile = { executionMode: "propose", coverPolicy: { mode: "none" } };
  const sourceProposal = { proposalId: "proposal-1", valid: true };
  const sourceMob = { actorUuid: "Actor.mob", bodies: 52, scale: "large", legalActions: [] };
  const sourceFormation = { layoutId: "wedge", representativeCap: 24 };
  const sourceCampaign = { campaignId: "campaign-1", revision: 1, year: 12, season: "winter", phase: "betweenAdventures", events: [{ gmAuditNote: "secret" }], receipts: [] };
  const sourceLine = { actorUuid: "Actor.line", state: { heirs: 2, unlockedLineages: [{ lineageId: "witch", gmAuditNote: "secret" }] }, legalActions: [] };
  const sourceShop = { actorUuid: "Actor.pc", valid: true, lines: [{ lineId: "buy", gmAuditNote: "secret" }] };
  const api: any = {
    version: "2.0.0",
    combat: { workflowForMessage() {}, legalActionsForWorkflow() {}, async coverViewForWorkflow() { return sourceCover; } },
    combatInstincts: { async profileForActor() { return sourceProfile; }, async proposalForWorkflow() { return sourceProposal; } },
    anatomy: { profileForActor() {}, legalActionsForActor() {} },
    mobs: {
      async getProfile() { return sourceMob; },
      async getAttackSequence() { return { sequenceId: "sequence-1", slots: [] }; },
      async getRoutCheckpoint() { return { id: "rout-1", state: "required" }; },
      async getFormation() { return sourceFormation; },
    },
    campaign: { getState() { return sourceCampaign; } },
    worldTime: { getState() { return { revision: 1, instant: { year: 1, season: "winter" } }; } },
    needs: { async get() { return { revision: 1, needs: {} }; } },
    travel: { async get() { return undefined; } }, terrain: { async get() { return undefined; } },
    storms: { listActive() { return []; } }, seasons: { getLedger() { return undefined; } },
    inventory: { async get() { return {}; } },
    commerce: {
      async previewShop() { return sourceShop; },
      async getSellableInventory() { return { actorUuid: "Actor.pc", items: [] }; },
      async listTransactions() { return [{ transactionId: "trade", gmAuditNote: "secret" }]; },
      async getHiredServices() { return [{ serviceRecordId: "service", gmAuditNote: "secret" }]; },
    },
    lines: {
      async listVisible() { return [sourceLine]; }, async getDashboard() { return sourceLine; },
      async previewReplacement() { return { mode: "properHeir", candidateCount: 2 }; },
      async getElderEntitlement() { return { available: true, eligibleElders: [] }; },
    },
    gmHub: {
      async getAvailability() { return { available: true, activeGmUserId: "gm", hubRevision: 0 }; },
      getProcedureRegistry() { return []; },
      async resolveTargets() { return []; },
      async preview() { return { ok: true, commandType: "gmHub.preview.prepare", events: [] }; },
    },
    commands: { async execute(command: any) { return { ok: true, commandType: command.type, events: [] }; } },
    crafting: {
      getRegistry() { return { registryVersion: "2.0.0", rankedEffects: [] }; },
      async getRecipes() { return []; }, async getWorkflow() { return undefined; },
      async getActorAlchemy() { return { actorUuid: "Actor.pc", recipes: [] }; },
      async previewRecipe() { return { valid: true, crudeToxicity: 1 }; },
    },
  };
  Object.assign(globalThis, {
    Hooks: { once(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); }, on(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); } },
    game: { witchIron: { api } },
  });
  await import(`../src/main.ts?compatible=${Date.now()}`);
  hooks.get("ready")?.();
  const boundary: any = (globalThis as any).game.witchIronAiGm;
  assert.equal(boundary.version, "2.0.0"); assert.equal(boundary.compatible, true);
  assert.equal(boundary.mutationToolsEnabled, true); assert.notEqual(boundary.system, api);
  assert.equal(boundary.system.commands, undefined);
  assert.equal(typeof boundary.system.combat.workflowForMessage, "function");
  assert.equal(typeof boundary.system.anatomy.profileForActor, "function");
  const cover = await boundary.views.coverForWorkflow("ChatMessage.1");
  const profile = await boundary.views.combatInstinctProfile("Actor.1");
  const proposal = await boundary.views.combatProposal("ChatMessage.1");
  const mob = await boundary.views.mobProfile("Actor.mob");
  const formation = await boundary.views.mobFormation("Actor.mob");
  const campaign = await boundary.views.campaign();
  const lines = await boundary.views.visibleLines();
  const shop = await boundary.views.shopPreview({ actorUuid: "Actor.pc" });
  assert.notEqual(cover, sourceCover); assert.equal(Object.isFrozen(cover), true); assert.equal(Object.isFrozen(cover.proposals), true);
  assert.notEqual(profile, sourceProfile); assert.equal(Object.isFrozen(profile), true);
  assert.notEqual(proposal, sourceProposal); assert.equal(Object.isFrozen(proposal), true);
  assert.notEqual(mob, sourceMob); assert.equal(Object.isFrozen(mob), true); assert.equal(Object.isFrozen(mob.legalActions), true);
  assert.notEqual(formation, sourceFormation); assert.equal(Object.isFrozen(formation), true);
  assert.notEqual(campaign, sourceCampaign); assert.equal(Object.isFrozen(campaign), true);
  assert.equal(campaign.events[0].gmAuditNote, undefined);
  assert.notEqual(lines[0], sourceLine); assert.equal(Object.isFrozen(lines), true); assert.equal(Object.isFrozen(lines[0].state), true);
  assert.equal(lines[0].state.unlockedLineages[0].gmAuditNote, undefined);
  assert.notEqual(shop, sourceShop); assert.equal(Object.isFrozen(shop), true); assert.equal(shop.lines[0].gmAuditNote, undefined);
  await assert.rejects(() => boundary.tools.submitProposal({ type: "line.legacy.correct" }), /AI_GM_MUTATION_NOT_ALLOWED/);
  await assert.rejects(() => boundary.tools.submitProposal({ type: "commerce.shop.commit" }), /AI_GM_MUTATION_NOT_ALLOWED/);
  await assert.rejects(() => boundary.tools.submitProposal({ type: "worldTime.prepareAdvance" }), /AI_GM_MUTATION_NOT_ALLOWED/);
  const worldProposal = await boundary.tools.proposeWorldAction({ domain: "travel", action: "prepare a journey", actorUuids: ["Actor.pc"] });
  assert.equal(worldProposal.proposalOnly, true); assert.equal(worldProposal.cannotAttestOrSpendOrChooseOrRecover, true);
  const proposalResult = await boundary.tools.submitProposal({ type: "line.lineage.proposeUnlock", commandId: "p", lineActorUuid: "Actor.line", expectedRevision: 0, lineageId: "academic" });
  assert.equal(proposalResult.ok, true);
  const tradeProposal = await boundary.tools.submitProposal({ type: "commerce.trade.propose", commandId: "trade" });
  assert.equal(tradeProposal.ok, true);
  await assert.rejects(() => boundary.tools.submitProposal({
    type: "medical.treatment.propose", commandId: "invented-sterility",
    modifiers: { sterile: true },
    modifierEvidence: [{ type: "gmAttestation", note: "AI invented evidence" }],
  }), /AI_GM_MEDICAL_ATTESTATION_NOT_ALLOWED/);
  const medicalProposal = await boundary.tools.submitProposal({
    type: "medical.treatment.propose", commandId: "medical-proposal", modifiers: {},
  });
  assert.equal(medicalProposal.ok, true);
  const alchemyProposal = await boundary.tools.proposeAlchemyRecipe({ actorUuid: "Actor.pc", name: "Test Brew", essenceId: "bygorr", rankedEffectId: "bygorr.rank1.feral-fury", effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } });
  assert.equal(alchemyProposal.proposalOnly, true); assert.equal(alchemyProposal.cannotApproveAttestSpendRollUseCorrectOrRecover, true);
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
    assert.match(boundary.compatibilityError, /requires API 2.0.0/); assert.equal(errors.length, 1);
  } finally { console.error = previous; }
});
