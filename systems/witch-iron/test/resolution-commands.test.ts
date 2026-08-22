import assert from "node:assert/strict";
import test from "node:test";
import type {
  ResolutionIndexStateV1,
  ResolutionRecordV1,
  SituationalGrantLedgerV1,
} from "@witch-iron/contracts";
import { createCommandExecutor } from "../src/commands.ts";
import { buildCheckIntentPreview, clearCheckPreviewCache } from "../src/rules-context.ts";
import { emptyResolutionIndex, inverseEligibility } from "../src/resolution-state.ts";
import { emptySituationalGrantLedger } from "../src/rules-state.ts";
import { painConsequenceEvaluation, readActorEffectState } from "../src/effect-state.ts";

function fixture() {
  const weapon: any = {
    id: "blade", uuid: "Actor.test.Item.blade", name: "Blade", type: "weapon",
    system: {
      equipped: true, configurationStatus: "configured", attackMode: "melee",
      checkStatId: "muscle", traitIds: ["accurate:2"], catalogId: "weapon.blade",
      quantity: 1, inventoryLocation: "carried",
    },
  };
  const tool: any = {
    id: "tools", uuid: "Actor.test.Item.tools", name: "Surgery Tools", type: "trapping",
    system: {
      revision: 0, catalogId: "trapping.surgery-tools", quantity: 1,
      inventoryLocation: "carried", equipped: false, configurationStatus: "configured",
    },
  };
  const items: any = {
    get: (id: string) => id === "blade" ? weapon : id === "tools" ? tool : undefined,
    *[Symbol.iterator]() { yield weapon; yield tool; },
  };
  const actor: any = {
    documentName: "Actor", uuid: "Actor.test", name: "Test", type: "descendant",
    isOwner: true, items, testUserPermission: () => true,
    system: {
      abilities: { muscle: { value: 60, bonus: 6 }, intelligence: { value: 50, bonus: 5 }, robustness: { value: 40, bonus: 4 } },
      conditions: [{ id: "pain", rating: 1 }], effects: { revision: 1 },
      inventory: { revision: 1 }, luck: { value: 10, max: 30 },
    },
    async update(changes: Record<string, unknown>) {
      if (changes["system.luck.value"] !== undefined) this.system.luck.value = changes["system.luck.value"];
      if (changes["system.effects"] !== undefined) this.system.effects = structuredClone(changes["system.effects"]);
      if (changes["system.conditions"] !== undefined) this.system.conditions = structuredClone(changes["system.conditions"]);
    },
  };
  let index: ResolutionIndexStateV1 = emptyResolutionIndex();
  let grants: SituationalGrantLedgerV1 = emptySituationalGrantLedger();
  const records = new Map<string, { record: ResolutionRecordV1; documentUuid: string }>();
  let ids = 0;
  const nextId = () => `generated-${++ids}`;
  let currentUser = { id: "player", isGM: false };
  const executor = createCommandExecutor({
    resolveActor: async (uuid) => uuid === actor.uuid ? actor : null,
    user: () => currentUser,
    activeGmId: () => "gm",
    createId: nextId, createDocumentId: nextId, now: () => 100,
    random: () => 0.31,
    emit: () => {},
    readSituationalGrants: () => grants,
    writeSituationalGrants: async (next) => { grants = next; },
    readResolutionIndex: () => index,
    writeResolutionIndex: async (next) => { index = next; },
    findResolution: async (resolutionId) => records.get(resolutionId),
    findResolutionByCommandId: async (commandId) =>
      [...records.values()].find((entry) => entry.record.commandId === commandId),
    persistResolution: async (record) => {
      const documentUuid = `ChatMessage.${record.resolutionId}`;
      records.set(record.resolutionId, { record, documentUuid });
      return documentUuid;
    },
  });
  const preview = (override: Record<string, unknown> = {}) => buildCheckIntentPreview(actor, {
    schemaVersion: 1, actorUuid: actor.uuid, actionId: "combat.weaponAttack",
    statId: "muscle", weaponItemId: "blade", maneuverIds: ["charge"], ...override,
  }, {
    user: { id: "player", isGM: false }, now: () => 100,
    createId: nextId, grantLedger: grants,
  });
  return {
    actor, executor, preview, records,
    setUser(user: { id: string; isGM: boolean }) { currentUser = user; },
    get index() { return index; },
    set index(value: ResolutionIndexStateV1) { index = value; },
  };
}

