import {
  ALCHEMY_EFFECT_RANKS,
  RATED_CONDITION_IDS,
  type ActorCheckStatId,
  type AlchemyDeliveryIdV1,
  type AlchemyIngredientSourceV1,
  type AlchemyRecipeGeneralEffectsV1,
  type AlchemyRecipeV1,
  type AlchemyUseWorkflowV1,
  type CheckContext,
  type CraftingCommandEnvelopeV1,
  type CraftingCommandKindV1,
  type CraftingCommandReceiptV1,
  type CraftingWorkflowV1,
  type CheckSetupSelection,
} from "@witch-iron/contracts";
import { openCheckBuilder } from "./check-builder-dialog.ts";
import { assembleCheck } from "./check-builder.ts";
import { createCommandId } from "./ids.ts";
import { alchemyAutomationLabel, alchemyDeliveryLabel, alchemyDurationLabel, alchemyEffectKindLabel, alchemyStatusLabel, humanize } from "./alchemy-display.ts";
import { normalizeSituationalGrantLedger, SITUATIONAL_GRANT_SETTING } from "./rules-state.ts";
import { normalizeInventoryState } from "./inventory-state.ts";
import { automaticAlchemyIngredientPlan } from "./alchemy-workflow.ts";
import { resolveAlchemyActor } from "./alchemy-commands.ts";
import { CRAFTING_WORLD_SETTING } from "./alchemy-state.ts";
import { restoreUiFocus } from "./ui-interactions.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
const STAGES = ["effect", "reach", "cost", "work", "refine", "finish"] as const;
type Stage = typeof STAGES[number];

