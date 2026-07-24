import {
  COMMERCE_SCHEMA_VERSION,
  INVENTORY_SCHEMA_VERSION,
  WITCH_IRON_API_VERSION,
  type CommerceCommand,
  type CommerceEvent,
  type CommerceItemLine,
  type CommerceTransaction,
  type CommerceWorldStateV1,
  type CommandResult,
  type InventoryCommandReceiptV1,
  type InventoryEventV1,
  type ShopCart,
  type TradeProposalDraft,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import { CANONICAL_TRAPPINGS_CATALOG, catalogEntry, previewTrappingsShop } from "@witch-iron/rules";
import { catalogItemSource } from "./catalog-items.ts";
import { buildActorInventoryProjection, normalizeInventoryItemData, normalizeInventoryState } from "./inventory-state.ts";
import { normalizeCommerceState } from "./commerce-state.ts";

export interface CommerceCommandEnvironment {
  user(): { id: string; isGM: boolean };
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveCheckReceipt?(uuid: string): Promise<{ hits: number; outcome?: string; snapshot: Readonly<Record<string, unknown>> } | null>;
  read(): unknown;
  write(state: CommerceWorldStateV1): Promise<void>;
  createId(): string;
  now(): number;
  worldTime?(): number | undefined;
  campaignRevision?(): number | undefined;
  emit(event: WitchIronEvent): void;
}

export async function executeCommerceCommand(
  command: CommerceCommand,
  environment: CommerceCommandEnvironment,
): Promise<CommandResult> {
  let state = normalizeCommerceState(environment.read());
  const hash = commandHash(command);
  const prior = state.receipts.find((receipt) => receipt.commandId === command.commandId);
  if (prior) {
    if (prior.commandHash !== hash) throw new Error("COMMAND_ID_REUSED");
    if (prior.status === "completed") return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
    if (prior.status === "compensated") throw new Error("COMMAND_COMPENSATED");
  }
  if (!command.commandId.trim()) throw new Error("Command ID is required.");
  if (state.revision !== command.expectedCommerceRevision) throw new Error("COMMERCE_REVISION_CONFLICT");

  const prepared = prior ?? receipt(command, hash, state.revision, environment.now());
  if (!prior) {
    state = { ...state, receipts: [...state.receipts, prepared] };
    await environment.write(state);
  }

  let applied: ApplyResult | undefined;
  try {
    applied = await apply(command, state, environment);
    const nextRevision = state.revision + 1;
    const createdEvent = makeEvent(command, nextRevision, applied.transactionId, applied.data, environment);
    const completed: InventoryCommandReceiptV1 = {
      ...prepared,
      status: "completed",
      resultingRevision: nextRevision,
      completedAt: environment.now(),
      eventIds: [createdEvent.eventId],
      result: freezeDeep(structuredClone(applied.data)),
    };
    const next: CommerceWorldStateV1 = {
      ...state,
      schemaVersion: COMMERCE_SCHEMA_VERSION,
      revision: nextRevision,
      transactions: applied.transactions,
      hiredServices: applied.hiredServices,
      events: [...state.events, createdEvent],
      receipts: [...state.receipts.filter((candidate) => candidate.commandId !== command.commandId), completed],
    };
    await environment.write(next);
    const publicEvent = publicCommerceEvent(createdEvent);
    environment.emit(publicEvent);
    return { ok: true, commandType: command.type, data: applied.data, events: [publicEvent] };
  } catch (error) {
    const compensationSucceeded = applied?.compensate ? await applied.compensate().catch(() => false) : true;
    const compensated: InventoryCommandReceiptV1 = {
      ...prepared,
      status: "compensated",
      resultingRevision: state.revision,
      completedAt: environment.now(),
      eventIds: [],
      compensationResult: {
        error: error instanceof Error ? error.message : String(error),
        mutation: "All completed Actor mutations were compensated or the transaction was marked for recovery.",
      },
    };
    let transactions = state.transactions;
    if (!compensationSucceeded && applied) {
      const existing = state.transactions.find((value) => value.transactionId === applied!.transactionId);
      const now = environment.now();
      const recovery: CommerceTransaction = {
        ...(existing ?? {
          transactionId: applied.transactionId,
          mode: "gmCorrection" as const,
          revision: 0,
          participants: [],
          sourceRevisions: {},
          itemLines: [],
          silverLines: [],
          restrictions: [],
          acceptedRevisions: {},
          createdAt: now,
          events: [],
          receipts: [],
        }),
        status: "needsRecovery",
        updatedAt: now,
        recovery: {
          error: error instanceof Error ? error.message : String(error),
          snapshotId: `recovery:${applied.transactionId}`,
          attempts: (existing?.recovery?.attempts ?? 0) + 1,
        },
      };
      transactions = replaceTransaction(state.transactions, recovery);
    }
    await environment.write({
      ...state,
      transactions,
      receipts: [...state.receipts.filter((candidate) => candidate.commandId !== command.commandId), compensated],
    }).catch(() => undefined);
    throw error;
  }
}

interface ApplyResult {
  transactionId: string;
  data: Record<string, unknown>;
  transactions: CommerceTransaction[];
  hiredServices: CommerceWorldStateV1["hiredServices"];
  compensate?: () => Promise<boolean>;
}

async function apply(
  command: CommerceCommand,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
): Promise<ApplyResult> {
  switch (command.type) {
    case "commerce.shop.resolveRestriction":
      return resolveRestriction(command, state, environment);
    case "commerce.shop.commit":
      return commitShop(command, state, environment);
    case "commerce.trade.propose":
      return proposeTrade(command.draft, command, state, environment);
    case "commerce.trade.amend":
      return amendTrade(command, state, environment);
    case "commerce.trade.accept":
      return acceptTrade(command, state, environment);
    case "commerce.trade.reject":
      return closeTrade(command, state, environment, "rejected");
    case "commerce.trade.cancel":
      return closeTrade(command, state, environment, "cancelled");
    case "commerce.gm.force":
      return forceTrade(command, state, environment);
    case "commerce.recovery.retry":
      return retryRecovery(command, state, environment);
  }
}

async function resolveRestriction(
  command: Extract<CommerceCommand, { type: "commerce.shop.resolveRestriction" }>,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
): Promise<ApplyResult> {
  const actor = await requireActor(environment, command.actorUuid);
  requireOwner(actor, environment.user());
  const entry = catalogEntry(command.catalogId);
  if (!entry || entry.availability === "ordinary") throw new Error("PURCHASE_RESTRICTION_NOT_REQUIRED");
  if (command.resolution === "gmAttested" || command.resolution === "gmOverride") {
    requireGm(environment.user());
    if (!command.reason?.trim()) throw new Error("GM restriction decisions require an audit reason.");
  } else if (entry.availability === "restricted") {
    throw new Error("Restricted or faction purchases require GM attestation.");
  } else if (entry.availability === "blackMarket" && command.resolution === "passed" && !command.checkReceiptId?.trim()) {
    throw new Error("Black Market success requires the persisted Cunning Quarrel receipt.");
  }
  const previous = state.transactions.find((value) => value.transactionId === command.transactionId);
  if (previous && previous.mode !== "trappingsShop") throw new Error("TRANSACTION_MODE_MISMATCH");
  if (previous?.status === "completed") throw new Error("TRANSACTION_ALREADY_COMPLETED");
  const priorResolution = previous?.restrictions.find((value) => value.catalogId === entry.id);
  if (priorResolution?.status === "failed" && command.resolution !== "gmOverride" && priorResolution.checkReceiptId !== command.checkReceiptId) {
    throw new Error("RESTRICTION_RETRY_CANNOT_REROLL");
  }
  let checkSnapshot: Readonly<Record<string, unknown>> | undefined;
  if (entry.availability === "blackMarket" && (command.resolution === "passed" || command.resolution === "failed")) {
    const check = command.checkReceiptId ? await environment.resolveCheckReceipt?.(command.checkReceiptId) : null;
    if (!check) throw new Error("BLACK_MARKET_CHECK_RECEIPT_NOT_FOUND");
    const passed = check.hits >= 4 && check.outcome !== "failure" && check.outcome !== "fumble";
    if ((command.resolution === "passed") !== passed) throw new Error("BLACK_MARKET_CHECK_RESULT_MISMATCH");
    checkSnapshot = check.snapshot;
  }
  const now = environment.now();
  const resolution = {
    restrictionId: `restriction:${entry.id}`,
    catalogId: entry.id,
    status: command.resolution,
    ...(command.checkReceiptId ? { checkReceiptId: command.checkReceiptId } : {}),
    resolvedByUserId: environment.user().id,
    ...(command.reason?.trim() ? { reason: command.reason.trim() } : {}),
    ...(checkSnapshot ? { reason: `Persisted Check: ${JSON.stringify(checkSnapshot)}` } : {}),
    resolvedAt: now,
  } as const;
  const transaction: CommerceTransaction = previous ? {
    ...previous,
    revision: previous.revision + 1,
    status: "draft",
    restrictions: [...previous.restrictions.filter((value) => value.catalogId !== entry.id), resolution],
    acceptedRevisions: {},
    updatedAt: now,
  } : {
    transactionId: command.transactionId,
    mode: "trappingsShop",
    status: "draft",
    revision: 0,
    participants: [actor.uuid],
    sourceRevisions: { [actor.uuid]: normalizeInventoryState(actor.system.inventory).revision },
    itemLines: [],
    silverLines: [],
    restrictions: [resolution],
    sourceMode: "trappingsShop",
    acceptedRevisions: {},
    proposedByUserId: environment.user().id,
    createdAt: now,
    updatedAt: now,
    events: [],
    receipts: [],
  };
  return {
    transactionId: transaction.transactionId,
    data: { transactionId: transaction.transactionId, transactionRevision: transaction.revision, restriction: resolution },
    transactions: replaceTransaction(state.transactions, transaction),
    hiredServices: state.hiredServices,
  };
}

async function commitShop(
  command: Extract<CommerceCommand, { type: "commerce.shop.commit" }>,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
): Promise<ApplyResult> {
  if (command.transactionId !== command.cart.actorUuid && !command.transactionId.trim()) throw new Error("Transaction ID is required.");
  const actor = await requireActor(environment, command.cart.actorUuid);
  const user = environment.user();
  requireOwner(actor, user);
  const previous = state.transactions.find((value) => value.transactionId === command.transactionId);
  if (previous?.status === "completed") return {
    transactionId: previous.transactionId,
    data: { transactionId: previous.transactionId, status: previous.status },
    transactions: state.transactions,
    hiredServices: state.hiredServices,
  };
  const persistedRestrictions = previous?.restrictions ?? [];
  const cart: ShopCart = {
    ...structuredClone(command.cart),
    restrictionResolutions: structuredClone(persistedRestrictions),
  };
  const projection = buildActorInventoryProjection(actor, user);
  const preview = previewTrappingsShop({ cart, inventory: projection, catalog: CANONICAL_TRAPPINGS_CATALOG, gmPriceAuthorized: user.isGM });
  if (!preview.valid) throw new Error(`SHOP_PREVIEW_INVALID:${preview.errors.join(",")}`);
  validateShopSources(actor, cart, user.isGM);

  const snapshot = snapshotActor(actor);
  let mutationStarted = false;
  try {
    mutationStarted = true;
    const saleSnapshots = cart.sell.map((line) => {
      const item = requireItem(actor, line.itemId);
      return { line, item, source: itemSource(item) };
    });
    const created = [];
    for (const line of cart.buy) {
      const entry = catalogEntry(line.catalogId)!;
      const source = catalogItemSource(entry, line.quantity * entry.purchaseQuantity);
      const [item] = await actor.createEmbeddedDocuments("Item", [source]);
      if (!item) throw new Error("SHOP_ITEM_CREATE_FAILED");
      created.push({ line, item });
    }
    for (const { line, item } of saleSnapshots) {
      const data = normalizeInventoryItemData(item);
      if (line.quantity === data.quantity) {
        if (!actor.deleteEmbeddedDocuments) throw new Error("Embedded Item deletion unavailable.");
        await actor.deleteEmbeddedDocuments("Item", [item.id]);
      } else {
        await item.update({
          "system.quantity": data.quantity - line.quantity,
          "system.revision": data.revision + 1,
        });
      }
    }
    const inventoryBefore = normalizeInventoryState(snapshot.inventory);
    const inventoryEvent = makeActorInventoryEvent(
      actor, command, inventoryBefore.revision, preview, environment,
    );
    const actorReceipt = completedActorReceipt(command, inventoryBefore.revision, inventoryEvent, environment.now(), {
      transactionId: command.transactionId,
      resultingSilver: preview.resultingSilver,
    });
    await actor.update({ "system.inventory": {
      ...inventoryBefore,
      schemaVersion: INVENTORY_SCHEMA_VERSION,
      revision: inventoryBefore.revision + 1,
      silver: preview.resultingSilver,
      events: [...inventoryBefore.events, inventoryEvent],
      receipts: [...inventoryBefore.receipts.filter((value) => value.commandId !== command.commandId), actorReceipt],
    } });

    const now = environment.now();
    const service = cart.services[0];
    const hiredRecord = service ? hiredServiceRecord(service, actor.uuid, command.transactionId, environment) : undefined;
    const itemLines: CommerceItemLine[] = [
      ...cart.buy.map((line) => ({
        lineId: line.lineId, direction: "shopToActor" as const, catalogId: line.catalogId,
        destinationActorUuid: actor.uuid, quantity: line.quantity * catalogEntry(line.catalogId)!.purchaseQuantity,
        ...(preview.lines.find((value) => value.lineId === line.lineId)?.unitPriceSilver === undefined ? {} : {
          unitPriceSilver: preview.lines.find((value) => value.lineId === line.lineId)!.unitPriceSilver,
        }),
      })),
      ...saleSnapshots.map(({ line, source }) => ({
        lineId: line.lineId, direction: "actorToShop" as const, catalogId: source.system.catalogId,
        sourceActorUuid: actor.uuid, sourceItemId: line.itemId, quantity: line.quantity,
        ...(preview.lines.find((value) => value.lineId === line.lineId)?.unitPriceSilver === undefined ? {} : {
          unitPriceSilver: preview.lines.find((value) => value.lineId === line.lineId)!.unitPriceSilver,
        }),
        originalItemUuid: `${actor.uuid}.Item.${line.itemId}`, snapshot: source,
      })),
    ];
    const transaction: CommerceTransaction = {
      transactionId: command.transactionId,
      mode: "trappingsShop",
      status: "completed",
      revision: (previous?.revision ?? -1) + 1,
      participants: [actor.uuid],
      sourceRevisions: { [actor.uuid]: cart.expectedInventoryRevision },
      itemLines,
      ...(service ? { serviceLine: {
        lineId: service.lineId,
        serviceCatalogId: service.serviceCatalogId,
        hiringActorUuid: actor.uuid,
        ...(service.benefitingActorUuid ? { benefitingActorUuid: service.benefitingActorUuid } : {}),
        ...(service.benefitingLineUuid ? { benefitingLineUuid: service.benefitingLineUuid } : {}),
        hiringCostSilver: catalogEntry(service.serviceCatalogId)!.service!.hiringCostSilver,
      } } : {}),
      silverLines: [
        ...(preview.saleSilver ? [{ lineId: "silver:sales", destinationActorUuid: actor.uuid, amount: preview.saleSilver, reason: "sale" as const }] : []),
        ...(preview.purchaseSilver ? [{ lineId: "silver:purchases", sourceActorUuid: actor.uuid, amount: preview.purchaseSilver, reason: "purchase" as const }] : []),
        ...(preview.serviceSilver ? [{ lineId: "silver:service", sourceActorUuid: actor.uuid, amount: preview.serviceSilver, reason: "service" as const }] : []),
      ],
      restrictions: cart.restrictionResolutions ?? [],
      ...(cart.seasonalActionId ? { seasonalActionId: cart.seasonalActionId } : {}),
      sourceMode: "trappingsShop",
      acceptedRevisions: {},
      proposedByUserId: user.id,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      events: previous?.events ?? [],
      receipts: previous?.receipts ?? [],
    };
    return {
      transactionId: transaction.transactionId,
      data: {
        transactionId: transaction.transactionId,
        status: transaction.status,
        preview,
        createdItemIds: created.map(({ item }) => item.id),
        hiredServiceRecordId: hiredRecord?.serviceRecordId,
      },
      transactions: replaceTransaction(state.transactions, transaction),
      hiredServices: hiredRecord ? [...state.hiredServices, hiredRecord] : state.hiredServices,
      compensate: () => restoreActor(actor, snapshot),
    };
  } catch (error) {
    if (mutationStarted) {
      const recovered = await restoreActor(actor, snapshot);
      if (!recovered) await persistRecovery(state, previous, command.transactionId, actor.uuid, error, environment);
    }
    throw error;
  }
}

async function proposeTrade(
  draft: TradeProposalDraft,
  command: CommerceCommand,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
): Promise<ApplyResult> {
  validateTradeDraft(draft);
  const actors = await Promise.all(draft.actorUuids.map((uuid) => requireActor(environment, uuid)));
  if (!actors.some((actor) => owns(actor, environment.user()))) throw new Error("A trade must be proposed by an owner of one participating Actor.");
  validateTradeSources(actors, draft);
  const now = environment.now();
  const transaction = tradeTransaction(draft, environment.user().id, now, command.type === "commerce.gm.force" ? "gmCorrection" : "actorTrade");
  return {
    transactionId: transaction.transactionId,
    data: { transactionId: transaction.transactionId, status: transaction.status, transactionRevision: transaction.revision },
    transactions: replaceTransaction(state.transactions, transaction),
    hiredServices: state.hiredServices,
  };
}

async function amendTrade(
  command: Extract<CommerceCommand, { type: "commerce.trade.amend" }>,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
): Promise<ApplyResult> {
  const transaction = requireTransaction(state, command.transactionId);
  requireTradeOpen(transaction, command.expectedTransactionRevision);
  if (command.draft.transactionId !== command.transactionId) throw new Error("TRANSACTION_ID_MISMATCH");
  const actors = await Promise.all(command.draft.actorUuids.map((uuid) => requireActor(environment, uuid)));
  if (!actors.some((actor) => owns(actor, environment.user()))) throw new Error("Trade amendment requires participant ownership.");
  validateTradeSources(actors, command.draft);
  const replacement = {
    ...tradeTransaction(command.draft, transaction.proposedByUserId ?? environment.user().id, transaction.createdAt, "actorTrade"),
    revision: transaction.revision + 1,
    updatedAt: environment.now(),
    acceptedRevisions: {},
  };
  return {
    transactionId: replacement.transactionId,
    data: { transactionId: replacement.transactionId, status: replacement.status, transactionRevision: replacement.revision, acceptancesInvalidated: true },
    transactions: replaceTransaction(state.transactions, replacement),
    hiredServices: state.hiredServices,
  };
}

async function acceptTrade(
  command: Extract<CommerceCommand, { type: "commerce.trade.accept" }>,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
): Promise<ApplyResult> {
  const transaction = requireTransaction(state, command.transactionId);
  requireTradeOpen(transaction, command.expectedTransactionRevision);
  if (!transaction.participants.includes(command.acceptingActorUuid)) throw new Error("ACCEPTING_ACTOR_NOT_PARTICIPANT");
  const accepting = await requireActor(environment, command.acceptingActorUuid);
  requireOwner(accepting, environment.user());
  const accepted = { ...transaction.acceptedRevisions, [accepting.uuid]: transaction.revision };
  const allAccepted = transaction.participants.every((uuid) => accepted[uuid] === transaction.revision);
  if (!allAccepted) {
    const updated = { ...transaction, status: "awaitingAcceptance" as const, acceptedRevisions: accepted, updatedAt: environment.now() };
    return {
      transactionId: transaction.transactionId,
      data: { transactionId: transaction.transactionId, status: updated.status, acceptedActorUuids: Object.keys(accepted) },
      transactions: replaceTransaction(state.transactions, updated),
      hiredServices: state.hiredServices,
    };
  }
  return commitTrade({ ...transaction, acceptedRevisions: accepted }, state, environment, command);
}

async function closeTrade(
  command: Extract<CommerceCommand, { type: "commerce.trade.reject" | "commerce.trade.cancel" }>,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
  status: "rejected" | "cancelled",
): Promise<ApplyResult> {
  const transaction = requireTransaction(state, command.transactionId);
  requireTradeOpen(transaction, command.expectedTransactionRevision);
  if (command.type === "commerce.trade.reject") {
    const actor = await requireActor(environment, command.rejectingActorUuid);
    requireOwner(actor, environment.user());
    if (!transaction.participants.includes(actor.uuid)) throw new Error("REJECTING_ACTOR_NOT_PARTICIPANT");
  } else {
    const actors = await Promise.all(transaction.participants.map((uuid) => requireActor(environment, uuid)));
    if (!environment.user().isGM && !actors.some((actor) => owns(actor, environment.user()))) throw new Error("Trade cancellation requires participant ownership.");
  }
  const updated = { ...transaction, status, revision: transaction.revision + 1, acceptedRevisions: {}, updatedAt: environment.now() };
  return {
    transactionId: transaction.transactionId,
    data: { transactionId: transaction.transactionId, status },
    transactions: replaceTransaction(state.transactions, updated),
    hiredServices: state.hiredServices,
  };
}

async function forceTrade(
  command: Extract<CommerceCommand, { type: "commerce.gm.force" }>,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
): Promise<ApplyResult> {
  requireGm(environment.user());
  if (!command.reason.trim()) throw new Error("GM forced commerce requires an audit reason.");
  const proposed = await proposeTrade(command.draft, command, state, environment);
  const transaction = proposed.transactions.find((value) => value.transactionId === command.draft.transactionId)!;
  return commitTrade({ ...transaction, gmAuditReason: command.reason.trim() }, { ...state, transactions: proposed.transactions }, environment, command);
}

async function commitTrade(
  transaction: CommerceTransaction,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
  command: CommerceCommand,
): Promise<ApplyResult> {
  const actors = await Promise.all(transaction.participants.map((uuid) => requireActor(environment, uuid)));
  const draft = transactionToDraft(transaction);
  validateTradeSources(actors, draft);
  const snapshots = new Map(actors.map((actor) => [actor.uuid, snapshotActor(actor)]));
  try {
    const sourceByUuid = new Map(actors.map((actor) => [actor.uuid, actor]));
    for (const line of draft.itemLines) {
      const sourceActor = sourceByUuid.get(line.sourceActorUuid)!;
      const destinationActor = sourceByUuid.get(line.destinationActorUuid)!;
      const item = requireItem(sourceActor, line.itemId);
      const data = normalizeInventoryItemData(item);
      const transferred = itemSource(item);
      transferred.system.quantity = line.quantity;
      transferred.system.equipped = false;
      transferred.system.instantAccess = false;
      if (transferred.system.weaponUse) {
        transferred.system.weaponUse.loadedShots = 0;
        transferred.system.weaponUse.reloadAttacksSpent = 0;
        transferred.system.weaponUse.readyAttacksSpent = 0;
      }
      transferred.system.revision = 0;
      transferred.system.commandReceipts = [];
      transferred.system.tradeProvenance = {
        originalItemUuid: item.uuid,
        sourceActorUuid: sourceActor.uuid,
        sourceTransactionId: transaction.transactionId,
      };
      const [created] = await destinationActor.createEmbeddedDocuments("Item", [transferred]);
      if (!created) throw new Error("TRADE_ITEM_CREATE_FAILED");
      if (line.quantity === data.quantity) {
        if (!sourceActor.deleteEmbeddedDocuments) throw new Error("Embedded Item deletion unavailable.");
        await sourceActor.deleteEmbeddedDocuments("Item", [item.id]);
      } else {
        await item.update({ "system.quantity": data.quantity - line.quantity, "system.revision": data.revision + 1 });
      }
    }
    for (const actor of actors) {
      const snapshot = snapshots.get(actor.uuid)!;
      const before = normalizeInventoryState(snapshot.inventory);
      const outgoing = draft.silverByActorUuid[actor.uuid] ?? 0;
      const other = actors.find((candidate) => candidate.uuid !== actor.uuid)!;
      const incoming = draft.silverByActorUuid[other.uuid] ?? 0;
      const nextSilver = before.silver - outgoing + incoming;
      const inventoryEvent = makeActorInventoryEvent(actor, command, before.revision, { transactionId: transaction.transactionId, nextSilver }, environment);
      const actorReceipt = completedActorReceipt(command, before.revision, inventoryEvent, environment.now(), { transactionId: transaction.transactionId, resultingSilver: nextSilver });
      await actor.update({ "system.inventory": {
        ...before,
        revision: before.revision + 1,
        silver: nextSilver,
        events: [...before.events, inventoryEvent],
        receipts: [...before.receipts.filter((value) => value.commandId !== command.commandId), actorReceipt],
      } });
    }
  } catch (error) {
    const recovery = await Promise.all(actors.map((actor) => restoreActor(actor, snapshots.get(actor.uuid)!)));
    if (recovery.some((value) => !value)) await persistRecovery(state, transaction, transaction.transactionId, transaction.participants.join(","), error, environment);
    throw error;
  }
  const completed: CommerceTransaction = {
    ...transaction,
    status: "completed",
    revision: transaction.revision + 1,
    updatedAt: environment.now(),
  };
  return {
    transactionId: completed.transactionId,
    data: { transactionId: completed.transactionId, status: completed.status, transactionRevision: completed.revision },
    transactions: replaceTransaction(state.transactions, completed),
    hiredServices: state.hiredServices,
    compensate: async () => (await Promise.all(actors.map((actor) => restoreActor(actor, snapshots.get(actor.uuid)!)))).every(Boolean),
  };
}

async function retryRecovery(
  command: Extract<CommerceCommand, { type: "commerce.recovery.retry" }>,
  state: CommerceWorldStateV1,
  environment: CommerceCommandEnvironment,
): Promise<ApplyResult> {
  requireGm(environment.user());
  if (!command.reason.trim()) throw new Error("Recovery retry requires an audit reason.");
  const transaction = requireTransaction(state, command.transactionId);
  if (transaction.status !== "needsRecovery" || transaction.revision !== command.expectedTransactionRevision) throw new Error("TRANSACTION_NOT_RECOVERABLE");
  throw new Error("RECOVERY_REQUIRES_MANUAL_SNAPSHOT_RECONCILIATION");
}

function tradeTransaction(
  draft: TradeProposalDraft,
  proposedByUserId: string,
  now: number,
  mode: "actorTrade" | "gmCorrection",
): CommerceTransaction {
  const [left, right] = draft.actorUuids;
  const itemLines: CommerceItemLine[] = draft.itemLines.map((line) => ({
    lineId: line.lineId,
    direction: "actorToActor",
    sourceActorUuid: line.sourceActorUuid,
    destinationActorUuid: line.destinationActorUuid,
    sourceItemId: line.itemId,
    quantity: line.quantity,
  }));
  return {
    transactionId: draft.transactionId,
    mode,
    status: mode === "gmCorrection" ? "prepared" : "awaitingAcceptance",
    revision: 0,
    participants: [...draft.actorUuids],
    sourceRevisions: structuredClone(draft.expectedInventoryRevisions),
    itemLines,
    silverLines: [
      ...(draft.silverByActorUuid[left] ? [{ lineId: `silver:${left}`, sourceActorUuid: left, destinationActorUuid: right, amount: draft.silverByActorUuid[left]!, reason: "trade" as const }] : []),
      ...(draft.silverByActorUuid[right] ? [{ lineId: `silver:${right}`, sourceActorUuid: right, destinationActorUuid: left, amount: draft.silverByActorUuid[right]!, reason: "trade" as const }] : []),
    ],
    restrictions: [],
    acceptedRevisions: {},
    proposedByUserId,
    createdAt: now,
    updatedAt: now,
    events: [],
    receipts: [],
  };
}

function transactionToDraft(transaction: CommerceTransaction): TradeProposalDraft {
  return {
    transactionId: transaction.transactionId,
    actorUuids: transaction.participants as unknown as readonly [string, string],
    expectedInventoryRevisions: transaction.sourceRevisions,
    itemLines: transaction.itemLines.map((line) => ({
      lineId: line.lineId,
      sourceActorUuid: line.sourceActorUuid!,
      destinationActorUuid: line.destinationActorUuid!,
      itemId: line.sourceItemId!,
      quantity: line.quantity,
    })),
    silverByActorUuid: Object.fromEntries(transaction.silverLines.filter((line) => line.sourceActorUuid).map((line) => [line.sourceActorUuid!, line.amount])),
  };
}

function validateTradeDraft(draft: TradeProposalDraft): void {
  if (!draft.transactionId.trim()) throw new Error("Transaction ID is required.");
  if (draft.actorUuids.length !== 2 || draft.actorUuids[0] === draft.actorUuids[1]) throw new Error("Actor trade requires two different Actors.");
  if (draft.itemLines.length === 0 && Object.values(draft.silverByActorUuid).every((value) => !value)) throw new Error("EMPTY_TRADE");
  const lineIds = new Set<string>();
  for (const line of draft.itemLines) {
    if (!line.lineId.trim() || lineIds.has(line.lineId)) throw new Error("DUPLICATE_OR_EMPTY_LINE_ID");
    lineIds.add(line.lineId);
    if (!draft.actorUuids.includes(line.sourceActorUuid) || !draft.actorUuids.includes(line.destinationActorUuid) || line.sourceActorUuid === line.destinationActorUuid) throw new Error("INVALID_TRADE_DIRECTION");
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) throw new Error("INVALID_TRADE_QUANTITY");
  }
  for (const [actorUuid, silver] of Object.entries(draft.silverByActorUuid)) {
    if (!draft.actorUuids.includes(actorUuid) || !Number.isSafeInteger(silver) || silver < 0) throw new Error("INVALID_TRADE_SILVER");
  }
}

