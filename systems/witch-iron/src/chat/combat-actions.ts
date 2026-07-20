import { ABILITY_IDS, type ActorCheckStatId, type CombatParticipantRole, type CombatWorkflowRecord, type WitchIronCommand, type WitchIronSystemApi } from "@witch-iron/contracts";
import { renderCombatWorkflowCard } from "./combat-card.ts";

const pendingCardActors = new Set<string>();
let cardRefreshTimer: ReturnType<typeof setTimeout> | undefined;

export function registerCombatCardActions(): void {
  Hooks.on("renderChatMessageHTML", async (message: FoundryChatMessageDocument, html: HTMLElement) => {
    const record = message.flags.witchIron?.combatWorkflow;
    if (!record) return;
    const root = html;
    const legal: readonly WitchIronCommand["type"][] = await api().combat.legalActionsForWorkflow(message.uuid).catch(() => [] as WitchIronCommand["type"][]);
    await hydrateParticipantPortraits(root);
    await setupResponseControls(root, record);
    await appendDurability(root, record);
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
  const base = { commandId: crypto.randomUUID(), workflowMessageUuid: messageUuid, expectedRevision: record.revision };
  const action = button.dataset.wiCombatAction;
  let command: WitchIronCommand | undefined;
  if (action === "openLocation") {
    const { openCombatLocationDialog } = await import("./combat-location-dialog.ts");
    openCombatLocationDialog(messageUuid, record);
    return;
  } else if (action === "respond") {
    const actor = record.opposition;
    const controls = button.closest<HTMLElement>(".wi-combat-controls");
    const statId = controls?.querySelector<HTMLSelectElement>("[data-wi-response-stat]")?.value as ActorCheckStatId | undefined;
    if (!statId) return;
    const weapon = controls?.querySelector<HTMLSelectElement>("[data-wi-response-weapon]")?.value || undefined;
    command = { type: "combat.respond", ...base, oppositionStatId: statId, ...(weapon ? { oppositionWeaponItemId: weapon } : {}) };
  } else if (action === "recordCost") {
    const note = button.closest<HTMLElement>(".wi-combat-controls")?.querySelector<HTMLInputElement>("[data-wi-cost]")?.value ?? "";
    command = { type: "combat.recordCost", ...base, note };
  } else if (action === "commitAttackerWear") {
    const value = button.closest<HTMLElement>(".wi-combat-controls")?.querySelector<HTMLInputElement>("[data-wi-weapon-wear]")?.value ?? "0";
    command = { type: "combat.commitBattleWear", ...base, role: "attacker", weaponWear: Number(value) };
  } else if (action === "commitDefenderWear") {
    const armorWearAllocations = [...(button.closest<HTMLElement>(".wi-combat-controls")?.querySelectorAll<HTMLInputElement>("[data-wi-armor-wear]") ?? [])]
      .map((input) => ({ armorItemId: input.dataset.armorItemId ?? "", amount: Number(input.value) })).filter((value) => value.amount > 0);
    command = { type: "combat.commitBattleWear", ...base, role: "defender", armorWearAllocations };
  } else if (action === "resolve") {
    const input = button.closest<HTMLElement>(".wi-combat-controls")?.querySelector<HTMLInputElement>("[data-wi-armor-rolls]")?.value ?? "";
    command = { type: "combat.resolve", ...base, ...(input.trim() ? { armorWearRolls: input.split(",").map(Number) } : {}) };
  } else if (action === "cancel") {
    if (record.status !== "awaitingResponse" && !confirm("This combat already has a response. Cancel it without applying equipment, Injury, or Condition changes?")) return;
    const reason = prompt("Cancellation reason (optional)", ""); if (reason === null) return;
    command = { type: "combat.cancel", ...base, ...(reason.trim() ? { reason } : {}) };
  }
  if (!command) return;
  const result = await api().commands.execute(command);
  if (!result.ok) ui.notifications.error(result.error ?? "The combat action failed.");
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
  const statLabel = document.createElement("label"); statLabel.textContent = "Response Stat ";
  const stat = document.createElement("select"); stat.dataset.wiResponseStat = "";
  const statIds: readonly ActorCheckStatId[] = actor.system.stats?.score === undefined ? ABILITY_IDS : ["score"];
  for (const id of statIds) stat.add(new Option(label(id), id, id === record.opposition.statId, id === record.opposition.statId));
  statLabel.append(stat);
  const weaponLabel = document.createElement("label"); weaponLabel.textContent = "Weapon ";
  const weapon = document.createElement("select"); weapon.dataset.wiResponseWeapon = "";
  weapon.add(new Option(profile?.equippedWeapons.length ? "Select equipped Weapon" : "Unarmed", ""));
  for (const item of profile?.equippedWeapons ?? []) weapon.add(new Option(`${item.name} · Damage ${item.effectiveDamage} · Durability ${item.wearState.remaining}`, item.itemId));
  weaponLabel.append(weapon); host.replaceChildren(statLabel, weaponLabel);
}

function commandType(button: HTMLButtonElement): WitchIronCommand["type"] | undefined {
  const action = button.dataset.wiCombatAction ?? "";
  if (action === "openLocation") return button.dataset.mode === "initial" ? "combat.chooseLocation" : "combat.adjustLocation";
  return ({ respond: "combat.respond", recordCost: "combat.recordCost", commitAttackerWear: "combat.commitBattleWear",
    commitDefenderWear: "combat.commitBattleWear", resolve: "combat.resolve", cancel: "combat.cancel" } as Record<string, WitchIronCommand["type"]>)[action];
}

function api(): WitchIronSystemApi { const value = game.witchIron?.api; if (!value) throw new Error("Witch Iron API is not ready."); return value; }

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
  details.textContent = `Weapon durability: ${weapon ? `${weapon.name} ${weapon.wearState.remaining}` : "unarmed"}. Armor durability: ${armor?.map((item) => `${item.name} ${item.wearStateByLocation[location!].remaining}`).join(", ") || "none"}.`;
  controls.prepend(details);
  const weaponInput = controls.querySelector<HTMLInputElement>("[data-wi-weapon-wear]");
  if (weaponInput) weaponInput.max = String(weapon?.wearState.remaining ?? 0);
  const allocations = controls.querySelector<HTMLElement>("[data-wi-armor-allocations]");
  if (allocations && location) {
    allocations.replaceChildren(...(armor ?? []).map((item) => {
      const label = document.createElement("label");
      label.textContent = `${item.name} Wear `;
      const input = document.createElement("input");
      input.type = "number"; input.min = "0"; input.step = "1"; input.value = "0";
      input.max = String(item.wearStateByLocation[location].remaining);
      input.dataset.wiArmorWear = ""; input.dataset.armorItemId = item.itemId;
      label.append(input); return label;
    }));
  }
}

async function eligibleForRoleButton(button: HTMLButtonElement, record: CombatWorkflowRecord): Promise<boolean> {
  const action = button.dataset.wiCombatAction;
  if (action === "commitAttackerWear" && record.battleWear?.attacker) return false;
  if (action === "commitDefenderWear" && record.battleWear?.defender) return false;
  if (game.user.isGM) return true;
  const role = action === "commitAttackerWear" ? record.actingAttacker : action === "commitDefenderWear" ? record.actingDefender : undefined;
  if (!role) return true;
  const actor = await fromUuid(participant(record, role).actorUuid);
  return actor?.documentName === "Actor" && actor.isOwner;
}

function participant(record: CombatWorkflowRecord, role: CombatParticipantRole) { return role === "initiator" ? record.initiator : record.opposition; }
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
