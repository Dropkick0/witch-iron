import {
  CHECK_SETUP_SCHEMA_VERSION,
  WITCH_IRON_API_VERSION,
  type CheckContext,
  type CheckModifierOption,
  type CheckPreview,
  type CheckSetupSelection,
  type CheckSetupSnapshot,
  type HitLocation,
  type InjuryTargetId,
  type RatedCondition,
  type RuleEvaluationResultV1,
} from "@witch-iron/contracts";
import { ATTACK_MANEUVERS, RESPONSE_MANEUVERS } from "./combat-maneuvers.ts";
import { CANONICAL_INJURY_REGISTRY, conditionEncumbrance, inventoryCapacity, itemStackEncumbrance, injuryTargetLabel, resolveWeaponQualities, silverEncumbrance, stableRuleDigest } from "@witch-iron/rules";
import { normalizeInventoryItemData, normalizeInventoryState } from "./inventory-state.ts";
import { buildRuleEvaluationContext, intentFromLegacyContext } from "./rules-context.ts";
import { evaluateDeclarativeRules } from "@witch-iron/rules";

export interface CheckAssemblyUser { isGM: boolean; disabledRequiredModifierIds?: readonly string[] }

export function legacySnapshotEvaluation(setup: CheckSetupSnapshot): Readonly<RuleEvaluationResultV1> {
  const digest = `rules-legacy-${stableRuleDigest({
    schemaVersion: setup.schemaVersion, sourceRevision: setup.sourceRevision,
    baseTarget: setup.baseTarget, finalTarget: setup.finalTarget, hitsDelta: setup.hitsDelta,
    selectedModifierIds: setup.selectedModifierIds,
  })}`;
  const traceId = `trace:legacy:${stableRuleDigest(digest)}`;
  return freeze({
    schemaVersion: 1, evaluationId: `evaluation:legacy:${stableRuleDigest(digest)}`,
    registryVersion: "1.8.0", contextId: `context:legacy:${stableRuleDigest(digest)}`,
    contextDigest: digest, evaluationKind: "check",
    phasesEvaluated: ["contextValidation", "checkTarget", "checkSuccessHits", "finalize"],
    valid: true, final: true, targetDelta: 0, successHitsDelta: 0, protectionAv: 0,
    permissions: [{ permission: "meleeDefenseAgainstRanged", allowed: false, traceIds: [] }],
    declaredCosts: [], declaredConsequences: [],
    traces: [{
      schemaVersion: 1, traceId, ordinal: 0, ruleKey: "unknown", ruleKind: "unknown",
      phase: "unknown", selector: { kind: "unknown" },
      source: {
        sourceInstanceId: `legacy:${setup.sourceRevision}`, kind: "legacyAdapter",
        role: "legacyCompatibility", ruleKey: "condition.pain.checkTarget",
        stableSourceId: "legacy-check-setup", sourceRevision: setup.sourceRevision,
        rating: 0, label: "Stored legacy Check setup",
      },
      state: "inapplicable", priority: 0, stackingGroup: "condition.pain.checkTarget",
      reasonCode: "LEGACY_SNAPSHOT_PRESERVED", relatedTraceIds: [],
    }],
  });
}
export interface CanonicalCalledShotOption {
  targetId: InjuryTargetId;
  generalLocation: HitLocation;
  specificLocationRoll: number;
  value: string;
  label: string;
}

/** One option per canonical Injury table; the first units value preserves legacy roll-based workflow compatibility. */
export function canonicalCalledShotOptions(): readonly CanonicalCalledShotOption[] {
  const seen = new Set<InjuryTargetId>();
  const options: CanonicalCalledShotOption[] = [];
  for (const entry of CANONICAL_INJURY_REGISTRY) {
    if (seen.has(entry.targetId)) continue;
    seen.add(entry.targetId);
    const specificLocationRoll = entry.unitsRange[0]!;
    options.push(Object.freeze({
      targetId: entry.targetId,
      generalLocation: entry.generalLocation,
      specificLocationRoll,
      value: `${entry.generalLocation}:${specificLocationRoll}`,
      label: `${label(entry.generalLocation)} · ${injuryTargetLabel(entry.targetId)}`,
    }));
  }
  return Object.freeze(options);
}

