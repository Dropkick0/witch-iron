import { HIT_LOCATIONS, type ActorCombatProfile, type CombatCoverSnapshot, type HitLocation, type RatedCondition } from "@witch-iron/contracts";
import { buildActorCombatProfile } from "../combat-profile.ts";
import { buildActorAnatomyProfile } from "../anatomy-profile.ts";
import { buildMobProjection, normalizeMobState } from "../mob-state.ts";
import { createCommandId } from "../ids.ts";
import { MEDICAL_SETTING, normalizeMedicalState } from "../medical-state.ts";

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
  // An explicitly assigned character is a safe read-only fallback even while
  // Foundry is still hydrating its effective ownership level after reload.
  if (actors.size === 0 && character) actors.set(character.uuid, character);
  return Object.freeze([...actors.values()].map((actor) => Object.freeze({ uuid: actor.uuid, name: actor.name, ...(actor.img ? { img: actor.img } : {}), actor })));
}

export function assignedHudActor(user: FoundryUser, actors?: Iterable<FoundryActorDocument> & { get?(id: string): FoundryActorDocument | undefined }): FoundryActorDocument | null {
  if (user.character) return user.character;
  const characterId = user._source?.character;
  if (!actors) return null;
  if (characterId) {
    const direct = actors.get?.(characterId);
    if (direct) return direct;
    const matched = [...actors].find((actor) => actor.id === characterId || actor.uuid === characterId || actor.uuid === `Actor.${characterId}`);
    if (matched) return matched;
  }
  // Foundry can hydrate the local User before its assigned-character getter/source
  // is available. Recover only the unambiguous case; never guess among Actors.
  const owned = [...actors].filter((actor) => actor.isOwner);
  return owned.length === 1 ? owned[0]! : null;
}

export function buildCombatHudView(actor: FoundryActorDocument, selectedWeaponItemId?: string, cover?: CombatCoverSnapshot): Readonly<Record<string, unknown>> {
  let profile = buildActorCombatProfile(actor, selectedWeaponItemId);
  if (!profile.selectedWeapon && profile.equippedWeapons.length) profile = buildActorCombatProfile(actor, profile.equippedWeapons[0]!.itemId);
  const weapon = profile.selectedWeapon;
  const mob = buildMobProjection(actor, { id: game.user.id, isGM: game.user.isGM });
  if (mob.enabled) return freezeDeep({
    actorUuid: actor.uuid, actorName: actor.name, actorImg: actor.img ?? "icons/svg/mystery-man.svg",
    isMob: true,
    mob,
    weapon: weapon ? { itemId: weapon.itemId, name: weapon.name, effectiveDamage: weapon.effectiveDamage, wear: weapon.wearState.current, wearMaximum: weapon.wearState.maximum } : { name: "Unarmed", effectiveDamage: 0, wear: 0, wearMaximum: 0 },
    weaponAmbiguous: profile.equippedWeapons.length > 1,
  });
  const anatomyProfile = buildActorAnatomyProfile(actor);
  const diseases = [...actor.items].map((entry) => (Array.isArray(entry) ? entry[1] : entry) as FoundryItemDocument)
    .filter((item) => item.type === "disease" && item.system.state === "active")
    .map((item) => ({ itemId: item.id, name: item.name, hits: Number(item.system.currentHits ?? 0), treatmentPending: Boolean(item.system.treatment) }));
  const medicalCases = normalizeMedicalState(game.settings.get("witch-iron", MEDICAL_SETTING)).treatmentCases
    .filter((entry) => entry.patientActorUuid === actor.uuid);
  const afterCarePending = medicalCases.filter((entry) => entry.phase === "awaitingAfterCare").length;
  const permanentFailures = medicalCases.filter((entry) => entry.phase === "failedPermanent").length;
  const mortalityTotal = (actor.system.conditions ?? [])
    .filter((entry) => ["aflame", "bleed", "poison"].includes(entry.id))
    .reduce((sum, entry) => sum + Number(entry.rating ?? 0), 0);
  return freezeDeep({
    actorUuid: actor.uuid, actorName: actor.name, actorImg: actor.img ?? "icons/svg/mystery-man.svg",
    weapon: weapon ? { name: weapon.name, effectiveDamage: weapon.effectiveDamage, wear: weapon.wearState.current, wearMaximum: weapon.wearState.maximum } : { name: "Unarmed", effectiveDamage: 0, wear: 0, wearMaximum: 0 },
    weaponAmbiguous: profile.equippedWeapons.length > 1,
    anatomy: HIT_LOCATIONS.map((location) => anatomyView(profile, anatomyProfile, location, cover)),
    body: { interactive: false, compact: true, cover: cover?.locations, locations: HIT_LOCATIONS.map((location) => anatomyView(profile, anatomyProfile, location, cover)) },
    ...(cover ? { activeCover: { sourceLabel: cover.sourceLabel ?? "Cover", locations: HIT_LOCATIONS.filter((location) => cover.locations[location]).map(label) } } : {}),
    conditions: (actor.system.conditions ?? []).filter((condition) => condition.rating > 0).map(conditionView),
    injuries: profile.injuries.map((injury) => ({ itemId: injury.itemId, name: injury.name, location: injury.specificLocationLabel, severity: label(injury.severity), damage: injury.damage, effect: injury.effect })),
    diseases,
    diseaseSummary: diseases.length ? { count: diseases.length, highestHits: Math.max(...diseases.map((entry) => entry.hits)), pending: diseases.filter((entry) => entry.treatmentPending).length } : undefined,
    medicalWarnings: (afterCarePending || permanentFailures || mortalityTotal)
      ? { afterCarePending, permanentFailures, mortalityTotal }
      : undefined,
  });
}

