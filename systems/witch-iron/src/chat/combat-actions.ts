import { type ActorCheckStatId, type CheckContext, type CombatParticipantRole, type CombatResponseManeuver, type CombatWorkflowRecord, type MobAttackSequence, type WitchIronCommand, type WitchIronSystemApi } from "@witch-iron/contracts";
import { renderCombatWorkflowCard } from "./combat-card.ts";
import { overwhelmModifier, resolveWeaponQualities } from "@witch-iron/rules";
import { createCommandId } from "../ids.ts";
import { deterministicActiveGm } from "../socket.ts";
import { announceUiStatus, restoreUiFocus, setAsyncControlState } from "../ui-interactions.ts";

const pendingCardActors = new Set<string>();
const automaticResolutions = new Set<string>();
const automaticProposals = new Set<string>();
const deliveredResponsePrompts = new Set<string>();
const pendingResponsePrompts = new Map<string, PendingResponsePrompt>();
let responsePromptTimer: ReturnType<typeof setTimeout> | undefined;
let responsePromptOpen = false;
let responsePromptElement: HTMLElement | undefined;
let responsePromptApplication: { close(options?: Record<string, unknown>): Promise<void> | void } | undefined;
let responsePromptInvalidated = false;
const responsePromptMessageUuids = new Set<string>();
let cardRefreshTimer: ReturnType<typeof setTimeout> | undefined;

export function isResponsePromptOpen(): boolean {
  return responsePromptOpen;
}

function deferredResponsePromptMessageUuids(): Set<string> {
  const shared = globalThis as typeof globalThis & { __witchIronDeferredResponsePrompts?: Set<string> };
  return shared.__witchIronDeferredResponsePrompts ??= new Set<string>();
}

export function focusOpenResponsePrompt(messageUuid?: string): boolean {
  if (!responsePromptOpen || !responsePromptElement?.isConnected) return false;
  if (messageUuid && !responsePromptMessageUuids.has(messageUuid)) return false;
  const selected = responsePromptElement.querySelector<HTMLElement>(".wi-response-request[aria-current=true] select");
  const first = responsePromptElement.querySelector<HTMLElement>(".wi-response-request select:not(:disabled)");
  (selected ?? first ?? responsePromptElement.querySelector<HTMLElement>("button[data-action=respond]"))?.focus({ preventScroll: true });
  return true;
}

export function registerCombatCardActions(): void {
  Hooks.on("renderChatMessageHTML", async (message: FoundryChatMessageDocument, html: HTMLElement) => {
    const record = message.flags.witchIron?.combatWorkflow;
    const mobSequence = message.flags.witchIron?.mobAttackSequence;
    if (mobSequence) {
      await setupMobSequenceActions(message.uuid, html, mobSequence);
      return;
    }
    if (!record) {
      for (const link of html.querySelectorAll<HTMLButtonElement>("[data-wi-injury-uuid]")) {
        link.addEventListener("click", () => void openLinkedInjury(link.dataset.wiInjuryUuid));
      }
      return;
    }
    const root = html;
    invalidateStaleResponsePrompt(message.uuid, record);
    const existingCard = root.querySelector<HTMLElement>(".combat-workflow-card");
    if (existingCard) existingCard.outerHTML = renderCombatWorkflowCard(record);
    if (!game.user.isGM) root.querySelectorAll<HTMLElement>("[data-wi-gm-only]").forEach((element) => element.remove());
    const legal: readonly WitchIronCommand["type"][] = await api().combat.legalActionsForWorkflow(message.uuid).catch(() => [] as WitchIronCommand["type"][]);
    await hydrateParticipantPortraits(root);
    await setupResponseControls(root, record, message.uuid);
    void maybeDeliverResponsePrompt(message.uuid, record, root);
    await appendDurability(root, record, message.uuid);
    if (await maybeCreateInstinctProposal(message.uuid, record)) return;
    if (record.status === "readyToResolve" && !record.error && game.user.isGM && !automaticResolutions.has(message.uuid)) {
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
      if (button.dataset.wiCombatBound === "true") continue;
      button.dataset.wiCombatBound = "true";
      button.addEventListener("click", async () => {
        if (button.getAttribute("aria-busy") === "true") return;
        setAsyncControlState(button, true, "Working…");
        try {
          await act(message.uuid, structuredClone(record), button);
        } finally {
          setAsyncControlState(button, false);
        }
      });
    }
  });
  Hooks.on("updateActor", (actor: FoundryActorDocument) => scheduleCombatCardRefresh(actor.uuid));
  for (const event of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(event, (item: FoundryItemDocument) => {
      if (item.parent?.uuid) scheduleCombatCardRefresh(item.parent.uuid);
    });
  }
}

export interface ResponseRequestView {
  readonly messageUuid: string;
  readonly revision: number;
  readonly actorUuid: string;
  readonly actorName: string;
  readonly tokenName?: string;
  readonly attackerName: string;
  readonly actionLabel: string;
  readonly options: readonly { value: string; label: string }[];
  readonly complete: boolean;
  readonly state?: "pending" | "deferred" | "committed" | "gmResolved";
  readonly defenderId?: string;
  readonly defenderRevision?: number;
}

interface PendingResponsePrompt {
  readonly key: string;
  readonly messageUuid: string;
  readonly record: CombatWorkflowRecord;
  readonly view: ResponseRequestView;
  readonly options: readonly { value: string; label: string }[];
  readonly origin?: HTMLElement;
}

export function renderResponseRequestCollection(requests: readonly ResponseRequestView[]): string {
  const first = requests[0];
  const complete = requests.filter((request) => request.complete).length;
  const selectedIndex = requests.findIndex((request) => !request.complete);
  return `<section class="wi-response-exchange" data-wi-surface="workflow-combat-response" data-wi-prototype="combat-response-prompt" aria-label="Combat response requests">
    <header class="wi-response-exchange__summary">
      <div><span class="wi-eyebrow">Response required</span><strong>${foundry.utils.escapeHTML(first?.attackerName ?? "Attacker")} · ${foundry.utils.escapeHTML(first?.actionLabel ?? "Attack")}</strong><small>Choose one legal response for each defender.</small></div>
      <span>${requests.length} defender${requests.length === 1 ? "" : "s"}</span>
    </header>
    <div class="wi-response-request-list">${requests.map((request, index) =>
      `<article class="wi-response-request${request.complete ? " is-complete" : ""}${index === selectedIndex ? " is-selected" : ""}" data-message-uuid="${foundry.utils.escapeHTML(request.messageUuid)}" data-revision="${request.revision}"${request.defenderId ? ` data-defender-id="${foundry.utils.escapeHTML(request.defenderId)}"` : ""}${index === selectedIndex ? ' aria-current="true"' : ""}>
        <span class="wi-response-request__index">${index + 1}</span>
        <span class="wi-response-request__target"><strong>${foundry.utils.escapeHTML(request.tokenName ?? request.actorName)}</strong>${request.tokenName && request.tokenName !== request.actorName ? `<small>${foundry.utils.escapeHTML(request.actorName)}</small>` : ""}</span>
        <label><span class="sr-only">Legal response for ${foundry.utils.escapeHTML(request.tokenName ?? request.actorName)}</span><select name="response" ${request.complete ? "disabled" : ""}>${request.options.map((option) =>
          `<option value="${foundry.utils.escapeHTML(option.value)}">${foundry.utils.escapeHTML(option.label)}</option>`).join("")}</select></label>
        <span class="wi-response-request__state"><i class="fa-solid ${request.complete ? "fa-check" : request.state === "deferred" ? "fa-clock-rotate-left" : "fa-hourglass-half"}" aria-hidden="true"></i> ${request.complete ? request.state === "gmResolved" ? "GM resolved" : "Committed" : request.state === "deferred" ? "Deferred" : "Pending"}</span>
      </article>`).join("")}</div>
    <aside class="wi-response-exchange__detail"><strong>Selected defender</strong><span>Applicable maneuvers and modifiers open together in Check Builder after this response is prepared.</span></aside>
    <footer><span>${complete} of ${requests.length} prepared</span><small>Persistent combat cards remain available in chat.</small></footer>
  </section>`;
}

