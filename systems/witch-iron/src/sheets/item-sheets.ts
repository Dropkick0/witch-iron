import { ABILITY_IDS, HIT_LOCATIONS, type AlchemyConcoctionItemDataV1, type ArmorData, type HitLocation, type PowerDurationV1, type PowerItemDataV1, type PowerRangeV1, type PowerTargetPolicyV1, type WeaponData } from "@witch-iron/contracts";
import { armorDurability, procedureForInjuryId, resolveWeaponQualities, weaponDurability } from "@witch-iron/rules";
import { DISEASES } from "@witch-iron/rules";
import { createCommandId } from "../ids.ts";
import { startAttackWithWeapon } from "../weapon-use.ts";
import { openCastingDialog } from "../casting-dialog.ts";
import { castingAffiliationLabel, castingDisplayLabel, castingSourceLabel } from "../casting-display.ts";
import { openAlchemyUseDialog, openAlchemyWorkspace } from "../alchemy-app.ts";
import { alchemyAutomationLabel, alchemyDeliveryLabel, alchemyDurationLabel, alchemyEffectKindLabel, humanize } from "../alchemy-display.ts";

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
    position: { width: 700, height: 720 as number | "auto" },
    window: { resizable: true },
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
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "item-sheet", "wi-weapon-sheet"],
    position: { width: 760, height: 620 },
    window: { resizable: true },
    tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
    actions: {
      setWeaponMode(this: WeaponSheet, _event: PointerEvent, target: HTMLElement) {
        const mode = target.dataset.mode;
        this.presentationMode = mode === "advanced" || mode === "debug" ? mode : "normal";
        void (this as unknown as { render(options?: boolean): Promise<unknown> }).render(true);
      },
      async useWeapon(this: WeaponSheet) {
        const actor = this.item.parent;
        if (actor?.documentName !== "Actor") return ui.notifications.warn("Place this Weapon on an Actor before using it.");
        await startAttackWithWeapon(actor, this.item.id);
      },
      async toggleWeaponEquipped(this: WeaponSheet) {
        const actor = this.item.parent;
        if (actor?.documentName !== "Actor") return ui.notifications.warn("Place this Weapon on an Actor before equipping it.");
        const result = await game.witchIron!.api.commands.execute({
          type: "inventory.equip",
          commandId: createCommandId(),
          actorUuid: actor.uuid,
          expectedRevision: Number(actor.system.inventory?.revision ?? 0),
          itemId: this.item.id,
          equipped: this.item.system.equipped !== true,
        });
        if (!result.ok) ui.notifications.error(result.error ?? "The Weapon state could not be changed.");
      },
      async progressWeapon(this: WeaponSheet, _event: PointerEvent, target: HTMLElement) {
        const actor = this.item.parent;
        if (actor?.documentName !== "Actor") return ui.notifications.warn("Place this Weapon on an Actor before changing readiness.");
        const kind = target.dataset.kind === "ready" ? "ready" : "reload";
        const result = await game.witchIron!.api.commands.execute({
          type: `inventory.${kind}.advance`,
          commandId: createCommandId(),
          actorUuid: actor.uuid,
          expectedRevision: Number(actor.system.inventory?.revision ?? 0),
          itemId: this.item.id,
          attacks: 1,
        } as any);
        if (!result.ok) ui.notifications.error(result.error ?? `The Weapon could not ${kind}.`);
      },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/item/weapon.hbs" } };
  presentationMode: "normal" | "advanced" | "debug" = "normal";

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const system = this.item.system as WeaponData;
    const parent = this.item.parent?.documentName === "Actor" ? this.item.parent : undefined;
    const use = system.weaponUse ?? {
      loadedShots: 0,
      shotCapacity: 0,
      reloadAttacksRequired: 0,
      reloadAttacksSpent: 0,
      readyAttacksRequired: 0,
      readyAttacksSpent: 0,
    };
    const requiresReload = use.shotCapacity > 0 && use.loadedShots === 0;
    const requiresReady = use.readyAttacksSpent < use.readyAttacksRequired;
    const primaryAction = requiresReload
      ? { label: `Reload ${use.reloadAttacksSpent}/${use.reloadAttacksRequired}`, action: "progressWeapon", kind: "reload", icon: "fa-arrows-rotate" }
      : requiresReady
        ? { label: `Ready ${use.readyAttacksSpent}/${use.readyAttacksRequired}`, action: "progressWeapon", kind: "ready", icon: "fa-hand" }
        : { label: "Attack", action: "useWeapon", icon: "fa-crosshairs" };
    return {
      ...await super._prepareContext(options),
      durability: weaponDurability(system),
      presentationMode: this.presentationMode,
      normalMode: this.presentationMode === "normal",
      advancedMode: this.presentationMode === "advanced",
      debugMode: this.presentationMode === "debug",
      owner: Boolean(parent && (game.user.isGM || parent.testUserPermission?.(game.user, "OWNER") === true)),
      actorName: parent?.name,
      primaryAction,
      readinessLabel: system.equipped
        ? requiresReload ? "Unloaded" : requiresReady ? "Needs Ready Action" : "Ready"
        : "Carried",
      ammunitionLabel: use.shotCapacity > 0 ? `${use.loadedShots}/${use.shotCapacity} loaded` : "No ammunition",
      qualityChips: (system.traitIds ?? []).map((id) => ({ id, label: id.replace(/[-:]/gu, " ").replace(/\b\w/gu, (letter) => letter.toUpperCase()) })),
      areaWeapon: resolveWeaponQualities(system.traitIds ?? []).area > 0,
      traitIdsText: (system.traitIds ?? []).join(", "),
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
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "item-sheet"],
    position: { width: 700, height: 720 },
    window: { resizable: true },
    tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
    actions: {
      openParentMedicine(this: InjurySheet) {
        const parent = this.item.parent;
        if (parent?.documentName === "Actor") parent.sheet?.render(true);
      },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/item/injury.hbs" } };

  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const parent = this.item.parent;
    const cases = parent?.documentName === "Actor"
      ? await game.witchIron!.api.medical.listCases(parent.uuid)
      : [];
    const procedure = procedureForInjuryId(String(this.item.system.canonicalEntryId ?? ""));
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
      procedure,
      treatmentCases: cases.filter((entry) => entry.injuryItemUuid === this.item.uuid),
      activeEffects: (this.item.system.resolvedEffects ?? []).filter((entry: any) => entry.lifecycle === "active"),
      permanentEffects: (this.item.system.resolvedEffects ?? []).filter((entry: any) => entry.lifecycle === "preservedPermanent"),
      resolvedEffectsJson: JSON.stringify(this.item.system.resolvedEffects ?? [], null, 2),
    };
  }
}