function validateTradeSources(actors: FoundryActorDocument[], draft: TradeProposalDraft): void {
  const byUuid = new Map(actors.map((actor) => [actor.uuid, actor]));
  for (const actor of actors) {
    const state = normalizeInventoryState(actor.system.inventory);
    if (draft.expectedInventoryRevisions[actor.uuid] !== state.revision) throw new Error(`INVENTORY_REVISION_CONFLICT:${actor.uuid}`);
    const offered = draft.silverByActorUuid[actor.uuid] ?? 0;
    if (offered > state.silver) throw new Error(`INSUFFICIENT_TRADE_SILVER:${actor.uuid}`);
  }
  const quantities = new Map<string, number>();
  for (const line of draft.itemLines) {
    const actor = byUuid.get(line.sourceActorUuid)!;
    const item = requireItem(actor, line.itemId);
    if (isBuiltIn(item)) throw new Error("BUILT_IN_ITEM_NOT_TRANSFERABLE");
    const key = `${actor.uuid}:${item.id}`;
    const total = (quantities.get(key) ?? 0) + line.quantity;
    if (total > normalizeInventoryItemData(item).quantity) throw new Error(`TRADE_QUANTITY_EXCEEDS_OWNED:${line.lineId}`);
    quantities.set(key, total);
  }
}

