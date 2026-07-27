import {
  type DiseaseDefinition,
  type DiseaseId,
  type MedicalCheckOutcome,
  type MedicalProcedureDefinition,
} from "@witch-iron/contracts";
import { CANONICAL_INJURY_REGISTRY } from "./injury-registry.ts";

const procedure = (
  id: MedicalProcedureDefinition["id"], name: string, injury: string,
  primaryDifficulty: number, failedSurgery: "Permanent" | "Fatal",
  afterCare: string, afterCareDifficulty: number, failedAfterCareDiseaseId: DiseaseId,
): MedicalProcedureDefinition => ({
  id, name,
  canonicalInjuryEntryIds: CANONICAL_INJURY_REGISTRY
    .filter((entry) => entry.treatment.procedureId === id)
    .map((entry) => entry.id),
  canonicalInjuryNames: [injury], primaryDifficulty, failedSurgery,
  afterCare, afterCareDifficulty, failedAfterCareDiseaseId,
});

export const MEDICAL_PROCEDURES: readonly MedicalProcedureDefinition[] = freeze([
  procedure("nasalRealignment", "Nasal Realignment", "Bent & Broken Nose", 2, "Permanent", "Clean Up", 1, "trench-bite"),
  procedure("nasalReconstruction", "Nasal Reconstruction", "Mangled Nose", 4, "Permanent", "Close Up", 2, "corpseblight"),
  procedure("eyeReinsertion", "Eye Reinsertion", "Popped Out Eye", 6, "Permanent", "Clean Up", 3, "consumption"),
  procedure("jawboneSetting", "Jawbone Setting", "Broken Jaw", 2, "Permanent", "Clean Up", 1, "trench-bite"),
  procedure("jawboneReattachment", "Jawbone Reattachment", "Detached Jaw", 4, "Permanent", "Clean Up", 2, "corpseblight"),
  procedure("airwayClearance", "Airway Clearance", "Larynx Shut", 2, "Fatal", "Close Up", 1, "trench-bite"),
  procedure("cervicalAlignment", "Cervical Alignment", "Broken Neck", 4, "Fatal", "Clean Up", 2, "corpseblight"),
  procedure("earCanalClearance", "Ear Canal Clearance", "Tinnitus", 2, "Permanent", "Clean Up", 1, "trench-bite"),
  procedure("innerEarRepair", "Inner Ear Repair", "Hearing Loss", 4, "Permanent", "Clean Up", 2, "corpseblight"),
  procedure("brainPressureRelief", "Brain Pressure Relief", "Brain Damage", 6, "Fatal", "Clean Up", 3, "consumption"),
  procedure("skullMending", "Skull Mending", "Skull Fracture", 6, "Fatal", "Close Up", 3, "consumption"),
  procedure("shoulderReconstruction", "Shoulder Reconstruction", "Shattered Shoulder", 4, "Permanent", "Close Up", 2, "corpseblight"),
  procedure("pelvicBoneMending", "Pelvic Bone Mending", "Shattered Pelvis", 6, "Permanent", "Close Up", 3, "consumption"),
  procedure("spinalStabilization", "Spinal Stabilization", "Severed Spine", 6, "Fatal", "Close Up", 3, "consumption"),
  procedure("abdominalStitching", "Abdominal Stitching", "Ripped Abs", 2, "Permanent", "Close Up", 1, "trench-bite"),
  procedure("handRebuilding", "Hand Rebuilding", "Mangled Hand", 2, "Permanent", "Close Up", 1, "trench-bite"),
  procedure("forearmBoneSetting", "Forearm Bone Setting", "Rent Forearm", 4, "Permanent", "Clean Up", 2, "corpseblight"),
  procedure("totalArmReconstruction", "Total Arm Reconstruction", "Maimed Arm", 6, "Permanent", "Close Up", 3, "consumption"),
  procedure("footRebuilding", "Foot Rebuilding", "Mangled Foot", 2, "Permanent", "Close Up", 1, "trench-bite"),
  procedure("shinBoneSetting", "Shin Bone Setting", "Mutilated Shin", 4, "Permanent", "Clean Up", 2, "corpseblight"),
  procedure("totalLegReconstruction", "Total Leg Reconstruction", "Maimed Thigh", 6, "Permanent", "Close Up", 3, "consumption"),
]);

const symptom = (
  id: string, everyNegativeHits: number, conditionId: any, rating: number,
  duration: "untilDiseaseBreak" | "fixed" = "fixed",
) => ({ id, everyNegativeHits, kind: "condition" as const, conditionId, rating, duration });
const deprivation = (id: string, everyNegativeHits: number, need: "sleep" | "water") =>
  ({ id, everyNegativeHits, kind: "deprivation" as const, deprivation: need, days: 1, duration: "fixed" as const });

