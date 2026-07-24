import {
  INVENTORY_SCHEMA_VERSION,
  type ActorInventoryProjection,
  type InventoryItemDataV1,
  type InventoryItemView,
  type InventoryStateV1,
} from "@witch-iron/contracts";
import {
  conditionEncumbrance,
  instantAccessCapacity,
  inventoryCapacity,
  itemStackEncumbrance,
  silverEncumbrance,
  weaponReady,
} from "@witch-iron/rules";

const INVENTORY_TYPES = new Set(["weapon", "ammunition", "armor", "concoction", "trapping"]);

export function defaultInventoryState(): InventoryStateV1 {
  return { schemaVersion: INVENTORY_SCHEMA_VERSION, revision: 0, silver: 0, legacyManualEncumbrance: 0, receipts: [], events: [], migrationWarnings: [] };
}

export function normalizeInventoryState(value: unknown): InventoryStateV1 {
  const source = value && typeof value === "object" ? value as Partial<InventoryStateV1> : {};
  return {
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    revision: nonNegativeInteger(source.revision),
    silver: nonNegativeInteger(source.silver),
    legacyManualEncumbrance: nonNegativeNumber(source.legacyManualEncumbrance),
    receipts: Array.isArray(source.receipts) ? structuredClone(source.receipts) : [],
    events: Array.isArray(source.events) ? structuredClone(source.events) : [],
    migrationWarnings: Array.isArray(source.migrationWarnings) ? source.migrationWarnings.filter((entry): entry is string => typeof entry === "string") : [],
  };
}

export function normalizeInventoryItemData(item: FoundryItemDocument): InventoryItemDataV1 {
  const source = item.system as Partial<InventoryItemDataV1>;
  return {
    schemaVersion: Math.max(1, nonNegativeInteger(source.schemaVersion) || 1),
    catalogId: typeof source.catalogId === "string" ? source.catalogId : "",
    catalogVersion: typeof source.catalogVersion === "string" ? source.catalogVersion : "",
    configurationStatus: source.configurationStatus === "configured" ? "configured" : "needsConfiguration",
    mechanicalValueMode: ["canonicalListed", "legacyPreQuality", "explicitFinal", "needsConfiguration"].includes(String(source.mechanicalValueMode))
      ? source.mechanicalValueMode! : "needsConfiguration",
    quantity: Math.max(1, nonNegativeInteger(source.quantity) || 1),
    purchaseUnit: ["item", "pair", "bundle", "dose", "service"].includes(String(source.purchaseUnit)) ? source.purchaseUnit! : "item",
    purchaseQuantity: Math.max(1, nonNegativeInteger(source.purchaseQuantity) || 1),
    listedCostSilver: nonNegativeInteger(source.listedCostSilver),
    encumbrancePerPurchaseUnit: nonNegativeNumber(source.encumbrancePerPurchaseUnit ?? item.system.encumbrance),
    inventoryLocation: source.inventoryLocation === "stored" ? "stored" : "carried",
    equipped: source.equipped === true,
    instantAccess: source.instantAccess === true,
    provenance: ["canonical", "homebrew", "legacy", "gmCorrection"].includes(String(source.provenance)) ? source.provenance! : "legacy",
    revision: nonNegativeInteger(source.revision),
    commandReceipts: Array.isArray(source.commandReceipts) ? structuredClone(source.commandReceipts) : [],
    ...(source.weaponUse && typeof source.weaponUse === "object" ? { weaponUse: structuredClone(source.weaponUse) } : {}),
  };
}

