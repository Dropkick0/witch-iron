import {
  ROLL_OPTIONS,
  RULE_EVALUATION_KINDS,
  RULE_KEYS,
  RULE_PHASES_BY_KIND,
  RULE_REGISTRY_VERSION,
  RULE_SOURCE_ROLES,
  type DeclaredConsequenceV1,
  type DeclaredCostV1,
  type NumericRuleValueV1,
  type RollOptionId,
  type RuleDefinitionV1,
  type RuleEvaluationContextV1,
  type RuleEvaluationResultV1,
  type RuleEvaluationTraceV1,
  type RuleKey,
  type RulePredicateV1,
  type RuleSourceInstanceV1,
  type RuleStackingMode,
  type RuleTraceReasonCode,
} from "@witch-iron/contracts";

const always = Object.freeze({ op: "always" } as const);
const role = (value: RuleSourceInstanceV1["role"]) => Object.freeze({ op: "sourceRole", role: value } as const);
const option = (value: RollOptionId) => Object.freeze({ op: "option", option: value } as const);
const all = (...predicates: RulePredicateV1[]) => Object.freeze({ op: "all", predicates: Object.freeze(predicates) } as const);

const cost: DeclaredCostV1 = Object.freeze({
  kind: "destroyInventoryItem", resource: "surgeryTools", quantity: 1,
  commitment: "deliberate", owningDomain: "medical",
});
const consequence: DeclaredConsequenceV1 = Object.freeze({
  kind: "ensureRatedConditionMinimum", conditionId: "helpless", rating: 1, owningDomain: "effects",
});

const definitions: RuleDefinitionV1[] = [
  numeric("condition.pain.checkTarget", "check", "checkTarget",
    { kind: "checkTarget", field: "percent" }, role("activeCondition"),
    { kind: "sourceRating", multiplier: -10 }, "uniqueBySource"),
  numeric("inventory.overCapacity.checkTarget", "check", "checkTarget",
    { kind: "checkTarget", field: "percent" }, role("activeCondition"),
    { kind: "sourceRating", multiplier: -10 }, "uniqueBySource"),
  {
    schemaVersion: 1, key: "condition.pain.helplessThreshold", kind: "consequence",
    evaluationKind: "effectReconciliation", phase: "consequence", priority: 0,
    selector: { kind: "conditionConsequence", conditionId: "helpless", operation: "ensureMinimum" },
    predicate: all(role("activeCondition"), { op: "sourceRating", comparison: "gte", value: 6 }),
    stacking: { mode: "uniqueBySource", group: "condition.pain.helplessThreshold" },
    consequence,
  },
  numeric("weapon.accurate.attackHits", "check", "checkSuccessHits",
    { kind: "checkSuccessHits", field: "hits" },
    all(role("selectedAttackWeapon"), option("combat.action.weaponAttack")),
    { kind: "sourceRating", multiplier: 1 }, "uniqueBySource"),
  numeric("weapon.inaccurate.attackHits", "check", "checkSuccessHits",
    { kind: "checkSuccessHits", field: "hits" },
    all(role("selectedAttackWeapon"), option("combat.action.weaponAttack")),
    { kind: "sourceRating", multiplier: -1 }, "uniqueBySource"),
  {
    schemaVersion: 1, key: "weapon.shield.rangedDefensePermission", kind: "permission",
    evaluationKind: "combatResponsePermission", phase: "permission", priority: 0,
    selector: { kind: "combatPermission", permission: "meleeDefenseAgainstRanged" },
    predicate: all(role("selectedResponseWeapon"), option("combat.action.weaponResponse"), option("combat.attackMode.ranged")),
    stacking: { mode: "uniqueBySource", group: "weapon.shield.rangedDefensePermission" },
    value: "allow",
  },
  numeric("weapon.shield.damageAv", "combatProtection", "protection",
    { kind: "combatProtection", field: "av" },
    all(role("selectedResponseWeapon"), option("combat.action.weaponResponse"), option("workflow.actingDefender")),
    { kind: "sourceRating", multiplier: 1 }, "uniqueBySource"),
  numeric("maneuver.charge.attackHits", "check", "checkSuccessHits",
    { kind: "checkSuccessHits", field: "hits" },
    all(role("selectedManeuver"), option("combat.action.weaponAttack"), option("combat.attackMode.melee"), option("combat.maneuver.charge")),
    { kind: "fixed", value: 2 }, "uniqueBySource"),
  numeric("medical.surgeryTools.breakForHit", "check", "checkSuccessHits",
    { kind: "checkSuccessHits", field: "hits" },
    all(role("committedInventoryResource"), option("purpose.surgery"), option("resource.surgeryTools.available"), option("resource.surgeryTools.breakCommitted")),
    { kind: "fixed", value: 1 }, "exclusive", cost),
  numeric("grant.situational.checkTarget", "check", "checkTarget",
    { kind: "checkTarget", field: "percent" }, role("situationalGrant"),
    { kind: "sourceNumericValue" }, "stack", undefined, 10),
  numeric("grant.situational.checkHits", "check", "checkSuccessHits",
    { kind: "checkSuccessHits", field: "hits" }, role("situationalGrant"),
    { kind: "sourceNumericValue" }, "stack", undefined, 10),
];

