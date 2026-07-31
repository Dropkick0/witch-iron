import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { renderMedicalCard } from "../src/chat/medical-card.ts";

const root = new URL("../", import.meta.url);
const text = (path: string) => readFile(new URL(path, root), "utf8");

test("Medicine Actor tab and Disease Item sheet expose structured state without prose parsing", async () => {
  const [medicine, disease, injury, sheetSource] = await Promise.all([
    text("templates/actor/parts/medicine.hbs"),
    text("templates/item/disease.hbs"),
    text("templates/item/injury.hbs"),
    text("src/sheets/actor-sheets.ts"),
  ]);
  assert.match(medicine, /medicine\.injuries/);
  assert.match(medicine, /medicine\.diseases/);
  assert.match(medicine, /activeTreatmentCases/);
  assert.match(medicine, /continueMedicalTreatment/);
  assert.match(medicine, /continuePrimaryMedicalTreatment/);
  assert.match(medicine, /Begin Treatment Check/);
  assert.match(medicine, /cancelMedicalTreatment/);
  assert.match(medicine, /Cancel Case/);
  assert.match(medicine, /attestMedicalTreatment/);
  assert.match(medicine, /Approve evidence/);
  assert.match(medicine, /ruleMedicalTreatment/);
  assert.match(medicine, /Record ruling/);
  assert.match(medicine, /recoverMedicalTreatment/);
  assert.match(medicine, /Recover without reroll/);
  assert.match(medicine, /applyDiseaseTreatment/);
  assert.match(medicine, /resolveDiseaseNight/);
  assert.match(medicine, /medicalGm[\s\S]*data-item-type="disease"/);
  assert.match(medicine, /careForCondition/);
  assert.match(medicine, /treatmentRequirementLabel/);
  assert.match(medicine, /treatmentPhaseLabel/);
  assert.match(medicine, /stateLabel/);
  assert.match(sheetSource, /No treatment required/);
  assert.match(sheetSource, /Awaiting primary Check/);
  assert.doesNotMatch(medicine, /Mortality|mortalityTotal/);
  assert.match(disease, /system\.currentHits/);
  assert.match(disease, /definition\.symptoms/);
  assert.match(disease, /definition\.cause/);
  assert.match(disease, /resolveDeprivationDay/);
  assert.match(disease, /Resolve one day/);
  assert.doesNotMatch(disease, /\{\{json\b/);
  assert.doesNotMatch(injury, /\{\{json\b/);
  assert.match(disease, /sourceJson/);
  assert.match(injury, /resolvedEffectsJson/);
  assert.match(sheetSource, /id: "medicine"/);
  assert.match(sheetSource, /openMedicalCheck/);
  assert.doesNotMatch(sheetSource, /MEDICAL_CHECK_STAT_IDS.*"score"/);
  assert.match(sheetSource, /const MEDICAL_CHECK_STAT_IDS[\s\S]*"intelligence"/);
  assert.match(sheetSource, /openMedicalCheck\(treatment, practitioner, statId, true, \(\) => void \(this as any\)\.render\(\)\)/);
  assert.match(sheetSource, /onComplete\?\.\(\)/);
  assert.match(sheetSource, /isPermissionRejection\(message\).*ui\.notifications\.warn/s);
  assert.match(sheetSource, /GM_ATTESTATION_REQUIRED/);
  assert.match(sheetSource, /nightlyHistory\.some[\s\S]*already been resolved/);
  assert.match(sheetSource, /Only a GM may assign a canonical Disease/);
  assert.match(sheetSource, /defaultDiseaseData\(definition\.id, \{ type: "gm" \}\)/);
  assert.match(sheetSource, /already active on/);
});

test("GM Hub and HUD provide compact Disease and treatment visibility", async () => {
  const [hub, hud, hubSource] = await Promise.all([
    text("templates/gm-hub/gm-hub.hbs"),
    text("templates/hud/combat-hud.hbs"),
    text("src/gm-hub-app.ts"),
  ]);
  assert.match(hub, /Medicine, Disease &amp; Recovery/);
  assert.match(hub, /medicalProfile\.activeTreatmentCases/);
  assert.match(hub, /resolveMedicalRest/);
  assert.match(hub, /recoverMedicalTrauma/);
  assert.match(hud, /diseaseSummary\.highestHits/);
  assert.match(hubSource, /Each explicit contact receives the universal Check Builder/);
  assert.match(hubSource, /purpose: "quarrel"/);
  assert.match(hubSource, /openNextContagionCheck/);
  assert.doesNotMatch(hubSource, /actor\.type === "npc"[\s\S]*\["score"\]/);
  assert.match(hubSource, /function hardshipStats[\s\S]*return \["robustness", "willpower", "muscle"/);
  assert.match(hubSource, /createCommandId\(\)/);
  assert.doesNotMatch(hubSource, /Provide the persisted Hardship Check ChatMessage UUID/);
});

test("medical cards escape authored values and display authoritative revision receipts", () => {
  const html = renderMedicalCard({
    eventId: "event-x", type: "medical.treatment.propose", timestamp: 1,
    revisionBefore: 2, revisionAfter: 3, actingUserId: "gm", actorUuids: ["Actor.x"],
    payload: { reason: "<script>alert(1)</script>", targetHits: 6 },
  });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Medical ledger revision 3/);
});

test("Disease-night cards expose applied and suppressed symptom counts", () => {
  const html = renderMedicalCard({
    eventId: "event-night", type: "medical.disease.resolveNight", timestamp: 1,
    revisionBefore: 2, revisionAfter: 3, actingUserId: "gm", actorUuids: ["Actor.x"],
    payload: {
      symptoms: [
        { symptomId: "poison", applications: 3, suppressed: 2, applied: 1 },
        { symptomId: "pain", applications: 2, suppressed: 0, applied: 2 },
      ],
    },
  });
  assert.match(html, /Symptom Applications/);
  assert.match(html, /Poison<\/strong>: 3 applications · 2 suppressed · 1 applied/);
  assert.match(html, /Pain<\/strong>: 2 applications · 0 suppressed · 2 applied/);
});

test("contagion cards expose explicit contact outcomes, created Diseases, and duplicate prevention", () => {
  const html = renderMedicalCard({
    eventId: "event-exposure", type: "medical.disease.resolveExposure", timestamp: 1,
    revisionBefore: 2, revisionAfter: 3, actingUserId: "gm", actorUuids: ["Actor.source", "Actor.target"],
    payload: {
      targetResults: [
        { targetActorUuid: "Actor.target", outcome: "failure", alreadyInfected: false,
          createdDiseaseItemUuid: "Actor.target.Item.disease" },
        { targetActorUuid: "Actor.other", outcome: "failure", alreadyInfected: true },
      ],
    },
  });
  assert.match(html, /Explicit Contacts/);
  assert.match(html, /Actor\.target\.Item\.disease/);
  assert.match(html, /already infected \(no duplicate\)/);
});
