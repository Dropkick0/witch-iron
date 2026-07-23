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
  const context: CheckContext = { actorUuid: this.actor.uuid, statId, purpose: "combat-initiation",
    tags: ["physical", "visual", attackMode], targetActorUuid: opposition.uuid, attackMode, combatActionId: "weaponAttack", weaponItemId };
  openCheckBuilder(context, `${weapon.name} Attack`, undefined, async (_assembledContext, checkSetup) => {
    const attackManeuvers = checkSetup.selectedManeuverIds ?? [];
    await report(await api().commands.execute({ type: "combat.start", commandId: createCommandId(),
      initiatorActorUuid: this.actor.uuid, oppositionActorUuid: opposition.uuid, initiatorStatId: statId,
      attackMode, attackManeuvers: attackManeuvers as any, checkSetup,
      ...(checkSetup.calledShot ? { calledShot: checkSetup.calledShot } : {}), initiatorWeaponItemId: weaponItemId }));
  });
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
    const choices = combatInstinctChoices();
    const optionsFor = (values: readonly string[], selected: string) => values.map((value) => ({ value, label: label(value), selected: value === selected }));
    return { ...context, combatInstincts: profile, canConfigureCombatInstincts: game.user.isGM,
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