export function previewCheck(actor: FoundryActorDocument, context: CheckContext): CheckPreview {
  validateContext(actor, context);
  const baseTarget = targetFor(actor, context.statId);
  const evaluation = legacyEvaluation(actor, context);
  const convertedOptions = evaluationOptions(evaluation);
  const options = [
    ...convertedOptions.filter((entry) => entry.id === "condition:pain:global"),
    ...discoverOptions(actor, context),
    ...convertedOptions.filter((entry) => entry.id !== "condition:pain:global"),
  ];
  const defaultModifierIds = options.filter((option) => option.selection !== "optional").map((option) => option.id);
  const selected = resolveStacking(options.filter((option) => defaultModifierIds.includes(option.id)));
  const legalManeuvers = maneuverOptions(actor, context);
  return freeze({
    context: structuredClone(context), sourceRevision: sourceRevision(actor, context), baseTarget,
    options, defaultModifierIds, legalManeuvers,
    finalTarget: clampedTarget(baseTarget, selected),
    hitsDelta: selected.reduce((sum, option) => sum + option.hitsDelta, 0),
    contextDigest: evaluation.contextDigest, evaluation,
  });
}

export function assembleCheck(actor: FoundryActorDocument, context: CheckContext, selection: CheckSetupSelection, user: CheckAssemblyUser): CheckSetupSnapshot {
  const preview = previewCheck(actor, context);
  if (selection.sourceRevision !== preview.sourceRevision) throw new Error("Check setup is stale; reopen the Check Builder.");
  if (context.situationalModifiers?.length && !user.isGM) throw new Error("Only a GM may add situational Check modifiers.");
  const selectedIds = [...new Set(selection.selectedModifierIds)];
  const required = preview.options.filter((option) => option.selection === "required");
  const disabledRequired = new Set(user.disabledRequiredModifierIds ?? []);
  if (disabledRequired.size && !user.isGM) throw new Error("Only a GM may override a required Check effect.");
  for (const id of disabledRequired) if (!required.some((option) => option.id === id)) throw new Error(`Required Check override is no longer legal: ${id}`);
  for (const option of required) if (!disabledRequired.has(option.id) && !selectedIds.includes(option.id)) throw new Error(`${option.label} is a required Check effect.`);
  const selected = selectedIds.map((id) => {
    const option = preview.options.find((candidate) => candidate.id === id);
    if (!option) throw new Error(`Check modifier is no longer legal: ${id}`);
    return option;
  });
  const stacked = resolveStacking(selected);
  const selectedManeuverIds = [...new Set(selection.selectedManeuverIds ?? (selection.selectedManeuverId ? [selection.selectedManeuverId] : []))];
  const maneuvers = selectedManeuverIds.map((id) => {
    const maneuver = preview.legalManeuvers.find((option) => option.id === id);
    if (!maneuver) throw new Error(`Check maneuver is no longer legal: ${id}`);
    return maneuver;
  });
  const calledShotSelected = selectedManeuverIds.includes("calledShot");
  if (calledShotSelected !== Boolean(selection.calledShot)) throw new Error("Called Shot requires one exact location selection.");
  const commitmentIds = selectedIds.filter((id) => id.startsWith("medical-tool-break:"))
    .map((id) => `medical-tool:${id.slice("medical-tool-break:".length)}:break`);
  const evaluation = legacyEvaluation(actor, context, selectedManeuverIds, commitmentIds);
  const convertedHits = evaluation.traces.filter((trace) =>
    (trace.ruleKey === "maneuver.charge.attackHits" || trace.ruleKey === "medical.surgeryTools.breakForHit")
    && (trace.state === "applied" || trace.state === "cost-pending"))
    .reduce((sum, trace) => sum + (trace.numericContribution ?? 0), 0);
  return freeze({
    schemaVersion: CHECK_SETUP_SCHEMA_VERSION,
    context: structuredClone(context), sourceRevision: preview.sourceRevision, baseTarget: preview.baseTarget,
    selectedModifierIds: stacked.map((option) => option.id), selectedModifiers: stacked.map((option) => ({ ...option })),
    finalTarget: clampedTarget(preview.baseTarget, stacked),
    hitsDelta: stacked.filter((option) => !option.id.startsWith("medical-tool-break:")).reduce((sum, option) => sum + option.hitsDelta, 0)
      + maneuvers.filter((maneuver) => maneuver.id !== "charge").reduce((sum, maneuver) => sum + maneuver.hitsDelta, 0) + convertedHits,
    selectedManeuverIds,
    ...(selectedManeuverIds.length === 1 ? { selectedManeuverId: selectedManeuverIds[0] } : {}),
    ...(selection.calledShot ? { calledShot: structuredClone(selection.calledShot) } : {}), rulesVersion: WITCH_IRON_API_VERSION,
    contextDigest: evaluation.contextDigest, evaluation,
  });
}

