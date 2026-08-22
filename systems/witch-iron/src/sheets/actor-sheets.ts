import {
  ABILITY_IDS,
  RATED_CONDITION_IDS,
  type ActorCheckStatId,
  type HitLocation,
  type RatedConditionId,
  type WitchIronSystemApi,
  type CheckContext,
  type LineageId,
  type MedicalTreatmentCaseV1,
  type ProjectId,
} from "@witch-iron/contracts";
import { buildActorCombatProfile } from "../combat-profile.ts";
import { openCheckBuilder } from "../check-builder-dialog.ts";
import { createCommandId } from "../ids.ts";
import { combatInstinctChoices, normalizeCombatInstinctProfile } from "../combat-instincts.ts";
import { buildMobProjection, normalizeMobState } from "../mob-state.ts";
import { DISEASES, LINEAGES, NEED_STAGE_REGISTRY, elderContactQuality } from "@witch-iron/rules";
import { openTrappingsCatalog } from "../trappings-catalog-app.ts";
import { startAttackWithWeapon } from "../weapon-use.ts";
import { openTrappingsShop } from "../commerce-app.ts";
import { buildActorInventoryProjection } from "../inventory-state.ts";
import { defaultDiseaseData } from "../medical-state.ts";
import { openMonsterQuickInspect } from "../monster-quick-inspect.ts";
import { bindContextualConditionLocations } from "../ui-interactions.ts";
import { buildCastingProfile, canCastListedPower, castingMemorizationPolicy } from "../casting-profile.ts";
import { openCastingDialog, openCastingProviderDialog, openLodestoneChunkDialog } from "../casting-dialog.ts";
import { openPrecedentBrowser, openSpontaneousBuilder } from "../spontaneous-power-app.ts";
import { castingAffiliationLabel, castingDisplayLabel, castingTimedEffectLabel } from "../casting-display.ts";
import { openAlchemyUseDialog, openAlchemyWorkspace } from "../alchemy-app.ts";
import { alchemyStatusLabel } from "../alchemy-display.ts";

const ActorSheetBase = foundry.applications.api.HandlebarsApplicationMixin(
  foundry.applications.sheets.ActorSheetV2,
);

const HIT_LOCATIONS: HitLocation[] = [
  "head",
  "torso",
  "leftArm",
  "rightArm",
  "leftLeg",
  "rightLeg",
];
const MEDICAL_CHECK_STAT_IDS: readonly ActorCheckStatId[] = [...ABILITY_IDS];

function medicalStatOptions(defaultId: ActorCheckStatId): string {
  return MEDICAL_CHECK_STAT_IDS.map((id) =>
    `<option value="${id}"${id === defaultId ? " selected" : ""}>${label(id)}</option>`).join("");
}

const LABELS: Record<string, string> = {
  leftArm: "Left Arm",
  rightArm: "Right Arm",
  leftLeg: "Left Leg",
  rightLeg: "Right Leg",
};
const MEDICAL_LABELS: Record<string, string> = {
  none: "No treatment required",
  medicalAid: "Medical Aid",
  surgery: "Surgery required",
  standardSurgery: "Standard Surgery",
  advancedSurgery: "Advanced Surgery",
  active: "Active",
  needsGmRuling: "Needs GM ruling",
  broken: "Broken",
  cured: "Cured",
  proposed: "Proposed",
  awaitingPrimaryCheck: "Awaiting primary Check",
  awaitingAfterCare: "Awaiting After Care",
  needsRecovery: "Needs recovery",
  completed: "Completed",
  compensated: "Compensated",
  cancelled: "Cancelled",
};

