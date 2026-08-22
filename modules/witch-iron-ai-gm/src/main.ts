import { WITCH_IRON_API_VERSION, type WitchIronSystemApi } from "@witch-iron/contracts";
import { GroqProvider } from "./providers/groq.ts";

let sessionApiKey: string | undefined;

function connect(api: WitchIronSystemApi): void {
  if (api.version !== WITCH_IRON_API_VERSION) {
    const compatibilityError = `Witch Iron AI GM requires API ${WITCH_IRON_API_VERSION}; system provides ${api.version}. Mutation tools are disabled.`;
    console.error(compatibilityError);
    game.witchIronAiGm = Object.freeze({
      version: WITCH_IRON_API_VERSION,
      compatible: false,
      mutationToolsEnabled: false,
      compatibilityError,
      system: api,
    });
    return;
  }

  const groq = new GroqProvider({ getApiKey: () => sessionApiKey });
  const readableSystem = Object.freeze({
    version: api.version, checks: api.checks, quarrels: api.quarrels, combat: api.combat,
    combatInstincts: api.combatInstincts, anatomy: api.anatomy, mobs: api.mobs,
    campaign: api.campaign, lines: api.lines, lineages: api.lineages, projects: api.projects,
    inventory: api.inventory, commerce: api.commerce, medical: api.medical,
    casting: api.casting, crafting: api.crafting,
    worldTime: api.worldTime, needs: api.needs, travel: api.travel, terrain: api.terrain, storms: api.storms, seasons: api.seasons,
    gmHub: Object.freeze({
      getAvailability: api.gmHub.getAvailability,
      getProcedureRegistry: api.gmHub.getProcedureRegistry,
      resolveTargets: api.gmHub.resolveTargets,
    }),
  });
  game.witchIronAiGm = Object.freeze({
    version: WITCH_IRON_API_VERSION,
    compatible: true,
    mutationToolsEnabled: true,
    provider: groq,
    setSessionApiKey(value: string | undefined) {
      sessionApiKey = value;
    },
      tools: Object.freeze({
      async submitProposal(command: import("@witch-iron/contracts").WitchIronCommand) {
        if (command.type !== "line.lineage.proposeUnlock" && command.type !== "commerce.trade.propose"
          && command.type !== "medical.treatment.propose") throw new Error("AI_GM_MUTATION_NOT_ALLOWED");
        if (command.type === "medical.treatment.propose"
          && (Object.values(command.modifiers ?? {}).some((value) => value === true || typeof value === "number" && value !== 0)
            || (command.modifierEvidence?.length ?? 0) > 0)) {
          throw new Error("AI_GM_MEDICAL_ATTESTATION_NOT_ALLOWED");
        }
          return api.commands.execute(command);
        },
        async proposeMedicalAction(proposal: {
          kind: "medicalAid" | "standardSurgery" | "advancedSurgery" | "afterCare" | "diseaseTreatment" | "rest" | "contagionTargets";
          actorUuids: readonly string[];
          injuryItemUuid?: string;
          diseaseItemUuid?: string;
          note?: string;
        }) {
          const allowed = new Set(["medicalAid", "standardSurgery", "advancedSurgery", "afterCare", "diseaseTreatment", "rest", "contagionTargets"]);
          if (!allowed.has(proposal.kind) || !proposal.actorUuids.length) throw new Error("AI_GM_MEDICAL_PROPOSAL_INVALID");
          return readOnlyCopy({
            proposalOnly: true,
            requiresRepresentedUserOrGmConfirmation: true,
            ...structuredClone(proposal),
          });
        },
        async proposeWorldAction(proposal: {
          domain: "worldTime" | "needs" | "travel" | "terrain" | "storms" | "seasons";
          action: string; actorUuids?: readonly string[]; workflowId?: string; note?: string;
        }) {
          if (!["worldTime", "needs", "travel", "terrain", "storms", "seasons"].includes(proposal.domain) || !proposal.action.trim()) throw new Error("AI_GM_WORLD_PROPOSAL_INVALID");
          return readOnlyCopy({ proposalOnly: true, requiresRepresentedUserOrActiveGmConfirmation: true, cannotAttestOrSpendOrChooseOrRecover: true, ...structuredClone(proposal) });
        },
        async proposeSpontaneousPower(proposal: {
          actorUuid: string;
          channel: "magick" | "faith";
          affiliationId: string;
          intent: string;
          minimumBand: 0 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | 40 | 45 | 50;
          power: import("@witch-iron/contracts").PowerItemDataV1;
        }) {
          if (!proposal.actorUuid || !proposal.intent.trim() || ![0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].includes(proposal.minimumBand)) throw new Error("AI_GM_CASTING_PROPOSAL_INVALID");
          return readOnlyCopy({ proposalOnly: true, requiresRepresentedUserOrActiveGmConfirmation: true, cannotRollApproveSpendRecoverOrAttest: true, ...structuredClone(proposal) });
        },
        async proposeAlchemyRecipe(proposal: {
          actorUuid: string;
          name: string;
          essenceId: import("@witch-iron/contracts").AlchemyEssenceIdV1;
          rankedEffectId: string;
          effectRank: import("@witch-iron/contracts").AlchemyEffectRankV1;
          deliveryId: import("@witch-iron/contracts").AlchemyDeliveryIdV1;
          generalEffects: import("@witch-iron/contracts").AlchemyRecipeGeneralEffectsV1;
          includesSourceToken?: boolean;
          publicNote?: string;
        }) {
          if (!proposal.actorUuid || !proposal.name.trim() || !proposal.rankedEffectId.trim()
            || ![1, 3, 5, 8].includes(proposal.effectRank)) throw new Error("AI_GM_ALCHEMY_PROPOSAL_INVALID");
          const preview = await api.crafting.previewRecipe({ actorUuid: proposal.actorUuid, effectRank: proposal.effectRank,
            rankedEffectId: proposal.rankedEffectId, deliveryId: proposal.deliveryId, generalEffects: proposal.generalEffects });
          return readOnlyCopy({ proposalOnly: true, requiresRepresentedUserConfirmation: true,
            cannotApproveAttestSpendRollUseCorrectOrRecover: true, proposal: structuredClone(proposal), preview });
        },
      async previewGmOperation(command: import("@witch-iron/contracts").GmHubPreviewPrepareCommand) {
        if (!game.user.isGM || command.type !== "gmHub.preview.prepare") throw new Error("AI_GM_MUTATION_NOT_ALLOWED");
        return api.gmHub.preview(command);
      },
    }),
    views: Object.freeze({
      async combatExchange(messageUuid: string) {
        const exchange = await api.combat.exchangeForMessage(messageUuid);
        return exchange ? readOnlyCopy(exchange) : undefined;
      },
      async coverForWorkflow(messageUuid: string) {
        return readOnlyCopy(await api.combat.coverViewForWorkflow(messageUuid));
      },
      async combatInstinctProfile(actorUuid: string) {
        return readOnlyCopy(await api.combatInstincts.profileForActor(actorUuid));
      },
      async combatProposal(messageUuid: string, proposalId?: string) {
        const proposal = await api.combatInstincts.proposalForWorkflow(messageUuid, proposalId);
        return proposal ? readOnlyCopy(proposal) : undefined;
      },
      async mobProfile(actorUuid: string, _userId?: string) {
        return readOnlyCopy(await api.mobs.getProfile(actorUuid));
      },
      async mobAttackSequence(workflowMessageUuid: string) {
        const sequence = await api.mobs.getAttackSequence(workflowMessageUuid);
        return sequence ? readOnlyCopy(sequence) : undefined;
      },
      async mobRoutCheckpoint(actorUuid: string) {
        const checkpoint = await api.mobs.getRoutCheckpoint(actorUuid);
        return checkpoint ? readOnlyCopy(checkpoint) : undefined;
      },
      async mobFormation(actorUuid: string) {
        return readOnlyCopy(await api.mobs.getFormation(actorUuid));
      },
      async campaign() {
        return readOnlyCopy(api.campaign.getState());
      },
      async worldTime() { return readOnlyCopy(api.worldTime.getState()); },
      async needs(actorUuid: string) { return readOnlyCopy(await api.needs.get(actorUuid)); },
      async travel(workflowId: string) { const value = await api.travel.get(workflowId); return value ? readOnlyCopy(value) : undefined; },
      async terrain(workflowId: string) { const value = await api.terrain.get(workflowId); return value ? readOnlyCopy(value) : undefined; },
      async activeStorms() { return readOnlyCopy(api.storms.listActive()); },
      async season() { const value = api.seasons.getLedger(); return value ? readOnlyCopy(value) : undefined; },
      async visibleLines(_userId?: string) {
        return readOnlyCopy(await api.lines.listVisible());
      },
      async line(lineUuid: string, _userId?: string) {
        return readOnlyCopy(await api.lines.getDashboard(lineUuid));
      },
      async replacementPreview(lineUuid: string, _userId?: string) {
        return readOnlyCopy(await api.lines.previewReplacement(lineUuid));
      },
      async elderEntitlement(lineUuid: string, _userId?: string) {
        return readOnlyCopy(await api.lines.getElderEntitlement(lineUuid));
      },
      async inventory(actorUuid: string, _userId?: string) {
        return readOnlyCopy(await api.inventory.get(actorUuid));
      },
      async shopPreview(cart: import("@witch-iron/contracts").ShopCart, _userId?: string) {
        return readOnlyCopy(await api.commerce.previewShop(cart));
      },
      async sellableInventory(actorUuid: string, _userId?: string) {
        return readOnlyCopy(await api.commerce.getSellableInventory(actorUuid));
      },
      async commerceTransactions(actorUuid?: string, _userId?: string) {
        return readOnlyCopy(await api.commerce.listTransactions(actorUuid));
      },
      async hiredServices(actorUuid: string, _userId?: string) {
        return readOnlyCopy(await api.commerce.getHiredServices(actorUuid));
      },
      async medicalProfile(actorUuid: string, _userId?: string) {
        return readOnlyCopy(await api.medical.getActorProfile(actorUuid));
      },
      async medicalCases(actorUuid?: string, _userId?: string) {
        return readOnlyCopy(await api.medical.listCases(actorUuid));
      },
      async medicalTreatmentPreview(command: import("@witch-iron/contracts").MedicalTreatmentProposeCommand) {
        return readOnlyCopy(await api.medical.previewTreatment(command));
      },
      async castingProfile(actorUuid: string) { return readOnlyCopy(await api.casting.getProfile(actorUuid)); },
      async castingWorkflow(messageUuid: string) { const value = await api.casting.getWorkflow(messageUuid); return value ? readOnlyCopy(value) : undefined; },
      async castingPrecedents() { return readOnlyCopy(await api.casting.listPrecedents()); },
      async castingReference() { return readOnlyCopy(await api.casting.listReferenceContent()); },
      async alchemyRegistry() { return readOnlyCopy(api.crafting.getRegistry()); },
      async alchemyRecipes(actorUuid?: string) { return readOnlyCopy(await api.crafting.getRecipes(actorUuid)); },
      async alchemyWorkflow(workflowId: string) { const value = await api.crafting.getWorkflow(workflowId); return value ? readOnlyCopy(value) : undefined; },
      async actorAlchemy(actorUuid: string) { return readOnlyCopy(await api.crafting.getActorAlchemy(actorUuid)); },
      async gmHubAvailability() {
        return readOnlyCopy(await api.gmHub.getAvailability());
      },
      async gmHubProviders() {
        return readOnlyCopy(await api.gmHub.getProcedureRegistry());
      },
      async gmHubTargets(query: import("@witch-iron/contracts").GmHubTargetQueryV1) {
        return readOnlyCopy(await api.gmHub.resolveTargets(query));
      },
      async ruleRegistry() {
        return readOnlyCopy(api.rules.registry().map((rule) => ({
          key: rule.key, kind: rule.kind, phase: rule.phase,
          evaluationKind: rule.evaluationKind, selector: rule.selector,
          stacking: rule.stacking,
        })));
      },
      async rulesPreview(intent: import("@witch-iron/contracts").CheckIntentV1) {
        return readOnlyCopy(await api.rules.preview(intent));
      },
      async resolution(resolutionId: string) {
        const record = await api.resolutions.get(resolutionId);
        return record ? readOnlyCopy(record) : undefined;
      },
      async resolutionsForActor(actorUuid: string) {
        return readOnlyCopy(await api.resolutions.listForActor(actorUuid));
      },
    }),
    system: readableSystem,
  });
}

function readOnlyCopy<T>(value: T): T {
  const copy = structuredClone(value);
  const redact = (entry: unknown): void => {
    if (!entry || typeof entry !== "object") return;
    if (!Array.isArray(entry)) delete (entry as Record<string, unknown>).gmAuditNote;
    for (const nested of Object.values(entry)) redact(nested);
  };
  redact(copy);
  const freeze = (entry: unknown): void => {
    if (!entry || typeof entry !== "object" || Object.isFrozen(entry)) return;
    for (const nested of Object.values(entry)) freeze(nested);
    Object.freeze(entry);
  };
  freeze(copy);
  return copy;
}

Hooks.once("ready", () => {
  if (game.witchIron?.api) connect(game.witchIron.api);
});

Hooks.on("witchIron.apiReady", (api) => connect(api as WitchIronSystemApi));
