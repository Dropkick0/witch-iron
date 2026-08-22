import {
  ACTOR_EFFECT_SCHEMA_VERSION,
  EQUIPMENT_SCHEMA_VERSION,
  INJURY_SCHEMA_VERSION,
  WORLD_SCHEMA_VERSION,
  type ActorEffectState,
  type InjuryData,
  type ResolvedInjuryEffect,
  type MobStateV1,
} from "@witch-iron/contracts";
import { ALCHEMY_COMMON_CONCOCTIONS, CANONICAL_INJURY_REGISTRY, CANONICAL_TRAPPINGS_CATALOG, HUMANOID_ANATOMY_PROFILE, POWER_CONTENT_REGISTRY, alchemyCommonConcoction, defaultWeaponUseState, getPowerContent, injurySeverity, resolveAnatomySelector } from "@witch-iron/rules";
import { deterministicActiveGm } from "./socket.ts";
import { emptyActorEffectState, hasCompleteAnatomyProjection, manualConditionContribution, persistReconciledEffectState, reconcileActorEffectState } from "./effect-state.ts";
import { catalogWeaponMechanics } from "./weapon-catalog.ts";
import { defaultCombatInstinctProfile, normalizeCombatInstinctProfile } from "./combat-instincts.ts";
import { defaultMobState, normalizeMobState } from "./mob-state.ts";
import { CAMPAIGN_SETTING, emptyCampaignState, migrateCampaignStateV1, normalizeCampaignState } from "./campaign-state.ts";
import { ensureGmHubStore, foundryGmHubStoreEnvironment } from "./gm-hub-store.ts";
import { defaultInventoryState, normalizeInventoryState } from "./inventory-state.ts";
import { COMMERCE_SETTING, defaultCommerceState, normalizeCommerceState } from "./commerce-state.ts";
import { MEDICAL_SETTING, defaultDiseaseData, defaultMedicalState, normalizeDiseaseData, normalizeMedicalState } from "./medical-state.ts";
import { emptySituationalGrantLedger, normalizeSituationalGrantLedger, SITUATIONAL_GRANT_SETTING } from "./rules-state.ts";
import { emptyResolutionIndex, normalizeResolutionIndex, RESOLUTION_INDEX_SETTING } from "./resolution-state.ts";
import { normalizeSurvivalState } from "./survival-state.ts";
import { CASTING_WORLD_SETTING, defaultActorCastingState, defaultCastingWorldState, defaultNpcCastingRatings, normalizeActorCastingState, normalizeCastingWorldState } from "./casting-state.ts";
import { CRAFTING_WORLD_SETTING, normalizeCraftingWorldState } from "./alchemy-state.ts";

const SETTING = "worldSchemaVersion";

export function registerMigrations(): void {
  game.settings.register("witch-iron", SETTING, { name: "Witch Iron data schema", scope: "world", config: false, type: Number, default: 0 });
  game.settings.register("witch-iron", "lineMigrationReview", { name: "Line migration review", scope: "world", config: false, type: Object, default: { itemUuids: [] } });
  game.settings.register("witch-iron", CASTING_WORLD_SETTING, { name: "Witch Iron Casting state", scope: "world", config: false, type: Object, default: defaultCastingWorldState() });
  Hooks.once("ready", () => void runWorldMigrations());
}

export async function runWorldMigrations(): Promise<void> {
  if (!game.user.isGM || deterministicActiveGm()?.id !== game.user.id) return;
  if (Number(game.settings.get("witch-iron", SETTING) ?? 0) >= WORLD_SCHEMA_VERSION) {
    await migrateMedicalFoundation();
    await migrateRulesFoundation();
    await migrateCastingFoundation();
    await migrateAlchemyFoundation();
    return;
  }
  await migrateCampaignFoundation();
  for (const actor of collectMigratableActors(game.actors ?? [], game.scenes ?? [])) await migrateActorFrom060(actor);
  await migrateCommerceFoundation();
  await migrateMedicalFoundation();
  await migrateRulesFoundation();
  await migrateCastingFoundation();
  await migrateAlchemyFoundation();
  await ensureGmHubStore(foundryGmHubStoreEnvironment());
  await game.settings.set("witch-iron", SETTING, WORLD_SCHEMA_VERSION);
  Hooks.callAll("witchIron.migrated", { worldSchemaVersion: WORLD_SCHEMA_VERSION });
}

