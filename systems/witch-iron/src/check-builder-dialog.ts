import { HIT_LOCATIONS, type CheckContext, type CheckPreview, type CheckSetupSelection, type HitLocation, type WitchIronSystemApi } from "@witch-iron/contracts";
import { canonicalCalledShotOptions } from "./check-builder.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
type Confirm = (context: CheckContext, selection: CheckSetupSelection) => Promise<void> | void;

export class CheckBuilderDialog extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-check-builder", classes: ["witch-iron", "witch-iron-check-builder"],
    position: { width: 470, height: "auto", top: 40 }, window: { title: "Build Check", resizable: true },
    actions: {
      rollCheck(this: CheckBuilderDialog) { void this.confirm(); },
      closeDialog(this: CheckBuilderDialog) { void this.close(); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/dialogs/check-builder.hbs" } };
  preview?: CheckPreview;
  rolling = false;
  selectedManeuverIds = new Set<string>();
  selectedCalledShotValue = "head:1";

  constructor(readonly checkContext: CheckContext, readonly checkLabel: string, initialManeuverIds: readonly string[], readonly onConfirm: Confirm) { super({}); this.selectedManeuverIds = new Set(initialManeuverIds); }

  async _prepareContext(): Promise<Record<string, unknown>> {
    this.preview = await api().checks.preview(this.checkContext);
    const defaults = new Set(this.preview.defaultModifierIds);
    return {
      checkLabel: this.checkLabel, baseTarget: this.preview.baseTarget, finalTarget: this.preview.finalTarget,
      hitsDelta: signed(this.preview.hitsDelta + this.preview.legalManeuvers.filter((option) => this.selectedManeuverIds.has(option.id)).reduce((sum, option) => sum + option.hitsDelta, 0)), options: this.preview.options.map((option) => ({ ...option,
        checked: defaults.has(option.id), locked: option.selection === "required", targetLabel: signed(option.targetDelta), hitsLabel: signed(option.hitsDelta) })),
      maneuvers: this.preview.legalManeuvers.map((option) => ({ ...option, selected: this.selectedManeuverIds.has(option.id), targetLabel: signed(option.targetDelta), hitsLabel: signed(option.hitsDelta) })),
      hasManeuvers: this.preview.legalManeuvers.length > 0, isGM: game.user.isGM, rolling: this.rolling,
      hasCalledShot: this.preview.legalManeuvers.some((option) => option.id === "calledShot"),
      calledShotSelected: this.selectedManeuverIds.has("calledShot"),
      calledShotOptions: calledShotOptions(this.selectedCalledShotValue),
    };
  }

  _onRender(): void {
    const root = (this as unknown as { element?: HTMLElement }).element;
    for (const input of root?.querySelectorAll<HTMLInputElement>('[name="maneuver"]') ?? []) input.addEventListener("change", () => {
      if (input.checked) this.selectedManeuverIds.add(input.value); else this.selectedManeuverIds.delete(input.value);
      const location = root?.querySelector<HTMLSelectElement>('[name="calledShot"]'); if (location) this.selectedCalledShotValue = location.value;
      void this.render(true);
    });
    root?.querySelector<HTMLSelectElement>('[name="calledShot"]')?.addEventListener("change", (event) => { this.selectedCalledShotValue = (event.currentTarget as HTMLSelectElement).value; });
  }

  private async confirm(): Promise<void> {
    if (this.rolling || !this.preview) return;
    const root = (this as unknown as { element?: HTMLElement }).element;
    if (!root) return;
    const selected = [...root.querySelectorAll<HTMLInputElement>('[name="modifier"]:checked')].map((input) => input.value);
    const maneuvers = [...root.querySelectorAll<HTMLInputElement>('[name="maneuver"]:checked')].map((input) => input.value);
    const targetDelta = Number(root.querySelector<HTMLInputElement>('[name="gmTargetDelta"]')?.value ?? 0);
    const hitsDelta = Number(root.querySelector<HTMLInputElement>('[name="gmHitsDelta"]')?.value ?? 0);
    const context = structuredClone(this.checkContext);
    if (game.user.isGM && (targetDelta || hitsDelta)) {
      context.situationalModifiers = [{ id: `gm-${targetDelta}-${hitsDelta}`, label: "GM Situational Modifier", targetDelta, hitsDelta }];
      this.preview = await api().checks.preview(context);
      selected.push(...this.preview.options.filter((option) => option.sourceType === "situational").map((option) => option.id));
    }
    this.rolling = true; await this.render(true);
    try {
      const calledShot = maneuvers.includes("calledShot") ? parseCalledShot(root.querySelector<HTMLSelectElement>('[name="calledShot"]')?.value ?? this.selectedCalledShotValue) : undefined;
      await this.onConfirm(context, { sourceRevision: this.preview.sourceRevision, selectedModifierIds: [...new Set(selected)], selectedManeuverIds: maneuvers, ...(calledShot ? { calledShot } : {}) });
      await this.close();
    } catch (error) {
      this.rolling = false; await this.render(true); ui.notifications.error(error instanceof Error ? error.message : String(error));
    }
  }
}

export function openCheckBuilder(context: CheckContext, label: string, maneuverIds: string | readonly string[] | undefined, onConfirm: Confirm): CheckBuilderDialog {
  const dialog = new CheckBuilderDialog(context, label, typeof maneuverIds === "string" ? [maneuverIds] : maneuverIds ?? [], onConfirm); void dialog.render(true); return dialog;
}
function api(): WitchIronSystemApi { const value = game.witchIron?.api; if (!value) throw new Error("Witch Iron API is not ready."); return value; }
function signed(value: number): string { return value >= 0 ? `+${value}` : String(value); }
function calledShotOptions(selected: string): { value: string; label: string; selected: boolean }[] { return canonicalCalledShotOptions().map((option) => ({ value: option.value, label: option.label, selected: selected === option.value })); }
function parseCalledShot(value: string): { generalLocation: HitLocation; specificLocationRoll: number } { const [location, roll] = value.split(":"); const numericRoll = Number(roll); if (!(HIT_LOCATIONS as readonly string[]).includes(location ?? "") || !Number.isInteger(numericRoll) || numericRoll < 1 || numericRoll > 10) throw new Error("Choose a valid Called Shot location."); return { generalLocation: location as HitLocation, specificLocationRoll: numericRoll }; }
