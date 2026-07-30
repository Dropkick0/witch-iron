import type { MedicalEventV1, MedicalTreatmentCaseV1 } from "@witch-iron/contracts";
import { renderRuleTraces } from "./rule-traces.ts";

export function renderMedicalCard(event: MedicalEventV1, treatment?: MedicalTreatmentCaseV1): string {
  const title = event.type.split(".").slice(1).map(label).join(" · ");
  const payload = Object.entries(event.payload)
    .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value) && value !== undefined)
    .map(([key, value]) => `<div><dt>${safe(label(key))}</dt><dd>${safe(String(value))}</dd></div>`).join("");
  const symptomBreakdown = Array.isArray(event.payload.symptoms)
    ? event.payload.symptoms
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
      .map((entry) => `<li><strong>${safe(label(String(entry.symptomId ?? "symptom")))}</strong>: ${Number(entry.applications ?? 0)} applications · ${Number(entry.suppressed ?? 0)} suppressed · ${Number(entry.applied ?? 0)} applied</li>`)
      .join("")
    : "";
  const exposureBreakdown = Array.isArray(event.payload.targetResults)
    ? event.payload.targetResults
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
      .map((entry) => {
        const actorUuid = String(entry.targetActorUuid ?? "");
        const createdUuid = String(entry.createdDiseaseItemUuid ?? "");
        return `<li><a class="content-link" data-uuid="${safe(actorUuid)}">${safe(actorUuid)}</a> · ${safe(label(String(entry.outcome ?? "unknown")))}`
          + `${entry.alreadyInfected === true ? " · already infected (no duplicate)" : ""}`
          + `${createdUuid ? ` · created <a class="content-link" data-uuid="${safe(createdUuid)}">${safe(createdUuid)}</a>` : ""}</li>`;
      }).join("")
    : "";
  const links = [...new Set([
    ...event.actorUuids,
    ...(treatment ? [
      treatment.patientActorUuid,
      treatment.practitionerActorUuid,
      treatment.afterCarePractitionerActorUuid,
      treatment.injuryItemUuid,
      treatment.createdDiseaseItemUuid,
      treatment.primary?.receiptUuid,
      treatment.afterCare?.receiptUuid,
    ] : []),
    ...Object.entries(event.payload)
      .filter(([key, value]) => /Uuid$/u.test(key) && typeof value === "string")
      .map(([, value]) => String(value)),
  ].filter((uuid): uuid is string => Boolean(uuid)))].map((uuid) => `<a class="content-link" data-uuid="${safe(uuid)}"><i class="fa-solid fa-link" aria-hidden="true"></i>${safe(uuid)}</a>`).join(" ");
  const check = treatment?.afterCare ?? treatment?.primary;
  const evaluation = (check?.checkSnapshot as any)?.resolution?.evaluation
    ?? (check?.checkSnapshot as any)?.evaluation
    ?? (check?.checkSnapshot as any)?.setup?.evaluation;
  const modifierBreakdown = treatment
    ? Object.entries(treatment.modifiers)
      .filter(([, value]) => value === true || typeof value === "number" && value !== 0)
      .map(([key, value]) => `${label(key)}: ${String(value)}`)
      .join(" · ")
    : "";
  return `<article class="witch-iron chat-card wi-chat-card medical-card" data-wi-surface="chat-medical" data-wi-component="wi-chat-card" data-medical-event-id="${safe(event.eventId)}">
    <h2>${safe(title)}</h2>
    ${treatment ? `<p><strong>${safe(label(treatment.kind))}</strong> · ${safe(label(treatment.phase))}</p>` : ""}
    ${treatment ? `<p>Provider: <a class="content-link" data-uuid="${safe(treatment.afterCarePractitionerActorUuid ?? treatment.practitionerActorUuid)}">${safe(treatment.afterCarePractitionerActorUuid ?? treatment.practitionerActorUuid)}</a> · Target <strong>${treatment.afterCare && treatment.phase === "completed" ? treatment.afterCare.targetHits : treatment.targetHits} Hits</strong></p>` : ""}
    ${modifierBreakdown ? `<p><strong>Modifiers:</strong> ${safe(modifierBreakdown)}</p>` : ""}
    ${check ? `<p>Check <a class="content-link" data-uuid="${safe(check.receiptUuid)}">${safe(check.receiptUuid)}</a> · ${safe(label(check.outcome))} · ${check.hits} Hits · ${check.netHits >= 0 ? "+" : ""}${check.netHits} Net Hits</p>` : ""}
    ${renderRuleTraces(evaluation, "Medical rule contributions")}
    <dl data-wi-level="advanced">${payload}</dl>
    ${symptomBreakdown ? `<section class="wi-medical-symptoms"><h3>Symptom Applications</h3><ul>${symptomBreakdown}</ul></section>` : ""}
    ${exposureBreakdown ? `<section class="wi-medical-exposure"><h3>Explicit Contacts</h3><ul>${exposureBreakdown}</ul></section>` : ""}
    ${links ? `<p class="wi-card-links" data-wi-level="debug">${links}</p>` : ""}
    <p class="wi-card-receipt" data-wi-level="debug"><i class="fa-solid fa-receipt" aria-hidden="true"></i> Medical ledger revision ${event.revisionAfter}</p>
  </article>`;
}
function label(value: string): string { return value.replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/[._-]+/gu, " ").replace(/\b\w/gu, (letter) => letter.toUpperCase()); }
function safe(value: string): string { return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;"); }
