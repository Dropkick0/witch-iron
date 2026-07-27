import {
  DISEASE_REGISTRY_VERSION,
  DISEASE_SCHEMA_VERSION,
  MEDICAL_SCHEMA_VERSION,
  type DiseaseDataV1,
  type DiseaseId,
  type MedicalActorProfile,
  type MedicalTreatmentCaseV1,
  type MedicalWorldStateV1,
} from "@witch-iron/contracts";
import { CANONICAL_INJURY_REGISTRY, DISEASES } from "@witch-iron/rules";

export const MEDICAL_SETTING = "medicalState";

export function defaultMedicalState(): MedicalWorldStateV1 {
  return {
    schemaVersion: MEDICAL_SCHEMA_VERSION, revision: 0, treatmentCases: [],
    nightlyResolutions: [], actorRoundResolutions: [], restResolutions: [],
    traumaRecoveryProposals: [],
    events: [], receipts: [], migrationWarnings: [],
  };
}

export function normalizeMedicalState(value: unknown): MedicalWorldStateV1 {
  const source = value && typeof value === "object" ? value as Partial<MedicalWorldStateV1> : {};
  return {
    schemaVersion: MEDICAL_SCHEMA_VERSION,
    revision: integer(source.revision),
    treatmentCases: array<MedicalTreatmentCaseV1>(source.treatmentCases).map((entry) => ({
      ...entry,
      receipts: compactMedicalReceipts(entry.receipts),
    })),
    nightlyResolutions: array(source.nightlyResolutions),
    actorRoundResolutions: array(source.actorRoundResolutions),
    restResolutions: array(source.restResolutions),
    traumaRecoveryProposals: array(source.traumaRecoveryProposals),
    events: array(source.events),
    receipts: compactMedicalReceipts(source.receipts),
    migrationWarnings: Array.isArray(source.migrationWarnings) ? source.migrationWarnings.filter((v): v is string => typeof v === "string") : [],
  };
}

function compactMedicalReceipts(value: unknown): any[] {
  return array<any>(value).map((entry) => {
    if (!entry || typeof entry !== "object") return entry;
    if (entry.status === "completed" && "recoverySnapshot" in entry) {
      const { recoverySnapshot: _discardedCompletedSnapshot, ...receipt } = entry;
      return receipt;
    }
    if (!entry.recoverySnapshot || typeof entry.recoverySnapshot !== "object") return entry;
    return { ...entry, recoverySnapshot: compactMedicalRecoverySnapshot(entry.recoverySnapshot) };
  });
}

export function compactMedicalRecoverySnapshot(value: unknown): any {
  const source = value as any;
  if (!source || typeof source !== "object" || !Array.isArray(source.documents)) return source;
  return {
    ...source,
    documents: source.documents.map((document: any) => {
      if (!document || typeof document !== "object" || !Array.isArray(document.items)) return document;
      return {
        ...document,
        items: document.items.map((item: any) => {
          if (!item || typeof item !== "object" || item.type !== "disease"
            || !item.system || typeof item.system !== "object") return item;
          return {
            ...item,
            system: { ...item.system, receipts: compactMedicalReceipts(item.system.receipts) },
          };
        }),
      };
    }),
  };
}

export function registerMedicalState(): void {
  game.settings.register("witch-iron", MEDICAL_SETTING, {
    name: "Witch Iron Medical Ledger", scope: "world", config: false,
    type: Object, default: defaultMedicalState(),
  });
}

export function defaultDiseaseData(diseaseId: DiseaseId, source: Readonly<Record<string, unknown>> = {}): DiseaseDataV1 {
  const definition = DISEASES.find((entry) => entry.id === diseaseId);
  if (!definition) throw new Error(`Unknown canonical Disease: ${diseaseId}`);
  return {
    schemaVersion: DISEASE_SCHEMA_VERSION, diseaseId, registryVersion: DISEASE_REGISTRY_VERSION,
    state: "active", baselineHits: definition.baselineHits, currentHits: definition.baselineHits,
    source: structuredClone(source), sourceLinks: [], nightlyHistory: [], symptomContributionIds: [],
    temporaryDeprivations: [],
    exposureReceipts: [], revision: 0, receipts: [],
  };
}

export function normalizeDiseaseData(value: unknown): DiseaseDataV1 | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Partial<DiseaseDataV1>;
  const definition = DISEASES.find((entry) => entry.id === source.diseaseId);
  if (!definition) return undefined;
  return {
    ...defaultDiseaseData(definition.id, record(source.source)),
    ...structuredClone(source),
    schemaVersion: DISEASE_SCHEMA_VERSION,
    registryVersion: DISEASE_REGISTRY_VERSION,
    baselineHits: integer(source.baselineHits) || definition.baselineHits,
    currentHits: source.currentHits === undefined ? definition.baselineHits : integer(source.currentHits),
    nightlyHistory: array(source.nightlyHistory),
    sourceLinks: array(source.sourceLinks),
    symptomContributionIds: strings(source.symptomContributionIds),
    temporaryDeprivations: array(source.temporaryDeprivations),
    exposureReceipts: strings(source.exposureReceipts),
    revision: integer(source.revision),
    receipts: compactMedicalReceipts(source.receipts),
  };
}

