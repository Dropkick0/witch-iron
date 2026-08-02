import type { DiseaseId, RatedConditionId, WitchIronEvent } from "./index.ts";
import type { ResolutionRecordV1 } from "./resolution.ts";

export const MEDICAL_SCHEMA_VERSION = 2 as const;
export const DISEASE_SCHEMA_VERSION = 1 as const;
export const MEDICAL_PROCEDURE_REGISTRY_VERSION = "1.7.0" as const;
export const DISEASE_REGISTRY_VERSION = "1.7.0" as const;

export type TreatmentKind = "medicalAid" | "standardSurgery" | "advancedSurgery";
export type TreatmentPhase =
  | "proposed" | "awaitingPrimaryCheck" | "primaryResolved" | "awaitingAfterCare"
  | "completed" | "failedPermanent" | "failedFatal" | "cancelled" | "compensated"
  | "needsRecovery" | "needsGmRuling";
export type MedicalCheckOutcome = "victory" | "victoryAtCost" | "failure";

export const MEDICAL_PROCEDURE_IDS = [
  "nasalRealignment", "nasalReconstruction", "eyeReinsertion", "jawboneSetting",
  "jawboneReattachment", "airwayClearance", "cervicalAlignment", "earCanalClearance",
  "innerEarRepair", "brainPressureRelief", "skullMending", "shoulderReconstruction",
  "pelvicBoneMending", "spinalStabilization", "abdominalStitching", "handRebuilding",
  "forearmBoneSetting", "totalArmReconstruction", "footRebuilding", "shinBoneSetting",
  "totalLegReconstruction",
] as const;
export type MedicalProcedureId = (typeof MEDICAL_PROCEDURE_IDS)[number];

export interface MedicalProcedureDefinition {
  id: MedicalProcedureId;
  name: string;
  /** Canonical Injury registry IDs. Display names are never authoritative. */
  canonicalInjuryEntryIds: readonly string[];
  /** Retained only for presentation and independent fixture review. */
  canonicalInjuryNames: readonly string[];
  primaryDifficulty: number;
  failedSurgery: "Permanent" | "Fatal";
  afterCare: string;
  afterCareDifficulty: number;
  failedAfterCareDiseaseId: DiseaseId;
}

export interface MedicalModifierSnapshot {
  extraHands?: boolean;
  trainedTeam?: boolean;
  washed?: boolean;
  sterile?: boolean;
  breakSurgeryTools?: boolean;
  situationalHits?: number;
}

export interface MedicalModifierEvidenceV1 {
  evidenceId: string;
  phase: "surgery" | "afterCare";
  modifier: "extraHands" | "trainedTeam" | "washed" | "sterile";
  type: "actor" | "follower" | "service" | "item" | "scene" | "journal" | "gmAttestation";
  actorUuid?: string;
  recordId?: string;
  itemUuid?: string;
  referenceUuid?: string;
  note?: string;
  proposedByUserId: string;
  confirmedByGmUserId?: string;
}

export interface MedicalToolCommitmentV1 {
  itemUuid: string;
  itemRevision: number;
  use: "required" | "breakForHit";
  committed: boolean;
  committedAt?: number;
}

export interface MedicalCheckResolution {
  receiptUuid: string;
  resolutionId?: string;
  medicalResolutionId?: string;
  committedCostResolutionIds?: readonly string[];
  hits: number;
  netHits: number;
  outcome: MedicalCheckOutcome;
  targetHits: number;
  checkSnapshot: Readonly<Record<string, unknown>>;
  resolvedAt: number;
}

export interface MedicalTreatmentCaseV1 {
  schemaVersion: typeof MEDICAL_SCHEMA_VERSION;
  caseId: string;
  revision: number;
  kind: TreatmentKind;
  phase: TreatmentPhase;
  patientActorUuid: string;
  practitionerActorUuid: string;
  afterCarePractitionerActorUuid?: string;
  injuryItemUuid: string;
  injurySnapshot: Readonly<Record<string, unknown>>;
  patientEffectRevision: number;
  patientInventoryRevision: number;
  practitionerInventoryRevision: number;
  injuryRevision: number;
  procedureId?: MedicalProcedureId;
  targetHits: number;
  afterCareTargetHits?: number;
  modifiers: MedicalModifierSnapshot;
  modifierEvidence: readonly MedicalModifierEvidenceV1[];
  toolCommitments: readonly MedicalToolCommitmentV1[];
  representedUserIds: readonly string[];
  consentUserId?: string;
  proposedByUserId: string;
  primary?: MedicalCheckResolution;
  afterCare?: MedicalCheckResolution;
  stressApplied: number;
  toolItemUuid?: string;
  toolRevision?: number;
  toolBroken?: boolean;
  failure?: "Permanent" | "Fatal" | DiseaseId;
  createdDiseaseItemUuid?: string;
  campaignTimeEventId?: string;
  declaredDuration?: string;
  declaredStartTimestamp?: number;
  declaredEndTimestamp?: number;
  auditNote?: string;
  sameSituationKey: string;
  createdAt: number;
  updatedAt: number;
  eventIds: readonly string[];
  receiptIds: readonly string[];
  events: readonly MedicalEventV1[];
  receipts: readonly MedicalCommandReceiptV1[];
  recovery?: Readonly<Record<string, unknown>>;
  resolutionRecords?: readonly Readonly<ResolutionRecordV1>[];
}

