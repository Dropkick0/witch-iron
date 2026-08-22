export const INVENTORY_SCHEMA_VERSION = 1 as const;
export const CATALOG_SCHEMA_VERSION = 1 as const;
export const CATALOG_CONTENT_VERSION = "1.3.0" as const;

export type TrappingItemType = "weapon" | "ammunition" | "armor" | "concoction" | "trapping" | "service";
export type InventoryLocation = "carried" | "stored";
export type InventoryConfigurationStatus = "configured" | "needsConfiguration";
export type MechanicalValueMode = "canonicalListed" | "legacyPreQuality" | "explicitFinal" | "needsConfiguration";
export type PurchaseAvailability = "ordinary" | "restricted" | "blackMarket" | "notPurchasable";
export type PurchaseUnit = "item" | "pair" | "bundle" | "dose" | "service";
export type RangeBand = "none" | "short" | "medium" | "long" | "extreme";

export interface CatalogQualityRef {
  id: string;
  rating?: number;
  value?: string;
  nested?: readonly CatalogQualityRef[];
}

export interface CatalogEntryV1 {
  schemaVersion: typeof CATALOG_SCHEMA_VERSION;
  catalogVersion: typeof CATALOG_CONTENT_VERSION;
  id: string;
  type: TrappingItemType;
  subgroup: string;
  name: string;
  encumbrance: number;
  priceSilver: number;
  purchaseUnit: PurchaseUnit;
  purchaseQuantity: number;
  availability: PurchaseAvailability;
  availabilityText?: string;
  description: string;
  listedDamage?: string;
  listedArmorValue?: number;
  coveredLocations?: readonly string[];
  range?: RangeBand;
  ammunitionType?: string;
  toxicity?: number;
  qualities: readonly CatalogQualityRef[];
  faction?: string;
  service?: Readonly<{
    hiringCostSilver: number;
    weeklyUpkeepSilver?: number;
    weeklyUpkeepText?: string;
    hd: number;
    ability: number;
    hits: number;
    assists: string;
    terms: string;
  }>;
}

export interface InventoryCommandReceiptV1 {
  commandId: string;
  commandType: string;
  commandHash: string;
  previousRevision: number;
  resultingRevision: number;
  status: "prepared" | "completed" | "compensated";
  createdAt: number;
  completedAt?: number;
  eventIds: readonly string[];
  result?: Readonly<Record<string, unknown>>;
  compensationResult?: Readonly<Record<string, unknown>>;
}

export interface InventoryEventV1 {
  eventId: string;
  schemaVersion: typeof INVENTORY_SCHEMA_VERSION;
  type: string;
  actorUuid: string;
  revisionBefore: number;
  revisionAfter: number;
  commandId: string;
  userId: string;
  timestamp: number;
  payload: Readonly<Record<string, unknown>>;
}

export interface InventoryStateV1 {
  schemaVersion: typeof INVENTORY_SCHEMA_VERSION;
  revision: number;
  silver: number;
  legacyManualEncumbrance: number;
  receipts: InventoryCommandReceiptV1[];
  events: InventoryEventV1[];
  migrationWarnings: string[];
}

export interface WeaponUseState {
  ammoCatalogId?: string;
  loadedShots: number;
  shotCapacity: number;
  reloadAttacksRequired: number;
  reloadAttacksSpent: number;
  readyAttacksRequired: number;
  readyAttacksSpent: number;
}

export interface InventoryItemDataV1 {
  schemaVersion: number;
  catalogId: string;
  catalogVersion: string;
  configurationStatus: InventoryConfigurationStatus;
  mechanicalValueMode: MechanicalValueMode;
  quantity: number;
  purchaseUnit: PurchaseUnit;
  purchaseQuantity: number;
  listedCostSilver: number;
  encumbrancePerPurchaseUnit: number;
  inventoryLocation: InventoryLocation;
  equipped: boolean;
  instantAccess: boolean;
  provenance: "canonical" | "homebrew" | "legacy" | "gmCorrection";
  revision: number;
  commandReceipts: InventoryCommandReceiptV1[];
  weaponUse?: WeaponUseState;
}

export interface InventoryItemView {
  itemId: string;
  itemUuid: string;
  name: string;
  type: Exclude<TrappingItemType, "service">;
  data: Readonly<InventoryItemDataV1>;
  unitEncumbrance: number;
  totalEncumbrance: number;
  warnings: readonly string[];
  usable: boolean;
  legalActions: readonly string[];
}

