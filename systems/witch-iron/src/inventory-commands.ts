import {
  INVENTORY_SCHEMA_VERSION,
  WITCH_IRON_API_VERSION,
  type CommandResult,
  type InventoryCommand,
  type InventoryCommandReceiptV1,
  type InventoryEventV1,
  type InventoryStateV1,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import { ALCHEMY_RANKED_EFFECTS, CANONICAL_TRAPPINGS_CATALOG, canMergeStacks, catalogEntry, instantAccessCapacity } from "@witch-iron/rules";
import { catalogItemSource } from "./catalog-items.ts";
import { normalizeInventoryItemData, normalizeInventoryState } from "./inventory-state.ts";

export interface InventoryCommandEnvironment {
  user(): { id: string; isGM: boolean };
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  createId(): string;
  now(): number;
  emit(event: WitchIronEvent): void;
}

export async function executeInventoryCommand(command: InventoryCommand, environment: InventoryCommandEnvironment): Promise<CommandResult> {
  const actor = await environment.resolveActor(command.actorUuid);
  if (!actor) throw new Error(`Actor not found: ${command.actorUuid}`);
  const user = environment.user();
  if (!user.isGM && !actor.isOwner && actor.testUserPermission?.(user.id, "OWNER") !== true) throw new Error("Actor ownership is required.");
  const state = normalizeInventoryState(actor.system.inventory);
  const previous = state.receipts.find((receipt) => receipt.commandId === command.commandId);
  if (previous) {
    if (previous.commandHash !== commandHash(command)) throw new Error("COMMAND_ID_REUSED");
    if (previous.status === "completed") return { ok: true, commandType: command.type, data: structuredClone(previous.result), events: [] };
    if (previous.status === "compensated") throw new Error("COMMAND_COMPENSATED");
  }
  if (state.revision !== command.expectedRevision) throw new Error("INVENTORY_REVISION_CONFLICT");
  if (!command.commandId.trim()) throw new Error("Command ID is required.");
  const prepared = previous ?? makePrepared(command, state, environment.now());
  if (!previous) await actor.update({ "system.inventory.receipts": [...state.receipts, prepared] });

  const compensableItem = command.type === "inventory.consume"
    ? actor.items.get(command.itemId)
    : command.type === "inventory.consume.compensate"
      ? actor.items.get(String(state.receipts.find((entry) => entry.commandId === command.originalCommandId)?.result?.itemId ?? ""))
      : undefined;
  const itemSnapshot = compensableItem ? {
    id: compensableItem.id,
    item: compensableItem,
    quantity: compensableItem.system.quantity,
    revision: compensableItem.system.revision,
    source: { _id: compensableItem.id, name: compensableItem.name, type: compensableItem.type, system: structuredClone(compensableItem.system) },
  } : undefined;

  try {
    const data = await applyCommand(command, actor, state, environment);
    const event = makeEvent(command, state.revision, environment, data);
    const completed = { ...prepared, status: "completed" as const, resultingRevision: state.revision + 1, completedAt: environment.now(), eventIds: [event.eventId], result: freezeDeep(structuredClone(data)) };
    const priorReceipts = command.type === "inventory.consume.compensate" || command.type === "inventory.silver.spend.compensate"
      ? state.receipts.map((entry) => entry.commandId === command.originalCommandId ? { ...entry, status: "compensated" as const, compensationResult: freezeDeep({ compensationCommandId: command.commandId, reason: command.reason }) } : entry)
      : state.receipts;
    const next: InventoryStateV1 = {
      ...state, schemaVersion: INVENTORY_SCHEMA_VERSION, revision: state.revision + 1,
      receipts: [...priorReceipts.filter((receipt) => receipt.commandId !== command.commandId), completed],
      events: [...state.events, event],
      ...(command.type === "inventory.silver.correct" ? { silver: command.silver } : {}),
      ...(command.type === "inventory.silver.spend" || command.type === "inventory.silver.spend.compensate" ? { silver: Number(data.silver) } : {}),
      ...(command.type === "inventory.correct" ? inventoryCorrection(command.patch) : {}),
      ...(command.type === "inventory.reconcile" ? { legacyManualEncumbrance: 0, migrationWarnings: [] } : {}),
    };
    await actor.update({ "system.inventory": structuredClone(next) });
    const publicEvent: WitchIronEvent = freezeDeep({ id: event.eventId, type: event.type, timestamp: event.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: event.revisionAfter, actingUserId: event.userId, payload: event.payload });
    environment.emit(publicEvent);
    return { ok: true, commandType: command.type, data, events: [publicEvent] };
  } catch (error) {
    if (itemSnapshot) {
      const current = actor.items.get(itemSnapshot.id);
      if (current) await current.update({ "system.quantity": itemSnapshot.quantity, "system.revision": itemSnapshot.revision }).catch(() => undefined);
      else await actor.createEmbeddedDocuments("Item", [itemSnapshot.source], { keepId: true }).catch(() => undefined);
    }
    const compensated: InventoryCommandReceiptV1 = {
      ...prepared, status: "compensated", resultingRevision: state.revision, completedAt: environment.now(), eventIds: [],
      compensationResult: { error: error instanceof Error ? error.message : String(error), mutation: "No authoritative inventory revision committed." },
    };
    await actor.update({ "system.inventory.receipts": [...state.receipts.filter((receipt) => receipt.commandId !== command.commandId), compensated] }).catch(() => undefined);
    throw error;
  }
}

async function applyCommand(command: InventoryCommand, actor: FoundryActorDocument, state: InventoryStateV1, environment: InventoryCommandEnvironment): Promise<Record<string, unknown>> {
  switch (command.type) {
    case "inventory.addCanonical": {
      const entry = catalogEntry(command.catalogId);
      if (!entry) throw new Error("UNKNOWN_CATALOG_ENTRY");
      if (entry.type === "service") throw new Error("Services are inspect-only until 1.3.0.");
      const source = catalogItemSource(entry, command.quantity ?? entry.purchaseQuantity);
      const system = source.system as Record<string, unknown>;
      system.inventoryLocation = command.location ?? "carried";
      const [created] = await actor.createEmbeddedDocuments("Item", [source]);
      if (!created) throw new Error("ITEM_CREATE_FAILED");
      return { actorUuid: actor.uuid, itemId: created.id, itemUuid: created.uuid, catalogId: entry.id, quantity: system.quantity };
    }
    case "inventory.createHomebrew": {
      if (!command.name.trim()) throw new Error("Homebrew Item name is required.");
      const source = homebrewSource(command.itemType, command.name.trim(), command.data);
      const [created] = await actor.createEmbeddedDocuments("Item", [source]);
      if (!created) throw new Error("ITEM_CREATE_FAILED");
      return { actorUuid: actor.uuid, itemId: created.id, itemUuid: created.uuid, configurationStatus: "needsConfiguration" };
    }
    case "inventory.configure": {
      const item = requireItem(actor, command.itemId);
      if (command.gmOverride && !environment.user().isGM) throw new Error("Only a GM may override configuration restrictions.");
      if (normalizeInventoryItemData(item).provenance === "legacy" && !environment.user().isGM) {
        throw new Error("Only a GM may resolve an ambiguous migrated Item.");
      }
      const patch = sanitizeConfigurationPatch(command.data, environment.user().isGM);
      await item.update({ ...Object.fromEntries(Object.entries(patch).map(([key, value]) => [`system.${key}`, value])), "system.configurationStatus": "configured", "system.revision": normalizeInventoryItemData(item).revision + 1 });
      return { actorUuid: actor.uuid, itemId: item.id, configured: true };
    }
    case "inventory.move": {
      const item = requireItem(actor, command.itemId);
      await item.update({ "system.inventoryLocation": command.location, ...(command.location === "stored" ? { "system.equipped": false, "system.instantAccess": false } : {}), "system.revision": normalizeInventoryItemData(item).revision + 1 });
      return { actorUuid: actor.uuid, itemId: item.id, location: command.location };
    }
    case "inventory.equip": {
      const item = requireItem(actor, command.itemId, ["weapon", "armor"]);
      const data = normalizeInventoryItemData(item);
      if (data.inventoryLocation !== "carried") throw new Error("Only carried Items can be equipped.");
      if (data.configurationStatus !== "configured" && !command.gmOverride) throw new Error("Item needs configuration.");
      if (command.gmOverride && !environment.user().isGM) throw new Error("Only a GM may bypass equipment restrictions.");
      if (item.type === "armor" && command.equipped && !command.gmOverride) validateArmorEquipment(actor, item);
      await item.update({ "system.equipped": command.equipped, "system.revision": data.revision + 1 });
      return { actorUuid: actor.uuid, itemId: item.id, equipped: command.equipped };
    }
    case "inventory.instantAccess": {
      const item = requireItem(actor, command.itemId);
      const data = normalizeInventoryItemData(item);
      if (data.inventoryLocation !== "carried") throw new Error("Only carried Items can be Instant Access.");
      const current = actorItems(actor).filter((value) => value.id !== item.id && normalizeInventoryItemData(value).instantAccess).length;
      const capacity = actor.type === "descendant" ? instantAccessCapacity(actor.system.abilities?.finesse?.bonus ?? 0) : Number.POSITIVE_INFINITY;
      if (command.enabled && current >= capacity) throw new Error("INSTANT_ACCESS_CAPACITY_EXCEEDED");
      await item.update({ "system.instantAccess": command.enabled, "system.revision": data.revision + 1 });
      return { actorUuid: actor.uuid, itemId: item.id, instantAccess: command.enabled, used: current + (command.enabled ? 1 : 0), capacity, declaredMinutes: 10 };
    }
    case "inventory.consume": {
      const item = requireItem(actor, command.itemId);
      const data = normalizeInventoryItemData(item);
      if (!command.reason.trim()) throw new Error("Inventory consumption requires a reason.");
      if (!Number.isSafeInteger(command.quantity) || command.quantity < 1 || command.quantity > data.quantity) throw new Error("INVENTORY_CONSUME_QUANTITY_INVALID");
      if (data.inventoryLocation !== "carried") throw new Error("INVENTORY_CONSUME_REQUIRES_CARRIED_ITEM");
      const remaining = data.quantity - command.quantity;
      const itemSource = { _id: item.id, name: item.name, type: item.type, system: structuredClone(item.system) };
      if (remaining === 0) {
        if (!actor.deleteEmbeddedDocuments) throw new Error("Embedded Item deletion unavailable.");
        await actor.deleteEmbeddedDocuments("Item", [item.id]);
      } else {
        await item.update({ "system.quantity": remaining, "system.revision": data.revision + 1 });
      }
      return { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, catalogId: data.catalogId, quantity: command.quantity, remaining, deleted: remaining === 0, ...(remaining === 0 ? { itemSource } : {}), reason: command.reason };
    }
    case "inventory.consume.compensate": {
      if (!command.reason.trim()) throw new Error("Inventory compensation requires a reason.");
      const original = state.receipts.find((entry) => entry.commandId === command.originalCommandId && entry.commandType === "inventory.consume" && entry.status === "completed");
      if (!original?.result) throw new Error("INVENTORY_CONSUMPTION_RECEIPT_NOT_FOUND");
      const itemId = String(original.result.itemId ?? ""); const quantity = Number(original.result.quantity ?? 0); const item = actor.items.get(itemId); const source = original.result.itemSource as Record<string, unknown> | undefined;
      if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("INVENTORY_COMPENSATION_RECEIPT_INVALID");
      if (item) {
        const data = normalizeInventoryItemData(item);
        await item.update({ "system.quantity": data.quantity + quantity, "system.revision": data.revision + 1 });
      } else {
        if (!source || String(source._id ?? "") !== itemId) throw new Error("INVENTORY_COMPENSATION_ITEM_SNAPSHOT_MISSING");
        const [restored] = await actor.createEmbeddedDocuments("Item", [structuredClone(source)], { keepId: true });
        if (!restored) throw new Error("INVENTORY_COMPENSATION_ITEM_RESTORE_FAILED");
      }
      return { actorUuid: actor.uuid, itemId, quantity, restored: true, originalCommandId: command.originalCommandId, reason: command.reason };
    }
    case "inventory.split": {
      const item = requireItem(actor, command.itemId);
      const data = normalizeInventoryItemData(item);
      if (!Number.isSafeInteger(command.quantity) || command.quantity < 1 || command.quantity >= data.quantity) throw new Error("Split quantity must leave at least one unit in each stack.");
      const cloneSystem = structuredClone(item.system);
      cloneSystem.quantity = command.quantity;
      cloneSystem.revision = 0;
      cloneSystem.commandReceipts = [];
      const [created] = await actor.createEmbeddedDocuments("Item", [{ name: item.name, type: item.type, system: cloneSystem }]);
      if (!created) throw new Error("ITEM_CREATE_FAILED");
      try {
        await item.update({ "system.quantity": data.quantity - command.quantity, "system.revision": data.revision + 1 });
      } catch (error) {
        await actor.deleteEmbeddedDocuments?.("Item", [created.id]);
        throw error;
      }
      return { actorUuid: actor.uuid, sourceItemId: item.id, createdItemId: created.id, sourceQuantity: data.quantity - command.quantity, splitQuantity: command.quantity };
    }
    case "inventory.merge": {
      if (command.sourceItemId === command.targetItemId) throw new Error("Cannot merge an Item with itself.");
      const source = requireItem(actor, command.sourceItemId);
      const target = requireItem(actor, command.targetItemId);
      if (!canMergeStacks(source, target)) throw new Error("Stacks do not have identical mechanical state.");
      const sourceData = normalizeInventoryItemData(source);
      const targetData = normalizeInventoryItemData(target);
      const mergedQuantity = sourceData.quantity + targetData.quantity;
      await target.update({ "system.quantity": mergedQuantity, "system.revision": targetData.revision + 1 });
      try {
        if (!actor.deleteEmbeddedDocuments) throw new Error("Embedded Item deletion unavailable.");
        await actor.deleteEmbeddedDocuments("Item", [source.id]);
      } catch (error) {
        await target.update({ "system.quantity": targetData.quantity, "system.revision": targetData.revision });
        throw error;
      }
      return { actorUuid: actor.uuid, sourceItemId: source.id, targetItemId: target.id, quantity: mergedQuantity };
    }
    case "inventory.reload.begin":
    case "inventory.reload.advance":
    case "inventory.reload.cancel":
    case "inventory.ready.begin":
    case "inventory.ready.advance":
    case "inventory.ready.cancel":
      return progressUseState(command, actor);
    case "inventory.silver.correct": {
      if (!environment.user().isGM) throw new Error("Only a GM may correct silver.");
      if (!Number.isSafeInteger(command.silver) || command.silver < 0) throw new Error("Silver must be a non-negative safe integer.");
      if (!command.reason.trim()) throw new Error("Silver correction requires an audit reason.");
      return { actorUuid: actor.uuid, previousSilver: state.silver, silver: command.silver, reason: command.reason.trim() };
    }
    case "inventory.silver.spend": {
      if (!command.reason.trim()) throw new Error("Silver spending requires a reason.");
      if (!Number.isSafeInteger(command.amount) || command.amount < 1) throw new Error("Silver spending requires a positive safe integer.");
      if (state.silver < command.amount) throw new Error("INSUFFICIENT_SILVER");
      return { actorUuid: actor.uuid, previousSilver: state.silver, amount: command.amount, silver: state.silver - command.amount, reason: command.reason.trim() };
    }
    case "inventory.silver.spend.compensate": {
      if (!command.reason.trim()) throw new Error("Silver compensation requires a reason.");
      const original = state.receipts.find((entry) => entry.commandId === command.originalCommandId && entry.commandType === "inventory.silver.spend" && entry.status === "completed");
      const amount = Number(original?.result?.amount ?? 0);
      if (!original || !Number.isSafeInteger(amount) || amount < 1) throw new Error("INVENTORY_SILVER_SPEND_RECEIPT_NOT_FOUND");
      return { actorUuid: actor.uuid, previousSilver: state.silver, amount, silver: state.silver + amount, restored: true, originalCommandId: command.originalCommandId, reason: command.reason.trim() };
    }
    case "inventory.correct": {
      if (!environment.user().isGM) throw new Error("Only a GM may correct inventory.");
      if (!command.reason.trim()) throw new Error("Inventory correction requires an audit reason.");
      const allowed = new Set(["silver", "legacyManualEncumbrance", "migrationWarnings"]);
      if (Object.keys(command.patch).some((key) => !allowed.has(key))) throw new Error("Unsupported inventory correction field.");
      return { actorUuid: actor.uuid, patch: structuredClone(command.patch), reason: command.reason.trim() };
    }
    case "inventory.reconcile": {
      if (!environment.user().isGM) throw new Error("Only a GM may reconcile migrated inventory.");
      if (!command.reason.trim()) throw new Error("Reconciliation requires an audit reason.");
      const unresolved = actorItems(actor).filter((item) => ["weapon", "ammunition", "armor", "concoction", "trapping"].includes(item.type) && normalizeInventoryItemData(item).configurationStatus !== "configured");
      if (unresolved.length) throw new Error(`Cannot reconcile while ${unresolved.length} Item(s) need configuration.`);
      return { actorUuid: actor.uuid, reconciled: true, reason: command.reason.trim() };
    }
  }
}

async function progressUseState(command: Extract<InventoryCommand, { type: `inventory.${"reload" | "ready"}.${string}` }>, actor: FoundryActorDocument): Promise<Record<string, unknown>> {
  const item = requireItem(actor, command.itemId, ["weapon"]);
  const data = normalizeInventoryItemData(item);
  if (!data.weaponUse) throw new Error("Weapon has no authoritative use state.");
  const state = structuredClone(data.weaponUse);
  const mode = command.type.includes(".reload.") ? "reload" : "ready";
  const field = mode === "reload" ? "reloadAttacksSpent" : "readyAttacksSpent";
  const requiredField = mode === "reload" ? "reloadAttacksRequired" : "readyAttacksRequired";
  if (command.type.endsWith(".begin")) state[field] = 0;
  if (command.type.endsWith(".cancel")) state[field] = 0;
  let ammoSnapshot: { id: string; name: string; type: string; system: Record<string, unknown>; deleted: boolean } | undefined;
  if (command.type.endsWith(".advance")) {
    const attacks = command.attacks ?? 1;
    if (!Number.isSafeInteger(attacks) || attacks < 1) throw new Error("Progress requires a positive number of Attacks.");
    state[field] = Math.min(state[requiredField], state[field] + attacks);
    if (mode === "reload" && state[field] >= state[requiredField]) {
      const needed = state.shotCapacity - state.loadedShots;
      const ammo = actorItems(actor).find((value) => value.type === "ammunition" && value.system.catalogId === state.ammoCatalogId && normalizeInventoryItemData(value).inventoryLocation === "carried");
      if (needed > 0) {
        if (!ammo) throw new Error("Matching carried ammunition is required.");
        const ammoData = normalizeInventoryItemData(ammo);
        if (ammoData.quantity < needed) throw new Error("Insufficient matching ammunition.");
        ammoSnapshot = { id: ammo.id, name: ammo.name, type: ammo.type, system: structuredClone(ammo.system), deleted: ammoData.quantity === needed };
        if (ammoData.quantity === needed) {
          if (!actor.deleteEmbeddedDocuments) throw new Error("Embedded Item deletion unavailable.");
          await actor.deleteEmbeddedDocuments("Item", [ammo.id]);
        } else {
          await ammo.update({ "system.quantity": ammoData.quantity - needed, "system.revision": ammoData.revision + 1 });
        }
      }
      state.loadedShots = state.shotCapacity;
      state.reloadAttacksSpent = 0;
    }
  }
  try {
    await item.update({ "system.weaponUse": state, "system.revision": data.revision + 1 });
  } catch (error) {
    if (ammoSnapshot) {
      if (ammoSnapshot.deleted) {
        await actor.createEmbeddedDocuments("Item", [{ _id: ammoSnapshot.id, name: ammoSnapshot.name, type: ammoSnapshot.type, system: ammoSnapshot.system }], { keepId: true });
      } else {
        const ammo = requireItem(actor, ammoSnapshot.id);
        await ammo.update(systemUpdate(ammoSnapshot.system));
      }
    }
    throw error;
  }
  return { actorUuid: actor.uuid, itemId: item.id, mode, state };
}

function requireItem(actor: FoundryActorDocument, itemId: string, types?: string[]): FoundryItemDocument {
  const item = actor.items.get(itemId) ?? actorItems(actor).find((value) => value.uuid === itemId);
  if (!item) throw new Error(`Embedded Item not found: ${itemId}`);
  if (types && !types.includes(item.type)) throw new Error(`Expected ${types.join(" or ")} Item.`);
  return item;
}
function sanitizeConfigurationPatch(data: Readonly<Record<string, unknown>>, gm: boolean): Record<string, unknown> {
  const allowed = new Set(["baseDamage", "damageBonusStatId", "areaIncludesSelf", "armorValue", "coveredLocations", "traitIds", "encumbrancePerPurchaseUnit", "description", "mechanicalValueMode", "weaponUse"]);
  if (gm) allowed.add("catalogId");
  if (!gm && Object.keys(data).some((key) => !allowed.has(key))) throw new Error("Unsupported owner configuration field.");
  const patch = Object.fromEntries(Object.entries(data).filter(([key]) => allowed.has(key)));
  if (patch.catalogId !== undefined) {
    const catalogId = String(patch.catalogId).trim();
    const validIngredient = ALCHEMY_RANKED_EFFECTS.some((entry) => entry.ingredientId === catalogId);
    if (!validIngredient && !CANONICAL_TRAPPINGS_CATALOG.some((entry) => entry.id === catalogId)) throw new Error("Unknown canonical Item identity.");
    patch.catalogId = catalogId;
  }
  return patch;
}
function inventoryCorrection(patch: Readonly<Record<string, unknown>>): Partial<InventoryStateV1> {
  const result: Partial<InventoryStateV1> = {};
  if (patch.silver !== undefined) {
    if (!Number.isSafeInteger(patch.silver) || Number(patch.silver) < 0) throw new Error("Silver must be a non-negative safe integer.");
    result.silver = Number(patch.silver);
  }
  if (patch.legacyManualEncumbrance !== undefined) {
    const value = Number(patch.legacyManualEncumbrance);
    if (!Number.isFinite(value) || value < 0) throw new Error("Legacy manual Encumbrance must be non-negative.");
    result.legacyManualEncumbrance = value;
  }
  if (patch.migrationWarnings !== undefined) {
    if (!Array.isArray(patch.migrationWarnings) || patch.migrationWarnings.some((value) => typeof value !== "string")) throw new Error("Migration warnings must be text.");
    result.migrationWarnings = [...patch.migrationWarnings];
  }
  return result;
}
function validateArmorEquipment(actor: FoundryActorDocument, item: FoundryItemDocument): void {
  const qualities = (item.system.traitIds ?? []).map(String);
  const has = (id: string) => qualities.some((value: string) => value === id || value.startsWith(`${id}:`));
  if (has("beastskin") && qualities.length !== 1) throw new Error("Beastskin must be the Armor's only quality.");
  if (has("stiff") && has("under-layer")) throw new Error("Stiff cannot combine with Under-Layer.");
  if (has("scaled") && has("under-layer")) throw new Error("Scaled cannot combine with Under-Layer.");
  const underLayer = has("under-layer");
  for (const location of item.system.coveredLocations ?? []) {
    const worn = actorItems(actor).filter((candidate) => candidate.id !== item.id && candidate.type === "armor" && candidate.system.equipped === true && (candidate.system.coveredLocations ?? []).includes(location));
    const sameLayer = worn.find((candidate) => {
      const candidateUnder = (candidate.system.traitIds ?? []).some((value: string) => value === "under-layer" || value.startsWith("under-layer:"));
      return candidateUnder === underLayer;
    });
    if (sameLayer) throw new Error(`${location} already has ${underLayer ? "an Under-Layer" : "an outer Armor layer"} (${sameLayer.name}).`);
  }
}
function homebrewSource(type: Exclude<import("@witch-iron/contracts").TrappingItemType, "service">, name: string, data: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const common = {
    schemaVersion: 5, catalogId: "", catalogVersion: "", configurationStatus: "needsConfiguration", mechanicalValueMode: "needsConfiguration",
    quantity: 1, purchaseUnit: "item", purchaseQuantity: 1, listedCostSilver: 0, encumbrancePerPurchaseUnit: 0,
    inventoryLocation: "carried", equipped: false, instantAccess: false, provenance: "homebrew", revision: 0, commandReceipts: [],
  };
  return { name, type, system: { ...common, ...structuredClone(data) } };
}
function actorItems(actor: FoundryActorDocument): FoundryItemDocument[] { return [...actor.items].map((entry) => (Array.isArray(entry) ? entry[1] : entry) as FoundryItemDocument); }
function systemUpdate(system: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(system).map(([key, value]) => [`system.${key}`, structuredClone(value)]));
}
function makePrepared(command: InventoryCommand, state: InventoryStateV1, now: number): InventoryCommandReceiptV1 {
  return { commandId: command.commandId, commandType: command.type, commandHash: commandHash(command), previousRevision: state.revision, resultingRevision: state.revision, status: "prepared", createdAt: now, eventIds: [] };
}
function makeEvent(command: InventoryCommand, revision: number, environment: InventoryCommandEnvironment, payload: Record<string, unknown>): InventoryEventV1 {
  return freezeDeep({ eventId: environment.createId(), schemaVersion: INVENTORY_SCHEMA_VERSION, type: `${command.type}.completed`, actorUuid: command.actorUuid, revisionBefore: revision, revisionAfter: revision + 1, commandId: command.commandId, userId: environment.user().id, timestamp: environment.now(), payload: freezeDeep(structuredClone(payload)) });
}
function commandHash(command: InventoryCommand): string {
  const text = stableStringify(command); let hash = 2166136261;
  for (let index = 0; index < text.length; index++) { hash ^= text.charCodeAt(index); hash = Math.imul(hash, 16777619); }
  return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`).join(",")}}`;
  return JSON.stringify(value);
}
function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