export type DiseaseState = "active" | "broken" | "cured" | "needsGmRuling";
export type DiseaseSymptomKind = "condition" | "deprivation";
export interface DiseaseSymptomDefinition {
  id: string;
  everyNegativeHits: number;
  kind: DiseaseSymptomKind;
  conditionId?: RatedConditionId;
  rating?: number;
  deprivation?: "sleep" | "water";
  days?: number;
  duration: "untilDiseaseBreak" | "fixed";
}
export interface DiseaseDefinition {
  id: DiseaseId;
  name: string;
  baselineHits: number;
  cause: string;
  treatment: string;
  symptoms: readonly DiseaseSymptomDefinition[];
}

export interface DiseaseNightResolutionV1 {
  nightId: string;
  checkReceiptUuid: string;
  outcome: MedicalCheckOutcome;
  netHits: number;
  hitsBefore: number;
  hitsAfter: number;
  treatmentConsumed: boolean;
  generatedSymptoms: readonly DiseaseSymptomApplicationV1[];
  suppressedSymptoms: readonly DiseaseSymptomApplicationV1[];
  appliedSymptoms: readonly DiseaseSymptomApplicationV1[];
  suppressedSymptomIds: readonly string[];
  contributionIds: readonly string[];
  temporaryDeprivations: readonly TemporaryDeprivationEffectV1[];
  resolvedAt: number;
}

export interface DiseaseSymptomApplicationV1 {
  applicationId: string;
  symptomId: string;
  ordinal: number;
  kind: DiseaseSymptomKind;
  conditionId?: RatedConditionId;
  rating?: number;
  deprivation?: "sleep" | "water";
  durationDays?: number;
}

export interface TemporaryDeprivationEffectV1 {
  effectId: string;
  type: "sleep" | "water";
  durationDays: number;
  sourceDiseaseItemUuid: string;
  sourceNightId: string;
  startsAt?: number;
  expiresAt?: number;
  status: "active" | "expired" | "needsClockResolution";
}

export interface DiseaseDataV1 {
  schemaVersion: typeof DISEASE_SCHEMA_VERSION;
  diseaseId: DiseaseId;
  registryVersion: typeof DISEASE_REGISTRY_VERSION;
  state: DiseaseState;
  baselineHits: number;
  currentHits: number;
  nextNightId?: string;
  lastNightId?: string;
  source: Readonly<Record<string, unknown>>;
  sourceLinks: readonly Readonly<Record<string, unknown>>[];
  treatment?: { appliedByActorUuid: string; itemUuid?: string; appliedAt: number; appliesToNightId: string };
  nightlyHistory: readonly DiseaseNightResolutionV1[];
  symptomContributionIds: readonly string[];
  temporaryDeprivations: readonly TemporaryDeprivationEffectV1[];
  exposureReceipts: readonly string[];
  revision: number;
  receipts: readonly MedicalCommandReceiptV1[];
  legacy?: Readonly<Record<string, unknown>>;
}

