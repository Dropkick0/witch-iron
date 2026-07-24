import {
  CATALOG_CONTENT_VERSION,
  type ActorInventoryProjection,
  type CatalogEntryV1,
  type RestrictionResolution,
  type ShopCart,
  type ShopLinePreview,
  type ShopPreview,
} from "@witch-iron/contracts";
import { silverEncumbrance } from "./inventory.ts";

export interface ShopPreviewInput {
  cart: ShopCart;
  inventory: ActorInventoryProjection;
  catalog: readonly CatalogEntryV1[];
  gmPriceAuthorized?: boolean;
}

export function previewTrappingsShop(input: ShopPreviewInput): ShopPreview {
  const { cart, inventory, catalog } = input;
  const byCatalogId = new Map(catalog.map((entry) => [entry.id, entry]));
  const byItemId = new Map(
    [...inventory.groups.carried, ...inventory.groups.stored]
      .filter((entry, index, rows) => rows.findIndex((candidate) => candidate.itemId === entry.itemId) === index)
      .map((entry) => [entry.itemId, entry]),
  );
  const errors: string[] = [];
  const warnings: string[] = [];
  const lines: ShopLinePreview[] = [];
  const lineIds = new Set<string>();
  let saleSilver = 0;
  let purchaseSilver = 0;
  let serviceSilver = 0;
  let encumbranceDelta = 0;

  if (cart.actorUuid !== inventory.actorUuid) errors.push("SHOP_ACTOR_MISMATCH");
  if (cart.expectedInventoryRevision !== inventory.revision) errors.push("INVENTORY_REVISION_CONFLICT");
  if (cart.services.length > 1) errors.push("SHOP_SINGLE_SERVICE_LIMIT");

  for (const selection of cart.buy) {
    if (!uniqueLine(selection.lineId, lineIds, errors)) continue;
    const entry = byCatalogId.get(selection.catalogId);
    if (!entry || entry.type === "service" || entry.availability === "notPurchasable") {
      errors.push(`BUY_ENTRY_UNAVAILABLE:${selection.catalogId}`);
      continue;
    }
    if (!positiveInteger(selection.quantity)) {
      errors.push(`INVALID_QUANTITY:${selection.lineId}`);
      continue;
    }
    const price = priceFor(entry, selection.gmUnitPriceSilver, input.gmPriceAuthorized, errors, selection.lineId);
    const total = price * selection.quantity;
    const restriction = restrictionFor(entry, cart.restrictionResolutions);
    if (restriction.status === "pending" || restriction.status === "failed") errors.push(`PURCHASE_RESTRICTION_UNRESOLVED:${selection.lineId}`);
    const lineWarnings = restriction.status === "pending" || restriction.status === "failed"
      ? [entry.availabilityText ?? "Purchase requirement must be resolved."]
      : [];
    const lineEncumbrance = entry.encumbrance * selection.quantity;
    purchaseSilver += total;
    encumbranceDelta += lineEncumbrance;
    lines.push({
      lineId: selection.lineId, kind: "buy", label: entry.name, quantity: selection.quantity,
      unitPriceSilver: price, totalSilver: total, encumbranceDelta: lineEncumbrance,
      warnings: lineWarnings, restriction,
    });
  }

  for (const selection of cart.sell) {
    if (!uniqueLine(selection.lineId, lineIds, errors)) continue;
    const item = byItemId.get(selection.itemId);
    if (!item) {
      errors.push(`SELL_ITEM_NOT_FOUND:${selection.itemId}`);
      continue;
    }
    if (!positiveInteger(selection.quantity) || selection.quantity > item.data.quantity) {
      errors.push(`INVALID_SELL_QUANTITY:${selection.lineId}`);
      continue;
    }
    if (selection.quantity % item.data.purchaseQuantity !== 0) {
      errors.push(`INCOMPLETE_CATALOG_SALE_UNIT:${selection.lineId}`);
      continue;
    }
    const saleUnits = selection.quantity / item.data.purchaseQuantity;
    const listed = item.data.listedCostSilver;
    const price = explicitPrice(listed, selection.gmUnitPriceSilver, input.gmPriceAuthorized, errors, selection.lineId);
    const total = price * saleUnits;
    const lineEncumbrance = -item.data.encumbrancePerPurchaseUnit * saleUnits;
    const stateWarnings = [
      ...(item.data.equipped ? ["Equipped state will be removed."] : []),
      ...(item.data.instantAccess ? ["Instant Access state will be removed."] : []),
      ...(item.data.weaponUse?.loadedShots ? ["Loaded ammunition state will be removed."] : []),
      ...item.warnings,
    ];
    if (item.warnings.some((warning) => warning.startsWith("Built-In"))) errors.push(`BUILT_IN_ITEM_NOT_SELLABLE:${selection.lineId}`);
    saleSilver += total;
    encumbranceDelta += item.data.inventoryLocation === "carried" ? lineEncumbrance : 0;
    lines.push({
      lineId: selection.lineId, kind: "sell", label: item.name, quantity: selection.quantity,
      unitPriceSilver: price, totalSilver: total, encumbranceDelta: item.data.inventoryLocation === "carried" ? lineEncumbrance : 0,
      warnings: stateWarnings,
    });
  }

  for (const selection of cart.services) {
    if (!uniqueLine(selection.lineId, lineIds, errors)) continue;
    const entry = byCatalogId.get(selection.serviceCatalogId);
    if (!entry || entry.type !== "service" || !entry.service) {
      errors.push(`SERVICE_NOT_FOUND:${selection.serviceCatalogId}`);
      continue;
    }
    const restriction = restrictionFor(entry, cart.restrictionResolutions);
    if (restriction.status === "pending" || restriction.status === "failed") errors.push(`PURCHASE_RESTRICTION_UNRESOLVED:${selection.lineId}`);
    serviceSilver += entry.service.hiringCostSilver;
    lines.push({
      lineId: selection.lineId, kind: "service", label: entry.name, quantity: 1,
      unitPriceSilver: entry.service.hiringCostSilver, totalSilver: entry.service.hiringCostSilver,
      encumbranceDelta: 0, warnings: entry.service.weeklyUpkeepText ? [`Future upkeep: ${entry.service.weeklyUpkeepText}.`] : [],
      restriction,
    });
  }

  const netSilverDelta = saleSilver - purchaseSilver - serviceSilver;
  const resultingSilver = inventory.wallet.silver + netSilverDelta;
  if (resultingSilver < 0) errors.push("INSUFFICIENT_SILVER");
  const resultingEncumbrance = Math.max(0, inventory.totalEncumbrance + encumbranceDelta + silverEncumbrance(Math.max(0, resultingSilver)) - silverEncumbrance(inventory.wallet.silver));
  const overCapacity = Number.isFinite(inventory.capacity) && resultingEncumbrance > inventory.capacity;
  if (overCapacity) warnings.push("This purchase intentionally leaves the Actor over capacity: Speed 5 and −40% to every Check.");
  const instantAccessWarning = inventory.instantAccess.used > inventory.instantAccess.capacity;
  if (instantAccessWarning) warnings.push("Instant Access is already over capacity.");
  if (lines.length === 0) errors.push("EMPTY_SHOP_CART");

  return freezeDeep({
    actorUuid: cart.actorUuid,
    sourceInventoryRevision: inventory.revision,
    catalogVersion: CATALOG_CONTENT_VERSION,
    lines,
    saleSilver,
    purchaseSilver,
    serviceSilver,
    netSilverDelta,
    resultingSilver,
    resultingEncumbrance,
    capacity: inventory.capacity,
    overCapacity,
    instantAccessWarning,
    valid: errors.length === 0,
    errors,
    warnings,
  });
}

