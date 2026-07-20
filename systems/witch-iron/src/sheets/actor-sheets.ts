import {
  ABILITY_IDS,
  RATED_CONDITION_IDS,
  type ActorCheckStatId,
  type CombatAttackManeuver,
  type CombatAttackMode,
  type HitLocation,
  type RatedConditionId,
  type WitchIronSystemApi,
  type CheckContext,
} from "@witch-iron/contracts";
import { buildActorCombatProfile } from "../combat-profile.ts";
import { specificInjuryLocations } from "@witch-iron/rules";
import { ATTACK_MANEUVERS } from "../combat-maneuvers.ts";
import { openCheckBuilder } from "../check-builder-dialog.ts";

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
  const controls = target.closest<HTMLElement>("[data-attack-controls]");
  const statId = controls?.querySelector<HTMLSelectElement>("[data-attack-stat]")?.value as ActorCheckStatId | undefined;
  const weaponItemId = controls?.querySelector<HTMLSelectElement>("[data-attack-weapon]")?.value || undefined;
  const attackMode = (controls?.querySelector<HTMLSelectElement>("[data-attack-mode]")?.value ?? "melee") as CombatAttackMode;
  const attackManeuver = (controls?.querySelector<HTMLSelectElement>("[data-attack-maneuver]")?.value ?? "standard") as CombatAttackManeuver;
  const calledShotValue = controls?.querySelector<HTMLSelectElement>("[data-called-shot-location]")?.value;
  const targets = [...game.user.targets].map((token) => token.actor).filter(Boolean) as FoundryActorDocument[];
  if (targets.length !== 1) return ui.notifications.error("Target exactly one token with an Actor before attacking.");
  const opposition = targets[0]!;
  if (opposition.uuid === this.actor.uuid) return ui.notifications.error("An Actor cannot attack itself.");
  if (!statId) return ui.notifications.error("Choose an Actor stat for the attack.");
  const profile = buildActorCombatProfile(this.actor);
  if (!weaponItemId && profile.ambiguousWeaponItemIds.length > 1) {
    return ui.notifications.error("Choose one equipped Weapon for the attack.");
  }
  const resolvedWeaponItemId = weaponItemId ?? profile.selectedWeapon?.itemId;
  const context: CheckContext = { actorUuid: this.actor.uuid, statId, purpose: "combat-initiation",
    tags: ["physical", "visual", attackMode], targetActorUuid: opposition.uuid, attackMode, ...(resolvedWeaponItemId ? { weaponItemId: resolvedWeaponItemId } : {}) };
  openCheckBuilder(context, `${label(attackMode)} Attack`, attackManeuver, async (_assembledContext, checkSetup) => {
    const selectedManeuver = (checkSetup.selectedManeuverId ?? attackManeuver) as CombatAttackManeuver;
    await report(await api().commands.execute({ type: "combat.start", commandId: crypto.randomUUID(),
      initiatorActorUuid: this.actor.uuid, oppositionActorUuid: opposition.uuid, initiatorStatId: statId,
      attackMode, attackManeuver: selectedManeuver, checkSetup,
      ...(selectedManeuver === "calledShot" && calledShotValue ? { calledShot: parseCalledShot(calledShotValue) } : {}),
      ...(resolvedWeaponItemId ? { initiatorWeaponItemId: resolvedWeaponItemId } : {}) }));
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

  _onRender(context: Record<string, unknown>, options: Record<string, unknown>): void {
    (ActorSheetBase.prototype as { _onRender?: (context: Record<string, unknown>, options: Record<string, unknown>) => void })._onRender?.call(this, context, options);
    const element = (this as unknown as { element?: HTMLElement }).element;
    if (!element) return;
    for (const controls of element.querySelectorAll<HTMLElement>("[data-attack-controls]")) {
      const maneuver = controls.querySelector<HTMLSelectElement>("[data-attack-maneuver]");
      const calledShot = controls.querySelector<HTMLElement>("[data-called-shot-field]");
      const sync = () => { if (calledShot) calledShot.hidden = maneuver?.value !== "calledShot"; };
      maneuver?.addEventListener("change", sync);
      sync();
    }
  }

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
        weapons: profile.weapons,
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
      attackStats: this.actor.system.stats?.score === undefined
        ? ABILITY_IDS.map((id) => ({ id, label: label(id) }))
        : [{ id: "score", label: "Score" }],
      calledShotOptions: calledShotOptions(),
      attackManeuvers: ATTACK_MANEUVERS,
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

function parseCalledShot(value: string): { generalLocation: HitLocation; specificLocationRoll: number } {
  const [location, rollText] = value.split(":");
  if (!HIT_LOCATIONS.includes(location as HitLocation)) throw new Error("Choose a valid Called Shot location.");
  const specificLocationRoll = Number(rollText);
  if (!Number.isInteger(specificLocationRoll) || specificLocationRoll < 1 || specificLocationRoll > 10) throw new Error("Choose a valid Called Shot location.");
  return { generalLocation: location as HitLocation, specificLocationRoll };
}

function calledShotOptions(): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  for (const generalLocation of HIT_LOCATIONS) {
    const seen = new Set<string>();
    specificInjuryLocations(generalLocation).forEach((specificLocationLabel, index) => {
      if (seen.has(specificLocationLabel)) return;
      seen.add(specificLocationLabel);
      options.push({ value: `${generalLocation}:${index + 1}`, label: `${label(generalLocation)} — ${specificLocationLabel}` });
    });
  }
  return options;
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