function numeric(
  key: RuleKey,
  evaluationKind: Extract<RuleDefinitionV1, { kind: "numeric" }>["evaluationKind"],
  phase: Extract<RuleDefinitionV1, { kind: "numeric" }>["phase"],
  selector: Extract<RuleDefinitionV1, { kind: "numeric" }>["selector"],
  predicate: RulePredicateV1,
  value: NumericRuleValueV1,
  mode: RuleStackingMode,
  declaredCost?: DeclaredCostV1,
  priority = 0,
): Extract<RuleDefinitionV1, { kind: "numeric" }> {
  return {
    schemaVersion: 1, key, kind: "numeric", evaluationKind, phase, priority,
    selector, predicate, stacking: { mode, group: key }, value,
    ...(declaredCost ? { cost: declaredCost } : {}),
  };
}

export const DECLARATIVE_RULE_REGISTRY: readonly Readonly<RuleDefinitionV1>[] =
  deepFreeze(structuredClone(definitions));

const keySet = new Set<string>(RULE_KEYS);
const optionSet = new Set<string>(ROLL_OPTIONS);
const roleSet = new Set<string>(RULE_SOURCE_ROLES);
const evaluationKindSet = new Set<string>(RULE_EVALUATION_KINDS);

export function publicRuleRegistry(): readonly Readonly<RuleDefinitionV1>[] {
  return deepFreeze(structuredClone(DECLARATIVE_RULE_REGISTRY));
}

export function validateRuleRegistry(
  registry: readonly unknown[] = DECLARATIVE_RULE_REGISTRY,
): readonly Readonly<RuleDefinitionV1>[] {
  if (registry.length !== RULE_KEYS.length) throw new Error("RULE_REGISTRY_KEY_COUNT");
  const seen = new Set<string>();
  for (const value of registry) {
    if (!value || typeof value !== "object") throw new Error("RULE_REGISTRY_INVALID");
    const rule = value as RuleDefinitionV1;
    if (!keySet.has(rule.key) || seen.has(rule.key)) throw new Error("RULE_REGISTRY_KEY_INVALID");
    if (rule.schemaVersion !== 1 || !evaluationKindSet.has(rule.evaluationKind)) throw new Error("RULE_REGISTRY_SCHEMA_INVALID");
    if (!RULE_PHASES_BY_KIND[rule.evaluationKind].includes(rule.phase as never)) throw new Error("RULE_REGISTRY_PHASE_INVALID");
    if (!Number.isSafeInteger(rule.priority) || rule.priority < -100 || rule.priority > 100) throw new Error("RULE_REGISTRY_PRIORITY_INVALID");
    if (rule.stacking.group !== rule.key) throw new Error("RULE_REGISTRY_STACKING_GROUP_INVALID");
    validatePredicate(rule.predicate);
    const canonical = DECLARATIVE_RULE_REGISTRY.find((entry) => entry.key === rule.key);
    if (!canonical || stableStringify(rule) !== stableStringify(canonical)) throw new Error("REGISTRY_MISMATCH");
    seen.add(rule.key);
  }
  for (const key of RULE_KEYS) if (!seen.has(key)) throw new Error("RULE_REGISTRY_KEY_MISSING");
  return deepFreeze(structuredClone(registry as readonly RuleDefinitionV1[]));
}

