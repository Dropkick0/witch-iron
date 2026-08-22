import {
  type CheckActionId,
  type CheckBuildPreviewV1,
  type CheckContext,
  type CheckIntentV1,
  type CheckPurpose,
  type RollOptionId,
  type RuleEvaluationContextV1,
  type RuleEvaluationKind,
  type RuleEvaluationResultV1,
  type RuleSourceInstanceV1,
  type SituationalGrantLedgerV1,
  type SituationalModifierGrantV1,
} from "@witch-iron/contracts";
import {
  evaluateDeclarativeRules,
  conditionEncumbrance,
  inventoryCapacity,
  itemStackEncumbrance,
  ruleContextDigest,
  resolveWeaponQualities,
  silverEncumbrance,
  stableRuleDigest,
  unsupportedWeaponQualityIds,
} from "@witch-iron/rules";
import { normalizeInventoryItemData, normalizeInventoryState } from "./inventory-state.ts";
import { normalizeSituationalGrantLedger } from "./rules-state.ts";
import { alchemyActorAdjustments, alchemyCheckAdjustments } from "./alchemy-effects.ts";

const PREVIEW_TTL = 5 * 60_000;
const previewCache = new Map<string, { expiresAt: number; preview: CheckBuildPreviewV1; context: RuleEvaluationContextV1 }>();

export interface RuleContextBuildEnvironment {
  user: { id: string; isGM: boolean };
  now(): number;
  createId(): string;
  grantLedger: unknown;
}

export function buildCheckIntentPreview(
  actor: FoundryActorDocument,
  intentValue: CheckIntentV1,
  environment: RuleContextBuildEnvironment,
): Readonly<CheckBuildPreviewV1> {
  if (!environment.user.isGM
    && actor.testUserPermission?.(environment.user as FoundryUser, "OWNER") !== true) {
    throw new Error("RULE_PREVIEW_PERMISSION_DENIED");
  }
  const intent = validateIntent(actor, intentValue);
  const context = buildRuleEvaluationContext(actor, intent, "check", environment);
  const evaluation = evaluateDeclarativeRules(context);
  if (!evaluation.valid) throw new Error("RULE_EVALUATION_INVALID");
  const baseTarget = checkTarget(actor, intent.statId);
  const previewId = environment.createId();
  const legalSelections = [
    ...(intent.maneuverIds ?? []).map((selectionId) => ({ selectionId, kind: "maneuver" as const, required: false, label: label(selectionId) })),
    ...(intent.commitmentIds ?? []).map((selectionId) => ({ selectionId, kind: "commitment" as const, required: true, label: "Committed resource" })),
    ...(intent.situationalGrantIds ?? []).map((selectionId) => ({ selectionId, kind: "modifier" as const, required: false, label: grantLabel(environment.grantLedger, selectionId) })),
  ];
  const toolSource = context.sources.find((source) => source.ruleKey === "medical.surgeryTools.breakForHit");
  const preview: CheckBuildPreviewV1 = freeze({
    schemaVersion: 1, previewId, sourceRevision: sourceRevision(context),
    contextDigest: context.contextDigest, intent: structuredClone(intent),
    ...(toolSource?.itemUuid ? {
      treatmentBinding: {
        caseId: intent.workflowMessageUuid ?? "unbound-preview",
        toolItemUuid: toolSource.itemUuid,
        toolRevision: toolSource.sourceRevision,
      },
    } : {}),
    baseTarget, legalSelections, evaluation,
    finalTarget: Math.max(0, baseTarget + evaluation.targetDelta),
    provisionalSuccessHitsDelta: evaluation.successHitsDelta,
  });
  prunePreviewCache(environment.now());
  previewCache.set(previewId, { expiresAt: environment.now() + PREVIEW_TTL, preview, context });
  return freeze(structuredClone(preview));
}

