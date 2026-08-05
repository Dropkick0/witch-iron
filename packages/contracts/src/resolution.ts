import type {
  CheckActionId,
  RuleEvaluationContextV1,
  RuleEvaluationResultV1,
} from "./rules.ts";
import type {
  CheckOutcome,
  CombatWorkflowStatus,
  DiseaseId,
  HitLocation,
  InjurySeverity,
  WitchIronCommand,
} from "./index.ts";
import type { MedicalCheckOutcome, MedicalProcedureId, TreatmentPhase } from "./medical.ts";

export type ResolutionDomain = "check" | "combat" | "medical" | "inventory" | "effects" | "world";
export type ResolutionLinkRelation =
  | "originated" | "consumed" | "committedCost" | "declaredConsequence"
  | "appliedConsequence" | "compensated" | "recovered" | "inverted"
  | "amended" | "corrected" | "superseded";
export interface ResolutionLinkV1 {
  relation: ResolutionLinkRelation;
  resolutionId: string;
  eventId?: string;
  receiptId?: string;
  documentUuid?: string;
}

export type CheckResolutionInputV1 = {
  kind: "check";
  actorUuid: string;
  actionId: CheckActionId;
  statId?: import("./index.ts").ActorCheckStatId;
  skillContextId?: import("./rules.ts").CheckSkillContextId;
  previewId: string;
  contextDigest: string;
  selectedIds: readonly string[];
  originalRollIntent: "system" | "manual";
  reverse: boolean;
  luckModifier: number;
};
export type CheckResolutionOutputV1 = {
  kind: "check";
  target: number;
  modifiedTarget: number;
  originalRoll: number;
  roll: number;
  reversed: boolean;
  naturalHits: number;
  hits: number;
  outcome: CheckOutcome;
  evaluationId: string;
};
export type CombatResolutionInputV1 = {
  kind: "combat";
  workflowId: string;
  workflowRevision: number;
  actingAttackerActorUuid: string;
  actingDefenderActorUuid: string;
  attackCheckResolutionId: string;
  responseCheckResolutionId?: string;
  protectionEvaluationId?: string;
  finalLocation?: HitLocation;
};
export type CombatResolutionOutputV1 = {
  kind: "combat";
  status: CombatWorkflowStatus;
  availableHits: number;
  finalLocation?: HitLocation;
  finalDamage?: number;
  severity?: InjurySeverity;
  injuryItemUuid?: string;
  blockedByCover: boolean;
};
export type MedicalResolutionInputV1 = {
  kind: "medical";
  caseId: string;
  phase: TreatmentPhase;
  patientActorUuid: string;
  practitionerActorUuid: string;
  injuryItemUuid: string;
  procedureId?: MedicalProcedureId;
  checkResolutionId: string;
  commitmentIds: readonly string[];
};
export type MedicalResolutionOutputV1 = {
  kind: "medical";
  caseId: string;
  phase: TreatmentPhase;
  outcome?: MedicalCheckOutcome;
  targetHits: number;
  netHits?: number;
  failure?: "Permanent" | "Fatal" | DiseaseId;
  createdDiseaseItemUuid?: string;
  committedCostResolutionIds: readonly string[];
};
export type InventoryCostResolutionInputV1 = {
  kind: "inventoryCost";
  actorUuid: string;
  itemUuid: string;
  itemRevision: string;
  costId: string;
  owningResolutionId: string;
  quantity: 1;
};
export type InventoryCostResolutionOutputV1 = {
  kind: "inventoryCost";
  itemUuid: string;
  quantityBefore: number;
  quantityAfter: number;
  itemDeleted: boolean;
  inventoryRevisionAfter: string;
};
export type EffectConsequenceResolutionInputV1 = {
  kind: "effectConsequence";
  actorUuid: string;
  effectRevision: string;
  consequenceId: string;
  owningEvaluationId: string;
  conditionId: "helpless";
  minimumRating: 1;
};
export type EffectConsequenceResolutionOutputV1 = {
  kind: "effectConsequence";
  actorUuid: string;
  contributionId: string;
  action: "created" | "retained" | "removed";
  effectRevisionAfter: string;
};
export const WORLD_RESOLUTION_KINDS = Object.freeze([
  "worldTimeSegment", "needStage", "travelNavigation", "travelShortage",
  "encounterCheck", "terrainChallenge", "stormAction", "stormHarvest",
  "seasonalAction", "seasonTransition",
] as const);
export type WorldResolutionKindV1 = (typeof WORLD_RESOLUTION_KINDS)[number];
export type WorldResolutionInputV1 = {
  kind: WorldResolutionKindV1;
  operation: string;
  stateId: string;
  expectedRevision: number;
  actorUuids: readonly string[];
  providerResolutionIds: readonly string[];
};
export type WorldResolutionOutputV1 = {
  kind: WorldResolutionKindV1;
  stateRevision: number;
  status: string;
  resultCode: string;
  randomRollReceiptIds: readonly string[];
  relatedResolutionIds: readonly string[];
};
export type ResolutionInputSnapshotV1 =
  | CheckResolutionInputV1 | CombatResolutionInputV1 | MedicalResolutionInputV1
  | InventoryCostResolutionInputV1 | EffectConsequenceResolutionInputV1
  | WorldResolutionInputV1;