export function buildActorInventoryProjection(actor: FoundryActorDocument, user: { id: string; isGM: boolean }): ActorInventoryProjection {
  const state = normalizeInventoryState(actor.system.inventory);
  const items = actorItems(actor).filter((item) => INVENTORY_TYPES.has(item.type)).map((item) => itemView(item));
  const carried = items.filter((item) => item.data.inventoryLocation === "carried");
  const stored = items.filter((item) => item.data.inventoryLocation === "stored");
  const silverEnc = silverEncumbrance(state.silver);
  const itemEnc = carried.reduce((total, item) => total + item.totalEncumbrance, 0);
  const conditions = conditionEncumbrance(actor.system.conditions ?? []);
  const capacity = actor.type === "descendant"
    ? inventoryCapacity(actor.system.abilities?.muscle?.bonus ?? 0, actor.system.abilities?.robustness?.bonus ?? 0)
    : Number.POSITIVE_INFINITY;
  const total = itemEnc + silverEnc + conditions + state.legacyManualEncumbrance;
  const overCapacity = Number.isFinite(capacity) && total > capacity;
  const instantCapacity = actor.type === "descendant" ? instantAccessCapacity(actor.system.abilities?.finesse?.bonus ?? 0) : Number.POSITIVE_INFINITY;
  const instantItems = carried.filter((item) => item.data.instantAccess);
  const warnings = [
    ...state.migrationWarnings,
    ...(overCapacity ? ["Over capacity: Speed is 5 and every Check suffers −40%."] : []),
    ...(instantItems.length > instantCapacity ? ["Instant Access exceeds capacity and must be reconciled."] : []),
    ...items.flatMap((item) => item.warnings.map((warning) => `${item.name}: ${warning}`)),
  ];
  const canManage = user.isGM || actor.testUserPermission?.(user.id, "OWNER") === true || actor.isOwner;
  return freezeDeep({
    actorUuid: actor.uuid, revision: state.revision,
    wallet: { silver: state.silver, encumbrance: silverEnc },
    capacity, carriedEncumbrance: itemEnc + silverEnc + state.legacyManualEncumbrance,
    storedEncumbrance: stored.reduce((total, item) => total + item.totalEncumbrance, 0),
    conditionEncumbrance: conditions, totalEncumbrance: total, overCapacity,
    ...(overCapacity ? { effectiveSpeed: 5 } : {}),
    checkPenalty: overCapacity ? -40 : 0,
    instantAccess: { used: instantItems.length, capacity: instantCapacity },
    groups: {
      carried, stored, equipped: carried.filter((item) => item.data.equipped), instantAccess: instantItems,
    },
    warnings,
    legalActions: canManage ? ["inventory.addCanonical", "inventory.createHomebrew", "inventory.move", "inventory.equip", "inventory.instantAccess", "inventory.split", "inventory.merge", "inventory.reload.begin", "inventory.ready.begin"] : [],
  });
}

function itemView(item: FoundryItemDocument): InventoryItemView {
  const data = normalizeInventoryItemData(item);
  const warnings = [
    ...(data.configurationStatus === "needsConfiguration" ? ["Needs configuration."] : []),
    ...((item.system.traitIds ?? []).some((id: string) => id === "built-in" || id.startsWith("built-in:")) ? ["Built-In Items cannot be separated from parent Armor."] : []),
    ...(data.inventoryLocation === "stored" && data.equipped ? ["Stored Item cannot remain equipped."] : []),
    ...(data.inventoryLocation === "stored" && data.instantAccess ? ["Stored Item cannot be Instant Access."] : []),
  ];
  const use = data.weaponUse;
  const usable = data.configurationStatus === "configured" && data.inventoryLocation === "carried"
    && (!use || weaponReady(use));
  return {
    itemId: item.id, itemUuid: item.uuid, name: item.name,
    type: item.type as InventoryItemView["type"], data,
    unitEncumbrance: data.encumbrancePerPurchaseUnit,
    totalEncumbrance: itemStackEncumbrance(data), warnings, usable,
    legalActions: data.configurationStatus === "configured" ? ["move", "split", "instantAccess", ...(item.type === "weapon" || item.type === "armor" ? ["equip"] : [])] : ["configure"],
  };
}

function nonNegativeInteger(value: unknown): number { const result = Number(value); return Number.isSafeInteger(result) && result >= 0 ? result : 0; }
function nonNegativeNumber(value: unknown): number { const result = Number(value); return Number.isFinite(result) && result >= 0 ? result : 0; }
function actorItems(actor: FoundryActorDocument): FoundryItemDocument[] { return [...actor.items].map((entry) => (Array.isArray(entry) ? entry[1] : entry) as FoundryItemDocument); }
function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
