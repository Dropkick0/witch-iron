import type { InventoryItemDataV1, WeaponUseState } from "@witch-iron/contracts";

export function silverEncumbrance(silver: number): number {
  if (!Number.isSafeInteger(silver) || silver < 0) throw new Error("Silver must be a non-negative safe integer.");
  return silver === 0 ? 0 : Math.ceil(silver / 200);
}

export function inventoryCapacity(muscleBonus: number, robustnessBonus: number): number {
  return Math.max(0, Math.floor(muscleBonus) + Math.floor(robustnessBonus)) * 3;
}

export function instantAccessCapacity(finesseBonus: number): number {
  return Math.max(0, Math.floor(Math.floor(finesseBonus) / 2));
}

export function itemStackEncumbrance(item: Pick<InventoryItemDataV1, "quantity" | "purchaseQuantity" | "encumbrancePerPurchaseUnit">): number {
  if (!Number.isInteger(item.quantity) || item.quantity < 1) throw new Error("Item quantity must be a positive integer.");
  if (!Number.isInteger(item.purchaseQuantity) || item.purchaseQuantity < 1) throw new Error("Purchase quantity must be a positive integer.");
  if (!Number.isFinite(item.encumbrancePerPurchaseUnit) || item.encumbrancePerPurchaseUnit < 0) throw new Error("Item Encumbrance must be non-negative.");
  return Math.ceil(item.quantity / item.purchaseQuantity) * item.encumbrancePerPurchaseUnit;
}

const VOLATILE_ITEM_KEYS = new Set(["quantity", "revision", "commandReceipts"]);
export function stackCompatibilityKey(type: string, name: string, system: Readonly<Record<string, unknown>>): string {
  const stable = Object.fromEntries(Object.entries(system).filter(([key]) => !VOLATILE_ITEM_KEYS.has(key)).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({ type, name, system: stable });
}

export function canMergeStacks(
  left: { type: string; name: string; system: Readonly<Record<string, unknown>> },
  right: { type: string; name: string; system: Readonly<Record<string, unknown>> },
): boolean {
  return stackCompatibilityKey(left.type, left.name, left.system) === stackCompatibilityKey(right.type, right.name, right.system);
}

export function defaultWeaponUseState(qualities: readonly { id: string; rating?: number; value?: string }[], ammoCatalogId?: string): WeaponUseState {
  const multiBarrel = qualities.find((quality) => quality.id === "multi-barrel")?.rating ?? 0;
  const reload = qualities.find((quality) => quality.id === "reload")?.rating ?? 0;
  const siegeSize = qualities.find((quality) => quality.id === "size")?.value?.toLowerCase();
  const siege = qualities.some((quality) => quality.id === "siege");
  const readyBySize: Record<string, number> = { medium: 1, large: 2, huge: 4, gigantic: 8 };
  const capacity = ammoCatalogId ? Math.max(1, multiBarrel + 1) : 0;
  return {
    ...(ammoCatalogId ? { ammoCatalogId } : {}),
    loadedShots: capacity,
    shotCapacity: capacity,
    reloadAttacksRequired: reload,
    reloadAttacksSpent: 0,
    readyAttacksRequired: siege && siegeSize ? (readyBySize[siegeSize] ?? 0) : 0,
    readyAttacksSpent: 0,
  };
}

export function weaponReady(state: WeaponUseState): boolean {
  return state.loadedShots > 0 && state.reloadAttacksSpent === 0 && state.readyAttacksSpent >= state.readyAttacksRequired;
}

export function overCapacityConsequences(overCapacity: boolean): Readonly<{ speed?: 5; checkPenalty: number }> {
  return overCapacity ? { speed: 5, checkPenalty: -40 } : { checkPenalty: 0 };
}