test("inverse classification, audited Amend, and GM Correct remain append-only and permission-filtered", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  const firstPreview = f.preview();
  const first = await f.executor({
    type: "check.rollV2", commandId: "resolution-source",
    previewId: firstPreview.previewId, sourceRevision: firstPreview.sourceRevision,
    contextDigest: firstPreview.contextDigest,
    selectedIds: firstPreview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  });
  assert.equal(first.ok, true, first.error);
  const sourceId = (first.data as any).resolutionId as string;
  const sourceOutput = structuredClone(f.records.get(sourceId)!.record.outputSnapshot);
  const sourceRecord = f.records.get(sourceId)!.record;
  assert.deepEqual(inverseEligibility(sourceRecord), {
    eligible: false, reasonCode: "randomnessNotReversible", blockingResolutionIds: [],
  });
  assert.deepEqual(inverseEligibility({ ...sourceRecord, outputSnapshot: undefined }), {
    eligible: false, reasonCode: "noRegisteredInverse", blockingResolutionIds: [],
  });
  assert.deepEqual(inverseEligibility({
    ...sourceRecord, outputSnapshot: undefined, committedCostReceiptIds: ["cost-receipt"],
  }), { eligible: false, reasonCode: "costNotReversible", blockingResolutionIds: [] });
  assert.deepEqual(inverseEligibility({
    ...sourceRecord, outputSnapshot: undefined, appliedConsequenceReceiptIds: ["consequence-receipt"],
  }), { eligible: false, reasonCode: "consequenceNotReversible", blockingResolutionIds: [] });
  assert.deepEqual(inverseEligibility({ ...sourceRecord, status: "superseded" }), {
    eligible: false, reasonCode: "alreadySuperseded", blockingResolutionIds: [],
  });

  const invalidReason = await f.executor({
    type: "resolution.amend", commandId: "amend-invalid-reason",
    resolutionId: sourceId, expectedResolutionRevision: 0,
    amendment: { kind: "auditAnnotation", reasonCode: "invented", note: "No." },
  } as any);
  assert.equal(invalidReason.ok, false);
  assert.match(invalidReason.error ?? "", /RESOLUTION_REASON_INVALID/);

  const unsafeNote = await f.executor({
    type: "resolution.amend", commandId: "amend-unsafe-note",
    resolutionId: sourceId, expectedResolutionRevision: 0,
    amendment: { kind: "auditAnnotation", reasonCode: "gmRuling", note: "<b>unsafe</b>" },
  });
  assert.equal(unsafeNote.ok, false);
  assert.match(unsafeNote.error ?? "", /RESOLUTION_NOTE_INVALID/);

  f.actor.isOwner = false;
  f.actor.testUserPermission = () => false;
  const hidden = await f.executor({
    type: "resolution.amend", commandId: "amend-hidden",
    resolutionId: sourceId, expectedResolutionRevision: 0,
    amendment: { kind: "auditAnnotation", reasonCode: "gmRuling", note: "Hidden." },
  });
  assert.equal(hidden.ok, false);
  assert.match(hidden.error ?? "", /RESOLUTION_PERMISSION_DENIED/);
  f.actor.isOwner = true;
  f.actor.testUserPermission = () => true;

  const amended = await f.executor({
    type: "resolution.amend", commandId: "amend-visible",
    resolutionId: sourceId, expectedResolutionRevision: 0,
    amendment: { kind: "auditAnnotation", reasonCode: "gmRuling", note: "Audited context only." },
  });
  assert.equal(amended.ok, true, amended.error);
  const amendedRecord = amended.data as ResolutionRecordV1;
  assert.equal(amendedRecord.commandType, "resolution.amend");
  assert.equal(amendedRecord.note, "Audited context only.");
  assert.deepEqual(amendedRecord.outputSnapshot, sourceOutput);
  assert.ok(amendedRecord.links.some((link) => link.relation === "amended" && link.resolutionId === sourceId));

  const secondPreview = f.preview();
  const second = await f.executor({
    type: "check.rollV2", commandId: "resolution-replacement",
    previewId: secondPreview.previewId, sourceRevision: secondPreview.sourceRevision,
    contextDigest: secondPreview.contextDigest,
    selectedIds: secondPreview.legalSelections.map((entry) => entry.selectionId), roll: 42,
  });
  assert.equal(second.ok, true, second.error);
  const replacementId = (second.data as any).resolutionId as string;

  const playerCorrect = await f.executor({
    type: "resolution.correct", commandId: "correct-as-player",
    resolutionId: sourceId, expectedResolutionRevision: 0,
    replacementResolutionId: replacementId, reasonCode: "gmRuling",
  });
  assert.equal(playerCorrect.ok, false);
  assert.match(playerCorrect.error ?? "", /Only a GM/);

  const wrongParticipants = structuredClone(f.records.get(replacementId)!.record);
  wrongParticipants.resolutionId = "wrong-participants";
  wrongParticipants.commandId = "wrong-participants-command";
  wrongParticipants.actorUuids = ["Actor.other"];
  f.records.set(wrongParticipants.resolutionId, {
    record: wrongParticipants, documentUuid: "ChatMessage.wrong-participants",
  });
  f.setUser({ id: "gm", isGM: true });
  const mismatch = await f.executor({
    type: "resolution.correct", commandId: "correct-mismatch",
    resolutionId: sourceId, expectedResolutionRevision: 0,
    replacementResolutionId: wrongParticipants.resolutionId, reasonCode: "gmRuling",
  });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.error ?? "", /RESOLUTION_REPLACEMENT_MISMATCH/);

  const corrected = await f.executor({
    type: "resolution.correct", commandId: "correct-valid",
    resolutionId: sourceId, expectedResolutionRevision: 0,
    replacementResolutionId: replacementId, reasonCode: "gmRuling", note: "Validated replacement.",
  });
  assert.equal(corrected.ok, true, corrected.error);
  const correctedRecord = corrected.data as ResolutionRecordV1;
  assert.equal(correctedRecord.commandType, "resolution.correct");
  assert.ok(correctedRecord.links.some((link) => link.relation === "superseded" && link.resolutionId === sourceId));
  assert.ok(correctedRecord.links.some((link) => link.relation === "corrected" && link.resolutionId === replacementId));
  assert.deepEqual(f.records.get(sourceId)?.record.outputSnapshot, sourceOutput);

  const duplicateCorrection = await f.executor({
    type: "resolution.correct", commandId: "correct-conflict",
    resolutionId: sourceId, expectedResolutionRevision: 0,
    replacementResolutionId: replacementId, reasonCode: "gmRuling",
  });
  assert.equal(duplicateCorrection.ok, false);
  assert.match(duplicateCorrection.error ?? "", /RESOLUTION_ALREADY_SUPERSEDED/);
});

