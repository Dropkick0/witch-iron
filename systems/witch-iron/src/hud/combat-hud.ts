import { HIT_LOCATIONS, type ActorCombatProfile, type CombatCoverSnapshot, type CombatWorkflowRecord, type HitLocation, type RatedCondition } from "@witch-iron/contracts";
import { buildActorCombatProfile } from "../combat-profile.ts";
import { buildActorAnatomyProfile } from "../anatomy-profile.ts";
import { buildMobProjection, normalizeMobState } from "../mob-state.ts";
import { createCommandId } from "../ids.ts";
import { MEDICAL_SETTING, normalizeMedicalState } from "../medical-state.ts";
import { startAttackWithWeapon } from "../weapon-use.ts";
import { isResponsePromptOpen, respondToWorkflowFromSelection } from "../chat/combat-actions.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
const CONDITION_DETAILS: Record<string, { icon: string; tooltip: string }> = {
  aflame: { icon: "fa-fire", tooltip: "Aflame contributes to the combined end-round hazard check." },
  bleed: { icon: "fa-droplet", tooltip: "Bleed contributes to the combined end-round hazard check." },
  poison: { icon: "fa-flask", tooltip: "Poison contributes to the combined end-round hazard check." },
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
// ApplicationV2 may replace its rendered part tree during a forced render.
// Keep this client-only presentation state outside the part instance so a
// drawer cannot flash open and then be lost during that replacement.
let activeHudDrawer = "";

export interface HudRect { x: number; y: number; width: number; height: number }
export function clampHudRect(rect: HudRect, viewport: { width: number; height: number }, margin = 8): HudRect {
  const width = Math.min(Math.max(220, rect.width), Math.max(220, viewport.width - margin * 2));
  const height = Math.min(Math.max(40, rect.height), Math.max(40, viewport.height - margin * 2));
  const x = Math.min(Math.max(margin, rect.x), Math.max(margin, viewport.width - width - margin));
  const y = Math.min(Math.max(margin, rect.y), Math.max(margin, viewport.height - height - margin));
  return { x, y, width, height };
}

export interface CombatHudActorCandidate { readonly uuid: string; readonly name: string; readonly img?: string; readonly actor: FoundryActorDocument }
export interface CombatHudTokenRef { readonly sceneId: string; readonly tokenId: string }

export function parseCombatHudTokenRef(value: unknown): CombatHudTokenRef | undefined {
  if (typeof value !== "string" || !value) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<CombatHudTokenRef>;
    if (typeof parsed.sceneId !== "string" || !parsed.sceneId || typeof parsed.tokenId !== "string" || !parsed.tokenId) return undefined;
    return Object.freeze({ sceneId: parsed.sceneId, tokenId: parsed.tokenId });
  } catch {
    return undefined;
  }
}

export function eligibleHudActors(controlled: readonly { actor?: FoundryActorDocument }[], character?: FoundryActorDocument | null): readonly CombatHudActorCandidate[] {
  const actors = new Map<string, FoundryActorDocument>();
  for (const token of controlled) if (token.actor?.isOwner) actors.set(token.actor.uuid, token.actor);
  // An explicitly assigned character is a safe read-only fallback even while
  // Foundry is still hydrating its effective ownership level after reload.
  if (actors.size === 0 && character) actors.set(character.uuid, character);
  return Object.freeze([...actors.values()].map((actor) => Object.freeze({ uuid: actor.uuid, name: actor.name, ...(actor.img ? { img: actor.img } : {}), actor })));
}

