import {
  HIT_LOCATIONS,
  type CombatParticipantRole,
  type CombatWorkflowRecord,
  type CoverLocationState,
  type HitLocation,
  type WitchIronSystemApi,
} from "@witch-iron/contracts";
import { emptyCoverLocations } from "@witch-iron/rules";
import {
  adjustmentDraft,
  authoritativePreviewPaths,
  confirmedLocationCommand,
  initialLocationDraft,
  legalDraftLocations,
  moveLocationDraft,
  selectInitialLocation,
  type AnatomicalDraft,
} from "./anatomical-selector.ts";
import { createCommandId } from "../ids.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);

export class CombatLocationDialog extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-combat-location",
    classes: ["witch-iron", "witch-iron-location-dialog"],
    position: { width: 720, height: 680, top: 32 },
    window: { title: "Witch Iron Hit Location", resizable: true },
    actions: {
      selectLocation(this: CombatLocationDialog, _event: PointerEvent, target: HTMLElement) {
        this.select(target.dataset.location as HitLocation);
      },
      toggleCover(this: CombatLocationDialog, _event: PointerEvent, target: HTMLElement) {
        this.toggleCover(target.dataset.location as HitLocation);
      },
      clearCover(this: CombatLocationDialog) { this.captureSourceLabel(); this.cover = { ...emptyCoverLocations() }; void this.render(true); },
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
  readonly mode: "coverInitial" | "coverReview" | "initial" | "adjustment";
  draft: AnatomicalDraft;
  cover: Record<HitLocation, boolean>;
  sourceLabelDraft: string;
  confirming = false;

  constructor(workflowMessageUuid: string, record: CombatWorkflowRecord) {
    super({});
    this.workflowMessageUuid = workflowMessageUuid;
    this.record = structuredClone(record);
    this.mode = record.status === "awaitingCoverAndInitialLocation" ? "coverInitial"
      : record.status === "awaitingCoverReview" ? "coverReview"
        : record.status === "awaitingLocation" ? "initial" : "adjustment";
    const available = record.availableHits ?? 0;
    if (this.mode === "adjustment" && !record.location?.initial) throw new Error("The initial Hit Location is missing.");
    this.draft = this.mode === "initial" || this.mode === "coverInitial"
      ? initialLocationDraft(available)
      : adjustmentDraft(record.location!.initial!, available);
    this.cover = { ...(record.cover?.locations ?? emptyCoverLocations()) };
    this.sourceLabelDraft = record.cover?.sourceLabel ?? "";
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const defenderMode = this.mode === "initial" || this.mode === "coverInitial" || this.mode === "coverReview";
    const role = defenderMode ? this.record.actingDefender : this.record.actingAttacker;
    if (!role || !this.record.actingAttacker || !this.record.actingDefender) throw new Error("Combat participant roles are not resolved.");
    const defender = participant(this.record, this.record.actingDefender);
    const actor = participant(this.record, role);
    const [defenseProfile, actorDocument] = await Promise.all([
      api().combat.profileForActor(defender.actorUuid),
      fromUuid(actor.actorUuid),
    ]);
    const legal = legalDraftLocations(this.draft);
    const authoritativePreviews = new Map<HitLocation, Awaited<ReturnType<WitchIronSystemApi["combat"]["previewDamageForWorkflow"]>>>();
    if (this.mode === "coverInitial" || this.mode === "initial") {
      const alternatives = await api().combat.legalPreviewsForWorkflow(this.workflowMessageUuid);
      for (const alternative of alternatives) {
        const location = alternative.optionId.replace(/^location:/, "") as HitLocation;
        if (HIT_LOCATIONS.includes(location)) authoritativePreviews.set(location, alternative.preview);
      }
    } else {
      await Promise.all(authoritativePreviewPaths(this.draft, this.mode === "coverReview").map(async ({ location, path }) => {
        const preview = await api().combat.previewDamageForWorkflow(this.workflowMessageUuid, 0, [], path);
        authoritativePreviews.set(location, preview);
      }));
    }
    const previous = this.draft.path.length > 1 ? this.draft.path[this.draft.path.length - 2] : undefined;
    const locations = HIT_LOCATIONS.map((location) => {
      const preview = authoritativePreviews.get(location);
      const selected = this.draft.current === location;
      const origin = this.mode === "adjustment" && this.draft.path[0] === location;
      const available = legal[location] && !selected;
      const covered = this.cover[location];
      const stateClass = [selected ? "is-current" : "", origin ? "is-origin" : "", available ? "is-legal" : "", covered ? "is-covered" : ""].filter(Boolean).join(" ");
      const title = this.mode === "initial" || this.mode === "coverInitial"
        ? `Preview ${label(location)}.`
        : selected ? "Current final location."
          : location === previous ? `Backtrack to ${label(location)} and refund 2 Hits.`
            : available ? `Move to ${label(location)} for 2 Hits.`
              : this.draft.hitsRemaining < 2 ? "Unavailable: fewer than 2 Hits remain." : "Unavailable: not adjacent to the current location.";
      return {
        id: location,
        label: label(location),
        finalSoak: defenseProfile.finalSoakByLocation[location],
        armorValue: defenseProfile.armorValueByLocation[location],
        projectedDamage: preview?.averageDamage ?? "—",
        covered,
        coverLabel: covered ? `Remove Cover from ${label(location)}` : `Mark ${label(location)} as covered`,
        selected,
        disabled: this.mode === "coverReview" || !legal[location],
        stateClass,
        title,
        ariaLabel: `${label(location)}. ${covered ? "Covered." : "Uncovered."} Soak ${defenseProfile.finalSoakByLocation[location]}. Armor Value ${defenseProfile.armorValueByLocation[location]}.${preview ? ` Projected Damage ${preview.averageDamage}.` : " No legal Damage preview."}${origin ? " Original location." : ""}${selected ? " Current location." : ""}`,
      };
    });
    const currentPreview = this.draft.current ? authoritativePreviews.get(this.draft.current) : undefined;
    return {
      phaseLabel: this.mode === "coverInitial" ? "DEFENDER DECLARES COVER AND CHOOSES LOCATION"
        : this.mode === "coverReview" ? `DEFENDER REVIEWS COVER FOR THE ${this.record.attack?.area ? "AREA ATTACK" : "CALLED SHOT"}`
          : this.mode === "initial" ? "DEFENDER CHOOSES THE INITIAL HIT LOCATION" : "ATTACKER ADJUSTS THE HIT LOCATION",
      actorName: actor.actorName,
      actorImg: actorDocument?.documentName === "Actor" ? actorDocument.img ?? "icons/svg/mystery-man.svg" : "icons/svg/mystery-man.svg",
      actorRole: defenderMode ? "Acting Defender" : "Acting Attacker",
      instructions: this.mode === "coverInitial"
        ? "Mark Cover independently, then choose the initial Hit Location. Draft changes remain local until confirmation."
        : this.mode === "coverReview"
          ? `Review Cover for the forced ${label(this.draft.current!)} ${this.record.attack?.area ? "Area attack" : "Called Shot"}. No location movement is available.`
          : this.mode === "initial"
        ? "Choose on the body or its labeled defense panel. Nothing is persisted until Confirm Location."
        : "Move only to outlined adjacent locations. Step directly back to refund 2 Hits; nothing is persisted until Confirm Path.",
      adjustment: this.mode === "adjustment",
      coverEditing: this.mode === "coverInitial" || this.mode === "coverReview",
      coverReview: this.mode === "coverReview",
      coverCount: HIT_LOCATIONS.filter((location) => this.cover[location]).length,
      sourceLabel: this.sourceLabelDraft,
      hitsAvailable: this.draft.hitsAvailable,
      hitsSpent: this.draft.hitsSpent,
      hitsRemaining: this.draft.hitsRemaining,
      pathLabel: this.draft.path.map(label).join(" → "),
      selectionSummary: this.draft.current
        ? `${label(this.draft.current)} selected · ${currentPreview?.averageDamage ?? "—"} projected Damage · authoritative preview`
        : "Choose a location to preview the result.",
      canConfirm: this.mode === "coverReview" || Boolean(this.draft.current),
      confirming: this.confirming,
      confirmLabel: this.mode === "coverReview" ? "Confirm Cover Review" : this.mode === "coverInitial" ? "Confirm Cover & Location" : this.mode === "initial" ? "Confirm Location" : "Confirm Path",
      body: { interactive: true, compact: true, coverEditing: this.mode === "coverInitial" || this.mode === "coverReview", cover: this.cover, locations },
    };
  }

  select(location: HitLocation): void {
    try {
      if (this.mode === "coverReview") return;
      this.captureSourceLabel();
      this.draft = this.mode === "initial" || this.mode === "coverInitial"
        ? selectInitialLocation(this.draft, location)
        : moveLocationDraft(this.draft, location);
      void this.render(true);
    } catch (error) {
      ui.notifications.error(error instanceof Error ? error.message : "That Hit Location is unavailable.");
    }
  }

  toggleCover(location: HitLocation): void {
    if (!HIT_LOCATIONS.includes(location)) return;
    this.captureSourceLabel();
    this.cover = { ...this.cover, [location]: !this.cover[location] };
    void this.render(true);
  }

  captureSourceLabel(): void {
    this.sourceLabelDraft = (this as unknown as { element?: HTMLElement }).element?.querySelector<HTMLInputElement>("[data-cover-source]")?.value.trim() ?? this.sourceLabelDraft;
  }

  async confirm(): Promise<void> {
    if (this.confirming) return;
    if (this.mode !== "coverReview" && !this.draft.current) return ui.notifications.error("Choose a Hit Location before confirming.");
    this.captureSourceLabel();
    this.confirming = true;
    await this.render(true);
    const sourceLabel = this.sourceLabelDraft;
    const command = this.mode === "coverInitial" || this.mode === "coverReview"
      ? { type: "combat.cover.confirm" as const, commandId: createCommandId(), workflowMessageUuid: this.workflowMessageUuid,
        expectedRevision: this.record.revision, actingDefenderActorUuid: participant(this.record, this.record.actingDefender!).actorUuid,
        locations: this.cover as CoverLocationState, ...(sourceLabel ? { sourceLabel } : {}), ...(this.mode === "coverInitial" ? { initialLocation: this.draft.current! } : {}) }
      : confirmedLocationCommand(this.record, this.workflowMessageUuid, createCommandId(), this.mode, this.draft.path);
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
