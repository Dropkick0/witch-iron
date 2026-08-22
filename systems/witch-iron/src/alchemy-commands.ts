import type {
  AlchemyEffectNodeV1,
  AlchemyIngredientSourceV1,
  CraftingCommandEnvelopeV1,
  CraftingCommandReceiptV1,
  RatedConditionId,
} from "@witch-iron/contracts";
import { executeAlchemyCommand, type AlchemyWorkflowEnvironment } from "./alchemy-workflow.ts";
import { CRAFTING_WORLD_SETTING, normalizeCraftingWorldState } from "./alchemy-state.ts";
import { executeInventoryCommand } from "./inventory-commands.ts";
import { normalizeInventoryState } from "./inventory-state.ts";
import { createCommandExecutor } from "./commands.ts";
import { resolveFoundryAreaTargets } from "./commands.ts";
import { discoverAreaTargets } from "./combat-exchange-v4.ts";
import { createCommandId } from "./ids.ts";
import { readActorEffectState } from "./effect-state.ts";
import { CAMPAIGN_SETTING, normalizeCampaignState } from "./campaign-state.ts";
import { createFoundryGmHubService } from "./gm-hub-foundry.ts";
import { synchronizeAlchemyChat } from "./alchemy-chat.ts";
import { alchemyImmunityForEffect } from "./alchemy-effects.ts";

type Viewer = { id: string; isGM: boolean };
type EffectLedgerEntry = Readonly<{
  receiptId: string;
  commandId: string;
  actorUuid?: string;
  node: Readonly<AlchemyEffectNodeV1>;
  context: Readonly<Record<string, unknown>>;
  contributionId?: string;
  active: boolean;
  createdAt: number;
}>;

export function registerCraftingWorldStateSetting(): void {
  game.settings.register("witch-iron", CRAFTING_WORLD_SETTING, {
    name: "Witch Iron Crafting State",
    scope: "world",
    config: false,
    type: Object,
    default: normalizeCraftingWorldState(undefined),
  });
}

