import { WITCH_IRON_API_VERSION, type ArmorWearAllocation, type CheckContext, type WitchIronSystemApi } from "@witch-iron/contracts";
import {
  overwhelmModifier,
  resolveCheck,
  resolveCombatDamage,
  resolveMobDamage,
  resolveQuarrel,
  sizeModifier,
  CANONICAL_TRAPPINGS_CATALOG,
} from "@witch-iron/rules";
import { createCommandExecutor } from "./commands.ts";
import { buildActorCombatProfile } from "./combat-profile.ts";
import { coverViewForWorkflow, legalActionsForWorkflow, legalPreviewsForWorkflow, previewDamageForWorkflow, workflowForMessage } from "./combat-workflow.ts";
import { deterministicActiveGm, executeCombatThroughSocket } from "./socket.ts";
import { previewCheck } from "./check-builder.ts";
import { buildActorAnatomyProfile, legalAnatomyActionsForActor } from "./anatomy-profile.ts";
import { normalizeCombatInstinctProfile } from "./combat-instincts.ts";
import { buildMobProjection, normalizeMobState } from "./mob-state.ts";
import { CAMPAIGN_SETTING, campaignClock, normalizeCampaignState, publicCampaignState } from "./campaign-state.ts";
import { buildLineDashboard, elderEntitlement, legacySpendPreviews, lineLegalActions, normalizeLineState, previewBackfill, publicLineEvents } from "./line-state.ts";
import { LEGACY_SPENDS, LINEAGES, PROJECTS, getLineage, getProject, projectSilverCost, replacementPreview } from "@witch-iron/rules";
import { createFoundryGmHubService } from "./gm-hub-foundry.ts";
import { buildActorInventoryProjection } from "./inventory-state.ts";
import { buildSellableInventory, COMMERCE_SETTING, commerceTransactionVisible, normalizeCommerceState, ownedCommerceActorUuids, transactionLegalActions } from "./commerce-state.ts";
import { previewTrappingsShop } from "@witch-iron/rules";
import {
  CANONICAL_INJURY_REGISTRY,
  DISEASES,
  MEDICAL_PROCEDURES,
  medicalAidDifficulty,
  medicalDifficulty,
  procedureForInjuryId,
} from "@witch-iron/rules";
import { buildMedicalActorProfile, MEDICAL_SETTING, normalizeMedicalState, visibleTreatmentCases } from "./medical-state.ts";
import { injuryContributions, readActorEffectState } from "./effect-state.ts";

