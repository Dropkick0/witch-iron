import assert from "node:assert/strict";
import test from "node:test";
import type { AlchemyConcoctionItemDataV1, AlchemyIngredientSourceV1, CraftingCommandEnvelopeV1, CraftingWorldStateV1, ResolutionRecordV1 } from "@witch-iron/contracts";
import { defaultCraftingWorldState } from "../src/alchemy-state.ts";
import { executeAlchemyCommand, type AlchemyWorkflowEnvironment } from "../src/alchemy-workflow.ts";

function fixture(actorType = "descendant") {
  let state = defaultCraftingWorldState(); let id = 0; let user = { id: "player", isGM: false };
  const items = new Map<string, any>(); const resolutions = new Map<string, ResolutionRecordV1>(); const tokens = new Map<string, any>();
  const actor: any = { documentName: "Actor", uuid: `Actor.${actorType}`, name: actorType === "npc" ? "Apothecary NPC" : "Alchemist", type: actorType, isOwner: true, system: { tier: 5, alchemyEligibility: { eligible: true, sourceId: "gm-grant.alchemist" } }, items: { get: (itemId: string) => items.get(itemId), [Symbol.iterator]: () => items.values() }, testUserPermission: () => true };
  const target: any = { documentName: "Actor", uuid: "Actor.target", name: "Patient", type: "descendant", isOwner: true, system: { tier: 1 }, items: { get: () => undefined, [Symbol.iterator]: function* () {} }, testUserPermission: () => true };
  tokens.set("Scene.scene.Token.source", { uuid: "Scene.scene.Token.source", name: "The Brewer", actor });
  tokens.set("Scene.scene.Token.target", { uuid: "Scene.scene.Token.target", name: "The Patient", actor: target });
  const operations: string[] = []; const ingredientCommits: AlchemyIngredientSourceV1[][] = [];
  const environment: AlchemyWorkflowEnvironment = {
    user: () => user,
    getState: () => structuredClone(state), setState: async (next) => { state = structuredClone(next); },
    resolveActor: async (uuid) => uuid === actor.uuid ? actor : uuid === target.uuid ? target : null,
    resolveToken: async (uuid) => tokens.get(uuid) ?? null,
    resolveResolution: async (resolutionId) => resolutions.get(resolutionId),
    findSupersedingResolutionIds: async (resolutionId) => [...resolutions.values()]
      .filter((record) => record.links.some((link) => link.relation === "superseded" && link.resolutionId === resolutionId))
      .sort((left, right) => right.updatedAt - left.updatedAt || left.resolutionId.localeCompare(right.resolutionId))
      .map((record) => record.resolutionId),
    validateWorkAttestation: async () => true,
    createId: () => `id-${++id}`, now: () => 1_800_000_000_000 + id,
    commitIngredients: async (_actor, sources, commandId) => { operations.push(`ingredients:${commandId}`); ingredientCommits.push(structuredClone([...sources])); return { receiptIds: [`receipt:${commandId}`], totalSilverValue: sources.reduce((sum, entry) => sum + (entry.kind === "silver" ? entry.amount : 0), 0) }; },
    compensateIngredients: async (_actor, receiptIds) => { operations.push(`compensate-ingredients:${receiptIds.join(",")}`); },
    applyStress: async (_actor, amount, commandId) => { operations.push(`stress:${amount}:${commandId}`); return [`stress:${commandId}`]; },
    compensateStress: async (_actor, receiptIds, commandId) => { operations.push(`compensate-stress:${receiptIds.join(",")}:${commandId}`); },
    createConcoction: async (_actor, source, commandId) => { const itemId = `concoction-${id}`; items.set(itemId, { id: itemId, uuid: `${actor.uuid}.Item.${itemId}`, name: source.name, type: "concoction", parent: actor, system: { quantity: source.quantity, toxicity: source.toxicity, alchemy: structuredClone(source.alchemy) } }); operations.push(`create:${commandId}`); return { itemId, itemUuid: `${actor.uuid}.Item.${itemId}` }; },
    deleteConcoction: async (_actor, itemId) => { items.delete(itemId); operations.push(`delete:${itemId}`); },
    consumeDose: async (_actor, itemId, commandId) => { const item = items.get(itemId); if (!item || item.system.quantity < 1) throw new Error("no dose"); item.system.quantity -= 1; operations.push(`consume:${commandId}`); return { receiptId: `dose:${commandId}` }; },
    compensateDose: async (_actor, receiptId) => { operations.push(`compensate-dose:${receiptId}`); },
    applyCorruption: async (_actor, amount, commandId) => { operations.push(`corruption:${amount}:${commandId}`); return [`corruption:${commandId}`]; },
    compensateCorruption: async (_actor, receiptIds, commandId) => { operations.push(`compensate-corruption:${receiptIds.join(",")}:${commandId}`); },
    applyEffect: async (effectTarget, node, _context, commandId) => { operations.push(`effect:${node.nodeId}:${effectTarget?.uuid ?? "none"}:${commandId}`); return [`effect:${commandId}`]; },
    compensateEffects: async (receiptIds, commandId) => { operations.push(`compensate-effects:${receiptIds.join(",")}:${commandId}`); },
    rollFormula: async (formula, purpose) => ({ receiptId: `roll:${purpose}`, results: [1], total: formula.includes("d") ? 1 : Number(formula) }),
  };
  const command = (type: CraftingCommandEnvelopeV1["type"], payload: Record<string, unknown> = {}, refs: Partial<CraftingCommandEnvelopeV1> = {}): CraftingCommandEnvelopeV1 => {
    const recipe = refs.recipeId ? state.recipes.find((entry) => entry.recipeId === refs.recipeId) : undefined;
    const workflow = refs.workflowId ? state.workflows.find((entry) => entry.workflowId === refs.workflowId) : undefined;
    const useWorkflow = refs.useWorkflowId ? state.useWorkflows.find((entry) => entry.workflowId === refs.useWorkflowId) : undefined;
    const item = typeof payload.itemId === "string" ? items.get(payload.itemId) : undefined;
    return { schemaVersion: 1, commandId: `command-${id + 1}`, type, expectedRevision: state.revision,
      expectedActorRevision: 0, ...(recipe ? { expectedRecipeRevision: recipe.revision } : {}),
      ...(workflow ? { expectedWorkflowRevision: workflow.revision } : {}),
      ...(useWorkflow ? { expectedUseWorkflowRevision: useWorkflow.revision } : {}),
      ...(item ? { expectedItemRevision: Number(item.system.revision ?? 0) } : {}),
      userId: user.id, payload, ...refs };
  };
  const setUser = (idValue: string, isGM: boolean) => { user = { id: idValue, isGM }; };
  const addResolution = (resolutionId: string, actorUuid: string, hits: number, statId: "robustness" | "score" | "intelligence" | "finesse" = "intelligence", outcome: "success" | "failure" = "success") => resolutions.set(resolutionId, resolution(resolutionId, actorUuid, hits, statId, outcome));
  const addCorrectedResolution = (resolutionId: string, priorResolutionId: string, actorUuid: string, hits: number, statId: "intelligence" | "finesse" = "intelligence", outcome: "success" | "failure" = "success") => {
    const record = resolution(resolutionId, actorUuid, hits, statId, outcome);
    resolutions.set(resolutionId, { ...record, revision: 1, updatedAt: 2, links: [{ relation: "corrected", resolutionId: priorResolutionId }, { relation: "superseded", resolutionId: priorResolutionId }] });
  };
  return { actor, target, items, tokens, operations, ingredientCommits, environment, command, setUser, addResolution, addCorrectedResolution, state: () => state };
}

