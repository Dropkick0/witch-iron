export const WORLD_TIME_SCHEMA_VERSION = 1 as const;
export const SURVIVAL_STATE_SCHEMA_VERSION = 1 as const;
export const TRAVEL_WORKFLOW_SCHEMA_VERSION = 1 as const;
export const TERRAIN_WORKFLOW_SCHEMA_VERSION = 1 as const;
export const STORM_STATE_SCHEMA_VERSION = 1 as const;
export const SEASON_LEDGER_SCHEMA_VERSION = 1 as const;

export type WorldSeasonId = "spring" | "summer" | "autumn" | "winter";
export type WorldTimePrecision = "season" | "day" | "minute";
export type WorldTimeWorkflowStatus = "prepared" | "awaitingInput" | "committing" | "completed" | "compensated" | "needsRecovery" | "cancelled";
export type WorldTimeUnit = "round" | "minute" | "hour" | "day" | "week" | "month" | "season" | "year";

export interface WorldTimeInstantV1 {
  totalSeconds: number;
  year: number;
  season: WorldSeasonId;
  monthOfSeason: 1 | 2 | 3;
  weekOfMonth: 1 | 2 | 3 | 4;
  dayOfWeek: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  secondOfDay: number;
  precision: WorldTimePrecision;
}

export interface WorldTimeTransactionV1 {
  transactionId: string;
  revision: number;
  status: WorldTimeWorkflowStatus;
  commandId: string;
  requestedSeconds: number;
  from: WorldTimeInstantV1;
  to: WorldTimeInstantV1;
  preparedCampaignRevision: number;
  checkpointPlan: ReadonlyArray<Readonly<{ checkpointId: string; atTotalSeconds: number }>>;
  checkpointIds: string[];
  pendingCheckpointIds: string[];
  completedCheckpointIds?: string[];
  checkpointResolutionIds?: string[];
  pendingInputLabels?: string[];
  createdAt: number;
  updatedAt: number;
  reason?: string;
  publicNote?: string;
  recoveryReason?: string;
}

export interface WorldTimeStateV1 {
  schemaVersion: typeof WORLD_TIME_SCHEMA_VERSION;
  revision: number;
  instant: WorldTimeInstantV1;
  transactions: WorldTimeTransactionV1[];
  resolutionRecords?: import("./resolution.ts").ResolutionRecordV1[];
}

export type NeedId = "air" | "water" | "food" | "sleep" | "light";
export type NeedStageRank = 0 | 1 | 2 | 3;
export type NeedTrackingMode = "active" | "suspended" | "exempt";

export interface NeedStageDefinitionV1 {
  id: string;
  needId: NeedId;
  rank: Exclude<NeedStageRank, 0>;
  label: string;
  thresholdSeconds: number;
  consequence: Readonly<{ kind: "conditions" | "death" | "choice"; conditions?: readonly Readonly<{ conditionId: string; rating: number }>[]; choices?: readonly string[] }>;
}

export interface ActorNeedStateV1 {
  needId: NeedId;
  trackingMode: NeedTrackingMode;
  deprivationStartedAt?: number;
  lastFulfilledAt?: number;
  currentStage: NeedStageRank;
  appliedStageIds: string[];
  exposureId?: string;
  pendingChoiceId?: string;
  dangerousPlace?: boolean;
  sourceMode?: "inventory" | "environment" | "gmAttested" | "combat" | "terrain" | "storm" | "migration";
  lockedReduction?: boolean;
  forcedCommitment?: Readonly<{ kind: "sleep" | "hide"; startedAt: number; requiredSeconds: 43_200 | 172_800; completedAt?: number }>;
}

export interface ActorSurvivalStateV1 {
  schemaVersion: typeof SURVIVAL_STATE_SCHEMA_VERSION;
  revision: number;
  actorUuid: string;
  anchoredAt: number;
  needs: Record<NeedId, ActorNeedStateV1>;
  events: WorldDomainEventV1[];
  receipts: WorldCommandReceiptV1[];
  migrationWarnings: string[];
  resolutionRecords?: import("./resolution.ts").ResolutionRecordV1[];
}

