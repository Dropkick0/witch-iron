import type { WeaponTraitId } from "@witch-iron/contracts";
import { resolveWeaponQualities } from "./weapon-qualities.ts";

export type CombatTargetPolicyV1 =
  | { readonly id: "single"; readonly mode: "singleToken"; readonly minimumTargets: 1; readonly maximumTargets: 1; readonly allowedTargetKinds: readonly ["individual"]; readonly source: "default" }
  | { readonly id: "weaponQuality.area"; readonly mode: "areaPoint"; readonly minimumTargets: 1; readonly maximumTargets: 256; readonly allowedTargetKinds: readonly ["individual"]; readonly source: "weaponQuality"; readonly sourceQualityId: "area"; readonly radiusPerRatingFeet: 5; readonly forcedGeneralLocation: "torso"; readonly damageOnLostQuarrel: true };

const SINGLE: CombatTargetPolicyV1 = deepFreeze({ id: "single", mode: "singleToken", minimumTargets: 1, maximumTargets: 1, allowedTargetKinds: ["individual"], source: "default" });
const AREA: CombatTargetPolicyV1 = deepFreeze({ id: "weaponQuality.area", mode: "areaPoint", minimumTargets: 1, maximumTargets: 256, allowedTargetKinds: ["individual"], source: "weaponQuality", sourceQualityId: "area", radiusPerRatingFeet: 5, forcedGeneralLocation: "torso", damageOnLostQuarrel: true });

export function combatTargetPolicyRegistry(): readonly Readonly<CombatTargetPolicyV1>[] {
  return deepFreeze(structuredClone([SINGLE, AREA]));
}

export function resolveCombatTargetPolicy(traitIds: readonly WeaponTraitId[]): Readonly<CombatTargetPolicyV1> {
  for (const trait of traitIds) {
    if (String(trait).startsWith("area:")) {
      const value = String(trait).slice(5);
      if (!/^[1-9]\d*$/u.test(value)) throw new Error("Area quality rating must be a positive integer.");
    }
  }
  const qualities = resolveWeaponQualities(traitIds);
  return deepFreeze(structuredClone(qualities.area > 0 ? AREA : SINGLE));
}

export function areaRadiusFeet(traitIds: readonly WeaponTraitId[]): number | undefined {
  const rating = resolveWeaponQualities(traitIds).area;
  return rating > 0 ? rating * 5 : undefined;
}

export function resolveAreaDamageBasis(attackerDamage: number, signedNetHits: number): { attackerDamage: number; netHits: number; reduction: number } {
  if (!Number.isFinite(attackerDamage) || attackerDamage < 0) throw new Error("Attacker Damage must be a non-negative number.");
  if (!Number.isInteger(signedNetHits)) throw new Error("Signed Net Hits must be an integer.");
  if (signedNetHits >= 0) return { attackerDamage, netHits: signedNetHits, reduction: 0 };
  return { attackerDamage: Math.max(0, attackerDamage + signedNetHits), netHits: 0, reduction: Math.abs(signedNetHits) };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}