export function tokenHudActors(
  controlled: readonly { actor?: FoundryActorDocument }[],
  character: FoundryActorDocument | null | undefined,
  isGm: boolean,
): readonly CombatHudActorCandidate[] {
  if (!isGm) return eligibleHudActors(controlled, character);
  const actors = new Map<string, FoundryActorDocument>();
  for (const token of controlled) if (token.actor) actors.set(token.actor.uuid, token.actor);
  if (actors.size === 0 && character) actors.set(character.uuid, character);
  return Object.freeze([...actors.values()].map((actor) => Object.freeze({
    uuid: actor.uuid,
    name: actor.name,
    ...(actor.img ? { img: actor.img } : {}),
    actor,
  })));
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

export async function pendingHudResponses(
  workflows: readonly CombatWorkflowRecord[],
  user: FoundryUser,
  resolveActor: (uuid: string) => Promise<FoundryActorDocument | null>,
): Promise<number> {
  const awaiting = workflows.filter((record) => record.status === "awaitingResponse");
  if (user.isGM) return awaiting.length;
  const actors = await Promise.all(awaiting.map((record) => resolveActor(record.opposition.actorUuid)));
  return actors.filter((actor) => actor?.documentName === "Actor"
    && (actor.isOwner || actor.testUserPermission?.(user, "OWNER") === true)).length;
}

export interface HudResponseRow {
  readonly messageUuid: string;
  readonly attackerName: string;
  readonly defenderName: string;
  readonly defenderActorName?: string;
  readonly actionLabel: string;
  readonly stateLabel: string;
  readonly canRespond: boolean;
  readonly options: readonly { value: string; label: string }[];
}

export async function buildHudResponseRows(
  workflows: readonly { messageUuid: string; record: CombatWorkflowRecord }[],
  user: FoundryUser,
  resolveActor: (uuid: string) => Promise<FoundryActorDocument | null>,
  users: readonly FoundryUser[],
): Promise<readonly HudResponseRow[]> {
  const rows: HudResponseRow[] = [];
  for (const { messageUuid, record } of workflows) {
    if (record.status !== "awaitingResponse") continue;
    const actor = await resolveActor(record.opposition.actorUuid);
    if (!actor || actor.documentName !== "Actor") continue;
    const owns = actor.isOwner || actor.testUserPermission?.(user, "OWNER") === true;
    if (!user.isGM && !owns) continue;
    const activeOwner = users.find((candidate) =>
      candidate.active && !candidate.isGM && actor.testUserPermission?.(candidate, "OWNER") === true);
    const canRespond = owns && !(user.isGM && activeOwner);
    const weapons = buildActorCombatProfile(actor).weapons
      .filter((weapon) => weapon.equipped && weapon.configurationStatus === "configured" && !weapon.destroyed)
      .map((weapon) => ({ value: `weapon:${weapon.itemId}`, label: `${weapon.name} · Weapon Response` }));
    rows.push(Object.freeze({
      messageUuid,
      attackerName: record.initiator.actorName,
      defenderName: record.opposition.tokenName ?? record.opposition.actorName,
      ...(record.opposition.tokenName && record.opposition.tokenName !== record.opposition.actorName
        ? { defenderActorName: record.opposition.actorName } : {}),
      actionLabel: record.attack ? `${label(record.attack.maneuver)} ${label(record.attack.mode)}` : "Attack",
      stateLabel: canRespond ? "Pending" : activeOwner ? `Awaiting ${activeOwner.name}` : "Unavailable",
      canRespond,
      options: Object.freeze([{ value: "dodge", label: "Dodge" }, ...weapons]),
    }));
  }
  return Object.freeze(rows);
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
  const conditions = (actor.system.conditions ?? []).filter((condition) => condition.rating > 0).map(conditionView);
  const readyActions = profile.weapons.filter((item) => item.equipped).map((item) => {
    const reload = item.weaponUse.shotCapacity > 0 && item.weaponUse.loadedShots === 0;
    const ready = item.weaponUse.readyAttacksSpent < item.weaponUse.readyAttacksRequired;
    return {
      itemId: item.itemId,
      name: item.name,
      label: reload ? "Reload" : ready ? "Ready" : "Attack",
      action: reload || ready ? "progressWeapon" : "startAttack",
      kind: reload ? "reload" : ready ? "ready" : "attack",
      disabled: item.configurationStatus !== "configured" || item.destroyed,
      state: reload ? "Unloaded" : ready ? "Not ready" : `Damage ${item.effectiveDamage}`,
    };
  });
  return freezeDeep({
    actorUuid: actor.uuid, actorName: actor.name, actorImg: actor.img ?? "icons/svg/mystery-man.svg",
    weapon: weapon ? { name: weapon.name, effectiveDamage: weapon.effectiveDamage, wear: weapon.wearState.current, wearMaximum: weapon.wearState.maximum } : { name: "Unarmed", effectiveDamage: 0, wear: 0, wearMaximum: 0 },
    weaponAmbiguous: profile.equippedWeapons.length > 1,
    readyActions,
    primaryActions: readyActions.slice(0, 1),
    anatomy: HIT_LOCATIONS.map((location) => anatomyView(profile, anatomyProfile, location, cover)),
    body: { interactive: false, compact: true, cover: cover?.locations, locations: HIT_LOCATIONS.map((location) => anatomyView(profile, anatomyProfile, location, cover)) },
    ...(cover ? { activeCover: { sourceLabel: cover.sourceLabel ?? "Cover", locations: HIT_LOCATIONS.filter((location) => cover.locations[location]).map(label) } } : {}),
    conditions,
    urgentConditions: conditions.slice(0, 2),
    conditionOverflow: Math.max(0, conditions.length - 2),
    injuries: profile.injuries.map((injury) => ({ itemId: injury.itemId, name: injury.name, location: injury.specificLocationLabel, severity: label(injury.severity), damage: injury.damage, effect: injury.effect })),
    diseases,
    diseaseSummary: diseases.length ? { count: diseases.length, highestHits: Math.max(...diseases.map((entry) => entry.hits)), pending: diseases.filter((entry) => entry.treatmentPending).length } : undefined,
    medicalWarnings: (afterCarePending || permanentFailures)
      ? { afterCarePending, permanentFailures }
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
      async startAttack(this: CombatHud, _event: PointerEvent, target: HTMLElement) {
        const actor = this.selectedActor;
        const itemId = target.dataset.itemId;
        if (actor && itemId) await startAttackWithWeapon(actor, itemId);
      },
      async progressWeapon(this: CombatHud, _event: PointerEvent, target: HTMLElement) {
        const actor = this.selectedActor;
        const itemId = target.dataset.itemId;
        if (!actor || !itemId) return;
        const kind = target.dataset.kind === "ready" ? "ready" : "reload";
        const result = await game.witchIron!.api.commands.execute({
          type: `inventory.${kind}.advance`,
          commandId: createCommandId(),
          actorUuid: actor.uuid,
          expectedRevision: Number(actor.system.inventory?.revision ?? 0),
          itemId,
          attacks: 1,
        } as any);
        if (!result.ok) ui.notifications.error(result.error ?? `The Weapon could not ${kind}.`);
      },
      async respondFromDock(this: CombatHud, _event: PointerEvent, target: HTMLElement) {
        const row = target.closest<HTMLElement>("[data-response-message]");
        const messageUuid = row?.dataset.responseMessage;
        const responseAction = row?.querySelector<HTMLSelectElement>("select[data-response-action]")?.value;
        if (!messageUuid || !responseAction) return;
        await respondToWorkflowFromSelection(messageUuid, responseAction);
      },
      async toggleMinimize(this: CombatHud) {
        await game.settings.set("witch-iron", "combatHudMinimized", !game.settings.get("witch-iron", "combatHudMinimized"));
        await this.render(true);
      },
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
    const controlled = canvas?.tokens?.controlled ?? [];
    const currentSceneId = String((canvas as any)?.scene?.id ?? "");
    const storedRef = parseCombatHudTokenRef(game.settings.get("witch-iron", "combatHudLastToken"));
    const orderedControlled = [...controlled].sort((left: any, right: any) => {
      const leftId = String(left?.id ?? left?.document?.id ?? "");
      const rightId = String(right?.id ?? right?.document?.id ?? "");
      return leftId === storedRef?.tokenId ? -1 : rightId === storedRef?.tokenId ? 1 : 0;
    });
    const hasRecentControlledToken = storedRef?.sceneId === currentSceneId
      && orderedControlled.some((token: any) =>
        String(token?.id ?? token?.document?.id ?? "") === storedRef.tokenId);
    this.candidates = tokenHudActors(orderedControlled, null, game.user.isGM);
    if (this.candidates.length === 0 && storedRef?.sceneId === currentSceneId) {
      const token = await fromUuid(`Scene.${storedRef.sceneId}.Token.${storedRef.tokenId}`).catch(() => null) as any;
      const lastActor = token?.documentName === "Token" ? token.actor : null;
      if (lastActor?.documentName === "Actor" && (game.user.isGM || lastActor.isOwner)) {
        this.candidates = tokenHudActors([{ actor: lastActor }], null, game.user.isGM);
      }
    }
    if (this.candidates.length === 0 && !game.user.isGM) {
      this.candidates = eligibleHudActors([], assignedHudActor(game.user, game.actors));
    }
    if (hasRecentControlledToken || !this.candidates.some((candidate) => candidate.uuid === this.selectedActorUuid)) {
      this.selectedActorUuid = this.candidates[0]?.uuid;
    }
    const actor = this.selectedActor;
    if (!actor) activeHudDrawer = "";
    const actorUuid = actor?.uuid;
    const workflowMessages = [...(game.messages ?? [])].reverse()
      .map((message) => ({ messageUuid: message.uuid, record: message.flags.witchIron?.combatWorkflow }))
      .filter((entry): entry is { messageUuid: string; record: CombatWorkflowRecord } => Boolean(entry.record));
    const workflows = workflowMessages.map((entry) => entry.record);
    const activeWorkflow = actor ? workflows
      .find((record) => record && !["resolved", "blockedByCover", "cancelled"].includes(record.status)
        && actorUuid !== undefined
        && [record.initiator.actorUuid, record.opposition.actorUuid].includes(actorUuid)) : undefined;
    const pendingResponses = await pendingHudResponses(workflows, game.user, async (uuid) => {
      const document = await fromUuid(uuid).catch(() => null);
      return document?.documentName === "Actor" ? document as FoundryActorDocument : null;
    });
    const responseRows = await buildHudResponseRows(workflowMessages, game.user, async (uuid) => {
      const document = await fromUuid(uuid).catch(() => null);
      return document?.documentName === "Actor" ? document as FoundryActorDocument : null;
    }, [...game.users]);
    if (activeHudDrawer === "responses" && pendingResponses === 0) activeHudDrawer = "";
    const workflowCover = activeWorkflow?.cover;
    const activeCover = workflowCover?.actingDefenderActorUuid === actor?.uuid ? workflowCover : undefined;
    return {
      empty: !actor, scale: game.settings.get("witch-iron", "combatHudScale") === "compact" ? "compact" : "normal",
      isGm: game.user.isGM,
      minimized: game.settings.get("witch-iron", "combatHudMinimized") === true,
      activeDrawer: activeHudDrawer,
      pendingResponses,
      responsePromptOpen: isResponsePromptOpen(),
      responseRows,
      responseSummary: responseRows[0]
        ? `${responseRows[0].attackerName} · ${responseRows[0].actionLabel}`
        : "Combat responses",
      hasRecord: Boolean(activeWorkflow),
      actors: this.candidates.map((candidate) => ({ uuid: candidate.uuid, name: candidate.name, selected: candidate.uuid === actor?.uuid })),
      exchangeLabel: activeWorkflow ? label(activeWorkflow.status) : "Ready",
      ...(actor ? buildCombatHudView(actor, this.selectedWeaponItemId, activeCover) : {}),
    };
  }

  _onRender(): void {
    const element = (this as unknown as { element?: HTMLElement }).element; if (!element) return;
    const minimized = game.settings.get("witch-iron", "combatHudMinimized") === true;
    const nativeHotbar = typeof document !== "undefined" ? document.getElementById("hotbar") : null;
    if (typeof document !== "undefined") {
      document.body.classList.add("wi-integrated-hotbar");
      if (nativeHotbar && nativeHotbar.parentElement !== document.body) {
        // Keep Foundry's actual hotbar, its bound handlers, slot state, pages,
        // drag/drop behavior, and keyboard shortcuts. Reparenting only removes
        // the ui-middle stacking context so the shared drawer can open above
        // the dock without painting over those native controls.
        nativeHotbar.dataset.wiIntegrated = "true";
        document.body.append(nativeHotbar);
      }
      const hotbarReserve = element.querySelector<HTMLElement>(".wi-action-dock__hotbar-reserve");
      const reserveRect = hotbarReserve?.getBoundingClientRect();
      const hotbarCenter = reserveRect && reserveRect.width > 0
        ? reserveRect.left + (reserveRect.width / 2)
        : document.documentElement.clientWidth / 2;
      document.body.style.setProperty("--wi-hotbar-center-x", `${hotbarCenter}px`);
    }
    element.classList.toggle("wi-hud-minimized", minimized);
    const minimizeToggle = element.querySelector<HTMLButtonElement>(".wi-action-dock__minimize-toggle");
    if (typeof document !== "undefined") {
      for (const previous of document.querySelectorAll(".wi-dock-recovery-control")) {
        if (previous !== minimizeToggle) previous.remove();
      }
      if (minimized && minimizeToggle && nativeHotbar) {
        // ApplicationV2's minimized shell can sit below Foundry's scene
        // canvas. Attach the only restore control to Foundry's real hotbar so
        // it follows the slot group at every viewport and user position.
        minimizeToggle.classList.add("wi-dock-recovery-control");
        nativeHotbar.append(minimizeToggle);
      }
    }
    minimizeToggle?.addEventListener("click", (event) => {
      // Keep the recovery control independent of ApplicationV2's delegated
      // data-action path. In the minimized state it is the only Witch Iron
      // control on screen, so an icon-target click must always restore the
      // dock immediately.
      event.preventDefault();
      event.stopImmediatePropagation();
      void game.settings
        .set("witch-iron", "combatHudMinimized", !game.settings.get("witch-iron", "combatHudMinimized"))
        .then(() => this.render(true));
    });
    // The ApplicationV2 shell exists before its Handlebars part tree is
    // inserted. Delegate from that stable shell so tabs added or replaced by
    // later part renders retain their controls.
    if (element.dataset.wiDrawerEvents !== "true") {
      element.dataset.wiDrawerEvents = "true";
      element.addEventListener("click", (event) => {
        const tab = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-dock-drawer]");
        if (!tab || !element.contains(tab)) return;
        event.preventDefault();
        const drawer = tab.dataset.drawer ?? "";
        activeHudDrawer = activeHudDrawer === drawer ? "" : drawer;
        const root = element.querySelector<HTMLElement>(".wi-action-dock");
        if (root) root.dataset.activeDrawer = activeHudDrawer;
        for (const candidate of element.querySelectorAll<HTMLButtonElement>("[data-dock-drawer]")) {
          candidate.setAttribute("aria-pressed", String(candidate.dataset.drawer === activeHudDrawer));
        }
      }, true);
      element.addEventListener("keydown", (event) => {
        const tab = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-dock-drawer]");
        if (!tab || !element.contains(tab)) return;
        if (event.key === "Escape") {
          activeHudDrawer = "";
          const root = element.querySelector<HTMLElement>(".wi-action-dock");
          if (root) root.dataset.activeDrawer = "";
          for (const candidate of element.querySelectorAll<HTMLButtonElement>("[data-dock-drawer]")) {
            candidate.setAttribute("aria-pressed", "false");
          }
          return;
        }
        if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const tabs = [...element.querySelectorAll<HTMLButtonElement>("[data-dock-drawer]")];
        const index = tabs.indexOf(tab);
        tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length]?.focus();
      });
    }
    element.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !activeHudDrawer) return;
      activeHudDrawer = "";
      const root = element.querySelector<HTMLElement>(".wi-action-dock");
      if (root) root.dataset.activeDrawer = "";
      for (const candidate of element.querySelectorAll<HTMLButtonElement>("[data-dock-drawer]")) {
        candidate.setAttribute("aria-pressed", "false");
      }
    });
  }
}

