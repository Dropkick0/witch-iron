import type {
  ActorCheckStatId,
  CanonicalInjuryId,
  CheckContext,
  CheckSetupSelection,
  HitLocation,
  InjuryTargetId,
  RatedConditionId,
  WitchIronEvent,
  CommandResult,
} from "./index.ts";

export const GM_HUB_SCHEMA_VERSION = 1 as const;
export const GM_HUB_PROVIDER_SCHEMA_VERSION = 1 as const;
export const DIRECT_HARM_SCHEMA_VERSION = 1 as const;
export const EQUIPMENT_COMMAND_RECEIPT_VERSION = 1 as const;

export type GmHubTabId = "conditions" | "medicine" | "quarrels" | "harm" | "casting" | "world" | "campaign" | "history";
export type GmHubProviderId =
  | "condition.apply" | "condition.reduce" | "condition.removeContribution" | "condition.removeReversible"
  | "condition.acknowledgeInstruction" | "effect.reconcile"
  | "quarrel.opposed" | "quarrel.fixedHits"
  | "harm.incomingDamage" | "harm.finalNetDamage" | "harm.createCanonicalInjury"
  | "wear.apply" | "wear.correct" | "mob.inspect" | "mob.openRout"
  | "condition.status" | "condition.duration" | "quarrel.customFormula"
  | "harm.medicalAid" | "harm.surgery" | "harm.afterCare" | "harm.disease"
  | "wear.repair" | "world.travel" | "world.terrain" | "world.storm" | "world.contact"
  | "campaign.season" | "campaign.reward" | "campaign.advancement" | "campaign.projectContribution";

export type GmHubPresentationPolicy = "public" | "gmOnly" | "whisperAffectedOwners" | "auditOnly";
export type GmHubTargetMode =
  | "selectedTokens" | "chosenActors" | "chosenPlayerCharacters" | "randomPlayerCharacters"
  | "allPlayerCharacters" | "sceneActors" | "savedGroup";