function discoverOptions(actor: FoundryActorDocument, context: CheckContext): CheckModifierOption[] {
  const options: CheckModifierOption[] = [];
  if (actor.type === "descendant") {
    const inventory = normalizeInventoryState(actor.system.inventory);
    const carried = [...actor.items].filter((item) => ["weapon", "ammunition", "armor", "concoction", "trapping"].includes(item.type))
      .map(normalizeInventoryItemData).filter((item) => item.inventoryLocation === "carried")
      .reduce((total, item) => total + itemStackEncumbrance(item), 0);
    const total = carried + silverEncumbrance(inventory.silver) + inventory.legacyManualEncumbrance + conditionEncumbrance(actor.system.conditions ?? []);
    const capacity = inventoryCapacity(actor.system.abilities?.muscle?.bonus ?? 0, actor.system.abilities?.robustness?.bonus ?? 0);
    if (total > capacity) options.push({
      id: "inventory:over-capacity", sourceType: "equipment", label: "Over Capacity",
      description: "Mandatory −40% to every Check while carried Encumbrance exceeds capacity.",
      targetDelta: -40, hitsDelta: 0, selection: "required", stackGroup: "inventory:over-capacity", stackRule: "highest",
    });
  }
  for (const condition of actor.system.conditions ?? []) {
    const option = conditionOption(condition, context);
    if (option) options.push(option);
  }
  if (["medical-aid", "surgery", "after-care"].includes(context.purpose)) {
    const medicalTools = new Set([
      "trapping.bandages", "trapping.leech-jar", "trapping.rum-bottle", "trapping.smelling-salts",
      "trapping.waterskin", "trapping.switchel", "trapping.soap-brick", "trapping.clean-bedding",
      "trapping.plague-mask", "trapping.surgery-tools",
    ]);
    for (const item of [...actor.items].filter((entry) =>
      entry.system.inventoryLocation !== "stored" && medicalTools.has(String(entry.system.catalogId ?? "")))) {
      const required = context.purpose === "surgery" && context.tags.includes("advanced-surgery")
        && item.system.catalogId === "trapping.surgery-tools";
      options.push({
        id: `medical-tool:${item.id}`, sourceType: "equipment", sourceUuid: item.uuid, label: item.name,
        description: "Structured medical-tool evidence for this Check.", targetDelta: 0, hitsDelta: 0,
        selection: required ? "required" : "optional",
      });
      if (required) options.push({
        id: `medical-tool-break:${item.id}`, sourceType: "equipment", sourceUuid: item.uuid, label: "Break Surgery Tools",
        description: "Optionally break Surgery Tools after the authoritative Surgery Check commits for +1 Hit.",
        targetDelta: 0, hitsDelta: 1, selection: "optional",
      });
    }
    if (context.purpose === "surgery" && context.tags.includes("advanced-surgery")
      && !options.some((entry) => entry.id.startsWith("medical-tool:")
        && entry.sourceUuid && [...actor.items].some((item) =>
          item.uuid === entry.sourceUuid && item.system.catalogId === "trapping.surgery-tools"))) {
      throw new Error("Advanced Surgery requires carried Surgery Tools.");
    }
  }
  if (context.weaponItemId) {
    const item = actor.items.get(context.weaponItemId);
    if (!item || item.type !== "weapon" || item.system.equipped !== true) throw new Error("The selected combat Weapon is missing or unequipped.");
    if (item.system.configurationStatus !== "configured") throw new Error("The selected combat Weapon still needs its mechanics configured.");
    options.push({ id: `equipment:${item.id}`, sourceType: "equipment", sourceUuid: item.uuid, label: item.name,
      description: "Equipped Weapon selected for this Check.", targetDelta: 0, hitsDelta: 0, selection: "required" });
    const effects = resolveWeaponQualities(item.system.traitIds ?? []);
    for (const quality of effects.qualities) {
      const applies = context.combatActionId === "weaponResponse" ? quality.id === "defend" : false;
      if (!applies) continue;
      const hitsDelta = quality.id === "inaccurate" ? -quality.rating : quality.rating;
      options.push({ id: `quality:${item.id}:${quality.stableId}`, sourceType: "equipment", sourceUuid: item.uuid,
        label: `${label(quality.id)} ${quality.rating}`, description: quality.id === "defend" ? "Weapon quality applied to this defensive Check." : "Weapon quality applied to this attack Check.",
        targetDelta: 0, hitsDelta, selection: "required" });
    }
  }
  for (const modifier of context.situationalModifiers ?? []) options.push({
    id: `situational:${modifier.id}`, sourceType: "situational", label: modifier.label,
    targetDelta: modifier.targetDelta, hitsDelta: modifier.hitsDelta, selection: modifier.required ? "required" : "optional",
  });
  return options;
}

