import type { CheckContext, CheckPreview, CheckSetupSelection, WitchIronSystemApi } from "@witch-iron/contracts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
type Confirm = (context: CheckContext, selection: CheckSetupSelection) => Promise<void> | void;

export class CheckBuilderDialog extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-check-builder", classes: ["witch-iron", "witch-iron-check-builder"],
    position: { width: 470, height: "auto" }, window: { title: "Build Check", resizable: true },
    actions: {
      rollCheck(this: CheckBuilderDialog) { void this.confirm(); },
      closeDialog(this: CheckBuilderDialog) { void this.close(); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/dialogs/check-builder.hbs" } };
  preview?: CheckPreview;
  rolling = false;
  selectedManeuverId: string | undefined;

  constructor(readonly checkContext: CheckContext, readonly checkLabel: string, initialManeuverId: string | undefined, readonly onConfirm: Confirm) { super({}); this.selectedManeuverId = initialManeuverId; }

  async _prepareContext(): Promise<Record<string, unknown>> {
    this.preview = await api().checks.preview(this.checkContext);
    const defaults = new Set(this.preview.defaultModifierIds);
    return {
      checkLabel: this.checkLabel, baseTarget: this.preview.baseTarget, finalTarget: this.preview.finalTarget,
      hitsDelta: signed(this.preview.hitsDelta + (this.preview.legalManeuvers.find((option) => option.id === this.selectedManeuverId)?.hitsDelta ?? 0)), options: this.preview.options.map((option) => ({ ...option,
        checked: defaults.has(option.id), locked: option.selection === "required", targetLabel: signed(option.targetDelta), hitsLabel: signed(option.hitsDelta) })),
      maneuvers: this.preview.legalManeuvers.map((option) => ({ ...option, selected: option.id === this.selectedManeuverId })),
      hasManeuvers: this.preview.legalManeuvers.length > 0, isGM: game.user.isGM, rolling: this.rolling,
    };
  }

  _onRender(): void {
    const root = (this as unknown as { element?: HTMLElement }).element;
    root?.querySelector<HTMLSelectElement>('[name="maneuver"]')?.addEventListener("change", (event) => {
      this.selectedManeuverId = (event.currentTarget as HTMLSelectElement).value; void this.render(true);
    });
  }

  private async confirm(): Promise<void> {
    if (this.rolling || !this.preview) return;
    const root = (this as unknown as { element?: HTMLElement }).element;
    if (!root) return;
    const selected = [...root.querySelectorAll<HTMLInputElement>('[name="modifier"]:checked')].map((input) => input.value);
    const maneuver = root.querySelector<HTMLSelectElement>('[name="maneuver"]')?.value || this.selectedManeuverId;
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
      await this.onConfirm(context, { sourceRevision: this.preview.sourceRevision, selectedModifierIds: [...new Set(selected)], ...(maneuver ? { selectedManeuverId: maneuver } : {}) });
      await this.close();
    } catch (error) {
      this.rolling = false; await this.render(true); ui.notifications.error(error instanceof Error ? error.message : String(error));
    }
  }
}

export function openCheckBuilder(context: CheckContext, label: string, maneuverId: string | undefined, onConfirm: Confirm): CheckBuilderDialog {
  const dialog = new CheckBuilderDialog(context, label, maneuverId, onConfirm); void dialog.render(true); return dialog;
}
function api(): WitchIronSystemApi { const value = game.witchIron?.api; if (!value) throw new Error("Witch Iron API is not ready."); return value; }
function signed(value: number): string { return value >= 0 ? `+${value}` : String(value); }
