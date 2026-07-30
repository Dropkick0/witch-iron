import { type ActorCheckStatId, type CheckContext, type RatedConditionId } from "@witch-iron/contracts";
import { openCheckBuilder } from "./check-builder-dialog.ts";
import { createCommandId } from "./ids.ts";
import { readWitchIronMessageFlags } from "./message-flags.ts";
import { deterministicActiveGm } from "./socket.ts";

const ROUND_RECOVERY = ["entangle", "helpless", "stun"] as const;
const HOUR_RECOVERY = ["blind", "deaf", "pain"] as const;

export function registerMedicalAutomation(): void {
  Hooks.on("updateCombat", (combat: any, changes: Record<string, unknown>) => {
    if (changes.turn === undefined && changes.round === undefined) return;
    if (!isActiveGm()) return;
    void resolveCompletedTurn(combat).catch(notifyError);
  });
  Hooks.on("updateWorldTime", (worldTime: number, delta: number) => {
    if (!isActiveGm() || !Number.isFinite(delta) || delta <= 0) return;
    void resolveElapsedHours(worldTime, delta).catch(notifyError);
  });
  Hooks.on("renderChatMessageHTML", (message: FoundryChatMessageDocument, html: HTMLElement) => {
    const pending = medicalMortality(message);
    if (!pending) return;
    const button = html.querySelector<HTMLButtonElement>("[data-wi-medical-mortality]");
    button?.addEventListener("click", () => void resolveMortalityCheck({
      ...pending, mortalityRollReceiptUuid: message.uuid,
    }).catch(notifyError));
  });
}