function label(id: string): string {
  return LABELS[id] ?? `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
}

function medicalLabel(id: string | undefined): string {
  if (!id) return "";
  return MEDICAL_LABELS[id]
    ?? id.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ").replaceAll("-", " ")
      .replace(/^./, (value) => value.toUpperCase());
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function api(): WitchIronSystemApi {
  const value = game.witchIron?.api;
  if (!value) throw new Error("The Witch Iron system API is not ready.");
  return value;
}

async function report(result: Awaited<ReturnType<WitchIronSystemApi["commands"]["execute"]>>): Promise<void> {
  if (result.ok) return;
  const message = result.error ?? "The Witch Iron command failed.";
  if (isPermissionRejection(message)) ui.notifications.warn(message);
  else ui.notifications.error(message);
}

async function updateNeedFromSheet(this: WitchIronActorSheet, _event: PointerEvent, target: HTMLElement): Promise<void> {
  const needId = String(target.dataset.needId ?? "");
  const action = String(target.dataset.needAction ?? "advance");
  const state = await api().needs.get(this.actor.uuid);
  const type = action === "fulfill" ? "needs.fulfill" : action === "reset" ? "needs.reset" : "needs.advance";
  await report(await api().commands.execute({
    type, schemaVersion: 1, commandId: createCommandId(), expectedRevision: state.revision,
    actorUuid: this.actor.uuid, needId,
    ...(type === "needs.fulfill" ? { sourceMode: game.user.isGM ? "gmAttested" : "environment" } : {}),
    ...(type === "needs.reset" ? { reason: "GM reset from Actor sheet" } : {}),
  } as any));
  await (this as unknown as { render(force?: boolean): Promise<unknown> }).render(true);
}

async function openAlchemyWorkspaceFromSheet(this: WitchIronActorSheet, _event: PointerEvent, target: HTMLElement): Promise<void> {
  await openAlchemyWorkspace(this.actor, { ...(target.dataset.recipeId ? { recipeId: target.dataset.recipeId } : {}), ...(target.dataset.workflowId ? { workflowId: target.dataset.workflowId } : {}) });
}

async function useAlchemyFromSheet(this: WitchIronActorSheet, _event: PointerEvent, target: HTMLElement): Promise<void> {
  const itemId = target.dataset.itemId;
  if (itemId) await openAlchemyUseDialog(this.actor, itemId, target);
}

function isPermissionRejection(message: string): boolean {
  return /(?:PERMISSION_DENIED|GM_ATTESTATION_REQUIRED|GM_ONLY|ONLY_GM)/iu.test(message)
    || /(?:only (?:an? )?(?:active )?GM|do not own|not own)/iu.test(message);
}

async function reportInventoryCommand(command: Parameters<WitchIronSystemApi["commands"]["execute"]>[0]): Promise<void> {
  try {
    const result = await api().commands.execute(command);
    if (!result.ok) ui.notifications.warn(result.error ?? "The inventory action was rejected.");
  } catch (error) {
    ui.notifications.warn(error instanceof Error ? error.message : String(error));
  }
}

async function requestReason(title: string, actionLabel: string, fieldLabel = "Audit reason"): Promise<string | undefined> {
  const DialogV2 = (foundry.applications.api as unknown as {
    DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> };
  }).DialogV2;
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: 520, height: "auto" },
    window: { title, resizable: true },
    content: `<label>${fieldLabel} <input name="reason" type="text" maxlength="240" required></label>`,
    buttons: [
      { action: "continue", label: actionLabel, default: true, callback: (_event: Event, button: HTMLButtonElement) =>
        button.closest("form")?.querySelector<HTMLInputElement>('input[name="reason"]')?.value.trim() ?? "" },
      { action: "cancel", label: "Cancel", callback: () => ({ cancelled: true }) },
    ],
  });
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

async function requestFields(title: string, content: string, actionLabel: string): Promise<Record<string, string> | undefined> {
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const isMedicalWorkflow = /Disease|Medical|Treatment|After Care|Surgery|Recover Trauma|Care for/iu.test(title);
  const composedContent = isMedicalWorkflow
    ? `<section class="wi-staged-workflow wi-app-body" data-wi-surface="workflow-medical-treatment"><header><p class="wi-eyebrow">Medicine workflow</p><h2>${escapeHtml(title)}</h2></header><div class="wi-staged-workflow__body">${content}</div></section>`
    : content;
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: isMedicalWorkflow ? 560 : 520, height: "auto" },
    window: { title, resizable: true }, content: composedContent,
    buttons: [
      { action: "continue", label: actionLabel, default: true, callback: (_event: Event, button: HTMLButtonElement) => {
        const form = button.closest("form"); if (!form) return {};
        return Object.fromEntries([...new FormData(form).entries()].map(([key, entry]) => [key, String(entry)]));
      } },
      { action: "cancel", label: "Cancel", callback: () => undefined },
    ],
  });
  return value && typeof value === "object" ? value as Record<string, string> : undefined;
}

async function rollStat(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const statId = target.dataset.statId as ActorCheckStatId | undefined;
  if (!statId) return ui.notifications.error("No stat was selected for this Check.");
  const checkLabel = target.dataset.label ?? label(statId);
  const context: CheckContext = { actorUuid: this.actor.uuid, statId, purpose: "general",
    tags: [(["muscle", "robustness", "agility", "quickness", "finesse", "score"] as string[]).includes(statId) ? "physical" : "mental"] };
  openCheckBuilder(context, checkLabel, undefined, async (assembledContext, setup) => {
    await report(await api().commands.execute({ type: "check.roll", actorUuid: this.actor.uuid, statId,
      label: checkLabel, request: {}, context: assembledContext, setup }));
  });
}

async function applyConditionFromSheet(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const row = target.closest<HTMLElement>("[data-condition-entry]");
  const id = row?.querySelector<HTMLSelectElement>("[data-condition-id]")?.value as RatedConditionId;
  const rating = Number(row?.querySelector<HTMLInputElement>("[data-condition-rating]")?.value);
  const locationValue = id === "trauma" ? row?.querySelector<HTMLSelectElement>("[data-condition-location]")?.value : undefined;
  if (!RATED_CONDITION_IDS.includes(id) || !Number.isInteger(rating) || rating < 1) {
    return ui.notifications.error("Choose a Condition and enter a positive whole-number rating.");
  }
  const location = locationValue && HIT_LOCATIONS.includes(locationValue as HitLocation)
    ? locationValue as HitLocation
    : undefined;
  await report(await api().commands.execute({
    type: "condition.apply",
    commandId: createCommandId(),
    expectedEffectRevision: this.actor.system.effects?.revision ?? 0,
    actorUuid: this.actor.uuid,
    condition: { id, rating, ...(location === undefined ? {} : { location }) },
  }));
}

async function reduceConditionFromSheet(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const id = target.dataset.conditionId as RatedConditionId;
  const location = target.dataset.location as HitLocation | undefined;
  await report(await api().commands.execute({
    type: "condition.reduce",
    commandId: createCommandId(),
    expectedEffectRevision: this.actor.system.effects?.revision ?? 0,
    actorUuid: this.actor.uuid,
    conditionId: id,
    amount: 1,
    ...(location === undefined ? {} : { location }),
  }));
}

async function openItem(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const item = target.dataset.itemId ? this.actor.items.get(target.dataset.itemId) : undefined;
  if (!item) return ui.notifications.error("The embedded Item could not be found.");
  item.sheet.render(true);
}

async function castPowerFromSheet(this: WitchIronActorSheet, _event: PointerEvent, target: HTMLElement): Promise<void> {
  const itemId = String(target.dataset.itemId ?? "");
  if (!itemId) return;
  await openCastingDialog(this.actor, itemId, target);
}

async function openSpontaneousBuilderFromSheet(this: WitchIronActorSheet): Promise<void> {
  await openSpontaneousBuilder(this.actor);
}

async function openPrecedentBrowserFromSheet(this: WitchIronActorSheet): Promise<void> {
  await openPrecedentBrowser(this.actor);
}

async function useLodestoneChunkFromSheet(this: WitchIronActorSheet): Promise<void> {
  await openLodestoneChunkDialog(this.actor);
}

async function createCastingProviderFromSheet(this: WitchIronActorSheet, _event: PointerEvent, target: HTMLElement): Promise<void> {
  const kind = target.dataset.providerKind;
  if (kind !== "anointment" && kind !== "circleOfPower") return;
  await openCastingProviderDialog(this.actor, kind);
}

async function proposeMemorizationFromSheet(this: WitchIronActorSheet, _event: PointerEvent, target: HTMLElement): Promise<void> {
  const powerId = String(target.dataset.powerId ?? ""); if (!powerId) return;
  const profile = await game.witchIron!.api.casting.getProfile(this.actor.uuid);
  const result = await game.witchIron!.api.casting.execute({ schemaVersion: 1, commandId: createCommandId(), kind: "casting.memorization.propose", representedUserId: game.user.id, actorUuid: this.actor.uuid, expectedCastingStateRevision: profile.revision, payload: { powerId } });
  if (!result.ok) ui.notifications.error(result.error ?? "The memorization proposal failed."); else ui.notifications.info("Memorization proposed for GM approval.");
}

async function approveMemorizationFromSheet(this: WitchIronActorSheet, _event: PointerEvent, target: HTMLElement): Promise<void> {
  const memorizationId = String(target.dataset.memorizationId ?? ""); if (!memorizationId) return;
  const profile = await game.witchIron!.api.casting.getProfile(this.actor.uuid);
  const result = await game.witchIron!.api.casting.execute({ schemaVersion: 1, commandId: createCommandId(), kind: "casting.memorization.approve", representedUserId: game.user.id, actorUuid: this.actor.uuid, expectedCastingStateRevision: profile.revision, payload: { memorizationId, approved: true } });
  if (!result.ok) ui.notifications.error(result.error ?? "The memorization approval failed."); else ui.notifications.info("Memorization approved.");
}

async function createItem(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const type = target.dataset.itemType;
  if (!type || !["weapon", "armor", "injury", "disease"].includes(type)) {
    return ui.notifications.error("Choose a supported Item type.");
  }
  if (type === "disease") {
    if (!game.user.isGM) return ui.notifications.warn("Only a GM may assign a canonical Disease.");
    const values = await requestFields("Assign Canonical Disease",
      `<label>Disease <select name="diseaseId">${DISEASES.map((entry) =>
        `<option value="${escapeHtml(entry.id)}">${escapeHtml(entry.name)} · ${entry.baselineHits} Hits</option>`).join("")}</select></label>`,
      "Assign Disease");
    const diseaseId = values?.diseaseId;
    const definition = DISEASES.find((entry) => entry.id === diseaseId);
    if (!definition) return;
    const duplicate = [...this.actor.items].some((entry) =>
      entry.type === "disease" && entry.system.diseaseId === definition.id && entry.system.state === "active");
    if (duplicate) return ui.notifications.warn(`${definition.name} is already active on ${this.actor.name}.`);
    const item = await Item.create({
      name: definition.name,
      type: "disease",
      system: defaultDiseaseData(definition.id, { type: "gm" }),
    }, { parent: this.actor });
    item.sheet.render(true);
    return;
  }
  const item = await Item.create({ name: `New ${label(type)}`, type }, { parent: this.actor });
  item.sheet.render(true);
}

async function startMedicalTreatment(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const injuryItemUuid = target.dataset.itemUuid;
  const kind = target.dataset.kind as import("@witch-iron/contracts").TreatmentKind;
  if (!injuryItemUuid || !["medicalAid", "standardSurgery", "advancedSurgery"].includes(kind)) return;
  const profile = await api().medical.getActorProfile(this.actor.uuid);
  const injury = profile.injuries.find((value: any) => value.itemUuid === injuryItemUuid);
  if (!injury) return ui.notifications.error("The Injury is no longer available.");
  const canonicalEntryId = String((injury as any).canonicalEntryId ?? "");
  const legalTreatmentKinds = ((injury as any).legalTreatmentKinds ?? []) as string[];
  if (!legalTreatmentKinds.includes(kind)) return ui.notifications.warn("That treatment is not legal for this canonical Injury.");
  const procedure = api().medical.procedures.list().find((entry) =>
    entry.canonicalInjuryEntryIds.includes(canonicalEntryId));
  if (kind === "advancedSurgery" && !procedure) return ui.notifications.warn("This Injury has no canonical Advanced Surgery procedure.");
  const practitioners = [...(game.actors ?? [])].filter((candidate) =>
    candidate.type !== "line" && (game.user.isGM || candidate.testUserPermission?.(game.user, "OWNER") === true));
  if (!practitioners.length) return ui.notifications.error("No owned practitioner is available.");
  const actorOptions = practitioners.map((candidate) =>
    `<option value="${escapeHtml(candidate.uuid)}"${candidate.uuid === this.actor.uuid ? " selected" : ""}>${escapeHtml(candidate.name)}</option>`).join("");
  const statOptions = medicalStatOptions("intelligence");
  const surgeryControls = kind !== "medicalAid"
    ? `<fieldset><legend>Team</legend><label><input type="radio" name="team" value="none" checked> None</label><label><input type="radio" name="team" value="extraHands"> Extra Hands</label><label><input type="radio" name="team" value="trainedTeam"> Trained Team</label>
         <label>Helper Actor <select name="helperActorUuid"><option value="">Choose when using Extra Hands</option>${actorOptions}</select></label>
         <label>Team evidence <textarea name="teamEvidence" placeholder="Actor, Follower/service record, or GM attestation"></textarea></label></fieldset>
       ${kind === "advancedSurgery" ? `<fieldset><legend>After Care Environment</legend><label><input type="radio" name="environment" value="none" checked> None</label><label><input type="radio" name="environment" value="washed"> Washed</label><label><input type="radio" name="environment" value="sterile"> Actually Sterile</label>
         <label>Environment evidence <textarea name="environmentEvidence" placeholder="Soap and clean water, sterile space, Scene/Journal, or GM attestation"></textarea></label></fieldset>
         <label><input type="checkbox" name="breakTools" value="true"> Break Surgery Tools for +1 Hit</label>` : ""}`
    : "";
  const fields = await requestFields("Prepare Treatment",
    `<div class="wi-medical-dialog"><p><strong>${escapeHtml(String((injury as any).name))}</strong></p>
      <label>Practitioner <select name="practitionerActorUuid">${actorOptions}</select></label>
      <label>Check Ability <select name="statId">${statOptions}</select></label>
      <label>Declared duration (optional) <input name="declaredDuration" maxlength="120"></label>
      <label>Audit note (optional) <textarea name="auditNote" maxlength="500"></textarea></label>
      ${surgeryControls}</div>`, "Preview Treatment");
  if (!fields) return;
  const practitioner = practitioners.find((candidate) => candidate.uuid === fields.practitionerActorUuid);
  if (!practitioner) return ui.notifications.error("The selected practitioner is no longer available.");
  const statId = fields.statId as ActorCheckStatId;
  if (!MEDICAL_CHECK_STAT_IDS.includes(statId)) return ui.notifications.error("Choose a valid Check stat.");
  const modifiers = {
    extraHands: fields.team === "extraHands", trainedTeam: fields.team === "trainedTeam",
    washed: fields.environment === "washed", sterile: fields.environment === "sterile",
    breakSurgeryTools: fields.breakTools === "true",
  };
  const modifierEvidence: import("@witch-iron/contracts").MedicalModifierEvidenceV1[] = [];
  if (modifiers.extraHands) {
    if (!fields.helperActorUuid || fields.helperActorUuid === practitioner.uuid) {
      return ui.notifications.error("Extra Hands requires a different helper Actor.");
    }
    modifierEvidence.push({
      evidenceId: createCommandId(), phase: "surgery", modifier: "extraHands", type: "actor",
      actorUuid: fields.helperActorUuid,
      ...(fields.teamEvidence?.trim() ? { note: fields.teamEvidence.trim() } : {}),
      proposedByUserId: game.user.id,
    });
  }
  if (modifiers.trainedTeam) {
    if (!fields.teamEvidence?.trim()) return ui.notifications.error("Trained Team requires evidence.");
    modifierEvidence.push({
      evidenceId: createCommandId(), phase: "surgery", modifier: "trainedTeam", type: "gmAttestation",
      note: fields.teamEvidence.trim(), proposedByUserId: game.user.id,
    });
  }
  if (modifiers.washed || modifiers.sterile) {
    if (!fields.environmentEvidence?.trim()) return ui.notifications.error("The After Care environment requires evidence.");
    modifierEvidence.push({
      evidenceId: createCommandId(), phase: "afterCare", modifier: modifiers.sterile ? "sterile" : "washed",
      type: "gmAttestation", note: fields.environmentEvidence.trim(), proposedByUserId: game.user.id,
    });
  }
  const practitionerProfile = practitioner.uuid === profile.actorUuid
    ? profile
    : await api().medical.getActorProfile(practitioner.uuid);
  const helper = modifierEvidence.find((entry) => entry.actorUuid)?.actorUuid;
  const helperProfile = helper && helper !== profile.actorUuid && helper !== practitionerProfile.actorUuid
    ? await api().medical.getActorProfile(helper)
    : undefined;
  const surgeryTools = kind === "advancedSurgery"
    ? [...practitioner.items].find((item) =>
      item.type === "trapping"
      && item.system.catalogId === "trapping.surgery-tools"
      && item.system.inventoryLocation !== "stored"
      && Number(item.system.quantity ?? 1) > 0)
    : undefined;
  if (kind === "advancedSurgery" && !surgeryTools) return ui.notifications.error("Advanced Surgery requires carried Surgery Tools.");
  const command: import("@witch-iron/contracts").MedicalTreatmentProposeCommand = {
    type: "medical.treatment.propose", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
    expectedActorRevisions: medicalActorExpectations(profile, practitionerProfile, ...(helperProfile ? [helperProfile] : [])),
    expectedItemRevisions: [
      { itemUuid: injuryItemUuid, revision: Number((injury as any).revision ?? 0) },
      ...(surgeryTools ? [{ itemUuid: surgeryTools.uuid, revision: Number(surgeryTools.system.revision ?? 0) }] : []),
    ],
    caseId: createCommandId(), kind, patientActorUuid: this.actor.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid, ...(procedure && kind === "advancedSurgery" ? { procedureId: procedure.id } : {}),
    modifiers, modifierEvidence, consentUserId: game.user.id,
    ...(fields.declaredDuration?.trim() ? { declaredDuration: fields.declaredDuration.trim() } : {}),
    ...(fields.auditNote?.trim() ? { auditNote: fields.auditNote.trim() } : {}),
  };
  const preview = await api().medical.previewTreatment(command);
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const accepted = await DialogV2.confirm({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: 520, height: "auto" },
    window: { title: `Begin ${kind === "medicalAid" ? "Medical Aid" : kind === "standardSurgery" ? "Surgery" : procedure?.name}`, resizable: true },
    content: `<p><strong>${escapeHtml(String((injury as any).name))}</strong></p><p>Target: <strong>${Number((preview as any).targetHits)} Hits</strong></p><p>The resulting Check will be persisted through the universal Check Builder.</p>`,
    yes: { label: "Create Treatment Case" }, no: { label: "Cancel" },
  });
  if (!accepted) return;
  const proposed = await api().commands.execute(command);
  await report(proposed);
  if (!proposed.ok) return;
  const treatment = await api().medical.getCase(command.caseId);
  if (treatment?.phase === "awaitingPrimaryCheck") {
    openMedicalCheck(treatment, practitioner, statId, false, () => void (this as any).render());
  }
  else if (treatment?.phase === "proposed") ui.notifications.info("Treatment proposed. GM confirmation is required before the Check.");
  void (this as any).render();
}

async function continueMedicalTreatment(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const caseId = target.dataset.caseId;
  if (!caseId) return;
  const treatment = await api().medical.getCase(caseId);
  if (!treatment || treatment.phase !== "awaitingAfterCare") return ui.notifications.warn("This Treatment Case is not awaiting After Care.");
  const practitioners = [...(game.actors ?? [])].filter((candidate) =>
    candidate.type !== "line" && (game.user.isGM || candidate.testUserPermission?.(game.user, "OWNER") === true));
  const options = practitioners.map((candidate) =>
    `<option value="${escapeHtml(candidate.uuid)}"${candidate.uuid === treatment.practitionerActorUuid ? " selected" : ""}>${escapeHtml(candidate.name)}</option>`).join("");
  const defaultPractitioner = practitioners.find((candidate) => candidate.uuid === treatment.practitionerActorUuid);
  const statOptions = medicalStatOptions("intelligence");
  const fields = await requestFields("Prepare After Care",
    `<label>Provider <select name="practitionerActorUuid">${options}</select></label><label>Check Ability <select name="statId">${statOptions}</select></label>`,
    "Begin After Care");
  if (!fields) return;
  const practitioner = practitioners.find((candidate) => candidate.uuid === fields.practitionerActorUuid);
  const statId = fields.statId as ActorCheckStatId;
  if (!practitioner || !MEDICAL_CHECK_STAT_IDS.includes(statId)) return ui.notifications.error("Choose a valid provider and Check stat.");
  openMedicalCheck(treatment, practitioner, statId, true, () => void (this as any).render());
}

async function continuePrimaryMedicalTreatment(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const caseId = target.dataset.caseId;
  if (!caseId) return;
  const treatment = await api().medical.getCase(caseId);
  if (!treatment || treatment.phase !== "awaitingPrimaryCheck") {
    return ui.notifications.warn("This Treatment Case is not awaiting its primary Check.");
  }
  const practitioner = await fromUuid(treatment.practitionerActorUuid) as FoundryActorDocument | null;
  if (!practitioner || (!game.user.isGM && practitioner.testUserPermission?.(game.user, "OWNER") !== true)) {
    return ui.notifications.error("Only the practitioner owner or GM may begin this Check.");
  }
  const fields = await requestFields("Begin Treatment Check",
    `<label>Check Ability <select name="statId">${medicalStatOptions("intelligence")}</select></label>`,
    "Begin Check");
  if (!fields) return;
  const statId = fields.statId as ActorCheckStatId;
  if (!MEDICAL_CHECK_STAT_IDS.includes(statId)) return ui.notifications.error("Choose a valid Check stat.");
  openMedicalCheck(treatment, practitioner, statId, false, () => void (this as any).render());
}

async function cancelMedicalTreatment(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const caseId = target.dataset.caseId;
  if (!caseId) return;
  const treatment = await api().medical.getCase(caseId);
  if (!treatment || treatment.phase !== "awaitingPrimaryCheck") {
    return ui.notifications.warn("Only a Treatment Case awaiting its primary Check may be cancelled.");
  }
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const accepted = await DialogV2.confirm({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: 480, height: "auto" },
    window: { title: "Cancel Treatment Case", resizable: true },
    content: "<p>Cancel this Treatment Case before any primary outcome is committed?</p>",
    yes: { label: "Cancel Treatment" }, no: { label: "Keep Case" },
  });
  if (!accepted) return;
  const expectations = await medicalCaseExpectations(treatment);
  await report(await api().commands.execute({
    type: "medical.treatment.cancel", commandId: createCommandId(),
    expectedMedicalRevision: expectations.medicalRevision,
    expectedActorRevisions: expectations.actors,
    expectedItemRevisions: expectations.items,
    caseId,
  }));
  void (this as any).render();
}

async function attestMedicalTreatment(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return;
  const caseId = target.dataset.caseId;
  if (!caseId) return;
  const treatment = await api().medical.getCase(caseId);
  if (!treatment || treatment.phase !== "proposed") return ui.notifications.warn("This Treatment Case is not awaiting GM confirmation.");
  const reason = await requestReason("Confirm Treatment Evidence", "Approve Treatment");
  if (!reason) return;
  const expectations = await medicalCaseExpectations(treatment);
  await report(await api().commands.execute({
    type: "medical.treatment.gmAttest", commandId: createCommandId(),
    expectedMedicalRevision: expectations.medicalRevision,
    expectedActorRevisions: expectations.actors,
    expectedItemRevisions: expectations.items,
    caseId, decision: "approve", reason,
  }));
  void (this as any).render();
}

async function ruleMedicalTreatment(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return;
  const caseId = target.dataset.caseId;
  if (!caseId) return;
  const treatment = await api().medical.getCase(caseId);
  if (!treatment || treatment.phase !== "needsGmRuling") return ui.notifications.warn("This Treatment Case is not awaiting a ruling.");
  const fields = await requestFields("Resolve Medical Ruling",
    `<label>Consequence <select name="decision"><option value="permanent">Permanent</option><option value="fatal">Fatal</option></select></label>
     <label>Audit reason <textarea name="reason" maxlength="500" required></textarea></label>`,
    "Record Ruling");
  if (!fields?.reason?.trim() || typeof fields.decision !== "string"
    || !["permanent", "fatal"].includes(fields.decision)) return;
  const expectations = await medicalCaseExpectations(treatment);
  await report(await api().commands.execute({
    type: "medical.treatment.gmAttest", commandId: createCommandId(),
    expectedMedicalRevision: expectations.medicalRevision,
    expectedActorRevisions: expectations.actors,
    expectedItemRevisions: expectations.items,
    caseId, decision: fields.decision as "permanent" | "fatal", reason: fields.reason.trim(),
  }));
  void (this as any).render();
}

async function recoverMedicalTreatment(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return;
  const caseId = target.dataset.caseId;
  if (!caseId) return;
  const treatment = await api().medical.getCase(caseId);
  const failedCommandId = String((treatment?.recovery as any)?.failedCommandId ?? "");
  if (!treatment || !["compensated", "needsRecovery"].includes(treatment.phase) || !failedCommandId) {
    return ui.notifications.warn("This Treatment Case has no recoverable compensated command.");
  }
  const reason = await requestReason("Recover Treatment Case", "Retry without reroll");
  if (!reason) return;
  const expectations = await medicalCaseExpectations(treatment);
  await report(await api().commands.execute({
    type: "medical.treatment.recover", commandId: createCommandId(),
    expectedMedicalRevision: expectations.medicalRevision,
    expectedActorRevisions: expectations.actors,
    expectedItemRevisions: expectations.items,
    caseId, failedCommandId, reason,
  }));
  void (this as any).render();
}

async function medicalCaseExpectations(treatment: MedicalTreatmentCaseV1): Promise<{
  medicalRevision: number;
  actors: ReturnType<typeof medicalActorExpectations>;
  items: { itemUuid: string; revision: number }[];
}> {
  const actorUuids = [...new Set([
    treatment.patientActorUuid,
    treatment.practitionerActorUuid,
    ...treatment.modifierEvidence.map((entry) => entry.actorUuid).filter((uuid): uuid is string => Boolean(uuid)),
  ])];
  const profiles = await Promise.all(actorUuids.map((uuid) => api().medical.getActorProfile(uuid)));
  const itemUuids = [...new Set([
    treatment.injuryItemUuid,
    ...(treatment.toolItemUuid ? [treatment.toolItemUuid] : []),
    ...profiles[0]!.diseases.map((entry) => String(entry.itemUuid)),
    ...treatment.modifierEvidence.map((entry) => entry.itemUuid).filter((uuid): uuid is string => Boolean(uuid)),
  ])];
  const items = (await Promise.all(itemUuids.map((uuid) => fromUuid(uuid))))
    .filter((item): item is FoundryItemDocument => Boolean(item?.documentName === "Item"))
    .map((item) => ({ itemUuid: item.uuid, revision: Number(item.system.revision ?? 0) }));
  if (profiles.length !== actorUuids.length || items.length !== itemUuids.length) {
    throw new Error("A Treatment Case source document is no longer available.");
  }
  return {
    medicalRevision: profiles[0]!.medicalRevision,
    actors: medicalActorExpectations(...profiles),
    items,
  };
}

async function applyDiseaseTreatment(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const diseaseItemUuid = target.dataset.itemUuid;
  if (!diseaseItemUuid) return;
  const profile = await api().medical.getActorProfile(this.actor.uuid);
  const disease = profile.diseases.find((entry: any) => entry.itemUuid === diseaseItemUuid) as any;
  if (!disease) return ui.notifications.error("The Disease is no longer available.");
  const practitioners = [...(game.actors ?? [])].filter((candidate) =>
    candidate.type !== "line" && (game.user.isGM || candidate.testUserPermission?.(game.user, "OWNER") === true));
  const practitionerOptions = practitioners.map((candidate) =>
    `<option value="${escapeHtml(candidate.uuid)}"${candidate.uuid === this.actor.uuid ? " selected" : ""}>${escapeHtml(candidate.name)}</option>`).join("");
  const evidenceItems = [...this.actor.items]
    .filter((item) => item.type === "trapping")
    .map((item) => ({ actor: this.actor, item }));
  const evidenceOptions = [
    `<option value="">No referenced Item</option>`,
    ...evidenceItems.map(({ actor, item }) =>
      `<option value="${escapeHtml(item.uuid)}">${escapeHtml(actor.name)} · ${escapeHtml(item.name)}</option>`),
  ].join("");
  const attestation = game.user.isGM
    ? `<label>GM treatment attestation <textarea name="attestation" placeholder="Describe the canonical remedy and evidence"></textarea></label>`
    : `<p class="hint">${disease.diseaseId === "rotfever"
      ? "Rotfever may use a carried Plague Mask. Other evidence requires GM attestation."
      : "This canonical remedy requires a GM attestation."}</p>`;
  const treatmentNightId = createCommandId();
  const values = await requestFields("Prepare Disease Treatment",
    `<p><strong>${escapeHtml(String(disease.name))}</strong> · ${Number(disease.currentHits)} Hits</p>
     <label>Practitioner <select name="practitionerActorUuid">${practitionerOptions}</select></label>
     <label>Evidence Item <select name="itemUuid">${evidenceOptions}</select></label>${attestation}
     <details class="wi-local-disclosure" data-wi-level="advanced"><summary>Advanced / Audit</summary><label>Night ID <input name="nightId" required maxlength="80" value="${escapeHtml(treatmentNightId)}"></label></details>`, "Apply Treatment");
  if (!values?.nightId?.trim()) return;
  const nightId = values.nightId.trim();
  const practitioner = practitioners.find((candidate) => candidate.uuid === values.practitionerActorUuid);
  if (!practitioner) return ui.notifications.error("The practitioner is no longer available.");
  const practitionerProfile = practitioner.uuid === profile.actorUuid ? profile : await api().medical.getActorProfile(practitioner.uuid);
  await report(await api().commands.execute({
    type: "medical.disease.applyTreatment", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
    expectedActorRevisions: medicalActorExpectations(profile, practitionerProfile),
    expectedItemRevisions: [
      { itemUuid: diseaseItemUuid, revision: medicalItemRevision(profile, diseaseItemUuid) },
      ...(values.itemUuid ? [{ itemUuid: values.itemUuid, revision: Number(evidenceItems.find(({ item }) => item.uuid === values.itemUuid)?.item.system.revision ?? 0) }] : []),
    ],
    patientActorUuid: this.actor.uuid, practitionerActorUuid: practitioner.uuid,
    diseaseItemUuid, nightId, ...(values.itemUuid ? { itemUuid: values.itemUuid } : {}),
    ...(game.user.isGM && values.attestation?.trim() ? { gmAttestation: { reason: values.attestation.trim() } } : {}),
  }));
  void (this as any).render();
}

async function resolveDiseaseNight(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const diseaseItemUuid = target.dataset.itemUuid;
  if (!diseaseItemUuid) return;
  const diseaseNightId = createCommandId();
  const values = await requestFields("Resolve Disease Night",
    `<label>Hardship Ability <select name="statId">${ABILITY_IDS.map((id) => `<option value="${id}"${id === "robustness" ? " selected" : ""}>${label(id)}</option>`).join("")}</select></label><details class="wi-local-disclosure" data-wi-level="advanced"><summary>Advanced / Audit</summary><label>Night ID <input name="nightId" required maxlength="80" value="${escapeHtml(diseaseNightId)}"></label></details>`,
    "Begin Nightly Check");
  if (!values?.nightId?.trim()) return;
  const nightId = values.nightId.trim();
  const statId = values.statId as ActorCheckStatId;
  if (!(ABILITY_IDS as readonly string[]).includes(statId)) return;
  const preflightProfile = await api().medical.getActorProfile(this.actor.uuid);
  const disease = [...preflightProfile.diseases, ...preflightProfile.historicalDiseases]
    .find((entry: any) => entry.itemUuid === diseaseItemUuid) as any;
  if (!disease) return ui.notifications.warn("The Disease is no longer available.");
  if (Array.isArray(disease.nightlyHistory)
    && disease.nightlyHistory.some((entry: any) => entry?.nightId === nightId)) {
    return ui.notifications.warn(`Night ${nightId} has already been resolved for ${disease.name}.`);
  }
  const context: CheckContext = { actorUuid: this.actor.uuid, statId, purpose: "quarrel", tags: ["treatment", "physical"] };
  openCheckBuilder(context, "Disease Night · Hardship", undefined, async (assembledContext, setup) => {
    const check = await api().commands.execute({
      type: "check.roll", actorUuid: this.actor.uuid, statId, label: "Disease Night · Hardship",
      request: {}, context: assembledContext, setup, createChatMessage: false,
    });
    if (!check.ok || !check.data) throw new Error(check.error ?? "The Disease Check failed.");
    const message = await createMedicalCheckMessage(this.actor, "Disease Night · Hardship", check.data as Record<string, unknown>);
    const profile = await api().medical.getActorProfile(this.actor.uuid);
    await report(await api().commands.execute({
      type: "medical.disease.resolveNight", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
      expectedActorRevisions: medicalActorExpectations(profile),
      expectedItemRevisions: [{ itemUuid: diseaseItemUuid, revision: medicalItemRevision(profile, diseaseItemUuid) }],
      patientActorUuid: this.actor.uuid, diseaseItemUuid, nightId, checkReceiptUuid: message.uuid,
    }));
    void (this as any).render();
  });
}

async function careForCondition(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const conditionId = target.dataset.conditionId as RatedConditionId | undefined;
  if (!conditionId || !(RATED_CONDITION_IDS as readonly string[]).includes(conditionId)) return;
  const sourcePreview = await api().medical.previewConditionCare(this.actor.uuid, conditionId);
  const sourceOptions = [
    `<option value="">Automatic · temporary/manual, then oldest reversible</option>`,
    ...((sourcePreview as any).contributions ?? []).filter((entry: any) => entry.reversible).map((entry: any) =>
      `<option value="${escapeHtml(String(entry.id))}">${escapeHtml(String(entry.sourceType))} · ${Number(entry.rating)} Rating · ${escapeHtml(String(entry.id))}</option>`),
  ].join("");
  const compatible: Record<string, string[]> = {
    aflame: ["trapping.waterskin"], bleed: ["trapping.bandages"], poison: ["trapping.leech-jar"],
    pain: ["trapping.rum-bottle"], stun: ["trapping.smelling-salts"], fatigue: ["trapping.switchel"],
  };
  const tools = [...this.actor.items].filter((item) =>
    compatible[conditionId]?.includes(String(item.system.catalogId ?? ""))
    && item.system.inventoryLocation !== "stored"
    && Number(item.system.quantity ?? 1) > 0);
  const conditionIntervalId = createCommandId();
  const values = await requestFields(`Care for ${label(conditionId)}`,
    `<label>Method <select name="method"><option value="direct">Action · reduce by 2</option><option value="check">Suitable Check · reduce 1 per Hit</option></select></label>
     <label>Medical tool <select name="toolItemUuid"><option value="">No Item</option>${tools.map((item) =>
       `<option value="${escapeHtml(item.uuid)}">${escapeHtml(item.name)}</option>`).join("")}</select></label>
     <label>Condition source <select name="sourceContributionId">${sourceOptions}</select></label>
     <label>Check Ability <select name="statId">${ABILITY_IDS.map((id) => `<option value="${id}"${id === "intelligence" ? " selected" : ""}>${label(id)}</option>`).join("")}</select></label>
     ${conditionId === "fatigue" ? `<details class="wi-local-disclosure" data-wi-level="advanced"><summary>Advanced / Audit</summary><label>Stable day ID <input name="intervalId" maxlength="80" value="${escapeHtml(conditionIntervalId)}"></label></details>` : ""}`,
    "Continue");
  if (!values) return;
  const execute = async (checkReceiptUuid?: string) => {
    const profile = await api().medical.getActorProfile(this.actor.uuid);
    const tool = tools.find((item) => item.uuid === values.toolItemUuid);
    await report(await api().commands.execute({
      type: "medical.condition.care", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
      expectedActorRevisions: medicalActorExpectations(profile),
      expectedItemRevisions: tool ? [{ itemUuid: tool.uuid, revision: Number(tool.system.revision ?? 0) }] : [],
      actorUuid: this.actor.uuid, conditionId,
      ...(checkReceiptUuid ? { checkReceiptUuid } : { amount: tool?.system.catalogId === "trapping.switchel" ? 1 : 2 }),
      ...(tool ? { toolItemUuid: tool.uuid } : {}), ...(values.intervalId?.trim() ? { intervalId: values.intervalId.trim() } : {}),
      ...(values.sourceContributionId ? { sourceContributionId: values.sourceContributionId } : {}),
    }));
    void (this as any).render();
  };
  if (values.method !== "check") return execute();
  const statId = values.statId as ActorCheckStatId;
  if (!(ABILITY_IDS as readonly string[]).includes(statId)) return ui.notifications.error("Choose a valid Check Ability.");
  const context: CheckContext = { actorUuid: this.actor.uuid, statId, purpose: "general", tags: ["treatment"] };
  openCheckBuilder(context, `${label(conditionId)} Care`, undefined, async (assembledContext, setup) => {
    const check = await api().commands.execute({
      type: "check.roll", actorUuid: this.actor.uuid, statId, label: `${label(conditionId)} Care`,
      request: {}, context: assembledContext, setup, createChatMessage: false,
    });
    if (!check.ok || !check.data) throw new Error(check.error ?? "The care Check failed.");
    const message = await createMedicalCheckMessage(this.actor, `${label(conditionId)} Care`, check.data as Record<string, unknown>);
    await execute(message.uuid);
  });
}

async function proposeTraumaRecovery(
  this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const profile = await api().medical.getActorProfile(this.actor.uuid);
  const preview = await api().medical.previewConditionCare(this.actor.uuid, "trauma");
  const sources = ((preview as any).contributions ?? []).filter((entry: any) => entry.reversible);
  if (!sources.length) return ui.notifications.warn("No reversible Trauma source is available.");
  const values = await requestFields("Propose Recover Trauma",
    `<p>Recover Trauma is a future Major Seasonal Action. This proposal does not spend a Seasonal Action.</p>
     <label>Trauma source <select name="sourceContributionId"><option value="">Automatic source-aware allocation</option>${sources.map((entry: any) =>
       `<option value="${escapeHtml(String(entry.id))}">${escapeHtml(String(entry.sourceType))} · ${Number(entry.rating)} Rating</option>`).join("")}</select></label>`,
    "Send Proposal");
  if (!values) return;
  const result = await api().commands.execute({
    type: "medical.trauma.propose", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
    expectedActorRevisions: medicalActorExpectations(profile),
    actorUuid: this.actor.uuid, proposalId: createCommandId(),
    ...(values.sourceContributionId ? { sourceContributionId: values.sourceContributionId } : {}),
  });
  await report(result);
  void (this as any).render();
}

function openMedicalCheck(
  treatment: Readonly<MedicalTreatmentCaseV1>, practitioner: FoundryActorDocument,
  statId: ActorCheckStatId, afterCare: boolean, onComplete?: () => void,
): void {
  const purpose = afterCare ? "after-care" : treatment.kind === "medicalAid" ? "medical-aid" : "surgery";
  const context: CheckContext = {
    actorUuid: practitioner.uuid, statId, purpose,
    tags: ["treatment", ...(treatment.kind === "advancedSurgery" && !afterCare ? ["advanced-surgery" as const] : [])],
  };
  const initialModifiers = treatment.modifiers.breakSurgeryTools && treatment.toolItemUuid && !afterCare
    ? [`medical-tool-break:${treatment.toolItemUuid.split(".").at(-1)}`]
    : [];
  openCheckBuilder(context, afterCare ? "After Care" : treatment.kind === "medicalAid" ? "Medical Aid" : "Surgery", undefined,
    async (assembledContext, setup) => {
      const check = await api().commands.execute({
        type: "check.roll", actorUuid: practitioner.uuid, statId,
        label: afterCare ? "After Care" : treatment.kind === "medicalAid" ? "Medical Aid" : "Surgery",
        request: {}, context: assembledContext, setup, createChatMessage: false,
      });
      if (!check.ok || !check.data) throw new Error(check.error ?? "The medical Check failed.");
      const result = structuredClone(check.data) as Record<string, unknown>;
      const message = await createMedicalCheckMessage(practitioner, afterCare ? "After Care" : "Treatment", result);
      const profile = await api().medical.getActorProfile(treatment.patientActorUuid);
      const practitionerProfile = practitioner.uuid === profile.actorUuid
        ? profile
        : await api().medical.getActorProfile(practitioner.uuid);
      const evidenceActorUuids = [...new Set(treatment.modifierEvidence
        .map((entry) => entry.actorUuid)
        .filter((uuid): uuid is string => Boolean(uuid))
        .filter((uuid) => uuid !== profile.actorUuid && uuid !== practitionerProfile.actorUuid))];
      const evidenceActorProfiles = await Promise.all(evidenceActorUuids.map((uuid) =>
        api().medical.getActorProfile(uuid)));
      const evidenceItems = (await Promise.all(treatment.modifierEvidence
        .map((entry) => entry.itemUuid)
        .filter((uuid): uuid is string => Boolean(uuid))
        .map((uuid) => fromUuid(uuid)))).filter((item): item is FoundryItemDocument =>
          Boolean(item?.documentName === "Item"));
      const resolution = await api().commands.execute(afterCare
        ? { type: "medical.treatment.afterCare.resolve", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
          expectedActorRevisions: medicalActorExpectations(profile, practitionerProfile, ...evidenceActorProfiles),
          expectedItemRevisions: [
            { itemUuid: treatment.injuryItemUuid, revision: treatment.injuryRevision },
            ...profile.diseases.map((disease: any) => ({
              itemUuid: String(disease.itemUuid), revision: Number(disease.revision ?? 0),
            })),
            ...evidenceItems.map((item) => ({ itemUuid: item.uuid, revision: Number(item.system.revision ?? 0) })),
          ],
          caseId: treatment.caseId, checkReceiptUuid: message.uuid, practitionerActorUuid: practitioner.uuid }
        : { type: "medical.treatment.primary.resolve", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
          expectedActorRevisions: medicalActorExpectations(profile, practitionerProfile, ...evidenceActorProfiles),
          expectedItemRevisions: [
            { itemUuid: treatment.injuryItemUuid, revision: treatment.injuryRevision },
            ...(treatment.toolItemUuid ? [{ itemUuid: treatment.toolItemUuid, revision: treatment.toolRevision ?? 0 }] : []),
            ...evidenceItems.map((item) => ({ itemUuid: item.uuid, revision: Number(item.system.revision ?? 0) })),
          ],
          caseId: treatment.caseId, checkReceiptUuid: message.uuid });
      await report(resolution);
      onComplete?.();
    }, initialModifiers);
}

async function createMedicalCheckMessage(
  actor: FoundryActorDocument, labelText: string, result: Readonly<Record<string, unknown>>,
): Promise<FoundryChatMessageDocument> {
  return await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<article class="witch-iron chat-card check-card"><header><strong>${escapeHtml(labelText)} Check</strong></header><p>Hits: <strong>${Number((result as any).hits)}</strong></p></article>`,
    flags: { "witch-iron": { type: "check", result: structuredClone(result) } },
  }) as FoundryChatMessageDocument;
}

