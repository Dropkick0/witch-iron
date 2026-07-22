import type { ActorCheckStatId, CombatAttackMode, WeaponTraitId } from "@witch-iron/contracts";

export interface AuthoritativeWeaponMechanics {
  attackMode: CombatAttackMode;
  checkStatId: ActorCheckStatId;
  traitIds: readonly WeaponTraitId[];
}

/**
 * Stable catalog IDs are the only migration key. Display names are never
 * consulted because users may rename Items and homebrew names may collide.
 */
export const WEAPON_MECHANICS_CATALOG: Readonly<Record<string, AuthoritativeWeaponMechanics>> = Object.freeze({
  "witch-iron.weapon.long-sword": Object.freeze({ attackMode: "melee", checkStatId: "muscle", traitIds: Object.freeze(["accurate:1", "brutal:1", "defend:1"]) }),
  "witch-iron.weapon.longbow": Object.freeze({ attackMode: "ranged", checkStatId: "muscle", traitIds: Object.freeze([]) }),
  "witch-iron.weapon.crossbow": Object.freeze({ attackMode: "ranged", checkStatId: "quickness", traitIds: Object.freeze([]) }),
});

export function catalogWeaponMechanics(catalogId: unknown): AuthoritativeWeaponMechanics | undefined {
  return typeof catalogId === "string" && catalogId ? WEAPON_MECHANICS_CATALOG[catalogId] : undefined;
}