test("represented socket users never inherit the active GM process Actor ownership", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  const preview = f.preview();
  f.actor.isOwner = true;
  f.actor.testUserPermission = () => false;
  const result = await f.executor({
    type: "check.rollV2", commandId: "represented-non-owner",
    previewId: preview.previewId, sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /You do not own/);
  assert.equal(f.records.size, 0);
});

test("Pain threshold reconciliation persists its typed effect-consequence record with the Actor", async () => {
  const f = fixture();
  f.actor.system.conditions = [{ id: "pain", rating: 6 }];
  f.actor.system.effects = undefined;
  const state = readActorEffectState(f.actor);
  const evaluation = painConsequenceEvaluation(f.actor.uuid, state.revision, 6, []);
  const result = await f.executor({
    type: "effect.painConsequence.reconcile", commandId: "pain-six",
    actorUuid: f.actor.uuid, expectedEffectRevision: state.revision,
    aggregatePainRating: 6,
    aggregatePainSourceRevision: evaluation.traces[0]!.source.sourceRevision,
    evaluationId: evaluation.evaluationId,
  });
  assert.equal(result.ok, true, result.error);
  const record = f.actor.system.effects.resolutionRecords?.[0] as ResolutionRecordV1;
  assert.equal(record.domain, "effects");
  assert.equal(record.inputSnapshot.kind, "effectConsequence");
  assert.equal(record.outputSnapshot?.kind, "effectConsequence");
  assert.equal((record.outputSnapshot as any).action, "created");
  assert.equal(f.index.locators[0]?.recordPath, "system.effectReceipt");
});