function medicalActorExpectations(...profiles: readonly import("@witch-iron/contracts").MedicalActorProfile[]) {
  return [...new Map(profiles.map((profile) => [profile.actorUuid, {
    actorUuid: profile.actorUuid, effectRevision: profile.effectRevision, inventoryRevision: profile.inventoryRevision,
  }])).values()];
}

function medicalItemRevision(profile: import("@witch-iron/contracts").MedicalActorProfile, itemUuid: string): number {
  const item = [
    ...profile.injuries, ...profile.historicalInjuries,
    ...profile.diseases, ...profile.historicalDiseases,
  ].find((entry: any) => entry.itemUuid === itemUuid) as any;
  if (!item) throw new Error(`Medical Item is no longer visible: ${itemUuid}`);
  return Number(item.revision ?? 0);
}

async function toggleEquipped(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const itemId = target.dataset.itemId;
  if (!itemId) return ui.notifications.error("The embedded Item could not be found.");
  await reportInventoryCommand({
    type: "inventory.equip",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: (this.actor.system.inventory as { revision?: number } | undefined)?.revision ?? 0,
    itemId,
    equipped: target.dataset.equipped !== "true",
  });
}

async function inventoryMove(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  const itemId = target.dataset.itemId;
  if (!itemId) return;
  await reportInventoryCommand({ type: "inventory.move", commandId: createCommandId(), actorUuid: this.actor.uuid,
    expectedRevision: (this.actor.system.inventory as { revision?: number } | undefined)?.revision ?? 0, itemId, location: target.dataset.location === "stored" ? "stored" : "carried" });
}