function validateShopSources(actor: FoundryActorDocument, cart: ShopCart, isGM: boolean): void {
  const quantities = new Map<string, number>();
  for (const line of cart.sell) {
    const item = requireItem(actor, line.itemId);
    if (isBuiltIn(item)) throw new Error("BUILT_IN_ITEM_NOT_SELLABLE");
    const total = (quantities.get(item.id) ?? 0) + line.quantity;
    if (total > normalizeInventoryItemData(item).quantity) throw new Error(`SELL_QUANTITY_EXCEEDS_OWNED:${line.lineId}`);
    quantities.set(item.id, total);
    if (line.gmUnitPriceSilver !== undefined && !isGM) throw new Error("GM_PRICE_AUTHORIZATION_REQUIRED");
  }
  for (const line of cart.buy) if (line.gmUnitPriceSilver !== undefined && !isGM) throw new Error("GM_PRICE_AUTHORIZATION_REQUIRED");
}

function hiredServiceRecord(
  selection: ShopCart["services"][number],
  hiringActorUuid: string,
  transactionId: string,
  environment: CommerceCommandEnvironment,
): CommerceWorldStateV1["hiredServices"][number] {
  const entry = catalogEntry(selection.serviceCatalogId)!;
  const service = entry.service!;
  const treasure = service.weeklyUpkeepText?.match(/^(\d+)\s+Share/i);
  const hiredAtWorldTime = environment.worldTime?.();
  const hiredAtCampaignRevision = environment.campaignRevision?.();
  return {
    serviceRecordId: environment.createId(),
    serviceCatalogId: entry.id,
    hiringActorUuid,
    ...(selection.benefitingActorUuid ? { benefitingActorUuid: selection.benefitingActorUuid } : {}),
    ...(selection.benefitingLineUuid ? { benefitingLineUuid: selection.benefitingLineUuid } : {}),
    hiringCostSilver: service.hiringCostSilver,
    ...((service.weeklyUpkeepSilver !== undefined || treasure) ? {
      weeklyUpkeep: {
        ...(service.weeklyUpkeepSilver !== undefined ? { silver: service.weeklyUpkeepSilver } : {}),
        ...(treasure ? { treasureShares: Number(treasure[1]) } : {}),
      },
    } : {}),
    ...(hiredAtWorldTime === undefined ? {} : { hiredAtWorldTime }),
    ...(hiredAtCampaignRevision === undefined ? {} : { hiredAtCampaignRevision }),
    status: "active",
    ...(service.weeklyUpkeepText ? { note: `Future upkeep obligation: ${service.weeklyUpkeepText}. No automatic deduction.` } : {}),
    sourceTransactionId: transactionId,
    revision: 0,
  };
}

