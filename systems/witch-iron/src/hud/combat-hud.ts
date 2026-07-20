import { HIT_LOCATIONS, type ActorCombatProfile, type HitLocation, type RatedCondition } from "@witch-iron/contracts";
import { buildActorCombatProfile } from "../combat-profile.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
const CONDITION_DETAILS: Record<string, { icon: string; tooltip: string }> = {
  aflame: { icon: "fa-fire", tooltip: "Aflame contributes to the combined end-round mortality trigger." },
  bleed: { icon: "fa-droplet", tooltip: "Bleed contributes to the combined end-round mortality trigger." },
  poison: { icon: "fa-flask", tooltip: "Poison contributes to the combined end-round mortality trigger." },
  blind: { icon: "fa-eye-slash", tooltip: "Blind applies −10% per rating to visual Checks and decays by one each hour." },
  deaf: { icon: "fa-ear-deaf", tooltip: "Deaf applies −10% per rating to auditory Checks and decays by one each hour." },
  pain: { icon: "fa-heart-crack", tooltip: "Pain applies −10% per rating to Checks and decays by one each hour." },
  corruption: { icon: "fa-skull", tooltip: "Its rating contributes equally to Condition Encumbrance; no additional automated modifier is defined yet." },
  stress: { icon: "fa-bolt", tooltip: "Its rating contributes equally to Condition Encumbrance; no additional automated modifier is defined yet." },
  fatigue: { icon: "fa-bed", tooltip: "Its rating contributes equally to Condition Encumbrance; no additional automated modifier is defined yet." },
  entangle: { icon: "fa-link", tooltip: "Its rating contributes to Condition Encumbrance and decays by one each round." },
  helpless: { icon: "fa-person-falling", tooltip: "Its rating contributes to Condition Encumbrance and decays by one each round." },
  stun: { icon: "fa-dizzy", tooltip: "Its rating contributes to Condition Encumbrance and decays by one each round." },
  trauma: { icon: "fa-burst", tooltip: "Trauma applies −20% per rating to its location; head and torso Trauma apply broadly." },
};
let hud: CombatHud | undefined;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

export interface CombatHudActorCandidate { readonly uuid: string; readonly name: string; readonly img?: string; readonly actor: FoundryActorDocument }

export function eligibleHudActors(controlled: readonly { actor?: FoundryActorDocument }[], character?: FoundryActorDocument | null): readonly CombatHudActorCandidate[] {
  const actors = new Map<string, FoundryActorDocument>();
  for (const token of controlled) if (token.actor?.isOwner) actors.set(token.actor.uuid, token.actor);
  if (actors.size === 0 && character?.isOwner) actors.set(character.uuid, character);
  return Object.freeze([...actors.values()].map((actor) => Object.freeze({ uuid: actor.uuid, name: actor.name, ...(actor.img ? { img: actor.img } : {}), actor })));
}

export function buildCombatHudView(actor: FoundryActorDocument, selectedWeaponItemId?: string): Readonly<Record<string, unknown>> {
  let profile = buildActorCombatProfile(actor, selectedWeaponItemId);
  if (!profile.selectedWeapon && profile.equippedWeapons.length) profile = buildActorCombatProfile(actor, profile.equippedWeapons[0]!.itemId);
  const weapon = profile.selectedWeapon;
  return freezeDeep({
    actorUuid: actor.uuid, actorName: actor.name, actorImg: actor.img ?? "icons/svg/mystery-man.svg",
    weapon: weapon ? { name: weapon.name, effectiveDamage: weapon.effectiveDamage, wear: weapon.wearState.current, wearMaximum: weapon.wearState.maximum } : { name: "Unarmed", effectiveDamage: 0, wear: 0, wearMaximum: 0 },
    weaponAmbiguous: profile.equippedWeapons.length > 1,
    anatomy: HIT_LOCATIONS.map((location) => anatomyView(profile, location)),
    body: { interactive: false, compact: true, locations: HIT_LOCATIONS.map((location) => anatomyView(profile, location)) },
    conditions: (actor.system.conditions ?? []).filter((condition) => condition.rating > 0).map(conditionView),
    injuries: profile.injuries.map((injury) => ({ name: injury.name, location: injury.specificLocationLabel, severity: label(injury.severity), damage: injury.damage, effect: injury.effect })),
  });
}