export interface GmHubClientStateV1 {
  schemaVersion: 1; left: number; top: number; width: number; height: number;
  activeTab: GmHubTabId; minimized: boolean; pinned: boolean; compact: boolean;
}
export interface GmHubTargetFiltersV1 {
  lineActorUuids?: string[]; actorTypes?: string[]; mob?: "include" | "exclude" | "only";
  scene?: "current" | "all"; lineLifecycle?: "active" | "notActive" | "any";
  hasCondition?: { conditionId: RatedConditionId; present: boolean };
  actorState?: "conscious" | "helpless" | "dead";
  includeActorUuids?: string[]; excludeActorUuids?: string[];
}
export interface GmHubTargetQueryV1 {
  schemaVersion: 1; mode: GmHubTargetMode; tokenUuids?: string[]; actorUuids?: string[];
  lineMemberIds?: Array<{ lineActorUuid: string; memberId: string }>; randomCount?: number;
  sceneUuid?: string; savedGroupId?: string; filters: GmHubTargetFiltersV1;
}
export interface GmHubResolvedTargetV1 {
  targetId: string; actorUuid: string; tokenUuid?: string; sceneUuid?: string; actorName: string;
  actorType: string; portrait?: string; linked: boolean; synthetic: boolean; mob: boolean;
  lineMemberships: Array<{ lineActorUuid: string; memberId: string }>; sourceRevision: string;
}
export interface GmHubRevisionSetV1 {
  actorSourceRevision: string; effectRevision?: number; anatomyRevision?: number; mobRevision?: number;
  itemRevisions?: Array<{ itemUuid: string; sourceRevision: string }>; campaignRevision?: number;
  lineRevisions?: Array<{ lineActorUuid: string; revision: number }>;
}
export interface GmHubRandomReceiptV1 {
  receiptId: string;
  kind: "targetSelection" | "location" | "damage" | "armorWear" | "injurySpecific" | "injuryQuantity" | "mobArea" | "check";
  policy: "shared" | "perTarget"; targetIds: string[];
  algorithm: "sampleWithoutReplacement-v1" | "uniformIndex-v1" | "dice-v1";
  eligibleOptionIds?: string[]; selectedOptionIds?: string[]; dice?: { count: number; faces: number };
  rolls: number[]; recordedAt: number;
}
export interface GmHubOverrideV1 {
  overrideId: string; field: string; normalValue: unknown; replacementValue: unknown; reason: string;
}
export interface GmHubPlanStepV1 {
  id: string; label: string; sourceUuid?: string; before?: unknown; delta?: unknown; after?: unknown;
  pendingRandom?: { count: number; faces: number };
}
export interface GmHubTargetPlanV1 {
  targetId: string; actorUuid: string; revisions: GmHubRevisionSetV1;
  normalizedInput: Readonly<Record<string, unknown>>; randomReceiptIds: string[];
  steps: readonly GmHubPlanStepV1[]; expectedResult: Readonly<Record<string, unknown>>;
  warnings: string[]; legal: boolean; rejectionReason?: string;
}
export interface GmHubSharedPlanV1 {
  normalizedInput: Readonly<Record<string, unknown>>; randomReceiptIds: string[];
  summary: Readonly<Record<string, unknown>>;
}
export interface GmHubPresentationV1 {
  title: string; summary: string; targetCount: number; rows: readonly Readonly<Record<string, unknown>>[];
  warnings: readonly string[]; gmModified: boolean;
}
export interface GmHubPreviewV1 {
  schemaVersion: 1; previewId: string; revision: number; state: "prepared" | "executed" | "stale" | "cancelled";
  providerId: GmHubProviderId; providerVersion: 1; requestHash: string; preparedByUserId: string; preparedAt: number;
  targetQuery: GmHubTargetQueryV1; targets: GmHubResolvedTargetV1[];
  exclusions: Array<{ reference: string; reason: string }>; randomReceipts: GmHubRandomReceiptV1[];
  targetPlans: GmHubTargetPlanV1[]; sharedPlan?: GmHubSharedPlanV1; warnings: string[];
  overrides: GmHubOverrideV1[]; presentation: GmHubPresentationV1; sourcePreviewId?: string;
  presentationPolicy: GmHubPresentationPolicy;
}

export type GmHubBatchState = "prepared" | "committing" | "completed" | "compensating" | "compensated" | "needsRecovery";
export interface GmHubCompensationResultV1 {
  succeeded: boolean; documentUuids: string[]; revisionBefore: string; revisionAfter?: string;
  eventIds: string[]; error?: string;
}
export interface GmHubRecoveryActionV1 {
  actionId: string; kind: "retryInverse" | "reconcileEffects" | "retainByCorrection" | "openDocument";
  label: string; targetId: string; documentUuid: string; expectedRevision?: string;
}
export interface GmHubRecoveryPlanV1 {
  reason: string; actions: GmHubRecoveryActionV1[]; resolvedActionId?: string;
  resolvedByUserId?: string; resolvedAt?: number;
}
export interface GmHubBatchErrorV1 {
  stage: "prepare" | "commit" | "compensate" | "present"; targetIndex?: number; message: string; documentUuid?: string;
}
export interface GmHubBatchTargetV1 {
  index: number; targetId: string; actorUuid: string;
  state: "prepared" | "applied" | "compensated" | "failed" | "needsRecovery";
  childCommandId: string; revisionsBefore: GmHubRevisionSetV1; revisionsAfter?: GmHubRevisionSetV1;
  result?: unknown; eventIds: string[]; compensation?: GmHubCompensationResultV1;
  plan: GmHubTargetPlanV1;
}
export interface GmHubBatchV1 {
  schemaVersion: 1; batchId: string; revision: number; commandId: string; commandHash: string; previewId: string;
  providerId: GmHubProviderId; state: GmHubBatchState; requestedByUserId: string; executedByUserId: string;
  preparedAt: number; updatedAt: number; randomReceipts: GmHubRandomReceiptV1[]; targets: GmHubBatchTargetV1[];
  overrides: GmHubOverrideV1[]; presentationPolicy: GmHubPresentationPolicy;
  presentation?: { state: "pending" | "posted" | "failed" | "suppressed"; messageUuid?: string; error?: string };
  error?: GmHubBatchErrorV1; recovery?: GmHubRecoveryPlanV1;
}

