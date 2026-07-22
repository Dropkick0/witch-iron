import {
  HIT_LOCATIONS,
  type CombatParticipantRole,
  type CombatWorkflowRecord,
  type HitLocation,
  type WitchIronSystemApi,
} from "@witch-iron/contracts";
import {
  adjustmentDraft,
  confirmedLocationCommand,
  initialLocationDraft,
  legalDraftLocations,
  locationPreviews,
  moveLocationDraft,
  randomHitLocation,
  selectInitialLocation,
  type AnatomicalDraft,
} from "./anatomical-selector.ts";
import { createCommandId } from "../ids.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);

export class CombatLocationDialog extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-combat-location",
    classes: ["witch-iron", "witch-iron-location-dialog"],
    position: { width: 540, height: 680 },
    window: { title: "Witch Iron Hit Location", resizable: true },
    actions: {
      selectLocation(this: CombatLocationDialog, _event: PointerEvent, target: HTMLElement) {
        this.select(target.dataset.location as HitLocation);
      },
      randomLocation(this: CombatLocationDialog) {
        this.select(randomHitLocation(Math.random));
      },
      confirmLocation(this: CombatLocationDialog) { void this.confirm(); },
      closeDialog(this: CombatLocationDialog) { void this.close(); },
    },
  };

  static PARTS = {
    main: {
      template: "systems/witch-iron/templates/dialogs/combat-location.hbs",
      templates: ["systems/witch-iron/templates/shared/anatomy-body.hbs"],
      scrollable: [""],
    },
  };

  readonly workflowMessageUuid: string;
  readonly record: CombatWorkflowRecord;
  readonly mode: "initial" | "adjustment";
  draft: AnatomicalDraft;
  confirming = false;

  constructor(workflowMessageUuid: string, record: CombatWorkflowRecord) {
    super({});
    this.workflowMessageUuid = workflowMessageUuid;
    this.record = structuredClone(record);
    this.mode = record.status === "awaitingLocation" ? "initial" : "adjustment";
    const available = record.availableHits ?? 0;
    if (this.mode === "adjustment" && !record.location?.initial) throw new Error("The initial Hit Location is missing.");
    this.draft = this.mode === "initial"
      ? initialLocationDraft(available)
      : adjustmentDraft(record.location!.initial!, available);
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const role = this.mode === "initial" ? this.record.actingDefender : this.record.actingAttacker;
    if (!role || !this.record.actingAttacker || !this.record.actingDefender) throw new Error("Combat participant roles are not resolved.");
    const attacker = participant(this.record, this.record.actingAttacker);
    const defender = participant(this.record, this.record.actingDefender);
    const actor = participant(this.record, role);
    const [attackProfile, defenseProfile, actorDocument] = await Promise.all([
      api().combat.profileForActor(attacker.actorUuid, attacker.weaponItemId),
      api().combat.profileForActor(defender.actorUuid),
      fromUuid(actor.actorUuid),
    ]);
    const legal = legalDraftLocations(this.draft);
    const previews = locationPreviews(this.record, attackProfile, defenseProfile, this.draft);
    const previous = this.draft.path.length > 1 ? this.draft.path[this.draft.path.length - 2] : undefined;
    const locations = HIT_LOCATIONS.map((location) => {
      const preview = previews.find((value) => value.location === location)!;
      const selected = this.draft.current === location;
      const origin = this.mode === "adjustment" && this.draft.path[0] === location;
      const available = legal[location] && !selected;
      const stateClass = [selected ? "is-current" : "", origin ? "is-origin" : "", available ? "is-legal" : ""].filter(Boolean).join(" ");
      const title = this.mode === "initial"
        ? `Preview ${label(location)}.`
        : selected ? "Current final location."
          : location === previous ? `Backtrack to ${label(location)} and refund 2 Hits.`
            : available ? `Move to ${label(location)} for 2 Hits.`
              : this.draft.hitsRemaining < 2 ? "Unavailable: fewer than 2 Hits remain." : "Unavailable: not adjacent to the current location.";
      return {
        id: location,
        label: label(location),
        finalSoak: preview.finalSoak,
        armorValue: preview.armorValue,
        projectedDamage: preview.projectedDamage,
        selected,
        disabled: !legal[location],
        stateClass,
        title,
        ariaLabel: `${label(location)}. Soak ${preview.finalSoak}. Armor Value ${preview.armorValue}. Projected Damage ${preview.projectedDamage}.${origin ? " Original location." : ""}${selected ? " Current location." : ""}`,
      };
    });
    const currentPreview = previews.find((value) => value.location === this.draft.current);
    return {
      phaseLabel: this.mode === "initial" ? "DEFENDER CHOOSES THE INITIAL HIT LOCATION" : "ATTACKER ADJUSTS THE HIT LOCATION",
      actorName: actor.actorName,
      actorImg: actorDocument?.documentName === "Actor" ? actorDocument.img ?? "icons/svg/mystery-man.svg" : "icons/svg/mystery-man.svg",
      actorRole: this.mode === "initial" ? "Acting Defender" : "Acting Attacker",
      instructions: this.mode === "initial"
        ? "Choose on the body or its labeled defense panel. Nothing is persisted until Confirm Location."
        : "Move only to outlined adjacent locations. Step directly back to refund 2 Hits; nothing is persisted until Confirm Path.",
      adjustment: this.mode === "adjustment",
      hitsAvailable: this.draft.hitsAvailable,
      hitsSpent: this.draft.hitsSpent,
      hitsRemaining: this.draft.hitsRemaining,
      pathLabel: this.draft.path.map(label).join(" → "),
      selectionSummary: this.draft.current
        ? `${label(this.draft.current)} selected · ${currentPreview?.projectedDamage ?? 0} projected Damage · local preview only`
        : "Choose a location to preview the result.",
      canConfirm: Boolean(this.draft.current),
      confirming: this.confirming,
      confirmLabel: this.mode === "initial" ? "Confirm Location" : "Confirm Path",
      body: { interactive: true, compact: true, locations },
    };
  }

  select(location: HitLocation): void {
    try {
      this.draft = this.mode === "initial"
        ? selectInitialLocation(this.draft, location)
        : moveLocationDraft(this.draft, location);
      void this.render(true);
    } catch (error) {
      ui.notifications.error(error instanceof Error ? error.message : "That Hit Location is unavailable.");
    }
  }

  async confirm(): Promise<void> {
    if (this.confirming) return;
    if (!this.draft.current) return ui.notifications.error("Choose a Hit Location before confirming.");
    this.confirming = true;
    await this.render(true);
    const command = confirmedLocationCommand(
      this.record,
      this.workflowMessageUuid,
      createCommandId(),
      this.mode,
      this.draft.path,
    );
    const result = await api().commands.execute(command);
    if (!result.ok) {
      this.confirming = false;
      await this.render(true);
      return ui.notifications.error(result.error ?? "The Hit Location could not be confirmed.");
    }
    await this.close();
  }
}

export function openCombatLocationDialog(workflowMessageUuid: string, record: CombatWorkflowRecord): CombatLocationDialog {
  const dialog = new CombatLocationDialog(workflowMessageUuid, record);
  void dialog.render(true);
  return dialog;
}

function participant(record: CombatWorkflowRecord, role: CombatParticipantRole) {
  return role === "initiator" ? record.initiator : record.opposition;
}

function api(): WitchIronSystemApi {
  const value = game.witchIron?.api;
  if (!value) throw new Error("Witch Iron API is not ready.");
  return value;
}

function label(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