export function projectCheckPreviewForViewer(
  previewValue: CheckBuildPreviewV1,
  ledgerValue: unknown,
  viewer: { id: string; isGM: boolean },
): Readonly<CheckBuildPreviewV1> {
  const preview = structuredClone(previewValue);
  if (viewer.isGM) return freeze(preview);
  const hiddenIds = new Set(normalizeSituationalGrantLedger(ledgerValue).grants
    .filter((grant) => grant.visibility === "gmOnly")
    .map((grant) => grant.grantId));
  for (const trace of preview.evaluation.traces as any[]) {
    if (trace.source?.role !== "situationalGrant") continue;
    const hidden = [...hiddenIds].some((grantId) =>
      String(trace.source.stableSourceId ?? "").startsWith(grantId)
      || String(trace.source.sourceInstanceId ?? "").includes(grantId));
    if (!hidden) continue;
    trace.source.sourceInstanceId = `hidden-grant-${stableRuleDigest(trace.source.sourceInstanceId)}`;
    trace.source.stableSourceId = `hidden-grant-${stableRuleDigest(trace.source.stableSourceId)}`;
    trace.source.sourceRevision = "hidden";
    trace.source.label = "GM situational modifier";
  }
  return freeze(preview);
}

export function cachedCheckPreview(
  previewId: string,
  now = Date.now(),
): Readonly<{ preview: CheckBuildPreviewV1; context: RuleEvaluationContextV1 }> | undefined {
  prunePreviewCache(now);
  const value = previewCache.get(previewId);
  return value ? freeze(structuredClone({ preview: value.preview, context: value.context })) : undefined;
}

export function clearCheckPreviewCache(): void { previewCache.clear(); }

export function rebuildCheckPreview(
  actor: FoundryActorDocument,
  preview: CheckBuildPreviewV1,
  environment: RuleContextBuildEnvironment,
): Readonly<{ preview: CheckBuildPreviewV1; context: RuleEvaluationContextV1 }> {
  const context = buildRuleEvaluationContext(actor, preview.intent, "check", environment);
  const evaluation = evaluateDeclarativeRules(context);
  const rebuilt = {
    ...structuredClone(preview), sourceRevision: sourceRevision(context),
    contextDigest: context.contextDigest, evaluation,
    finalTarget: Math.max(0, checkTarget(actor, preview.intent.statId) + evaluation.targetDelta),
    provisionalSuccessHitsDelta: evaluation.successHitsDelta,
  };
  return freeze({ preview: freeze(rebuilt), context });
}