export async function migrateAlchemyFoundation(): Promise<void> {
  const rawWorld = game.settings.get("witch-iron", CRAFTING_WORLD_SETTING); const world = normalizeCraftingWorldState(rawWorld);
  if (!world.migrationReceipts.some((entry) => entry.commandId === "migration:alchemy:2.0.0")) {
    world.revision += 1; world.migrationReceipts = [...world.migrationReceipts, {
      receiptId: "migration:alchemy:2.0.0", commandId: "migration:alchemy:2.0.0", commandType: "alchemy.gm.correct",
      payloadHash: "crafting-world-schema-1-registry-2.0.0", previousRevision: world.revision - 1, resultingRevision: world.revision,
      status: "completed", createdAt: Date.now(), completedAt: Date.now(), eventIds: [], result: { worldSchemaVersion: WORLD_SCHEMA_VERSION, registryVersion: "2.0.0", initializedEmptyLedger: true },
    }];
  }
  if (JSON.stringify(rawWorld ?? null) !== JSON.stringify(world)) await game.settings.set("witch-iron", CRAFTING_WORLD_SETTING, structuredClone(world));
  for (const item of game.items ?? []) await migrateConcoctionItem(item);
  for (const actor of collectMigratableActors(game.actors ?? [], game.scenes ?? [])) {
    const patch: Record<string, unknown> = {};
    if (!Array.isArray((actor.system as any).alchemyEffects)) patch["system.alchemyEffects"] = [];
    if (!(actor.system as any).alchemyEligibility || typeof (actor.system as any).alchemyEligibility !== "object") patch["system.alchemyEligibility"] = { eligible: false, sourceId: "", grantIds: [] };
    if (Object.keys(patch).length) await actor.update(patch);
    for (const item of actor.items) await migrateConcoctionItem(item);
  }
}

export async function migrateConcoctionItem(item: FoundryItemDocument): Promise<void> {
  if (item.type !== "concoction") return;
  const existing = item.system.alchemy as Record<string, unknown> | undefined;
  const catalogId = typeof item.system.catalogId === "string" ? item.system.catalogId : "";
  const common = alchemyCommonConcoction(catalogId);
  if (existing?.alchemySchemaVersion === 1 && existing.registryVersion === "2.0.0"
    && (existing.configurationStatus === "configured" || (!common && existing.configurationStatus === "needsConfiguration"))) return;
  const alchemy = common ? commonConcoctionAlchemy(common, item) : { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "needsConfiguration", deliveryIds: [], automation: "needsGmRuling", effects: [], useNotes: ["No exact canonical catalog ID was present. Configure this legacy Concoction before use."] };
  await item.update({ "system.alchemy": structuredClone(alchemy), "system.toxicity": common?.toxicity ?? Math.max(0, Number(item.system.toxicity ?? 0)), "system.configurationStatus": common ? "configured" : "needsConfiguration" });
  item.system.alchemy = structuredClone(alchemy);
}

function commonConcoctionAlchemy(common: (typeof ALCHEMY_COMMON_CONCOCTIONS)[number], item: FoundryItemDocument): Record<string, unknown> {
  const createdAt = Number((item as any)._source?._stats?.createdTime ?? 0);
  return { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId: common.id, recipeRevision: 0,
    batch: { batchId: `catalog:${item.uuid}`, recipeId: common.id, recipeRevision: 0, workflowId: "catalog:common-concoction", craftingReceiptId: `catalog:${common.id}`, crafterActorUuid: item.parent?.uuid ?? "world", createdAt, finalToxicity: common.toxicity, doseCount: Math.max(1, Number(item.system.quantity ?? 1)) },
    deliveryIds: structuredClone(common.deliveryIds), defaultDeliveryId: common.deliveryIds[0], automation: common.automation, effects: structuredClone(common.effects), useNotes: [common.description] };
}

export async function migrateCastingFoundation(): Promise<void> {
  const rawWorld = game.settings.get("witch-iron", CASTING_WORLD_SETTING);
  const world = normalizeCastingWorldState(rawWorld);
  if (!world.migrationReceipts.some((entry) => entry.commandId === "migration:casting:1.9.0")) {
    world.revision += 1;
    world.migrationReceipts = [...world.migrationReceipts, {
      receiptId: "migration:casting:1.9.0",
      commandId: "migration:casting:1.9.0",
      payloadHash: "casting-world-schema-1-registry-1.9.0",
      status: "completed",
      result: { worldSchemaVersion: WORLD_SCHEMA_VERSION, registryVersion: "1.9.0" },
    }];
  }
  if (JSON.stringify(rawWorld ?? null) !== JSON.stringify(world)) await game.settings.set("witch-iron", CASTING_WORLD_SETTING, structuredClone(world));
  for (const actor of collectMigratableActors(game.actors ?? [], game.scenes ?? [])) await migrateActorCasting(actor);
  for (const item of game.items ?? []) await migratePowerItem(item);
  for (const actor of collectMigratableActors(game.actors ?? [], game.scenes ?? [])) for (const item of actor.items) await migratePowerItem(item);
}

export async function migrateActorCasting(actor: FoundryActorDocument): Promise<void> {
  if (actor.type === "line") return;
  const casting = normalizeActorCastingState(actor.system.casting);
  const patch: Record<string, unknown> = {};
  if (JSON.stringify(actor.system.casting ?? null) !== JSON.stringify(casting)) patch["system.casting"] = structuredClone(casting);
  if (actor.type === "npc") {
    const current = actor.system.castingRatings;
    const ratings = current && typeof current === "object"
      ? { magick: nonNegativeInteger((current as Record<string, unknown>).magick, 0), faith: nonNegativeInteger((current as Record<string, unknown>).faith, 0) }
      : defaultNpcCastingRatings();
    if (JSON.stringify(current ?? null) !== JSON.stringify(ratings)) patch["system.castingRatings"] = ratings;
  }
  if (Object.keys(patch).length) {
    await actor.update(patch);
    for (const [key, value] of Object.entries(patch)) actor.system[key.replace(/^system\./, "")] = structuredClone(value);
  }
}