export type TravelModeId = "on-foot" | "mounted" | "coach" | "ship";
export type TravelBandId = "days" | "weeks" | "months";
export type TravelWorkflowStatus = "draft" | "awaitingCommitments" | "awaitingNavigation" | "awaitingCompromise" | "awaitingShortageChecks" | "awaitingEncounterChecks" | "awaitingEncounterResolution" | "awaitingArrival" | "completed" | "cancelled" | "compensated" | "needsRecovery";

export interface TravelModeDefinitionV1 {
  id: TravelModeId;
  label: string;
  navigationHitsEasier: number;
  encounterReduction: number;
  resolution: "perTraveler" | "pilot";
  rationMultiplier: 1 | 2;
}

export interface TravelBandDefinitionV1 {
  id: TravelBandId;
  label: string;
  navigationOppositionHits: 2 | 4 | 6;
  baseEncounterChecks: 1 | 2 | 3;
}

export interface RationRequirementV1 {
  id: string;
  size: "tiny" | "small" | "medium" | "large" | "huge" | "gigantic";
  band: TravelBandId;
  units: number;
}

export interface TravelParticipantV1 { tokenUuid: string; actorUuid: string; tokenName: string; actorName: string; representedOwnerUserId: string; size: "tiny" | "small" | "medium" | "large" | "huge" | "gigantic"; role: "traveler" | "pilot"; luck: number; inventoryRevision: number; effectRevision: number; survivalRevision: number; rationUnitsRequired: number; rationUnitsCommitted: number; encumbered: boolean; }
export interface TravelSupplyCommitmentV1 { actorUuid: string; itemUuid: string; itemRevision: number; packsReserved: number; unitsReserved: number; partialUnitsBefore: number; partialUnitsAfter: number; status: "reserved" | "consumed" | "released"; }
export interface TravelNavigationEntryV1 {
  tokenUuid: string; actorUuid: string; resolutionId?: string; netHits?: number;
  outcome?: "victory" | "victoryAtCost" | "failure";
  exposedLowValueItemUuids: string[]; exposedHighValueItemUuids: string[];
  compromise?: Readonly<{ kind: "gear" | "fatigue"; itemUuid?: string; rating?: 2 | 4; resolutionId: string }>;
}
export interface TravelShortageEntryV1 {
  tokenUuid: string; actorUuid: string; unitsShort: number; oppositionHits: number;
  diseaseId: "gravelhack" | "dysentery" | "rotfever"; resolutionId?: string;
  outcome?: "passed" | "failed"; medicalResolutionId?: string;
}
export interface TravelEncounterEntryV1 {
  index: number; checkerTokenUuid: string; checkerActorUuid: string; targetPercent: number;
  resolutionId?: string; rollReceiptId?: string; outcome?: "passed" | "failed";
  checkpointId?: string; resolvedByResolutionId?: string;
}
export interface TravelWorkflowV1 {
  schemaVersion: typeof TRAVEL_WORKFLOW_SCHEMA_VERSION;
  workflowId: string;
  revision: number;
  status: TravelWorkflowStatus;
  modeId: TravelModeId;
  bandId: TravelBandId;
  lengthCount: number;
  durationSeconds: number;
  bandAttestation?: string;
  destination: string;
  participantOrder: string[];
  participants: TravelParticipantV1[];
  supplyCommitments: TravelSupplyCommitmentV1[];
  pilotTokenUuid?: string;
  departureTime: WorldTimeInstantV1;
  arrivalTime?: WorldTimeInstantV1;
  navigationResolutionId?: string;
  navigationEntries: TravelNavigationEntryV1[];
  shortageEntries: TravelShortageEntryV1[];
  encounterEntries: TravelEncounterEntryV1[];
  seasonalEncounterDelta: number;
  encounterCount: number;
  suppliesConsumed: boolean;
  arrivalTransactionId?: string;
  shortageResolutionIds: string[];
  encounterResolutionIds: string[];
  randomReceipts: RandomRollReceiptV1[];
  events: WorldDomainEventV1[];
  receipts: WorldCommandReceiptV1[];
  recoveryReason?: string;
  resolutionRecords?: import("./resolution.ts").ResolutionRecordV1[];
}