function conditionOption(condition: RatedCondition, context: CheckContext): CheckModifierOption | undefined {
  let targetDelta = 0;
  if (condition.id === "pain") return undefined;
  if (condition.id === "blind" && context.tags.includes("visual")) targetDelta = -condition.rating * 10;
  else if (condition.id === "deaf" && context.tags.includes("auditory")) targetDelta = -condition.rating * 10;
  else if (condition.id === "trauma") {
    const global = condition.location === "head" || condition.location === "torso";
    if (global || (condition.location && context.locations?.includes(condition.location))) targetDelta = -condition.rating * 20;
  }
  if (!targetDelta) return undefined;
  const location = condition.location ? ` · ${label(condition.location)}` : "";
  return { id: `condition:${condition.id}:${condition.location ?? "global"}`, sourceType: "condition",
    label: `${label(condition.id)} ${condition.rating}${location}`, description: "Automatically applied Condition penalty.",
    targetDelta, hitsDelta: 0, selection: "required", stackGroup: `condition:${condition.id}:${condition.location ?? "global"}`, stackRule: "stack" };
}

function maneuverOptions(actor: FoundryActorDocument, context: CheckContext) {
  const mode = context.attackMode ?? (context.tags.includes("ranged") ? "ranged" : "melee");
  const definitions = context.purpose === "combat-initiation" ? ATTACK_MANEUVERS
    : context.purpose === "combat-response" ? RESPONSE_MANEUVERS : [];
  const baseIds = context.combatActionId ? (context.purpose === "combat-initiation" ? ["standard"] : ["melee", "dodge", "lightFoot"]) : [];
  const weapon = context.weaponItemId ? actor.items.get(context.weaponItemId) : undefined;
  const qualities = weapon?.type === "weapon" ? resolveWeaponQualities(weapon.system.traitIds ?? []) : undefined;
  return definitions.filter((entry) => !baseIds.includes(entry.id) && entry.modes.includes(mode)
    && (!context.combatActionId || entry.actionIds.includes(context.combatActionId))
    && (entry.id !== "charge" || Boolean(weapon && weapon.system.equipped === true && weapon.system.configurationStatus === "configured" && mode === "melee"))
    && (entry.id !== "calledShot" || Boolean(weapon && weapon.system.equipped === true && weapon.system.configurationStatus === "configured" && !qualities?.area && !context.targetIsMob))
    && (entry.id !== "brace" || braceReady(actor))).map((entry) => ({
    id: entry.id, label: entry.label, targetDelta: 0, hitsDelta: entry.hitModifier,
    ...( "canCounterInjure" in entry ? { description: entry.canCounterInjure ? "May counter-injure on victory." : "Avoids the attack without counter-injury." } : {}),
  }));
}

function resolveStacking(options: CheckModifierOption[]): CheckModifierOption[] {
  const result: CheckModifierOption[] = [];
  const grouped = new Map<string, CheckModifierOption[]>();
  for (const option of options) {
    if (!option.stackGroup || option.stackRule === "stack" || !option.stackRule) result.push(option);
    else grouped.set(option.stackGroup, [...(grouped.get(option.stackGroup) ?? []), option]);
  }
  for (const values of grouped.values()) {
    const rule = values[0]!.stackRule;
    if (rule === "exclusive" && values.length > 1) throw new Error(`${values.map((value) => value.label).join(" and ")} are mutually exclusive.`);
    if (rule === "highest") result.push(values.reduce((best, value) => magnitude(value) > magnitude(best) ? value : best));
    else if (rule === "lowest") result.push(values.reduce((best, value) => magnitude(value) < magnitude(best) ? value : best));
    else result.push(...values);
  }
  return result;
}

