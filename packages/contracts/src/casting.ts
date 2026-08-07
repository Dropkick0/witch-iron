export const POWER_CONTENT_REGISTRY_VERSION = "1.9.0" as const;
export const POWER_ITEM_SCHEMA_VERSION = 1 as const;
export const CASTING_STATE_SCHEMA_VERSION = 1 as const;
export const CASTING_WORKFLOW_SCHEMA_VERSION = 1 as const;
export const CASTING_ROLL_RECEIPT_SCHEMA_VERSION = 1 as const;
export const ACTIVE_POWER_EFFECT_SCHEMA_VERSION = 1 as const;
export const SPONTANEOUS_PRECEDENT_SCHEMA_VERSION = 1 as const;

export type CastingChannelV1 = "magick" | "faith";
export type PowerKindV1 = "spell" | "miracle";

export const WIND_IDS = [
  "blue.crosswind", "brown.howler", "yellow.cairn", "green.briar", "gray.murk",
  "purple.toll", "red.brand", "white.lye", "foul.miasma", "first.aether",
] as const;
export type CastingWindId = typeof WIND_IDS[number];

export const FACE_IDS = [
  "bygorr", "corvis", "dominus", "furnos", "minera", "nox", "thonjun", "ynir",
] as const;
export type FaceId = typeof FACE_IDS[number];

export type CastingAffiliationIdV1 = CastingWindId | FaceId;
export type PowerConfigurationStatusV1 = "configured" | "needsConfiguration" | "unsupported";
export type PowerMechanicsSourceV1 = "canonicalRegistry" | "approvedPrecedent" | "legacyEnvelope";

export type PowerTargetPolicyV1 =
  | { kind: "self" }
  | { kind: "singleToken" }
  | { kind: "multipleTokens"; maximum: number }
  | { kind: "fixedTokenCount"; count: number }
  | { kind: "formulaTokenCount"; count: PowerFormulaV1 }
  | { kind: "area"; radiusFeet: number; includesCasterToken: boolean }
  | { kind: "mob" }
  | { kind: "object" | "carriedItem" | "location" | "corpse" | "gmChoice" }
  | { kind: "narrative" };

export type PowerRangeV1 =
  | { kind: "self" | "touch" }
  | { kind: "feet"; feet: 5 | 10 | 15 | 30 | 60 | 90 | 120 }
  | { kind: "miles"; miles: 0.5 | 1 }
  | { kind: "knownLocation" | "narrative" };

export type PowerDurationV1 =
  | { kind: "instant" | "permanent" | "concentration" | "untilUsed" | "untilCondition" | "narrative" }
  | { kind: "fixedRounds"; rounds: number }
  | { kind: "fixed"; amount: number; unit: "minutes" | "hours" | "days" | "seasons" }
  | { kind: "dice"; count: number; faces: 6; multiplier: 1 | 10; unit: "rounds" | "minutes" | "hours" | "days" | "years" };

export type PowerFormulaV1 =
  | { kind: "fixed"; value: number }
  | { kind: "dice"; count: number; faces: 6; exploding: boolean; multiplier?: number }
  | { kind: "abilityBonus"; ability: "muscle" | "robustness" | "agility" | "quickness" | "finesse" | "intelligence" | "willpower" | "personality" | "highest"; multiplier?: number; offset?: number }
  | { kind: "favoredAbilityBonus"; multiplier?: number; offset?: number }
  | { kind: "tier"; multiplier?: number; offset?: number }
  | { kind: "effectRank"; rank: 1 | 3 | 5 | 8; multiplier?: number; offset?: number }
  | { kind: "rolledDuration"; multiplier?: number; offset?: number };

export interface PowerEffectNodeBaseV1 {
  nodeId: string;
  timing: "onSuccess" | "onEffect" | "onBacklash" | "onDurationTick";
  targetRef: "caster" | "branch" | "area" | "gmChoice";
  automation: "automatic" | "gmInput" | "externalContent" | "unsupported";
  visibility: "public" | "ownersAndGm" | "gmOnly";
  sourceTextRef: string;
}

