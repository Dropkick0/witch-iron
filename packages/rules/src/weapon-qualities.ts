import type { WeaponTraitId } from "@witch-iron/contracts";

export type SupportedWeaponQualityId =
  | "accurate"
  | "area"
  | "brutal"
  | "defend"
  | "inaccurate"
  | "aflame"
  | "ammo"
  | "bleed"
  | "blade-trap"
  | "cavalry"
  | "disrupt"
  | "entangle"
  | "exhaust"
  | "fragile"
  | "gunpowder"
  | "hazardous"
  | "multi-barrel"
  | "pistol"
  | "reach"
  | "range"
  | "reload"
  | "rend"
  | "siege"
  | "single-use"
  | "size"
  | "stun"
  | "versatile"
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
  aflame: number;
  bleed: number;
  disrupt: number;
  entangle: number;
  exhaust: number;
  multiBarrel: number;
  reach: number;
  reload: number;
  stun: number;
  singleUse: boolean;
  fragile: boolean;
  hazardous: boolean;
  gunpowder: boolean;
  versatile: boolean;
  pendingInstructions: readonly string[];
  battleWearAllowed: boolean;
}

const RATED = new Set<SupportedWeaponQualityId>(["accurate", "aflame", "area", "bleed", "brutal", "defend", "disrupt", "entangle", "exhaust", "inaccurate", "multi-barrel", "reach", "reload", "rend", "shield", "stun"]);
const UNRATED = new Set<SupportedWeaponQualityId>(["blade-trap", "cavalry", "fragile", "gunpowder", "hazardous", "meteoric-iron", "pistol", "siege", "single-use", "superficial", "versatile"]);
const VALUED = new Set<SupportedWeaponQualityId>(["ammo", "range", "size"]);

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
    } else if (VALUED.has(rawId as SupportedWeaponQualityId) && rawRating !== undefined) {
      qualities.push({ stableId, id: rawId as SupportedWeaponQualityId, rating: 1 });
    }
  }
  const rating = (id: SupportedWeaponQualityId) => qualities.filter((quality) => quality.id === id).reduce((sum, quality) => sum + quality.rating, 0);
  return Object.freeze({
    qualities: Object.freeze(qualities.map((quality) => Object.freeze({ ...quality }))),
    attackHits: rating("accurate") - rating("inaccurate"),
    defenseHits: rating("defend"),
    damageBonus: rating("brutal"),
    rend: rating("rend"),
    shieldArmor: rating("shield"),
    area: rating("area"),
    superficial: qualities.some((quality) => quality.id === "superficial" || quality.id === "cavalry"),
    pistol: qualities.some((quality) => quality.id === "pistol"),
    aflame: rating("aflame"), bleed: rating("bleed"), disrupt: rating("disrupt"),
    entangle: rating("entangle"), exhaust: rating("exhaust"),
    multiBarrel: rating("multi-barrel"), reach: rating("reach"), reload: rating("reload"), stun: rating("stun"),
    singleUse: qualities.some((quality) => quality.id === "single-use"),
    fragile: qualities.some((quality) => quality.id === "fragile"),
    hazardous: qualities.some((quality) => quality.id === "hazardous"),
    gunpowder: qualities.some((quality) => quality.id === "gunpowder"),
    versatile: qualities.some((quality) => quality.id === "versatile"),
    pendingInstructions: Object.freeze([
      ...(qualities.some((quality) => quality.id === "blade-trap") ? ["Blade-Trap disarm requires GM resolution."] : []),
      ...(rating("disrupt") > 0 ? [`Disrupt may move the opponent ${rating("disrupt") * 5} feet through validated movement.`] : []),
      ...(qualities.some((quality) => quality.id === "fragile") ? ["Fragile break triggers require audited GM resolution when not authoritative."] : []),
      ...(qualities.some((quality) => quality.id === "hazardous") ? ["Hazardous Fumble self-hit must use the authoritative anatomy workflow."] : []),
      ...(qualities.some((quality) => quality.id === "cavalry") ? ["Mounted Charge is not authoritative; use Improvised Weapon fallback."] : []),
    ]),
    battleWearAllowed: !qualities.some((quality) => quality.id === "meteoric-iron"),
  });
}

export function unsupportedWeaponQualityIds(traitIds: readonly WeaponTraitId[]): WeaponTraitId[] {
  const supported = new Set(resolveWeaponQualities(traitIds).qualities.map((quality) => quality.stableId));
  return traitIds.filter((id) => !supported.has(id));
}