interface ActorSnapshot {
  inventory: unknown;
  items: Array<Record<string, any>>;
}

function snapshotActor(actor: FoundryActorDocument): ActorSnapshot {
  return {
    inventory: structuredClone(actor.system.inventory),
    items: actorItems(actor)
      .filter((item) => ["weapon", "ammunition", "armor", "concoction", "trapping"].includes(item.type))
      .map((item) => ({ _id: item.id, ...itemSource(item) })),
  };
}

async function restoreActor(actor: FoundryActorDocument, snapshot: ActorSnapshot): Promise<boolean> {
  try {
    const current = actorItems(actor).filter((item) => ["weapon", "ammunition", "armor", "concoction", "trapping"].includes(item.type));
    if (current.length && actor.deleteEmbeddedDocuments) await actor.deleteEmbeddedDocuments("Item", current.map((item) => item.id));
    if (snapshot.items.length) await actor.createEmbeddedDocuments("Item", structuredClone(snapshot.items), { keepId: true });
    await actor.update({ "system.inventory": structuredClone(snapshot.inventory) });
    return true;
  } catch {
    return false;
  }
}

async function persistRecovery(
  state: CommerceWorldStateV1,
  existing: CommerceTransaction | undefined,
  transactionId: string,
  participants: string,
  error: unknown,
  environment: CommerceCommandEnvironment,
): Promise<void> {
  const now = environment.now();
  const recovery: CommerceTransaction = {
    ...(existing ?? {
      transactionId,
      mode: "gmCorrection" as const,
      revision: 0,
      participants: participants.split(",").filter(Boolean),
      sourceRevisions: {},
      itemLines: [],
      silverLines: [],
      restrictions: [],
      acceptedRevisions: {},
      createdAt: now,
      events: [],
      receipts: [],
    }),
    status: "needsRecovery",
    updatedAt: now,
    recovery: {
      error: error instanceof Error ? error.message : String(error),
      snapshotId: `recovery:${transactionId}`,
      attempts: (existing?.recovery?.attempts ?? 0) + 1,
    },
  };
  await environment.write({ ...state, transactions: replaceTransaction(state.transactions, recovery) }).catch(() => undefined);
}

