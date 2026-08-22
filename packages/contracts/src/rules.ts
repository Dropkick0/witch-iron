import type {
  ActorCheckStatId,
  CheckOutcome,
  CheckTag,
  CombatAttackManeuver,
  CombatCalledShot,
  CombatResponseManeuver,
} from "./index.ts";

export const RULE_DEFINITION_SCHEMA_VERSION = 1 as const;
export const RULE_EVALUATION_SCHEMA_VERSION = 1 as const;
export const RESOLUTION_RECORD_SCHEMA_VERSION = 1 as const;
export const RULE_REGISTRY_VERSION = "1.8.0" as const;

export const RULE_KEYS = Object.freeze([
  "condition.pain.checkTarget",
  "inventory.overCapacity.checkTarget",
  "condition.pain.helplessThreshold",
  "weapon.accurate.attackHits",
  "weapon.inaccurate.attackHits",
  "weapon.shield.rangedDefensePermission",
  "weapon.shield.damageAv",
  "maneuver.charge.attackHits",
  "medical.surgeryTools.breakForHit",
  "grant.situational.checkTarget",
  "grant.situational.checkHits",
] as const);
export type RuleKey = (typeof RULE_KEYS)[number];

export const RULE_EVALUATION_KINDS = Object.freeze([
  "check",
  "combatResponsePermission",
  "combatProtection",
  "effectReconciliation",
] as const);
export type RuleEvaluationKind = (typeof RULE_EVALUATION_KINDS)[number];

export const RULE_PHASES = Object.freeze([
  "contextValidation",
  "permission",
  "checkTarget",
  "checkSuccessHits",
  "protection",
  "consequence",
  "finalize",
] as const);
export type RulePhase = (typeof RULE_PHASES)[number];

export const RULE_PHASES_BY_KIND = Object.freeze({
  check: Object.freeze(["contextValidation", "checkTarget", "checkSuccessHits", "finalize"] as const),
  combatResponsePermission: Object.freeze(["contextValidation", "permission", "finalize"] as const),
  combatProtection: Object.freeze(["contextValidation", "protection", "finalize"] as const),
  effectReconciliation: Object.freeze(["contextValidation", "consequence", "finalize"] as const),
}) satisfies Readonly<Record<RuleEvaluationKind, readonly RulePhase[]>>;

export type RuleSelectorV1 =
  | { kind: "checkTarget"; field: "percent" }
  | { kind: "checkSuccessHits"; field: "hits" }
  | { kind: "combatPermission"; permission: "meleeDefenseAgainstRanged" }
  | { kind: "combatProtection"; field: "av" }
  | { kind: "conditionConsequence"; conditionId: "helpless"; operation: "ensureMinimum" }
  | { kind: "ruleSuppression"; ruleKey: RuleKey };

export const ROLL_OPTIONS = Object.freeze([
  "purpose.general", "purpose.combat-initiation", "purpose.combat-response",
  "purpose.initiative", "purpose.medical-aid", "purpose.surgery",
  "purpose.after-care", "purpose.quarrel", "purpose.mob-rout-steel",
  "purpose.mob-rout-leadership",
  "tag.physical", "tag.mental", "tag.visual", "tag.auditory",
  "tag.movement", "tag.melee", "tag.ranged", "tag.social",
  "tag.magick", "tag.treatment", "tag.advanced-surgery", "tag.combat-response",
  "combat.action.weaponAttack", "combat.action.weaponResponse", "combat.action.dodge",
  "combat.attackMode.melee", "combat.attackMode.ranged",
  "combat.maneuver.standard", "combat.maneuver.charge", "combat.maneuver.calledShot",
  "combat.maneuver.melee", "combat.maneuver.dodge", "combat.maneuver.giveGround",
  "combat.maneuver.brace",
  "resource.surgeryTools.available", "resource.surgeryTools.breakCommitted",
  "target.mob", "target.nonMob", "workflow.actingAttacker", "workflow.actingDefender",
] as const);
export type RollOptionId = (typeof ROLL_OPTIONS)[number];

export type CheckActionId =
  | "general.ability"
  | "combat.weaponAttack"
  | "combat.weaponResponse"
  | "combat.dodge"
  | "initiative"
  | "medical.aid"
  | "medical.surgery"
  | "medical.afterCare"
  | "quarrel.side"
  | "mob.routSteel"
  | "mob.routLeadership";

export type CheckSkillContextId = "navigation" | "hardship" | "research" | "trade" | "imbibe";

