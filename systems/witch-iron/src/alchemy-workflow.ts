import {
  ALCHEMY_CONTENT_REGISTRY_VERSION,
  ALCHEMY_RECIPE_SCHEMA_VERSION,
  ALCHEMY_USE_WORKFLOW_SCHEMA_VERSION,
  CRAFTING_WORKFLOW_SCHEMA_VERSION,
  RATED_CONDITION_IDS,
  type AlchemyConcoctionItemDataV1,
  type AlchemyEffectNodeV1,
  type AlchemyIngredientSourceV1,
  type AlchemyRecipeGeneralEffectsV1,
  type AlchemyRecipeV1,
  type AlchemyUseTargetBranchV1,
  type AlchemyUseWorkflowV1,
  type CraftingCommandEnvelopeV1,
  type CraftingCommandReceiptV1,
  type CraftingResolutionLocatorV1,
  type CraftingWorkflowV1,
  type CraftingWorldStateV1,
  type ResolutionRecordV1,
  type AreaCenterSnapshotV1,
} from "@witch-iron/contracts";
import {
  ALCHEMY_COMMON_CONCOCTIONS,
  ALCHEMY_GENERAL_EFFECTS,
  ALCHEMY_RANKED_EFFECTS,
  alchemyFinalToxicity,
  alchemyRecipePreview,
  stableRuleDigest,
} from "@witch-iron/rules";
import { normalizeCraftingWorldState } from "./alchemy-state.ts";

export interface AlchemyTokenDocument {
  uuid: string;
  name: string;
  hidden?: boolean;
  actor?: FoundryActorDocument | null;
  actorUuid?: string;
}

export interface AlchemyWorkflowEnvironment {
  user(): { id: string; isGM: boolean };
  getState(): CraftingWorldStateV1;
  setState(state: CraftingWorldStateV1): Promise<void>;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveToken(uuid: string): Promise<AlchemyTokenDocument | null>;
  resolveResolution(resolutionId: string): Promise<Readonly<ResolutionRecordV1> | undefined>;
  findSupersedingResolutionIds?(resolutionId: string): Promise<readonly string[]>;
  validateWorkAttestation?(request: Readonly<{ kind: "seasonalAction" | "gmTimeAttestation" | "preciseDilution"; sourceId: string; actorUuid: string; weeks: number; reason?: string }>): Promise<boolean>;
  resolveAreaTargets?(request: Readonly<{ center: AreaCenterSnapshotV1; sourceTokenUuid: string; radiusFeet: number; includesSourceToken: boolean }>): Promise<readonly AlchemyTokenDocument[]>;
  createId(): string;
  now(): number;
  commitIngredients?(actor: FoundryActorDocument, sources: readonly AlchemyIngredientSourceV1[], commandId: string): Promise<Readonly<{ receiptIds: readonly string[]; totalSilverValue: number }>>;
  compensateIngredients?(actor: FoundryActorDocument, receiptIds: readonly string[], commandId: string, reason: string): Promise<void>;
  applyStress?(actor: FoundryActorDocument, amount: number, commandId: string): Promise<readonly string[]>;
  compensateStress?(actor: FoundryActorDocument, receiptIds: readonly string[], commandId: string): Promise<void>;
  createConcoction?(actor: FoundryActorDocument, source: Readonly<{ name: string; quantity: number; toxicity: number; alchemy: AlchemyConcoctionItemDataV1 }>, commandId: string): Promise<Readonly<{ itemId: string; itemUuid: string }>>;
  deleteConcoction?(actor: FoundryActorDocument, itemId: string, commandId: string): Promise<void>;
  consumeDose?(actor: FoundryActorDocument, itemId: string, commandId: string): Promise<Readonly<{ receiptId: string }>>;
  compensateDose?(actor: FoundryActorDocument, receiptId: string, commandId: string): Promise<void>;
  applyCorruption?(actor: FoundryActorDocument, amount: number, commandId: string): Promise<readonly string[]>;
  compensateCorruption?(actor: FoundryActorDocument, receiptIds: readonly string[], commandId: string): Promise<void>;
  applyEffect?(target: FoundryActorDocument | null, node: Readonly<AlchemyEffectNodeV1>, context: Readonly<Record<string, unknown>>, commandId: string): Promise<readonly string[]>;
  compensateEffects?(receiptIds: readonly string[], commandId: string): Promise<void>;
  expireEffect?(actor: FoundryActorDocument, effectReceiptId: string, commandId: string): Promise<Readonly<{ contributionId?: string; snapshot: Readonly<Record<string, unknown>> }>>;
  restoreEffect?(actor: FoundryActorDocument, snapshot: Readonly<Record<string, unknown>>, commandId: string): Promise<void>;
  rollFormula?(formula: string, purpose: string): Promise<Readonly<{ receiptId: string; results: readonly number[]; total: number }>>;
}

export async function executeAlchemyCommand(command: CraftingCommandEnvelopeV1, environment: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  assertEnvelope(command, environment);
  const state = normalizeCraftingWorldState(environment.getState());
  const prior = state.receipts.find((entry) => entry.commandId === command.commandId)
    ?? state.migrationReceipts.find((entry) => entry.commandId === command.commandId);
  if (prior) {
    if (prior.payloadHash !== stableRuleDigest(command)) throw new Error("ALCHEMY_COMMAND_ID_CONFLICT");
    if (prior.status !== "completed" && prior.status !== "compensated") throw new Error("ALCHEMY_COMMAND_NEEDS_RECOVERY");
    return freeze(structuredClone(prior));
  }
  if (command.expectedRevision !== state.revision) throw new Error("ALCHEMY_WORLD_REVISION_MISMATCH");

  switch (command.type) {
    case "crafting.alchemy.recipe.create": return mutateRecipeCreate(command, state, environment);
    case "crafting.alchemy.recipe.amend": return mutateRecipeAmend(command, state, environment);
    case "crafting.alchemy.recipe.submit": return mutateRecipeStatus(command, state, environment, "submitted");
    case "crafting.alchemy.recipe.approve": return mutateRecipeStatus(command, state, environment, "approved");
    case "crafting.alchemy.recipe.reject": return mutateRecipeStatus(command, state, environment, "rejected");
    case "crafting.alchemy.recipe.archive": return mutateRecipeStatus(command, state, environment, "archived");
    case "crafting.alchemy.workflow.start": return startWorkflow(command, state, environment);
    case "crafting.alchemy.ingredients.commit": return commitIngredients(command, state, environment);
    case "crafting.alchemy.work.begin": return beginWork(command, state, environment);
    case "crafting.alchemy.work.attestComplete": return attestWork(command, state, environment);
    case "crafting.alchemy.refinement.research": return refine(command, state, environment, "research");
    case "crafting.alchemy.refinement.trade": return refine(command, state, environment, "trade");
    case "crafting.alchemy.workflow.finalize": return finalizeWorkflow(command, state, environment);
    case "crafting.alchemy.workflow.cancel": return cancelWorkflow(command, state, environment);
    case "crafting.alchemy.workflow.recover": return recoverWorkflow(command, state, environment);
    case "alchemy.use.start": return startUse(command, state, environment);
    case "alchemy.use.toxicity.resolve": return resolveToxicity(command, state, environment);
    case "alchemy.use.effect.commit": return commitUseEffects(command, state, environment);
    case "alchemy.use.cancel": return cancelUse(command, state, environment);
    case "alchemy.use.recover": return recoverUse(command, state, environment);
    case "alchemy.effect.expire": return expireEffect(command, state, environment);
    case "alchemy.gm.correct": return gmCorrect(command, state, environment);
    default: throw new Error(`ALCHEMY_COMMAND_NOT_IMPLEMENTED:${command.type}`);
  }
}

async function mutateRecipeCreate(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const actorUuid = required(command.actorUuid, "ALCHEMY_ACTOR_REQUIRED");
  const actor = await requireActor(actorUuid, env); assertOwner(actor, env.user());
  assertActorRevision(actor, command.expectedActorRevision);
  const recipeId = env.createId();
  const name = text(command.payload.name, "ALCHEMY_RECIPE_NAME_REQUIRED");
  const essenceId = text(command.payload.essenceId, "ALCHEMY_ESSENCE_REQUIRED") as AlchemyRecipeV1["essenceId"];
  const rankedEffectId = text(command.payload.rankedEffectId, "ALCHEMY_EFFECT_REQUIRED");
  const effectRank = positiveWhole(command.payload.effectRank, "ALCHEMY_EFFECT_RANK_INVALID") as AlchemyRecipeV1["effectRank"];
  const deliveryId = text(command.payload.deliveryId, "ALCHEMY_DELIVERY_REQUIRED") as AlchemyRecipeV1["deliveryId"];
  const generalEffects = general(command.payload.generalEffects);
  const includesSourceToken = Boolean(command.payload.includesSourceToken);
  const customEffect = validateCustomEffect(command.payload.customEffect, effectRank);
  const canonical = ALCHEMY_RANKED_EFFECTS.find((entry) => entry.id === rankedEffectId);
  if (!canonical && !customEffect) throw new Error("ALCHEMY_EFFECT_UNKNOWN");
  if (canonical && canonical.essenceId !== essenceId) throw new Error("ALCHEMY_ESSENCE_EFFECT_MISMATCH");
  const tier = actorTier(actor);
  if (canonical) {
    const preview = alchemyRecipePreview({ actorTier: tier, effectRank, rankedEffectId, deliveryId, generalEffects });
    if (!preview.valid) throw new Error(`ALCHEMY_RECIPE_INVALID:${preview.reasons.join("|")}`);
  } else if (effectRank > tier || ![1, 3, 5, 8].includes(effectRank)) throw new Error("ALCHEMY_EFFECT_RANK_EXCEEDS_TIER");
  const crudeToxicity = effectRank + Object.values(generalEffects).reduce((sum, entry) => sum + entry, 0);
  const timestamp = env.now();
  const publicNote = stringOrUndefined(command.payload.publicNote);
  const gmAuditNote = env.user().isGM ? stringOrUndefined(command.payload.gmAuditNote) : undefined;
  const recipe: AlchemyRecipeV1 = freeze({
    schemaVersion: ALCHEMY_RECIPE_SCHEMA_VERSION, recipeId, revision: 0, ownerActorUuid: actorUuid, name,
    status: "draft", essenceId, rankedEffectId, ...(customEffect ? { customEffect: structuredClone(customEffect) } : {}),
    effectRank, deliveryId, generalEffects, includesSourceToken, crudeToxicity, workWeeks: effectRank,
    approvalRequired: Boolean(customEffect) || canonical?.automation === "needsGmRuling" || Object.values(generalEffects).some((value) => value > 0),
    preciseDilution: false, createdByUserId: command.userId, createdAt: timestamp, updatedAt: timestamp,
    ...(publicNote ? { publicNote } : {}),
    ...(gmAuditNote ? { gmAuditNote } : {}),
  });
  return persist(command, state, env, { ...state, recipes: [...state.recipes, recipe] }, { recipeId, recipeRevision: 0, status: recipe.status });
}

