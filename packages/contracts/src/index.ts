export const WITCH_IRON_API_VERSION = "0.9.0" as const;
export const EQUIPMENT_SCHEMA_VERSION = 3 as const;
export const INJURY_SCHEMA_VERSION = 2 as const;
export const ACTOR_EFFECT_SCHEMA_VERSION = 1 as const;
export const ACTOR_ANATOMY_SCHEMA_VERSION = 1 as const;
export const WORLD_SCHEMA_VERSION = 7 as const;
export const COMBAT_WORKFLOW_SCHEMA_VERSION = 2 as const;
export const COMBAT_INSTINCT_SCHEMA_VERSION = 1 as const;
export const CHECK_SETUP_SCHEMA_VERSION = 2 as const;
export const MOB_SCHEMA_VERSION = 1 as const;
export const MOB_FORMATION_SCHEMA_VERSION = 1 as const;
export const MOB_ATTACK_SCHEMA_VERSION = 1 as const;

export type CheckOutcome = "critical" | "success" | "failure" | "fumble";
export type QuarrelOutcome = "victory" | "victory-at-cost" | "failure";
export const ABILITY_IDS = [
  "muscle",
  "robustness",
  "agility",
  "quickness",
  "finesse",
  "intelligence",
  "willpower",
  "personality",
] as const;
export type AbilityId = (typeof ABILITY_IDS)[number];
export type ActorCheckStatId = AbilityId | "score";
export type CheckPurpose = "general" | "combat-initiation" | "combat-response" | "initiative" | "medical-aid" | "surgery" | "after-care" | "quarrel" | "mob-rout-steel" | "mob-rout-leadership";
export type CheckTag = "physical" | "mental" | "visual" | "auditory" | "movement" | "melee" | "ranged" | "social" | "magick" | "treatment" | "combat-response";
export type CheckModifierSourceType = "condition" | "equipment" | "maneuver" | "situational";
export interface CheckSituationalModifier { id: string; label: string; targetDelta: number; hitsDelta: number; required?: boolean; }
export interface CheckContext {
  actorUuid: string;
  statId: ActorCheckStatId;
  purpose: CheckPurpose;
  tags: CheckTag[];
  targetActorUuid?: string;
  targetIsMob?: boolean;
  weaponItemId?: string;
  workflowMessageUuid?: string;
  attackMode?: CombatAttackMode;
  combatActionId?: CombatActionId;
  locations?: HitLocation[];
  situationalModifiers?: CheckSituationalModifier[];
}
export interface CheckModifierOption {
  id: string;
  sourceType: CheckModifierSourceType;
  sourceUuid?: string;
  label: string;
  description?: string;
  targetDelta: number;
  hitsDelta: number;
  selection: "required" | "recommended" | "optional";
  stackGroup?: string;
  stackRule?: "stack" | "highest" | "lowest" | "exclusive";
}
export interface CheckManeuverOption { id: string; label: string; description?: string; targetDelta: number; hitsDelta: number; }
export interface CheckSetupSelection {
  sourceRevision: string;
  selectedModifierIds: string[];
  selectedManeuverIds?: string[];
  /** Retained for persisted 0.6 combat cards. */
  selectedManeuverId?: string;
  calledShot?: Pick<CombatCalledShot, "generalLocation" | "specificLocationRoll">;
}
export interface CheckSetupSnapshot {
  schemaVersion: typeof CHECK_SETUP_SCHEMA_VERSION;
  context: CheckContext;
  sourceRevision: string;
  baseTarget: number;
  selectedModifierIds: string[];
  selectedModifiers: CheckModifierOption[];
  finalTarget: number;
  hitsDelta: number;
  selectedManeuverIds: string[];
  calledShot?: Pick<CombatCalledShot, "generalLocation" | "specificLocationRoll">;
  /** Retained for persisted 0.6 combat cards. */
  selectedManeuverId?: string;
  rulesVersion: typeof WITCH_IRON_API_VERSION;
}
export interface CheckPreview {
  context: CheckContext;
  sourceRevision: string;
  baseTarget: number;
  options: CheckModifierOption[];
  defaultModifierIds: string[];
  legalManeuvers: CheckManeuverOption[];
  finalTarget: number;
  hitsDelta: number;
}

export interface CheckRequest {
  target: number;
  roll?: number;
  difficultyModifier?: number;
  hitModifier?: number;
  reverse?: boolean;
  /** Signed roll adjustment paid for with Luck, applied after Reverse. */
  luckModifier?: number;
}

export type CheckRollRequest = Omit<CheckRequest, "target">;

export interface CheckResult {
  target: number;
  modifiedTarget: number;
  originalRoll: number;
  roll: number;
  reversed: boolean;
  naturalHits: number;
  hits: number;
  outcome: CheckOutcome;
  setup?: CheckSetupSnapshot;
}

export interface QuarrelRequest {
  initiator: CheckRequest;
  opposition: CheckRequest;
}

export interface QuarrelResult {
  initiator: CheckResult;
  opposition: CheckResult;
  netHits: number;
  outcome: QuarrelOutcome;
}

export const RATED_CONDITION_IDS = [
  "aflame",
  "bleed",
  "poison",
  "blind",
  "deaf",
  "pain",
  "corruption",
  "stress",
  "fatigue",
  "entangle",
  "helpless",
  "stun",
  "trauma",
] as const;

export type RatedConditionId = (typeof RATED_CONDITION_IDS)[number];
export const HIT_LOCATIONS = ["head", "torso", "leftArm", "rightArm", "leftLeg", "rightLeg"] as const;
export type HitLocation = (typeof HIT_LOCATIONS)[number];

export const INJURY_TARGET_IDS = [
  "head.nose", "head.jaw", "head.ear.left", "head.ear.right", "head.eye.left", "head.eye.right", "head.neck", "head.skull",
  "torso.shoulder.left", "torso.shoulder.right", "torso.pelvis", "torso.ribCage", "torso.guts", "torso.liverKidney", "torso.heartLung",
  "arm.hand.left", "arm.forearm.left", "arm.upperArm.left", "arm.hand.right", "arm.forearm.right", "arm.upperArm.right",
  "leg.foot.left", "leg.shin.left", "leg.thigh.left", "leg.foot.right", "leg.shin.right", "leg.thigh.right",
] as const;
export type InjuryTargetId = (typeof INJURY_TARGET_IDS)[number];
export type AnatomyPartId = "head" | "torso" | "arm" | "leg" | "nose" | "jaw" | "ear" | "eye" | "neck" | "shoulder" | "hand" | "forearm" | "upperArm" | "foot" | "shin" | "thigh" | "finger" | "toe" | "tooth";
export type AnatomyPartCategory = "head" | "torso" | "arm" | "leg" | "sensory" | "physical" | "limb" | "extremity";
export type BodySide = "left" | "right" | "none";
export type BodyPartInstanceId = string;

