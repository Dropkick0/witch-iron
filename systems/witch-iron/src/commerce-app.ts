import type {
  CatalogEntryV1,
  ShopBuySelection,
  ShopSellSelection,
  ShopServiceSelection,
  ShopPreview,
  WitchIronSystemApi,
} from "@witch-iron/contracts";
import { createCommandId } from "./ids.ts";

const Base = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
let shop: TrappingsShopApp | undefined;

function api(): WitchIronSystemApi {
  if (!game.witchIron?.api) throw new Error("Witch Iron API is not ready.");
  return game.witchIron.api;
}

export class TrappingsShopApp extends Base {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-trappings-shop",
    classes: ["witch-iron", "wi-commerce-shop"],
    position: { width: 1120, height: 760, top: 48, left: 80 },
    window: { title: "Witch Iron Trappings Shop", minimizable: true, resizable: true },
    actions: {
      setCategory(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) {
        this.category = target.dataset.category ?? "weapon";
        void this.render(true);
      },
      addBuy(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) {
        this.changeBuy(target.dataset.catalogId ?? "", 1);
      },
      removeBuy(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) {
        this.changeBuy(target.dataset.catalogId ?? "", -1);
      },
      addSell(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) {
        this.changeSell(target.dataset.itemId ?? "", 1);
      },
      removeSell(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) {
        this.changeSell(target.dataset.itemId ?? "", -1);
      },
      selectService(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) {
        this.selectService(target.dataset.catalogId ?? "");
      },
      inspect(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) {
        void this.inspect(target.dataset.catalogId ?? "");
      },
      resolveRestriction(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) {
        void this.resolveRestriction(target.dataset.catalogId ?? "");
      },
      commit(this: TrappingsShopApp) { void this.commit(); },
      clear(this: TrappingsShopApp) { this.buy = []; this.sell = []; this.services = []; this.preview = undefined; void this.render(true); },
      openTrade(this: TrappingsShopApp) { void this.openTradeDialog(); },
      amendTrade(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) { void this.openTradeDialog(target.dataset.transactionId); },
      acceptTrade(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) { void this.tradeAction("accept", target.dataset.transactionId ?? ""); },
      rejectTrade(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) { void this.tradeAction("reject", target.dataset.transactionId ?? ""); },
      cancelTrade(this: TrappingsShopApp, _event: PointerEvent, target: HTMLElement) { void this.tradeAction("cancel", target.dataset.transactionId ?? ""); },
    },
  };
  static PARTS = {
    main: { template: "systems/witch-iron/templates/commerce/shop.hbs", scrollable: [".wi-commerce-list"] },
  };

  actorUuid = "";
  category = "weapon";
  subgroup = "";
  query = "";
  transactionId = createCommandId();
  buy: ShopBuySelection[] = [];
  sell: ShopSellSelection[] = [];
  services: ShopServiceSelection[] = [];
  restrictions: import("@witch-iron/contracts").RestrictionResolution[] = [];
  preview: Readonly<ShopPreview> | undefined;

  constructor(options: Record<string, unknown> = {}) {
    super(options);
    if (typeof options.actorUuid === "string") this.actorUuid = options.actorUuid;
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    if (!this.actorUuid) return { missingActor: true };
    const [inventory, sellable, services, transactions] = await Promise.all([
      api().inventory.get(this.actorUuid),
      api().commerce.getSellableInventory(this.actorUuid),
      api().commerce.getHiredServices(this.actorUuid),
      api().commerce.listTransactions(this.actorUuid),
    ]);
    const entries = api().commerce.catalog().filter((entry) => entry.type === this.category);
    const subgroups = [...new Set(entries.map((entry) => entry.subgroup))];
    const visible = entries.filter((entry) => !this.subgroup || entry.subgroup === this.subgroup);
    this.preview = await api().commerce.previewShop(this.cart(inventory.revision)).catch(() => undefined);
    const actorNames = new Map<string, string>();
    for (const actor of [...(game.actors ?? []), ...(canvas?.tokens?.placeables ?? []).map((token) => token.actor).filter(Boolean)]) {
      if (actor) actorNames.set(actor.uuid, actor.name);
    }
    return {
      actorUuid: this.actorUuid,
      missingActor: false,
      inventory,
      sellable: sellable.items.map((item) => ({
        ...item,
        selected: this.sell.find((line) => line.itemId === item.itemId)?.quantity ?? 0,
        warningLabel: item.warnings.join(" · "),
      })),
      entries: visible.map((entry) => presentation(entry, this.buy, this.services)),
      tabs: ["weapon", "ammunition", "armor", "concoction", "trapping", "service"].map((type) => ({
        type, label: type === "service" ? "Followers & Services" : title(type), active: type === this.category,
      })),
      subgroups: subgroups.map((value) => ({ value, active: value === this.subgroup })),
      preview: this.preview,
      hiredServices: services.map((record) => ({
        ...record,
        serviceName: api().commerce.catalog().find((entry) => entry.id === record.serviceCatalogId)?.name
          ?? record.serviceCatalogId,
        upkeepLabel: record.weeklyUpkeep?.treasureShares
          ? `${record.weeklyUpkeep.treasureShares} treasure Share/week`
          : record.weeklyUpkeep?.silver === undefined ? "No listed upkeep" : `${record.weeklyUpkeep.silver}s/week`,
      })),
      trades: transactions.filter((value) => value.mode !== "trappingsShop").map((transaction) => ({
        ...transaction,
        participantsLabel: transaction.participants.map((uuid) => actorNames.get(uuid) ?? uuid).join(" ↔ "),
        canRespond: ["proposed", "awaitingAcceptance"].includes(transaction.status),
        acceptedHere: transaction.acceptedRevisions[this.actorUuid] === transaction.revision,
        summary: `${transaction.itemLines.length} Item line${transaction.itemLines.length === 1 ? "" : "s"} · ${transaction.silverLines.reduce((sum, line) => sum + line.amount, 0)}s`,
      })),
      cartCount: this.buy.reduce((sum, line) => sum + line.quantity, 0) + this.sell.reduce((sum, line) => sum + line.quantity, 0) + this.services.length,
    };
  }

  _onRender(context: unknown, options: unknown): void {
    super._onRender(context, options);
    const root = this.element;
    const search = root.querySelector<HTMLInputElement>("[data-commerce-search]");
    search?.addEventListener("input", () => {
      this.query = search.value;
      const query = search.value.trim().toLocaleLowerCase();
      root.querySelectorAll<HTMLElement>("[data-commerce-row]").forEach((row) => {
        row.hidden = query.length > 0 && !(row.dataset.search ?? "").includes(query);
      });
    });
    root.querySelector<HTMLSelectElement>("[data-commerce-subgroup]")?.addEventListener("change", (event) => {
      this.subgroup = (event.currentTarget as HTMLSelectElement).value;
      void this.render(true);
    });
  }

  private cart(revision: number) {
    return {
      actorUuid: this.actorUuid,
      expectedInventoryRevision: revision,
      buy: structuredClone(this.buy),
      sell: structuredClone(this.sell),
      services: structuredClone(this.services),
      restrictionResolutions: structuredClone(this.restrictions),
    };
  }

  private changeBuy(catalogId: string, delta: number): void {
    const existing = this.buy.find((line) => line.catalogId === catalogId);
    const quantity = Math.max(0, (existing?.quantity ?? 0) + delta);
    this.buy = this.buy.filter((line) => line.catalogId !== catalogId);
    if (quantity) this.buy.push({ lineId: existing?.lineId ?? createCommandId(), catalogId, quantity });
    void this.render(true);
  }

  private changeSell(itemId: string, delta: number): void {
    const existing = this.sell.find((line) => line.itemId === itemId);
    const quantity = Math.max(0, (existing?.quantity ?? 0) + delta);
    this.sell = this.sell.filter((line) => line.itemId !== itemId);
    if (quantity) this.sell.push({ lineId: existing?.lineId ?? createCommandId(), itemId, quantity });
    void this.render(true);
  }

  private selectService(catalogId: string): void {
    const current = this.services[0];
    this.services = current?.serviceCatalogId === catalogId
      ? []
      : [{ lineId: createCommandId(), serviceCatalogId: catalogId, benefitingActorUuid: this.actorUuid }];
    void this.render(true);
  }

  private async resolveRestriction(catalogId: string): Promise<void> {
    const entry = api().commerce.catalog().find((value) => value.id === catalogId);
    if (!entry) return;
    if (!game.user.isGM) {
      return ui.notifications.warn(entry.availability === "blackMarket"
        ? "Resolve the required Cunning Quarrel, then ask the GM to attest its persisted receipt."
        : "This purchase requires GM attestation.");
    }
    const reason = window.prompt(`Audit reason for authorizing ${entry.name}:`, entry.availabilityText ?? "GM-authorized access")?.trim();
    if (!reason) return;
    const state = await api().commerce.listTransactions(undefined);
    const commerceRevision = Number((game.settings.get("witch-iron", "commerceState") as any)?.revision ?? 0);
    const result = await api().commands.execute({
      type: "commerce.shop.resolveRestriction",
      commandId: createCommandId(),
      expectedCommerceRevision: commerceRevision,
      transactionId: this.transactionId,
      actorUuid: this.actorUuid,
      catalogId,
      resolution: entry.availability === "blackMarket" ? "gmOverride" : "gmAttested",
      reason,
    });
    if (!result.ok) return ui.notifications.error(result.error ?? "Restriction could not be resolved.");
    const transaction = await api().commerce.getTransaction(this.transactionId);
    this.restrictions = transaction?.restrictions ? [...transaction.restrictions] : [];
    void state;
    await this.render(true);
  }

  private async commit(): Promise<void> {
    const inventory = await api().inventory.get(this.actorUuid);
    const cart = this.cart(inventory.revision);
    const preview = await api().commerce.previewShop(cart);
    if (!preview.valid) return ui.notifications.error(preview.errors.join("; "));
    const result = await api().commands.execute({
      type: "commerce.shop.commit",
      commandId: createCommandId(),
      expectedCommerceRevision: Number((game.settings.get("witch-iron", "commerceState") as any)?.revision ?? 0),
      transactionId: this.transactionId,
      cart,
    });
    if (!result.ok) return ui.notifications.error(result.error ?? "Shop transaction failed.");
    ui.notifications.info("Trappings Shop transaction completed atomically.");
    this.transactionId = createCommandId();
    this.buy = []; this.sell = []; this.services = []; this.restrictions = []; this.preview = undefined;
    await this.render(true);
  }

  private async inspect(catalogId: string): Promise<void> {
    const entry = api().commerce.catalog().find((value) => value.id === catalogId);
    if (!entry) return;
    const DialogV2 = (foundry.applications.api as any).DialogV2;
    await DialogV2.wait({
      window: { title: entry.name },
      content: `<article class="wi-catalog-inspect"><h2>${escape(entry.name)}</h2><p>${escape(entry.description || "No additional use text.")}</p><p><strong>Listed cost:</strong> ${entry.priceSilver}s · <strong>Encumbrance:</strong> ${entry.encumbrance}</p><p><strong>Qualities:</strong> ${escape(entry.qualities.map((quality) => `${quality.id}${quality.rating ? ` ${quality.rating}` : ""}`).join(", ") || "None")}</p></article>`,
      buttons: [{ action: "close", label: "Close", default: true }],
    });
  }

  private async openTradeDialog(transactionId?: string): Promise<void> {
    const existing = transactionId ? await api().commerce.getTransaction(transactionId) : undefined;
    const actorsByUuid = new Map<string, FoundryActorDocument>();
    for (const actor of [...(game.actors ?? []), ...(canvas?.tokens?.placeables ?? []).map((token) => token.actor).filter(Boolean)]) {
      if (actor && actor.uuid !== this.actorUuid && actor.type !== "line") actorsByUuid.set(actor.uuid, actor);
    }
    const actors = [...actorsByUuid.values()];
    if (!actors.length) return ui.notifications.warn("No second Actor is available for a direct trade.");
    const fixedOther = existing?.participants.find((uuid) => uuid !== this.actorUuid);
    const options = actors.map((actor) => `<option value="${escape(actor.uuid)}" ${actor.uuid === fixedOther ? "selected" : ""}>${escape(actor.name)}</option>`).join("");
    const sellable = await api().commerce.getSellableInventory(this.actorUuid);
    const ownExisting = existing?.itemLines.filter((line) => line.sourceActorUuid === this.actorUuid) ?? [];
    const itemRows = sellable.items.map((item) => {
      const selected = ownExisting.find((line) => line.sourceItemId === item.itemId)?.quantity ?? 0;
      return `<label class="wi-trade-item"><span>${escape(item.name)} <small>${item.quantity} owned</small></span><input name="item:${escape(item.itemId)}" type="number" min="0" max="${item.quantity}" step="1" value="${selected}"></label>`;
    }).join("");
    const ownSilver = existing?.silverLines.find((line) => line.sourceActorUuid === this.actorUuid)?.amount ?? 0;
    const DialogV2 = (foundry.applications.api as any).DialogV2;
    const result = await DialogV2.wait({
      window: { title: existing ? "Amend Actor Trade" : "Propose Actor Trade" },
      content: `<form class="wi-trade-dialog"><p>Items and silver move only after both owners accept this exact revision.</p><label>Other Actor <select name="actorUuid" ${existing ? "disabled" : ""}>${options}</select></label><section><strong>Your offered Items</strong>${itemRows || "<p>No sellable Items.</p>"}</section><label>Silver offered by this Actor <input name="silver" type="number" min="0" step="1" value="${ownSilver}"></label><p class="hint">Transferred Items lose equipped, loaded, and Instant Access state. Historical provenance is retained.</p></form>`,
      buttons: [{ action: "cancel", label: "Cancel" }, { action: "propose", label: existing ? "Save Amendment" : "Propose", default: true, callback: (_event: Event, button: any) => Object.fromEntries(new FormData(button.form).entries()) }],
    }) as Record<string, FormDataEntryValue> | undefined;
    if (!result) return;
    const otherUuid = fixedOther ?? String(result.actorUuid ?? "");
    if (!otherUuid) return;
    const otherActor = actorsByUuid.get(otherUuid);
    if (!otherActor) return ui.notifications.error("Trade Actor no longer exists.");
    const left = await api().inventory.get(this.actorUuid);
    const rightRevision = Number(otherActor.system.inventory?.revision ?? 0);
    const selectedLines = sellable.items.flatMap((item) => {
      const quantity = Number(result[`item:${item.itemId}`] ?? 0);
      return Number.isSafeInteger(quantity) && quantity > 0 ? [{
        lineId: ownExisting.find((line) => line.sourceItemId === item.itemId)?.lineId ?? createCommandId(),
        sourceActorUuid: this.actorUuid, destinationActorUuid: otherUuid, itemId: item.itemId, quantity,
      }] : [];
    });
    const preservedLines = (existing?.itemLines ?? []).filter((line) => line.sourceActorUuid !== this.actorUuid).map((line) => ({
      lineId: line.lineId, sourceActorUuid: line.sourceActorUuid!, destinationActorUuid: line.destinationActorUuid!, itemId: line.sourceItemId!, quantity: line.quantity,
    }));
    const silverByActorUuid = Object.fromEntries((existing?.silverLines ?? []).filter((line) => line.sourceActorUuid).map((line) => [line.sourceActorUuid!, line.amount]));
    silverByActorUuid[this.actorUuid] = Number(result.silver ?? 0);
    silverByActorUuid[otherUuid] ??= 0;
    const tradeId = existing?.transactionId ?? createCommandId();
    const draft = {
      transactionId: tradeId,
      actorUuids: [this.actorUuid, otherUuid] as [string, string],
      expectedInventoryRevisions: { [this.actorUuid]: left.revision, [otherUuid]: rightRevision },
      itemLines: [...preservedLines, ...selectedLines],
      silverByActorUuid,
    };
    const base = {
      commandId: createCommandId(),
      expectedCommerceRevision: Number((game.settings.get("witch-iron", "commerceState") as any)?.revision ?? 0),
    };
    const command = await api().commands.execute(existing
      ? { type: "commerce.trade.amend", ...base, transactionId: tradeId, expectedTransactionRevision: existing.revision, draft }
      : { type: "commerce.trade.propose", ...base, draft });
    if (!command.ok) ui.notifications.error(command.error ?? "Trade proposal failed.");
    else ui.notifications.info("Trade proposal recorded. Both owners must accept its exact revision.");
    await this.render(true);
  }

  private async tradeAction(action: "accept" | "reject" | "cancel", transactionId: string): Promise<void> {
    const transaction = await api().commerce.getTransaction(transactionId);
    if (!transaction) return ui.notifications.error("Trade transaction not found.");
    const base = {
      commandId: createCommandId(),
      expectedCommerceRevision: Number((game.settings.get("witch-iron", "commerceState") as any)?.revision ?? 0),
      transactionId,
      expectedTransactionRevision: transaction.revision,
    };
    const command = action === "accept"
      ? { type: "commerce.trade.accept" as const, ...base, acceptingActorUuid: this.actorUuid }
      : action === "reject"
        ? { type: "commerce.trade.reject" as const, ...base, rejectingActorUuid: this.actorUuid }
        : { type: "commerce.trade.cancel" as const, ...base };
    const result = await api().commands.execute(command);
    if (!result.ok) ui.notifications.error(result.error ?? `Trade ${action} failed.`);
    else ui.notifications.info(`Trade ${action} recorded.`);
    await this.render(true);
  }
}

