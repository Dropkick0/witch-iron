import { WITCH_IRON_API_VERSION, type ActorSurvivalStateV1, type ArmorWearAllocation, type CheckContext, type WitchIronSystemApi } from "@witch-iron/contracts";
import {
  overwhelmModifier,
  resolveCheck,
  resolveCombatDamage,
  resolveMobDamage,
  resolveQuarrel,
  sizeModifier,
  CANONICAL_TRAPPINGS_CATALOG,
  publicRuleRegistry, publicWorldRuleRegistry,
  NEED_STAGE_REGISTRY,
  TRAVEL_MODE_REGISTRY,
  TRAVEL_BAND_REGISTRY,
  TERRAIN_REGISTRY,
  STORM_REGISTRY,
  SEASONAL_ACTION_REGISTRY,
  SEASONAL_EVENT_REGISTRY,
  ALCHEMY_CONTENT_REGISTRY,
  ALCHEMY_RANKED_EFFECTS,
  alchemyRecipePreview,
} from "@witch-iron/rules";
import { createCommandExecutor } from "./commands.ts";
import { buildActorCombatProfile } from "./combat-profile.ts";
import { coverViewForWorkflow, legalActionsForWorkflow, legalPreviewsForWorkflow, legalResponseWeaponIdsForWorkflow, previewDamageForWorkflow, workflowForMessage } from "./combat-workflow.ts";
import { publicExchangeView } from "./combat-exchange-v4.ts";
import { deterministicActiveGm, executeCastingThroughSocket, executeCombatThroughSocket, previewRulesThroughSocket } from "./socket.ts";
import { previewCheck } from "./check-builder.ts";
import { buildActorAnatomyProfile, legalAnatomyActionsForActor } from "./anatomy-profile.ts";
import { normalizeCombatInstinctProfile } from "./combat-instincts.ts";
import { buildMobProjection, normalizeMobState } from "./mob-state.ts";
import { CAMPAIGN_SETTING, campaignClock, normalizeCampaignState } from "./campaign-state.ts";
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
import { buildCheckIntentPreview } from "./rules-context.ts";
import { normalizeSituationalGrantLedger, SITUATIONAL_GRANT_SETTING } from "./rules-state.ts";
import {
  inverseEligibility as resolutionInverseEligibility,
  normalizeResolutionIndex,
  projectResolutionRecord,
  RESOLUTION_INDEX_SETTING,
  validateResolutionRecord,
} from "./resolution-state.ts";
import { normalizeSurvivalState } from "./survival-state.ts";
import { projectCampaign, projectSeason, projectStorm, projectSurvival, projectTerrain, projectTravel, projectWorldTime } from "./world-projections.ts";
import { durationSeconds, enumerateTimeCheckpoints, worldTimeAt } from "./world-time.ts";
import { buildCastingProfile, legalCastingActions } from "./casting-profile.ts";
import { POWER_CONTENT_REGISTRY, POWER_REFERENCE_CONTENT } from "@witch-iron/rules";
import { createCastingCommandExecutor } from "./casting-commands.ts";
import { CASTING_WORLD_SETTING, normalizeCastingWorldState } from "./casting-state.ts";
import { CASTING_PROVIDER_REGISTRY } from "./casting-provider-registry.ts";
import { createAlchemyCommandExecutor, resolveAlchemyActor } from "./alchemy-commands.ts";
import { CRAFTING_WORLD_SETTING, normalizeCraftingWorldState } from "./alchemy-state.ts";
import { resolveCraftingCheckLocator } from "./alchemy-workflow.ts";