export function validatePredicate(predicate: unknown, depth = 1, state = { nodes: 0 }): asserts predicate is RulePredicateV1 {
  if (depth > 8 || ++state.nodes > 64 || !predicate || typeof predicate !== "object") throw new Error("INVALID_PREDICATE");
  const value = predicate as Record<string, unknown>;
  if (value.op === "always") return;
  if (value.op === "option") {
    if (!optionSet.has(String(value.option))) throw new Error("UNKNOWN_OPTION");
    return;
  }
  if (value.op === "sourceRole") {
    if (!roleSet.has(String(value.role))) throw new Error("SOURCE_ROLE_MISMATCH");
    return;
  }
  if (value.op === "sourceRating") {
    if (!["eq", "gte", "lte"].includes(String(value.comparison))
      || !Number.isSafeInteger(value.value) || Number(value.value) < -1000 || Number(value.value) > 1000) {
      throw new Error("INVALID_PREDICATE");
    }
    return;
  }
  if (value.op === "all" || value.op === "any") {
    if (!Array.isArray(value.predicates) || value.predicates.length < 1 || value.predicates.length > 16) throw new Error("INVALID_PREDICATE");
    for (const child of value.predicates) validatePredicate(child, depth + 1, state);
    return;
  }
  if (value.op === "not") {
    validatePredicate(value.predicate, depth + 1, state);
    return;
  }
  throw new Error("INVALID_PREDICATE");
}