export function createSystemApi(): WitchIronSystemApi {
  const executeLocal = createCommandExecutor();
  const gmHub = createFoundryGmHubService(executeLocal);
  const execute: WitchIronSystemApi["commands"]["execute"] = (command) =>
    command.type.startsWith("gmHub.")
      ? (game.user.isGM && deterministicActiveGm()?.id !== game.user.id
        ? executeCombatThroughSocket(command)
        : gmHub.executeCommand(command as import("@witch-iron/contracts").GmHubCommand))
      : (command.type.startsWith("combat.") || command.type.startsWith("mob.") || command.type.startsWith("line.") || command.type.startsWith("campaign.") || command.type.startsWith("commerce.") || command.type.startsWith("medical.")) && !game.user.isGM
      ? executeCombatThroughSocket(command)
      : executeLocal(command);
  const lookupEnvironment = {
    user: () => ({ id: game.user.id, isGM: game.user.isGM }),
    resolveActor: async (uuid: string) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "Actor" ? document : null;
    },
    resolveMessage: async (uuid: string) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "ChatMessage" ? document : null;
    },
    createId: () => foundry.utils.randomID(32),
  };
  return Object.freeze({
    version: WITCH_IRON_API_VERSION,
    checks: Object.freeze({ resolve: resolveCheck, async preview(context: CheckContext) {
      const document = await fromUuid(context.actorUuid);
      if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${context.actorUuid}`);
      return previewCheck(document, context);
    } }),
    quarrels: Object.freeze({ resolve: resolveQuarrel }),
    combat: Object.freeze({
      resolveDamage: resolveCombatDamage,
      resolveMobDamage,
      overwhelmModifier,
      sizeModifier,
      resolveDamagePreview: resolveCombatDamage,
      async profileForActor(actorUuid: string, selectedWeaponItemId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return buildActorCombatProfile(document, selectedWeaponItemId);
      },
      workflowForMessage: (messageUuid: string) => workflowForMessage(lookupEnvironment, messageUuid),
      legalActionsForWorkflow: (messageUuid: string, userId?: string) => legalActionsForWorkflow(lookupEnvironment, messageUuid, userId),
      coverViewForWorkflow: (messageUuid: string) => coverViewForWorkflow(lookupEnvironment, messageUuid),
      legalPreviewsForWorkflow: (messageUuid: string) => legalPreviewsForWorkflow(lookupEnvironment, messageUuid),
      previewDamageForWorkflow: (messageUuid: string, weaponWear: number, armorWearAllocations: readonly ArmorWearAllocation[], locationPath?: readonly import("@witch-iron/contracts").HitLocation[]) => previewDamageForWorkflow(lookupEnvironment, messageUuid, weaponWear, armorWearAllocations, locationPath),
    }),
    combatInstincts: Object.freeze({
      async profileForActor(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor" || document.system.stats?.score === undefined) throw new Error(`NPC Actor not found: ${actorUuid}`);
        return freezeDeep(structuredClone(normalizeCombatInstinctProfile(document.system.combatInstincts)));
      },
      async proposalForWorkflow(messageUuid: string, proposalId?: string) {
        const record = await workflowForMessage(lookupEnvironment, messageUuid);
        const proposals = record?.proposals ?? [];
        const proposal = proposalId ? proposals.find((value) => value.proposalId === proposalId) : [...proposals].reverse().find((value) => value.valid);
        return proposal ? freezeDeep(structuredClone(proposal)) : undefined;
      },
    }),
    anatomy: Object.freeze({
      async profileForActor(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return buildActorAnatomyProfile(document);
      },
      async legalActionsForActor(actorUuid: string, userId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return legalAnatomyActionsForActor(document, userId);
      },
    }),
    mobs: Object.freeze({
      async getProfile(actorUuid: string, userId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = userId ? game.users.get(userId) : game.user;
        return buildMobProjection(document, { id: user?.id ?? "", isGM: user?.isGM === true });
      },
      async getLegalActions(actorUuid: string, userId?: string) {
        return (await this.getProfile(actorUuid, userId)).legalActions;
      },
      async previewDamage(actorUuid: string, finalDamage: number, areaRadiusFeet?: number) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const state = normalizeMobState(document.system.mob, document.uuid);
        if (!state.enabled) throw new Error("This NPC is not configured as a Mob.");
        return freezeDeep(resolveMobDamage({ bodies: state.bodies, netDamage: finalDamage, ...(areaRadiusFeet === undefined ? {} : { areaRadiusFeet }) }));
      },
      async getAttackSequence(workflowMessageUuid: string) {
        const document = await fromUuid(workflowMessageUuid);
        const sequence = document?.documentName === "ChatMessage" ? document.flags.witchIron?.mobAttackSequence : undefined;
        return sequence ? freezeDeep(structuredClone(sequence)) : undefined;
      },
      async getRoutCheckpoint(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const checkpoint = normalizeMobState(document.system.mob, document.uuid).routCheckpoint;
        return checkpoint ? freezeDeep(structuredClone(checkpoint)) : undefined;
      },
      async getFormation(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return freezeDeep(structuredClone(normalizeMobState(document.system.mob, document.uuid).formation));
      },
    }),
    campaign: Object.freeze({
      getState() { return publicCampaignState(normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING))); },
      getClock() { return campaignClock(normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING))); },
      getLegalActions(userId?: string) {
        const user = userId ? game.users.get(userId) : game.user;
        const active = [...game.users].filter((entry) => entry.active && entry.isGM).sort((a, b) => a.id.localeCompare(b.id))[0];
        const enabled = user?.isGM === true && user.id === active?.id;
        return freezeDeep([
          { type: "campaign.configure", enabled, ...(enabled ? {} : { reason: "Deterministic active GM required." }) },
          { type: "campaign.correctClock", enabled, ...(enabled ? {} : { reason: "Deterministic active GM required." }) },
        ]);
      },
    }),
    lines: Object.freeze({
      async listVisible(userId?: string) {
        const user = userId ? game.users.get(userId) : game.user;
        if (!user) return [];
        const campaign = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING));
        const publicSummaries = game.settings.get("witch-iron", "linePublicSummaries") === true;
        const lines = [...(game.actors ?? [])].filter((actor) => actor.type === "line" && (publicSummaries || user.isGM || actor.testUserPermission?.(user, "OWNER") === true || normalizeLineState(actor.system.state, actor.uuid).ownerUserIds.includes(user.id)));
        return freezeDeep(lines.map((actor) => buildLineDashboard(actor, campaign, user)));
      },
      async get(lineUuid: string, userId?: string) {
        const { actor, state, user } = await lineAccess(lineUuid, userId);
        return buildLineDashboard(actor, normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)), user).state;
      },
      async getDashboard(lineUuid: string, userId?: string) {
        const { actor, user } = await lineAccess(lineUuid, userId);
        return buildLineDashboard(actor, normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)), user);
      },
      async getHistory(lineUuid: string, userId?: string) { const { state, user } = await lineAccess(lineUuid, userId); return publicLineEvents(state, user.isGM); },
      async getLegalActions(lineUuid: string, userId?: string) { const { actor, state, user } = await lineAccess(lineUuid, userId); return lineLegalActions(actor, state, user); },
      async previewReplacement(lineUuid: string, userId?: string) { const { state } = await lineAccess(lineUuid, userId); return freezeDeep(replacementPreview(state.heirs)); },
      async previewBackfill(lineUuid: string, lineageIds: readonly [import("@witch-iron/contracts").LineageId, import("@witch-iron/contracts").LineageId], userId?: string) { const { state } = await lineAccess(lineUuid, userId); return previewBackfill(state, lineageIds); },
      async previewLegacySpends(lineUuid: string, userId?: string) { const { state } = await lineAccess(lineUuid, userId); return legacySpendPreviews(state); },
      async getElderEntitlement(lineUuid: string, userId?: string) { const { state } = await lineAccess(lineUuid, userId); return elderEntitlement(state, normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING))); },
    }),
    lineages: Object.freeze({ list: () => freezeDeep(structuredClone(LINEAGES)), get: (id: string) => { const value = getLineage(id); return value ? freezeDeep(structuredClone(value)) : undefined; } }),
    projects: Object.freeze({ list: () => freezeDeep(structuredClone(PROJECTS)), get: (id: string) => { const value = getProject(id); return value ? freezeDeep(structuredClone(value)) : undefined; }, getNextRatingCost: (id: string, rating: number) => { if (!getProject(id)) throw new Error("UNKNOWN_PROJECT"); return projectSilverCost(rating); } }),
    inventory: Object.freeze({
      catalog: Object.freeze({
        list: () => freezeDeep(structuredClone(CANONICAL_TRAPPINGS_CATALOG)),
        get: (catalogId: string) => {
          const entry = CANONICAL_TRAPPINGS_CATALOG.find((value) => value.id === catalogId);
          return entry ? freezeDeep(structuredClone(entry)) : undefined;
        },
      }),
      async get(actorUuid: string, userId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = userId ? game.users.get(userId) : game.user;
        if (!user || (!user.isGM && !document.isOwner && document.testUserPermission?.(user, "OWNER") !== true)) throw new Error("Actor inventory access denied.");
        return buildActorInventoryProjection(document, { id: user.id, isGM: user.isGM });
      },
      async getWallet(actorUuid: string, userId?: string) { return (await this.get(actorUuid, userId)).wallet; },
      async getLegalActions(actorUuid: string, userId?: string) { return (await this.get(actorUuid, userId)).legalActions; },
    }),
    commerce: Object.freeze({
      catalog: () => freezeDeep(structuredClone(CANONICAL_TRAPPINGS_CATALOG)),
      async previewShop(cart: import("@witch-iron/contracts").ShopCart, userId?: string) {
        const document = await fromUuid(cart.actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${cart.actorUuid}`);
        const user = userId ? game.users.get(userId) : game.user;
        if (!user || (!user.isGM && document.testUserPermission?.(user, "OWNER") !== true)) throw new Error("Actor Shop access denied.");
        return previewTrappingsShop({
          cart,
          inventory: buildActorInventoryProjection(document, { id: user.id, isGM: user.isGM }),
          catalog: CANONICAL_TRAPPINGS_CATALOG,
          gmPriceAuthorized: user.isGM,
        });
      },
      async getSellableInventory(actorUuid: string, userId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = userId ? game.users.get(userId) : game.user;
        if (!user || (!user.isGM && document.testUserPermission?.(user, "OWNER") !== true)) throw new Error("Actor Shop access denied.");
        return buildSellableInventory(document);
      },
      async getTransaction(transactionId: string, userId?: string) {
        const user = userId ? game.users.get(userId) : game.user;
        if (!user) throw new Error("USER_NOT_FOUND");
        const owned = ownedCommerceActorUuids(user, game.actors ?? [], canvas?.tokens?.placeables ?? []);
        const transaction = normalizeCommerceState(game.settings.get("witch-iron", COMMERCE_SETTING)).transactions.find((value) => value.transactionId === transactionId);
        return transaction && commerceTransactionVisible(transaction, owned, user) ? freezeDeep(structuredClone(transaction)) : undefined;
      },
      async listTransactions(actorUuid?: string, userId?: string) {
        const user = userId ? game.users.get(userId) : game.user;
        if (!user) throw new Error("USER_NOT_FOUND");
        const owned = ownedCommerceActorUuids(user, game.actors ?? [], canvas?.tokens?.placeables ?? []);
        return freezeDeep(normalizeCommerceState(game.settings.get("witch-iron", COMMERCE_SETTING)).transactions
          .filter((value) => (!actorUuid || value.participants.includes(actorUuid)) && commerceTransactionVisible(value, owned, user))
          .map((value) => structuredClone(value)));
      },
      async getHiredServices(actorUuid: string, userId?: string) {
        const actor = await fromUuid(actorUuid);
        const user = userId ? game.users.get(userId) : game.user;
        if (!actor || actor.documentName !== "Actor" || !user || (!user.isGM && actor.testUserPermission?.(user, "OWNER") !== true)) throw new Error("Actor service access denied.");
        return freezeDeep(normalizeCommerceState(game.settings.get("witch-iron", COMMERCE_SETTING)).hiredServices
          .filter((value) => value.hiringActorUuid === actorUuid || value.benefitingActorUuid === actorUuid)
          .map((value) => structuredClone(value)));
      },
      async getLegalTradeActions(transactionId: string, userId?: string) {
        const user = userId ? game.users.get(userId) : game.user;
        if (!user) return [];
        const transaction = normalizeCommerceState(game.settings.get("witch-iron", COMMERCE_SETTING)).transactions.find((value) => value.transactionId === transactionId);
        if (!transaction) return [];
        const owned = ownedCommerceActorUuids(user, game.actors ?? [], canvas?.tokens?.placeables ?? []);
        return transactionLegalActions(transaction, owned, user.isGM);
      },
      async getActorInventory(actorUuid: string, userId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = userId ? game.users.get(userId) : game.user;
        if (!user || (!user.isGM && document.testUserPermission?.(user, "OWNER") !== true)) throw new Error("Actor inventory access denied.");
        return buildActorInventoryProjection(document, { id: user.id, isGM: user.isGM });
      },
    }),
    medical: Object.freeze({
      procedures: Object.freeze({
        list: () => freezeDeep(structuredClone(MEDICAL_PROCEDURES)),
        get: (id: string) => {
          const value = MEDICAL_PROCEDURES.find((entry) => entry.id === id);
          return value ? freezeDeep(structuredClone(value)) : undefined;
        },
      }),
      diseases: Object.freeze({
        list: () => freezeDeep(structuredClone(DISEASES)),
        get: (id: string) => {
          const value = DISEASES.find((entry) => entry.id === id);
          return value ? freezeDeep(structuredClone(value)) : undefined;
        },
      }),
      async getActorProfile(actorUuid: string, userId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = userId ? game.users.get(userId) : game.user;
        if (!user) throw new Error("USER_NOT_FOUND");
        if (!user.isGM && (document as any).visible === false
          && (document.testUserPermission as any)?.(user, "OBSERVER") !== true) throw new Error("ACTOR_MEDICAL_STATE_NOT_VISIBLE");
        return buildMedicalActorProfile(document, normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)), user);
      },
      async getCase(caseId: string, userId?: string) {
        const user = userId ? game.users.get(userId) : game.user;
        if (!user) return undefined;
        const visible = [...(game.actors ?? [])].filter((actor) => user.isGM || (actor as any).visible !== false
          || (actor.testUserPermission as any)?.(user, "OBSERVER") === true).map((actor) => actor.uuid);
        const value = visibleTreatmentCases(normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)), visible, user).find((entry) => entry.caseId === caseId);
        return value ? freezeDeep(structuredClone(value)) : undefined;
      },
      async listCases(actorUuid?: string, userId?: string) {
        const user = userId ? game.users.get(userId) : game.user;
        if (!user) return [];
        const visible = [...(game.actors ?? [])].filter((actor) => user.isGM || (actor as any).visible !== false
          || (actor.testUserPermission as any)?.(user, "OBSERVER") === true).map((actor) => actor.uuid);
        return freezeDeep(visibleTreatmentCases(normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)), visible, user)
          .filter((entry) => !actorUuid || entry.patientActorUuid === actorUuid || entry.practitionerActorUuid === actorUuid)
          .map((entry) => structuredClone(entry)));
      },
      async getLegalActions(actorUuid: string, userId?: string) {
        return (await this.getActorProfile(actorUuid, userId)).legalActions;
      },
      async previewTreatment(command: import("@witch-iron/contracts").MedicalTreatmentProposeCommand) {
        const patient = await fromUuid(command.patientActorUuid);
        if (!patient || patient.documentName !== "Actor") throw new Error("PATIENT_NOT_FOUND");
        const injury = [...patient.items].map((entry) => (Array.isArray(entry) ? entry[1] : entry) as FoundryItemDocument)
          .find((entry) => entry.uuid === command.injuryItemUuid || entry.id === command.injuryItemUuid);
        if (!injury || injury.type !== "injury") throw new Error("INJURY_NOT_FOUND");
        const canonicalEntryId = String(injury.system.canonicalEntryId ?? "");
        const canonical = CANONICAL_INJURY_REGISTRY.find((entry) => entry.id === canonicalEntryId);
        if (!canonical || canonical.sourceStatus !== "resolved") throw new Error("CANONICAL_INJURY_REQUIRED");
        if (command.kind === "medicalAid" && canonical.treatment.requirement !== "medicalAid"
          && canonical.treatment.medicalAidEligible !== true) throw new Error("INJURY_NOT_ELIGIBLE_FOR_MEDICAL_AID");
        if (command.kind !== "medicalAid" && canonical.treatment.requirement !== "surgery") {
          throw new Error("INJURY_NOT_ELIGIBLE_FOR_SURGERY");
        }
        const procedure = command.procedureId
          ? MEDICAL_PROCEDURES.find((entry) => entry.id === command.procedureId)
          : procedureForInjuryId(canonicalEntryId);
        if (command.kind === "advancedSurgery" && (!procedure || !procedure.canonicalInjuryEntryIds.includes(canonicalEntryId))) {
          throw new Error("ADVANCED_SURGERY_PROCEDURE_MISMATCH");
        }
        const base = command.kind === "medicalAid" ? medicalAidDifficulty(Number(injury.system.damage ?? 0))
          : command.kind === "advancedSurgery" ? procedure?.primaryDifficulty ?? 0 : Number(injury.system.damage ?? 0);
        const targetHits = command.kind === "medicalAid"
          ? base
          : medicalDifficulty(base, command.modifiers ?? {}, "surgery");
        return freezeDeep({
          kind: command.kind, injuryItemUuid: injury.uuid, procedure, targetHits,
          ...(procedure ? {
            afterCareTargetHits: medicalDifficulty(procedure.afterCareDifficulty, command.modifiers ?? {}, "afterCare"),
          } : {}),
        });
      },
      async previewConditionCare(actorUuid: string, conditionId: import("@witch-iron/contracts").RatedConditionId, sourceContributionId?: string, userId?: string) {
        const profile = await this.getActorProfile(actorUuid, userId);
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const state = readActorEffectState(document);
        const contributions = [...injuryContributions(document), ...state.manualContributions]
          .filter((entry: any) => entry.lifecycle !== "inactive"
            && entry.effect?.definition?.type === "ratedCondition"
            && entry.effect.definition.conditionId === conditionId)
          .map((entry: any) => ({
            id: entry.id,
            sourceType: entry.sourceType,
            rating: Number(entry.effect.definition.rating ?? 0),
            reversible: entry.lifecycle === "active"
              && (entry.sourceType !== "manual" || entry.manualSource?.reversible === true),
            selected: sourceContributionId === entry.id,
            occurredAt: Number(entry.occurredAt ?? 0),
          }))
          .sort((left, right) => left.occurredAt - right.occurredAt);
        return freezeDeep({
          actorUuid, conditionId,
          totalRating: profile.conditions.find((entry) => entry.id === conditionId)?.rating ?? 0,
          contributions,
          deterministicOrder: [
            ...(sourceContributionId ? [sourceContributionId] : []),
            ...contributions.filter((entry) => entry.reversible && entry.id !== sourceContributionId).map((entry) => entry.id),
          ],
        });
      },
      async getRecoveryState(actorUuid: string, userId?: string) {
        const profile = await this.getActorProfile(actorUuid, userId);
        const state = normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING));
        return freezeDeep({
          actorUuid,
          treatmentCases: profile.activeTreatmentCases,
          activeDiseases: profile.diseases.filter((entry: any) => entry.state === "active"),
          conditions: profile.conditions,
          mortalityTotal: profile.mortalityTotal,
          pendingAfterCare: profile.activeTreatmentCases.filter((entry) => entry.phase === "awaitingAfterCare").length,
          needsRecovery: profile.activeTreatmentCases.filter((entry) =>
            entry.phase === "needsRecovery" || entry.phase === "compensated").length,
          traumaRecoveryProposals: state.traumaRecoveryProposals.filter((entry) => entry.actorUuid === actorUuid),
        });
      },
      async publicEvents(actorUuid?: string, userId?: string) {
        const user = userId ? game.users.get(userId) : game.user;
        if (!user) return [];
        const owned = [...(game.actors ?? [])].filter((actor) => user.isGM || (actor as any).visible !== false
          || (actor.testUserPermission as any)?.(user, "OBSERVER") === true).map((actor) => actor.uuid);
        return freezeDeep(normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)).events
          .filter((entry) => user.isGM || entry.actorUuids.some((uuid) => owned.includes(uuid)))
          .filter((entry) => !actorUuid || entry.actorUuids.includes(actorUuid))
          .map((entry) => ({ id: entry.eventId, type: entry.type, timestamp: entry.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: entry.revisionAfter, actingUserId: entry.actingUserId, payload: structuredClone(entry.payload) })));
      },
    }),
    gmHub: Object.freeze({
      ...gmHub,
      preview: (command: import("@witch-iron/contracts").GmHubPreviewPrepareCommand) => execute(command) as Promise<import("@witch-iron/contracts").CommandResult<import("@witch-iron/contracts").GmHubPreviewV1>>,
      execute: (command: import("@witch-iron/contracts").GmHubBatchExecuteCommand) => execute(command) as Promise<import("@witch-iron/contracts").CommandResult<import("@witch-iron/contracts").GmHubBatchV1>>,
      recover: (command: import("@witch-iron/contracts").GmHubBatchRecoverCommand) => execute(command) as Promise<import("@witch-iron/contracts").CommandResult<import("@witch-iron/contracts").GmHubBatchV1>>,
    }),
    commands: Object.freeze({ execute }),
  });
}

async function lineAccess(lineUuid: string, userId?: string): Promise<{ actor: FoundryActorDocument; state: import("@witch-iron/contracts").LineStateV1; user: FoundryUser }> {
  const document = await fromUuid(lineUuid);
  if (!document || document.documentName !== "Actor" || document.type !== "line") throw new Error("LINE_NOT_FOUND");
  const user = userId ? game.users.get(userId) : game.user;
  if (!user) throw new Error("USER_NOT_FOUND");
  const state = normalizeLineState(document.system.state, document.uuid);
  if (!user.isGM && document.testUserPermission?.(user, "OWNER") !== true && !state.ownerUserIds.includes(user.id) && game.settings.get("witch-iron", "linePublicSummaries") !== true) throw new Error("LINE_ACCESS_DENIED");
  return { actor: document, state, user };
}
function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