export type PowerEffectNodeV1 = PowerEffectNodeBaseV1 & (
  | { kind: "ratedCondition"; conditionId: string; rating: PowerFormulaV1; locationPolicy?: "none" | "declared" | "randomGeneral" | "randomSpecific" }
  | { kind: "directDamage"; damage: PowerFormulaV1; protectionPolicy: "none" | "soak" | "armorAndSoak" | "declared"; locationPolicy: "none" | "declared" | "randomGeneral" | "randomSpecific" }
  | { kind: "injuryTreatment"; conditionIds: readonly string[]; amount: PowerFormulaV1 }
  | { kind: "modifier"; checkPurpose: string; percentDelta?: number; hitsDelta?: number }
  | { kind: "movement"; distance: PowerFormulaV1; direction: "away" | "toward" | "chosen" }
  | { kind: "forcedOutcome"; outcome: "automaticFailure" | "automaticSuccess" | "criticalSuccess" | "cannotRout" | "fallProne" }
  | { kind: "rollPermission"; permission: "reverse" | "reroll" }
  | { kind: "inventory"; operation: "consume" | "destroyHeld" | "destroyWorn" | "grantSilver"; quantity?: PowerFormulaV1 }
  | { kind: "temporaryEquipment"; equipmentKind: "weapon" | "armor"; definitionId: string }
  | { kind: "quarrelRequest"; statId: string; fixedHits: number }
  | { kind: "summonReference"; referenceId: string; hitDice?: PowerFormulaV1 }
  | { kind: "suppression"; suppressionId: string }
  | { kind: "corpse"; operation: "preserve" | "reanimate" | "question" }
  | { kind: "transformation"; referenceId: string }
  | { kind: "anatomyEffect"; operation: "restore" | "remove" | "replace"; selector?: string }
  | { kind: "gmChoice"; choiceId: string; options: readonly string[] }
  | { kind: "narrativeOnly"; summary: string }
  | { kind: "externalContent"; contentKind: string; reference: string }
  | { kind: "unsupported"; reasonCode: string }
);

export interface PowerCostV1 {
  costId: string;
  timing: "onPrepare" | "onAttempt" | "perCastingCheck" | "onSuccess" | "onEffect" | "onBacklash" | "onDurationTick";
  kind: "silver" | "item" | "condition" | "corruption" | "stress" | "action";
  amount: number;
  itemCatalogId?: string;
}

export interface PowerItemDataV1 {
  schemaVersion: typeof POWER_ITEM_SCHEMA_VERSION;
  registryVersion: typeof POWER_CONTENT_REGISTRY_VERSION;
  kind: PowerKindV1;
  canonicalId: string | null;
  configurationStatus: PowerConfigurationStatusV1;
  mechanicsSource: PowerMechanicsSourceV1;
  name: string;
  castingHits: number;
  windId?: CastingWindId;
  faceId?: FaceId;
  domains?: readonly string[];
  offices?: readonly string[];
  favoredAbilityId?: string;
  target: PowerTargetPolicyV1;
  range: PowerRangeV1;
  duration: PowerDurationV1;
  effects: readonly PowerEffectNodeV1[];
  costs: readonly PowerCostV1[];
  surgeOrTrialIds: readonly string[];
  sourceText: string;
  sourceCitation: string;
  sourceHash: string;
  legacy?: { original: Readonly<Record<string, unknown>>; warnings: readonly string[] };
}

export interface CastingRatingAdjustmentV1 {
  adjustmentId: string;
  sourceKind: "talent" | "condition" | "armor" | "vestments" | "temporary" | "gmAttested";
  sourceUuid?: string;
  label: string;
  delta: number;
  cap?: number;
}

export interface CastingPowerAccessV1 {
  powerId: string;
  sourceId: string;
  grantedAtRevision: number;
}

export interface CastingMemorizationV1 {
  memorizationId: string;
  powerId: string;
  proposedByUserId: string;
  approvedByUserId?: string;
  status: "proposed" | "approved" | "rejected" | "revoked";
  revision: number;
}

export interface CastingStateEventV1 { eventId: string; type: string; revision: number; timestamp: number; payload: Readonly<Record<string, unknown>>; }
export interface CastingStateReceiptV1 { receiptId: string; commandId: string; payloadHash: string; status: "completed" | "compensated" | "needsRecovery"; result: Readonly<Record<string, unknown>>; }

export interface ActorCastingStateV1 {
  schemaVersion: typeof CASTING_STATE_SCHEMA_VERSION;
  revision: number;
  affinities: readonly CastingWindId[];
  devotions: readonly FaceId[];
  learnedPowers: readonly CastingPowerAccessV1[];
  memorizedPowers: readonly CastingMemorizationV1[];
  spontaneousPrecedentIds: readonly string[];
  adjustments: readonly CastingRatingAdjustmentV1[];
  rerollProviders: readonly {
    providerId: string;
    providerKind?: "anointment" | "circleOfPower";
    sourceId: string;
    usesRemaining: number;
    reset: "session" | "scene" | "never";
    targetTokenUuid?: string;
    sourceTokenUuid?: string;
    remainingRounds?: number;
  }[];
  suppressions: readonly { suppressionId: string; sourceId: string; usesRemaining: number; reset: "session" | "never" }[];
  activeEffects: readonly ActivePowerEffectV1[];
  activeEffectIds: readonly string[];
  receipts: readonly CastingStateReceiptV1[];
  events: readonly CastingStateEventV1[];
  warnings: readonly string[];
}