export function evaluateDeclarativeRules(
  contextValue: RuleEvaluationContextV1,
  registryValue: readonly Readonly<RuleDefinitionV1>[] = DECLARATIVE_RULE_REGISTRY,
): Readonly<RuleEvaluationResultV1> {
  const registry = validateRuleRegistry(registryValue);
  const validation = validateContext(contextValue);
  const context = validation.context;
  const phases = RULE_PHASES_BY_KIND[context.evaluationKind];
  const definitionByKey = new Map(registry.map((entry) => [entry.key, entry]));
  const sortedSources = [...context.sources].sort((left, right) => sourceSort(left, right, definitionByKey, phases));
  const traces: RuleEvaluationTraceV1[] = [];

  for (const source of sortedSources) {
    const definition = definitionByKey.get(source.ruleKey);
    const ordinal = traces.length;
    const traceId = stableId("trace", context.contextDigest, source.sourceInstanceId, String(ordinal));
    if (!definition) {
      traces.push(invalidTrace(context, source, ordinal, traceId, "UNKNOWN_RULE_KEY"));
      continue;
    }
    const common = {
      schemaVersion: 1 as const, traceId, ordinal, ruleKey: definition.key,
      ruleKind: definition.kind, phase: definition.phase, selector: structuredClone(definition.selector),
      source: structuredClone(source), priority: definition.priority,
      stackingGroup: definition.stacking.group, relatedTraceIds: [] as string[],
    };
    if (source.rating <= 0) {
      traces.push({ ...common, state: "invalid", reasonCode: "INVALID_SOURCE" });
      continue;
    }
    const expectedRole = expectedSourceRole(definition.key);
    if (source.role !== expectedRole) {
      traces.push({ ...common, state: "rejected", reasonCode: "SOURCE_ROLE_MISMATCH" });
      continue;
    }
    if (source.actorUuid && source.actorUuid !== context.actorUuid) {
      traces.push({ ...common, state: "rejected", reasonCode: "SOURCE_UUID_MISMATCH" });
      continue;
    }
    if (definition.evaluationKind !== context.evaluationKind) {
      traces.push({ ...common, state: "inapplicable", reasonCode: "EVALUATION_KIND_MISMATCH" });
      continue;
    }
    const predicateResult = evaluatePredicate(definition.predicate, source, context.options);
    if (!predicateResult) {
      traces.push({ ...common, state: "predicate-failed", predicateResult, reasonCode: "PREDICATE_FALSE" });
      continue;
    }
    if (definition.kind === "numeric") {
      const numericContribution = numericValue(definition.value, source);
      if (!Number.isSafeInteger(numericContribution) || Math.abs(numericContribution) > 1000) {
        traces.push({ ...common, state: "invalid", predicateResult, reasonCode: "INVALID_VALUE" });
        continue;
      }
      if (definition.cost) {
        const available = Boolean(source.itemUuid) && context.commitmentIds.includes(source.sourceInstanceId);
        traces.push({
          ...common, state: available ? "cost-pending" : "rejected", predicateResult,
          ...(available ? { numericContribution } : {}),
          cost: structuredClone(definition.cost),
          reasonCode: available ? "COST_COMMITMENT_REQUIRED" : "COST_RESOURCE_UNAVAILABLE",
        });
      } else {
        traces.push({ ...common, state: "applied", predicateResult, numericContribution, reasonCode: "APPLIED" });
      }
    } else if (definition.kind === "permission") {
      traces.push({ ...common, state: "applied", predicateResult, permissionContribution: "allow", reasonCode: "APPLIED" });
    } else if (definition.kind === "consequence") {
      traces.push({ ...common, state: "applied", predicateResult, consequence: structuredClone(definition.consequence), reasonCode: "APPLIED" });
    } else {
      traces.push({ ...common, state: "applied", predicateResult, reasonCode: "APPLIED" });
    }
  }

  applySuppressions(traces);
  resolveStacking(traces, registry);
  const applied = traces.filter((trace) => trace.state === "applied" || trace.state === "cost-pending");
  const targetDelta = sum(applied.filter((trace) => trace.selector.kind === "checkTarget"));
  const successHitsDelta = sum(applied.filter((trace) => trace.selector.kind === "checkSuccessHits"));
  const protectionAv = sum(applied.filter((trace) => trace.selector.kind === "combatProtection"));
  const permissionTraces = applied.filter((trace) => trace.selector.kind === "combatPermission");
  const declaredCosts = traces.filter((trace) => trace.state === "cost-pending" && trace.cost).map((trace) => ({
    costId: stableId("cost", context.contextDigest, trace.traceId),
    traceId: trace.traceId, state: "pending" as const, cost: structuredClone(trace.cost!),
    resourceItemUuid: trace.source.kind === "invalid" ? "" : (trace.source.itemUuid ?? ""),
    resourceRevision: trace.source.sourceRevision,
  }));
  const declaredConsequences = applied.filter((trace) => trace.consequence).map((trace) => ({
    consequenceId: stableId("consequence", context.contextDigest, trace.traceId),
    traceId: trace.traceId, state: "declared" as const, consequence: structuredClone(trace.consequence!),
  }));
  const valid = validation.valid && !traces.some((trace) => trace.state === "invalid" || trace.state === "conflicting");
  return deepFreeze({
    schemaVersion: 1, evaluationId: stableId("evaluation", context.contextDigest, context.evaluationKind),
    registryVersion: RULE_REGISTRY_VERSION, contextId: context.contextId,
    contextDigest: context.contextDigest, evaluationKind: context.evaluationKind,
    phasesEvaluated: [...phases], valid, final: valid && declaredCosts.length === 0,
    targetDelta, successHitsDelta, protectionAv,
    permissions: [{
      permission: "meleeDefenseAgainstRanged", allowed: permissionTraces.length > 0,
      traceIds: permissionTraces.map((trace) => trace.traceId),
    }],
    declaredCosts, declaredConsequences, traces,
  });
}