function makeActorInventoryEvent(
  actor: FoundryActorDocument,
  command: CommerceCommand,
  revision: number,
  payload: unknown,
  environment: CommerceCommandEnvironment,
): InventoryEventV1 {
  return {
    eventId: environment.createId(),
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    type: command.type,
    actorUuid: actor.uuid,
    revisionBefore: revision,
    revisionAfter: revision + 1,
    commandId: command.commandId,
    userId: environment.user().id,
    timestamp: environment.now(),
    payload: structuredClone(payload) as Record<string, unknown>,
  };
}

function completedActorReceipt(
  command: CommerceCommand,
  revision: number,
  event: InventoryEventV1,
  now: number,
  result: Record<string, unknown>,
): InventoryCommandReceiptV1 {
  return {
    commandId: command.commandId,
    commandType: command.type,
    commandHash: commandHash(command),
    previousRevision: revision,
    resultingRevision: revision + 1,
    status: "completed",
    createdAt: now,
    completedAt: now,
    eventIds: [event.eventId],
    result,
  };
}

function makeEvent(
  command: CommerceCommand,
  revision: number,
  transactionId: string,
  payload: Record<string, unknown>,
  environment: CommerceCommandEnvironment,
): CommerceEvent {
  return {
    eventId: environment.createId(),
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    type: command.type,
    actorUuid: "",
    transactionId,
    revisionBefore: revision - 1,
    revisionAfter: revision,
    commandId: command.commandId,
    userId: environment.user().id,
    timestamp: environment.now(),
    payload: freezeDeep(structuredClone(payload)),
  };
}

