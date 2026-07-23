import type { CampaignPhase, SeasonId, WitchIronSystemApi } from "@witch-iron/contracts";
import { createCommandId } from "./ids.ts";

const Base = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
let clock: CampaignClock | undefined;
function api(): WitchIronSystemApi { if (!game.witchIron?.api) throw new Error("Witch Iron API is not ready."); return game.witchIron.api; }

async function configureClock(this: CampaignClock, event: PointerEvent): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only the active GM may configure Campaign time.");
  const state = api().campaign.getState();
  const recovering = state.needsConfiguration && state.legacyUnmapped !== undefined;
  const seasons = ["spring", "summer", "autumn", "winter"].map((value) => `<option value="${value}"${state.season === value ? " selected" : ""}>${value}</option>`).join("");
  const phases = ["activeAdventure", "betweenAdventures", "seasonTransitionPending"].map((value) => `<option value="${value}"${state.phase === value ? " selected" : ""}>${value}</option>`).join("");
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const result = await DialogV2.wait({
    window: { title: recovering ? "Recover Campaign Clock" : state.phase === "unconfigured" ? "Configure Campaign Clock" : "Correct Campaign Clock" },
    content: `<p>Expected Campaign revision: <strong>${state.revision}</strong></p><label>Year <input name="year" type="number" min="0" step="1" value="${state.year ?? 0}" required></label><label>Season <select name="season">${seasons}</select></label><label>Phase <select name="phase">${phases}</select></label><label>Display calendar label <input name="label" value="${state.calendarLabel ?? ""}"></label><label>${recovering ? "Recovery reason" : state.phase === "unconfigured" ? "Public note" : "Audit reason"} <textarea name="reason" required></textarea></label><p><strong>This changes campaign time only.</strong> It does not resolve Seasonal Actions, Events, aging, lifespan, or Elder death.</p>`,
    buttons: [
      { action: "confirm", label: "Apply Clock", default: true, callback: (_event: Event, button: HTMLButtonElement) => {
        const form = button.closest("form"); if (!form) return undefined;
        return Object.fromEntries(new FormData(form).entries());
      } },
      { action: "cancel", label: "Cancel", callback: () => undefined },
    ],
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
    window: { title: "Create Line" },
    content: `<label>Line name <input name="name" required></label><fieldset><legend>Owner users</legend>${ownerChoices}</fieldset><p>One or more owners are required. Multiple owners are supported.</p>`,
    buttons: [
      { action: "create", label: "Create Line", default: true, callback: (_event: Event, button: HTMLButtonElement) => {
        const form = button.closest("form"); if (!form) return undefined;
        const data = new FormData(form);
        return { name: String(data.get("name") ?? ""), ownerUserIds: data.getAll("owners").map(String) };
      } },
      { action: "cancel", label: "Cancel", callback: () => undefined },
    ],
  }) as { name: string; ownerUserIds: string[] } | undefined;
  if (!result) return;
  const commandResult = await api().commands.execute({
    type: "line.create", commandId: createCommandId(), name: result.name,
    ownerUserIds: result.ownerUserIds,
  });
  if (!commandResult.ok) ui.notifications.error(commandResult.error ?? "Line creation failed.");
  await this.render(true);
}

export class CampaignClock extends Base {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-campaign-clock", classes: ["witch-iron", "campaign-clock-panel"],
    position: { width: 310, height: "auto", top: 70, left: 90 }, window: { title: "Campaign Clock", minimizable: true, resizable: false },
    actions: { configureClock, createLine },
  };
  static PARTS = { clock: { template: "systems/witch-iron/templates/campaign/clock.hbs" } };
  async _prepareContext(): Promise<Record<string, unknown>> {
    const state = api().campaign.getState();
    const lastCorrection = state.events.at(-1);
    return {
      state, isGm: game.user.isGM, unconfigured: state.phase === "unconfigured",
      recovering: state.needsConfiguration && state.legacyUnmapped !== undefined,
      warning: state.needsConfiguration ? "Campaign time requires GM configuration." : "",
      lastCorrection: lastCorrection ? { type: lastCorrection.type, revision: lastCorrection.revisionAfter } : undefined,
    };
  }
}

export function registerCampaignClock(): void {
  Hooks.once("ready", () => {
    clock = new CampaignClock();
    void clock.render(true);
  });
  Hooks.on("witchIron.event", (event: { type?: string }) => { if (event?.type?.startsWith("campaign.")) void clock?.render(true); });
  Hooks.on("witchIron.campaignChanged", () => { void clock?.render(true); });
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