export type TerrainId = "bygorr-forests" | "corvis-alleys" | "dominus-quarters" | "furnos-mountains" | "minera-swamps" | "nox-caves" | "thonjun-seas" | "ynir-fields";
export type ChallengeScale = "minor" | "moderate" | "major";
export interface TerrainChallengeDefinitionV1 {
  id: string; terrainId: TerrainId; scale: ChallengeScale; oppositionHits: 2 | 4 | 6;
  trigger: string; response?: string; failure: string; victoryAtCost: string;
  requiresExactMethod: boolean; unresolved: boolean; unresolvedReason?: string;
}
export interface TerrainDefinitionV1 { id: TerrainId; label: string; goal: string; challenges: readonly TerrainChallengeDefinitionV1[]; encounters: readonly string[]; }
export interface TerrainChallengeWorkflowV1 {
  schemaVersion: typeof TERRAIN_WORKFLOW_SCHEMA_VERSION; workflowId: string; revision: number;
  status: "prepared" | "awaitingMethods" | "awaitingCheck" | "awaitingOutcome" | "completed" | "cancelled" | "needsRecovery";
  terrainId: TerrainId; challengeId: string; sceneLabel: string; participantTokenUuids: string[];
  groupMode: "oneForGroup" | "individual"; methods: string[]; exposedTargetUuids: string[];
  checkEntries: Array<{ tokenUuid: string; actorUuid: string; representedOwnerUserId: string; resolutionId?: string; netHits?: number; outcome?: "victory" | "victoryAtCost" | "failure" }>;
  outcomeEntries: Array<{ tokenUuid: string; choiceId: string; providerResolutionId: string }>;
  encounterPrompts: Array<{ promptId: string; rollReceiptId: string; roll: number; canonicalLabel: string; resolvedByResolutionId?: string }>;
  recoveryReason?: string;
  resolutionRecords?: import("./resolution.ts").ResolutionRecordV1[];
  resolutionIds: string[]; randomReceipts: RandomRollReceiptV1[]; events: WorldDomainEventV1[]; receipts: WorldCommandReceiptV1[];
}

export type WindId = "blue" | "brown" | "yellow" | "green" | "gray" | "purple" | "red" | "white";
export type StormZone = "edge" | "body" | "heart";
export type StormDurationKind = "passing" | "hunting" | "settled";
export interface StormDefinitionV1 { id: string; windId: WindId; label: string; goal: string; draw: string; failures: Readonly<Record<StormZone, string>>; gem: string; }
export interface StormGemClaimV1 { claimId: string; stormId: string; windId: WindId; gem: string; valueSilver: number; rollReceiptId: string; claimantActorUuid: string; status: "claimed" | "converted" | "cancelled"; }
export interface StormActionEntryV1 {
  actionId: string; tokenUuid: string; actorUuid: string; representedOwnerUserId: string;
  actionKind: "shelter" | "pressThrough" | "protect" | "fight" | "castCraftSurgery" | "appease" | "defy" | "harvest";
  zone: StormZone; oppositionHits: number; exposedItemUuids: string[]; status: "prepared" | "awaitingCheck" | "awaitingChoice" | "completed" | "cancelled";
  resolutionId?: string; netHits?: number; outcome?: "victory" | "victoryAtCost" | "failure";
  consequenceProviderResolutionIds: string[]; immediateInstructionId?: string; airExposureId?: string;
}
export interface ActiveStormV1 {
  schemaVersion: typeof STORM_STATE_SCHEMA_VERSION; stormId: string; revision: number; canonicalId: string;
  status: "active" | "expired" | "cancelled" | "needsRecovery"; durationKind: StormDurationKind;
  startsAt: WorldTimeInstantV1; endsAt: WorldTimeInstantV1; sceneLabel?: string; participantTokenUuids: string[];
  durationCategoryRollReceiptId: string; durationAmountRollReceiptId: string; durationAmount: number; actionEntries: StormActionEntryV1[];
  recoveryReason?: string;
  claims: StormGemClaimV1[]; randomReceipts: RandomRollReceiptV1[]; events: WorldDomainEventV1[]; receipts: WorldCommandReceiptV1[];
  resolutionRecords?: import("./resolution.ts").ResolutionRecordV1[];
}

