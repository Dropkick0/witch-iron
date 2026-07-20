export const WITCH_IRON_API_VERSION = "0.5.0" as const;
export const EQUIPMENT_SCHEMA_VERSION = 1 as const;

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

export interface CheckRequest {
  target: number;
  roll?: number;
  difficultyModifier?: number;
  hitModifier?: number;
  reverse?: boolean;
}

export interface CheckResult {
  target: number;
  modifiedTarget: number;
  originalRoll: number;
  roll: number;
  reversed: boolean;
  naturalHits: number;
  hits: number;
  outcome: CheckOutcome;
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

export type WitchIronCommand =
  | CheckRollCommand
  | QuarrelRollCommand
  | ConditionApplyCommand
  | ConditionReduceCommand
  | EquipmentSetEquippedCommand
  | EquipmentApplyWearCommand
  | EquipmentSetWearCommand
  | InjuryCreateCommand;

export interface WitchIronEvent {
  id: string;
  type: string;
  timestamp: number;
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
