export const TARGET_POLICY_FIXTURE = Object.freeze([
  Object.freeze({ id: "single", mode: "singleToken", minimumTargets: 1, maximumTargets: 1, allowedTargetKinds: Object.freeze(["individual"]), source: "default" }),
  Object.freeze({ id: "weaponQuality.area", mode: "areaPoint", minimumTargets: 1, maximumTargets: 256, allowedTargetKinds: Object.freeze(["individual"]), source: "weaponQuality", sourceQualityId: "area", radiusPerRatingFeet: 5, forcedGeneralLocation: "torso", damageOnLostQuarrel: true }),
]);
export const CANONICAL_AREA_FIXTURE = Object.freeze([
  Object.freeze({ name: "Blunderbuss", trait: "area:1", radiusFeet: 5 }),
  Object.freeze({ name: "Bomb", trait: "area:2", radiusFeet: 10 }),
  Object.freeze({ name: "Fire Flask", trait: "area:1", radiusFeet: 5 }),
]);