export interface AnatomyPartDefinition {
  instanceId: BodyPartInstanceId;
  partId: AnatomyPartId;
  label: string;
  generalLocation: HitLocation;
  side: BodySide;
  categories: AnatomyPartCategory[];
  parentInstanceId?: BodyPartInstanceId;
  quantity?: number;
}
export interface AnatomyProfileDefinition { id: string; label: string; parts: AnatomyPartDefinition[]; }
export type AnatomyPartSelector =
  | { type: "instance"; instanceId: BodyPartInstanceId; includeDescendants?: false }
  | { type: "instanceWithDescendants"; instanceId: BodyPartInstanceId; includeDescendants: true }
  | { type: "matching"; partId: AnatomyPartId; side?: BodySide; includeDescendants?: false }
  | { type: "matchingWithDescendants"; partId: AnatomyPartId; side?: BodySide; includeDescendants: true };

export interface BodyPartQuantityState { total: number; present: number; functional: number; replaced: number; }
export interface ActorBodyPartState {
  instanceId: BodyPartInstanceId;
  integrity: "intact" | "damaged" | "missing";
  function: "functional" | "impaired" | "lost";
  permanence: "temporary" | "permanent";
  replacement: { status: "none" | "replaced"; itemUuid?: string };
  quantity?: BodyPartQuantityState;
  contributionIds: string[];
}

export type InjuryStatusId = "speechless" | "suffocating" | "lostSmell" | "amnesia";
export type ImmediateInstructionId = "fallProne" | "disarm";
export type MortalResultId = "dead" | "brainDead";
export type TreatmentProcedureId =
  | "genericMedicalAid" | "genericSurgery"
  | "nasalRealignment" | "nasalReconstruction" | "eyeReinsertion"
  | "jawboneSetting" | "jawboneReattachment" | "airwayClearance" | "cervicalAlignment"
  | "earCanalClearance" | "innerEarRepair" | "brainPressureRelief" | "skullMending"
  | "shoulderReconstruction" | "pelvicBoneMending" | "spinalStabilization" | "abdominalStitching"
  | "handRebuilding" | "forearmBoneSetting" | "totalArmReconstruction"
  | "footRebuilding" | "shinBoneSetting" | "totalLegReconstruction";
export type AfterCareProcedureId = "cleanUp" | "closeUp";
export type DiseaseId = "trenchBite" | "corpseblight" | "consumption";
export type CanonicalInjuryId = string;
export type InjuryLabelId = string;

export interface RatedConditionEffect { type: "ratedCondition"; conditionId: RatedConditionId; rating: number; location?: HitLocation; }
export interface ConditionAdjustmentEffect { type: "conditionAdjustment"; conditionId: RatedConditionId; delta: number; location?: HitLocation; }
export interface PersistentStatusEffect { type: "status"; statusId: InjuryStatusId; duration?: { unit: "round" | "minute" | "hour" | "session"; value: number }; }
export interface ImmediateInstructionEffect { type: "immediateInstruction"; instructionId: ImmediateInstructionId; }
export interface MortalResultEffect { type: "mortalResult"; result: MortalResultId; }
export interface AnatomyEffect { type: "anatomy"; selector: AnatomyPartSelector; integrity?: "damaged" | "missing"; function?: "impaired" | "lost"; permanence?: "temporary" | "permanent"; }
export interface QuantityLossEffect { type: "quantityLoss"; selector: AnatomyPartSelector; formula: "1d4" | "1d10"; integrity: "missing"; permanence: "permanent"; }
export type InjuryEffectDefinition = RatedConditionEffect | ConditionAdjustmentEffect | PersistentStatusEffect | ImmediateInstructionEffect | MortalResultEffect | AnatomyEffect | QuantityLossEffect;

export type TreatmentFailure =
  | { type: "permanent"; effectIndexes?: number[]; effectGroupId?: string }
  | { type: "fatal" }
  | { type: "condition"; conditionId: RatedConditionId; rating: number };