export interface GmHubManualEffectSourceInputV1 { kind: "gmManual" | "environmental"; label: string }
export interface GmHubManualEffectSourceV1 extends GmHubManualEffectSourceInputV1 {
  sourceUuid: string; authoredByUserId: string; reversible: boolean;
}
export interface EquipmentCommandReceiptV1 {
  schemaVersion: 1; commandId: string; commandHash: string;
  commandType: "equipment.applyWear" | "equipment.setWear"; state: "applied" | "compensated";
  itemSourceRevisionBefore: string; itemSourceRevisionAfter: string;
  previousWear: number | Record<HitLocation, number>; resultingWear: number | Record<HitLocation, number>;
  createdAt: number; result: Readonly<Record<string, unknown>>;
}

export interface GmHubConditionApplyRequestV1 {
  kind: "condition.apply"; conditionId: RatedConditionId; rating: number; location?: HitLocation;
  source: GmHubManualEffectSourceInputV1; publicNote?: string; gmAuditNote?: string;
}
export interface GmHubConditionReduceRequestV1 {
  kind: "condition.reduce"; conditionId: RatedConditionId; amount: number; location?: HitLocation;
  source: GmHubManualEffectSourceInputV1; gmAuditNote?: string;
}
export interface GmHubConditionRemoveContributionRequestV1 {
  kind: "condition.removeContribution"; conditionId: RatedConditionId; location?: HitLocation;
  contributionIdsByActorUuid: Record<string, string>;
}
export interface GmHubConditionRemoveReversibleRequestV1 {
  kind: "condition.removeReversible"; conditionId: RatedConditionId; location?: HitLocation;
}
export interface GmHubAcknowledgeInstructionRequestV1 {
  kind: "condition.acknowledgeInstruction"; contributionIdsByActorUuid: Record<string, string>;
}
export interface GmHubReconcileEffectsRequestV1 { kind: "effect.reconcile"; reason: string }

export type GmHubRollMode = { kind: "system" } | { kind: "manual"; roll: number; reason: string };
export interface GmHubCheckOverrideV1 {
  reason: string; disabledRequiredModifierIds: string[]; forcedOptionalModifierIds: string[];
}
export interface GmHubCheckSideRequestV1 {
  actorUuid: string; context: CheckContext; selection: CheckSetupSelection; rollMode: GmHubRollMode;
  reverse: boolean; situationalModifiers: Array<{ id: string; label: string; targetDelta: number; hitsDelta: number }>;
  override?: GmHubCheckOverrideV1;
}
export interface GmHubOpposedQuarrelRequestV1 {
  kind: "quarrel.opposed"; initiator: GmHubCheckSideRequestV1; opposition: GmHubCheckSideRequestV1;
  visibility: GmHubPresentationPolicy;
}
export interface GmHubFixedHitsQuarrelRequestV1 {
  kind: "quarrel.fixedHits"; actingByActorUuid: Record<string, GmHubCheckSideRequestV1>;
  difficulty: { policy: "shared"; hits: number; label: string }
    | { policy: "perTarget"; byActorUuid: Record<string, { hits: number; label: string }> };
  rollPolicy: "perTarget";
}

export type GmHubDamageSourceV1 =
  | { kind: "fixed"; value: number } | { kind: "dice"; count: number; faces: number }
  | { kind: "fixedPlusDice"; fixed: number; count: number; faces: number }
  | { kind: "weaponBacked"; attackerActorUuid: string; weaponItemUuid: string }
  | { kind: "existingCombatResult"; workflowMessageUuid: string };