export async function migratePowerItem(item: FoundryItemDocument): Promise<void> {
  if (item.type !== "spell" && item.type !== "miracle") return;
  if (Number(item.system.schemaVersion) === 1 && item.system.registryVersion === "1.9.0" && ["configured", "unsupported", "needsConfiguration"].includes(item.system.configurationStatus)) return;
  const expectedKind = item.type as "spell" | "miracle";
  const direct = typeof item.system.canonicalId === "string" ? getPowerContent(item.system.canonicalId) : undefined;
  const nameMatches = POWER_CONTENT_REGISTRY.filter((entry) => entry.kind === expectedKind && normalizeName(entry.name) === normalizeName(item.name));
  const match = direct?.kind === expectedKind ? direct : nameMatches.length === 1 ? nameMatches[0] : undefined;
  const migrated = match ? { ...structuredClone(match), revision: nonNegativeInteger(item.system.revision, 0), commandReceipts: Array.isArray(item.system.commandReceipts) ? structuredClone(item.system.commandReceipts) : [] } : {
    schemaVersion: 1, registryVersion: "1.9.0", kind: expectedKind, name: item.name, canonicalId: null,
    configurationStatus: "needsConfiguration", mechanicsSource: "legacyEnvelope", castingHits: nonNegativeInteger(item.system.castingHits, 10),
    target: { kind: "narrative" }, range: { kind: "narrative" }, duration: { kind: "instant" }, effects: [], costs: [], surgeOrTrialIds: [],
    sourceText: "", sourceCitation: "Legacy migration", sourceHash: "", revision: nonNegativeInteger(item.system.revision, 0), commandReceipts: [],
    legacy: { original: structuredClone(item.system), warnings: ["No unique structured canonical Power match was established."] },
  };
  await item.update(systemUpdate(migrated));
  Object.assign(item.system, structuredClone(migrated));
}

export async function migrateRulesFoundation(): Promise<void> {
  const grants = game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING);
  const normalizedGrants = grants && typeof grants === "object"
    ? normalizeSituationalGrantLedger(grants) : emptySituationalGrantLedger();
  if (JSON.stringify(grants ?? null) !== JSON.stringify(normalizedGrants)) {
    await game.settings.set("witch-iron", SITUATIONAL_GRANT_SETTING, normalizedGrants);
  }
  const index = game.settings.get("witch-iron", RESOLUTION_INDEX_SETTING);
  const normalizedIndex = index && typeof index === "object"
    ? normalizeResolutionIndex(index) : emptyResolutionIndex();
  if (JSON.stringify(index ?? null) !== JSON.stringify(normalizedIndex)) {
    await game.settings.set("witch-iron", RESOLUTION_INDEX_SETTING, normalizedIndex);
  }
}

export async function migrateMedicalFoundation(): Promise<void> {
  const raw = game.settings.get("witch-iron", MEDICAL_SETTING);
  const normalized = raw && typeof raw === "object" ? normalizeMedicalState(raw) : defaultMedicalState();
  if (JSON.stringify(raw ?? null) !== JSON.stringify(normalized)) {
    await game.settings.set("witch-iron", MEDICAL_SETTING, normalized);
  }
  for (const item of game.items ?? []) await migrateDiseaseItem(item);
  for (const actor of collectMigratableActors(game.actors ?? [], game.scenes ?? [])) {
    for (const item of actor.items) await migrateDiseaseItem(item);
  }
}

export async function migrateCommerceFoundation(): Promise<void> {
  const raw = game.settings.get("witch-iron", COMMERCE_SETTING);
  if (!raw || typeof raw !== "object") {
    await game.settings.set("witch-iron", COMMERCE_SETTING, defaultCommerceState());
    return;
  }
  const state = normalizeCommerceState(raw);
  await game.settings.set("witch-iron", COMMERCE_SETTING, state);
}

export async function migrateCampaignFoundation(): Promise<void> {
  const raw = game.settings.get("witch-iron", CAMPAIGN_SETTING) as Record<string, unknown> | undefined;
  if (raw?.schemaVersion === 1) {
    await game.settings.set("witch-iron", CAMPAIGN_SETTING, migrateCampaignStateV1(raw));
  } else if (raw?.schemaVersion === 2) {
    const normalized = normalizeCampaignState(raw);
    if (JSON.stringify(raw) !== JSON.stringify(normalized)) await game.settings.set("witch-iron", CAMPAIGN_SETTING, normalized);
  } else if (typeof raw?.campaignId !== "string" || !raw.campaignId) {
    const campaign = emptyCampaignState(foundry.utils.randomID(32));
    if (raw && Object.keys(raw).length) campaign.legacyUnmapped = structuredClone(raw);
    await game.settings.set("witch-iron", CAMPAIGN_SETTING, campaign);
  }
  const itemUuids: string[] = [];
  for (const item of game.items ?? []) if (item.type === "lineage" || item.type === "project") itemUuids.push(item.uuid);
  for (const actor of game.actors ?? []) for (const item of actor.items) if (item.type === "lineage" || item.type === "project") itemUuids.push(item.uuid);
  await game.settings.set("witch-iron", "lineMigrationReview", { itemUuids: [...new Set(itemUuids)].sort(), inferred: false });
}