export interface InjuryTreatmentDefinition {
  requirement: "none" | "medicalAid" | "surgery";
  procedureId?: TreatmentProcedureId;
  difficulty?: number;
  failure?: TreatmentFailure;
  afterCare?: { procedureId: AfterCareProcedureId; difficulty: number; failure: { type: "disease"; diseaseId: DiseaseId } };
}
export interface CanonicalInjuryEntry {
  id: CanonicalInjuryId;
  labelId: InjuryLabelId;
  generalLocation: HitLocation;
  targetId: InjuryTargetId;
  unitsRange: number[];
  damageRank: number;
  sourceStatus: "resolved" | "unresolved";
  sourceNote?: string;
  effects: InjuryEffectDefinition[];
  treatment: InjuryTreatmentDefinition;
}
export interface ResolvedInjuryEffect {
  effectIndex: number;
  definition: InjuryEffectDefinition;
  targetInstanceIds: BodyPartInstanceId[];
  lifecycle?: EffectContributionLifecycle;
  resolution?: "resolved" | "legacyUnknown";
  roll?: { formula: "1d4" | "1d10"; result: number };
  resolvedQuantity?: number;
  instructionState?: "recorded" | "acknowledged" | "historical";
}
export type EffectContributionLifecycle = "active" | "inactive" | "preservedPermanent";
export interface AppliedEffectContribution {
  id: string;
  sourceUuid: string;
  sourceType?: "injury" | "manual" | "legacy" | "override";
  canonicalEntryId?: CanonicalInjuryId;
  effectIndex: number;
  lifecycle: EffectContributionLifecycle;
  effect: ResolvedInjuryEffect;
  occurredAt?: number;
  reason?: string;
}
export interface ImmediateInstructionRecord {
  contributionId: string;
  sourceUuid: string;
  occurredAt: number;
  state: "recorded" | "acknowledged" | "historical";
  instructionId: ImmediateInstructionId;
}
export interface ActorAnatomyProjection {
  schemaVersion: typeof ACTOR_ANATOMY_SCHEMA_VERSION;
  sourceEffectRevision: number;
  profileId: string;
  parts: Record<BodyPartInstanceId, ActorBodyPartState>;
  contributionIds: string[];
}
export interface ActorStatusProjection { statusId: InjuryStatusId; contributionIds: string[]; }
export interface ActorMortalResultProjection { result: MortalResultId; contributionIds: string[]; }
export interface EffectCommandReceipt {
  commandId: string;
  commandType: string;
  state: "prepared" | "applied" | "compensated";
  rolls: number[];
  createdAt: number;
  documentId?: string;
  result?: Readonly<Record<string, unknown>>;
}
export interface ActorEffectState {
  schemaVersion: typeof ACTOR_EFFECT_SCHEMA_VERSION;
  revision: number;
  profileId: string;
  manualContributions: AppliedEffectContribution[];
  anatomyOverrides: AppliedEffectContribution[];
  receipts: EffectCommandReceipt[];
  anatomy: ActorAnatomyProjection;
  statuses: ActorStatusProjection[];
  mortalResults: ActorMortalResultProjection[];
  instructions: ImmediateInstructionRecord[];
}
export interface LegalActionDescriptor {
  id: string;
  commandType: WitchIronCommand["type"];
  actorUuid: string;
  label: string;
  constraints: Readonly<Record<string, unknown>>;
}
export interface ActorAnatomyPartProfile extends AnatomyPartDefinition { state: ActorBodyPartState; }
export interface ActorAnatomyProfile {
  actorUuid: string;
  actorName: string;
  schemaVersion: typeof ACTOR_ANATOMY_SCHEMA_VERSION;
  effectRevision: number;
  profileId: string;
  parts: ActorAnatomyPartProfile[];
  conditions: RatedCondition[];
  statuses: ActorStatusProjection[];
  mortalResults: ActorMortalResultProjection[];
  instructions: ImmediateInstructionRecord[];
  injuryItemUuids: string[];
  legalActions: LegalActionDescriptor[];
}

export type EquipmentItemType = "weapon" | "armor" | "injury";
export type WeaponTraitId = string;
export type ArmorTraitId = string;
export type InjurySpecificLocationId = string;
export type InjuryTreatmentTypeId = string;

export interface EquipmentWear {
  current: number;
  maximum: number;
  remaining: number;
}

export interface WeaponData {
  schemaVersion: typeof EQUIPMENT_SCHEMA_VERSION;
  baseDamage: number;
  wear: number;
  equipped: boolean;
  range: number;
  attackMode: CombatAttackMode;
  checkStatId: ActorCheckStatId;
  /** Stable catalog key when this Item was created from authoritative content. */
  catalogId: string;
  /** Ambiguous legacy Weapons cannot enter combat until explicitly reviewed. */
  configurationStatus: "configured" | "needsConfiguration";
  mechanicsSource: "catalog" | "explicit" | "provisional";
  traitIds: WeaponTraitId[];
  encumbrance: number;
  description: string;
}

export interface WeaponProfile extends WeaponData {
  itemId: string;
  itemUuid: string;
  name: string;
  effectiveDamage: number;
  wearState: EquipmentWear;
  destroyed: boolean;
}

export interface ArmorData {
  schemaVersion: typeof EQUIPMENT_SCHEMA_VERSION;
  armorValue: number;
  coveredLocations: HitLocation[];
  wearByLocation: Record<HitLocation, number>;
  equipped: boolean;
  traitIds: ArmorTraitId[];
  encumbrance: number;
  description: string;
}

export interface ArmorProfile extends ArmorData {
  itemId: string;
  itemUuid: string;
  name: string;
  effectiveArmorByLocation: Record<HitLocation, number>;
  wearStateByLocation: Record<HitLocation, EquipmentWear>;
  destroyedLocations: HitLocation[];
  destroyed: boolean;
}

export interface InjuryData {
  schemaVersion: typeof INJURY_SCHEMA_VERSION;
  canonicalEntryId: CanonicalInjuryId | null;
  targetId: InjuryTargetId | null;
  generalLocation: HitLocation;
  specificLocationId: InjurySpecificLocationId;
  specificLocationLabel: string;
  damage: number;
  severity: InjurySeverity;
  description: string;
  effect: string;
  appliedConditions: RatedCondition[];
  treatmentType: InjuryTreatmentTypeId;
  treatmentDifficulty: number;
  treatmentProcedure?: string;
  failedTreatment?: string;
  afterCare?: string;
  afterCareDifficulty?: number;
  failedAfterCare?: string;
  stabilized: boolean;
  treated: boolean;
  resolvedEffects: ResolvedInjuryEffect[];
  treatment: InjuryTreatmentDefinition;
  legacy?: { unmapped: boolean; originalSpecificLocationId?: string };
}

export interface InjuryProfile extends InjuryData {
  itemId: string;
  itemUuid: string;
  name: string;
}

export interface ActorCombatProfile {
  actorUuid: string;
  actorName?: string;
  actorType?: string;
  baseDamage: number;
  legacyWeaponDamageFallback: number;
  selectedWeapon?: WeaponProfile;
  weapons: WeaponProfile[];
  equippedWeapons: WeaponProfile[];
  ambiguousWeaponItemIds: string[];
  armor: ArmorProfile[];
  armorValueByLocation: Record<HitLocation, number>;
  baseSoakByLocation: Record<HitLocation, number>;
  finalSoakByLocation: Record<HitLocation, number>;
  weaponWearCapacity?: EquipmentWear;
  armorWearCapacityByLocation: Record<HitLocation, EquipmentWear>;
  injuries: InjuryProfile[];
  trauma: RatedCondition[];
}

export type CombatParticipantRole = "initiator" | "opposition";
export type CombatAttackMode = "melee" | "ranged";
export type CombatActionId = "weaponAttack" | "weaponResponse" | "dodge";
export type CombatAttackManeuver = "standard" | "charge" | "calledShot";
export type CombatResponseManeuver = "melee" | "dodge" | "lightFoot" | "giveGround" | "brace";
export type CombatInstinctExecutionMode = "askGM" | "propose" | "autoCommit";
export type LocationPolicy = "manual" | "randomLegal" | "lowestProjectedDamage" | "highestEffectiveProtection" | "protectHead" | "preferCovered";
export type LocationTieBreaker = "lowestProjectedDamage" | "highestEffectiveProtection" | "lowestLocationSortIndex" | "authoritativeRandom";
export type CoverPolicyMode = "manual" | "configured" | "none";
export type BattleWearPolicyGoal = "manual" | "neverSpend" | "minimizeFinalDamage" | "preventInjuryIfPossible" | "maximizeFinalDamage";
export type CombatInstinctDecisionType = "coverAndInitialLocation" | "calledShotCoverReview" | "locationChoice" | "battleWearAllocation";
export type CoverLocationState = Readonly<Record<HitLocation, boolean>>;