test("ordinary Pain Condition commands own the typed consequence record without a maintenance command", async () => {
  const f = fixture();
  f.actor.system.effects = undefined;
  const result = await f.executor({
    type: "condition.apply", commandId: "pain-user-path",
    actorUuid: f.actor.uuid, expectedEffectRevision: 0,
    condition: { id: "pain", rating: 6 },
    manualSource: { kind: "gmManual", label: "Certification Pain" },
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(f.actor.system.conditions.find((entry: any) => entry.id === "pain")?.rating, 6);
  assert.equal(f.actor.system.conditions.find((entry: any) => entry.id === "helpless")?.rating, 1);
  const record = f.actor.system.effects.resolutionRecords?.[0] as ResolutionRecordV1;
  assert.equal(record.domain, "effects");
  assert.equal(record.commandType, "condition.apply");
  assert.equal((record.outputSnapshot as any).action, "created");
  assert.equal(f.index.locators[0]?.resolutionId, record.resolutionId);
  assert.deepEqual(inverseEligibility(record), {
    eligible: true,
    inversePlanId: `effect-contribution-remove:${record.resolutionId}`,
    commandTypes: ["effect.contribution.remove"],
  });
  assert.deepEqual(inverseEligibility(record, {
    currentEffectRevision: String((record.outputSnapshot as any).effectRevisionAfter),
    activeContributionIds: [(record.outputSnapshot as any).contributionId],
    dependentResolutionIds: ["dependent-resolution"],
  }), {
    eligible: false, reasonCode: "dependentResolution",
    blockingResolutionIds: ["dependent-resolution"],
  });
  assert.deepEqual(inverseEligibility(record, {
    currentEffectRevision: "stale",
    activeContributionIds: [(record.outputSnapshot as any).contributionId],
  }), {
    eligible: false, reasonCode: "sourceRevisionConflict", blockingResolutionIds: [],
  });
});

test("check.rollV2 persists one immutable record, replays after cache loss, repairs its index, and rejects payload reuse", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  const preview = f.preview();
  const command = {
    type: "check.rollV2" as const, commandId: "roll-command",
    previewId: preview.previewId, sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  };
  const first = await f.executor(command);
  assert.equal(first.ok, true, first.error);
  const data = first.data as { hits: number; resolutionId: string };
  assert.equal(data.hits, 7);
  assert.equal(f.records.size, 1);
  assert.equal(f.index.locators.length, 1);

  clearCheckPreviewCache();
  f.index = emptyResolutionIndex();
  const replay = await f.executor(command);
  assert.equal(replay.ok, true, replay.error);
  assert.equal((replay.data as any).replay, true);
  assert.equal((replay.data as any).resolutionId, data.resolutionId);
  assert.equal(f.records.size, 1);
  assert.equal(f.index.locators[0]?.resolutionId, data.resolutionId);

  const conflict = await f.executor({ ...command, roll: 32 });
  assert.equal(conflict.ok, false);
  assert.match(conflict.error ?? "", /COMMAND_ID_REUSE_CONFLICT/);
});

test("world Skill context is persisted as semantic Check provenance without inventing a Skill Rating", async () => {
  clearCheckPreviewCache(); const f = fixture();
  const preview = f.preview({ actionId: "general.ability", statId: "intelligence", skillContextId: "navigation", weaponItemId: undefined, maneuverIds: undefined });
  const rolled = await f.executor({ type: "check.rollV2", commandId: "navigation-check", previewId: preview.previewId, sourceRevision: preview.sourceRevision, contextDigest: preview.contextDigest, selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31 });
  assert.equal(rolled.ok, true, rolled.error);
  const record = [...f.records.values()][0]!.record;
  assert.equal(record.inputSnapshot.kind, "check");
  if (record.inputSnapshot.kind === "check") { assert.equal(record.inputSnapshot.statId, "intelligence"); assert.equal(record.inputSnapshot.skillContextId, "navigation"); }
  assert.equal(record.outputSnapshot?.kind, "check");
  if (record.outputSnapshot?.kind === "check") assert.equal(record.outputSnapshot.hits, 3);
});

test("check.rollV2 persists a 00 zero-target Alchemy Research Fumble", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  f.actor.system.abilities.intelligence.value = 20;
  f.actor.system.conditions = [{ id: "pain", rating: 6 }];
  const preview = f.preview({
    actionId: "general.ability",
    statId: "intelligence",
    skillContextId: "research",
    weaponItemId: undefined,
    maneuverIds: undefined,
  });
  assert.equal(preview.finalTarget, 0);
  const rolled = await f.executor({
    type: "check.rollV2",
    commandId: "alchemy-research-zero-target",
    previewId: preview.previewId,
    sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId),
    roll: 100,
  });
  assert.equal(rolled.ok, true, rolled.error);
  const record = [...f.records.values()][0]!.record;
  assert.equal(record.outputSnapshot?.kind, "check");
  if (record.outputSnapshot?.kind === "check") {
    assert.equal(record.outputSnapshot.modifiedTarget, 0);
    assert.equal(record.outputSnapshot.naturalHits, -10);
    assert.equal(record.outputSnapshot.hits, -10);
    assert.equal(record.outputSnapshot.outcome, "fumble");
  }
});