export function collectMigratableActors(
  worldActors: Iterable<FoundryActorDocument>,
  scenes: Iterable<{ tokens: Iterable<{ actor?: FoundryActorDocument | null }> }>,
): FoundryActorDocument[] {
  const actors = new Map<string, FoundryActorDocument>();
  for (const actor of worldActors) actors.set(actor.uuid, actor);
  for (const scene of scenes) for (const token of scene.tokens) {
    if (token.actor) actors.set(token.actor.uuid, token.actor);
  }
  return [...actors.values()];
}

export async function migrateActorFrom060(actor: FoundryActorDocument): Promise<void> {
  if (actor.type === "line") return;
  let anchoredAt = 0;
  try { anchoredAt = normalizeCampaignState(game.settings.get("witch-iron", CAMPAIGN_SETTING)).worldTime?.instant.totalSeconds ?? 0; } catch { /* isolated migration tests have no Campaign setting */ }
  const survival = normalizeSurvivalState(actor.system.survival, actor.uuid, String(actor.type ?? ""), anchoredAt);
  if (JSON.stringify(actor.system.survival ?? null) !== JSON.stringify(survival)) {
    await actor.update({ "system.survival": structuredClone(survival) }); actor.system.survival = structuredClone(survival);
  }
  const casting = normalizeActorCastingState(actor.system.casting ?? defaultActorCastingState());
  if (JSON.stringify(actor.system.casting ?? null) !== JSON.stringify(casting)) {
    await actor.update({ "system.casting": structuredClone(casting) }); actor.system.casting = structuredClone(casting);
  }
  if (actor.system.stats?.score !== undefined) {
    const current = actor.system.combatInstincts;
    const migrated = current ? normalizeCombatInstinctProfile(current) : defaultCombatInstinctProfile();
    if (JSON.stringify(current ?? null) !== JSON.stringify(migrated)) {
      await actor.update({ "system.combatInstincts": structuredClone(migrated) });
      actor.system.combatInstincts = structuredClone(migrated);
    }
    const currentMob = actor.system.mob;
    let migratedMob: MobStateV1;
    if (currentMob) {
      try {
        migratedMob = normalizeMobState(currentMob, actor.uuid);
      } catch {
        migratedMob = {
          ...defaultMobState(actor.uuid),
          needsConfiguration: true,
          legacyUnmapped: { mob: structuredClone(currentMob) },
        };
      }
    } else migratedMob = migrateLegacyMobState(actor.system as Record<string, unknown>, actor.uuid);
    if (JSON.stringify(currentMob ?? null) !== JSON.stringify(migratedMob)) {
      await actor.update({ "system.mob": structuredClone(migratedMob) });
      actor.system.mob = structuredClone(migratedMob);
    }
  }
  for (const item of actor.items) {
    const rawItemSystem = ((item as unknown as { _source?: { system?: Record<string, unknown> } })._source?.system ?? item.system) as Record<string, unknown>;
    if (item.type === "weapon" && (Number(item.system.schemaVersion ?? 1) < EQUIPMENT_SCHEMA_VERSION || typeof rawItemSystem.areaIncludesSelf !== "boolean")) {
      const source = rawItemSystem;
      const migrated = {
        ...(Number(source.schemaVersion ?? 1) < 3 ? migrateLegacyWeaponData(source, actor.system.stats?.score !== undefined) : source),
        schemaVersion: EQUIPMENT_SCHEMA_VERSION,
        areaIncludesSelf: typeof source.areaIncludesSelf === "boolean" ? source.areaIncludesSelf : defaultAreaIncludesSelf(source.catalogId),
        commandReceipts: Array.isArray(source.commandReceipts) ? structuredClone(source.commandReceipts) : [],
      };
      await item.update(systemUpdate(migrated)); Object.assign(item.system, migrated);
    } else if (item.type === "armor" && Number(item.system.schemaVersion ?? 1) < EQUIPMENT_SCHEMA_VERSION) {
      const commandReceipts = Array.isArray(item.system.commandReceipts) ? structuredClone(item.system.commandReceipts) : [];
      await item.update({ "system.schemaVersion": EQUIPMENT_SCHEMA_VERSION, "system.commandReceipts": commandReceipts });
      item.system.schemaVersion = EQUIPMENT_SCHEMA_VERSION;
      item.system.commandReceipts = commandReceipts;
    }
  }
  for (const item of actor.items) await migrateDiseaseItem(item);
  for (const item of actor.items) await migratePowerItem(item);
  await migrateInventoryFoundation(actor);
  const existing = actor.system.effects;
  const priorEffectSchema = Number((existing as { schemaVersion?: number } | undefined)?.schemaVersion ?? 0);
  const hasMigratableState = priorEffectSchema === 1 || priorEffectSchema === ACTOR_EFFECT_SCHEMA_VERSION;
  const state = hasMigratableState ? structuredClone(existing) as ActorEffectState : emptyActorEffectState();
  state.schemaVersion = ACTOR_EFFECT_SCHEMA_VERSION;
  let effectMigrationRequired = !hasMigratableState || priorEffectSchema !== ACTOR_EFFECT_SCHEMA_VERSION || !hasCompleteAnatomyProjection(state);
  if (hasMigratableState) {
    for (const contribution of [...state.manualContributions, ...state.anatomyOverrides]) {
      const targetInstanceIds = contribution.effect.targetInstanceIds.map(migrateBodyPartInstanceId);
      if (targetInstanceIds.some((value, index) => value !== contribution.effect.targetInstanceIds[index])) effectMigrationRequired = true;
      contribution.effect.targetInstanceIds = targetInstanceIds;
      if (contribution.sourceType === "manual" && !contribution.manualSource) {
        contribution.manualSource = {
          kind: "gmManual",
          label: "Migrated manual effect",
          sourceUuid: `WitchIron.GmHub.Migration.${actor.uuid}.${contribution.id}`,
          authoredByUserId: "migration",
          reversible: true,
        };
        effectMigrationRequired = true;
      }
    }
  }
  const defaultEffectState = state.revision === 0
    && state.manualContributions.length === 0
    && state.anatomyOverrides.length === 0
    && state.receipts.length === 0;
  if (!hasMigratableState || defaultEffectState) {
    effectMigrationRequired = true;
    for (let index = 0; index < (actor.system.conditions ?? []).length; index += 1) {
      state.manualContributions.push(manualConditionContribution(`legacy-condition:${actor.uuid}:${index}`, actor.system.conditions![index]!, "legacy", 0));
    }
  }
  for (const item of actor.items) {
    if (item.type !== "injury") continue;
    const migrated = migrateLegacyInjuryData(item.system as Partial<InjuryData> & Record<string, unknown>);
    if (JSON.stringify(item.system) !== JSON.stringify(migrated)) {
      await item.update(systemUpdate(migrated));
      Object.assign(item.system, structuredClone(migrated));
      effectMigrationRequired = true;
    }
  }
  if (!effectMigrationRequired && hasMigratableState && state.revision > 0) return;
  const reconciled = reconcileActorEffectState(actor, state, true);
  await persistReconciledEffectState(actor, reconciled);
}

