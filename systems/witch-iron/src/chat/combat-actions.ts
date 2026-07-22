import { type ActorCheckStatId, type CheckContext, type CombatParticipantRole, type CombatResponseManeuver, type CombatWorkflowRecord, type WitchIronCommand, type WitchIronSystemApi } from "@witch-iron/contracts";
import { renderCombatWorkflowCard } from "./combat-card.ts";
import { resolveWeaponQualities } from "@witch-iron/rules";
import { createCommandId } from "../ids.ts";

const pendingCardActors = new Set<string>();
const automaticResolutions = new Set<string>();
let cardRefreshTimer: ReturnType<typeof setTimeout> | undefined;

export function registerCombatCardActions(): void {
  Hooks.on("renderChatMessageHTML", async (message: FoundryChatMessageDocument, html: HTMLElement) => {
    const record = message.flags.witchIron?.combatWorkflow;
    if (!record) return;
    const root = html;
    const existingCard = root.querySelector<HTMLElement>(".combat-workflow-card");
    if (record.resolution?.injury && existingCard && !existingCard.querySelector(".wi-combat-injury-result")) {
      existingCard.outerHTML = renderCombatWorkflowCard(record);
    }
    const legal: readonly WitchIronCommand["type"][] = await api().combat.legalActionsForWorkflow(message.uuid).catch(() => [] as WitchIronCommand["type"][]);
    await hydrateParticipantPortraits(root);
    await setupResponseControls(root, record);
    await appendDurability(root, record);
    if (record.status === "readyToResolve" && game.user.isGM && !automaticResolutions.has(message.uuid)) {
      automaticResolutions.add(message.uuid);
      void resolveAutomatically(message.uuid, record);
    }
    for (const link of root.querySelectorAll<HTMLButtonElement>("[data-wi-injury-uuid]")) {
      link.addEventListener("click", () => void openInjury(link.dataset.wiInjuryUuid, record));
    }
    root.querySelector<HTMLElement>(".combat-workflow-card")?.addEventListener("contextmenu", (event) => void handleCheckContextMenu(event, message.uuid, record));
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-wi-combat-action]")) {
      const required = commandType(button);
      if (required && (!legal.includes(required) || !await eligibleForRoleButton(button, record))) button.hidden = true;
      button.addEventListener("click", () => void act(message.uuid, structuredClone(record), button));
    }
  });
  Hooks.on("updateActor", (actor: FoundryActorDocument) => scheduleCombatCardRefresh(actor.uuid));
  for (const event of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(event, (item: FoundryItemDocument) => {
      if (item.parent?.uuid) scheduleCombatCardRefresh(item.parent.uuid);
    });
  }
}

export function workflowReferencesActor(record: CombatWorkflowRecord, actorUuid: string): boolean {
  return record.initiator.actorUuid === actorUuid || record.opposition.actorUuid === actorUuid;
}

function scheduleCombatCardRefresh(actorUuid: string): void {
  if (!game.user.isGM) return;
  pendingCardActors.add(actorUuid);
  if (cardRefreshTimer) clearTimeout(cardRefreshTimer);
  cardRefreshTimer = setTimeout(() => void refreshCombatCards(), 75);
}

async function refreshCombatCards(): Promise<void> {
  cardRefreshTimer = undefined;
  const actors = new Set(pendingCardActors);
  pendingCardActors.clear();
  for (const message of game.messages ?? []) {
    const record = message.flags.witchIron?.combatWorkflow;
    if (!record || record.status === "resolved" || record.status === "cancelled") continue;
    if (![...actors].some((actorUuid) => workflowReferencesActor(record, actorUuid))) continue;
    await message.update({ content: renderCombatWorkflowCard(record) });
  }
}