async function inventoryInstantAccess(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  const itemId = target.dataset.itemId;
  if (!itemId) return;
  await reportInventoryCommand({ type: "inventory.instantAccess", commandId: createCommandId(), actorUuid: this.actor.uuid,
    expectedRevision: (this.actor.system.inventory as { revision?: number } | undefined)?.revision ?? 0, itemId, enabled: target.dataset.enabled !== "true" });
}

function openCatalog(this: WitchIronActorSheet): void { openTrappingsCatalog(this.actor.uuid); }
function openShop(this: WitchIronActorSheet): void { openTrappingsShop(this.actor.uuid); }

async function startAttack(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const weaponItemId = target.dataset.itemId;
  if (!weaponItemId) return ui.notifications.error("Choose a Weapon from the equipment list.");
  await startAttackWithWeapon(this.actor, weaponItemId);
}

async function configureMob(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only a GM may configure a Mob.");
  const root = target.closest<HTMLElement>("[data-mob-controls]");
  const steelStatId = (root?.querySelector<HTMLSelectElement>("[data-mob-steel]")?.value || "score") as ActorCheckStatId;
  const current = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  const isInitialSetup = !current.enabled;
  const bodies = isInitialSetup
    ? Number(root?.querySelector<HTMLInputElement>("[data-mob-bodies]")?.value ?? 0)
    : current.bodies;
  const maximum = isInitialSetup
    ? Number(root?.querySelector<HTMLInputElement>("[data-mob-maximum]")?.value ?? bodies)
    : current.maximumBodies ?? current.bodies;
  await report(await api().commands.execute({
    type: "mob.configure",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: current.revision,
    enabled: true,
    bodies,
    maximumBodies: maximum,
    steelStatId,
    origin: { sourceType: "manual" },
  }));
}