export async function migrateDiseaseItem(item: FoundryItemDocument): Promise<void> {
  if (item.type !== "disease") return;
  if (item.system.state === "needsGmRuling" && item.system.legacy?.unmapped === true) return;
  const normalized = normalizeDiseaseData(item.system);
  if (normalized) {
    if (JSON.stringify(item.system) !== JSON.stringify(normalized)) {
      await item.update(systemUpdate(normalized)); Object.assign(item.system, structuredClone(normalized));
    }
    return;
  }
  const aliases: Record<string, import("@witch-iron/contracts").DiseaseId> = {
    trenchBite: "trench-bite", trenchbite: "trench-bite", corpseblight: "corpseblight",
    consumption: "consumption", gravelhack: "gravelhack", dysentery: "dysentery", rotfever: "rotfever",
  };
  const rawId = String(item.system.diseaseId ?? "");
  const id = aliases[rawId];
  if (!id) {
    await item.update({ "system.legacy": { unmapped: true, original: structuredClone(item.system) }, "system.state": "needsGmRuling" });
    return;
  }
  const migrated = { ...defaultDiseaseData(id, { type: "migration", sourceItemUuid: item.uuid }), legacy: { originalDiseaseId: rawId } };
  await item.update(systemUpdate(migrated)); Object.assign(item.system, structuredClone(migrated));
}