function resolution(id: string, actorUuid: string, hits: number, statId: "robustness" | "score" | "intelligence" | "finesse", outcome: "success" | "failure"): ResolutionRecordV1 {
  const skillContextId = statId === "intelligence" ? "research" : statId === "finesse" ? "trade" : statId === "robustness" ? "imbibe" : undefined;
  return { schemaVersion: 1, resolutionId: id, revision: 0, domain: "check", status: "completed", commandId: `check-${id}`, commandType: "check.roll", actingUserId: "player", createdAt: 1, updatedAt: 1, actorUuids: [actorUuid], itemUuids: [], sourceRevisions: {}, inputSnapshot: { kind: "check", actorUuid, actionId: "general.ability", statId, ...(skillContextId ? { skillContextId } : {}), previewId: "p", contextDigest: "d", selectedIds: [], originalRollIntent: "system", reverse: false, luckModifier: 0 }, outputSnapshot: { kind: "check", target: 50, modifiedTarget: 50, originalRoll: 20, roll: 20, reversed: false, naturalHits: hits, hits, outcome, evaluationId: "e" }, declaredCosts: [], committedCostReceiptIds: [], declaredConsequences: [], appliedConsequenceReceiptIds: [], eventIds: [], receiptIds: [], links: [] } as ResolutionRecordV1;
}

async function createApprovedRootBomb(f: ReturnType<typeof fixture>): Promise<string> {
  let receipt = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { name: "Root Bomb Batch", essenceId: "ynir", rankedEffectId: "alchemy.example.ynir.root-bomb", effectRank: 5, deliveryId: "throwPoint", generalEffects: { extraDosesToxicity: 2, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } }, { actorUuid: f.actor.uuid }), f.environment);
  const recipeId = String(receipt.result?.recipeId); await executeAlchemyCommand(f.command("crafting.alchemy.recipe.submit", {}, { recipeId }), f.environment);
  f.setUser("gm", true); await executeAlchemyCommand(f.command("crafting.alchemy.recipe.approve", {}, { recipeId }), f.environment); f.setUser("player", false); return recipeId;
}

test("complete Alchemy lifecycle commits ingredients, work, refinement, and one immutable batch", async () => {
  const f = fixture(); const recipeId = await createApprovedRootBomb(f);
  let receipt = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId }), f.environment); const workflowId = String(receipt.result?.workflowId);
  await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "silver", amount: 110 }] }, { workflowId }), f.environment);
  await executeAlchemyCommand(f.command("crafting.alchemy.work.begin", {}, { workflowId }), f.environment);
  f.setUser("gm", true); await executeAlchemyCommand(f.command("crafting.alchemy.work.attestComplete", { kind: "gmTimeAttestation", weeks: 5, sourceId: "alchemy-attestation:attestation-1", reason: "elapsedWorkConfirmed", note: "Five full weeks" }, { workflowId }), f.environment); f.setUser("player", false);
  f.addResolution("research", f.actor.uuid, 4); await executeAlchemyCommand(f.command("crafting.alchemy.refinement.research", { resolutionId: "research" }, { workflowId }), f.environment);
  f.addResolution("trade", f.actor.uuid, 2, "finesse"); await executeAlchemyCommand(f.command("crafting.alchemy.refinement.trade", { resolutionId: "trade" }, { workflowId }), f.environment);
  receipt = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.finalize", {}, { workflowId }), f.environment);
  assert.equal(receipt.status, "completed"); assert.equal(receipt.eventIds.length, 1); assert.equal(receipt.result?.finalToxicity, 1); assert.equal(receipt.result?.doseCount, 2);
  const workflow = f.state().workflows.find((entry) => entry.workflowId === workflowId)!; assert.equal(workflow.status, "completed"); assert.equal(workflow.output?.recipeId, recipeId);
  assert.equal(f.items.size, 1); const item = [...f.items.values()][0]!; assert.equal(item.system.quantity, 2); assert.equal(item.system.alchemy.batch.finalToxicity, 1); assert.ok(Object.isFrozen(receipt));
  assert.equal(f.state().receipts.filter((entry) => entry.commandId === receipt.commandId).length, 1);
});