async function maybeDeliverResponsePrompt(messageUuid: string, record: CombatWorkflowRecord, root: HTMLElement): Promise<void> {
  if ((record.defenders?.length ?? 0) > 1) {
    await queueExchangeResponsePrompts(messageUuid, record);
    return;
  }
  if (record.status !== "awaitingResponse") return;
  if (deferredResponsePromptMessageUuids().has(messageUuid)) return;
  const actor = await fromUuid(record.opposition.actorUuid).catch(() => null);
  if (actor?.documentName !== "Actor") return;
  const activePlayerOwner = [...game.users].some((user) =>
    user.active && !user.isGM && actor.testUserPermission?.(user, "OWNER") === true);
  if (game.user.isGM ? activePlayerOwner : actor.testUserPermission?.(game.user, "OWNER") !== true) return;
  const key = `${messageUuid}:${record.revision}:${game.user.id}`;
  if (deliveredResponsePrompts.has(key)) return;
  const select = root.querySelector<HTMLSelectElement>("[data-wi-response-action]");
  if (!select) return;
  deliveredResponsePrompts.add(key);
  const options = [...select.options].map((option) => ({ value: option.value, label: option.text }));
  const origin = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  pendingResponsePrompts.set(key, {
    key,
    messageUuid,
    record: structuredClone(record),
    view: {
      messageUuid, revision: record.revision, actorUuid: actor.uuid, actorName: actor.name,
      ...(record.opposition.tokenName ? { tokenName: record.opposition.tokenName } : {}),
      attackerName: record.initiator.actorName,
      actionLabel: record.attack ? `${label(record.attack.maneuver)} ${label(record.attack.mode)}` : "Attack",
      options, complete: false, state: "pending",
    },
    options,
    ...(origin ? { origin } : {}),
  });
  if (responsePromptTimer) clearTimeout(responsePromptTimer);
  responsePromptTimer = setTimeout(() => void flushResponsePrompts(), 120);
}

async function queueExchangeResponsePrompts(messageUuid: string, record: CombatWorkflowRecord): Promise<void> {
  if (record.status !== "awaitingResponses" || deferredResponsePromptMessageUuids().has(messageUuid)) return;
  for (const branch of record.defenders ?? []) {
    if (branch.responseState !== "pending" && branch.responseState !== "deferred") continue;
    const actor = await fromUuid(branch.participant.actorUuid).catch(() => null);
    if (actor?.documentName !== "Actor") continue;
    const activePlayerOwner = [...game.users].some((user) => user.active && !user.isGM && actor.testUserPermission?.(user, "OWNER") === true);
    if (game.user.isGM ? activePlayerOwner : actor.testUserPermission?.(game.user, "OWNER") !== true) continue;
    const key = `${messageUuid}:${record.revision}:${branch.defenderId}:${game.user.id}`;
    if (deliveredResponsePrompts.has(key)) continue;
    const options = [{ value: "dodge", label: "Dodge" }];
    const profile = await api().combat.profileForActor(actor.uuid).catch(() => undefined);
    const legalIds = new Set(await api().combat.legalResponseWeaponIdsForWorkflow(messageUuid).catch(() => [] as readonly string[]));
    for (const item of profile?.equippedWeapons.filter((entry) => entry.configurationStatus === "configured" && entry.attackMode === "melee" && ((record.attack?.mode ?? "melee") === "melee" || legalIds.has(entry.itemId))) ?? []) {
      options.push({ value: `weapon:${item.itemId}`, label: `${item.name} · Weapon Response · ${label(item.checkStatId)}` });
    }
    deliveredResponsePrompts.add(key);
    pendingResponsePrompts.set(key, { key, messageUuid, record: structuredClone(record), view: {
      messageUuid, revision: record.revision, actorUuid: actor.uuid, actorName: actor.name,
      tokenName: branch.participant.tokenName, attackerName: record.initiator.tokenName ?? record.initiator.actorName,
      actionLabel: record.attack ? `${label(record.attack.maneuver)} ${label(record.attack.mode)}` : "Attack",
      options, complete: false, state: branch.responseState, defenderId: branch.defenderId, defenderRevision: branch.revision,
    }, options });
  }
  if (pendingResponsePrompts.size) {
    if (responsePromptTimer) clearTimeout(responsePromptTimer);
    responsePromptTimer = setTimeout(() => void flushResponsePrompts(), 120);
  }
}