export function restrictionFor(entry: CatalogEntryV1, resolutions: readonly RestrictionResolution[] = []): RestrictionResolution {
  if (entry.availability === "ordinary" || (entry.type === "service" && entry.availability === "notPurchasable")) {
    return { restrictionId: `restriction:${entry.id}`, catalogId: entry.id, status: "notRequired" };
  }
  const found = [...resolutions].reverse().find((value) => value.catalogId === entry.id);
  return found ? structuredClone(found) : { restrictionId: `restriction:${entry.id}`, catalogId: entry.id, status: "pending" };
}

function priceFor(entry: CatalogEntryV1, override: number | undefined, gm: boolean | undefined, errors: string[], lineId: string): number {
  return explicitPrice(entry.priceSilver, override, gm, errors, lineId);
}

function explicitPrice(listed: number, override: number | undefined, gm: boolean | undefined, errors: string[], lineId: string): number {
  if (override === undefined) return listed;
  if (!gm) {
    errors.push(`GM_PRICE_AUTHORIZATION_REQUIRED:${lineId}`);
    return listed;
  }
  if (!Number.isSafeInteger(override) || override < 0) {
    errors.push(`INVALID_GM_PRICE:${lineId}`);
    return listed;
  }
  return override;
}

function uniqueLine(lineId: string, lineIds: Set<string>, errors: string[]): boolean {
  if (!lineId.trim() || lineIds.has(lineId)) {
    errors.push(`DUPLICATE_OR_EMPTY_LINE_ID:${lineId}`);
    return false;
  }
  lineIds.add(lineId);
  return true;
}

function positiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}