function validateContext(context: RuleEvaluationContextV1): { context: RuleEvaluationContextV1; valid: boolean } {
  if (!context || context.schemaVersion !== 1 || !evaluationKindSet.has(context.evaluationKind)) throw new Error("RULE_CONTEXT_INVALID");
  boundedString(context.contextId); boundedString(context.actorUuid); boundedString(context.builtByUserId);
  if (context.targetActorUuid !== undefined) boundedString(context.targetActorUuid);
  if (context.workflowId !== undefined) boundedString(context.workflowId);
  if (context.workflowMessageUuid !== undefined) boundedString(context.workflowMessageUuid);
  const actions = [
    "general.ability", "combat.weaponAttack", "combat.weaponResponse", "combat.dodge",
    "initiative", "medical.aid", "medical.surgery", "medical.afterCare",
    "quarrel.side", "mob.routSteel", "mob.routLeadership", "combat.damage", "effect.reconcile",
  ];
  if (!actions.includes(context.actionId)) throw new Error("RULE_CONTEXT_ACTION_INVALID");
  if (!Number.isSafeInteger(context.builtAt) || context.builtAt < 0) throw new Error("RULE_CONTEXT_INVALID");
  if (!Array.isArray(context.options) || context.options.length > 64 || new Set(context.options).size !== context.options.length) throw new Error("RULE_CONTEXT_OPTIONS_INVALID");
  for (const value of context.options) if (!optionSet.has(value)) throw new Error("UNKNOWN_OPTION");
  if (!Array.isArray(context.sources) || context.sources.length > 64) throw new Error("RULE_CONTEXT_SOURCES_INVALID");
  const sourceIds = new Set<string>();
  for (const source of context.sources) {
    boundedString(source.sourceInstanceId); boundedString(source.stableSourceId); boundedString(source.sourceRevision);
    boundedString(source.label, 120);
    if (!["condition", "weaponQuality", "maneuver", "inventoryResource", "situationalGrant", "legacyAdapter"].includes(source.kind)) {
      throw new Error("INVALID_SOURCE");
    }
    if (source.actorUuid !== undefined) boundedString(source.actorUuid);
    if (source.itemUuid !== undefined) boundedString(source.itemUuid);
    if (source.workflowId !== undefined) boundedString(source.workflowId);
    if (sourceIds.has(source.sourceInstanceId)) throw new Error("RULE_CONTEXT_DUPLICATE_SOURCE");
    sourceIds.add(source.sourceInstanceId);
    if (!roleSet.has(source.role)) throw new Error("INVALID_SOURCE");
    if (!Number.isSafeInteger(source.rating) || source.rating < 0 || source.rating > 100) throw new Error("INVALID_SOURCE");
    if (source.numericValue !== undefined && (source.role !== "situationalGrant"
      || !Number.isSafeInteger(source.numericValue) || source.numericValue < -100 || source.numericValue > 100)) {
      throw new Error("INVALID_SOURCE");
    }
    if (source.role === "situationalGrant" && source.numericValue === undefined) throw new Error("INVALID_SOURCE");
    if (["selectedAttackWeapon", "selectedResponseWeapon", "committedInventoryResource"].includes(source.role) && !source.itemUuid) {
      throw new Error("SOURCE_UUID_MISMATCH");
    }
  }
  if (!Array.isArray(context.commitmentIds) || context.commitmentIds.length > 64 || new Set(context.commitmentIds).size !== context.commitmentIds.length) throw new Error("RULE_CONTEXT_COMMITMENTS_INVALID");
  for (const value of context.commitmentIds) boundedString(value);
  if (!Array.isArray(context.sourceRevisions) || context.sourceRevisions.length > 64) throw new Error("RULE_CONTEXT_REVISIONS_INVALID");
  const revisionUuids = new Set<string>();
  for (const revision of context.sourceRevisions) {
    boundedString(revision.documentUuid); boundedString(revision.revision);
    if (revisionUuids.has(revision.documentUuid)
      || !["actor", "effect", "inventory", "item", "workflow", "medical"].includes(revision.revisionKind)) {
      throw new Error("RULE_CONTEXT_REVISIONS_INVALID");
    }
    revisionUuids.add(revision.documentUuid);
  }
  const revisionByUuid = new Map(context.sourceRevisions.map((entry) => [entry.documentUuid, entry.revision]));
  if (!revisionByUuid.has(context.actorUuid)) throw new Error("RULE_CONTEXT_REVISIONS_INVALID");
  for (const source of context.sources) {
    if (source.itemUuid && revisionByUuid.get(source.itemUuid) !== source.sourceRevision) {
      throw new Error("RULE_CONTEXT_REVISIONS_INVALID");
    }
  }
  boundedString(context.contextDigest);
  if (context.contextDigest !== ruleContextDigest(context)) throw new Error("RULE_CONTEXT_DIGEST_INVALID");
  return { context: structuredClone(context), valid: true };
}

