import type {
  ActorInventoryProjection,
  CatalogEntryV1,
  InventoryCommandReceiptV1,
  InventoryEventV1,
} from "./inventory.ts";

export const COMMERCE_SCHEMA_VERSION = 1 as const;

export type CommerceTransactionMode = "trappingsShop" | "actorTrade" | "gmCorrection";
export type CommerceTransactionStatus =
  | "draft"
  | "proposed"
  | "awaitingAcceptance"
  | "prepared"
  | "completed"
  | "rejected"
  | "cancelled"
  | "compensated"
  | "needsRecovery";

export interface CommerceItemLine {
  lineId: string;
  direction: "shopToActor" | "actorToShop" | "actorToActor";
  catalogId?: string;
  sourceActorUuid?: string;
  sourceItemId?: string;
  destinationActorUuid?: string;
  quantity: number;
  unitPriceSilver?: number;
  originalItemUuid?: string;
  snapshot?: Readonly<Record<string, unknown>>;
}

export interface CommerceServiceLine {
  lineId: string;
  serviceCatalogId: string;
  hiringActorUuid: string;
  benefitingActorUuid?: string;
  benefitingLineUuid?: string;
  hiringCostSilver: number;
}

export interface CommerceSilverLine {
  lineId: string;
  sourceActorUuid?: string;
  destinationActorUuid?: string;
  amount: number;
  reason: "purchase" | "sale" | "service" | "trade" | "gmCorrection";
}

export type RestrictionResolutionStatus = "notRequired" | "pending" | "passed" | "failed" | "gmAttested" | "gmOverride";

export interface RestrictionResolution {
  restrictionId: string;
  catalogId: string;
  status: RestrictionResolutionStatus;
  checkReceiptId?: string;
  resolvedByUserId?: string;
  reason?: string;
  resolvedAt?: number;
}

export interface HiredServiceRecord {
  serviceRecordId: string;
  serviceCatalogId: string;
  hiringActorUuid: string;
  benefitingActorUuid?: string;
  benefitingLineUuid?: string;
  hiringCostSilver: number;
  weeklyUpkeep?: {
    silver?: number;
    treasureShares?: number;
  };
  hiredAtWorldTime?: number;
  hiredAtCampaignRevision?: number;
  status: "active" | "dismissed" | "lost" | "needsGmRuling";
  note?: string;
  sourceTransactionId: string;
  revision: number;
}

export interface CommerceEvent extends InventoryEventV1 {
  transactionId: string;
}

export interface CommerceTransaction {
  transactionId: string;
  mode: CommerceTransactionMode;
  status: CommerceTransactionStatus;
  revision: number;
  participants: readonly string[];
  sourceRevisions: Readonly<Record<string, number>>;
  itemLines: readonly CommerceItemLine[];
  serviceLine?: CommerceServiceLine;
  silverLines: readonly CommerceSilverLine[];
  restrictions: readonly RestrictionResolution[];
  seasonalActionId?: string;
  sourceMode?: "trappingsShop";
  acceptedRevisions: Readonly<Record<string, number>>;
  proposedByUserId?: string;
  createdAt: number;
  updatedAt: number;
  gmAuditReason?: string;
  recovery?: Readonly<{ error: string; snapshotId: string; attempts: number }>;
  events: readonly CommerceEvent[];
  receipts: readonly InventoryCommandReceiptV1[];
}

export interface CommerceWorldStateV1 {
  schemaVersion: typeof COMMERCE_SCHEMA_VERSION;
  revision: number;
  transactions: CommerceTransaction[];
  hiredServices: HiredServiceRecord[];
  events: CommerceEvent[];
  receipts: InventoryCommandReceiptV1[];
  migrationWarnings: string[];
}

export interface ShopBuySelection {
  lineId: string;
  catalogId: string;
  quantity: number;
  gmUnitPriceSilver?: number;
}

export interface ShopSellSelection {
  lineId: string;
  itemId: string;
  quantity: number;
  gmUnitPriceSilver?: number;
}

export interface ShopServiceSelection {
  lineId: string;
  serviceCatalogId: string;
  benefitingActorUuid?: string;
  benefitingLineUuid?: string;
}

export interface ShopCart {
  actorUuid: string;
  expectedInventoryRevision: number;
  buy: readonly ShopBuySelection[];
  sell: readonly ShopSellSelection[];
  services: readonly ShopServiceSelection[];
  restrictionResolutions?: readonly RestrictionResolution[];
  seasonalActionId?: string;
}

export interface ShopLinePreview {
  lineId: string;
  kind: "buy" | "sell" | "service";
  label: string;
  quantity: number;
  unitPriceSilver: number;
  totalSilver: number;
  encumbranceDelta: number;
  warnings: readonly string[];
  restriction?: RestrictionResolution;
}