export type GmHubLocationSelectionV1 =
  | { kind: "general"; location: HitLocation } | { kind: "canonicalTarget"; targetId: InjuryTargetId }
  | { kind: "randomGeneral"; policy: "shared" | "perTarget" }
  | { kind: "randomSpecific"; generalLocation: HitLocation; policy: "shared" | "perTarget" };
export interface GmHubArmorWearAllocationV1 { armorItemUuid: string; location: HitLocation; points: number }
export interface GmHubHarmCommonV1 {
  source: GmHubDamageSourceV1; location: GmHubLocationSelectionV1;
  damageRollPolicy: "shared" | "perTarget"; areaRadiusFeet?: number; publicNote?: string;
}
export interface GmHubIncomingDamageRequestV1 extends GmHubHarmCommonV1 {
  mode: "incomingDamage"; weaponWearPoints?: number;
  armorWearAllocationsByActorUuid?: Record<string, GmHubArmorWearAllocationV1[]>;
}
export type GmHubFinalDamageSourceV1 = Exclude<GmHubDamageSourceV1, { kind: "weaponBacked" | "existingCombatResult" }>;
export interface GmHubFinalDamageRequestV1 extends Omit<GmHubHarmCommonV1, "source"> {
  mode: "finalNetDamage"; source: GmHubFinalDamageSourceV1; reason: string;
}
export interface GmHubCanonicalInjuryRequestV1 {
  mode: "canonicalInjury"; targetId: InjuryTargetId; damageRank: number; publicNote?: string;
}
export interface GmHubWearApplyRequestV1 {
  kind: "wear.apply";
  /** Legacy single-Actor reference. New Hub workflows resolve a shared name/type on every target. */
  itemUuid?: string;
  itemName?: string;
  itemType?: "weapon" | "armor";
  operation?: "apply" | "remove";
  amount: number;
  location?: HitLocation;
}
export interface GmHubWearCorrectRequestV1 {
  kind: "wear.correct"; itemUuid?: string; itemName?: string; itemType?: "weapon" | "armor";
  resultingWear: number; location?: HitLocation; reason: string;
}
export interface GmHubMobNavigationRequestV1 { kind: "mob.inspect" | "mob.openRout" }
export type GmHubProcedureRequestV1 =
  | GmHubConditionApplyRequestV1 | GmHubConditionReduceRequestV1 | GmHubConditionRemoveContributionRequestV1
  | GmHubConditionRemoveReversibleRequestV1 | GmHubAcknowledgeInstructionRequestV1 | GmHubReconcileEffectsRequestV1
  | GmHubOpposedQuarrelRequestV1 | GmHubFixedHitsQuarrelRequestV1
  | GmHubIncomingDamageRequestV1 | GmHubFinalDamageRequestV1 | GmHubCanonicalInjuryRequestV1
  | GmHubWearApplyRequestV1 | GmHubWearCorrectRequestV1 | GmHubMobNavigationRequestV1;

export interface GmHubPresetV1 {
  schemaVersion: 1; presetId: string; revision: number; name: string; ownerUserId: string;
  visibility: "owner" | "allGms"; providerId: GmHubProviderId; providerVersion: 1;
  procedureDefaults: unknown; targetDefaults: { mode: GmHubTargetMode; filters: GmHubTargetFiltersV1; savedGroupId?: string };
  presentationPolicy: GmHubPresentationPolicy; createdAt: number; updatedAt: number;
}
export interface GmHubSavedGroupV1 {
  groupId: string; revision: number; name: string; ownerUserId: string; visibility: "owner" | "allGms";
  targets: Array<{ actorUuid: string; tokenUuid?: string }>; createdAt: number; updatedAt: number;
}
export type GmHubEventType =
  | "gmHub.previewPrepared" | "gmHub.previewCancelled" | "gmHub.batchPrepared" | "gmHub.batchCommitting"
  | "gmHub.targetApplied" | "gmHub.targetCompensated" | "gmHub.targetRecoveryRequired"
  | "gmHub.batchCompleted" | "gmHub.batchCompensated" | "gmHub.batchRecoveryRequired" | "gmHub.batchRecovered"
  | "gmHub.presentationPosted" | "gmHub.presentationFailed" | "gmHub.presetSaved" | "gmHub.presetDeleted"
  | "gmHub.savedGroupSaved" | "gmHub.savedGroupDeleted";