export const DISEASES: readonly DiseaseDefinition[] = freeze([
  { id: "trench-bite", name: "Trench Bite", baselineHits: 2, cause: "Lice-infested bedding or unclean camps.", treatment: "Bear-skin blanket",
    symptoms: [deprivation("sleep-deprived", 1, "sleep")] },
  { id: "corpseblight", name: "Corpseblight", baselineHits: 4, cause: "Touch of the infected or cursed corpses.", treatment: "Crushed-beetle and honey salve",
    symptoms: [symptom("infect", 2, "infect", 1), symptom("fatigue", 1, "fatigue", 1, "untilDiseaseBreak")] },
  { id: "consumption", name: "Consumption", baselineHits: 6, cause: "Miasma of rotting graves.", treatment: "Bitter liquid diet of boiled tree bark and spirits",
    symptoms: [symptom("poison", 2, "poison", 1), symptom("pain", 1, "pain", 1, "untilDiseaseBreak")] },
  { id: "gravelhack", name: "Gravelhack", baselineHits: 2, cause: "Stagnant marsh or smoky-hearth air.", treatment: "Salt-water gargle while standing on one foot",
    symptoms: [symptom("infect", 2, "infect", 1), symptom("fatigue", 1, "fatigue", 1, "untilDiseaseBreak")] },
  { id: "dysentery", name: "Dysentery", baselineHits: 4, cause: "Foul water or spoiled food.", treatment: "Raw flour, one cup each hour",
    symptoms: [deprivation("water-deprived", 2, "water"), symptom("infect", 1, "infect", 2)] },
  { id: "rotfever", name: "Rotfever", baselineHits: 6, cause: "Vermin and tainted air.", treatment: "Herb-and-spice beak mask",
    symptoms: [symptom("poison", 2, "poison", 1), symptom("infect", 1, "infect", 3)] },
]);

export interface DiseaseNightPreview {
  hitsAfter: number;
  broken: boolean;
  symptoms: readonly { symptomId: string; applications: number; suppressed: number; applied: number }[];
  orderedApplications: readonly {
    applicationId: string;
    symptomId: string;
    ordinal: number;
    suppressed: boolean;
  }[];
  treatmentConsumed: boolean;
}

export function resolveDiseaseNight(
  disease: DiseaseDefinition, currentHits: number, outcome: MedicalCheckOutcome,
  netHits: number, treatmentApplied = false,
): DiseaseNightPreview {
  if (!Number.isInteger(currentHits) || currentHits < 0) throw new Error("Disease Hits must be a non-negative integer.");
  if (!Number.isInteger(netHits)) throw new Error("Net Hits must be an integer.");
  if (outcome === "victory") {
    const hitsAfter = Math.max(0, currentHits - 2);
    return freeze({ hitsAfter, broken: hitsAfter === 0, symptoms: [], orderedApplications: [], treatmentConsumed: treatmentApplied });
  }
  if (outcome === "victoryAtCost") return freeze({
    hitsAfter: currentHits, broken: currentHits === 0, symptoms: [], orderedApplications: [], treatmentConsumed: treatmentApplied,
  });
  const magnitude = Math.abs(Math.min(0, netHits));
  let remainingSuppressions = treatmentApplied ? 2 : 0;
  const symptoms = disease.symptoms.map((entry) => {
    const applications = Math.floor(magnitude / entry.everyNegativeHits);
    const suppressed = Math.min(applications, remainingSuppressions);
    remainingSuppressions -= suppressed;
    return { symptomId: entry.id, applications, suppressed, applied: applications - suppressed };
  });
  let ordinal = 0;
  const orderedApplications = symptoms.flatMap((result) =>
    Array.from({ length: result.applications }, (_unused, index) => ({
      applicationId: `${result.symptomId}:${++ordinal}`,
      symptomId: result.symptomId,
      ordinal,
      suppressed: index < result.suppressed,
    })));
  return freeze({ hitsAfter: currentHits + 2, broken: false, symptoms, orderedApplications, treatmentConsumed: treatmentApplied });
}

export function medicalDifficulty(base: number, modifiers: {
  extraHands?: boolean; trainedTeam?: boolean; washed?: boolean; sterile?: boolean;
}, phase: "surgery" | "afterCare" | "all" = "all"): number {
  const help = phase === "afterCare" ? 0 : modifiers.trainedTeam ? 2 : modifiers.extraHands ? 1 : 0;
  const cleanliness = phase === "surgery" ? 0 : modifiers.sterile ? 2 : modifiers.washed ? 1 : 0;
  return Math.max(0, base - help - cleanliness);
}

export function medicalAidDifficulty(severity: number): number {
  if (!Number.isInteger(severity) || severity < 0) throw new Error("Injury Severity must be a non-negative integer.");
  return Math.ceil(severity / 2);
}

export function victoryAtCostStress(finalTargetHits: number): number {
  return Math.max(1, Math.ceil(finalTargetHits / 2));
}

export function procedureForInjuryId(canonicalInjuryEntryId: string): MedicalProcedureDefinition | undefined {
  return MEDICAL_PROCEDURES.find((entry) => entry.canonicalInjuryEntryIds.includes(canonicalInjuryEntryId));
}
export function diseaseDefinition(id: string): DiseaseDefinition | undefined {
  return DISEASES.find((entry) => entry.id === id);
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested);
    Object.freeze(value);
  }
  return value;
}