async function act(messageUuid: string, record: CombatWorkflowRecord, button: HTMLButtonElement): Promise<void> {
  const base = { commandId: createCommandId(), workflowMessageUuid: messageUuid, expectedRevision: record.revision };
  const action = button.dataset.wiCombatAction;
  let command: WitchIronCommand | undefined;
  if (action === "openLocation") {
    const { openCombatLocationDialog } = await import("./combat-location-dialog.ts");
    openCombatLocationDialog(messageUuid, record);
    return;
  } else if (action === "respond") {
    const actor = record.opposition;
    const controls = button.closest<HTMLElement>(".wi-combat-controls");
    const responseAction = controls?.querySelector<HTMLSelectElement>("[data-wi-response-action]")?.value ?? "dodge";
    const weapon = responseAction.startsWith("weapon:") ? responseAction.slice(7) : undefined;
    const actorDocument = await fromUuid(actor.actorUuid);
    if (actorDocument?.documentName !== "Actor") return ui.notifications.error("The responding Actor could not be found.");
    const weaponDocument = weapon ? actorDocument.items.get(weapon) : undefined;
    if (weapon && (!weaponDocument || weaponDocument.type !== "weapon" || weaponDocument.system.equipped !== true)) return ui.notifications.error("That response Weapon is no longer equipped.");
    if (weaponDocument?.system.configurationStatus !== undefined && weaponDocument.system.configurationStatus !== "configured") return ui.notifications.error("That response Weapon still needs its mechanics configured.");
    const responseManeuver: CombatResponseManeuver = weapon ? "melee" : "dodge";
    const statId = (weaponDocument?.system.checkStatId ?? (actorDocument.system.stats?.score === undefined ? "quickness" : "score")) as ActorCheckStatId;
    const context: CheckContext = { actorUuid: actor.actorUuid, statId, purpose: "combat-response",
      tags: ["physical", "visual", "combat-response", record.attack?.mode ?? "melee"], targetActorUuid: record.initiator.actorUuid,
      workflowMessageUuid: messageUuid, attackMode: record.attack?.mode ?? "melee", combatActionId: weapon ? "weaponResponse" : "dodge", ...(weapon ? { weaponItemId: weapon } : {}) };
    const { openCheckBuilder } = await import("../check-builder-dialog.ts");
    openCheckBuilder(context, weaponDocument ? `${weaponDocument.name} Response` : "Dodge", undefined, async (_assembledContext, checkSetup) => {
      const result = await api().commands.execute({ type: "combat.respond", ...base, oppositionStatId: statId,
        responseManeuver, responseManeuvers: (checkSetup.selectedManeuverIds ?? []) as CombatResponseManeuver[], checkSetup, ...(weapon ? { oppositionWeaponItemId: weapon } : {}) });
      if (!result.ok) throw new Error(result.error ?? "The combat response failed.");
    });
    return;
  } else if (action === "recordCost") {
    command = { type: "combat.recordCost", ...base, note: "" };
  } else if (action === "commitAttackerWear") {
    const value = button.closest<HTMLElement>(".wi-combat-controls")?.querySelector<HTMLInputElement>("[data-wi-weapon-wear]")?.value ?? "0";
    command = { type: "combat.commitBattleWear", ...base, role: "attacker", weaponWear: Number(value) };
  } else if (action === "commitDefenderWear") {
    const armorWearAllocations = [...(button.closest<HTMLElement>(".wi-combat-controls")?.querySelectorAll<HTMLInputElement>("[data-wi-armor-wear]") ?? [])]
      .map((input) => ({ armorItemId: input.dataset.armorItemId ?? "", amount: Number(input.value) })).filter((value) => value.amount > 0);
    command = { type: "combat.commitBattleWear", ...base, role: "defender", armorWearAllocations };
  } else if (action === "resolve") {
    command = { type: "combat.resolve", ...base };
  } else if (action === "cancel") {
    if (record.status !== "awaitingResponse" && !await confirmCombatCancellation()) return;
    command = { type: "combat.cancel", ...base };
  }
  if (!command) return;
  const result = await api().commands.execute(command);
  if (!result.ok) ui.notifications.error(result.error ?? "The combat action failed.");
}