export interface CombatInstinctProfile {
  schemaVersion: typeof COMBAT_INSTINCT_SCHEMA_VERSION;
  executionMode: CombatInstinctExecutionMode;
  locationPolicy: LocationPolicy;
  locationTieBreakers: LocationTieBreaker[];
  coverPolicy: { mode: CoverPolicyMode; locations: CoverLocationState; sourceLabel?: string };
  battleWearPolicy: {
    offensiveGoal: BattleWearPolicyGoal;
    defensiveGoal: BattleWearPolicyGoal;
    maximumWeaponWear: number;
    maximumArmorWear: number;
    neverBreakEquipment: boolean;
    allowZeroDamagePrevention: boolean;
  };
}

export interface CombatCoverSnapshot {
  snapshotId: string;
  workflowId: string;
  sourceRevision: number;
  actingDefenderActorUuid: string;
  locations: CoverLocationState;
  sourceLabel?: string;
  declaredByUserId: string;
  declaredAt: string;
  commandId: string;
  confirmed: true;
}

export interface BlockedByCoverResolution {
  outcome: "blockedByCover";
  resolvedAt: string;
  resolvedByUserId: string;
  actingAttacker: CombatParticipantRole;
  actingDefender: CombatParticipantRole;
  attackerActorUuid: string;
  defenderActorUuid: string;
  initialLocation: HitLocation;
  locationPath: HitLocation[];
  finalLocation: HitLocation;
  hitsSpent: number;
  hitsRemaining: number;
  coverSnapshotId: string;
}

export interface CombatOptionPreview {
  previewId: string;
  finalDamage: number;
  minimumDamage: number;
  averageDamage: number;
  maximumDamage: number;
  effectiveProtection: number;
  wouldCreateInjury: boolean;
  mobCasualties?: {
    base: number;
    areaDice: number;
    areaPending: boolean;
    maximumWithoutCap?: number;
  };
  wearSpent: number;
  breaksEquipment: boolean;
}

export interface CombatProposalAlternative {
  optionId: string;
  reason: string;
  preview: CombatOptionPreview;
}

export interface ProposalBase {
  proposalId: string;
  actorUuid: string;
  workflowId: string;
  evaluatedRevision: number;
  createdRevision: number;
  policySchemaVersion: typeof COMBAT_INSTINCT_SCHEMA_VERSION;
  selectedOptionId: string;
  rankedAlternatives: CombatProposalAlternative[];
  createdAt: string;
  createdByUserId: string;
  valid: boolean;
  randomReceipt?: { receiptId: string; selectedIndex: number; optionIds: string[] };
}

export interface CoverAndInitialLocationProposal extends ProposalBase {
  decisionType: "coverAndInitialLocation";
  payload: { locations: CoverLocationState; sourceLabel?: string; initialLocation: HitLocation };
}
export interface CalledShotCoverReviewProposal extends ProposalBase {
  decisionType: "calledShotCoverReview";
  payload: { locations: CoverLocationState; sourceLabel?: string };
}
export interface LocationChoiceProposal extends ProposalBase {
  decisionType: "locationChoice";
  payload: { initialLocation: HitLocation };
}
export interface BattleWearProposalAllocation {
  itemUuid: string;
  location?: HitLocation;
  wear: number;
  legalOptionId: string;
  previewId: string;
}
export interface BattleWearAllocationProposal extends ProposalBase {
  decisionType: "battleWearAllocation";
  payload: { role: "attacker" | "defender"; allocations: BattleWearProposalAllocation[] };
}
export type CombatInstinctProposal = CoverAndInitialLocationProposal | CalledShotCoverReviewProposal | LocationChoiceProposal | BattleWearAllocationProposal;
export interface CombatCalledShot {
  /** Stable canonical Injury-table target. Absent only on legacy persisted cards. */
  targetId?: InjuryTargetId;
  generalLocation: HitLocation;
  specificLocationRoll: number;
  specificLocationLabel: string;
}
export type CombatWorkflowStatus =
  | "awaitingResponse"
  | "awaitingCost"
  | "awaitingCoverAndInitialLocation"
  | "awaitingCoverReview"
  | "awaitingLocation"
  | "awaitingAdjustment"
  | "awaitingBattleWear"
  | "readyToResolve"
  | "resolved"
  | "blockedByCover"
  | "cancelled";

export interface CombatParticipant {
  role: CombatParticipantRole;
  actorUuid: string;
  actorName: string;
  statId: ActorCheckStatId;
  weaponItemId?: string;
  weaponItemUuid?: string;
  weaponName?: string;
  weaponTraitIds?: WeaponTraitId[];
}

export interface AttackerBattleWearCommitment {
  role: "attacker";
  weaponWear: number;
  committedByUserId: string;
}

export interface ArmorWearAllocation {
  armorItemId: string;
  armorItemName?: string;
  amount: number;
}

export interface DefenderBattleWearCommitment {
  role: "defender";
  armorWearAllocations: ArmorWearAllocation[];
  committedByUserId: string;
}

export interface InjuryRollRequest { specificLocationRoll?: number; quantityRolls?: number[] }

export interface ResolvedInjury {
  id: string;
  canonicalEntryId?: CanonicalInjuryId;
  targetId?: InjuryTargetId;
  name: string;
  generalLocation: HitLocation;
  specificLocationId: string;
  specificLocationLabel: string;
  damage: number;
  severity: Exclude<InjurySeverity, "deflected">;
  description: string;
  effect: string;
  treatmentType: string;
  treatmentDifficulty: number;
  treatmentProcedure?: string;
  failedTreatment?: string;
  afterCare?: string;
  afterCareDifficulty?: number;
  failedAfterCare?: string;
  appliedConditions: RatedCondition[];
  resolvedEffects?: ResolvedInjuryEffect[];
  treatment?: InjuryTreatmentDefinition;
}