export interface ShopPreview {
  actorUuid: string;
  sourceInventoryRevision: number;
  catalogVersion: string;
  lines: readonly ShopLinePreview[];
  saleSilver: number;
  purchaseSilver: number;
  serviceSilver: number;
  netSilverDelta: number;
  resultingSilver: number;
  resultingEncumbrance: number;
  capacity: number;
  overCapacity: boolean;
  instantAccessWarning: boolean;
  valid: boolean;
  errors: readonly string[];
  warnings: readonly string[];
}

export interface ActorSellableInventoryView {
  actorUuid: string;
  revision: number;
  items: readonly Readonly<{
    itemId: string;
    itemUuid: string;
    name: string;
    quantity: number;
    location: string;
    equipped: boolean;
    instantAccess: boolean;
    listedCostSilver: number;
    purchaseQuantity: number;
    encumbrance: number;
    warnings: readonly string[];
  }>[];
}

export interface TradeItemSelection {
  lineId: string;
  sourceActorUuid: string;
  destinationActorUuid: string;
  itemId: string;
  quantity: number;
}

export interface TradeProposalDraft {
  transactionId: string;
  actorUuids: readonly [string, string];
  expectedInventoryRevisions: Readonly<Record<string, number>>;
  itemLines: readonly TradeItemSelection[];
  silverByActorUuid: Readonly<Record<string, number>>;
}

export interface CommerceCommandBase {
  commandId: string;
  expectedCommerceRevision: number;
}

export interface CommerceResolveRestrictionCommand extends CommerceCommandBase {
  type: "commerce.shop.resolveRestriction";
  transactionId: string;
  actorUuid: string;
  catalogId: string;
  resolution: "passed" | "failed" | "gmAttested" | "gmOverride";
  checkReceiptId?: string;
  reason?: string;
}

export interface CommerceCommitShopCommand extends CommerceCommandBase {
  type: "commerce.shop.commit";
  transactionId: string;
  cart: ShopCart;
}

export interface CommerceTradeProposeCommand extends CommerceCommandBase {
  type: "commerce.trade.propose";
  draft: TradeProposalDraft;
}

export interface CommerceTradeAmendCommand extends CommerceCommandBase {
  type: "commerce.trade.amend";
  transactionId: string;
  expectedTransactionRevision: number;
  draft: TradeProposalDraft;
}

export interface CommerceTradeAcceptCommand extends CommerceCommandBase {
  type: "commerce.trade.accept";
  transactionId: string;
  expectedTransactionRevision: number;
  acceptingActorUuid: string;
}

export interface CommerceTradeRejectCommand extends CommerceCommandBase {
  type: "commerce.trade.reject";
  transactionId: string;
  expectedTransactionRevision: number;
  rejectingActorUuid: string;
}

export interface CommerceTradeCancelCommand extends CommerceCommandBase {
  type: "commerce.trade.cancel";
  transactionId: string;
  expectedTransactionRevision: number;
}

export interface CommerceGmForceCommand extends CommerceCommandBase {
  type: "commerce.gm.force";
  draft: TradeProposalDraft;
  reason: string;
}

export interface CommerceRecoveryRetryCommand extends CommerceCommandBase {
  type: "commerce.recovery.retry";
  transactionId: string;
  expectedTransactionRevision: number;
  reason: string;
}

export type CommerceCommand =
  | CommerceResolveRestrictionCommand
  | CommerceCommitShopCommand
  | CommerceTradeProposeCommand
  | CommerceTradeAmendCommand
  | CommerceTradeAcceptCommand
  | CommerceTradeRejectCommand
  | CommerceTradeCancelCommand
  | CommerceGmForceCommand
  | CommerceRecoveryRetryCommand;

export interface WitchIronCommerceApiV1 {
  catalog(): readonly Readonly<CatalogEntryV1>[];
  previewShop(cart: ShopCart, userId?: string): Promise<Readonly<ShopPreview>>;
  getSellableInventory(actorUuid: string, userId?: string): Promise<Readonly<ActorSellableInventoryView>>;
  getTransaction(transactionId: string, userId?: string): Promise<Readonly<CommerceTransaction> | undefined>;
  listTransactions(actorUuid?: string, userId?: string): Promise<readonly Readonly<CommerceTransaction>[]>;
  getHiredServices(actorUuid: string, userId?: string): Promise<readonly Readonly<HiredServiceRecord>[]>;
  getLegalTradeActions(transactionId: string, userId?: string): Promise<readonly string[]>;
  getActorInventory(actorUuid: string, userId?: string): Promise<Readonly<ActorInventoryProjection>>;
}
