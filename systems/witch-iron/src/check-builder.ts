import {
  CHECK_SETUP_SCHEMA_VERSION,
  WITCH_IRON_API_VERSION,
  type CheckContext,
  type CheckModifierOption,
  type CheckPreview,
  type CheckSetupSelection,
  type CheckSetupSnapshot,
  type RatedCondition,
} from "@witch-iron/contracts";
import { ATTACK_MANEUVERS, RESPONSE_MANEUVERS } from "./combat-maneuvers.ts";

export interface CheckAssemblyUser { isGM: boolean }

export function previewCheck(actor: FoundryActorDocument, context: CheckContext): CheckPreview {
  validateContext(actor, context);
  const baseTarget = targetFor(actor, context.statId);
  const options = discoverOptions(actor, context);
  const defaultModifierIds = options.filter((option) => option.selection !== "optional").map((option) => option.id);
  const selected = resolveStacking(options.filter((option) => defaultModifierIds.includes(option.id)));
  const legalManeuvers = maneuverOptions(context);
  return freeze({
    context: structuredClone(context), sourceRevision: sourceRevision(actor, context), baseTarget,
    options, defaultModifierIds, legalManeuvers,
    finalTarget: clampedTarget(baseTarget, selected),
    hitsDelta: selected.reduce((sum, option) => sum + option.hitsDelta, 0),
  });
}

export function assembleCheck(actor: FoundryActorDocument, context: CheckContext, selection: CheckSetupSelection, user: CheckAssemblyUser): CheckSetupSnapshot {
  const preview = previewCheck(actor, context);
  if (selection.sourceRevision !== preview.sourceRevision) throw new Error("Check setup is stale; reopen the Check Builder.");
  if (context.situationalModifiers?.length && !user.isGM) throw new Error("Only a GM may add situational Check modifiers.");
  const selectedIds = [...new Set(selection.selectedModifierIds)];
  const required = preview.options.filter((option) => option.selection === "required");
  for (const option of required) if (!selectedIds.includes(option.id)) throw new Error(`${option.label} is a required Check effect.`);
  const selected = selectedIds.map((id) => {
    const option = preview.options.find((candidate) => candidate.id === id);
    if (!option) throw new Error(`Check modifier is no longer legal: ${id}`);
    return option;
  });
  const stacked = resolveStacking(selected);
  const maneuver = selection.selectedManeuverId
    ? preview.legalManeuvers.find((option) => option.id === selection.selectedManeuverId)
    : undefined;
  if (selection.selectedManeuverId && !maneuver) throw new Error(`Check maneuver is no longer legal: ${selection.selectedManeuverId}`);
  return freeze({
    schemaVersion: CHECK_SETUP_SCHEMA_VERSION,
    context: structuredClone(context), sourceRevision: preview.sourceRevision, baseTarget: preview.baseTarget,
    selectedModifierIds: stacked.map((option) => option.id), selectedModifiers: stacked.map((option) => ({ ...option })),
    finalTarget: clampedTarget(preview.baseTarget, stacked),
    hitsDelta: stacked.reduce((sum, option) => sum + option.hitsDelta, 0) + (maneuver?.hitsDelta ?? 0),
    ...(maneuver ? { selectedManeuverId: maneuver.id } : {}), rulesVersion: WITCH_IRON_API_VERSION,
  });
}

function discoverOptions(actor: FoundryActorDocument, context: CheckContext): CheckModifierOption[] {
  const options: CheckModifierOption[] = [];
  for (const condition of actor.system.conditions ?? []) {
    const option = conditionOption(condition, context);
    if (option) options.push(option);
  }
  if (context.weaponItemId) {
    const item = actor.items.get(context.weaponItemId);
    if (!item || item.type !== "weapon" || item.system.equipped !== true) throw new Error("The selected combat Weapon is missing or unequipped.");
    options.push({ id: `equipment:${item.id}`, sourceType: "equipment", sourceUuid: item.uuid, label: item.name,
      description: "Equipped Weapon selected for this Check.", targetDelta: 0, hitsDelta: 0, selection: "required" });
  }
  for (const modifier of context.situationalModifiers ?? []) options.push({
    id: `situational:${modifier.id}`, sourceType: "situational", label: modifier.label,
    targetDelta: modifier.targetDelta, hitsDelta: modifier.hitsDelta, selection: "optional",
  });
  return options;
}

function conditionOption(condition: RatedCondition, context: CheckContext): CheckModifierOption | undefined {
  let targetDelta = 0;
  if (condition.id === "pain") targetDelta = -condition.rating * 10;
  else if (condition.id === "blind" && context.tags.includes("visual")) targetDelta = -condition.rating * 10;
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

function maneuverOptions(context: CheckContext) {
  const mode = context.attackMode ?? (context.tags.includes("ranged") ? "ranged" : "melee");
  const definitions = context.purpose === "combat-initiation" ? ATTACK_MANEUVERS
    : context.purpose === "combat-response" ? RESPONSE_MANEUVERS : [];
  return definitions.filter((entry) => entry.modes.includes(mode)).map((entry) => ({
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
  const items = [...actor.items].map((item) => [item.id, item.type, item.system.equipped, item.system.wear, item.system.baseDamage]).sort();
  // Hash only inputs that can change the assembled modifiers. Target and
  // workflow UUIDs are transport identity and may normalize differently when
  // a player socket is resolved by the GM, but do not affect Check options.
  const ruleContext = {
    statId: context.statId, purpose: context.purpose, tags: [...context.tags],
    attackMode: context.attackMode, weaponItemId: context.weaponItemId,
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
  if (statId === "score") {
    const value = actor.system.stats?.score; if (value === undefined) throw new Error(`${actor.name} has no NPC Score.`); return Number(value);
  }
  const value = actor.system.abilities?.[statId]?.value; if (value === undefined) throw new Error(`${actor.name} has no ${statId} Ability.`); return Number(value);
}
function magnitude(value: CheckModifierOption): number { return Math.abs(value.targetDelta) + Math.abs(value.hitsDelta); }
function clampedTarget(baseTarget: number, options: readonly CheckModifierOption[]): number { return Math.max(0, baseTarget + options.reduce((sum, option) => sum + option.targetDelta, 0)); }
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function freeze<T>(value: T): T { if (value && typeof value === "object") { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