export function buildRuleEvaluationContext(
  actor: FoundryActorDocument,
  intent: CheckIntentV1,
  evaluationKind: RuleEvaluationKind,
  environment: RuleContextBuildEnvironment,
): Readonly<RuleEvaluationContextV1> {
  if (Array.isArray((actor.system as any).declarativeRules) && (actor.system as any).declarativeRules.length > 0) {
    throw new Error("RULE_DECLARATIVE_DATA_INVALID");
  }
  const options = optionsFor(intent, actor);
  const sources: RuleSourceInstanceV1[] = [];
  const alchemyAdjustments = alchemyActorAdjustments(actor);
  const pain = (actor.system.conditions ?? []).filter((entry) => entry.id === "pain")
    .reduce((total, entry) => total + entry.rating, 0);
  if (pain > 0 && !alchemyAdjustments.suppressedConditionPenalties.includes("pain")) sources.push({
    sourceInstanceId: `condition:pain:${actor.uuid}`, kind: "condition", role: "activeCondition",
    ruleKey: evaluationKind === "effectReconciliation"
      ? "condition.pain.helplessThreshold" : "condition.pain.checkTarget",
    actorUuid: actor.uuid, stableSourceId: "condition.pain", sourceRevision: painRevision(actor),
    rating: pain, label: `Pain ${pain}`,
  });

  if (evaluationKind === "check" && actor.type === "descendant") {
    const inventory = normalizeInventoryState(actor.system.inventory);
    const carried = [...actor.items]
      .filter((item) => ["weapon", "ammunition", "armor", "concoction", "trapping"].includes(item.type))
      .map(normalizeInventoryItemData)
      .filter((item) => item.inventoryLocation === "carried")
      .reduce((total, item) => total + itemStackEncumbrance(item), 0);
    const total = carried + silverEncumbrance(inventory.silver)
      + inventory.legacyManualEncumbrance + conditionEncumbrance(actor.system.conditions ?? []);
    const capacity = inventoryCapacity(
      actor.system.abilities?.muscle?.bonus ?? 0,
      actor.system.abilities?.robustness?.bonus ?? 0,
    );
    if (total > capacity) sources.push({
      sourceInstanceId: `inventory:over-capacity:${actor.uuid}`,
      kind: "legacyAdapter",
      role: "activeCondition",
      ruleKey: "inventory.overCapacity.checkTarget",
      actorUuid: actor.uuid,
      stableSourceId: "inventory.over-capacity",
      sourceRevision: actorRevision(actor),
      rating: 4,
      label: "Over Capacity",
    });
  }

  const weapon = intent.weaponItemId ? actor.items.get(intent.weaponItemId)
    ?? [...actor.items].find((entry) => entry.uuid === intent.weaponItemId) : undefined;
  if (intent.weaponItemId && !weapon) throw new Error("The selected combat Weapon is missing or unequipped.");
  if (weapon) {
    if (Array.isArray(weapon.system.declarativeRules) && weapon.system.declarativeRules.length > 0) {
      throw new Error("RULE_DECLARATIVE_DATA_INVALID");
    }
    if ((weapon.parent && weapon.parent !== actor) || weapon.type !== "weapon" || weapon.system.equipped !== true) {
      throw new Error("The selected combat Weapon is missing or unequipped.");
    }
    if (weapon.system.configurationStatus !== "configured") throw new Error("The selected combat Weapon still needs its mechanics configured.");
    if (unsupportedWeaponQualityIds(weapon.system.traitIds ?? []).length > 0) {
      throw new Error("RULE_DECLARATIVE_DATA_INVALID");
    }
    const qualities = resolveWeaponQualities(weapon.system.traitIds ?? []);
    const role = intent.actionId === "combat.weaponAttack" ? "selectedAttackWeapon" : "selectedResponseWeapon";
    if (evaluationKind === "check" && role === "selectedAttackWeapon") {
      for (const quality of qualities.qualities.filter((entry) => entry.id === "accurate" || entry.id === "inaccurate")) {
        sources.push({
          sourceInstanceId: `quality:${weapon.uuid}:${quality.stableId}`, kind: "weaponQuality", role,
          ruleKey: quality.id === "accurate" ? "weapon.accurate.attackHits" : "weapon.inaccurate.attackHits",
          actorUuid: actor.uuid, itemUuid: weapon.uuid, stableSourceId: quality.stableId,
          sourceRevision: itemRevision(weapon), rating: quality.rating, label: `${label(quality.id)} ${quality.rating}`,
        });
      }
    }
    const shield = qualities.qualities.find((entry) => entry.id === "shield");
    if (shield && (evaluationKind === "combatResponsePermission" || evaluationKind === "combatProtection")) {
      sources.push({
        sourceInstanceId: `quality:${weapon.uuid}:${shield.stableId}`, kind: "weaponQuality",
        role: "selectedResponseWeapon",
        ruleKey: evaluationKind === "combatProtection" ? "weapon.shield.damageAv" : "weapon.shield.rangedDefensePermission",
        actorUuid: actor.uuid, itemUuid: weapon.uuid,
        ...(intent.workflowMessageUuid ? { workflowId: intent.workflowMessageUuid } : {}),
        stableSourceId: shield.stableId, sourceRevision: itemRevision(weapon), rating: shield.rating,
        label: `Shield ${shield.rating}`,
      });
    }
  }

  if (evaluationKind === "check" && intent.maneuverIds?.includes("charge")) {
    if (intent.actionId !== "combat.weaponAttack" || !options.includes("combat.attackMode.melee") || !weapon) throw new Error("RULE_CHARGE_NOT_LEGAL");
    sources.push({
      sourceInstanceId: `maneuver:charge:${actor.uuid}`, kind: "maneuver", role: "selectedManeuver",
      ruleKey: "maneuver.charge.attackHits", actorUuid: actor.uuid,
      stableSourceId: "charge", sourceRevision: `maneuver:charge:1`, rating: 1, label: "Charge",
    });
  }

  if (evaluationKind === "check") {
    for (const adjustment of alchemyCheckAdjustments(actor, options)) {
      if (adjustment.percentDelta) sources.push({
        sourceInstanceId: `alchemy:${adjustment.receiptId}:${adjustment.nodeId}:target`,
        kind: "legacyAdapter", role: "situationalGrant", ruleKey: "grant.situational.checkTarget",
        actorUuid: actor.uuid, stableSourceId: `alchemy:${adjustment.nodeId}:target`,
        sourceRevision: adjustment.receiptId, rating: 1, numericValue: adjustment.percentDelta,
        label: adjustment.label,
      });
      if (adjustment.hitsDelta) sources.push({
        sourceInstanceId: `alchemy:${adjustment.receiptId}:${adjustment.nodeId}:hits`,
        kind: "legacyAdapter", role: "situationalGrant", ruleKey: "grant.situational.checkHits",
        actorUuid: actor.uuid, stableSourceId: `alchemy:${adjustment.nodeId}:hits`,
        sourceRevision: adjustment.receiptId, rating: 1, numericValue: adjustment.hitsDelta,
        label: adjustment.label,
      });
    }
  }

  if (evaluationKind === "check" && intent.actionId === "medical.surgery") {
    const committed = new Set(intent.commitmentIds ?? []);
    const tools = [...actor.items].filter((entry) =>
      entry.system.catalogId === "trapping.surgery-tools"
      && entry.system.inventoryLocation !== "stored"
      && Number(entry.system.quantity ?? 1) > 0
      && ([entry.id, entry.uuid, `break-surgery-tools:${entry.id}`, `medical-tool:${entry.id}:break`]
        .some((id) => committed.has(id))));
    if (committed.size > 0 && tools.length !== 1) throw new Error("SURGERY_TOOLS_COMMITMENT_INVALID");
    const tool = tools[0];
    if (tool) sources.push({
      sourceInstanceId: toolCommitmentId(tool, committed), kind: "inventoryResource",
      role: "committedInventoryResource", ruleKey: "medical.surgeryTools.breakForHit",
      actorUuid: actor.uuid, itemUuid: tool.uuid, stableSourceId: "trapping.surgery-tools",
      sourceRevision: String(tool.system.revision ?? 0), rating: 1, label: "Broken Surgery Tools",
    });
  }

  if (evaluationKind === "check") addGrantSources(
    sources, normalizeSituationalGrantLedger(environment.grantLedger),
    intent, actor, environment.user,
  );

  const revisionMap = new Map<string, {
    documentUuid: string; revisionKind: "actor" | "item"; revision: string;
  }>([[actor.uuid, { documentUuid: actor.uuid, revisionKind: "actor", revision: actorRevision(actor) }]]);
  for (const source of sources) {
    if (!source.itemUuid) continue;
    const prior = revisionMap.get(source.itemUuid);
    if (prior && prior.revision !== source.sourceRevision) throw new Error("RULE_SOURCE_REVISION_CONFLICT");
    revisionMap.set(source.itemUuid, {
      documentUuid: source.itemUuid, revisionKind: "item", revision: source.sourceRevision,
    });
  }
  const sourceRevisions = [...revisionMap.values()];
  const base = {
    schemaVersion: 1 as const, contextId: environment.createId(), builtAt: environment.now(),
    builtByUserId: environment.user.id, actorUuid: actor.uuid,
    ...(intent.skillContextId ? { skillContextId: intent.skillContextId } : {}),
    ...(intent.targetActorUuid ? { targetActorUuid: intent.targetActorUuid } : {}),
    ...(intent.workflowMessageUuid ? { workflowId: intent.workflowMessageUuid, workflowMessageUuid: intent.workflowMessageUuid } : {}),
    actionId: evaluationKind === "combatProtection" ? "combat.damage" as const
      : evaluationKind === "effectReconciliation" ? "effect.reconcile" as const : intent.actionId,
    evaluationKind, options: [...new Set(options)].sort(), sources,
    sourceRevisions, commitmentIds: [...new Set(intent.commitmentIds ?? [])].sort(),
  };
  return freeze({ ...base, contextDigest: ruleContextDigest(base) });
}

