import type { WeaponTraitId } from "@witch-iron/contracts";

export type SupportedWeaponQualityId =
  | "accurate"
  | "area"
  | "brutal"
  | "defend"
  | "inaccurate"
  | "meteoric-iron"
  | "shield"
  | "superficial";

export interface ResolvedWeaponQuality {
  stableId: WeaponTraitId;
  id: SupportedWeaponQualityId;
  rating: number;
}

export interface WeaponQualityEffects {
  qualities: readonly ResolvedWeaponQuality[];
  attackHits: number;
  defenseHits: number;
  damageBonus: number;
  rend: number;
  shieldArmor: number;
  area: number;
  superficial: boolean;
  pistol: boolean;
  battleWearAllowed: boolean;
}

const RATED = new Set<SupportedWeaponQualityId>(["accurate", "area", "brutal", "defend", "inaccurate", "shield"]);
const UNRATED = new Set<SupportedWeaponQualityId>(["meteoric-iron", "superficial"]);

/** Resolve canonical stable IDs only. Rated IDs use `quality:rating`. */
export function resolveWeaponQualities(traitIds: readonly WeaponTraitId[]): WeaponQualityEffects {
  const qualities: ResolvedWeaponQuality[] = [];
  const seen = new Set<string>();
  for (const stableId of traitIds) {
    if (seen.has(stableId)) throw new Error(`Duplicate Weapon quality: ${stableId}`);
    seen.add(stableId);
    const [rawId, rawRating, extra] = stableId.split(":");
    if (extra !== undefined) continue;
    if (RATED.has(rawId as SupportedWeaponQualityId)) {
      const rating = Number(rawRating);
      if (!Number.isInteger(rating) || rating < 1) continue;
      qualities.push({ stableId, id: rawId as SupportedWeaponQualityId, rating });
    } else if (UNRATED.has(rawId as SupportedWeaponQualityId) && rawRating === undefined) {
      qualities.push({ stableId, id: rawId as SupportedWeaponQualityId, rating: 1 });
    }
  }
  const rating = (id: SupportedWeaponQualityId) => qualities.filter((quality) => quality.id === id).reduce((sum, quality) => sum + quality.rating, 0);
  return Object.freeze({
    qualities: Object.freeze(qualities.map((quality) => Object.freeze({ ...quality }))),
    attackHits: rating("accurate") - rating("inaccurate"),
    defenseHits: rating("defend"),
    damageBonus: rating("brutal"),
    // Rend is deliberately not accepted yet: permanently damaging layered
    // Armor needs an authoritative allocation rule before it is safe.
    rend: 0,
    shieldArmor: rating("shield"),
    area: rating("area"),
    superficial: qualities.some((quality) => quality.id === "superficial"),
    // Pistol is deliberately not accepted until a Weapon action can expose
    // both its ranged mode and its special melee mode without caller trust.
    pistol: false,
    battleWearAllowed: !qualities.some((quality) => quality.id === "meteoric-iron"),
  });
}

export function unsupportedWeaponQualityIds(traitIds: readonly WeaponTraitId[]): WeaponTraitId[] {
  const supported = new Set(resolveWeaponQualities(traitIds).qualities.map((quality) => quality.stableId));
  return traitIds.filter((id) => !supported.has(id));
}
