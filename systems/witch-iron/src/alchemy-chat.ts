import type { AlchemyUseWorkflowV1, CraftingCommandReceiptV1, CraftingWorkflowV1, CraftingWorldStateV1 } from "@witch-iron/contracts";

type Locator = Readonly<{ kind: "crafting" | "use"; workflowId: string; revision: number; actorUuid: string }>;

export async function synchronizeAlchemyChat(receipt: Readonly<CraftingCommandReceiptV1>, state: Readonly<CraftingWorldStateV1>): Promise<void> {
  if (typeof ChatMessage === "undefined" || typeof game === "undefined") return;
  const workflowId = String(receipt.result?.workflowId ?? ""); if (!workflowId) return;
  const crafting = state.workflows.find((entry) => entry.workflowId === workflowId);
  const use = state.useWorkflows.find((entry) => entry.workflowId === workflowId);
  if (!crafting && !use) return;
  const locator: Locator = crafting
    ? { kind: "crafting", workflowId, revision: crafting.revision, actorUuid: crafting.crafterActorUuid }
    : { kind: "use", workflowId, revision: use!.revision, actorUuid: use!.sourceActorUuid };
  const existing = [...game.messages ?? []].find((message) => (message as any).flags?.witchIron?.alchemyWorkflow?.workflowId === workflowId);
  const content = crafting ? renderCraftingCard(crafting, state) : renderUseCard(use!);
  const whisper = await participantUserIds(crafting, use);
  const data = { content, whisper, flags: { witchIron: { alchemyWorkflow: locator } } };
  if (existing) await existing.update(data); else await ChatMessage.create({ ...data, speaker: ChatMessage.getSpeaker() });
}

export function registerAlchemyChatActions(): void {
  Hooks.on("renderChatMessageHTML", async (message: FoundryChatMessageDocument, html: HTMLElement) => {
    const locator = (message as any).flags?.witchIron?.alchemyWorkflow as Locator | undefined; if (!locator) return;
    const actor = await fromUuid(locator.actorUuid) as FoundryActorDocument | null;
    const owner = actor?.documentName === "Actor" && (game.user.isGM || actor.testUserPermission?.(game.user, "OWNER") === true);
    for (const button of html.querySelectorAll<HTMLButtonElement>("[data-wi-alchemy-action]")) {
      const action = button.dataset.wiAlchemyAction;
      if (!owner || !actor || !["open-workshop", "continue-use"].includes(String(action))) { button.remove(); continue; }
      if (button.dataset.wiAlchemyBound === "true") continue; button.dataset.wiAlchemyBound = "true";
      button.addEventListener("click", async () => {
        button.disabled = true;
        try { const app = await import("./alchemy-app.ts"); if (action === "open-workshop") await app.openAlchemyWorkspace(actor, { workflowId: locator.workflowId }); else await app.continueAlchemyUse(actor, locator.workflowId); }
        catch (error) { ui.notifications.error(error instanceof Error ? error.message : "The Alchemy workflow could not be reopened."); }
        finally { button.disabled = false; }
      });
    }
  });
}

function renderCraftingCard(workflow: Readonly<CraftingWorkflowV1>, state: Readonly<CraftingWorldStateV1>): string {
  const recipe = state.recipes.find((entry) => entry.recipeId === workflow.recipeId); const terminal = ["completed", "cancelled", "compensated"].includes(workflow.status);
  return `<section class="witch-iron wi-alchemy-chat-card" data-wi-surface="alchemy-crafting-card"><p class="wi-eyebrow">Alchemy batch</p><h3>${escape(recipe?.name ?? "Concoction batch")}</h3><dl><div><dt>Status</dt><dd>${escape(label(workflow.status))}</dd></div><div><dt>Work</dt><dd>${workflow.workCompletedWeeks} / ${workflow.workRequiredWeeks} weeks</dd></div></dl>${terminal ? `<p class="wi-terminal-state">${escape(label(workflow.status))}</p>` : `<button type="button" data-wi-alchemy-action="open-workshop"><i class="fa-solid fa-flask"></i> Open Workshop</button>`}</section>`;
}

function renderUseCard(workflow: Readonly<AlchemyUseWorkflowV1>): string {
  const terminal = ["resolved", "cancelled", "compensated"].includes(workflow.status); const resolved = workflow.targetBranches.filter((entry) => ["resolved", "failed", "cancelled"].includes(entry.status)).length;
  return `<section class="witch-iron wi-alchemy-chat-card" data-wi-surface="alchemy-use-card"><p class="wi-eyebrow">Concoction use</p><h3>${escape(label(workflow.status))}</h3><dl><div><dt>Targets</dt><dd>${resolved} / ${workflow.targetBranches.length} resolved</dd></div><div><dt>Delivery</dt><dd>${escape(label(workflow.deliveryId))}</dd></div></dl>${terminal ? `<p class="wi-terminal-state">${escape(label(workflow.status))}</p>` : `<button type="button" data-wi-alchemy-action="continue-use"><i class="fa-solid fa-forward"></i> Continue Use</button>`}</section>`;
}

async function participantUserIds(crafting?: Readonly<CraftingWorkflowV1>, use?: Readonly<AlchemyUseWorkflowV1>): Promise<string[]> {
  const actorUuids = new Set<string>(crafting ? [crafting.crafterActorUuid] : [use!.sourceActorUuid, ...use!.targetBranches.flatMap((entry) => entry.actorUuid ? [entry.actorUuid] : [])]); const ids = new Set<string>();
  for (const user of game.users ?? []) if (user.isGM) ids.add(user.id);
  for (const actorUuid of actorUuids) { const actor = await fromUuid(actorUuid) as any; for (const [userId, level] of Object.entries(actor?.ownership ?? {})) if (Number(level) >= 3) ids.add(userId); }
  return [...ids].sort();
}

function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("-", " ").replace(/\b\w/g, (character) => character.toUpperCase()); }
function escape(value: string): string { return foundry.utils.escapeHTML(String(value)); }