export interface CheckIntentV1 {
  schemaVersion: 1;
  actorUuid: string;
  actionId: CheckActionId;
  statId?: ActorCheckStatId;
  /** Stable semantic Skill context; it carries no Rating until Skills are implemented. */
  skillContextId?: CheckSkillContextId;
  targetActorUuid?: string;
  workflowMessageUuid?: string;
  weaponItemId?: string;
  maneuverIds?: readonly (
    | CombatAttackManeuver
    | Exclude<CombatResponseManeuver, "lightFoot">
  )[];
  calledShot?: Pick<CombatCalledShot, "generalLocation" | "specificLocationRoll">;
  generalTagChoices?: readonly CheckTag[];
  commitmentIds?: readonly string[];
  situationalGrantIds?: readonly string[];
}

export const SITUATIONAL_GRANT_REASON_CODES = Object.freeze([
  "terrain", "visibility", "position", "assistance", "hindrance", "gmRuling",
] as const);
export type SituationalGrantReasonCode = (typeof SITUATIONAL_GRANT_REASON_CODES)[number];
export type SituationalGrantDuration =
  | { kind: "oneUse" }
  | { kind: "persistentUntilRevoked" };

export interface SituationalModifierGrantV1 {
  schemaVersion: 1;
  grantId: string;
  revision: number;
  actorUuid: string;
  actionIds: readonly CheckActionId[];
  targetDelta: number;
  hitsDelta: number;
  label: string;
  reasonCode: SituationalGrantReasonCode;
  note?: string;
  visibility: "affectedOwnersAndGm" | "gmOnly";
  duration: SituationalGrantDuration;
  status: "active" | "consumed" | "revoked";
  issuedByGmUserId: string;
  issuedAt: number;
  consumedByCommandId?: string;
  consumedAt?: number;
  revokedByGmUserId?: string;
  revokedAt?: number;
}

export interface SituationalGrantReceiptV1 {
  receiptId: string;
  commandId: string;
  commandHash: string;
  grantId: string;
  operation: "issued" | "consumed" | "revoked";
  revisionBefore: number;
  revisionAfter: number;
  timestamp: number;
}

export interface SituationalGrantLedgerV1 {
  schemaVersion: 1;
  revision: number;
  grants: readonly SituationalModifierGrantV1[];
  receiptIds: readonly string[];
}

export interface SituationalGrantIssueCommand {
  type: "rules.situationalGrant.issue";
  commandId: string;
  expectedGrantLedgerRevision: number;
  actorUuid: string;
  actionIds: readonly CheckActionId[];
  targetDelta: number;
  hitsDelta: number;
  label: string;
  reasonCode: SituationalGrantReasonCode;
  note?: string;
  visibility: SituationalModifierGrantV1["visibility"];
  duration: SituationalGrantDuration;
}

export interface SituationalGrantRevokeCommand {
  type: "rules.situationalGrant.revoke";
  commandId: string;
  expectedGrantLedgerRevision: number;
  grantId: string;
  expectedGrantRevision: number;
  reasonCode: "mistake" | "situationEnded" | "superseded" | "gmRuling";
  note?: string;
}

export type RuleSourceKind =
  | "condition" | "weaponQuality" | "maneuver" | "inventoryResource"
  | "situationalGrant" | "legacyAdapter";
export const RULE_SOURCE_ROLES = Object.freeze([
  "activeCondition", "selectedAttackWeapon", "selectedResponseWeapon",
  "selectedManeuver", "committedInventoryResource", "situationalGrant",
  "legacyCompatibility",
] as const);
export type RuleSourceRole = (typeof RULE_SOURCE_ROLES)[number];

export interface RuleSourceInstanceV1 {
  sourceInstanceId: string;
  kind: RuleSourceKind;
  role: RuleSourceRole;
  ruleKey: RuleKey;
  actorUuid?: string;
  itemUuid?: string;
  workflowId?: string;
  stableSourceId: string;
  sourceRevision: string;
  rating: number;
  numericValue?: number;
  label: string;
}

export interface RuleSourceRevisionV1 {
  documentUuid: string;
  revisionKind: "actor" | "effect" | "inventory" | "item" | "workflow" | "medical";
  revision: string;
}