function evaluatePredicate(predicate: RulePredicateV1, source: RuleSourceInstanceV1, options: readonly RollOptionId[]): boolean {
  switch (predicate.op) {
    case "always": return true;
    case "option": return options.includes(predicate.option);
    case "sourceRole": return source.role === predicate.role;
    case "sourceRating":
      return predicate.comparison === "eq" ? source.rating === predicate.value
        : predicate.comparison === "gte" ? source.rating >= predicate.value : source.rating <= predicate.value;
    case "all": return predicate.predicates.every((entry) => evaluatePredicate(entry, source, options));
    case "any": return predicate.predicates.some((entry) => evaluatePredicate(entry, source, options));
    case "not": return !evaluatePredicate(predicate.predicate, source, options);
  }
}

function numericValue(value: NumericRuleValueV1, source: RuleSourceInstanceV1): number {
  if (value.kind === "fixed") return value.value;
  if (value.kind === "sourceRating") return source.rating * value.multiplier;
  if (source.role !== "situationalGrant" || source.numericValue === undefined) return Number.NaN;
  return source.numericValue;
}

function resolveStacking(traces: RuleEvaluationTraceV1[], registry: readonly Readonly<RuleDefinitionV1>[]): void {
  const modes = new Map(registry.map((rule) => [rule.stacking.group, rule.stacking.mode]));
  for (const group of new Set(traces.map((trace) => trace.stackingGroup))) {
    const candidates = traces.filter((trace) => trace.stackingGroup === group && (trace.state === "applied" || trace.state === "cost-pending"));
    if (candidates.length < 2) continue;
    const mode = modes.get(group);
    if (mode === "stack") continue;
    if (mode === "exclusive") {
      for (const trace of candidates) {
        trace.state = "conflicting"; trace.reasonCode = "EXCLUSIVE_CONFLICT";
        trace.relatedTraceIds = candidates.filter((entry) => entry !== trace).map((entry) => entry.traceId);
      }
      continue;
    }
    let winner = candidates[0]!;
    if (mode === "highest") winner = candidates.reduce((best, value) => Number(value.numericContribution) > Number(best.numericContribution) ? value : best);
    if (mode === "lowest") winner = candidates.reduce((best, value) => Number(value.numericContribution) < Number(best.numericContribution) ? value : best);
    if (mode === "replaceByPriority") {
      const top = Math.max(...candidates.map((entry) => entry.priority));
      const equal = candidates.filter((entry) => entry.priority === top);
      if (new Set(equal.map((entry) => entry.numericContribution)).size > 1) {
        for (const trace of equal) { trace.state = "conflicting"; trace.reasonCode = "EXCLUSIVE_CONFLICT"; }
        continue;
      }
      winner = equal[0]!;
    }
    for (const trace of candidates) if (trace !== winner) {
      trace.state = "overridden";
      trace.reasonCode = mode === "highest" ? "LOWER_MAGNITUDE" : mode === "lowest" ? "HIGHER_MAGNITUDE"
        : mode === "replaceByPriority" ? "LOWER_PRIORITY" : "DUPLICATE_SOURCE";
      trace.relatedTraceIds = [winner.traceId];
    }
  }
}

function applySuppressions(traces: RuleEvaluationTraceV1[]): void {
  for (const suppression of traces.filter((trace) => trace.state === "applied" && trace.selector.kind === "ruleSuppression")) {
    const suppressedRuleKey = suppression.selector.kind === "ruleSuppression"
      ? suppression.selector.ruleKey
      : undefined;
    if (!suppressedRuleKey) continue;
    for (const target of traces.filter((trace) => trace.ruleKey === suppressedRuleKey
      && trace.traceId !== suppression.traceId && (trace.state === "applied" || trace.state === "cost-pending"))) {
      target.state = "suppressed";
      target.reasonCode = "EXPLICITLY_SUPPRESSED";
      target.relatedTraceIds = [...target.relatedTraceIds, suppression.traceId];
    }
  }
}