async function confirmCombatCancellation(): Promise<boolean> {
  const DialogV2 = (foundry.applications.api as unknown as {
    DialogV2: { confirm(options: Record<string, unknown>): Promise<boolean> };
  }).DialogV2;
  return DialogV2.confirm({
    window: { title: "Cancel Combat" },
    content: "<p>Cancel this combat without applying equipment, Injury, or Condition changes?</p>",
    modal: true,
    rejectClose: false,
  });
}

async function setupResponseControls(root: HTMLElement, record: CombatWorkflowRecord): Promise<void> {
  if (record.status !== "awaitingResponse") return;
  const host = root.querySelector<HTMLElement>("[data-wi-response-fields]");
  if (!host) return;
  const [actor, profile] = await Promise.all([
    fromUuid(record.opposition.actorUuid).catch(() => null),
    api().combat.profileForActor(record.opposition.actorUuid).catch(() => undefined),
  ]);
  if (actor?.documentName !== "Actor") return;
  const actionLabel = document.createElement("label"); actionLabel.textContent = "Response ";
  const action = document.createElement("select"); action.dataset.wiResponseAction = "";
  action.add(new Option("Dodge", "dodge"));
  const incomingMode = record.attack?.mode ?? "melee";
  for (const item of profile?.equippedWeapons.filter((entry) => entry.configurationStatus === "configured" &&
    (incomingMode === "melee" ? entry.attackMode === "melee" : entry.attackMode === "melee" && resolveWeaponQualities(entry.traitIds).shieldArmor > 0)) ?? []) {
    action.add(new Option(`${item.name} · Weapon Response · ${label(item.checkStatId)}`, `weapon:${item.itemId}`));
  }
  actionLabel.append(action); host.replaceChildren(actionLabel);
}

function commandType(button: HTMLButtonElement): WitchIronCommand["type"] | undefined {
  const action = button.dataset.wiCombatAction ?? "";
  if (action === "openLocation") return button.dataset.mode === "initial" ? "combat.chooseLocation" : "combat.adjustLocation";
  return ({ respond: "combat.respond", editCheck: "combat.editCheck", rerollCheck: "combat.editCheck", recordCost: "combat.recordCost", commitAttackerWear: "combat.commitBattleWear",
    commitDefenderWear: "combat.commitBattleWear", resolve: "combat.resolve", cancel: "combat.cancel" } as Record<string, WitchIronCommand["type"]>)[action];
}

function api(): WitchIronSystemApi { const value = game.witchIron?.api; if (!value) throw new Error("Witch Iron API is not ready."); return value; }

async function resolveAutomatically(messageUuid: string, record: CombatWorkflowRecord): Promise<void> {
  const result = await api().commands.execute({
    type: "combat.resolve", commandId: createCommandId(), workflowMessageUuid: messageUuid, expectedRevision: record.revision,
  });
  if (!result.ok) ui.notifications.error(result.error ?? "Automatic combat resolution failed. Use Retry Resolution on the card.");
}