export interface RuleEvaluationContextV1 {
  schemaVersion: 1;
  contextId: string;
  builtAt: number;
  builtByUserId: string;
  actorUuid: string;
  skillContextId?: CheckSkillContextId;
  targetActorUuid?: string;
  workflowId?: string;
  workflowMessageUuid?: string;
  actionId: CheckActionId | "combat.damage" | "effect.reconcile";
  evaluationKind: RuleEvaluationKind;
  options: readonly RollOptionId[];
  sources: readonly RuleSourceInstanceV1[];
  sourceRevisions: readonly RuleSourceRevisionV1[];
  commitmentIds: readonly string[];
  contextDigest: string;
}

export type RulePredicateV1 =
  | { op: "always" }
  | { op: "option"; option: RollOptionId }
  | { op: "sourceRole"; role: RuleSourceRole }
  | { op: "sourceRating"; comparison: "eq" | "gte" | "lte"; value: number }
  | { op: "all"; predicates: readonly RulePredicateV1[] }
  | { op: "any"; predicates: readonly RulePredicateV1[] }
  | { op: "not"; predicate: RulePredicateV1 };

export type NumericRuleValueV1 =
  | { kind: "fixed"; value: number }
  | { kind: "sourceRating"; multiplier: 1 | -1 | 10 | -10 }
  | { kind: "sourceNumericValue" };
export type RuleStackingMode =
  | "stack" | "highest" | "lowest" | "exclusive" | "replaceByPriority" | "uniqueBySource";
export const RULE_STACKING_GROUPS = Object.freeze([...RULE_KEYS]);
export type RuleStackingGroup = (typeof RULE_STACKING_GROUPS)[number];
export interface RuleStackingV1 { mode: RuleStackingMode; group: RuleStackingGroup; }

export type DeclaredCostV1 = {
  kind: "destroyInventoryItem";
  resource: "surgeryTools";
  quantity: 1;
  commitment: "deliberate";
  owningDomain: "medical";
};
export type DeclaredConsequenceV1 = {
  kind: "ensureRatedConditionMinimum";
  conditionId: "helpless";
  rating: 1;
  owningDomain: "effects";
};

interface RuleBaseV1 {
  schemaVersion: 1;
  key: RuleKey;
  phase: RulePhase;
  evaluationKind: RuleEvaluationKind;
  priority: number;
  predicate: RulePredicateV1;
  stacking: RuleStackingV1;
}
export type RuleDefinitionV1 =
  | (RuleBaseV1 & {
      kind: "numeric";
      selector:
        | { kind: "checkTarget"; field: "percent" }
        | { kind: "checkSuccessHits"; field: "hits" }
        | { kind: "combatProtection"; field: "av" };
      value: NumericRuleValueV1;
      cost?: DeclaredCostV1;
    })
  | (RuleBaseV1 & {
      kind: "permission";
      selector: { kind: "combatPermission"; permission: "meleeDefenseAgainstRanged" };
      value: "allow";
    })
  | (RuleBaseV1 & {
      kind: "consequence";
      selector: { kind: "conditionConsequence"; conditionId: "helpless"; operation: "ensureMinimum" };
      consequence: DeclaredConsequenceV1;
    })
  | (RuleBaseV1 & {
      kind: "suppression";
      selector: { kind: "ruleSuppression"; ruleKey: RuleKey };
      value: "suppress";
    });

export type RuleTraceState =
  | "applied" | "rejected" | "inapplicable" | "predicate-failed"
  | "suppressed" | "overridden" | "conflicting" | "invalid" | "cost-pending";
export const RULE_TRACE_REASON_CODES = Object.freeze([
  "APPLIED", "SOURCE_REJECTED", "SOURCE_ROLE_MISMATCH", "SOURCE_UUID_MISMATCH",
  "REQUIRED_SOURCE_REJECTED", "EVALUATION_KIND_MISMATCH", "PHASE_MISMATCH",
  "SELECTOR_MISMATCH", "PREDICATE_FALSE", "EXPLICITLY_SUPPRESSED",
  "LOWER_MAGNITUDE", "HIGHER_MAGNITUDE", "LOWER_PRIORITY", "DUPLICATE_SOURCE",
  "EXCLUSIVE_CONFLICT", "REGISTRY_MISMATCH", "UNKNOWN_RULE_KEY", "UNKNOWN_OPTION",
  "INVALID_PREDICATE", "INVALID_VALUE", "INVALID_SOURCE",
  "COST_COMMITMENT_REQUIRED", "COST_RESOURCE_UNAVAILABLE", "LEGACY_SNAPSHOT_PRESERVED",
] as const);
export type RuleTraceReasonCode = (typeof RULE_TRACE_REASON_CODES)[number];

