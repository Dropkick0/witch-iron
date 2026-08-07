import type { ActorCheckStatId, CastingCommandEnvelopeV1, CastingWorkflowRecordV1 } from "@witch-iron/contracts";
import { createCommandId } from "../ids.ts";
import { setAsyncControlState } from "../ui-interactions.ts";

export function registerCastingCardActions(): void {
  Hooks.on("renderChatMessageHTML", async (message: FoundryChatMessageDocument, html: HTMLElement) => {
    const workflow = (message as any).flags?.witchIron?.castingWorkflow as CastingWorkflowRecordV1 | undefined;
    if (!workflow) return;
    const actor = await fromUuid(workflow.casterActorUuid);
    const owner = actor?.documentName === "Actor" && (game.user.isGM || actor.testUserPermission?.(game.user, "OWNER") === true);
    for (const button of html.querySelectorAll<HTMLButtonElement>("[data-wi-casting-action]")) {
      const kind = button.dataset.wiCastingAction as CastingCommandEnvelopeV1["kind"] | undefined;
      const branch = workflow.branches.find((entry) => entry.branchId === button.dataset.branchId);
      const branchActor = branch ? await fromUuid(branch.actorUuid) : null;
      const branchOwner = branchActor?.documentName === "Actor" && (game.user.isGM || branchActor.testUserPermission?.(game.user, "OWNER") === true);
      const gmOnly = kind === "casting.resolveBacklash" || kind === "casting.submitGmInput" || kind === "casting.commit" || kind === "casting.recover" || kind === "casting.correct";
      const permitted = kind === "casting.submitTargetResponse" ? branchOwner : gmOnly ? game.user.isGM : owner;
      if (!kind || !permitted) { button.remove(); continue; }
      if (button.dataset.wiCastingBound === "true") continue;
      button.dataset.wiCastingBound = "true";
      button.addEventListener("click", async () => {
        setAsyncControlState(button, true, "Working…");
        try {
          const payload: Record<string, unknown> = {};
          if (button.dataset.payment) payload.payment = button.dataset.payment;
          if (button.dataset.confirm) payload.confirm = button.dataset.confirm === "true";
          if (button.dataset.branchId) payload.branchId = button.dataset.branchId;
          if (button.dataset.resolutionId) payload.resolutionId = button.dataset.resolutionId;
          if (kind === "casting.submitTargetResponse" && branch) { const resolutionId = await rollCastingResponse(branch.actorUuid, workflow); if (!resolutionId) return; payload.resolutionId = resolutionId; }
          if (kind === "casting.recover") { const recovery = await recoveryPayload(); if (!recovery) return; Object.assign(payload, recovery); }
          const gmChoice = button.closest(".wi-casting-card")?.querySelector<HTMLSelectElement>("[data-wi-gm-choice]");
          if (gmChoice?.value) payload.choice = gmChoice.value;
          const result = await game.witchIron!.api.casting.execute({ schemaVersion: 1, commandId: createCommandId(), kind, representedUserId: game.user.id, workflowMessageUuid: message.uuid, expectedWorkflowRevision: workflow.revision, actorUuid: workflow.casterActorUuid, tokenUuid: workflow.casterTokenUuid, itemUuid: workflow.sourceItemUuid, payload });
          if (!result.ok) ui.notifications.error(result.error ?? "The Casting action failed.");
        } catch (error) {
          ui.notifications.error(error instanceof Error ? error.message : "The Casting action failed.");
        } finally { setAsyncControlState(button, false); }
      });
    }
  });
}

async function recoveryPayload(): Promise<Record<string, unknown> | undefined> {
  const content = `<section class="wi-staged-workflow wi-app-body"><p>Retry preserves every prior receipt and reuses the original idempotency keys.</p><label>Recovery plan <select name="plan"><option value="retry">Retry pending commit</option><option value="compensate">Compensate only if nothing committed</option></select></label><label>Audit reason <textarea name="auditReason" required></textarea></label></section>`;
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const result = await DialogV2.wait({ classes: ["witch-iron", "wi-dialog"], position: { width: 480, height: "auto" }, window: { title: "Recover Casting", resizable: true }, content, buttons: [{ action: "recover", label: "Apply Recovery", icon: "fa-solid fa-rotate", default: true, callback: (_event: Event, button: HTMLButtonElement) => ({ plan: button.closest("form")?.querySelector<HTMLSelectElement>('[name="plan"]')?.value, auditReason: button.closest("form")?.querySelector<HTMLTextAreaElement>('[name="auditReason"]')?.value.trim() }) }, { action: "cancel", label: "Cancel" }] });
  if (!result || typeof result !== "object") return undefined;
  if (!String((result as any).auditReason ?? "")) { ui.notifications.warn("Enter an audit reason before recovery."); return undefined; }
  return result as Record<string, unknown>;
}

async function rollCastingResponse(actorUuid: string, workflow: CastingWorkflowRecordV1): Promise<string | undefined> {
  const request = workflow.powerSnapshot.effects.find((node) => node.kind === "quarrelRequest");
  if (!request) throw new Error("This Casting has no response Check request.");
  const statId = await chooseResponseStat(request.statId);
  if (!statId) return undefined;
  const preview = await game.witchIron!.api.rules.preview({ schemaVersion: 1, actorUuid, actionId: "general.ability", statId } as any);
  const selectedIds = preview.legalSelections.filter((entry: any) => entry.selection !== "optional").map((entry: any) => entry.selectionId);
  const result = await game.witchIron!.api.commands.execute({ type: "check.rollV2", commandId: createCommandId(), previewId: preview.previewId, sourceRevision: preview.sourceRevision, contextDigest: preview.contextDigest, selectedIds, createChatMessage: true } as any);
  if (!result.ok) throw new Error(result.error ?? "The response Check could not be rolled.");
  const resolutionId = String((result.data as { resolutionId?: string } | undefined)?.resolutionId ?? "");
  if (!resolutionId) throw new Error("The response Check did not produce an authoritative resolution.");
  return resolutionId;
}

async function chooseResponseStat(requested: string): Promise<ActorCheckStatId | undefined> {
  const abilities: ActorCheckStatId[] = ["muscle", "robustness", "agility", "quickness", "finesse", "intelligence", "willpower", "personality"];
  if (abilities.includes(requested as ActorCheckStatId)) return requested as ActorCheckStatId;
  const content = `<section class="wi-staged-workflow wi-app-body"><p>Choose the Ability used to resist this Power.</p><label>Ability <select name="statId">${abilities.map((id) => `<option value="${id}">${id[0]!.toUpperCase()}${id.slice(1)}</option>`).join("")}</select></label></section>`;
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const result = await DialogV2.wait({ classes: ["witch-iron", "wi-dialog"], position: { width: 420, height: "auto" }, window: { title: "Respond to Power", resizable: true }, content, buttons: [{ action: "roll", label: "Roll Response", icon: "fa-solid fa-dice-d10", default: true, callback: (_event: Event, button: HTMLButtonElement) => button.closest("form")?.querySelector<HTMLSelectElement>('select[name="statId"]')?.value }, { action: "cancel", label: "Cancel" }] });
  return abilities.includes(result as ActorCheckStatId) ? result as ActorCheckStatId : undefined;
}