export type ResolutionOutputSnapshotV1 =
  | CheckResolutionOutputV1 | CombatResolutionOutputV1 | MedicalResolutionOutputV1
  | InventoryCostResolutionOutputV1 | EffectConsequenceResolutionOutputV1
  | WorldResolutionOutputV1;

export const RESOLUTION_AUDIT_REASON_CODES = Object.freeze([
  "userCorrection", "gmCorrection", "resetOriginal", "costCommit",
  "consequenceReconcile", "compensation", "recovery", "inverse", "superseded",
] as const);
export type ResolutionAuditReasonCode = (typeof RESOLUTION_AUDIT_REASON_CODES)[number];
export type ResolutionStatus =
  | "prepared" | "provisional" | "completed" | "compensated"
  | "needsRecovery" | "inverted" | "superseded";

export interface ResolutionRecordV1 {
  schemaVersion: 1;
  resolutionId: string;
  revision: number;
  domain: ResolutionDomain;
  status: ResolutionStatus;
  commandId: string;
  commandType: WitchIronCommand["type"];
  actingUserId: string;
  representedUserId?: string;
  createdAt: number;
  updatedAt: number;
  actorUuids: readonly string[];
  itemUuids: readonly string[];
  workflowId?: string;
  workflowMessageUuid?: string;
  medicalCaseId?: string;
  sourceRevisions: RuleEvaluationContextV1["sourceRevisions"];
  contextDigest?: string;
  evaluation?: Readonly<RuleEvaluationResultV1>;
  inputSnapshot: Readonly<ResolutionInputSnapshotV1>;
  outputSnapshot?: Readonly<ResolutionOutputSnapshotV1>;
  declaredCosts: RuleEvaluationResultV1["declaredCosts"];
  committedCostReceiptIds: readonly string[];
  declaredConsequences: RuleEvaluationResultV1["declaredConsequences"];
  appliedConsequenceReceiptIds: readonly string[];
  eventIds: readonly string[];
  receiptIds: readonly string[];
  links: readonly Readonly<ResolutionLinkV1>[];
  auditReasonCode?: ResolutionAuditReasonCode;
  note?: string;
}

export interface ResolutionIndexLocatorV1 {
  resolutionId: string;
  domain: ResolutionDomain;
  status: ResolutionStatus;
  actorUuids: readonly string[];
  documentUuid: string;
  recordPath:
    | "flags.witch-iron.resolution" | "system.combatWorkflow"
    | "medical.treatmentCase" | "system.inventoryReceipt" | "system.effectReceipt"
    | "campaign.worldResolution";
  updatedAt: number;
  links: readonly Pick<ResolutionLinkV1, "relation" | "resolutionId">[];
}
export interface ResolutionIndexStateV1 {
  schemaVersion: 1;
  revision: number;
  locators: readonly ResolutionIndexLocatorV1[];
}

export const RESOLUTION_INVERSE_REASON_CODES = Object.freeze([
  "notCompleted", "alreadyInverted", "alreadySuperseded", "noRegisteredInverse",
  "sourceRevisionConflict", "dependentResolution", "randomnessNotReversible",
  "costNotReversible", "consequenceNotReversible", "permissionDenied",
  "atomicPrepareFailed",
] as const);
export type ResolutionInverseReasonCode = (typeof RESOLUTION_INVERSE_REASON_CODES)[number];
export type ResolutionInverseEligibilityV1 =
  | { eligible: true; inversePlanId: string; commandTypes: readonly WitchIronCommand["type"][] }
  | { eligible: false; reasonCode: ResolutionInverseReasonCode; blockingResolutionIds: readonly string[] };

export const RESOLUTION_CHANGE_REASON_CODES = Object.freeze([
  "rulesError", "sourceDataError", "manualEntryError", "gmRuling", "resetOriginal", "recovery",
] as const);
export type ResolutionChangeReasonCode = (typeof RESOLUTION_CHANGE_REASON_CODES)[number];

export interface ResolutionInverseExecuteCommand {
  type: "resolution.inverse.execute";
  commandId: string;
  resolutionId: string;
  expectedResolutionRevision: number;
  inversePlanId: string;
  reasonCode: "inverse";
  note?: string;
}
export interface ResolutionAmendCommand {
  type: "resolution.amend";
  commandId: string;
  resolutionId: string;
  expectedResolutionRevision: number;
  amendment:
    | { kind: "linkExistingResolution"; relatedResolutionId: string; relation: ResolutionLinkRelation }
    | { kind: "auditAnnotation"; reasonCode: ResolutionChangeReasonCode; note?: string };
}
export interface ResolutionCorrectCommand {
  type: "resolution.correct";
  commandId: string;
  resolutionId: string;
  expectedResolutionRevision: number;
  replacementResolutionId: string;
  reasonCode: ResolutionChangeReasonCode;
  note?: string;
}

export interface EffectPainConsequenceReconcileCommand {
  type: "effect.painConsequence.reconcile";
  commandId: string;
  actorUuid: string;
  expectedEffectRevision: number;
  aggregatePainRating: number;
  aggregatePainSourceRevision: string;
  evaluationId: string;
  reasonCode: "painChanged" | "migration" | "recovery";
  note?: string;
}
