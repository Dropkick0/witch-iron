import type { CampaignStateV1, WitchIronEvent } from "@witch-iron/contracts";
import { STORM_REGISTRY, TERRAIN_REGISTRY, TRAVEL_MODE_REGISTRY } from "@witch-iron/rules";
import { CAMPAIGN_SETTING, normalizeCampaignState } from "./campaign-state.ts";
import { openWorldSurface, type WorldSurfaceMode } from "./world-ui.ts";

const WORLD_EVENT_PREFIX = /^(travel\.|terrain\.|storm\.|season\.)/;

function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}
function label(value: string): string { return value.replace(/[.-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function campaign(): CampaignStateV1 { return normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)); }
const travelState: Record<string, readonly [string, string]> = {
  draft: ["Rations not reserved", "Reserve supplies for the travelers."], awaitingCommitments: ["Ready to depart", "Depart when the group is ready."], awaitingNavigation: ["Navigation checks required", "Complete the listed Navigation checks."], awaitingCompromise: ["Compromise required", "Choose the cost of each failed Navigation check."], awaitingShortageChecks: ["Shortage checks required", "Resolve each traveler’s Hardship check."], awaitingEncounterChecks: ["Encounter checks required", "Roll each remaining Encounter check."], awaitingEncounterResolution: ["Encounter result required", "Link a validated result for each failed Encounter."], awaitingArrival: ["Ready to arrive", "Arrive to advance World Time."], completed: ["Journey completed", "The group has reached its destination."], needsRecovery: ["GM recovery required", "Resolve the recovery record before continuing."],
};
const terrainState: Record<string, readonly [string, string]> = { prepared: ["Challenge prepared", "Confirm its method and begin the Checks."], awaitingMethods: ["Method required", "Record the exact printed method or target."], awaitingCheck: ["Checks required", "Resolve the listed traveler Checks."], awaitingOutcome: ["Outcome choice required", "Choose the printed consequence."], completed: ["Challenge resolved", "Continue play or roll a Terrain Encounter."], needsRecovery: ["GM recovery required", "Resolve the recovery record before continuing."] };
const stormState: Record<string, readonly [string, string]> = { active: ["Storm active", "Choose how the affected Tokens respond."], expired: ["Storm ended", "No further Storm action is required."], needsRecovery: ["GM recovery required", "Resolve the recovery record before continuing."] };

export function renderWorldEventCard(event: WitchIronEvent, state = campaign()): string | undefined {
  const type = event.type;
  if (!WORLD_EVENT_PREFIX.test(type)) return undefined;
  const payload = event.payload as Record<string, unknown>;
  let mode: WorldSurfaceMode;
  let eyebrow: string;
  let title: string;
  let summary: string;
  let stateLabel: string;
  let nextStep: string;
  let surface: string;
  if (type.startsWith("travel.")) {
    mode = "travel"; eyebrow = "Journey"; surface = "travel-encounter-card";
    const workflow = state.travelWorkflows?.find((entry) => entry.workflowId === payload.workflowId);
    title = workflow?.destination ?? "Travel update";
    const presentation = workflow ? travelState[workflow.status] : undefined; stateLabel = presentation?.[0] ?? "Journey updated"; nextStep = presentation?.[1] ?? "Open Travel to review the next action.";
    const modeLabel = TRAVEL_MODE_REGISTRY.find((entry) => entry.id === workflow?.modeId)?.label ?? "Travel";
    summary = workflow ? `${modeLabel} · ${workflow.participants.length} traveler${workflow.participants.length === 1 ? "" : "s"} · ${workflow.encounterCount} Encounter Check${workflow.encounterCount === 1 ? "" : "s"}` : "The journey record changed.";
  } else if (type.startsWith("terrain.")) {
    mode = "terrain"; eyebrow = "Hostile Terrain"; surface = "terrain-challenge-card";
    const workflow = state.terrainWorkflows?.find((entry) => entry.workflowId === payload.workflowId);
    const definition = TERRAIN_REGISTRY.find((entry) => entry.id === workflow?.terrainId); const challenge = definition?.challenges.find((entry) => entry.id === workflow?.challengeId); const presentation = workflow ? terrainState[workflow.status] : undefined;
    title = definition?.label ?? "Terrain challenge"; stateLabel = presentation?.[0] ?? "Terrain updated"; nextStep = presentation?.[1] ?? "Open Terrain to review the next action.";
    summary = challenge ? `${label(challenge.scale)} · ${challenge.oppositionHits} Hits · ${challenge.trigger}` : "The Terrain challenge changed.";
  } else if (type.startsWith("storm.")) {
    mode = "storm"; eyebrow = "Advanced Storm"; surface = "storm-card";
    const storm = state.activeStorms?.find((entry) => entry.stormId === payload.stormId);
    const definition = STORM_REGISTRY.find((entry) => entry.id === storm?.canonicalId);
    title = definition?.label ?? "Storm update";
    const presentation = storm ? stormState[storm.status] : undefined; stateLabel = presentation?.[0] ?? "Storm updated"; nextStep = presentation?.[1] ?? "Open Storms to review the next action.";
    const latestClaim = storm?.claims.at(-1); summary = latestClaim && latestClaim.rollReceiptId !== "pending" ? `${latestClaim.gem} gathered · worth ${latestClaim.valueSilver} silver · added to the claimant’s inventory` : storm ? `${storm.status === "active" ? "Active until the GM ends it" : "Inactive"} · ${storm.actionEntries.length} action${storm.actionEntries.length === 1 ? "" : "s"}` : "The Storm record changed.";
  } else {
    mode = "season"; eyebrow = "Season"; surface = "seasonal-event-card";
    const ledger = state.seasonLedger;
    title = ledger?.activeEvent?.label ?? `${label(ledger?.season ?? state.season ?? "season")} · Year ${ledger?.year ?? state.year ?? 0}`;
    stateLabel = ledger?.status === "transitionPending" ? "Season transition prepared" : ledger?.activeEvent ? "Seasonal Event active" : "Season updated";
    nextStep = ledger?.status === "transitionPending" ? "Continue the transition when the campaign is ready." : "Open Season to review actions and transition availability.";
    summary = ledger?.activeEvent?.description ?? "The campaign’s seasonal record changed.";
  }
  return `<article class="witch-iron wi-world-chat-card" data-wi-surface="${surface}" data-world-event-id="${esc(event.id)}">
    <header><span class="wi-eyebrow">${esc(eyebrow)}</span><h3>${esc(title)}</h3></header>
    <p>${esc(summary)}</p><p class="wi-world-card-state"><strong>${esc(stateLabel)}</strong><span>${esc(nextStep)}</span></p>
    <footer><button type="button" data-wi-open-world="${mode}">Open ${esc(label(mode))}</button></footer>
  </article>`;
}

async function postWorldEventCard(event: WitchIronEvent): Promise<void> {
  if (!game.user.isGM || !WORLD_EVENT_PREFIX.test(event.type) || event.type === "season.batch.advance.completed") return;
  const duplicate = [...(game.messages ?? [])].some((message: any) => message.flags?.["witch-iron"]?.worldEventId === event.id || message.flags?.witchIron?.worldEventId === event.id);
  if (duplicate) return;
  const content = renderWorldEventCard(event);
  if (!content) return;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker(), content, flags: { "witch-iron": { type: "world", worldEventId: event.id } } });
}

export function registerWorldChat(): void {
  Hooks.on("witchIron.event", (event: WitchIronEvent) => { void postWorldEventCard(event); });
  Hooks.on("renderChatMessage", (_message: FoundryChatMessageDocument, html: unknown) => {
    const root = html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
    root?.querySelectorAll<HTMLElement>("[data-wi-open-world]").forEach((button) => {
      if (button.dataset.wiWorldBound === "true") return;
      button.dataset.wiWorldBound = "true";
      button.addEventListener("click", () => openWorldSurface(button.dataset.wiOpenWorld as WorldSurfaceMode));
    });
  });
}
