import { ABILITY_IDS, HIT_LOCATIONS, type ArmorData, type HitLocation, type WeaponData } from "@witch-iron/contracts";
import { armorDurability, weaponDurability } from "@witch-iron/rules";

const ItemSheetBase = foundry.applications.api.HandlebarsApplicationMixin(
  foundry.applications.sheets.ItemSheetV2,
);

const LABELS: Record<string, string> = {
  leftArm: "Left Arm",
  rightArm: "Right Arm",
  leftLeg: "Left Leg",
  rightLeg: "Right Leg",
};

function label(id: string): string {
  return LABELS[id] ?? `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
}

abstract class WitchIronItemSheet extends ItemSheetBase {
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "item-sheet"],
    position: { width: 620, height: 680 },
    tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
  };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    return {
      ...context,
      item: this.item,
      system: this.item.system,
      editable: this.isEditable,
    };
  }

  _processFormData(event: unknown, form: unknown, formData: unknown): Record<string, any> {
    const data = super._processFormData(event, form, formData) as Record<string, any>;
    const text = data.system?.traitIdsText;
    if (data.system && text !== undefined) {
      data.system.traitIds = String(text)
        .split(/[\n,]/u)
        .map((value) => value.trim())
        .filter((value, index, values) => value.length > 0 && values.indexOf(value) === index);
      delete data.system.traitIdsText;
    }
    return data;
  }
}

export class WeaponSheet extends WitchIronItemSheet {
  static PARTS = { main: { template: "systems/witch-iron/templates/item/weapon.hbs" } };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const system = this.item.system as WeaponData;
    return {
      ...await super._prepareContext(options),
      durability: weaponDurability(system),
      traitIdsText: system.traitIds.join(", "),
      attackModes: ["melee", "ranged"].map((id) => ({ id, label: label(id), selected: (system.attackMode ?? "melee") === id })),
      checkStats: [...ABILITY_IDS, "score"].map((id) => ({ id, label: label(id), selected: (system.checkStatId ?? "muscle") === id })),
      damageBonusStats: ["muscle", "quickness", "none"].map((id) => ({ id, label: id === "none" ? "None (fixed)" : label(id), selected: (system.damageBonusStatId ?? "muscle") === id })),
      configurationStatuses: [
        { id: "needsConfiguration", label: "Needs Configuration" },
        { id: "configured", label: "Configured" },
      ].map((entry) => ({ ...entry, selected: system.configurationStatus === entry.id })),
    };
  }

  override _processFormData(event: unknown, form: unknown, formData: unknown): Record<string, any> {
    const data = super._processFormData(event, form, formData);
    if (data.system?.configurationStatus === "configured") data.system.mechanicsSource = "explicit";
    else if (data.system) data.system.mechanicsSource = "provisional";
    return data;
  }
}

export class ArmorSheet extends WitchIronItemSheet {
  static PARTS = { main: { template: "systems/witch-iron/templates/item/armor.hbs" } };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const system = this.item.system as ArmorData;
    const durability = armorDurability(system);
    return {
      ...await super._prepareContext(options),
      durability,
      traitIdsText: system.traitIds.join(", "),
      locations: HIT_LOCATIONS.map((id) => ({
        id,
        label: label(id),
        covered: system.coveredLocations.includes(id),
        wear: durability.wearByLocation[id],
        maximumWear: durability.wearStateByLocation[id].maximum,
        effectiveArmor: durability.effectiveArmorByLocation[id],
        destroyed: durability.destroyedLocations.includes(id),
      })),
    };
  }

  override _processFormData(event: unknown, form: unknown, formData: unknown): Record<string, any> {
    const data = super._processFormData(event, form, formData);
    if (data.system) data.system.wearByLocation ??= {};
    if (data.system?.coveredLocations !== undefined) {
      const raw = data.system.coveredLocations;
      const locations = (Array.isArray(raw) ? raw : [raw])
        .filter((value): value is HitLocation => (HIT_LOCATIONS as readonly unknown[]).includes(value));
      data.system.coveredLocations = [...new Set(locations)];
      for (const location of HIT_LOCATIONS) {
        if (!locations.includes(location)) data.system.wearByLocation[location] = 0;
      }
    } else if (data.system) {
      data.system.coveredLocations = [];
      for (const location of HIT_LOCATIONS) data.system.wearByLocation[location] = 0;
    }
    return data;
  }
}

export class InjurySheet extends WitchIronItemSheet {
  static PARTS = { main: { template: "systems/witch-iron/templates/item/injury.hbs" } };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    return {
      ...await super._prepareContext(options),
      locations: HIT_LOCATIONS.map((id) => ({ id, label: label(id) })),
      severities: ["deflected", "minor", "major", "severe"].map((id) => ({ id, label: label(id) })),
      treatments: [
        { id: "none", label: "None" },
        { id: "medical-aid", label: "Medical Aid" },
        { id: "surgery", label: "Surgery" },
        { id: "chirurgy", label: "Surgery (Legacy)" },
      ],
    };
  }
}

export class TrappingSheet extends WitchIronItemSheet {
  static PARTS = { main: { template: "systems/witch-iron/templates/item/trapping.hbs" } };
}

export function registerItemSheets(): void {
  foundry.documents.collections.Items.registerSheet("witch-iron", WeaponSheet, {
    types: ["weapon"],
    makeDefault: true,
    label: "Witch Iron Weapon",
  });
  foundry.documents.collections.Items.registerSheet("witch-iron", ArmorSheet, {
    types: ["armor"],
    makeDefault: true,
    label: "Witch Iron Armor",
  });
  foundry.documents.collections.Items.registerSheet("witch-iron", InjurySheet, {
    types: ["injury"],
    makeDefault: true,
    label: "Witch Iron Injury",
  });
  foundry.documents.collections.Items.registerSheet("witch-iron", TrappingSheet, {
    types: ["ammunition", "concoction", "trapping", "service"],
    makeDefault: true,
    label: "Witch Iron Trapping",
  });
}
