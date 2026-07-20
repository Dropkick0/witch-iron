import {
  ABILITY_IDS,
  RATED_CONDITION_IDS,
  type ActorCheckStatId,
  type HitLocation,
  type RatedConditionId,
  type WitchIronSystemApi,
} from "@witch-iron/contracts";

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
  await report(await api().commands.execute({
    type: "check.roll",
    actorUuid: this.actor.uuid,
    statId,
    label: target.dataset.label ?? label(statId),
    request: {},
  }));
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
    },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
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
    };
  }
}

export class DescendantSheet extends WitchIronActorSheet {
  static PARTS = {
    main: { template: "systems/witch-iron/templates/actor/descendant.hbs" },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    return {
      ...await super._prepareContext(options),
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
    main: { template: "systems/witch-iron/templates/actor/npc.hbs" },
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