test("Synthetic Token Alchemy revisions prefer the authoritative Inventory ledger", async () => {
  const f = fixture();
  f.actor.system.revision = 0;
  f.actor.system.inventory = { revision: 7 };
  const receipt = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", {
    name: "Synthetic Brewer Batch", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury",
    effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 },
  }, { actorUuid: f.actor.uuid, expectedActorRevision: 7 }), f.environment);
  assert.equal(receipt.status, "completed");
  await assert.rejects(() => executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", {
    name: "Stale Synthetic Batch", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury",
    effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 },
  }, { actorUuid: f.actor.uuid, expectedActorRevision: 0 }), f.environment), /ALCHEMY_ACTOR_REVISION_MISMATCH/);
});

test("an approved Recipe starts a batch for the owned command Actor while drafts remain owner-bound", async () => {
  const f = fixture();
  const recipeId = await createApprovedRootBomb(f);
  const tokenCrafter: any = {
    ...f.actor,
    uuid: "Scene.scene.Token.crafter.Actor.synthetic",
    name: "Token Brewer",
    system: { ...structuredClone(f.actor.system), inventory: { revision: 11 } },
  };
  const originalResolveActor = f.environment.resolveActor;
  f.environment.resolveActor = async (uuid) => uuid === tokenCrafter.uuid ? tokenCrafter : originalResolveActor(uuid);
  const started = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, {
    actorUuid: tokenCrafter.uuid,
    recipeId,
    expectedActorRevision: 11,
  }), f.environment);
  assert.equal(started.status, "completed");
  assert.equal(f.state().workflows.find((entry) => entry.workflowId === started.result?.workflowId)?.crafterActorUuid, tokenCrafter.uuid);

  const draft = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", {
    name: "Private Draft", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury",
    effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 },
  }, { actorUuid: f.actor.uuid }), f.environment);
  await assert.rejects(() => executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, {
    actorUuid: tokenCrafter.uuid,
    recipeId: String(draft.result?.recipeId),
    expectedActorRevision: 11,
  }), f.environment), /ALCHEMY_RECIPE_OWNER_REQUIRED/);
});

test("automatic ingredient funding consumes an owned listed item and charges Silver only for General Effects", async () => {
  const f = fixture();
  f.items.set("wolf-claw", { id: "wolf-claw", uuid: `${f.actor.uuid}.Item.wolf-claw`, name: "Renamed Trophy Claw", type: "trapping", system: { catalogId: "alchemy.ingredient.bygorr.wolf-claw", quantity: 2, revision: 4 } });
  const created = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { name: "Feral Batch", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury", effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 2, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } }, { actorUuid: f.actor.uuid }), f.environment);
  const recipeId = String(created.result?.recipeId);
  await executeAlchemyCommand(f.command("crafting.alchemy.recipe.submit", {}, { recipeId }), f.environment); f.setUser("gm", true); await executeAlchemyCommand(f.command("crafting.alchemy.recipe.approve", {}, { recipeId }), f.environment); f.setUser("player", false);
  const started = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId }), f.environment);
  await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { fundingMode: "automatic" }, { workflowId: String(started.result?.workflowId) }), f.environment);
  assert.deepEqual(f.ingredientCommits[0], [
    { kind: "exactItem", actorUuid: f.actor.uuid, itemId: "wolf-claw", itemUuid: `${f.actor.uuid}.Item.wolf-claw`, itemRevision: 4, quantity: 1 },
    { kind: "silver", amount: 10 },
  ]);
});

test("automatic ingredient funding purchases the listed ingredient when none is owned", async () => {
  const f = fixture();
  const created = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { name: "Feral Batch", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury", effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 2, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } }, { actorUuid: f.actor.uuid }), f.environment);
  const recipeId = String(created.result?.recipeId);
  await executeAlchemyCommand(f.command("crafting.alchemy.recipe.submit", {}, { recipeId }), f.environment); f.setUser("gm", true); await executeAlchemyCommand(f.command("crafting.alchemy.recipe.approve", {}, { recipeId }), f.environment); f.setUser("player", false);
  const started = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId }), f.environment);
  await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { fundingMode: "automatic" }, { workflowId: String(started.result?.workflowId) }), f.environment);
  assert.deepEqual(f.ingredientCommits[0], [{ kind: "silver", amount: 35 }]);
});