async function correctMobBodies(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only a GM may correct Mob Bodies.");
  const root = target.closest<HTMLElement>("[data-mob-controls]");
  const bodies = Number(root?.querySelector<HTMLInputElement>("[data-mob-bodies]")?.value ?? 0);
  const maximum = Number(root?.querySelector<HTMLInputElement>("[data-mob-maximum]")?.value ?? bodies);
  const reason = await requestReason("Correct Mob Bodies", "Apply Correction");
  if (!reason) return;
  const current = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  await report(await api().commands.execute({
    type: "mob.bodies.correct",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: current.revision,
    bodies,
    maximumBodies: maximum,
    reason,
  }));
}

async function updateMobFormation(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  const root = target.closest<HTMLElement>("[data-mob-controls]");
  const current = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  const layoutId = root?.querySelector<HTMLSelectElement>("[data-mob-formation]")?.value as typeof current.formation.layoutId;
  const representativeCap = Number(root?.querySelector<HTMLInputElement>("[data-mob-representatives]")?.value ?? current.formation.representativeCap);
  await report(await api().commands.execute({
    type: "mob.formation.update",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: current.revision,
    formation: { ...current.formation, layoutId, representativeCap },
  }));
}

async function resolveMobRoutSteel(this: WitchIronActorSheet, event: PointerEvent): Promise<void> {
  event.preventDefault();
  const state = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  if (!state.steelStatId) return ui.notifications.error("Configure the Mob's Steel Check before resolving Rout.");
  const context: CheckContext = {
    actorUuid: this.actor.uuid,
    statId: state.steelStatId,
    purpose: "mob-rout-steel",
    tags: ["mental"],
  };
  openCheckBuilder(context, "Mob Steel · Rout", undefined, async (_assembled, setup) => {
    await report(await api().commands.execute({
      type: "mob.rout.choose",
      commandId: createCommandId(),
      actorUuid: this.actor.uuid,
      expectedRevision: state.revision,
      source: "mobSteel",
      rollRequest: {},
      checkSetup: setup,
    }));
  });
}

async function resolveMobRoutLeader(this: WitchIronActorSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only a GM may attest that a Leader is nearby.");
  const root = target.closest<HTMLElement>("[data-mob-controls]");
  const leaderActorUuid = root?.querySelector<HTMLInputElement>("[data-mob-leader-uuid]")?.value.trim();
  const leadershipStatId = root?.querySelector<HTMLSelectElement>("[data-mob-leader-stat]")?.value as ActorCheckStatId;
  if (!leaderActorUuid) return ui.notifications.error("Enter the nearby Leader Actor UUID.");
  const leader = await fromUuid(leaderActorUuid).catch(() => null);
  if (leader?.documentName !== "Actor") return ui.notifications.error("The nearby Leader Actor could not be found.");
  const state = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  const context: CheckContext = {
    actorUuid: leader.uuid,
    statId: leadershipStatId,
    purpose: "mob-rout-leadership",
    tags: ["mental", "social"],
  };
  openCheckBuilder(context, `${leader.name} · Leadership`, undefined, async (_assembled, setup) => {
    await report(await api().commands.execute({
      type: "mob.rout.choose",
      commandId: createCommandId(),
      actorUuid: this.actor.uuid,
      expectedRevision: state.revision,
      source: "leaderLeadership",
      rollRequest: {},
      checkSetup: setup,
      leaderAttestation: {
        leaderActorUuid: leader.uuid,
        leadershipStatId,
        note: "GM attested nearby Leader from Mob sheet.",
      },
    }));
  });
}

async function deferMobRout(this: WitchIronActorSheet, event: PointerEvent): Promise<void> {
  event.preventDefault();
  if (!game.user.isGM) return ui.notifications.error("Only a GM may defer Rout.");
  const reason = await requestReason("Defer Rout Checkpoint", "Defer");
  if (!reason?.trim()) return;
  const state = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  await report(await api().commands.execute({
    type: "mob.rout.defer",
    commandId: createCommandId(),
    actorUuid: this.actor.uuid,
    expectedRevision: state.revision,
    reason: reason.trim(),
  }));
}