export function createAlchemyCommandExecutor(overrides: Partial<AlchemyWorkflowEnvironment> = {}): (command: CraftingCommandEnvelopeV1) => Promise<Readonly<CraftingCommandReceiptV1>> {
  const environment: AlchemyWorkflowEnvironment = {
    user: () => ({ id: game.user.id, isGM: game.user.isGM }),
    getState: () => normalizeCraftingWorldState(game.settings.get("witch-iron", CRAFTING_WORLD_SETTING)),
    setState: async (state) => { await game.settings.set("witch-iron", CRAFTING_WORLD_SETTING, structuredClone(state)); },
    resolveActor: resolveActor,
    resolveToken: async (uuid) => { const document = await fromUuid(uuid); return (document as any)?.documentName === "Token" ? document as any : null; },
    resolveResolution: async (resolutionId) => await game.witchIron?.api.resolutions.get(resolutionId),
    findSupersedingResolutionIds: async (resolutionId) => {
      const index = await game.witchIron?.api.resolutions.index();
      return (index?.locators ?? [])
        .filter((locator) => locator.links.some((link) => link.relation === "superseded" && link.resolutionId === resolutionId))
        .sort((left, right) => right.updatedAt - left.updatedAt || left.resolutionId.localeCompare(right.resolutionId))
        .map((locator) => locator.resolutionId);
    },
    validateWorkAttestation: async ({ kind, sourceId, actorUuid, reason }) => {
      if (kind === "seasonalAction") {
        const ledger = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).seasonLedger;
        const entry = ledger?.actionEntries.find((candidate) => candidate.entryId === sourceId);
        return Boolean(entry && entry.actorUuid === actorUuid && entry.actionId === "craft" && entry.status === "completed");
      }
      return game.user.isGM && Boolean(reason?.trim()) && sourceId.startsWith("alchemy-attestation:");
    },
    resolveAreaTargets: async ({ center, sourceTokenUuid, radiusFeet, includesSourceToken }) => {
      const resolved = await resolveFoundryAreaTargets({ center, initiatorTokenUuid: sourceTokenUuid, radiusFeet });
      const candidates = discoverAreaTargets({ center: resolved.center, radiusFeet, candidates: resolved.candidates, viewerIsGM: game.user.isGM })
        .filter((entry) => includesSourceToken || entry.tokenUuid !== sourceTokenUuid);
      if (!candidates.length) throw new Error("ALCHEMY_AREA_CONTAINS_NO_ELIGIBLE_TARGETS");
      return Object.freeze(candidates.map((entry) => Object.freeze({ uuid: entry.tokenUuid, name: entry.tokenName, hidden: entry.hidden, actorUuid: entry.actorUuid, actor: null })));
    },
    createId: () => createCommandId(),
    now: () => Date.now(),
    commitIngredients: async (actor, sources, commandId) => commitIngredients(actor, sources, commandId, environment.user()),
    compensateIngredients: async (actor, receiptIds, commandId, reason) => compensateInventory(actor, receiptIds, commandId, reason, environment.user()),
    applyStress: async (actor, amount, commandId) => applyRatedCondition(actor, "stress", amount, commandId, environment.user()),
    compensateStress: async (_actor, receiptIds, commandId) => compensateConditionReceipts(receiptIds, commandId),
    createConcoction: async (actor, source, commandId) => {
      const [item] = await actor.createEmbeddedDocuments("Item", [{ name: source.name, type: "concoction", system: {
        schemaVersion: 2, catalogId: "", catalogVersion: "2.0.0", configurationStatus: "configured", mechanicalValueMode: "explicitFinal",
        quantity: source.quantity, purchaseUnit: "dose", purchaseQuantity: 1, listedCostSilver: 0, encumbrancePerPurchaseUnit: 1,
        inventoryLocation: "carried", equipped: false, instantAccess: false, provenance: "homebrew", revision: 0,
        commandReceipts: [{ commandId, status: "completed", timestamp: Date.now() }], toxicity: source.toxicity,
        description: `Crafted Concoction · Toxicity ${source.toxicity}`, alchemy: structuredClone(source.alchemy),
      } }]);
      if (!item) throw new Error("ALCHEMY_OUTPUT_CREATE_FAILED");
      return { itemId: item.id, itemUuid: item.uuid };
    },
    deleteConcoction: async (actor, itemId) => { if (!actor.items.get(itemId)) return; await actor.deleteEmbeddedDocuments?.("Item", [itemId]); },
    consumeDose: async (actor, itemId, commandId) => {
      const result = await inventory(actor, { type: "inventory.consume", commandId, actorUuid: actor.uuid, expectedRevision: normalizeInventoryState(actor.system.inventory).revision, itemId, quantity: 1, reason: "Alchemy dose use" }, environment.user());
      return { receiptId: commandId, ...(result as object) };
    },
    compensateDose: async (actor, receiptId, commandId) => { await inventory(actor, { type: "inventory.consume.compensate", commandId, actorUuid: actor.uuid, expectedRevision: normalizeInventoryState(actor.system.inventory).revision, originalCommandId: receiptId, reason: "Technical Alchemy use compensation" }, gmViewer()); },
    applyCorruption: async (actor, amount, commandId) => applyRatedCondition(actor, "corruption", amount, commandId, environment.user()),
    compensateCorruption: async (_actor, receiptIds, commandId) => compensateConditionReceipts(receiptIds, commandId),
    applyEffect: async (target, node, context, commandId) => applyEffect(target, node, context, commandId, environment.user()),
    compensateEffects: async (receiptIds, commandId) => compensateEffectReceipts(receiptIds, commandId),
    expireEffect: async (actor, effectReceiptId, commandId) => expireAlchemyEffect(actor, effectReceiptId, commandId),
    restoreEffect: async (actor, snapshot) => restoreAlchemyEffect(actor, snapshot),
    rollFormula: async (formula, purpose) => {
      const roll = await new (globalThis as any).Roll(normalizeFormula(formula)).evaluate();
      const results = (roll.dice ?? []).flatMap((die: any) => (die.results ?? []).filter((entry: any) => entry.active !== false).map((entry: any) => Number(entry.result)));
      return Object.freeze({ receiptId: createCommandId(), results: Object.freeze(results), total: Math.trunc(Number(roll.total ?? 0)), purpose });
    },
    ...overrides,
  };
  return async (command) => {
    const receipt = await executeAlchemyCommand(command, environment);
    await synchronizeAlchemyChat(receipt, environment.getState());
    return receipt;
  };
}