export function createSystemApi(): WitchIronSystemApi {
  const executeLocal = createCommandExecutor();
  const executeCastingLocal = createCastingCommandExecutor();
  const executeAlchemyLocal = createAlchemyCommandExecutor();
  const gmHub = createFoundryGmHubService(executeLocal);
  const execute: WitchIronSystemApi["commands"]["execute"] = (command) =>
    command.type.startsWith("gmHub.")
      ? (game.user.isGM && deterministicActiveGm()?.id !== game.user.id
        ? executeCombatThroughSocket(command)
        : gmHub.executeCommand(command as import("@witch-iron/contracts").GmHubCommand))
      : (command.type.startsWith("crafting.") || command.type.startsWith("alchemy."))
        ? (!game.user.isGM ? executeCombatThroughSocket(command) : executeAlchemyLocal(command as import("@witch-iron/contracts").CraftingCommandEnvelopeV1).then((receipt) => ({ ok: true, commandType: command.type, data: receipt, events: [] })))
      : (command.type.startsWith("combat.") || command.type.startsWith("mob.") || command.type.startsWith("line.") || command.type.startsWith("campaign.") || command.type.startsWith("commerce.") || command.type.startsWith("medical.")
        || command.type.startsWith("campaign.time.") || command.type.startsWith("worldTime.") || command.type.startsWith("needs.") || command.type.startsWith("travel.") || command.type.startsWith("terrain.") || command.type.startsWith("storm.") || command.type.startsWith("season.")
        || command.type.startsWith("rules.") || command.type.startsWith("resolution.") || command.type === "check.rollV2" || command.type === "check.correct" || command.type === "check.resetOriginal"
        || command.type === "effect.painConsequence.reconcile") && !game.user.isGM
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
    rules: Object.freeze({
      registry: () => publicRuleRegistry(),
      async preview(intent: import("@witch-iron/contracts").CheckIntentV1) {
        if (!game.user.isGM) return previewRulesThroughSocket(intent);
        const document = await fromUuid(intent.actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${intent.actorUuid}`);
        if (!game.user.isGM && !document.isOwner) throw new Error("RULE_PREVIEW_PERMISSION_DENIED");
        return buildCheckIntentPreview(document, intent, {
          user: game.user, now: () => Date.now(), createId: () => foundry.utils.randomID(32),
          grantLedger: game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING),
        });
      },
    }),
    resolutions: Object.freeze({
      async get(resolutionId: string) {
        const record = findResolutionInDomains(resolutionId);
        return record ? projectResolutionRecord(record, game.user, visibleActorUuids(), hiddenGrantIds()) : undefined;
      },
      async listForActor(actorUuid: string) {
        const actor = await fromUuid(actorUuid);
        if (!actor || actor.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        if (!game.user.isGM && !actor.isOwner) throw new Error("RESOLUTION_PERMISSION_DENIED");
        return freezeDeep(allResolutionRecords().flatMap((value) => {
          if (!value || !value.actorUuids.includes(actorUuid)) return [];
          const projected = projectResolutionRecord(value, game.user, visibleActorUuids(), hiddenGrantIds());
          return projected ? [projected] : [];
        }));
      },
      async listForWorkflow(workflowMessageUuid: string) {
        return freezeDeep(allResolutionRecords().flatMap((value) => {
          if (!value || value.workflowMessageUuid !== workflowMessageUuid) return [];
          const projected = projectResolutionRecord(value, game.user, visibleActorUuids(), hiddenGrantIds());
          return projected ? [projected] : [];
        }));
      },
      async inverseEligibility(resolutionId: string) {
        const record = findResolutionInDomains(resolutionId);
        if (!record || !projectResolutionRecord(record, game.user, visibleActorUuids(), hiddenGrantIds())) throw new Error("RESOLUTION_NOT_FOUND");
        const index = normalizeResolutionIndex(game.settings.get("witch-iron", RESOLUTION_INDEX_SETTING));
        const supersedingResolutionIds = index.locators.filter((locator) =>
          locator.resolutionId !== record.resolutionId
          && locator.links.some((link) => link.relation === "superseded" && link.resolutionId === record.resolutionId))
          .map((locator) => locator.resolutionId);
        const dependentResolutionIds = index.locators.filter((locator) =>
          locator.resolutionId !== record.resolutionId
          && locator.links.some((link) => ["consumed", "committedCost", "declaredConsequence", "appliedConsequence"].includes(link.relation)
            && link.resolutionId === record.resolutionId))
          .map((locator) => locator.resolutionId);
        if (record.outputSnapshot?.kind !== "effectConsequence") {
          return resolutionInverseEligibility(record, { supersedingResolutionIds, dependentResolutionIds });
        }
        const actor = await fromUuid(record.outputSnapshot.actorUuid);
        if (!actor || actor.documentName !== "Actor") {
          return resolutionInverseEligibility(record, {
            currentEffectRevision: "missing", supersedingResolutionIds, dependentResolutionIds,
          });
        }
        const effects = readActorEffectState(actor);
        return resolutionInverseEligibility(record, {
          currentEffectRevision: String(effects.revision),
          activeContributionIds: effects.manualContributions
            .filter((contribution) => contribution.lifecycle === "active")
            .map((contribution) => contribution.id),
          supersedingResolutionIds,
          dependentResolutionIds,
        });
      },
      async index() {
        const index = normalizeResolutionIndex(game.settings.get("witch-iron", RESOLUTION_INDEX_SETTING));
        if (game.user.isGM) return index;
        const visible = visibleActorUuids();
        return freezeDeep({
          ...structuredClone(index),
          locators: index.locators.filter((entry) => entry.actorUuids.some((uuid) => visible.has(uuid)))
            .map((entry) => structuredClone(entry)),
        });
      },
    }),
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
      async exchangeForMessage(messageUuid: string) {
        const record = await workflowForMessage(lookupEnvironment, messageUuid);
        if (!record) return undefined;
        const actorOwnership = new Map<string, boolean>();
        const tokenVisibility = new Map<string, boolean>();
        await Promise.all((record.defenders ?? []).flatMap((branch) => [
          (async () => {
            const actor = await fromUuid(branch.participant.actorUuid);
            actorOwnership.set(branch.participant.actorUuid, Boolean(actor?.documentName === "Actor" && actor.testUserPermission?.(game.user, "OWNER")));
          })(),
          (async () => {
            const token = await fromUuid(branch.participant.tokenUuid) as any;
            tokenVisibility.set(branch.participant.tokenUuid, Boolean(game.user.isGM || (token && !token.hidden)));
          })(),
        ]));
        return publicExchangeView(record, {
          userId: game.user.id,
          isGM: game.user.isGM,
          ownsActor: (actorUuid) => actorOwnership.get(actorUuid) === true,
          canObserveToken: (tokenUuid) => tokenVisibility.get(tokenUuid) === true,
        });
      },
      legalActionsForWorkflow: (messageUuid: string) => legalActionsForWorkflow(lookupEnvironment, messageUuid),
      legalResponseWeaponIdsForWorkflow: (messageUuid: string) => legalResponseWeaponIdsForWorkflow(lookupEnvironment, messageUuid),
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
      async legalActionsForActor(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return legalAnatomyActionsForActor(document, game.user.id);
      },
    }),
    mobs: Object.freeze({
      async getProfile(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return buildMobProjection(document, { id: game.user.id, isGM: game.user.isGM });
      },
      async getLegalActions(actorUuid: string) {
        return (await this.getProfile(actorUuid)).legalActions;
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
      getState() { return projectCampaign(normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)), game.user); },
      getClock() { return campaignClock(normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING))); },
      getLegalActions() {
        const user = game.user;
        const active = [...game.users].filter((entry) => entry.active && entry.isGM).sort((a, b) => a.id.localeCompare(b.id))[0];
        const enabled = user?.isGM === true && user.id === active?.id;
        return freezeDeep([
          { type: "campaign.configure", enabled, ...(enabled ? {} : { reason: "Deterministic active GM required." }) },
          { type: "campaign.correctClock", enabled, ...(enabled ? {} : { reason: "Deterministic active GM required." }) },
        ]);
      },
    }),
    worldTime: Object.freeze({
      getState() {
        const state = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING));
        if (!state.worldTime) throw new Error("WORLD_TIME_NOT_CONFIGURED");
        return projectWorldTime(state.worldTime, game.user);
      },
      getClock() { return this.getState().instant; },
      previewAdvance(amount: number, unit: import("@witch-iron/contracts").WorldTimeUnit) {
        const state = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING));
        if (!state.worldTime) throw new Error("WORLD_TIME_NOT_CONFIGURED");
        const precision = state.worldTime.instant.precision;
        const allowedByPrecision = precision === "minute" || (precision === "day" && !["round", "minute", "hour"].includes(unit)) || (precision === "season" && ["season", "year"].includes(unit));
        if (!allowedByPrecision) throw new Error("WORLD_TIME_PRECISION_CONFIGURATION_REQUIRED");
        const requestedSeconds = durationSeconds(amount, unit);
        const from = state.worldTime.instant;
        const to = worldTimeAt(from.totalSeconds + requestedSeconds, from.precision);
        const checkpointIds = [...enumerateTimeCheckpoints(from.totalSeconds, to.totalSeconds, state.campaignId).map((entry) => ({ id: entry.id, at: entry.at })),
          ...(state.activeStorms ?? []).filter((storm) => storm.status === "active" && storm.endsAt.totalSeconds > from.totalSeconds && storm.endsAt.totalSeconds <= to.totalSeconds).map((storm) => ({ id: `storm:${storm.stormId}:${storm.endsAt.totalSeconds}`, at: storm.endsAt.totalSeconds }))]
          .sort((left, right) => left.at - right.at || left.id.localeCompare(right.id)).map((entry) => entry.id);
        return freezeDeep({ from: structuredClone(from), to, requestedSeconds, checkpointIds });
      },
      legalActions: () => freezeDeep(game.user.isGM && deterministicActiveGm()?.id === game.user.id ? ["campaign.time.prepareAdvance", "campaign.time.continue", "campaign.time.cancel", "campaign.time.correct", "campaign.time.configurePrecision", "campaign.time.recover"] : []),
    }),
    worldRules: Object.freeze({ registry: () => publicWorldRuleRegistry() }),
    needs: Object.freeze({
      registry: () => freezeDeep(structuredClone(NEED_STAGE_REGISTRY)),
      async get(actorUuid: string): Promise<Readonly<ActorSurvivalStateV1>> {
        const actor = await fromUuid(actorUuid);
        if (!actor || actor.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = game.user;
        if (!user.isGM && (actor.testUserPermission as any)?.(user, "OWNER") !== true && !actor.isOwner) throw new Error("SURVIVAL_STATE_NOT_VISIBLE");
        const anchoredAt = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).worldTime?.instant.totalSeconds ?? 0;
        return projectSurvival(normalizeSurvivalState(actor.system.survival, actor.uuid, String(actor.type ?? ""), anchoredAt), game.user);
      },
      async preview(actorUuid: string) { return this.get(actorUuid); },
      async legalActions(actorUuid: string) { const actor = await fromUuid(actorUuid); if (!actor || actor.documentName !== "Actor") return freezeDeep([]); const own = game.user.isGM || (actor.testUserPermission as any)?.(game.user, "OWNER") === true || actor.isOwner; return freezeDeep(own ? ["needs.advance", "needs.fulfill", "needs.choice.resolve", ...(game.user.isGM ? ["needs.reset", "needs.configure"] : [])] : []); },
    }),
    travel: Object.freeze({
      modes: () => freezeDeep(structuredClone(TRAVEL_MODE_REGISTRY)), bands: () => freezeDeep(structuredClone(TRAVEL_BAND_REGISTRY)),
      async get(workflowId: string) {
        const value = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).travelWorkflows?.find((entry) => entry.workflowId === workflowId);
        return value ? projectTravel(value, game.user) : undefined;
      },
      async preview(workflowId: string) { return this.get(workflowId); },
      async legalActions(workflowId: string) { const view = await this.get(workflowId); if (!view) return freezeDeep([]); const gm = game.user.isGM && deterministicActiveGm()?.id === game.user.id; const owner = view.participants.some((entry) => entry.representedOwnerUserId === game.user.id); return freezeDeep([...(gm ? ["travel.updatePlan", "travel.commitSupplies", "travel.begin", "travel.encounter.resolve", "travel.arrive", "travel.cancel", "travel.recover"] : []), ...(owner || gm ? ["travel.navigation.submit", "travel.compromise.choose", "travel.shortage.submit", "travel.encounter.roll"] : [])]); },
    }),
    terrain: Object.freeze({
      registry: () => freezeDeep(structuredClone(TERRAIN_REGISTRY)),
      async get(workflowId: string) {
        const value = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).terrainWorkflows?.find((entry) => entry.workflowId === workflowId);
        return value ? projectTerrain(value, game.user) : undefined;
      },
      async preview(workflowId: string) { return this.get(workflowId); },
      async legalActions(workflowId: string) { const view = await this.get(workflowId); if (!view) return freezeDeep([]); const gm = game.user.isGM && deterministicActiveGm()?.id === game.user.id; const owner = view.checkEntries.some((entry) => entry.representedOwnerUserId === game.user.id); return freezeDeep([...(gm ? ["terrain.challenge.updateMethods", "terrain.encounter.roll", "terrain.encounter.markResolved", "terrain.challenge.cancel", "terrain.challenge.recover"] : []), ...(owner || gm ? ["terrain.challenge.submitCheck", "terrain.challenge.chooseOutcome"] : [])]); },
    }),
    storms: Object.freeze({
      registry: () => freezeDeep(structuredClone(STORM_REGISTRY)),
      listActive: () => freezeDeep((normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).activeStorms ?? []).filter((value) => value.status === "active").map((value) => projectStorm(value, game.user))),
      preview: (stormId: string) => { const value = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).activeStorms?.find((entry) => entry.stormId === stormId); return value ? projectStorm(value, game.user) : undefined; },
      legalActions: (stormId: string) => { const storm = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).activeStorms?.find((entry) => entry.stormId === stormId); if (!storm) return freezeDeep([]); const gm = game.user.isGM && deterministicActiveGm()?.id === game.user.id; const owner = storm.actionEntries.some((entry) => entry.representedOwnerUserId === game.user.id); return freezeDeep([...(gm ? ["storm.action.start", "storm.harvest.prepare", "storm.harvest.commit", "storm.expire", "storm.correct", "storm.recover"] : []), ...(owner || gm ? ["storm.action.submit", "storm.action.resolveChoice"] : [])]); },
    }),
    seasons: Object.freeze({
      actions: () => freezeDeep(structuredClone(SEASONAL_ACTION_REGISTRY)), events: () => freezeDeep(structuredClone(SEASONAL_EVENT_REGISTRY)),
      getLedger: () => { const value = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).seasonLedger; return value ? projectSeason(value, game.user) : undefined; },
      preview: () => { const value = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).seasonLedger; return value ? projectSeason(value, game.user) : undefined; },
      legalActions: () => { const ledger = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).seasonLedger; const gm = game.user.isGM && deterministicActiveGm()?.id === game.user.id; const owner = ledger?.actorBudgets.some((entry) => entry.representedOwnerUserId === game.user.id); return freezeDeep([...(owner || gm ? ["season.action.declare", "season.action.linkProvider", "season.action.cancel", "season.turn.complete"] : []), ...(gm ? ["season.batch.advance", "season.action.attestManual", "season.transition.prepare", "season.transition.continue", "season.event.roll", "season.event.choose", "season.event.resolveStormMode", "season.transition.recover"] : [])]); },
    }),
    crafting: Object.freeze({
      getRegistry: () => freezeDeep(structuredClone(ALCHEMY_CONTENT_REGISTRY)),
      async getLegalActions(subject: Readonly<{ actorUuid?: string; recipeId?: string; workflowId?: string; useWorkflowId?: string }>) {
        const state = normalizeCraftingWorldState(game.settings.get("witch-iron", CRAFTING_WORLD_SETTING)); const actions: string[] = [];
        if (subject.actorUuid) {
          const actor = await fromUuid(subject.actorUuid); const owner = actor?.documentName === "Actor" && (game.user.isGM || actor.isOwner || actor.testUserPermission?.(game.user, "OWNER") === true);
          if (owner) actions.push("crafting.alchemy.recipe.create", "alchemy.use.start");
        }
        const recipe = state.recipes.find((entry) => entry.recipeId === subject.recipeId); if (recipe && await canViewAlchemyActor(recipe.ownerActorUuid)) actions.push(...recipe.status === "draft" ? ["crafting.alchemy.recipe.amend", "crafting.alchemy.recipe.submit", "crafting.alchemy.workflow.start"] : recipe.status === "rejected" ? ["crafting.alchemy.recipe.amend", "crafting.alchemy.recipe.submit"] : recipe.status === "approved" ? ["crafting.alchemy.workflow.start", "crafting.alchemy.recipe.archive"] : []);
        const workflow = state.workflows.find((entry) => entry.workflowId === subject.workflowId); if (workflow && await canViewAlchemyActor(workflow.crafterActorUuid)) actions.push(...alchemyWorkflowActions(workflow.status));
        const use = state.useWorkflows.find((entry) => entry.workflowId === subject.useWorkflowId); if (use && await canViewAlchemyUse(use)) actions.push(...alchemyUseActions(use.status));
        if (game.user.isGM) actions.push("crafting.alchemy.recipe.approve", "crafting.alchemy.recipe.reject", "crafting.alchemy.workflow.recover", "alchemy.use.recover", "alchemy.effect.expire", "alchemy.gm.correct");
        return freezeDeep([...new Set(actions)]);
      },
      async getRecipes(actorUuid?: string) {
        const state = normalizeCraftingWorldState(game.settings.get("witch-iron", CRAFTING_WORLD_SETTING)); const values = state.recipes.filter((entry) => (!actorUuid || entry.ownerActorUuid === actorUuid || entry.status === "approved") && (entry.status === "approved" || game.user.isGM || game.user.id === entry.createdByUserId));
        const visible = [] as import("@witch-iron/contracts").AlchemyRecipeV1[];
        for (const recipe of values) if (recipe.status === "approved" || await canViewAlchemyActor(recipe.ownerActorUuid)) visible.push(redactAlchemyRecipe(recipe, game.user.isGM));
        return freezeDeep(visible);
      },
      async getWorkflow(workflowId: string) {
        const state = normalizeCraftingWorldState(game.settings.get("witch-iron", CRAFTING_WORLD_SETTING));
        const workflow = state.workflows.find((entry) => entry.workflowId === workflowId); if (workflow) return await canViewAlchemyActor(workflow.crafterActorUuid) ? await projectEffectiveAlchemyWorkflow(workflow, game.user.isGM) : undefined;
        const use = state.useWorkflows.find((entry) => entry.workflowId === workflowId); return use && await canViewAlchemyUse(use) ? await projectAlchemyUseWorkflow(use, game.user.isGM) : undefined;
      },
      async getActorAlchemy(actorUuid: string) {
        const actor = await resolveAlchemyActor(actorUuid); if (!actor) throw new Error("ALCHEMY_ACTOR_NOT_FOUND"); if (!await canViewAlchemyActor(actorUuid)) throw new Error("ALCHEMY_ACCESS_DENIED");
        const state = normalizeCraftingWorldState(game.settings.get("witch-iron", CRAFTING_WORLD_SETTING));
        const readyToUse = [...actor.items].filter((item) => item.type === "concoction" && Number(item.system.quantity ?? 0) > 0).map((item) => ({ itemId: item.id, name: item.name, quantity: Number(item.system.quantity ?? 0), toxicity: Number(item.system.toxicity ?? 0), ...((item.system.alchemy as any)?.batch?.batchId ? { batchId: String((item.system.alchemy as any).batch.batchId) } : {}), legalActions: (item.system.alchemy as any)?.configurationStatus === "configured" ? ["alchemy.use.start"] : [] }));
        const activeWork = await Promise.all(state.workflows.filter((entry) => entry.crafterActorUuid === actorUuid && !["completed", "cancelled", "compensated"].includes(entry.status)).map((entry) => projectEffectiveAlchemyWorkflow(entry, game.user.isGM)));
        const activeUses = await Promise.all(state.useWorkflows.filter((entry) => entry.sourceActorUuid === actorUuid && !["resolved", "cancelled", "compensated"].includes(entry.status)).map((entry) => projectAlchemyUseWorkflow(entry, game.user.isGM)));
        const activeEffects = (Array.isArray((actor.system as any).alchemyEffects) ? (actor.system as any).alchemyEffects : []).filter((entry: any) => entry?.active === true).map((entry: any) => ({ receiptId: String(entry.receiptId ?? ""), label: String(entry.node?.publicText ?? "Alchemy effect"), status: "active" as const, createdAt: Number(entry.createdAt ?? 0), legalActions: game.user.isGM ? ["alchemy.effect.expire"] : [] }));
        const recipes = (await this.getRecipes(actorUuid)) as readonly import("@witch-iron/contracts").AlchemyRecipeV1[];
        const history = state.events.filter((entry) => entry.payload.actorUuid === actorUuid || entry.payload.crafterActorUuid === actorUuid || state.workflows.some((workflow) => workflow.crafterActorUuid === actorUuid && workflow.workflowId === entry.payload.workflowId)).map((entry) => ({ id: entry.eventId, label: alchemyEventLabel(entry.type), status: String(entry.payload.status ?? "recorded"), timestamp: entry.timestamp }));
        return freezeDeep({ actorUuid, worldRevision: state.revision, readyToUse, activeWork: structuredClone(activeWork), activeUses: structuredClone(activeUses), activeEffects: structuredClone(activeEffects), recipes: structuredClone(recipes), history, legalActions: ["crafting.alchemy.recipe.create", ...(readyToUse.some((entry) => entry.legalActions.includes("alchemy.use.start")) ? ["alchemy.use.start"] : [])] });
      },
      async previewRecipe(input: Readonly<Record<string, unknown>>) {
        const actorUuid = String(input.actorUuid ?? ""); const actor = await resolveAlchemyActor(actorUuid); if (!actor) throw new Error("ALCHEMY_ACTOR_NOT_FOUND"); if (!await canViewAlchemyActor(actorUuid)) throw new Error("ALCHEMY_ACCESS_DENIED");
        const tier = (actor.system as any).tier;
        return freezeDeep(alchemyRecipePreview({ actorTier: Math.max(1, Number(typeof tier === "object" ? tier?.value ?? 1 : tier ?? 1)), effectRank: Number(input.effectRank) as any, rankedEffectId: String(input.rankedEffectId ?? ""), deliveryId: String(input.deliveryId ?? "") as any, generalEffects: structuredClone(input.generalEffects ?? {}) as any }));
      },
      async previewUse(input: Readonly<Record<string, unknown>>) {
        const actorUuid = String(input.actorUuid ?? ""); const actor = await resolveAlchemyActor(actorUuid); if (!actor) throw new Error("ALCHEMY_ACTOR_NOT_FOUND"); if (!await canViewAlchemyActor(actorUuid)) throw new Error("ALCHEMY_ACCESS_DENIED");
        const item = actor.items.get(String(input.itemId ?? "")); const alchemy = item?.system.alchemy as any; const deliveryId = String(input.deliveryId ?? alchemy?.defaultDeliveryId ?? "") as import("@witch-iron/contracts").AlchemyDeliveryIdV1; const reasons: string[] = [];
        if (!item || item.type !== "concoction") reasons.push("Choose a Concoction."); if (alchemy?.configurationStatus !== "configured") reasons.push("This Concoction needs configuration."); if (!alchemy?.deliveryIds?.includes(deliveryId)) reasons.push("Choose a legal delivery method.");
        const targets = await Promise.all((Array.isArray(input.targetTokenUuids) ? input.targetTokenUuids : []).map(async (uuid) => { const token = await fromUuid(String(uuid)) as any; const hidden = Boolean(token?.hidden) && !game.user.isGM; return { tokenUuid: hidden ? undefined : token?.uuid, actorUuid: hidden ? undefined : token?.actor?.uuid, label: hidden ? "Hidden target" : token?.name ?? "Target", redacted: hidden }; }));
        const toxicity = Number(alchemy?.batch?.finalToxicity ?? item?.system.toxicity ?? 0); return freezeDeep({ valid: reasons.length === 0, reasons, toxicity, requiresToxicityQuarrel: ["ingestSelf", "ingestTarget", "feedCreature"].includes(deliveryId) && toxicity > 0, deliveryId, targets, legalActions: reasons.length ? [] : ["alchemy.use.start"] });
      },
      async execute(command: import("@witch-iron/contracts").CraftingCommandEnvelopeV1) {
        if (command.userId !== game.user.id) throw new Error("ALCHEMY_USER_MISMATCH");
        if (game.user.isGM) return freezeDeep(structuredClone(await executeAlchemyLocal(command)));
        const result = await executeCombatThroughSocket(command); if (!result.ok || !result.data) throw new Error(result.error ?? "ALCHEMY_COMMAND_FAILED"); return freezeDeep(structuredClone(result.data as import("@witch-iron/contracts").CraftingCommandReceiptV1));
      },
    }),
    lines: Object.freeze({
      async listVisible() {
        const user = game.user;
        const campaign = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING));
        const publicSummaries = game.settings.get("witch-iron", "linePublicSummaries") === true;
        const lines = [...(game.actors ?? [])].filter((actor) => actor.type === "line" && (publicSummaries || user.isGM || actor.testUserPermission?.(user, "OWNER") === true || normalizeLineState(actor.system.state, actor.uuid).ownerUserIds.includes(user.id)));
        return freezeDeep(lines.map((actor) => buildLineDashboard(actor, campaign, user)));
      },
      async get(lineUuid: string) {
        const { actor, state, user } = await lineAccess(lineUuid);
        return buildLineDashboard(actor, normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)), user).state;
      },
      async getDashboard(lineUuid: string) {
        const { actor, user } = await lineAccess(lineUuid);
        return buildLineDashboard(actor, normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)), user);
      },
      async getHistory(lineUuid: string) { const { state, user } = await lineAccess(lineUuid); return publicLineEvents(state, user.isGM); },
      async getLegalActions(lineUuid: string) { const { actor, state, user } = await lineAccess(lineUuid); return lineLegalActions(actor, state, user); },
      async previewReplacement(lineUuid: string) { const { state } = await lineAccess(lineUuid); return freezeDeep(replacementPreview(state.heirs)); },
      async previewBackfill(lineUuid: string, lineageIds: readonly [import("@witch-iron/contracts").LineageId, import("@witch-iron/contracts").LineageId]) { const { state } = await lineAccess(lineUuid); return previewBackfill(state, lineageIds); },
      async previewLegacySpends(lineUuid: string) { const { state } = await lineAccess(lineUuid); return legacySpendPreviews(state); },
      async getElderEntitlement(lineUuid: string) { const { state } = await lineAccess(lineUuid); return elderEntitlement(state, normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING))); },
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
      async get(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = game.user;
        if (!user.isGM && !document.isOwner && document.testUserPermission?.(user, "OWNER") !== true) throw new Error("Actor inventory access denied.");
        return buildActorInventoryProjection(document, { id: user.id, isGM: user.isGM });
      },
      async getWallet(actorUuid: string) { return (await this.get(actorUuid)).wallet; },
      async getLegalActions(actorUuid: string) { return (await this.get(actorUuid)).legalActions; },
    }),
    commerce: Object.freeze({
      catalog: () => freezeDeep(structuredClone(CANONICAL_TRAPPINGS_CATALOG)),
      async previewShop(cart: import("@witch-iron/contracts").ShopCart) {
        const document = await fromUuid(cart.actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${cart.actorUuid}`);
        const user = game.user;
        if (!user.isGM && document.testUserPermission?.(user, "OWNER") !== true) throw new Error("Actor Shop access denied.");
        return previewTrappingsShop({
          cart,
          inventory: buildActorInventoryProjection(document, { id: user.id, isGM: user.isGM }),
          catalog: CANONICAL_TRAPPINGS_CATALOG,
          gmPriceAuthorized: user.isGM,
        });
      },
      async getSellableInventory(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = game.user;
        if (!user.isGM && document.testUserPermission?.(user, "OWNER") !== true) throw new Error("Actor Shop access denied.");
        return buildSellableInventory(document);
      },
      async getTransaction(transactionId: string) {
        const user = game.user;
        const owned = ownedCommerceActorUuids(user, game.actors ?? [], canvas?.tokens?.placeables ?? []);
        const transaction = normalizeCommerceState(game.settings.get("witch-iron", COMMERCE_SETTING)).transactions.find((value) => value.transactionId === transactionId);
        return transaction && commerceTransactionVisible(transaction, owned, user) ? freezeDeep(structuredClone(transaction)) : undefined;
      },
      async listTransactions(actorUuid?: string) {
        const user = game.user;
        const owned = ownedCommerceActorUuids(user, game.actors ?? [], canvas?.tokens?.placeables ?? []);
        return freezeDeep(normalizeCommerceState(game.settings.get("witch-iron", COMMERCE_SETTING)).transactions
          .filter((value) => (!actorUuid || value.participants.includes(actorUuid)) && commerceTransactionVisible(value, owned, user))
          .map((value) => structuredClone(value)));
      },
      async getHiredServices(actorUuid: string) {
        const actor = await fromUuid(actorUuid);
        const user = game.user;
        if (!actor || actor.documentName !== "Actor" || (!user.isGM && actor.testUserPermission?.(user, "OWNER") !== true)) throw new Error("Actor service access denied.");
        return freezeDeep(normalizeCommerceState(game.settings.get("witch-iron", COMMERCE_SETTING)).hiredServices
          .filter((value) => value.hiringActorUuid === actorUuid || value.benefitingActorUuid === actorUuid)
          .map((value) => structuredClone(value)));
      },
      async getLegalTradeActions(transactionId: string) {
        const user = game.user;
        const transaction = normalizeCommerceState(game.settings.get("witch-iron", COMMERCE_SETTING)).transactions.find((value) => value.transactionId === transactionId);
        if (!transaction) return [];
        const owned = ownedCommerceActorUuids(user, game.actors ?? [], canvas?.tokens?.placeables ?? []);
        return transactionLegalActions(transaction, owned, user.isGM);
      },
      async getActorInventory(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = game.user;
        if (!user.isGM && document.testUserPermission?.(user, "OWNER") !== true) throw new Error("Actor inventory access denied.");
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
      async getActorProfile(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = game.user;
        if (!user.isGM && (document as any).visible === false
          && (document.testUserPermission as any)?.(user, "OBSERVER") !== true) throw new Error("ACTOR_MEDICAL_STATE_NOT_VISIBLE");
        return buildMedicalActorProfile(document, normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)), user);
      },
      async getCase(caseId: string) {
        const user = game.user;
        const visible = [...(game.actors ?? [])].filter((actor) => user.isGM || (actor as any).visible !== false
          || (actor.testUserPermission as any)?.(user, "OBSERVER") === true).map((actor) => actor.uuid);
        const value = visibleTreatmentCases(normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)), visible, user).find((entry) => entry.caseId === caseId);
        return value ? freezeDeep(structuredClone(value)) : undefined;
      },
      async listCases(actorUuid?: string) {
        const user = game.user;
        const visible = [...(game.actors ?? [])].filter((actor) => user.isGM || (actor as any).visible !== false
          || (actor.testUserPermission as any)?.(user, "OBSERVER") === true).map((actor) => actor.uuid);
        return freezeDeep(visibleTreatmentCases(normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)), visible, user)
          .filter((entry) => !actorUuid || entry.patientActorUuid === actorUuid || entry.practitionerActorUuid === actorUuid)
          .map((entry) => structuredClone(entry)));
      },
      async getLegalActions(actorUuid: string) {
        return (await this.getActorProfile(actorUuid)).legalActions;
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
      async previewConditionCare(actorUuid: string, conditionId: import("@witch-iron/contracts").RatedConditionId, sourceContributionId?: string) {
        const profile = await this.getActorProfile(actorUuid);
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
      async getRecoveryState(actorUuid: string) {
        const profile = await this.getActorProfile(actorUuid);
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
      async publicEvents(actorUuid?: string) {
        const user = game.user;
        const owned = [...(game.actors ?? [])].filter((actor) => user.isGM || (actor as any).visible !== false
          || (actor.testUserPermission as any)?.(user, "OBSERVER") === true).map((actor) => actor.uuid);
        return freezeDeep(normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)).events
          .filter((entry) => user.isGM || entry.actorUuids.some((uuid) => owned.includes(uuid)))
          .filter((entry) => !actorUuid || entry.actorUuids.includes(actorUuid))
          .map((entry) => ({ id: entry.eventId, type: entry.type, timestamp: entry.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: entry.revisionAfter, actingUserId: entry.actingUserId, payload: structuredClone(entry.payload) })));
      },
    }),
    casting: Object.freeze({
      async getProfile(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        if (!game.user.isGM && !document.isOwner) throw new Error("CASTING_PERMISSION_DENIED");
        return buildCastingProfile(document);
      },
      async getPower(itemUuid: string) {
        const document = await fromUuid(itemUuid);
        if (!document || document.documentName !== "Item" || (document.type !== "spell" && document.type !== "miracle")) return undefined;
        if (!game.user.isGM && !document.isOwner && document.parent && !document.parent.isOwner) throw new Error("CASTING_PERMISSION_DENIED");
        return freezeDeep(structuredClone(document.system as import("@witch-iron/contracts").PowerItemDataV1));
      },
      async getWorkflow(messageUuid: string) {
        const document = await fromUuid(messageUuid);
        if (!document || document.documentName !== "ChatMessage") return undefined;
        const workflow = (document as any).flags?.witchIron?.castingWorkflow;
        if (!workflow) return undefined;
        if (game.user.isGM || workflow.representedUserId === game.user.id) return freezeDeep(structuredClone(workflow));
        const visibleBranches = [];
        for (const branch of workflow.branches ?? []) {
          const actor = await fromUuid(branch.actorUuid);
          if (branch.representedOwnerUserId === game.user.id || actor?.documentName === "Actor" && actor.isOwner) visibleBranches.push(structuredClone(branch));
        }
        if (!visibleBranches.length) return undefined;
        const projection = structuredClone({ ...workflow, branches: visibleBranches });
        projection.events = []; projection.receipts = []; projection.recovery = undefined;
        return freezeDeep(projection);
      },
      async getLegalActions(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        if (!game.user.isGM && !document.isOwner) throw new Error("CASTING_PERMISSION_DENIED");
        return legalCastingActions(buildCastingProfile(document));
      },
      async preview(command: import("@witch-iron/contracts").CastingCommandEnvelopeV1) {
        const actorUuid = String(command.actorUuid ?? "");
        const profile = actorUuid ? await this.getProfile(actorUuid) : undefined;
        return freezeDeep({ kind: command.kind, expectedWorkflowRevision: command.expectedWorkflowRevision, expectedActorRevision: command.expectedActorRevision, actorUuid, profile });
      },
      async execute(command: import("@witch-iron/contracts").CastingCommandEnvelopeV1): Promise<import("@witch-iron/contracts").CommandResult> {
        return game.user.isGM ? executeCastingLocal(command) : executeCastingThroughSocket(command);
      },
      async getWorldState() {
        const state = normalizeCastingWorldState(game.settings.get("witch-iron", CASTING_WORLD_SETTING));
        const visible = state.precedents.filter((entry) => game.user.isGM || entry.status === "approved" || entry.authorUserId === game.user.id);
        const projection = structuredClone({ ...state, precedents: visible, precedentIds: visible.map((entry) => entry.precedentId) });
        if (!game.user.isGM) {
          projection.events = [];
          projection.receipts = [];
          projection.migrationReceipts = [];
          for (const entry of projection.precedents) delete (entry as any).approvedByUserId;
        }
        return freezeDeep(projection);
      },
      async listPrecedents() {
        const state = normalizeCastingWorldState(game.settings.get("witch-iron", CASTING_WORLD_SETTING));
        const visible = state.precedents.filter((entry) => game.user.isGM || entry.status === "approved" || entry.authorUserId === game.user.id);
        return freezeDeep(visible.map((entry) => {
          const copy = structuredClone(entry);
          if (!game.user.isGM) delete (copy as any).approvedByUserId;
          return copy;
        }));
      },
      async listReferenceContent() {
        return freezeDeep({ powers: structuredClone(POWER_CONTENT_REGISTRY), reference: structuredClone(POWER_REFERENCE_CONTENT), providers: structuredClone(CASTING_PROVIDER_REGISTRY) });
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

async function lineAccess(lineUuid: string): Promise<{ actor: FoundryActorDocument; state: import("@witch-iron/contracts").LineStateV1; user: FoundryUser }> {
  const document = await fromUuid(lineUuid);
  if (!document || document.documentName !== "Actor" || document.type !== "line") throw new Error("LINE_NOT_FOUND");
  const user = game.user;
  const state = normalizeLineState(document.system.state, document.uuid);
  if (!user.isGM && document.testUserPermission?.(user, "OWNER") !== true && !state.ownerUserIds.includes(user.id) && game.settings.get("witch-iron", "linePublicSummaries") !== true) throw new Error("LINE_ACCESS_DENIED");
  return { actor: document, state, user };
}
function resolutionFromMessage(message: FoundryChatMessageDocument): import("@witch-iron/contracts").ResolutionRecordV1 | undefined {
  const value = (message as any).flags?.["witch-iron"]?.resolution
    ?? (message as any).flags?.witchIron?.resolution;
  if (!value) return undefined;
  try { return validateResolutionRecord(value); } catch { return undefined; }
}
function allResolutionRecords(): import("@witch-iron/contracts").ResolutionRecordV1[] {
  const records = [...game.messages ?? []].flatMap((message) => {
    const value = resolutionFromMessage(message);
    const workflowRecords = (message as any).flags?.witchIron?.combatWorkflow?.resolutionRecords;
    const embedded = Array.isArray(workflowRecords) ? workflowRecords.flatMap((entry: unknown) => {
      try { return [validateResolutionRecord(entry)]; } catch { return []; }
    }) : [];
    return [...(value ? [value] : []), ...embedded];
  });
  const campaign = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING));
  for (const value of [
    ...(campaign.worldTime?.resolutionRecords ?? []),
    ...(campaign.travelWorkflows ?? []).flatMap((entry) => entry.resolutionRecords ?? []),
    ...(campaign.terrainWorkflows ?? []).flatMap((entry) => entry.resolutionRecords ?? []),
    ...(campaign.activeStorms ?? []).flatMap((entry) => entry.resolutionRecords ?? []),
    ...(campaign.seasonLedger?.resolutionRecords ?? []),
    ...(campaign.seasonHistory ?? []).flatMap((entry) => entry.resolutionRecords ?? []),
  ]) { try { records.push(validateResolutionRecord(value)); } catch { /* Invalid World history remains hidden and fails closed. */ } }
  for (const actor of game.actors ?? []) {
    const effectRecords = (actor as any).system?.effects?.resolutionRecords;
    if (!Array.isArray(effectRecords)) continue;
    for (const entry of effectRecords) {
      try { records.push(validateResolutionRecord(entry)); } catch { /* Invalid domain history stays hidden and fails closed. */ }
    }
    const survivalRecords = (actor as any).system?.survival?.resolutionRecords;
    if (Array.isArray(survivalRecords)) for (const entry of survivalRecords) {
      try { records.push(validateResolutionRecord(entry)); } catch { /* Invalid survival history remains hidden and fails closed. */ }
    }
  }
  const medical = normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING));
  for (const treatment of medical.treatmentCases) {
    for (const value of treatment.resolutionRecords ?? []) {
      try { records.push(validateResolutionRecord(value)); } catch { /* Invalid domain history stays hidden and fails closed. */ }
    }
  }
  return [...new Map(records.map((record) => [record.resolutionId, record])).values()];
}
function findResolutionInDomains(resolutionId: string): import("@witch-iron/contracts").ResolutionRecordV1 | undefined {
  return allResolutionRecords().find((value) => value.resolutionId === resolutionId);
}
function visibleActorUuids(): ReadonlySet<string> {
  return new Set([...game.actors ?? []].filter((actor) =>
    game.user.isGM || actor.isOwner || actor.testUserPermission?.(game.user, "OWNER") === true).map((actor) => actor.uuid));
}
function hiddenGrantIds(): ReadonlySet<string> {
  return new Set(normalizeSituationalGrantLedger(game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING)).grants
    .filter((grant) => grant.visibility === "gmOnly")
    .map((grant) => grant.grantId));
}
async function canViewAlchemyActor(actorUuid: string): Promise<boolean> {
  const actor = await resolveAlchemyActor(actorUuid);
  return Boolean(actor && (game.user.isGM || actor.isOwner || actor.testUserPermission?.(game.user, "OWNER") === true));
}
async function canViewAlchemyUse(use: import("@witch-iron/contracts").AlchemyUseWorkflowV1): Promise<boolean> {
  if (await canViewAlchemyActor(use.sourceActorUuid)) return true;
  for (const branch of use.targetBranches) if (branch.actorUuid && await canViewAlchemyActor(branch.actorUuid)) return true;
  return false;
}
export function projectAlchemyWorkflow(workflow: import("@witch-iron/contracts").CraftingWorkflowV1, gm: boolean): Readonly<import("@witch-iron/contracts").CraftingWorkflowV1> {
  const value = structuredClone(workflow);
  if (!gm) {
    delete (value as any).startedByUserId;
    delete (value as any).recoveryReason;
    if (value.ingredientCommit) delete (value.ingredientCommit as any).inventoryReceiptIds;
    value.workAttestations = value.workAttestations.map((entry) => {
      const projected = structuredClone(entry) as any; delete projected.userId; delete projected.sourceId; return projected;
    });
  }
  return freezeDeep(value);
}
async function projectEffectiveAlchemyWorkflow(workflow: import("@witch-iron/contracts").CraftingWorkflowV1, gm: boolean): Promise<Readonly<import("@witch-iron/contracts").CraftingWorkflowV1>> {
  const value = structuredClone(projectAlchemyWorkflow(workflow, gm));
  const resolutionEnvironment = {
    resolveResolution: async (resolutionId: string) => findResolutionInDomains(resolutionId),
    findSupersedingResolutionIds: async (resolutionId: string) => normalizeResolutionIndex(game.settings.get("witch-iron", RESOLUTION_INDEX_SETTING)).locators
      .filter((locator) => locator.links.some((link) => link.relation === "superseded" && link.resolutionId === resolutionId))
      .sort((left, right) => right.updatedAt - left.updatedAt || left.resolutionId.localeCompare(right.resolutionId))
      .map((locator) => locator.resolutionId),
  };
  const researchResolution = value.researchResolution ? await resolveCraftingCheckLocator(value.researchResolution.resolutionId, value.crafterActorUuid, "research", resolutionEnvironment) : undefined;
  const tradeResolution = value.tradeResolution ? await resolveCraftingCheckLocator(value.tradeResolution.resolutionId, value.crafterActorUuid, "trade", resolutionEnvironment) : undefined;
  return freezeDeep({ ...value, ...(researchResolution ? { researchResolution } : {}), ...(tradeResolution ? { tradeResolution } : {}) });
}
export async function projectAlchemyUseWorkflow(use: import("@witch-iron/contracts").AlchemyUseWorkflowV1, gm: boolean): Promise<Readonly<import("@witch-iron/contracts").AlchemyUseWorkflowV1>> {
  const value = structuredClone(use) as any;
  if (gm) return freezeDeep(value);
  const sourceVisible = await canViewAlchemyActor(use.sourceActorUuid);
  delete value.startedByUserId; delete value.recoveryReason; delete value.effectReceiptIds;
  value.randomReceipts = value.randomReceipts.map((entry: any) => { const projected = structuredClone(entry); delete projected.receiptId; return projected; });
  if (!sourceVisible) {
    value.sourceActorUuid = "redacted"; value.sourceItemId = "redacted"; value.sourceItemUuid = "redacted"; delete value.sourceTokenUuid; delete value.targetItemUuid;
    value.batch = { ...value.batch, batchId: "redacted", workflowId: "redacted", craftingReceiptId: "redacted", crafterActorUuid: "redacted" };
  }
  for (const branch of value.targetBranches) {
    const actorVisible = branch.actorUuid ? await canViewAlchemyActor(branch.actorUuid) : false;
    const token = branch.tokenUuid ? await fromUuid(branch.tokenUuid) as any : undefined;
    const tokenVisible = actorVisible || Boolean(token && !token.hidden);
    delete branch.effectReceiptIds;
    if (!tokenVisible) { delete branch.tokenUuid; delete branch.actorUuid; delete branch.tokenName; delete branch.actorName; branch.hidden = true; }
  }
  return freezeDeep(value);
}
function redactAlchemyRecipe(recipe: import("@witch-iron/contracts").AlchemyRecipeV1, gm: boolean): import("@witch-iron/contracts").AlchemyRecipeV1 {
  const value = structuredClone(recipe); if (!gm) delete value.gmAuditNote; return value;
}
function alchemyWorkflowActions(status: import("@witch-iron/contracts").CraftingWorkflowV1["status"]): string[] {
  const byStatus: Partial<Record<typeof status, string[]>> = {
    awaitingIngredients: ["crafting.alchemy.ingredients.commit", "crafting.alchemy.workflow.cancel"], readyForWork: ["crafting.alchemy.work.begin", "crafting.alchemy.workflow.cancel"],
    workInProgress: ["crafting.alchemy.work.attestComplete", "crafting.alchemy.workflow.cancel"], awaitingResearch: ["crafting.alchemy.refinement.research", "crafting.alchemy.workflow.cancel"],
    awaitingTrade: ["crafting.alchemy.refinement.trade", "crafting.alchemy.workflow.cancel"], readyToFinalize: ["crafting.alchemy.workflow.finalize", "crafting.alchemy.workflow.cancel"], needsRecovery: ["crafting.alchemy.workflow.recover"],
  }; return byStatus[status] ?? [];
}
function alchemyUseActions(status: import("@witch-iron/contracts").AlchemyUseWorkflowV1["status"]): string[] {
  if (status === "awaitingToxicity") return ["alchemy.use.toxicity.resolve", "alchemy.use.cancel"];
  if (status === "readyToApply") return ["alchemy.use.effect.commit", "alchemy.use.cancel"];
  if (status === "needsRecovery") return ["alchemy.use.recover"];
  return [];
}
function alchemyEventLabel(type: string): string { return type.replace(/^crafting\.alchemy\.|^alchemy\./, "").replaceAll(".", " ").replace(/\b\w/g, (value) => value.toUpperCase()); }
function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