async function flushResponsePrompts(): Promise<void> {
  responsePromptTimer = undefined;
  if (responsePromptOpen || pendingResponsePrompts.size === 0) return;
  responsePromptOpen = true;
  const requests = [...pendingResponsePrompts.values()];
  pendingResponsePrompts.clear();
  responsePromptMessageUuids.clear();
  for (const request of requests) responsePromptMessageUuids.add(request.messageUuid);
  Hooks.callAll("witchIron.responsePromptChanged", true);
  await syncRenderedResponseControls(requests.map((request) => request.messageUuid));
  const first = requests[0]!;
  const DialogV2 = (foundry.applications.api as unknown as {
    DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> };
  }).DialogV2;
  let choice: unknown;
  let wasInvalidated = false;
  try {
    choice = await DialogV2.wait({
      window: { title: requests.length === 1 ? `Respond as ${first.view.actorName}` : `${requests.length} Combat Responses`, resizable: true },
      classes: ["witch-iron", "wi-response-request-dialog"],
      content: renderResponseRequestCollection(requests.map((request) => request.view)),
      rejectClose: false,
      render: (_event: Event, dialog: { element: HTMLElement; close(options?: Record<string, unknown>): Promise<void> | void }) => {
        responsePromptElement = dialog.element;
        responsePromptApplication = dialog;
        requestAnimationFrame(() => focusOpenResponsePrompt(first.messageUuid));
      },
      buttons: [
        {
          action: "respond",
          label: requests.length === 1 ? "Prepare Response" : "Prepare First Response",
          default: true,
          callback: (_event: Event, button: HTMLButtonElement) =>
            button.closest("form")?.querySelector<HTMLSelectElement>(`[data-message-uuid="${CSS.escape(first.messageUuid)}"] select[name="response"]`)?.value ?? "dodge",
        },
        {
          action: "later",
          label: requests.length === 1 ? "Respond from Card" : "Use Persistent Cards",
          callback: () => "persistent",
        },
        ...(first.view.defenderId ? [{ action: "defer", label: "Defer", callback: () => "__defer__" }] : []),
      ],
    });
  } finally {
    wasInvalidated = responsePromptInvalidated;
    responsePromptOpen = false;
    responsePromptElement = undefined;
    responsePromptApplication = undefined;
    responsePromptInvalidated = false;
    responsePromptMessageUuids.clear();
    Hooks.callAll("witchIron.responsePromptChanged", false);
    await syncRenderedResponseControls(requests.map((request) => request.messageUuid));
    const persistentCard = findRenderedMessageRoots(first.messageUuid)
      .find((root) => root.checkVisibility())
      ?.querySelector<HTMLElement>(".combat-workflow-card")
      ?? findRenderedMessageRoots(first.messageUuid)[0]?.querySelector<HTMLElement>(".combat-workflow-card");
    restoreUiFocus(first.origin, persistentCard);
  }
  if (wasInvalidated) {
    if (pendingResponsePrompts.size) responsePromptTimer = setTimeout(() => void flushResponsePrompts(), 120);
    return;
  }
  if (typeof choice !== "string" || choice === "persistent") {
    for (const request of requests) deferredResponsePromptMessageUuids().add(request.messageUuid);
    // Closing or deferring the transient prompt hands editing authority back to
    // the persistent card for this page session. Keep the delivery keys so a
    // card refresh or parallel chat hydration cannot immediately reopen it; a
    // real client reload naturally clears these transient Sets and redelivers.
    if (pendingResponsePrompts.size) responsePromptTimer = setTimeout(() => void flushResponsePrompts(), 120);
    return;
  }
  if (choice === "__defer__" && first.view.defenderId && first.view.defenderRevision !== undefined) {
    const result = await api().commands.execute({ type: "combat.response.defer", commandId: createCommandId(), workflowMessageUuid: first.messageUuid, expectedRevision: first.record.revision, defenderId: first.view.defenderId, expectedDefenderRevision: first.view.defenderRevision });
    if (!result.ok) ui.notifications.error(result.error ?? "The response could not be deferred.");
    for (const request of requests.slice(1)) pendingResponsePrompts.set(request.key, request);
    if (pendingResponsePrompts.size) responsePromptTimer = setTimeout(() => void flushResponsePrompts(), 120);
    return;
  }
  const controls = document.createElement("div");
  controls.className = "wi-combat-controls";
  const response = document.createElement("select");
  response.dataset.wiResponseAction = "";
  response.value = choice;
  for (const option of first.options) response.add(new Option(option.label, option.value, false, option.value === choice));
  const button = document.createElement("button");
  button.dataset.wiCombatAction = "respond";
  if (first.view.defenderId) button.dataset.defenderId = first.view.defenderId;
  if (first.view.defenderRevision !== undefined) button.dataset.defenderRevision = String(first.view.defenderRevision);
  controls.append(response, button);
  await act(first.messageUuid, structuredClone(first.record), button);
  for (const request of requests.slice(1)) {
    pendingResponsePrompts.set(request.key, request);
  }
  if (pendingResponsePrompts.size) responsePromptTimer = setTimeout(() => void flushResponsePrompts(), 120);
}

function invalidateStaleResponsePrompt(messageUuid: string, record: CombatWorkflowRecord): void {
  if (!responsePromptOpen || !responsePromptElement?.isConnected || !responsePromptMessageUuids.has(messageUuid)) return;
  const rows = [...responsePromptElement.querySelectorAll<HTMLElement>(`.wi-response-request[data-message-uuid="${CSS.escape(messageUuid)}"]`)];
  if (!rows.length || rows.every((row) => Number(row.dataset.revision) === record.revision)) return;
  responsePromptInvalidated = true;
  void responsePromptApplication?.close({ animate: false });
}

async function setupMobSequenceActions(
  messageUuid: string,
  root: HTMLElement,
  sequence: MobAttackSequence,
): Promise<void> {
  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-wi-mob-linked]")) {
    button.addEventListener("click", async () => {
      const linked = button.dataset.wiMobLinked ? await fromUuid(button.dataset.wiMobLinked).catch(() => null) : null;
      if (linked?.documentName === "ChatMessage") {
        const messageId = linked.uuid.split(".").at(-1);
        document.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId ?? "")}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      else ui.notifications.error("The linked combat resolution card could not be found.");
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-wi-mob-action]")) {
    button.addEventListener("click", () => void actOnMobSequence(messageUuid, structuredClone(sequence), button));
  }
}

async function actOnMobSequence(
  messageUuid: string,
  sequence: MobAttackSequence,
  button: HTMLButtonElement,
): Promise<void> {
  const action = button.dataset.wiMobAction;
  if (action === "ruleBlocked" || action === "ruleUnblocked") {
    if (!game.user.isGM) return ui.notifications.error("Only a GM may record a Mob Attack ruling.");
    const slot = sequence.slots.find((entry) => entry.state === "needsGmRuling");
    if (!slot) return ui.notifications.error("No Mob Attack slot is awaiting a ruling.");
    const reason = await requestAuditReason("Mob Attack Ruling", "Audit reason");
    if (!reason?.trim()) return;
    const result = await api().commands.execute({
      type: "mob.attack.rule",
      commandId: createCommandId(),
      workflowMessageUuid: messageUuid,
      expectedRevision: sequence.revision,
      slotIndex: slot.index,
      ruling: action === "ruleBlocked" ? "blocked" : "unblocked",
      reason: reason.trim(),
    });
    if (!result.ok) ui.notifications.error(result.error ?? "The Mob Attack ruling failed.");
    return;
  }
  if (action !== "advance") return;
  const [mob, target] = await Promise.all([
    fromUuid(sequence.mobActorUuid).catch(() => null),
    fromUuid(sequence.targetActorUuid).catch(() => null),
  ]);
  if (mob?.documentName !== "Actor" || target?.documentName !== "Actor") return ui.notifications.error("The Mob Attack participants could not be found.");
  const weapon = mob.items.get(sequence.weaponItemId);
  if (!weapon || weapon.type !== "weapon") return ui.notifications.error("The Mob's selected Weapon could not be found.");
  const slot = sequence.slots[sequence.currentIndex];
  if (!slot) return ui.notifications.error("The Mob Attack has no unresolved slot.");
  if (!game.user.isGM && !(slot.state === "awaitingResponse" ? target.isOwner : mob.isOwner)) {
    return ui.notifications.error(slot.state === "awaitingResponse" ? "You do not own the defending Actor." : "You do not own this Mob.");
  }
  if (slot.state === "awaitingResponse") {
    if (!slot.attackSetup) return ui.notifications.error("The Mob Attack is missing its persisted Check setup.");
    await openMobResponseBuilder(messageUuid, sequence, target, mob, weapon.system.attackMode as "melee" | "ranged", slot.attackSetup);
    return;
  }
  const mobProfile = await api().mobs.getProfile(mob.uuid);
  const targetProfile = await api().mobs.getProfile(target.uuid);
  const attackMode = weapon.system.attackMode as "melee" | "ranged";
  const attackOverwhelm = mobProfile.bodies > (targetProfile.enabled ? targetProfile.bodies : 1)
    ? overwhelmModifier(mobProfile.bodies, targetProfile.enabled ? targetProfile.bodies : 1)
    : 0;
  const attackContext: CheckContext = {
    actorUuid: mob.uuid,
    statId: weapon.system.checkStatId as ActorCheckStatId,
    purpose: "combat-initiation",
    tags: ["physical", "visual", attackMode],
    targetActorUuid: target.uuid,
    ...(targetProfile.enabled ? { targetIsMob: true } : {}),
    weaponItemId: weapon.id,
    attackMode,
    combatActionId: "weaponAttack",
    ...(attackOverwhelm ? { situationalModifiers: [{
      id: "overwhelm",
      label: `Overwhelm (${mobProfile.bodies}:${targetProfile.enabled ? targetProfile.bodies : 1})`,
      targetDelta: attackOverwhelm,
      hitsDelta: 0,
      required: true,
    }] } : {}),
  };
  const { openCheckBuilder } = await import("../check-builder-dialog.ts");
  openCheckBuilder(attackContext, `${weapon.name} · Mob Attack ${slot.index + 1}`, undefined, async (_context, attackSetup) => {
    const result = await api().commands.execute({
      type: "mob.attack.advance",
      commandId: createCommandId(),
      workflowMessageUuid: messageUuid,
      expectedRevision: sequence.revision,
      attackRollRequest: {},
      attackSetup,
    });
    if (!result.ok) throw new Error(result.error ?? "The Mob Attack failed.");
  });
}