async function mutateRecipeAmend(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { recipe, index } = recipeContext(command, state); const actor = await requireActor(recipe.ownerActorUuid, env); assertOwner(actor, env.user());
  assertActorRevision(actor, command.expectedActorRevision);
  if (!env.user().isGM && recipe.createdByUserId !== command.userId) throw new Error("ALCHEMY_RECIPE_PERMISSION_DENIED");
  if (!["draft", "rejected"].includes(recipe.status)) throw new Error("ALCHEMY_RECIPE_NOT_EDITABLE");
  const patch = object(command.payload.patch) ?? {}; const allowed = new Set(["name", "essenceId", "rankedEffectId", "customEffect", "effectRank", "deliveryId", "generalEffects", "includesSourceToken", "publicNote", "gmAuditNote"]);
  if (Object.keys(patch).some((key) => !allowed.has(key))) throw new Error("ALCHEMY_RECIPE_PATCH_FIELD_INVALID");
  const merged = { ...structuredClone(recipe), ...structuredClone(patch) } as AlchemyRecipeV1;
  const name = text(merged.name, "ALCHEMY_RECIPE_NAME_REQUIRED"); const generalEffects = general(merged.generalEffects);
  const canonical = ALCHEMY_RANKED_EFFECTS.find((entry) => entry.id === merged.rankedEffectId);
  if (!canonical && !merged.customEffect) throw new Error("ALCHEMY_EFFECT_UNKNOWN");
  if (merged.customEffect) { const validated = validateCustomEffect(merged.customEffect, merged.effectRank); if (!validated) throw new Error("ALCHEMY_CUSTOM_EFFECT_INVALID"); merged.customEffect = validated; }
  if (canonical) {
    if (canonical.essenceId !== merged.essenceId || canonical.rank !== merged.effectRank) throw new Error("ALCHEMY_ESSENCE_EFFECT_MISMATCH");
    const preview = alchemyRecipePreview({ actorTier: actorTier(actor), effectRank: merged.effectRank, rankedEffectId: merged.rankedEffectId, deliveryId: merged.deliveryId, generalEffects });
    if (!preview.valid) throw new Error(`ALCHEMY_RECIPE_INVALID:${preview.reasons.join("|")}`);
  } else if (merged.effectRank > actorTier(actor) || ![1, 3, 5, 8].includes(merged.effectRank)) throw new Error("ALCHEMY_EFFECT_RANK_EXCEEDS_TIER");
  const updated = { ...merged, name, generalEffects, crudeToxicity: merged.effectRank + Object.values(generalEffects).reduce((sum, entry) => sum + entry, 0), workWeeks: merged.effectRank,
    approvalRequired: Boolean(merged.customEffect) || canonical?.automation === "needsGmRuling" || Object.values(generalEffects).some((value) => value > 0), includesSourceToken: Boolean(merged.includesSourceToken), recipeId: recipe.recipeId, ownerActorUuid: recipe.ownerActorUuid,
    schemaVersion: 1 as const, revision: recipe.revision + 1, status: "draft" as const, updatedAt: env.now() };
  delete updated.approvedByUserId; delete updated.approvedAt;
  const recipes = state.recipes.map((entry, entryIndex) => entryIndex === index ? freeze(updated) : entry);
  return persist(command, state, env, { ...state, recipes }, { recipeId: recipe.recipeId, recipeRevision: updated.revision, status: updated.status });
}

async function mutateRecipeStatus(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment, status: AlchemyRecipeV1["status"]): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { recipe, index } = recipeContext(command, state); const actor = await requireActor(recipe.ownerActorUuid, env);
  if (status === "submitted") { assertOwner(actor, env.user()); if (!["draft", "rejected"].includes(recipe.status)) throw new Error("ALCHEMY_RECIPE_NOT_SUBMITTABLE"); }
  else if (status === "archived") { if (!env.user().isGM) assertOwner(actor, env.user()); if (recipe.status === "archived") throw new Error("ALCHEMY_RECIPE_ALREADY_ARCHIVED"); }
  else { assertGm(env); if (recipe.status !== "submitted") throw new Error("ALCHEMY_RECIPE_NOT_AWAITING_APPROVAL"); }
  const reason = stringOrUndefined(command.payload.reason);
  if (status === "rejected" && !reason) throw new Error("ALCHEMY_REJECTION_REASON_REQUIRED");
  const updatedRaw = { ...structuredClone(recipe), revision: recipe.revision + 1, status, updatedAt: env.now(), ...(status === "approved" ? { approvedByUserId: command.userId, approvedAt: env.now() } : {}), ...(status === "rejected" && reason ? { rejectionReason: reason } : {}), ...(status === "archived" ? { archivedAt: env.now() } : {}) };
  if (status === "approved") delete updatedRaw.rejectionReason;
  const updated: AlchemyRecipeV1 = freeze(updatedRaw);
  return persist(command, state, env, { ...state, recipes: state.recipes.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, { recipeId: recipe.recipeId, recipeRevision: updated.revision, status });
}

async function startWorkflow(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { recipe } = recipeContext(command, state);
  // An approved Recipe is an immutable blueprint that an owned Actor may use.
  // Draft/returned Recipes remain private to their authoring Actor. The
  // command Actor—not the Recipe's historical owner—is therefore the
  // authoritative crafter and Inventory revision domain for a new batch.
  // Older schema-1 callers omitted actorUuid and implicitly crafted for the
  // Recipe owner. Preserve that wire compatibility while current UI/API
  // callers identify the selected crafter explicitly.
  const crafterActorUuid = command.actorUuid ? required(command.actorUuid, "ALCHEMY_ACTOR_REQUIRED") : recipe.ownerActorUuid;
  if (recipe.status !== "approved" && recipe.ownerActorUuid !== crafterActorUuid) throw new Error("ALCHEMY_RECIPE_OWNER_REQUIRED");
  const actor = await requireActor(crafterActorUuid, env); assertOwner(actor, env.user());
  assertActorRevision(actor, command.expectedActorRevision);
  const preciseDilution = Boolean(command.payload.preciseDilution);
  if (recipe.status !== "approved" && recipe.approvalRequired) throw new Error("ALCHEMY_APPROVED_RECIPE_REQUIRED");
  if (!recipe.approvalRequired && !["draft", "approved"].includes(recipe.status)) throw new Error("ALCHEMY_RECIPE_UNAVAILABLE");
  if (preciseDilution && (!hasTalent(actor, "precise-dilution") || !recipe.approvedByUserId || recipe.effectRank >= actorTier(actor) || recipe.exactFinalToxicity === undefined)) throw new Error("ALCHEMY_PRECISE_DILUTION_ILLEGAL");
  const workflowId = env.createId();
  const workflow: CraftingWorkflowV1 = freeze({ schemaVersion: CRAFTING_WORKFLOW_SCHEMA_VERSION, workflowId, revision: 0, status: "awaitingIngredients", recipeId: recipe.recipeId, recipeRevision: recipe.revision, crafterActorUuid: actor.uuid, startedByUserId: command.userId, startedAt: env.now(), workRequiredWeeks: preciseDilution ? 1 : recipe.workWeeks, workCompletedWeeks: 0, preciseDilution, workAttestations: [], talentToxicityReduction: 0 });
  return persist(command, state, env, { ...state, workflows: [...state.workflows, workflow] }, { workflowId, status: workflow.status });
}

async function commitIngredients(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = workflowContext(command, state); const actor = await requireActor(workflow.crafterActorUuid, env); assertOwner(actor, env.user());
  assertActorRevision(actor, command.expectedActorRevision);
  if (workflow.status !== "awaitingIngredients") throw new Error("ALCHEMY_INGREDIENT_PHASE_ILLEGAL");
  if (!env.commitIngredients || !env.compensateIngredients) throw new Error("ALCHEMY_INGREDIENT_AUTHORITY_UNAVAILABLE");
  const recipe = state.recipes.find((entry) => entry.recipeId === workflow.recipeId && entry.revision === workflow.recipeRevision) ?? state.recipes.find((entry) => entry.recipeId === workflow.recipeId);
  if (!recipe) throw new Error("ALCHEMY_RECIPE_NOT_FOUND");
  const sources = command.payload.fundingMode === "automatic"
    ? automaticAlchemyIngredientPlan(recipe, workflow, actor).sources
    : ingredientSources(command.payload.sources);
  if (!sources.length) throw new Error("ALCHEMY_INGREDIENT_SOURCE_REQUIRED");
  for (const source of sources) if (source.kind === "gmAttestation" && !env.user().isGM) throw new Error("ALCHEMY_GM_ATTESTATION_REQUIRED");
  if (recipe.effectRank > actorTier(actor)) throw new Error("ALCHEMY_EFFECT_RANK_EXCEEDS_TIER");
  const overrideReason = stringOrUndefined(command.payload.eligibilityOverrideReason);
  if (!isAlchemist(actor) && !(env.user().isGM && overrideReason)) throw new Error("ALCHEMY_CRAFTER_NOT_ELIGIBLE");
  validateIngredientPlan(recipe, workflow, actor, sources, env);
  return preparedExternal(command, state, env, async () => {
    const committed = await env.commitIngredients!(actor, sources, `${command.commandId}:ingredients`);
    const ingredientCommit = freeze({ commitId: env.createId(), sources, totalSilverValue: committed.totalSilverValue, committedAt: env.now(), committedByUserId: command.userId, inventoryReceiptIds: committed.receiptIds });
    const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: "readyForWork" as const, ingredientCommit });
    return { next: { ...state, workflows: state.workflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, result: { workflowId: workflow.workflowId, status: updated.status, ingredientCommitId: ingredientCommit.commitId, inventoryReceiptIds: committed.receiptIds, ...(overrideReason ? { eligibilityOverrideReason: overrideReason } : {}) }, compensate: () => env.compensateIngredients!(actor, committed.receiptIds, `${command.commandId}:compensate`, "Alchemy ingredient commit failed") };
  });
}

export interface AutomaticAlchemyIngredientPlan {
  readonly sources: readonly AlchemyIngredientSourceV1[];
  readonly ingredientName: string;
  readonly ingredientId: string;
  readonly ingredientPriceSilver: number;
  readonly ownedIngredient?: Readonly<{ itemId: string; itemUuid: string; itemName: string; quantity: number }>;
  readonly ineligibleLegacyItems: readonly Readonly<{ itemId: string; itemUuid: string; itemName: string; reason: string }>[];
  readonly generalEffectSilver: number;
  readonly silverDue: number;
}