export interface MedicalEventV1 {
  eventId: string;
  type: string;
  timestamp: number;
  revisionBefore: number;
  revisionAfter: number;
  actingUserId: string;
  caseId?: string;
  actorUuids: readonly string[];
  payload: Readonly<Record<string, unknown>>;
}
export interface MedicalCommandReceiptV1 {
  receiptId: string;
  commandId: string;
  commandHash: string;
  status: "prepared" | "completed" | "compensated";
  revisionBefore: number;
  resultingRevision?: number;
  preparedAt: number;
  completedAt?: number;
  eventIds: readonly string[];
  request?: Readonly<Record<string, unknown>>;
  recoverySnapshot?: Readonly<{
    actorUuids: readonly string[];
    itemUuids: readonly string[];
    stepIds: readonly string[];
    documents: readonly Readonly<{
      actorUuid: string;
      system: unknown;
      flags: unknown;
      items: readonly Readonly<Record<string, unknown>>[];
    }>[];
  }>;
  result?: Readonly<Record<string, unknown>>;
  compensationResult?: Readonly<{
    restored: boolean;
    completedSteps: readonly string[];
    failedSteps: readonly string[];
    pendingSteps: readonly string[];
    error: string;
  }>;
}
export interface MedicalWorldStateV1 {
  schemaVersion: typeof MEDICAL_SCHEMA_VERSION;
  revision: number;
  treatmentCases: readonly MedicalTreatmentCaseV1[];
  nightlyResolutions: readonly { actorUuid: string; diseaseItemUuid: string; nightId: string; eventId: string }[];
  actorRoundResolutions: readonly { actorUuid: string; actorTurnId: string; eventId: string }[];
  restResolutions: readonly { actorUuid: string; nightId: string; eventId: string }[];
  traumaRecoveryProposals: readonly TraumaRecoveryProposalV1[];
  events: readonly MedicalEventV1[];
  receipts: readonly MedicalCommandReceiptV1[];
  migrationWarnings: readonly string[];
}

export interface TraumaRecoveryProposalV1 {
  proposalId: string;
  actorUuid: string;
  sourceContributionId?: string;
  proposedByUserId: string;
  proposedAt: number;
  state: "pending" | "completed" | "cancelled";
  recoveryId?: string;
  d6Result?: number;
  futureSeasonalActionId?: string;
}

export interface MedicalActorRevisionExpectation {
  actorUuid: string;
  effectRevision: number;
  inventoryRevision: number;
}
export interface MedicalItemRevisionExpectation { itemUuid: string; revision: number; }
interface MedicalCommandBase {
  commandId: string;
  expectedMedicalRevision: number;
  expectedActorRevisions?: readonly MedicalActorRevisionExpectation[];
  expectedItemRevisions?: readonly MedicalItemRevisionExpectation[];
}
export interface MedicalTreatmentProposeCommand extends MedicalCommandBase {
  type: "medical.treatment.propose"; caseId: string; kind: TreatmentKind;
  patientActorUuid: string; practitionerActorUuid: string; injuryItemUuid: string;
  procedureId?: MedicalProcedureId; modifiers?: MedicalModifierSnapshot;
  modifierEvidence?: readonly MedicalModifierEvidenceV1[];
  consentUserId?: string;
  declaredDuration?: string;
  declaredStartTimestamp?: number;
  declaredEndTimestamp?: number;
  campaignTimeEventId?: string;
  auditNote?: string;
}
export interface MedicalTreatmentCancelCommand extends MedicalCommandBase { type: "medical.treatment.cancel"; caseId: string; reason?: string; }
export interface MedicalTreatmentPrimaryResolveCommand extends MedicalCommandBase { type: "medical.treatment.primary.resolve"; caseId: string; checkReceiptUuid: string; }
export interface MedicalTreatmentAfterCareResolveCommand extends MedicalCommandBase {
  type: "medical.treatment.afterCare.resolve"; caseId: string; checkReceiptUuid: string; practitionerActorUuid?: string;
}
export interface MedicalTreatmentGmAttestCommand extends MedicalCommandBase { type: "medical.treatment.gmAttest"; caseId: string; decision: "approve" | "permanent" | "fatal"; reason: string; }
export interface MedicalTreatmentGmCorrectCommand extends MedicalCommandBase { type: "medical.treatment.gmCorrect"; caseId: string; phase: TreatmentPhase; reason: string; }
export interface MedicalTreatmentRecoverCommand extends MedicalCommandBase {
  type: "medical.treatment.recover"; caseId: string; failedCommandId: string; reason: string;
}
export interface MedicalConditionCareCommand extends MedicalCommandBase {
  type: "medical.condition.care"; actorUuid: string; conditionId: RatedConditionId; amount?: number;
  checkReceiptUuid?: string; toolItemUuid?: string; intervalId?: string; sourceContributionId?: string;
}
export interface MedicalDiseaseApplyTreatmentCommand extends MedicalCommandBase {
  type: "medical.disease.applyTreatment"; patientActorUuid: string; practitionerActorUuid: string;
  diseaseItemUuid: string; nightId: string; itemUuid?: string;
  gmAttestation?: { reason: string; referenceUuid?: string };
}
export interface MedicalDiseaseResolveNightCommand extends MedicalCommandBase {
  type: "medical.disease.resolveNight"; patientActorUuid: string; diseaseItemUuid: string; nightId: string; checkReceiptUuid: string;
}
export interface MedicalDiseaseResolveExposureCommand extends MedicalCommandBase {
  type: "medical.disease.resolveExposure"; sourceActorUuid: string; diseaseItemUuid: string; exposureId: string; nightId: string;
  targets: readonly { actorUuid: string; checkReceiptUuid: string }[];
}
export interface MedicalDiseaseGmCorrectCommand extends MedicalCommandBase {
  type: "medical.disease.gmCorrect"; actorUuid: string; diseaseItemUuid: string; currentHits: number; state: DiseaseState; reason: string;
}
export interface MedicalDeprivationResolveDayCommand extends MedicalCommandBase {
  type: "medical.deprivation.resolveDay"; actorUuid: string; diseaseItemUuid: string;
  effectId: string; reason: string; campaignTimeEventId?: string;
}
export interface MedicalRestResolveCommand extends MedicalCommandBase {
  type: "medical.rest.resolve"; actorUuid: string; nightId: string;
  quality?: "good" | "poor" | "interrupted"; evidence?: readonly { type: string; referenceUuid?: string; note?: string }[];
}
export interface MedicalTraumaRecoverCommand extends MedicalCommandBase {
  type: "medical.trauma.recover"; actorUuid: string; recoveryId: string; amount: number;
  proposalId?: string; sourceContributionId?: string; futureSeasonalActionId?: string;
}
export interface MedicalTraumaProposeCommand extends MedicalCommandBase {
  type: "medical.trauma.propose"; actorUuid: string; proposalId: string; sourceContributionId?: string;
}
export interface MedicalActorRoundResolveCommand extends MedicalCommandBase {
  type: "medical.actorRound.resolve"; actorUuid: string; actorTurnId: string; mortalityRoll: number;
  mortalityRollReceiptUuid?: string; checkReceiptUuid?: string;
}