export function intentFromLegacyContext(
  context: CheckContext,
  maneuverIds: readonly string[] = [],
  commitmentIds: readonly string[] = [],
): CheckIntentV1 {
  const actionId = actionFromContext(context);
  const normalizedManeuvers = maneuverIds.map((entry) => entry === "lightFoot" ? "dodge" : entry) as NonNullable<CheckIntentV1["maneuverIds"]>;
  return {
    schemaVersion: 1, actorUuid: context.actorUuid, actionId, statId: context.statId,
    ...(context.skillContextId ? { skillContextId: context.skillContextId } : {}),
    ...(context.targetActorUuid ? { targetActorUuid: context.targetActorUuid } : {}),
    ...(context.workflowMessageUuid ? { workflowMessageUuid: context.workflowMessageUuid } : {}),
    ...(context.weaponItemId ? { weaponItemId: context.weaponItemId } : {}),
    ...(normalizedManeuvers.length ? { maneuverIds: normalizedManeuvers } : {}),
    ...(commitmentIds.length ? { commitmentIds } : {}),
    ...(context.tags.length ? { generalTagChoices: context.tags } : {}),
  };
}

function addGrantSources(
  sources: RuleSourceInstanceV1[],
  ledger: SituationalGrantLedgerV1,
  intent: CheckIntentV1,
  actor: FoundryActorDocument,
  user: { id: string; isGM: boolean },
): void {
  for (const grantId of [...new Set(intent.situationalGrantIds ?? [])]) {
    const grant = ledger.grants.find((entry) => entry.grantId === grantId);
    if (!grant || grant.status !== "active" || grant.actorUuid !== actor.uuid || !grant.actionIds.includes(intent.actionId)) {
      throw new Error("SITUATIONAL_GRANT_NOT_APPLICABLE");
    }
    const ownsActor = actor.testUserPermission?.(user as FoundryUser, "OWNER") === true
      || (typeof game !== "undefined" && user.id === game.user.id && actor.isOwner);
    if (!user.isGM && (grant.visibility === "gmOnly" || !ownsActor)) throw new Error("SITUATIONAL_GRANT_NOT_VISIBLE");
    if (grant.targetDelta) sources.push(grantSource(grant, "grant.situational.checkTarget", grant.targetDelta));
    if (grant.hitsDelta) sources.push(grantSource(grant, "grant.situational.checkHits", grant.hitsDelta));
  }
  for (const grant of ledger.grants.filter((entry) =>
    entry.status === "active" && entry.visibility === "gmOnly" && entry.actorUuid === actor.uuid
    && entry.actionIds.includes(intent.actionId))) {
    if (sources.some((entry) => entry.stableSourceId.startsWith(`${grant.grantId}:`))) continue;
    if (grant.targetDelta) sources.push(grantSource(grant, "grant.situational.checkTarget", grant.targetDelta));
    if (grant.hitsDelta) sources.push(grantSource(grant, "grant.situational.checkHits", grant.hitsDelta));
  }
}

