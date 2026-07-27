import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  DISEASES, MEDICAL_PROCEDURES, medicalAidDifficulty, medicalDifficulty,
  procedureForInjuryId, resolveDiseaseNight, victoryAtCostStress,
} from "../src/index.ts";
import { DISEASE_FIXTURE, MEDICAL_FIXTURE_SHA256, SURGERY_FIXTURE } from "./fixtures/medical-rulebook.fixture.ts";

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const surgeryProjection = MEDICAL_PROCEDURES.map((entry) => [
  entry.id, entry.canonicalInjuryNames[0], entry.primaryDifficulty, entry.failedSurgery,
  entry.afterCare, entry.afterCareDifficulty, entry.failedAfterCareDiseaseId,
]);
const diseaseProjection = DISEASES.map((entry) => [
  entry.id, entry.baselineHits, entry.cause, entry.treatment,
  entry.symptoms.map((symptom) => [symptom.id, symptom.everyNegativeHits]),
]);
const surgeryMismatches = surgeryProjection.filter((entry, index) =>
  JSON.stringify(entry) !== JSON.stringify(SURGERY_FIXTURE[index])).length
  + Math.abs(surgeryProjection.length - SURGERY_FIXTURE.length);
const diseaseMismatches = diseaseProjection.filter((entry, index) =>
  JSON.stringify(entry) !== JSON.stringify(DISEASE_FIXTURE[index])).length
  + Math.abs(diseaseProjection.length - DISEASE_FIXTURE.length);

console.log(`# Independent Medical Registry Mismatch Report
Surgery fixture entries: ${SURGERY_FIXTURE.length}; implementation entries: ${MEDICAL_PROCEDURES.length}; mismatches: ${surgeryMismatches}.
Disease fixture entries: ${DISEASE_FIXTURE.length}; implementation entries: ${DISEASES.length}; mismatches: ${diseaseMismatches}.`);

test("all 21 canonical Surgery procedures match the independent fixture", () => {
  assert.equal(MEDICAL_PROCEDURES.length, 21);
  assert.deepEqual(surgeryProjection, SURGERY_FIXTURE);
  assert.equal(procedureForInjuryId("head.eye.left.8")?.id, "eyeReinsertion");
  assert.equal(procedureForInjuryId("Popped Out Eye"), undefined);
  assert.equal(hash(SURGERY_FIXTURE), MEDICAL_FIXTURE_SHA256.surgery);
  assert.equal(MEDICAL_PROCEDURES.every((entry) => entry.canonicalInjuryEntryIds.length > 0), true);
  assert.throws(() => (MEDICAL_PROCEDURES as any).push({}), TypeError);
});

test("all six canonical Diseases match baseline, treatment, and ordered symptom cadence", () => {
  assert.deepEqual(diseaseProjection, DISEASE_FIXTURE);
  assert.equal(hash(DISEASE_FIXTURE), MEDICAL_FIXTURE_SHA256.diseases);
});

test("medical difficulties round upward and strongest exclusive modifiers stack by group", () => {
  assert.equal(medicalAidDifficulty(1), 1);
  assert.equal(medicalAidDifficulty(5), 3);
  assert.equal(medicalDifficulty(6, { extraHands: true, trainedTeam: true, washed: true, sterile: true }, "surgery"), 4);
  assert.equal(medicalDifficulty(2, { trainedTeam: true, sterile: true }, "afterCare"), 0);
  assert.equal(victoryAtCostStress(0), 1);
  assert.equal(victoryAtCostStress(5), 3);
});

test("Disease victory breaks at zero, Victory at Cost applies no symptoms, and failure escalates", () => {
  const disease = DISEASES.find((entry) => entry.id === "corpseblight")!;
  assert.deepEqual(resolveDiseaseNight(disease, 2, "victory", 2), {
    hitsAfter: 0, broken: true, symptoms: [], orderedApplications: [], treatmentConsumed: false,
  });
  assert.deepEqual(resolveDiseaseNight(disease, 4, "victoryAtCost", 0), {
    hitsAfter: 4, broken: false, symptoms: [], orderedApplications: [], treatmentConsumed: false,
  });
  const failed = resolveDiseaseNight(disease, 4, "failure", -4);
  assert.equal(failed.hitsAfter, 6);
  assert.deepEqual(failed.symptoms, [
    { symptomId: "infect", applications: 2, suppressed: 0, applied: 2 },
    { symptomId: "fatigue", applications: 4, suppressed: 0, applied: 4 },
  ]);
});

test("proper treatment suppresses exactly the first two ordered individual symptom applications", () => {
  const disease = DISEASES.find((entry) => entry.id === "corpseblight")!;
  const failed = resolveDiseaseNight(disease, 4, "failure", -4, true);
  assert.equal(failed.treatmentConsumed, true);
  assert.deepEqual(failed.symptoms, [
    { symptomId: "infect", applications: 2, suppressed: 2, applied: 0 },
    { symptomId: "fatigue", applications: 4, suppressed: 0, applied: 4 },
  ]);
});

test("every Disease multiplies ordered symptoms exactly at failure magnitudes one through six", () => {
  for (const disease of DISEASES) {
    for (let magnitude = 1; magnitude <= 6; magnitude += 1) {
      const result = resolveDiseaseNight(disease, disease.baselineHits, "failure", -magnitude);
      assert.deepEqual(result.symptoms.map((entry) => entry.applications),
        disease.symptoms.map((symptom) => Math.floor(magnitude / symptom.everyNegativeHits)));
      assert.equal(result.hitsAfter, disease.baselineHits + 2);
    }
  }
});