async function lineSetupAllocation(this: LineSheet, event: PointerEvent): Promise<void> {
  event.preventDefault();
  const starting = LINEAGES.filter((entry) => entry.category === "starting");
  const pairs = starting.flatMap((first, index) => starting.slice(index + 1).map((second) => `<option value="${first.id}|${second.id}">${first.name} + ${second.name}</option>`)).join("");
  const userField = game.user.isGM
    ? `<label>Foundry user <select name="userId">${[...game.users].map((user) => `<option value="${escapeHtml(user.id)}">${escapeHtml(user.name)}</option>`).join("")}</select></label>`
    : `<p>Allocation for <strong>${escapeHtml(game.user.name)}</strong></p><input name="userId" type="hidden" value="${escapeHtml(game.user.id)}">`;
  const values = await requestFields("Add Starting Lineage Allocation", `${userField}<label>Starting Lineages <select name="pair" required>${pairs}</select></label><label>Public note <textarea name="note"></textarea></label>`, "Confirm Allocation");
  if (!values) return;
  const [first, second] = (values.pair ?? "").split("|") as [LineageId, LineageId];
  await report(await api().commands.execute({ type: "line.setup.addAllocation", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: Number((this.actor.system.state as any)?.revision ?? 0), userId: values.userId ?? "", lineageIds: [first, second], ...(values.note ? { note: values.note } : {}) }));
}
function lineHistoryFilter(this: LineSheet, event: PointerEvent, target: HTMLElement): void {
  event.preventDefault();
  const dashboard = target.closest<HTMLElement>("[data-line-dashboard]");
  const filter = target.dataset.historyFilter ?? "all";
  for (const row of dashboard?.querySelectorAll<HTMLElement>("[data-history-category]") ?? []) row.hidden = filter !== "all" && row.dataset.historyCategory !== filter;
  for (const button of dashboard?.querySelectorAll<HTMLElement>("[data-history-filter]") ?? []) button.setAttribute("aria-pressed", String(button.dataset.historyFilter === filter));
}
async function lineSimpleAction(this: LineSheet, event: PointerEvent, target: HTMLElement): Promise<void> {
  event.preventDefault();
  const action = target.dataset.lineAction;
  const revision = Number((this.actor.system.state as any)?.revision ?? 0);
  if (action === "setupComplete") return void await report(await api().commands.execute({ type: "line.setup.complete", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision }));
  if (action === "setupReopen") { const reason = await requestReason("Reopen Line Setup", "Reopen"); if (reason) await report(await api().commands.execute({ type: "line.setup.reopen", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, reason })); return; }
  const lineageId = target.dataset.lineageId as LineageId | undefined;
  if (action === "proposeUnlock" && lineageId) { const note = await requestReason("Propose Lineage Unlock", "Submit Proposal", "Public evidence"); if (note) await report(await api().commands.execute({ type: "line.lineage.proposeUnlock", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, lineageId, note })); return; }
  if (action === "confirmUnlock" && lineageId) { const note = await requestReason("Confirm Lineage Unlock", "Confirm", "Public attestation"); if (note) await report(await api().commands.execute({ type: "line.lineage.confirmUnlock", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, lineageId, note })); return; }
  if (action === "revokeUnlock" && lineageId) { const reason = await requestReason("Revoke Lineage Unlock", "Revoke"); if (reason) await report(await api().commands.execute({ type: "line.lineage.revokeUnlock", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, lineageId, reason })); return; }
  const projectId = target.dataset.projectId as ProjectId | undefined;
  if (action === "projectContribution" && projectId) {
    const values = await requestFields("Record Project Contribution", '<label>Reported silver paid <input name="silver" type="number" min="0" step="1" value="0" required></label><label>Public note <textarea name="note"></textarea></label><p>Payment is recorded but not automatically deducted. XP is not awarded.</p>', "Record Contribution");
    if (values) await report(await api().commands.execute({ type: "line.project.recordContribution", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, projectId, reportedSilverPaid: Number(values.silver), ...(values.note ? { note: values.note } : {}) }));
    return;
  }
  if (action === "projectCorrect" && projectId) {
    const values = await requestFields("Correct Project", '<label>Rating <input name="rating" type="number" min="0" max="10" step="1" required></label><label>Progress <input name="progress" type="number" min="0" step="1" required></label><label>Audit reason <textarea name="reason" required></textarea></label>', "Apply Correction");
    if (values) await report(await api().commands.execute({ type: "line.project.correct", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, projectId, rating: Number(values.rating), progress: Number(values.progress), reason: values.reason ?? "" }));
    return;
  }
  if (action === "addMember") {
    const values = await requestFields("Add Line Member", '<label>Name snapshot <input name="name" required></label><label>Lifecycle <select name="lifecycle"><option value="candidate">Candidate</option><option value="active">Active</option><option value="dead">Dead</option><option value="retired">Retired</option><option value="missing">Missing</option><option value="mutatedBeyondPlay">Mutated Beyond Play</option><option value="otherwiseLost">Otherwise Lost</option></select></label><label>Tier snapshot <input name="tier" type="number" min="0" max="10"></label><details class="wi-local-disclosure" data-wi-level="advanced"><summary>Advanced / Audit</summary><label>Actor UUID (optional) <input name="actorUuid"></label><label>Lineage IDs, comma separated <input name="lineages"></label></details>', "Add Member");
    if (values) await report(await api().commands.execute({ type: "line.member.add", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, displayName: values.name ?? "", lifecycle: values.lifecycle as any, ...(values.actorUuid ? { actorUuid: values.actorUuid.trim() } : {}), ...(values.lineages ? { lineageIds: values.lineages.split(",").map((value) => value.trim()).filter(Boolean) as LineageId[] } : {}), ...(values.tier ? { tier: Number(values.tier) } : {}) }));
    return;
  }
  const memberId = target.dataset.memberId;
  if (action === "transitionMember" && memberId) {
    const values = await requestFields("Transition Line Member", '<label>Lifecycle <select name="lifecycle"><option value="active">Active</option><option value="dead">Dead</option><option value="retired">Retired</option><option value="missing">Missing</option><option value="mutatedBeyondPlay">Mutated Beyond Play</option><option value="otherwiseLost">Otherwise Lost</option></select></label><label>Audit reason <textarea name="reason" required></textarea></label>', "Transition");
    if (values) await report(await api().commands.execute({ type: "line.member.transition", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, memberId, lifecycle: values.lifecycle as any, reason: values.reason ?? "" }));
    return;
  }
  if (action === "setMemberTitle" && memberId) {
    const values = await requestFields("Book of Bones Title", '<label>Title <input name="title" required></label>', "Record Title");
    if (values) await report(await api().commands.execute({ type: "line.member.setTitle", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, memberId, title: values.title ?? "" }));
    return;
  }
  if (action === "registerElder" && memberId) {
    const values = await requestFields("Register Living Elder", '<label>Tier snapshot <input name="tier" type="number" min="1" max="10" step="1" required></label><label>Start Year (optional) <input name="year" type="number" min="0" step="1"></label>', "Register Elder");
    if (values) await report(await api().commands.execute({ type: "line.elder.register", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, memberId, tier: Number(values.tier), ...(values.year ? { startYear: Number(values.year) } : {}) }));
    return;
  }
  if (action === "addRelationship") {
    const members = ((this.actor.system.state as any)?.members ?? []) as Array<{ memberId: string; displayName: string }>;
    const pairs = members.flatMap((from) => members.filter((to) => to.memberId !== from.memberId).map((to) => `<option value="${escapeHtml(from.memberId)}|${escapeHtml(to.memberId)}">${escapeHtml(from.displayName)} → ${escapeHtml(to.displayName)}</option>`)).join("");
    const values = await requestFields("Add Family Relationship", `<label>Members <select name="pair" required>${pairs}</select></label><label>Kind <select name="kind"><option>parent</option><option>child</option><option>sibling</option><option>cousin</option><option>spouse</option><option>adoptive</option><option>unknownBlood</option><option>other</option></select></label><label>Note <textarea name="note"></textarea></label>`, "Add Relationship");
    const [from, to] = (values?.pair ?? "").split("|");
    if (values) await report(await api().commands.execute({ type: "line.relationship.add", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, fromMemberId: from ?? "", toMemberId: to ?? "", kind: values.kind as any, ...(values.note ? { note: values.note } : {}) }));
    return;
  }
  const relationshipId = target.dataset.relationshipId;
  if (action === "correctRelationship" && relationshipId) {
    const members = ((this.actor.system.state as any)?.members ?? []) as Array<{ memberId: string; displayName: string }>;
    const pairs = members.flatMap((from) => members.filter((to) => to.memberId !== from.memberId).map((to) => `<option value="${escapeHtml(from.memberId)}|${escapeHtml(to.memberId)}">${escapeHtml(from.displayName)} → ${escapeHtml(to.displayName)}</option>`)).join("");
    const values = await requestFields("Correct Family Relationship", `<label>Members <select name="pair" required>${pairs}</select></label><label>Kind <select name="kind"><option>parent</option><option>child</option><option>sibling</option><option>cousin</option><option>spouse</option><option>adoptive</option><option>unknownBlood</option><option>other</option></select></label><label>Audit reason <textarea name="reason" required></textarea></label>`, "Correct Relationship");
    const [from, to] = (values?.pair ?? "").split("|");
    if (values) await report(await api().commands.execute({ type: "line.relationship.correct", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, relationshipId, fromMemberId: from ?? "", toMemberId: to ?? "", kind: values.kind as any, reason: values.reason ?? "" }));
    return;
  }
  const elderId = target.dataset.elderId;
  if (action === "useElder" && elderId) {
    const values = await requestFields("Record Annual Elder Contact", '<label>Purpose (optional) <textarea name="purpose"></textarea></label><p>This records the Line-wide annual entitlement. It does not resolve a Contact Check.</p>', "Record Use");
    if (values) await report(await api().commands.execute({ type: "line.elder.recordAnnualUse", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, elderId, ...(values.purpose ? { purpose: values.purpose } : {}) }));
    return;
  }
  if (action === "transitionElder" && elderId) {
    const values = await requestFields("Transition Elder", '<label>Status <select name="status"><option>dead</option><option>missing</option><option>sacrificed</option><option>otherwiseLost</option><option>living</option></select></label><label>End Year (optional) <input name="year" type="number" min="0" step="1"></label><label>Audit reason <textarea name="reason" required></textarea></label>', "Apply Transition");
    if (values) await report(await api().commands.execute({ type: "line.elder.transition", commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, elderId, status: values.status as any, ...(values.year ? { endYear: Number(values.year) } : {}), reason: values.reason ?? "" }));
    return;
  }
  if (action === "previewBackfill") {
    const root = target.closest<HTMLElement>("[data-backfill-preview]");
    const first = root?.querySelector<HTMLSelectElement>("[data-lineage-a]")?.value as LineageId;
    const second = root?.querySelector<HTMLSelectElement>("[data-lineage-b]")?.value as LineageId;
    try {
      const cap = await api().lines.previewBackfill(this.actor.uuid, [first, second]);
      await requestFields("Backfill Preview", `<p><strong>${cap === null ? "Backfill unavailable for Distant Blood." : `Maximum Backfill Tier: ${cap}`}</strong></p><p>Preview only—no XP, Tier, or Age is assigned.</p>`, "Close");
    } catch (error) { ui.notifications.error(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (action === "correctHeirs" || action === "correctLegacy") {
    const max = action === "correctHeirs" ? ' max="5"' : "";
    const values = await requestFields(action === "correctHeirs" ? "Correct Heirs" : "Correct Legacy", `<label>New value <input name="value" type="number" min="0"${max} step="1" required></label><label>Audit reason <textarea name="reason" required></textarea></label>`, "Apply Correction");
    if (!values) return;
    const common = { commandId: createCommandId(), lineActorUuid: this.actor.uuid, expectedRevision: revision, reason: values.reason ?? "" };
    await report(await api().commands.execute(action === "correctHeirs" ? { type: "line.heirs.correct", ...common, heirs: Number(values.value) } : { type: "line.legacy.correct", ...common, legacy: Number(values.value) }));
  }
}

abstract class WitchIronActorSheet extends ActorSheetBase {
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "actor-sheet"],
    position: { width: 1080, height: 760 },
    window: { resizable: true },
    tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
    actions: {
      rollStat,
      updateNeed: updateNeedFromSheet,
      applyCondition: applyConditionFromSheet,
      reduceCondition: reduceConditionFromSheet,
      openItem,
      createItem,
      toggleEquipped,
      inventoryMove,
      inventoryInstantAccess,
      openCatalog,
      castPower: castPowerFromSheet,
      openSpontaneousBuilder: openSpontaneousBuilderFromSheet,
      openPrecedentBrowser: openPrecedentBrowserFromSheet,
      useLodestoneChunk: useLodestoneChunkFromSheet,
      createCastingProvider: createCastingProviderFromSheet,
      proposeMemorization: proposeMemorizationFromSheet,
      approveMemorization: approveMemorizationFromSheet,
      openAlchemyWorkspace: openAlchemyWorkspaceFromSheet,
      useAlchemy: useAlchemyFromSheet,
      openShop,
      startAttack,
      startMedicalTreatment,
      continueMedicalTreatment,
      continuePrimaryMedicalTreatment,
      cancelMedicalTreatment,
      attestMedicalTreatment,
      ruleMedicalTreatment,
      recoverMedicalTreatment,
      applyDiseaseTreatment,
      resolveDiseaseNight,
      careForCondition,
      proposeTraumaRecovery,
      configureMob,
      correctMobBodies,
      updateMobFormation,
      resolveMobRoutSteel,
      resolveMobRoutLeader,
      deferMobRout,
      openMonsterInspect(this: WitchIronActorSheet) { openMonsterQuickInspect(this.actor); },
    },
  };

  static TABS = {
    sheet: {
      tabs: [
        { id: "overview", icon: "fa-solid fa-user", label: "Overview" },
        { id: "equipment", icon: "fa-solid fa-shield-halved", label: "Combat & Equipment" },
        { id: "medicine", icon: "fa-solid fa-kit-medical", label: "Medicine" },
        { id: "casting", icon: "fa-solid fa-wand-sparkles", label: "Magick & Faith" },
        { id: "alchemy", icon: "fa-solid fa-flask-vial", label: "Alchemy" },
      ],
      initial: "overview",
    },
  };

  _onRender(context: unknown, options: unknown): void {
    (ActorSheetBase.prototype as unknown as { _onRender(context: unknown, options: unknown): void })
      ._onRender.call(this, context, options);
    // Quick Inspect is an intentionally permission-safe read-only projection.
    // Foundry disables controls on non-editable document forms, so explicitly
    // restore only this non-mutating action for observers.
    requestAnimationFrame(() => {
      const element = (this as unknown as { element: HTMLElement }).element;
      bindContextualConditionLocations(element);
      const activateInspector = (task: string) => {
        for (const panel of element.querySelectorAll<HTMLElement>("[data-inspector-task]")) panel.hidden = panel.dataset.inspectorTask !== task;
      };
      const activeTab = element.querySelector<HTMLElement>('[data-action="tab"][aria-pressed="true"], [data-action="tab"].active, [data-tab].active');
      activateInspector(activeTab?.dataset.tab ?? "overview");
      element.querySelector(".wi-task-nav")?.addEventListener("click", (event) => {
        const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]")?.dataset.tab;
        if (tab) activateInspector(tab);
      });
      element
        .querySelectorAll<HTMLButtonElement>('[data-action="openMonsterInspect"]')
        .forEach((button: HTMLButtonElement) => { button.disabled = false; });
    });
  }

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    const profile = buildActorCombatProfile(this.actor);
    const inventory = this.actor.isOwner || game.user.isGM || this.actor.testUserPermission?.(game.user, "OWNER") === true
      ? await api().inventory.get(this.actor.uuid)
      : buildActorInventoryProjection(this.actor, { id: game.user.id, isGM: game.user.isGM });
    const weapons = profile.weapons.map((item) => ({
      ...item,
      configured: item.configurationStatus === "configured",
      needsConfiguration: item.configurationStatus !== "configured",
      usableForAttack: (item.weaponUse.shotCapacity === 0 || item.weaponUse.loadedShots > 0)
        && item.weaponUse.reloadAttacksSpent === 0
        && item.weaponUse.readyAttacksSpent >= item.weaponUse.readyAttacksRequired,
    }));
    const armor = profile.armor.map((item) => ({
      ...item,
      coverageLabel: item.coveredLocations.map((location) => label(location)).join(", ") || "None",
      effectiveArmorLabel: item.coveredLocations.map((location) =>
        `${label(location)} ${item.effectiveArmorByLocation[location]}`
      ).join("; ") || "—",
      wearLabel: item.coveredLocations.map((location) =>
        `${label(location)} ${item.wearStateByLocation[location].current}/${item.wearStateByLocation[location].maximum}`
      ).join("; ") || "—",
    }));
    const configurationIssueCount = [...weapons, ...armor].filter((item) => item.configurationStatus !== "configured").length
      + inventory.warnings.length;
    const ratedConditions = (this.actor.system.conditions ?? []).filter((condition) => condition.rating > 0);
    const equippedWeapon = weapons.find((item) => item.equipped);
    const injuryCount = profile.injuries.length;
    const diseaseCount = [...this.actor.items].filter((item) => item.type === "disease" && item.system.state === "active").length;
    const medicalProfile = await api().medical.getActorProfile(this.actor.uuid);
    const castingProfile = buildCastingProfile(this.actor);
    let alchemy: Awaited<ReturnType<WitchIronSystemApi["crafting"]["getActorAlchemy"]>> | undefined;
    try { alchemy = await api().crafting.getActorAlchemy(this.actor.uuid); } catch { /* permission-safe */ }
    const memorizationPolicy = castingMemorizationPolicy(this.actor);
    const castingMemorizationByPower = new Map(castingProfile.state.memorizedPowers.filter((entry) => entry.status === "proposed" || entry.status === "approved").map((entry) => [entry.powerId, entry]));
    const castingTalentIds = new Set([...this.actor.items].filter((item) => item.type === "talent").map((item) => String(item.system.canonicalId ?? item.system.talentId ?? "")));
    const powerItems = [...this.actor.items].filter((item) => item.type === "spell" || item.type === "miracle").map((item) => {
      const power = item.system as import("@witch-iron/contracts").PowerItemDataV1;
      const memorization = power.canonicalId ? castingMemorizationByPower.get(power.canonicalId) : undefined;
      const learned = Boolean(power.canonicalId && castingProfile.state.learnedPowers.some((entry) => entry.powerId === power.canonicalId));
      return { id: item.id, uuid: item.uuid, name: item.name, kind: power.kind, powerId: power.canonicalId, castingHits: power.castingHits, affiliationLabel: castingAffiliationLabel(power.windId ?? power.faceId), configured: power.configurationStatus === "configured", available: (game.user.isGM || learned) && canCastListedPower(this.actor, power), learned, memorization: memorization ? { ...memorization, statusLabel: castingDisplayLabel(memorization.status) } : undefined, canProposeMemorization: learned && !memorization && !(power.kind === "miracle" && memorizationPolicy.blocksAllMiracles), canApproveMemorization: game.user.isGM && memorization?.status === "proposed" };
    });
    const medicine = {
      ...medicalProfile,
      injuries: medicalProfile.injuries.map((item: any) => ({
        ...item,
        treatmentRequirementLabel: medicalLabel(item.canonicalTreatment?.requirement),
        treatmentPhaseLabel: medicalLabel(item.treatmentPhase),
      })),
      historicalInjuries: medicalProfile.historicalInjuries.map((item: any) => ({
        ...item,
        treatmentRequirementLabel: medicalLabel(item.canonicalTreatment?.requirement),
        treatmentPhaseLabel: medicalLabel(item.treatmentPhase),
      })),
      diseases: medicalProfile.diseases.map((item: any) => ({ ...item, stateLabel: medicalLabel(item.state) })),
      historicalDiseases: medicalProfile.historicalDiseases.map((item: any) => ({ ...item, stateLabel: medicalLabel(item.state) })),
      conditions: medicalProfile.conditions.map((item: any) => ({ ...item, label: label(item.id) })),
      activeTreatmentCases: medicalProfile.activeTreatmentCases.map((item: any) => ({
        ...item,
        kindLabel: medicalLabel(item.kind),
        phaseLabel: medicalLabel(item.phase),
      })),
    };
    let survival: import("@witch-iron/contracts").ActorSurvivalStateV1 | undefined;
    try { survival = await api().needs.get(this.actor.uuid) as import("@witch-iron/contracts").ActorSurvivalStateV1; } catch { /* permission-safe */ }
    const survivalNeeds = survival ? Object.values(survival.needs).map((entry) => ({
      ...entry,
      label: label(entry.needId),
      stageLabel: NEED_STAGE_REGISTRY.find((stage) => stage.needId === entry.needId && stage.rank === entry.currentStage)?.label ?? "Fulfilled",
      canAdvance: entry.currentStage < 3,
      canFulfill: entry.currentStage > 0,
      canReset: game.user.isGM && entry.currentStage > 0,
    })) : [];
    return {
      ...context,
      actor: this.actor,
      system: this.actor.system,
      editable: this.isEditable,
      conditions: (this.actor.system.conditions ?? []).map((condition) => ({
        ...condition,
        label: label(condition.id),
        locationLabel: condition.location ? label(condition.location) : "",
      })),
      conditionOptions: RATED_CONDITION_IDS.map((id) => ({ id, label: label(id) })),
      hitLocations: HIT_LOCATIONS.map((id) => ({ id, label: label(id) })),
      combatSummary: {
        conditionLabel: ratedConditions.map((condition) => `${label(condition.id)} ${condition.rating}${condition.location ? ` · ${label(condition.location)}` : ""}`).join(" · ") || "No active Conditions",
        encumbranceLabel: `${inventory.carriedEncumbrance} / ${inventory.capacity}`,
        weaponLabel: equippedWeapon ? `${equippedWeapon.name} · ${equippedWeapon.usableForAttack ? "Ready" : "Needs attention"}` : "No Weapon equipped",
        armorLabel: armor.some((item) => item.equipped) ? `${armor.filter((item) => item.equipped).length} Armor equipped` : "No Armor equipped",
      },
      urgentSummary: {
        injuryCount,
        diseaseCount,
        conditionCount: ratedConditions.length,
        overCapacity: inventory.overCapacity,
        hasAlerts: Boolean(ratedConditions.length || injuryCount || diseaseCount || inventory.overCapacity),
      },
      equipment: {
        inventory,
        weapons,
        armor,
        injuries: profile.injuries.map((item) => ({
          ...item,
          locationLabel: item.specificLocationLabel || label(item.generalLocation),
        })),
        ambiguousWeaponItemIds: profile.ambiguousWeaponItemIds,
        equippedWeapons: profile.equippedWeapons,
        ammunition: inventory.groups.carried.filter((item) => item.type === "ammunition"),
        concoctions: inventory.groups.carried.filter((item) => item.type === "concoction"),
        trappings: inventory.groups.carried.filter((item) => item.type === "trapping"),
        readyAccess: inventory.groups.carried.filter((item) => item.data.instantAccess),
        carried: inventory.groups.carried.filter((item) => !item.data.instantAccess),
        stored: inventory.groups.stored,
        configurationIssueCount,
      },
      medicine,
      survival,
      survivalNeeds,
      medicalGm: game.user.isGM,
      casting: {
        profile: castingProfile,
        magick: castingProfile.magick,
        faith: castingProfile.faith,
        affinities: castingProfile.state.affinities.map(castingAffiliationLabel),
        devotions: castingProfile.state.devotions.map(castingAffiliationLabel),
        spells: powerItems.filter((item) => item.kind === "spell"),
        miracles: powerItems.filter((item) => item.kind === "miracle"),
        isNpc: this.actor.type === "npc",
        lodestoneChunks: [...this.actor.items].filter((item) => item.system.catalogId === "trapping.lodestone-chunk" && item.system.inventoryLocation === "carried" && Number(item.system.quantity ?? 0) > 0).length,
        hasAnointment: castingTalentIds.has("talent.anointment"),
        hasCircleOfPower: castingTalentIds.has("talent.circle-of-power"),
        memorizationPolicy,
        activeEffects: castingProfile.state.activeEffects.filter((entry) => entry.status === "active").map((entry) => ({ ...entry, effectLabel: castingTimedEffectLabel(entry.effectNodeId) })),
        activeRerollProviders: castingProfile.state.rerollProviders.filter((entry) => entry.usesRemaining > 0 && (entry.remainingRounds === undefined || entry.remainingRounds > 0)).map((provider) => ({
          ...provider,
          providerLabel: provider.providerKind === "circleOfPower" ? "Circle of Power" : "Anointment",
        })),
      },
      alchemy: alchemy ? {
        ...alchemy,
        activeWork: alchemy.activeWork.map((entry) => ({ ...entry, statusLabel: alchemyStatusLabel(entry.status), progressPercent: entry.workRequiredWeeks ? Math.round(100 * entry.workCompletedWeeks / entry.workRequiredWeeks) : 0 })),
        activeUses: alchemy.activeUses.map((entry) => ({ ...entry, statusLabel: alchemyStatusLabel(entry.status) })),
        recipes: alchemy.recipes.map((entry) => ({ ...entry, statusLabel: alchemyStatusLabel(entry.status) })),
      } : undefined,
      inspectorWeapon: equippedWeapon,
    };
  }

  async _preparePartContext(
    partId: string,
    context: Record<string, any>,
    options: Record<string, unknown>,
  ): Promise<Record<string, any>> {
    const partContext = await super._preparePartContext(partId, context, options);
    if (partId in (partContext.tabs ?? {})) partContext.tab = partContext.tabs[partId];
    if (partId === "tabs") partContext.tabClasses = "wi-sheet-tabs wi-task-nav";
    if (partId === "inspector") {
      const tabs = Array.isArray(partContext.tabs) ? partContext.tabs : Object.values(partContext.tabs ?? {});
      partContext.activeInspectorTask = (tabs as Array<{ id?: string; active?: boolean }>)
        .find((tab) => tab.active)?.id ?? "overview";
    }
    return partContext;
  }
}