function grantSource(
  grant: SituationalModifierGrantV1,
  ruleKey: "grant.situational.checkTarget" | "grant.situational.checkHits",
  numericValue: number,
): RuleSourceInstanceV1 {
  const suffix = ruleKey.endsWith("checkTarget") ? "target" : "hits";
  return {
    sourceInstanceId: `grant:${grant.grantId}:${suffix}`, kind: "situationalGrant",
    role: "situationalGrant", ruleKey, actorUuid: grant.actorUuid,
    stableSourceId: `${grant.grantId}:${suffix}`, sourceRevision: String(grant.revision),
    rating: 1, numericValue, label: grant.label,
  };
}

function optionsFor(intent: CheckIntentV1, actor: FoundryActorDocument): RollOptionId[] {
  const options: RollOptionId[] = [];
  const purpose = purposeFromAction(intent.actionId);
  options.push(`purpose.${purpose}` as RollOptionId);
  if (intent.actionId === "general.ability") for (const tag of intent.generalTagChoices ?? []) options.push(`tag.${tag}` as RollOptionId);
  if (intent.actionId === "combat.weaponAttack") options.push("combat.action.weaponAttack");
  if (intent.actionId === "combat.weaponResponse") options.push("combat.action.weaponResponse", "tag.combat-response");
  if (intent.actionId === "combat.dodge") options.push("combat.action.dodge", "tag.combat-response", "tag.physical", "tag.movement");
  if (intent.actionId.startsWith("medical.")) options.push("tag.mental", "tag.treatment");
  for (const maneuver of intent.maneuverIds ?? []) options.push(`combat.maneuver.${maneuver}` as RollOptionId);
  if (intent.weaponItemId) {
    const weapon = actor.items.get(intent.weaponItemId)
      ?? [...actor.items].find((entry) => entry.uuid === intent.weaponItemId);
    const ranged = weapon?.system.attackMode === "ranged";
    options.push(ranged ? "combat.attackMode.ranged" : "combat.attackMode.melee");
    options.push(ranged ? "tag.ranged" : "tag.melee", "tag.physical");
  }
  if (intent.targetActorUuid) options.push("target.nonMob");
  if (intent.commitmentIds?.length && intent.actionId === "medical.surgery") {
    options.push("resource.surgeryTools.available", "resource.surgeryTools.breakCommitted");
  }
  return options;
}