async function commitIngredients(actor: FoundryActorDocument, sources: readonly AlchemyIngredientSourceV1[], commandId: string, user: Viewer): Promise<Readonly<{ receiptIds: readonly string[]; totalSilverValue: number }>> {
  const committed: string[] = [];
  try {
    for (const [index, source] of sources.entries()) {
      if (source.kind === "gmAttestation") continue;
      const childId = `${commandId}:${index}:${source.kind}`;
      if (source.kind === "silver") await inventory(actor, { type: "inventory.silver.spend", commandId: childId, actorUuid: actor.uuid, expectedRevision: normalizeInventoryState(actor.system.inventory).revision, amount: source.amount, reason: "Alchemy ingredients" }, user);
      else await inventory(actor, { type: "inventory.consume", commandId: childId, actorUuid: actor.uuid, expectedRevision: normalizeInventoryState(actor.system.inventory).revision, itemId: source.itemId, quantity: source.quantity, reason: "Alchemy ingredient" }, user);
      committed.push(childId);
    }
    return Object.freeze({ receiptIds: Object.freeze(committed), totalSilverValue: sources.reduce((sum, entry) => sum + (entry.kind === "silver" ? entry.amount : 0), 0) });
  } catch (error) {
    await compensateInventory(actor, committed, `${commandId}:partial`, "Partial Alchemy ingredient commit failed", gmViewer()).catch(() => undefined);
    throw error;
  }
}

async function compensateInventory(actor: FoundryActorDocument, receiptIds: readonly string[], commandId: string, reason: string, user: Viewer): Promise<void> {
  for (const [index, originalCommandId] of [...receiptIds].reverse().entries()) {
    const state = normalizeInventoryState(actor.system.inventory); const original = state.receipts.find((entry) => entry.commandId === originalCommandId);
    if (!original || original.status === "compensated") continue;
    const type = original.commandType === "inventory.silver.spend" ? "inventory.silver.spend.compensate" : original.commandType === "inventory.consume" ? "inventory.consume.compensate" : undefined;
    if (!type) throw new Error(`ALCHEMY_INVENTORY_RECEIPT_NOT_COMPENSABLE:${originalCommandId}`);
    await inventory(actor, { type, commandId: `${commandId}:${index}`, actorUuid: actor.uuid, expectedRevision: state.revision, originalCommandId, reason }, user);
  }
}

async function inventory(actor: FoundryActorDocument, command: any, user: Viewer): Promise<Record<string, unknown>> {
  const result = await executeInventoryCommand(command, { user: () => user, resolveActor: async (uuid) => uuid === actor.uuid ? actor : null, createId: () => createCommandId(), now: () => Date.now(), emit: (event) => Hooks.callAll("witchIron.event", event) });
  if (!result.ok) throw new Error(result.error ?? "ALCHEMY_INVENTORY_COMMAND_FAILED");
  return result.data && typeof result.data === "object" ? result.data as Record<string, unknown> : {};
}

async function applyRatedCondition(actor: FoundryActorDocument, conditionId: RatedConditionId, amount: number, commandId: string, user: Viewer): Promise<readonly string[]> {
  const contributionId = `manual:${commandId}`; const execute = createCommandExecutor({ user: () => user });
  const result = await execute({ type: "condition.apply", actorUuid: actor.uuid, condition: { id: conditionId, rating: amount }, commandId, expectedEffectRevision: readActorEffectState(actor).revision } as any);
  if (!result.ok) throw new Error(result.error ?? "ALCHEMY_CONDITION_COMMIT_FAILED");
  return Object.freeze([encodeReceipt({ kind: "condition", actorUuid: actor.uuid, contributionId })]);
}