export type MedicalCommand =
  | MedicalTreatmentProposeCommand | MedicalTreatmentCancelCommand | MedicalTreatmentPrimaryResolveCommand
  | MedicalTreatmentAfterCareResolveCommand | MedicalTreatmentGmAttestCommand | MedicalTreatmentGmCorrectCommand
  | MedicalTreatmentRecoverCommand | MedicalConditionCareCommand | MedicalDiseaseApplyTreatmentCommand
  | MedicalDiseaseResolveNightCommand | MedicalDiseaseResolveExposureCommand | MedicalDiseaseGmCorrectCommand
  | MedicalDeprivationResolveDayCommand | MedicalRestResolveCommand | MedicalTraumaProposeCommand
  | MedicalTraumaRecoverCommand | MedicalActorRoundResolveCommand;

export interface MedicalActorProfile {
  actorUuid: string;
  medicalRevision: number;
  effectRevision: number;
  inventoryRevision: number;
  injuries: readonly Readonly<Record<string, unknown>>[];
  historicalInjuries: readonly Readonly<Record<string, unknown>>[];
  diseases: readonly Readonly<Record<string, unknown>>[];
  historicalDiseases: readonly Readonly<Record<string, unknown>>[];
  conditions: readonly Readonly<{ id: RatedConditionId; rating: number }>[];
  activeTreatmentCases: readonly MedicalTreatmentCaseV1[];
  mortalityTotal: number;
  legalActions: readonly string[];
}

export interface WitchIronMedicalApiV1 {
  procedures: { list(): readonly MedicalProcedureDefinition[]; get(id: string): MedicalProcedureDefinition | undefined };
  diseases: { list(): readonly DiseaseDefinition[]; get(id: string): DiseaseDefinition | undefined };
  getActorProfile(actorUuid: string): Promise<Readonly<MedicalActorProfile>>;
  getCase(caseId: string): Promise<Readonly<MedicalTreatmentCaseV1> | undefined>;
  listCases(actorUuid?: string): Promise<readonly Readonly<MedicalTreatmentCaseV1>[]>;
  getLegalActions(actorUuid: string): Promise<readonly string[]>;
  previewTreatment(command: MedicalTreatmentProposeCommand): Promise<Readonly<Record<string, unknown>>>;
  previewConditionCare(actorUuid: string, conditionId: RatedConditionId, sourceContributionId?: string): Promise<Readonly<Record<string, unknown>>>;
  getRecoveryState(actorUuid: string): Promise<Readonly<Record<string, unknown>>>;
  publicEvents(actorUuid?: string): Promise<readonly WitchIronEvent[]>;
}