async function openInjury(uuid: string | undefined, record: CombatWorkflowRecord): Promise<void> {
  const item = uuid ? await fromUuid(uuid).catch(() => null) : null;
  if (item?.documentName === "Item" && item.isOwner) {
    item.sheet?.render(true);
    return;
  }
  const injury = record.resolution?.injury;
  if (!injury) return ui.notifications.error("The resolved Injury Item could not be found.");
  const safe = (value: unknown) => foundry.utils.escapeHTML(String(value ?? ""));
  const conditions = injury.appliedConditions.length
    ? injury.appliedConditions.map((condition) => `${safe(condition.id)} ${condition.rating}`).join(", ")
    : "None";
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  void DialogV2.wait({
    window: { title: `Injury: ${injury.name}` },
    classes: ["witch-iron", "item-sheet", "wi-injury-preview"],
    content: `<div class="wi-sheet-content">
      <header class="wi-sheet-header"><div><h1>${safe(injury.name)}</h1><div class="wi-badges"><span>Severity <strong>${safe(injury.severity)}</strong></span><span>Damage <strong>${injury.damage}</strong></span></div></div></header>
      <section class="wi-section"><h2>Injury</h2><dl><dt>General Location</dt><dd>${safe(injury.generalLocation)}</dd><dt>Specific Location</dt><dd>${safe(injury.specificLocationLabel)}</dd><dt>Damage</dt><dd>${injury.damage}</dd><dt>Severity</dt><dd>${safe(injury.severity)}</dd></dl></section>
      <section class="wi-section"><h2>Treatment</h2><dl><dt>Treatment</dt><dd>${injury.treatmentType === "surgery" ? "Surgery" : safe(injury.treatmentType)}</dd><dt>Difficulty</dt><dd>${injury.treatmentDifficulty} Hits</dd><dt>Procedure</dt><dd>${safe(injury.treatmentProcedure)}</dd><dt>Failed Treatment</dt><dd>${safe(injury.failedTreatment)}</dd><dt>After Care</dt><dd>${safe(injury.afterCare)}</dd><dt>After Care Difficulty</dt><dd>${injury.afterCareDifficulty ?? 0} Hits</dd><dt>Failed After Care</dt><dd>${safe(injury.failedAfterCare)}</dd></dl></section>
      <section class="wi-section"><h2>Effects</h2><dl><dt>Description</dt><dd>${safe(injury.description)}</dd><dt>Mechanical Effect</dt><dd>${safe(injury.effect)}</dd><dt>Applied Conditions</dt><dd>${conditions}</dd></dl></section>
    </div>`,
    buttons: [{ action: "close", label: "Close", default: true }],
  });
}

async function openCheckEditor(messageUuid: string, record: CombatWorkflowRecord, role: CombatParticipantRole): Promise<void> {
  const actor = await fromUuid(participant(record, role).actorUuid).catch(() => null);
  if (!game.user.isGM && !(actor?.documentName === "Actor" && actor.isOwner)) return ui.notifications.error("You do not own that combatant's Check.");
  const { openCombatCheckDialog } = await import("./combat-check-dialog.ts");
  openCombatCheckDialog(messageUuid, record, role);
}

async function handleCheckContextMenu(event: MouseEvent, messageUuid: string, record: CombatWorkflowRecord): Promise<void> {
  if (!(["awaitingResponse", "awaitingCost", "awaitingLocation"].includes(record.status) || record.avoidance)) return;
  event.preventDefault();
  const roleHost = (event.target as HTMLElement).closest<HTMLElement>("[data-wi-check-role]");
  let role = roleHost?.dataset.wiCheckRole as CombatParticipantRole | undefined;
  if (role === "opposition" && !record.oppositionCheck) role = undefined;
  if (!role && !game.user.isGM) {
    const opposition = record.oppositionCheck ? await fromUuid(record.opposition.actorUuid).catch(() => null) : null;
    if (opposition?.documentName === "Actor" && opposition.isOwner) role = "opposition";
  }
  await openCheckEditor(messageUuid, record, role ?? "initiator");
}

async function hydrateParticipantPortraits(root: HTMLElement): Promise<void> {
  await Promise.all([...root.querySelectorAll<HTMLImageElement>("[data-wi-participant-portrait]")].map(async (image) => {
    const actor = image.dataset.actorUuid ? await fromUuid(image.dataset.actorUuid).catch(() => null) : null;
    if (actor?.documentName !== "Actor") return;
    image.src = actor.img ?? "icons/svg/mystery-man.svg";
    image.alt = `Portrait of ${actor.name}`;
  }));
}

