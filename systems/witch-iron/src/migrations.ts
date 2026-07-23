import {
  INJURY_SCHEMA_VERSION,
  WORLD_SCHEMA_VERSION,
  type InjuryData,
  type ResolvedInjuryEffect,
} from "@witch-iron/contracts";
import { CANONICAL_INJURY_REGISTRY, HUMANOID_ANATOMY_PROFILE, injurySeverity, resolveAnatomySelector } from "@witch-iron/rules";
import { deterministicActiveGm } from "./socket.ts";
import { emptyActorEffectState, hasCompleteAnatomyProjection, manualConditionContribution, persistReconciledEffectState, reconcileActorEffectState } from "./effect-state.ts";
import { catalogWeaponMechanics } from "./weapon-catalog.ts";
import { defaultCombatInstinctProfile, normalizeCombatInstinctProfile } from "./combat-instincts.ts";

const SETTING = "worldSchemaVersion";

export function registerMigrations(): void {
  game.settings.register("witch-iron", SETTING, { name: "Witch Iron data schema", scope: "world", config: false, type: Number, default: 0 });
  Hooks.once("ready", () => void runWorldMigrations());
}

export async function runWorldMigrations(): Promise<void> {
  if (Number(game.settings.get("witch-iron", SETTING) ?? 0) >= WORLD_SCHEMA_VERSION) return;
  if (!game.user.isGM || deterministicActiveGm()?.id !== game.user.id) return;
  for (const actor of collectMigratableActors(game.actors ?? [], game.scenes ?? [])) await migrateActorFrom060(actor);
  await game.settings.set("witch-iron", SETTING, WORLD_SCHEMA_VERSION);
  Hooks.callAll("witchIron.migrated", { worldSchemaVersion: WORLD_SCHEMA_VERSION });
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
  if (actor.system.stats?.score !== undefined) {
    const current = actor.system.combatInstincts;
    const migrated = current ? normalizeCombatInstinctProfile(current) : defaultCombatInstinctProfile();
    if (JSON.stringify(current ?? null) !== JSON.stringify(migrated)) {
      await actor.update({ "system.combatInstincts": structuredClone(migrated) });
      actor.system.combatInstincts = structuredClone(migrated);
    }
  }
  for (const item of actor.items) {
    if (item.type === "weapon" && Number(item.system.schemaVersion ?? 1) < 3) {
      const source = ((item as unknown as { _source?: { system?: Record<string, unknown> } })._source?.system ?? item.system) as Record<string, unknown>;
      const migrated = migrateLegacyWeaponData(source, actor.system.stats?.score !== undefined);
      await item.update(systemUpdate(migrated)); Object.assign(item.system, migrated);
    } else if (item.type === "armor" && Number(item.system.schemaVersion ?? 1) < 3) {
      await item.update({ "system.schemaVersion": 3 }); item.system.schemaVersion = 3;
    }
  }
  const existing = actor.system.effects;
  const hasCurrentState = existing?.schemaVersion === 1;
  const state = hasCurrentState ? structuredClone(existing) : emptyActorEffectState();
  let effectMigrationRequired = !hasCurrentState || !hasCompleteAnatomyProjection(state);
  if (hasCurrentState) {
    for (const contribution of [...state.manualContributions, ...state.anatomyOverrides]) {
      const targetInstanceIds = contribution.effect.targetInstanceIds.map(migrateBodyPartInstanceId);
      if (targetInstanceIds.some((value, index) => value !== contribution.effect.targetInstanceIds[index])) effectMigrationRequired = true;
      contribution.effect.targetInstanceIds = targetInstanceIds;
    }
  }
  const defaultEffectState = state.revision === 0
    && state.manualContributions.length === 0
    && state.anatomyOverrides.length === 0
    && state.receipts.length === 0;
  if (!hasCurrentState || defaultEffectState) {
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
  if (!effectMigrationRequired && hasCurrentState && existing.revision > 0) return;
  const reconciled = reconcileActorEffectState(actor, state, true);
  await persistReconciledEffectState(actor, reconciled);
}

export function migrateLegacyWeaponData(source: Record<string, unknown>, npc: boolean): Record<string, unknown> {
  const catalogId = typeof source.catalogId === "string" ? source.catalogId : "";
  const catalog = catalogWeaponMechanics(catalogId);
  if (catalog) return {
    schemaVersion: 3, catalogId, configurationStatus: "configured", mechanicsSource: "catalog",
    attackMode: catalog.attackMode, checkStatId: npc ? "score" : catalog.checkStatId,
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
    schemaVersion: 3,
    catalogId,
    configurationStatus: configured ? "configured" : "needsConfiguration",
    mechanicsSource: configured ? "explicit" : "provisional",
    // These values keep the Item renderable, but needsConfiguration prevents
    // them from entering a combat command until a user confirms the mechanics.
    attackMode: explicitMode ?? "melee",
    checkStatId: npc ? "score" : explicitCheck ?? "muscle",
    traitIds: traits.filter((value) => !value.startsWith("mode:") && !value.startsWith("check:")),
  };
}

export function migrateLegacyInjuryData(source: Partial<InjuryData> & Record<string, unknown>): InjuryData {
  if (source.schemaVersion === INJURY_SCHEMA_VERSION && source.canonicalEntryId !== undefined && Array.isArray(source.resolvedEffects) && source.treatment) {
    const migrated = structuredClone(source as InjuryData);
    migrated.resolvedEffects = migrated.resolvedEffects.map((effect) => ({
      ...effect,
      targetInstanceIds: effect.targetInstanceIds.map(migrateBodyPartInstanceId),
    }));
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