async function resolveCompletedTurn(combat: any): Promise<void> {
  const previous = combat.previous;
  const combatant = previous?.combatantId ? combat.combatants?.get(previous.combatantId) : undefined;
  const actor = combatant?.actor as FoundryActorDocument | undefined;
  if (!actor) return;
  const turnId = `${combat.uuid}:${Number(previous.round ?? combat.round ?? 0)}:${Number(previous.turn ?? 0)}:${actor.uuid}`;
  for (const conditionId of ROUND_RECOVERY) await care(actor, conditionId, 1, `round:${turnId}:${conditionId}`);
  const profile = await medicalApi().medical.getActorProfile(actor.uuid);
  if (profile.mortalityTotal <= 0) {
    await executeRound(actor, turnId, 6);
    return;
  }
  const roll = await new (globalThis as any).Roll("1d6").evaluate();
  const mortalityRoll = Number(roll.total);
  if (mortalityRoll > profile.mortalityTotal) {
    await executeRound(actor, turnId, mortalityRoll);
    return;
  }
  if (existingMortalityCard(turnId)) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<article class="witch-iron chat-card medical-card"><header><strong>End-Round Hazard Check Required</strong></header>
      <p>${escapeHtml(actor.name)} rolled <strong>${mortalityRoll}</strong> against Aflame + Bleed + Poison <strong>${profile.mortalityTotal}</strong>.</p>
      <button type="button" data-wi-medical-mortality>Make Hardship Quarrel</button></article>`,
    flags: { "witch-iron": { type: "medical", medicalMortality: {
      actorUuid: actor.uuid, actorTurnId: turnId, mortalityRoll, mortalityTotal: profile.mortalityTotal,
    } } },
  });
}

async function resolveElapsedHours(worldTime: number, delta: number): Promise<void> {
  const first = Math.floor((worldTime - delta) / 3600) + 1;
  const last = Math.floor(worldTime / 3600);
  if (last < first) return;
  for (let hour = first; hour <= last; hour += 1) {
    for (const actor of game.actors ?? []) {
      if (actor.type === "line") continue;
      for (const conditionId of HOUR_RECOVERY) await care(actor, conditionId, 1, `hour:${hour}:${conditionId}`);
    }
  }
}

async function care(actor: FoundryActorDocument, conditionId: RatedConditionId, amount: number, intervalId: string): Promise<void> {
  if (!Number(actor.system.conditions?.find((entry: any) => entry.id === conditionId)?.rating ?? 0)) return;
  const profile = await medicalApi().medical.getActorProfile(actor.uuid);
  const result = await medicalApi().commands.execute({
    type: "medical.condition.care", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
    expectedActorRevisions: [actorExpectation(profile)],
    actorUuid: actor.uuid, conditionId, amount, intervalId,
  });
  if (!result.ok && !/NO_REVERSIBLE_CONDITION|ALREADY_RESOLVED/u.test(result.error ?? "")) throw new Error(result.error);
}

async function executeRound(
  actor: FoundryActorDocument, actorTurnId: string, mortalityRoll: number,
  checkReceiptUuid?: string, mortalityRollReceiptUuid?: string,
): Promise<void> {
  const profile = await medicalApi().medical.getActorProfile(actor.uuid);
  const result = await medicalApi().commands.execute({
    type: "medical.actorRound.resolve", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
    expectedActorRevisions: [actorExpectation(profile)],
    actorUuid: actor.uuid, actorTurnId, mortalityRoll,
    ...(checkReceiptUuid ? { checkReceiptUuid } : {}),
    ...(mortalityRollReceiptUuid ? { mortalityRollReceiptUuid } : {}),
  });
  if (!result.ok && !/ACTOR_ROUND_ALREADY_RESOLVED/u.test(result.error ?? "")) throw new Error(result.error);
}

async function resolveMortalityCheck(pending: {
  actorUuid: string; actorTurnId: string; mortalityRoll: number; mortalityTotal: number;
  mortalityRollReceiptUuid: string;
}): Promise<void> {
  const actor = await fromUuid(pending.actorUuid) as FoundryActorDocument | null;
  if (!actor) throw new Error("The end-round hazard Actor no longer exists.");
  if (!game.user.isGM && actor.testUserPermission?.(game.user, "OWNER") !== true) throw new Error("Only the Actor owner or GM may roll this end-round hazard Check.");
  const statId: ActorCheckStatId = actor.type === "npc" ? "score" : "robustness";
  const context: CheckContext = { actorUuid: actor.uuid, statId, purpose: "quarrel", tags: ["physical"] };
  openCheckBuilder(context, "End-Round Hazard · Hardship", undefined, async (assembledContext, setup) => {
    const check = await medicalApi().commands.execute({
      type: "check.roll", actorUuid: actor.uuid, statId, label: "End-Round Hazard · Hardship",
      request: {}, context: assembledContext, setup, createChatMessage: false,
    });
    if (!check.ok || !check.data) throw new Error(check.error ?? "The end-round hazard Check failed.");
    const result = structuredClone(check.data) as Record<string, unknown>;
    const message = await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<article class="witch-iron chat-card check-card"><header><strong>End-Round Hazard · Hardship</strong></header><p>Hits: <strong>${Number(result.hits)}</strong></p></article>`,
      flags: { "witch-iron": { type: "check", result } },
    }) as FoundryChatMessageDocument;
    await executeRound(actor, pending.actorTurnId, pending.mortalityRoll, message.uuid, pending.mortalityRollReceiptUuid);
  });
}

function existingMortalityCard(actorTurnId: string): boolean {
  return [...(game.messages ?? [])].some((message: any) =>
    medicalMortality(message)?.actorTurnId === actorTurnId);
}
function medicalMortality(message: unknown): {
  actorUuid: string; actorTurnId: string; mortalityRoll: number; mortalityTotal: number;
} | undefined {
  const value = readWitchIronMessageFlags(message as any)?.medicalMortality as
    | Record<string, unknown>
    | undefined;
  if (!value
    || typeof value.actorUuid !== "string"
    || typeof value.actorTurnId !== "string"
    || !Number.isInteger(value.mortalityRoll)
    || !Number.isInteger(value.mortalityTotal)) return undefined;
  return {
    actorUuid: value.actorUuid,
    actorTurnId: value.actorTurnId,
    mortalityRoll: Number(value.mortalityRoll),
    mortalityTotal: Number(value.mortalityTotal),
  };
}
function isActiveGm(): boolean { return Boolean(game.user.isGM && deterministicActiveGm()?.id === game.user.id); }
function medicalApi() {
  if (!game.witchIron?.api) throw new Error("Witch Iron API is not ready.");
  return game.witchIron.api;
}
function notifyError(error: unknown): void { ui.notifications.error(error instanceof Error ? error.message : String(error)); }
function actorExpectation(profile: import("@witch-iron/contracts").MedicalActorProfile) {
  return { actorUuid: profile.actorUuid, effectRevision: profile.effectRevision, inventoryRevision: profile.inventoryRevision };
}
function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