export class TrappingSheet extends WitchIronItemSheet {
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "item-sheet"],
    position: { width: 700, height: "auto" as const },
    tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
    window: { resizable: true },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/item/trapping.hbs" } };
}

export class ConcoctionSheet extends WitchIronItemSheet {
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "item-sheet", "wi-concoction-sheet"], position: { width: 700, height: "auto" as const },
    tag: "form", form: { closeOnSubmit: false, submitOnChange: true }, window: { resizable: true },
    actions: {
      async useConcoction(this: ConcoctionSheet, _event: PointerEvent, target: HTMLElement) { const actor = this.item.parent; if (actor?.documentName !== "Actor") return ui.notifications.warn("Place this Concoction on an Actor before using it."); await openAlchemyUseDialog(actor, this.item.id, target); },
      async openSourceRecipe(this: ConcoctionSheet) { const actor = this.item.parent; const recipeId = (this.item.system.alchemy as AlchemyConcoctionItemDataV1 | undefined)?.recipeId; if (actor?.documentName !== "Actor" || !recipeId) return; await openAlchemyWorkspace(actor, { recipeId }); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/item/concoction.hbs", scrollable: [".wi-concoction-sheet__body"] } };
  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const alchemy = this.item.system.alchemy as AlchemyConcoctionItemDataV1 | undefined; const actor = this.item.parent?.documentName === "Actor" ? this.item.parent : undefined; const defaultDeliveryId = alchemy?.defaultDeliveryId;
    return { ...await super._prepareContext(options), alchemy, configured: alchemy?.configurationStatus === "configured", canUse: Boolean(actor && (game.user.isGM || actor.isOwner) && alchemy?.configurationStatus === "configured" && Number(this.item.system.quantity ?? 0) > 0), canOpenRecipe: Boolean(actor && alchemy?.recipeId), automationLabel: alchemy ? alchemyAutomationLabel(alchemy.automation) : "Needs configuration", deliveries: (alchemy?.deliveryIds ?? []).map((id) => ({ id, label: alchemyDeliveryLabel(id), default: id === defaultDeliveryId })), effects: (alchemy?.effects ?? []).map((entry) => ({ ...entry, kindLabel: alchemyEffectKindLabel(entry.kind), durationLabel: alchemyDurationLabel(entry.duration) })), rangeFeet: alchemy?.rangeFeet, areaRadiusFeet: alchemy?.areaRadiusFeet, includesSourceToken: alchemy?.includesSourceToken === true, batch: alchemy?.batch, advancedJson: JSON.stringify(alchemy ?? {}, null, 2) };
  }
}

