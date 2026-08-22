import {
  EQUIPMENT_SCHEMA_VERSION,
  INJURY_SCHEMA_VERSION,
  WITCH_IRON_API_VERSION,
  HIT_LOCATIONS,
  type ActorCheckStatId,
  type ArmorData,
  type ActorEffectState,
  type CommandResult,
  type EquipmentCommandReceiptV1,
  type HitLocation,
  type InjuryData,
  type ResolvedInjury,
  type ResolutionIndexStateV1,
  type ResolutionRecordV1,
  type WeaponData,
  type WitchIronCommand,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import {
  applyArmorWear,
  applyWeaponWear,
  normalizeConditions,
  resolveCheck,
  resolveQuarrel,
  resolveInjury,
  CANONICAL_INJURY_REGISTRY,
  HUMANOID_ANATOMY_PROFILE,
  resolveAnatomySelector,
  setArmorWear,
  setWeaponWear,
  stableRuleDigest,
  unsupportedWeaponQualityIds,
  DISEASES,
} from "@witch-iron/rules";
import { createCommandId, createDocumentId } from "./ids.ts";
import { postCheckCard, postQuarrelCard } from "./chat/cards.ts";
import { executeCombatCommand, type CombatMessageDocument, type CombatUser } from "./combat-workflow.ts";
import { assembleCheck } from "./check-builder.ts";
import {
  assertEffectRevision,
  acknowledgeInstruction,
  completeReceipt,
  contributionsFromInjury,
  injuryContributions,
  deactivateManualContribution,
  deactivateReversibleConditionContributions,
  findReceipt,
  manualConditionAdjustment,
  manualConditionContribution,
  persistReconciledEffectState,
  painConsequenceEvaluation,
  readActorEffectState,
  reconcileActorEffectState,
  withPreparedReceipt,
  type ReconciledEffectState,
} from "./effect-state.ts";
import { executeMobCommand } from "./mob-commands.ts";
import { CAMPAIGN_SETTING, executeCampaignCommand, normalizeCampaignState } from "./campaign-state.ts";
import { executeWorldTimeCommand } from "./world-time-commands.ts";
import { worldTimeAt } from "./world-time.ts";
import { executeNeedsCommand } from "./needs-commands.ts";
import { executeTravelCommand } from "./travel-commands.ts";
import { executeTerrainCommand } from "./terrain-commands.ts";
import { executeStormCommand } from "./storm-commands.ts";
import { executeSeasonCommand } from "./season-commands.ts";
import { normalizeSurvivalState, reconcileNeedStages } from "./survival-state.ts";
import { worldCheckProviderFromRecord } from "./world-check-provider.ts";
import { executeLineCommand } from "./line-commands.ts";
import { deterministicActiveGm } from "./socket.ts";
import { executeInventoryCommand } from "./inventory-commands.ts";
import { executeCommerceCommand } from "./commerce-commands.ts";
import { COMMERCE_SETTING } from "./commerce-state.ts";
import { executeMedicalCommand } from "./medical-commands.ts";
import { MEDICAL_SETTING, defaultDiseaseData, normalizeMedicalState } from "./medical-state.ts";
import { normalizeMobState } from "./mob-state.ts";
import { readWitchIronMessageFlags } from "./message-flags.ts";
import {
  cachedCheckPreview,
  rebuildCheckPreview,
} from "./rules-context.ts";
import {
  consumeOneUseGrants,
  executeSituationalGrantCommand,
  normalizeSituationalGrantLedger,
  SITUATIONAL_GRANT_SETTING,
} from "./rules-state.ts";
import {
  appendResolutionLocator,
  inverseEligibility,
  normalizeResolutionIndex,
  RESOLUTION_INDEX_SETTING,
  validateResolutionChangeReason,
  validateResolutionRecord,
} from "./resolution-state.ts";

export interface CommandEnvironment {
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveToken?(uuid: string): Promise<{ uuid: string; name: string; actor?: FoundryActorDocument | null } | null>;
  resolveAreaTargets?(request: Parameters<NonNullable<import("./combat-workflow.ts").CombatWorkflowEnvironment["resolveAreaTargets"]>>[0]): ReturnType<NonNullable<import("./combat-workflow.ts").CombatWorkflowEnvironment["resolveAreaTargets"]>>;
  postCheck: typeof postCheckCard;
  postQuarrel: typeof postQuarrelCard;
  emit(createdEvent: WitchIronEvent): void;
  createId(): string;
  createDocumentId(): string;
  now(): number;
  user?(): CombatUser;
  resolveMessage?(uuid: string): Promise<CombatMessageDocument | null>;
  createMessage?(data: Record<string, unknown>): Promise<CombatMessageDocument>;
  random?(): number;
  createActor?(data: Record<string, unknown>): Promise<FoundryActorDocument>;
  readCampaign?(): unknown;
  writeCampaign?(state: import("@witch-iron/contracts").CampaignStateV1): Promise<void>;
  readCommerce?(): unknown;
  writeCommerce?(state: import("@witch-iron/contracts").CommerceWorldStateV1): Promise<void>;
  readMedical?(): unknown;
  writeMedical?(state: import("@witch-iron/contracts").MedicalWorldStateV1): Promise<void>;
  activeGmId?(): string | undefined;
  readSituationalGrants?(): unknown;
  writeSituationalGrants?(state: import("@witch-iron/contracts").SituationalGrantLedgerV1): Promise<void>;
  readResolutionIndex?(): unknown;
  writeResolutionIndex?(state: ResolutionIndexStateV1): Promise<void>;
  findResolution?(resolutionId: string): Promise<{ record: ResolutionRecordV1; documentUuid: string } | undefined>;
  findResolutionByCommandId?(commandId: string): Promise<{ record: ResolutionRecordV1; documentUuid: string } | undefined>;
  persistResolution?(record: ResolutionRecordV1, content: string): Promise<string>;
}

export function createCommandExecutor(
  overrides: Partial<CommandEnvironment> = {},
): (command: WitchIronCommand) => Promise<CommandResult> {
  const environment: CommandEnvironment = {
    resolveActor: async (uuid) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "Actor" ? document : null;
    },
    resolveToken: async (uuid) => {
      const document = await fromUuid(uuid);
      return (document as any)?.documentName === "Token" ? document as any : null;
    },
    resolveAreaTargets: resolveFoundryAreaTargets,
    postCheck: postCheckCard,
    postQuarrel: postQuarrelCard,
    emit: (createdEvent) => Hooks.callAll("witchIron.event", createdEvent),
    createId: createCommandId,
    createDocumentId,
    now: () => Date.now(),
    user: () => game.user,
    resolveMessage: async (uuid) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "ChatMessage" ? document : null;
    },
    createMessage: async (data) => await ChatMessage.create(data) as CombatMessageDocument,
    random: () => Math.random(),
    createActor: async (data) => await Actor.create(data),
    readCampaign: () => game.settings.get("witch-iron", CAMPAIGN_SETTING),
    writeCampaign: async (state) => { await game.settings.set("witch-iron", CAMPAIGN_SETTING, structuredClone(state)); },
    readCommerce: () => game.settings.get("witch-iron", COMMERCE_SETTING),
    writeCommerce: async (state) => { await game.settings.set("witch-iron", COMMERCE_SETTING, structuredClone(state)); },
    readMedical: () => game.settings.get("witch-iron", MEDICAL_SETTING),
    writeMedical: async (state) => { await game.settings.set("witch-iron", MEDICAL_SETTING, structuredClone(state)); },
    activeGmId: () => deterministicActiveGm()?.id,
    readSituationalGrants: () => game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING),
    writeSituationalGrants: async (state) => { await game.settings.set("witch-iron", SITUATIONAL_GRANT_SETTING, structuredClone(state)); },
    readResolutionIndex: () => game.settings.get("witch-iron", RESOLUTION_INDEX_SETTING),
    writeResolutionIndex: async (state) => { await game.settings.set("witch-iron", RESOLUTION_INDEX_SETTING, structuredClone(state)); },
    findResolution: findResolutionDefault,
    findResolutionByCommandId: findResolutionByCommandIdDefault,
    persistResolution: persistResolutionDefault,
    ...overrides,
  };

  const processWorldCheckpoint: NonNullable<import("./world-time-commands.ts").WorldTimeCommandEnvironment["processCheckpoint"]> = async ({ checkpointId, checkpointAt, transaction, campaignState }) => {
    const resolutionIds: string[] = [];
    const pendingLabels: string[] = [];
    let checkpointCampaign = structuredClone(campaignState);
    const actorSnapshots = [...game.actors ?? []].map((actor) => ({ actor, system: structuredClone(actor.system) }));
    const medicalSnapshot = environment.readMedical ? structuredClone(normalizeMedicalState(environment.readMedical())) : undefined;
    try {
    if (checkpointId.startsWith("hour:")) {
      for (const actor of [...game.actors ?? []].filter((entry) => entry.type === "descendant")) {
        let survival = normalizeSurvivalState(actor.system.survival, actor.uuid, String(actor.type), transaction.from.totalSeconds);
        const dueNeedIds = [...new Set(reconcileNeedStages(survival, checkpointAt).map((stage) => stage.needId))];
        for (const needId of dueNeedIds) {
          const needCommandId = `${transaction.transactionId}:${checkpointId}:needs:${actor.id}:${needId}`;
          const needResult = await executeNeedsCommand({ type: "needs.reconcile", schemaVersion: 1, commandId: needCommandId, expectedRevision: survival.revision, actorUuid: actor.uuid, needId } as any, {
            user: environment.user!, activeGmId: environment.activeGmId!, resolveActor: environment.resolveActor,
            worldTime: () => checkpointAt, createId: environment.createId, now: environment.now, emit: environment.emit,
          });
          if (!needResult.ok) throw new Error(needResult.error ?? "NEED_CHECKPOINT_FAILED");
          survival = normalizeSurvivalState(actor.system.survival, actor.uuid, String(actor.type), checkpointAt);
          const created = survival.resolutionRecords?.find((entry) => entry.commandId === needCommandId);
          if (created) resolutionIds.push(created.resolutionId);
        }
        for (const need of Object.values(survival.needs)) if (need.pendingChoiceId) pendingLabels.push(`${actor.name}: choose ${need.pendingChoiceId}`);
        const conditions = normalizeConditions(Array.isArray(actor.system.conditions) ? actor.system.conditions as any : []);
        for (const conditionId of ["blind", "deaf", "pain"] as const) {
          const rating = conditions.find((entry) => entry.id === conditionId)?.rating ?? 0;
          if (rating <= 0) continue;
          const careCommandId = `${transaction.transactionId}:${checkpointId}:recovery:${actor.id}:${conditionId}`;
          const care = await executeCommand({ type: "medical.condition.care", commandId: careCommandId, expectedMedicalRevision: normalizeMedicalState(environment.readMedical!()).revision, actorUuid: actor.uuid, conditionId, intervalId: checkpointId } as any);
          if (!care.ok && !/NO_REVERSIBLE_CONDITION_TO_REDUCE|CONDITION_INTERVAL_ALREADY_RESOLVED/.test(care.error ?? "")) throw new Error(care.error ?? "PASSIVE_RECOVERY_CHECKPOINT_FAILED");
          const record = allActorResolutionRecords(actor).find((entry) => entry.commandId === careCommandId);
          if (record) resolutionIds.push(record.resolutionId);
        }
      }
    }
    if (checkpointId.startsWith("night:")) {
      const medical = normalizeMedicalState(environment.readMedical!());
      for (const actor of [...game.actors ?? []]) for (const item of [...actor.items].filter((entry) => entry.type === "disease")) {
        const resolved = medical.nightlyResolutions.some((entry) => entry.actorUuid === actor.uuid && entry.diseaseItemUuid === item.uuid && entry.nightId === checkpointId);
        if (!resolved) pendingLabels.push(`${actor.name}: resolve ${item.name} for this night`);
      }
    }
    if ((checkpointId.startsWith("season:") || checkpointId.startsWith("year:")) && !transaction.publicNote?.startsWith("Season transition:")) {
      pendingLabels.push(checkpointId.startsWith("year:") ? "Complete the Season transition and Year-boundary Line review" : "Complete the Season transition from the Season dashboard");
    }
    if (checkpointId.startsWith("storm:")) {
      const stormId = checkpointId.split(":")[1]!;
      const storm = checkpointCampaign.activeStorms?.find((entry) => entry.stormId === stormId);
      if (storm?.status === "active") {
        checkpointCampaign.worldTime!.instant = worldTimeAt(checkpointAt, checkpointCampaign.worldTime!.instant.precision);
        const expired = await executeStormCommand({ type: "storm.expire", schemaVersion: 1, commandId: `${transaction.transactionId}:${checkpointId}:expire`, expectedRevision: storm.revision, stormId } as any, {
          user: environment.user!, activeGmId: environment.activeGmId!, read: () => checkpointCampaign, write: async (value) => { checkpointCampaign = structuredClone(value); },
          resolveToken: environment.resolveToken!, createId: environment.createId, now: environment.now, random: environment.random!, emit: environment.emit,
          validateProviderResolution: async () => false, resolveProviderCheck: resolveWorldProviderCheck,
        });
        if (!expired.ok) throw new Error(expired.error ?? "STORM_EXPIRY_CHECKPOINT_FAILED");
        const expiredState = checkpointCampaign.activeStorms?.find((entry) => entry.stormId === stormId);
        const record = expiredState?.resolutionRecords?.find((entry) => entry.commandId === `${transaction.transactionId}:${checkpointId}:expire`);
        if (record) resolutionIds.push(record.resolutionId);
      }
    }
      return { completed: pendingLabels.length === 0, resolutionIds, pendingLabels, campaignState: checkpointCampaign };
    } catch (error) {
      let restored = true;
      for (const snapshot of actorSnapshots.reverse()) {
        try {
          await snapshot.actor.update({ system: structuredClone(snapshot.system) });
          snapshot.actor.system = structuredClone(snapshot.system);
        } catch { restored = false; }
      }
      if (medicalSnapshot !== undefined && environment.writeMedical) {
        try { await environment.writeMedical(structuredClone(medicalSnapshot)); } catch { restored = false; }
      }
      return {
        completed: false,
        ...(restored ? { compensated: true } : { needsRecovery: true }),
        recoveryReason: error instanceof Error ? error.message : String(error),
        pendingLabels: restored ? [] : ["Checkpoint restoration requires GM reconciliation."],
        campaignState: structuredClone(campaignState),
      };
    }
  };

  const additionalWorldTimeCheckpoints = (_from: number, _to: number): readonly Readonly<{ id: string; totalSeconds: number }>[] => [];

  const validateWorldTimeProviderResolution = async (resolutionId: string): Promise<boolean> => {
    const found = await environment.findResolution?.(resolutionId);
    return Boolean(found && found.record.status === "completed");
  };
  const resolveWorldProviderCheck = async (resolutionId: string, actorUuid: string) => {
    const found = await environment.findResolution?.(resolutionId);
    return found ? worldCheckProviderFromRecord(found.record, actorUuid) : undefined;
  };

  const advanceWorldTimeTransaction = async (request: { commandId: string; expectedCampaignRevision: number; seconds: number; publicNote: string; transactionId?: string }) => {
    let state = normalizeCampaignState(environment.readCampaign!());
    let transaction = request.transactionId ? state.worldTime!.transactions.find((entry) => entry.transactionId === request.transactionId) : undefined;
    if (!transaction) {
      const duration = worldTimeDurationRequest(request.seconds, state.worldTime!.instant.precision);
      const prepare = await executeWorldTimeCommand({ type: "campaign.time.prepareAdvance", schemaVersion: 1, commandId: `${request.commandId}:prepare`, expectedRevision: request.expectedCampaignRevision, ...duration, publicNote: request.publicNote }, {
        user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!, write: environment.writeCampaign!, createId: environment.createId, now: environment.now, emit: environment.emit, processCheckpoint: processWorldCheckpoint, additionalCheckpoints: additionalWorldTimeCheckpoints,
        validateProviderResolution: validateWorldTimeProviderResolution,
      });
      if (!prepare.ok) throw new Error(prepare.error ?? "WORLD_TIME_PREPARE_FAILED");
      state = normalizeCampaignState(environment.readCampaign!());
      transaction = state.worldTime!.transactions.find((entry) => entry.commandId === `${request.commandId}:prepare`);
      if (!transaction) throw new Error("WORLD_TIME_TRANSACTION_NOT_FOUND");
    }
    let guard = 0;
    while (transaction.status !== "completed") {
      if (["cancelled", "compensated", "needsRecovery"].includes(transaction.status)) throw new Error(`WORLD_TIME_TRANSACTION_${transaction.status.toUpperCase()}`);
      const continueId = `${request.commandId}:continue:${transaction.completedCheckpointIds?.length ?? 0}:${transaction.revision}`;
      const continued = await executeWorldTimeCommand({ type: "campaign.time.continue", schemaVersion: 1, commandId: continueId, expectedRevision: state.revision, transactionId: transaction.transactionId }, {
        user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!, write: environment.writeCampaign!, createId: environment.createId, now: environment.now, emit: environment.emit, processCheckpoint: processWorldCheckpoint, additionalCheckpoints: additionalWorldTimeCheckpoints,
        validateProviderResolution: validateWorldTimeProviderResolution,
      });
      if (!continued.ok) throw new Error(continued.error ?? "WORLD_TIME_CONTINUE_FAILED");
      state = normalizeCampaignState(environment.readCampaign!());
      transaction = state.worldTime!.transactions.find((entry) => entry.transactionId === transaction!.transactionId);
      if (!transaction) throw new Error("WORLD_TIME_TRANSACTION_LOST");
      if (transaction.status === "awaitingInput" && transaction.pendingInputLabels?.length) break;
      guard += 1;
      if (guard > 10_000) throw new Error("WORLD_TIME_CHECKPOINT_GUARD_EXCEEDED");
    }
    return transaction;
  };

  const executeCommand = async (command: WitchIronCommand): Promise<CommandResult> => {
    try {
      if (command.type.startsWith("campaign.time.") || command.type.startsWith("worldTime.")) {
        return await executeWorldTimeCommand(command as import("@witch-iron/contracts").WorldCommand & { type: `campaign.time.${string}` | `worldTime.${string}` }, {
          user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!, write: environment.writeCampaign!,
          createId: environment.createId, now: environment.now, emit: environment.emit, processCheckpoint: processWorldCheckpoint, additionalCheckpoints: additionalWorldTimeCheckpoints,
          validateProviderResolution: validateWorldTimeProviderResolution,
        });
      }
      if (command.type.startsWith("needs.")) {
        return await executeNeedsCommand(command as import("@witch-iron/contracts").WorldCommand & { type: `needs.${string}` }, {
          user: environment.user!, activeGmId: environment.activeGmId!, resolveActor: environment.resolveActor,
          worldTime: () => normalizeCampaignState(environment.readCampaign!()).worldTime?.instant.totalSeconds ?? 0,
          createId: environment.createId, now: environment.now, emit: environment.emit,
        });
      }
      if (command.type.startsWith("travel.")) {
        return await executeTravelCommand(command as import("@witch-iron/contracts").WorldCommand & { type: `travel.${string}` }, {
          user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!, write: environment.writeCampaign!,
          resolveToken: environment.resolveToken!, resolveActor: environment.resolveActor, createId: environment.createId,
          now: environment.now, random: environment.random!, emit: environment.emit,
          advanceWorldTime: async ({ commandId, expectedCampaignRevision, seconds, workflowId, transactionId }) => {
            const transaction = await advanceWorldTimeTransaction({ commandId, expectedCampaignRevision, seconds, publicNote: `Travel arrival: ${workflowId}`, ...(transactionId ? { transactionId } : {}) });
            return { transactionId: transaction.transactionId, arrivalTime: structuredClone(transaction.to), completed: transaction.status === "completed" };
          },
          validateProviderResolution: async (resolutionId, actorUuid) => {
            const found = await environment.findResolution?.(resolutionId); return Boolean(found && found.record.actorUuids.includes(actorUuid));
          },
          resolveProviderCheck: resolveWorldProviderCheck,
          applyShortageDisease: async (actorUuid, diseaseId, workflowId) => {
            const actor = await environment.resolveActor(actorUuid); if (!actor) throw new Error("TRAVEL_SHORTAGE_ACTOR_NOT_FOUND");
            const existing = [...actor.items].find((item) => item.type === "disease" && item.system.diseaseId === diseaseId && item.system.state === "active");
            if (existing) return existing.uuid;
            const definition = DISEASES.find((entry) => entry.id === diseaseId); if (!definition) throw new Error("TRAVEL_SHORTAGE_DISEASE_NOT_FOUND");
            const [created] = await actor.createEmbeddedDocuments("Item", [{ name: definition.name, type: "disease", system: defaultDiseaseData(diseaseId, { kind: "travelShortage", workflowId }) }], { witchIronEffectCommand: true });
            if (!created) throw new Error("TRAVEL_SHORTAGE_DISEASE_CREATE_FAILED");
            return created.uuid;
          },
        });
      }
      if (command.type.startsWith("terrain.")) {
        return await executeTerrainCommand(command as import("@witch-iron/contracts").WorldCommand & { type: `terrain.${string}` }, {
          user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!, write: environment.writeCampaign!,
          resolveToken: environment.resolveToken!, createId: environment.createId, now: environment.now, random: environment.random!, emit: environment.emit,
          validateProviderResolution: async (resolutionId, actorUuid) => {
            const found = await environment.findResolution?.(resolutionId); return Boolean(found && found.record.actorUuids.includes(actorUuid));
          },
          resolveProviderCheck: resolveWorldProviderCheck,
        });
      }
      if (command.type.startsWith("storm.")) {
        return await executeStormCommand(command as import("@witch-iron/contracts").WorldCommand & { type: `storm.${string}` }, {
          user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!, write: environment.writeCampaign!,
          resolveToken: environment.resolveToken!, createId: environment.createId, now: environment.now, random: environment.random!, emit: environment.emit,
          validateProviderResolution: async (resolutionId, actorUuid) => {
            const found = await environment.findResolution?.(resolutionId); return Boolean(found && found.record.actorUuids.includes(actorUuid));
          },
          resolveProviderCheck: resolveWorldProviderCheck,
          advanceAirNeed: async (actorUuid, commandId) => {
            const actor = await environment.resolveActor(actorUuid); if (!actor) throw new Error("STORM_AIR_NEED_ACTOR_NOT_FOUND");
            const survival = normalizeSurvivalState(actor.system.survival, actor.uuid, String(actor.type ?? ""), normalizeCampaignState(environment.readCampaign!()).worldTime?.instant.totalSeconds ?? 0);
            const result = await executeNeedsCommand({ type: "needs.advance", schemaVersion: 1, commandId, expectedRevision: survival.revision, actorUuid, needId: "air" } as any, {
              user: environment.user!, activeGmId: environment.activeGmId!, resolveActor: environment.resolveActor,
              worldTime: () => normalizeCampaignState(environment.readCampaign!()).worldTime?.instant.totalSeconds ?? 0,
              createId: environment.createId, now: environment.now, emit: environment.emit,
            });
            if (!result.ok) throw new Error(result.error ?? "STORM_AIR_NEED_ADVANCE_FAILED");
            return String((result.data as { contributionIds?: string[] } | undefined)?.contributionIds?.[0] ?? commandId);
          },
          grantStormGem: async (actorUuid, gem, valueSilver, commandId) => {
            const actor = await environment.resolveActor(actorUuid); if (!actor) throw new Error("STORM_GEM_ACTOR_NOT_FOUND");
            const [created] = await actor.createEmbeddedDocuments("Item", [{ name: `${gem} Wind Gem`, type: "trapping", system: { schemaVersion: EQUIPMENT_SCHEMA_VERSION, catalogId: `storm-gem.${gem.toLowerCase()}`, catalogVersion: "1.8.0", configurationStatus: "configured", mechanicalValueMode: "explicitFinal", quantity: 1, purchaseUnit: "item", purchaseQuantity: 1, listedCostSilver: valueSilver, encumbrancePerPurchaseUnit: 0, inventoryLocation: "carried", equipped: false, instantAccess: false, provenance: "homebrew", revision: 0, commandReceipts: [], description: `Harvested from an active Storm. Worth ${valueSilver} silver. Receipt ${commandId}.` } }], { witchIronEffectCommand: true });
            if (!created) throw new Error("STORM_GEM_CREATE_FAILED"); return created.uuid;
          },
        });
      }
      if (command.type.startsWith("season.")) {
        return await executeSeasonCommand(command as import("@witch-iron/contracts").WorldCommand & { type: `season.${string}` }, {
          user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!, write: environment.writeCampaign!,
          resolveActor: environment.resolveActor, createId: environment.createId, now: environment.now, random: environment.random!, emit: environment.emit,
          validateProviderResolution: async (resolutionId, actorUuid) => {
            const found = await environment.findResolution?.(resolutionId); return Boolean(found && found.record.actorUuids.includes(actorUuid));
          },
          advanceToNextSeason: async ({ commandId, expectedCampaignRevision, ledgerId, transactionId }) => {
            const stateBefore = normalizeCampaignState(environment.readCampaign!()); const instant = stateBefore.worldTime!.instant;
            const seasonIndex = ["spring", "summer", "autumn", "winter"].indexOf(instant.season); const nextBoundary = (instant.year * 4 + seasonIndex + 1) * 7_257_600; const seconds = nextBoundary - instant.totalSeconds;
            if (seconds <= 0) throw new Error("INVALID_SEASON_BOUNDARY");
            const advanced = await advanceWorldTimeTransaction({ commandId, expectedCampaignRevision, seconds, publicNote: `Season transition: ${ledgerId}`, ...(transactionId ? { transactionId } : {}) });
            return { transactionId: advanced.transactionId, year: advanced.to.year, season: advanced.to.season, completed: advanced.status === "completed" };
          },
          postPrivateSeasonEvent: async (ledger) => {
            if (!ledger.activeEvent) return;
            const gmIds = [...game.users].filter((entry) => entry.isGM).map((entry) => entry.id);
            await ChatMessage.create({ speaker: ChatMessage.getSpeaker(), whisper: gmIds, content: `<section class="witch-iron wi-season-event" data-wi-season-ledger="${foundry.utils.escapeHTML(ledger.ledgerId)}"><h3>${foundry.utils.escapeHTML(ledger.activeEvent.label)}</h3><p>${foundry.utils.escapeHTML(ledger.activeEvent.description)}</p><button type="button" data-wi-open-world="season">Open Campaign Clock</button></section>` });
          },
        });
      }
      if (command.type.startsWith("campaign.")) {
        return await executeCampaignCommand(command as Extract<WitchIronCommand, { type: `campaign.${string}` }>, {
          user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!,
          write: environment.writeCampaign!, createId: environment.createId, now: environment.now,
          emit: (createdEvent) => environment.emit({ id: createdEvent.eventId, type: createdEvent.type, timestamp: createdEvent.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: createdEvent.revisionAfter, actingUserId: createdEvent.userId, payload: createdEvent.payload }),
        });
      }
      if (command.type.startsWith("line.")) {
        return await executeLineCommand(command as Extract<WitchIronCommand, { type: `line.${string}` }>, {
          user: environment.user!, activeGmId: environment.activeGmId!, resolveActor: environment.resolveActor,
          createActor: environment.createActor!, campaign: () => normalizeCampaignState(environment.readCampaign!()),
          listActors: () => game.actors ?? [],
          hasUser: (userId) => Boolean(game.users.get(userId)),
          createId: environment.createId, now: environment.now,
          emit: (createdEvent) => environment.emit({ id: createdEvent.eventId, type: createdEvent.type, timestamp: createdEvent.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: createdEvent.revisionAfter, actingUserId: createdEvent.userId, payload: createdEvent.payload }),
        });
      }
      if (command.type.startsWith("rules.situationalGrant.")) {
        const user = environment.user!();
        const result = await executeSituationalGrantCommand(command as Extract<WitchIronCommand, { type: `rules.situationalGrant.${string}` }>, {
          user, activeGmId: environment.activeGmId?.(), now: environment.now,
          createId: environment.createId, read: environment.readSituationalGrants!,
          write: environment.writeSituationalGrants!,
        });
        return success(command.type, result, event(environment,
          command.type.endsWith(".issue") ? "rules.situationalGrant.issued" : "rules.situationalGrant.revoked",
          { grantId: result.grant.grantId, ledgerRevision: result.ledger.revision, replay: result.replay }));
      }
      if (command.type.startsWith("resolution.")) {
        return await executeResolutionCommand(command as Extract<WitchIronCommand, { type: `resolution.${string}` }>, environment);
      }
      if (command.type.startsWith("combat.")) {
        return await executeCombatCommand(command as Extract<WitchIronCommand, { type: `combat.${string}` }>, {
          user: environment.user!,
          resolveActor: environment.resolveActor,
          ...(environment.resolveToken ? { resolveToken: environment.resolveToken } : {}),
          ...(environment.resolveAreaTargets ? { resolveAreaTargets: environment.resolveAreaTargets } : {}),
          resolveMessage: environment.resolveMessage!,
          createMessage: environment.createMessage!,
          emit: environment.emit,
          createId: environment.createId,
          now: environment.now,
          random: environment.random!,
          indexResolutions: async (records, documentUuid) => {
            for (const record of records) {
              const current = normalizeResolutionIndex(environment.readResolutionIndex!());
              if (current.locators.some((entry) => entry.resolutionId === record.resolutionId)) continue;
              await appendResolutionLocator({
                resolutionId: record.resolutionId, domain: record.domain, status: record.status,
                actorUuids: [...record.actorUuids], documentUuid,
                recordPath: "system.combatWorkflow", updatedAt: record.updatedAt,
                links: record.links.map(({ relation, resolutionId }) => ({ relation, resolutionId })),
              }, current.revision, environment.readResolutionIndex!, environment.writeResolutionIndex!);
            }
          },
        });
      }
      if (command.type.startsWith("mob.")) {
        return await executeMobCommand(command as Extract<WitchIronCommand, { type: `mob.${string}` }>, {
          user: environment.user!,
          resolveActor: environment.resolveActor,
          resolveMessage: environment.resolveMessage!,
          createMessage: environment.createMessage!,
          emit: environment.emit,
          createId: environment.createId,
          now: environment.now,
          random: environment.random!,
        });
      }
      if (command.type.startsWith("inventory.")) {
        return await executeInventoryCommand(command as import("@witch-iron/contracts").InventoryCommand, {
          user: environment.user!, resolveActor: environment.resolveActor,
          createId: environment.createId, now: environment.now, emit: environment.emit,
        });
      }
      if (command.type.startsWith("commerce.")) {
        return await executeCommerceCommand(command as import("@witch-iron/contracts").CommerceCommand, {
          user: environment.user!,
          resolveActor: environment.resolveActor,
          resolveCheckReceipt: async (uuid: string) => {
            const document = await fromUuid(uuid);
            const check = readWitchIronMessageFlags(document as any);
            if (!check || check.type !== "check") return null;
            const result = structuredClone(check.result ?? {}) as Record<string, unknown>;
            const hits = Number(result.hits);
            return Number.isFinite(hits) ? { hits, outcome: String(result.outcome ?? ""), snapshot: result } : null;
          },
          read: environment.readCommerce!,
          write: environment.writeCommerce!,
          createId: environment.createId,
          now: environment.now,
          worldTime: () => Number((game as any).time?.worldTime ?? 0),
          campaignRevision: () => normalizeCampaignState(environment.readCampaign!()).revision,
          emit: environment.emit,
        });
      }
      if (command.type.startsWith("medical.")) {
        return await executeMedicalCommand(command as import("@witch-iron/contracts").MedicalCommand, {
          user: environment.user!, activeGmId: environment.activeGmId!,
          resolveActor: environment.resolveActor,
          resolveCheckReceipt: async (uuid: string) => {
            const document = await fromUuid(uuid);
            const resolution = (document as any)?.flags?.["witch-iron"]?.resolution
              ?? (document as any)?.flags?.witchIron?.resolution;
            if (resolution?.domain === "check" && resolution.inputSnapshot?.kind === "check"
              && resolution.outputSnapshot?.kind === "check") {
              const purposeByAction: Record<string, string> = {
                "medical.aid": "medical-aid", "medical.surgery": "surgery", "medical.afterCare": "after-care",
              };
              return {
                hits: Number(resolution.outputSnapshot.hits), outcome: String(resolution.outputSnapshot.outcome),
                netHits: Number(resolution.outputSnapshot.hits), resolutionId: String(resolution.resolutionId),
                snapshot: structuredClone({
                  resolution,
                  evaluation: resolution.evaluation,
                  context: {
                    actorUuid: resolution.inputSnapshot.actorUuid,
                    purpose: purposeByAction[resolution.inputSnapshot.actionId] ?? "general",
                  },
                }),
              };
            }
            const flags = readWitchIronMessageFlags(document as any);
            if (!flags) return null;
            const result = structuredClone(flags.result ?? flags.quarrel ?? {}) as Record<string, unknown>;
            const hits = Number(result.hits ?? result.netHits);
            if (!Number.isFinite(hits)) return null;
            return { hits, outcome: String(result.outcome ?? ""), netHits: Number(result.netHits ?? hits), snapshot: result };
          },
          resolveMortalityRollReceipt: async (uuid: string) => {
            const document = await fromUuid(uuid);
            const receipt = readWitchIronMessageFlags(document as any)?.medicalMortality as
              | Record<string, unknown>
              | undefined;
            if (!receipt) return null;
            const mortalityRoll = Number(receipt.mortalityRoll);
            const mortalityTotal = Number(receipt.mortalityTotal);
            if (typeof receipt.actorUuid !== "string" || typeof receipt.actorTurnId !== "string"
              || !Number.isInteger(mortalityRoll) || !Number.isInteger(mortalityTotal)) return null;
            return {
              actorUuid: receipt.actorUuid, actorTurnId: receipt.actorTurnId,
              mortalityRoll, mortalityTotal,
            };
          },
          read: environment.readMedical!, write: environment.writeMedical!,
          createId: environment.createId, now: environment.now, emit: environment.emit,
          postCard: async (html, actorUuids) => {
            const actors = await Promise.all(actorUuids.map((uuid) => environment.resolveActor(uuid)));
            await ChatMessage.create({
              speaker: ChatMessage.getSpeaker(actors[0] ? { actor: actors[0] } : {}),
              content: html,
              flags: { "witch-iron": { type: "medical", actorUuids: [...actorUuids] } },
            });
          },
          indexResolutions: async (records, caseId) => {
            const before = normalizeResolutionIndex(environment.readResolutionIndex!());
            try {
              for (const record of records) {
                const current = normalizeResolutionIndex(environment.readResolutionIndex!());
                await appendResolutionLocator({
                  resolutionId: record.resolutionId, domain: record.domain,
                  status: record.status, actorUuids: [...record.actorUuids],
                  documentUuid: `Setting.witch-iron.medicalState.Case.${caseId}`,
                  recordPath: record.domain === "inventory"
                    ? "system.inventoryReceipt" : "medical.treatmentCase",
                  updatedAt: record.updatedAt,
                  links: record.links.map(({ relation, resolutionId }) => ({ relation, resolutionId })),
                }, current.revision, environment.readResolutionIndex!, environment.writeResolutionIndex!);
              }
            } catch (error) {
              await environment.writeResolutionIndex!(before);
              throw error;
            }
          },
        });
      }
      switch (command.type) {
        case "check.rollV2": {
          assertCheckRollV2Fields(command);
          const prior = await environment.findResolutionByCommandId!(command.commandId);
          if (prior) {
            const record = validateResolutionRecord(prior.record);
            if (!record.receiptIds.includes(commandReceiptId(command)) || !sameCheckRollCommand(record, command)) throw new Error("COMMAND_ID_REUSE_CONFLICT");
            await ensureResolutionIndexed(record, prior.documentUuid, environment);
            if (record.outputSnapshot?.kind !== "check") throw new Error("CHECK_RESOLUTION_INVALID");
            return {
              ok: true, commandType: command.type,
              data: freezeDeep({
                ...structuredClone(record.outputSnapshot),
                resolutionId: record.resolutionId,
                evaluation: record.evaluation,
                replay: true,
              }),
              events: [],
            };
          }
          const cached = cachedCheckPreview(command.previewId, environment.now());
          if (!cached) throw new Error("RULE_PREVIEW_STALE");
          const actor = await getActor(environment, cached.preview.intent.actorUuid, true);
          if (command.sourceRevision !== cached.preview.sourceRevision || command.contextDigest !== cached.preview.contextDigest) throw new Error("RULE_PREVIEW_STALE");
          const legalIds = new Set(cached.preview.legalSelections.map((entry) => entry.selectionId));
          if (command.selectedIds.length > 64 || new Set(command.selectedIds).size !== command.selectedIds.length
            || command.selectedIds.some((id) => !legalIds.has(id))
            || legalIds.size !== command.selectedIds.length) throw new Error("CHECK_SELECTION_INVALID");
          const ledger = normalizeSituationalGrantLedger(environment.readSituationalGrants!());
          if (cached.preview.intent.situationalGrantIds?.length
            && command.expectedGrantLedgerRevision !== ledger.revision) throw new Error("SITUATIONAL_GRANT_LEDGER_STALE");
          const rebuilt = rebuildCheckPreview(actor, cached.preview, {
            user: environment.user!(), now: environment.now, createId: environment.createId,
            grantLedger: ledger,
          });
          if (rebuilt.preview.contextDigest !== command.contextDigest || rebuilt.preview.sourceRevision !== command.sourceRevision) throw new Error("RULE_PREVIEW_STALE");
          if (!rebuilt.preview.evaluation.valid) throw new Error("RULE_EVALUATION_INVALID");
          const result = resolveCheck({
            target: rebuilt.preview.finalTarget, ...(command.roll === undefined ? {} : { roll: command.roll }),
            ...(command.reverse === undefined ? {} : { reverse: command.reverse }),
            ...(command.luckModifier === undefined ? {} : { luckModifier: command.luckModifier }),
            hitModifier: rebuilt.preview.evaluation.successHitsDelta,
          }, environment.random);
          const now = environment.now();
          const resolutionId = environment.createId();
          const createdEvent = event(environment, "resolution.completed", {
            resolutionId, domain: "check", actorUuid: actor.uuid,
            evaluationId: rebuilt.preview.evaluation.evaluationId,
          });
          let record = validateResolutionRecord({
            schemaVersion: 1, resolutionId, revision: 0, domain: "check",
            status: rebuilt.preview.evaluation.final ? "completed" : "provisional",
            commandId: command.commandId, commandType: command.type,
            actingUserId: environment.user!().id, createdAt: now, updatedAt: now,
            actorUuids: [actor.uuid],
            itemUuids: [...new Set(rebuilt.context.sources.flatMap((source) => source.itemUuid ? [source.itemUuid] : []))],
            ...(rebuilt.preview.treatmentBinding ? { medicalCaseId: rebuilt.preview.treatmentBinding.caseId } : {}),
            sourceRevisions: rebuilt.context.sourceRevisions, contextDigest: rebuilt.context.contextDigest,
            evaluation: rebuilt.preview.evaluation,
            inputSnapshot: {
              kind: "check", actorUuid: actor.uuid, actionId: rebuilt.preview.intent.actionId,
              ...(rebuilt.preview.intent.statId ? { statId: rebuilt.preview.intent.statId } : {}),
              ...(rebuilt.preview.intent.skillContextId ? { skillContextId: rebuilt.preview.intent.skillContextId } : {}),
              previewId: command.previewId, contextDigest: command.contextDigest,
              selectedIds: [...command.selectedIds], originalRollIntent: command.roll === undefined ? "system" : "manual",
              reverse: command.reverse === true, luckModifier: command.luckModifier ?? 0,
            },
            outputSnapshot: {
              kind: "check", target: rebuilt.preview.baseTarget, modifiedTarget: result.modifiedTarget,
              originalRoll: result.originalRoll, roll: result.roll, reversed: result.reversed,
              naturalHits: result.naturalHits, hits: result.hits, outcome: result.outcome,
              evaluationId: rebuilt.preview.evaluation.evaluationId,
            },
            declaredCosts: rebuilt.preview.evaluation.declaredCosts, committedCostReceiptIds: [],
            declaredConsequences: rebuilt.preview.evaluation.declaredConsequences,
            appliedConsequenceReceiptIds: [], eventIds: [createdEvent.id],
            receiptIds: [commandReceiptId(command)], links: [],
          });
          const oldLedger = ledger;
          let grantsChanged = false;
          try {
            const consumed = await consumeOneUseGrants(
              ledger, [...new Set([
                ...(rebuilt.preview.intent.situationalGrantIds ?? []),
                ...rebuilt.context.sources.filter((source) => source.role === "situationalGrant")
                  .map((source) => source.stableSourceId.split(":")[0]!),
              ])], command.commandId,
              now, environment.createId, environment.writeSituationalGrants!,
            );
            grantsChanged = consumed.revision !== ledger.revision;
            const consumedReceiptIds = consumed.receiptIds.filter((id) => !ledger.receiptIds.includes(id));
            if (consumedReceiptIds.length) {
              record = validateResolutionRecord({
                ...structuredClone(record),
                receiptIds: [...record.receiptIds, ...consumedReceiptIds],
                links: [
                  ...record.links,
                  ...consumedReceiptIds.map((receiptId) => ({
                    relation: "consumed" as const, resolutionId, receiptId,
                  })),
                ],
              });
            }
            const documentUuid = await environment.persistResolution!(record, renderResolutionCard(record));
            const index = normalizeResolutionIndex(environment.readResolutionIndex!());
            await appendResolutionLocator({
              resolutionId, domain: "check", status: record.status, actorUuids: [actor.uuid],
              documentUuid, recordPath: "flags.witch-iron.resolution", updatedAt: now, links: [],
            }, index.revision, environment.readResolutionIndex!, environment.writeResolutionIndex!);
          } catch (error) {
            if (grantsChanged) await environment.writeSituationalGrants!(oldLedger);
            throw error;
          }
          return { ok: true, commandType: command.type, data: freezeDeep({ ...result, resolutionId, evaluation: record.evaluation }), events: [createdEvent] };
        }
        case "check.correct":
        case "check.resetOriginal":
          return await executeCheckCorrection(command, environment);
        case "check.roll": {
          const actor = command.actorUuid
            ? await getActor(environment, command.actorUuid, false)
            : undefined;
          const setup = actor && command.context && command.setup
            ? assembleCheck(actor, command.context, command.setup, environment.user?.() ?? { id: "local", isGM: false })
            : undefined;
          if ((command.context && !command.setup) || (!command.context && command.setup)) throw new Error("Check context and setup selection must be supplied together.");
          const target = setup?.finalTarget ?? (actor
            ? getActorCheckTarget(actor, command.statId)
            : getFixedTarget(command.request.target));
          const data = { ...resolveCheck({ ...command.request, target, hitModifier: (command.request.hitModifier ?? 0) + (setup?.hitsDelta ?? 0) }), ...(setup ? { setup } : {}) };
          if (command.createChatMessage !== false) await environment.postCheck(command.label, data, actor);
          return success(command.type, data, event(environment, "check.resolved", {
            ...(actor === undefined ? {} : { actorUuid: actor.uuid }),
            label: command.label,
            ...(setup ? { setup } : {}),
            result: data,
          }));
        }
        case "quarrel.roll": {
          const data = resolveQuarrel(command.request);
          if (command.createChatMessage !== false) {
            await environment.postQuarrel(command.initiatorLabel, command.oppositionLabel, data);
          }
          return success(command.type, data, event(environment, "quarrel.resolved", {
            initiatorLabel: command.initiatorLabel,
            oppositionLabel: command.oppositionLabel,
            result: data,
          }));
        }
        case "condition.apply": {
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.commandId || command.expectedEffectRevision === undefined) throw new Error("Condition application requires command ID and expected effect revision.");
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          const effectStateBefore = structuredClone(state);
          const conditionsBefore = structuredClone(actor.system.conditions ?? []);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state.manualContributions.push(manualConditionContribution(`manual:${command.commandId}`, command.condition, "manual", environment.now(), command.manualSource, environment.user?.().id));
          const reconciled = reconcileActorEffectState(actor, state);
          const painResolution = command.condition.id === "pain"
            ? createPainEffectResolution(actor, effectStateBefore, reconciled, command, environment)
            : undefined;
          if (painResolution) reconciled.state = {
            ...structuredClone(reconciled.state),
            resolutionRecords: [...(reconciled.state.resolutionRecords ?? []), painResolution],
          };
          const resultData = {
            actorUuid: actor.uuid, conditions: reconciled.conditions,
            effectRevision: reconciled.state.revision,
            ...(painResolution ? { resolutionId: painResolution.resolutionId } : {}),
          };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          try {
            await persistReconciledEffectState(actor, reconciled);
            if (painResolution) await indexActorEffectResolution(painResolution, actor.uuid, environment);
          } catch (error) {
            await actor.update({ "system.effects": effectStateBefore, "system.conditions": conditionsBefore }).catch(() => undefined);
            throw error;
          }
          return success(command.type, reconciled.conditions, event(environment, "condition.applied", {
            actorUuid: actor.uuid,
            condition: command.condition,
            conditions: reconciled.conditions,
            effectRevision: reconciled.state.revision,
            commandId: command.commandId,
          }));
        }
        case "condition.reduce": {
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.commandId || command.expectedEffectRevision === undefined) throw new Error("Condition reduction requires command ID and expected effect revision.");
          assertNonNegativeInteger(command.amount, "Condition reduction");
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          const effectStateBefore = structuredClone(state);
          const conditionsBefore = structuredClone(actor.system.conditions ?? []);
          const existing = (actor.system.conditions ?? []).find((value) => value.id === command.conditionId && (value.location ?? undefined) === command.location);
          const reduction = Math.min(existing?.rating ?? 0, command.amount);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          if (reduction > 0) state.manualContributions.push(manualConditionAdjustment(`manual:${command.commandId}`, { id: command.conditionId, ...(command.location ? { location: command.location } : {}) }, -reduction, environment.now(), command.manualSource, environment.user?.().id));
          const reconciled = reconcileActorEffectState(actor, state);
          const painResolution = command.conditionId === "pain"
            ? createPainEffectResolution(actor, effectStateBefore, reconciled, command, environment)
            : undefined;
          if (painResolution) reconciled.state = {
            ...structuredClone(reconciled.state),
            resolutionRecords: [...(reconciled.state.resolutionRecords ?? []), painResolution],
          };
          const resultData = {
            actorUuid: actor.uuid, conditions: reconciled.conditions,
            effectRevision: reconciled.state.revision,
            ...(painResolution ? { resolutionId: painResolution.resolutionId } : {}),
          };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          try {
            await persistReconciledEffectState(actor, reconciled);
            if (painResolution) await indexActorEffectResolution(painResolution, actor.uuid, environment);
          } catch (error) {
            await actor.update({ "system.effects": effectStateBefore, "system.conditions": conditionsBefore }).catch(() => undefined);
            throw error;
          }
          return success(command.type, reconciled.conditions, event(environment, "condition.reduced", {
            actorUuid: actor.uuid,
            conditionId: command.conditionId,
            amount: command.amount,
            ...(command.location === undefined ? {} : { location: command.location }),
            conditions: reconciled.conditions,
            effectRevision: reconciled.state.revision,
            commandId: command.commandId,
          }));
        }
        case "effect.painConsequence.reconcile": {
          const actor = await getActor(environment, command.actorUuid, true);
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          const aggregatePain = (actor.system.conditions ?? []).filter((entry) => entry.id === "pain").reduce((sum, entry) => sum + entry.rating, 0);
          if (aggregatePain !== command.aggregatePainRating) throw new Error("PAIN_AGGREGATE_STALE");
          const evaluation = painConsequenceEvaluation(
            actor.uuid, state.revision, aggregatePain,
            [...injuryContributions(actor), ...state.manualContributions, ...state.anatomyOverrides],
          );
          const sourceRevision = evaluation.traces[0]?.source.sourceRevision;
          if (sourceRevision !== command.aggregatePainSourceRevision
            || evaluation.evaluationId !== command.evaluationId) throw new Error("PAIN_EVALUATION_STALE");
          const derivedId = `derived:pain:helpless:${actor.uuid}`;
          const existed = state.manualContributions.some((entry) => entry.id === derivedId && entry.lifecycle === "active");
          const effectStateBefore = structuredClone(state);
          const conditionsBefore = structuredClone(actor.system.conditions ?? []);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          const reconciled = reconcileActorEffectState(actor, state);
          const now = environment.now();
          const resolutionId = environment.createId();
          const effectReceiptId = `effect-consequence-receipt:${stableRuleDigest([
            command.commandId, command.actorUuid, command.evaluationId,
          ])}`;
          const action = aggregatePain >= 6 ? (existed ? "retained" : "created") : "removed";
          const resultData = {
            actorUuid: actor.uuid, aggregatePain,
            contributionId: derivedId, effectRevision: reconciled.state.revision,
            action, evaluationId: command.evaluationId, resolutionId,
          };
          const consequenceId = evaluation.declaredConsequences[0]?.consequenceId
            ?? `consequence:pain:helpless:${stableRuleDigest([actor.uuid, command.evaluationId])}`;
          const resolution = validateResolutionRecord({
            schemaVersion: 1, resolutionId, revision: 0, domain: "effects",
            status: "completed", commandId: command.commandId, commandType: command.type,
            actingUserId: environment.user!().id, createdAt: now, updatedAt: now,
            actorUuids: [actor.uuid], itemUuids: [],
            sourceRevisions: [{
              documentUuid: actor.uuid, revisionKind: "effect",
              revision: String(command.expectedEffectRevision),
            }],
            contextDigest: evaluation.contextDigest, evaluation,
            inputSnapshot: {
              kind: "effectConsequence", actorUuid: actor.uuid,
              effectRevision: String(command.expectedEffectRevision), consequenceId,
              owningEvaluationId: command.evaluationId, conditionId: "helpless", minimumRating: 1,
            },
            outputSnapshot: {
              kind: "effectConsequence", actorUuid: actor.uuid,
              contributionId: derivedId, action,
              effectRevisionAfter: String(reconciled.state.revision),
            },
            declaredCosts: [], committedCostReceiptIds: [],
            declaredConsequences: evaluation.declaredConsequences,
            appliedConsequenceReceiptIds: [effectReceiptId], eventIds: [],
            receiptIds: [effectReceiptId], links: [],
            auditReasonCode: "consequenceReconcile",
          });
          reconciled.state = {
            ...structuredClone(reconciled.state),
            resolutionRecords: [...(reconciled.state.resolutionRecords ?? []), resolution],
          };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          try {
            await persistReconciledEffectState(actor, reconciled);
            const index = normalizeResolutionIndex(environment.readResolutionIndex!());
            await appendResolutionLocator({
              resolutionId, domain: "effects", status: resolution.status,
              actorUuids: [actor.uuid], documentUuid: actor.uuid,
              recordPath: "system.effectReceipt", updatedAt: now, links: [],
            }, index.revision, environment.readResolutionIndex!, environment.writeResolutionIndex!);
          } catch (error) {
            await actor.update({
              "system.effects": effectStateBefore,
              "system.conditions": conditionsBefore,
            }).catch(() => undefined);
            throw error;
          }
          return success(command.type, resultData, event(environment, "resolution.consequenceApplied", resultData));
        }
        case "effect.contribution.remove": {
          requireGm(environment, "remove an effect contribution");
          const actor = await getActor(environment, command.actorUuid, true);
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state = deactivateManualContribution(state, command.contributionId);
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, contributionIds: [command.contributionId], conditions: reconciled.conditions, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "effect.contributionRemoved", resultData));
        }
        case "effect.reversible.remove": {
          requireGm(environment, "remove reversible effect contributions");
          const actor = await getActor(environment, command.actorUuid, true);
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          const removed = deactivateReversibleConditionContributions(state, command.conditionId, command.location);
          const reconciled = reconcileActorEffectState(actor, removed.state);
          const resultData = { actorUuid: actor.uuid, contributionIds: removed.contributionIds, conditions: reconciled.conditions, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "effect.reversibleRemoved", resultData));
        }
        case "effect.instruction.acknowledge": {
          requireGm(environment, "acknowledge an immediate instruction");
          const actor = await getActor(environment, command.actorUuid, true);
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state = acknowledgeInstruction(state, command.contributionId);
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, contributionId: command.contributionId, instructions: reconciled.state.instructions, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "effect.instructionAcknowledged", resultData));
        }
        case "equipment.setEquipped": {
          const actor = await getActor(environment, command.actorUuid, true);
          const item = getEmbeddedItem(actor, command.itemId, ["weapon", "armor"]);
          if (typeof command.equipped !== "boolean") throw new Error("Equipped state must be a boolean.");
          await item.update({ "system.equipped": command.equipped });
          const data = { actorUuid: actor.uuid, itemId: item.id, itemType: item.type, equipped: command.equipped };
          return success(command.type, data, event(environment, "equipment.equipped", data));
        }
        case "equipment.applyWear": {
          requireGm(environment, "apply direct equipment Wear");
          const actor = await getActor(environment, command.actorUuid, true);
          const item = getEmbeddedItem(actor, command.itemUuid, ["weapon", "armor"]);
          assertNonNegativeInteger(command.amount, "Equipment Wear amount");
          if (command.amount < 1) throw new Error("Equipment Wear amount must be positive.");
          const receipt = existingEquipmentReceipt(item, command.commandId, equipmentCommandHash(command));
          if (receipt) return { ok: true, commandType: command.type, data: structuredClone(receipt.result), events: [] };
          const beforeRevision = equipmentSourceRevision(item);
          if (beforeRevision !== command.expectedItemSourceRevision) throw new Error("ITEM_REVISION_CONFLICT");
          const previousWear = equipmentWearSnapshot(item);
          let data: Record<string, unknown>;
          let changes: Record<string, unknown>;
          if (item.type === "weapon") {
            if (command.location !== undefined) throw new Error("Weapon Wear does not use a Hit Location.");
            assertSupportedWearQualities(item);
            const durability = applyWeaponWear(item.system as WeaponData, command.amount);
            changes = { "system.wear": durability.wear };
            data = { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, itemType: item.type, ...durability };
          } else {
            assertArmorWearAllowed(item);
            const location = requireLocation(command.location, "Armor Wear");
            const durability = applyArmorWear(item.system as ArmorData, location, command.amount);
            changes = { [`system.wearByLocation.${location}`]: durability.wearByLocation[location] };
            data = { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, itemType: item.type, location, ...durability };
          }
          applyEquipmentChangesLocally(item, changes);
          const afterRevision = equipmentSourceRevision(item);
          const commandReceipt = makeEquipmentReceipt(command.commandId, command.type, equipmentCommandHash(command), beforeRevision, afterRevision, previousWear, equipmentWearSnapshot(item), environment.now(), data);
          await item.update({ ...changes, "system.commandReceipts": [...equipmentReceipts(item), commandReceipt] });
          return success(command.type, data, event(environment, "equipment.wearApplied", data));
        }
        case "equipment.setWear": {
          requireGm(environment, "set direct equipment Wear");
          const actor = await getActor(environment, command.actorUuid, true);
          const item = getEmbeddedItem(actor, command.itemUuid, ["weapon", "armor"]);
          assertNonNegativeInteger(command.resultingWear, "Equipment Wear");
          if (!command.reason.trim()) throw new Error("Direct Wear corrections require an audit reason.");
          const receipt = existingEquipmentReceipt(item, command.commandId, equipmentCommandHash(command));
          if (receipt) return { ok: true, commandType: command.type, data: structuredClone(receipt.result), events: [] };
          const beforeRevision = equipmentSourceRevision(item);
          if (beforeRevision !== command.expectedItemSourceRevision) throw new Error("ITEM_REVISION_CONFLICT");
          const previousWear = equipmentWearSnapshot(item);
          let data: Record<string, unknown>;
          let changes: Record<string, unknown>;
          if (item.type === "weapon") {
            if (command.location !== undefined) throw new Error("Weapon Wear does not use a Hit Location.");
            assertSupportedWearQualities(item);
            const durability = setWeaponWear(item.system as WeaponData, command.resultingWear);
            changes = { "system.wear": durability.wear };
            data = { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, itemType: item.type, reason: command.reason, ...durability };
          } else {
            assertArmorWearAllowed(item);
            const location = requireLocation(command.location, "Armor Wear");
            const durability = setArmorWear(item.system as ArmorData, location, command.resultingWear);
            changes = { [`system.wearByLocation.${location}`]: durability.wearByLocation[location] };
            data = { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, itemType: item.type, location, reason: command.reason, ...durability };
          }
          applyEquipmentChangesLocally(item, changes);
          const afterRevision = equipmentSourceRevision(item);
          const commandReceipt = makeEquipmentReceipt(command.commandId, command.type, equipmentCommandHash(command), beforeRevision, afterRevision, previousWear, equipmentWearSnapshot(item), environment.now(), data);
          await item.update({ ...changes, "system.commandReceipts": [...equipmentReceipts(item), commandReceipt] });
          return success(command.type, data, event(environment, "equipment.wearSet", data));
        }
        case "injury.create": {
          const actor = await getActor(environment, command.actorUuid, true);
          if (command.canonicalEntryId) {
            requireGm(environment, "create a canonical Injury");
            if (!command.commandId || command.expectedEffectRevision === undefined || command.damage === undefined) throw new Error("Canonical Injury creation requires command ID, expected effect revision, and Damage.");
            let state = readActorEffectState(actor);
            const prior = findReceipt(state, command.commandId);
            if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
            assertEffectRevision(state, command.expectedEffectRevision);
            const entry = CANONICAL_INJURY_REGISTRY.find((value) => value.id === command.canonicalEntryId);
            if (!entry || entry.damageRank !== Math.min(10, Math.max(1, Math.floor(command.damage)))) throw new Error("Canonical Injury ID does not match the supplied Damage rank.");
            const priorRolls = prior?.rolls ?? [];
            const resolved = resolveInjury(entry.generalLocation, command.damage, { specificLocationRoll: entry.unitsRange[0]!, ...(priorRolls.length ? { quantityRolls: priorRolls } : {}) }, environment.random);
            const rolls = resolved.resolvedEffects?.flatMap((value) => value.roll ? [value.roll.result] : []) ?? [];
            const itemId = prior?.documentId ?? environment.createDocumentId();
            if (!prior) {
              state = withPreparedReceipt(state, command.commandId, command.type, rolls, environment.now(), itemId);
              await actor.update({ "system.effects": structuredClone(state) });
            }
            const injury = injuryDataFromResolved(resolved);
            const existingItem = actor.items.get(itemId);
            const [newlyCreated] = existingItem ? [] : await actor.createEmbeddedDocuments("Item", [{ _id: itemId, name: resolved.name, type: "injury", system: injury }], { keepId: true });
            const created = existingItem ?? newlyCreated;
            if (!created) throw new Error("Foundry did not create the Injury Item.");
            const resultData = { actorUuid: actor.uuid, itemId: created.id, itemUuid: created.uuid, injury };
            const reconciled = reconcileActorEffectState(actor, state, true, { additionalContributions: contributionsFromInjury(created.uuid, injury) });
            reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
            await persistReconciledEffectState(actor, reconciled);
            return success(command.type, resultData, event(environment, "injury.created", { ...resultData, priorEffectRevision: command.expectedEffectRevision, effectRevision: reconciled.state.revision, commandId: command.commandId }));
          }
          if (!command.injury) throw new Error("Legacy Injury creation requires Injury data.");
          const injury = validatedInjury(command.injury);
          if (!command.name?.trim()) throw new Error("Injury name is required.");
          const [created] = await actor.createEmbeddedDocuments("Item", [{
            name: command.name.trim(),
            type: "injury",
            system: injury,
          }]);
          if (!created) throw new Error("Foundry did not create the Injury Item.");
          const data = { actorUuid: actor.uuid, itemId: created.id, itemUuid: created.uuid, injury };
          return success(command.type, data, event(environment, "injury.created", data));
        }
        case "injury.remove": {
          requireGm(environment, "remove an Injury");
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.reason.trim()) throw new Error("Injury removal requires an audit reason.");
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          const item = getEmbeddedItem(actor, command.injuryItemId, ["injury"]);
          const injury = item.system as InjuryData;
          const sourceContributions = contributionsFromInjury(item.uuid, injury);
          const preserved = command.disposition === "preservePermanentEffects" ? sourceContributions.filter((value) => {
            const definition = value.effect.definition;
            return value.lifecycle === "preservedPermanent" || ((definition.type === "anatomy" || definition.type === "quantityLoss") && definition.permanence === "permanent");
          }).map((value) => ({ ...structuredClone(value), id: `preserved:${command.commandId}:${value.effectIndex}`, sourceUuid: `ActorEffect.${actor.uuid}`, sourceType: "manual" as const, lifecycle: "preservedPermanent" as const, reason: command.reason.trim() })) : [];
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state.manualContributions.push(...preserved);
          await actor.update({ "system.effects": structuredClone(state) });
          if (!actor.deleteEmbeddedDocuments) throw new Error("Actor does not support embedded Injury deletion.");
          await actor.deleteEmbeddedDocuments("Item", [item.id], { witchIronEffectCommand: true });
          const resultData = { actorUuid: actor.uuid, injuryItemId: item.id, disposition: command.disposition, preservedContributionIds: preserved.map((value) => value.id) };
          const reconciled = reconcileActorEffectState(actor, state, true, { excludedSourceUuids: [item.uuid] });
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "injury.removed", { ...resultData, reason: command.reason.trim(), priorEffectRevision: command.expectedEffectRevision, effectRevision: reconciled.state.revision, commandId: command.commandId }));
        }
        case "anatomy.correct": {
          requireGm(environment, "correct anatomy");
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.reason.trim()) throw new Error("Anatomy correction requires an audit reason.");
          if (command.effect.definition.type !== "anatomy" && command.effect.definition.type !== "quantityLoss") throw new Error("Anatomy corrections require an anatomy or quantity-loss effect.");
          const authoritativeTargetIds = [...resolveAnatomySelector(HUMANOID_ANATOMY_PROFILE, command.effect.definition.selector)];
          if (!authoritativeTargetIds.length) throw new Error("Anatomy correction selector does not match this anatomy profile.");
          if (command.effect.targetInstanceIds.length && !sameIds(command.effect.targetInstanceIds, authoritativeTargetIds)) {
            throw new Error("Anatomy correction targets do not match the authoritative selector.");
          }
          if (command.effect.definition.type === "quantityLoss") {
            if (command.effect.resolution !== "resolved" || !Number.isInteger(command.effect.resolvedQuantity) || command.effect.resolvedQuantity! < 0) {
              throw new Error("Quantity-loss corrections require a resolved non-negative quantity.");
            }
          }
          const authoritativeEffect = { ...structuredClone(command.effect), targetInstanceIds: authoritativeTargetIds };
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state.anatomyOverrides.push({ id: `override:${command.commandId}`, sourceUuid: `ActorEffect.${actor.uuid}`, sourceType: "override", effectIndex: authoritativeEffect.effectIndex, lifecycle: "active", effect: authoritativeEffect, occurredAt: environment.now(), reason: command.reason.trim() });
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, contributionId: `override:${command.commandId}`, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "anatomy.corrected", { ...resultData, reason: command.reason.trim(), priorEffectRevision: command.expectedEffectRevision, commandId: command.commandId }));
        }
        case "anatomy.reconcile": {
          requireGm(environment, "reconcile anatomy");
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.reason.trim()) throw new Error("Anatomy reconciliation requires an audit reason.");
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "anatomy.reconciled", { ...resultData, reason: command.reason.trim(), priorEffectRevision: command.expectedEffectRevision, commandId: command.commandId }));
        }
      }
      throw new Error(`Unsupported Witch Iron command: ${(command as WitchIronCommand).type}`);
    } catch (error) {
      return {
        ok: false,
        commandType: command.type,
        error: error instanceof Error ? error.message : String(error),
        events: [],
      };
    }
  };
  return executeCommand;
}