export async function migrateInventoryFoundation(actor: FoundryActorDocument): Promise<void> {
  const prior = actor.system.inventory;
  const state = normalizeInventoryState(prior);
  const warnings = new Set(state.migrationWarnings);
  if (!prior || Number((prior as { schemaVersion?: number }).schemaVersion) !== 1) {
    const legacyManual = Number((actor.system.encumbrance as { carried?: number } | undefined)?.carried ?? 0);
    state.legacyManualEncumbrance = Number.isFinite(legacyManual) && legacyManual >= 0 ? legacyManual : 0;
  }
  for (const item of actor.items) {
    if (!["weapon", "ammunition", "armor", "concoction", "trapping"].includes(item.type)) continue;
    if (item.name === "Rations, Two Day" || item.system.catalogId === "trapping.rations-two-day") {
      const supplyPatch: Record<string, unknown> = {};
      if (item.system.travelSupplySchemaVersion !== 1) supplyPatch["system.travelSupplySchemaVersion"] = 1;
      if (!Number.isSafeInteger(item.system.travelRationPartialUnits) || Number(item.system.travelRationPartialUnits) < 0 || Number(item.system.travelRationPartialUnits) > 1) supplyPatch["system.travelRationPartialUnits"] = 0;
      if (Object.keys(supplyPatch).length) { await item.update(supplyPatch); Object.assign(item.system, Object.fromEntries(Object.entries(supplyPatch).map(([key, value]) => [key.replace(/^system\./, ""), value]))); }
    }
    if (Number(item.system.schemaVersion ?? 0) >= EQUIPMENT_SCHEMA_VERSION && item.system.catalogVersion === "1.3.0") continue;
    const candidates = CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.type === item.type && normalizeName(entry.name) === normalizeName(item.name));
    const exact = candidates.length === 1 && highConfidenceMechanicalMatch(item, candidates[0]!);
    const entry = exact ? candidates[0] : undefined;
    if (!entry) warnings.add(`${item.uuid}: migration could not establish one exact canonical match.`);
    const patch: Record<string, unknown> = {
      schemaVersion: EQUIPMENT_SCHEMA_VERSION,
      catalogId: entry?.id ?? String(item.system.catalogId ?? ""),
      catalogVersion: entry ? "1.3.0" : String(item.system.catalogVersion ?? ""),
      configurationStatus: entry ? "configured" : "needsConfiguration",
      mechanicalValueMode: entry ? "canonicalListed" : item.system.configurationStatus === "configured" ? "legacyPreQuality" : "needsConfiguration",
      quantity: positiveInteger(item.system.quantity, 1),
      purchaseUnit: entry?.purchaseUnit ?? item.system.purchaseUnit ?? "item",
      purchaseQuantity: entry?.purchaseQuantity ?? positiveInteger(item.system.purchaseQuantity, 1),
      listedCostSilver: entry?.priceSilver ?? nonNegativeInteger(item.system.listedCostSilver, 0),
      encumbrancePerPurchaseUnit: entry?.encumbrance ?? Number(item.system.encumbrance ?? item.system.encumbrancePerPurchaseUnit ?? 0),
      inventoryLocation: item.system.inventoryLocation === "stored" ? "stored" : "carried",
      equipped: item.system.equipped === true,
      instantAccess: item.system.instantAccess === true,
      provenance: entry ? "canonical" : "legacy",
      revision: nonNegativeInteger(item.system.revision, 0),
      commandReceipts: Array.isArray(item.system.commandReceipts) ? structuredClone(item.system.commandReceipts) : [],
    };
    if (item.type === "weapon") {
      const damage = parseCatalogDamage(entry?.listedDamage);
      Object.assign(patch, {
        damageBonusStatId: entry ? damage.bonus === "QB" ? "quickness" : damage.bonus === "MB" ? "muscle" : "none" : item.system.damageBonusStatId ?? "muscle",
        weaponUse: entry ? defaultWeaponUseState(entry.qualities, catalogAmmunitionId(entry.ammunitionType)) : item.system.weaponUse ?? defaultWeaponUseState([]),
      });
    }
    await item.update(systemUpdate(patch));
    Object.assign(item.system, structuredClone(patch));
  }
  state.migrationWarnings = [...warnings].sort();
  if (!prior) Object.assign(state, defaultInventoryState(), { legacyManualEncumbrance: state.legacyManualEncumbrance, migrationWarnings: state.migrationWarnings });
  if (JSON.stringify(prior ?? null) !== JSON.stringify(state)) {
    await actor.update({ "system.inventory": structuredClone(state) });
    actor.system.inventory = structuredClone(state);
  }
}

function highConfidenceMechanicalMatch(item: FoundryItemDocument, entry: (typeof CANONICAL_TRAPPINGS_CATALOG)[number]): boolean {
  if (entry.type === "weapon") {
    const listed = /\+(\d+)$/.exec(entry.listedDamage ?? "");
    return Boolean(listed && Number(item.system.baseDamage) === Number(listed[1]));
  }
  if (entry.type === "armor") return Number(item.system.armorValue) === entry.listedArmorValue;
  return true;
}
function normalizeName(value: string | undefined): string { return String(value ?? "").normalize("NFKD").replace(/[^\p{Letter}\p{Number}]+/gu, " ").trim().toLocaleLowerCase(); }
function positiveInteger(value: unknown, fallback: number): number { const result = Number(value); return Number.isSafeInteger(result) && result > 0 ? result : fallback; }
function parseCatalogDamage(value?: string): { bonus: "MB" | "QB" | "fixed"; value: number } {
  const match = /^(MB|QB)\+(\d+)$/.exec(value ?? "");
  if (match) return { bonus: match[1] as "MB" | "QB", value: Number(match[2]) };
  const fixed = /^\+?(\d+)$/.exec(value ?? "");
  return { bonus: "fixed", value: fixed ? Number(fixed[1]) : 0 };
}
function catalogAmmunitionId(value?: string): string | undefined {
  return value ? ({ arrow: "ammunition.arrows-20", bolt: "ammunition.bolts-20", shot: "ammunition.shot-powder-20", bullet: "ammunition.sling-bullets-20" } as Record<string, string>)[value.toLowerCase()] : undefined;
}