async function requestAuditReason(title: string, labelText: string): Promise<string | undefined> {
  const DialogV2 = (foundry.applications.api as unknown as {
    DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> };
  }).DialogV2;
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: 520, height: "auto" },
    window: { title, resizable: true },
    content: `<label>${foundry.utils.escapeHTML(labelText)} <input name="reason" type="text" maxlength="240" required></label>`,
    buttons: [
      { action: "continue", label: "Continue", default: true, callback: (_event: Event, button: HTMLButtonElement) =>
        button.closest("form")?.querySelector<HTMLInputElement>('input[name="reason"]')?.value.trim() ?? "" },
      { action: "cancel", label: "Cancel" },
    ],
  });
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

async function openMobResponseBuilder(
  messageUuid: string,
  sequence: MobAttackSequence,
  target: FoundryActorDocument,
  mob: FoundryActorDocument,
  attackMode: "melee" | "ranged",
  attackSetup: Extract<WitchIronCommand, { type: "mob.attack.advance" }>["attackSetup"] & {},
): Promise<void> {
  const choices = [...target.items].filter((item) => item.type === "weapon" && item.system.equipped === true
    && item.system.configurationStatus === "configured" && item.system.attackMode === "melee");
  const DialogV2 = (foundry.applications.api as unknown as {
    DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> };
  }).DialogV2;
  const choice = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: 520, height: "auto" },
    window: { title: "Respond to Mob Attack", resizable: true },
    content: `<label>Response <select name="response"><option value="">Dodge</option>${choices.map((item) =>
      `<option value="${foundry.utils.escapeHTML(item.id)}">${foundry.utils.escapeHTML(item.name)}</option>`).join("")}</select></label>`,
    buttons: [
      { action: "continue", label: "Continue", default: true, callback: (_event: Event, button: HTMLButtonElement) =>
        button.closest("form")?.querySelector<HTMLSelectElement>('select[name="response"]')?.value ?? "" },
      { action: "cancel", label: "Cancel" },
    ],
  }) as string | undefined;
  if (choice === undefined) return;
  const responseWeapon = choice ? target.items.get(choice) : undefined;
  const statId = (responseWeapon?.system.checkStatId ?? (target.system.stats?.score === undefined ? "quickness" : "score")) as ActorCheckStatId;
  const targetMob = await api().mobs.getProfile(target.uuid);
  const mobProfile = await api().mobs.getProfile(mob.uuid);
  const responseOverwhelm = responseWeapon && targetMob.enabled && targetMob.bodies > mobProfile.bodies
    ? overwhelmModifier(targetMob.bodies, mobProfile.bodies)
    : 0;
  const context: CheckContext = {
    actorUuid: target.uuid,
    statId,
    purpose: "combat-response",
    tags: ["physical", "visual", "combat-response", attackMode],
    targetActorUuid: mob.uuid,
    attackMode,
    combatActionId: responseWeapon ? "weaponResponse" : "dodge",
    ...(responseWeapon ? { weaponItemId: responseWeapon.id } : {}),
    ...(responseOverwhelm ? { situationalModifiers: [{
      id: "overwhelm",
      label: `Overwhelm (${targetMob.bodies}:${mobProfile.bodies})`,
      targetDelta: responseOverwhelm,
      hitsDelta: 0,
      required: true,
    }] } : {}),
  };
  const { openCheckBuilder } = await import("../check-builder-dialog.ts");
  openCheckBuilder(context, responseWeapon ? `${responseWeapon.name} Response` : "Dodge", undefined, async (_context, responseSetup) => {
    const result = await api().commands.execute({
      type: "mob.attack.advance",
      commandId: createCommandId(),
      workflowMessageUuid: messageUuid,
      expectedRevision: sequence.revision,
      responseRollRequest: {},
      attackSetup,
      responseSetup,
      ...(responseWeapon ? { responseWeaponItemId: responseWeapon.id } : {}),
      responseManeuvers: (responseSetup.selectedManeuverIds ?? []) as CombatResponseManeuver[],
    });
    if (!result.ok) throw new Error(result.error ?? "The Mob Attack failed.");
  });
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
    if (!record || record.status === "resolved" || record.status === "blockedByCover" || record.status === "cancelled") continue;
    if (![...actors].some((actorUuid) => workflowReferencesActor(record, actorUuid))) continue;
    await message.update({ content: renderCombatWorkflowCard(record) });
  }
}

