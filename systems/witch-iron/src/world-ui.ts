import type { ActorCheckStatId, ActorSurvivalStateV1, CheckSkillContextId, TerrainId, TravelBandId, TravelModeId, WitchIronSystemApi, WorldTimeUnit } from "@witch-iron/contracts";
import { NEED_STAGE_REGISTRY, navigationOpposition, rationRequirement, RATION_REQUIREMENT_REGISTRY, SEASONAL_ACTION_REGISTRY, STORM_REGISTRY, TERRAIN_REGISTRY, travelEncounterCount, travelDurationWithinPrintedRange, TRAVEL_BAND_REGISTRY, TRAVEL_MODE_REGISTRY } from "@witch-iron/rules";
import { createCommandId } from "./ids.ts";
import { buildActorInventoryProjection } from "./inventory-state.ts";
import { openTrappingsShop } from "./commerce-app.ts";

const Base = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
export type WorldSurfaceMode = "time" | "needs" | "travel" | "terrain" | "storm" | "season";
const instances = new Map<WorldSurfaceMode, WorldWorkspace>();
let lastPresentedSeasonTurnKey = "";
function api(): WitchIronSystemApi { if (!game.witchIron?.api) throw new Error("Witch Iron API is not ready."); return game.witchIron.api; }

async function report(result: Awaited<ReturnType<WitchIronSystemApi["commands"]["execute"]>>, app: WorldWorkspace): Promise<void> {
  if (!result.ok) return ui.notifications.error(result.error ?? "The World operation failed.");
  ui.notifications.info("World state updated."); await app.render(true);
}
function formData(app: WorldWorkspace): FormData {
  const form = app.element.querySelector<HTMLFormElement>("form");
  if (!form) throw new Error("WORLD_FORM_NOT_FOUND");
  return new FormData(form);
}
function localFormData(target: HTMLElement): FormData {
  const scope = target.closest<HTMLElement>("[data-world-command-scope]");
  if (!scope) throw new Error("WORLD_COMMAND_SCOPE_NOT_FOUND");
  const data = new FormData();
  for (const field of scope.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input[name], select[name], textarea[name]")) {
    if ((field instanceof HTMLInputElement) && (field.type === "checkbox" || field.type === "radio") && !field.checked) continue;
    data.append(field.name, field.value);
  }
  return data;
}
function controlledTokens(): any[] { return [...(canvas?.tokens?.controlled ?? [])]; }
type NeedTargetMode = "selectedTokens" | "chosenActor" | "allActivePcs" | "sceneActors";
function activeDescendantActors(): any[] {
  const active = new Set<string>();
  for (const line of [...(game.actors ?? [])].filter((actor) => actor.type === "line")) {
    const members = Array.isArray((line as any).system?.state?.members) ? (line as any).system.state.members : [];
    for (const member of members) if (member.lifecycle === "active" && member.actorUuid) active.add(String(member.actorUuid));
  }
  return [...(game.actors ?? [])].filter((actor: any) => active.has(actor.uuid));
}
function activeNeedActors(mode: NeedTargetMode = "selectedTokens", chosenActorUuid = ""): any[] {
  if (!game.user.isGM) { const actor = activeActor(); return actor ? [actor] : []; }
  const actors = mode === "chosenActor"
    ? [...(game.actors ?? [])].filter((actor: any) => actor.uuid === chosenActorUuid)
    : mode === "allActivePcs"
      ? activeDescendantActors()
      : mode === "sceneActors"
        ? [...(canvas?.tokens?.placeables ?? [])].map((token: any) => token.actor).filter(Boolean)
        : controlledTokens().map((token) => token.actor).filter(Boolean);
  return [...new Map(actors.map((actor: any) => [actor.uuid, actor])).values()];
}
function activeActor(): any | undefined {
  const controlled = controlledTokens().find((token) => game.user.isGM || token.actor?.testUserPermission?.(game.user, "OWNER") === true);
  if (controlled?.actor) return controlled.actor;
  return game.user.character;
}
function pendingOwnedSeasonTurnKey(): string {
  if (game.user.isGM) return "";
  const actor = activeActor();
  const ledger = api().seasons.getLedger();
  if (!actor || !ledger) return "";
  const budget = ledger.actorBudgets.find((entry) => entry.actorUuid === actor.uuid && entry.representedOwnerUserId === game.user.id);
  const turn = budget?.turns?.find((entry) => entry.status === "open");
  return turn ? `${ledger.ledgerId}:${actor.uuid}:${turn.turnId}:${turn.sequence}` : "";
}
function presentPendingOwnedSeasonTurn(): void {
  const key = pendingOwnedSeasonTurnKey();
  if (!key || key === lastPresentedSeasonTurnKey) return;
  lastPresentedSeasonTurnKey = key;
  openWorldSurface("season");
}
function ownerForActor(actor: any): string {
  const owners = [...game.users].filter((user) => !user.isGM && actor?.testUserPermission?.(user, "OWNER") === true);
  return owners[0]?.id ?? game.user.id;
}
function words(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[._-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function actorSize(actor: any): "tiny" | "small" | "medium" | "large" | "huge" | "gigantic" {
  const value = String(actor?.system?.stats?.size ?? actor?.system?.size ?? "medium").toLowerCase();
  return (["tiny", "small", "medium", "large", "huge", "gigantic"] as const).includes(value as any) ? value as ReturnType<typeof actorSize> : "medium";
}
function targetChip(token: any): { tokenUuid: string; tokenName: string; actorName?: string } {
  const tokenName = String(token?.name ?? token?.document?.name ?? "Unnamed Token");
  const actorName = String(token?.actor?.name ?? "");
  return { tokenUuid: String(token?.document?.uuid ?? ""), tokenName, ...(actorName && actorName !== tokenName ? { actorName } : {}) };
}
function needConsequence(stage: (typeof NEED_STAGE_REGISTRY)[number] | undefined): string {
  if (!stage) return "No further consequence is currently due.";
  if (stage.consequence.kind === "death") return `${stage.label}: death if this deprivation reaches its next threshold.`;
  if (stage.consequence.kind === "choice") return `${stage.label}: choose ${stage.consequence.choices?.join(" or ") ?? "a consequence"}.`;
  return `${stage.label}: ${stage.consequence.conditions?.map((entry) => `${words(entry.conditionId)} ${entry.rating}`).join(" and ") ?? "a Condition"}.`;
}
const travelStatus: Record<string, readonly [string, string]> = {
  draft: ["Rations not reserved", "Reserve supplies for every traveler."], awaitingCommitments: ["Ready to depart", "Depart when the group is ready."], awaitingNavigation: ["Navigation checks required", "Complete each listed Navigation check."], awaitingCompromise: ["Compromise required", "Choose the printed cost for each failed Navigation check."], awaitingShortageChecks: ["Ration shortage checks required", "Resolve each traveler’s Hardship check."], awaitingEncounterChecks: ["Encounter checks required", "Roll each remaining Encounter check."], awaitingEncounterResolution: ["Encounter result required", "Link the validated result for each failed Encounter."], awaitingArrival: ["Journey complete", "Arrive to advance World Time."], needsRecovery: ["GM recovery required", "Open Advanced recovery tools before continuing."],
};
const travelProgress = ["draft", "awaitingCommitments", "awaitingNavigation", "awaitingCompromise", "awaitingShortageChecks", "awaitingEncounterChecks", "awaitingEncounterResolution", "awaitingArrival", "completed"] as const;
const terrainStatus: Record<string, readonly [string, string]> = {
  prepared: ["Challenge prepared", "Confirm any required method, then begin checks."], awaitingMethods: ["Method required", "Record the exact method or exposed target named by the printed consequence."], awaitingCheck: ["Checks required", "Each listed traveler completes the selected Ability check."], awaitingOutcome: ["Outcome choice required", "Choose the printed consequence for every non-victory result."], completed: ["Challenge resolved", "You may now roll a Terrain Encounter if play calls for one."], needsRecovery: ["GM recovery required", "Resolve the recorded recovery reason before continuing."],
};
const timeStatus: Record<string, readonly [string, string]> = {
  prepared: ["Advance prepared", "Review the checkpoints, then continue."], awaitingInput: ["Decision required", "Complete the listed checkpoint decision before World Time can advance."], committing: ["Applying time advance", "The campaign clock is being updated."], needsRecovery: ["GM recovery required", "Resolve the failed checkpoint before continuing."],
};
const eventEffectLabels: Record<string, string> = {
  roadTravelLengthSteps: "Road travel length", riverEncounterChecks: "River Encounter checks", seaRiverEncounterChecks: "Sea and river Encounter checks", encounterChecks: "Encounter checks", militiaContactHits: "Militia Contact difficulty", churchLegalContactHits: "Church and legal Contact difficulty", rareMundaneShopHits: "Rare mundane shopping difficulty", violentContactHits: "Violent Contact difficulty", ruralContactHits: "Rural Contact difficulty", diseaseTreatmentHits: "Disease Treatment difficulty", diseaseTreatmentPriceMultiplier: "Disease Treatment price", rationPriceMultiplier: "Ration price", cheapDrinkPriceMultiplier: "Cheap drink price",
};
function signed(value: number): string { return value > 0 ? `+${value}` : String(value); }
async function tokenActor(tokenUuid: string): Promise<any | undefined> {
  const token = await fromUuid(tokenUuid) as any; return token?.actor;
}
async function rollWorldCheck(actorUuid: string, statId: ActorCheckStatId, skillContextId?: CheckSkillContextId): Promise<string> {
  const preview = await api().rules.preview({ schemaVersion: 1, actorUuid, actionId: "general.ability", statId, ...(skillContextId ? { skillContextId } : {}) } as any);
  const result = await api().commands.execute({ type: "check.rollV2", commandId: createCommandId(), previewId: preview.previewId, sourceRevision: preview.sourceRevision, contextDigest: preview.contextDigest, selectedIds: preview.legalSelections.map((entry) => entry.selectionId), createChatMessage: true });
  if (!result.ok) throw new Error(result.error ?? "The Check could not be rolled.");
  const resolutionId = String((result.data as { resolutionId?: string } | undefined)?.resolutionId ?? "");
  if (!resolutionId) throw new Error("The Check did not produce a resolution record.");
  return resolutionId;
}
async function executeScoped(app: WorldWorkspace, target: HTMLElement, command: Record<string, unknown>): Promise<void> {
  await report(await api().commands.execute(command as any), app);
}

export class WorldWorkspace extends Base {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-world-workspace", classes: ["witch-iron", "wi-world-workspace"],
    position: { width: 720, height: 620 }, window: { title: "Witch Iron World", minimizable: true, resizable: true },
    actions: {
      async switchMode(this: WorldWorkspace, event: PointerEvent, target: HTMLElement) { this.mode = target.dataset.mode as WorldSurfaceMode; await this.render(true); },
      async prepareTime(this: WorldWorkspace) {
        const data = formData(this); const ledger = api().seasons.getLedger(); const actors = activeDescendantActors();
        if (!actors.length) return ui.notifications.warn("Configure at least one active Descendant in a Line before advancing Seasons.");
        await report(await api().commands.execute({ type: "season.batch.advance", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger?.revision ?? 0, count: Number(data.get("amount")), activeActorUuids: actors.map((actor: any) => actor.uuid), representedOwnerUserIds: Object.fromEntries(actors.map((actor: any) => [actor.uuid, ownerForActor(actor)])), publicNote: String(data.get("publicNote") ?? "") } as any), this);
      },
      async configurePrecision(this: WorldWorkspace) {
        const data = formData(this); const campaign = api().campaign.getState();
        await report(await api().commands.execute({ type: "campaign.time.configurePrecision", schemaVersion: 1, commandId: createCommandId(), expectedRevision: campaign.revision, precision: String(data.get("precision")), reason: String(data.get("precisionReason") ?? "").trim() } as any), this);
      },
      async continueTime(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const campaign = api().campaign.getState(); await report(await api().commands.execute({ type: "campaign.time.continue", schemaVersion: 1, commandId: createCommandId(), expectedRevision: campaign.revision, transactionId: String(target.dataset.transactionId) }), this);
      },
      async advanceNeed(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) { await this.applyNeedCommand("needs.advance", String(target.dataset.needId)); },
      async fulfillNeed(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) { await this.applyNeedCommand("needs.fulfill", String(target.dataset.needId)); },
      async resetNeed(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) { await this.applyNeedCommand("needs.reset", String(target.dataset.needId)); },
      async resolveNeedChoice(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const actor = activeActor(); if (!actor) return ui.notifications.warn("Select an owned Token or assign a character first.");
        const state = await api().needs.get(actor.uuid);
        await report(await api().commands.execute({ type: "needs.choice.resolve", schemaVersion: 1, commandId: createCommandId(), expectedRevision: state.revision, actorUuid: actor.uuid, needId: String(target.dataset.needId), selection: String(target.dataset.selection) } as any), this);
      },
      async createTravel(this: WorldWorkspace) {
        const data = formData(this); const tokens = controlledTokens().filter((token) => token.actor); if (!tokens.length) return ui.notifications.warn("Control one or more participant Tokens first.");
        const ownerMap = Object.fromEntries(tokens.map((token) => [token.document.uuid, ownerForActor(token.actor)])); const campaign = api().campaign.getState(); const modeId = String(data.get("modeId"));
        const bandAttestation = String(data.get("bandAttestation") ?? "").trim();
        await report(await api().commands.execute({ type: "travel.create", schemaVersion: 1, commandId: createCommandId(), expectedRevision: campaign.revision, modeId, bandId: String(data.get("durationUnit")), lengthCount: Number(data.get("durationAmount")), destination: String(data.get("destination")), tokenUuids: tokens.map((token) => token.document.uuid), representedOwnerUserIds: ownerMap, ...(modeId === "coach" || modeId === "ship" ? { pilotTokenUuid: tokens[0].document.uuid } : {}), seasonalEncounterDelta: Number(data.get("seasonalEncounterDelta") ?? 0), ...(bandAttestation ? { bandAttestation } : {}) } as any), this);
      },
      async beginTravel(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().travelWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return;
        await executeScoped(this, target, { type: "travel.begin", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, exposedGearByToken: {} });
      },
      async commitTravelSupplies(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().travelWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return;
        const commitments: Array<Record<string, unknown>> = [];
        for (const participant of workflow.participants) {
          const actor = await tokenActor(participant.tokenUuid); if (!actor) continue;
          let remaining = participant.rationUnitsRequired;
          for (const item of [...actor.items].filter((entry: any) => entry.name === "Rations, Two Day" || entry.system.catalogId === "trapping.rations-two-day")) {
            if (remaining <= 0) break;
            const available = Math.max(0, Number(item.system.quantity ?? 0) * 2 + Number(item.system.travelRationPartialUnits ?? 0)); const units = Math.min(remaining, available);
            if (units > 0) commitments.push({ actorUuid: actor.uuid, itemUuid: item.uuid, itemRevision: Number(item.system.revision ?? 0), units }); remaining -= units;
          }
        }
        await executeScoped(this, target, { type: "travel.commitSupplies", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, commitments });
      },
      openTravelShop(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) { const actorUuid = String(target.dataset.actorUuid ?? ""); if (actorUuid) openTrappingsShop(actorUuid); },
      async rollTravelCheck(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().travelWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return;
        const kind = target.dataset.kind; const tokenUuid = String(target.dataset.tokenUuid); const actor = await tokenActor(tokenUuid); if (!actor) return ui.notifications.error("The travel Token is no longer available.");
        try {
          const resolutionId = await rollWorldCheck(actor.uuid, kind === "shortage" ? "robustness" : "intelligence", kind === "shortage" ? "hardship" : "navigation");
          await executeScoped(this, target, { type: kind === "shortage" ? "travel.shortage.submit" : "travel.navigation.submit", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, tokenUuid, resolutionId });
        } catch (error) { ui.notifications.error(error instanceof Error ? error.message : String(error)); }
      },
      async chooseTravelCompromise(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().travelWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return; const data = localFormData(target);
        const kind = String(data.get("kind")); const itemUuid = String(data.get("itemUuid") ?? "").trim();
        await executeScoped(this, target, { type: "travel.compromise.choose", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, tokenUuid: String(target.dataset.tokenUuid), kind, ...(kind === "gear" && itemUuid ? { itemUuid } : {}) });
      },
      async rollTravelEncounter(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().travelWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return;
        await executeScoped(this, target, { type: "travel.encounter.roll", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, index: Number(target.dataset.index) });
      },
      async resolveTravelEncounter(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().travelWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return; const data = localFormData(target);
        await executeScoped(this, target, { type: "travel.encounter.resolve", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, index: Number(target.dataset.index), resolutionId: String(data.get("resolutionId")) });
      },
      async arriveTravel(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().travelWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return;
        await executeScoped(this, target, { type: "travel.arrive", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId });
      },
      async createTerrain(this: WorldWorkspace) {
        const data = formData(this); const tokens = controlledTokens().filter((token) => token.actor); if (!tokens.length) return ui.notifications.warn("Control one or more participant Tokens first.");
        const campaign = api().campaign.getState(); const terrainId = String(data.get("terrainId")) as TerrainId; const scale = String(data.get("scale")); const challenge = TERRAIN_REGISTRY.find((entry) => entry.id === terrainId)?.challenges.find((entry) => entry.scale === scale); if (!challenge) return;
        const methods = String(data.get("method") ?? "").trim(); const target = String(data.get("exactTarget") ?? "").trim();
        await report(await api().commands.execute({ type: "terrain.challenge.start", schemaVersion: 1, commandId: createCommandId(), expectedRevision: campaign.revision, terrainId, challengeId: challenge.id, sceneLabel: canvas?.scene?.name ?? "Current Scene", participantTokenUuids: tokens.map((token) => token.document.uuid), representedOwnerUserIds: Object.fromEntries(tokens.map((token) => [token.document.uuid, ownerForActor(token.actor)])), groupMode: String(data.get("groupMode")), ...(String(data.get("groupMode")) === "oneForGroup" ? { checkerTokenUuid: tokens[0].document.uuid } : {}), methods: methods ? [methods] : [], exposedTargetUuids: target ? [target] : [] } as any), this);
      },
      async rollTerrainCheck(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().terrainWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return;
        const tokenUuid = String(target.dataset.tokenUuid); const actor = await tokenActor(tokenUuid); if (!actor) return ui.notifications.error("The Terrain checker is no longer available.");
        try { const resolutionId = await rollWorldCheck(actor.uuid, String(localFormData(target).get("ability")) as ActorCheckStatId); await executeScoped(this, target, { type: "terrain.challenge.submitCheck", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, tokenUuid, resolutionId }); }
        catch (error) { ui.notifications.error(error instanceof Error ? error.message : String(error)); }
      },
      async rollTerrainEncounter(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().terrainWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return;
        await executeScoped(this, target, { type: "terrain.encounter.roll", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId });
      },
      async deactivateTerrain(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) { const workflow = api().campaign.getState().terrainWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return; await executeScoped(this, target, { type: "terrain.challenge.cancel", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, reason: "Terrain deactivated from the World workspace" }); },
      async chooseTerrainOutcome(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const workflow = api().campaign.getState().terrainWorkflows?.find((entry) => entry.workflowId === target.dataset.workflowId); if (!workflow) return; const data = localFormData(target);
        await executeScoped(this, target, { type: "terrain.challenge.chooseOutcome", schemaVersion: 1, commandId: createCommandId(), expectedRevision: workflow.revision, workflowId: workflow.workflowId, tokenUuid: String(target.dataset.tokenUuid), choiceId: String(data.get("choiceId")), providerResolutionId: String(data.get("providerResolutionId")) });
      },
      async createStorm(this: WorldWorkspace) {
        const data = formData(this); const campaign = api().campaign.getState(); const tokens = controlledTokens();
        await report(await api().commands.execute({ type: "storm.create", schemaVersion: 1, commandId: createCommandId(), expectedRevision: campaign.revision, canonicalId: String(data.get("canonicalId")), sceneLabel: canvas?.scene?.name ?? "Current Scene", participantTokenUuids: tokens.map((token) => token.document.uuid) } as any), this);
      },
      async deactivateStorm(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) { const storm = api().storms.listActive().find((entry) => entry.stormId === target.dataset.stormId); if (!storm) return; await report(await api().commands.execute({ type: "storm.deactivate", schemaVersion: 1, commandId: createCommandId(), expectedRevision: storm.revision, stormId: storm.stormId } as any), this); },
      async startStormAction(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const data = localFormData(target); const token = controlledTokens()[0]; if (!token?.actor) return ui.notifications.warn("Control the acting Token first."); const stormId = String(target.dataset.stormId); const storm = api().storms.listActive().find((entry) => entry.stormId === stormId); if (!storm) return;
        await report(await api().commands.execute({ type: "storm.action.start", schemaVersion: 1, commandId: createCommandId(), expectedRevision: storm.revision, stormId, tokenUuid: token.document.uuid, representedOwnerUserId: ownerForActor(token.actor), actionKind: String(data.get("actionKind")), zone: String(data.get("zone")) } as any), this);
      },
      async rollStormCheck(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const storm = api().storms.listActive().find((entry) => entry.stormId === target.dataset.stormId); const action = storm?.actionEntries.find((entry) => entry.actionId === target.dataset.actionId); if (!storm || !action) return;
        const actor = await tokenActor(action.tokenUuid); if (!actor) return ui.notifications.error("The Storm actor is no longer available.");
        try { const resolutionId = await rollWorldCheck(actor.uuid, String(localFormData(target).get("ability")) as ActorCheckStatId); await executeScoped(this, target, { type: "storm.action.submit", schemaVersion: 1, commandId: createCommandId(), expectedRevision: storm.revision, stormId: storm.stormId, actionId: action.actionId, resolutionId }); }
        catch (error) { ui.notifications.error(error instanceof Error ? error.message : String(error)); }
      },
      async resolveStormChoice(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const storm = api().storms.listActive().find((entry) => entry.stormId === target.dataset.stormId); if (!storm) return; const data = localFormData(target);
        const providerResolutionIds = String(data.get("providerResolutionIds") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
        await executeScoped(this, target, { type: "storm.action.resolveChoice", schemaVersion: 1, commandId: createCommandId(), expectedRevision: storm.revision, stormId: storm.stormId, actionId: String(target.dataset.actionId), providerResolutionIds, immediateInstruction: String(data.get("immediateInstruction") ?? ""), itemUuid: String(data.get("itemUuid") ?? "") });
      },
      async rollSeasonEvent(this: WorldWorkspace) { const ledger = api().seasons.getLedger(); if (!ledger) return ui.notifications.warn("No Season ledger is open."); await report(await api().commands.execute({ type: "season.event.roll", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger.revision } as any), this); },
      async advanceSeasonBatch(this: WorldWorkspace) {
        const data = formData(this); const ledger = api().seasons.getLedger(); if (!ledger) return ui.notifications.warn("No Season ledger is open."); const actors = activeDescendantActors();
        if (!actors.length) return ui.notifications.warn("Configure at least one active Descendant in a Line before advancing Seasons.");
        await report(await api().commands.execute({ type: "season.batch.advance", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger.revision, count: Number(data.get("seasonCount")), activeActorUuids: actors.map((entry) => entry.uuid), representedOwnerUserIds: Object.fromEntries(actors.map((entry) => [entry.uuid, ownerForActor(entry)])) } as any), this);
      },
      async declareSeasonAction(this: WorldWorkspace) {
        const data = formData(this); const actor = activeActor(); const ledger = api().seasons.getLedger(); if (!actor || !ledger) return ui.notifications.warn("An Actor and open Season ledger are required.");
        await report(await api().commands.execute({ type: "season.action.declare", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger.revision, actorUuid: actor.uuid, representedOwnerUserId: ownerForActor(actor), actionId: String(data.get("actionId")), publicNote: String(data.get("publicNote") ?? "") } as any), this);
      },
      async attestSeasonAction(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const ledger = api().seasons.getLedger(); if (!ledger) return; const reason = String(localFormData(target).get("reason") ?? "").trim();
        await executeScoped(this, target, { type: "season.action.attestManual", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger.revision, entryId: String(target.dataset.entryId), mechanicsApplied: false, reason });
      },
      async linkSeasonProvider(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) {
        const ledger = api().seasons.getLedger(); if (!ledger) return; const data = localFormData(target);
        await executeScoped(this, target, { type: "season.action.linkProvider", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger.revision, entryId: String(target.dataset.entryId), providerResolutionId: String(data.get("providerResolutionId")) });
      },
      async finishSeasonTurn(this: WorldWorkspace) { const actor = activeActor(); const ledger = api().seasons.getLedger(); if (!actor || !ledger) return; await report(await api().commands.execute({ type: "season.turn.complete", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger.revision, actorUuid: actor.uuid } as any), this); },
      openLine(this: WorldWorkspace, _event: PointerEvent, target: HTMLElement) { const line = game.actors?.get(String(target.dataset.lineId)); if (line?.type === "line") line.sheet?.render(true); },
      async prepareSeasonTransition(this: WorldWorkspace) {
        const ledger = api().seasons.getLedger(); if (!ledger) return; const actors = [...(game.actors ?? [])].filter((entry) => entry.type === "descendant");
        await report(await api().commands.execute({ type: "season.transition.prepare", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger.revision, adventureOccupancy: "none", activeActorUuids: actors.map((entry) => entry.uuid), representedOwnerUserIds: Object.fromEntries(actors.map((entry) => [entry.uuid, ownerForActor(entry)])), playNextSeason: true }), this);
      },
      async continueSeasonTransition(this: WorldWorkspace) { const ledger = api().seasons.getLedger(); if (!ledger) return; await report(await api().commands.execute({ type: "season.transition.continue", schemaVersion: 1, commandId: createCommandId(), expectedRevision: ledger.revision }), this); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/world/workspace.hbs", scrollable: [".wi-world-body"] } };
  mode: WorldSurfaceMode;
  private drafts = {
    time: { amount: 1, unit: "season" as WorldTimeUnit },
    needs: { targetMode: "selectedTokens" as NeedTargetMode, chosenActorUuid: "" },
    travel: { destination: "", modeId: "on-foot" as TravelModeId, durationAmount: 1, durationUnit: "days" as TravelBandId, seasonalEncounterDelta: 0, bandAttestation: "" },
    terrain: { terrainId: TERRAIN_REGISTRY[0]!.id, scale: "minor", groupMode: "oneForGroup", method: "", exactTarget: "" },
    season: { actionId: SEASONAL_ACTION_REGISTRY[0]!.id, count: 1 },
    storm: { canonicalId: STORM_REGISTRY[0]!.id },
  };
  constructor(mode: WorldSurfaceMode = "time", options: Record<string, unknown> = {}) { super(options); this.mode = mode; }
  private async applyNeedCommand(type: "needs.advance" | "needs.fulfill" | "needs.reset", needId: string): Promise<void> {
    const actors = activeNeedActors(this.drafts.needs.targetMode, this.drafts.needs.chosenActorUuid);
    if (!actors.length) return ui.notifications.warn(game.user.isGM ? "Select one or more Token targets first." : "Select an owned Token or assign a character first.");
    for (const actor of actors) {
      const state = await api().needs.get(actor.uuid);
      const result = await api().commands.execute({ type, schemaVersion: 1, commandId: createCommandId(), expectedRevision: state.revision, actorUuid: actor.uuid, needId, ...(type === "needs.fulfill" ? { sourceMode: game.user.isGM ? "gmAttested" : "environment" } : {}), ...(type === "needs.reset" ? { reason: "GM reset from Needs workspace" } : {}) } as any);
      if (!result.ok) { ui.notifications.error(`${actor.name}: ${result.error ?? "Need update failed."}`); return; }
    }
    ui.notifications.info(`${words(needId)} updated for ${actors.length} Actor${actors.length === 1 ? "" : "s"}.`);
    await this.render(true);
  }
  _onRender(context: unknown, options: unknown): void {
    super._onRender(context, options);
    for (const field of this.element.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-world-draft]")) {
      field.addEventListener("change", () => {
        const [group, key] = String(field.dataset.worldDraft).split(".");
        const draft = (this.drafts as unknown as Record<string, Record<string, unknown>>)[group ?? ""];
        if (!draft || !key) return;
        draft[key] = field instanceof HTMLInputElement && field.type === "number" ? Number(field.value) : field.value;
        void this.render(true);
      });
    }
  }
  async _prepareContext(): Promise<Record<string, unknown>> {
    const campaign = api().campaign.getState(); const actor = activeActor(); const selectedTokens = controlledTokens().filter((token) => token.actor); const selectedTargets = selectedTokens.map(targetChip); const needTargets = activeNeedActors(this.drafts.needs.targetMode, this.drafts.needs.chosenActorUuid); let survival: Readonly<ActorSurvivalStateV1> | undefined;
    const needsDisplayActor = needTargets[0] ?? actor;
    if (needsDisplayActor) { try { survival = await api().needs.get(needsDisplayActor.uuid); } catch { /* permission-safe empty state */ } }
    const time = api().worldTime.getState(); const activeSeasonActors = activeDescendantActors();
    const travelDraft = this.drafts.travel; const travelMode = TRAVEL_MODE_REGISTRY.find((entry) => entry.id === travelDraft.modeId)!; const travelBand = TRAVEL_BAND_REGISTRY.find((entry) => entry.id === travelDraft.durationUnit)!;
    const travelDurationValid = travelDurationWithinPrintedRange(travelDraft.durationUnit, travelDraft.durationAmount);
    const travelPartyEncumbered = selectedTokens.some((token) => buildActorInventoryProjection(token.actor, game.user).overCapacity);
    const travelRations = selectedTokens.reduce((sum, token) => sum + rationRequirement(actorSize(token.actor), travelDraft.durationUnit, travelDraft.modeId), 0);
    const travelOverrideValid = travelDurationValid || Boolean(travelDraft.bandAttestation.trim());
    const travelPreview = {
      targets: selectedTargets, modeLabel: travelMode.label, durationLabel: `${travelDraft.durationAmount} ${travelDraft.durationUnit}`, bandLabel: travelBand.label,
      navigationLabel: `${navigationOpposition(travelDraft.durationUnit, travelDraft.modeId)} Hits`, rationLabel: `${travelRations} ration unit${travelRations === 1 ? "" : "s"}`,
      encounterLabel: `${travelEncounterCount(travelDraft.durationUnit, travelDraft.modeId, travelDraft.seasonalEncounterDelta, travelPartyEncumbered)} check${travelEncounterCount(travelDraft.durationUnit, travelDraft.modeId, travelDraft.seasonalEncounterDelta, travelPartyEncumbered) === 1 ? "" : "s"}`,
      canCommit: game.user.isGM && selectedTargets.length > 0 && Boolean(travelDraft.destination.trim()) && travelOverrideValid,
      disabledReason: !game.user.isGM ? "Only the Gamemaster can create a journey." : !selectedTargets.length ? "Control every participating Token to continue." : !travelDraft.destination.trim() ? "Enter a destination to continue." : !travelOverrideValid ? `Choose a duration inside ${travelBand.label}, or record an Advanced attestation.` : "",
    };
    const travel = (campaign.travelWorkflows ?? []).filter((entry) => !["completed", "cancelled", "compensated"].includes(entry.status)).map((entry) => ({ ...entry,
      canCommit: entry.status === "draft", canBegin: entry.status === "awaitingCommitments", canArrive: entry.status === "awaitingArrival",
      modeLabel: TRAVEL_MODE_REGISTRY.find((value) => value.id === entry.modeId)?.label ?? "Travel", bandLabel: TRAVEL_BAND_REGISTRY.find((value) => value.id === entry.bandId)?.label ?? "Journey", statusLabel: travelStatus[entry.status]?.[0] ?? "Journey in progress", nextStep: travelStatus[entry.status]?.[1] ?? "Review the next available action.", targetChips: entry.participants.map((value) => ({ tokenName: value.tokenName, ...(value.actorName !== value.tokenName ? { actorName: value.actorName } : {}) })),
      rationRows: entry.participants.map((participant) => { const actorDocument = [...(game.actors ?? [])].find((candidate: any) => candidate.uuid === participant.actorUuid); const available = actorDocument ? [...actorDocument.items].filter((item: any) => item.name === "Rations, Two Day" || item.system.catalogId === "trapping.rations-two-day").reduce((sum: number, item: any) => sum + Number(item.system.quantity ?? 0) * 2 + Number(item.system.travelRationPartialUnits ?? 0), 0) : 0; return { ...participant, available, short: Math.max(0, participant.rationUnitsRequired - available), canShop: game.user.isGM || participant.representedOwnerUserId === game.user.id }; }),
      navigationEntries: entry.navigationEntries.map((value) => ({ ...value, tokenLabel: entry.participants.find((participant) => participant.tokenUuid === value.tokenUuid)?.tokenName ?? "Traveler", pending: entry.status === "awaitingNavigation" && !value.resolutionId, needsCompromise: Boolean(entry.status === "awaitingCompromise" && value.resolutionId && value.outcome !== "victory" && !value.compromise) })), shortageEntries: entry.shortageEntries.map((value) => ({ ...value, tokenLabel: entry.participants.find((participant) => participant.tokenUuid === value.tokenUuid)?.tokenName ?? "Traveler", pending: entry.status === "awaitingShortageChecks" && !value.outcome })),
      encounterEntries: entry.encounterEntries.map((value) => ({ ...value, pending: entry.status === "awaitingEncounterChecks" && !value.outcome, failedPending: entry.status === "awaitingEncounterResolution" && value.outcome === "failed" && !value.resolvedByResolutionId })), historySteps: travelProgress.slice(0, Math.max(0, travelProgress.indexOf(entry.status as any))).map((status) => ({ label: travelStatus[status]?.[0] ?? words(status) })),
    }));
    const terrainDraft = this.drafts.terrain; const terrainDefinition = TERRAIN_REGISTRY.find((entry) => entry.id === terrainDraft.terrainId)!; const terrainChallenge = terrainDefinition.challenges.find((entry) => entry.scale === terrainDraft.scale)!;
    const terrainPreview = { targets: selectedTargets, terrainLabel: terrainDefinition.label, goal: terrainDefinition.goal, scaleLabel: words(terrainDraft.scale), oppositionLabel: `${terrainChallenge.oppositionHits} Hits`, trigger: terrainChallenge.trigger, groupLabel: terrainDraft.groupMode === "oneForGroup" ? "One selected traveler checks for the group." : "Each selected traveler makes a Check.", requiresExactMethod: terrainChallenge.requiresExactMethod, unresolved: terrainChallenge.unresolved, disabledReason: !game.user.isGM ? "Only the Gamemaster can begin a Terrain challenge." : !selectedTargets.length ? "Control every affected Token to continue." : terrainChallenge.unresolved ? terrainChallenge.unresolvedReason ?? "This printed outcome is unresolved and fails closed." : "", canCommit: game.user.isGM && selectedTargets.length > 0 && !terrainChallenge.unresolved };
    const terrain = (campaign.terrainWorkflows ?? []).filter((entry) => !["cancelled"].includes(entry.status)).map((entry) => { const definition = TERRAIN_REGISTRY.find((value) => value.id === entry.terrainId); const challenge = definition?.challenges.find((value) => value.id === entry.challengeId); return ({ ...entry,
      terrainLabel: definition?.label ?? "Terrain challenge", challengeLabel: challenge ? `${words(challenge.scale)} · ${challenge.oppositionHits} Hits` : "Challenge", triggerLabel: challenge?.trigger ?? "Environmental pressure", statusLabel: terrainStatus[entry.status]?.[0] ?? "Challenge in progress", nextStep: terrainStatus[entry.status]?.[1] ?? "Review the next available action.", targetChips: entry.participantTokenUuids.map((uuid) => targetChip(selectedTokens.find((token) => token.document.uuid === uuid) ?? canvas?.tokens?.placeables?.find((token: any) => token.document.uuid === uuid))),
      canRollEncounter: entry.status === "awaitingOutcome" || entry.status === "completed", checkEntries: entry.checkEntries.map((value) => ({ ...value, tokenLabel: targetChip(selectedTokens.find((token) => token.document.uuid === value.tokenUuid) ?? canvas?.tokens?.placeables?.find((token: any) => token.document.uuid === value.tokenUuid)).tokenName, pending: !value.resolutionId })),
    }); });
    const stormDraftDefinition = STORM_REGISTRY.find((entry) => entry.id === this.drafts.storm.canonicalId)!; const stormPreview = { targets: selectedTargets, label: stormDraftDefinition.label, goal: stormDraftDefinition.goal, draw: stormDraftDefinition.draw, canCommit: game.user.isGM, disabledReason: game.user.isGM ? "" : "Only the Gamemaster can create a Storm." };
    const storms = api().storms.listActive().map((entry) => { const definition = STORM_REGISTRY.find((value) => value.id === entry.canonicalId); return ({ ...entry, label: definition?.label ?? "Advanced Storm", goal: definition?.goal ?? "Survive the Wind", durationLabel: "Active until the GM ends it", statusLabel: entry.status === "active" ? "Storm active" : words(entry.status), targetChips: entry.participantTokenUuids.map((uuid) => targetChip(selectedTokens.find((token) => token.document.uuid === uuid) ?? canvas?.tokens?.placeables?.find((token: any) => token.document.uuid === uuid))), actionEntries: entry.actionEntries.map((value) => ({ ...value, actionLabel: words(value.actionKind), zoneLabel: words(value.zone), pending: value.status === "awaitingCheck", needsChoice: value.status === "awaitingChoice" })) }); }); const ledger = api().seasons.getLedger();
    const seasonDefinition = SEASONAL_ACTION_REGISTRY.find((entry) => entry.id === this.drafts.season.actionId)!; const actorBudget = ledger?.actorBudgets.find((entry) => entry.actorUuid === actor?.uuid); const currentTurn = actorBudget?.turns?.find((entry) => entry.status === "open"); const majorUsed = currentTurn?.majorUsed ?? actorBudget?.majorUsed ?? 0; const minorUsed = currentTurn?.minorUsed ?? actorBudget?.minorUsed ?? 0; const actionAvailable = Boolean(actor && ledger?.status === "open" && actorBudget && (!actorBudget.turns || currentTurn) && (seasonDefinition.size === "major" ? majorUsed < 1 && minorUsed === 0 && !actorBudget.adventureConsumesAll : minorUsed < (majorUsed > 0 ? 1 : 3) && !actorBudget.adventureConsumesAll));
    const seasonLedger = ledger ? { ...ledger, seasonLabel: words(ledger.season), transitionPending: ledger.status === "transitionPending", canPrepareTransition: ledger.status === "open", transitionReason: ledger.status === "open" ? "Prepare the transition after every active Descendant has spent or declined their remaining actions." : ledger.status === "transitionPending" ? "Continue the prepared transition to open the next Season." : "This Season cannot transition from its current state.", activeEvent: ledger.activeEvent ? { ...ledger.activeEvent, effectEntries: Object.entries(ledger.activeEvent.numericEffects).map(([key, value]) => ({ label: eventEffectLabels[key] ?? words(key), valueLabel: signed(value) })) } : undefined, actorBudget: actorBudget ? { majorRemaining: Math.max(0, 1 - majorUsed), minorRemaining: Math.max(0, (majorUsed > 0 ? 1 : 3) - minorUsed), turnsRemaining: actorBudget.turns?.filter((entry) => entry.status === "open").length ?? 0, currentTurn: currentTurn ? { ...currentTurn, seasonLabel: words(currentTurn.season), canFinish: (currentTurn.majorUsed === 1 && currentTurn.minorUsed === 1) || (currentTurn.majorUsed === 0 && currentTurn.minorUsed === 3) } : undefined } : undefined, selectedAction: { ...seasonDefinition, sizeLabel: words(seasonDefinition.size) }, canDeclare: actionAvailable, declareReason: !actor ? "Select an owned Token or assign a character to declare an action." : !actorBudget ? "This Actor is not active in the current Season." : actorBudget.turns && !currentTurn ? "This Actor has completed every queued Season." : !actionAvailable ? `No ${seasonDefinition.size} action remains for this Actor.` : "", actionEntries: ledger.actionEntries.map((entry) => { const definition = SEASONAL_ACTION_REGISTRY.find((value) => value.id === entry.actionId); const actionActor = [...(game.actors ?? [])].find((value: any) => value.uuid === entry.actorUuid); return ({ ...entry, actionLabel: definition?.label ?? "Seasonal action", actorName: actionActor?.name ?? (entry.actorUuid === actor?.uuid ? actor.name : "Descendant"), statusLabel: entry.status === "awaitingProvider" ? "Complete the linked workflow" : entry.status === "awaitingGmAttestation" ? "GM confirmation required" : words(entry.status), needsAttestation: entry.status === "awaitingGmAttestation", needsProvider: entry.status === "awaitingProvider" }); }) } : undefined;
    const campaignLines = [...(game.actors ?? [])].filter((entry) => entry.type === "line").map((entry: any) => { const members = Array.isArray(entry.system?.state?.members) ? entry.system.state.members : []; return { id: entry.id, name: entry.name, active: members.filter((member: any) => member.lifecycle === "active").map((member: any) => member.displayName), past: members.filter((member: any) => member.lifecycle !== "active").map((member: any) => member.displayName), canEdit: entry.testUserPermission?.(game.user, "OWNER") === true }; });
    return {
      surfaceId: this.mode === "time" ? "advance-time-dialog" : this.mode === "needs" ? "actor-needs" : this.mode === "travel" ? "travel-planner" : this.mode === "terrain" ? "terrain-challenge" : this.mode === "storm" ? "storm-action" : "season-dashboard",
      mode: this.mode, modes: (["time", "needs", "travel", "terrain", "storm", "season"] as const).map((id) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), active: id === this.mode })),
      isGm: game.user.isGM, campaign, time, timeDraft: this.drafts.time, timeUnits: (["season"] as const).map((id) => ({ id, label: words(id), selected: id === this.drafts.time.unit })), timePreview: { label: `Advance ${this.drafts.time.amount} Season${this.drafts.time.amount === 1 ? "" : "s"}`, checkpointLabel: `${activeSeasonActors.length} active Descendant${activeSeasonActors.length === 1 ? "" : "s"} will receive independent action queues.`, canCommit: game.user.isGM && activeSeasonActors.length > 0 && campaign.phase !== "unconfigured", disabledReason: !game.user.isGM ? "Only the Gamemaster can advance Seasons." : campaign.phase === "unconfigured" ? "Configure the Campaign at a Season boundary first." : !activeSeasonActors.length ? "Configure an active Descendant in a Line first." : "" }, actor: actor ? { uuid: actor.uuid, name: actor.name, img: actor.img } : undefined, selectedTargets,
      needTargets: needTargets.map((entry) => ({ uuid: entry.uuid, name: entry.name })),
      needTargetDraft: this.drafts.needs,
      needTargetModes: ([{ id: "selectedTokens", label: "Selected Tokens" }, { id: "chosenActor", label: "One Actor" }, { id: "allActivePcs", label: "All active PCs" }, { id: "sceneActors", label: "Every Actor on this Scene" }] as const).map((entry) => ({ ...entry, selected: entry.id === this.drafts.needs.targetMode })),
      needActorChoices: [...(game.actors ?? [])].filter((entry: any) => ["descendant", "npc"].includes(entry.type)).map((entry: any) => ({ uuid: entry.uuid, name: entry.name, selected: entry.uuid === this.drafts.needs.chosenActorUuid })),
      needs: survival ? Object.values(survival.needs).map((entry) => { const current = NEED_STAGE_REGISTRY.find((stage) => stage.needId === entry.needId && stage.rank === entry.currentStage); const next = NEED_STAGE_REGISTRY.find((stage) => stage.needId === entry.needId && stage.rank === entry.currentStage + 1); return ({ ...entry, label: words(entry.needId), stageLabel: current?.label ?? "Fulfilled", ratingLabel: `Stage ${entry.currentStage} / 3`, nextConsequence: needConsequence(next), canAdvance: entry.currentStage < 3, canFulfill: entry.currentStage > 0, canReset: game.user.isGM && entry.currentStage > 0, hasChoice: Boolean(entry.pendingChoiceId), choiceIsSleep: entry.pendingChoiceId === "sleep.major.corpse-like" }); }) : [],
      survival, travel, terrain, storms, ledger: seasonLedger, campaignLines,
      travelModes: TRAVEL_MODE_REGISTRY.map((entry) => ({ ...entry, selected: entry.id === travelDraft.modeId })), travelBands: TRAVEL_BAND_REGISTRY.map((entry) => ({ ...entry, selected: entry.id === travelDraft.durationUnit })), travelDraft, travelPreview,
      rationMatrix: RATION_REQUIREMENT_REGISTRY.map((entry) => ({ ...entry, bandLabel: words(entry.band), sizeLabel: words(entry.size) })),
      terrains: TERRAIN_REGISTRY.map((entry) => ({ ...entry, selected: entry.id === terrainDraft.terrainId })), terrainDraft, terrainPreview,
      stormRegistry: STORM_REGISTRY.map((entry) => ({ ...entry, selected: entry.id === this.drafts.storm.canonicalId })), stormPreview, seasonDraft: this.drafts.season, seasonActions: SEASONAL_ACTION_REGISTRY.map((entry) => ({ ...entry, selected: entry.id === this.drafts.season.actionId })),
    };
  }
}

export function openWorldSurface(mode: WorldSurfaceMode): void {
  let app = instances.get(mode); if (!app) { app = new WorldWorkspace(mode, { id: `witch-iron-world-${mode}` }); instances.set(mode, app); }
  void app.render(true);
}
export function registerWorldUi(): void {
  Hooks.on("witchIron.openWorldSurface", (mode: WorldSurfaceMode) => openWorldSurface(mode));
  Hooks.on("witchIron.campaignChanged", () => {
    for (const app of instances.values()) {
      if ((app as unknown as { element?: HTMLElement }).element) void app.render(true);
    }
    presentPendingOwnedSeasonTurn();
  });
  Hooks.on("witchIron.event", (event: { type?: string }) => {
    if (!/^(campaign\.time|worldTime|needs|travel|terrain|storm|season)\./.test(event.type ?? "")) return;
    for (const app of instances.values()) {
      if ((app as unknown as { element?: HTMLElement }).element) void app.render(true);
    }
    if (event.type === "season.batch.advance.completed") presentPendingOwnedSeasonTurn();
  });
  Hooks.once("ready", presentPendingOwnedSeasonTurn);
}