export interface CombatResolutionRecord {
  resolvedAt: string;
  resolvedByUserId: string;
  actingAttacker: CombatParticipantRole;
  actingDefender: CombatParticipantRole;
  attackerActorUuid: string;
  defenderActorUuid: string;
  initialLocation?: HitLocation;
  locationPath?: HitLocation[];
  finalLocation?: HitLocation;
  hitsSpent: number;
  hitsRemaining: number;
  actorBaseDamage: number;
  weaponEffectiveDamage: number;
  weaponQualityDamage?: number;
  weaponRend?: number;
  weaponShieldArmor?: number;
  weaponWearSpent: number;
  attackerDamage: number;
  actorBaseSoak: number;
  armorEffectiveSoak: number;
  armorAtFinalLocation: Array<{ armorItemId: string; armorName: string; effectiveArmor: number }>;
  armorWearAllocations: ArmorWearAllocation[];
  armorWearRolls: number[];
  armorWearSoak: number;
  defenderSoak: number;
  rawDamage: number;
  finalDamage: number;
  severity: InjurySeverity;
  mobDamage?: MobDamageResolution;
  injury?: ResolvedInjury;
  injuryItemUuid?: string;
  appliedConditions: RatedCondition[];
  weaponRemainingDurability?: number;
  armorRemainingDurability: Array<{ armorItemId: string; armorItemName?: string; remaining: number }>;
}

export interface CombatCancellationRecord {
  cancelledAt: string;
  cancelledByUserId: string;
  reason?: string;
}

export interface CombatResolutionError {
  code: string;
  message: string;
  occurredAt: string;
  compensationSucceeded: boolean;
  recovery?: Readonly<Record<string, unknown>>;
}

export interface CombatWorkflowRecord {
  schemaVersion: typeof COMBAT_WORKFLOW_SCHEMA_VERSION;
  workflowId: string;
  revision: number;
  status: CombatWorkflowStatus;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  initiator: CombatParticipant;
  opposition: CombatParticipant;
  mobParticipants?: Partial<Record<CombatParticipantRole, { bodies: number; scale: MobScale }>>;
  attack?: { mode: CombatAttackMode; maneuver: CombatAttackManeuver; maneuvers?: CombatAttackManeuver[]; hitModifier: number; calledShot?: CombatCalledShot; area?: boolean; areaRadiusFeet?: number };
  response?: {
    maneuver: CombatResponseManeuver;
    maneuvers?: CombatResponseManeuver[];
    hitModifier: number;
    canCounterInjure: boolean;
    movementInstruction?: string;
  };
  avoidance?: {
    avoidedBy: "opposition";
    maneuver: Exclude<CombatResponseManeuver, "melee">;
    netHits: number;
    movementInstruction?: string;
  };
  initiatorCheck: CheckResult;
  oppositionCheck?: CheckResult;
  checkEdits?: Partial<Record<CombatParticipantRole, CombatCheckEditRecord>>;
  checkSetups?: Partial<Record<CombatParticipantRole, CheckSetupSnapshot>>;
  quarrel?: QuarrelResult;
  actingAttacker?: CombatParticipantRole;
  actingDefender?: CombatParticipantRole;
  availableHits?: number;
  cost?: { required: boolean; note?: string; recordedByUserId?: string };
  location?: {
    initial?: HitLocation;
    path?: HitLocation[];
    final?: HitLocation;
    hitsSpent?: number;
    hitsRemaining?: number;
  };
  cover?: CombatCoverSnapshot;
  blockedByCover?: BlockedByCoverResolution;
  coverReceipt?: { commandId: string; resultRevision: number; snapshotId: string };
  terminalReceipt?: { commandId: string; resultRevision: number; outcome: "blockedByCover" };
  proposals?: CombatInstinctProposal[];
  instinctReceipts?: Array<{ commandId: string; proposalId?: string; resultRevision: number; action: "propose" | "approve" | "disable" }>;
  disabledInstinctActorUuids?: string[];
  battleWear?: {
    attacker?: AttackerBattleWearCommitment;
    defender?: DefenderBattleWearCommitment;
  };
  resolution?: CombatResolutionRecord;
  cancellation?: CombatCancellationRecord;
  error?: CombatResolutionError;
  resolutionReceipt?: {
    commandId: string;
    armorWearRolls: number[];
    specificLocationRoll?: number;
    quantityRolls: number[];
    mobAreaRolls?: number[];
  };
}

export interface CombatCheckEditRecord {
  /** Immutable baseline captured before the first edit or reroll. */
  originalCheck: CheckResult;
  luckSpent: number;
  luckModifier: number;
  hitModifier: number;
  rerolls: number;
  updatedByUserId: string;
}

export type InjurySeverity = "deflected" | "minor" | "major" | "severe";
export type MobScale = "none" | "small" | "medium" | "large" | "huge";
export type CreatureSize = "tiny" | "small" | "medium" | "large" | "huge" | "gigantic";

export interface CombatDamageRequest {
  attackerDamage: number;
  defenderSoak: number;
  netHits: number;
  initialLocation: HitLocation;
  locationPath?: HitLocation[];
  weaponWearSpent?: number;
  armorWearSpent?: number;
  armorRolls?: number[];
}

export interface CombatDamageResult {
  initialLocation: HitLocation;
  location: HitLocation;
  locationPath: HitLocation[];
  locationHitsSpent: number;
  remainingHits: number;
  baseDamage: number;
  weaponWearSpent: number;
  weaponWearBonus: number;
  armorWearSpent: number;
  armorRolls: number[];
  armorWearSoak: number;
  finalDamage: number;
  severity: InjurySeverity;
  deflected: boolean;
}

export interface MobDamageRequest {
  bodies: number;
  netDamage: number;
  areaRadiusFeet?: number;
  areaRolls?: number[];
}

export interface MobDamageResult {
  previousBodies: number;
  baseCasualties: number;
  areaRadiusFeet?: number;
  areaDiceCount: number;
  areaPending: boolean;
  areaRolls: number[];
  areaCasualties: number;
  totalCasualties: number;
  bodiesKilled: number;
  remainingBodies: number;
  previousScale: MobScale;
  scale: MobScale;
  scaleDropped: boolean;
  routRequired: boolean;
  attacks: number;
}

