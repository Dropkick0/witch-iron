import {
  HIT_LOCATIONS,
  type ActorCombatProfile,
  type CombatWorkflowRecord,
  type HitLocation,
  type WitchIronCommand,
} from "@witch-iron/contracts";
import { hitLocationsAdjacent } from "@witch-iron/rules";

export interface AnatomicalDraft {
  readonly mode: "initial" | "adjustment";
  readonly path: readonly HitLocation[];
  readonly current?: HitLocation;
  readonly hitsAvailable: number;
  readonly hitsSpent: number;
  readonly hitsRemaining: number;
}

export interface LocationPreview {
  readonly location: HitLocation;
  readonly armorValue: number;
  readonly finalSoak: number;
  readonly projectedDamage: number;
}

export function initialLocationDraft(hitsAvailable: number): AnatomicalDraft {
  return freezeDraft("initial", [], hitsAvailable);
}

export function adjustmentDraft(initial: HitLocation, hitsAvailable: number): AnatomicalDraft {
  return freezeDraft("adjustment", [initial], hitsAvailable);
}

export function selectInitialLocation(draft: AnatomicalDraft, location: HitLocation): AnatomicalDraft {
  if (draft.mode !== "initial") throw new Error("The defender location draft is no longer active.");
  requireLocation(location);
  return freezeDraft("initial", [location], draft.hitsAvailable);
}

export function moveLocationDraft(draft: AnatomicalDraft, location: HitLocation): AnatomicalDraft {
  if (draft.mode !== "adjustment" || !draft.current) throw new Error("The attacker adjustment draft is not active.");
  requireLocation(location);
  const path = [...draft.path];
  if (path.length > 1 && path[path.length - 2] === location) {
    path.pop();
    return freezeDraft("adjustment", path, draft.hitsAvailable);
  }
  if (!hitLocationsAdjacent(draft.current, location)) throw new Error("That Hit Location is not adjacent.");
  if (draft.hitsRemaining < 2) throw new Error("There are not enough Hits for that adjustment.");
  path.push(location);
  return freezeDraft("adjustment", path, draft.hitsAvailable);
}

export function legalDraftLocations(draft: AnatomicalDraft): Readonly<Record<HitLocation, boolean>> {
  const previous = draft.path.length > 1 ? draft.path[draft.path.length - 2] : undefined;
  return Object.freeze(Object.fromEntries(HIT_LOCATIONS.map((location) => [
    location,
    draft.mode === "initial"
      ? true
      : location === previous || (draft.hitsRemaining >= 2 && draft.current !== undefined && hitLocationsAdjacent(draft.current, location)),
  ])) as Record<HitLocation, boolean>);
}

export function authoritativePreviewPaths(
  draft: AnatomicalDraft,
  forcedLocation = false,
): readonly Readonly<{ location: HitLocation; path: readonly HitLocation[] }>[] {
  if (forcedLocation) return draft.current ? Object.freeze([{ location: draft.current, path: Object.freeze([...draft.path]) }]) : Object.freeze([]);
  const legal = legalDraftLocations(draft);
  const previous = draft.path.length > 1 ? draft.path[draft.path.length - 2] : undefined;
  return Object.freeze(HIT_LOCATIONS.flatMap((location) => {
    if (location === draft.current) return [{ location, path: Object.freeze([...draft.path]) }];
    if (location === previous) return [{ location, path: Object.freeze(draft.path.slice(0, -1)) }];
    if (draft.current && draft.hitsRemaining >= 2 && legal[location]) return [{ location, path: Object.freeze([...draft.path, location]) }];
    return [];
  }));
}

export function randomHitLocation(random: () => number): HitLocation {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error("Random values must be at least zero and less than one.");
  return HIT_LOCATIONS[Math.floor(value * HIT_LOCATIONS.length)]!;
}

export function confirmedLocationCommand(
  record: CombatWorkflowRecord,
  workflowMessageUuid: string,
  commandId: string,
  mode: AnatomicalDraft["mode"],
  path: readonly HitLocation[],
): Extract<WitchIronCommand, { type: "combat.chooseLocation" | "combat.adjustLocation" }> {
  if (!path.length) throw new Error("A confirmed location draft requires a selected Hit Location.");
  const common = { commandId, workflowMessageUuid, expectedRevision: record.revision };
  return mode === "initial"
    ? { type: "combat.chooseLocation", ...common, initialLocation: path[0]! }
    : { type: "combat.adjustLocation", ...common, path: [...path] };
}

export function locationPreviews(
  record: CombatWorkflowRecord,
  attacker: ActorCombatProfile,
  defender: ActorCombatProfile,
  draft: AnatomicalDraft,
): readonly LocationPreview[] {
  const selectedWeaponDamage = attacker.selectedWeapon?.effectiveDamage
    ?? (attacker.equippedWeapons.length === 0 ? attacker.legacyWeaponDamageFallback : 0);
  return Object.freeze(HIT_LOCATIONS.map((location) => {
    let remaining = record.availableHits ?? 0;
    if (draft.mode === "adjustment") {
      const previous = draft.path.length > 1 ? draft.path[draft.path.length - 2] : undefined;
      if (location === previous) remaining = Math.min(draft.hitsAvailable, draft.hitsRemaining + 2);
      else if (location !== draft.current && draft.current && hitLocationsAdjacent(draft.current, location)) remaining = Math.max(0, draft.hitsRemaining - 2);
      else remaining = draft.hitsRemaining;
    }
    const finalSoak = defender.finalSoakByLocation[location];
    return Object.freeze({
      location,
      armorValue: defender.armorValueByLocation[location],
      finalSoak,
      projectedDamage: Math.max(0, attacker.baseDamage + selectedWeaponDamage + remaining - finalSoak),
    });
  }));
}

function freezeDraft(mode: AnatomicalDraft["mode"], path: readonly HitLocation[], hitsAvailable: number): AnatomicalDraft {
  if (!Number.isInteger(hitsAvailable) || hitsAvailable < 0) throw new Error("Available Hits must be a non-negative integer.");
  const hitsSpent = mode === "adjustment" ? Math.max(0, path.length - 1) * 2 : 0;
  return Object.freeze({
    mode,
    path: Object.freeze([...path]),
    ...(path.at(-1) ? { current: path.at(-1)! } : {}),
    hitsAvailable,
    hitsSpent,
    hitsRemaining: Math.max(0, hitsAvailable - hitsSpent),
  });
}

function requireLocation(value: HitLocation): void {
  if (!(HIT_LOCATIONS as readonly string[]).includes(value)) throw new Error(`Unknown Hit Location: ${value}`);
}