export function migrateLegacyMobState(system: Record<string, unknown>, actorUuid: string): MobStateV1 {
  const migrated = defaultMobState(actorUuid);
  const explicitMob = system.mobEnabled === true || system.isMob === true;
  const rawBodies = system.mobBodies;
  const hasLegacySignals = ["mobEnabled", "isMob", "mobBodies", "mobScale", "mobAttacks", "formation", "routed"]
    .some((key) => system[key] !== undefined);
  if (explicitMob && Number.isInteger(rawBodies) && Number(rawBodies) >= 0) {
    return {
      ...migrated,
      enabled: true,
      bodies: Number(rawBodies),
      origin: { sourceType: "legacy", sourceUuid: actorUuid },
      ...(hasLegacySignals ? { legacyUnmapped: collectLegacyMobFields(system, ["mobScale", "mobAttacks", "formation", "routed"]) } : {}),
    };
  }
  if (!hasLegacySignals) return migrated;
  return {
    ...migrated,
    enabled: false,
    needsConfiguration: true,
    legacyUnmapped: collectLegacyMobFields(system, ["mobEnabled", "isMob", "mobBodies", "mobScale", "mobAttacks", "formation", "routed"]),
  };
}

function collectLegacyMobFields(system: Record<string, unknown>, keys: readonly string[]): Readonly<Record<string, unknown>> {
  return Object.fromEntries(keys.filter((key) => system[key] !== undefined).map((key) => [key, structuredClone(system[key])]));
}

export function migrateLegacyWeaponData(source: Record<string, unknown>, npc: boolean): Record<string, unknown> {
  const catalogId = typeof source.catalogId === "string" ? source.catalogId : "";
  const catalog = catalogWeaponMechanics(catalogId);
  if (catalog) return {
    schemaVersion: EQUIPMENT_SCHEMA_VERSION, catalogId, configurationStatus: "configured", mechanicsSource: "catalog",
    commandReceipts: Array.isArray(source.commandReceipts) ? structuredClone(source.commandReceipts) : [],
    attackMode: catalog.attackMode, checkStatId: npc ? "score" : catalog.checkStatId,
    damageBonusStatId: "muscle",
    areaIncludesSelf: typeof source.areaIncludesSelf === "boolean" ? source.areaIncludesSelf : defaultAreaIncludesSelf(catalogId),
    traitIds: [...catalog.traitIds],
  };

  const traits = Array.isArray(source.traitIds) ? source.traitIds.filter((value): value is string => typeof value === "string") : [];
  const traitMode = traits.includes("mode:melee") ? "melee" : traits.includes("mode:ranged") ? "ranged" : undefined;
  const traitCheck = traits.find((value) => value.startsWith("check:"))?.slice(6);
  const explicitMode = source.attackMode === "melee" || source.attackMode === "ranged" ? source.attackMode : traitMode;
  const explicitCheck = validCheckStat(source.checkStatId) ? source.checkStatId : validCheckStat(traitCheck) ? traitCheck : undefined;
  const priorSource = source.mechanicsSource;
  const explicitlyConfirmed = source.configurationStatus === "configured" && (priorSource === "explicit" || priorSource === "catalog");
  const legacyExplicit = Number(source.schemaVersion ?? 1) < 2 && explicitMode !== undefined && (explicitCheck !== undefined || npc);
  const configured = explicitlyConfirmed || legacyExplicit || (traitMode !== undefined && (traitCheck !== undefined || npc));
  return {
    schemaVersion: EQUIPMENT_SCHEMA_VERSION,
    commandReceipts: Array.isArray(source.commandReceipts) ? structuredClone(source.commandReceipts) : [],
    catalogId,
    configurationStatus: configured ? "configured" : "needsConfiguration",
    mechanicsSource: configured ? "explicit" : "provisional",
    // These values keep the Item renderable, but needsConfiguration prevents
    // them from entering a combat command until a user confirms the mechanics.
    attackMode: explicitMode ?? "melee",
    checkStatId: npc ? "score" : explicitCheck ?? "muscle",
    damageBonusStatId: source.damageBonusStatId === "quickness" || source.damageBonusStatId === "none" ? source.damageBonusStatId : "muscle",
    areaIncludesSelf: typeof source.areaIncludesSelf === "boolean" ? source.areaIncludesSelf : defaultAreaIncludesSelf(catalogId),
    traitIds: traits.filter((value) => !value.startsWith("mode:") && !value.startsWith("check:")),
  };
}

function defaultAreaIncludesSelf(catalogId: unknown): boolean {
  return catalogId === "weapon.bomb" || catalogId === "weapon.fire-flask"
    || catalogId === "witch-iron.weapon.bomb" || catalogId === "witch-iron.weapon.fire-flask";
}