/**
 * Resolves the ordinary canonical ingredient path from authoritative Actor data.
 * An owned Item with the exact canonical ingredient identity is consumed first;
 * otherwise its listed value is paid in Silver. Display names never establish
 * identity. General Effect costs are always paid in Silver.
 */
export function automaticAlchemyIngredientPlan(
  recipe: Readonly<AlchemyRecipeV1>,
  workflow: Readonly<CraftingWorkflowV1>,
  actor: FoundryActorDocument,
): Readonly<AutomaticAlchemyIngredientPlan> {
  const effect = ALCHEMY_RANKED_EFFECTS.find((entry) => entry.id === recipe.rankedEffectId);
  if (!effect) throw new Error("ALCHEMY_CUSTOM_INGREDIENT_GM_ATTESTATION_REQUIRED");
  if (workflow.preciseDilution) throw new Error("ALCHEMY_PRECISE_DILUTION_INGREDIENT_APPROVAL_REQUIRED");
  const generalEffectSilver = generalEffectIngredientCost(recipe);
  const actorItems = [...actor.items];
  const item = actorItems
    .filter((entry) => Number(entry.system.quantity ?? 0) > 0 && isCanonicalIngredientItem(entry, effect))
    .sort((left, right) => exactItemUuid(left).localeCompare(exactItemUuid(right)) || String(left.id).localeCompare(String(right.id)))[0];
  // Name similarity is presentation-only. It warns the GM about legacy or
  // homebrew content that needs explicit identity configuration, but it can
  // never select, convert, reserve, or consume that Item.
  const ineligibleLegacyItems = actorItems
    .filter((entry) => Number(entry.system.quantity ?? 0) > 0 && !canonicalIngredientId(entry) && normalizeDisplayName(entry.name) === normalizeDisplayName(effect.ingredientName))
    .sort((left, right) => exactItemUuid(left).localeCompare(exactItemUuid(right)) || String(left.id).localeCompare(String(right.id)))
    .map((entry) => freeze({ itemId: entry.id, itemUuid: exactItemUuid(entry), itemName: entry.name, reason: "Missing canonical ingredient identity" }));
  const sources: AlchemyIngredientSourceV1[] = [];
  if (item) sources.push({ kind: "exactItem", actorUuid: actor.uuid, itemId: item.id, itemUuid: exactItemUuid(item), itemRevision: itemRevision(item), quantity: 1 });
  const silverDue = generalEffectSilver + (item ? 0 : effect.ingredientPriceSilver);
  if (silverDue > 0) sources.push({ kind: "silver", amount: silverDue });
  return freeze({
    sources,
    ingredientName: effect.ingredientName,
    ingredientId: effect.ingredientId,
    ingredientPriceSilver: effect.ingredientPriceSilver,
    ...(item ? { ownedIngredient: { itemId: item.id, itemUuid: exactItemUuid(item), itemName: item.name, quantity: Number(item.system.quantity ?? 0) } } : {}),
    ineligibleLegacyItems,
    generalEffectSilver,
    silverDue,
  });
}

async function beginWork(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = workflowContext(command, state); const actor = await requireActor(workflow.crafterActorUuid, env); assertOwner(actor, env.user());
  if (workflow.status !== "readyForWork") throw new Error("ALCHEMY_WORK_PHASE_ILLEGAL");
  const rapid = Boolean(command.payload.rapidAlchemy); if (rapid && !hasTalent(actor, "rapid-alchemy")) throw new Error("ALCHEMY_RAPID_TALENT_REQUIRED");
  if (rapid && (!env.applyStress || !env.compensateStress)) throw new Error("ALCHEMY_STRESS_AUTHORITY_UNAVAILABLE");
  const attestation = freeze({ attestationId: env.createId(), kind: rapid ? "rapidAlchemy" as const : "gmTimeAttestation" as const, weeks: rapid ? workflow.workRequiredWeeks : 0, ...(rapid ? { sourceId: "alchemy.talent.rapid-alchemy", reason: "talentAcceleration", stressApplied: 1 } : {}), userId: command.userId, timestamp: env.now(), note: rapid ? "Rapid Alchemy (Talent): one minute per Effect Rank; no clock or Seasonal Action advancement." : "Work begun; completion requires linked Craft action or GM time attestation." });
  if (rapid) return preparedExternal(command, state, env, async () => {
    const stressReceiptIds = await env.applyStress!(actor, 1, `${command.commandId}:stress`);
    const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: "awaitingResearch" as const, workCompletedWeeks: workflow.workRequiredWeeks, workAttestations: [...workflow.workAttestations, attestation] });
    return { next: { ...state, workflows: state.workflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, result: { workflowId: workflow.workflowId, status: updated.status, rapidAlchemy: true, stressReceiptIds }, compensate: () => env.compensateStress!(actor, stressReceiptIds, `${command.commandId}:stress:compensate`) };
  });
  const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: "workInProgress" as const, workAttestations: [...workflow.workAttestations, attestation] });
  return persist(command, state, env, { ...state, workflows: state.workflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, { workflowId: workflow.workflowId, status: updated.status });
}

async function attestWork(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = workflowContext(command, state); const actor = await requireActor(workflow.crafterActorUuid, env);
  if (workflow.status !== "workInProgress") throw new Error("ALCHEMY_WORK_ATTEST_PHASE_ILLEGAL");
  const kind = String(command.payload.kind ?? ""); if (kind !== "seasonalAction" && kind !== "gmTimeAttestation" && kind !== "preciseDilution") throw new Error("ALCHEMY_WORK_ATTESTATION_INVALID");
  if (kind !== "seasonalAction") assertGm(env); else assertOwner(actor, env.user());
  const weeks = positiveWhole(command.payload.weeks, "ALCHEMY_WORK_WEEKS_INVALID");
  const sourceId = text(command.payload.sourceId, "ALCHEMY_WORK_SOURCE_REQUIRED");
  const reason = stringOrUndefined(command.payload.reason);
  if (kind !== "seasonalAction" && !reason) throw new Error("ALCHEMY_WORK_ATTESTATION_REASON_REQUIRED");
  if (!env.validateWorkAttestation || !await env.validateWorkAttestation({ kind, sourceId, actorUuid: actor.uuid, weeks, ...(reason ? { reason } : {}) })) throw new Error("ALCHEMY_WORK_ATTESTATION_SOURCE_INVALID");
  if (workflow.workAttestations.some((entry) => entry.kind === kind && entry.sourceId === sourceId)) throw new Error("ALCHEMY_WORK_ATTESTATION_ALREADY_LINKED");
  const completed = Math.min(workflow.workRequiredWeeks, workflow.workCompletedWeeks + weeks);
  const note = stringOrUndefined(command.payload.note);
  const attestation = freeze({ attestationId: env.createId(), kind, weeks, sourceId, userId: command.userId, timestamp: env.now(), ...(reason ? { reason } : {}), ...(note ? { note } : {}) });
  const status = completed >= workflow.workRequiredWeeks ? (workflow.preciseDilution ? "readyToFinalize" : "awaitingResearch") : "workInProgress";
  const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status, workCompletedWeeks: completed, workAttestations: [...workflow.workAttestations, attestation] }) as CraftingWorkflowV1;
  return persist(command, state, env, { ...state, workflows: state.workflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, { workflowId: workflow.workflowId, status, workCompletedWeeks: completed });
}

async function refine(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment, phase: "research" | "trade"): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = workflowContext(command, state); const actor = await requireActor(workflow.crafterActorUuid, env); assertOwner(actor, env.user());
  const expected = phase === "research" ? "awaitingResearch" : "awaitingTrade"; if (workflow.status !== expected) throw new Error("ALCHEMY_REFINEMENT_PHASE_ILLEGAL");
  const resolutionId = text(command.payload.resolutionId, "ALCHEMY_RESOLUTION_REQUIRED"); const locator = await checkLocator(resolutionId, actor.uuid, phase, env);
  const useDevilsBrew = phase === "research" && Boolean(command.payload.devilsBrew);
  const devil = useDevilsBrew ? devilsBrewPlan(command, actor, env) : undefined;
  const talentReduction = devil?.reduction ?? 0;
  const nextWorkflow = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: phase === "research" ? "awaitingTrade" as const : "readyToFinalize" as const, ...(phase === "research" ? { researchResolution: locator } : { tradeResolution: locator }), talentToxicityReduction: workflow.talentToxicityReduction + talentReduction });
  const next = { ...state, workflows: state.workflows.map((entry, entryIndex) => entryIndex === index ? nextWorkflow : entry) };
  if (!devil) return persist(command, state, env, next, { workflowId: workflow.workflowId, status: nextWorkflow.status, resolutionId, creditedHits: locator.totalHits, talentReduction });
  return preparedExternal(command, state, env, async () => {
    const stressReceiptIds = await env.applyStress!(actor, devil.stress, devil.commandId);
    return { next, result: { workflowId: workflow.workflowId, status: nextWorkflow.status, resolutionId, creditedHits: locator.totalHits, talentReduction, stressReceiptIds, priorUseCount: devil.priorUseCount }, compensate: () => env.compensateStress!(actor, stressReceiptIds, `${devil.commandId}:compensate`) };
  });
}

function devilsBrewPlan(command: CraftingCommandEnvelopeV1, actor: FoundryActorDocument, env: AlchemyWorkflowEnvironment): Readonly<{ reduction: number; stress: number; priorUseCount: number; commandId: string }> {
  if (!hasTalent(actor, "devils-brew")) throw new Error("ALCHEMY_DEVILS_BREW_TALENT_REQUIRED");
  if (!env.user().isGM && command.payload.priorUseCount === undefined) throw new Error("ALCHEMY_DEVILS_BREW_PRIOR_USE_ATTESTATION_REQUIRED");
  const priorUseCount = whole(command.payload.priorUseCount, "ALCHEMY_DEVILS_BREW_COUNT_INVALID"); const reason = text(command.payload.priorUseReason, "ALCHEMY_DEVILS_BREW_REASON_REQUIRED");
  if (!env.applyStress || !env.compensateStress) throw new Error("ALCHEMY_STRESS_AUTHORITY_UNAVAILABLE");
  return freeze({ reduction: actorTier(actor), stress: 1 + priorUseCount, priorUseCount, commandId: `${command.commandId}:devils-brew:${stableRuleDigest({ priorUseCount, reason })}` });
}