export class CombatHud extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-combat-hud", classes: ["witch-iron", "witch-iron-combat-hud"], tag: "aside",
    window: { frame: false, positioned: false },
    actions: {
      selectActor(this: CombatHud, _event: PointerEvent, target: HTMLElement) { this.selectedActorUuid = target.dataset.actorUuid; void this.render(true); },
      openActor(this: CombatHud) { this.selectedActor?.sheet?.render(true); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/hud/combat-hud.hbs", templates: ["systems/witch-iron/templates/shared/anatomy-body.hbs"], scrollable: [""] } };
  selectedActorUuid: string | undefined;
  selectedWeaponItemId: string | undefined;
  candidates: readonly CombatHudActorCandidate[] = [];

  get selectedActor(): FoundryActorDocument | undefined { return this.candidates.find((candidate) => candidate.uuid === this.selectedActorUuid)?.actor ?? this.candidates[0]?.actor; }

  async _prepareContext(): Promise<Record<string, unknown>> {
    this.candidates = eligibleHudActors(canvas?.tokens?.controlled ?? [], game.user.character);
    if (!this.candidates.some((candidate) => candidate.uuid === this.selectedActorUuid)) this.selectedActorUuid = this.candidates[0]?.uuid;
    const actor = this.selectedActor;
    return {
      empty: !actor, scale: game.settings.get("witch-iron", "combatHudScale") === "compact" ? "compact" : "normal",
      actors: this.candidates.map((candidate) => ({ uuid: candidate.uuid, name: candidate.name, selected: candidate.uuid === actor?.uuid })),
      ...(actor ? buildCombatHudView(actor, this.selectedWeaponItemId) : {}),
    };
  }
}

export function registerCombatHud(): void {
  Hooks.once("ready", () => { hud = new CombatHud(); scheduleCombatHudRefresh(); });
  for (const event of ["canvasReady", "controlToken", "updateActor", "createItem", "updateItem", "deleteItem", "createToken", "updateToken", "deleteToken", "updateScene", "updateUser"]) Hooks.on(event, scheduleCombatHudRefresh);
}

export function scheduleCombatHudRefresh(): void {
  if (!hud) return;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined;
    if (game.settings.get("witch-iron", "combatHudVisible") === false) void hud?.close();
    else void hud?.render(true);
  }, 75);
}

function anatomyView(profile: ActorCombatProfile, location: HitLocation): Readonly<Record<string, unknown>> {
  const armor = profile.armor.filter((item) => item.equipped && item.coveredLocations.includes(location)).map((item) => ({ name: item.name, armorValue: item.effectiveArmorByLocation[location], wear: item.wearStateByLocation[location].current, wearMaximum: item.wearStateByLocation[location].maximum }));
  const trauma = profile.trauma.filter((condition) => condition.location === location).reduce((sum, condition) => sum + condition.rating, 0);
  return { id: location, label: label(location), finalSoak: profile.finalSoakByLocation[location], armorValue: profile.armorValueByLocation[location], wear: profile.armorWearCapacityByLocation[location].current, wearMaximum: profile.armorWearCapacityByLocation[location].maximum, trauma, armor };
}

function conditionView(condition: RatedCondition): Readonly<Record<string, unknown>> {
  const detail = CONDITION_DETAILS[condition.id] ?? { icon: "fa-circle-exclamation", tooltip: "Rated Condition; consult the current Witch Iron condition rules." };
  return { icon: detail.icon, tooltip: detail.tooltip, label: label(condition.id), rating: condition.rating, location: condition.location ? label(condition.location) : "" };
}
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