function expectedSourceRole(key: RuleKey): RuleSourceInstanceV1["role"] {
  if (key.startsWith("condition.")) return "activeCondition";
  if (key.startsWith("inventory.")) return "activeCondition";
  if (key.startsWith("weapon.shield.")) return "selectedResponseWeapon";
  if (key.startsWith("weapon.")) return "selectedAttackWeapon";
  if (key.startsWith("maneuver.")) return "selectedManeuver";
  if (key.startsWith("medical.")) return "committedInventoryResource";
  return "situationalGrant";
}

function invalidTrace(
  context: RuleEvaluationContextV1,
  source: RuleSourceInstanceV1,
  ordinal: number,
  traceId: string,
  reasonCode: RuleTraceReasonCode,
): RuleEvaluationTraceV1 {
  return {
    schemaVersion: 1, traceId, ordinal, ruleKey: "unknown", ruleKind: "unknown",
    phase: "unknown", selector: { kind: "unknown" },
    source: {
      sourceInstanceId: source.sourceInstanceId, kind: "invalid", role: "invalid",
      stableSourceId: source.stableSourceId, sourceRevision: source.sourceRevision,
      label: source.label, unknownRuleKeyDigest: stableId("unknown", context.contextDigest, String(source.ruleKey)),
    },
    state: "invalid", priority: 0,
    stackingGroup: "condition.pain.checkTarget", reasonCode, relatedTraceIds: [],
  };
}

function sourceSort(
  left: RuleSourceInstanceV1,
  right: RuleSourceInstanceV1,
  definitionsByKey: ReadonlyMap<RuleKey, Readonly<RuleDefinitionV1>>,
  phases: readonly string[],
): number {
  const leftRule = definitionsByKey.get(left.ruleKey);
  const rightRule = definitionsByKey.get(right.ruleKey);
  const phase = (rule: Readonly<RuleDefinitionV1> | undefined) => rule ? phases.indexOf(rule.phase) : -1;
  const kindOrder: Record<RuleSourceInstanceV1["kind"], number> = {
    condition: 0, weaponQuality: 1, maneuver: 2, inventoryResource: 3,
    situationalGrant: 4, legacyAdapter: 5,
  };
  return phase(leftRule) - phase(rightRule)
    || (rightRule?.priority ?? 0) - (leftRule?.priority ?? 0)
    || left.ruleKey.localeCompare(right.ruleKey)
    || kindOrder[left.kind] - kindOrder[right.kind]
    || left.stableSourceId.localeCompare(right.stableSourceId)
    || left.sourceInstanceId.localeCompare(right.sourceInstanceId);
}

function sum(traces: readonly RuleEvaluationTraceV1[]): number {
  return traces.reduce((total, trace) => total + (trace.numericContribution ?? 0), 0);
}
function boundedString(value: unknown, maximum = 255): asserts value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > maximum || /[<>]/.test(value)) throw new Error("RULE_CONTEXT_STRING_INVALID");
}
export function stableRuleDigest(value: unknown): string {
  const text = stableStringify(value);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
export function ruleContextDigest(
  value: Omit<RuleEvaluationContextV1, "contextDigest"> | RuleEvaluationContextV1,
): string {
  const {
    contextDigest: _contextDigest,
    contextId: _contextId,
    builtAt: _builtAt,
    builtByUserId: _builtByUserId,
    ...authoritative
  } = value as RuleEvaluationContextV1;
  return `rules-${stableRuleDigest(authoritative)}`;
}
function stableId(prefix: string, ...parts: string[]): string {
  return `${prefix}:${stableRuleDigest(parts)}`;
}
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const entry of Object.values(value as Record<string, unknown>)) deepFreeze(entry);
    Object.freeze(value);
  }
  return value;
}

validateRuleRegistry();
