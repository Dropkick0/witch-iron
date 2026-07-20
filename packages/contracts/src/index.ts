export const WITCH_IRON_API_VERSION = "0.6.0" as const;
export const EQUIPMENT_SCHEMA_VERSION = 1 as const;
export const COMBAT_WORKFLOW_SCHEMA_VERSION = 1 as const;
export const CHECK_SETUP_SCHEMA_VERSION = 1 as const;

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
export type CheckPurpose = "general" | "combat-initiation" | "combat-response" | "initiative" | "medical-aid" | "surgery" | "after-care" | "quarrel";
export type CheckTag = "physical" | "mental" | "visual" | "auditory" | "movement" | "melee" | "ranged" | "social" | "magick" | "treatment" | "combat-response";
export type CheckModifierSourceType = "condition" | "equipment" | "maneuver" | "situational";
export interface CheckSituationalModifier { id: string; label: string; targetDelta: number; hitsDelta: number; }
export interface CheckContext {
  actorUuid: string;
  statId: ActorCheckStatId;
  purpose: CheckPurpose;
  tags: CheckTag[];
  targetActorUuid?: string;
  weaponItemId?: string;
  workflowMessageUuid?: string;
  attackMode?: CombatAttackMode;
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
export interface CheckSetupSelection { sourceRevision: string; selectedModifierIds: string[]; selectedManeuverId?: string; }
export interface CheckSetupSnapshot {
  schemaVersion: typeof CHECK_SETUP_SCHEMA_VERSION;
  context: CheckContext;
  sourceRevision: string;
  baseTarget: number;
  selectedModifierIds: string[];
  selectedModifiers: CheckModifierOption[];
  finalTarget: number;
  hitsDelta: number;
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
  schemaVersion: typeof EQUIPMENT_SCHEMA_VERSION;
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
export type CombatAttackManeuver = "standard" | "charge" | "calledShot";
export type CombatResponseManeuver = "melee" | "lightFoot" | "giveGround" | "brace";
export interface CombatCalledShot {
  generalLocation: HitLocation;
  specificLocationRoll: number;
  specificLocationLabel: string;
}
export type CombatWorkflowStatus =
  | "awaitingResponse"
  | "awaitingCost"
  | "awaitingLocation"
  | "awaitingAdjustment"
  | "awaitingBattleWear"
  | "readyToResolve"
  | "resolved"
  | "cancelled";

export interface CombatParticipant {
  role: CombatParticipantRole;
  actorUuid: string;
  actorName: string;
  statId: ActorCheckStatId;
  weaponItemId?: string;
  weaponItemUuid?: string;
  weaponName?: string;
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

export interface InjuryRollRequest { specificLocationRoll?: number }

export interface ResolvedInjury {
  id: string;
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
}

export interface CombatResolutionRecord {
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
  actorBaseDamage: number;
  weaponEffectiveDamage: number;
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
  attack?: { mode: CombatAttackMode; maneuver: CombatAttackManeuver; hitModifier: number; calledShot?: CombatCalledShot };
  response?: {
    maneuver: CombatResponseManeuver;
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
  battleWear?: {
    attacker?: AttackerBattleWearCommitment;
    defender?: DefenderBattleWearCommitment;
  };
  resolution?: CombatResolutionRecord;
  cancellation?: CombatCancellationRecord;
  error?: CombatResolutionError;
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
}

export interface MobDamageResult {
  previousBodies: number;
  bodiesKilled: number;
  remainingBodies: number;
  previousScale: MobScale;
  scale: MobScale;
  scaleDropped: boolean;
  routRequired: boolean;
  attacks: number;
}

export interface RatedCondition {
  id: RatedConditionId;
  rating: number;
  location?: HitLocation;
  source?: string;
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
}

export interface ConditionReduceCommand {
  type: "condition.reduce";
  actorUuid: string;
  conditionId: RatedConditionId;
  amount: number;
  location?: HitLocation;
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
  name: string;
  injury: Omit<InjuryData, "schemaVersion"> & { schemaVersion?: typeof EQUIPMENT_SCHEMA_VERSION };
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

export type WitchIronCommand =
  | CheckRollCommand
  | QuarrelRollCommand
  | ConditionApplyCommand
  | ConditionReduceCommand
  | EquipmentSetEquippedCommand
  | EquipmentApplyWearCommand
  | EquipmentSetWearCommand
  | InjuryCreateCommand
  | CombatStartCommand
  | CombatRespondCommand
  | CombatEditCheckCommand
  | CombatRecordCostCommand
  | CombatChooseLocationCommand
  | CombatAdjustLocationCommand
  | CombatCommitBattleWearCommand
  | CombatResolveCommand
  | CombatCancelCommand;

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