async function applyEffect(target: FoundryActorDocument | null, node: Readonly<AlchemyEffectNodeV1>, context: Readonly<Record<string, unknown>>, commandId: string, user: Viewer): Promise<readonly string[]> {
  if (!target && node.automation === "automatic" && !["objectInstruction", "gmInstruction", "informationRequest"].includes(node.kind)) throw new Error("ALCHEMY_EFFECT_TARGET_REQUIRED");
  let contributionId: string | undefined;
  let inverseDocumentSnapshot: Readonly<Record<string, unknown>> | undefined;
  const preventedByImmunity = target ? alchemyImmunityForEffect(target, node, context) : undefined;
  if (target && !preventedByImmunity && node.kind === "conditionAdjust" && node.operation !== "suppress") {
    const amount = resolvedAmount(node.amountFormula, context); const execute = createCommandExecutor({ user: () => user }); contributionId = `manual:${commandId}`;
    const result = node.operation === "apply"
      ? await execute({ type: "condition.apply", actorUuid: target.uuid, condition: { id: node.conditionId as RatedConditionId, rating: amount }, commandId, expectedEffectRevision: readActorEffectState(target).revision } as any)
      : await execute({ type: "condition.reduce", actorUuid: target.uuid, conditionId: node.conditionId as RatedConditionId, amount, commandId, expectedEffectRevision: readActorEffectState(target).revision } as any);
    if (!result.ok) throw new Error(result.error ?? "ALCHEMY_EFFECT_CONDITION_FAILED");
  } else if (target && node.kind === "attack" && node.automation === "automatic") {
    const amount = resolvedAmount(node.damageFormula ?? "", context);
    inverseDocumentSnapshot = snapshotActorDocument(target);
    try { await applyDirectAlchemyDamage(target, amount, commandId, user); }
    catch (error) { await restoreActorDocument(target, inverseDocumentSnapshot); throw error; }
  }
  const receiptId = createCommandId();
  if (target) {
    const entries = alchemyEffectLedger(target); const entry: EffectLedgerEntry = Object.freeze({ receiptId, commandId, actorUuid: target.uuid, node: structuredClone(node), context: { ...structuredClone(context), ...(preventedByImmunity ? { preventedByImmunity } : {}), ...(inverseDocumentSnapshot ? { inverseDocumentSnapshot } : {}) }, ...(contributionId ? { contributionId } : {}), active: !preventedByImmunity && node.duration.kind !== "instant", createdAt: Date.now() });
    try { await target.update({ "system.alchemyEffects": [...entries, entry] }); }
    catch (error) { if (inverseDocumentSnapshot) await restoreActorDocument(target, inverseDocumentSnapshot); throw error; }
  }
  return Object.freeze([encodeReceipt({ kind: "effect", receiptId, actorUuid: target?.uuid, contributionId })]);
}


async function compensateConditionReceipts(receiptIds: readonly string[], commandId: string): Promise<void> { await compensateEffectReceipts(receiptIds, commandId); }
async function compensateEffectReceipts(receiptIds: readonly string[], commandId: string): Promise<void> {
  for (const [index, encoded] of [...receiptIds].reverse().entries()) {
    const receipt = decodeReceipt(encoded); if (!receipt.actorUuid) continue;
    const actor = await resolveActor(receipt.actorUuid); if (!actor) continue;
    const ledgerEntry = receipt.receiptId ? alchemyEffectLedger(actor).find((entry) => entry.receiptId === receipt.receiptId) : undefined;
    const inverseDocumentSnapshot = ledgerEntry?.context?.inverseDocumentSnapshot;
    if (inverseDocumentSnapshot && typeof inverseDocumentSnapshot === "object") { await restoreActorDocument(actor, inverseDocumentSnapshot as Readonly<Record<string, unknown>>); continue; }
    if (receipt.contributionId) {
      const execute = createCommandExecutor({ user: () => gmViewer() });
      const result = await execute({ type: "effect.contribution.remove", commandId: `${commandId}:${index}`, actorUuid: actor.uuid, expectedEffectRevision: readActorEffectState(actor).revision, contributionId: receipt.contributionId } as any);
      if (!result.ok && !String(result.error ?? "").includes("not found")) throw new Error(result.error ?? "ALCHEMY_EFFECT_COMPENSATION_FAILED");
    }
    if (receipt.receiptId) await actor.update({ "system.alchemyEffects": alchemyEffectLedger(actor).map((entry) => entry.receiptId === receipt.receiptId ? { ...entry, active: false } : entry) });
  }
}