async function finalizeWorkflow(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = workflowContext(command, state); const actor = await requireActor(workflow.crafterActorUuid, env); assertOwner(actor, env.user());
  if (workflow.status !== "readyToFinalize") throw new Error("ALCHEMY_FINALIZE_PHASE_ILLEGAL"); if (!env.createConcoction || !env.deleteConcoction) throw new Error("ALCHEMY_OUTPUT_AUTHORITY_UNAVAILABLE");
  const recipe = state.recipes.find((entry) => entry.recipeId === workflow.recipeId && entry.revision === workflow.recipeRevision) ?? state.recipes.find((entry) => entry.recipeId === workflow.recipeId);
  if (!recipe) throw new Error("ALCHEMY_RECIPE_NOT_FOUND"); const effect = ALCHEMY_RANKED_EFFECTS.find((entry) => entry.id === recipe.rankedEffectId);
  const researchResolution = workflow.researchResolution
    ? await resolveCraftingCheckLocator(workflow.researchResolution.resolutionId, actor.uuid, "research", env)
    : undefined;
  const tradeResolution = workflow.tradeResolution
    ? await resolveCraftingCheckLocator(workflow.tradeResolution.resolutionId, actor.uuid, "trade", env)
    : undefined;
  const researchHits = researchResolution?.totalHits ?? 0; const tradeHits = tradeResolution?.totalHits ?? 0;
  const finalToxicity = workflow.preciseDilution && recipe.exactFinalToxicity !== undefined ? recipe.exactFinalToxicity : alchemyFinalToxicity(recipe.crudeToxicity, researchHits, tradeHits, workflow.talentToxicityReduction);
  const doseCount = workflow.preciseDilution ? 1 : 1 + generalDoseCount(recipe.generalEffects.extraDosesToxicity); const batchId = env.createId();
  return preparedExternal(command, state, env, async () => {
    const batch = freeze({ batchId, recipeId: recipe.recipeId, recipeRevision: recipe.revision, workflowId: workflow.workflowId, craftingReceiptId: command.commandId, crafterActorUuid: actor.uuid, createdAt: env.now(), finalToxicity, doseCount });
    const areaRadiusFeet = generalDistance(recipe.generalEffects.areaToxicity, "area") ?? effect?.baseAreaRadiusFeet;
    const rangeFeet = generalDistance(recipe.generalEffects.rangeToxicity, "range") ?? effect?.baseRangeFeet;
    const effects = applyDurationOverride(recipe.customEffect?.effects ?? effect?.effects ?? [], recipe.generalEffects.durationToxicity);
    const alchemy: AlchemyConcoctionItemDataV1 = freeze({ alchemySchemaVersion: 1, registryVersion: ALCHEMY_CONTENT_REGISTRY_VERSION, configurationStatus: "configured", recipeId: recipe.recipeId, recipeRevision: recipe.revision, batch, deliveryIds: recipe.customEffect ? [recipe.deliveryId] : effect?.deliveryIds ?? [recipe.deliveryId], defaultDeliveryId: recipe.deliveryId, automation: recipe.customEffect?.automation ?? effect?.automation ?? "needsGmRuling", effects, ...(rangeFeet ? { rangeFeet } : {}), ...(areaRadiusFeet ? { areaRadiusFeet, includesSourceToken: recipe.includesSourceToken } : {}), useNotes: [] });
    const created = await env.createConcoction!(actor, { name: recipe.name, quantity: doseCount, toxicity: finalToxicity, alchemy }, `${command.commandId}:output`);
    const output = freeze({ ...batch, craftingReceiptId: created.itemUuid }); const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: "completed" as const, ...(researchResolution ? { researchResolution } : {}), ...(tradeResolution ? { tradeResolution } : {}), finalToxicity, output });
    const learnedRecipe = workflow.preciseDilution || recipe.exactFinalToxicity === finalToxicity ? recipe : freeze({ ...structuredClone(recipe), revision: recipe.revision + 1, exactFinalToxicity: finalToxicity, updatedAt: env.now() });
    return { next: { ...state, recipes: state.recipes.map((entry) => entry.recipeId === recipe.recipeId ? learnedRecipe : entry), workflows: state.workflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, result: { workflowId: workflow.workflowId, status: updated.status, itemId: created.itemId, itemUuid: created.itemUuid, batchId, finalToxicity, doseCount, learnedRecipeRevision: learnedRecipe.revision }, compensate: () => env.deleteConcoction!(actor, created.itemId, `${command.commandId}:compensate`) };
  });
}

async function cancelWorkflow(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = workflowContext(command, state); const actor = await requireActor(workflow.crafterActorUuid, env); assertOwner(actor, env.user());
  if (["completed", "cancelled", "compensated"].includes(workflow.status)) throw new Error("ALCHEMY_WORKFLOW_TERMINAL");
  const reason = text(command.payload.reason, "ALCHEMY_CANCELLATION_REASON_REQUIRED");
  const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: "cancelled" as const, cancellationReason: reason });
  return persist(command, state, env, { ...state, workflows: state.workflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, { workflowId: workflow.workflowId, status: updated.status, ingredientsRefunded: false, requiresGmRuling: Boolean(workflow.ingredientCommit) });
}

async function recoverWorkflow(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  assertGm(env); const { workflow, index } = workflowContext(command, state); if (!["needsRecovery", "compensated"].includes(workflow.status)) throw new Error("ALCHEMY_WORKFLOW_NOT_RECOVERABLE");
  const reason = text(command.payload.reason, "ALCHEMY_RECOVERY_REASON_REQUIRED"); const status = String(command.payload.status ?? "cancelled"); if (!["cancelled", "readyForWork", "readyToFinalize"].includes(status)) throw new Error("ALCHEMY_RECOVERY_STATUS_INVALID");
  const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status, recoveryReason: reason }) as CraftingWorkflowV1;
  return persist(command, state, env, { ...state, workflows: state.workflows.map((entry, entryIndex) => entryIndex === index ? updated : entry), recoveryCases: state.recoveryCases.map((entry) => entry.workflowId === workflow.workflowId && entry.status === "open" ? { ...entry, status: "resolved" as const, resolvedAt: env.now(), resolvedByUserId: command.userId } : entry) }, { workflowId: workflow.workflowId, status });
}

async function startUse(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const actorUuid = required(command.actorUuid, "ALCHEMY_ACTOR_REQUIRED"); const actor = await requireActor(actorUuid, env); assertOwner(actor, env.user());
  assertActorRevision(actor, command.expectedActorRevision);
  const itemId = text(command.payload.itemId, "ALCHEMY_ITEM_REQUIRED"); const item = actor.items.get(itemId); if (!item || item.type !== "concoction") throw new Error("ALCHEMY_CONCOCTION_NOT_FOUND");
  if (command.expectedItemRevision === undefined || command.expectedItemRevision !== itemRevision(item)) throw new Error("ALCHEMY_ITEM_REVISION_MISMATCH");
  const alchemy = item.system.alchemy as AlchemyConcoctionItemDataV1 | undefined; if (!alchemy || alchemy.configurationStatus !== "configured" || !alchemy.batch) throw new Error("ALCHEMY_CONCOCTION_NEEDS_CONFIGURATION");
  const deliveryId = String(command.payload.deliveryId ?? alchemy.defaultDeliveryId ?? "") as AlchemyUseWorkflowV1["deliveryId"]; if (!alchemy.deliveryIds.includes(deliveryId)) throw new Error("ALCHEMY_DELIVERY_ILLEGAL");
  if (!env.consumeDose || !env.compensateDose) throw new Error("ALCHEMY_DOSE_AUTHORITY_UNAVAILABLE"); const tokenUuids = strings(command.payload.targetTokenUuids);
  const sourceTokenUuid = stringOrUndefined(command.payload.sourceTokenUuid);
  const sourceToken = sourceTokenUuid ? await env.resolveToken(sourceTokenUuid) : null;
  if (sourceTokenUuid && (!sourceToken || (sourceToken.actor?.uuid ?? sourceToken.actorUuid) !== actor.uuid)) throw new Error("ALCHEMY_SOURCE_TOKEN_ACTOR_MISMATCH");
  const targetItemId = stringOrUndefined(command.payload.targetItemId);
  const targetItem = targetItemId ? actor.items.get(targetItemId) : undefined;
  if (deliveryId === "applyToWeapon" && (!targetItem || targetItem.type !== "weapon")) throw new Error("ALCHEMY_TARGET_WEAPON_REQUIRED");
  if (deliveryId !== "applyToWeapon" && targetItemId) throw new Error("ALCHEMY_TARGET_ITEM_ILLEGAL");
  const areaRadiusFeet = Number(alchemy.areaRadiusFeet ?? 0);
  let targets: readonly AlchemyUseTargetBranchV1[];
  if (areaRadiusFeet > 0) {
    if (tokenUuids.length) throw new Error("ALCHEMY_AREA_TARGETS_ARE_SERVER_DISCOVERED");
    if (!sourceTokenUuid || !env.resolveAreaTargets) throw new Error("ALCHEMY_AREA_DISCOVERY_UNAVAILABLE");
    const center = areaCenter(command.payload.areaCenter);
    const discovered = await env.resolveAreaTargets({ center, sourceTokenUuid, radiusFeet: areaRadiusFeet, includesSourceToken: Boolean(alchemy.includesSourceToken) });
    const eligible = discovered.filter((entry) => alchemy.includesSourceToken === true || entry.uuid !== sourceTokenUuid);
    if (!eligible.length) throw new Error("ALCHEMY_AREA_CONTAINS_NO_ELIGIBLE_TARGETS");
    targets = await buildUseBranches(eligible.map((entry) => entry.uuid).sort((left, right) => left.localeCompare(right)), { ...env, resolveToken: async (uuid) => eligible.find((entry) => entry.uuid === uuid) ?? null });
  } else {
    targets = (deliveryId === "ingestSelf" || deliveryId === "applyToWeapon") && tokenUuids.length === 0
      ? freeze([{ branchId: env.createId(), actorUuid: actor.uuid, actorName: actor.name, hidden: false, status: "pending" as const, effectReceiptIds: [], corruptionApplied: 0 }])
      : await buildUseBranches(tokenUuids, env);
  }
  validateUseTargets(deliveryId, actor.uuid, sourceTokenUuid, targets);
  const ingested = deliveryId === "ingestSelf" || deliveryId === "ingestTarget" || deliveryId === "feedCreature";
  return preparedExternal(command, state, env, async () => {
    const consumed = await env.consumeDose!(actor, itemId, `${command.commandId}:dose`); const toxicity = alchemy.batch!.finalToxicity;
    const branches: readonly AlchemyUseTargetBranchV1[] = targets.map((entry) => freeze({ ...entry, status: ingested && toxicity > 0 ? "awaitingToxicity" as const : "ready" as const, ...(ingested && toxicity === 0 ? { toxicityOutcome: "bypassed" as const } : {}) }));
    const workflowId = env.createId(); const status = branches.some((entry) => entry.status === "awaitingToxicity") ? "awaitingToxicity" : "readyToApply";
    const workflow: AlchemyUseWorkflowV1 = freeze({ schemaVersion: ALCHEMY_USE_WORKFLOW_SCHEMA_VERSION, workflowId, revision: 0, status, sourceActorUuid: actor.uuid, ...(sourceTokenUuid ? { sourceTokenUuid } : {}), sourceItemId: itemId, sourceItemUuid: item.uuid, sourceItemRevision: itemRevision(item), batch: structuredClone(alchemy.batch!), recipeId: alchemy.recipeId ?? alchemy.batch!.recipeId, deliveryId, automation: alchemy.automation, effectSnapshot: structuredClone(alchemy.effects), ...(targetItem ? { targetItemUuid: targetItem.uuid } : {}), startedByUserId: command.userId, startedAt: env.now(), doseConsumed: true, targetBranches: branches, randomReceipts: [], effectReceiptIds: [] });
    return { next: { ...state, useWorkflows: [...state.useWorkflows, workflow] }, result: { workflowId, status, doseReceiptId: consumed.receiptId, targetCount: branches.length, toxicity }, compensate: () => env.compensateDose!(actor, consumed.receiptId, `${command.commandId}:compensate`) };
  });
}

