import type { CampaignPhase, SeasonId, WitchIronSystemApi } from "@witch-iron/contracts";
import { createCommandId } from "./ids.ts";
import { openWorldSurface } from "./world-ui.ts";

const Base = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
let clock: CampaignClock | undefined;
function api(): WitchIronSystemApi { if (!game.witchIron?.api) throw new Error("Witch Iron API is not ready."); return game.witchIron.api; }

function bindDialogValidation(
  dialog: { element: HTMLElement },
  action: string,
  validate: (form: HTMLFormElement) => string | undefined,
): void {
  const form = dialog.element.querySelector<HTMLFormElement>("form");
  const button = dialog.element.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`);
  const guidance = dialog.element.querySelector<HTMLElement>("[data-wi-validation-guidance]");
  if (!form || !button || !guidance) return;
  const refresh = () => {
    const message = validate(form);
    button.disabled = Boolean(message);
    button.setAttribute("aria-disabled", String(Boolean(message)));
    guidance.textContent = message ?? "";
    guidance.hidden = !message;
  };
  if (form.dataset.wiValidationBound !== action) {
    form.dataset.wiValidationBound = action;
    form.addEventListener("input", refresh);
    form.addEventListener("change", refresh);
  }
  refresh();
}

async function configureClock(this: CampaignClock, event: PointerEvent): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only the active GM may configure Campaign time.");
  const state = api().campaign.getState();
  const recovering = state.needsConfiguration && state.legacyUnmapped !== undefined;
  const seasons = ["spring", "summer", "autumn", "winter"].map((value) => `<option value="${value}"${state.season === value ? " selected" : ""}>${value}</option>`).join("");
  const phases = ["activeAdventure", "betweenAdventures", "seasonTransitionPending"].map((value) => `<option value="${value}"${state.phase === value ? " selected" : ""}>${value}</option>`).join("");
  const requiresReason = recovering || state.phase !== "unconfigured";
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const result = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: 600, height: "auto" },
    window: { title: recovering ? "Recover Campaign Clock" : state.phase === "unconfigured" ? "Configure Campaign Clock" : "Correct Campaign Clock", resizable: true },
    content: `<section class="wi-administrative-dialog wi-app-body" data-wi-surface="workflow-campaign-clock-correction"><header><p class="wi-eyebrow">Campaign administration</p><h2>${recovering ? "Recover Campaign Clock" : "Correct Campaign Clock"}</h2><span>Revision ${state.revision}</span></header><div class="wi-form-grid"><label>Year <input name="year" type="number" min="0" step="1" value="${state.year ?? 0}" required></label><label>Season <select name="season">${seasons}</select></label><label>Phase <select name="phase">${phases}</select></label><label>Display calendar label <input name="label" value="${state.calendarLabel ?? ""}"></label><label class="wide">${recovering ? "Recovery reason" : state.phase === "unconfigured" ? "Public note" : "Audit reason"} <textarea name="reason"${requiresReason ? " required" : ""}></textarea></label></div><p class="wi-validation-guidance" data-wi-validation-guidance role="status"></p><aside class="wi-warning-panel"><strong>Time only</strong><span>Seasonal Actions, Events, aging, lifespan, and Elder death are not resolved here.</span></aside></section>`,
    buttons: [
      { action: "confirm", label: "Apply Clock", default: true, disabled: true, callback: (_event: Event, button: HTMLButtonElement) => {
        const form = button.closest("form"); if (!form) return undefined;
        return Object.fromEntries(new FormData(form).entries());
      } },
      { action: "cancel", label: "Cancel", callback: () => undefined },
    ],
    render: (_event: Event, dialog: { element: HTMLElement }) => bindDialogValidation(dialog, "confirm", (form) => {
      const year = Number(new FormData(form).get("year"));
      if (!Number.isInteger(year) || year < 0) return "Enter a valid campaign year to continue.";
      if (requiresReason && !String(new FormData(form).get("reason") ?? "").trim()) return "Enter the required reason to continue.";
      return undefined;
    }),
  }) as Record<string, FormDataEntryValue> | undefined;
  if (!result) return;
  const common = { commandId: createCommandId(), expectedRevision: state.revision, year: Number(result.year), season: String(result.season) as SeasonId, phase: String(result.phase) as Exclude<CampaignPhase, "unconfigured">, calendarLabel: String(result.label ?? "") };
  const command = recovering
    ? { type: "campaign.recover" as const, ...common, reason: String(result.reason ?? "") }
    : state.phase === "unconfigured"
    ? { type: "campaign.configure" as const, ...common, note: String(result.reason ?? "") }
    : { type: "campaign.correctClock" as const, ...common, reason: String(result.reason ?? "") };
  const commandResult = await api().commands.execute(command);
  if (!commandResult.ok) ui.notifications.error(commandResult.error ?? "Campaign clock update failed.");
  await this.render(true);
}

async function createLine(this: CampaignClock, event: PointerEvent): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only the active GM may create a Line.");
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const availableOwners = [...game.users];
  const defaults = availableOwners.some((user) => !user.isGM) ? availableOwners.filter((user) => !user.isGM) : availableOwners;
  const ownerChoices = availableOwners.map((user) => `<label><input name="owners" type="checkbox" value="${escapeHtml(user.id)}"${defaults.includes(user) ? " checked" : ""}> ${escapeHtml(user.name)}</label>`).join("");
  const result = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: 520, height: "auto" },
    window: { title: "Create Line", resizable: true },
    content: `<section class="wi-administrative-dialog wi-app-body" data-wi-surface="workflow-line-create"><header><p class="wi-eyebrow">Campaign foundation</p><h2>Create a Line</h2></header><label>Line name <input name="name" required></label><fieldset><legend>Owner users</legend>${ownerChoices}</fieldset><p class="wi-validation-guidance" data-wi-validation-guidance role="status">Enter a Line name to continue.</p><aside class="wi-permission-state"><i class="fa-solid fa-users" aria-hidden="true"></i><span>Select at least one owner. Multiple owners are supported.</span></aside></section>`,
    buttons: [
      { action: "create", label: "Create Line", default: true, disabled: true, callback: (_event: Event, button: HTMLButtonElement) => {
        const form = button.closest("form"); if (!form) return undefined;
        const data = new FormData(form);
        return { name: String(data.get("name") ?? ""), ownerUserIds: data.getAll("owners").map(String) };
      } },
      { action: "cancel", label: "Cancel", callback: () => undefined },
    ],
    render: (_event: Event, dialog: { element: HTMLElement }) => bindDialogValidation(dialog, "create", (form) => {
      const data = new FormData(form);
      if (!String(data.get("name") ?? "").trim()) return "Enter a Line name to continue.";
      if (!data.getAll("owners").length) return "Select at least one owner to continue.";
      return undefined;
    }),
  }) as { name: string; ownerUserIds: string[] } | undefined;
  if (!result) return;
  const commandResult = await api().commands.execute({
    type: "line.create", commandId: createCommandId(), name: result.name,
    ownerUserIds: result.ownerUserIds,
  });
  if (!commandResult.ok) ui.notifications.error(commandResult.error ?? "Line creation failed.");
  await this.render(true);
}
function advanceTime(this: CampaignClock, event: PointerEvent): void { event.preventDefault(); openWorldSurface("time"); }
function openNeeds(this: CampaignClock, event: PointerEvent): void { event.preventDefault(); openWorldSurface("needs"); }
function openSeason(this: CampaignClock, event: PointerEvent): void { event.preventDefault(); openWorldSurface("season"); }
function openLine(this: CampaignClock, event: PointerEvent, target: HTMLElement): void { event.preventDefault(); const actor = game.actors?.get(String(target.dataset.actorId ?? "")); actor?.sheet?.render(true); }

export class CampaignClock extends Base {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-campaign-clock", classes: ["witch-iron", "campaign-clock-panel"],
    position: { width: 360, height: "auto", top: 70, left: 90 }, window: { title: "Campaign Clock", minimizable: true, resizable: true },
    actions: { configureClock, createLine, advanceTime, openNeeds, openSeason, openLine },
  };
  static PARTS = { clock: { template: "systems/witch-iron/templates/campaign/clock.hbs" } };
  async _prepareContext(): Promise<Record<string, unknown>> {
    const state = api().campaign.getState();
    const lastCorrection = state.events.at(-1);
    const worldTime = api().worldTime.getState();
    const ledger = api().seasons.getLedger();
    const phaseLabel = state.phase === "activeAdventure" ? "Active Adventure"
      : state.phase === "betweenAdventures" ? "Between Adventures"
        : state.phase === "seasonTransitionPending" ? "Season Transition Pending"
          : "Unconfigured";
    const seasonLabel = state.season ? state.season.replace(/^\w/, (letter) => letter.toUpperCase()) : "";
    const lines = [...(game.actors ?? [])].filter((actor) => actor.type === "line").map((actor: any) => { const members = Array.isArray(actor.system.state?.members) ? actor.system.state.members : []; return { id: actor.id, name: actor.name, activeCount: members.filter((entry: any) => entry.lifecycle === "active").length, pastCount: members.filter((entry: any) => !["active", "candidate"].includes(entry.lifecycle)).length }; });
    return {
      state, isGm: game.user.isGM, unconfigured: state.phase === "unconfigured",
      primaryClock: state.phase === "unconfigured" ? "Campaign unconfigured" : `${seasonLabel} · Year ${state.year}`,
      phaseLabel,
      recovering: state.needsConfiguration && state.legacyUnmapped !== undefined,
      warning: state.needsConfiguration ? "Campaign time requires GM configuration." : "",
      lastCorrection: lastCorrection ? { type: lastCorrection.type, revision: lastCorrection.revisionAfter } : undefined,
      worldTime, activeEvent: ledger?.activeEvent,
      preciseTime: undefined,
      lines,
    };
  }
}

export function registerCampaignClock(): void {
  Hooks.once("ready", () => {
    openCampaignClock();
  });
  Hooks.on("witchIron.openCampaignClock", openCampaignClock);
  Hooks.on("witchIron.event", (event: { type?: string }) => { if (/^(campaign|worldTime|season)\./.test(event?.type ?? "")) void clock?.render(true); });
  Hooks.on("witchIron.campaignChanged", () => { void clock?.render(true); });
}

export function openCampaignClock(): void {
  clock ??= new CampaignClock();
  void clock.render(true);
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