export function openTrappingsShop(actorUuid: string): void {
  shop?.close();
  shop = new TrappingsShopApp({ actorUuid });
  void shop.render(true);
}

async function chooseCommerceActor(): Promise<FoundryActorDocument | undefined> {
  const actorsByUuid = new Map<string, FoundryActorDocument>();
  for (const actor of [...(game.actors ?? []), ...(canvas?.tokens?.placeables ?? []).map((token) => token.actor).filter(Boolean)]) {
    if (actor && actor.type !== "line") actorsByUuid.set(actor.uuid, actor);
  }
  const actors = [...actorsByUuid.values()].sort((left, right) => left.name.localeCompare(right.name));
  if (!actors.length) return undefined;
  const options = actors.map((actor) => `<option value="${escape(actor.uuid)}">${escape(actor.name)}${actor.uuid.startsWith("Scene.") ? " · Token" : ""}</option>`).join("");
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const result = await DialogV2.wait({
    window: { title: "Open Trappings Shop" },
    content: `<form><label>Actor <select name="actorUuid">${options}</select></label></form>`,
    buttons: [
      { action: "cancel", label: "Cancel" },
      { action: "open", label: "Open Shop", default: true, callback: (_event: Event, button: any) => Object.fromEntries(new FormData(button.form).entries()) },
    ],
  }) as Record<string, FormDataEntryValue> | undefined;
  return result ? actorsByUuid.get(String(result.actorUuid ?? "")) : undefined;
}

