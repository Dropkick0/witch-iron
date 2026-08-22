import {
  ALCHEMY_CONTENT_REGISTRY_VERSION,
  CRAFTING_WORLD_STATE_SCHEMA_VERSION,
  type CraftingWorldStateV1,
} from "@witch-iron/contracts";

export const CRAFTING_WORLD_SETTING = "craftingWorldState";

export function defaultCraftingWorldState(): CraftingWorldStateV1 {
  return {
    schemaVersion: CRAFTING_WORLD_STATE_SCHEMA_VERSION,
    registryVersion: ALCHEMY_CONTENT_REGISTRY_VERSION,
    revision: 0,
    recipes: [],
    workflows: [],
    useWorkflows: [],
    events: [],
    receipts: [],
    recoveryCases: [],
    corrections: [],
    migrationReceipts: [],
  };
}

export function normalizeCraftingWorldState(value: unknown): CraftingWorldStateV1 {
  const source = value && typeof value === "object" ? value as Partial<CraftingWorldStateV1> : {};
  return {
    ...defaultCraftingWorldState(),
    ...structuredClone(source),
    schemaVersion: CRAFTING_WORLD_STATE_SCHEMA_VERSION,
    registryVersion: ALCHEMY_CONTENT_REGISTRY_VERSION,
    revision: whole(source.revision),
    recipes: array(source.recipes),
    workflows: array(source.workflows).map((workflow) => ({ ...workflow, preciseDilution: Boolean((workflow as { preciseDilution?: unknown }).preciseDilution) })),
    useWorkflows: array(source.useWorkflows),
    events: array(source.events),
    receipts: array(source.receipts),
    recoveryCases: array(source.recoveryCases),
    corrections: array(source.corrections),
    migrationReceipts: array(source.migrationReceipts),
  };
}

function array<T>(value: readonly T[] | undefined): T[] {
  return Array.isArray(value) ? value.map((entry) => structuredClone(entry)) : [];
}

function whole(value: unknown): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}