async function resolveToxicity(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = useContext(command, state); if (workflow.status !== "awaitingToxicity") throw new Error("ALCHEMY_TOXICITY_PHASE_ILLEGAL");
  const branchId = text(command.payload.branchId, "ALCHEMY_BRANCH_REQUIRED"); const branchIndex = workflow.targetBranches.findIndex((entry) => entry.branchId === branchId); if (branchIndex < 0) throw new Error("ALCHEMY_BRANCH_NOT_FOUND");
  const branch = workflow.targetBranches[branchIndex]!; if (branch.status !== "awaitingToxicity" || !branch.actorUuid) throw new Error("ALCHEMY_BRANCH_NOT_AWAITING_TOXICITY");
  const actor = await requireActor(branch.actorUuid, env); if (!env.user().isGM) assertOwner(actor, env.user());
  const resolutionId = text(command.payload.resolutionId, "ALCHEMY_RESOLUTION_REQUIRED"); const locator = await toxicityLocator(resolutionId, actor, env);
  const netHits = locator.totalHits - workflow.batch.finalToxicity; const outcome = netHits > 0 ? "victory" : netHits === 0 ? "victoryAtCost" : "failure";
  const corruption = outcome === "victory" ? 0 : 1;
  const buildNext = (corruptionReceiptIds: readonly string[]) => {
    const updatedBranch: AlchemyUseTargetBranchV1 = freeze({ ...structuredClone(branch), status: outcome === "failure" ? "failed" : "ready", toxicityResolution: locator, toxicityOutcome: outcome, corruptionApplied: corruption, effectReceiptIds: [...branch.effectReceiptIds, ...corruptionReceiptIds] });
    const branches = workflow.targetBranches.map((entry, entryIndex) => entryIndex === branchIndex ? updatedBranch : entry); const pending = branches.some((entry) => entry.status === "awaitingToxicity"); const ready = branches.some((entry) => entry.status === "ready");
    const status: AlchemyUseWorkflowV1["status"] = pending ? "awaitingToxicity" : ready ? "readyToApply" : "resolved"; const updated: AlchemyUseWorkflowV1 = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status, targetBranches: branches });
    return { next: { ...state, useWorkflows: state.useWorkflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, result: { workflowId: workflow.workflowId, branchId, status, outcome, netHits, corruption, corruptionReceiptIds } };
  };
  if (!corruption) { const built = buildNext([]); return persist(command, state, env, built.next, built.result); }
  if (!env.applyCorruption || !env.compensateCorruption) throw new Error("ALCHEMY_CORRUPTION_AUTHORITY_UNAVAILABLE");
  return preparedExternal(command, state, env, async () => {
    const corruptionReceiptIds = await env.applyCorruption!(actor, 1, `${command.commandId}:corruption`); const built = buildNext(corruptionReceiptIds);
    return { ...built, compensate: () => env.compensateCorruption!(actor, corruptionReceiptIds, `${command.commandId}:corruption:compensate`) };
  });
}

async function commitUseEffects(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = useContext(command, state); if (workflow.status !== "readyToApply") throw new Error("ALCHEMY_EFFECT_PHASE_ILLEGAL"); if (!env.applyEffect || !env.compensateEffects) throw new Error("ALCHEMY_EFFECT_AUTHORITY_UNAVAILABLE");
  const sourceActor = await requireActor(workflow.sourceActorUuid, env); assertOwner(sourceActor, env.user());
  const effects = workflow.effectSnapshot;
  if (!effects.length && workflow.automation === "automatic") throw new Error("ALCHEMY_ITEM_SNAPSHOT_UNAVAILABLE");
  return preparedExternal(command, state, env, async () => {
    const branches = [...workflow.targetBranches]; const allReceipts: string[] = []; const randomReceipts = [...workflow.randomReceipts];
    try {
      for (let branchIndex = 0; branchIndex < branches.length; branchIndex += 1) {
        const branch = branches[branchIndex]!; if (branch.status !== "ready") continue; const actor = branch.actorUuid ? await env.resolveActor(branch.actorUuid) : null; const receipts: string[] = [];
        for (const effect of effects) {
          const randomContext: Record<string, number> = {};
          for (const [purpose, formula] of effectRandomFormulas(effect)) {
            if (!env.rollFormula) throw new Error("ALCHEMY_RANDOM_AUTHORITY_UNAVAILABLE");
            const rolled = await env.rollFormula(formula, `${command.commandId}:${branch.branchId}:${effect.nodeId}:${purpose}`);
            randomReceipts.push(freeze({ receiptId: rolled.receiptId, purpose, formula, results: rolled.results, total: rolled.total })); randomContext[purpose] = rolled.total;
          }
          receipts.push(...await env.applyEffect!(actor, effect, freeze({ workflowId: workflow.workflowId, branchId: branch.branchId, deliveryId: workflow.deliveryId, tokenUuid: branch.tokenUuid, sourceActorUuid: sourceActor.uuid, sourceItemUuid: workflow.sourceItemUuid, ...(workflow.targetItemUuid ? { targetItemUuid: workflow.targetItemUuid } : {}), ...randomContext }), `${command.commandId}:${branch.branchId}:${effect.nodeId}`));
        }
        allReceipts.push(...receipts); branches[branchIndex] = freeze({ ...structuredClone(branch), status: "resolved", effectReceiptIds: [...branch.effectReceiptIds, ...receipts], result: { appliedNodeIds: effects.map((entry) => entry.nodeId) } });
      }
    } catch (error) { if (allReceipts.length) await env.compensateEffects!(allReceipts, `${command.commandId}:effects:partial-compensate`); throw error; }
    const terminal = branches.every((entry) => ["resolved", "failed", "cancelled"].includes(entry.status)); const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: terminal ? "resolved" as const : "readyToApply" as const, targetBranches: branches, randomReceipts, effectReceiptIds: [...workflow.effectReceiptIds, ...allReceipts] });
    return { next: { ...state, useWorkflows: state.useWorkflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, result: { workflowId: workflow.workflowId, status: updated.status, effectReceiptIds: allReceipts, randomReceiptIds: randomReceipts.slice(workflow.randomReceipts.length).map((entry) => entry.receiptId) }, compensate: () => env.compensateEffects!(allReceipts, `${command.commandId}:effects:compensate`) };
  });
}

async function cancelUse(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  const { workflow, index } = useContext(command, state); const actor = await requireActor(workflow.sourceActorUuid, env); assertOwner(actor, env.user()); if (["resolved", "cancelled", "compensated"].includes(workflow.status)) throw new Error("ALCHEMY_USE_TERMINAL");
  const reason = text(command.payload.reason, "ALCHEMY_CANCELLATION_REASON_REQUIRED"); const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: "cancelled" as const, cancellationReason: reason, targetBranches: workflow.targetBranches.map((entry) => ["resolved", "failed"].includes(entry.status) ? entry : { ...entry, status: "cancelled" as const }) });
  return persist(command, state, env, { ...state, useWorkflows: state.useWorkflows.map((entry, entryIndex) => entryIndex === index ? updated : entry) }, { workflowId: workflow.workflowId, status: updated.status, doseConsumed: workflow.doseConsumed });
}

async function recoverUse(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  assertGm(env); const { workflow, index } = useContext(command, state); if (!["needsRecovery", "compensated"].includes(workflow.status)) throw new Error("ALCHEMY_USE_NOT_RECOVERABLE"); const reason = text(command.payload.reason, "ALCHEMY_RECOVERY_REASON_REQUIRED");
  const updated = freeze({ ...structuredClone(workflow), revision: workflow.revision + 1, status: "cancelled" as const, recoveryReason: reason });
  return persist(command, state, env, { ...state, useWorkflows: state.useWorkflows.map((entry, entryIndex) => entryIndex === index ? updated : entry), recoveryCases: state.recoveryCases.map((entry) => entry.useWorkflowId === workflow.workflowId && entry.status === "open" ? { ...entry, status: "resolved" as const, resolvedAt: env.now(), resolvedByUserId: command.userId } : entry) }, { workflowId: workflow.workflowId, status: updated.status });
}

async function expireEffect(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  assertGm(env); const actorUuid = required(command.actorUuid, "ALCHEMY_ACTOR_REQUIRED"); const actor = await requireActor(actorUuid, env);
  assertActorRevision(actor, command.expectedActorRevision);
  const effectReceiptId = text(command.payload.effectReceiptId, "ALCHEMY_EFFECT_RECEIPT_REQUIRED"); const boundaryEvidence = text(command.payload.boundaryEvidence, "ALCHEMY_EXPIRY_EVIDENCE_REQUIRED");
  if (!env.expireEffect || !env.restoreEffect) throw new Error("ALCHEMY_EFFECT_EXPIRY_AUTHORITY_UNAVAILABLE");
  return preparedExternal(command, state, env, async () => {
    const expired = await env.expireEffect!(actor, effectReceiptId, `${command.commandId}:expire`);
    return { next: state, result: { actorUuid, effectReceiptId, expired: true, boundaryEvidence, ...(expired.contributionId ? { contributionId: expired.contributionId } : {}) }, compensate: () => env.restoreEffect!(actor, expired.snapshot, `${command.commandId}:restore`) };
  });
}