async function act(messageUuid: string, record: CombatWorkflowRecord, button: HTMLButtonElement): Promise<void> {
  const selectedBranch = button.dataset.defenderId ? record.defenders?.find((branch) => branch.defenderId === button.dataset.defenderId) : undefined;
  const base = { commandId: createCommandId(), workflowMessageUuid: messageUuid, expectedRevision: record.revision,
    ...(selectedBranch ? { defenderId: selectedBranch.defenderId, expectedDefenderRevision: Number(button.dataset.defenderRevision ?? selectedBranch.revision) } : {}) };
  const action = button.dataset.wiCombatAction;
  let command: WitchIronCommand | undefined;
  if (action === "openResponses") {
    deferredResponsePromptMessageUuids().delete(messageUuid);
    deliveredResponsePrompts.forEach((key) => { if (key.startsWith(`${messageUuid}:`)) deliveredResponsePrompts.delete(key); });
    await queueExchangeResponsePrompts(messageUuid, record);
    await flushResponsePrompts();
    return;
  } else if (action === "openLocation") {
    const { openCombatLocationDialog } = await import("./combat-location-dialog.ts");
    openCombatLocationDialog(messageUuid, record);
    return;
  } else if (action === "approveProposal") {
    const proposalId = button.dataset.proposalId;
    if (!proposalId) return ui.notifications.error("The Combat Instinct proposal is missing.");
    command = { type: "combat.instinct.approve", ...base, proposalId };
  } else if (action === "disableInstinct") {
    const actorUuid = button.dataset.actorUuid;
    if (!actorUuid) return ui.notifications.error("The Combat Instinct Actor is missing.");
    command = { type: "combat.instinct.disable", ...base, actorUuid };
  } else if (action === "changeProposal") {
    if (record.status === "awaitingCoverAndInitialLocation" || record.status === "awaitingCoverReview" || record.status === "awaitingLocation") {
      const { openCombatLocationDialog } = await import("./combat-location-dialog.ts");
      openCombatLocationDialog(messageUuid, record);
      return;
    }
    const proposal = [...(record.proposals ?? [])].reverse().find((value) => value.valid);
    if (!proposal) return ui.notifications.error("The Combat Instinct proposal is missing.");
    command = { type: "combat.instinct.disable", ...base, actorUuid: proposal.actorUuid };
  } else if (action === "respond") {
    const actor = selectedBranch ? { actorUuid: selectedBranch.participant.actorUuid, actorName: selectedBranch.participant.actorName } : record.opposition;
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
    const initiatorDocument = await fromUuid(record.initiator.actorUuid);
    if (initiatorDocument?.documentName !== "Actor") return ui.notifications.error("The initiating Actor could not be found.");
    const respondingMob = await api().mobs.getProfile(actorDocument.uuid);
    const initiatingMob = await api().mobs.getProfile(initiatorDocument.uuid);
    const respondingCount = respondingMob.enabled ? respondingMob.bodies : 1;
    const initiatingCount = initiatingMob.enabled ? initiatingMob.bodies : 1;
    const responseOverwhelm = weapon && record.attack?.mode === "melee" && respondingCount > initiatingCount
      ? overwhelmModifier(respondingCount, initiatingCount)
      : 0;
    const context: CheckContext = { actorUuid: actor.actorUuid, statId, purpose: "combat-response",
      tags: ["physical", "visual", "combat-response", record.attack?.mode ?? "melee"], targetActorUuid: record.initiator.actorUuid,
      workflowMessageUuid: messageUuid, attackMode: record.attack?.mode ?? "melee", combatActionId: weapon ? "weaponResponse" : "dodge", ...(weapon ? { weaponItemId: weapon } : {}),
      ...(responseOverwhelm ? { situationalModifiers: [{
        id: "overwhelm",
        label: `Overwhelm (${respondingCount}:${initiatingCount})`,
        targetDelta: responseOverwhelm,
        hitsDelta: 0,
        required: true,
      }] } : {}) };
    const { openCheckBuilder } = await import("../check-builder-dialog.ts");
    openCheckBuilder(context, weaponDocument ? `${weaponDocument.name} Response` : "Dodge", undefined, async (_assembledContext, checkSetup) => {
      const responseCommand: WitchIronCommand = selectedBranch && game.user.isGM
        ? { type: "combat.response.gmResolve", commandId: base.commandId, workflowMessageUuid: base.workflowMessageUuid,
          expectedRevision: base.expectedRevision, defenderId: selectedBranch.defenderId,
          expectedDefenderRevision: Number(button.dataset.defenderRevision ?? selectedBranch.revision), oppositionStatId: statId,
          responseManeuver, responseManeuvers: (checkSetup.selectedManeuverIds ?? []) as CombatResponseManeuver[], checkSetup, ...(weapon ? { oppositionWeaponItemId: weapon } : {}) }
        : { type: "combat.respond", ...base, oppositionStatId: statId,
          responseManeuver, responseManeuvers: (checkSetup.selectedManeuverIds ?? []) as CombatResponseManeuver[], checkSetup, ...(weapon ? { oppositionWeaponItemId: weapon } : {}) };
      const result = await api().commands.execute(responseCommand);
      if (!result.ok) throw new Error(result.error ?? "The combat response failed.");
      announceUiStatus(`${actor.actorName} response submitted. Combat workflow updated.`);
    });
    return;
  } else if (action === "branchCost") {
    if (!selectedBranch) return ui.notifications.error("The defender branch is missing.");
    command = { type: "combat.recordCost", ...base, note: "" };
  } else if (action === "branchCover") {
    if (!selectedBranch) return ui.notifications.error("The defender branch is missing.");
    await openAreaCoverReview(messageUuid, record, selectedBranch);
    return;
  } else if (action === "branchArmorWear") {
    if (!selectedBranch) return ui.notifications.error("The defender branch is missing.");
    await openAreaArmorWear(messageUuid, record, selectedBranch);
    return;
  } else if (action === "branchIntervene") {
    if (!game.user.isGM || !selectedBranch) return ui.notifications.error("Only a GM may intervene in this defender branch.");
    await openBranchIntervention(messageUuid, record, selectedBranch);
    return;
  } else if (action === "commitSharedWear") {
    const value = button.closest<HTMLElement>(".wi-combat-controls")?.querySelector<HTMLInputElement>("[data-wi-weapon-wear]")?.value ?? "0";
    command = { type: "combat.commitBattleWear", commandId: createCommandId(), workflowMessageUuid: messageUuid, expectedRevision: record.revision,
      ...(record.sharedCosts ? { expectedSharedCostRevision: record.sharedCosts.revision } : {}), role: "attacker", weaponWear: Number(value) };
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
    command = { type: "combat.resolve", ...base, commandId: record.resolutionReceipt?.commandId ?? base.commandId };
  } else if (action === "cancel") {
    if (record.status !== "awaitingResponse" && !await confirmCombatCancellation()) return;
    command = { type: "combat.cancel", ...base };
  }
  if (!command) return;
  const result = await api().commands.execute(command);
  if (!result.ok) ui.notifications.error(result.error ?? "The combat action failed.");
}