export class CombatHud extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-combat-hud", classes: ["witch-iron", "witch-iron-combat-hud"], tag: "aside",
    window: { frame: false, positioned: false },
    actions: {
      selectActor(this: CombatHud, _event: PointerEvent, target: HTMLElement) { this.selectedActorUuid = target.dataset.actorUuid; void this.render(true); },
      openActor(this: CombatHud) { this.selectedActor?.sheet?.render(true); },
      openInjury(this: CombatHud, _event: PointerEvent, target: HTMLElement) {
        const item = this.selectedActor?.items.get(String(target.dataset.itemId ?? ""));
        if (!item || item.type !== "injury") return ui.notifications.error("That Injury is no longer available on the selected Actor.");
        item.sheet?.render(true);
      },
      toggleMinimize(this: CombatHud) { void game.settings.set("witch-iron", "combatHudMinimized", !game.settings.get("witch-iron", "combatHudMinimized")); },
      pinActor(this: CombatHud) { void game.settings.set("witch-iron", "combatHudPinnedActor", game.settings.get("witch-iron", "combatHudPinnedActor") === this.selectedActor?.uuid ? "" : this.selectedActor?.uuid ?? ""); },
      resetHud(this: CombatHud) { void Promise.all([game.settings.set("witch-iron", "combatHudPosition", ""), game.settings.set("witch-iron", "combatHudSize", "")]); },
      async startMobAttack(this: CombatHud) {
        const actor = this.selectedActor;
        if (!actor) return;
        const profile = buildActorCombatProfile(actor);
        const weapon = profile.equippedWeapons.length === 1 ? profile.equippedWeapons[0] : undefined;
        const targets = [...game.user.targets].map((token) => token.actor).filter(Boolean) as FoundryActorDocument[];
        if (!weapon) return ui.notifications.error("Equip exactly one configured Weapon before beginning a Mob Attack.");
        if (targets.length !== 1) return ui.notifications.error("Target exactly one Actor before beginning a Mob Attack.");
        const result = await game.witchIron!.api.commands.execute({
          type: "mob.attack.start",
          commandId: createCommandId(),
          mobActorUuid: actor.uuid,
          targetActorUuid: targets[0]!.uuid,
          weaponItemId: weapon.itemId,
          expectedRevision: normalizeMobState(actor.system.mob, actor.uuid).revision,
        });
        if (!result.ok) ui.notifications.error(result.error ?? "The Mob Attack could not begin.");
      },
      async cycleMobFormation(this: CombatHud) {
        const actor = this.selectedActor;
        if (!actor) return;
        const state = normalizeMobState(actor.system.mob, actor.uuid);
        const layouts = ["cluster", "line", "column", "wedge", "ring"] as const;
        const index = layouts.indexOf(state.formation.layoutId as (typeof layouts)[number]);
        const layoutId = layouts[(index + 1) % layouts.length]!;
        const result = await game.witchIron!.api.commands.execute({
          type: "mob.formation.update",
          commandId: createCommandId(),
          actorUuid: actor.uuid,
          expectedRevision: state.revision,
          formation: { ...state.formation, layoutId },
        });
        if (!result.ok) ui.notifications.error(result.error ?? "The Mob formation could not be changed.");
      },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/hud/combat-hud.hbs", templates: ["systems/witch-iron/templates/shared/anatomy-body.hbs"], scrollable: [""] } };
  selectedActorUuid: string | undefined;
  selectedWeaponItemId: string | undefined;
  candidates: readonly CombatHudActorCandidate[] = [];

  get selectedActor(): FoundryActorDocument | undefined { return this.candidates.find((candidate) => candidate.uuid === this.selectedActorUuid)?.actor ?? this.candidates[0]?.actor; }

  async _prepareContext(): Promise<Record<string, unknown>> {
    this.candidates = eligibleHudActors(canvas?.tokens?.controlled ?? [], assignedHudActor(game.user, game.actors));
    const storedPinnedUuid = String(game.settings.get("witch-iron", "combatHudPinnedActor") ?? "");
    // Linked Actors use Actor.* UUIDs while unlinked token Actors use
    // Scene.*.Token.* synthetic UUIDs. Both are valid pin targets.
    const pinnedUuid = storedPinnedUuid;
    if (pinnedUuid && !this.candidates.some((candidate) => candidate.uuid === pinnedUuid)) {
      const pinned = await fromUuid(pinnedUuid).catch(() => null);
      if (pinned?.documentName === "Actor" && pinned.isOwner) this.candidates = Object.freeze([...this.candidates, { uuid: pinned.uuid, name: pinned.name, ...(pinned.img ? { img: pinned.img } : {}), actor: pinned }]);
    }
    if (pinnedUuid) this.selectedActorUuid = pinnedUuid;
    if (!this.candidates.some((candidate) => candidate.uuid === this.selectedActorUuid)) this.selectedActorUuid = this.candidates[0]?.uuid;
    const actor = this.selectedActor;
    const activeCover = actor ? [...(game.messages ?? [])].reverse().map((message) => message.flags.witchIron?.combatWorkflow)
      .find((record) => record?.cover?.actingDefenderActorUuid === actor.uuid && !["resolved", "blockedByCover", "cancelled"].includes(record.status))?.cover : undefined;
    return {
      empty: !actor, scale: game.settings.get("witch-iron", "combatHudScale") === "compact" ? "compact" : "normal",
      minimized: game.settings.get("witch-iron", "combatHudMinimized") === true, pinned: Boolean(actor && pinnedUuid === actor.uuid),
      actors: this.candidates.map((candidate) => ({ uuid: candidate.uuid, name: candidate.name, selected: candidate.uuid === actor?.uuid })),
      ...(actor ? buildCombatHudView(actor, this.selectedWeaponItemId, activeCover) : {}),
    };
  }

  _onRender(): void {
    const element = (this as unknown as { element?: HTMLElement }).element; if (!element) return;
    const minimized = game.settings.get("witch-iron", "combatHudMinimized") === true;
    const pinned = Boolean(game.settings.get("witch-iron", "combatHudPinnedActor"));
    element.classList.toggle("wi-hud-minimized", minimized);
    element.classList.toggle("wi-hud-pinned", pinned);
    const saved = String(game.settings.get("witch-iron", "combatHudPosition") ?? "");
    if (saved) try { const position = JSON.parse(saved); element.style.left = `${position.x}px`; element.style.top = `${position.y}px`; element.style.bottom = "auto"; } catch {}
    const savedSize = String(game.settings.get("witch-iron", "combatHudSize") ?? "");
    if (!minimized && savedSize) try { const size = JSON.parse(savedSize); element.style.width = `${size.width}px`; element.style.height = `${size.height}px`; } catch {}
    const handle = element.querySelector<HTMLElement>("[data-wi-hud-drag]");
    handle?.addEventListener("pointerdown", (event) => {
      if (pinned || (event.target as HTMLElement).closest("button")) return;
      const rect = element.getBoundingClientRect(); const offsetX = event.clientX - rect.left; const offsetY = event.clientY - rect.top;
      const move = (value: PointerEvent) => { const x = Math.max(0, Math.min(innerWidth - rect.width, value.clientX - offsetX)); const y = Math.max(0, Math.min(innerHeight - 40, value.clientY - offsetY)); element.style.left = `${x}px`; element.style.top = `${y}px`; element.style.bottom = "auto"; };
      const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); void game.settings.set("witch-iron", "combatHudPosition", JSON.stringify({ x: element.offsetLeft, y: element.offsetTop })); };
      addEventListener("pointermove", move); addEventListener("pointerup", up, { once: true });
    });
    element.onpointerdown = (event) => {
      if (minimized) return;
      const rect = element.getBoundingClientRect();
      if (event.clientX < rect.right - 18 || event.clientY < rect.bottom - 18) return;
      const startWidth = rect.width; const startHeight = rect.height;
      const up = () => {
        const resized = element.getBoundingClientRect();
        if (Math.abs(resized.width - startWidth) > 1 || Math.abs(resized.height - startHeight) > 1) void game.settings.set("witch-iron", "combatHudSize", JSON.stringify({ width: Math.round(resized.width), height: Math.round(resized.height) }));
      };
      addEventListener("pointerup", up, { once: true });
    };
  }
}