function validateIntent(actor: FoundryActorDocument, value: CheckIntentV1): CheckIntentV1 {
  if (!value || value.schemaVersion !== 1 || value.actorUuid !== actor.uuid) throw new Error("CHECK_INTENT_ACTOR_MISMATCH");
  const allowedFields = new Set([
    "schemaVersion", "actorUuid", "actionId", "statId", "skillContextId", "targetActorUuid",
    "workflowMessageUuid", "weaponItemId", "maneuverIds", "calledShot",
    "generalTagChoices", "commitmentIds", "situationalGrantIds",
  ]);
  if (Object.keys(value).some((key) => !allowedFields.has(key))) throw new Error("CHECK_INTENT_FIELD_INVALID");
  if (value.calledShot && Object.keys(value.calledShot).some((key) =>
    key !== "generalLocation" && key !== "specificLocationRoll")) {
    throw new Error("CHECK_INTENT_CALLED_SHOT_FIELD_INVALID");
  }
  const actions: CheckActionId[] = [
    "general.ability", "combat.weaponAttack", "combat.weaponResponse", "combat.dodge",
    "initiative", "medical.aid", "medical.surgery", "medical.afterCare",
    "quarrel.side", "mob.routSteel", "mob.routLeadership",
  ];
  if (!actions.includes(value.actionId)) throw new Error("CHECK_INTENT_ACTION_INVALID");
  if (value.skillContextId && (value.actionId !== "general.ability" || !["navigation", "hardship", "research", "trade", "imbibe"].includes(value.skillContextId))) throw new Error("CHECK_INTENT_SKILL_CONTEXT_INVALID");
  for (const list of [value.maneuverIds, value.generalTagChoices, value.commitmentIds, value.situationalGrantIds]) {
    if (list && (list.length > 64 || new Set(list).size !== list.length)) throw new Error("CHECK_INTENT_SELECTIONS_INVALID");
  }
  if (value.actionId !== "general.ability" && value.generalTagChoices?.length) {
    throw new Error("CHECK_INTENT_TAG_INVALID");
  }
  const validTags = new Set(["physical", "mental", "visual", "auditory", "movement", "melee", "ranged", "social", "magick", "treatment", "advanced-surgery", "combat-response"]);
  if (value.generalTagChoices?.some((entry) => !validTags.has(entry))) throw new Error("CHECK_INTENT_TAG_INVALID");
  const attackManeuvers = new Set(["standard", "charge", "calledShot"]);
  const responseManeuvers = new Set(["melee", "dodge", "giveGround", "brace"]);
  if (value.maneuverIds?.some((entry) =>
    value.actionId === "combat.weaponAttack" ? !attackManeuvers.has(entry)
      : value.actionId === "combat.weaponResponse" || value.actionId === "combat.dodge"
        ? !responseManeuvers.has(entry) : true)) throw new Error("CHECK_INTENT_MANEUVER_INVALID");
  if (value.calledShot && (value.actionId !== "combat.weaponAttack" || !value.maneuverIds?.includes("calledShot"))) {
    throw new Error("CHECK_INTENT_CALLED_SHOT_INVALID");
  }
  if (value.maneuverIds?.includes("calledShot") && !value.calledShot) throw new Error("CHECK_INTENT_CALLED_SHOT_REQUIRED");
  if (value.weaponItemId && !["combat.weaponAttack", "combat.weaponResponse"].includes(value.actionId)) {
    throw new Error("CHECK_INTENT_WEAPON_INVALID");
  }
  if (["combat.weaponAttack", "combat.weaponResponse"].includes(value.actionId) && !value.weaponItemId) {
    throw new Error("CHECK_INTENT_WEAPON_REQUIRED");
  }
  if (value.commitmentIds?.length && value.actionId !== "medical.surgery") throw new Error("CHECK_INTENT_COMMITMENT_INVALID");
  if (value.actionId === "medical.surgery" && value.commitmentIds?.length && !value.workflowMessageUuid) {
    throw new Error("CHECK_INTENT_TREATMENT_BINDING_REQUIRED");
  }
  return freeze(structuredClone(value));
}