export interface CastingRatingsV1 { magick: number; faith: number; }

export interface CastingChannelProfileV1 {
  channel: CastingChannelV1;
  baseRating: number;
  effectiveMaximum: number;
  cap: number | null;
  adjustments: readonly CastingRatingAdjustmentV1[];
  blockers: readonly string[];
}

export interface CastingProfileV1 {
  actorUuid: string;
  actorLabel: string;
  revision: number;
  state: ActorCastingStateV1;
  magick: CastingChannelProfileV1;
  faith: CastingChannelProfileV1;
  visiblePowerIds: readonly string[];
  warnings: readonly string[];
}

export interface CastingDieChainV1 {
  rootDieId: string;
  faces: readonly number[];
  total: number;
  replacedByChainId?: string;
}

export interface CastingRollReceiptV1 {
  schemaVersion: typeof CASTING_ROLL_RECEIPT_SCHEMA_VERSION;
  receiptId: string;
  commandId: string;
  workflowId: string;
  workflowRevision: number;
  authorityUserId: string;
  selectedPool: number;
  effectiveMaximum: number;
  baseRating: number;
  adjustments: readonly CastingRatingAdjustmentV1[];
  blockers: readonly string[];
  rootDice: readonly CastingDieChainV1[];
  replacementChains: readonly CastingDieChainV1[];
  contributions: readonly { sourceId: string; label: string; amount: number }[];
  rollTotal: number;
  progressBefore: number;
  progressAfter: number;
  faceHistogram: Readonly<Record<string, number>>;
  pairCount: number;
  eightsCount: number;
  allOnes: boolean;
  backlashStepsAdded: number;
  outcome: "incomplete" | "completed" | "terminalAllOnes";
  createdAt: number;
}

export type CastingWorkflowStatusV1 =
  | "configuring" | "awaitingCastingRoll" | "awaitingContinuation" | "terminalRollFailure"
  | "awaitingBacklashChoice" | "awaitingBacklashResolution" | "awaitingGmInput"
  | "committingCosts" | "awaitingTargetResponses" | "resolvingTargets" | "completed"
  | "endedIncomplete" | "failedAllOnes" | "cancelled" | "compensated" | "needsRecovery";

export type CastingTargetBranchStatusV1 = "pending" | "awaitingResponse" | "deferred" | "responseResolved" | "ready" | "resolving" | "resolved" | "blocked" | "externalContent" | "compensated" | "needsRecovery";

export interface CastingTargetBranchV1 {
  branchId: string;
  order: number;
  tokenUuid: string;
  actorUuid: string;
  tokenLabel: string;
  actorLabel: string;
  expectedTokenRevision: number;
  expectedActorRevision: number;
  expectedEffectRevision: number;
  expectedInventoryRevision: number;
  expectedCombatRevision?: number;
  requiredResponseKind?: "check" | "quarrel";
  representedOwnerUserId?: string;
  declaredLocation?: "head" | "torso" | "leftArm" | "rightArm" | "leftLeg" | "rightLeg";
  status: CastingTargetBranchStatusV1;
  responseResolutionId?: string;
  nodeResults: readonly Readonly<Record<string, unknown>>[];
  resolutionIds: readonly string[];
}

