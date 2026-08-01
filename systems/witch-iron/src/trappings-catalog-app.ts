import type { CatalogEntryV1, WitchIronSystemApi } from "@witch-iron/contracts";
import { createCommandId } from "./ids.ts";

const Base = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
let catalogApp: TrappingsCatalogApp | undefined;
function api(): WitchIronSystemApi { if (!game.witchIron?.api) throw new Error("Witch Iron API is not ready."); return game.witchIron.api; }

export class TrappingsCatalogApp extends Base {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-trappings-catalog", classes: ["witch-iron", "wi-trappings-catalog"],
    position: { width: 880, height: 720, top: 70, left: 120 },
    window: { title: "Witch Iron Trappings Catalog", minimizable: true, resizable: true },
    actions: {
      selectTab(this: TrappingsCatalogApp, _event: PointerEvent, target: HTMLElement) { this.activeType = target.dataset.type ?? "weapon"; void this.render(true); },
      async inspect(this: TrappingsCatalogApp, _event: PointerEvent, target: HTMLElement) { await this.inspect(target.dataset.catalogId ?? ""); },
      async add(this: TrappingsCatalogApp, _event: PointerEvent, target: HTMLElement) { await this.add(target.dataset.catalogId ?? ""); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/catalog/browser.hbs", scrollable: [".wi-catalog-table"] } };
  actorUuid = "";
  activeType = "weapon";
  query = "";

  constructor(options: Record<string, unknown> = {}) {
    super(options);
    if (typeof options.actorUuid === "string") this.actorUuid = options.actorUuid;
  }
  async _prepareContext(): Promise<Record<string, unknown>> {
    const entries = api().inventory.catalog.list().filter((entry) => entry.type === this.activeType);
    const grouped = [...new Set(entries.map((entry) => entry.subgroup))].map((subgroup) => ({ subgroup, entries: entries.filter((entry) => entry.subgroup === subgroup).map(presentation) }));
    return {
      activeType: this.activeType, query: this.query, actorUuid: this.actorUuid, grouped,
      tabs: ["weapon", "ammunition", "armor", "concoction", "trapping", "service"].map((type) => ({ type, label: type === "service" ? "Followers" : title(type), active: type === this.activeType })),
    };
  }
  _onRender(context: unknown, options: unknown): void {
    super._onRender(context, options);
    const root = this.element;
    const input = root.querySelector<HTMLInputElement>("[data-catalog-search]");
    input?.addEventListener("input", () => {
      this.query = input.value;
      const query = input.value.trim().toLocaleLowerCase();
      root.querySelectorAll<HTMLElement>("[data-catalog-row]").forEach((row) => {
        row.hidden = query.length > 0 && !(row.dataset.search ?? "").includes(query);
      });
      root.querySelectorAll<HTMLElement>("[data-catalog-group]").forEach((group) => { group.hidden = !group.querySelector("[data-catalog-row]:not([hidden])"); });
    });
  }
  private async inspect(catalogId: string): Promise<void> {
    const entry = api().inventory.catalog.get(catalogId);
    if (!entry) return ui.notifications.error("Catalog entry not found.");
    const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
    await DialogV2.wait({ classes: ["witch-iron", "wi-dialog"], position: { width: 560, height: "auto" }, window: { title: entry.name, resizable: true }, content: inspectHtml(entry), buttons: [{ action: "close", label: "Close", default: true }] });
  }
  private async add(catalogId: string): Promise<void> {
    if (!this.actorUuid) return ui.notifications.error("Open the Catalog from an Actor sheet to add an Item.");
    try {
      const projection = await api().inventory.get(this.actorUuid);
      const result = await api().commands.execute({ type: "inventory.addCanonical", commandId: createCommandId(), actorUuid: this.actorUuid, expectedRevision: projection.revision, catalogId });
      if (!result.ok) return ui.notifications.warn(result.error ?? "Item could not be added.");
    } catch (error) {
      return ui.notifications.warn(error instanceof Error ? error.message : String(error));
    }
    ui.notifications.info("Canonical Item added.");
    await this.render(true);
  }
}

export function openTrappingsCatalog(actorUuid: string): void {
  catalogApp?.close();
  catalogApp = new TrappingsCatalogApp({ actorUuid });
  void catalogApp.render(true);
}
function title(value: string): string { return value.charAt(0).toUpperCase() + value.slice(1); }
function presentation(entry: Readonly<CatalogEntryV1>) {
  return { ...entry, qualityLabel: entry.qualities.map((quality) => `${title(quality.id.replaceAll("-", " "))}${quality.rating ? ` ${quality.rating}` : quality.value ? ` (${quality.value})` : ""}`).join(", ") || "—",
    statLabel: entry.listedDamage ?? (entry.listedArmorValue === undefined ? "—" : `AV ${entry.listedArmorValue}`),
    availabilityLabel: entry.availability === "ordinary" ? "" : entry.availabilityText ?? title(entry.availability),
    search: `${entry.name} ${entry.subgroup} ${entry.description} ${entry.qualities.map((quality) => quality.id).join(" ")}`.toLocaleLowerCase(),
    canAdd: entry.type !== "service" };
}
function inspectHtml(entry: Readonly<CatalogEntryV1>): string {
  return `<article class="wi-catalog-inspect"><h2>${escape(entry.name)}</h2><p><strong>${escape(entry.subgroup)}</strong> · ${entry.encumbrance} Enc · ${entry.priceSilver}s</p><p>${escape(entry.description || "No additional use text.")}</p><p><strong>Qualities:</strong> ${escape(entry.qualities.map((quality) => `${quality.id}${quality.rating ? ` ${quality.rating}` : quality.value ? ` (${quality.value})` : ""}`).join(", ") || "None")}</p>${entry.availabilityText ? `<p class="wi-warning">${escape(entry.availabilityText)}</p>` : ""}</article>`;
}
function escape(value: string): string { return foundry.utils.escapeHTML(value); }