async function openBranchIntervention(
  messageUuid: string,
  record: CombatWorkflowRecord,
  branch: NonNullable<CombatWorkflowRecord["defenders"]>[number],
): Promise<void> {
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const actor = await fromUuid(branch.participant.actorUuid).catch(() => null);
  const profile = actor?.documentName === "Actor" ? await api().combat.profileForActor(actor.uuid).catch(() => undefined) : undefined;
  const options = ["<option value=\"dodge\">Dodge</option>", ...(profile?.equippedWeapons ?? [])
    .filter((entry) => entry.configurationStatus === "configured" && entry.attackMode === "melee")
    .map((entry) => `<option value="weapon:${foundry.utils.escapeHTML(entry.itemId)}">${foundry.utils.escapeHTML(entry.name)}</option>`)].join("");
  const choice = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog", "wi-branch-intervention-dialog"],
    window: { title: "GM Branch Intervention", resizable: true }, position: { width: 500, height: "auto" }, rejectClose: false,
    content: `<section class="wi-branch-intervention" data-wi-surface="workflow-combat-branch-intervention"><header class="wi-branch-intervention__identity"><span class="wi-eyebrow">Defender branch</span><span class="wi-branch-intervention__participant"><span class="wi-field-label">Token</span><strong>${foundry.utils.escapeHTML(branch.participant.tokenName)}</strong></span>${branch.participant.tokenName !== branch.participant.actorName ? `<span class="wi-branch-intervention__participant"><span class="wi-field-label">Actor</span><small>${foundry.utils.escapeHTML(branch.participant.actorName)}</small></span>` : ""}</header><label>GM-resolved response<select name="response">${options}</select></label><p>GM Resolve rolls through the defender's authoritative Check. Cancel Branch is available only before consequences commit.</p></section>`,
    buttons: [
      { action: "resolve", label: "GM Resolve", default: true, callback: (_event: Event, button: HTMLButtonElement) => button.closest("form")?.querySelector<HTMLSelectElement>('select[name="response"]')?.value ?? "dodge" },
      { action: "cancelBranch", label: "Cancel Branch", callback: () => "__cancel__" },
      { action: "close", label: "Close" },
    ],
  });
  if (choice === "__cancel__") {
    const result = await api().commands.execute({ type: "combat.branch.cancel", commandId: createCommandId(), workflowMessageUuid: messageUuid,
      expectedRevision: record.revision, defenderId: branch.defenderId, expectedDefenderRevision: branch.revision,
      note: "GM branch intervention" });
    if (!result.ok) ui.notifications.error(result.error ?? "The branch could not be cancelled.");
    return;
  }
  if (typeof choice !== "string") return;
  const controls = document.createElement("div");
  controls.className = "wi-combat-controls";
  const select = document.createElement("select");
  select.dataset.wiResponseAction = "";
  select.add(new Option(choice, choice, true, true));
  const synthetic = document.createElement("button");
  synthetic.dataset.wiCombatAction = "respond";
  synthetic.dataset.defenderId = branch.defenderId;
  synthetic.dataset.defenderRevision = String(branch.revision);
  controls.append(select, synthetic);
  await act(messageUuid, structuredClone(record), synthetic);
}

export async function respondToWorkflowFromSelection(messageUuid: string, responseAction: string, defenderId?: string, defenderRevision?: number): Promise<void> {
  const message = await fromUuid(messageUuid).catch(() => null);
  const record = message?.documentName === "ChatMessage"
    ? (message as FoundryChatMessageDocument).flags.witchIron?.combatWorkflow
    : undefined;
  if (!record || (record.status !== "awaitingResponse" && record.status !== "awaitingResponses")) {
    return ui.notifications.error("That combat exchange is no longer awaiting a response.");
  }
  const controls = document.createElement("div");
  controls.className = "wi-combat-controls";
  const select = document.createElement("select");
  select.dataset.wiResponseAction = "";
  select.add(new Option(responseAction, responseAction, true, true));
  const button = document.createElement("button");
  button.dataset.wiCombatAction = "respond";
  if (defenderId) {
    button.dataset.defenderId = defenderId;
    if (Number.isSafeInteger(defenderRevision)) button.dataset.defenderRevision = String(defenderRevision);
  }
  controls.append(select, button);
  await act(messageUuid, structuredClone(record), button);
}

async function confirmCombatCancellation(): Promise<boolean> {
  const DialogV2 = (foundry.applications.api as unknown as {
    DialogV2: { confirm(options: Record<string, unknown>): Promise<boolean> };
  }).DialogV2;
  return DialogV2.confirm({
    classes: ["witch-iron", "wi-dialog"],
    position: { width: 480, height: "auto" },
    window: { title: "Cancel Combat", resizable: true },
    content: "<p>Cancel this combat without applying equipment, Injury, or Condition changes?</p>",
    modal: true,
    rejectClose: false,
  });
}

async function openAreaCoverReview(messageUuid: string, record: CombatWorkflowRecord, branch: NonNullable<CombatWorkflowRecord["defenders"]>[number]): Promise<void> {
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog", "wi-area-cover-dialog"], position: { width: 480, height: "auto" },
    window: { title: `Torso Cover · ${branch.participant.tokenName}`, resizable: true }, rejectClose: false,
    content: `<section class="wi-area-cover-review"><header><span class="wi-eyebrow">Area branch</span><strong>${foundry.utils.escapeHTML(branch.participant.tokenName)}</strong>${branch.participant.tokenName !== branch.participant.actorName ? `<small>${foundry.utils.escapeHTML(branch.participant.actorName)}</small>` : ""}</header><label class="wi-inline-check"><input type="checkbox" name="covered"> Torso is covered</label><label>Cover source <input name="source" maxlength="80" placeholder="Optional label"></label><p>Area forces Torso. Cover blocks this branch's Injury and skips its Battle Wear.</p></section>`,
    buttons: [{ action: "confirm", label: "Confirm Cover", default: true, callback: (_event: Event, button: HTMLButtonElement) => ({ covered: Boolean(button.closest("form")?.querySelector<HTMLInputElement>('input[name="covered"]')?.checked), source: button.closest("form")?.querySelector<HTMLInputElement>('input[name="source"]')?.value.trim() ?? "" }) }, { action: "cancel", label: "Cancel" }],
  }) as { covered: boolean; source: string } | undefined;
  if (!value) return;
  const locations = { head: false, torso: value.covered, leftArm: false, rightArm: false, leftLeg: false, rightLeg: false };
  const result = await api().commands.execute({ type: "combat.cover.confirm", commandId: createCommandId(), workflowMessageUuid: messageUuid, expectedRevision: record.revision, defenderId: branch.defenderId, expectedDefenderRevision: branch.revision, actingDefenderActorUuid: branch.participant.actorUuid, locations, ...(value.source ? { sourceLabel: value.source } : {}) });
  if (!result.ok) ui.notifications.error(result.error ?? "Cover review failed.");
}

async function openAreaArmorWear(messageUuid: string, record: CombatWorkflowRecord, branch: NonNullable<CombatWorkflowRecord["defenders"]>[number]): Promise<void> {
  const profile = await api().combat.profileForActor(branch.participant.actorUuid);
  const armor = profile.armor.filter((item) => item.equipped && item.coveredLocations.includes("torso") && Math.max(0, item.armorValue - item.wearByLocation.torso) > 0);
  const rows = armor.length ? armor.map((item) => { const max = Math.max(0, item.armorValue - item.wearByLocation.torso); return `<label>${foundry.utils.escapeHTML(item.name)} <input name="wear:${foundry.utils.escapeHTML(item.itemId)}" type="number" min="0" max="${max}" step="1" value="0"><small>${max} durability available</small></label>`; }).join("") : "<p>No Torso armor has durability available.</p>";
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const values = await DialogV2.wait({ classes: ["witch-iron", "wi-dialog", "wi-area-armor-wear-dialog"], position: { width: 520, height: "auto" }, window: { title: `Armor Wear · ${branch.participant.tokenName}`, resizable: true }, rejectClose: false,
    content: `<section><header><span class="wi-eyebrow">Branch protection</span><strong>Soak + 1d6 per Armor Wear</strong></header><div class="wi-form-grid">${rows}</div></section>`,
    buttons: [{ action: "commit", label: "Commit & Resolve", default: true, callback: (_event: Event, button: HTMLButtonElement) => [...(button.closest("form")?.querySelectorAll<HTMLInputElement>('input[name^="wear:"]') ?? [])].map((input) => ({ armorItemId: input.name.slice(5), amount: Number(input.value) })).filter((entry) => entry.amount > 0) }, { action: "cancel", label: "Cancel" }],
  }) as { armorItemId: string; amount: number }[] | undefined;
  if (!values) return;
  const result = await api().commands.execute({ type: "combat.commitBattleWear", commandId: createCommandId(), workflowMessageUuid: messageUuid, expectedRevision: record.revision, defenderId: branch.defenderId, expectedDefenderRevision: branch.revision, role: "defender", armorWearAllocations: values });
  if (!result.ok) ui.notifications.error(result.error ?? "Armor Battle Wear failed.");
}