export interface CastingWorkflowRecordV1 {
  schemaVersion: typeof CASTING_WORKFLOW_SCHEMA_VERSION;
  workflowId: string;
  revision: number;
  status: CastingWorkflowStatusV1;
  representedUserId: string;
  casterActorUuid: string;
  casterTokenUuid: string;
  casterActorLabel: string;
  casterTokenLabel: string;
  sourceItemUuid: string;
  castingMode: "listedExtended" | "spontaneousSingle" | "battlePrayerNoRoll";
  spontaneousPrecedentId?: string;
  spontaneousPrecedentRevision?: number;
  fallbackPowerSnapshot?: PowerItemDataV1;
  powerSnapshot: PowerItemDataV1;
  registryVersion: typeof POWER_CONTENT_REGISTRY_VERSION;
  selectedPool: number;
  effectiveMaximum: number;
  castingHits: number;
  accumulatedTotal: number;
  backlashSteps: number;
  terminalIntent?: "complete" | "endedIncomplete" | "failedAllOnes";
  backlashPayment?: "rollTable" | "takeCorruption" | "takeStress";
  backlashResult?: Readonly<{ severity: "none" | "petty" | "great" | "cataclysmic"; tableEntry: number; referenceId: string; summary: string; sourceHash: string; executionPolicy: "gmInput" | "externalContent"; randomReceipts: readonly Readonly<{ receiptId: string; severity: "petty" | "great" | "cataclysmic"; rawD10: number; modifier: number; unclamped: number; finalEntry: number }>[] }>;
  rollReceipts: readonly CastingRollReceiptV1[];
  branches: readonly CastingTargetBranchV1[];
  activeEffectIds: readonly string[];
  events: readonly CastingStateEventV1[];
  receipts: readonly CastingStateReceiptV1[];
  resolutionIds: readonly string[];
  providers?: Readonly<{
    lodestoneSplinter?: Readonly<{ itemId: string; itemUuid: string; catalogId: string; inventoryCommandId: string; corruptionResolutionIds: readonly string[] }>;
  }>;
  recovery?: Readonly<Record<string, unknown>>;
}

export interface ActivePowerEffectV1 {
  schemaVersion: typeof ACTIVE_POWER_EFFECT_SCHEMA_VERSION;
  effectId: string;
  revision: number;
  status: "active" | "expired" | "dispelled" | "compensated" | "needsRecovery";
  resolutionId?: string;
  sourceItemUuid: string;
  casterTokenUuid: string;
  targetTokenUuid: string;
  targetActorUuid: string;
  effectNodeId: string;
  remaining: number;
  unit: "rounds" | "minutes" | "hours" | "days" | "seasons";
  durationReceiptId?: string;
}

export interface SpontaneousPrecedentV1 {
  schemaVersion: typeof SPONTANEOUS_PRECEDENT_SCHEMA_VERSION;
  precedentId: string;
  revision: number;
  status: "draft" | "proposed" | "approved" | "rejected" | "archived";
  channel: CastingChannelV1;
  affiliationId: CastingAffiliationIdV1;
  intent: string;
  minimumBand: 0 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | 40 | 45 | 50;
  fallbackPrecedentId?: string;
  power: PowerItemDataV1;
  authorUserId: string;
  ownerActorUuid: string;
  approvedByUserId?: string;
  campaignId?: string;
}

export type CastingCommandKindV1 =
  | "casting.prepare" | "casting.roll" | "casting.rerollDie" | "casting.channel" | "casting.continue"
  | "casting.endIncomplete" | "casting.chooseBacklashPayment" | "casting.useBacklashSuppression"
  | "casting.resolveBacklash" | "casting.submitGmInput" | "casting.submitTargetResponse" | "casting.commit"
  | "casting.cancel" | "casting.recover" | "casting.correct" | "casting.duration.advance" | "casting.effect.dispel"
  | "casting.session.resetUses" | "casting.profile.configureNpcRatings" | "casting.affiliation.set"
  | "casting.provider.lodestoneChunk.consume"
  | "casting.provider.anointment.create" | "casting.provider.circleOfPower.create"
  | "casting.provider.duration.advance"
  | "casting.power.grantLearned" | "casting.power.removeLearned" | "casting.memorization.propose"
  | "casting.memorization.approve" | "casting.power.configureLegacy" | "spontaneous.prepare"
  | "spontaneous.propose" | "spontaneous.approve" | "spontaneous.reject" | "spontaneous.commit"
  | "casting.precedent.revise" | "casting.precedent.archive";

export interface CastingCommandEnvelopeV1 {
  schemaVersion: 1;
  commandId: string;
  kind: CastingCommandKindV1;
  representedUserId: string;
  workflowMessageUuid?: string;
  expectedWorkflowRevision?: number;
  actorUuid?: string;
  tokenUuid?: string;
  expectedActorRevision?: number;
  itemUuid?: string;
  expectedItemRevision?: number;
  expectedCastingStateRevision?: number;
  expectedWorldResolutionRevision?: number;
  payload: Readonly<Record<string, unknown>>;
}

export interface CastingWorldStateV1 {
  schemaVersion: 1;
  registryVersion: typeof POWER_CONTENT_REGISTRY_VERSION;
  revision: number;
  currentSessionLabel: string;
  precedents: readonly SpontaneousPrecedentV1[];
  precedentIds: readonly string[];
  activeEffectIds: readonly string[];
  events: readonly CastingStateEventV1[];
  receipts: readonly CastingStateReceiptV1[];
  migrationReceipts: readonly CastingStateReceiptV1[];
}