test("automatic ingredient authority ignores legacy, duplicate-name, and maliciously named Items without canonical identity", async () => {
  const f = fixture();
  f.items.set("legacy", { id: "legacy", uuid: `${f.actor.uuid}.Item.legacy`, name: "Wolf Claw", type: "trapping", system: { catalogId: "", quantity: 2, revision: 0, provenance: "legacy" } });
  f.items.set("homebrew", { id: "homebrew", uuid: `${f.actor.uuid}.Item.homebrew`, name: "  WOLF CLAW  ", type: "trapping", system: { quantity: 99, revision: 0, provenance: "homebrew" } });
  f.items.set("malicious", { id: "malicious", uuid: `${f.actor.uuid}.Item.malicious`, name: "Wolf Claw<script>alert(1)</script>", type: "trapping", system: { quantity: 99, revision: 0, provenance: "homebrew" } });
  const created = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { name: "Feral Batch", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury", effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 2, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } }, { actorUuid: f.actor.uuid }), f.environment);
  const recipeId = String(created.result?.recipeId); await executeAlchemyCommand(f.command("crafting.alchemy.recipe.submit", {}, { recipeId }), f.environment); f.setUser("gm", true); await executeAlchemyCommand(f.command("crafting.alchemy.recipe.approve", {}, { recipeId }), f.environment); f.setUser("player", false);
  const started = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId }), f.environment);
  await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { fundingMode: "automatic" }, { workflowId: String(started.result?.workflowId) }), f.environment);
  assert.deepEqual(f.ingredientCommits[0], [{ kind: "silver", amount: 35 }]);
});

test("multiple canonical stacks select the lowest exact UUID deterministically and reserve one purchase unit", async () => {
  const f = fixture();
  f.items.set("z-stack", { id: "z-stack", uuid: `${f.actor.uuid}.Item.z-stack`, name: "Wolf Claw Z", type: "trapping", system: { catalogId: "alchemy.ingredient.bygorr.wolf-claw", quantity: 4, revision: 2 } });
  f.items.set("a-stack", { id: "a-stack", uuid: `${f.actor.uuid}.Item.a-stack`, name: "Wolf Claw A", type: "trapping", system: { catalogId: "alchemy.ingredient.bygorr.wolf-claw", quantity: 3, revision: 7 } });
  const created = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { name: "Feral Batch", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury", effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } }, { actorUuid: f.actor.uuid }), f.environment);
  const started = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId: String(created.result?.recipeId) }), f.environment);
  await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { fundingMode: "automatic" }, { workflowId: String(started.result?.workflowId) }), f.environment);
  assert.deepEqual(f.ingredientCommits[0], [{ kind: "exactItem", actorUuid: f.actor.uuid, itemId: "a-stack", itemUuid: `${f.actor.uuid}.Item.a-stack`, itemRevision: 7, quantity: 1 }]);
});

test("finalization follows the current effective Research and Trade correction-chain records", async () => {
  const f = fixture(); const recipeId = await createApprovedRootBomb(f);
  let receipt = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId }), f.environment); const workflowId = String(receipt.result?.workflowId);
  await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "silver", amount: 110 }] }, { workflowId }), f.environment);
  await executeAlchemyCommand(f.command("crafting.alchemy.work.begin", {}, { workflowId }), f.environment);
  f.setUser("gm", true); await executeAlchemyCommand(f.command("crafting.alchemy.work.attestComplete", { kind: "gmTimeAttestation", weeks: 5, sourceId: "alchemy-attestation:correction", reason: "elapsedWorkConfirmed" }, { workflowId }), f.environment); f.setUser("player", false);
  f.addResolution("research-original", f.actor.uuid, -4, "intelligence", "failure");
  await executeAlchemyCommand(f.command("crafting.alchemy.refinement.research", { resolutionId: "research-original" }, { workflowId }), f.environment);
  f.addResolution("trade-original", f.actor.uuid, 0, "finesse", "failure");
  await executeAlchemyCommand(f.command("crafting.alchemy.refinement.trade", { resolutionId: "trade-original" }, { workflowId }), f.environment);
  f.addCorrectedResolution("research-corrected", "research-original", f.actor.uuid, 6, "intelligence", "success");
  f.addCorrectedResolution("trade-corrected", "trade-original", f.actor.uuid, 1, "finesse", "success");
  receipt = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.finalize", {}, { workflowId }), f.environment);
  assert.equal(receipt.result?.finalToxicity, 0);
  const completed = f.state().workflows.find((entry) => entry.workflowId === workflowId)!;
  assert.equal(completed.researchResolution?.resolutionId, "research-corrected");
  assert.equal(completed.researchResolution?.totalHits, 6);
  assert.equal(completed.tradeResolution?.resolutionId, "trade-corrected");
  assert.equal(completed.tradeResolution?.totalHits, 1);
});

