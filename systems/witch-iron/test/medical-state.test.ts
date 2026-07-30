import assert from "node:assert/strict";
import test from "node:test";
import { executeMedicalCommand, type MedicalCommandEnvironment } from "../src/medical-commands.ts";
import { buildMedicalActorProfile, defaultDiseaseData, defaultMedicalState, normalizeDiseaseData, normalizeMedicalState } from "../src/medical-state.ts";
import { migrateDiseaseItem } from "../src/migrations.ts";
import { emptyActorEffectState, manualConditionContribution, reconcileActorEffectState } from "../src/effect-state.ts";

function actor(uuid: string, owned = true): any {
  const injury = {
    id: "injury-1", uuid: `${uuid}.Item.injury-1`, name: "Popped Out Eye", type: "injury",
    system: { damage: 8, canonicalEntryId: "head.eye.left.8" },
    toObject: () => ({ _id: "injury-1", name: "Popped Out Eye", type: "injury", system: { damage: 8, canonicalEntryId: "head.eye.left.8" } }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  const tools = {
    id: "tools", uuid: `${uuid}.Item.tools`, name: "Surgery Tools", type: "trapping",
    system: { quantity: 1, revision: 0, catalogId: "trapping.surgery-tools", inventoryLocation: "carried" },
    toObject: () => ({ _id: "tools", name: "Surgery Tools", type: "trapping", system: structuredClone(tools.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  const value: any = {
    id: uuid, uuid, name: uuid, items: [injury, tools], flags: {},
    system: { conditions: [], effects: undefined },
    testUserPermission: () => owned,
    async setFlag(scope: string, key: string, data: unknown) { this.flags[scope] ??= {}; this.flags[scope][key] = structuredClone(data); },
    async unsetFlag(scope: string, key: string) { if (this.flags[scope]) delete this.flags[scope][key]; },
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
    async createEmbeddedDocuments(_type: string, sources: any[]) {
      const made = sources.map((source, index) => {
        const id = source._id ?? `made-${this.items.length}-${index}`;
        return { id, uuid: `${this.uuid}.Item.${id}`, ...structuredClone(source),
          toObject() { return structuredClone({ _id: this.id, name: this.name, type: this.type, system: this.system }); },
          async update(patch: Record<string, any>) { applyPatch(this, patch); } };
      });
      this.items.push(...made); return made;
    },
    async deleteEmbeddedDocuments(_type: string, ids: string[]) {
      this.items.splice(0, this.items.length, ...this.items.filter((entry: any) => !ids.includes(entry.id))); return [];
    },
  };
  return value;
}

function addMedicalAidInjury(target: any): any {
  const injury: any = {
    id: "aid-injury", uuid: `${target.uuid}.Item.aid-injury`, name: "Ripped Abs", type: "injury",
    system: { damage: 6, revision: 0, canonicalEntryId: "torso.guts.6" },
    toObject: () => ({ _id: "aid-injury", name: "Ripped Abs", type: "injury", system: structuredClone(injury.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  target.items.push(injury);
  return injury;
}

function checkReceipt(actorUuid: string, purpose: string, hits: number, outcome?: string): any {
  return {
    hits, ...(outcome ? { outcome } : {}), netHits: hits,
    snapshot: { setup: { context: { actorUuid, purpose } } },
  };
}

function provisionalToolCheckResolution(actorUuid: string, toolUuid: string, medicalCaseId = "break-case"): any {
  const evaluation = {
    schemaVersion: 1, evaluationId: "evaluation-tools", registryVersion: "1.6.0",
    contextId: "context-tools", contextDigest: "rules-tools", evaluationKind: "check",
    phasesEvaluated: ["contextValidation", "checkTarget", "checkSuccessHits", "finalize"],
    valid: true, final: false, targetDelta: 0, successHitsDelta: 1, protectionAv: 0,
    permissions: [{ permission: "meleeDefenseAgainstRanged", allowed: false, traceIds: [] }],
    declaredCosts: [{
      costId: "cost-tools", traceId: "trace-tools", state: "pending",
      cost: { kind: "destroyInventoryItem", resource: "surgeryTools", quantity: 1, commitment: "deliberate", owningDomain: "medical" },
      resourceItemUuid: toolUuid, resourceRevision: "0",
    }],
    declaredConsequences: [], traces: [],
  };
  return {
    schemaVersion: 1, resolutionId: "check-resolution-tools", revision: 0,
    domain: "check", status: "provisional", commandId: "check-roll-tools", commandType: "check.rollV2",
    actingUserId: "gm", createdAt: 1, updatedAt: 1, actorUuids: [actorUuid],
    medicalCaseId,
    itemUuids: [toolUuid], sourceRevisions: [{ documentUuid: actorUuid, revisionKind: "actor", revision: "actor-1" }],
    contextDigest: "rules-tools", evaluation,
    inputSnapshot: {
      kind: "check", actorUuid, actionId: "medical.surgery", previewId: "preview-tools",
      contextDigest: "rules-tools", selectedIds: [toolUuid], originalRollIntent: "manual",
      reverse: false, luckModifier: 0,
    },
    outputSnapshot: {
      kind: "check", target: 50, modifiedTarget: 50, originalRoll: 41, roll: 41,
      reversed: false, naturalHits: 4, hits: 7, outcome: "success", evaluationId: "evaluation-tools",
    },
    declaredCosts: evaluation.declaredCosts, committedCostReceiptIds: [],
    declaredConsequences: [], appliedConsequenceReceiptIds: [], eventIds: [], receiptIds: [], links: [],
  };
}

function applyPatch(target: any, patch: Record<string, any>): void {
  for (const [key, value] of Object.entries(patch)) {
    const parts = key.split("."); let cursor = target;
    for (const part of parts.slice(0, -1)) cursor = cursor[part] ??= {};
    cursor[parts.at(-1)!] = structuredClone(value);
  }
}

function revisions(actors: any[], itemUuids: string[] = []) {
  return {
    expectedActorRevisions: actors.map((value) => ({ actorUuid: value.uuid, effectRevision: 0, inventoryRevision: 0 })),
    expectedItemRevisions: itemUuids.map((uuid) => ({ itemUuid: uuid, revision: 0 })),
  };
}

function currentRevisions(actors: any[], itemUuids: string[] = []) {
  return {
    expectedActorRevisions: actors.map((value) => ({
      actorUuid: value.uuid,
      effectRevision: Number(value.system.effects?.revision ?? 0),
      inventoryRevision: Number(value.system.inventory?.revision ?? 0),
    })),
    expectedItemRevisions: itemUuids.map((uuid) => {
      const found = actors.flatMap((value) => value.items).find((entry: any) => entry.uuid === uuid);
      return { itemUuid: uuid, revision: Number(found?.system.revision ?? 0) };
    }),
  };
}

function addDisease(target: any, diseaseId: any, currentHits?: number): any {
  const disease: any = {
    id: `disease-${diseaseId}`, uuid: `${target.uuid}.Item.disease-${diseaseId}`,
    name: diseaseId, type: "disease",
    system: { ...defaultDiseaseData(diseaseId), ...(currentHits === undefined ? {} : { currentHits }) },
    toObject: () => ({ _id: disease.id, name: disease.name, type: disease.type, system: structuredClone(disease.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  target.items.push(disease);
  return disease;
}

function addTool(target: any, catalogId: string): any {
  const tool: any = {
    id: catalogId, uuid: `${target.uuid}.Item.${catalogId}`, name: catalogId, type: "trapping",
    system: { catalogId, inventoryLocation: "carried", quantity: 1, revision: 0 },
    toObject: () => ({ _id: tool.id, name: tool.name, type: tool.type, system: structuredClone(tool.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  target.items.push(tool);
  return tool;
}

function seedConditions(target: any, values: { id: any; rating: number; label?: string; reversible?: boolean }[]): void {
  const state = emptyActorEffectState();
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    const contribution = manualConditionContribution(
      `seed-${index}`, { id: value.id, rating: value.rating }, "manual", index + 1,
      { kind: "gmManual", label: value.label ?? `Source ${index + 1}` }, "gm",
    );
    if (value.reversible === false) contribution.manualSource!.reversible = false;
    state.manualContributions.push(contribution);
  }
  const projection = reconcileActorEffectState(target, state, false);
  target.system.effects = structuredClone(projection.state);
  target.system.conditions = structuredClone(projection.conditions);
}

function environment(actors: any[], user = { id: "player", isGM: false }, checks: Record<string, any> = {}): { env: MedicalCommandEnvironment; state(): any; events: any[] } {
  let state: any = defaultMedicalState(); let sequence = 0; const events: any[] = [];
  return {
    state: () => state, events,
    env: {
      user: () => user, activeGmId: () => "gm",
      resolveActor: async (uuid) => actors.find((value) => value.uuid === uuid) ?? null,
      resolveCheckReceipt: async (uuid) => checks[uuid] ?? null,
      read: () => state, write: async (next) => { state = structuredClone(next); },
      createId: () => `id-${++sequence}`, now: () => 1000 + sequence,
      emit: (event) => { events.push(event); },
    },
  };
}

test("medical world state initializes empty and normalizes without inventing history", () => {
  assert.deepEqual(defaultMedicalState(), {
    schemaVersion: 2, revision: 0, treatmentCases: [], nightlyResolutions: [],
    actorRoundResolutions: [], restResolutions: [], traumaRecoveryProposals: [],
    events: [], receipts: [], migrationWarnings: [],
  });
  const normalized = normalizeMedicalState({ revision: 3, migrationWarnings: ["legacy"] });
  assert.equal(normalized.revision, 3);
  assert.deepEqual(normalized.treatmentCases, []);
  assert.deepEqual(normalized.migrationWarnings, ["legacy"]);
});

test("contagion uses only a GM-confirmed list, caps targets by Infect, and prevents duplicate canonical Disease Items", async () => {
  const source = actor("Actor.source"); const first = actor("Actor.first"); const second = actor("Actor.second");
  source.system.effects = emptyActorEffectState();
  source.system.effects.manualContributions.push(manualConditionContribution(
    "disease-infect", { id: "infect", rating: 2 } as any, "manual", 1,
  ));
  const disease: any = {
    id: "disease-1", uuid: "Actor.source.Item.disease-1", name: "Consumption", type: "disease",
    system: defaultDiseaseData("consumption"),
    async update(patch: Record<string, any>) { for (const [key, value] of Object.entries(patch)) this.system[key.replace("system.", "")] = structuredClone(value); },
  };
  source.items.push(disease);
  for (const target of [first, second]) target.createEmbeddedDocuments = async (_type: string, sources: any[]) => {
    const made = sources.map((entry, index) => ({ id: `made-${index}`, uuid: `${target.uuid}.Item.made-${index}`, ...structuredClone(entry),
      async update(patch: Record<string, any>) { applyPatch(this, patch); },
      toObject() { return structuredClone({ _id: this.id, name: this.name, type: this.type, system: this.system }); } }));
    target.items.push(...made); return made;
  };
  const checks = {
    a: checkReceipt(first.uuid, "quarrel", -1, "failure"),
    b: checkReceipt(second.uuid, "quarrel", 6, "victory"),
  };
  const fixture = environment([source, first, second], { id: "gm", isGM: true }, checks);
  const result = await executeMedicalCommand({
    type: "medical.disease.resolveExposure", commandId: "exposure-command", expectedMedicalRevision: 0,
    ...revisions([source, first, second], [disease.uuid]),
    sourceActorUuid: source.uuid, diseaseItemUuid: disease.uuid, exposureId: "night-1:contacts",
    nightId: "night-1",
    targets: [{ actorUuid: first.uuid, checkReceiptUuid: "a" }, { actorUuid: second.uuid, checkReceiptUuid: "b" }],
  }, fixture.env);
  assert.equal(result.ok, true);
  assert.equal(first.items.filter((entry: any) => entry.type === "disease").length, 1);
  assert.equal(second.items.filter((entry: any) => entry.type === "disease").length, 0);
  assert.deepEqual(disease.system.exposureReceipts, ["night-1:contacts"]);
});

test("canonical Disease data starts at its exact baseline without a real-time timer", () => {
  const disease = defaultDiseaseData("rotfever", { source: "test" });
  assert.equal(disease.currentHits, 6);
  assert.equal(disease.baselineHits, 6);
  assert.equal(disease.state, "active");
  assert.equal(disease.nextNightId, undefined);
  assert.equal(normalizeDiseaseData(disease)?.diseaseId, "rotfever");
  assert.equal(normalizeDiseaseData({ diseaseId: "unknown" }), undefined);
});

test("Disease migration uses explicit aliases, preserves unknown prose fail-closed, and is idempotent", async () => {
  const update = async function(this: any, patch: Record<string, any>) {
    for (const [key, value] of Object.entries(patch)) this.system[key.replace(/^system\./u, "")] = structuredClone(value);
  };
  const aliased: any = { type: "disease", uuid: "Item.legacy", system: { diseaseId: "trenchBite", prose: "legacy" }, update };
  await migrateDiseaseItem(aliased);
  assert.equal(aliased.system.diseaseId, "trench-bite");
  assert.equal(aliased.system.currentHits, 2);
  const snapshot = structuredClone(aliased.system);
  await migrateDiseaseItem(aliased);
  assert.deepEqual(aliased.system, snapshot);
  const unknown: any = { type: "disease", uuid: "Item.unknown", system: { diseaseId: "Red Ague", prose: "do not parse" }, update };
  await migrateDiseaseItem(unknown);
  assert.equal(unknown.system.state, "needsGmRuling");
  assert.equal(unknown.system.legacy.unmapped, true);
  assert.equal(unknown.system.diseaseId, "Red Ague");
});

test("Advanced Surgery proposals validate canonical Injury identity, tools, permissions, and difficulty", async () => {
  const patient = actor("Actor.patient"); const practitioner = actor("Actor.practitioner");
  const fixture = environment([patient, practitioner]);
  const result = await executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "command-1", expectedMedicalRevision: 0, caseId: "case-1",
    ...revisions([patient, practitioner], [`${patient.uuid}.Item.injury-1`, `${practitioner.uuid}.Item.tools`]),
    kind: "advancedSurgery", patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: `${patient.uuid}.Item.injury-1`, procedureId: "eyeReinsertion", consentUserId: "player",
    modifiers: { trainedTeam: true, sterile: true },
    modifierEvidence: [
      { evidenceId: "team", phase: "surgery", modifier: "trainedTeam", type: "gmAttestation", note: "Trained surgical team.", proposedByUserId: "player" },
      { evidenceId: "sterile", phase: "afterCare", modifier: "sterile", type: "gmAttestation", note: "Sterile operating room.", proposedByUserId: "player" },
    ],
  }, fixture.env);
  assert.equal(result.ok, true);
  assert.equal(fixture.state().revision, 1);
  assert.equal(fixture.state().treatmentCases[0].targetHits, 4);
  assert.equal(fixture.state().treatmentCases[0].afterCareTargetHits, 1);
  assert.equal(fixture.state().treatmentCases[0].toolItemUuid, `${practitioner.uuid}.Item.tools`);
  assert.equal(fixture.state().treatmentCases[0].eventIds.length, 1);
  assert.equal(fixture.state().treatmentCases[0].receiptIds.length, 1);
  assert.equal(fixture.events.length, 1);
});

test("a player-selected unrepresented Surgery helper remains proposed until an active GM approves the evidence", async () => {
  const patient = actor("Actor.patient");
  const practitioner = actor("Actor.practitioner");
  const helper = actor("Actor.helper", false);
  const user = { id: "player", isGM: false };
  const fixture = environment([patient, practitioner, helper], user);
  const injuryUuid = `${patient.uuid}.Item.injury-1`;
  const toolsUuid = `${practitioner.uuid}.Item.tools`;
  const result = await executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "propose-helper", expectedMedicalRevision: 0, caseId: "case-helper",
    ...revisions([patient, practitioner, helper], [injuryUuid, toolsUuid]),
    kind: "advancedSurgery", patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: injuryUuid, procedureId: "eyeReinsertion", consentUserId: user.id,
    modifiers: { extraHands: true },
    modifierEvidence: [{
      evidenceId: "helper", phase: "surgery", modifier: "extraHands", type: "actor",
      actorUuid: helper.uuid, proposedByUserId: user.id,
    }],
  }, fixture.env);
  assert.equal(result.ok, true);
  assert.equal(fixture.state().treatmentCases[0].phase, "proposed");
  assert.equal(fixture.state().treatmentCases[0].modifierEvidence[0].confirmedByGmUserId, undefined);

  user.id = "gm"; user.isGM = true;
  await executeMedicalCommand({
    type: "medical.treatment.gmAttest", commandId: "approve-helper", expectedMedicalRevision: 1,
    ...currentRevisions([patient, practitioner, helper], [injuryUuid, toolsUuid]),
    caseId: "case-helper", decision: "approve", reason: "Helper availability confirmed at the table.",
  }, fixture.env);
  assert.equal(fixture.state().treatmentCases[0].phase, "awaitingPrimaryCheck");
  assert.equal(fixture.state().treatmentCases[0].modifierEvidence[0].confirmedByGmUserId, "gm");
});

test("treatment cancellation is rejected after a primary outcome commits", async () => {
  const patient = actor("Actor.patient"); const practitioner = actor("Actor.practitioner");
  const injury = addMedicalAidInjury(patient);
  const fixture = environment([patient, practitioner]);
  await executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "propose", expectedMedicalRevision: 0, caseId: "case-1",
    ...revisions([patient, practitioner], [injury.uuid]),
    kind: "medicalAid", patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: injury.uuid, consentUserId: "player",
  }, fixture.env);
  fixture.state().treatmentCases[0].phase = "completed";
  await assert.rejects(() => executeMedicalCommand({
    type: "medical.treatment.cancel", commandId: "cancel", expectedMedicalRevision: 1, caseId: "case-1",
    ...revisions([patient, practitioner], [injury.uuid]),
  }, fixture.env), /OUTCOME_ALREADY_COMMITTED/);
});

test("an Injury may not have more than one active Treatment Case", async () => {
  const patient = actor("Actor.patient"); const practitioner = actor("Actor.practitioner");
  const injury = addMedicalAidInjury(patient);
  const fixture = environment([patient, practitioner]);
  const proposal = {
    type: "medical.treatment.propose" as const, expectedMedicalRevision: 0,
    ...revisions([patient, practitioner], [injury.uuid]),
    kind: "medicalAid" as const, patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: injury.uuid, consentUserId: "player",
  };
  await executeMedicalCommand({ ...proposal, commandId: "first", caseId: "first" }, fixture.env);
  await assert.rejects(() => executeMedicalCommand({
    ...proposal, commandId: "duplicate", caseId: "duplicate", expectedMedicalRevision: 1,
  }, fixture.env), /INJURY_ALREADY_HAS_ACTIVE_TREATMENT/);
  assert.equal(fixture.state().treatmentCases.length, 1);
});

test("Medical Aid retries fail closed for the same situation but accept a material modifier change", async () => {
  const patient = actor("Actor.patient"); const practitioner = actor("Actor.practitioner");
  const injury = addMedicalAidInjury(patient);
  const fixture = environment([patient, practitioner]);
  const first = {
    type: "medical.treatment.propose" as const, commandId: "first", expectedMedicalRevision: 0, caseId: "case-1",
    ...revisions([patient, practitioner], [injury.uuid]),
    kind: "medicalAid" as const, patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: injury.uuid, consentUserId: "player",
  };
  await executeMedicalCommand(first, fixture.env);
  fixture.state().treatmentCases[0].primary = { receiptUuid: "check", hits: -1, outcome: "failure", targetHits: 4, resolvedAt: 10 };
  fixture.state().treatmentCases[0].phase = "completed";
  await assert.rejects(() => executeMedicalCommand({
    ...first, commandId: "same", caseId: "case-2", expectedMedicalRevision: 1,
  }, fixture.env), /SAME_SITUATION/);
  injury.system.revision = 1;
  const changed = await executeMedicalCommand({
    ...first, commandId: "changed", caseId: "case-3", expectedMedicalRevision: 1,
    expectedItemRevisions: [{ itemUuid: injury.uuid, revision: 1 }],
  }, fixture.env);
  assert.equal(changed.ok, true);
});

test("an active GM may authorize an unchanged Medical Aid retry only with an audit note", async () => {
  const patient = actor("Actor.retry-patient"); const practitioner = actor("Actor.retry-practitioner");
  const injury = addMedicalAidInjury(patient);
  const represented: any = { id: "player", isGM: false };
  const fixture = environment([patient, practitioner], represented);
  const base = {
    type: "medical.treatment.propose" as const, expectedMedicalRevision: 0,
    ...currentRevisions([patient, practitioner], [injury.uuid]),
    kind: "medicalAid" as const, patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: injury.uuid,
  };
  await executeMedicalCommand({ ...base, commandId: "retry-first", caseId: "retry-first" }, fixture.env);
  fixture.state().treatmentCases[0].primary = {
    receiptUuid: "failed", hits: -1, netHits: -4, outcome: "failure",
    targetHits: 3, checkSnapshot: {}, resolvedAt: 1,
  };
  fixture.state().treatmentCases[0].phase = "completed";
  represented.id = "gm"; represented.isGM = true;
  await assert.rejects(() => executeMedicalCommand({
    ...base, commandId: "retry-no-note", caseId: "retry-no-note", expectedMedicalRevision: 1,
  }, fixture.env), /SAME_SITUATION/);
  const allowed = await executeMedicalCommand({
    ...base, commandId: "retry-with-note", caseId: "retry-with-note", expectedMedicalRevision: 1,
    auditNote: "The GM authorizes a retry despite unchanged circumstances.",
  }, fixture.env);
  assert.equal(allowed.ok, true);
  assert.match(fixture.state().treatmentCases.find((entry: any) => entry.caseId === "retry-with-note").auditNote, /authorizes/);
});

test("medical command receipts are idempotent and payload-hash protected", async () => {
  const patient = actor("Actor.patient"); const practitioner = actor("Actor.practitioner");
  const injury = addMedicalAidInjury(patient);
  const fixture = environment([patient, practitioner]);
  const command = {
    type: "medical.treatment.propose" as const, commandId: "command-1", expectedMedicalRevision: 0, caseId: "case-1",
    ...revisions([patient, practitioner], [injury.uuid]),
    kind: "medicalAid" as const, patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: injury.uuid, consentUserId: "player",
  };
  await executeMedicalCommand(command, fixture.env);
  const retry = await executeMedicalCommand(command, fixture.env);
  assert.equal(retry.ok, true);
  assert.equal(retry.events.length, 0);
  assert.equal(fixture.state().revision, 1);
  await assert.rejects(() => executeMedicalCommand({ ...command, kind: "standardSurgery", expectedMedicalRevision: 1 }, fixture.env), /COMMAND_ID_REUSED/);
});

test("medical commands require exact Actor and Item source revisions before preparing a receipt", async () => {
  const patient = actor("Actor.patient"); const practitioner = actor("Actor.practitioner");
  const fixture = environment([patient, practitioner]);
  const command = {
    type: "medical.treatment.propose" as const, commandId: "missing-revisions", expectedMedicalRevision: 0, caseId: "case-1",
    kind: "medicalAid" as const, patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: `${patient.uuid}.Item.injury-1`, consentUserId: "player",
  };
  await assert.rejects(() => executeMedicalCommand(command, fixture.env), /SOURCE_REVISIONS_REQUIRED/);
  assert.equal(fixture.state().receipts.length, 0);
  await assert.rejects(() => executeMedicalCommand({
    ...command, commandId: "stale", ...revisions([patient, practitioner], [command.injuryItemUuid]),
    expectedActorRevisions: [{ actorUuid: patient.uuid, effectRevision: 1, inventoryRevision: 0 },
      { actorUuid: practitioner.uuid, effectRevision: 0, inventoryRevision: 0 }],
  }, fixture.env), /SOURCE_REVISION_CONFLICT/);
  assert.equal(fixture.state().receipts.length, 0);
});

test("multi-Actor contagion compensates every document when a later mutation fails", async () => {
  const source = actor("Actor.source"); const first = actor("Actor.first"); const second = actor("Actor.second");
  source.system.conditions = [{ id: "infect", rating: 2 }];
  const disease: any = {
    id: "disease-1", uuid: "Actor.source.Item.disease-1", name: "Consumption", type: "disease",
    system: defaultDiseaseData("consumption"),
    toObject: () => ({ _id: "disease-1", name: "Consumption", type: "disease", system: structuredClone(disease.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  source.items.push(disease);
  second.createEmbeddedDocuments = async () => { throw new Error("injected target write failure"); };
  const fixture = environment([source, first, second], { id: "gm", isGM: true }, {
    first: checkReceipt(first.uuid, "quarrel", -1, "failure"),
    second: checkReceipt(second.uuid, "quarrel", -1, "failure"),
  });
  await assert.rejects(() => executeMedicalCommand({
    type: "medical.disease.resolveExposure", commandId: "compensate-exposure", expectedMedicalRevision: 0,
    ...revisions([source, first, second], [disease.uuid]),
    sourceActorUuid: source.uuid, diseaseItemUuid: disease.uuid, exposureId: "night:contacts",
    nightId: "night",
    targets: [{ actorUuid: first.uuid, checkReceiptUuid: "first" }, { actorUuid: second.uuid, checkReceiptUuid: "second" }],
  }, fixture.env), /injected target write failure/);
  assert.equal(first.items.some((entry: any) => entry.type === "disease"), false);
  assert.deepEqual(disease.system.exposureReceipts, []);
  assert.equal(fixture.state().receipts.at(-1).status, "compensated");
  assert.equal(fixture.state().receipts.at(-1).compensationResult.restored, true);
});

test("medical Actor profile exposes Diseases and treatment cases without granting non-owner actions", () => {
  const target = actor("Actor.patient", false);
  target.items.push({ id: "d1", uuid: "Actor.patient.Item.d1", name: "Consumption", type: "disease", system: defaultDiseaseData("consumption") });
  target.system.conditions = [{ id: "bleed", rating: 2 }, { id: "poison", rating: 1 }];
  const state = defaultMedicalState();
  const profile = buildMedicalActorProfile(target, state, { id: "viewer", isGM: false });
  assert.equal(profile.diseases.length, 1);
  assert.equal(profile.mortalityTotal, 3);
  assert.deepEqual(profile.legalActions, []);
  assert.throws(() => (profile.diseases as any).push({}), TypeError);
});

test("Disease treatment requires canonical Item evidence or an explicit GM attestation", async () => {
  const patient = actor("Actor.patient"); const practitioner = actor("Actor.practitioner");
  const disease: any = {
    id: "rot", uuid: `${patient.uuid}.Item.rot`, name: "Rotfever", type: "disease",
    system: defaultDiseaseData("rotfever"),
    toObject: () => ({ _id: "rot", name: "Rotfever", type: "disease", system: structuredClone(disease.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  const mask: any = {
    id: "mask", uuid: `${patient.uuid}.Item.mask`, name: "Plague Mask", type: "trapping",
    system: { revision: 0, catalogId: "trapping.plague-mask", inventoryLocation: "carried" },
    toObject: () => ({ _id: "mask", name: "Plague Mask", type: "trapping", system: structuredClone(mask.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  patient.items.push(disease, mask);
  const denied = environment([patient, practitioner]);
  await assert.rejects(() => executeMedicalCommand({
    type: "medical.disease.applyTreatment", commandId: "no-evidence", expectedMedicalRevision: 0,
    ...revisions([patient, practitioner], [disease.uuid]),
    patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    diseaseItemUuid: disease.uuid, nightId: "night-1",
  }, denied.env), /ROTFEVER_TREATMENT_EVIDENCE_REQUIRED/);
  assert.equal(disease.system.treatment, undefined);

  const accepted = environment([patient, practitioner]);
  const result = await executeMedicalCommand({
    type: "medical.disease.applyTreatment", commandId: "mask-evidence", expectedMedicalRevision: 0,
    ...revisions([patient, practitioner], [disease.uuid, mask.uuid]),
    patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    diseaseItemUuid: disease.uuid, nightId: "night-1", itemUuid: mask.uuid,
  }, accepted.env);
  assert.equal(result.ok, true);
  assert.equal(disease.system.treatment.itemUuid, mask.uuid);
  assert.equal(disease.system.treatment.appliesToNightId, "night-1");

  const consumption: any = {
    id: "consumption", uuid: `${patient.uuid}.Item.consumption`, name: "Consumption", type: "disease",
    system: defaultDiseaseData("consumption"),
    toObject: () => ({ _id: "consumption", name: "Consumption", type: "disease", system: structuredClone(consumption.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  patient.items.push(consumption);
  const attested = environment([patient, practitioner], { id: "gm", isGM: true });
  await executeMedicalCommand({
    type: "medical.disease.applyTreatment", commandId: "attested", expectedMedicalRevision: 0,
    ...revisions([patient, practitioner], [consumption.uuid]),
    patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    diseaseItemUuid: consumption.uuid, nightId: "night-2",
    gmAttestation: { reason: "Bitter bark-and-spirits diet prepared." },
  }, attested.env);
  assert.equal(consumption.system.treatment.gmAttestation.userId, "gm");
});

test("stable domain retries return the original result without another mutation", async () => {
  const target = actor("Actor.patient");
  target.system.conditions = [{ id: "fatigue", rating: 3 }];
  const fixture = environment([target]);
  const first = await executeMedicalCommand({
    type: "medical.rest.resolve", commandId: "rest-1", expectedMedicalRevision: 0,
    ...revisions([target]), actorUuid: target.uuid, nightId: "night-7",
  }, fixture.env);
  const afterFirst = structuredClone(target.system);
  const second = await executeMedicalCommand({
    type: "medical.rest.resolve", commandId: "rest-2", expectedMedicalRevision: 1,
    ...revisions([target]), actorUuid: target.uuid, nightId: "night-7",
  }, fixture.env);
  assert.deepEqual(second.data, first.data);
  assert.deepEqual(target.system, afterFirst);
  assert.equal(second.events.length, 0);
  assert.equal(fixture.state().revision, 1);
  assert.equal(fixture.state().receipts.length, 1);
});

test("GM recovery retries a compensated treatment with the original persisted Check", async () => {
  const patient = actor("Actor.patient"); const practitioner = actor("Actor.practitioner");
  const injury = addMedicalAidInjury(patient);
  const fixture = environment([patient, practitioner], { id: "gm", isGM: true }, {
    check: checkReceipt(practitioner.uuid, "medical-aid", 4, "victory"),
  });
  await executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "propose", expectedMedicalRevision: 0, caseId: "case-recovery",
    ...revisions([patient, practitioner], [injury.uuid]),
    kind: "medicalAid", patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
    injuryItemUuid: injury.uuid, consentUserId: "gm",
  }, fixture.env);
  const normalWrite = fixture.env.write;
  let failFinal = true;
  fixture.env.write = async (next) => {
    if (failFinal && next.events.length > fixture.state().events.length) {
      failFinal = false;
      throw new Error("injected ledger commit failure");
    }
    await normalWrite(next);
  };
  await assert.rejects(() => executeMedicalCommand({
    type: "medical.treatment.primary.resolve", commandId: "failed-resolution", expectedMedicalRevision: 1,
    ...revisions([patient, practitioner], [injury.uuid]),
    caseId: "case-recovery", checkReceiptUuid: "check",
  }, fixture.env), /injected ledger commit failure/);
  assert.equal(patient.items.some((entry: any) => entry.id === "injury-1"), true);
  assert.equal(fixture.state().receipts.find((entry: any) => entry.commandId === "failed-resolution")?.status, "compensated");
  assert.equal(fixture.state().treatmentCases[0].phase, "compensated");
  assert.equal(fixture.state().treatmentCases[0].recovery.resumePhase, "awaitingPrimaryCheck");

  const recovered = await executeMedicalCommand({
    type: "medical.treatment.recover", commandId: "recover-resolution", expectedMedicalRevision: 1,
    ...revisions([patient, practitioner], [injury.uuid]),
    caseId: "case-recovery", failedCommandId: "failed-resolution", reason: "Retry restored transaction.",
  }, fixture.env);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.data?.recoveredFromCommandId, "failed-resolution");
  assert.equal(fixture.state().treatmentCases[0].phase, "completed");
  assert.equal(fixture.state().treatmentCases[0].recovery, undefined);
  assert.equal(patient.items.find((entry: any) => entry.id === "aid-injury")?.system.active, false);
});

test("Condition care allocates selected reversible sources and never consumes permanent contributions", async () => {
  const target = actor("Actor.patient");
  seedConditions(target, [
    { id: "bleed", rating: 3, label: "First wound" },
    { id: "bleed", rating: 2, label: "Permanent anatomy", reversible: false },
  ]);
  const fixture = environment([target]);
  const result = await executeMedicalCommand({
    type: "medical.condition.care", commandId: "care", expectedMedicalRevision: 0,
    expectedActorRevisions: [{ actorUuid: target.uuid, effectRevision: 0, inventoryRevision: 0 }],
    expectedItemRevisions: [], actorUuid: target.uuid, conditionId: "bleed", amount: 2,
    sourceContributionId: "seed-0",
  }, fixture.env);
  assert.equal(result.data?.amount, 2);
  assert.equal(target.system.conditions.find((entry: any) => entry.id === "bleed")?.rating, 3);
  assert.equal(target.system.effects.manualContributions.find((entry: any) => entry.reason === "medical-source:seed-0")?.effect.definition.delta, -2);
  await assert.rejects(() => executeMedicalCommand({
    type: "medical.condition.care", commandId: "permanent", expectedMedicalRevision: 1,
    expectedActorRevisions: [{ actorUuid: target.uuid, effectRevision: 1, inventoryRevision: 0 }],
    expectedItemRevisions: [], actorUuid: target.uuid, conditionId: "bleed", amount: 2,
    sourceContributionId: "seed-1",
  }, fixture.env), /SOURCE_NOT_REVERSIBLE/);
});

test("rest preserves Lingering Fatigue while mortality resolves one combined end-turn threshold", async () => {
  const resting = actor("Actor.resting");
  seedConditions(resting, [
    { id: "fatigue", rating: 2, label: "Lingering Disease Quarrel" },
    { id: "fatigue", rating: 3, label: "Travel fatigue" },
  ]);
  const restFixture = environment([resting]);
  const rest = await executeMedicalCommand({
    type: "medical.rest.resolve", commandId: "rest", expectedMedicalRevision: 0,
    expectedActorRevisions: [{ actorUuid: resting.uuid, effectRevision: 0, inventoryRevision: 0 }],
    expectedItemRevisions: [], actorUuid: resting.uuid, nightId: "night-1", quality: "good",
    evidence: [{ type: "item", referenceUuid: "Item.clean-bedding" }],
  }, restFixture.env);
  assert.equal(rest.data?.fatigueRemoved, 3);
  assert.equal(resting.system.conditions.find((entry: any) => entry.id === "fatigue")?.rating, 2);

  const endangered = actor("Actor.endangered");
  seedConditions(endangered, [
    { id: "aflame", rating: 1 }, { id: "bleed", rating: 1 }, { id: "poison", rating: 1 },
  ]);
  const mortality = environment([endangered], { id: "gm", isGM: true }, {
    survive: checkReceipt(endangered.uuid, "quarrel", 3, "victoryAtCost"),
  });
  const result = await executeMedicalCommand({
    type: "medical.actorRound.resolve", commandId: "round", expectedMedicalRevision: 0,
    expectedActorRevisions: [{ actorUuid: endangered.uuid, effectRevision: 0, inventoryRevision: 0 }],
    expectedItemRevisions: [], actorUuid: endangered.uuid, actorTurnId: "combat-1:round-2:actor",
    mortalityRoll: 2, checkReceiptUuid: "survive",
  }, mortality.env);
  assert.equal(result.data?.mortalityTotal, 3);
  assert.equal(result.data?.result, "victoryAtCost");
  assert.equal(endangered.system.conditions.some((entry: any) => ["aflame", "bleed", "poison"].includes(entry.id)), false);
  assert.equal(endangered.system.effects.mortalResults.length, 0);
});

test("Medical Aid resolves Victory, Victory at a Cost, and Failure from authoritative net Hits", async () => {
  for (const scenario of [
    { id: "victory", hits: 4, phase: "completed", active: false, stress: 0 },
    { id: "cost", hits: 3, phase: "completed", active: false, stress: 2 },
    { id: "failure", hits: 2, phase: "completed", active: true, stress: 0 },
  ]) {
    const patient = actor(`Actor.patient-${scenario.id}`);
    const practitioner = actor(`Actor.practitioner-${scenario.id}`);
    const injury = addMedicalAidInjury(patient);
    const receipt = checkReceipt(practitioner.uuid, "medical-aid", scenario.hits);
    const fixture = environment([patient, practitioner], { id: "player", isGM: false }, { check: receipt });
    await executeMedicalCommand({
      type: "medical.treatment.propose", commandId: `propose-${scenario.id}`, expectedMedicalRevision: 0,
      caseId: `case-${scenario.id}`, ...currentRevisions([patient, practitioner], [injury.uuid]),
      kind: "medicalAid", patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
      injuryItemUuid: injury.uuid,
    }, fixture.env);
    const result = await executeMedicalCommand({
      type: "medical.treatment.primary.resolve", commandId: `resolve-${scenario.id}`, expectedMedicalRevision: 1,
      caseId: `case-${scenario.id}`, checkReceiptUuid: "check",
      ...currentRevisions([patient, practitioner], [injury.uuid]),
    }, fixture.env);
    assert.equal(result.data?.phase, scenario.phase);
    assert.equal(injury.system.active !== false, scenario.active);
    assert.equal(patient.system.conditions.find((entry: any) => entry.id === "stress")?.rating ?? 0, scenario.stress);
    assert.equal(fixture.state().treatmentCases[0].primary.checkSnapshot.setup.context.actorUuid, practitioner.uuid);
  }
});

test("Surgery applies canonical targets, mandatory After Care, different providers, and exact failures", async () => {
  const standardPatient = actor("Actor.standard-patient");
  const standardPractitioner = actor("Actor.standard-practitioner");
  const standard = environment([standardPatient, standardPractitioner], { id: "player", isGM: false }, {
    standard: checkReceipt(standardPractitioner.uuid, "surgery", 9),
  });
  await executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "standard-propose", expectedMedicalRevision: 0, caseId: "standard",
    ...currentRevisions([standardPatient, standardPractitioner], [`${standardPatient.uuid}.Item.injury-1`]),
    kind: "standardSurgery", patientActorUuid: standardPatient.uuid, practitionerActorUuid: standardPractitioner.uuid,
    injuryItemUuid: `${standardPatient.uuid}.Item.injury-1`,
  }, standard.env);
  assert.equal(standard.state().treatmentCases[0].targetHits, 8);
  await executeMedicalCommand({
    type: "medical.treatment.primary.resolve", commandId: "standard-resolve", expectedMedicalRevision: 1,
    caseId: "standard", checkReceiptUuid: "standard",
    ...currentRevisions([standardPatient, standardPractitioner], [`${standardPatient.uuid}.Item.injury-1`]),
  }, standard.env);
  assert.equal(standard.state().treatmentCases[0].phase, "completed");

  const patient = actor("Actor.advanced-patient");
  const surgeon = actor("Actor.surgeon");
  const afterCareProvider = actor("Actor.after-care");
  const fixture = environment([patient, surgeon, afterCareProvider], { id: "gm", isGM: true }, {
    surgery: checkReceipt(surgeon.uuid, "surgery", 7),
    afterCare: checkReceipt(afterCareProvider.uuid, "after-care", 4),
  });
  await executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "advanced-propose", expectedMedicalRevision: 0, caseId: "advanced",
    ...currentRevisions([patient, surgeon], [`${patient.uuid}.Item.injury-1`, `${surgeon.uuid}.Item.tools`]),
    kind: "advancedSurgery", patientActorUuid: patient.uuid, practitionerActorUuid: surgeon.uuid,
    injuryItemUuid: `${patient.uuid}.Item.injury-1`, procedureId: "eyeReinsertion",
  }, fixture.env);
  await executeMedicalCommand({
    type: "medical.treatment.primary.resolve", commandId: "advanced-primary", expectedMedicalRevision: 1,
    caseId: "advanced", checkReceiptUuid: "surgery",
    ...currentRevisions([patient, surgeon], [`${patient.uuid}.Item.injury-1`, `${surgeon.uuid}.Item.tools`]),
  }, fixture.env);
  assert.equal(fixture.state().treatmentCases[0].phase, "awaitingAfterCare");
  const reloaded = normalizeMedicalState(JSON.parse(JSON.stringify(fixture.state())));
  assert.equal(reloaded.treatmentCases[0].phase, "awaitingAfterCare");
  await executeMedicalCommand({
    type: "medical.treatment.afterCare.resolve", commandId: "advanced-after-care", expectedMedicalRevision: 2,
    caseId: "advanced", checkReceiptUuid: "afterCare", practitionerActorUuid: afterCareProvider.uuid,
    ...currentRevisions([patient, afterCareProvider], [`${patient.uuid}.Item.injury-1`]),
  }, fixture.env);
  assert.equal(fixture.state().treatmentCases[0].phase, "completed");
  assert.equal(fixture.state().treatmentCases[0].afterCarePractitionerActorUuid, afterCareProvider.uuid);

  for (const failure of [
    { id: "permanent", canonicalEntryId: "head.eye.left.8", name: "Popped Out Eye", procedureId: "eyeReinsertion", expected: "failedPermanent" },
    { id: "fatal", canonicalEntryId: "head.neck.7", name: "Larynx Shut", procedureId: "airwayClearance", expected: "failedFatal" },
  ]) {
    const failedPatient = actor(`Actor.${failure.id}-patient`);
    const failedSurgeon = actor(`Actor.${failure.id}-surgeon`);
    const injury = failedPatient.items.find((entry: any) => entry.id === "injury-1");
    injury.name = failure.name; injury.system.canonicalEntryId = failure.canonicalEntryId;
    const failed = environment([failedPatient, failedSurgeon], { id: "gm", isGM: true }, {
      check: checkReceipt(failedSurgeon.uuid, "surgery", 0),
    });
    await executeMedicalCommand({
      type: "medical.treatment.propose", commandId: `${failure.id}-propose`, expectedMedicalRevision: 0,
      caseId: failure.id, ...currentRevisions([failedPatient, failedSurgeon], [injury.uuid, `${failedSurgeon.uuid}.Item.tools`]),
      kind: "advancedSurgery", patientActorUuid: failedPatient.uuid, practitionerActorUuid: failedSurgeon.uuid,
      injuryItemUuid: injury.uuid, procedureId: failure.procedureId as any,
    }, failed.env);
    await executeMedicalCommand({
      type: "medical.treatment.primary.resolve", commandId: `${failure.id}-resolve`, expectedMedicalRevision: 1,
      caseId: failure.id, checkReceiptUuid: "check",
      ...currentRevisions([failedPatient, failedSurgeon], [injury.uuid, `${failedSurgeon.uuid}.Item.tools`]),
    }, failed.env);
    assert.equal(failed.state().treatmentCases[0].phase, failure.expected);
    assert.equal(failedPatient.system.effects.mortalResults.length, failure.id === "fatal" ? 1 : 0);
    assert.equal(failedPatient.items.includes(injury), true);
  }
});

test("Advanced Surgery modifiers are phase-scoped, mutually exclusive, and tool break commits once", async () => {
  const patient = actor("Actor.mod-patient"); const surgeon = actor("Actor.mod-surgeon");
  const toolUuid = `${surgeon.uuid}.Item.tools`;
  const checkResolution = provisionalToolCheckResolution(surgeon.uuid, toolUuid);
  const check = {
      ...checkReceipt(surgeon.uuid, "surgery", 7),
      resolutionId: checkResolution.resolutionId,
      snapshot: {
        resolution: checkResolution,
        evaluation: checkResolution.evaluation,
        setup: {
          context: { actorUuid: surgeon.uuid, purpose: "surgery" },
          selectedModifierIds: ["medical-tool-break:tools"],
          evaluation: checkResolution.evaluation,
        },
      },
    };
  const fixture = environment([patient, surgeon], { id: "gm", isGM: true }, { check });
  const indexed: any[] = [];
  fixture.env.indexResolutions = async (records, caseId) => {
    indexed.push({ records: structuredClone(records), caseId });
  };
  const base = {
    type: "medical.treatment.propose" as const, expectedMedicalRevision: 0,
    ...currentRevisions([patient, surgeon], [`${patient.uuid}.Item.injury-1`, `${surgeon.uuid}.Item.tools`]),
    kind: "advancedSurgery" as const, patientActorUuid: patient.uuid, practitionerActorUuid: surgeon.uuid,
    injuryItemUuid: `${patient.uuid}.Item.injury-1`, procedureId: "eyeReinsertion" as const,
  };
  await assert.rejects(() => executeMedicalCommand({
    ...base, commandId: "exclusive-team", caseId: "exclusive-team",
    modifiers: { extraHands: true, trainedTeam: true },
  }, fixture.env), /TEAM_MODIFIERS_EXCLUSIVE/);
  await assert.rejects(() => executeMedicalCommand({
    ...base, commandId: "exclusive-clean", caseId: "exclusive-clean",
    modifiers: { washed: true, sterile: true },
  }, fixture.env), /ENVIRONMENT_MODIFIERS_EXCLUSIVE/);
  await executeMedicalCommand({
    ...base, commandId: "break-propose", caseId: "break-case", modifiers: { breakSurgeryTools: true },
  }, fixture.env);
  const command = {
    type: "medical.treatment.primary.resolve" as const, commandId: "break-resolve", expectedMedicalRevision: 1,
    caseId: "break-case", checkReceiptUuid: "check",
    ...currentRevisions([patient, surgeon], [`${patient.uuid}.Item.injury-1`, `${surgeon.uuid}.Item.tools`]),
  };
  check.snapshot.resolution.medicalCaseId = "another-case";
  await assert.rejects(() => executeMedicalCommand({
    ...command, commandId: "break-cross-case",
  }, fixture.env), /SURGERY_TOOL_CHECK_CASE_MISMATCH/);
  assert.equal(surgeon.items.some((entry: any) => entry.id === "tools"), true);
  assert.equal(fixture.state().revision, 1);
  check.snapshot.resolution.medicalCaseId = "break-case";
  await executeMedicalCommand(command, fixture.env);
  assert.equal(surgeon.items.some((entry: any) => entry.id === "tools"), false);
  const retry = await executeMedicalCommand(command, fixture.env);
  assert.equal(retry.events.length, 0);
  assert.equal(fixture.state().treatmentCases[0].toolCommitments[0].committed, true);
  assert.equal(fixture.state().treatmentCases[0].primary.resolutionId, "check-resolution-tools");
  assert.equal(fixture.state().treatmentCases[0].resolutionRecords.length, 2);
  assert.deepEqual(fixture.state().treatmentCases[0].resolutionRecords.map((entry: any) => entry.domain), ["medical", "inventory"]);
  assert.equal(fixture.state().treatmentCases[0].resolutionRecords[0].links[0].resolutionId, "check-resolution-tools");
  assert.equal(fixture.state().treatmentCases[0].resolutionRecords[1].outputSnapshot.itemDeleted, true);
  assert.equal(indexed.length, 1);
  assert.equal(indexed[0].caseId, "break-case");
});

test("Disease nights persist ordered symptoms, one-night treatment, deprivation, break cleanup, and idempotency", async () => {
  const patient = actor("Actor.disease-patient");
  const disease = addDisease(patient, "trench-bite");
  const fixture = environment([patient], { id: "gm", isGM: true }, {
    failure: checkReceipt(patient.uuid, "quarrel", 0),
  });
  const failure = await executeMedicalCommand({
    type: "medical.disease.resolveNight", commandId: "disease-night", expectedMedicalRevision: 0,
    ...currentRevisions([patient], [disease.uuid]), patientActorUuid: patient.uuid,
    diseaseItemUuid: disease.uuid, nightId: "night-1", checkReceiptUuid: "failure",
  }, fixture.env);
  assert.equal(failure.data?.hitsAfter, 4);
  assert.deepEqual(disease.system.nightlyHistory[0].generatedSymptoms.map((entry: any) => entry.symptomId), ["sleep-deprived", "sleep-deprived"]);
  assert.equal(disease.system.temporaryDeprivations.length, 2);
  assert.equal(disease.system.temporaryDeprivations[0].status, "needsClockResolution");
  const replay = await executeMedicalCommand({
    type: "medical.disease.resolveNight", commandId: "disease-night-replay", expectedMedicalRevision: 1,
    ...currentRevisions([patient], [disease.uuid]), patientActorUuid: patient.uuid,
    diseaseItemUuid: disease.uuid, nightId: "night-1", checkReceiptUuid: "failure",
  }, fixture.env);
  assert.equal(replay.events.length, 0);
  assert.equal(disease.system.nightlyHistory.length, 1);
  const effectId = disease.system.temporaryDeprivations[0].effectId;
  await executeMedicalCommand({
    type: "medical.deprivation.resolveDay", commandId: "resolve-day", expectedMedicalRevision: 1,
    ...currentRevisions([patient], [disease.uuid]), actorUuid: patient.uuid, diseaseItemUuid: disease.uuid,
    effectId, reason: "A campaign day elapsed.",
  }, fixture.env);
  assert.equal(disease.system.temporaryDeprivations.find((entry: any) => entry.effectId === effectId).status, "expired");

  const corpse = addDisease(patient, "corpseblight");
  fixture.env.resolveCheckReceipt = async (uuid) => ({
    ...checkReceipt(patient.uuid, "quarrel", Number(uuid)),
  });
  await executeMedicalCommand({
    type: "medical.disease.resolveNight", commandId: "corpse-fail", expectedMedicalRevision: 2,
    ...currentRevisions([patient], [corpse.uuid]), patientActorUuid: patient.uuid,
    diseaseItemUuid: corpse.uuid, nightId: "corpse-1", checkReceiptUuid: "0",
  }, fixture.env);
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "fatigue")?.rating, 4);
  for (const [index, hits] of [7, 5, 3].entries()) {
    await executeMedicalCommand({
      type: "medical.disease.resolveNight", commandId: `corpse-win-${index}`, expectedMedicalRevision: 3 + index,
      ...currentRevisions([patient], [corpse.uuid]), patientActorUuid: patient.uuid,
      diseaseItemUuid: corpse.uuid, nightId: `corpse-${index + 2}`, checkReceiptUuid: String(hits),
    }, fixture.env);
  }
  assert.equal(corpse.system.state, "broken");
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "fatigue")?.rating ?? 0, 0);
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "infect")?.rating, 2);
});

test("Disease treatment suppresses exactly two ordered applications and is consumed for that night", async () => {
  const patient = actor("Actor.treated-disease"); const practitioner = actor("Actor.treatment-provider");
  const disease = addDisease(patient, "corpseblight");
  const fixture = environment([patient, practitioner], { id: "gm", isGM: true }, {
    failure: checkReceipt(patient.uuid, "quarrel", 0),
  });
  await executeMedicalCommand({
    type: "medical.disease.applyTreatment", commandId: "prepare-treatment", expectedMedicalRevision: 0,
    ...currentRevisions([patient, practitioner], [disease.uuid]), patientActorUuid: patient.uuid,
    practitionerActorUuid: practitioner.uuid, diseaseItemUuid: disease.uuid, nightId: "night-treated",
    gmAttestation: { reason: "Canonical crushed-beetle and honey salve prepared." },
  }, fixture.env);
  await executeMedicalCommand({
    type: "medical.disease.resolveNight", commandId: "treated-night", expectedMedicalRevision: 1,
    ...currentRevisions([patient], [disease.uuid]), patientActorUuid: patient.uuid,
    diseaseItemUuid: disease.uuid, nightId: "night-treated", checkReceiptUuid: "failure",
  }, fixture.env);
  const history = disease.system.nightlyHistory[0];
  assert.equal(history.suppressedSymptoms.length, 2);
  assert.deepEqual(history.suppressedSymptoms.map((entry: any) => entry.symptomId), ["infect", "infect"]);
  assert.equal(history.appliedSymptoms.filter((entry: any) => entry.symptomId === "fatigue").length, 4);
  assert.equal(disease.system.treatment, null);
  fixture.env.resolveCheckReceipt = async () => checkReceipt(patient.uuid, "quarrel", 2);
  await executeMedicalCommand({
    type: "medical.disease.resolveNight", commandId: "untreated-next-night", expectedMedicalRevision: 2,
    ...currentRevisions([patient], [disease.uuid]), patientActorUuid: patient.uuid,
    diseaseItemUuid: disease.uuid, nightId: "night-untreated", checkReceiptUuid: "next-failure",
  }, fixture.env);
  assert.equal(disease.system.nightlyHistory[1].suppressedSymptoms.length, 0);
});

test("breaking Consumption removes until-break Pain but preserves fixed Poison", async () => {
  const patient = actor("Actor.consumption-break");
  const disease = addDisease(patient, "consumption");
  const fixture = environment([patient], { id: "gm", isGM: true });
  fixture.env.resolveCheckReceipt = async (uuid) => checkReceipt(patient.uuid, "quarrel", Number(uuid));
  await executeMedicalCommand({
    type: "medical.disease.resolveNight", commandId: "consumption-failure", expectedMedicalRevision: 0,
    ...currentRevisions([patient], [disease.uuid]), patientActorUuid: patient.uuid,
    diseaseItemUuid: disease.uuid, nightId: "consumption-1", checkReceiptUuid: "0",
  }, fixture.env);
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "poison").rating, 3);
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "pain").rating, 6);
  for (const [index, hits] of [9, 7, 5, 3].entries()) {
    await executeMedicalCommand({
      type: "medical.disease.resolveNight", commandId: `consumption-win-${index}`, expectedMedicalRevision: 1 + index,
      ...currentRevisions([patient], [disease.uuid]), patientActorUuid: patient.uuid,
      diseaseItemUuid: disease.uuid, nightId: `consumption-${index + 2}`, checkReceiptUuid: String(hits),
    }, fixture.env);
  }
  assert.equal(disease.system.state, "broken");
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "pain")?.rating ?? 0, 0);
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "poison").rating, 3);
});

test("all supported care tools, passive intervals, failed Checks, and Switchel day limits are authoritative", async () => {
  const cases = [
    ["aflame", "trapping.waterskin", 2],
    ["bleed", "trapping.bandages", 2],
    ["poison", "trapping.leech-jar", 2],
    ["pain", "trapping.rum-bottle", 2],
    ["stun", "trapping.smelling-salts", 2],
    ["fatigue", "trapping.switchel", 1],
  ] as const;
  for (const [conditionId, catalogId, expected] of cases) {
    const target = actor(`Actor.tool-${conditionId}`);
    seedConditions(target, [{ id: conditionId, rating: 4 }]);
    const tool = addTool(target, catalogId);
    const fixture = environment([target]);
    await executeMedicalCommand({
      type: "medical.condition.care", commandId: `care-${conditionId}`, expectedMedicalRevision: 0,
      ...currentRevisions([target], [tool.uuid]), actorUuid: target.uuid, conditionId,
      toolItemUuid: tool.uuid, ...(conditionId === "fatigue" ? { intervalId: "day:1" } : {}),
    }, fixture.env);
    assert.equal(target.system.conditions.find((entry: any) => entry.id === conditionId)?.rating, 4 - expected);
    if (conditionId === "fatigue") {
      await assert.rejects(() => executeMedicalCommand({
        type: "medical.condition.care", commandId: "switchel-repeat", expectedMedicalRevision: 1,
        ...currentRevisions([target], [tool.uuid]), actorUuid: target.uuid, conditionId,
        toolItemUuid: tool.uuid, intervalId: "day:1",
      }, fixture.env), /INTERVAL_ALREADY_RESOLVED|ALREADY_USED_TODAY/);
    }
  }

  const checked = actor("Actor.checked-care");
  seedConditions(checked, [{ id: "bleed", rating: 5 }]);
  const checkedFixture = environment([checked], { id: "player", isGM: false }, {
    success: checkReceipt(checked.uuid, "general", 3, "success"),
    failure: checkReceipt(checked.uuid, "general", -1, "failure"),
  });
  await executeMedicalCommand({
    type: "medical.condition.care", commandId: "failed-care", expectedMedicalRevision: 0,
    ...currentRevisions([checked]), actorUuid: checked.uuid, conditionId: "bleed", checkReceiptUuid: "failure",
  }, checkedFixture.env);
  assert.equal(checked.system.conditions.find((entry: any) => entry.id === "bleed").rating, 5);
  await executeMedicalCommand({
    type: "medical.condition.care", commandId: "successful-care", expectedMedicalRevision: 1,
    ...currentRevisions([checked]), actorUuid: checked.uuid, conditionId: "bleed", checkReceiptUuid: "success",
  }, checkedFixture.env);
  assert.equal(checked.system.conditions.find((entry: any) => entry.id === "bleed").rating, 2);
  for (const [conditionId, interval] of [
    ["blind", "hour:1"], ["deaf", "hour:1"], ["pain", "hour:1"],
    ["entangle", "round:1"], ["helpless", "round:1"], ["stun", "round:1"],
  ] as const) {
    const passiveActor = actor(`Actor.passive-${conditionId}`);
    seedConditions(passiveActor, [{ id: conditionId, rating: 2 }]);
    const passiveFixture = environment([passiveActor]);
    await executeMedicalCommand({
      type: "medical.condition.care", commandId: `passive-${conditionId}`, expectedMedicalRevision: 0,
      ...currentRevisions([passiveActor]), actorUuid: passiveActor.uuid, conditionId, intervalId: interval,
    }, passiveFixture.env);
    assert.equal(passiveActor.system.conditions.find((entry: any) => entry.id === conditionId).rating, 1);
    await assert.rejects(() => executeMedicalCommand({
      type: "medical.condition.care", commandId: `wrong-${conditionId}`, expectedMedicalRevision: 1,
      ...currentRevisions([passiveActor]), actorUuid: passiveActor.uuid, conditionId,
      intervalId: interval.startsWith("hour:") ? "round:2" : "hour:2",
    }, passiveFixture.env), /PASSIVE_INTERVAL_NOT_APPLICABLE/);
  }
});

test("mortality failure retains the Actor and Trauma recovery requires player proposal plus GM confirmation", async () => {
  const endangered = actor("Actor.mortal");
  seedConditions(endangered, [{ id: "aflame", rating: 1 }, { id: "bleed", rating: 1 }, { id: "poison", rating: 1 }]);
  const mortality = environment([endangered], { id: "gm", isGM: true }, {
    fail: checkReceipt(endangered.uuid, "quarrel", 2),
  });
  await executeMedicalCommand({
    type: "medical.actorRound.resolve", commandId: "mortal-round", expectedMedicalRevision: 0,
    ...currentRevisions([endangered]), actorUuid: endangered.uuid, actorTurnId: "turn:1",
    mortalityRoll: 2, checkReceiptUuid: "fail",
  }, mortality.env);
  assert.equal(endangered.system.effects.mortalResults[0].result, "dead");
  assert.equal(endangered.uuid, "Actor.mortal");

  const owned = actor("Actor.owned-mortality");
  seedConditions(owned, [{ id: "bleed", rating: 1 }]);
  const ownerMortality = environment([owned], { id: "player", isGM: false }, {
    survive: checkReceipt(owned.uuid, "quarrel", 2),
  });
  ownerMortality.env.resolveMortalityRollReceipt = async () => ({
    actorUuid: owned.uuid, actorTurnId: "owned-turn", mortalityRoll: 1, mortalityTotal: 1,
  });
  await assert.rejects(() => executeMedicalCommand({
    type: "medical.actorRound.resolve", commandId: "owner-missing-roll-receipt", expectedMedicalRevision: 0,
    ...currentRevisions([owned]), actorUuid: owned.uuid, actorTurnId: "owned-turn",
    mortalityRoll: 1, checkReceiptUuid: "survive",
  }, ownerMortality.env), /MORTALITY_ROLL_RECEIPT_REQUIRED/);
  await executeMedicalCommand({
    type: "medical.actorRound.resolve", commandId: "owner-authoritative-roll", expectedMedicalRevision: 0,
    ...currentRevisions([owned]), actorUuid: owned.uuid, actorTurnId: "owned-turn",
    mortalityRoll: 1, mortalityRollReceiptUuid: "ChatMessage.roll", checkReceiptUuid: "survive",
  }, ownerMortality.env);
  assert.equal(owned.system.conditions.some((entry: any) => entry.id === "bleed"), false);

  const recovering = actor("Actor.trauma");
  seedConditions(recovering, [{ id: "trauma", rating: 5 }]);
  const represented: any = { id: "player", isGM: false };
  const recovery = environment([recovering], represented);
  await executeMedicalCommand({
    type: "medical.trauma.propose", commandId: "trauma-propose", expectedMedicalRevision: 0,
    ...currentRevisions([recovering]), actorUuid: recovering.uuid, proposalId: "proposal",
  }, recovery.env);
  represented.id = "gm"; represented.isGM = true;
  const command = {
    type: "medical.trauma.recover" as const, commandId: "trauma-recover", expectedMedicalRevision: 1,
    ...currentRevisions([recovering]), actorUuid: recovering.uuid, recoveryId: "recovery",
    proposalId: "proposal", amount: 4,
  };
  await executeMedicalCommand(command, recovery.env);
  assert.equal(recovering.system.conditions.find((entry: any) => entry.id === "trauma").rating, 1);
  assert.equal(recovery.state().traumaRecoveryProposals[0].state, "completed");
  const retry = await executeMedicalCommand(command, recovery.env);
  assert.equal(retry.events.length, 0);
  assert.equal(recovering.system.conditions.find((entry: any) => entry.id === "trauma").rating, 1);
});

test("ChatMessage failure compensates documents and ledger before emitting public events", async () => {
  const target = actor("Actor.chat-failure");
  seedConditions(target, [{ id: "fatigue", rating: 3 }]);
  const fixture = environment([target]);
  fixture.env.postCard = async () => { throw new Error("injected ChatMessage failure"); };
  await assert.rejects(() => executeMedicalCommand({
    type: "medical.rest.resolve", commandId: "chat-failure", expectedMedicalRevision: 0,
    ...currentRevisions([target]), actorUuid: target.uuid, nightId: "night",
  }, fixture.env), /injected ChatMessage failure/);
  assert.equal(target.system.conditions.find((entry: any) => entry.id === "fatigue").rating, 3);
  assert.equal(fixture.state().revision, 0);
  assert.equal(fixture.state().events.length, 0);
  assert.equal(fixture.events.length, 0);
  assert.equal(fixture.state().receipts[0].status, "compensated");
  assert.equal(fixture.state().receipts[0].recoverySnapshot.documents[0].actorUuid, target.uuid);
});

test("completed medical receipts discard redundant recovery snapshots while recovery receipts preserve them", () => {
  const snapshot = {
    actorUuids: ["Actor.patient"], itemUuids: [], stepIds: ["documents"],
    documents: [{ actorUuid: "Actor.patient", system: { large: "snapshot" }, flags: {}, items: [] }],
  };
  const completed = {
    receiptId: "completed", commandId: "completed", commandHash: "hash", status: "completed",
    revisionBefore: 0, resultingRevision: 1, preparedAt: 1, completedAt: 2, eventIds: [], recoverySnapshot: snapshot,
  };
  const compensated = {
    ...completed, receiptId: "compensated", commandId: "compensated", status: "compensated",
  };
  const normalized = normalizeMedicalState({
    ...defaultMedicalState(),
    treatmentCases: [{ caseId: "case", receipts: [completed, compensated] }],
    receipts: [completed, compensated],
  });
  assert.equal(normalized.receipts[0].recoverySnapshot, undefined);
  assert.equal(normalized.treatmentCases[0].receipts[0].recoverySnapshot, undefined);
  assert.deepEqual(normalized.receipts[1].recoverySnapshot, snapshot);
  assert.deepEqual(normalized.treatmentCases[0].receipts[1].recoverySnapshot, snapshot);
});

test("prepared and compensated snapshots compact completed Disease receipts recursively", () => {
  const nestedCompleted = {
    receiptId: "disease-completed", commandId: "disease-command", commandHash: "hash",
    status: "completed", revisionBefore: 1, resultingRevision: 2,
    preparedAt: 1, completedAt: 2, eventIds: [], request: {},
    recoverySnapshot: { documents: [{ actorUuid: "Actor.recursive" }] },
    result: {},
  };
  const recoverySnapshot = {
    actorUuids: ["Actor.patient"], itemUuids: ["Actor.patient.Item.disease"], stepIds: ["documents"],
    documents: [{
      actorUuid: "Actor.patient", system: {}, flags: {},
      items: [{ type: "disease", system: { receipts: [nestedCompleted] } }],
    }],
  };
  const prepared = {
    receiptId: "prepared", commandId: "prepared", commandHash: "prepared-hash",
    status: "prepared", revisionBefore: 0, preparedAt: 1, eventIds: [], request: {},
    recoverySnapshot,
  };
  const compensated = {
    ...prepared, receiptId: "compensated", commandId: "compensated", status: "compensated",
    resultingRevision: 0, completedAt: 2,
    compensationResult: {
      error: "test", restored: true, completedSteps: ["documents"], failedSteps: [], pendingSteps: [],
    },
  };
  const normalized = normalizeMedicalState({
    ...defaultMedicalState(), receipts: [prepared, compensated],
  });
  for (const receipt of normalized.receipts as any[]) {
    const diseaseReceipt = receipt.recoverySnapshot.documents[0].items[0].system.receipts[0];
    assert.equal(diseaseReceipt.status, "completed");
    assert.equal(diseaseReceipt.recoverySnapshot, undefined);
  }
});

test("canonical Disease normalization compacts completed receipt snapshots", () => {
  const disease = normalizeDiseaseData({
    ...defaultDiseaseData("consumption"),
    receipts: [{
      receiptId: "completed", commandId: "command", commandHash: "hash",
      status: "completed", revisionBefore: 0, resultingRevision: 1,
      preparedAt: 1, completedAt: 2, eventIds: [], request: {},
      recoverySnapshot: { documents: [{ actorUuid: "Actor.patient" }] },
      result: {},
    }],
  });
  assert.equal((disease?.receipts[0] as any).recoverySnapshot, undefined);
});

test("medical eligibility and Advanced procedures use canonical IDs only, never edited names", async () => {
  const patient = actor("Actor.identity-patient"); const surgeon = actor("Actor.identity-surgeon");
  const injury = patient.items.find((entry: any) => entry.id === "injury-1");
  injury.name = "Completely Edited Display Label";
  const valid = environment([patient, surgeon], { id: "gm", isGM: true });
  await assert.doesNotReject(() => executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "id-valid", expectedMedicalRevision: 0, caseId: "id-valid",
    ...currentRevisions([patient, surgeon], [injury.uuid, `${surgeon.uuid}.Item.tools`]), kind: "advancedSurgery",
    patientActorUuid: patient.uuid, practitionerActorUuid: surgeon.uuid, injuryItemUuid: injury.uuid,
    procedureId: "eyeReinsertion",
  }, valid.env));

  const proseOnlyPatient = actor("Actor.prose-patient"); const proseOnlySurgeon = actor("Actor.prose-surgeon");
  const proseOnly = proseOnlyPatient.items.find((entry: any) => entry.id === "injury-1");
  proseOnly.name = "Popped Out Eye"; proseOnly.system.canonicalEntryId = "head.nose.1";
  const invalid = environment([proseOnlyPatient, proseOnlySurgeon], { id: "gm", isGM: true });
  await assert.rejects(() => executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "id-invalid", expectedMedicalRevision: 0, caseId: "id-invalid",
    ...currentRevisions([proseOnlyPatient, proseOnlySurgeon], [proseOnly.uuid, `${proseOnlySurgeon.uuid}.Item.tools`]), kind: "advancedSurgery",
    patientActorUuid: proseOnlyPatient.uuid, practitionerActorUuid: proseOnlySurgeon.uuid,
    injuryItemUuid: proseOnly.uuid, procedureId: "eyeReinsertion",
  }, invalid.env), /INJURY_NOT_ELIGIBLE_FOR_SURGERY|PROCEDURE_MISMATCH/);
});

test("each canonical After Care failure tier creates or links exactly its listed Disease", async () => {
  const rows = [
    { id: "trench", canonical: "head.nose.6", name: "Bent & Broken Nose", procedure: "nasalRealignment", disease: "trench-bite", target: 1 },
    { id: "corpse", canonical: "head.nose.8", name: "Mangled Nose", procedure: "nasalReconstruction", disease: "corpseblight", target: 2 },
    { id: "consumption", canonical: "head.eye.left.8", name: "Popped Out Eye", procedure: "eyeReinsertion", disease: "consumption", target: 3 },
  ] as const;
  for (const row of rows) {
    const patient = actor(`Actor.after-${row.id}`); const surgeon = actor(`Actor.surgeon-${row.id}`);
    const injury = patient.items.find((entry: any) => entry.id === "injury-1");
    injury.name = row.name; injury.system.canonicalEntryId = row.canonical;
    const existingDisease = row.id === "consumption" ? addDisease(patient, row.disease) : undefined;
    const fixture = environment([patient, surgeon], { id: "gm", isGM: true }, {
      primary: checkReceipt(surgeon.uuid, "surgery", 20),
      after: checkReceipt(surgeon.uuid, "after-care", row.target - 1),
    });
    await executeMedicalCommand({
      type: "medical.treatment.propose", commandId: `${row.id}-propose`, expectedMedicalRevision: 0, caseId: row.id,
      ...currentRevisions([patient, surgeon], [injury.uuid, `${surgeon.uuid}.Item.tools`]), kind: "advancedSurgery",
      patientActorUuid: patient.uuid, practitionerActorUuid: surgeon.uuid, injuryItemUuid: injury.uuid,
      procedureId: row.procedure,
    }, fixture.env);
    await executeMedicalCommand({
      type: "medical.treatment.primary.resolve", commandId: `${row.id}-primary`, expectedMedicalRevision: 1,
      ...currentRevisions([patient, surgeon], [injury.uuid, `${surgeon.uuid}.Item.tools`]),
      caseId: row.id, checkReceiptUuid: "primary",
    }, fixture.env);
    await executeMedicalCommand({
      type: "medical.treatment.afterCare.resolve", commandId: `${row.id}-after`, expectedMedicalRevision: 2,
      ...currentRevisions([patient, surgeon], [injury.uuid, ...(existingDisease ? [existingDisease.uuid] : [])]),
      caseId: row.id, checkReceiptUuid: "after",
    }, fixture.env);
    const created = patient.items.filter((entry: any) => entry.type === "disease" && entry.system.diseaseId === row.disease);
    assert.equal(created.length, 1);
    assert.equal(fixture.state().treatmentCases[0].createdDiseaseItemUuid, created[0].uuid);
    if (existingDisease) assert.equal(existingDisease.system.sourceLinks.length, 1);
  }
});

test("contagion ratings one through three preserve GM target authority, cost immunity, and replay", async () => {
  for (const rating of [1, 2, 3]) {
    const source = actor(`Actor.source-${rating}`);
    seedConditions(source, [{ id: "infect", rating }]);
    const disease = addDisease(source, "rotfever");
    const targets = Array.from({ length: rating }, (_, index) => actor(`Actor.target-${rating}-${index}`));
    const checks = Object.fromEntries(targets.map((target, index) => [
      `check-${index}`,
      checkReceipt(target.uuid, "quarrel", index === 0 ? 6 : 5),
    ]));
    const fixture = environment([source, ...targets], { id: "gm", isGM: true }, checks);
    const command = {
      type: "medical.disease.resolveExposure" as const, commandId: `exposure-${rating}`,
      expectedMedicalRevision: 0, ...currentRevisions([source, ...targets], [disease.uuid]),
      sourceActorUuid: source.uuid, diseaseItemUuid: disease.uuid, exposureId: `exposure:${rating}`,
      nightId: "night", targets: targets.map((target, index) => ({
        actorUuid: target.uuid, checkReceiptUuid: `check-${index}`,
      })),
    };
    await executeMedicalCommand(command, fixture.env);
    assert.equal(targets[0].items.some((entry: any) => entry.type === "disease"), false);
    assert.equal(targets.slice(1).every((target) => target.items.filter((entry: any) => entry.type === "disease").length === 1), true);
    const retry = await executeMedicalCommand({
      ...command, commandId: `exposure-${rating}-retry`, expectedMedicalRevision: 1,
      ...currentRevisions([source, ...targets], [disease.uuid]),
    }, fixture.env);
    assert.equal(retry.events.length, 0);
    assert.equal(targets.slice(1).every((target) => target.items.filter((entry: any) => entry.type === "disease").length === 1), true);
  }
});

test("temporary Injury anatomy is removed while a conflicting permanent source remains", async () => {
  const patient = actor("Actor.anatomy-patient"); const surgeon = actor("Actor.anatomy-surgeon");
  const temporary = patient.items.find((entry: any) => entry.id === "injury-1");
  temporary.system.resolvedEffects = [{
    effectIndex: 0,
    definition: {
      type: "anatomy", selector: { type: "matching", partId: "eye", side: "left" },
      integrity: "missing", function: "lost", permanence: "temporary",
    },
    targetInstanceIds: ["humanoid-007"], resolution: "resolved", lifecycle: "active",
  }];
  temporary.system.schemaVersion = 2;
  const permanent: any = {
    id: "permanent-eye", uuid: `${patient.uuid}.Item.permanent-eye`, name: "Destroyed", type: "injury",
    system: {
      schemaVersion: 2, active: true, revision: 0, canonicalEntryId: "head.eye.left.9",
      resolvedEffects: [{
        effectIndex: 0,
        definition: {
          type: "anatomy", selector: { type: "matching", partId: "eye", side: "left" },
          integrity: "missing", function: "lost", permanence: "permanent",
        },
        targetInstanceIds: ["humanoid-007"], resolution: "resolved", lifecycle: "preservedPermanent",
      }],
    },
    toObject: () => ({ _id: permanent.id, name: permanent.name, type: permanent.type, system: structuredClone(permanent.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  patient.items.push(permanent);
  const fixture = environment([patient, surgeon], { id: "gm", isGM: true }, {
    check: checkReceipt(surgeon.uuid, "surgery", 7),
  });
  await executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "anatomy-propose", expectedMedicalRevision: 0, caseId: "anatomy",
    ...currentRevisions([patient, surgeon], [temporary.uuid, `${surgeon.uuid}.Item.tools`]), kind: "advancedSurgery",
    patientActorUuid: patient.uuid, practitionerActorUuid: surgeon.uuid, injuryItemUuid: temporary.uuid,
    procedureId: "eyeReinsertion",
  }, fixture.env);
  await executeMedicalCommand({
    type: "medical.treatment.primary.resolve", commandId: "anatomy-resolve", expectedMedicalRevision: 1,
    ...currentRevisions([patient, surgeon], [temporary.uuid, `${surgeon.uuid}.Item.tools`]),
    caseId: "anatomy", checkReceiptUuid: "check",
  }, fixture.env);
  assert.equal(temporary.system.resolvedEffects[0].lifecycle, "inactive");
  assert.equal(permanent.system.resolvedEffects[0].lifecycle, "preservedPermanent");
});

test("treating one Injury removes only its reversible Condition sources and preserves overlap", async () => {
  const patient = actor("Actor.overlap-patient"); const practitioner = actor("Actor.overlap-practitioner");
  const treated = addMedicalAidInjury(patient);
  treated.system.schemaVersion = 2;
  treated.system.resolvedEffects = [
    {
      effectIndex: 0, definition: { type: "ratedCondition", conditionId: "bleed", rating: 2 },
      targetInstanceIds: [], resolution: "resolved", lifecycle: "active",
    },
    {
      effectIndex: 1, definition: { type: "ratedCondition", conditionId: "pain", rating: 2 },
      targetInstanceIds: [], resolution: "resolved", lifecycle: "active",
    },
  ];
  const overlapping: any = {
    id: "overlap", uuid: `${patient.uuid}.Item.overlap`, name: "Other Wound", type: "injury",
    system: {
      schemaVersion: 2, active: true, revision: 0, canonicalEntryId: "head.eye.left.1",
      resolvedEffects: [{
        effectIndex: 0, definition: { type: "ratedCondition", conditionId: "bleed", rating: 3 },
        targetInstanceIds: [], resolution: "resolved", lifecycle: "active",
      }],
    },
    toObject: () => ({ _id: overlapping.id, name: overlapping.name, type: overlapping.type, system: structuredClone(overlapping.system) }),
    async update(patch: Record<string, any>) { applyPatch(this, patch); },
  };
  patient.items.push(overlapping);
  const projection = reconcileActorEffectState(patient, emptyActorEffectState(), false);
  patient.system.effects = structuredClone(projection.state);
  patient.system.conditions = structuredClone(projection.conditions);
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "bleed").rating, 5);
  const fixture = environment([patient, practitioner], { id: "gm", isGM: true }, {
    check: checkReceipt(practitioner.uuid, "medical-aid", 4),
  });
  await executeMedicalCommand({
    type: "medical.treatment.propose", commandId: "overlap-propose", expectedMedicalRevision: 0, caseId: "overlap",
    ...currentRevisions([patient, practitioner], [treated.uuid]), kind: "medicalAid",
    patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid, injuryItemUuid: treated.uuid,
  }, fixture.env);
  await executeMedicalCommand({
    type: "medical.treatment.primary.resolve", commandId: "overlap-resolve", expectedMedicalRevision: 1,
    ...currentRevisions([patient, practitioner], [treated.uuid]), caseId: "overlap", checkReceiptUuid: "check",
  }, fixture.env);
  assert.equal(patient.system.conditions.find((entry: any) => entry.id === "bleed").rating, 3);
  assert.equal(patient.system.conditions.some((entry: any) => entry.id === "pain"), false);
  assert.equal(overlapping.system.resolvedEffects[0].lifecycle, "active");
});