test("check.rollV2 rejects caller-supplied targets, Hits, rule data, and evaluator phases", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  const preview = f.preview();
  const base = {
    type: "check.rollV2" as const, commandId: "tampered-roll",
    previewId: preview.previewId, sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  };
  for (const [index, injected] of [
    { target: 100 }, { hits: 99 }, { options: ["combat.attackMode.ranged"] },
    { ruleKey: "weapon.accurate.attackHits" }, { sourceRating: 99 },
    { phase: "finalize" }, { evaluationKind: "combatProtection" },
  ].entries()) {
    const result = await f.executor({
      ...base, commandId: `tampered-roll-${index}`, ...injected,
    } as any);
    assert.equal(result.ok, false);
    assert.match(result.error ?? "", /CHECK_ROLL_FIELD_INVALID/);
  }
  assert.equal(f.records.size, 0);
});

test("one Item contributing multiple declarative rules is recorded once in bounded Item provenance", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  f.actor.items.get("blade").system.traitIds = ["accurate:2", "inaccurate:2"];
  const preview = f.preview();
  assert.equal(preview.evaluation.successHitsDelta, 2);

  const rolled = await f.executor({
    type: "check.rollV2", commandId: "roll-multi-rule-item",
    previewId: preview.previewId, sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  });
  assert.equal(rolled.ok, true, rolled.error);
  const record = [...f.records.values()][0]?.record;
  assert.deepEqual(record?.itemUuids, ["Actor.test.Item.blade"]);
  assert.equal(record?.evaluation?.traces.filter((trace) =>
    trace.ruleKey === "weapon.accurate.attackHits" || trace.ruleKey === "weapon.inaccurate.attackHits").length, 2);
});

test("post-roll Luck correction and Reset Original append records, update resources once, and preserve the original result", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  const preview = f.preview();
  const rolled = await f.executor({
    type: "check.rollV2", commandId: "roll-original",
    previewId: preview.previewId, sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  });
  assert.equal(rolled.ok, true, rolled.error);
  const originalId = (rolled.data as any).resolutionId as string;

  const corrected = await f.executor({
    type: "check.correct", commandId: "correct-luck", originalResolutionId: originalId,
    expectedResolutionRevision: 0, correction: { kind: "luck", amount: -2 },
    reasonCode: "luckApplied",
  });
  assert.equal(corrected.ok, true, corrected.error);
  const correctedRecord = corrected.data as ResolutionRecordV1;
  assert.equal(correctedRecord.outputSnapshot?.kind, "check");
  assert.equal(correctedRecord.outputSnapshot?.kind === "check" && correctedRecord.outputSnapshot.roll, 29);
  assert.equal(f.actor.system.luck.value, 8);
  assert.equal(f.records.size, 2);

  const correctionReplay = await f.executor({
    type: "check.correct", commandId: "correct-luck", originalResolutionId: originalId,
    expectedResolutionRevision: 0, correction: { kind: "luck", amount: -2 },
    reasonCode: "luckApplied",
  });
  assert.equal(correctionReplay.ok, true);
  assert.equal(f.actor.system.luck.value, 8);
  assert.equal(f.records.size, 2);

  const reset = await f.executor({
    type: "check.resetOriginal", commandId: "reset-original",
    currentResolutionId: correctedRecord.resolutionId, expectedResolutionRevision: 0,
    originalResolutionId: originalId, reasonCode: "resetOriginal",
  });
  assert.equal(reset.ok, true, reset.error);
  const resetRecord = reset.data as ResolutionRecordV1;
  const originalOutput = f.records.get(originalId)?.record.outputSnapshot as any;
  assert.deepEqual(
    { ...(resetRecord.outputSnapshot as any), evaluationId: undefined },
    { ...originalOutput, evaluationId: undefined },
  );
  assert.notEqual((resetRecord.outputSnapshot as any).evaluationId, originalOutput.evaluationId);
  assert.equal(resetRecord.auditReasonCode, "resetOriginal");
  assert.equal(f.actor.system.luck.value, 10);
  assert.equal(f.records.size, 3);
});