export interface ActorInventoryProjection {
  actorUuid: string;
  revision: number;
  wallet: Readonly<{ silver: number; encumbrance: number }>;
  capacity: number;
  carriedEncumbrance: number;
  storedEncumbrance: number;
  conditionEncumbrance: number;
  totalEncumbrance: number;
  overCapacity: boolean;
  effectiveSpeed?: number;
  checkPenalty: number;
  instantAccess: Readonly<{ used: number; capacity: number }>;
  groups: Readonly<{
    carried: readonly InventoryItemView[];
    stored: readonly InventoryItemView[];
    equipped: readonly InventoryItemView[];
    instantAccess: readonly InventoryItemView[];
  }>;
  warnings: readonly string[];
  legalActions: readonly string[];
}

interface InventoryCommandBase {
  commandId: string;
  actorUuid: string;
  expectedRevision: number;
}

export interface InventoryAddCanonicalCommand extends InventoryCommandBase { type: "inventory.addCanonical"; catalogId: string; quantity?: number; location?: InventoryLocation; }
export interface InventoryCreateHomebrewCommand extends InventoryCommandBase { type: "inventory.createHomebrew"; itemType: Exclude<TrappingItemType, "service">; name: string; data: Readonly<Record<string, unknown>>; }
export interface InventoryConfigureCommand extends InventoryCommandBase { type: "inventory.configure"; itemId: string; data: Readonly<Record<string, unknown>>; gmOverride?: boolean; }
export interface InventorySplitCommand extends InventoryCommandBase { type: "inventory.split"; itemId: string; quantity: number; }
export interface InventoryMergeCommand extends InventoryCommandBase { type: "inventory.merge"; sourceItemId: string; targetItemId: string; }
export interface InventoryMoveCommand extends InventoryCommandBase { type: "inventory.move"; itemId: string; location: InventoryLocation; }
export interface InventoryEquipCommand extends InventoryCommandBase { type: "inventory.equip"; itemId: string; equipped: boolean; gmOverride?: boolean; }
export interface InventoryInstantAccessCommand extends InventoryCommandBase { type: "inventory.instantAccess"; itemId: string; enabled: boolean; }
export interface InventoryProgressCommand extends InventoryCommandBase { type: "inventory.reload.begin" | "inventory.reload.advance" | "inventory.reload.cancel" | "inventory.ready.begin" | "inventory.ready.advance" | "inventory.ready.cancel"; itemId: string; attacks?: number; }
export interface InventoryCorrectCommand extends InventoryCommandBase { type: "inventory.correct"; reason: string; patch: Readonly<Record<string, unknown>>; }
export interface InventorySilverCorrectCommand extends InventoryCommandBase { type: "inventory.silver.correct"; silver: number; reason: string; }
export interface InventorySilverSpendCommand extends InventoryCommandBase { type: "inventory.silver.spend"; amount: number; reason: string; }
export interface InventorySilverSpendCompensateCommand extends InventoryCommandBase { type: "inventory.silver.spend.compensate"; originalCommandId: string; reason: string; }
export interface InventoryReconcileCommand extends InventoryCommandBase { type: "inventory.reconcile"; reason: string; }
export interface InventoryConsumeCommand extends InventoryCommandBase { type: "inventory.consume"; itemId: string; quantity: number; reason: string; }
export interface InventoryConsumeCompensateCommand extends InventoryCommandBase { type: "inventory.consume.compensate"; originalCommandId: string; reason: string; }

export type InventoryCommand =
  | InventoryAddCanonicalCommand | InventoryCreateHomebrewCommand | InventoryConfigureCommand
  | InventorySplitCommand | InventoryMergeCommand | InventoryMoveCommand | InventoryEquipCommand
  | InventoryInstantAccessCommand | InventoryProgressCommand | InventoryCorrectCommand
  | InventorySilverCorrectCommand | InventorySilverSpendCommand | InventorySilverSpendCompensateCommand
  | InventoryReconcileCommand | InventoryConsumeCommand | InventoryConsumeCompensateCommand;

export interface WitchIronInventoryApiV1 {
  catalog: {
    list(): readonly Readonly<CatalogEntryV1>[];
    get(catalogId: string): Readonly<CatalogEntryV1> | undefined;
  };
  get(actorUuid: string): Promise<Readonly<ActorInventoryProjection>>;
  getWallet(actorUuid: string): Promise<Readonly<ActorInventoryProjection["wallet"]>>;
  getLegalActions(actorUuid: string): Promise<readonly string[]>;
}
