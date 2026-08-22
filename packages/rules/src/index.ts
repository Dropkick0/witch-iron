export { resolveCheck, reverseD100, rollD100, type RandomSource } from "./checks.ts";
export { resolveQuarrel } from "./quarrels.ts";
export {
  areaDiceForRadius,
  HIT_LOCATION_MOVE_COST,
  MOB_DAMAGE_PER_BODY,
  hitLocationsAdjacent,
  injurySeverity,
  mobAttacks,
  mobScale,
  overwhelmModifier,
  resolveCombatDamage,
  resolveMobDamage,
  sizeModifier,
} from "./combat.ts";
export {
  advanceConditions,
  applyCondition,
  conditionCheckPenalty,
  conditionEncumbrance,
  normalizeConditions,
  reduceCondition,
  testMortalConditions,
  type ConditionCheckContext,
  type ConditionInterval,
} from "./conditions.ts";
export {
  aggregateEquippedArmor,
  applyArmorWear,
  applyWeaponWear,
  armorDurability,
  effectiveArmorValue,
  effectiveWeaponDamage,
  selectEquippedWeapon,
  setArmorWear,
  setWeaponWear,
  weaponDurability,
  type AggregatedArmor,
  type ArmorDurabilityResult,
  type WeaponDurabilityResult,
  type WeaponSelection,
} from "./equipment.ts";
export { resolveInjury, specificInjuryLocations, injuryTargetLabel } from "./injuries.ts";
export { CANONICAL_INJURY_REGISTRY, canonicalInjuryEntry } from "./injury-registry.ts";
export {
  HUMANOID_ANATOMY_PROFILE,
  buildAnatomyProjection,
  resolveAnatomySelector,
  validateCanonicalSelectors,
  validateProfile,
} from "./anatomy.ts";
export { buildActorEffectProjections, type ActorEffectProjections } from "./effects.ts";
export {
  resolveWeaponQualities,
  unsupportedWeaponQualityIds,
  type ResolvedWeaponQuality,
  type SupportedWeaponQualityId,
  type WeaponQualityEffects,
} from "./weapon-qualities.ts";
export * from "./combat-target-policies.ts";
export {
  DECLARATIVE_RULE_REGISTRY,
  evaluateDeclarativeRules,
  publicRuleRegistry,
  ruleContextDigest,
  stableRuleDigest,
  validatePredicate,
  validateRuleRegistry,
} from "./declarative-rules.ts";
export {
  coverBlocksInjury,
  emptyCoverLocations,
  normalizeCoverLocations,
  rankBattleWearOptions,
  rankLocationOptions,
  type BattleWearDecisionOption,
  type LocationDecisionOption,
} from "./combat-instincts.ts";
export * from "./campaign.ts";
export * from "./trappings-catalog.ts";
export * from "./inventory.ts";
export * from "./commerce.ts";
export * from "./medical.ts";
export * from "./world.ts";
export * from "./casting.ts";
export * from "./power-content.generated.ts";
export * from "./alchemy.ts";