async function setupResponseControls(root: HTMLElement, record: CombatWorkflowRecord, messageUuid: string): Promise<void> {
  if (record.status !== "awaitingResponse") return;
  const host = root.querySelector<HTMLElement>("[data-wi-response-fields]");
  if (!host) return;
  const [actor, profile] = await Promise.all([
    fromUuid(record.opposition.actorUuid).catch(() => null),
    api().combat.profileForActor(record.opposition.actorUuid).catch(() => undefined),
  ]);
  if (actor?.documentName !== "Actor") return;
  const respondButton = root.querySelector<HTMLButtonElement>('[data-wi-combat-action="respond"]');
  if (responsePromptOpen && responsePromptMessageUuids.has(messageUuid)) {
    if (respondButton) respondButton.hidden = true;
    const status = document.createElement("p");
    status.className = "wi-response-popup-status";
    status.dataset.state = "pending";
    status.innerHTML = '<i class="fa-solid fa-window-restore" aria-hidden="true"></i> Response controls are open in the owner popup.';
    const focusButton = document.createElement("button");
    focusButton.type = "button";
    focusButton.className = "wi-secondary-action";
    focusButton.dataset.wiFocusResponse = "";
    focusButton.textContent = "Focus response";
    focusButton.addEventListener("click", () => focusOpenResponsePrompt(messageUuid));
    host.replaceChildren(status, focusButton);
    return;
  }
  if (respondButton) respondButton.hidden = false;
  const actionLabel = document.createElement("label"); actionLabel.textContent = "Response ";
  const action = document.createElement("select"); action.dataset.wiResponseAction = "";
  action.add(new Option("Dodge", "dodge"));
  const incomingMode = record.attack?.mode ?? "melee";
  const legalWeaponIds = new Set(await api().combat.legalResponseWeaponIdsForWorkflow(messageUuid)
    .catch(() => [] as readonly string[]));
  for (const item of profile?.equippedWeapons.filter((entry) => entry.configurationStatus === "configured" &&
    entry.attackMode === "melee" && (incomingMode === "melee" || legalWeaponIds.has(entry.itemId))) ?? []) {
    action.add(new Option(`${item.name} · Weapon Response · ${label(item.checkStatId)}`, `weapon:${item.itemId}`));
  }
  actionLabel.append(action); host.replaceChildren(actionLabel);
}