export function registerCombatHud(): void {
  Hooks.once("ready", () => {
    if (typeof document !== "undefined") document.body.classList.add("wi-integrated-hotbar");
    hud = new CombatHud();
    // Render the persistent instrument immediately even when no Actor is
    // eligible. The delayed hydration pass below may enrich its context, but
    // must never be the first opportunity to make the dock visible.
    void hud.render(true);
    // The local User can become ready before the world Actor collection has
    // finished hydrating. Re-resolve the read-only fallback once after startup.
    setTimeout(scheduleCombatHudRefresh, 750);
  });
  Hooks.on("controlToken", (token: any, controlled: boolean) => {
    if (controlled && token?.actor && (game.user.isGM || token.actor.isOwner)) {
      const sceneId = String(token?.scene?.id ?? token?.document?.parent?.id ?? (canvas as any)?.scene?.id ?? "");
      const tokenId = String(token?.id ?? token?.document?.id ?? "");
      if (sceneId && tokenId) void game.settings.set("witch-iron", "combatHudLastToken", JSON.stringify({ sceneId, tokenId }));
    }
    scheduleCombatHudRefresh();
  });
  for (const event of ["canvasReady", "updateActor", "createItem", "updateItem", "deleteItem", "createToken", "updateToken", "deleteToken", "updateScene", "updateUser", "createChatMessage", "updateChatMessage", "deleteChatMessage"]) Hooks.on(event, scheduleCombatHudRefresh);
  Hooks.on("witchIron.responsePromptChanged", scheduleCombatHudRefresh);
}

export function scheduleCombatHudRefresh(): void {
  if (!hud) return;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined;
    // The integrated dock is a persistent system instrument for every user.
    // It may collapse to its compact recovery row, but it is never hidden.
    void hud?.render(true);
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
