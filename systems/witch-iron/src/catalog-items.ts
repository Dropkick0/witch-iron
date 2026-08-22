import { EQUIPMENT_SCHEMA_VERSION, type CatalogEntryV1 } from "@witch-iron/contracts";
import { defaultWeaponUseState } from "@witch-iron/rules";
import { ARMOR_QUALITY_DEFINITIONS, CANONICAL_TRAPPINGS_CATALOG, POWER_CONTENT_REGISTRY, WEAPON_QUALITY_DEFINITIONS, alchemyCommonConcoction } from "@witch-iron/rules";

const AREA_SELF_CATALOG_IDS = new Set(["weapon.bomb", "weapon.fire-flask"]);

export function catalogItemSource(entry: CatalogEntryV1, quantity = entry.purchaseQuantity): Record<string, unknown> {
  if (entry.type === "service") throw new Error("Services are inspect-only until the 1.3.0 commerce boundary.");
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Quantity must be a positive safe integer.");
  const common = {
    schemaVersion: EQUIPMENT_SCHEMA_VERSION,
    catalogId: entry.id, catalogVersion: entry.catalogVersion,
    configurationStatus: entry.qualities.some((quality) => quality.id === "beastskin") ? "needsConfiguration" : "configured",
    mechanicalValueMode: "canonicalListed",
    quantity, purchaseUnit: entry.purchaseUnit, purchaseQuantity: entry.purchaseQuantity,
    listedCostSilver: entry.priceSilver, encumbrancePerPurchaseUnit: entry.encumbrance,
    inventoryLocation: "carried", equipped: false, instantAccess: false,
    provenance: "canonical", revision: 0, commandReceipts: [],
  };
  const traitIds = entry.qualities.map((quality) => quality.rating !== undefined ? `${quality.id}:${quality.rating}`
    : quality.value !== undefined ? `${quality.id}:${quality.value.toLowerCase().replaceAll(" ", "-")}` : quality.id);
  if (entry.type === "weapon") {
    const damage = parseListedValue(entry.listedDamage);
    const ammoCatalogId = ammunitionCatalogId(entry.ammunitionType);
    return {
      name: entry.name, type: "weapon", system: {
        ...common, baseDamage: damage.value, wear: 0,
        range: rangeFeet(entry.range), attackMode: entry.range === "none" ? "melee" : "ranged",
        checkStatId: entry.range === "none" ? "muscle" : "quickness",
        damageBonusStatId: damage.bonus === "QB" ? "quickness" : damage.bonus === "MB" ? "muscle" : "none",
        areaIncludesSelf: AREA_SELF_CATALOG_IDS.has(entry.id),
        mechanicsSource: "catalog", traitIds, encumbrance: entry.encumbrance,
        description: entry.description, weaponUse: defaultWeaponUseState(entry.qualities, ammoCatalogId),
      },
    };
  }
  if (entry.type === "armor") {
    return {
      name: entry.name, type: "armor", system: {
        ...common, armorValue: entry.listedArmorValue ?? 0,
        coveredLocations: expandLocations(entry.coveredLocations ?? []),
        wearByLocation: { head: 0, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 },
        traitIds, encumbrance: entry.encumbrance, description: entry.description,
      },
    };
  }
  if (entry.type === "ammunition") return { name: entry.name, type: "ammunition", system: { ...common, ammunitionType: entry.ammunitionType ?? "", description: entry.description } };
  if (entry.type === "concoction") {
    const alchemy = alchemyCommonConcoction(entry.id);
    return { name: entry.name, type: "concoction", system: { ...common, toxicity: entry.toxicity ?? 0, description: entry.description,
      alchemy: alchemy ? { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId: alchemy.id, recipeRevision: 0,
        batch: { batchId: `catalog:${alchemy.id}`, recipeId: alchemy.id, recipeRevision: 0, workflowId: "catalog:common-concoction", craftingReceiptId: `catalog:${alchemy.id}`, crafterActorUuid: "catalog", createdAt: 0, finalToxicity: alchemy.toxicity, doseCount: quantity },
        deliveryIds: [...alchemy.deliveryIds], defaultDeliveryId: alchemy.deliveryIds[0], automation: alchemy.automation, effects: structuredClone(alchemy.effects), useNotes: [alchemy.description] }
        : { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "needsConfiguration", deliveryIds: [], automation: "needsGmRuling", effects: [], useNotes: [] } } };
  }
  return { name: entry.name, type: "trapping", system: { ...common, description: entry.description } };
}

export function catalogPackSources(): Readonly<{ trappings: readonly Record<string, unknown>[]; services: readonly Record<string, unknown>[]; qualities: readonly Record<string, unknown>[]; spells: readonly Record<string, unknown>[]; miracles: readonly Record<string, unknown>[] }> {
  const trappings = CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.type !== "service").map((entry) => catalogItemSource(entry));
  const services = CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.type === "service").map((entry) => ({
    name: entry.name, type: "service", system: {
      schemaVersion: EQUIPMENT_SCHEMA_VERSION, catalogId: entry.id, catalogVersion: entry.catalogVersion,
      configurationStatus: "configured", mechanicalValueMode: "canonicalListed", quantity: 1,
      purchaseUnit: "service", purchaseQuantity: 1, listedCostSilver: entry.priceSilver,
      encumbrancePerPurchaseUnit: 0, inventoryLocation: "stored", equipped: false, instantAccess: false,
      provenance: "canonical", revision: 0, commandReceipts: [], description: entry.description,
      ...entry.service,
    },
  }));
  const qualityEntries = [...Object.entries(WEAPON_QUALITY_DEFINITIONS).map(([id, description]) => ({ name: title(id), type: "quality", system: { qualityType: "weapon", stableId: id, description } })),
    ...Object.entries(ARMOR_QUALITY_DEFINITIONS).map(([id, description]) => ({ name: title(id), type: "quality", system: { qualityType: "armor", stableId: id, description } }))];
  const powers = POWER_CONTENT_REGISTRY.map((power) => ({ name: power.name, type: power.kind, system: structuredClone(power) }));
  return Object.freeze({ trappings: Object.freeze(trappings), services: Object.freeze(services), qualities: Object.freeze(qualityEntries), spells: Object.freeze(powers.filter((entry) => entry.type === "spell")), miracles: Object.freeze(powers.filter((entry) => entry.type === "miracle")) });
}

export function parseListedValue(value?: string): { bonus: "MB" | "QB" | "fixed"; value: number } {
  const match = /^(MB|QB)\+(\d+)$/.exec(value ?? "");
  if (match) return { bonus: match[1] as "MB" | "QB", value: Number(match[2]) };
  const fixed = /^\+?(\d+)$/.exec(value ?? "");
  return { bonus: "fixed", value: fixed ? Number(fixed[1]) : 0 };
}

function ammunitionCatalogId(value?: string): string | undefined {
  return value ? ({ arrow: "ammunition.arrows-20", bolt: "ammunition.bolts-20", shot: "ammunition.shot-powder-20", bullet: "ammunition.sling-bullets-20" } as Record<string, string>)[value.toLowerCase()] : undefined;
}
function rangeFeet(value?: string): number { return ({ none: 0, short: 30, medium: 60, long: 90, extreme: 120 } as Record<string, number>)[value ?? "none"] ?? 0; }
function expandLocations(values: readonly string[]): string[] {
  return [...new Set(values.flatMap((value) => ({ Head: ["head"], Torso: ["torso"], Arms: ["leftArm", "rightArm"], Legs: ["leftLeg", "rightLeg"] } as Record<string, string[]>)[value] ?? []))];
}
function title(value: string): string { return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