test("correction failure compensates a Luck mutation and leaves no partial resolution record", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  const preview = f.preview();
  const rolled = await f.executor({
    type: "check.rollV2", commandId: "roll-for-failure",
    previewId: preview.previewId, sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  });
  const originalId = (rolled.data as any).resolutionId as string;
  const failing = createCommandExecutor({
    resolveActor: async () => f.actor,
    user: () => ({ id: "player", isGM: false }),
    createId: () => "correction-failure", now: () => 100, random: () => 0.31,
    emit: () => {}, activeGmId: () => "gm",
    readSituationalGrants: () => emptySituationalGrantLedger(),
    writeSituationalGrants: async () => {},
    readResolutionIndex: () => f.index,
    writeResolutionIndex: async () => {},
    findResolution: async (id) => f.records.get(id),
    findResolutionByCommandId: async () => undefined,
    persistResolution: async () => { throw new Error("PERSIST_FAILED"); },
  });
  const result = await failing({
    type: "check.correct", commandId: "failed-correction", originalResolutionId: originalId,
    expectedResolutionRevision: 0, correction: { kind: "luck", amount: 3 },
    reasonCode: "luckApplied",
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /PERSIST_FAILED/);
  assert.equal(f.actor.system.luck.value, 10);
  assert.equal(f.records.size, 1);
});

test("a completed dependent cost blocks Check correction until domain compensation", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  const preview = f.preview();
  const rolled = await f.executor({
    type: "check.rollV2", commandId: "cost-bound-original",
    previewId: preview.previewId, sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  });
  assert.equal(rolled.ok, true, rolled.error);
  const originalId = (rolled.data as any).resolutionId as string;
  f.index = {
    ...f.index, revision: f.index.revision + 1,
    locators: [...f.index.locators, {
      resolutionId: "medical-dependent", domain: "medical", status: "completed",
      actorUuids: [f.actor.uuid], documentUuid: "Setting.medical.case",
      recordPath: "medical.treatmentCase", updatedAt: 101,
      links: [
        { relation: "consumed", resolutionId: originalId },
        { relation: "committedCost", resolutionId: "inventory-cost" },
      ],
    }],
  };
  const corrected = await f.executor({
    type: "check.correct", commandId: "cost-bound-correction",
    originalResolutionId: originalId, expectedResolutionRevision: 0,
    correction: { kind: "reverse", enabled: true }, reasonCode: "reverseApplied",
  });
  assert.equal(corrected.ok, false);
  assert.match(corrected.error ?? "", /CORRECTION_COMMITTED_COST_REQUIRES_COMPENSATION/);
});

test("pending inventory costs validate their explicit Item revision during correction", async () => {
  clearCheckPreviewCache();
  const f = fixture();
  const preview = f.preview();
  const rolled = await f.executor({
    type: "check.rollV2", commandId: "pending-item-original",
    previewId: preview.previewId, sourceRevision: preview.sourceRevision,
    contextDigest: preview.contextDigest,
    selectedIds: preview.legalSelections.map((entry) => entry.selectionId), roll: 31,
  });
  assert.equal(rolled.ok, true, rolled.error);
  const originalId = (rolled.data as any).resolutionId as string;
  const located = f.records.get(originalId)!;
  located.record = {
    ...located.record,
    status: "provisional",
    medicalCaseId: "case-pending",
    sourceRevisions: [
      ...located.record.sourceRevisions,
      { documentUuid: "Actor.test.Item.tools", revisionKind: "item", revision: "0" },
    ],
    declaredCosts: [{
      costId: "cost-pending", traceId: "trace-pending",
      cost: {
        kind: "destroyInventoryItem", resource: "surgeryTools", quantity: 1,
        commitment: "deliberate", owningDomain: "medical",
      },
      state: "pending", resourceItemUuid: "Actor.test.Item.tools", resourceRevision: "0",
    }],
  };
  const corrected = await f.executor({
    type: "check.correct", commandId: "pending-item-correction",
    originalResolutionId: originalId, expectedResolutionRevision: 0,
    correction: { kind: "reverse", enabled: true }, reasonCode: "reverseApplied",
  });
  assert.equal(corrected.ok, true, corrected.error);
  const correctedRecord = corrected.data as ResolutionRecordV1;
  assert.equal(correctedRecord.status, "provisional");
  assert.equal(correctedRecord.medicalCaseId, "case-pending");
  assert.deepEqual(correctedRecord.sourceRevisions, located.record.sourceRevisions);
  assert.deepEqual(correctedRecord.declaredCosts, located.record.declaredCosts);
});