export interface GmHubEventV1 {
  eventId: string; contractVersion: "1.8.0"; type: GmHubEventType; timestamp: number; actingUserId: string;
  hubRevision: number; commandId: string; batchId?: string; previewId?: string; targetId?: string;
  payload: Readonly<Record<string, unknown>>;
}
export interface GmHubWorldStateV1 {
  schemaVersion: 1; revision: number; presets: GmHubPresetV1[]; savedGroups: GmHubSavedGroupV1[];
  previews: GmHubPreviewV1[]; batches: GmHubBatchV1[]; events: GmHubEventV1[];
}
export interface GmHubProviderDescriptorV1 {
  id: GmHubProviderId; version: 1; tab: GmHubTabId; label: string; targetKinds: Array<"actor" | "mob">;
  availability: { enabled: boolean; reason?: string }; inputSchemaId: string; requiredApiVersion: "1.9.0";
  supportsAtomicBatch: boolean; supportsGmOverride: boolean;
}

interface GmHubCommandBaseV1 { schemaVersion: 1; commandId: string; expectedHubRevision: number }
export interface GmHubPreviewPrepareCommand extends GmHubCommandBaseV1 {
  type: "gmHub.preview.prepare"; providerId: GmHubProviderId; targetQuery: GmHubTargetQueryV1;
  procedureRequest: GmHubProcedureRequestV1; overrides: GmHubOverrideV1[];
  presentationPolicy: GmHubPresentationPolicy; reuseRandomReceiptsFromPreviewId?: string;
}
export interface GmHubPreviewCancelCommand extends GmHubCommandBaseV1 {
  type: "gmHub.preview.cancel"; previewId: string;
}
export interface GmHubBatchExecuteCommand extends GmHubCommandBaseV1 {
  type: "gmHub.batch.execute"; previewId: string; expectedPreviewRevision: number;
}
export interface GmHubBatchRecoverCommand extends GmHubCommandBaseV1 {
  type: "gmHub.batch.recover"; batchId: string; expectedBatchRevision: number; recoveryActionId: string; reason: string;
}
export interface GmHubPresetSaveCommand extends GmHubCommandBaseV1 {
  type: "gmHub.preset.save"; preset: Omit<GmHubPresetV1, "revision" | "createdAt" | "updatedAt">; expectedPresetRevision?: number;
}
export interface GmHubPresetDeleteCommand extends GmHubCommandBaseV1 {
  type: "gmHub.preset.delete"; presetId: string; expectedPresetRevision: number;
}
export interface GmHubSavedGroupSaveCommand extends GmHubCommandBaseV1 {
  type: "gmHub.savedGroup.save"; group: Omit<GmHubSavedGroupV1, "revision" | "createdAt" | "updatedAt">; expectedGroupRevision?: number;
}
export interface GmHubSavedGroupDeleteCommand extends GmHubCommandBaseV1 {
  type: "gmHub.savedGroup.delete"; groupId: string; expectedGroupRevision: number;
}
export type GmHubCommand =
  | GmHubPreviewPrepareCommand | GmHubPreviewCancelCommand | GmHubBatchExecuteCommand | GmHubBatchRecoverCommand
  | GmHubPresetSaveCommand | GmHubPresetDeleteCommand | GmHubSavedGroupSaveCommand | GmHubSavedGroupDeleteCommand;