function publicCommerceEvent(event: CommerceEvent): WitchIronEvent {
  return freezeDeep({
    id: event.eventId,
    type: event.type,
    timestamp: event.timestamp,
    contractVersion: WITCH_IRON_API_VERSION,
    revision: event.revisionAfter,
    actingUserId: event.userId,
    payload: event.payload,
  });
}

function receipt(command: CommerceCommand, hash: string, revision: number, now: number): InventoryCommandReceiptV1 {
  return {
    commandId: command.commandId,
    commandType: command.type,
    commandHash: hash,
    previousRevision: revision,
    resultingRevision: revision,
    status: "prepared",
    createdAt: now,
    eventIds: [],
  };
}

function requireTransaction(state: CommerceWorldStateV1, transactionId: string): CommerceTransaction {
  const transaction = state.transactions.find((value) => value.transactionId === transactionId);
  if (!transaction) throw new Error("TRANSACTION_NOT_FOUND");
  return transaction;
}

function requireTradeOpen(transaction: CommerceTransaction, expectedRevision: number): void {
  if (transaction.mode !== "actorTrade") throw new Error("TRANSACTION_MODE_MISMATCH");
  if (!["proposed", "awaitingAcceptance"].includes(transaction.status)) throw new Error("TRADE_NOT_OPEN");
  if (transaction.revision !== expectedRevision) throw new Error("TRANSACTION_REVISION_CONFLICT");
}

