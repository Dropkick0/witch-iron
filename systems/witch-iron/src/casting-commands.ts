import type { CastingCommandEnvelopeV1, CommandResult } from "@witch-iron/contracts";
import { createCommandExecutor } from "./commands.ts";
import { executeCastingCommand, type CastingMessageDocument, type CastingWorkflowEnvironment } from "./casting-workflow.ts";
import { readActorEffectState } from "./effect-state.ts";
import { createCommandId } from "./ids.ts";
import { CASTING_WORLD_SETTING, normalizeCastingWorldState } from "./casting-state.ts";
import { createFoundryGmHubService } from "./gm-hub-foundry.ts";
import { executeInventoryCommand } from "./inventory-commands.ts";
import { normalizeInventoryState } from "./inventory-state.ts";

export function createCastingCommandExecutor(overrides: Partial<CastingWorkflowEnvironment> = {}): (command: CastingCommandEnvelopeV1) => Promise<CommandResult> {
  const environment: CastingWorkflowEnvironment = {
    user: () => game.user,
    activeGmId: () => [...game.users].filter((user) => user.active && user.isGM).sort((left, right) => left.id.localeCompare(right.id))[0]?.id,
    resolveActor: async (uuid) => { const document = await fromUuid(uuid); return document?.documentName === "Actor" ? document : null; },
    resolveToken: async (uuid) => { const document = await fromUuid(uuid); return (document as any)?.documentName === "Token" ? document as any : null; },
    isTokenWithinFeet: async (sourceTokenUuid, targetTokenUuid, distance) => {
      const [source, target] = await Promise.all([fromUuid(sourceTokenUuid), fromUuid(targetTokenUuid)]) as any[];
      if (!source || !target || source.documentName !== "Token" || target.documentName !== "Token" || source.parent?.uuid !== target.parent?.uuid) return false;
      const gridSize = Number(source.parent?.grid?.size ?? 0); const gridDistance = Number(source.parent?.grid?.distance ?? 0);
      if (!(gridSize > 0) || !(gridDistance > 0)) return false;
      const sourceX = Number(source.x) + Number(source.width ?? 1) * gridSize / 2; const sourceY = Number(source.y) + Number(source.height ?? 1) * gridSize / 2;
      const targetX = Number(target.x) + Number(target.width ?? 1) * gridSize / 2; const targetY = Number(target.y) + Number(target.height ?? 1) * gridSize / 2;
      return Math.hypot(targetX - sourceX, targetY - sourceY) / gridSize * gridDistance <= distance;
    },
    resolveItem: async (uuid) => { const document = await fromUuid(uuid); return document?.documentName === "Item" ? document : null; },
    resolveMessage: async (uuid) => { const document = await fromUuid(uuid); return document?.documentName === "ChatMessage" ? document as unknown as CastingMessageDocument : null; },
    listActors: () => game.actors ?? [],
    createMessage: async (data) => {
      const requested = data.speaker as { actor?: string; token?: string } | undefined;
      const token = requested?.token ? await fromUuid(requested.token) as any : null;
      const actor = token?.documentName === "Token" ? token.actor : requested?.actor ? game.actors?.get(requested.actor) : null;
      const speaker = ChatMessage.getSpeaker({ ...(actor ? { actor } : {}), ...(token?.documentName === "Token" ? { token } : {}) });
      return await ChatMessage.create({ ...data, speaker }) as unknown as CastingMessageDocument;
    },
    findWorkflowByCommandId: async (commandId) => [...game.messages ?? []].find((message) =>
      (message as any).flags?.witchIron?.castingWorkflow?.receipts?.some((receipt: { commandId?: string }) => receipt.commandId === commandId)) as unknown as CastingMessageDocument ?? null,
    createId: () => createCommandId(), now: () => Date.now(), random: () => Math.random(),
    emit: (event) => Hooks.callAll("witchIron.event", event),
    getWorldState: () => normalizeCastingWorldState(game.settings.get("witch-iron", CASTING_WORLD_SETTING)),
    setWorldState: async (state) => { await game.settings.set("witch-iron", CASTING_WORLD_SETTING, structuredClone(state)); },
    resolveCheckResolution: async (resolutionId) => await game.witchIron?.api.resolutions.get(resolutionId),
    consumeInventoryItem: async (actor, itemId, quantity, commandId, reason) => {
      const result = await executeInventoryCommand({ type: "inventory.consume", commandId, actorUuid: actor.uuid, expectedRevision: normalizeInventoryState(actor.system.inventory).revision, itemId, quantity, reason }, { user: () => environment.user(), resolveActor: async (uuid) => uuid === actor.uuid ? actor : null, createId: () => createCommandId(), now: () => Date.now(), emit: (event) => Hooks.callAll("witchIron.event", event) });
      if (!result.ok || !result.data) throw new Error(result.error ?? "CASTING_INVENTORY_CONSUMPTION_FAILED");
      return { itemUuid: String((result.data as any).itemUuid ?? ""), catalogId: String((result.data as any).catalogId ?? "") };
    },
    compensateInventoryConsumption: async (actor, originalCommandId, commandId, reason) => {
      const result = await executeInventoryCommand({ type: "inventory.consume.compensate", commandId, actorUuid: actor.uuid, expectedRevision: normalizeInventoryState(actor.system.inventory).revision, originalCommandId, reason }, { user: () => environment.user(), resolveActor: async (uuid) => uuid === actor.uuid ? actor : null, createId: () => createCommandId(), now: () => Date.now(), emit: (event) => Hooks.callAll("witchIron.event", event) });
      if (!result.ok) throw new Error(result.error ?? "CASTING_INVENTORY_COMPENSATION_FAILED");
    },
    applyCondition: async (actor, conditionId, amount, commandId, location) => {
      const execute = createCommandExecutor({ user: () => environment.user() });
      const result = await execute({ type: "condition.apply", actorUuid: actor.uuid, condition: { id: conditionId, rating: amount, ...(location ? { location } : {}) }, commandId: `${commandId}:condition:${conditionId}`, expectedEffectRevision: readActorEffectState(actor).revision } as any);
      if (!result.ok) throw new Error(result.error ?? "CASTING_CONDITION_COMMIT_FAILED");
      return result.data && typeof result.data === "object" && "resolutionId" in result.data ? [String((result.data as any).resolutionId)] : [];
    },
    applyDamage: async (actor, amount, location, commandId) => {
      const execute = createCommandExecutor({ user: () => environment.user() });
      const hub = createFoundryGmHubService(execute, () => environment.user());
      const availability = await hub.getAvailability(); if (!availability.available || availability.hubRevision === undefined) throw new Error(availability.reason ?? "CASTING_DAMAGE_HUB_UNAVAILABLE");
      const preview = await hub.preview({ type: "gmHub.preview.prepare", schemaVersion: 1, commandId: `${commandId}:preview`, expectedHubRevision: availability.hubRevision, providerId: "harm.incomingDamage", targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [actor.uuid], filters: { mob: "exclude" } }, procedureRequest: { mode: "incomingDamage", source: { kind: "fixed", value: amount }, location: { kind: "general", location: location as any }, damageRollPolicy: "perTarget", publicNote: "Power effect" }, overrides: [], presentationPolicy: "auditOnly" });
      if (!preview.ok || !preview.data) throw new Error(preview.error ?? "CASTING_DAMAGE_PREVIEW_FAILED");
      const batch = await hub.execute({ type: "gmHub.batch.execute", schemaVersion: 1, commandId: `${commandId}:commit`, expectedHubRevision: availability.hubRevision + 1, previewId: preview.data.previewId, expectedPreviewRevision: preview.data.revision });
      if (!batch.ok || !batch.data) throw new Error(batch.error ?? "CASTING_DAMAGE_COMMIT_FAILED");
      return [...new Set([batch.data.batchId, ...collectResolutionIds(batch.data.targets.map((target) => target.result))])];
    },
    ...overrides,
  };
  return (command) => executeCastingCommand(command, environment);
}

function collectResolutionIds(value: unknown): string[] {
  const ids: string[] = [];
  const visit = (entry: unknown): void => {
    if (!entry || typeof entry !== "object") return;
    for (const [key, child] of Object.entries(entry as Record<string, unknown>)) {
      if ((key === "resolutionId" || key === "resolutionIds") && typeof child === "string") ids.push(child);
      else if (key === "resolutionIds" && Array.isArray(child)) ids.push(...child.filter((item): item is string => typeof item === "string"));
      else if (Array.isArray(child)) child.forEach(visit); else visit(child);
    }
  };
  visit(value); return ids;
}
