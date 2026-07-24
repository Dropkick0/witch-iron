import {
  ABILITY_IDS,
  RATED_CONDITION_IDS,
  type ActorCheckStatId,
  type HitLocation,
  type RatedConditionId,
  type WitchIronSystemApi,
  type CheckContext,
  type LineageId,
  type ProjectId,
} from "@witch-iron/contracts";
import { buildActorCombatProfile } from "../combat-profile.ts";
import { openCheckBuilder } from "../check-builder-dialog.ts";
import { createCommandId } from "../ids.ts";
import { combatInstinctChoices, normalizeCombatInstinctProfile } from "../combat-instincts.ts";
import { buildMobProjection, normalizeMobState } from "../mob-state.ts";
import { LINEAGES, elderContactQuality } from "@witch-iron/rules";
import { openTrappingsCatalog } from "../trappings-catalog-app.ts";
import { openTrappingsShop } from "../commerce-app.ts";
import { buildActorInventoryProjection } from "../inventory-state.ts";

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

const LABELS: Record<string, string> = {
  leftArm: "Left Arm",
  rightArm: "Right Arm",
  leftLeg: "Left Leg",
  rightLeg: "Right Leg",
};

function label(id: string): string {
  return LABELS[id] ?? `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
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
  if (!result.ok) ui.notifications.error(result.error ?? "The Witch Iron command failed.");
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
    window: { title },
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
  const value = await DialogV2.wait({
    window: { title }, content,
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
  const locationValue = row?.querySelector<HTMLSelectElement>("[data-condition-location]")?.value;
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

async function createItem(
  this: WitchIronActorSheet,
  event: PointerEvent,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  const type = target.dataset.itemType;
  if (!type || !["weapon", "armor", "injury"].includes(type)) {
    return ui.notifications.error("Choose a supported Item type.");
  }
  const item = await Item.create({ name: `New ${label(type)}`, type }, { parent: this.actor });
  item.sheet.render(true);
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
  const weapon = weaponItemId ? this.actor.items.get(weaponItemId) : undefined;
  if (!weapon || weapon.type !== "weapon") return ui.notifications.error("Choose a Weapon from the equipment list.");
  if (weapon.system.equipped !== true) return ui.notifications.error("Equip this Weapon before attacking with it.");
  if (weapon.system.configurationStatus !== "configured") return ui.notifications.error(`${weapon.name} needs its Attack Type and Attack Check confirmed before use.`);
  const attackMode = weapon.system.attackMode;
  const statId = weapon.system.checkStatId as ActorCheckStatId;
  const targets = [...game.user.targets].map((token) => token.actor).filter(Boolean) as FoundryActorDocument[];
  if (targets.length !== 1) return ui.notifications.error("Target exactly one token with an Actor before attacking.");
  const opposition = targets[0]!;
  if (opposition.uuid === this.actor.uuid) return ui.notifications.error("An Actor cannot attack itself.");
  if (statId === "score" ? this.actor.system.stats?.score === undefined : this.actor.system.abilities?.[statId]?.value === undefined) return ui.notifications.error(`${weapon.name} uses ${label(statId)}, which this Actor does not have.`);
  const mob = normalizeMobState(this.actor.system.mob, this.actor.uuid);
  if (mob.enabled) {
    await report(await api().commands.execute({
      type: "mob.attack.start",
      commandId: createCommandId(),
      mobActorUuid: this.actor.uuid,
      targetActorUuid: opposition.uuid,
      weaponItemId,
      expectedRevision: mob.revision,
    }));
    return;
  }
  const oppositionMob = normalizeMobState(opposition.system.mob, opposition.uuid);
  const context: CheckContext = { actorUuid: this.actor.uuid, statId, purpose: "combat-initiation",
    tags: ["physical", "visual", attackMode], targetActorUuid: opposition.uuid, targetIsMob: oppositionMob.enabled,
    attackMode, combatActionId: "weaponAttack", weaponItemId };
  openCheckBuilder(context, `${weapon.name} Attack`, undefined, async (_assembledContext, checkSetup) => {
    const attackManeuvers = checkSetup.selectedManeuverIds ?? [];
    await report(await api().commands.execute({ type: "combat.start", commandId: createCommandId(),
      initiatorActorUuid: this.actor.uuid, oppositionActorUuid: opposition.uuid, initiatorStatId: statId,
      attackMode, attackManeuvers: attackManeuvers as any, checkSetup,
      ...(checkSetup.calledShot ? { calledShot: checkSetup.calledShot } : {}), initiatorWeaponItemId: weaponItemId }));
  });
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
    const values = await requestFields("Add Line Member", '<label>Name snapshot <input name="name" required></label><label>Actor UUID (optional) <input name="actorUuid"></label><label>Lifecycle <select name="lifecycle"><option value="candidate">Candidate</option><option value="active">Active</option><option value="dead">Dead</option><option value="retired">Retired</option><option value="missing">Missing</option><option value="mutatedBeyondPlay">Mutated Beyond Play</option><option value="otherwiseLost">Otherwise Lost</option></select></label><label>Lineage IDs, comma separated <input name="lineages"></label><label>Tier snapshot <input name="tier" type="number" min="0" max="10"></label>', "Add Member");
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
    position: { width: 720, height: 720 },
    tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
    actions: {
      rollStat,
      applyCondition: applyConditionFromSheet,
      reduceCondition: reduceConditionFromSheet,
      openItem,
      createItem,
      toggleEquipped,
      inventoryMove,
      inventoryInstantAccess,
      openCatalog,
      openShop,
      startAttack,
      configureMob,
      correctMobBodies,
      updateMobFormation,
      resolveMobRoutSteel,
      resolveMobRoutLeader,
      deferMobRout,
    },
  };

  static TABS = {
    sheet: {
      tabs: [
        { id: "overview", icon: "fa-solid fa-user", label: "Overview" },
        { id: "equipment", icon: "fa-solid fa-shield-halved", label: "Combat & Gear" },
      ],
      initial: "overview",
    },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    const profile = buildActorCombatProfile(this.actor);
    const inventory = this.actor.isOwner || game.user.isGM || this.actor.testUserPermission?.(game.user, "OWNER") === true
      ? await api().inventory.get(this.actor.uuid)
      : buildActorInventoryProjection(this.actor, { id: game.user.id, isGM: game.user.isGM });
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
      equipment: {
        inventory,
        weapons: profile.weapons.map((item) => ({
          ...item,
          configured: item.configurationStatus === "configured",
          needsConfiguration: item.configurationStatus !== "configured",
          usableForAttack: (item.weaponUse.shotCapacity === 0 || item.weaponUse.loadedShots > 0)
            && item.weaponUse.reloadAttacksSpent === 0
            && item.weaponUse.readyAttacksSpent >= item.weaponUse.readyAttacksRequired,
        })),
        armor: profile.armor.map((item) => ({
          ...item,
          coverageLabel: item.coveredLocations.map((location) => label(location)).join(", ") || "None",
          effectiveArmorLabel: item.coveredLocations.map((location) =>
            `${label(location)} ${item.effectiveArmorByLocation[location]}`
          ).join("; ") || "—",
          wearLabel: item.coveredLocations.map((location) =>
            `${label(location)} ${item.wearStateByLocation[location].current}/${item.wearStateByLocation[location].maximum}`
          ).join("; ") || "—",
        })),
        injuries: profile.injuries.map((item) => ({
          ...item,
          locationLabel: item.specificLocationLabel || label(item.generalLocation),
        })),
        ambiguousWeaponItemIds: profile.ambiguousWeaponItemIds,
        equippedWeapons: profile.equippedWeapons,
        ammunition: inventory.groups.carried.filter((item) => item.type === "ammunition"),
        concoctions: inventory.groups.carried.filter((item) => item.type === "concoction"),
        trappings: inventory.groups.carried.filter((item) => item.type === "trapping"),
        stored: inventory.groups.stored,
      },
    };
  }

  async _preparePartContext(
    partId: string,
    context: Record<string, any>,
    options: Record<string, unknown>,
  ): Promise<Record<string, any>> {
    const partContext = await super._preparePartContext(partId, context, options);
    if (partId in (partContext.tabs ?? {})) partContext.tab = partContext.tabs[partId];
    if (partId === "tabs") partContext.tabClasses = "wi-sheet-tabs";
    return partContext;
  }
}

export class DescendantSheet extends WitchIronActorSheet {
  static PARTS = {
    identity: { template: "systems/witch-iron/templates/actor/parts/identity.hbs" },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    overview: { template: "systems/witch-iron/templates/actor/descendant.hbs", scrollable: [""] },
    equipment: { template: "systems/witch-iron/templates/actor/parts/equipment.hbs", scrollable: [""] },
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
    classes: ["witch-iron", "actor-sheet", "line-sheet"], position: { width: 920, height: 760 }, tag: "form",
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
