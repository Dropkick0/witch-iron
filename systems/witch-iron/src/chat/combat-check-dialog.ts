import type { CombatParticipantRole, CombatWorkflowRecord, WitchIronSystemApi } from "@witch-iron/contracts";
import { resolveCheck } from "@witch-iron/rules";
import { createCommandId } from "../ids.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);

export class CombatCheckDialog extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-combat-check",
    classes: ["witch-iron", "witch-iron-check-dialog"],
    position: { width: 410, height: "auto" },
    window: { title: "Modify Combat Check", resizable: true },
    actions: {
      adjustLuck(this: CombatCheckDialog, _event: PointerEvent, target: HTMLElement) {
        this.readDraft();
        this.draft.luckModifier = clamp(this.draft.luckModifier + Number(target.dataset.delta ?? 0), -this.maximumLuck, this.maximumLuck);
        void this.render(true);
      },
      applyCheck(this: CombatCheckDialog) { void this.apply(false); },
      rerollCheck(this: CombatCheckDialog) { void this.apply(true); },
      resetCheck(this: CombatCheckDialog) { void this.reset(); },
      closeDialog(this: CombatCheckDialog) { void this.close(); },
    },
  };

  static PARTS = { main: { template: "systems/witch-iron/templates/dialogs/combat-check.hbs" } };

  readonly workflowMessageUuid: string;
  readonly record: CombatWorkflowRecord;
  readonly role: CombatParticipantRole;
  readonly draft: { roll: number; modifiedTarget: number; hitModifier: number; reverse: boolean; luckModifier: number };
  maximumLuck = 0;
  applying = false;

  constructor(workflowMessageUuid: string, record: CombatWorkflowRecord, role: CombatParticipantRole) {
    super({});
    this.workflowMessageUuid = workflowMessageUuid;
    this.record = structuredClone(record);
    this.role = role;
    const result = role === "initiator" ? record.initiatorCheck : record.oppositionCheck;
    if (!result) throw new Error("That combat Check has not been rolled yet.");
    const audit = record.checkEdits?.[role];
    const assembledHits = checkSetupHits(record, role);
    this.draft = {
      roll: result.originalRoll,
      modifiedTarget: result.modifiedTarget,
      hitModifier: audit?.hitModifier ?? (isSuccess(result.outcome) ? result.hits - result.naturalHits - assembledHits : 0),
      reverse: result.reversed,
      luckModifier: audit?.luckModifier ?? 0,
    };
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const participant = this.role === "initiator" ? this.record.initiator : this.record.opposition;
    const result = this.role === "initiator" ? this.record.initiatorCheck : this.record.oppositionCheck!;
    const actor = await fromUuid(participant.actorUuid);
    if (actor?.documentName !== "Actor") throw new Error("Combat Actor not found.");
    const priorSpend = this.record.checkEdits?.[this.role]?.luckSpent ?? 0;
    const availableLuck = Number(actor.system.luck?.value ?? 0);
    this.maximumLuck = availableLuck + priorSpend;
    this.draft.luckModifier = clamp(this.draft.luckModifier, -this.maximumLuck, this.maximumLuck);
    const preview = resolveCheck({
      target: result.target,
      roll: this.draft.roll,
      difficultyModifier: this.draft.modifiedTarget - result.target,
      hitModifier: checkSetupHits(this.record, this.role) + this.draft.hitModifier,
      reverse: this.draft.reverse,
      luckModifier: this.draft.luckModifier,
    });
    return {
      actorName: participant.actorName,
      roleLabel: this.role === "initiator" ? "Initiator Check" : "Opposition Check",
      roll: this.draft.roll,
      modifiedTarget: this.draft.modifiedTarget,
      hitModifier: this.draft.hitModifier,
      reverse: this.draft.reverse,
      luckModifier: this.draft.luckModifier,
      luckDirection: this.draft.luckModifier > 0 ? `+${this.draft.luckModifier}` : String(this.draft.luckModifier),
      luckSpent: Math.abs(this.draft.luckModifier),
      availableLuck,
      maximumLuck: this.maximumLuck,
      previewRoll: preview.roll,
      previewNaturalHits: signed(preview.naturalHits),
      previewTotalHits: signed(preview.hits),
      previewOutcome: label(preview.outcome),
      doublesSuppressed: this.draft.luckModifier !== 0,
      applying: this.applying,
      modified: Boolean(this.record.checkEdits?.[this.role]),
      resettable: Boolean(this.record.checkEdits?.[this.role]?.originalCheck),
    };
  }

  _onRender(): void {
    const root = (this as unknown as { element?: HTMLElement }).element;
    root?.querySelector<HTMLInputElement>('[name="luckModifier"]')?.addEventListener("change", () => {
      this.readDraft();
      void this.render(true);
    });
  }

  private readDraft(): void {
    const root = (this as unknown as { element?: HTMLElement }).element;
    if (!root) return;
    const number = (name: string, fallback: number) => {
      const value = Number(root.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value);
      return Number.isFinite(value) ? value : fallback;
    };
    this.draft.roll = number("roll", this.draft.roll);
    this.draft.modifiedTarget = number("modifiedTarget", this.draft.modifiedTarget);
    this.draft.hitModifier = number("hitModifier", this.draft.hitModifier);
    this.draft.luckModifier = clamp(number("luckModifier", this.draft.luckModifier), -this.maximumLuck, this.maximumLuck);
    this.draft.reverse = root.querySelector<HTMLInputElement>('[name="reverse"]')?.checked ?? false;
  }

  private async apply(reroll: boolean): Promise<void> {
    if (this.applying) return;
    this.readDraft();
    this.applying = true;
    await this.render(true);
    const result = await api().commands.execute({
      type: "combat.editCheck",
      commandId: createCommandId(),
      workflowMessageUuid: this.workflowMessageUuid,
      expectedRevision: this.record.revision,
      role: this.role,
      modifiedTarget: this.draft.modifiedTarget,
      hitModifier: this.draft.hitModifier,
      reverse: this.draft.reverse,
      luckModifier: this.draft.luckModifier,
      ...(reroll ? { reroll: true } : { roll: this.draft.roll }),
    });
    if (!result.ok) {
      this.applying = false;
      await this.render(true);
      return ui.notifications.error(result.error ?? "The Check could not be modified.");
    }
    await this.close();
  }

  private async reset(): Promise<void> {
    if (this.applying || !this.record.checkEdits?.[this.role]?.originalCheck) return;
    this.applying = true;
    await this.render(true);
    const result = await api().commands.execute({
      type: "combat.editCheck",
      commandId: createCommandId(),
      workflowMessageUuid: this.workflowMessageUuid,
      expectedRevision: this.record.revision,
      role: this.role,
      reset: true,
    });
    if (!result.ok) {
      this.applying = false;
      await this.render(true);
      return ui.notifications.error(result.error ?? "The Check could not be reset.");
    }
    await this.close();
  }
}

export function openCombatCheckDialog(workflowMessageUuid: string, record: CombatWorkflowRecord, role: CombatParticipantRole): CombatCheckDialog {
  const dialog = new CombatCheckDialog(workflowMessageUuid, record, role);
  void dialog.render(true);
  return dialog;
}

function api(): WitchIronSystemApi {
  const value = game.witchIron?.api;
  if (!value) throw new Error("Witch Iron API is not ready.");
  return value;
}
function clamp(value: number, minimum: number, maximum: number): number { return Math.min(maximum, Math.max(minimum, value)); }
function signed(value: number): string { return value >= 0 ? `+${value}` : String(value); }
function isSuccess(outcome: string): boolean { return outcome === "success" || outcome === "critical"; }
function label(value: string): string { return value.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function checkSetupHits(record: CombatWorkflowRecord, role: CombatParticipantRole): number {
  const setup = record.checkSetups?.[role] ?? (role === "initiator" ? record.initiatorCheck.setup : record.oppositionCheck?.setup);
  if (setup) return setup.hitsDelta;
  return role === "initiator" ? (record.attack?.hitModifier ?? 0) : (record.response?.hitModifier ?? 0);
}