export type SeasonalActionId = "train" | "recover-trauma" | "work-project" | "season-travel" | "field-heir" | "retire" | "fit-prosthesis" | "indulge-vice" | "shop" | "craft" | "contacts-errands";
export type SeasonalActionSize = "major" | "minor";
export type SeasonalProviderKind = "medical" | "commerce" | "line" | "travel" | "effects" | "manual" | "manualFailClosed";
export interface SeasonalActionDefinitionV1 { id: SeasonalActionId; label: string; size: SeasonalActionSize; outcome: string; provider: SeasonalProviderKind; }
export interface SeasonalEventDefinitionV1 { id: string; season: WorldSeasonId; roll: number; label: string; description: string; tags: readonly string[]; numericEffects: Readonly<Record<string, number>>; }
export type WorldRuleScopeV1 = "travelNavigation" | "encounterCheck" | "seasonalModifier" | "terrainQuarrel" | "stormAction" | "needContribution";
export interface WorldRuleDefinitionV1 {
  schemaVersion: 1; id: string; scope: WorldRuleScopeV1; sourceId: string;
  selector: Readonly<Record<string, string | number | boolean>>;
  declaration: Readonly<{ kind: "hitsDelta" | "targetPercentDelta" | "encounterCountDelta" | "travelLengthSteps" | "sourceLock"; value: number | string }>;
}
export interface SeasonalActionEntryV1 { entryId: string; actorUuid: string; actionId: SeasonalActionId; status: "declared" | "awaitingProvider" | "awaitingGmAttestation" | "completed" | "cancelled"; turnId?: string; providerResolutionId?: string; publicNote?: string; gmAuditNote?: string; }
export interface SeasonActionTurnV1 { turnId: string; sequence: number; year: number; season: WorldSeasonId; status: "open" | "completed"; majorUsed: number; minorUsed: number; completedAt?: number; }
export interface SeasonActorBudgetV1 { actorUuid: string; representedOwnerUserId: string; active: boolean; majorUsed: number; minorUsed: number; adventureConsumesMajor: boolean; adventureConsumesAll: boolean; longMarchMinorAllowed: boolean; ageRevision: number; turns?: SeasonActionTurnV1[]; }
export interface SeasonLedgerV1 {
  schemaVersion: typeof SEASON_LEDGER_SCHEMA_VERSION; ledgerId: string; revision: number; year: number; season: WorldSeasonId;
  adventureOccupancy: "none" | "short" | "normal" | "long"; actionEntries: SeasonalActionEntryV1[];
  occupancyConfirmedByUserId?: string; actorBudgets: SeasonActorBudgetV1[];
  activeEvent?: SeasonalEventDefinitionV1; eventRollReceipt?: RandomRollReceiptV1; eventMode?: "rolled" | "chosen" | "skipped"; stormModeResolutionId?: string;
  status: "open" | "transitionPending" | "closed" | "needsRecovery"; transitionStep: number; recoveryReason?: string;
  playNextSeason?: boolean; transitionActorUuids: string[]; yearReviewRequired?: boolean; transitionWorldTimeTransactionId?: string;
  advanceBatch?: { batchId: string; count: number; startedAt: number; finalYear: number; finalSeason: WorldSeasonId };
  events: WorldDomainEventV1[]; receipts: WorldCommandReceiptV1[];
  resolutionRecords?: import("./resolution.ts").ResolutionRecordV1[];
}