function allActorResolutionRecords(actor: FoundryActorDocument): ResolutionRecordV1[] {
  const values = [
    ...((actor.system.effects as any)?.resolutionRecords ?? []),
    ...((actor.system.survival as any)?.resolutionRecords ?? []),
  ];
  return values.flatMap((entry: unknown) => {
    try { return [validateResolutionRecord(entry)]; } catch { return []; }
  });
}

export async function resolveFoundryAreaTargets(
  request: Parameters<NonNullable<import("./combat-workflow.ts").CombatWorkflowEnvironment["resolveAreaTargets"]>>[0],
): Promise<{ center: import("@witch-iron/contracts").AreaCenterSnapshotV1; candidates: readonly import("./combat-exchange-v4.ts").AreaTokenCandidateV1[] }> {
  const scene = await fromUuid(request.center.sceneUuid) as any;
  if (!scene || scene.documentName !== "Scene") throw new Error("The Area center Scene no longer exists.");
  const initiator = await fromUuid(request.initiatorTokenUuid) as any;
  if (!initiator || initiator.documentName !== "Token" || initiator.parent?.uuid !== scene.uuid) throw new Error("The initiator Token is not on the Area Scene.");
  const gridSize = Number(scene.grid?.size ?? (globalThis as any).canvas?.grid?.size ?? 0);
  const gridDistance = Number(scene.grid?.distance ?? (globalThis as any).canvas?.grid?.distance ?? 0);
  if (!(gridSize > 0) || !(gridDistance > 0)) throw new Error("The Scene grid cannot authoritatively measure this Area.");
  const tokenPoint = (token: any) => ({ x: Number(token.x) + Number(token.width ?? 1) * gridSize / 2, y: Number(token.y) + Number(token.height ?? 1) * gridSize / 2 });
  const centerTokenUuid = request.center.kind === "tokenCenter" ? request.center.tokenUuid : undefined;
  const scenePoint = request.center.kind === "scenePoint" ? { x: request.center.x, y: request.center.y } : undefined;
  const centerPoint = centerTokenUuid
    ? (() => { const token = scene.tokens?.get?.(centerTokenUuid) ?? [...(scene.tokens ?? [])].find((entry: any) => entry.uuid === centerTokenUuid); if (!token) throw new Error("The Area center Token no longer exists."); return tokenPoint(token); })()
    : { x: Number(scenePoint!.x), y: Number(scenePoint!.y) };
  if (!Number.isFinite(centerPoint.x) || !Number.isFinite(centerPoint.y) || centerPoint.x < 0 || centerPoint.y < 0 || centerPoint.x > Number(scene.width) || centerPoint.y > Number(scene.height)) throw new Error("The Area center is outside the Scene bounds.");
  const distanceFeet = (a: { x: number; y: number }, b: { x: number; y: number }): number => {
    const activeGrid = (globalThis as any).canvas?.scene?.uuid === scene.uuid ? (globalThis as any).canvas?.grid : undefined;
    const measured = activeGrid?.measurePath?.([a, b])?.distance;
    return Number.isFinite(measured) ? Number(measured) : Math.hypot(a.x - b.x, a.y - b.y) / gridSize * gridDistance;
  };
  const initiatorDistance = distanceFeet(tokenPoint(initiator), centerPoint);
  if (request.maximumRangeFeet !== undefined && initiatorDistance > request.maximumRangeFeet) throw new Error("The Area center is outside the Weapon's authoritative range.");
  const candidates = [...(scene.tokens ?? [])].flatMap((token: any) => {
    const actor = token.actor as FoundryActorDocument | undefined;
    if (!actor || (actor.type !== "descendant" && actor.type !== "npc")) return [];
    const left = Number(token.x); const top = Number(token.y);
    const right = left + Number(token.width ?? 1) * gridSize; const bottom = top + Number(token.height ?? 1) * gridSize;
    const nearest = { x: Math.max(left, Math.min(centerPoint.x, right)), y: Math.max(top, Math.min(centerPoint.y, bottom)) };
    return [{ tokenUuid: String(token.uuid), tokenName: String(token.name), actorUuid: actor.uuid, actorName: actor.name,
      hidden: Boolean(token.hidden), actorKind: normalizeMobState(actor.system.mob, actor.uuid).enabled ? "mob" as const : "individual" as const,
      minimumDistanceFeet: distanceFeet(centerPoint, nearest) }];
  });
  const initiatorElevation = Number(initiator.elevation ?? 0);
  const ambiguousElevation = [...(scene.tokens ?? [])].some((token: any) => {
    const candidate = candidates.find((entry) => entry.tokenUuid === String(token.uuid));
    return candidate && candidate.minimumDistanceFeet <= request.radiusFeet && Number(token.elevation ?? 0) !== initiatorElevation;
  });
  if (ambiguousElevation) throw new Error("This Area cannot resolve Tokens at different elevations automatically; ask the GM.");
  return { center: { ...request.center, x: centerPoint.x, y: centerPoint.y }, candidates };
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function assertCheckRollV2Fields(command: Extract<WitchIronCommand, { type: "check.rollV2" }>): void {
  const allowedFields = new Set([
    "type", "commandId", "previewId", "sourceRevision", "contextDigest",
    "selectedIds", "expectedGrantLedgerRevision", "roll", "reverse",
    "luckModifier", "createChatMessage",
  ]);
  if (Object.keys(command).some((key) => !allowedFields.has(key))) throw new Error("CHECK_ROLL_FIELD_INVALID");
}

function getActorCheckTarget(actor: FoundryActorDocument, statId: ActorCheckStatId | undefined): number {
  if (!statId) throw new Error("Actor Checks require a stat ID.");
  if (actor.type === "npc" || statId === "score") {
    const score = actor.system.stats?.score;
    if (score === undefined) throw new Error(`${actor.name} has no NPC Score.`);
    return score;
  }
  const ability = actor.system.abilities?.[statId];
  if (!ability) throw new Error(`${actor.name} has no ${statId} Ability.`);
  return ability.value;
}

function getFixedTarget(target: number | undefined): number {
  if (target === undefined) throw new Error("A fixed Check requires a target.");
  return target;
}

async function getActor(
  environment: CommandEnvironment,
  uuid: string,
  requireOwnership: boolean,
): Promise<FoundryActorDocument> {
  const actor = await environment.resolveActor(uuid);
  if (!actor || actor.documentName !== "Actor") throw new Error(`Actor not found: ${uuid}`);
  if (requireOwnership && !actorOwnedByEnvironmentUser(actor, environment)) {
    throw new Error(`You do not own ${actor.name}.`);
  }
  return actor;
}

function actorOwnedByEnvironmentUser(
  actor: FoundryActorDocument,
  environment: CommandEnvironment,
): boolean {
  const user = environment.user?.();
  if (!user) return false;
  if (actor.testUserPermission) {
    const foundryUser = typeof game === "undefined" ? undefined : game.users?.get(user.id);
    return actor.testUserPermission(foundryUser ?? user.id, "OWNER");
  }
  return actor.isOwner && (user.isGM || typeof game === "undefined" || game.user?.id === user.id);
}

function getEmbeddedItem(
  actor: FoundryActorDocument,
  itemIdOrUuid: string,
  allowedTypes: readonly string[],
): FoundryItemDocument {
  const uuidId = itemIdOrUuid.split(".").at(-1) ?? itemIdOrUuid;
  const direct = actor.items.get(itemIdOrUuid) ?? actor.items.get(uuidId);
  const candidates = [...actor.items].map((entry) => (
    Array.isArray(entry) ? entry[1] : entry
  )) as FoundryItemDocument[];
  const item = direct ?? candidates.find((candidate) => (
    candidate.uuid === itemIdOrUuid || candidate.id === itemIdOrUuid
  ));
  if (!item) throw new Error(`Embedded Item not found on ${actor.name}: ${itemIdOrUuid}`);
  if (item.parent !== actor) throw new Error(`Item ${itemIdOrUuid} does not belong to ${actor.name}.`);
  if (!allowedTypes.includes(item.type)) {
    throw new Error(`Item ${itemIdOrUuid} must be ${allowedTypes.join(" or ")}; received ${item.type}.`);
  }
  return item;
}

function assertSupportedWearQualities(item: FoundryItemDocument): void {
  if ((item.system.traitIds ?? []).includes("meteoric-iron")) throw new Error(`${item.name} is Meteoric Iron and cannot gain Wear.`);
  const unsupported = unsupportedWeaponQualityIds((item.system as WeaponData).traitIds ?? []);
  if (unsupported.length) throw new Error(`Unsupported Weapon qualities: ${unsupported.join(", ")}.`);
}

function assertArmorWearAllowed(item: FoundryItemDocument): void {
  if ((item.system.traitIds ?? []).includes("meteoric-iron")) throw new Error(`${item.name} is Meteoric Iron and cannot gain Wear.`);
  if ((item.system.traitIds ?? []).some((id: string) => id === "scaled" || id.startsWith("scaled:"))) throw new Error(`${item.name} is Scaled and cannot use Battle Wear.`);
}

export function equipmentSourceRevision(item: FoundryItemDocument): string {
  const mechanical = structuredClone(item.system) as Record<string, unknown>;
  delete mechanical.commandReceipts;
  return stableHash({ itemUuid: item.uuid, type: item.type, system: mechanical });
}

function equipmentCommandHash(command: Extract<WitchIronCommand, { type: "equipment.applyWear" | "equipment.setWear" }>): string {
  return stableHash(command);
}

function equipmentReceipts(item: FoundryItemDocument): EquipmentCommandReceiptV1[] {
  return Array.isArray(item.system.commandReceipts) ? structuredClone(item.system.commandReceipts) : [];
}

function existingEquipmentReceipt(item: FoundryItemDocument, commandId: string, commandHash: string): EquipmentCommandReceiptV1 | undefined {
  const receipt = equipmentReceipts(item).find((candidate) => candidate.commandId === commandId);
  if (receipt && receipt.commandHash !== commandHash) throw new Error("COMMAND_ID_REUSE_CONFLICT");
  return receipt?.state === "applied" ? receipt : undefined;
}

function equipmentWearSnapshot(item: FoundryItemDocument): number | Record<HitLocation, number> {
  return item.type === "weapon"
    ? Number(item.system.wear ?? 0)
    : structuredClone(item.system.wearByLocation ?? Object.fromEntries(HIT_LOCATIONS.map((location) => [location, 0])));
}

function applyEquipmentChangesLocally(item: FoundryItemDocument, changes: Record<string, unknown>): void {
  for (const [path, value] of Object.entries(changes)) {
    if (path === "system.wear") item.system.wear = value;
    else if (path.startsWith("system.wearByLocation.")) {
      const location = path.slice("system.wearByLocation.".length);
      item.system.wearByLocation ??= {};
      item.system.wearByLocation[location] = value;
    }
  }
}

function makeEquipmentReceipt(
  commandId: string,
  commandType: EquipmentCommandReceiptV1["commandType"],
  commandHash: string,
  itemSourceRevisionBefore: string,
  itemSourceRevisionAfter: string,
  previousWear: number | Record<HitLocation, number>,
  resultingWear: number | Record<HitLocation, number>,
  createdAt: number,
  result: Record<string, unknown>,
): EquipmentCommandReceiptV1 {
  return {
    schemaVersion: 1, commandId, commandHash, commandType, state: "applied",
    itemSourceRevisionBefore, itemSourceRevisionAfter, previousWear, resultingWear,
    createdAt, result: structuredClone(result),
  };
}

function stableHash(value: unknown): string {
  const input = stableStringify(value);
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function commandReceiptId(command: WitchIronCommand): string {
  return `command-receipt-${stableHash(command).replace(":", "-")}`;
}

function createPainEffectResolution(
  actor: FoundryActorDocument,
  before: ActorEffectState,
  reconciled: ReconciledEffectState,
  command: Extract<WitchIronCommand, { type: "condition.apply" | "condition.reduce" }>,
  environment: CommandEnvironment,
): ResolutionRecordV1 {
  const aggregatePain = reconciled.conditions
    .filter((entry) => entry.id === "pain")
    .reduce((sum, entry) => sum + entry.rating, 0);
  const evaluation = painConsequenceEvaluation(
    actor.uuid, reconciled.state.revision, aggregatePain,
    [...injuryContributions(actor), ...reconciled.state.manualContributions, ...reconciled.state.anatomyOverrides],
  );
  const derivedId = `derived:pain:helpless:${actor.uuid}`;
  const existed = before.manualContributions.some((entry) => entry.id === derivedId && entry.lifecycle === "active");
  const exists = reconciled.state.manualContributions.some((entry) => entry.id === derivedId && entry.lifecycle === "active");
  const action = exists ? (existed ? "retained" : "created") : "removed";
  const now = environment.now();
  const resolutionId = environment.createId();
  const receiptId = `effect-consequence-receipt:${stableRuleDigest([
    command.commandId, actor.uuid, evaluation.evaluationId,
  ])}`;
  const consequenceId = evaluation.declaredConsequences[0]?.consequenceId
    ?? `consequence:pain:helpless:${stableRuleDigest([actor.uuid, evaluation.evaluationId])}`;
  return validateResolutionRecord({
    schemaVersion: 1, resolutionId, revision: 0, domain: "effects",
    status: "completed", commandId: command.commandId!, commandType: command.type,
    actingUserId: environment.user!().id, createdAt: now, updatedAt: now,
    actorUuids: [actor.uuid], itemUuids: [],
    sourceRevisions: [{
      documentUuid: actor.uuid, revisionKind: "effect", revision: String(before.revision),
    }],
    contextDigest: evaluation.contextDigest, evaluation,
    inputSnapshot: {
      kind: "effectConsequence", actorUuid: actor.uuid,
      effectRevision: String(before.revision), consequenceId,
      owningEvaluationId: evaluation.evaluationId, conditionId: "helpless", minimumRating: 1,
    },
    outputSnapshot: {
      kind: "effectConsequence", actorUuid: actor.uuid, contributionId: derivedId,
      action, effectRevisionAfter: String(reconciled.state.revision),
    },
    declaredCosts: [], committedCostReceiptIds: [],
    declaredConsequences: evaluation.declaredConsequences,
    appliedConsequenceReceiptIds: [receiptId], eventIds: [], receiptIds: [receiptId],
    links: [], auditReasonCode: "consequenceReconcile",
  });
}

async function indexActorEffectResolution(
  record: ResolutionRecordV1,
  actorUuid: string,
  environment: CommandEnvironment,
): Promise<void> {
  const index = normalizeResolutionIndex(environment.readResolutionIndex!());
  if (index.locators.some((entry) => entry.resolutionId === record.resolutionId)) return;
  await appendResolutionLocator({
    resolutionId: record.resolutionId, domain: "effects", status: record.status,
    actorUuids: [actorUuid], documentUuid: actorUuid,
    recordPath: "system.effectReceipt", updatedAt: record.updatedAt, links: [],
  }, index.revision, environment.readResolutionIndex!, environment.writeResolutionIndex!);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function requireLocation(location: HitLocation | undefined, label: string): HitLocation {
  if (location === undefined) throw new Error(`${label} requires a Hit Location.`);
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
  return location;
}

function validatedInjury(source: NonNullable<Extract<WitchIronCommand, { type: "injury.create" }>["injury"]>): InjuryData {
  if (source.schemaVersion !== undefined && source.schemaVersion !== 1 && source.schemaVersion !== INJURY_SCHEMA_VERSION) {
    throw new Error(`Unsupported Injury schema version: ${source.schemaVersion}`);
  }
  requireLocation(source.generalLocation, "Injury");
  assertNonNegativeInteger(source.damage, "Injury Damage");
  assertNonNegativeInteger(source.treatmentDifficulty, "Injury treatment Difficulty");
  if (source.afterCareDifficulty !== undefined) assertNonNegativeInteger(source.afterCareDifficulty, "Injury After Care Difficulty");
  if (typeof source.stabilized !== "boolean" || typeof source.treated !== "boolean") {
    throw new Error("Injury treatment state must use boolean values.");
  }
  if (!(["deflected", "minor", "major", "severe"] as const).includes(source.severity)) {
    throw new Error(`Unknown Injury severity: ${source.severity}`);
  }
  const specificLocationId = source.specificLocationId.trim();
  if (!specificLocationId) throw new Error("Injury specific Location ID is required.");
  return {
    ...source,
    schemaVersion: INJURY_SCHEMA_VERSION,
    canonicalEntryId: source.canonicalEntryId ?? null,
    targetId: source.targetId ?? null,
    resolvedEffects: structuredClone(source.resolvedEffects ?? []),
    treatment: structuredClone(source.treatment ?? { requirement: "none" }),
    specificLocationId,
    specificLocationLabel: source.specificLocationLabel.trim(),
    description: source.description.trim(),
    effect: source.effect.trim(),
    treatmentType: source.treatmentType.trim(),
    treatmentProcedure: source.treatmentProcedure?.trim() ?? "",
    failedTreatment: source.failedTreatment?.trim() ?? "",
    afterCare: source.afterCare?.trim() ?? "",
    afterCareDifficulty: source.afterCareDifficulty ?? 0,
    failedAfterCare: source.failedAfterCare?.trim() ?? "",
    appliedConditions: normalizeConditions(source.appliedConditions),
  };
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer; received ${value}`);
  }
}

function requireGm(environment: CommandEnvironment, action: string): void {
  if (!environment.user?.().isGM) throw new Error(`Only a GM may ${action}.`);
}

function injuryDataFromResolved(injury: ResolvedInjury): InjuryData {
  return {
    schemaVersion: INJURY_SCHEMA_VERSION,
    canonicalEntryId: injury.canonicalEntryId ?? null,
    targetId: injury.targetId ?? null,
    generalLocation: injury.generalLocation,
    specificLocationId: injury.specificLocationId,
    specificLocationLabel: injury.specificLocationLabel,
    damage: injury.damage,
    severity: injury.severity,
    description: injury.description,
    effect: injury.effect,
    appliedConditions: injury.appliedConditions.map((value) => ({ ...value })),
    treatmentType: injury.treatmentType,
    treatmentDifficulty: injury.treatmentDifficulty,
    treatmentProcedure: injury.treatmentProcedure ?? "",
    failedTreatment: injury.failedTreatment ?? "",
    afterCare: injury.afterCare ?? "",
    afterCareDifficulty: injury.afterCareDifficulty ?? 0,
    failedAfterCare: injury.failedAfterCare ?? "",
    stabilized: false,
    treated: false,
    resolvedEffects: structuredClone(injury.resolvedEffects ?? []),
    treatment: structuredClone(injury.treatment ?? { requirement: "none" }),
  };
}

function event(
  environment: CommandEnvironment,
  type: string,
  payload: Record<string, unknown>,
): WitchIronEvent {
  const value = freezeDeep({
    id: environment.createId(),
    type,
    timestamp: environment.now(),
    contractVersion: WITCH_IRON_API_VERSION,
    payload,
  });
  environment.emit(value);
  return value;
}

async function executeCheckCorrection(
  command: Extract<WitchIronCommand, { type: "check.correct" | "check.resetOriginal" }>,
  environment: CommandEnvironment,
): Promise<CommandResult> {
  const priorCommand = await environment.findResolutionByCommandId!(command.commandId);
  if (priorCommand) {
    const record = validateResolutionRecord(priorCommand.record);
    if (!record.receiptIds.includes(commandReceiptId(command))) throw new Error("COMMAND_ID_REUSE_CONFLICT");
    await ensureResolutionIndexed(record, priorCommand.documentUuid, environment);
    return { ok: true, commandType: command.type, data: record, events: [] };
  }
  const lookupId = command.type === "check.correct" ? command.originalResolutionId : command.currentResolutionId;
  const located = await environment.findResolution!(lookupId);
  if (!located) throw new Error("CHECK_RESOLUTION_NOT_FOUND");
  const current = validateResolutionRecord(located.record);
  if (current.domain !== "check" || current.inputSnapshot.kind !== "check" || current.outputSnapshot?.kind !== "check") throw new Error("CHECK_RESOLUTION_INVALID");
  if (current.revision !== command.expectedResolutionRevision) throw new Error("RESOLUTION_REVISION_STALE");
  const resolutionIndex = normalizeResolutionIndex(environment.readResolutionIndex!());
  const hasCommittedDependentCost = resolutionIndex.locators.some((locator) =>
    locator.links.some((link) => link.relation === "consumed" && link.resolutionId === current.resolutionId)
    && locator.links.some((link) => link.relation === "committedCost"));
  if (current.committedCostReceiptIds.length || hasCommittedDependentCost) {
    throw new Error("CORRECTION_COMMITTED_COST_REQUIRES_COMPENSATION");
  }
  const actor = await getActor(environment, current.inputSnapshot.actorUuid, true);
  assertCurrentResolutionSources(actor, current);
  const user = environment.user!();
  let input = structuredClone(current.inputSnapshot);
  let output = structuredClone(current.outputSnapshot);
  let evaluation = current.evaluation ? structuredClone(current.evaluation) : undefined;
  let auditReasonCode: ResolutionRecordV1["auditReasonCode"] = "userCorrection";
  let luckBefore: number | undefined;
  let luckAfter: number | undefined;
  let selectedGrantId: string | undefined;

  if (command.type === "check.resetOriginal") {
    const originalLocated = await environment.findResolution!(command.originalResolutionId);
    if (!originalLocated) throw new Error("CHECK_ORIGINAL_NOT_FOUND");
    const original = validateResolutionRecord(originalLocated.record);
    if (original.domain !== "check" || original.inputSnapshot.kind !== "check" || original.outputSnapshot?.kind !== "check"
      || !sameIds(original.actorUuids, current.actorUuids)) throw new Error("CHECK_ORIGINAL_MISMATCH");
    input = structuredClone(original.inputSnapshot);
    output = structuredClone(original.outputSnapshot);
    evaluation = original.evaluation ? structuredClone(original.evaluation) : undefined;
    auditReasonCode = "resetOriginal";
    const luck = actor.system.luck;
    const currentLuck = Math.abs(current.inputSnapshot.luckModifier);
    const originalLuck = Math.abs(original.inputSnapshot.luckModifier);
    if (currentLuck !== originalLuck) {
      if (!luck) throw new Error("CHECK_LUCK_UNAVAILABLE");
      luckBefore = Number(luck.value);
      luckAfter = luckBefore + currentLuck - originalLuck;
      if (luckAfter < 0 || luckAfter > Number(luck.max)) throw new Error("CHECK_LUCK_REFUND_INVALID");
    }
  } else {
    if (command.note !== undefined) validateNote(command.note);
    const correction = command.correction;
    if (["roll", "targetGrant", "hitsGrant"].includes(correction.kind) && !user.isGM && correction.kind === "roll") throw new Error("GM_CORRECTION_REQUIRED");
    let target = output.modifiedTarget;
    let hitModifier = output.outcome === "success" || output.outcome === "critical" ? output.hits - output.naturalHits : 0;
    let roll: number | undefined = output.originalRoll;
    let reverse = input.reverse;
    let luckModifier = input.luckModifier;
    if (correction.kind === "roll") roll = correction.roll;
    if (correction.kind === "reroll") roll = undefined;
    if (correction.kind === "reverse") reverse = correction.enabled;
    if (correction.kind === "luck") {
      if (!Number.isSafeInteger(correction.amount) || correction.amount < -100 || correction.amount > 100) throw new Error("CHECK_LUCK_INVALID");
      const luck = actor.system.luck;
      if (!luck) throw new Error("CHECK_LUCK_UNAVAILABLE");
      luckBefore = Number(luck.value);
      luckAfter = luckBefore + Math.abs(luckModifier) - Math.abs(correction.amount);
      if (luckAfter < 0 || luckAfter > Number(luck.max)) throw new Error("CHECK_LUCK_INSUFFICIENT");
      luckModifier = correction.amount;
    }
    if (correction.kind === "targetGrant" || correction.kind === "hitsGrant") {
      const ledger = normalizeSituationalGrantLedger(environment.readSituationalGrants!());
      const grant = ledger.grants.find((entry) => entry.grantId === correction.situationalGrantId);
      if (!grant || grant.status !== "active" || grant.actorUuid !== actor.uuid || !grant.actionIds.includes(input.actionId)) throw new Error("SITUATIONAL_GRANT_NOT_APPLICABLE");
      if (!user.isGM && grant.visibility === "gmOnly") throw new Error("SITUATIONAL_GRANT_NOT_VISIBLE");
      if (correction.kind === "targetGrant") target += grant.targetDelta;
      else hitModifier += grant.hitsDelta;
      evaluation = appendCorrectionGrantTrace(evaluation, grant, correction.kind);
      selectedGrantId = grant.grantId;
    }
    const result = resolveCheck({ target, ...(roll === undefined ? {} : { roll }), reverse, luckModifier, hitModifier }, environment.random);
    input = { ...input, originalRollIntent: roll === undefined ? "system" : "manual", reverse, luckModifier };
    output = {
      kind: "check", target: output.target, modifiedTarget: result.modifiedTarget,
      originalRoll: result.originalRoll, roll: result.roll, reversed: result.reversed,
      naturalHits: result.naturalHits, hits: result.hits, outcome: result.outcome,
      evaluationId: evaluation?.evaluationId ?? output.evaluationId,
    };
    auditReasonCode = user.isGM ? "gmCorrection" : command.reasonCode === "resetOriginal" ? "resetOriginal" : "userCorrection";
  }

  if (evaluation) {
    const correctionDigest = `rules-${stableRuleDigest({
      priorContextDigest: current.contextDigest ?? evaluation.contextDigest,
      commandType: command.type,
      commandId: command.commandId,
    })}`;
    evaluation = freezeDeep({
      ...structuredClone(evaluation),
      evaluationId: `evaluation:${stableRuleDigest([evaluation.evaluationId, correctionDigest])}`,
      contextDigest: correctionDigest,
    });
    output = { ...output, evaluationId: evaluation.evaluationId };
  }

  const now = environment.now();
  const resolutionId = environment.createId();
  const relation = command.type === "check.resetOriginal" ? "amended" as const : "corrected" as const;
  const createdEvent = event(environment, command.type === "check.resetOriginal" ? "resolution.amended" : "resolution.corrected", {
    resolutionId, priorResolutionId: current.resolutionId, originalResolutionId: command.originalResolutionId,
  });
  let record = validateResolutionRecord({
    ...structuredClone(current), resolutionId, revision: 0, status: current.status,
    commandId: command.commandId, commandType: command.type, actingUserId: user.id,
    createdAt: now, updatedAt: now, inputSnapshot: input, outputSnapshot: output,
    ...(evaluation ? { evaluation, contextDigest: evaluation.contextDigest } : {}),
    eventIds: [createdEvent.id],
    receiptIds: [commandReceiptId(command)],
    links: [
      { relation, resolutionId: current.resolutionId },
      { relation: "superseded", resolutionId: current.resolutionId },
      ...(command.originalResolutionId !== current.resolutionId ? [{ relation: "originated" as const, resolutionId: command.originalResolutionId }] : []),
    ],
    auditReasonCode, ...(command.note ? { note: command.note } : {}),
  });
  const ledgerBefore = normalizeSituationalGrantLedger(environment.readSituationalGrants!());
  let grantLedgerChanged = false;
  if (luckAfter !== undefined) await actor.update({ "system.luck.value": luckAfter });
  try {
    if (selectedGrantId) {
      const consumed = await consumeOneUseGrants(
        ledgerBefore, [selectedGrantId], command.commandId, now,
        environment.createId, environment.writeSituationalGrants!,
      );
      grantLedgerChanged = consumed.revision !== ledgerBefore.revision;
      const consumedReceiptIds = consumed.receiptIds.filter((id) => !ledgerBefore.receiptIds.includes(id));
      if (consumedReceiptIds.length) {
        record = validateResolutionRecord({
          ...structuredClone(record),
          receiptIds: [...record.receiptIds, ...consumedReceiptIds],
          links: [
            ...record.links,
            ...consumedReceiptIds.map((receiptId) => ({
              relation: "consumed" as const, resolutionId, receiptId,
            })),
          ],
        });
      }
    }
    const documentUuid = await environment.persistResolution!(record, renderResolutionCard(record));
    const index = normalizeResolutionIndex(environment.readResolutionIndex!());
    await appendResolutionLocator({
      resolutionId, domain: "check", status: record.status, actorUuids: [...record.actorUuids],
      documentUuid, recordPath: "flags.witch-iron.resolution", updatedAt: now,
      links: record.links.map(({ relation: linkRelation, resolutionId: linkedId }) => ({ relation: linkRelation, resolutionId: linkedId })),
    }, index.revision, environment.readResolutionIndex!, environment.writeResolutionIndex!);
  } catch (error) {
    if (luckBefore !== undefined) await actor.update({ "system.luck.value": luckBefore });
    if (grantLedgerChanged) await environment.writeSituationalGrants!(ledgerBefore);
    throw error;
  }
  return { ok: true, commandType: command.type, data: record, events: [createdEvent] };
}

async function executeResolutionCommand(
  command: Extract<WitchIronCommand, { type: `resolution.${string}` }>,
  environment: CommandEnvironment,
): Promise<CommandResult> {
  const priorCommand = await environment.findResolutionByCommandId!(command.commandId);
  if (priorCommand) {
    const record = validateResolutionRecord(priorCommand.record);
    if (!record.receiptIds.includes(commandReceiptId(command))) throw new Error("COMMAND_ID_REUSE_CONFLICT");
    await ensureResolutionIndexed(record, priorCommand.documentUuid, environment);
    return { ok: true, commandType: command.type, data: record, events: [] };
  }
  const located = await environment.findResolution!(command.resolutionId);
  if (!located) throw new Error("RESOLUTION_NOT_FOUND");
  const source = validateResolutionRecord(located.record);
  if (source.revision !== command.expectedResolutionRevision) throw new Error("RESOLUTION_REVISION_STALE");
  const user = environment.user?.();
  if (!user) throw new Error("RESOLUTION_PERMISSION_DENIED");
  if (command.type === "resolution.inverse.execute") {
    requireGm(environment, "execute a resolution inverse");
    const eligibility = inverseEligibility(source);
    if (!eligibility.eligible) throw new Error(`RESOLUTION_INVERSE_INELIGIBLE:${eligibility.reasonCode}`);
    throw new Error("RESOLUTION_INVERSE_DOMAIN_PLAN_REQUIRED");
  }
  if (command.type === "resolution.correct") {
    requireGm(environment, "correct a resolution");
    validateResolutionChangeReason(command.reasonCode);
    const index = normalizeResolutionIndex(environment.readResolutionIndex!());
    if (index.locators.some((locator) => locator.resolutionId !== source.resolutionId
      && locator.links.some((link) => link.relation === "superseded" && link.resolutionId === source.resolutionId))) {
      throw new Error("RESOLUTION_ALREADY_SUPERSEDED");
    }
    const replacementLocated = await environment.findResolution!(command.replacementResolutionId);
    if (!replacementLocated) throw new Error("RESOLUTION_REPLACEMENT_NOT_FOUND");
    const replacement = validateResolutionRecord(replacementLocated.record);
    if (replacement.status !== "completed" || replacement.domain !== source.domain || !sameIds([...replacement.actorUuids].sort(), [...source.actorUuids].sort())) {
      throw new Error("RESOLUTION_REPLACEMENT_MISMATCH");
    }
  }
  if (command.type === "resolution.amend" && !user.isGM
    && !await canViewResolution(source, environment)) {
    throw new Error("RESOLUTION_PERMISSION_DENIED");
  }
  if (command.type === "resolution.amend" && command.amendment.kind === "auditAnnotation") {
    validateResolutionChangeReason(command.amendment.reasonCode);
    if (command.amendment.note !== undefined) validateNote(command.amendment.note);
  }
  if (command.type === "resolution.amend" && command.amendment.kind === "linkExistingResolution") {
    const relatedLocated = await environment.findResolution!(command.amendment.relatedResolutionId);
    if (!relatedLocated) throw new Error("RESOLUTION_RELATED_NOT_FOUND");
    const related = validateResolutionRecord(relatedLocated.record);
    if (!user.isGM && !await canViewResolution(related, environment)) throw new Error("RESOLUTION_PERMISSION_DENIED");
  }
  if (command.type === "resolution.correct" && command.note !== undefined) validateNote(command.note);
  const now = environment.now();
  const resolutionId = environment.createId();
  const relation = command.type === "resolution.correct" ? "corrected" as const : "amended" as const;
  const eventType = command.type === "resolution.correct" ? "resolution.corrected" : "resolution.amended";
  const createdEvent = event(environment, eventType, { resolutionId, sourceResolutionId: source.resolutionId });
  const links = command.type === "resolution.correct"
    ? [{ relation, resolutionId: source.resolutionId }, { relation: "superseded" as const, resolutionId: source.resolutionId }, { relation: "corrected" as const, resolutionId: command.replacementResolutionId }]
    : command.amendment.kind === "linkExistingResolution"
      ? [{ relation: command.amendment.relation, resolutionId: command.amendment.relatedResolutionId }, { relation, resolutionId: source.resolutionId }]
      : [{ relation, resolutionId: source.resolutionId }];
  const record = validateResolutionRecord({
    ...structuredClone(source), resolutionId, revision: 0, status: "completed",
    commandId: command.commandId, commandType: command.type, actingUserId: environment.user!().id,
    createdAt: now, updatedAt: now, eventIds: [createdEvent.id],
    receiptIds: [commandReceiptId(command)],
    links, auditReasonCode: command.type === "resolution.correct"
      ? "gmCorrection" : "userCorrection",
    ...(command.type === "resolution.correct" && command.note ? { note: command.note }
      : command.type === "resolution.amend" && command.amendment.kind === "auditAnnotation" && command.amendment.note
        ? { note: command.amendment.note } : {}),
  });
  const documentUuid = await environment.persistResolution!(record, renderResolutionCard(record));
  const index = normalizeResolutionIndex(environment.readResolutionIndex!());
  await appendResolutionLocator({
    resolutionId, domain: record.domain, status: record.status, actorUuids: [...record.actorUuids],
    documentUuid, recordPath: "flags.witch-iron.resolution", updatedAt: now,
    links: links.map(({ relation: linkRelation, resolutionId: linkedId }) => ({ relation: linkRelation, resolutionId: linkedId })),
  }, index.revision, environment.readResolutionIndex!, environment.writeResolutionIndex!);
  return { ok: true, commandType: command.type, data: record, events: [createdEvent] };
}

async function canViewResolution(
  record: ResolutionRecordV1,
  environment: CommandEnvironment,
): Promise<boolean> {
  for (const actorUuid of record.actorUuids) {
    const actor = await environment.resolveActor(actorUuid);
    if (actor?.documentName === "Actor" && actorOwnedByEnvironmentUser(actor, environment)) return true;
  }
  return false;
}

async function findResolutionDefault(resolutionId: string): Promise<{ record: ResolutionRecordV1; documentUuid: string } | undefined> {
  for (const message of game.messages ?? []) {
    const record = (message as any).flags?.["witch-iron"]?.resolution
      ?? (message as any).flags?.witchIron?.resolution;
    if (record?.resolutionId === resolutionId) return { record: validateResolutionRecord(record), documentUuid: message.uuid };
    const workflowRecords = (message as any).flags?.witchIron?.combatWorkflow?.resolutionRecords;
    if (Array.isArray(workflowRecords)) {
      const workflowRecord = workflowRecords.find((entry: ResolutionRecordV1) => entry?.resolutionId === resolutionId);
      if (workflowRecord) return { record: validateResolutionRecord(workflowRecord), documentUuid: message.uuid };
    }
  }
  for (const actor of game.actors ?? []) {
    const effectRecords = (actor as any).system?.effects?.resolutionRecords;
    if (!Array.isArray(effectRecords)) continue;
    const effectRecord = effectRecords.find((entry: ResolutionRecordV1) => entry?.resolutionId === resolutionId);
    if (effectRecord) return { record: validateResolutionRecord(effectRecord), documentUuid: actor.uuid };
  }
  const medical = normalizeMedicalState(environmentMedicalSetting());
  for (const treatment of medical.treatmentCases) {
    const record = treatment.resolutionRecords?.find((entry) => entry.resolutionId === resolutionId);
    if (record) return {
      record: validateResolutionRecord(record),
      documentUuid: `Setting.witch-iron.medicalState.Case.${treatment.caseId}`,
    };
  }
  return undefined;
}

async function findResolutionByCommandIdDefault(commandId: string): Promise<{ record: ResolutionRecordV1; documentUuid: string } | undefined> {
  for (const message of game.messages ?? []) {
    const record = (message as any).flags?.["witch-iron"]?.resolution
      ?? (message as any).flags?.witchIron?.resolution;
    if (record?.commandId === commandId) return { record: validateResolutionRecord(record), documentUuid: message.uuid };
    const workflowRecords = (message as any).flags?.witchIron?.combatWorkflow?.resolutionRecords;
    if (Array.isArray(workflowRecords)) {
      const workflowRecord = workflowRecords.find((entry: ResolutionRecordV1) => entry?.commandId === commandId);
      if (workflowRecord) return { record: validateResolutionRecord(workflowRecord), documentUuid: message.uuid };
    }
  }
  for (const actor of game.actors ?? []) {
    const effectRecords = (actor as any).system?.effects?.resolutionRecords;
    if (!Array.isArray(effectRecords)) continue;
    const effectRecord = effectRecords.find((entry: ResolutionRecordV1) => entry?.commandId === commandId);
    if (effectRecord) return { record: validateResolutionRecord(effectRecord), documentUuid: actor.uuid };
  }
  const medical = normalizeMedicalState(environmentMedicalSetting());
  for (const treatment of medical.treatmentCases) {
    const record = treatment.resolutionRecords?.find((entry) => entry.commandId === commandId);
    if (record) return {
      record: validateResolutionRecord(record),
      documentUuid: `Setting.witch-iron.medicalState.Case.${treatment.caseId}`,
    };
  }
  return undefined;
}

function environmentMedicalSetting(): unknown {
  return game.settings.get("witch-iron", MEDICAL_SETTING);
}

function sameCheckRollCommand(
  record: ResolutionRecordV1,
  command: Extract<WitchIronCommand, { type: "check.rollV2" }>,
): boolean {
  if (record.domain !== "check" || record.commandType !== "check.rollV2"
    || record.inputSnapshot.kind !== "check" || record.outputSnapshot?.kind !== "check") return false;
  const input = record.inputSnapshot;
  return input.previewId === command.previewId
    && input.contextDigest === command.contextDigest
    && stableStringify([...input.selectedIds].sort()) === stableStringify([...command.selectedIds].sort())
    && input.reverse === (command.reverse === true)
    && input.luckModifier === (command.luckModifier ?? 0)
    && (command.roll === undefined
      ? input.originalRollIntent === "system"
      : input.originalRollIntent === "manual" && record.outputSnapshot.originalRoll === command.roll);
}

function assertCurrentResolutionSources(actor: FoundryActorDocument, record: ResolutionRecordV1): void {
  for (const source of record.sourceRevisions) {
    if (source.revisionKind === "actor") {
      const actual = `actor-${stableRuleDigest([
        actor.uuid, actor.system.conditions ?? [], actor.system.effects ?? null, actor.system.inventory ?? null,
      ])}`;
      if (source.documentUuid !== actor.uuid || source.revision !== actual) throw new Error("RESOLUTION_SOURCE_REVISION_STALE");
      continue;
    }
    if (source.revisionKind === "item") {
      const item = [...actor.items].find((entry) => entry.uuid === source.documentUuid);
      if (!item) throw new Error("RESOLUTION_SOURCE_REVISION_STALE");
      const actual = /^-?\d+$/.test(source.revision)
        ? String(item.system.revision ?? 0)
        : `item-${stableRuleDigest([
          item.uuid, item.system.catalogId, item.system.quantity, item.system.inventoryLocation,
          item.system.equipped, item.system.configurationStatus, item.system.traitIds,
        ])}`;
      if (source.revision !== actual) throw new Error("RESOLUTION_SOURCE_REVISION_STALE");
      continue;
    }
    throw new Error("RESOLUTION_SOURCE_REVISION_STALE");
  }
}

async function ensureResolutionIndexed(
  record: ResolutionRecordV1,
  documentUuid: string,
  environment: CommandEnvironment,
): Promise<void> {
  const index = normalizeResolutionIndex(environment.readResolutionIndex!());
  if (index.locators.some((entry) => entry.resolutionId === record.resolutionId)) return;
  await appendResolutionLocator({
    resolutionId: record.resolutionId, domain: record.domain, status: record.status,
    actorUuids: [...record.actorUuids], documentUuid,
    recordPath: "flags.witch-iron.resolution", updatedAt: record.updatedAt,
    links: record.links.map(({ relation, resolutionId }) => ({ relation, resolutionId })),
  }, index.revision, environment.readResolutionIndex!, environment.writeResolutionIndex!);
}

async function persistResolutionDefault(record: ResolutionRecordV1, content: string): Promise<string> {
  const message = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker(),
    content,
    flags: { "witch-iron": { type: "resolution", resolution: structuredClone(record) } },
  });
  return message.uuid;
}

function renderResolutionCard(record: ResolutionRecordV1): string {
  const output = record.outputSnapshot?.kind === "check" ? record.outputSnapshot : undefined;
  const traces = record.evaluation?.traces ?? [];
  return `<article class="witch-iron chat-card resolution-card" data-resolution-id="${escapeHtml(record.resolutionId)}">
    <header><strong>${record.status === "provisional" ? "Provisional " : ""}Check Resolution</strong></header>
    ${output ? `<dl><dt>Roll</dt><dd>${output.roll}</dd><dt>Target</dt><dd>${output.modifiedTarget}%</dd><dt>Hits</dt><dd>${signedNumber(output.hits)}</dd><dt>Outcome</dt><dd>${escapeHtml(output.outcome)}</dd></dl>` : ""}
    <details class="wi-rule-traces"><summary>Rule contributions</summary><ul>
      ${traces.map((trace) => `<li aria-label="${escapeHtml(`${trace.state} ${trace.source.label} ${trace.numericContribution ?? 0}`)}"><strong>${escapeHtml(trace.source.label)}</strong> · ${escapeHtml(trace.state)}${trace.numericContribution === undefined ? "" : ` · ${signedNumber(trace.numericContribution)}`}</li>`).join("") || "<li>No declarative contributions</li>"}
    </ul></details>
  </article>`;
}

function appendCorrectionGrantTrace(
  evaluation: ResolutionRecordV1["evaluation"],
  grant: import("@witch-iron/contracts").SituationalModifierGrantV1,
  kind: "targetGrant" | "hitsGrant",
): ResolutionRecordV1["evaluation"] {
  if (!evaluation) return undefined;
  const next = structuredClone(evaluation) as import("@witch-iron/contracts").RuleEvaluationResultV1;
  const value = kind === "targetGrant" ? grant.targetDelta : grant.hitsDelta;
  const traceId = `trace:correction:${grant.grantId}:${kind}`;
  (next as any).evaluationId = `${evaluation.evaluationId}:correction:${grant.grantId}`;
  (next as any).traces = [...next.traces, {
    schemaVersion: 1, traceId, ordinal: next.traces.length,
    ruleKey: kind === "targetGrant" ? "grant.situational.checkTarget" : "grant.situational.checkHits",
    ruleKind: "numeric", phase: kind === "targetGrant" ? "checkTarget" : "checkSuccessHits",
    selector: kind === "targetGrant" ? { kind: "checkTarget", field: "percent" } : { kind: "checkSuccessHits", field: "hits" },
    source: {
      sourceInstanceId: `grant:${grant.grantId}:${kind}`, kind: "situationalGrant", role: "situationalGrant",
      ruleKey: kind === "targetGrant" ? "grant.situational.checkTarget" : "grant.situational.checkHits",
      actorUuid: grant.actorUuid, stableSourceId: grant.grantId, sourceRevision: String(grant.revision),
      rating: 1, numericValue: value, label: grant.label,
    },
    state: "applied", priority: 10,
    stackingGroup: kind === "targetGrant" ? "grant.situational.checkTarget" : "grant.situational.checkHits",
    predicateResult: true, numericContribution: value, reasonCode: "APPLIED", relatedTraceIds: [],
  }];
  if (kind === "targetGrant") (next as any).targetDelta += value;
  else (next as any).successHitsDelta += value;
  return freezeDeep(next);
}

function validateNote(value: string): void {
  if (!value.trim() || value.length > 500 || /[<>]/.test(value)) throw new Error("RESOLUTION_NOTE_INVALID");
}
function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function signedNumber(value: number): string { return value >= 0 ? `+${value}` : String(value); }

function worldTimeDurationRequest(seconds: number, precision: import("@witch-iron/contracts").WorldTimePrecision): { amount: number; unit: import("@witch-iron/contracts").WorldTimeUnit } {
  if (!Number.isSafeInteger(seconds) || seconds < 1) throw new Error("WORLD_TIME_DURATION_INVALID");
  const candidates: Array<[import("@witch-iron/contracts").WorldTimeUnit, number]> = precision === "season"
    ? [["year", 29_030_400], ["season", 7_257_600]]
    : precision === "day"
      ? [["year", 29_030_400], ["season", 7_257_600], ["month", 2_419_200], ["week", 604_800], ["day", 86_400]]
      : [["year", 29_030_400], ["season", 7_257_600], ["month", 2_419_200], ["week", 604_800], ["day", 86_400], ["hour", 3_600], ["minute", 60], ["round", 10]];
  for (const [unit, unitSeconds] of candidates) if (seconds % unitSeconds === 0) return { amount: seconds / unitSeconds, unit };
  throw new Error("WORLD_TIME_DURATION_EXCEEDS_CONFIGURED_PRECISION");
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}

function success<T>(
  commandType: WitchIronCommand["type"],
  data: T,
  createdEvent: WitchIronEvent,
): CommandResult<T> {
  return { ok: true, commandType, data, events: [createdEvent] };
}
