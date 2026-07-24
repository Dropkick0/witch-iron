import {
  COMMERCE_SCHEMA_VERSION,
  type ActorSellableInventoryView,
  type CommerceTransaction,
  type CommerceWorldStateV1,
} from "@witch-iron/contracts";
import { normalizeInventoryItemData } from "./inventory-state.ts";

export const COMMERCE_SETTING = "commerceState";

export function defaultCommerceState(): CommerceWorldStateV1 {
  return {
    schemaVersion: COMMERCE_SCHEMA_VERSION,
    revision: 0,
    transactions: [],
    hiredServices: [],
    events: [],
    receipts: [],
    migrationWarnings: [],
  };
}

export function normalizeCommerceState(value: unknown): CommerceWorldStateV1 {
  const source = value && typeof value === "object" ? value as Partial<CommerceWorldStateV1> : {};
  return {
    schemaVersion: COMMERCE_SCHEMA_VERSION,
    revision: integer(source.revision),
    transactions: Array.isArray(source.transactions) ? structuredClone(source.transactions) : [],
    hiredServices: Array.isArray(source.hiredServices) ? structuredClone(source.hiredServices) : [],
    events: Array.isArray(source.events) ? structuredClone(source.events) : [],
    receipts: Array.isArray(source.receipts) ? structuredClone(source.receipts) : [],
    migrationWarnings: Array.isArray(source.migrationWarnings)
      ? source.migrationWarnings.filter((entry): entry is string => typeof entry === "string")
      : [],
  };
}

export function registerCommerceState(): void {
  game.settings.register("witch-iron", COMMERCE_SETTING, {
    name: "Witch Iron Commerce State",
    scope: "world",
    config: false,
    type: Object,
    default: defaultCommerceState(),
  });
}

export function buildSellableInventory(actor: FoundryActorDocument): ActorSellableInventoryView {
  const inventory = (actor.system.inventory ?? {}) as { revision?: number };
  return freezeDeep({
    actorUuid: actor.uuid,
    revision: integer(inventory.revision),
    items: actorItems(actor)
      .filter((item) => ["weapon", "ammunition", "armor", "concoction", "trapping"].includes(item.type))
      .map((item) => {
        const data = normalizeInventoryItemData(item);
        const builtIn = (item.system.traitIds ?? []).some((id: string) => id === "built-in" || id.startsWith("built-in:"));
        return {
          itemId: item.id,
          itemUuid: item.uuid,
          name: item.name,
          quantity: data.quantity,
          location: data.inventoryLocation,
          equipped: data.equipped,
          instantAccess: data.instantAccess,
          listedCostSilver: data.listedCostSilver,
          purchaseQuantity: data.purchaseQuantity,
          encumbrance: data.encumbrancePerPurchaseUnit,
          warnings: [
            ...(builtIn ? ["Built-In Items cannot be sold separately."] : []),
            ...(data.equipped ? ["Equipped"] : []),
            ...(data.instantAccess ? ["Instant Access"] : []),
            ...(data.weaponUse?.loadedShots ? [`Loaded (${data.weaponUse.loadedShots})`] : []),
            ...durabilityWarnings(item),
            ...itemStateWarnings(item),
          ],
        };
      }),
  });
}

export function commerceTransactionVisible(
  transaction: CommerceTransaction,
  actorUuids: readonly string[],
  user: { id: string; isGM: boolean },
): boolean {
  if (user.isGM) return true;
  return transaction.participants.some((uuid) => actorUuids.includes(uuid));
}

export function ownedCommerceActorUuids(
  user: FoundryUser,
  actors: Iterable<FoundryActorDocument>,
  tokens: Iterable<{ actor?: FoundryActorDocument }>,
): readonly string[] {
  const owned = new Set<string>();
  for (const actor of actors) {
    if (actor.testUserPermission?.(user, "OWNER") === true) owned.add(actor.uuid);
  }
  for (const token of tokens) {
    const actor = token.actor;
    if (actor?.testUserPermission?.(user, "OWNER") === true) owned.add(actor.uuid);
  }
  return Object.freeze([...owned]);
}

export function transactionLegalActions(
  transaction: CommerceTransaction,
  ownedActorUuids: readonly string[],
  isGM: boolean,
): readonly string[] {
  const actions: string[] = [];
  if (transaction.mode === "actorTrade" && ["proposed", "awaitingAcceptance"].includes(transaction.status)) {
    if (transaction.participants.some((uuid) => ownedActorUuids.includes(uuid))) {
      actions.push("commerce.trade.amend", "commerce.trade.accept", "commerce.trade.reject", "commerce.trade.cancel");
    }
  }
  if (isGM) actions.push("commerce.gm.force");
  if (isGM && transaction.status === "needsRecovery") actions.push("commerce.recovery.retry");
  return Object.freeze(actions);
}

function durabilityWarnings(item: FoundryItemDocument): string[] {
  if (item.type === "weapon") {
    const wear = Number(item.system.wear ?? 0);
    const durability = Number(item.system.durability ?? 0);
    if (wear <= 0) return [];
    return [wear >= durability && durability > 0 ? "Broken or destroyed" : `Wear ${wear}/${durability || "?"}`];
  }
  if (item.type === "armor") {
    const total = Object.values(item.system.wearByLocation ?? {}).reduce((sum: number, value) => sum + Number(value ?? 0), 0);
    return total > 0 ? [`Armor Wear ${total}`] : [];
  }
  return [];
}

function itemStateWarnings(item: FoundryItemDocument): string[] {
  return item.system.configurationStatus === "needsConfiguration" ? ["Needs configuration"] : [];
}

function actorItems(actor: FoundryActorDocument): FoundryItemDocument[] {
  return [...actor.items].map((entry) => (Array.isArray(entry) ? entry[1] : entry) as FoundryItemDocument);
}

function integer(value: unknown): number {
  const result = Number(value);
  return Number.isSafeInteger(result) && result >= 0 ? result : 0;
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}