async function applyDirectAlchemyDamage(actor: FoundryActorDocument, amount: number, commandId: string, user: Viewer): Promise<void> {
  const execute = createCommandExecutor({ user: () => user });
  const hub = createFoundryGmHubService(execute, () => user);
  const availability = await hub.getAvailability();
  if (!availability.available || availability.hubRevision === undefined) throw new Error(availability.reason ?? "ALCHEMY_DAMAGE_HUB_UNAVAILABLE");
  const preview = await hub.preview({ type: "gmHub.preview.prepare", schemaVersion: 1, commandId: `${commandId}:preview`, expectedHubRevision: availability.hubRevision, providerId: "harm.incomingDamage", targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [actor.uuid], filters: { mob: "exclude" } }, procedureRequest: { mode: "incomingDamage", source: { kind: "fixed", value: amount }, location: { kind: "randomGeneral", policy: "perTarget" }, damageRollPolicy: "perTarget", publicNote: "Alchemy direct damage" }, overrides: [], presentationPolicy: "auditOnly" });
  if (!preview.ok || !preview.data) throw new Error(preview.error ?? "ALCHEMY_DAMAGE_PREVIEW_FAILED");
  const committed = await hub.execute({ type: "gmHub.batch.execute", schemaVersion: 1, commandId: `${commandId}:commit`, expectedHubRevision: availability.hubRevision + 1, previewId: preview.data.previewId, expectedPreviewRevision: preview.data.revision });
  if (!committed.ok) throw new Error(committed.error ?? "ALCHEMY_DAMAGE_COMMIT_FAILED");
}

function snapshotActorDocument(actor: FoundryActorDocument): Readonly<Record<string, unknown>> {
  return Object.freeze({ system: structuredClone(actor.system), items: [...actor.items].map((item) => { const document = item as any; return structuredClone(typeof document.toObject === "function" ? document.toObject() : { _id: item.id, name: item.name, type: item.type, system: item.system }); }) });
}

async function restoreActorDocument(actor: FoundryActorDocument, snapshot: Readonly<Record<string, unknown>>): Promise<void> {
  const items = Array.isArray(snapshot.items) ? snapshot.items as Array<Record<string, unknown>> : [];
  const expectedIds = new Set(items.map((entry) => String(entry._id ?? entry.id ?? "")).filter(Boolean));
  const currentIds = [...actor.items].map((item) => item.id);
  const removeIds = currentIds.filter((id) => !expectedIds.has(id));
  if (removeIds.length) await actor.deleteEmbeddedDocuments?.("Item", removeIds);
  const currentAfterDelete = new Set([...actor.items].map((item) => item.id));
  const update = items.filter((entry) => currentAfterDelete.has(String(entry._id ?? entry.id ?? "")));
  const create = items.filter((entry) => !currentAfterDelete.has(String(entry._id ?? entry.id ?? "")));
  if (update.length) await (actor as any).updateEmbeddedDocuments?.("Item", structuredClone(update));
  if (create.length) await actor.createEmbeddedDocuments?.("Item", structuredClone(create));
  await actor.update({ system: structuredClone(snapshot.system) });
}

async function expireAlchemyEffect(actor: FoundryActorDocument, effectReceiptId: string, commandId: string): Promise<Readonly<{ contributionId?: string; snapshot: Readonly<Record<string, unknown>> }>> {
  const ledger = alchemyEffectLedger(actor);
  const entry = ledger.find((candidate) => candidate.receiptId === effectReceiptId && candidate.active);
  if (!entry) throw new Error("ALCHEMY_ACTIVE_EFFECT_NOT_FOUND");
  if (entry.node.duration.kind === "permanent") throw new Error("ALCHEMY_PERMANENT_EFFECT_CANNOT_EXPIRE");
  const snapshot = Object.freeze({ effects: structuredClone((actor.system as any).effects), conditions: structuredClone((actor.system as any).conditions), alchemyEffects: structuredClone(ledger) });
  if (entry.contributionId) {
    const execute = createCommandExecutor({ user: () => gmViewer() });
    const result = await execute({ type: "effect.contribution.remove", commandId: `${commandId}:contribution`, actorUuid: actor.uuid, expectedEffectRevision: readActorEffectState(actor).revision, contributionId: entry.contributionId } as any);
    if (!result.ok) throw new Error(result.error ?? "ALCHEMY_EFFECT_EXPIRY_FAILED");
  }
  await actor.update({ "system.alchemyEffects": ledger.map((candidate) => candidate.receiptId === effectReceiptId ? { ...candidate, active: false, expiredAt: Date.now(), expiryCommandId: commandId } : candidate) });
  return Object.freeze({ ...(entry.contributionId ? { contributionId: entry.contributionId } : {}), snapshot });
}