async function appendDurability(root: HTMLElement, record: CombatWorkflowRecord): Promise<void> {
  if (record.status !== "awaitingBattleWear" || !record.actingAttacker || !record.actingDefender) return;
  const controls = root.querySelector<HTMLElement>(".wi-combat-controls"); if (!controls) return;
  const attacker = participant(record, record.actingAttacker); const defender = participant(record, record.actingDefender);
  const [attackProfile, defenseProfile] = await Promise.all([
    api().combat.profileForActor(attacker.actorUuid, attacker.weaponItemId).catch(() => undefined),
    api().combat.profileForActor(defender.actorUuid).catch(() => undefined),
  ]);
  const location = record.location?.final; const details = document.createElement("p");
  details.className = "wi-durability-preview";
  const weapon = attackProfile?.selectedWeapon;
  const armor = location ? defenseProfile?.armor.filter((item) => item.equipped && item.coveredLocations.includes(location)) : [];
  const weaponQualities = resolveWeaponQualities(weapon?.traitIds ?? []);
  details.textContent = `Weapon durability: ${weapon ? `${weapon.name} ${weapon.wearState.remaining}${weaponQualities.battleWearAllowed ? "" : " (Battle Wear unavailable)"}` : "unarmed"}. Armor durability: ${armor?.map((item) => `${item.name} ${item.wearStateByLocation[location!].remaining}`).join(", ") || "none"}.`;
  controls.prepend(details);
  const weaponInput = controls.querySelector<HTMLInputElement>("[data-wi-weapon-wear]");
  if (weaponInput) weaponInput.max = String(weaponQualities.battleWearAllowed ? weapon?.wearState.remaining ?? 0 : 0);
  const allocations = controls.querySelector<HTMLElement>("[data-wi-armor-allocations]");
  if (allocations && location) {
    allocations.replaceChildren(...(armor ?? []).map((item) => {
      const label = document.createElement("label");
      label.className = "wi-wear-slider";
      label.append(`${item.name} Wear `);
      const input = document.createElement("input");
      input.type = "range"; input.min = "0"; input.step = "1"; input.value = "0";
      input.max = String(item.wearStateByLocation[location].remaining);
      input.dataset.wiArmorWear = ""; input.dataset.armorItemId = item.itemId;
      const output = document.createElement("output"); output.textContent = "0"; output.dataset.wiWearValue = "";
      label.append(input, output); return label;
    }));
  }
  const preview = document.createElement("div"); preview.className = "wi-wear-preview wi-net-damage-preview"; preview.dataset.wiNetDamagePreview = "";
  controls.insertBefore(preview, controls.querySelector(".wi-wear-choice:nth-of-type(2)")?.nextSibling ?? controls.lastChild);
  const update = () => updateWearPreviews(controls, record, attackProfile, defenseProfile);
  for (const input of controls.querySelectorAll<HTMLInputElement>('input[type="range"]')) input.addEventListener("input", update);
  update();
}

async function eligibleForRoleButton(button: HTMLButtonElement, record: CombatWorkflowRecord): Promise<boolean> {
  const action = button.dataset.wiCombatAction;
  if (action === "commitAttackerWear" && record.battleWear?.attacker) return false;
  if (action === "commitDefenderWear" && record.battleWear?.defender) return false;
  if (game.user.isGM) return true;
  const role = action === "commitAttackerWear" ? record.actingAttacker : action === "commitDefenderWear" ? record.actingDefender
    : action === "editCheck" || action === "rerollCheck" ? button.dataset.role as CombatParticipantRole | undefined : undefined;
  if (!role) return true;
  const actor = await fromUuid(participant(record, role).actorUuid);
  return actor?.documentName === "Actor" && actor.isOwner;
}