async function requireActor(environment: CommerceCommandEnvironment, uuid: string): Promise<FoundryActorDocument> {
  const actor = await environment.resolveActor(uuid);
  if (!actor) throw new Error(`Actor not found: ${uuid}`);
  return actor;
}

function requireItem(actor: FoundryActorDocument, itemId: string): FoundryItemDocument {
  const item = actor.items.get(itemId);
  if (!item || !["weapon", "ammunition", "armor", "concoction", "trapping"].includes(item.type)) throw new Error(`Item not found: ${itemId}`);
  return item;
}

function requireOwner(actor: FoundryActorDocument, user: { id: string; isGM: boolean }): void {
  if (!owns(actor, user)) throw new Error("Actor ownership is required.");
}

function owns(actor: FoundryActorDocument, user: { id: string; isGM: boolean }): boolean {
  return user.isGM || actor.testUserPermission?.(user as FoundryUser, "OWNER") === true;
}

function requireGm(user: { isGM: boolean }): void {
  if (!user.isGM) throw new Error("Foundry GM permission is required.");
}

function isBuiltIn(item: FoundryItemDocument): boolean {
  return (item.system.traitIds ?? []).some((id: string) => id === "built-in" || id.startsWith("built-in:"));
}

function itemSource(item: FoundryItemDocument): Record<string, any> {
  return { name: item.name, type: item.type, system: structuredClone(item.system) };
}

function actorItems(actor: FoundryActorDocument): FoundryItemDocument[] {
  return [...actor.items].map((entry) => (Array.isArray(entry) ? entry[1] : entry) as FoundryItemDocument);
}

function replaceTransaction(transactions: CommerceTransaction[], transaction: CommerceTransaction): CommerceTransaction[] {
  return [...transactions.filter((value) => value.transactionId !== transaction.transactionId), transaction];
}

function commandHash(command: CommerceCommand): string {
  const input = stableStringify(command);
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}