function sourceRevision(actor: FoundryActorDocument, context: CheckContext): string {
  const items = [...actor.items].map((item) => [item.id, item.type, item.system.equipped, item.system.wear, item.system.baseDamage,
    item.system.attackMode, item.system.checkStatId, item.system.configurationStatus, item.system.mechanicsSource, item.system.traitIds,
    item.name, item.system.inventoryLocation, item.system.quantity, item.system.medicalUse]).sort();
  // Hash only inputs that can change the assembled modifiers. Target and
  // workflow UUIDs are transport identity and may normalize differently when
  // a player socket is resolved by the GM, but do not affect Check options.
  const ruleContext = {
    statId: context.statId, requestedStatId: context.requestedStatId, purpose: context.purpose, tags: [...context.tags],
    attackMode: context.attackMode, combatActionId: context.combatActionId, weaponItemId: context.weaponItemId, targetIsMob: context.targetIsMob,
    locations: context.locations ? [...context.locations] : undefined,
    situationalModifiers: context.situationalModifiers ? structuredClone(context.situationalModifiers) : undefined,
  };
  const source = JSON.stringify([actor.uuid, targetFor(actor, context.statId), actor.system.conditions ?? [], items, ruleContext]);
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  return `check-${(hash >>> 0).toString(16)}`;
}

function validateContext(actor: FoundryActorDocument, context: CheckContext): void {
  if (context.actorUuid !== actor.uuid) throw new Error("Check context Actor does not match the resolved Actor.");
  if (!Array.isArray(context.tags)) throw new Error("Check context tags are required.");
}
function targetFor(actor: FoundryActorDocument, statId: CheckContext["statId"]): number {
  if (actor.type === "npc" || statId === "score") {
    const value = actor.system.stats?.score; if (value === undefined) throw new Error(`${actor.name} has no NPC Score.`); return Number(value);
  }
  const value = actor.system.abilities?.[statId]?.value; if (value === undefined) throw new Error(`${actor.name} has no ${statId} Ability.`); return Number(value);
}
function magnitude(value: CheckModifierOption): number { return Math.abs(value.targetDelta) + Math.abs(value.hitsDelta); }
function clampedTarget(baseTarget: number, options: readonly CheckModifierOption[]): number { return Math.max(0, baseTarget + options.reduce((sum, option) => sum + option.targetDelta, 0)); }
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function braceReady(actor: FoundryActorDocument): boolean {
  return (actor as unknown as { flags?: { witchIron?: { braceReady?: boolean } } }).flags?.witchIron?.braceReady === true;
}

function legacyEvaluation(
  actor: FoundryActorDocument,
  context: CheckContext,
  maneuverIds: readonly string[] = [],
  commitmentIds: readonly string[] = [],
) {
  const intent = intentFromLegacyContext(context, maneuverIds, commitmentIds);
  const grantLedger = typeof game === "undefined" || !game.settings ? undefined : game.settings.get("witch-iron", "situationalGrantLedger");
  const ruleContext = buildRuleEvaluationContext(actor, intent, "check", {
    user: typeof game === "undefined" || !game.user ? { id: "legacy", isGM: true } : game.user,
    now: () => 0,
    createId: () => `legacy-${sourceRevision(actor, context)}`,
    grantLedger,
  });
  return evaluateDeclarativeRules(ruleContext);
}

function evaluationOptions(evaluation: ReturnType<typeof legacyEvaluation>): CheckModifierOption[] {
  return evaluation.traces.filter((trace) =>
    ["condition.pain.checkTarget", "weapon.accurate.attackHits", "weapon.inaccurate.attackHits"].includes(trace.ruleKey)
    && trace.state === "applied").map((trace) => ({
      id: trace.ruleKey === "condition.pain.checkTarget" ? "condition:pain:global"
        : "itemUuid" in trace.source && trace.source.itemUuid
          ? `quality:${trace.source.itemUuid.split(".").at(-1)}:${trace.source.stableSourceId}`
          : `rule:${trace.source.sourceInstanceId}`,
      sourceType: trace.source.kind === "condition" ? "condition" as const : "equipment" as const,
      ...("itemUuid" in trace.source && trace.source.itemUuid ? { sourceUuid: trace.source.itemUuid } : {}),
      label: trace.source.label,
      description: "Applied by the Witch Iron declarative rules evaluator.",
      targetDelta: trace.selector.kind === "checkTarget" ? (trace.numericContribution ?? 0) : 0,
      hitsDelta: trace.selector.kind === "checkSuccessHits" ? (trace.numericContribution ?? 0) : 0,
      selection: "required" as const,
      stackGroup: trace.stackingGroup,
      stackRule: "stack" as const,
    }));
}
function freeze<T>(value: T): T { if (value && typeof value === "object") { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