export interface RandomRollReceiptV1 { rollId: string; formula: string; results: number[]; total: number; createdAt: number; createdByUserId: string; purpose: string; }
export interface WorldDomainEventV1 { eventId: string; schemaVersion: 1; type: string; revisionBefore: number; revisionAfter: number; commandId: string; userId: string; timestamp: number; payload: Readonly<Record<string, unknown>>; publicNote?: string; gmAuditNote?: string; }
export interface WorldCommandReceiptV1 { commandId: string; commandHash: string; commandType: string; previousRevision: number; resultingRevision: number; status: WorldTimeWorkflowStatus; createdAt: number; completedAt?: number; eventIds: string[]; result?: Readonly<Record<string, unknown>>; }

export type WorldCommand =
  | { type: "campaign.time.prepareAdvance" | "worldTime.prepareAdvance"; schemaVersion: 1; commandId: string; expectedRevision: number; amount: number; unit: WorldTimeUnit; publicNote?: string }
  | { type: "campaign.time.continue" | "worldTime.continue"; schemaVersion: 1; commandId: string; expectedRevision: number; transactionId: string; providerResolutionIds?: readonly string[] }
  | { type: "campaign.time.cancel" | "worldTime.cancel"; schemaVersion: 1; commandId: string; expectedRevision: number; transactionId: string; reason: string }
  | { type: "campaign.time.correct" | "worldTime.correct"; schemaVersion: 1; commandId: string; expectedRevision: number; instant: WorldTimeInstantV1; reason: string }
  | { type: "campaign.time.recover" | "worldTime.recover"; schemaVersion: 1; commandId: string; expectedRevision: number; transactionId: string; reason: string }
  | { type: "campaign.time.configurePrecision" | "worldTime.configurePrecision"; schemaVersion: 1; commandId: string; expectedRevision: number; precision: WorldTimePrecision; reason: string }
  | { type: `needs.${string}` | `travel.${string}` | `terrain.${string}` | `storm.${string}` | `season.${string}`; schemaVersion: 1; commandId: string; expectedRevision: number; [key: string]: unknown };

export interface WitchIronWorldApiV1 {
  rules: { registry(): readonly Readonly<WorldRuleDefinitionV1>[] };
  worldTime: {
    getState(): Readonly<WorldTimeStateV1>; getClock(): Readonly<WorldTimeInstantV1>; legalActions(): readonly string[];
    previewAdvance(amount: number, unit: WorldTimeUnit): Readonly<{ from: WorldTimeInstantV1; to: WorldTimeInstantV1; requestedSeconds: number; checkpointIds: readonly string[] }>;
  };
  needs: { get(actorUuid: string): Promise<Readonly<ActorSurvivalStateV1>>; preview(actorUuid: string): Promise<Readonly<ActorSurvivalStateV1>>; registry(): readonly NeedStageDefinitionV1[]; legalActions(actorUuid: string): Promise<readonly string[]> };
  travel: { get(workflowId: string): Promise<Readonly<TravelWorkflowV1> | undefined>; preview(workflowId: string): Promise<Readonly<TravelWorkflowV1> | undefined>; modes(): readonly TravelModeDefinitionV1[]; bands(): readonly TravelBandDefinitionV1[]; legalActions(workflowId: string): Promise<readonly string[]> };
  terrain: { registry(): readonly TerrainDefinitionV1[]; get(workflowId: string): Promise<Readonly<TerrainChallengeWorkflowV1> | undefined>; preview(workflowId: string): Promise<Readonly<TerrainChallengeWorkflowV1> | undefined>; legalActions(workflowId: string): Promise<readonly string[]> };
  storms: { registry(): readonly StormDefinitionV1[]; listActive(): readonly ActiveStormV1[]; preview(stormId: string): Readonly<ActiveStormV1> | undefined; legalActions(stormId: string): readonly string[] };
  seasons: { actions(): readonly SeasonalActionDefinitionV1[]; events(): readonly SeasonalEventDefinitionV1[]; getLedger(): Readonly<SeasonLedgerV1> | undefined; preview(): Readonly<SeasonLedgerV1> | undefined; legalActions(): readonly string[] };
}