function updateWearPreviews(controls: HTMLElement, record: CombatWorkflowRecord, attackProfile: Awaited<ReturnType<WitchIronSystemApi["combat"]["profileForActor"]>> | undefined, defenseProfile: Awaited<ReturnType<WitchIronSystemApi["combat"]["profileForActor"]>> | undefined): void {
  const weaponInput = controls.querySelector<HTMLInputElement>("[data-wi-weapon-wear]");
  const weaponWear = Number(weaponInput?.value ?? record.battleWear?.attacker?.weaponWear ?? 0);
  const weaponOutput = controls.querySelector<HTMLOutputElement>("[data-wi-weapon-wear-value]");
  if (weaponOutput) weaponOutput.textContent = String(weaponWear);
  for (const input of controls.querySelectorAll<HTMLInputElement>("[data-wi-armor-wear]")) {
    const output = input.closest("label")?.querySelector<HTMLOutputElement>("[data-wi-wear-value]");
    if (output) output.textContent = input.value;
  }
  const armorWear = [...controls.querySelectorAll<HTMLInputElement>("[data-wi-armor-wear]")].reduce((sum, input) => sum + Number(input.value), 0)
    || record.battleWear?.defender?.armorWearAllocations.reduce((sum, value) => sum + value.amount, 0) || 0;
  const selectedWeaponDamage = attackProfile?.selectedWeapon?.effectiveDamage ?? (attackProfile?.equippedWeapons.length === 0 ? attackProfile.legacyWeaponDamageFallback : 0) ?? 0;
  const attackQualities = resolveWeaponQualities(participant(record, record.actingAttacker!).weaponTraitIds ?? []);
  const defenseQualities = resolveWeaponQualities(participant(record, record.actingDefender!).weaponTraitIds ?? []);
  const location = record.location?.final;
  const baseActorSoak = location ? defenseProfile?.baseSoakByLocation[location] ?? 0 : 0;
  const baseArmor = location ? defenseProfile?.armorValueByLocation[location] ?? 0 : 0;
  const shield = record.actingDefender === "opposition" && record.response?.maneuvers?.includes("melee") ? defenseQualities.shieldArmor : 0;
  const qualityArmor = Math.max(0, baseArmor - attackQualities.rend) * (attackQualities.superficial ? 2 : 1) + shield;
  const finalSoak = baseActorSoak + qualityArmor;
  const baseDamage = Math.max(0, (attackProfile?.baseDamage ?? 0) + selectedWeaponDamage + attackQualities.damageBonus + (record.location?.hitsRemaining ?? record.availableHits ?? 0) - finalSoak);
  const beforeArmor = baseDamage + weaponWear;
  const minimum = Math.max(0, beforeArmor - armorWear * 6);
  const average = Math.max(0, beforeArmor - armorWear * 3.5);
  const maximum = Math.max(0, beforeArmor - armorWear);
  const baseDamageOutput = controls.querySelector<HTMLElement>("[data-wi-base-damage]");
  if (baseDamageOutput) baseDamageOutput.textContent = String(baseDamage);
  const baseSoakOutput = controls.querySelector<HTMLElement>("[data-wi-base-soak]");
  if (baseSoakOutput) baseSoakOutput.textContent = String(finalSoak);
  const armorDiceOutput = controls.querySelector<HTMLOutputElement>("[data-wi-armor-dice]");
  if (armorDiceOutput) armorDiceOutput.textContent = `${armorWear}d6`;
  const net = controls.querySelector<HTMLElement>("[data-wi-net-damage-preview]");
  if (net) net.innerHTML = `<span>Net <b class="wi-number">${compactNumber(minimum)}</b> min · <b class="wi-number">${compactNumber(average)}</b> avg · <b class="wi-number">${compactNumber(maximum)}</b> max</span>`;
}

function compactNumber(value: number): string { return Number.isInteger(value) ? String(value) : value.toFixed(1); }

function participant(record: CombatWorkflowRecord, role: CombatParticipantRole) { return role === "initiator" ? record.initiator : record.opposition; }
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