export function registerCommerceUi(): void {
  Hooks.on("getSceneControlButtons", (controls: Record<string, any>) => {
    const tokenControls = controls.tokens ?? controls.token;
    if (tokenControls?.tools) tokenControls.tools.trappingsShop = {
      name: "trappingsShop",
      title: "Open Trappings Shop",
      icon: "fa-solid fa-scale-balanced",
      button: true,
      onChange: async () => {
        const controlled = canvas.tokens.controlled;
        if (controlled.length > 1) return ui.notifications.warn("Select only one Actor Token.");
        const controlledActor = controlled[0]?.actor;
        const controlledOwned = controlledActor
          && (game.user.isGM || controlledActor.testUserPermission?.(game.user, "OWNER") === true);
        const actor = controlledOwned ? controlledActor
          : game.user.isGM ? await chooseCommerceActor()
            : game.user.character;
        if (!actor) return ui.notifications.warn("Select an owned Actor Token or assign your character.");
        if (!game.user.isGM && actor.testUserPermission?.(game.user, "OWNER") !== true) {
          return ui.notifications.error("You do not own this Actor.");
        }
        openTrappingsShop(actor.uuid);
      },
    };
  });
}

function presentation(entry: Readonly<CatalogEntryV1>, buy: ShopBuySelection[], services: ShopServiceSelection[]) {
  return {
    ...entry,
    selected: entry.type === "service"
      ? (services[0]?.serviceCatalogId === entry.id ? 1 : 0)
      : buy.find((line) => line.catalogId === entry.id)?.quantity ?? 0,
    qualityLabel: entry.qualities.map((quality) => `${title(quality.id.replaceAll("-", " "))}${quality.rating ? ` ${quality.rating}` : quality.value ? ` (${quality.value})` : ""}`).join(", ") || "—",
    statLabel: entry.listedDamage ?? (entry.listedArmorValue === undefined ? "—" : `AV ${entry.listedArmorValue}`),
    availabilityLabel: entry.availability === "ordinary" || entry.type === "service" ? "" : entry.availabilityText ?? title(entry.availability),
    search: `${entry.name} ${entry.subgroup} ${entry.description} ${entry.qualities.map((quality) => quality.id).join(" ")}`.toLocaleLowerCase(),
  };
}

function title(value: string): string { return value.charAt(0).toUpperCase() + value.slice(1); }
function escape(value: string): string { return foundry.utils.escapeHTML(value); }