export class DescendantSheet extends WitchIronActorSheet {
  static PARTS = {
    identity: { template: "systems/witch-iron/templates/actor/parts/identity.hbs" },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    overview: { template: "systems/witch-iron/templates/actor/descendant.hbs", scrollable: [""] },
    equipment: { template: "systems/witch-iron/templates/actor/parts/equipment.hbs", scrollable: [""] },
    medicine: { template: "systems/witch-iron/templates/actor/parts/medicine.hbs", scrollable: [""] },
    casting: { template: "systems/witch-iron/templates/actor/parts/casting.hbs", scrollable: [""] },
    alchemy: { template: "systems/witch-iron/templates/actor/parts/alchemy.hbs", scrollable: [""] },
    inspector: { template: "systems/witch-iron/templates/actor/parts/context-inspector.hbs", scrollable: [""] },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options) as Record<string, any>;
    return {
      ...context,
      isDescendant: true,
      displaySpeed: context.equipment.inventory.effectiveSpeed ?? this.actor.system.speed,
      speedOverriddenByEncumbrance: context.equipment.inventory.overCapacity,
      abilities: ABILITY_IDS.map((id) => ({
        id,
        label: label(id),
        value: this.actor.system.abilities?.[id]?.value ?? 0,
        bonus: this.actor.system.abilities?.[id]?.bonus ?? 0,
      })),
    };
  }
}