export class DiseaseSheet extends WitchIronItemSheet {
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "item-sheet"],
    position: { width: 700, height: "auto" as const },
    tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
    window: { resizable: true },
    actions: {
      openParentMedicine(this: DiseaseSheet) {
        const parent = this.item.parent;
        if (parent?.documentName !== "Actor") return;
        parent.sheet?.render(true);
      },
      async resolveDeprivationDay(this: DiseaseSheet, _event: Event, target: HTMLElement) {
        const parent = this.item.parent;
        if (parent?.documentName !== "Actor" || !game.user.isGM) return;
        const effectId = target.dataset.effectId;
        if (!effectId) return;
        const profile = await game.witchIron!.api.medical.getActorProfile(parent.uuid);
        await game.witchIron!.api.commands.execute({
          type: "medical.deprivation.resolveDay",
          commandId: createCommandId(),
          expectedMedicalRevision: profile.medicalRevision,
          expectedActorRevisions: [{
            actorUuid: parent.uuid,
            effectRevision: profile.effectRevision,
            inventoryRevision: profile.inventoryRevision,
          }],
          expectedItemRevisions: [{
            itemUuid: this.item.uuid,
            revision: Number(this.item.system.revision ?? 0),
          }],
          actorUuid: parent.uuid,
          diseaseItemUuid: this.item.uuid,
          effectId,
          reason: "GM confirmed one day elapsed.",
        });
        (this as any).render();
      },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/item/disease.hbs" } };
  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const definition = DISEASES.find((entry) => entry.id === this.item.system.diseaseId);
    const parent = this.item.parent;
    const owner = parent?.documentName === "Actor"
      && (game.user.isGM || parent.testUserPermission?.(game.user, "OWNER") === true);
    return {
      ...await super._prepareContext(options),
      definition,
      owner,
      gm: game.user.isGM,
      sourceJson: JSON.stringify(this.item.system.source ?? {}, null, 2),
      sourceLinksJson: JSON.stringify(this.item.system.sourceLinks ?? [], null, 2),
      treatmentJson: JSON.stringify(this.item.system.treatment ?? {}, null, 2),
    };
  }
}

