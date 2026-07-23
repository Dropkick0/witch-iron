import {
  ABILITY_IDS,
  RATED_CONDITION_IDS,
  type ActorCheckStatId,
  type HitLocation,
  type RatedConditionId,
  type WitchIronSystemApi,
  type CheckContext,
} from "@witch-iron/contracts";
import { buildActorCombatProfile } from "../combat-profile.ts";
import { openCheckBuilder } from "../check-builder-dialog.ts";
import { createCommandId } from "../ids.ts";
import { combatInstinctChoices, normalizeCombatInstinctProfile } from "../combat-instincts.ts";
import { buildMobProjection, normalizeMobState } from "../mob-state.ts";

const ActorSheetBase = foundry.applications.api.HandlebarsApplicationMixin(
  foundry.applications.sheets.ActorSheetV2,
);

const HIT_LOCATIONS: HitLocation[] = [
  "head",
  "torso",
  "leftArm",
  "rightArm",
  "leftLeg",
  "rightLeg",
];

const LABELS: Record<string, string> = {
  leftArm: "Left Arm",
  rightArm: "Right Arm",
  leftLeg: "Left Leg",
  rightLeg: "Right Leg",
};

function label(id: string): string {
  return LABELS[id] ?? `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
}

function api(): WitchIronSystemApi {
  const value = game.witchIron?.api;
  if (!value) throw new Error("The Witch Iron system API is not ready.");
  return value;
}

async function report(result: Awaited<ReturnType<WitchIronSystemApi["commands"]["execute"]>>): Promise<void> {
  if (!result.ok) ui.notifications.error(result.error ?? "The Witch Iron command failed.");
}

async function requestReason(title: string, actionLabel: string): Promise<string | undefined> {
  const DialogV2 = (foundry.applications.api as unknown as {
    DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> };
  }).DialogV2;
  const value = await DialogV2.wait({
    window: { title },
    content: '<label>Audit reason <input name="reason" type="text" maxlength="240" required></label>',
    buttons: [
      { action: "continue", label: actionLabel, default: true, callback: (_event: Event, button: HTMLButtonElement) =>
        button.closest("form")?.querySelector<HTMLInputElement>('input[name="reason"]')?.value.trim() ?? "" },
      { action: "cancel", label: "Cancel", callback: () => ({ cancelled: true }) },
    ],
  });
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

async function rollStat(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const statId = target.dataset.statId as ActorCheckStatId | undefined;
  if (!statId) return ui.notifications.error("No stat was selected for this Check.");
  const checkLabel = target.dataset.label ?? label(statId);
  const context: CheckContext = { actorUuid: this.actor.uuid, statId, purpose: "general",
    tags: [(["muscle", "robustness", "agility", "quickness", "finesse", "score"] as string[]).includes(statId) ? "physical" : "mental"] };
  openCheckBuilder(context, checkLabel, undefined, async (assembledContext, setup) => {
    await report(await api().commands.execute({ type: "check.roll", actorUuid: this.actor.uuid, statId,
      label: checkLabel, request: {}, context: assembledContext, setup }));
  });
}

async function applyConditionFromSheet(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const row = target.closest<HTMLElement>("[data-condition-entry]");
  const id = row?.querySelector<HTMLSelectElement>("[data-condition-id]")?.value as RatedConditionId;
  const rating = Number(row?.querySelector<HTMLInputElement>("[data-condition-rating]")?.value);
  const locationValue = row?.querySelector<HTMLSelectElement>("[data-condition-location]")?.value;
  if (!RATED_CONDITION_IDS.includes(id) || !Number.isInteger(rating) || rating < 1) {
    return ui.notifications.error("Choose a Condition and enter a positive whole-number rating.");
  }
  const location = locationValue && HIT_LOCATIONS.includes(locationValue as HitLocation)
    ? locationValue as HitLocation
    : undefined;
  await report(await api().commands.execute({
    type: "condition.apply",
    commandId: createCommandId(),
    expectedEffectRevision: this.actor.system.effects?.revision ?? 0,
    actorUuid: this.actor.uuid,
    condition: { id, rating, ...(location === undefined ? {} : { location }) },
  }));
}

async function reduceConditionFromSheet(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const id = target.dataset.conditionId as RatedConditionId;
  const location = target.dataset.location as HitLocation | undefined;
  await report(await api().commands.execute({
    type: "condition.reduce",
    commandId: createCommandId(),
    expectedEffectRevision: this.actor.system.effects?.revision ?? 0,
    actorUuid: this.actor.uuid,
    conditionId: id,
    amount: 1,
    ...(location === undefined ? {} : { location }),
  }));
}

async function openItem(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const item = target.dataset.itemId ? this.actor.items.get(target.dataset.itemId) : undefined;
  if (!item) return ui.notifications.error("The embedded Item could not be found.");
  item.sheet.render(true);
}

async function createItem(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const type = target.dataset.itemType;
  if (!type || !["weapon", "armor", "injury"].includes(type)) {
    return ui.notifications.error("Choose a supported Item type.");
  }
  const item = await Item.create({ name: `New ${label(type)}`, type }, { parent: this.actor });
  item.sheet.render(true);
}

async function toggleEquipped(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const itemId = target.dataset.itemId;
  if (!itemId) return ui.notifications.error("The embedded Item could not be found.");
  await report(await api().commands.execute({
    type: "equipment.setEquipped",
    actorUuid: this.actor.uuid,
    itemId,
    equipped: target.dataset.equipped !== "true",
  }));
}

async function startAttack(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const weaponItemId = target.dataset.itemId;
  if (!weaponItemId) return ui.notifications.error("Choose a Weapon from the equipment list.");
  const weapon = weaponItemId ? this.actor.items.get(weaponItemId) : undefined;
  if (!weapon || weapon.type !== "weapon") return ui.notifications.error("Choose a Weapon from the equipment list.");
  if (weapon.system.equipped !== true) return ui.notifications.error("Equip this Weapon before attacking with it.");
  if (weapon.system.configurationStatus !== "configured") return ui.notifications.error(`${weapon.name} needs its Attack Type and Attack Check confirmed before use.`);
  const attackMode = weapon.system.attackMode;
  const statId = weapon.system.checkStatId as ActorCheckStatId;
  const targets = [...game.user.targets].map((token) => token.actor).filter(Boolean) as FoundryActorDocument[];
  if (targets.length !== 1) return ui.notifications.error("Target exactly one token with an Actor before attacking.");
  const opposition = targets[0]!;
  if (opposition.uuid === this.actor.uuid) return ui.notifications.error("An Actor cannot attack itself.");
  if (statId === "score" ? this.actor.system.stats?.score === undefined : this.actor.system.abilities?.[statId]?.value === undefined) return ui.notifications.error(`${weapon.name} uses ${label(statId)}, which this Actor does not have.`);
  const mob = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  if (mob.enabled) {
    await report(await api().commands.execute({
      type: "mob.attack.start",
      commandId: createCommandId(),
      mobActorUuid: this.actor.uuid,
      targetActorUuid: opposition.uuid,
      weaponItemId,
      expectedRevision: mob.revision,
    }));
    return;
  }
  const oppositionMob = normalizeMobState(opposition.system.mob, opposition.uuid);
  const context: CheckContext = { actorUuid: this.actor.uuid, statId, purpose: "combat-initiation",
    tags: ["physical", "visual", attackMode], targetActorUuid: opposition.uuid, targetIsMob: oppositionMob.enabled,
    attackMode, combatActionId: "weaponAttack", weaponItemId };
  openCheckBuilder(context, `${weapon.name} Attack`, undefined, async (_assembledContext, checkSetup) => {
    const attackManeuvers = checkSetup.selectedManeuverIds ?? [];
    await report(await api().commands.execute({ type: "combat.start", commandId: createCommandId(),
      initiatorActorUuid: this.actor.uuid, oppositionActorUuid: opposition.uuid, initiatorStatId: statId,
      attackMode, attackManeuvers: attackManeuvers as any, checkSetup,
      ...(checkSetup.calledShot ? { calledShot: checkSetup.calledShot } : {}), initiatorWeaponItemId: weaponItemId }));
  });
}

async function configureMob(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only a GM may configure a Mob.");
  const root = target.closest<HTMLElement>("[data-mob-controls]");
  const steelStatId = (root?.querySelector<HTMLSelectElement>("[data-mob-steel]")?.value || "score") as ActorCheckStatId;
  const current = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  const isInitialSetup = !current.enabled;
  const bodies = isInitialSetup
    ? Number(root?.querySelector<HTMLInputElement>("[data-mob-bodies]")?.value ?? 0)
    : current.bodies;
  const maximum = isInitialSetup
    ? Number(root?.querySelector<HTMLInputElement>("[data-mob-maximum]")?.value ?? bodies)
    : current.maximumBodies ?? current.bodies;
  await report(await api().commands.execute({
    type: "mob.configure",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: current.revision,
    enabled: true,
    bodies,
    maximumBodies: maximum,
    steelStatId,
    origin: { sourceType: "manual" },
  }));
}

async function correctMobBodies(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only a GM may correct Mob Bodies.");
  const root = target.closest<HTMLElement>("[data-mob-controls]");
  const bodies = Number(root?.querySelector<HTMLInputElement>("[data-mob-bodies]")?.value ?? 0);
  const maximum = Number(root?.querySelector<HTMLInputElement>("[data-mob-maximum]")?.value ?? bodies);
  const reason = await requestReason("Correct Mob Bodies", "Apply Correction");
  if (!reason) return;
  const current = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  await report(await api().commands.execute({
    type: "mob.bodies.correct",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: current.revision,
    bodies,
    maximumBodies: maximum,
    reason,
  }));
}

async function updateMobFormation(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  const root = target.closest<HTMLElement>("[data-mob-controls]");
  const current = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  const layoutId = root?.querySelector<HTMLSelectElement>("[data-mob-formation]")?.value as typeof current.formation.layoutId;
  const representativeCap = Number(root?.querySelector<HTMLInputElement>("[data-mob-representatives]")?.value ?? current.formation.representativeCap);
  await report(await api().commands.execute({
    type: "mob.formation.update",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: current.revision,
    formation: { ...current.formation, layoutId, representativeCap },
  }));
}

async function resolveMobRoutSteel(this: WitchIronActorSheet, event: PointerEvent): Promise<void> {
  event.preventDefault();
  const state = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  if (!state.steelStatId) return ui.notifications.error("Configure the Mob's Steel Check before resolving Rout.");
  const context: CheckContext = {
    actorUuid: this.actor.uuid,
    statId: state.steelStatId,
    purpose: "mob-rout-steel",
    tags: ["mental"],
  };
  openCheckBuilder(context, "Mob Steel · Rout", undefined, async (_assembled, setup) => {
    await report(await api().commands.execute({
      type: "mob.rout.choose",
      commandId: createCommandId(),
      actorUuid: this.actor.uuid,
      expectedRevision: state.revision,
      source: "mobSteel",
      rollRequest: {},
      checkSetup: setup,
    }));
  });
}

async function resolveMobRoutLeader(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only a GM may attest that a Leader is nearby.");
  const root = target.closest<HTMLElement>("[data-mob-controls]");
  const leaderActorUuid = root?.querySelector<HTMLInputElement>("[data-mob-leader-uuid]")?.value.trim();
  const leadershipStatId = root?.querySelector<HTMLSelectElement>("[data-mob-leader-stat]")?.value as ActorCheckStatId;
  if (!leaderActorUuid) return ui.notifications.error("Enter the nearby Leader Actor UUID.");
  const leader = await fromUuid(leaderActorUuid).catch(() => null);
  if (leader?.documentName !== "Actor") return ui.notifications.error("The nearby Leader Actor could not be found.");
  const state = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  const context: CheckContext = {
    actorUuid: leader.uuid,
    statId: leadershipStatId,
    purpose: "mob-rout-leadership",
    tags: ["mental", "social"],
  };
  openCheckBuilder(context, `${leader.name} · Leadership`, undefined, async (_assembled, setup) => {
    await report(await api().commands.execute({
      type: "mob.rout.choose",
      commandId: createCommandId(),
      actorUuid: this.actor.uuid,
      expectedRevision: state.revision,
      source: "leaderLeadership",
      rollRequest: {},
      checkSetup: setup,
      leaderAttestation: {
        leaderActorUuid: leader.uuid,
        leadershipStatId,
        note: "GM attested nearby Leader from Mob sheet.",
      },
    }));
  });
}

async function deferMobRout(this: WitchIronActorSheet, event: PointerEvent): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only a GM may defer Rout.");
  const reason = await requestReason("Defer Rout Checkpoint", "Defer");
  if (!reason?.trim()) return;
  const state = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  await report(await api().commands.execute({
    type: "mob.rout.defer",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: state.revision,
    reason: reason.trim(),
  }));
}

abstract class WitchIronActorSheet extends ActorSheetBase {
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "actor-sheet"],
    position: { width: 720, height: 720 },
    tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
    actions: {
      rollStat,
      applyCondition: applyConditionFromSheet,
      reduceCondition: reduceConditionFromSheet,
      openItem,
      createItem,
      toggleEquipped,
      startAttack,
      configureMob,
      correctMobBodies,
      updateMobFormation,
      resolveMobRoutSteel,
      resolveMobRoutLeader,
      deferMobRout,
    },
  };

  static TABS = {
    sheet: {
      tabs: [
        { id: "overview", icon: "fa-solid fa-user", label: "Overview" },
        { id: "equipment", icon: "fa-solid fa-shield-halved", label: "Combat & Gear" },
      ],
      initial: "overview",
    },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    const profile = buildActorCombatProfile(this.actor);
    return {
      ...context,
      actor: this.actor,
      system: this.actor.system,
      editable: this.isEditable,
      conditions: (this.actor.system.conditions ?? []).map((condition) => ({
        ...condition,
        label: label(condition.id),
        locationLabel: condition.location ? label(condition.location) : "",
      })),
      conditionOptions: RATED_CONDITION_IDS.map((id) => ({ id, label: label(id) })),
      hitLocations: HIT_LOCATIONS.map((id) => ({ id, label: label(id) })),
      equipment: {
        weapons: profile.weapons.map((item) => ({
          ...item,
          configured: item.configurationStatus === "configured",
          needsConfiguration: item.configurationStatus !== "configured",
        })),
        armor: profile.armor.map((item) => ({
          ...item,
          coverageLabel: item.coveredLocations.map((location) => label(location)).join(", ") || "None",
          effectiveArmorLabel: item.coveredLocations.map((location) =>
            `${label(location)} ${item.effectiveArmorByLocation[location]}`
          ).join("; ") || "—",
          wearLabel: item.coveredLocations.map((location) =>
            `${label(location)} ${item.wearStateByLocation[location].current}/${item.wearStateByLocation[location].maximum}`
          ).join("; ") || "—",
        })),
        injuries: profile.injuries.map((item) => ({
          ...item,
          locationLabel: item.specificLocationLabel || label(item.generalLocation),
        })),
        ambiguousWeaponItemIds: profile.ambiguousWeaponItemIds,
        equippedWeapons: profile.equippedWeapons,
      },
    };
  }

  async _preparePartContext(
    partId: string,
    context: Record<string, any>,
    options: Record<string, unknown>,
  ): Promise<Record<string, any>> {
    const partContext = await super._preparePartContext(partId, context, options);
    if (partId in (partContext.tabs ?? {})) partContext.tab = partContext.tabs[partId];
    if (partId === "tabs") partContext.tabClasses = "wi-sheet-tabs";
    return partContext;
  }
}

export class DescendantSheet extends WitchIronActorSheet {
  static PARTS = {
    identity: { template: "systems/witch-iron/templates/actor/parts/identity.hbs" },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    overview: { template: "systems/witch-iron/templates/actor/descendant.hbs", scrollable: [""] },
    equipment: { template: "systems/witch-iron/templates/actor/parts/equipment.hbs", scrollable: [""] },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    return {
      ...await super._prepareContext(options),
      isDescendant: true,
      abilities: ABILITY_IDS.map((id) => ({
        id,
        label: label(id),
        value: this.actor.system.abilities?.[id]?.value ?? 0,
        bonus: this.actor.system.abilities?.[id]?.bonus ?? 0,
      })),
    };
  }
}

export class NpcSheet extends WitchIronActorSheet {
  static PARTS = {
    identity: { template: "systems/witch-iron/templates/actor/parts/identity.hbs" },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    overview: { template: "systems/witch-iron/templates/actor/npc.hbs", scrollable: [""] },
    equipment: { template: "systems/witch-iron/templates/actor/parts/equipment.hbs", scrollable: [""] },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    const profile = normalizeCombatInstinctProfile(this.actor.system.combatInstincts);
    const mob = buildMobProjection(this.actor, { id: game.user.id, isGM: game.user.isGM });
    const mobState = normalizeMobState(this.actor.system.mob, this.actor.uuid);
    const choices = combatInstinctChoices();
    const optionsFor = (values: readonly string[], selected: string) => values.map((value) => ({ value, label: label(value), selected: value === selected }));
    return { ...context, combatInstincts: profile, canConfigureCombatInstincts: game.user.isGM,
      mob,
      mobSteelConfigured: Boolean(mobState.steelStatId),
      mobFormationOptions: ["cluster", "line", "column", "wedge", "ring", "custom"].map((value) => ({ value, label: label(value), selected: mob.formation.layoutId === value })),
      instinctChoices: {
        executionModes: optionsFor(choices.executionModes, profile.executionMode),
        locationPolicies: optionsFor(choices.locationPolicies, profile.locationPolicy),
        coverModes: optionsFor(choices.coverModes, profile.coverPolicy.mode),
        offensiveGoals: optionsFor(choices.wearGoals, profile.battleWearPolicy.offensiveGoal),
        defensiveGoals: optionsFor(choices.wearGoals, profile.battleWearPolicy.defensiveGoal),
      },
      instinctTieBreakerRows: [0, 1, 2].map((index) => {
        const selected = profile.locationTieBreakers[index] ?? choices.tieBreakers[index]!;
        return { index, label: `Tie-break ${index + 1}`, options: optionsFor(choices.tieBreakers, selected) };
      }),
      instinctCoverLocations: HIT_LOCATIONS.map((id) => ({ id, label: label(id), covered: profile.coverPolicy.locations[id] })),
      worldAutoCommitAllowed: game.settings.get("witch-iron", "combatInstinctAutoCommit") === true,
    };
  }
}

export function registerActorSheets(): void {
  foundry.documents.collections.Actors.registerSheet("witch-iron", DescendantSheet, {
    types: ["descendant"],
    makeDefault: true,
    label: "Witch Iron Descendant",
  });
  foundry.documents.collections.Actors.registerSheet("witch-iron", NpcSheet, {
    types: ["npc"],
    makeDefault: true,
    label: "Witch Iron NPC",
  });
}