export interface InvalidRuleSourceTraceV1 {
  sourceInstanceId: string;
  kind: "invalid";
  role: "invalid";
  stableSourceId: string;
  sourceRevision: string;
  label: string;
  unknownRuleKeyDigest: string;
}

export interface RuleEvaluationTraceV1 {
  schemaVersion: 1;
  traceId: string;
  ordinal: number;
  ruleKey: RuleKey | "unknown";
  ruleKind: RuleDefinitionV1["kind"] | "unknown";
  phase: RulePhase | "unknown";
  selector: RuleSelectorV1 | { kind: "unknown" };
  source: Readonly<RuleSourceInstanceV1 | InvalidRuleSourceTraceV1>;
  state: RuleTraceState;
  priority: number;
  stackingGroup: RuleStackingGroup;
  predicateResult?: boolean;
  numericContribution?: number;
  permissionContribution?: "allow";
  cost?: Readonly<DeclaredCostV1>;
  consequence?: Readonly<DeclaredConsequenceV1>;
  reasonCode: RuleTraceReasonCode;
  relatedTraceIds: readonly string[];
}

export interface RuleEvaluationResultV1 {
  schemaVersion: 1;
  evaluationId: string;
  registryVersion: "1.8.0";
  contextId: string;
  contextDigest: string;
  evaluationKind: RuleEvaluationKind;
  phasesEvaluated: readonly RulePhase[];
  valid: boolean;
  final: boolean;
  targetDelta: number;
  successHitsDelta: number;
  protectionAv: number;
  permissions: readonly {
    permission: "meleeDefenseAgainstRanged";
    allowed: boolean;
    traceIds: readonly string[];
  }[];
  declaredCosts: readonly {
    costId: string;
    traceId: string;
    state: "pending";
    cost: Readonly<DeclaredCostV1>;
    resourceItemUuid: string;
    resourceRevision: string;
  }[];
  declaredConsequences: readonly {
    consequenceId: string;
    traceId: string;
    state: "declared";
    consequence: Readonly<DeclaredConsequenceV1>;
  }[];
  traces: readonly Readonly<RuleEvaluationTraceV1>[];
}

export interface CheckBuildPreviewV1 {
  schemaVersion: 1;
  previewId: string;
  sourceRevision: string;
  contextDigest: string;
  intent: Readonly<CheckIntentV1>;
  treatmentBinding?: { caseId: string; toolItemUuid: string; toolRevision: string };
  baseTarget: number;
  legalSelections: readonly {
    selectionId: string;
    kind: "modifier" | "maneuver" | "calledShot" | "commitment";
    required: boolean;
    label: string;
  }[];
  evaluation: Readonly<RuleEvaluationResultV1>;
  finalTarget: number;
  provisionalSuccessHitsDelta: number;
}

export interface CheckRollCommandV2 {
  type: "check.rollV2";
  commandId: string;
  previewId: string;
  sourceRevision: string;
  contextDigest: string;
  selectedIds: readonly string[];
  expectedGrantLedgerRevision?: number;
  roll?: number;
  reverse?: boolean;
  luckModifier?: number;
  createChatMessage?: boolean;
}

export const CHECK_CORRECTION_REASON_CODES = Object.freeze([
  "manualRollCorrection", "manualTargetCorrection", "manualHitsCorrection",
  "reverseApplied", "luckApplied", "rerollAuthorized", "resetOriginal", "gmRuling",
] as const);
export type CheckCorrectionReasonCode = (typeof CHECK_CORRECTION_REASON_CODES)[number];
export interface CheckCorrectCommand {
  type: "check.correct";
  commandId: string;
  originalResolutionId: string;
  expectedResolutionRevision: number;
  correction:
    | { kind: "roll"; roll: number }
    | { kind: "targetGrant"; situationalGrantId: string }
    | { kind: "hitsGrant"; situationalGrantId: string }
    | { kind: "reverse"; enabled: boolean }
    | { kind: "luck"; amount: number }
    | { kind: "reroll" };
  reasonCode: CheckCorrectionReasonCode;
  note?: string;
}
export interface CheckResetOriginalCommand {
  type: "check.resetOriginal";
  commandId: string;
  currentResolutionId: string;
  expectedResolutionRevision: number;
  originalResolutionId: string;
  reasonCode: "resetOriginal";
  note?: string;
}

export interface EvaluatedCheckResultV1 {
  result: CheckOutcome;
  evaluationId: string;
}