test("idempotency returns the original receipt and changed payloads fail closed", async () => {
  const f = fixture(); const command = f.command("crafting.alchemy.recipe.create", { name: "Feral", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury", effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } }, { actorUuid: f.actor.uuid });
  const first = await executeAlchemyCommand(command, f.environment); const second = await executeAlchemyCommand(command, f.environment); assert.deepEqual(second, first);
  await assert.rejects(() => executeAlchemyCommand({ ...command, payload: { ...command.payload, name: "Changed" } }, f.environment), /COMMAND_ID_CONFLICT/);
});

test("non-ingested use skips Toxicity and applies branches sequentially", async () => {
  const f = fixture(); const alchemy: AlchemyConcoctionItemDataV1 = { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId: "recipe", recipeRevision: 0, batch: { batchId: "batch", recipeId: "recipe", recipeRevision: 0, workflowId: "craft", craftingReceiptId: "r", crafterActorUuid: f.actor.uuid, createdAt: 1, finalToxicity: 6, doseCount: 1 }, deliveryIds: ["throwPoint"], defaultDeliveryId: "throwPoint", automation: "automatic", effects: [{ nodeId: "entangle", kind: "conditionAdjust", automation: "automatic", duration: { kind: "instant" }, publicText: "Entangle 4", conditionId: "entangle", amountFormula: "4", operation: "apply" }], useNotes: [] };
  f.items.set("root", { id: "root", type: "concoction", system: { quantity: 1, alchemy } });
  let receipt = await executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "root", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: ["Scene.scene.Token.target"], deliveryId: "throwPoint" }, { actorUuid: f.actor.uuid }), f.environment); const useWorkflowId = String(receipt.result?.workflowId); assert.equal(receipt.result?.status, "readyToApply");
  receipt = await executeAlchemyCommand(f.command("alchemy.use.effect.commit", {}, { useWorkflowId }), f.environment); assert.equal(receipt.result?.status, "resolved"); assert.equal(f.operations.filter((entry) => entry.startsWith("effect:")).length, 1);
});

test("ingested Toxicity resolves Victory at a Cost, applies Corruption once, and consumes the dose", async () => {
  const f = fixture(); const common = { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId: "common", recipeRevision: 0, batch: { batchId: "batch", recipeId: "common", recipeRevision: 0, workflowId: "catalog", craftingReceiptId: "catalog", crafterActorUuid: f.actor.uuid, createdAt: 1, finalToxicity: 2, doseCount: 1 }, deliveryIds: ["ingestSelf"], defaultDeliveryId: "ingestSelf", automation: "assisted", effects: [], useNotes: [] } satisfies AlchemyConcoctionItemDataV1;
  f.items.set("dose", { id: "dose", type: "concoction", system: { quantity: 1, alchemy: common } });
  let receipt = await executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "dose", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: ["Scene.scene.Token.source"], deliveryId: "ingestSelf" }, { actorUuid: f.actor.uuid }), f.environment); const useWorkflowId = String(receipt.result?.workflowId); const branchId = f.state().useWorkflows[0]!.targetBranches[0]!.branchId;
  f.addResolution("toxicity", f.actor.uuid, 2, "robustness"); receipt = await executeAlchemyCommand(f.command("alchemy.use.toxicity.resolve", { branchId, resolutionId: "toxicity" }, { useWorkflowId }), f.environment);
  assert.equal(receipt.result?.outcome, "victoryAtCost"); assert.equal(receipt.result?.corruption, 1); assert.equal(f.items.get("dose").system.quantity, 0); assert.equal(f.operations.filter((entry) => entry.startsWith("corruption:")).length, 1);
});

test("NPC Toxicity requires NPC Score and never accepts an Ability roll", async () => {
  const f = fixture("npc"); const alchemy = { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId: "common", recipeRevision: 0, batch: { batchId: "batch", recipeId: "common", recipeRevision: 0, workflowId: "catalog", craftingReceiptId: "catalog", crafterActorUuid: f.actor.uuid, createdAt: 1, finalToxicity: 2, doseCount: 2 }, deliveryIds: ["ingestSelf"], defaultDeliveryId: "ingestSelf", automation: "automatic", effects: [], useNotes: [] } satisfies AlchemyConcoctionItemDataV1;
  f.items.set("dose", { id: "dose", type: "concoction", system: { quantity: 2, alchemy } });
  let receipt = await executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "dose", targetTokenUuids: ["Scene.scene.Token.source"], deliveryId: "ingestSelf" }, { actorUuid: f.actor.uuid }), f.environment); let useWorkflowId = String(receipt.result?.workflowId); let branchId = f.state().useWorkflows[0]!.targetBranches[0]!.branchId;
  f.addResolution("wrong", f.actor.uuid, 3, "robustness"); await assert.rejects(() => executeAlchemyCommand(f.command("alchemy.use.toxicity.resolve", { branchId, resolutionId: "wrong" }, { useWorkflowId }), f.environment), /NPC_SCORE_REQUIRED/);
  f.addResolution("score", f.actor.uuid, 3, "score"); receipt = await executeAlchemyCommand(f.command("alchemy.use.toxicity.resolve", { branchId, resolutionId: "score" }, { useWorkflowId }), f.environment); assert.equal(receipt.result?.outcome, "victory");
});

test("permissions, revision mismatches, inert talents, and unsupported content fail closed", async () => {
  const f = fixture(); f.actor.isOwner = false; f.actor.testUserPermission = () => false;
  await assert.rejects(() => executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { name: "Denied" }, { actorUuid: f.actor.uuid }), f.environment), /PERMISSION_DENIED/);
  f.actor.isOwner = true; const bad = f.command("crafting.alchemy.recipe.create", { name: "Bad", essenceId: "ynir", rankedEffectId: "unknown", effectRank: 8, deliveryId: "environment", generalEffects: {} }, { actorUuid: f.actor.uuid }); await assert.rejects(() => executeAlchemyCommand({ ...bad, expectedRevision: 99 }, f.environment), /REVISION_MISMATCH/);
});