export class AlchemyCraftingApp extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-alchemy-crafting",
    classes: ["witch-iron", "wi-alchemy-app"],
    position: { width: 920, height: 720 },
    window: { title: "Alchemy Workshop", resizable: true },
    actions: {
      setAlchemyStage(this: AlchemyCraftingApp, _event: PointerEvent, target: HTMLElement) { this.stage = stage(target.dataset.stage); void this.render(true); },
      selectAlchemyRecipe(this: AlchemyCraftingApp, _event: PointerEvent, target: HTMLElement) { this.creatingNew = false; this.recipeId = target.dataset.recipeId; this.workflowId = undefined; this.stage = "effect"; void this.render(true); },
      newAlchemyRecipe(this: AlchemyCraftingApp) { this.creatingNew = true; this.recipeId = undefined; this.workflowId = undefined; this.stage = "effect"; void this.render(true); },
      saveAlchemyRecipe(this: AlchemyCraftingApp) { void this.saveRecipe(); },
      submitAlchemyRecipe(this: AlchemyCraftingApp) { void this.recipeStatus("crafting.alchemy.recipe.submit"); },
      startAlchemyWork(this: AlchemyCraftingApp) { void this.startWorkflow(); },
      commitAlchemyIngredients(this: AlchemyCraftingApp) { void this.commitIngredients(); },
      configureAlchemyIngredient(this: AlchemyCraftingApp, _event: PointerEvent, target: HTMLElement) { void this.configureIngredient(target); },
      beginAlchemyWork(this: AlchemyCraftingApp) { void this.beginWork(); },
      attestAlchemyWork(this: AlchemyCraftingApp) { void this.attestWork(); },
      refineAlchemyResearch(this: AlchemyCraftingApp) { void this.refine("research"); },
      refineAlchemyTrade(this: AlchemyCraftingApp) { void this.refine("trade"); },
      finalizeAlchemy(this: AlchemyCraftingApp) { void this.finalize(); },
      cancelAlchemyWorkflow(this: AlchemyCraftingApp) { void this.cancelWorkflow(); },
      useAlchemyItem(this: AlchemyCraftingApp, _event: PointerEvent, target: HTMLElement) { const itemId = target.dataset.itemId; if (itemId) void openAlchemyUseDialog(this.actor, itemId, target); },
      openAlchemyItem(this: AlchemyCraftingApp, _event: PointerEvent, target: HTMLElement) { this.actor.items.get(String(target.dataset.itemId ?? ""))?.sheet?.render(true); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/alchemy/workspace.hbs", scrollable: [".wi-alchemy-workspace__body"] } };

  stage: Stage = "effect";
  recipeId: string | undefined = undefined;
  workflowId: string | undefined = undefined;
  creatingNew = false;
  busy = false;
  private readonly synchronizationHookIds: Array<{ event: string; id: number }> = [];

  constructor(readonly actor: FoundryActorDocument, options: Record<string, unknown> = {}) {
    super(options);
    this.synchronizationHookIds.push({ event: "updateSetting", id: Hooks.on("updateSetting", (setting: any) => {
      const key = String(setting?.key ?? setting?._source?.key ?? "");
      if (!this.busy && (key === CRAFTING_WORLD_SETTING || key.endsWith(`.${CRAFTING_WORLD_SETTING}`))) void this.render(true);
    }) });
  }

  async close(): Promise<this> {
    for (const hook of this.synchronizationHookIds.splice(0)) Hooks.off(hook.event, hook.id);
    await super.close();
    return this;
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const api = craftingApi();
    const [projection, recipes] = await Promise.all([api.getActorAlchemy(this.actor.uuid), api.getRecipes(this.actor.uuid)]);
    const recipe = this.creatingNew
      ? undefined
      : recipes.find((entry) => entry.recipeId === this.recipeId) ?? recipes.find((entry) => !["archived"].includes(entry.status));
    if (recipe && !this.recipeId) this.recipeId = recipe.recipeId;
    const workflow = projection.activeWork.find((entry) => entry.workflowId === this.workflowId)
      ?? projection.activeWork.find((entry) => entry.recipeId === recipe?.recipeId);
    if (workflow && !this.workflowId) this.workflowId = workflow.workflowId;
    const registry = api.getRegistry();
    const effect = registry.rankedEffects.find((entry) => entry.id === recipe?.rankedEffectId);
    const preview = recipe ? await api.previewRecipe({ actorUuid: this.actor.uuid, effectRank: recipe.effectRank, rankedEffectId: recipe.rankedEffectId, deliveryId: recipe.deliveryId, generalEffects: recipe.generalEffects }) : undefined;
    const activeStage = inferStage(this.stage, recipe, workflow);
    this.stage = activeStage;
    const effectOptions = registry.rankedEffects.map((entry) => ({ ...entry, selected: entry.id === recipe?.rankedEffectId, rankLabel: `Rank ${entry.rank}`, automationLabel: alchemyAutomationLabel(entry.automation) }));
    const effectMatrix = registry.essences.map((essence) => ({
      ...essence,
      ranks: ALCHEMY_EFFECT_RANKS.map((rank) => ({
        rank,
        examples: registry.rankedEffects.filter((entry) => entry.essenceId === essence.id && entry.rank === rank),
      })),
    }));
    const generalEffectTable = registry.generalEffects.map((entry) => ({
      ...entry,
      toxicityLabel: `+${entry.toxicityDelta}`,
      costLabel: `${entry.ingredientCostSilver} Silver`,
      dosesLabel: `+${entry.extraDoses}`,
    }));
    const effectStrengthTable = registry.effectStrengths.map((entry) => ({ ...entry, conditionLabel: `${entry.ratedCondition}`, adjustmentLabel: `+${entry.damageOrSoak}` }));
    const inventory = normalizeInventoryState((this.actor.system as any).inventory);
    const ingredientFunding = recipe && workflow && !workflow.preciseDilution && effect
      ? automaticAlchemyIngredientPlan(recipe, workflow, this.actor)
      : undefined;
    const ingredientFundingView = ingredientFunding ? {
      ...ingredientFunding,
      walletSilver: inventory.silver,
      remainingSilver: inventory.silver - ingredientFunding.silverDue,
      shortfallSilver: Math.max(0, ingredientFunding.silverDue - inventory.silver),
      canAfford: inventory.silver >= ingredientFunding.silverDue,
      usesOwnedIngredient: Boolean(ingredientFunding.ownedIngredient),
      listedIngredientValueSilver: ingredientFunding.ingredientPriceSilver + ingredientFunding.generalEffectSilver,
      coveredByInventorySilver: ingredientFunding.ownedIngredient ? ingredientFunding.ingredientPriceSilver : 0,
    } : undefined;
    const seasonLedger = game.witchIron?.api.seasons.getLedger();
    const craftActionOptions = (seasonLedger?.actionEntries ?? [])
      .filter((entry) => entry.actorUuid === this.actor.uuid && entry.actionId === "craft" && entry.status === "completed")
      .filter((entry) => !workflow?.workAttestations.some((attestation) => attestation.kind === "seasonalAction" && attestation.sourceId === entry.entryId))
      .map((entry, index) => ({ id: entry.entryId, label: `Completed Craft action ${index + 1}${entry.publicNote ? ` · ${entry.publicNote}` : ""}` }));
    return {
      actor: this.actor,
      projection,
      recipe,
      workflow: workflow ? displayWorkflow(workflow) : undefined,
      stage: activeStage,
      stageEffect: activeStage === "effect",
      stageReach: activeStage === "reach",
      stageCost: activeStage === "cost",
      stageWork: activeStage === "work",
      stageRefine: activeStage === "refine",
      stageFinish: activeStage === "finish",
      stages: STAGES.map((id, index) => ({ id, number: index + 1, label: stageLabel(id), active: id === activeStage, complete: index < STAGES.indexOf(activeStage), enabled: stageAvailable(id, recipe, workflow) })),
      recipes: recipes.map((entry) => ({ ...entry, selected: entry.recipeId === recipe?.recipeId, statusLabel: alchemyStatusLabel(entry.status) })),
      hasRecipes: recipes.length > 0,
      essences: registry.essences.map((entry) => ({ ...entry, selected: entry.id === recipe?.essenceId })),
      effectOptions,
      effectMatrix,
      generalEffectTable,
      effectStrengthTable,
      ranks: ALCHEMY_EFFECT_RANKS.map((rank) => ({ rank, selected: rank === recipe?.effectRank })),
      deliveries: deliveryOptions(effect?.deliveryIds ?? registry.rankedEffects.flatMap((entry) => entry.deliveryIds), recipe?.deliveryId),
      extraDoseOptions: generalDimensionOptions(registry.generalEffects, "extraDoses", recipe?.generalEffects.extraDosesToxicity),
      durationOptions: generalDimensionOptions(registry.generalEffects, "duration", recipe?.generalEffects.durationToxicity),
      rangeOptions: generalDimensionOptions(registry.generalEffects, "range", recipe?.generalEffects.rangeToxicity),
      areaOptions: generalDimensionOptions(registry.generalEffects, "area", recipe?.generalEffects.areaToxicity),
      includesSourceToken: Boolean(recipe?.includesSourceToken),
      customEffectEnabled: Boolean(recipe?.customEffect),
      customEffect: recipe?.customEffect,
      customEffectFamily: recipe?.customEffect?.effectFamily ?? "quarrel",
      conditionOptions: RATED_CONDITION_IDS.map((id) => ({ id, label: humanize(id), selected: recipe?.customEffect?.effects[0]?.kind === "conditionAdjust" && recipe.customEffect.effects[0].conditionId === id })),
      preview,
      selectedEffect: effect ? { ...effect, essenceName: registry.essences.find((entry) => entry.id === effect.essenceId)?.name ?? "Essence", automationLabel: alchemyAutomationLabel(effect.automation), effects: effect.effects.map((entry) => ({ ...entry, kindLabel: alchemyEffectKindLabel(entry.kind), durationLabel: alchemyDurationLabel(entry.duration) })) } : undefined,
      ingredientFunding: ingredientFundingView,
      canGmAttest: game.user.isGM,
      canSubmit: recipe && ["draft", "rejected"].includes(recipe.status),
      canStart: recipe && (!recipe.approvalRequired || recipe.status === "approved") && !workflow,
      canPreciseDilution: Boolean(recipe?.approvedByUserId && recipe.exactFinalToxicity !== undefined && recipe.effectRank < actorTierValue(this.actor) && actorTalentIds(this.actor).includes("precise-dilution")),
      preciseDilution: Boolean(workflow?.preciseDilution),
      canRapidAlchemy: actorTalentIds(this.actor).includes("rapid-alchemy"),
      canDevilsBrew: actorTalentIds(this.actor).includes("devils-brew"),
      showAreaSourceOption: Boolean((effect?.baseAreaRadiusFeet ?? 0) > 0 || (recipe?.generalEffects.areaToxicity ?? 0) > 0),
      canCommitIngredients: workflow?.status === "awaitingIngredients",
      canCommitIngredientsNow: workflow?.status === "awaitingIngredients" && (workflow.preciseDilution ? game.user.isGM : effect ? Boolean(ingredientFundingView?.canAfford) : game.user.isGM),
      canBeginWork: workflow?.status === "readyForWork",
      canAttestWork: workflow?.status === "workInProgress",
      canAttestWorkNow: workflow?.status === "workInProgress" && (game.user.isGM || craftActionOptions.length > 0),
      workAwaitingGmAttestation: workflow?.status === "workInProgress" && !game.user.isGM && craftActionOptions.length === 0,
      craftActionOptions,
      canResearch: workflow?.status === "awaitingResearch",
      canTrade: workflow?.status === "awaitingTrade",
      canFinalize: workflow?.status === "readyToFinalize",
      canCancel: workflow && !["completed", "cancelled", "compensated"].includes(workflow.status),
      busy: this.busy,
      isGm: game.user.isGM,
    };
  }

  _onRender(): void {
    const root = (this as unknown as { element?: HTMLElement }).element;
    if (!root) return;
    // Later stages preserve these values in hidden inputs. Bind the choice
    // synchronizer only to the editable selects on the Effect stage.
    const effectSelect = root?.querySelector<HTMLSelectElement>('select[name="rankedEffectId"]');
    const essenceSelect = root?.querySelector<HTMLSelectElement>('select[name="essenceId"]');
    const rankSelect = root?.querySelector<HTMLSelectElement>('select[name="effectRank"]');
    const syncEffectChoices = () => {
      if (!effectSelect || !essenceSelect || !rankSelect) return;
      // Foundry can expose HTMLOptionsCollection without an iterator even though
      // it remains array-like. Array.from supports both browser representations.
      const options = Array.from(effectSelect.options);
      const matching = options.filter((option) => option.dataset.essenceId === essenceSelect.value && option.dataset.rank === rankSelect.value);
      for (const option of options) option.hidden = !matching.includes(option);
      if (!matching.some((option) => option.value === effectSelect.value)) effectSelect.value = matching[0]?.value ?? "";
      effectSelect.dispatchEvent(new Event("change", { bubbles: false }));
    };
    effectSelect?.addEventListener("change", (event) => {
      const registry = craftingApi().getRegistry(); const effect = registry.rankedEffects.find((entry) => entry.id === (event.currentTarget as HTMLSelectElement).value);
      const essence = root.querySelector<HTMLSelectElement>('[name="essenceId"]'); const rank = root.querySelector<HTMLSelectElement>('[name="effectRank"]'); const delivery = root.querySelector<HTMLSelectElement>('[name="deliveryId"]'); const name = root.querySelector<HTMLInputElement>('[name="name"]');
      if (effect && essence) essence.value = effect.essenceId; if (effect && rank) rank.value = String(effect.rank); if (effect && delivery) delivery.value = effect.deliveryIds[0] ?? "";
      if (effect && name && !name.value.trim()) name.value = `${effect.name} Batch`;
    });
    essenceSelect?.addEventListener("change", syncEffectChoices);
    rankSelect?.addEventListener("change", syncEffectChoices);
    syncEffectChoices();
    const attestationKind = root?.querySelector<HTMLSelectElement>('[name="workAttestationKind"]');
    const syncAttestationFields = () => {
      const seasonal = attestationKind?.value === "seasonalAction";
      root?.querySelectorAll<HTMLElement>('[data-work-attestation="gm"]').forEach((entry) => { entry.hidden = Boolean(seasonal); });
      root?.querySelectorAll<HTMLElement>('[data-work-attestation="season"]').forEach((entry) => { entry.hidden = !seasonal; });
    };
    attestationKind?.addEventListener("change", syncAttestationFields); syncAttestationFields();
    const customToggle = root?.querySelector<HTMLInputElement>('[name="customEffectEnabled"]');
    const customFamily = root?.querySelector<HTMLSelectElement>('[name="customEffectFamily"]');
    const syncCustomFields = () => {
      const enabled = customToggle?.checked === true; const family = customFamily?.value ?? "other";
      root?.querySelectorAll<HTMLElement>("[data-custom-field]").forEach((entry) => {
        const families = String(entry.dataset.customField ?? "").split(" "); entry.hidden = !enabled || !families.includes(family);
      });
    };
    customToggle?.addEventListener("change", syncCustomFields); customFamily?.addEventListener("change", syncCustomFields); syncCustomFields();
    const areaSelect = root?.querySelector<HTMLSelectElement>('[name="areaToxicity"]');
    const areaSource = root?.querySelector<HTMLElement>("[data-area-source]");
    const syncAreaSource = () => { if (areaSource) areaSource.hidden = Number(areaSelect?.value ?? 0) <= 0 && areaSource.dataset.baseArea !== "true"; };
    areaSelect?.addEventListener("change", syncAreaSource); syncAreaSource();
  }

  private formElement(): HTMLFormElement { const root = (this as unknown as { element?: HTMLElement }).element; const form = root?.querySelector("form") ?? root?.closest("form"); if (!form) throw new Error("Alchemy form is unavailable."); return form as HTMLFormElement; }
  private async state() { return craftingApi().getActorAlchemy(this.actor.uuid); }
  private actorRevision(): Promise<number> { return currentActorRevision(this.actor); }
  private async execute(type: CraftingCommandKindV1, data: Partial<CraftingCommandEnvelopeV1>): Promise<Readonly<CraftingCommandReceiptV1>> {
    const projection = await this.state(); this.busy = true; await this.render(true);
    try {
      const receipt = await craftingApi().execute({ schemaVersion: 1, commandId: createCommandId(), type, expectedRevision: projection.worldRevision, userId: game.user.id, payload: {}, ...data } as CraftingCommandEnvelopeV1);
      ui.notifications.info(alchemyReceiptMessage(receipt)); return receipt;
    } catch (error) { ui.notifications.error(error instanceof Error ? error.message : String(error)); throw error; }
    finally { this.busy = false; await this.actor.sheet?.render(false); await this.render(true); }
  }

  private async saveRecipe(): Promise<void> {
    const values = valuesOf(this.formElement());
    const generalEffects = generalFrom(values);
    if (this.recipeId) {
      const recipe = (await craftingApi().getRecipes(this.actor.uuid)).find((entry) => entry.recipeId === this.recipeId); if (!recipe) throw new Error("Recipe not found.");
      // Approval freezes this exact Recipe revision. Its first two stages are a
      // read-only review before batch start, so ordinary Next navigation must
      // never issue an amendment or depend on a stale Actor snapshot.
      if (recipe.status !== "approved") await this.execute("crafting.alchemy.recipe.amend", { actorUuid: this.actor.uuid, recipeId: recipe.recipeId, expectedActorRevision: await this.actorRevision(), expectedRecipeRevision: recipe.revision, payload: { patch: recipePayload(values, generalEffects) } });
    } else {
      const receipt = await this.execute("crafting.alchemy.recipe.create", { actorUuid: this.actor.uuid, expectedActorRevision: await this.actorRevision(), payload: recipePayload(values, generalEffects) });
      this.recipeId = String(receipt.result?.recipeId ?? "") || undefined;
      this.creatingNew = false;
    }
    this.stage = "reach";
    await this.render(true);
  }

  private async recipeStatus(type: "crafting.alchemy.recipe.submit"): Promise<void> {
    const recipe = await this.requireRecipe(); await this.execute(type, { recipeId: recipe.recipeId, expectedRecipeRevision: recipe.revision, payload: {} });
  }

  private async startWorkflow(): Promise<void> {
    const precise = this.formElement().querySelector<HTMLInputElement>('[name="preciseDilution"]')?.checked === true;
    // An approved Recipe revision is immutable authority. Starting a new batch
    // must use that exact revision instead of first attempting an illegal
    // amendment from the editable-looking review form. Draft and returned
    // Recipes still save their current form values before work begins.
    const existing = this.recipeId
      ? (await craftingApi().getRecipes(this.actor.uuid)).find((entry) => entry.recipeId === this.recipeId)
      : undefined;
    if (!existing || existing.status !== "approved") await this.saveRecipe();
    const recipe = await this.requireRecipe();
    const receipt = await this.execute("crafting.alchemy.workflow.start", { actorUuid: this.actor.uuid, recipeId: recipe.recipeId, expectedActorRevision: await this.actorRevision(), expectedRecipeRevision: recipe.revision, payload: { preciseDilution: precise } });
    this.workflowId = String(receipt.result?.workflowId ?? "") || undefined; this.stage = "cost"; await this.render(true);
  }

  private async commitIngredients(): Promise<void> {
    const workflow = await this.requireWorkflow(); const recipe = await this.requireRecipe(); const values = valuesOf(this.formElement());
    const sources: AlchemyIngredientSourceV1[] = [];
    if (workflow.preciseDilution) {
      if (!game.user.isGM) throw new Error("A GM must approve the one relevant ingredient for Precise Dilution.");
      sources.push({ kind: "gmAttestation", userId: game.user.id, note: values.ingredientAttestation || "GM approved one relevant ingredient for this exact copy." });
    } else if (!craftingApi().getRegistry().rankedEffects.some((entry) => entry.id === recipe.rankedEffectId)) {
      if (!game.user.isGM) throw new Error("A GM must approve the ingredient for a custom effect.");
      sources.push({ kind: "gmAttestation", userId: game.user.id, note: values.ingredientAttestation || "GM approved a relevant ingredient for the custom effect." });
    }
    await this.execute("crafting.alchemy.ingredients.commit", { actorUuid: this.actor.uuid, workflowId: workflow.workflowId, expectedActorRevision: await this.actorRevision(), expectedWorkflowRevision: workflow.revision, payload: { ...(sources.length ? { sources } : { fundingMode: "automatic" }), ...(values.eligibilityOverrideReason ? { eligibilityOverrideReason: values.eligibilityOverrideReason } : {}) } });
    this.stage = "work"; await this.render(true);
  }

  private async configureIngredient(target: HTMLElement): Promise<void> {
    if (!game.user.isGM) return ui.notifications.error("Only a GM can assign canonical ingredient identity.");
    const itemId = String(target.dataset.itemId ?? "");
    const ingredientId = String(target.dataset.ingredientId ?? "");
    if (!itemId || !ingredientId) return ui.notifications.error("The ingredient identity could not be determined.");
    const result = await game.witchIron!.api.commands.execute({
      type: "inventory.configure",
      commandId: createCommandId(),
      actorUuid: this.actor.uuid,
      expectedRevision: normalizeInventoryState((this.actor.system as any).inventory).revision,
      itemId,
      data: { catalogId: ingredientId },
      gmOverride: true,
    } as any);
    if (!result.ok) return ui.notifications.error(result.error ?? "The Item could not be configured.");
    ui.notifications.info("Canonical ingredient identity assigned.");
    await this.render(true);
  }

  private async beginWork(): Promise<void> {
    const workflow = await this.requireWorkflow(); const rapidAlchemy = this.formElement().querySelector<HTMLInputElement>('[name="rapidAlchemy"]')?.checked === true;
    await this.execute("crafting.alchemy.work.begin", { workflowId: workflow.workflowId, expectedWorkflowRevision: workflow.revision, payload: { rapidAlchemy } });
  }

  private async attestWork(): Promise<void> {
    const workflow = await this.requireWorkflow(); const values = valuesOf(this.formElement());
    const kind = game.user.isGM && values.workAttestationKind !== "seasonalAction" ? "gmTimeAttestation" : "seasonalAction";
    const sourceId = kind === "seasonalAction" ? values.workSeasonActionId : `alchemy-attestation:${createCommandId()}`;
    if (!sourceId) throw new Error("Choose a completed Craft Seasonal Action.");
    const reason = kind === "gmTimeAttestation" ? (values.workReason || "elapsedWorkConfirmed") : undefined;
    await this.execute("crafting.alchemy.work.attestComplete", { workflowId: workflow.workflowId, expectedWorkflowRevision: workflow.revision, payload: { kind, weeks: Number(values.workWeeks ?? workflow.workRequiredWeeks), sourceId, ...(reason ? { reason } : {}), note: values.workNote || undefined } });
  }

  private async refine(phase: "research" | "trade"): Promise<void> {
    const workflow = await this.requireWorkflow(); const statId: ActorCheckStatId = phase === "research" ? "intelligence" : "finesse";
    const context: CheckContext = { actorUuid: this.actor.uuid, statId, skillContextId: phase, purpose: "general", tags: ["mental"] };
    openCheckBuilder(context, `${humanize(phase)} Refinement`, undefined, async (assembledContext, selection) => {
      const resolutionId = await rollAuthoritativeAlchemyCheck(assembledContext, selection, `${humanize(phase)} Refinement`);
      const fresh = await this.requireWorkflow(); const values = valuesOf(this.formElement());
      await this.execute(`crafting.alchemy.refinement.${phase}` as CraftingCommandKindV1, { workflowId: fresh.workflowId, expectedWorkflowRevision: fresh.revision, payload: { resolutionId, ...(phase === "research" && values.devilsBrew === "on" ? { devilsBrew: true, priorUseCount: Number(values.devilsBrewPriorUses ?? 0), priorUseReason: values.devilsBrewReason || "Declared prior Devil's Brew uses." } : {}) } });
    });
  }

  private async finalize(): Promise<void> { const workflow = await this.requireWorkflow(); await this.execute("crafting.alchemy.workflow.finalize", { workflowId: workflow.workflowId, expectedWorkflowRevision: workflow.revision, payload: {} }); this.stage = "finish"; }
  private async cancelWorkflow(): Promise<void> { const workflow = await this.requireWorkflow(); const reason = await requestAlchemyReason("Cancel Alchemy Work", "Why is this crafting attempt being cancelled?", "Cancel Work"); if (!reason) return; await this.execute("crafting.alchemy.workflow.cancel", { workflowId: workflow.workflowId, expectedWorkflowRevision: workflow.revision, payload: { reason } }); }
  private async requireRecipe(): Promise<Readonly<AlchemyRecipeV1>> { const recipe = (await craftingApi().getRecipes(this.actor.uuid)).find((entry) => entry.recipeId === this.recipeId); if (!recipe) throw new Error("Choose or create a Recipe first."); return recipe; }
  private async requireWorkflow(): Promise<Readonly<CraftingWorkflowV1>> { const workflow = (await this.state()).activeWork.find((entry) => entry.workflowId === this.workflowId); if (!workflow) throw new Error("No active crafting workflow was found."); return workflow; }
}

export async function openAlchemyWorkspace(actor: FoundryActorDocument, options: Readonly<{ recipeId?: string; workflowId?: string; stage?: Stage }> = {}): Promise<AlchemyCraftingApp> {
  const app = new AlchemyCraftingApp(actor); app.recipeId = options.recipeId; app.workflowId = options.workflowId; app.stage = options.stage ?? "effect"; await app.render(true); return app;
}

export async function openAlchemyUseDialog(actor: FoundryActorDocument, itemId: string, focusReturn?: HTMLElement): Promise<void> {
  const item = actor.items.get(itemId); if (!item || item.type !== "concoction") return void ui.notifications.warn("Choose an available Concoction.");
  const alchemy = item.system.alchemy as any; const deliveries = deliveryOptions(alchemy?.deliveryIds ?? [], alchemy?.defaultDeliveryId).map((entry) => `<option value="${escape(entry.id)}"${entry.selected ? " selected" : ""}>${escape(entry.label)}</option>`).join("");
  const targets = [...game.user.targets].map((token: any) => `<li><strong>${escape(token.name)}</strong>${token.actor?.name && token.actor.name !== token.name ? `<small>${escape(token.actor.name)}</small>` : ""}</li>`).join("") || "<li>No targeted Tokens</li>";
  const weaponOptions = [...actor.items].filter((candidate) => candidate.type === "weapon" && candidate.system.equipped === true).map((candidate) => `<option value="${escape(candidate.id)}">${escape(candidate.name)}</option>`).join("");
  const hasWeaponDelivery = (alchemy?.deliveryIds ?? []).includes("applyToWeapon");
  const areaText = Number(alchemy?.areaRadiusFeet ?? 0) > 0 ? `<p class="wi-help"><strong>Area ${Number(alchemy.areaRadiusFeet)} ft.</strong> Target one Token as the center. The server discovers every affected Token.${alchemy.includesSourceToken ? " The source Token is included." : " The source Token is excluded."}</p>` : "";
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const result = await DialogV2.wait({ classes: ["witch-iron", "wi-dialog", "wi-alchemy-use-dialog"], position: { width: 560, height: "auto" }, window: { title: `Use ${item.name}`, resizable: true }, content: `<section class="wi-staged-workflow wi-app-body" data-wi-surface="alchemy-use"><header><p class="wi-eyebrow">Concoction use</p><h2>${escape(item.name)}</h2><p>${Number(item.system.quantity ?? 0)} dose${Number(item.system.quantity ?? 0) === 1 ? "" : "s"} · Toxicity ${Number(item.system.toxicity ?? 0)}</p></header><label>Delivery<select name="deliveryId">${deliveries}</select></label>${hasWeaponDelivery ? `<label>Equipped weapon<select name="targetItemId"><option value="">Choose a weapon</option>${weaponOptions}</select></label>` : ""}<section><h3>Targets</h3><ul class="wi-identity-list">${targets}</ul>${areaText}<p class="wi-help">Self-use and weapon coatings resolve against the acting Actor. Other deliveries use the targeted Token. Every choice is validated again by the authoritative command.</p></section></section>`, buttons: [{ action: "prepare", label: "Prepare Use", default: true, callback: (_event: Event, button: HTMLButtonElement) => ({ deliveryId: button.closest("form")?.querySelector<HTMLSelectElement>('[name="deliveryId"]')?.value, targetItemId: button.closest("form")?.querySelector<HTMLSelectElement>('[name="targetItemId"]')?.value }) }, { action: "cancel", label: "Cancel", callback: () => undefined }] });
  restoreUiFocus(focusReturn);
  if (!result || typeof result !== "object") return;
  try {
    const projection = await craftingApi().getActorAlchemy(actor.uuid); const selectedTargets = [...game.user.targets] as any[]; const deliveryId = String((result as any).deliveryId ?? ""); const sourceToken = [...canvas.tokens.controlled].find((token: any) => token.actor?.uuid === actor.uuid) as any; const sourceTokenUuid = sourceToken?.document?.uuid ?? sourceToken?.uuid;
    const area = Number(alchemy?.areaRadiusFeet ?? 0) > 0;
    const centerToken = area ? selectedTargets[0] : undefined;
    if (area && selectedTargets.length !== 1) throw new Error("Target exactly one Token to choose the Area center.");
    const targetTokenUuids = deliveryId === "ingestSelf" || deliveryId === "applyToWeapon"
      ? (sourceTokenUuid ? [sourceTokenUuid] : [])
      : area ? [] : selectedTargets.map((token: any) => token.document?.uuid ?? token.uuid).filter(Boolean);
    const areaCenter = centerToken ? { kind: "tokenCenter", sceneUuid: centerToken.document?.parent?.uuid ?? (canvas as any).scene?.uuid, tokenUuid: centerToken.document?.uuid ?? centerToken.uuid, x: Math.trunc(Number(centerToken.document?.x ?? centerToken.x ?? 0)), y: Math.trunc(Number(centerToken.document?.y ?? centerToken.y ?? 0)) } : undefined;
    const receipt = await craftingApi().execute({ schemaVersion: 1, commandId: createCommandId(), type: "alchemy.use.start", expectedRevision: projection.worldRevision, expectedActorRevision: await currentActorRevision(actor), expectedItemRevision: Number(item.system.revision ?? 0), userId: game.user.id, actorUuid: actor.uuid, payload: { itemId, deliveryId, targetTokenUuids, ...((result as any).targetItemId ? { targetItemId: String((result as any).targetItemId) } : {}), ...(sourceTokenUuid ? { sourceTokenUuid } : {}), ...(areaCenter ? { areaCenter } : {}) } });
    const workflowId = String(receipt.result?.workflowId ?? ""); if (!workflowId) throw new Error("The use workflow was not created."); await continueAlchemyUse(actor, workflowId);
  } catch (error) { ui.notifications.error(error instanceof Error ? error.message : String(error)); }
}

export async function continueAlchemyUse(sourceActor: FoundryActorDocument, workflowId: string): Promise<void> {
  let workflow = await craftingApi().getWorkflow(workflowId) as Readonly<AlchemyUseWorkflowV1> | undefined; if (!workflow) throw new Error("The Concoction use could not be found.");
      for (const branch of workflow.targetBranches.filter((entry) => entry.status === "awaitingToxicity" && entry.actorUuid)) {
        const target = await fromUuid(branch.actorUuid!) as FoundryActorDocument | null; if (!target) continue; const npc = target.type === "npc"; const statId: ActorCheckStatId = npc ? "score" : "robustness";
        const context: CheckContext = { actorUuid: target.uuid, statId, ...(!npc ? { skillContextId: "imbibe" as const } : {}), purpose: "general", tags: ["physical"] };
        openCheckBuilder(context, `${branch.tokenName ?? target.name} · Toxicity`, undefined, async (assembledContext, selection) => {
          const resolutionId = await rollAuthoritativeAlchemyCheck(assembledContext, selection, "Imbibe Toxicity");
          const fresh = await craftingApi().getWorkflow(workflowId) as Readonly<AlchemyUseWorkflowV1>; const projection = await craftingApi().getActorAlchemy(sourceActor.uuid); await craftingApi().execute({ schemaVersion: 1, commandId: createCommandId(), type: "alchemy.use.toxicity.resolve", expectedRevision: projection.worldRevision, expectedUseWorkflowRevision: fresh.revision, userId: game.user.id, useWorkflowId: workflowId, payload: { branchId: branch.branchId, resolutionId } });
      await continueAlchemyUse(sourceActor, workflowId);
    }, [], async () => {
      const current = await craftingApi().getWorkflow(workflowId) as Readonly<AlchemyUseWorkflowV1> | undefined;
      return current?.status === "awaitingToxicity" && current.targetBranches.some((entry) => entry.branchId === branch.branchId && entry.status === "awaitingToxicity");
    });
    return;
  }
  workflow = await craftingApi().getWorkflow(workflowId) as Readonly<AlchemyUseWorkflowV1> | undefined;
  if (workflow?.status === "readyToApply") { const projection = await craftingApi().getActorAlchemy(sourceActor.uuid); await craftingApi().execute({ schemaVersion: 1, commandId: createCommandId(), type: "alchemy.use.effect.commit", expectedRevision: projection.worldRevision, expectedUseWorkflowRevision: workflow.revision, userId: game.user.id, useWorkflowId: workflowId, payload: {} }); ui.notifications.info("The Concoction use has been resolved."); }
}

export class AlchemyReviewApp extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-alchemy-review", classes: ["witch-iron", "wi-alchemy-review"], position: { width: 820, height: 640 }, window: { title: "Alchemy Review & Recovery", resizable: true },
    actions: {
      approveAlchemyRecipe(this: AlchemyReviewApp, _event: PointerEvent, target: HTMLElement) { void this.setRecipeStatus(target, "crafting.alchemy.recipe.approve"); },
      rejectAlchemyRecipe(this: AlchemyReviewApp, _event: PointerEvent, target: HTMLElement) { void this.setRecipeStatus(target, "crafting.alchemy.recipe.reject"); },
      openAlchemyActor(this: AlchemyReviewApp, _event: PointerEvent, target: HTMLElement) { const actor = game.actors?.get(String(target.dataset.actorId ?? "")); actor?.sheet?.render(true); },
      openAlchemyReviewWorkspace(this: AlchemyReviewApp, _event: PointerEvent, target: HTMLElement) { const actor = game.actors?.get(String(target.dataset.actorId ?? "")); if (actor) void openAlchemyWorkspace(actor, { ...(target.dataset.recipeId ? { recipeId: target.dataset.recipeId } : {}), ...(target.dataset.workflowId ? { workflowId: target.dataset.workflowId } : {}) }); },
      recoverAlchemyWorkflow(this: AlchemyReviewApp, _event: PointerEvent, target: HTMLElement) { void this.recover(target); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/alchemy/review.hbs", scrollable: [".wi-alchemy-review__body"] } };
  busy = false;
  async _prepareContext(): Promise<Record<string, unknown>> {
    if (!game.user.isGM) throw new Error("Only a GM may open Alchemy Review.");
    const recipes = await craftingApi().getRecipes(); const rows = await Promise.all(recipes.filter((entry) => ["submitted", "approved", "rejected"].includes(entry.status)).map(async (recipe) => { const actor = await fromUuid(recipe.ownerActorUuid) as FoundryActorDocument | null; return { ...recipe, actorId: actor?.id, actorName: actor?.name ?? "Unavailable Actor", statusLabel: alchemyStatusLabel(recipe.status), effectName: craftingApi().getRegistry().rankedEffects.find((entry) => entry.id === recipe.rankedEffectId)?.name ?? "Custom Effect" }; }));
    const recovery: any[] = []; for (const actor of [...(game.actors ?? [])].filter((entry) => entry.type === "descendant" || entry.type === "npc")) { try { const projection = await craftingApi().getActorAlchemy(actor.uuid); recovery.push(...projection.activeWork.filter((entry) => entry.status === "needsRecovery").map((entry) => ({ kind: "crafting", actorId: actor.id, actorName: actor.name, workflowId: entry.workflowId, revision: entry.revision, statusLabel: alchemyStatusLabel(entry.status) })), ...projection.activeUses.filter((entry) => entry.status === "needsRecovery").map((entry) => ({ kind: "use", actorId: actor.id, actorName: actor.name, workflowId: entry.workflowId, revision: entry.revision, statusLabel: alchemyStatusLabel(entry.status) }))); } catch { /* continue */ } }
    return { recipes: rows, recovery, busy: this.busy };
  }
  private async setRecipeStatus(target: HTMLElement, type: "crafting.alchemy.recipe.approve" | "crafting.alchemy.recipe.reject"): Promise<void> { const actor = game.actors?.get(String(target.dataset.actorId ?? "")); if (!actor) return; const recipe = (await craftingApi().getRecipes()).find((entry) => entry.recipeId === target.dataset.recipeId); if (!recipe) return; const reason = type.endsWith("reject") ? await requestAlchemyReason("Return Recipe", "Why is this Recipe being returned for revision?", "Return for Revision") : undefined; if (type.endsWith("reject") && !reason) return; const projection = await craftingApi().getActorAlchemy(actor.uuid); this.busy = true; try { await craftingApi().execute({ schemaVersion: 1, commandId: createCommandId(), type, expectedRevision: projection.worldRevision, expectedRecipeRevision: recipe.revision, userId: game.user.id, recipeId: recipe.recipeId, payload: reason ? { reason } : {} }); } catch (error) { ui.notifications.error(error instanceof Error ? error.message : String(error)); } finally { this.busy = false; await this.render(true); } }
  private async recover(target: HTMLElement): Promise<void> { const actor = game.actors?.get(String(target.dataset.actorId ?? "")); if (!actor) return; const workflowId = String(target.dataset.workflowId ?? ""); const workflow = await craftingApi().getWorkflow(workflowId); if (!workflow) return; const reason = await requestAlchemyReason("Recover Alchemy", "Record the recovery decision and evidence.", "Apply Recovery"); if (!reason) return; const projection = await craftingApi().getActorAlchemy(actor.uuid); const use = "sourceActorUuid" in workflow; try { await craftingApi().execute({ schemaVersion: 1, commandId: createCommandId(), type: use ? "alchemy.use.recover" : "crafting.alchemy.workflow.recover", expectedRevision: projection.worldRevision, ...(use ? { useWorkflowId: workflowId, expectedUseWorkflowRevision: workflow.revision } : { workflowId, expectedWorkflowRevision: workflow.revision }), userId: game.user.id, payload: use ? { reason } : { reason, status: "cancelled" } } as CraftingCommandEnvelopeV1); await this.render(true); } catch (error) { ui.notifications.error(error instanceof Error ? error.message : String(error)); } }
}

export async function openAlchemyReview(): Promise<AlchemyReviewApp> { const app = new AlchemyReviewApp({}); await app.render(true); return app; }

async function requestAlchemyReason(title: string, promptText: string, actionLabel: string): Promise<string | undefined> {
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog", "wi-alchemy-reason-dialog"],
    position: { width: 460, height: "auto" },
    window: { title, resizable: true },
    rejectClose: false,
    content: `<section class="wi-app-body wi-staged-workflow" data-wi-surface="alchemy-reason"><label>${escape(promptText)}<textarea name="reason" rows="4" required autofocus></textarea></label></section>`,
    buttons: [
      { action: "submit", label: actionLabel, icon: "fa-solid fa-check", default: true, callback: (_event: Event, button: HTMLButtonElement) => button.closest("form")?.querySelector<HTMLTextAreaElement>('[name="reason"]')?.value.trim() },
      { action: "cancel", label: "Cancel", callback: () => undefined },
    ],
  });
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function craftingApi() { const api = game.witchIron?.api.crafting; if (!api) throw new Error("The Alchemy API is not ready."); return api; }
async function currentActorRevision(actor: FoundryActorDocument): Promise<number> {
  const current = await resolveAlchemyActor(actor.uuid) ?? actor;
  return Number((current.system as any).inventory?.revision ?? (current.system as any).revision ?? 0);
}
async function rollAuthoritativeAlchemyCheck(context: CheckContext, selection: CheckSetupSelection, label: string): Promise<string> {
  // Alchemy workflows consume immutable provider resolutions. Legacy
  // check.roll results are intentionally transient, so every crafting and
  // Toxicity Check crosses the validated preview + check.rollV2 boundary.
  const actor = await fromUuid(context.actorUuid) as FoundryActorDocument | null;
  if (!actor || actor.documentName !== "Actor") throw new Error(`Actor not found: ${context.actorUuid}`);
  const assembled = assembleCheck(actor, context, selection, { isGM: game.user.isGM });
  const intent = {
    schemaVersion: 1 as const,
    actorUuid: context.actorUuid,
    actionId: "general.ability" as const,
    statId: context.statId,
    ...(context.skillContextId ? { skillContextId: context.skillContextId } : {}),
    generalTagChoices: context.tags,
  };
  const baseline = await game.witchIron!.api.rules.preview(intent);
  const targetDelta = assembled.finalTarget - baseline.finalTarget;
  const hitsDelta = assembled.hitsDelta - baseline.provisionalSuccessHitsDelta;
  let situationalGrantId: string | undefined;
  let expectedGrantLedgerRevision: number | undefined;
  if (targetDelta || hitsDelta) {
    if (!game.user.isGM) throw new Error("Only a GM may apply a situational modifier.");
    const ledger = normalizeSituationalGrantLedger(game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING));
    const issued = await game.witchIron!.api.commands.execute({
      type: "rules.situationalGrant.issue",
      commandId: createCommandId(),
      expectedGrantLedgerRevision: ledger.revision,
      actorUuid: context.actorUuid,
      actionIds: ["general.ability"],
      targetDelta,
      hitsDelta,
      label: "Check Builder adjustments",
      reasonCode: "gmRuling",
      visibility: "affectedOwnersAndGm",
      duration: { kind: "oneUse" },
    });
    if (!issued.ok) throw new Error(issued.error ?? "The GM situational modifier could not be recorded.");
    const issuedData = issued.data as { ledger?: { revision?: number }; grant?: { grantId?: string } } | undefined;
    situationalGrantId = issuedData?.grant?.grantId;
    expectedGrantLedgerRevision = issuedData?.ledger?.revision;
    if (!situationalGrantId || expectedGrantLedgerRevision === undefined) throw new Error("The GM situational modifier was not recorded.");
  }
  try {
    const preview = await game.witchIron!.api.rules.preview({ ...intent, ...(situationalGrantId ? { situationalGrantIds: [situationalGrantId] } : {}) });
    const result = await game.witchIron!.api.commands.execute({
      type: "check.rollV2",
      commandId: createCommandId(),
      previewId: preview.previewId,
      sourceRevision: preview.sourceRevision,
      contextDigest: preview.contextDigest,
      selectedIds: preview.legalSelections.map((entry) => entry.selectionId),
      ...(expectedGrantLedgerRevision === undefined ? {} : { expectedGrantLedgerRevision }),
      createChatMessage: true,
    });
    if (!result.ok) throw new Error(result.error ?? `${label} failed.`);
    const resolutionId = String((result.data as { resolutionId?: string } | undefined)?.resolutionId ?? "");
    if (!resolutionId) throw new Error(`${label} did not produce an authoritative resolution.`);
    return resolutionId;
  } catch (error) {
    if (situationalGrantId) {
      const ledger = normalizeSituationalGrantLedger(game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING));
      const grant = ledger.grants.find((entry) => entry.grantId === situationalGrantId && entry.status === "active");
      if (grant) await game.witchIron!.api.commands.execute({
        type: "rules.situationalGrant.revoke", commandId: createCommandId(),
        expectedGrantLedgerRevision: ledger.revision, grantId: grant.grantId,
        expectedGrantRevision: grant.revision, reasonCode: "gmRuling",
        note: "The connected Alchemy Check did not complete.",
      }).catch(() => undefined);
    }
    throw error;
  }
}
function valuesOf(form: HTMLFormElement): Record<string, string> { return Object.fromEntries([...new FormData(form).entries()].map(([key, value]) => [key, String(value)])); }
function recipePayload(values: Record<string, string>, generalEffects: AlchemyRecipeGeneralEffectsV1): Record<string, unknown> { const effectRank = Number(values.effectRank); return { name: values.name, essenceId: values.essenceId, rankedEffectId: values.rankedEffectId, effectRank, deliveryId: values.deliveryId, generalEffects, includesSourceToken: values.includesSourceToken === "on", ...(values.customEffectEnabled === "on" ? { customEffect: customEffectFrom(values, effectRank) } : {}), ...(values.publicNote ? { publicNote: values.publicNote } : {}), ...(values.gmAuditNote ? { gmAuditNote: values.gmAuditNote } : {}) }; }
function customEffectFrom(values: Record<string, string>, rank: number): NonNullable<AlchemyRecipeV1["customEffect"]> {
  const strength = ({ 1: { quarrel: 2, condition: 1, damage: "2d6", damageOrSoak: 2 }, 3: { quarrel: 4, condition: 2, damage: "3d6", damageOrSoak: 4 }, 5: { quarrel: 6, condition: 4, damage: "4d6", damageOrSoak: 6 }, 8: { quarrel: 8, condition: 6, damage: "5d6", damageOrSoak: 8 } } as const)[rank as 1 | 3 | 5 | 8];
  if (!strength) throw new Error("Choose Effect Rank 1, 3, 5, or 8."); const family = values.customEffectFamily as NonNullable<AlchemyRecipeV1["customEffect"]>["effectFamily"]; const description = values.customEffectDescription?.trim(); if (!description) throw new Error("Describe the proposed custom effect.");
  const duration = { kind: "instant" } as const; const base = { nodeId: "custom-outcome", duration, publicText: description };
  if (family === "condition") { const conditionId = values.customConditionId; if (!conditionId) throw new Error("Choose a Condition."); return { description, effectFamily: family, typedValue: String(strength.condition), automation: "automatic", effects: [{ ...base, kind: "conditionAdjust", automation: "automatic", conditionId, amountFormula: String(strength.condition), operation: "apply" }] }; }
  if (family === "damage") return { description, effectFamily: family, typedValue: strength.damage, automation: "automatic", effects: [{ ...base, kind: "attack", automation: "automatic", damageFormula: strength.damage }] };
  if (family === "damageOrSoak") return { description, effectFamily: family, typedValue: String(strength.damageOrSoak), automation: "automatic", effects: [{ ...base, kind: "damageOrSoak", automation: "automatic", statistic: values.customStatistic === "soak" ? "soak" : "damage", amountFormula: String(strength.damageOrSoak) }] };
  if (family === "quarrel") return { description, effectFamily: family, typedValue: String(strength.quarrel), automation: "needsGmRuling", effects: [{ ...base, kind: "gmInstruction", automation: "needsGmRuling", instruction: `Resolve a fixed ${strength.quarrel}-Hit Quarrel for the approved effect.` }] };
  return { description, effectFamily: "other", typedValue: values.customTypedValue?.trim() || "GM ruling", automation: "needsGmRuling", effects: [{ ...base, kind: "gmInstruction", automation: "needsGmRuling", instruction: description }] };
}
function generalFrom(values: Record<string, string>): AlchemyRecipeGeneralEffectsV1 { return { extraDosesToxicity: Number(values.extraDosesToxicity ?? 0), durationToxicity: Number(values.durationToxicity ?? 0), rangeToxicity: Number(values.rangeToxicity ?? 0), areaToxicity: Number(values.areaToxicity ?? 0) }; }
function actorTierValue(actor: FoundryActorDocument): number { const tier = (actor.system as any).tier; return Math.max(1, Number(typeof tier === "object" ? tier?.value ?? 1 : tier ?? 1)); }
function actorTalentIds(actor: FoundryActorDocument): string[] { return [...actor.items].filter((item) => item.type === "talent").flatMap((item) => [item.system.canonicalId, item.system.talentId, item.system.id]).filter((value): value is string => typeof value === "string"); }
function stage(value: string | undefined): Stage { return (STAGES as readonly string[]).includes(value ?? "") ? value as Stage : "effect"; }
function stageLabel(value: Stage): string { return ({ effect: "Effect", reach: "Reach & Batch", cost: "Ingredients", work: "Work", refine: "Refine", finish: "Finish" } as const)[value]; }
function stageAvailable(value: Stage, recipe?: Readonly<AlchemyRecipeV1>, workflow?: Readonly<CraftingWorkflowV1>): boolean {
  if (value === "effect") return true;
  if (value === "reach") return Boolean(recipe);
  if (value === "cost") return Boolean(workflow);
  if (value === "work") return Boolean(workflow && workflow.status !== "awaitingIngredients");
  if (value === "refine") return Boolean(workflow && ["awaitingResearch", "awaitingTrade", "readyToFinalize", "completed"].includes(workflow.status));
  return Boolean(workflow);
}
function inferStage(selected: Stage, recipe?: Readonly<AlchemyRecipeV1>, workflow?: Readonly<CraftingWorkflowV1>): Stage { if (!recipe) return "effect"; if (!workflow) return selected; if (workflow.status === "awaitingIngredients") return "cost"; if (["readyForWork", "workInProgress"].includes(workflow.status)) return "work"; if (["awaitingResearch", "awaitingTrade"].includes(workflow.status)) return "refine"; return "finish"; }
function deliveryOptions(ids: readonly AlchemyDeliveryIdV1[], selected?: AlchemyDeliveryIdV1) { return [...new Set(ids)].map((id) => ({ id, label: alchemyDeliveryLabel(id), selected: id === selected })); }
function generalDimensionOptions(entries: readonly Readonly<{ toxicityDelta: number; ingredientCostSilver: number; extraDoses: number; duration: string; range: string; area: string }>[], dimension: "extraDoses" | "duration" | "range" | "area", selected = 0) {
  return [{ value: 0, label: "None", selected: selected === 0 }, ...entries.map((entry) => ({ value: entry.toxicityDelta, label: `+${entry.toxicityDelta} Toxicity · ${dimension === "extraDoses" ? `+${entry.extraDoses} dose${entry.extraDoses === 1 ? "" : "s"}` : entry[dimension]} · ${entry.ingredientCostSilver} Silver`, selected: entry.toxicityDelta === selected }))];
}
function displayWorkflow(workflow: Readonly<CraftingWorkflowV1>) { return { ...workflow, statusLabel: alchemyStatusLabel(workflow.status), progressPercent: workflow.workRequiredWeeks ? Math.round(100 * workflow.workCompletedWeeks / workflow.workRequiredWeeks) : 0 }; }
function alchemyReceiptMessage(receipt: Readonly<CraftingCommandReceiptV1>): string { return receipt.status === "needsRecovery" ? "The Alchemy action needs GM recovery." : `${humanize(receipt.commandType.replace(/^crafting\.alchemy\.|^alchemy\./u, ""))} completed.`; }
function escape(value: unknown): string { return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;"); }