export function migrateLegacyInjuryData(source: Partial<InjuryData> & Record<string, unknown>): InjuryData {
  if (source.schemaVersion === INJURY_SCHEMA_VERSION && source.canonicalEntryId !== undefined && Array.isArray(source.resolvedEffects) && source.treatment) {
    const migrated = structuredClone(source as InjuryData);
    migrated.resolvedEffects = migrated.resolvedEffects.map((effect) => ({
      ...effect,
      targetInstanceIds: effect.targetInstanceIds.map(migrateBodyPartInstanceId),
    }));
    migrated.active = source.active !== false && source.treated !== true;
    migrated.revision = nonNegativeInteger(source.revision, 0);
    return migrated;
  }
  const generalLocation = source.generalLocation ?? "torso";
  const damage = nonNegativeInteger(source.damage, 0);
  const legacyId = String(source.specificLocationId ?? "");
  const entry = LEGACY_ENTRY_LOOKUP.get(`${generalLocation}|${legacyId}|${Math.min(10, Math.max(1, damage))}`);
  if (!entry) return {
    schemaVersion: INJURY_SCHEMA_VERSION,
    canonicalEntryId: null,
    targetId: null,
    generalLocation,
    specificLocationId: legacyId || "unmapped",
    specificLocationLabel: String(source.specificLocationLabel ?? ""),
    damage,
    severity: source.severity ?? (damage > 0 ? injurySeverity(damage) as Exclude<ReturnType<typeof injurySeverity>, "deflected"> : "minor"),
    description: String(source.description ?? ""),
    effect: String(source.effect ?? ""),
    appliedConditions: structuredClone(source.appliedConditions ?? []),
    treatmentType: String(source.treatmentType ?? "none"),
    treatmentDifficulty: nonNegativeInteger(source.treatmentDifficulty, 0),
    treatmentProcedure: String(source.treatmentProcedure ?? ""),
    failedTreatment: String(source.failedTreatment ?? ""),
    afterCare: String(source.afterCare ?? ""),
    afterCareDifficulty: nonNegativeInteger(source.afterCareDifficulty, 0),
    failedAfterCare: String(source.failedAfterCare ?? ""),
    stabilized: source.stabilized === true,
    treated: source.treated === true,
    active: source.active !== false && source.treated !== true,
    revision: nonNegativeInteger(source.revision, 0),
    resolvedEffects: [],
    treatment: { requirement: "none" },
    legacy: { unmapped: true, ...(legacyId ? { originalSpecificLocationId: legacyId } : {}) },
  };
  const resolvedEffects: ResolvedInjuryEffect[] = entry.effects.map((definition, effectIndex) => ({
    effectIndex,
    definition: structuredClone(definition),
    targetInstanceIds: definition.type === "anatomy" || definition.type === "quantityLoss" ? [...resolveAnatomySelector(HUMANOID_ANATOMY_PROFILE, definition.selector)] : [],
    lifecycle: definition.type === "ratedCondition" ? "inactive" : "active",
    resolution: definition.type === "quantityLoss" ? "legacyUnknown" : "resolved",
    ...(definition.type === "immediateInstruction" ? { instructionState: "historical" as const } : {}),
  }));
  return {
    schemaVersion: INJURY_SCHEMA_VERSION,
    canonicalEntryId: entry.id,
    targetId: entry.targetId,
    generalLocation,
    specificLocationId: entry.targetId,
    specificLocationLabel: labelTarget(entry.targetId),
    damage,
    severity: source.severity ?? injurySeverity(damage) as InjuryData["severity"],
    description: String(source.description ?? ""),
    effect: String(source.effect ?? ""),
    appliedConditions: structuredClone(source.appliedConditions ?? []),
    treatmentType: entry.treatment.requirement === "medicalAid" ? "medical-aid" : entry.treatment.requirement,
    treatmentDifficulty: entry.treatment.difficulty ?? 0,
    treatmentProcedure: source.treatmentProcedure ? String(source.treatmentProcedure) : "",
    failedTreatment: source.failedTreatment ? String(source.failedTreatment) : "",
    afterCare: source.afterCare ? String(source.afterCare) : "",
    afterCareDifficulty: entry.treatment.afterCare?.difficulty ?? 0,
    failedAfterCare: source.failedAfterCare ? String(source.failedAfterCare) : "",
    stabilized: source.stabilized === true,
    treated: source.treated === true,
    active: source.active !== false && source.treated !== true,
    revision: nonNegativeInteger(source.revision, 0),
    resolvedEffects,
    treatment: structuredClone(entry.treatment),
  };
}

const LEGACY_ENTRY_LOOKUP = new Map<string, (typeof CANONICAL_INJURY_REGISTRY)[number]>();
for (const entry of CANONICAL_INJURY_REGISTRY) for (const roll of entry.unitsRange) {
  const legacyId = `${entry.generalLocation}-${slug(labelTarget(entry.targetId))}-${roll}`;
  LEGACY_ENTRY_LOOKUP.set(`${entry.generalLocation}|${legacyId}|${entry.damageRank}`, entry);
}

function systemUpdate(data: object): Record<string, unknown> { return Object.fromEntries(Object.entries(data).map(([key, value]) => [`system.${key}`, structuredClone(value)])); }
function validCheckStat(value: unknown): value is string { return typeof value === "string" && (["muscle", "robustness", "agility", "quickness", "finesse", "intelligence", "willpower", "personality", "score"] as const).includes(value as never); }
function nonNegativeInteger(value: unknown, fallback: number): number { const number = Number(value); return Number.isInteger(number) && number >= 0 ? number : fallback; }
function labelTarget(value: string): string { const parts = value.split("."); const side = parts.at(-1); const base = side === "left" || side === "right" ? parts.at(-2)! : parts.at(-1)!; return `${side === "left" || side === "right" ? `${label(side)} ` : ""}${label(base)}`; }
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function slug(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
function migrateBodyPartInstanceId(value: string): string { return value.replace(/^humanoid\./, "humanoid-"); }