test("work completion requires an authoritative Craft action or a reasoned GM time attestation", async () => {
  const f = fixture(); const recipeId = await createApprovedRootBomb(f); const started = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId }), f.environment); const workflowId = String(started.result?.workflowId);
  await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "silver", amount: 110 }] }, { workflowId }), f.environment); await executeAlchemyCommand(f.command("crafting.alchemy.work.begin", {}, { workflowId }), f.environment);
  f.environment.validateWorkAttestation = async ({ kind, sourceId, actorUuid }) => kind === "seasonalAction" && sourceId === "season-craft-1" && actorUuid === f.actor.uuid;
  await assert.rejects(() => executeAlchemyCommand(f.command("crafting.alchemy.work.attestComplete", { kind: "seasonalAction", weeks: 5, sourceId: "invented" }, { workflowId }), f.environment), /SOURCE_INVALID/);
  const linked = await executeAlchemyCommand(f.command("crafting.alchemy.work.attestComplete", { kind: "seasonalAction", weeks: 5, sourceId: "season-craft-1" }, { workflowId }), f.environment); assert.equal(linked.result?.status, "awaitingResearch");

  const f2 = fixture(); const recipe2 = await createApprovedRootBomb(f2); const started2 = await executeAlchemyCommand(f2.command("crafting.alchemy.workflow.start", {}, { recipeId: recipe2 }), f2.environment); const workflow2 = String(started2.result?.workflowId);
  await executeAlchemyCommand(f2.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "silver", amount: 110 }] }, { workflowId: workflow2 }), f2.environment); await executeAlchemyCommand(f2.command("crafting.alchemy.work.begin", {}, { workflowId: workflow2 }), f2.environment); f2.setUser("gm", true);
  await assert.rejects(() => executeAlchemyCommand(f2.command("crafting.alchemy.work.attestComplete", { kind: "gmTimeAttestation", weeks: 5, sourceId: "alchemy-attestation:1" }, { workflowId: workflow2 }), f2.environment), /REASON_REQUIRED/);
});

test("Precise Dilution is a one-week one-dose exact copy with no refinement Checks", async () => {
  const f = fixture(); f.actor.system.tier = 6; f.items.set("precise", { id: "precise", type: "talent", system: { canonicalId: "alchemy.talent.precise-dilution" } }); const recipeId = await createApprovedRootBomb(f); const next = structuredClone(f.state()); const recipe = next.recipes.find((entry) => entry.recipeId === recipeId)!; (recipe as any).exactFinalToxicity = 3; await f.environment.setState(next);
  const started = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", { preciseDilution: true }, { recipeId }), f.environment); const workflowId = String(started.result?.workflowId); assert.equal(f.state().workflows[0]?.workRequiredWeeks, 1);
  f.setUser("gm", true); await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "gmAttestation", userId: "gm", note: "One approved relevant ingredient" }] }, { workflowId }), f.environment); f.setUser("player", false);
  await executeAlchemyCommand(f.command("crafting.alchemy.work.begin", {}, { workflowId }), f.environment); await executeAlchemyCommand(f.command("crafting.alchemy.work.attestComplete", { kind: "seasonalAction", weeks: 1, sourceId: "season-craft-copy" }, { workflowId }), f.environment);
  assert.equal(f.state().workflows[0]?.status, "readyToFinalize"); const finished = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.finalize", {}, { workflowId }), f.environment); assert.equal(finished.result?.finalToxicity, 3); assert.equal(finished.result?.doseCount, 1); assert.equal(f.state().workflows[0]?.researchResolution, undefined); assert.equal(f.state().workflows[0]?.tradeResolution, undefined);
});

test("external final-persistence failure records compensation without duplicating the mutation", async () => {
  const f = fixture(); const recipeId = await createApprovedRootBomb(f); let receipt = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId }), f.environment); const workflowId = String(receipt.result?.workflowId);
  let calls = 0; const originalSet = f.environment.setState; f.environment.setState = async (next) => { calls += 1; if (calls === 2) throw new Error("persist failed"); await originalSet(next); };
  await assert.rejects(() => executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "silver", amount: 110 }] }, { workflowId }), f.environment), /persist failed/);
  assert.equal(f.operations.filter((entry) => entry.startsWith("ingredients:")).length, 1); assert.equal(f.operations.filter((entry) => entry.startsWith("compensate-ingredients:")).length, 1);
});

test("exact ingredients are resolved from the authoritative Item and stale or spoofed revisions fail closed", async () => {
  const f = fixture();
  f.items.set("ingredient", { id: "ingredient", type: "trapping", system: { catalogId: "alchemy.ingredient.bygorr.wolf-claw", quantity: 1, revision: 3 } });
  const created = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { name: "Feral Fury", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury", effectRank: 1, deliveryId: "ingestSelf", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } }, { actorUuid: f.actor.uuid }), f.environment);
  const recipeId = String(created.result?.recipeId); const started = await executeAlchemyCommand(f.command("crafting.alchemy.workflow.start", {}, { recipeId }), f.environment); const workflowId = String(started.result?.workflowId);
  await assert.rejects(() => executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "exactItem", actorUuid: f.actor.uuid, itemId: "ingredient", itemUuid: `${f.actor.uuid}.Item.ingredient`, itemRevision: 2, quantity: 1 }] }, { workflowId }), f.environment), /EXACT_INGREDIENT_INVALID/);
  f.items.get("ingredient").system.catalogId = "spoofed";
  await assert.rejects(() => executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "exactItem", actorUuid: f.actor.uuid, itemId: "ingredient", itemUuid: `${f.actor.uuid}.Item.ingredient`, itemRevision: 3, quantity: 1 }] }, { workflowId }), f.environment), /EXACT_INGREDIENT_INVALID/);
  f.items.get("ingredient").system.catalogId = "alchemy.ingredient.bygorr.wolf-claw";
  f.items.get("ingredient").uuid = `${f.actor.uuid}.Item.ingredient`;
  const committed = await executeAlchemyCommand(f.command("crafting.alchemy.ingredients.commit", { sources: [{ kind: "exactItem", actorUuid: f.actor.uuid, itemId: "ingredient", itemUuid: `${f.actor.uuid}.Item.ingredient`, itemRevision: 3, quantity: 1 }] }, { workflowId }), f.environment);
  assert.equal(committed.status, "completed");
});