export interface EffectContributionRemoveCommand {
  type: "effect.contribution.remove"; commandId: string; actorUuid: string; expectedEffectRevision: number; contributionId: string;
}
export interface EffectReversibleRemoveCommand {
  type: "effect.reversible.remove"; commandId: string; actorUuid: string; expectedEffectRevision: number;
  conditionId: RatedConditionId; location?: HitLocation;
}
export interface EffectInstructionAcknowledgeCommand {
  type: "effect.instruction.acknowledge"; commandId: string; actorUuid: string; expectedEffectRevision: number; contributionId: string;
}
export interface EquipmentApplyWearCommandV2 {
  type: "equipment.applyWear"; commandId: string; actorUuid: string; itemUuid: string;
  expectedItemSourceRevision: string; amount: number; location?: HitLocation;
}
export interface EquipmentSetWearCommandV2 {
  type: "equipment.setWear"; commandId: string; actorUuid: string; itemUuid: string;
  expectedItemSourceRevision: string; resultingWear: number; location?: HitLocation; reason: string;
}
export interface MobDamageApplyDirectCommand {
  type: "mob.damage.applyDirect"; commandId: string; batchId: string; actorUuid: string; expectedRevision: number;
  finalDamage: number; areaRadiusFeet?: number; areaRolls?: number[];
}

export interface GmHubHistoryFiltersV1 {
  providerIds?: GmHubProviderId[]; states?: GmHubBatchState[]; actorUuid?: string;
  requestedByUserId?: string; executedByUserId?: string; fromTimestamp?: number; toTimestamp?: number;
  gmModified?: boolean; recoveryRequired?: boolean; cursor?: string; limit?: number;
}
export interface GmHubHistoryEntryV1 {
  batchId: string; commandId: string; providerId: GmHubProviderId; state: GmHubBatchState;
  requestedByUserId: string; executedByUserId: string; timestamp: number;
  targets: Array<{ actorUuid: string; displayName: string; state: GmHubBatchTargetV1["state"]; summary: string; documentLinks: string[]; eventIds: string[] }>;
  overrides: GmHubOverrideV1[]; randomReceipts: GmHubRandomReceiptV1[]; recovery?: GmHubRecoveryPlanV1; presentationMessageUuid?: string;
}
export interface WitchIronGmHubApiV1 {
  getAvailability(): Promise<Readonly<{ available: boolean; reason?: string; activeGmUserId?: string; hubRevision?: number }>>;
  getProcedureRegistry(): Promise<readonly GmHubProviderDescriptorV1[]>;
  resolveTargets(query: GmHubTargetQueryV1): Promise<Readonly<{
    eligible: readonly GmHubResolvedTargetV1[]; exclusions: readonly { reference: string; reason: string }[];
    randomSelectionRequiresPreparedPreview: boolean;
  }>>;
  preview(command: GmHubPreviewPrepareCommand): Promise<CommandResult<GmHubPreviewV1>>;
  execute(command: GmHubBatchExecuteCommand): Promise<CommandResult<GmHubBatchV1>>;
  recover(command: GmHubBatchRecoverCommand): Promise<CommandResult<GmHubBatchV1>>;
  getHistory(filters?: GmHubHistoryFiltersV1): Promise<readonly GmHubHistoryEntryV1[]>;
  getPresets(): Promise<readonly GmHubPresetV1[]>;
  getSavedGroups(): Promise<readonly GmHubSavedGroupV1[]>;
}

export interface GmHubProviderV1<Request = GmHubProcedureRequestV1> {
  descriptor: GmHubProviderDescriptorV1;
  validateRequest(request: unknown): asserts request is Request;
}

export interface GmHubQuarrelResolutionV1 {
  actorUuid: string; target: number; originalRoll: number; roll: number; hits: number;
  outcome: "critical" | "success" | "failure" | "fumble"; setup: unknown;
}

export interface GmHubCommandExecutionContext {
  emit(event: WitchIronEvent): void;
}