async function gmCorrect(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment): Promise<Readonly<CraftingCommandReceiptV1>> {
  assertGm(env); const allowed = new Set(["targetKind", "targetId", "reason", "note"]); if (Object.keys(command.payload).some((key) => !allowed.has(key))) throw new Error("ALCHEMY_CORRECTION_FIELD_INVALID"); const reason = boundedText(command.payload.reason, "ALCHEMY_CORRECTION_REASON_REQUIRED", 240);
  const targetKind = String(command.payload.targetKind ?? "") as "recipe" | "workflow" | "useWorkflow" | "effect" | "world";
  if (!["recipe", "workflow", "useWorkflow", "effect", "world"].includes(targetKind)) throw new Error("ALCHEMY_CORRECTION_TARGET_KIND_INVALID");
  const targetId = targetKind === "world" ? "crafting" : boundedText(command.payload.targetId, "ALCHEMY_CORRECTION_TARGET_REQUIRED", 160);
  if (targetKind === "recipe" && !state.recipes.some((entry) => entry.recipeId === targetId)) throw new Error("ALCHEMY_CORRECTION_TARGET_NOT_FOUND");
  if (targetKind === "workflow" && !state.workflows.some((entry) => entry.workflowId === targetId)) throw new Error("ALCHEMY_CORRECTION_TARGET_NOT_FOUND");
  if (targetKind === "useWorkflow" && !state.useWorkflows.some((entry) => entry.workflowId === targetId)) throw new Error("ALCHEMY_CORRECTION_TARGET_NOT_FOUND");
  const note = stringOrUndefined(command.payload.note); if (note && note.length > 500) throw new Error("ALCHEMY_CORRECTION_NOTE_TOO_LONG");
  const correction = freeze({ correctionId: env.createId(), targetKind, targetId, reason, ...(note ? { note } : {}), priorRevision: state.revision, correctedByUserId: command.userId, correctedAt: env.now() });
  return persist(command, state, env, { ...state, corrections: [...state.corrections, correction] }, { corrected: true, correctionId: correction.correctionId, targetKind, targetId });
}

async function preparedExternal(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment, operation: () => Promise<{ next: Omit<CraftingWorldStateV1, "revision" | "events" | "receipts"> & Partial<Pick<CraftingWorldStateV1, "events" | "receipts">>; result: Readonly<Record<string, unknown>>; compensate: () => Promise<void> }>): Promise<Readonly<CraftingCommandReceiptV1>> {
  const prepared = receipt(command, state.revision, state.revision + 1, env, "prepared", {}); const preparedState = withReceiptAndEvent(state, command, prepared, env, { prepared: true }); await env.setState(preparedState);
  let external: Awaited<ReturnType<typeof operation>> | undefined;
  try {
    external = await operation(); const current = normalizeCraftingWorldState(env.getState()); const completed = receipt(command, state.revision, current.revision + 1, env, "completed", external.result);
    const receipts = current.receipts.map((entry) => entry.commandId === command.commandId ? completed : entry);
    const { revision: _ignoredRevision, events: _ignoredEvents, receipts: _ignoredReceipts, ...domainNext } = external.next as CraftingWorldStateV1;
    const final = withReceiptAndEvent({ ...current, ...domainNext, receipts }, command, completed, env, external.result, true); await env.setState(final); return freeze(final.receipts.find((entry) => entry.commandId === command.commandId)!);
  } catch (error) {
    const current = normalizeCraftingWorldState(env.getState()); let compensated = false;
    try { if (external) { await external.compensate(); compensated = true; } } catch { /* recovery case below */ }
    const status = compensated ? "compensated" : "needsRecovery"; const failed = receipt(command, state.revision, current.revision + 1, env, status, { error: error instanceof Error ? error.message : String(error) });
    const recovery = { recoveryId: env.createId(), commandId: command.commandId, ...(command.workflowId ? { workflowId: command.workflowId } : {}), ...(command.useWorkflowId ? { useWorkflowId: command.useWorkflowId } : {}), reason: error instanceof Error ? error.message : String(error), status: "open" as const, createdAt: env.now() };
    const next = withReceiptAndEvent({ ...current, receipts: current.receipts.map((entry) => entry.commandId === command.commandId ? failed : entry), recoveryCases: compensated ? current.recoveryCases : [...current.recoveryCases, recovery] }, command, failed, env, failed.result ?? {}, true);
    await env.setState(next).catch(() => undefined); throw error;
  }
}

async function persist(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1, env: AlchemyWorkflowEnvironment, changes: Omit<CraftingWorldStateV1, "revision" | "events" | "receipts"> & Partial<Pick<CraftingWorldStateV1, "events" | "receipts">>, result: Readonly<Record<string, unknown>>): Promise<Readonly<CraftingCommandReceiptV1>> {
  const completed = receipt(command, state.revision, state.revision + 1, env, "completed", result); const next = withReceiptAndEvent({ ...state, ...changes }, command, completed, env, result); await env.setState(next); return freeze(next.receipts.find((entry) => entry.commandId === command.commandId)!);
}

function withReceiptAndEvent(state: CraftingWorldStateV1, command: CraftingCommandEnvelopeV1, commandReceipt: CraftingCommandReceiptV1, env: AlchemyWorkflowEnvironment, result: Readonly<Record<string, unknown>>, replace = false): CraftingWorldStateV1 {
  const revision = state.revision + 1; const eventId = env.createId(); const event = freeze({ eventId, schemaVersion: 1 as const, type: command.type, revisionBefore: state.revision, revisionAfter: revision, commandId: command.commandId, userId: command.userId, timestamp: env.now(), payload: structuredClone(result) });
  const existingReceipts = replace ? state.receipts.filter((entry) => entry.commandId !== command.commandId) : state.receipts;
  const receiptWithEvent = freeze({ ...structuredClone(commandReceipt), resultingRevision: revision, eventIds: [eventId] });
  return freeze({ ...structuredClone(state), revision, events: [...state.events, event], receipts: [...existingReceipts, receiptWithEvent] });
}

function receipt(command: CraftingCommandEnvelopeV1, previousRevision: number, resultingRevision: number, env: AlchemyWorkflowEnvironment, status: CraftingCommandReceiptV1["status"], result: Readonly<Record<string, unknown>>): CraftingCommandReceiptV1 {
  return freeze({ receiptId: env.createId(), commandId: command.commandId, commandType: command.type, payloadHash: stableRuleDigest(command), previousRevision, resultingRevision, status, createdAt: env.now(), ...(status === "completed" || status === "compensated" ? { completedAt: env.now() } : {}), eventIds: [], result: freeze(structuredClone(result)) });
}

function assertEnvelope(command: CraftingCommandEnvelopeV1, env: AlchemyWorkflowEnvironment): void {
  if (command.schemaVersion !== 1) throw new Error("ALCHEMY_COMMAND_SCHEMA_INVALID"); if (!command.commandId.trim()) throw new Error("ALCHEMY_COMMAND_ID_REQUIRED"); if (command.userId !== env.user().id) throw new Error("ALCHEMY_USER_MISMATCH"); if (!Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 0) throw new Error("ALCHEMY_REVISION_INVALID");
}
function assertGm(env: AlchemyWorkflowEnvironment): void { if (!env.user().isGM) throw new Error("ALCHEMY_GM_REQUIRED"); }
function assertOwner(actor: FoundryActorDocument, user: { id: string; isGM: boolean }): void { if (!user.isGM && !actor.isOwner && actor.testUserPermission?.(user.id, "OWNER") !== true) throw new Error("ALCHEMY_PERMISSION_DENIED"); }
async function requireActor(uuid: string, env: AlchemyWorkflowEnvironment): Promise<FoundryActorDocument> { const actor = await env.resolveActor(uuid); if (!actor) throw new Error("ALCHEMY_ACTOR_NOT_FOUND"); return actor; }
function actorTier(actor: FoundryActorDocument): number { const tier = Number((actor.system as any).tier?.value ?? (actor.system as any).tier ?? 0); return Number.isSafeInteger(tier) && tier > 0 ? tier : 1; }
function hasTalent(actor: FoundryActorDocument, id: string): boolean {
  const ids = new Set([id, `talent.${id}`, `alchemy.talent.${id}`]);
  return [...actor.items].some((item) => item.type === "talent" && [item.system.canonicalId, item.system.talentId, item.system.id].some((value) => typeof value === "string" && ids.has(value)));
}
function isAlchemist(actor: FoundryActorDocument): boolean {
  if (hasTalent(actor, "alchemist")) return true;
  const system = actor.system as Record<string, any>;
  const ids = [system.lineageId, system.lineage?.id, system.alchemyEligibility?.sourceId, ...(Array.isArray(system.featureIds) ? system.featureIds : []), ...(Array.isArray(system.alchemyEligibility?.grantIds) ? system.alchemyEligibility.grantIds : [])];
  return ids.some((value) => ["lineage.alchemist", "talent.alchemist", "feature.alchemist", "gm-grant.alchemist"].includes(String(value))) || system.alchemyEligibility?.eligible === true;
}
function validateIngredientPlan(recipe: AlchemyRecipeV1, workflow: CraftingWorkflowV1, actor: FoundryActorDocument, sources: readonly AlchemyIngredientSourceV1[], env: AlchemyWorkflowEnvironment): void {
  const effect = ALCHEMY_RANKED_EFFECTS.find((entry) => entry.id === recipe.rankedEffectId);
  const generalCost = generalEffectIngredientCost(recipe);
  const silver = sources.filter((entry): entry is Extract<AlchemyIngredientSourceV1, { kind: "silver" }> => entry.kind === "silver");
  const material = sources.filter((entry) => entry.kind !== "silver");
  if (silver.length > 1 || material.length > 1) throw new Error("ALCHEMY_INGREDIENT_SOURCE_AMBIGUOUS");
  const silverAmount = silver.reduce((sum, entry) => sum + entry.amount, 0);
  if (!effect) {
    if (material.length !== 1 || material[0]!.kind !== "gmAttestation" || silverAmount !== generalCost) throw new Error("ALCHEMY_CUSTOM_INGREDIENT_GM_ATTESTATION_REQUIRED");
    return;
  }
  if (workflow.preciseDilution && (material.length !== 1 || material[0]!.kind !== "gmAttestation" || !env.user().isGM)) throw new Error("ALCHEMY_PRECISE_DILUTION_INGREDIENT_APPROVAL_REQUIRED");
  if (material.length === 0) {
    if (silverAmount !== effect.ingredientPriceSilver + generalCost) throw new Error("ALCHEMY_INGREDIENT_SILVER_TOTAL_INVALID");
    return;
  }
  // Precise Dilution copies one already-approved lower-rank recipe from one
  // GM-attested relevant ingredient. It never re-purchases the original
  // recipe's General Effect silver costs.
  if (!workflow.preciseDilution && silverAmount !== generalCost) throw new Error("ALCHEMY_GENERAL_EFFECT_SILVER_TOTAL_INVALID");
  const source = material[0]!;
  if (source.kind === "exactItem") {
    const item = actor.items.get(source.itemId);
    if (source.actorUuid !== actor.uuid || source.quantity !== 1 || !item || source.itemUuid !== exactItemUuid(item) || itemRevision(item) !== source.itemRevision || !isCanonicalIngredientItem(item, effect) || Number(item.system.quantity ?? 0) < 1) throw new Error("ALCHEMY_EXACT_INGREDIENT_INVALID");
  }
  if (source.kind === "gmAttestation" && (!source.note.trim() || source.userId !== env.user().id || !env.user().isGM)) throw new Error("ALCHEMY_GM_ATTESTATION_INVALID");
}
function generalEffectIngredientCost(recipe: Readonly<AlchemyRecipeV1>): number {
  return Object.values(recipe.generalEffects).reduce((sum, toxicity) => sum + (ALCHEMY_GENERAL_EFFECTS.find((entry) => entry.toxicityDelta === toxicity)?.ingredientCostSilver ?? 0), 0);
}
function isCanonicalIngredientItem(item: FoundryItemDocument, effect: Readonly<{ ingredientId: string; ingredientName: string }>): boolean {
  return canonicalIngredientId(item) === effect.ingredientId;
}
function canonicalIngredientId(item: FoundryItemDocument): string { return String(item.system.ingredientId ?? item.system.catalogId ?? "").trim(); }
function exactItemUuid(item: FoundryItemDocument): string { return String(item.uuid ?? item.id); }
function normalizeDisplayName(value: unknown): string { return String(value ?? "").normalize("NFKC").trim().toLocaleLowerCase("en-US"); }
function recipeContext(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1): { recipe: AlchemyRecipeV1; index: number } { const id = required(command.recipeId, "ALCHEMY_RECIPE_REQUIRED"); const index = state.recipes.findIndex((entry) => entry.recipeId === id); if (index < 0) throw new Error("ALCHEMY_RECIPE_NOT_FOUND"); const recipe = state.recipes[index]!; if (command.expectedRecipeRevision === undefined || command.expectedRecipeRevision !== recipe.revision) throw new Error("ALCHEMY_RECIPE_REVISION_MISMATCH"); return { recipe, index }; }
function workflowContext(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1): { workflow: CraftingWorkflowV1; index: number } { const id = required(command.workflowId, "ALCHEMY_WORKFLOW_REQUIRED"); const index = state.workflows.findIndex((entry) => entry.workflowId === id); if (index < 0) throw new Error("ALCHEMY_WORKFLOW_NOT_FOUND"); const workflow = state.workflows[index]!; if (command.expectedWorkflowRevision === undefined || command.expectedWorkflowRevision !== workflow.revision) throw new Error("ALCHEMY_WORKFLOW_REVISION_MISMATCH"); return { workflow, index }; }
function useContext(command: CraftingCommandEnvelopeV1, state: CraftingWorldStateV1): { workflow: AlchemyUseWorkflowV1; index: number } { const id = required(command.useWorkflowId, "ALCHEMY_USE_WORKFLOW_REQUIRED"); const index = state.useWorkflows.findIndex((entry) => entry.workflowId === id); if (index < 0) throw new Error("ALCHEMY_USE_WORKFLOW_NOT_FOUND"); const workflow = state.useWorkflows[index]!; if (command.expectedUseWorkflowRevision === undefined || command.expectedUseWorkflowRevision !== workflow.revision) throw new Error("ALCHEMY_USE_WORKFLOW_REVISION_MISMATCH"); return { workflow, index }; }