test("self delivery rejects a different Token and use effects remain frozen after the source Item changes", async () => {
  const f = fixture(); const alchemy: AlchemyConcoctionItemDataV1 = { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId: "serum", recipeRevision: 0, batch: { batchId: "batch", recipeId: "serum", recipeRevision: 0, workflowId: "craft", craftingReceiptId: "receipt", crafterActorUuid: f.actor.uuid, createdAt: 1, finalToxicity: 0, doseCount: 2 }, deliveryIds: ["ingestSelf", "contactTarget"], defaultDeliveryId: "ingestSelf", automation: "automatic", effects: [{ nodeId: "original", kind: "conditionAdjust", automation: "automatic", duration: { kind: "instant" }, publicText: "Pain 1", conditionId: "pain", amountFormula: "1", operation: "apply" }], useNotes: [] };
  f.items.set("dose", { id: "dose", uuid: `${f.actor.uuid}.Item.dose`, type: "concoction", system: { quantity: 2, revision: 0, alchemy } });
  await assert.rejects(() => executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "dose", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: ["Scene.scene.Token.target"], deliveryId: "ingestSelf" }, { actorUuid: f.actor.uuid }), f.environment), /SELF_TARGET_REQUIRED/);
  const started = await executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "dose", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: ["Scene.scene.Token.target"], deliveryId: "contactTarget" }, { actorUuid: f.actor.uuid }), f.environment); const useWorkflowId = String(started.result?.workflowId);
  f.items.get("dose").system.alchemy.effects = [{ ...alchemy.effects[0], nodeId: "mutated" }];
  await executeAlchemyCommand(f.command("alchemy.use.effect.commit", {}, { useWorkflowId }), f.environment);
  assert.equal(f.operations.some((entry) => entry.includes("effect:original:")), true); assert.equal(f.operations.some((entry) => entry.includes("effect:mutated:")), false);
});

test("Area targets are discovered server-side in deterministic Token order with exact source-Token inclusion", async () => {
  const f = fixture(); f.tokens.set("Scene.scene.Token.same-actor", { uuid: "Scene.scene.Token.same-actor", name: "Brewer Double", actor: f.actor });
  const discoveryRequests: any[] = [];
  f.environment.resolveAreaTargets = async (request) => { discoveryRequests.push(structuredClone(request)); return [f.tokens.get("Scene.scene.Token.target"), f.tokens.get("Scene.scene.Token.same-actor"), f.tokens.get("Scene.scene.Token.source")]; };
  const area = (includesSourceToken: boolean): AlchemyConcoctionItemDataV1 => ({ alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId: "root", recipeRevision: 0, batch: { batchId: `batch-${includesSourceToken}`, recipeId: "root", recipeRevision: 0, workflowId: "craft", craftingReceiptId: "receipt", crafterActorUuid: f.actor.uuid, createdAt: 1, finalToxicity: 0, doseCount: 1 }, deliveryIds: ["throwPoint"], defaultDeliveryId: "throwPoint", automation: "automatic", effects: [{ nodeId: "roots", kind: "conditionAdjust", automation: "automatic", duration: { kind: "instant" }, publicText: "Entangle 4", conditionId: "entangle", amountFormula: "4", operation: "apply" }], areaRadiusFeet: 10, includesSourceToken, useNotes: [] });
  f.items.set("area", { id: "area", uuid: `${f.actor.uuid}.Item.area`, type: "concoction", system: { quantity: 2, revision: 0, alchemy: area(false) } });
  await assert.rejects(() => executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "area", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: ["Scene.scene.Token.target"], areaCenter: { kind: "tokenCenter", sceneUuid: "Scene.scene", tokenUuid: "Scene.scene.Token.target", x: 0, y: 0 }, deliveryId: "throwPoint" }, { actorUuid: f.actor.uuid }), f.environment), /AREA_TARGETS_ARE_SERVER_DISCOVERED/);
  let started = await executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "area", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: [], areaCenter: { kind: "tokenCenter", sceneUuid: "Scene.scene", tokenUuid: "Scene.scene.Token.target", x: 0, y: 0 }, deliveryId: "throwPoint" }, { actorUuid: f.actor.uuid }), f.environment);
  let use = f.state().useWorkflows.find((entry) => entry.workflowId === started.result?.workflowId)!; assert.deepEqual(use.targetBranches.map((entry) => entry.tokenUuid), ["Scene.scene.Token.same-actor", "Scene.scene.Token.target"]);
  assert.deepEqual(discoveryRequests[0], { center: { kind: "tokenCenter", sceneUuid: "Scene.scene", tokenUuid: "Scene.scene.Token.target", x: 0, y: 0 }, sourceTokenUuid: "Scene.scene.Token.source", radiusFeet: 10, includesSourceToken: false });
  await executeAlchemyCommand(f.command("alchemy.use.effect.commit", {}, { useWorkflowId: use.workflowId }), f.environment);
  assert.deepEqual(f.operations.filter((entry) => entry.startsWith("effect:roots:")).map((entry) => entry.split(":")[2]), [f.actor.uuid, f.target.uuid]);
  f.items.get("area").system.alchemy = area(true); f.items.get("area").system.revision = 1;
  started = await executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "area", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: [], areaCenter: { kind: "tokenCenter", sceneUuid: "Scene.scene", tokenUuid: "Scene.scene.Token.target", x: 0, y: 0 }, deliveryId: "throwPoint" }, { actorUuid: f.actor.uuid }), f.environment);
  use = f.state().useWorkflows.find((entry) => entry.workflowId === started.result?.workflowId)!; assert.deepEqual(use.targetBranches.map((entry) => entry.tokenUuid), ["Scene.scene.Token.same-actor", "Scene.scene.Token.source", "Scene.scene.Token.target"]);
});