export class NpcSheet extends WitchIronActorSheet {
  static PARTS = {
    identity: { template: "systems/witch-iron/templates/actor/parts/identity.hbs" },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    overview: { template: "systems/witch-iron/templates/actor/npc.hbs", scrollable: [""] },
    equipment: { template: "systems/witch-iron/templates/actor/parts/equipment.hbs", scrollable: [""] },
    medicine: { template: "systems/witch-iron/templates/actor/parts/medicine.hbs", scrollable: [""] },
    casting: { template: "systems/witch-iron/templates/actor/parts/casting.hbs", scrollable: [""] },
    alchemy: { template: "systems/witch-iron/templates/actor/parts/alchemy.hbs", scrollable: [""] },
    inspector: { template: "systems/witch-iron/templates/actor/parts/context-inspector.hbs", scrollable: [""] },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    const profile = normalizeCombatInstinctProfile(this.actor.system.combatInstincts);
    const mob = buildMobProjection(this.actor, { id: game.user.id, isGM: game.user.isGM });
    const mobState = normalizeMobState(this.actor.system.mob, this.actor.uuid);
    const choices = combatInstinctChoices();
    const optionsFor = (values: readonly string[], selected: string) => values.map((value) => ({ value, label: label(value), selected: value === selected }));
    return { ...context, combatInstincts: profile, canConfigureCombatInstincts: game.user.isGM,
      mob,
      mobSteelConfigured: Boolean(mobState.steelStatId),
      mobFormationOptions: ["cluster", "line", "column", "wedge", "ring", "custom"].map((value) => ({ value, label: label(value), selected: mob.formation.layoutId === value })),
      instinctChoices: {
        executionModes: optionsFor(choices.executionModes, profile.executionMode),
        locationPolicies: optionsFor(choices.locationPolicies, profile.locationPolicy),
        coverModes: optionsFor(choices.coverModes, profile.coverPolicy.mode),
        offensiveGoals: optionsFor(choices.wearGoals, profile.battleWearPolicy.offensiveGoal),
        defensiveGoals: optionsFor(choices.wearGoals, profile.battleWearPolicy.defensiveGoal),
      },
      instinctTieBreakerRows: [0, 1, 2].map((index) => {
        const selected = profile.locationTieBreakers[index] ?? choices.tieBreakers[index]!;
        return { index, label: `Tie-break ${index + 1}`, options: optionsFor(choices.tieBreakers, selected) };
      }),
      instinctCoverLocations: HIT_LOCATIONS.map((id) => ({ id, label: label(id), covered: profile.coverPolicy.locations[id] })),
      worldAutoCommitAllowed: game.settings.get("witch-iron", "combatInstinctAutoCommit") === true,
    };
  }
}

export class LineSheet extends ActorSheetBase {
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "actor-sheet", "line-sheet"], position: { width: 1080, height: 780 }, tag: "form",
    window: { resizable: true },
    form: { closeOnSubmit: false, submitOnChange: false },
    actions: { lineSetupAllocation, lineSimpleAction, lineHistoryFilter },
  };
  static PARTS = { dashboard: { template: "systems/witch-iron/templates/actor/line.hbs", scrollable: [".wi-line-body"] } };
  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    const dashboard = await api().lines.getDashboard(this.actor.uuid);
    const confirmed = new Set(dashboard.unlockedLineageIds);
    const proposals = new Set(dashboard.state.unlockedLineages.filter((entry) => entry.status === "proposed").map((entry) => entry.lineageId));
    const memberNames = new Map(dashboard.state.members.map((entry) => [entry.memberId, entry.displayName]));
    const registeredElderMembers = new Set(dashboard.state.elders.map((entry) => entry.memberId));
    const allocationRows = dashboard.state.setup.allocations.map((entry) => ({
      ...entry,
      userName: game.users.get(entry.userId)?.name ?? "Unknown user",
      lineageNames: entry.lineageIds.map((lineageId) => LINEAGES.find((candidate) => candidate.id === lineageId)?.name ?? lineageId).join(" + "),
    }));
    const memberRows = dashboard.state.members.map((entry) => ({
      ...entry,
      canRegisterElder: game.user.isGM && entry.lifecycle === "retired" && !registeredElderMembers.has(entry.memberId),
    }));
    const relationshipRows = dashboard.state.relationships.map((entry) => ({
      ...entry,
      fromName: memberNames.get(entry.fromMemberId) ?? "Unknown member",
      toName: memberNames.get(entry.toMemberId) ?? "Unknown member",
    }));
    const elderRows = dashboard.state.elders.map((entry) => {
      const annualUse = dashboard.state.annualElderUses.find((use) => use.elderId === entry.elderId && use.year === dashboard.campaign.year);
      const available = entry.status === "living" && dashboard.campaign.year !== null && dashboard.elderEntitlement.existingUse === undefined;
      return {
        ...entry,
        quality: elderContactQuality(entry.tier),
        annualUse,
        availabilityLabel: annualUse
          ? `Used Year ${annualUse.year}`
          : available ? `Available Year ${dashboard.campaign.year}` : "Unavailable",
        canUse: dashboard.legalActions.find((action) => action.type === "line.elder.recordAnnualUse")?.enabled === true && available,
      };
    });
    const historyRows = dashboard.state.events.map((entry) => ({
      ...entry,
      userName: game.users.get(entry.userId)?.name ?? "Unknown user",
      category: entry.type.includes(".project") || entry.type.includes(".heirs") || entry.type.includes(".legacy")
        ? "resources"
        : entry.type.includes(".member") || entry.type.includes(".relationship") || entry.type.includes(".elder")
          ? "members"
          : "content",
    }));
    return {
      ...context, actor: this.actor, dashboard, isGm: game.user.isGM,
      ownerUsers: dashboard.state.ownerUserIds.map((userId) => ({ userId, name: game.users.get(userId)?.name ?? userId })),
      allocationRows, memberRows, relationshipRows, elderRows, historyRows,
      canContribute: dashboard.legalActions.find((entry) => entry.type === "line.project.recordContribution")?.enabled === true,
      canAllocate: dashboard.legalActions.find((entry) => entry.type === "line.setup.addAllocation")?.enabled === true,
      canOwnerAct: dashboard.legalActions.find((entry) => entry.type === "line.lineage.proposeUnlock")?.enabled === true,
      unlockedLineageOptions: LINEAGES.filter((entry) => confirmed.has(entry.id)),
      setupComplete: dashboard.state.setup.status === "complete",
      lineages: LINEAGES.map((entry) => ({ ...entry, unlocked: confirmed.has(entry.id), proposed: proposals.has(entry.id), locked: !confirmed.has(entry.id), projectName: dashboard.projects.find((project) => project.lineageId === entry.id)?.name ?? "" })),
      activeMember: dashboard.state.members.find((entry) => entry.lifecycle === "active"),
      livingElderCount: dashboard.state.elders.filter((entry) => entry.status === "living").length,
    };
  }
}

export function registerActorSheets(): void {
  foundry.documents.collections.Actors.registerSheet("witch-iron", DescendantSheet, {
    types: ["descendant"],
    makeDefault: true,
    label: "Witch Iron Descendant",
  });
  foundry.documents.collections.Actors.registerSheet("witch-iron", NpcSheet, {
    types: ["npc"],
    makeDefault: true,
    label: "Witch Iron NPC",
  });
  foundry.documents.collections.Actors.registerSheet("witch-iron", LineSheet, {
    types: ["line"], makeDefault: true, label: "Witch Iron Line Dashboard",
  });
}