export function registerCombatHud(): void {
  Hooks.once("ready", () => {
    hud = new CombatHud();
    scheduleCombatHudRefresh();
    // The local User can become ready before the world Actor collection has
    // finished hydrating. Re-resolve the read-only fallback once after startup.
    setTimeout(scheduleCombatHudRefresh, 750);
  });
  for (const event of ["canvasReady", "controlToken", "updateActor", "createItem", "updateItem", "deleteItem", "createToken", "updateToken", "deleteToken", "updateScene", "updateUser", "createChatMessage", "updateChatMessage", "deleteChatMessage"]) Hooks.on(event, scheduleCombatHudRefresh);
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

function anatomyView(profile: ActorCombatProfile, anatomyProfile: ReturnType<typeof buildActorAnatomyProfile>, location: HitLocation, cover?: CombatCoverSnapshot): Readonly<Record<string, unknown>> {
  const armor = profile.armor.filter((item) => item.equipped && item.coveredLocations.includes(location)).map((item) => ({ name: item.name, armorValue: item.effectiveArmorByLocation[location], wear: item.wearStateByLocation[location].current, wearMaximum: item.wearStateByLocation[location].maximum }));
  const trauma = profile.trauma.filter((condition) => condition.location === location).reduce((sum, condition) => sum + condition.rating, 0);
  const side = location.startsWith("left") ? "left" : location.startsWith("right") ? "right" : "none";
  const rootPartId = location === "head" || location === "torso" ? location : location.endsWith("Arm") ? "arm" : "leg";
  const root = anatomyProfile.parts.find((part) => part.partId === rootPartId && part.side === side);
  const state = root?.state;
  const stateLabel = state?.integrity === "missing" ? `Missing${state.permanence === "permanent" ? " · Permanent" : ""}` : state?.function === "lost" ? "Function Lost" : state?.function === "impaired" ? "Impaired" : state?.integrity === "damaged" ? "Damaged" : "";
  const sensoryLosses = location === "head" ? anatomyProfile.parts.filter((part) => part.categories.includes("sensory") && (part.state.integrity === "missing" || part.state.function !== "functional")).map((part) => part.label) : [];
  const anatomyClass = state?.integrity === "missing" ? "is-missing" : state?.function === "lost" ? "is-function-lost" : state?.function === "impaired" ? "is-impaired" : state?.integrity === "damaged" ? "is-damaged" : "";
  const covered = cover?.locations[location] === true;
  const stateClass = [anatomyClass, covered ? "is-covered" : ""].filter(Boolean).join(" ");
  return { id: location, label: label(location), finalSoak: profile.finalSoakByLocation[location], armorValue: profile.armorValueByLocation[location], wear: profile.armorWearCapacityByLocation[location].current, wearMaximum: profile.armorWearCapacityByLocation[location].maximum, trauma, armor, stateClass, stateLabel, sensoryLosses: sensoryLosses.join(", "), covered,
    ariaLabel: `${label(location)}. ${stateLabel || "Intact"}. ${covered ? `Covered by ${cover?.sourceLabel ?? "Cover"}.` : "Uncovered."} Effective Soak ${profile.finalSoakByLocation[location]}. Armor Value ${profile.armorValueByLocation[location]}.` };
}

function conditionView(condition: RatedCondition): Readonly<Record<string, unknown>> {
  const detail = CONDITION_DETAILS[condition.id] ?? { icon: "fa-circle-exclamation", tooltip: "Rated Condition; consult the current Witch Iron condition rules." };
  return { icon: detail.icon, tooltip: detail.tooltip, label: label(condition.id), rating: condition.rating, location: condition.location ? label(condition.location) : "" };
}
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
