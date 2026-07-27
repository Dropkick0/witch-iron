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
      async previewGmOperation(command: import("@witch-iron/contracts").GmHubPreviewPrepareCommand) {
        if (!game.user.isGM || command.type !== "gmHub.preview.prepare") throw new Error("AI_GM_MUTATION_NOT_ALLOWED");
        return api.gmHub.preview(command);
      },
    }),
    views: Object.freeze({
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
      async mobProfile(actorUuid: string, userId?: string) {
        return readOnlyCopy(await api.mobs.getProfile(actorUuid, userId));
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
      async visibleLines(userId?: string) {
        return readOnlyCopy(await api.lines.listVisible(userId));
      },
      async line(lineUuid: string, userId?: string) {
        return readOnlyCopy(await api.lines.getDashboard(lineUuid, userId));
      },
      async replacementPreview(lineUuid: string, userId?: string) {
        return readOnlyCopy(await api.lines.previewReplacement(lineUuid, userId));
      },
      async elderEntitlement(lineUuid: string, userId?: string) {
        return readOnlyCopy(await api.lines.getElderEntitlement(lineUuid, userId));
      },
      async inventory(actorUuid: string, userId?: string) {
        return readOnlyCopy(await api.inventory.get(actorUuid, userId));
      },
      async shopPreview(cart: import("@witch-iron/contracts").ShopCart, userId?: string) {
        return readOnlyCopy(await api.commerce.previewShop(cart, userId));
      },
      async sellableInventory(actorUuid: string, userId?: string) {
        return readOnlyCopy(await api.commerce.getSellableInventory(actorUuid, userId));
      },
      async commerceTransactions(actorUuid?: string, userId?: string) {
        return readOnlyCopy(await api.commerce.listTransactions(actorUuid, userId));
      },
      async hiredServices(actorUuid: string, userId?: string) {
        return readOnlyCopy(await api.commerce.getHiredServices(actorUuid, userId));
      },
      async medicalProfile(actorUuid: string, userId?: string) {
        return readOnlyCopy(await api.medical.getActorProfile(actorUuid, userId));
      },
      async medicalCases(actorUuid?: string, userId?: string) {
        return readOnlyCopy(await api.medical.listCases(actorUuid, userId));
      },
      async medicalTreatmentPreview(command: import("@witch-iron/contracts").MedicalTreatmentProposeCommand) {
        return readOnlyCopy(await api.medical.previewTreatment(command));
      },
      async gmHubAvailability() {
        return readOnlyCopy(await api.gmHub.getAvailability());
      },
      async gmHubProviders() {
        return readOnlyCopy(await api.gmHub.getProcedureRegistry());
      },
      async gmHubTargets(query: import("@witch-iron/contracts").GmHubTargetQueryV1) {
        return readOnlyCopy(await api.gmHub.resolveTargets(query));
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