function assertActorRevision(actor: FoundryActorDocument, expected: number | undefined): void {
  const current = actorRevision(actor);
  if (expected === undefined || expected !== current) throw new Error("ALCHEMY_ACTOR_REVISION_MISMATCH");
}
// Alchemy commits that can touch carried ingredients and doses share the
// authoritative Inventory revision. Synthetic Token Actors may expose a
// schema-default root revision on one client while the GM's synthetic Actor
// omits it; preferring Inventory keeps the revision domain identical without
// weakening the exact comparison.
function actorRevision(actor: FoundryActorDocument): number { return whole((actor.system as any).inventory?.revision ?? (actor.system as any).revision ?? 0, "ALCHEMY_ACTOR_REVISION_INVALID"); }
function itemRevision(item: FoundryItemDocument): number { return whole((item.system as any).revision ?? 0, "ALCHEMY_ITEM_REVISION_INVALID"); }
export async function resolveCraftingCheckLocator(resolutionId: string, actorUuid: string, phase: "research" | "trade", env: Pick<AlchemyWorkflowEnvironment, "resolveResolution" | "findSupersedingResolutionIds">): Promise<CraftingResolutionLocatorV1> {
  const record = await effectiveResolution(resolutionId, env);
  if (!record || record.status !== "completed" || record.domain !== "check" || !record.actorUuids.includes(actorUuid) || record.inputSnapshot.kind !== "check" || record.outputSnapshot?.kind !== "check") throw new Error("ALCHEMY_CHECK_RESOLUTION_INVALID");
  const requiredStat = phase === "research" ? "intelligence" : "finesse";
  if (record.inputSnapshot.actionId !== "general.ability" || record.inputSnapshot.statId !== requiredStat || record.inputSnapshot.skillContextId !== phase) throw new Error(`ALCHEMY_${phase.toUpperCase()}_CHECK_REQUIRED`);
  const hits = record.outputSnapshot.outcome === "success" || record.outputSnapshot.outcome === "critical" ? record.outputSnapshot.hits : 0;
  return freeze({ resolutionId: record.resolutionId, revision: record.revision, totalHits: Math.max(0, hits), outcome: record.outputSnapshot.outcome });
}
async function checkLocator(resolutionId: string, actorUuid: string, phase: "research" | "trade", env: AlchemyWorkflowEnvironment): Promise<CraftingResolutionLocatorV1> {
  return resolveCraftingCheckLocator(resolutionId, actorUuid, phase, env);
}
async function effectiveResolution(resolutionId: string, env: Pick<AlchemyWorkflowEnvironment, "resolveResolution" | "findSupersedingResolutionIds">): Promise<Readonly<ResolutionRecordV1> | undefined> {
  let current = await env.resolveResolution(resolutionId);
  if (!current || !env.findSupersedingResolutionIds) return current;
  const visited = new Set<string>([current.resolutionId]);
  while (true) {
    const candidates = await env.findSupersedingResolutionIds(current.resolutionId);
    const nextId = candidates.find((candidate) => !visited.has(candidate));
    if (!nextId) return current;
    const next = await env.resolveResolution(nextId);
    if (!next) return current;
    visited.add(next.resolutionId);
    current = next;
  }
}
async function toxicityLocator(resolutionId: string, actor: FoundryActorDocument, env: AlchemyWorkflowEnvironment): Promise<CraftingResolutionLocatorV1> {
  const record = await env.resolveResolution(resolutionId); if (!record || record.status !== "completed" || record.domain !== "check" || !record.actorUuids.includes(actor.uuid) || record.inputSnapshot.kind !== "check" || record.outputSnapshot?.kind !== "check") throw new Error("ALCHEMY_TOXICITY_RESOLUTION_INVALID");
  const npc = actor.type === "npc"; const requiredStat = npc ? "score" : "robustness";
  if (record.inputSnapshot.actionId !== "general.ability" || record.inputSnapshot.statId !== requiredStat || (!npc && record.inputSnapshot.skillContextId !== "imbibe")) throw new Error(npc ? "ALCHEMY_NPC_SCORE_REQUIRED" : "ALCHEMY_ROBUSTNESS_OR_IMBIBE_REQUIRED");
  const hits = record.outputSnapshot.outcome === "success" || record.outputSnapshot.outcome === "critical" ? record.outputSnapshot.hits : 0; return freeze({ resolutionId, revision: record.revision, totalHits: Math.max(0, hits), outcome: record.outputSnapshot.outcome });
}
async function buildUseBranches(tokenUuids: readonly string[], env: AlchemyWorkflowEnvironment): Promise<readonly AlchemyUseTargetBranchV1[]> { const branches: AlchemyUseTargetBranchV1[] = []; for (const tokenUuid of [...new Set(tokenUuids)]) { const token = await env.resolveToken(tokenUuid); if (!token) throw new Error("ALCHEMY_TARGET_TOKEN_NOT_FOUND"); const actorUuid = token.actor?.uuid ?? token.actorUuid; const actorName = token.actor?.name; branches.push(freeze({ branchId: env.createId(), tokenUuid: token.uuid, ...(actorUuid ? { actorUuid } : {}), tokenName: token.name, ...(actorName ? { actorName } : {}), hidden: Boolean(token.hidden), status: "pending", effectReceiptIds: [], corruptionApplied: 0 })); } return freeze(branches); }
function validateUseTargets(deliveryId: AlchemyUseWorkflowV1["deliveryId"], sourceActorUuid: string, sourceTokenUuid: string | undefined, targets: readonly AlchemyUseTargetBranchV1[]): void {
  if (deliveryId === "ingestSelf") {
    if (targets.length !== 1 || targets[0]!.actorUuid !== sourceActorUuid || (sourceTokenUuid && targets[0]!.tokenUuid !== sourceTokenUuid)) throw new Error("ALCHEMY_SELF_TARGET_REQUIRED");
    return;
  }
  if (["ingestTarget", "applyToWound", "applyToWeapon", "contactTarget", "splashTarget", "applyToCorpse", "feedCreature"].includes(deliveryId) && targets.length !== 1) throw new Error("ALCHEMY_SINGLE_TARGET_REQUIRED");
  if (!["applyToObject", "environment", "gmAdjudicated", "throwPoint"].includes(deliveryId) && targets.length === 0) throw new Error("ALCHEMY_TARGET_REQUIRED");
}
function ingredientSources(value: unknown): readonly AlchemyIngredientSourceV1[] { if (!Array.isArray(value)) return []; return freeze(value.map((entry) => structuredClone(entry as AlchemyIngredientSourceV1))); }
function general(value: unknown): AlchemyRecipeGeneralEffectsV1 { const data = object(value) ?? {}; const result = { extraDosesToxicity: generalDelta(data.extraDosesToxicity), durationToxicity: generalDelta(data.durationToxicity), rangeToxicity: generalDelta(data.rangeToxicity), areaToxicity: generalDelta(data.areaToxicity) }; return freeze(result); }
function validateCustomEffect(value: unknown, rank: number): AlchemyRecipeV1["customEffect"] | undefined {
  if (value === undefined || value === null) return undefined;
  const data = object(value); if (!data) throw new Error("ALCHEMY_CUSTOM_EFFECT_INVALID");
  const allowed = new Set(["description", "effectFamily", "typedValue", "automation", "effects"]);
  if (Object.keys(data).some((key) => !allowed.has(key))) throw new Error("ALCHEMY_CUSTOM_EFFECT_FIELD_INVALID");
  const description = boundedText(data.description, "ALCHEMY_CUSTOM_EFFECT_DESCRIPTION_REQUIRED", 500);
  if (/[<>]/.test(description)) throw new Error("ALCHEMY_CUSTOM_EFFECT_MARKUP_FORBIDDEN");
  const effectFamily = String(data.effectFamily ?? "") as NonNullable<AlchemyRecipeV1["customEffect"]>["effectFamily"];
  if (!["quarrel", "condition", "damage", "damageOrSoak", "other"].includes(effectFamily)) throw new Error("ALCHEMY_CUSTOM_EFFECT_FAMILY_INVALID");
  const typedValue = boundedText(data.typedValue, "ALCHEMY_CUSTOM_EFFECT_VALUE_REQUIRED", 120);
  const automation = String(data.automation ?? "") as NonNullable<AlchemyRecipeV1["customEffect"]>["automation"];
  if (!["automatic", "assisted", "needsGmRuling"].includes(automation)) throw new Error("ALCHEMY_CUSTOM_EFFECT_AUTOMATION_INVALID");
  if (!Array.isArray(data.effects) || data.effects.length !== 1) throw new Error("ALCHEMY_CUSTOM_EFFECT_EXACTLY_ONE_OUTCOME_REQUIRED");
  const node = validateEffectNode(data.effects[0], automation); const strength = ALCHEMY_GENERAL_EFFECTS.length && ({ 1: { quarrel: 2, condition: 1, damage: "2d6", damageOrSoak: 2 }, 3: { quarrel: 4, condition: 2, damage: "3d6", damageOrSoak: 4 }, 5: { quarrel: 6, condition: 4, damage: "4d6", damageOrSoak: 6 }, 8: { quarrel: 8, condition: 6, damage: "5d6", damageOrSoak: 8 } } as const)[rank as 1 | 3 | 5 | 8];
  if (!strength) throw new Error("ALCHEMY_CUSTOM_EFFECT_RANK_INVALID");
  if (effectFamily === "condition" && (node.kind !== "conditionAdjust" || node.operation !== "apply" || !RATED_CONDITION_IDS.includes(node.conditionId as any) || Number(node.amountFormula) !== strength.condition)) throw new Error("ALCHEMY_CUSTOM_CONDITION_BOUND_INVALID");
  if (effectFamily === "damage" && (node.kind !== "attack" || node.damageFormula !== strength.damage)) throw new Error("ALCHEMY_CUSTOM_DAMAGE_BOUND_INVALID");
  if (effectFamily === "damageOrSoak" && (node.kind !== "damageOrSoak" || Number(node.amountFormula) !== strength.damageOrSoak)) throw new Error("ALCHEMY_CUSTOM_STAT_BOUND_INVALID");
  if (effectFamily === "quarrel" && (node.kind !== "gmInstruction" || typedValue !== String(strength.quarrel) || automation !== "needsGmRuling")) throw new Error("ALCHEMY_CUSTOM_QUARREL_BOUND_INVALID");
  if (effectFamily === "other" && automation !== "needsGmRuling") throw new Error("ALCHEMY_CUSTOM_OTHER_REQUIRES_GM_RULING");
  return freeze({ description, effectFamily, typedValue, automation, effects: [node] });
}
function validateEffectNode(value: unknown, expectedAutomation: string): AlchemyEffectNodeV1 {
  const node = object(value); if (!node) throw new Error("ALCHEMY_EFFECT_NODE_INVALID");
  const base = ["nodeId", "kind", "automation", "duration", "publicText", "gmText"];
  const fields: Record<string, readonly string[]> = { conditionAdjust: ["conditionId", "amountFormula", "operation"], statusAdjust: ["statusId", "operation"], checkAdjust: ["hitsDelta", "percentDelta", "tags"], attack: ["damageFormula", "tags"], damageOrSoak: ["statistic", "amountFormula"], weaponOnNextHit: ["conditionId", "rating", "damageFormula"], temporaryAction: ["actionId"], temporaryWeapon: ["name", "damageFormula", "qualities"], speedAdjust: ["multiplier", "flatDelta"], routAdjust: ["operation", "hitsDelta"], immunity: ["immunityId"], light: ["radiusFeet"], inventoryOutput: ["catalogId", "name", "quantityFormula"], informationRequest: ["prompt"], objectInstruction: ["instruction"], delayedConsequence: ["trigger", "consequence"], gmInstruction: ["instruction"] };
  const kind = String(node.kind ?? ""); const specific = fields[kind]; if (!specific || Object.keys(node).some((key) => !base.includes(key) && !specific.includes(key))) throw new Error("ALCHEMY_EFFECT_NODE_FIELD_INVALID");
  if (node.automation !== expectedAutomation) throw new Error("ALCHEMY_EFFECT_NODE_AUTOMATION_MISMATCH");
  boundedText(node.nodeId, "ALCHEMY_EFFECT_NODE_ID_REQUIRED", 80); boundedText(node.publicText, "ALCHEMY_EFFECT_NODE_TEXT_REQUIRED", 500); validateDuration(node.duration);
  if (JSON.stringify(node).length > 4000 || JSON.stringify(node).includes("<script")) throw new Error("ALCHEMY_EFFECT_NODE_UNSAFE");
  return freeze(structuredClone(node) as AlchemyEffectNodeV1);
}
function validateDuration(value: unknown): void { const duration = object(value); if (!duration || !["instant", "rounds", "untilNextHit", "untilDawn", "minutes", "hours", "days", "permanent"].includes(String(duration.kind ?? ""))) throw new Error("ALCHEMY_EFFECT_DURATION_INVALID"); if (["rounds", "minutes", "hours", "days"].includes(duration.kind) && !safeFormula(duration.formula)) throw new Error("ALCHEMY_EFFECT_DURATION_FORMULA_INVALID"); if (duration.kind === "permanent" && duration.explicit !== true) throw new Error("ALCHEMY_EFFECT_PERMANENT_EXPLICIT_REQUIRED"); }
function safeFormula(value: unknown): boolean { return typeof value === "string" && /^(?:\d+|d\d+(?:\*\d+)?|\d+d\d+(?:\*\d+)?|declared)$/i.test(value.trim()); }
function boundedText(value: unknown, error: string, maximum: number): string { const result = text(value, error); if (result.length > maximum) throw new Error(`${error}_TOO_LONG`); return result; }
function generalDelta(value: unknown): number { const number = Number(value ?? 0); if (![0, 2, 4, 6, 8, 10].includes(number)) throw new Error("ALCHEMY_GENERAL_EFFECT_INVALID"); return number; }
function generalDoseCount(value: number): number { return ({ 0: 0, 2: 1, 4: 2, 6: 3, 8: 4, 10: 5 } as Record<number, number>)[value] ?? 0; }
function effectRandomFormulas(effect: Readonly<AlchemyEffectNodeV1>): readonly (readonly [string, string])[] {
  const values: [string, string][] = [];
  const amountFormula = "amountFormula" in effect ? String(effect.amountFormula) : "damageFormula" in effect ? String(effect.damageFormula ?? "") : "quantityFormula" in effect ? String(effect.quantityFormula) : "";
  if (/d\d+/i.test(amountFormula)) values.push(["effectAmount", amountFormula]);
  if ("formula" in effect.duration && /d\d+/i.test(effect.duration.formula)) values.push(["duration", effect.duration.formula]);
  return freeze(values);
}
function generalDistance(toxicity: number, kind: "range" | "area"): number | undefined {
  const row = ALCHEMY_GENERAL_EFFECTS.find((entry) => entry.toxicityDelta === toxicity);
  if (!row) return undefined;
  const value = kind === "range" ? row.range : row.area;
  if (value === "1/2 mile") return 2_640;
  const match = /^(\d+) ft$/.exec(value);
  return match ? Number(match[1]) : undefined;
}
function applyDurationOverride(effects: readonly AlchemyEffectNodeV1[], toxicity: number): readonly AlchemyEffectNodeV1[] {
  const row = ALCHEMY_GENERAL_EFFECTS.find((entry) => entry.toxicityDelta === toxicity);
  if (!row) return freeze(structuredClone(effects));
  const duration = durationFromGeneral(row.duration);
  return freeze(effects.map((entry) => ({ ...structuredClone(entry), duration: structuredClone(duration) } as AlchemyEffectNodeV1)));
}
function durationFromGeneral(value: string): AlchemyEffectNodeV1["duration"] {
  if (value === "d6 rounds") return freeze({ kind: "rounds", formula: "d6" });
  if (value === "d6 minutes") return freeze({ kind: "minutes", formula: "d6" });
  if (value === "d6 x 10 minutes") return freeze({ kind: "minutes", formula: "d6*10" });
  if (value === "d6 hours") return freeze({ kind: "hours", formula: "d6" });
  if (value === "d6 days") return freeze({ kind: "days", formula: "d6" });
  throw new Error("ALCHEMY_GENERAL_DURATION_INVALID");
}
function areaCenter(value: unknown): AreaCenterSnapshotV1 {
  const data = object(value);
  if (!data || !["scenePoint", "tokenCenter"].includes(String(data.kind)) || typeof data.sceneUuid !== "string") throw new Error("ALCHEMY_AREA_CENTER_REQUIRED");
  if (data.kind === "tokenCenter") {
    if (typeof data.tokenUuid !== "string" || !data.tokenUuid) throw new Error("ALCHEMY_AREA_CENTER_TOKEN_REQUIRED");
    return freeze({ kind: "tokenCenter", sceneUuid: data.sceneUuid, tokenUuid: data.tokenUuid, x: whole(data.x, "ALCHEMY_AREA_CENTER_INVALID"), y: whole(data.y, "ALCHEMY_AREA_CENTER_INVALID") });
  }
  return freeze({ kind: "scenePoint", sceneUuid: data.sceneUuid, x: whole(data.x, "ALCHEMY_AREA_CENTER_INVALID"), y: whole(data.y, "ALCHEMY_AREA_CENTER_INVALID") });
}
function object(value: unknown): Record<string, any> | undefined { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : undefined; }
function strings(value: unknown): string[] { return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && Boolean(entry.trim())) : []; }
function stringOrUndefined(value: unknown): string | undefined { return typeof value === "string" && value.trim() ? value.trim() : undefined; }
function text(value: unknown, error: string): string { const result = stringOrUndefined(value); if (!result) throw new Error(error); return result; }
function required<T>(value: T | undefined, error: string): T { if (value === undefined || value === null || value === "") throw new Error(error); return value; }
function whole(value: unknown, error: string): number { const number = Number(value); if (!Number.isSafeInteger(number) || number < 0) throw new Error(error); return number; }
function positiveWhole(value: unknown, error: string): number { const number = whole(value, error); if (number < 1) throw new Error(error); return number; }
function freeze<T>(value: T): T { if (value && typeof value === "object") { Object.freeze(value); for (const child of Object.values(value as Record<string, unknown>)) if (child && typeof child === "object" && !Object.isFrozen(child)) freeze(child); } return value; }