export type MobFormationLayout = "cluster" | "line" | "column" | "wedge" | "ring" | "custom";
export type MobAttackSlotState =
  | "pending"
  | "awaitingCheck"
  | "awaitingResponse"
  | "resolving"
  | "blocked"
  | "unblocked"
  | "missed"
  | "resolved"
  | "cancelled"
  | "needsGmRuling";
export type MobAttackSequenceState = "active" | "completed" | "cancelled" | "needsGmRuling";

export interface MobFormationStateV1 {
  schemaVersion: typeof MOB_FORMATION_SCHEMA_VERSION;
  layoutId: MobFormationLayout;
  spacing: number;
  facingDegrees: number;
  seed: string;
  representativeCap: number;
  customOffsets?: Array<{ x: number; y: number }>;
}

export interface MobOrigin {
  sourceType: "manual" | "crowdSwayer" | "resonatingSensorium" | "legacy" | "other";
  sourceUuid?: string;
  creatorActorUuid?: string;
  initialIntent?: string;
}

export interface MobAreaCasualtyReceipt {
  id: string;
  die: "d6";
  radiusFeet: number;
  rolls: number[];
  total: number;
  createdByUserId: string;
  createdAt: number;
  workflowId?: string;
  workflowRevision?: number;
}

export interface MobLeaderAttestation {
  leaderActorUuid: string;
  leadershipStatId: ActorCheckStatId;
  attestedByUserId: string;
  attestedAt: number;
  note?: string;
}

export interface MobRoutCheckpoint {
  id: string;
  sourceWorkflowId?: string;
  previousScale: MobScale;
  currentScale: MobScale;
  bodiesBefore: number;
  bodiesAfter: number;
  state: "required" | "rolling" | "passed" | "failed" | "gmDeferred";
  checkSource?: "mobSteel" | "leaderLeadership";
  checkStatId?: ActorCheckStatId;
  leaderAttestation?: MobLeaderAttestation;
  checkSnapshot?: CheckResult;
  note?: string;
}

export interface MobCommandReceipt {
  commandId: string;
  commandType: string;
  state: "prepared" | "completed" | "failed";
  createdAt: number;
  completedAt?: number;
  result?: Readonly<Record<string, unknown>>;
  randomReceipt?: MobAreaCasualtyReceipt;
}

export interface MobPersistentEvent {
  id: string;
  type: string;
  timestamp: number;
  commandId: string;
  revision: number;
  payload: Readonly<Record<string, unknown>>;
}

export interface MobStateV1 {
  schemaVersion: typeof MOB_SCHEMA_VERSION;
  enabled: boolean;
  revision: number;
  bodies: number;
  maximumBodies?: number;
  routed: boolean;
  needsConfiguration?: boolean;
  steelStatId?: ActorCheckStatId;
  routCheckpoint?: MobRoutCheckpoint;
  leaderActorUuid?: string;
  formation: MobFormationStateV1;
  origin?: MobOrigin;
  commandReceipts: MobCommandReceipt[];
  events: MobPersistentEvent[];
  legacyUnmapped?: Readonly<Record<string, unknown>>;
}

export interface MobLegalAction {
  type: WitchIronCommand["type"];
  enabled: boolean;
  reason?: string;
}

export interface MobProjection {
  actorUuid: string;
  enabled: boolean;
  revision: number;
  bodies: number;
  maximumBodies?: number;
  scale: MobScale;
  attacks: number;
  routed: boolean;
  defeated: boolean;
  routRequired: boolean;
  needsConfiguration: boolean;
  generalSoak: number;
  leaderCandidate?: { actorUuid: string };
  formation: MobFormationStateV1;
  legalActions: MobLegalAction[];
}

export interface MobAttackSlot {
  index: number;
  mode: "contested" | "uncontested";
  state: MobAttackSlotState;
  attackCheck?: CheckResult;
  responseCheck?: CheckResult;
  attackSetup?: CheckSetupSnapshot;
  responseSetup?: CheckSetupSnapshot;
  combatWorkflowId?: string;
  receipts: string[];
}

export interface MobAttackSequence {
  schemaVersion: typeof MOB_ATTACK_SCHEMA_VERSION;
  sequenceId: string;
  revision: number;
  state: MobAttackSequenceState;
  mobActorUuid: string;
  targetActorUuid: string;
  weaponItemId: string;
  declaredBodies: number;
  declaredScale: MobScale;
  declaredAttackCount: number;
  breachIndex?: number;
  currentIndex: number;
  slots: MobAttackSlot[];
  createdByUserId: string;
  createdAt: number;
  updatedAt: number;
  terminalReceipt?: { commandId: string; resultRevision: number };
}

export interface MobDamageResolution {
  actorUuid: string;
  priorRevision: number;
  revision: number;
  finalDamage: number;
  result: MobDamageResult;
  areaReceipt?: MobAreaCasualtyReceipt;
  routCheckpoint?: MobRoutCheckpoint;
}

export interface RatedCondition {
  id: RatedConditionId;
  rating: number;
  location?: HitLocation;
  source?: string;
  sources?: string[];
}

export interface MortalConditionTest {
  total: number;
  die: number;
  hardshipRequired: boolean;
  hardshipHits: number;
}

export interface CheckRollCommand {
  type: "check.roll";
  actorUuid?: string;
  statId?: ActorCheckStatId;
  label: string;
  request: Omit<CheckRequest, "target"> & { target?: number };
  createChatMessage?: boolean;
  context?: CheckContext;
  setup?: CheckSetupSelection;
}

export interface QuarrelRollCommand {
  type: "quarrel.roll";
  initiatorLabel: string;
  oppositionLabel: string;
  request: QuarrelRequest;
  createChatMessage?: boolean;
}

export interface ConditionApplyCommand {
  type: "condition.apply";
  actorUuid: string;
  condition: RatedCondition;
  commandId?: string;
  expectedEffectRevision?: number;
}

export interface ConditionReduceCommand {
  type: "condition.reduce";
  actorUuid: string;
  conditionId: RatedConditionId;
  amount: number;
  location?: HitLocation;
  commandId?: string;
  expectedEffectRevision?: number;
}

export interface EquipmentSetEquippedCommand {
  type: "equipment.setEquipped";
  actorUuid: string;
  itemId: string;
  equipped: boolean;
}

export interface EquipmentApplyWearCommand {
  type: "equipment.applyWear";
  actorUuid: string;
  itemId: string;
  amount: number;
  location?: HitLocation;
}

export interface EquipmentSetWearCommand {
  type: "equipment.setWear";
  actorUuid: string;
  itemId: string;
  wear: number;
  location?: HitLocation;
}