function actionFromContext(context: CheckContext): CheckActionId {
  if (context.purpose === "combat-initiation") return "combat.weaponAttack";
  if (context.purpose === "combat-response") return context.combatActionId === "dodge" ? "combat.dodge" : "combat.weaponResponse";
  if (context.purpose === "initiative") return "initiative";
  if (context.purpose === "medical-aid") return "medical.aid";
  if (context.purpose === "surgery") return "medical.surgery";
  if (context.purpose === "after-care") return "medical.afterCare";
  if (context.purpose === "quarrel") return "quarrel.side";
  if (context.purpose === "mob-rout-steel") return "mob.routSteel";
  if (context.purpose === "mob-rout-leadership") return "mob.routLeadership";
  return "general.ability";
}
function purposeFromAction(action: CheckActionId): CheckPurpose {
  const map: Record<CheckActionId, CheckPurpose> = {
    "general.ability": "general", "combat.weaponAttack": "combat-initiation",
    "combat.weaponResponse": "combat-response", "combat.dodge": "combat-response",
    initiative: "initiative", "medical.aid": "medical-aid", "medical.surgery": "surgery",
    "medical.afterCare": "after-care", "quarrel.side": "quarrel",
    "mob.routSteel": "mob-rout-steel", "mob.routLeadership": "mob-rout-leadership",
  };
  return map[action];
}
function checkTarget(actor: FoundryActorDocument, statId: CheckIntentV1["statId"]): number {
  if (!statId) throw new Error("CHECK_INTENT_STAT_REQUIRED");
  if (actor.type === "npc" || statId === "score") {
    const value = actor.system.stats?.score;
    if (value === undefined) throw new Error("CHECK_TARGET_MISSING");
    return Number(value);
  }
  const value = actor.system.abilities?.[statId]?.value;
  if (value === undefined) throw new Error("CHECK_TARGET_MISSING");
  return Number(value);
}
function actorRevision(actor: FoundryActorDocument): string {
  return `actor-${stableRuleDigest([actor.uuid, actor.system.conditions ?? [], actor.system.effects ?? null, actor.system.inventory ?? null])}`;
}
function painRevision(actor: FoundryActorDocument): string {
  return `pain-${stableRuleDigest([actor.system.effects?.revision ?? 0, (actor.system.conditions ?? []).filter((entry) => entry.id === "pain")])}`;
}
function itemRevision(item: FoundryItemDocument): string {
  return `item-${stableRuleDigest([item.uuid, item.system.catalogId, item.system.quantity, item.system.inventoryLocation, item.system.equipped, item.system.configurationStatus, item.system.traitIds])}`;
}
function sourceRevision(context: RuleEvaluationContextV1): string {
  return `sources-${stableRuleDigest([context.sourceRevisions, context.sources.map((entry) => [entry.sourceInstanceId, entry.sourceRevision])])}`;
}
function toolCommitmentId(tool: FoundryItemDocument, committed: ReadonlySet<string>): string {
  return [tool.id, tool.uuid, `break-surgery-tools:${tool.id}`, `medical-tool:${tool.id}:break`].find((entry) => committed.has(entry))!;
}
function grantLabel(value: unknown, grantId: string): string {
  return normalizeSituationalGrantLedger(value).grants.find((entry) => entry.grantId === grantId)?.label ?? "Situational grant";
}
function prunePreviewCache(now: number): void {
  for (const [key, value] of previewCache) if (value.expiresAt <= now) previewCache.delete(key);
  while (previewCache.size > 256) previewCache.delete(previewCache.keys().next().value as string);
}
function label(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