export class PowerSheet extends WitchIronItemSheet {
  static DEFAULT_OPTIONS = {
    classes: ["witch-iron", "item-sheet", "wi-power-sheet"],
    position: { width: 760, height: 680 }, window: { resizable: true }, tag: "form",
    form: { closeOnSubmit: false, submitOnChange: true },
    actions: {
      async castPower(this: PowerSheet, _event: PointerEvent, target: HTMLElement) {
        const parent = this.item.parent;
        if (parent?.documentName !== "Actor") return ui.notifications.warn("Place this Power on an Actor before casting it.");
        await openCastingDialog(parent, this.item.id, target);
      },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/item/power.hbs" } };
  async _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>> {
    const power = this.item.system as PowerItemDataV1;
    const parent = this.item.parent?.documentName === "Actor" ? this.item.parent : undefined;
    const canCast = Boolean(parent && (game.user.isGM || parent.testUserPermission?.(game.user, "OWNER") === true) && power.configurationStatus === "configured");
    return {
      ...await super._prepareContext(options), power, canCast,
      channelLabel: power.kind === "spell" ? "Magick" : "Faith",
      affiliationLabel: castingAffiliationLabel(power.windId ?? power.faceId),
      sourceCitationLabel: castingSourceLabel(power.sourceCitation),
      targetLabel: describePowerTarget(power.target), rangeLabel: describePowerRange(power.range), durationLabel: describePowerDuration(power.duration),
      effects: power.effects.map((entry) => ({ ...entry, label: castingDisplayLabel(entry.kind), automationLabel: castingDisplayLabel(entry.automation) })),
      costs: power.costs.map((entry) => ({ ...entry, label: castingDisplayLabel(entry.kind), timingLabel: castingDisplayLabel(entry.timing) })),
      legacyJson: JSON.stringify(power.legacy ?? {}, null, 2),
    };
  }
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
    types: ["ammunition", "trapping", "service"],
    makeDefault: true,
    label: "Witch Iron Trapping",
  });
  foundry.documents.collections.Items.registerSheet("witch-iron", ConcoctionSheet, {
    types: ["concoction"], makeDefault: true, label: "Witch Iron Concoction",
  });
  foundry.documents.collections.Items.registerSheet("witch-iron", DiseaseSheet, {
    types: ["disease"], makeDefault: true, label: "Witch Iron Disease",
  });
  foundry.documents.collections.Items.registerSheet("witch-iron", PowerSheet, {
    types: ["spell", "miracle"], makeDefault: true, label: "Witch Iron Power",
  });
}

function describePowerTarget(value: PowerTargetPolicyV1): string {
  if (value.kind === "self") return "Self";
  if (value.kind === "singleToken") return "One Token";
  if (value.kind === "multipleTokens") return `Up to ${value.maximum} Tokens`;
  if (value.kind === "fixedTokenCount") return `${value.count} Tokens`;
  if (value.kind === "formulaTokenCount") return "Variable Tokens";
  if (value.kind === "area") return `${value.radiusFeet} ft radius${value.includesCasterToken ? " · includes caster" : ""}`;
  return ({ mob: "One Mob", object: "One object", carriedItem: "One carried Item", location: "One location", corpse: "One corpse", gmChoice: "GM choice", narrative: "Narrative target" } as const)[value.kind];
}

function describePowerRange(value: PowerRangeV1): string {
  if (value.kind === "feet") return `${value.feet} ft`;
  if (value.kind === "miles") return `${value.miles} mile${value.miles === 1 ? "" : "s"}`;
  return ({ self: "Self", touch: "Touch", knownLocation: "Known location", narrative: "Narrative range" } as const)[value.kind];
}

function describePowerDuration(value: PowerDurationV1): string {
  if (value.kind === "fixedRounds") return `${value.rounds} round${value.rounds === 1 ? "" : "s"}`;
  if (value.kind === "fixed") return `${value.amount} ${value.unit}`;
  if (value.kind === "dice") return `${value.count}d${value.faces}${value.multiplier === 1 ? "" : ` × ${value.multiplier}`} ${value.unit}`;
  return ({ instant: "Instant", permanent: "Permanent", concentration: "Concentration", untilUsed: "Until used", untilCondition: "Until its condition ends", narrative: "Narrative duration" } as const)[value.kind];
}