export interface InjuryCreateCommand {
  type: "injury.create";
  actorUuid: string;
  name?: string;
  commandId?: string;
  expectedEffectRevision?: number;
  canonicalEntryId?: CanonicalInjuryId;
  damage?: number;
  injury?: Omit<InjuryData, "schemaVersion" | "canonicalEntryId" | "targetId" | "resolvedEffects" | "treatment"> & {
    schemaVersion?: 1 | typeof INJURY_SCHEMA_VERSION;
    canonicalEntryId?: CanonicalInjuryId | null;
    targetId?: InjuryTargetId | null;
    resolvedEffects?: ResolvedInjuryEffect[];
    treatment?: InjuryTreatmentDefinition;
  };
}
export interface InjuryRemoveCommand {
  type: "injury.remove";
  commandId: string;
  actorUuid: string;
  injuryItemId: string;
  expectedEffectRevision: number;
  reason: string;
  disposition: "revertEffects" | "preservePermanentEffects";
}
export interface AnatomyCorrectCommand {
  type: "anatomy.correct";
  commandId: string;
  actorUuid: string;
  expectedEffectRevision: number;
  reason: string;
  effect: ResolvedInjuryEffect;
}
export interface AnatomyReconcileCommand {
  type: "anatomy.reconcile";
  commandId: string;
  actorUuid: string;
  expectedEffectRevision: number;
  reason: string;
}

export interface CombatStartCommand {
  type: "combat.start";
  commandId: string;
  initiatorActorUuid: string;
  oppositionActorUuid: string;
  initiatorStatId: ActorCheckStatId;
  initiatorWeaponItemId?: string;
  attackMode?: CombatAttackMode;
  attackManeuver?: CombatAttackManeuver;
  attackManeuvers?: CombatAttackManeuver[];
  calledShot?: Pick<CombatCalledShot, "generalLocation" | "specificLocationRoll">;
  rollRequest?: CheckRollRequest;
  checkSetup?: CheckSetupSelection;
}

interface CombatWorkflowCommandBase {
  commandId: string;
  workflowMessageUuid: string;
  expectedRevision: number;
}

export interface CombatRespondCommand extends CombatWorkflowCommandBase {
  type: "combat.respond";
  oppositionStatId: ActorCheckStatId;
  oppositionWeaponItemId?: string;
  responseManeuver?: CombatResponseManeuver;
  responseManeuvers?: CombatResponseManeuver[];
  rollRequest?: CheckRollRequest;
  checkSetup?: CheckSetupSelection;
}

export interface CombatEditCheckCommand extends CombatWorkflowCommandBase {
  type: "combat.editCheck";
  role: CombatParticipantRole;
  roll?: number;
  modifiedTarget?: number;
  hitModifier?: number;
  reverse?: boolean;
  luckModifier?: number;
  reroll?: boolean;
  reset?: boolean;
}

export interface CombatRecordCostCommand extends CombatWorkflowCommandBase {
  type: "combat.recordCost";
  note: string;
}

export interface CombatChooseLocationCommand extends CombatWorkflowCommandBase {
  type: "combat.chooseLocation";
  initialLocation: HitLocation;
}

export interface CombatConfirmCoverCommand extends CombatWorkflowCommandBase {
  type: "combat.cover.confirm";
  actingDefenderActorUuid: string;
  locations: CoverLocationState;
  sourceLabel?: string;
  initialLocation?: HitLocation;
}

export interface CombatCreateProposalCommand extends CombatWorkflowCommandBase {
  type: "combat.instinct.propose";
  actorUuid: string;
  decisionType: CombatInstinctDecisionType;
}

export interface CombatApproveProposalCommand extends CombatWorkflowCommandBase {
  type: "combat.instinct.approve";
  proposalId: string;
}

export interface CombatDisableInstinctCommand extends CombatWorkflowCommandBase {
  type: "combat.instinct.disable";
  actorUuid: string;
}

export interface CombatAdjustLocationCommand extends CombatWorkflowCommandBase {
  type: "combat.adjustLocation";
  path: HitLocation[];
}

export interface CombatCommitAttackerWearCommand extends CombatWorkflowCommandBase {
  type: "combat.commitBattleWear";
  role: "attacker";
  weaponWear: number;
}

export interface CombatCommitDefenderWearCommand extends CombatWorkflowCommandBase {
  type: "combat.commitBattleWear";
  role: "defender";
  armorWearAllocations: ArmorWearAllocation[];
}

export type CombatCommitBattleWearCommand =
  | CombatCommitAttackerWearCommand
  | CombatCommitDefenderWearCommand;

export interface CombatResolveCommand extends CombatWorkflowCommandBase {
  type: "combat.resolve";
  armorWearRolls?: number[];
  injuryRollRequest?: InjuryRollRequest;
}

export interface CombatCancelCommand extends CombatWorkflowCommandBase {
  type: "combat.cancel";
  reason?: string;
}

export interface MobConfigureCommand {
  type: "mob.configure";
  commandId: string;
  actorUuid: string;
  expectedRevision: number;
  enabled: boolean;
  bodies: number;
  maximumBodies?: number;
  steelStatId?: ActorCheckStatId;
  leaderActorUuid?: string;
  origin?: MobOrigin;
}

export interface MobBodiesCorrectCommand {
  type: "mob.bodies.correct";
  commandId: string;
  actorUuid: string;
  expectedRevision: number;
  bodies: number;
  maximumBodies?: number;
  reason: string;
}

export interface MobDamageResolveCommand {
  type: "mob.damage.resolve";
  commandId: string;
  actorUuid: string;
  expectedRevision: number;
  sourceWorkflowMessageUuid: string;
}

export interface MobAttackStartCommand {
  type: "mob.attack.start";
  commandId: string;
  mobActorUuid: string;
  targetActorUuid: string;
  weaponItemId: string;
  expectedRevision: number;
}

export interface MobAttackAdvanceCommand {
  type: "mob.attack.advance";
  commandId: string;
  workflowMessageUuid: string;
  expectedRevision: number;
  attackRollRequest?: CheckRollRequest;
  responseRollRequest?: CheckRollRequest;
  attackSetup?: CheckSetupSelection;
  responseSetup?: CheckSetupSelection;
  responseWeaponItemId?: string;
  responseManeuvers?: CombatResponseManeuver[];
}