export function visibleTreatmentCases(
  state: MedicalWorldStateV1, actorUuids: readonly string[], user: { isGM: boolean },
): readonly MedicalTreatmentCaseV1[] {
  return state.treatmentCases.filter((entry) => user.isGM
    || actorUuids.includes(entry.patientActorUuid) || actorUuids.includes(entry.practitionerActorUuid));
}

export function buildMedicalActorProfile(
  actor: FoundryActorDocument, state: MedicalWorldStateV1, user: { id: string; isGM: boolean },
): MedicalActorProfile {
  const owner = user.isGM || actor.testUserPermission?.(user as any, "OWNER") === true;
  const items = actorItems(actor);
  const allDiseases = items.filter((item) => item.type === "disease").map((item) => ({
    itemId: item.id, itemUuid: item.uuid, name: item.name, ...structuredClone(item.system),
  }));
  const diseases = allDiseases.filter((item: any) => item.state === "active" || item.state === "needsGmRuling");
  const historicalDiseases = allDiseases.filter((item: any) => item.state === "broken" || item.state === "cured");
  const allInjuries = items.filter((item) => item.type === "injury").map((item) => {
    const canonical = CANONICAL_INJURY_REGISTRY.find((entry) => entry.id === item.system.canonicalEntryId);
    const treatment = canonical?.treatment;
    const legalTreatmentKinds = [
      ...(treatment?.requirement === "medicalAid" || treatment?.medicalAidEligible ? ["medicalAid"] : []),
      ...(treatment?.requirement === "surgery" ? ["standardSurgery"] : []),
      ...(treatment?.requirement === "surgery" && treatment.procedureId !== "genericSurgery" ? ["advancedSurgery"] : []),
    ];
    const treatmentCase = [...state.treatmentCases].reverse().find((entry) => entry.injuryItemUuid === item.uuid);
    return {
      itemId: item.id, itemUuid: item.uuid, name: item.name, ...structuredClone(item.system),
      canonicalTreatment: treatment ? structuredClone(treatment) : undefined,
      legalTreatmentKinds,
      canMedicalAid: legalTreatmentKinds.includes("medicalAid"),
      canStandardSurgery: legalTreatmentKinds.includes("standardSurgery"),
      canAdvancedSurgery: legalTreatmentKinds.includes("advancedSurgery"),
      treatmentPhase: treatmentCase?.phase,
      treatmentProviderActorUuid: treatmentCase?.afterCarePractitionerActorUuid ?? treatmentCase?.practitionerActorUuid,
      treatmentCaseId: treatmentCase?.caseId,
    };
  });
  const injuries = allInjuries.filter((item: any) => item.active !== false && item.treated !== true);
  const historicalInjuries = allInjuries.filter((item: any) => item.active === false || item.treated === true);
  const mortalityTotal = (actor.system.conditions ?? [])
    .filter((entry: any) => ["aflame", "bleed", "poison"].includes(entry.id))
    .reduce((sum: number, entry: any) => sum + integer(entry.rating), 0);
  return freeze({
    actorUuid: actor.uuid, medicalRevision: state.revision,
    effectRevision: integer(actor.system.effects?.revision), inventoryRevision: integer(actor.system.inventory?.revision),
    injuries, historicalInjuries, diseases, historicalDiseases,
    conditions: (actor.system.conditions ?? []).map((entry: any) => ({
      ...structuredClone(entry),
      canCare: ["aflame", "bleed", "poison", "blind", "deaf", "pain", "fatigue", "entangle", "helpless", "stun"].includes(entry.id),
      canRecoverTrauma: entry.id === "trauma",
    })),
    activeTreatmentCases: state.treatmentCases.filter((entry) =>
      entry.patientActorUuid === actor.uuid && !["completed", "cancelled"].includes(entry.phase)),
    mortalityTotal,
    legalActions: owner ? [
      "medical.treatment.propose", "medical.condition.care", "medical.disease.applyTreatment",
      "medical.rest.resolve", "medical.trauma.propose",
      ...(user.isGM && allDiseases.some((item: any) =>
        item.temporaryDeprivations?.some((entry: any) => entry.status === "needsClockResolution"))
        ? ["medical.deprivation.resolveDay"] : []),
    ] : [],
  });
}

function actorItems(actor: FoundryActorDocument): FoundryItemDocument[] {
  return [...actor.items].map((value) => (Array.isArray(value) ? value[1] : value) as FoundryItemDocument);
}
function integer(value: unknown): number { const number = Number(value); return Number.isSafeInteger(number) && number >= 0 ? number : 0; }
function array<T>(value: unknown): T[] { return Array.isArray(value) ? structuredClone(value) : []; }
function strings(value: unknown): string[] { return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []; }
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" ? structuredClone(value as Record<string, unknown>) : {}; }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
