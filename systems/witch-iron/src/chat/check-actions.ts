import type { ResolutionRecordV1, WitchIronCommand, WitchIronSystemApi } from "@witch-iron/contracts";
import { createCommandId } from "../ids.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);

export function registerCheckCardActions(): void {
  Hooks.on("renderChatMessageHTML", (message: FoundryChatMessageDocument, html: HTMLElement) => {
    const record = (message as any).flags?.["witch-iron"]?.resolution as ResolutionRecordV1 | undefined
      ?? (message as any).flags?.witchIron?.resolution as ResolutionRecordV1 | undefined;
    const card = html.querySelector<HTMLElement>(".resolution-card[data-resolution-id]");
    if (!record || record.domain !== "check" || !card) return;
    card.title = "Right-click to modify this Check";
    card.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void openCheckCorrectionDialog(record);
    });
  });
}

class CheckCorrectionDialog extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-check-correction",
    classes: ["witch-iron", "witch-iron-check-dialog"],
    position: { width: 430, height: "auto" },
    window: { title: "Modify Check", resizable: true },
    actions: {
      applyManualRoll(this: CheckCorrectionDialog) { void this.correct("roll"); },
      applyReverse(this: CheckCorrectionDialog) { void this.correct("reverse"); },
      applyLuck(this: CheckCorrectionDialog) { void this.correct("luck"); },
      rerollCheck(this: CheckCorrectionDialog) { void this.correct("reroll"); },
      resetOriginal(this: CheckCorrectionDialog) { void this.reset(); },
      closeDialog(this: CheckCorrectionDialog) { void this.close(); },
    },
  };

  static PARTS = { main: { template: "systems/witch-iron/templates/dialogs/check-correction.hbs" } };

  readonly record: ResolutionRecordV1;
  originalResolutionId: string;
  availableLuck = 0;
  busy = false;

  constructor(record: ResolutionRecordV1, originalResolutionId: string) {
    super({});
    this.record = structuredClone(record);
    this.originalResolutionId = originalResolutionId;
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const output = this.record.outputSnapshot?.kind === "check" ? this.record.outputSnapshot : undefined;
    const input = this.record.inputSnapshot.kind === "check" ? this.record.inputSnapshot : undefined;
    const actor = this.record.actorUuids[0] ? await fromUuid(this.record.actorUuids[0]) : undefined;
    this.availableLuck = actor?.documentName === "Actor" ? Number(actor.system.luck?.value ?? 0) : 0;
    return {
      actorName: actor?.documentName === "Actor" ? actor.name : "Check",
      roll: output?.originalRoll ?? 1,
      reverse: input?.reverse ?? false,
      luckModifier: input?.luckModifier ?? 0,
      availableLuck: this.availableLuck,
      canSetRoll: game.user.isGM,
      resettable: this.originalResolutionId !== this.record.resolutionId,
      busy: this.busy,
    };
  }

  private values(): Record<string, string> {
    const root = (this as unknown as { element?: HTMLElement }).element;
    const form = root?.querySelector<HTMLFormElement>("form");
    return form ? Object.fromEntries(new FormData(form).entries()) as Record<string, string> : {};
  }

  private async correct(kind: "roll" | "reverse" | "luck" | "reroll"): Promise<void> {
    if (this.busy) return;
    const values = this.values();
    const correction = kind === "roll"
      ? { kind, roll: Number(values.roll) } as const
      : kind === "reverse"
        ? { kind, enabled: values.reverse === "on" } as const
        : kind === "luck"
          ? { kind, amount: Number(values.luckModifier ?? 0) } as const
          : { kind } as const;
    const reasonCode = kind === "roll" ? "manualRollCorrection" : kind === "reverse" ? "reverseApplied" : kind === "luck" ? "luckApplied" : "rerollAuthorized";
    await this.execute({
      type: "check.correct", commandId: createCommandId(), originalResolutionId: this.record.resolutionId,
      expectedResolutionRevision: this.record.revision, correction, reasonCode,
    });
  }

  private async reset(): Promise<void> {
    if (this.busy || this.originalResolutionId === this.record.resolutionId) return;
    await this.execute({
      type: "check.resetOriginal", commandId: createCommandId(), currentResolutionId: this.record.resolutionId,
      originalResolutionId: this.originalResolutionId, expectedResolutionRevision: this.record.revision,
      reasonCode: "resetOriginal",
    });
  }

  private async execute(command: WitchIronCommand): Promise<void> {
    this.busy = true;
    await this.render(true);
    const result = await api().commands.execute(command);
    if (!result.ok) {
      this.busy = false;
      await this.render(true);
      return ui.notifications.error(result.error ?? "The Check could not be modified.");
    }
    await this.close();
  }
}

async function openCheckCorrectionDialog(record: ResolutionRecordV1): Promise<void> {
  const originalResolutionId = await findOriginalResolutionId(record);
  const dialog = new CheckCorrectionDialog(record, originalResolutionId);
  await dialog.render(true);
}

async function findOriginalResolutionId(record: ResolutionRecordV1): Promise<string> {
  let current = record;
  const visited = new Set<string>();
  while (!visited.has(current.resolutionId)) {
    visited.add(current.resolutionId);
    const priorId = current.links.find((link) => link.relation === "corrected" || link.relation === "amended")?.resolutionId;
    if (!priorId) return current.resolutionId;
    const prior = await api().resolutions.get(priorId);
    if (!prior || prior.domain !== "check") return priorId;
    current = prior as ResolutionRecordV1;
  }
  return current.resolutionId;
}

function api(): WitchIronSystemApi {
  const value = game.witchIron?.api;
  if (!value) throw new Error("Witch Iron API is not ready.");
  return value;
}