export interface MobAttackRuleCommand {
  type: "mob.attack.rule";
  commandId: string;
  workflowMessageUuid: string;
  expectedRevision: number;
  slotIndex: number;
  ruling: "blocked" | "unblocked";
  reason: string;
}

export interface MobRoutChooseCommand {
  type: "mob.rout.choose";
  commandId: string;
  actorUuid: string;
  expectedRevision: number;
  source: "mobSteel" | "leaderLeadership";
  rollRequest: CheckRollRequest;
  checkSetup?: CheckSetupSelection;
  leaderAttestation?: {
    leaderActorUuid: string;
    leadershipStatId: ActorCheckStatId;
    note?: string;
  };
}

export interface MobRoutDeferCommand {
  type: "mob.rout.defer";
  commandId: string;
  actorUuid: string;
  expectedRevision: number;
  reason: string;
}

export interface MobFormationUpdateCommand {
  type: "mob.formation.update";
  commandId: string;
  actorUuid: string;
  expectedRevision: number;
  formation: MobFormationStateV1;
}

export interface MobReconcileCommand {
  type: "mob.reconcile";
  commandId: string;
  actorUuid: string;
  expectedRevision: number;
  reason: string;
}

export type WitchIronCommand =
  | CheckRollCommand
  | QuarrelRollCommand
  | ConditionApplyCommand
  | ConditionReduceCommand
  | EquipmentSetEquippedCommand
  | EquipmentApplyWearCommand
  | EquipmentSetWearCommand
  | InjuryCreateCommand
  | InjuryRemoveCommand
  | AnatomyCorrectCommand
  | AnatomyReconcileCommand
  | CombatStartCommand
  | CombatRespondCommand
  | CombatEditCheckCommand
  | CombatRecordCostCommand
  | CombatChooseLocationCommand
  | CombatConfirmCoverCommand
  | CombatCreateProposalCommand
  | CombatApproveProposalCommand
  | CombatDisableInstinctCommand
  | CombatAdjustLocationCommand
  | CombatCommitBattleWearCommand
  | CombatResolveCommand
  | CombatCancelCommand
  | MobConfigureCommand
  | MobBodiesCorrectCommand
  | MobDamageResolveCommand
  | MobAttackStartCommand
  | MobAttackAdvanceCommand
  | MobAttackRuleCommand
  | MobRoutChooseCommand
  | MobRoutDeferCommand
  | MobFormationUpdateCommand
  | MobReconcileCommand;

export interface WitchIronEvent {
  id: string;
  type: string;
  timestamp: number;
  contractVersion?: typeof WITCH_IRON_API_VERSION;
  workflowId?: string;
  workflowMessageUuid?: string;
  revision?: number;
  actingUserId?: string;
  payload: Readonly<Record<string, unknown>>;
}

export interface CommandResult<T = unknown> {
  ok: boolean;
  commandType: WitchIronCommand["type"];
  data?: T;
  error?: string;
  events: WitchIronEvent[];
}

export interface CombatCoverView {
  phase: CombatWorkflowStatus;
  actingDefenderActorUuid?: string;
  cover?: CombatCoverSnapshot;
  initialLocation?: HitLocation;
  finalLocation?: HitLocation;
  finalLocationCovered?: boolean;
  blockedByCover?: BlockedByCoverResolution;
  proposals: readonly CombatInstinctProposal[];
}

export interface WitchIronSystemApi {
  readonly version: typeof WITCH_IRON_API_VERSION;
  checks: {
    resolve(request: CheckRequest): CheckResult;
    preview(context: CheckContext): Promise<CheckPreview>;
  };
  quarrels: {
    resolve(request: QuarrelRequest): QuarrelResult;
  };
  combat: {
    resolveDamage(request: CombatDamageRequest): CombatDamageResult;
    resolveMobDamage(request: MobDamageRequest): MobDamageResult;
    overwhelmModifier(attackers: number, defenders: number): number;
    sizeModifier(size: CreatureSize): number;
    profileForActor(actorUuid: string, selectedWeaponItemId?: string): Promise<ActorCombatProfile>;
    workflowForMessage(messageUuid: string): Promise<CombatWorkflowRecord | undefined>;
    legalActionsForWorkflow(messageUuid: string, userId?: string): Promise<readonly WitchIronCommand["type"][]>;
    resolveDamagePreview(request: CombatDamageRequest): CombatDamageResult;
    coverViewForWorkflow(messageUuid: string): Promise<Readonly<CombatCoverView>>;
    legalPreviewsForWorkflow(messageUuid: string): Promise<readonly CombatProposalAlternative[]>;
    previewDamageForWorkflow(messageUuid: string, weaponWear: number, armorWearAllocations: readonly ArmorWearAllocation[], locationPath?: readonly HitLocation[]): Promise<Readonly<CombatOptionPreview>>;
  };
  combatInstincts: {
    profileForActor(actorUuid: string): Promise<Readonly<CombatInstinctProfile>>;
    proposalForWorkflow(messageUuid: string, proposalId?: string): Promise<Readonly<CombatInstinctProposal> | undefined>;
  };
  anatomy: {
    profileForActor(actorUuid: string): Promise<ActorAnatomyProfile>;
    legalActionsForActor(actorUuid: string, userId?: string): Promise<readonly LegalActionDescriptor[]>;
  };
  mobs: {
    getProfile(actorUuid: string, userId?: string): Promise<Readonly<MobProjection>>;
    getLegalActions(actorUuid: string, userId?: string): Promise<readonly MobLegalAction[]>;
    previewDamage(actorUuid: string, finalDamage: number, areaRadiusFeet?: number): Promise<Readonly<MobDamageResult>>;
    getAttackSequence(workflowMessageUuid: string): Promise<Readonly<MobAttackSequence> | undefined>;
    getRoutCheckpoint(actorUuid: string): Promise<Readonly<MobRoutCheckpoint> | undefined>;
    getFormation(actorUuid: string): Promise<Readonly<MobFormationStateV1>>;
  };
  commands: {
    execute(command: WitchIronCommand): Promise<CommandResult>;
  };
}

export interface AiGmProvider {
  readonly id: string;
  generate(request: AiGmRequest): Promise<AiGmResponse>;
}

export interface AiGmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiGmRequest {
  messages: AiGmMessage[];
  model: string;
  temperature?: number;
}

export interface AiGmResponse {
  text: string;
  model: string;
  provider: string;
}