function findRenderedMessageRoots(messageUuid: string): HTMLElement[] {
  const messageId = messageUuid.split(".").at(-1) ?? "";
  return [...document.querySelectorAll<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`)];
}

async function syncRenderedResponseControls(messageUuids: readonly string[]): Promise<void> {
  for (const messageUuid of new Set(messageUuids)) {
    const message = await fromUuid(messageUuid).catch(() => null);
    const record = message?.documentName === "ChatMessage"
      ? (message as FoundryChatMessageDocument).flags.witchIron?.combatWorkflow
      : undefined;
    if (!record) continue;
    for (const root of findRenderedMessageRoots(messageUuid)) {
      await setupResponseControls(root, record, messageUuid);
    }
  }
}

function commandType(button: HTMLButtonElement): WitchIronCommand["type"] | undefined {
  const action = button.dataset.wiCombatAction ?? "";
  if (action === "openLocation") return button.dataset.mode === "coverInitial" || button.dataset.mode === "coverReview" ? "combat.cover.confirm" : button.dataset.mode === "initial" ? "combat.chooseLocation" : "combat.adjustLocation";
  return ({ openResponses: "combat.respond", respond: "combat.respond", branchCost: "combat.recordCost", branchCover: "combat.cover.confirm", branchArmorWear: "combat.commitBattleWear", commitSharedWear: "combat.commitBattleWear", editCheck: "combat.editCheck", rerollCheck: "combat.editCheck", recordCost: "combat.recordCost", commitAttackerWear: "combat.commitBattleWear",
    commitDefenderWear: "combat.commitBattleWear", approveProposal: "combat.instinct.approve", disableInstinct: "combat.instinct.disable",
    resolve: "combat.resolve", cancel: "combat.cancel" } as Record<string, WitchIronCommand["type"]>)[action];
}

function api(): WitchIronSystemApi { const value = game.witchIron?.api; if (!value) throw new Error("Witch Iron API is not ready."); return value; }

async function resolveAutomatically(messageUuid: string, record: CombatWorkflowRecord): Promise<void> {
  const result = await api().commands.execute({
    type: "combat.resolve", commandId: record.resolutionReceipt?.commandId ?? createCommandId(), workflowMessageUuid: messageUuid, expectedRevision: record.revision,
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
    position: { width: 620, height: "auto" },
    window: { title: `Injury: ${injury.name}`, resizable: true },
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

async function openLinkedInjury(uuid: string | undefined): Promise<void> {
  const item = uuid ? await fromUuid(uuid).catch(() => null) : null;
  if (item?.documentName === "Item" && item.isOwner) {
    item.sheet?.render(true);
    return;
  }
  ui.notifications.error("The resolved Injury Item could not be found or you do not have permission to open it.");
}

async function openCheckEditor(messageUuid: string, record: CombatWorkflowRecord, role: CombatParticipantRole): Promise<void> {
  const actor = await fromUuid(participant(record, role).actorUuid).catch(() => null);
  if (!game.user.isGM && !(actor?.documentName === "Actor" && actor.isOwner)) return ui.notifications.error("You do not own that combatant's Check.");
  const { openCombatCheckDialog } = await import("./combat-check-dialog.ts");
  openCombatCheckDialog(messageUuid, record, role);
}

async function handleCheckContextMenu(event: MouseEvent, messageUuid: string, record: CombatWorkflowRecord): Promise<void> {
  if (!(["awaitingResponse", "awaitingCost", "awaitingLocation", "awaitingCoverAndInitialLocation", "awaitingCoverReview"].includes(record.status) || record.avoidance)) return;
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

async function maybeCreateInstinctProposal(messageUuid: string, record: CombatWorkflowRecord): Promise<boolean> {
  if (!game.user.isGM || deterministicActiveGm()?.id !== game.user.id || record.proposals?.some((proposal) => proposal.valid)) return false;
  let actorUuid: string | undefined;
  let decisionType: Extract<WitchIronCommand, { type: "combat.instinct.propose" }>["decisionType"] | undefined;
  if (record.status === "awaitingCoverAndInitialLocation" || record.status === "awaitingCoverReview" || record.status === "awaitingLocation") {
    actorUuid = participant(record, record.actingDefender!).actorUuid;
    decisionType = record.status === "awaitingCoverAndInitialLocation" ? "coverAndInitialLocation" : record.status === "awaitingCoverReview" ? "calledShotCoverReview" : "locationChoice";
  } else if (record.status === "awaitingBattleWear") {
    const attacker = participant(record, record.actingAttacker!);
    const defender = participant(record, record.actingDefender!);
    actorUuid = !record.battleWear?.attacker ? attacker.actorUuid : !record.battleWear?.defender ? defender.actorUuid : undefined;
    decisionType = actorUuid ? "battleWearAllocation" : undefined;
  }
  if (!actorUuid || !decisionType || record.disabledInstinctActorUuids?.includes(actorUuid)) return false;
  const actor = await fromUuid(actorUuid).catch(() => null);
  if (actor?.documentName !== "Actor" || actor.system.stats?.score === undefined) return false;
  const profile = await api().combatInstincts.profileForActor(actorUuid).catch(() => undefined);
  if (!profile || profile.executionMode === "askGM") return false;
  const key = `${messageUuid}:${record.revision}:${actorUuid}:${decisionType}`;
  if (automaticProposals.has(key)) return false;
  automaticProposals.add(key);
  const proposed = await api().commands.execute({ type: "combat.instinct.propose", commandId: createCommandId(), workflowMessageUuid: messageUuid,
    expectedRevision: record.revision, actorUuid, decisionType });
  if (!proposed.ok) { automaticProposals.delete(key); return false; }
  const workflow = proposed.data as CombatWorkflowRecord;
  const proposal = [...(workflow.proposals ?? [])].reverse().find((value) => value.valid);
  if (profile.executionMode === "autoCommit" && game.settings.get("witch-iron", "combatInstinctAutoCommit") === true && proposal) {
    await api().commands.execute({ type: "combat.instinct.approve", commandId: createCommandId(), workflowMessageUuid: messageUuid,
      expectedRevision: workflow.revision, proposalId: proposal.proposalId });
  }
  return true;
}

async function hydrateParticipantPortraits(root: HTMLElement): Promise<void> {
  await Promise.all([...root.querySelectorAll<HTMLImageElement>("[data-wi-participant-portrait]")].map(async (image) => {
    const actor = image.dataset.actorUuid ? await fromUuid(image.dataset.actorUuid).catch(() => null) : null;
    if (actor?.documentName !== "Actor") return;
    image.src = actor.img ?? "icons/svg/mystery-man.svg";
    image.alt = `Portrait of ${actor.name}`;
  }));
}

async function appendDurability(root: HTMLElement, record: CombatWorkflowRecord, messageUuid: string): Promise<void> {
  if (record.status !== "awaitingBattleWear" || !record.actingAttacker || !record.actingDefender) return;
  const controls = root.querySelector<HTMLElement>(".wi-combat-controls"); if (!controls) return;
  const attacker = participant(record, record.actingAttacker); const defender = participant(record, record.actingDefender);
  const [attackProfile, defenseProfile, basePreview] = await Promise.all([
    api().combat.profileForActor(attacker.actorUuid, attacker.weaponItemId).catch(() => undefined),
    api().combat.profileForActor(defender.actorUuid).catch(() => undefined),
    api().combat.previewDamageForWorkflow(messageUuid, 0, []).catch(() => undefined),
  ]);
  const location = record.location?.final; const details = document.createElement("p");
  details.className = "wi-durability-preview";
  const weapon = attackProfile?.selectedWeapon;
  const armor = location ? defenseProfile?.armor.filter((item) => item.equipped && item.coveredLocations.includes(location)) : [];
  const weaponQualities = resolveWeaponQualities(weapon?.traitIds ?? []);
  details.textContent = `Weapon durability: ${weapon ? `${weapon.name} ${weapon.wearState.remaining}${weaponQualities.battleWearAllowed ? "" : " (Battle Wear unavailable)"}` : "unarmed"}. Armor durability: ${armor?.map((item) => `${item.name} ${item.wearStateByLocation[location!].remaining}`).join(", ") || "none"}.`;
  controls.prepend(details);
  const baseDamageOutput = controls.querySelector<HTMLElement>("[data-wi-base-damage]");
  if (baseDamageOutput) baseDamageOutput.textContent = basePreview ? compactNumber(basePreview.averageDamage) : "—";
  const baseSoakOutput = controls.querySelector<HTMLElement>("[data-wi-base-soak]");
  if (baseSoakOutput) baseSoakOutput.textContent = basePreview ? compactNumber(basePreview.effectiveProtection) : "—";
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
  const update = () => void updateWearPreviews(controls, record, messageUuid);
  for (const input of controls.querySelectorAll<HTMLInputElement>('input[type="range"]')) input.addEventListener("input", update);
  await updateWearPreviews(controls, record, messageUuid);
}

async function eligibleForRoleButton(button: HTMLButtonElement, record: CombatWorkflowRecord): Promise<boolean> {
  const action = button.dataset.wiCombatAction;
  if (action === "commitAttackerWear" && record.battleWear?.attacker) return false;
  if (action === "commitDefenderWear" && record.battleWear?.defender) return false;
  if (game.user.isGM) return true;
  const branch = button.dataset.defenderId ? record.defenders?.find((entry) => entry.defenderId === button.dataset.defenderId) : undefined;
  if (branch) {
    const actor = await fromUuid(branch.participant.actorUuid);
    return actor?.documentName === "Actor" && actor.isOwner;
  }
  const role = action === "commitAttackerWear" ? record.actingAttacker : action === "commitDefenderWear" ? record.actingDefender
    : action === "editCheck" || action === "rerollCheck" ? button.dataset.role as CombatParticipantRole | undefined : undefined;
  if (!role) return true;
  const actor = await fromUuid(participant(record, role).actorUuid);
  return actor?.documentName === "Actor" && actor.isOwner;
}

async function updateWearPreviews(controls: HTMLElement, record: CombatWorkflowRecord, messageUuid: string): Promise<void> {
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
  const armorWearAllocations = [...controls.querySelectorAll<HTMLInputElement>("[data-wi-armor-wear]")]
    .map((input) => ({ armorItemId: input.dataset.armorItemId ?? "", amount: Number(input.value) })).filter((value) => value.amount > 0);
  const preview = await api().combat.previewDamageForWorkflow(messageUuid, weaponWear, armorWearAllocations).catch(() => undefined);
  if (!preview) return;
  const armorDiceOutput = controls.querySelector<HTMLOutputElement>("[data-wi-armor-dice]");
  if (armorDiceOutput) armorDiceOutput.textContent = `${armorWear}d6`;
  const net = controls.querySelector<HTMLElement>("[data-wi-net-damage-preview]");
  if (net) net.innerHTML = `<span>Net <b class="wi-number">${compactNumber(preview.minimumDamage)}</b> min · <b class="wi-number">${compactNumber(preview.averageDamage)}</b> avg · <b class="wi-number">${compactNumber(preview.maximumDamage)}</b> max</span>`;
}

function compactNumber(value: number): string { return Number.isInteger(value) ? String(value) : value.toFixed(1); }

function participant(record: CombatWorkflowRecord, role: CombatParticipantRole) { return role === "initiator" ? record.initiator : record.opposition; }
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