async function restoreAlchemyEffect(actor: FoundryActorDocument, snapshot: Readonly<Record<string, unknown>>): Promise<void> {
  await actor.update({ "system.effects": structuredClone(snapshot.effects), "system.conditions": structuredClone(snapshot.conditions), "system.alchemyEffects": structuredClone(snapshot.alchemyEffects) });
}

function alchemyEffectLedger(actor: FoundryActorDocument): readonly EffectLedgerEntry[] { return Array.isArray((actor.system as any).alchemyEffects) ? structuredClone((actor.system as any).alchemyEffects) : []; }
function resolvedAmount(formula: string, context: Readonly<Record<string, unknown>>): number { const value = context.effectAmount ?? Number(formula); if (!Number.isSafeInteger(Number(value)) || Number(value) < 0) throw new Error("ALCHEMY_EFFECT_AMOUNT_INVALID"); return Number(value); }
function normalizeFormula(formula: string): string { return formula.replaceAll("×", "*").replace(/d6\s*x\s*(\d+)/gi, "1d6*$1").replace(/\bd(\d+)\b/gi, "1d$1").replace(/declared/gi, "0"); }
function encodeReceipt(value: Record<string, unknown>): string { return `alchemy:${encodeURIComponent(JSON.stringify(value))}`; }
function decodeReceipt(value: string): { kind?: string; actorUuid?: string; contributionId?: string; receiptId?: string } { try { return JSON.parse(decodeURIComponent(value.replace(/^alchemy:/, ""))); } catch { return {}; } }
export async function resolveAlchemyActor(uuid: string): Promise<FoundryActorDocument | null> {
  // Cross-client fromUuid resolution can collapse a Scene.Token.Actor UUID to
  // its base Actor. Resolve the Token first so an unlinked/synthetic Actor's
  // exact inventory and revision ledger remain authoritative.
  const match = /^Scene\.([^.]+)\.Token\.([^.]+)\.Actor(?:\..+)?$/u.exec(uuid);
  if (match) {
    const tokenUuid = `Scene.${match[1]}.Token.${match[2]}`;
    const placeable = (canvas.tokens.placeables as any[]).find((entry) => (entry.document?.uuid ?? entry.uuid) === tokenUuid);
    if (placeable?.actor?.documentName === "Actor") return placeable.actor as FoundryActorDocument;
    // The authoritative GM may be viewing another Scene (or have no canvas
    // placeable hydrated) when a player submits a command. Resolve the Token
    // document directly from the Scene collection before falling back to
    // fromUuid, which can collapse a synthetic Token Actor to its base Actor.
    const sceneTokenActor = (game as any).scenes?.get(match[1])?.tokens?.get(match[2])?.actor;
    if (sceneTokenActor?.documentName === "Actor") return sceneTokenActor as FoundryActorDocument;
    const token = await fromUuid(tokenUuid) as any;
    if (token?.actor?.documentName === "Actor") return token.actor as FoundryActorDocument;
  }
  const document = await fromUuid(uuid);
  return document?.documentName === "Actor" ? document : null;
}
async function resolveActor(uuid: string): Promise<FoundryActorDocument | null> { return resolveAlchemyActor(uuid); }
function gmViewer(): Viewer { const active = [...game.users].filter((entry) => entry.active && entry.isGM).sort((a, b) => a.id.localeCompare(b.id))[0]; return { id: active?.id ?? game.user.id, isGM: true }; }