test("Area use fails closed when authoritative discovery is unavailable or resolves no eligible Token", async () => {
  const f = fixture(); const area: AlchemyConcoctionItemDataV1 = { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId: "root", recipeRevision: 0, batch: { batchId: "batch", recipeId: "root", recipeRevision: 0, workflowId: "craft", craftingReceiptId: "receipt", crafterActorUuid: f.actor.uuid, createdAt: 1, finalToxicity: 0, doseCount: 2 }, deliveryIds: ["throwPoint"], defaultDeliveryId: "throwPoint", automation: "automatic", effects: [{ nodeId: "roots", kind: "conditionAdjust", automation: "automatic", duration: { kind: "instant" }, publicText: "Entangle 4", conditionId: "entangle", amountFormula: "4", operation: "apply" }], areaRadiusFeet: 10, includesSourceToken: false, useNotes: [] };
  f.items.set("area", { id: "area", uuid: `${f.actor.uuid}.Item.area`, type: "concoction", system: { quantity: 2, revision: 0, alchemy: area } });
  await assert.rejects(() => executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "area", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: [], areaCenter: { kind: "scenePoint", sceneUuid: "Scene.scene", x: 0, y: 0 }, deliveryId: "throwPoint" }, { actorUuid: f.actor.uuid }), f.environment), /AREA_DISCOVERY_UNAVAILABLE/);
  f.environment.resolveAreaTargets = async () => [f.tokens.get("Scene.scene.Token.source")];
  await assert.rejects(() => executeAlchemyCommand(f.command("alchemy.use.start", { itemId: "area", sourceTokenUuid: "Scene.scene.Token.source", targetTokenUuids: [], areaCenter: { kind: "scenePoint", sceneUuid: "Scene.scene", x: 0, y: 0 }, deliveryId: "throwPoint" }, { actorUuid: f.actor.uuid }), f.environment), /AREA_CONTAINS_NO_ELIGIBLE_TARGETS/);
  assert.equal(f.operations.some((entry) => entry.startsWith("consume:")), false);
});

test("custom recipes enforce one rank-bounded typed outcome and GM corrections append audit records", async () => {
  const f = fixture(); const base = { name: "Approved pain draught", essenceId: "bygorr", rankedEffectId: "alchemy.example.bygorr.feral-fury", effectRank: 1, deliveryId: "ingestTarget", generalEffects: { extraDosesToxicity: 0, durationToxicity: 0, rangeToxicity: 0, areaToxicity: 0 } };
  await assert.rejects(() => executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { ...base, customEffect: { description: "Pain", effectFamily: "condition", typedValue: "6", automation: "automatic", effects: [{ nodeId: "pain", kind: "conditionAdjust", automation: "automatic", duration: { kind: "instant" }, publicText: "Pain 6", conditionId: "pain", amountFormula: "6", operation: "apply" }] } }, { actorUuid: f.actor.uuid }), f.environment), /CUSTOM_CONDITION_BOUND_INVALID/);
  const created = await executeAlchemyCommand(f.command("crafting.alchemy.recipe.create", { ...base, customEffect: { description: "Pain", effectFamily: "condition", typedValue: "1", automation: "automatic", effects: [{ nodeId: "pain", kind: "conditionAdjust", automation: "automatic", duration: { kind: "instant" }, publicText: "Pain 1", conditionId: "pain", amountFormula: "1", operation: "apply" }] } }, { actorUuid: f.actor.uuid }), f.environment); const recipeId = String(created.result?.recipeId); assert.equal(f.state().recipes[0]?.approvalRequired, true);
  f.setUser("gm", true); const correction = await executeAlchemyCommand(f.command("alchemy.gm.correct", { targetKind: "recipe", targetId: recipeId, reason: "Clarified the approved narration", note: "No mechanical mutation." }), f.environment);
  assert.equal(correction.result?.corrected, true); assert.equal(f.state().corrections.length, 1); assert.equal(f.state().recipes[0]?.revision, 0);
  await assert.rejects(() => executeAlchemyCommand(f.command("alchemy.gm.correct", { targetKind: "recipe", targetId: recipeId, reason: "No", patch: { recipes: [] } }), f.environment), /CORRECTION/);
});
