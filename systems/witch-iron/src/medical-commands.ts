import {
  MEDICAL_SCHEMA_VERSION,
  WITCH_IRON_API_VERSION,
  type CommandResult,
  type DiseaseDataV1,
  type DiseaseSymptomApplicationV1,
  type MedicalCheckOutcome,
  type MedicalCommand,
  type MedicalCommandReceiptV1,
  type MedicalEventV1,
  type MedicalTreatmentCaseV1,
  type MedicalWorldStateV1,
  type ResolutionRecordV1,
  type TemporaryDeprivationEffectV1,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import {
  DISEASES,
  MEDICAL_PROCEDURES,
  CANONICAL_INJURY_REGISTRY,
  diseaseDefinition,
  medicalAidDifficulty,
  medicalDifficulty,
  procedureForInjuryId,
  resolveDiseaseNight,
  victoryAtCostStress,
} from "@witch-iron/rules";
import {
  completeReceipt,
  injuryContributions,
  manualConditionAdjustment,
  manualConditionContribution,
  persistReconciledEffectState,
  readActorEffectState,
  reconcileActorEffectState,
  withPreparedReceipt,
} from "./effect-state.ts";
import {
  compactMedicalRecoverySnapshot,
  defaultDiseaseData,
  normalizeDiseaseData,
  normalizeMedicalState,
} from "./medical-state.ts";
import { renderMedicalCard } from "./chat/medical-card.ts";
import { validateResolutionRecord } from "./resolution-state.ts";

const GENERAL_CARE_CONDITIONS = new Set([
  "aflame", "bleed", "poison", "blind", "deaf", "pain",
  "fatigue", "entangle", "helpless", "stun",
]);

export interface MedicalCommandEnvironment {
  user(): { id: string; isGM: boolean };
  activeGmId(): string | undefined;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveCheckReceipt(uuid: string): Promise<{ hits: number; outcome?: string; netHits?: number; resolutionId?: string; snapshot: Readonly<Record<string, unknown>> } | null>;
  resolveMortalityRollReceipt?(uuid: string): Promise<{
    actorUuid: string; actorTurnId: string; mortalityRoll: number; mortalityTotal: number;
  } | null>;
  read(): unknown;
  write(state: MedicalWorldStateV1): Promise<void>;
  createId(): string;
  now(): number;
  emit(event: WitchIronEvent): void;
  postCard?(html: string, actorUuids: readonly string[]): Promise<void>;
  indexResolutions?(records: readonly ResolutionRecordV1[], caseId: string): Promise<void>;
}

export async function executeMedicalCommand(
  command: MedicalCommand, environment: MedicalCommandEnvironment,
): Promise<CommandResult> {
  let state = normalizeMedicalState(environment.read());
  const hash = stableHash(command);
  const prior = state.receipts.find((value) => value.commandId === command.commandId);
  if (prior) {
    if (prior.commandHash !== hash) throw new Error("COMMAND_ID_REUSED");
    if (prior.status === "completed") return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
    if (prior.status === "compensated") throw new Error("COMMAND_COMPENSATED");
  }
  if (!command.commandId.trim()) throw new Error("Command ID is required.");
  if (state.revision !== command.expectedMedicalRevision) throw new Error("MEDICAL_REVISION_CONFLICT");
  const replay = domainReplay(command, state);
  if (replay) return { ok: true, commandType: command.type, data: replay, events: [] };
  const mutationSnapshot = await validateSourceRevisions(command, state, environment);
  await validateTreatmentCheckBinding(command, state, environment);
  const prepared: MedicalCommandReceiptV1 = prior ?? {
    receiptId: environment.createId(), commandId: command.commandId, commandHash: hash,
    status: "prepared", revisionBefore: state.revision, preparedAt: environment.now(), eventIds: [],
    request: freeze(structuredClone(command) as unknown as Record<string, unknown>),
    recoverySnapshot: freeze(compactMedicalRecoverySnapshot({
      actorUuids: mutationSnapshot.actors.map((entry) => entry.actor.uuid),
      itemUuids: mutationSnapshot.actors.flatMap((entry) => entry.items.map((source) =>
        `${entry.actor.uuid}.Item.${String((source as any)._id ?? (source as any).id ?? "")}`)),
      stepIds: ["documents", "ledger", "chatMessage"],
      documents: mutationSnapshot.actors.map((entry) => ({
        actorUuid: entry.actor.uuid,
        system: structuredClone(entry.system),
        flags: structuredClone(entry.flags),
          items: structuredClone(entry.items),
      })),
    })),
  };
  if (!prior) {
    state = { ...state, receipts: [...state.receipts, prepared] };
    await environment.write(state);
  }
  let applied: Applied | undefined;
  try {
    applied = await apply(command, state, environment);
    const revision = state.revision + 1;
    const caseId = applied.caseId ?? (typeof applied.data.caseId === "string" ? applied.data.caseId : undefined);
    const event: MedicalEventV1 = {
      eventId: environment.createId(), type: command.type.replace(/^medical\./u, "medical."),
      timestamp: environment.now(), revisionBefore: state.revision, revisionAfter: revision,
      actingUserId: environment.user().id, ...(caseId ? { caseId } : {}),
      actorUuids: applied.actorUuids, payload: freeze(structuredClone(applied.data)),
    };
    const { recoverySnapshot: _discardedCompletedSnapshot, ...preparedAudit } = prepared;
    const completed: MedicalCommandReceiptV1 = {
      ...preparedAudit, status: "completed", resultingRevision: revision, completedAt: environment.now(),
      eventIds: [event.eventId], result: freeze(structuredClone(applied.data)),
    };
    const resolutionRecords = (applied.resolutionRecords ?? []).map((record) => ({
      ...structuredClone(record),
      eventIds: [event.eventId],
      receiptIds: [prepared.receiptId],
      committedCostReceiptIds: record.domain === "medical"
        && record.links.some((link) => link.relation === "committedCost")
        ? [prepared.receiptId] : record.committedCostReceiptIds,
      links: record.links.map((link) => ({
        ...link,
        ...(link.relation === "committedCost" ? { receiptId: prepared.receiptId } : {}),
      })),
    })) as ResolutionRecordV1[];
    const cases = caseId
      ? applied.cases.map((entry) => entry.caseId === caseId
        ? {
          ...entry,
          eventIds: [...entry.eventIds, event.eventId],
          receiptIds: [...entry.receiptIds, prepared.receiptId],
          events: [...entry.events, freeze(structuredClone(event))],
          receipts: [...entry.receipts, freeze(structuredClone(completed))],
          ...(resolutionRecords.length ? {
            resolutionRecords: [
              ...(entry.resolutionRecords ?? []),
              ...resolutionRecords.map((record) => freeze(structuredClone(record))),
            ],
          } : {}),
        }
        : entry)
      : applied.cases;
    const next: MedicalWorldStateV1 = {
      ...state, schemaVersion: MEDICAL_SCHEMA_VERSION, revision,
      treatmentCases: cases, nightlyResolutions: applied.nightlyResolutions,
      actorRoundResolutions: applied.actorRoundResolutions, restResolutions: applied.restResolutions,
      traumaRecoveryProposals: applied.traumaRecoveryProposals,
      events: [...state.events, event],
      receipts: [...state.receipts.filter((value) => value.commandId !== command.commandId), completed],
    };
    const renderedCase = caseId ? next.treatmentCases.find((value) => value.caseId === caseId) : undefined;
    await environment.write(next);
    if (caseId && resolutionRecords.length) await environment.indexResolutions?.(resolutionRecords, caseId);
    await persistDiseaseReceipt(command, completed, applied, environment);
    // Chat creation is deliberately the final fallible mutation. A ChatMessage
    // failure therefore compensates documents and the ledger without leaving a
    // later step that could orphan an already-created medical card.
    await environment.postCard?.(renderMedicalCard(event, renderedCase), applied.actorUuids);
    const publicEvent = asEvent(event);
    environment.emit(publicEvent);
    return { ok: true, commandType: command.type, data: applied.data, events: [publicEvent] };
  } catch (error) {
    const restored = await restoreMedicalMutationSnapshot(mutationSnapshot).catch(() => false);
    const errorMessage = error instanceof Error ? error.message : String(error);
    const compensated: MedicalCommandReceiptV1 = {
      ...prepared, status: "compensated", resultingRevision: state.revision, completedAt: environment.now(), eventIds: [],
      compensationResult: {
        error: errorMessage,
        restored,
        completedSteps: restored ? ["documents"] : [],
        failedSteps: restored ? [] : ["documents"],
        pendingSteps: restored ? [] : ["gmRecovery"],
      },
    };
    let cases = state.treatmentCases;
    const failedCaseId = applied?.caseId ?? ("caseId" in command && typeof command.caseId === "string" ? command.caseId : undefined);
    if (failedCaseId && cases.some((entry) => entry.caseId === failedCaseId)) {
      const failedCase = requireCase(cases, failedCaseId);
      cases = replaceCase(cases, {
        ...failedCase, phase: restored ? "compensated" : "needsRecovery",
        recovery: {
          error: errorMessage,
          completedSteps: compensated.compensationResult?.completedSteps ?? [],
          failedSteps: compensated.compensationResult?.failedSteps ?? [],
          pendingSteps: compensated.compensationResult?.pendingSteps ?? [],
          failedCommandId: command.commandId,
          resumePhase: failedCase.phase,
        },
        updatedAt: environment.now(),
      });
    }
    await environment.write({ ...state, treatmentCases: cases, receipts: [...state.receipts.filter((v) => v.commandId !== command.commandId), compensated] }).catch(() => undefined);
    throw error;
  }
}

async function persistDiseaseReceipt(
  command: MedicalCommand, receipt: MedicalCommandReceiptV1, applied: Applied, env: MedicalCommandEnvironment,
): Promise<void> {
  const itemUuids = new Set<string>();
  if (command.type === "medical.disease.applyTreatment"
    || command.type === "medical.disease.resolveNight"
    || command.type === "medical.disease.resolveExposure"
    || command.type === "medical.disease.gmCorrect") itemUuids.add(command.diseaseItemUuid);
  if (command.type === "medical.disease.resolveExposure") {
    for (const uuid of (applied.data.createdDiseaseItemUuids as string[] | undefined) ?? []) itemUuids.add(uuid);
  }
  if (!itemUuids.size) return;
  for (const actorUuid of applied.actorUuids) {
    const target = await env.resolveActor(actorUuid);
    if (!target) continue;
    for (const disease of actorItems(target).filter((entry) => itemUuids.has(entry.uuid))) {
      const data = requiredDisease(disease);
      if (data.receipts.some((entry) => entry.commandId === receipt.commandId)) continue;
      await disease.update({ "system.receipts": [...data.receipts, structuredClone(receipt)] });
    }
  }
}

interface Applied {
  data: Record<string, unknown>;
  actorUuids: string[];
  caseId?: string;
  cases: readonly MedicalTreatmentCaseV1[];
  nightlyResolutions: MedicalWorldStateV1["nightlyResolutions"];
  actorRoundResolutions: MedicalWorldStateV1["actorRoundResolutions"];
  restResolutions: MedicalWorldStateV1["restResolutions"];
  traumaRecoveryProposals: MedicalWorldStateV1["traumaRecoveryProposals"];
  compensate?: () => Promise<boolean>;
  resolutionRecords?: readonly ResolutionRecordV1[];
}

function domainReplay(command: MedicalCommand, state: MedicalWorldStateV1): Record<string, unknown> | undefined {
  const event = state.events.find((entry) => {
    if (entry.type !== command.type) return false;
    if (command.type === "medical.disease.applyTreatment") {
      return entry.payload.diseaseItemUuid === command.diseaseItemUuid && entry.payload.nightId === command.nightId;
    }
    if (command.type === "medical.disease.resolveNight") {
      return entry.payload.diseaseItemUuid === command.diseaseItemUuid && entry.payload.nightId === command.nightId;
    }
    if (command.type === "medical.disease.resolveExposure") {
      return entry.payload.exposureId === command.exposureId
        && entry.payload.sourceDiseaseItemUuid === command.diseaseItemUuid
        && entry.payload.nightId === command.nightId;
    }
    if (command.type === "medical.rest.resolve") return entry.payload.actorUuid === command.actorUuid && entry.payload.nightId === command.nightId;
    if (command.type === "medical.deprivation.resolveDay") {
      return entry.payload.diseaseItemUuid === command.diseaseItemUuid && entry.payload.effectId === command.effectId;
    }
    if (command.type === "medical.trauma.propose") return entry.payload.proposalId === command.proposalId;
    if (command.type === "medical.trauma.recover") return entry.payload.actorUuid === command.actorUuid && entry.payload.recoveryId === command.recoveryId;
    if (command.type === "medical.actorRound.resolve") return entry.payload.actorUuid === command.actorUuid && entry.payload.actorTurnId === command.actorTurnId;
    return false;
  });
  return event ? structuredClone(event.payload) : undefined;
}

async function validateSourceRevisions(
  command: MedicalCommand, state: MedicalWorldStateV1, env: MedicalCommandEnvironment,
): Promise<MedicalMutationSnapshot> {
  const actorUuids = new Set<string>();
  const itemUuids = new Set<string>();
  const addCase = (caseId: string, afterCarePractitionerUuid?: string) => {
    const treatment = requireCase(state.treatmentCases, caseId);
    actorUuids.add(treatment.patientActorUuid);
    actorUuids.add(afterCarePractitionerUuid ?? treatment.practitionerActorUuid);
    itemUuids.add(treatment.injuryItemUuid);
    for (const evidence of treatment.modifierEvidence) {
      if (evidence.actorUuid) actorUuids.add(evidence.actorUuid);
      if (evidence.itemUuid) itemUuids.add(evidence.itemUuid);
    }
    if (!afterCarePractitionerUuid && treatment.phase !== "awaitingAfterCare" && treatment.toolItemUuid) {
      itemUuids.add(treatment.toolItemUuid);
    }
  };
  switch (command.type) {
    case "medical.treatment.propose":
      actorUuids.add(command.patientActorUuid); actorUuids.add(command.practitionerActorUuid); itemUuids.add(command.injuryItemUuid);
      for (const evidence of command.modifierEvidence ?? []) {
        if (evidence.actorUuid) actorUuids.add(evidence.actorUuid);
        if (evidence.itemUuid) itemUuids.add(evidence.itemUuid);
      }
      break;
    case "medical.treatment.afterCare.resolve": addCase(command.caseId, command.practitionerActorUuid); break;
    case "medical.treatment.primary.resolve":
    case "medical.treatment.cancel":
    case "medical.treatment.gmAttest":
    case "medical.treatment.gmCorrect":
    case "medical.treatment.recover": addCase(command.caseId); break;
    case "medical.condition.care":
      actorUuids.add(command.actorUuid); if (command.toolItemUuid) itemUuids.add(command.toolItemUuid); break;
    case "medical.disease.applyTreatment":
      actorUuids.add(command.patientActorUuid); actorUuids.add(command.practitionerActorUuid);
      itemUuids.add(command.diseaseItemUuid); if (command.itemUuid) itemUuids.add(command.itemUuid); break;
    case "medical.disease.resolveNight":
      actorUuids.add(command.patientActorUuid); itemUuids.add(command.diseaseItemUuid); break;
    case "medical.disease.resolveExposure":
      actorUuids.add(command.sourceActorUuid); itemUuids.add(command.diseaseItemUuid);
      for (const target of command.targets) actorUuids.add(target.actorUuid); break;
    case "medical.disease.gmCorrect":
      actorUuids.add(command.actorUuid); itemUuids.add(command.diseaseItemUuid); break;
    case "medical.deprivation.resolveDay":
      actorUuids.add(command.actorUuid); itemUuids.add(command.diseaseItemUuid); break;
    case "medical.rest.resolve":
    case "medical.trauma.propose":
    case "medical.trauma.recover":
    case "medical.actorRound.resolve": actorUuids.add(command.actorUuid); break;
  }
  if (command.type === "medical.treatment.afterCare.resolve") {
    const treatment = requireCase(state.treatmentCases, command.caseId);
    const procedure = MEDICAL_PROCEDURES.find((entry) => entry.id === treatment.procedureId);
    const patient = await actor(env, treatment.patientActorUuid);
    const existing = procedure ? activeDiseaseItem(patient, procedure.failedAfterCareDiseaseId) : undefined;
    if (existing) itemUuids.add(existing.uuid);
  }
  if (command.type === "medical.treatment.propose" && command.kind === "advancedSurgery") {
    const practitioner = await actor(env, command.practitionerActorUuid);
    itemUuids.add(requireSurgeryTools(practitioner).uuid);
  }
  const actorExpectations = new Map((command.expectedActorRevisions ?? []).map((value) => [value.actorUuid, value]));
  const itemExpectations = new Map((command.expectedItemRevisions ?? []).map((value) => [value.itemUuid, value]));
  if ([...actorUuids].some((uuid) => !actorExpectations.has(uuid))
    || [...itemUuids].some((uuid) => !itemExpectations.has(uuid))) throw new Error("MEDICAL_SOURCE_REVISIONS_REQUIRED");
  const actors = new Map<string, FoundryActorDocument>();
  for (const uuid of actorUuids) {
    const target = await actor(env, uuid); actors.set(uuid, target);
    const expected = actorExpectations.get(uuid)!;
    if (expected.effectRevision !== documentRevision(target, "effects")
      || expected.inventoryRevision !== documentRevision(target, "inventory")) throw new Error("MEDICAL_SOURCE_REVISION_CONFLICT");
  }
  for (const uuid of itemUuids) {
    const owner = [...actors.values()].find((target) => actorItems(target).some((entry) => entry.uuid === uuid));
    const target = owner ? actorItems(owner).find((entry) => entry.uuid === uuid) : undefined;
    if (!target) throw new Error(`MEDICAL_ITEM_NOT_FOUND:${uuid}`);
    if (itemExpectations.get(uuid)!.revision !== integer(target.system.revision)) throw new Error("MEDICAL_ITEM_REVISION_CONFLICT");
  }
  return {
    actors: [...actors.values()].map((target) => ({
      actor: target,
      system: structuredClone(target.system),
      flags: structuredClone((target as any).flags ?? {}),
      items: actorItems(target).map((entry) => itemSource(entry)),
    })),
  };
}

async function validateTreatmentCheckBinding(
  command: MedicalCommand, state: MedicalWorldStateV1, env: MedicalCommandEnvironment,
): Promise<void> {
  if (command.type !== "medical.treatment.primary.resolve") return;
  const treatment = requireCase(state.treatmentCases, command.caseId);
  if (!treatment.modifiers.breakSurgeryTools) return;
  const check = await requiredCheck(env, command.checkReceiptUuid);
  const resolution = (check.snapshot as any)?.resolution as ResolutionRecordV1 | undefined;
  if (!resolution || resolution.domain !== "check" || resolution.commandType !== "check.rollV2"
    || resolution.status !== "provisional" || resolution.medicalCaseId !== treatment.caseId) {
    throw new Error("SURGERY_TOOL_CHECK_CASE_MISMATCH");
  }
}

interface MedicalMutationSnapshot {
  actors: {
    actor: FoundryActorDocument;
    system: unknown;
    flags: unknown;
    items: Record<string, unknown>[];
  }[];
}

async function restoreMedicalMutationSnapshot(snapshot: MedicalMutationSnapshot): Promise<boolean> {
  for (const entry of snapshot.actors) {
    const expectedIds = new Set(entry.items.map((item) => String((item as any)._id ?? (item as any).id ?? "")));
    for (const current of actorItems(entry.actor)) {
      if (!expectedIds.has(current.id)) await entry.actor.deleteEmbeddedDocuments?.("Item", [current.id], { witchIronEffectCommand: true });
    }
    for (const source of entry.items) {
      const id = String((source as any)._id ?? (source as any).id ?? "");
      const current = actorItems(entry.actor).find((item) => item.id === id);
      if (current) await current.update({
        name: (source as any).name, img: (source as any).img, system: structuredClone((source as any).system),
      });
      else await entry.actor.createEmbeddedDocuments("Item", [structuredClone(source)], { keepId: true, witchIronEffectCommand: true });
    }
    await entry.actor.update({ system: structuredClone(entry.system), flags: structuredClone(entry.flags) });
  }
  return true;
}

async function apply(command: MedicalCommand, state: MedicalWorldStateV1, env: MedicalCommandEnvironment): Promise<Applied> {
  const base = (data: Record<string, unknown>, actorUuids: string[], cases = state.treatmentCases): Applied => ({
    data, actorUuids, cases, nightlyResolutions: state.nightlyResolutions,
    actorRoundResolutions: state.actorRoundResolutions, restResolutions: state.restResolutions,
    traumaRecoveryProposals: state.traumaRecoveryProposals,
  });
  switch (command.type) {
    case "medical.treatment.propose": {
      if (state.treatmentCases.some((entry) => entry.caseId === command.caseId)) throw new Error("MEDICAL_CASE_EXISTS");
      const patient = await actor(env, command.patientActorUuid);
      const practitioner = await actor(env, command.practitionerActorUuid);
      const representedUser = env.user();
      const ownsPatient = isOwner(patient, representedUser);
      const ownsPractitioner = isOwner(practitioner, representedUser);
      if (!representedUser.isGM && !ownsPatient && !ownsPractitioner) throw new Error("MEDICAL_PROPOSAL_PERMISSION_DENIED");
      if (!representedUser.isGM && command.consentUserId && command.consentUserId !== representedUser.id) {
        throw new Error("PATIENT_CONSENT_CANNOT_BE_DELEGATED");
      }
      const injury = item(patient, command.injuryItemUuid, "injury");
      if (state.treatmentCases.some((entry) =>
        entry.injuryItemUuid === injury.uuid
        && !["completed", "failedPermanent", "failedFatal", "cancelled"].includes(entry.phase))) {
        throw new Error("INJURY_ALREADY_HAS_ACTIVE_TREATMENT");
      }
      const canonicalInjury = canonicalInjuryForItem(injury);
      const procedure = command.procedureId ? MEDICAL_PROCEDURES.find((value) => value.id === command.procedureId) : undefined;
      if (command.modifiers?.extraHands && command.modifiers.trainedTeam) throw new Error("SURGERY_TEAM_MODIFIERS_EXCLUSIVE");
      if (command.modifiers?.washed && command.modifiers.sterile) throw new Error("SURGERY_ENVIRONMENT_MODIFIERS_EXCLUSIVE");
      if (command.kind === "medicalAid"
        && canonicalInjury.treatment.requirement !== "medicalAid"
        && canonicalInjury.treatment.medicalAidEligible !== true) throw new Error("INJURY_NOT_ELIGIBLE_FOR_MEDICAL_AID");
      if ((command.kind === "standardSurgery" || command.kind === "advancedSurgery")
        && canonicalInjury.treatment.requirement !== "surgery") throw new Error("INJURY_NOT_ELIGIBLE_FOR_SURGERY");
      if (command.kind === "medicalAid"
        && (command.modifiers?.extraHands || command.modifiers?.trainedTeam || command.modifiers?.washed
          || command.modifiers?.sterile || command.modifiers?.breakSurgeryTools)) throw new Error("MEDICAL_AID_MODIFIER_NOT_APPLICABLE");
      if (command.kind === "standardSurgery"
        && (command.modifiers?.washed || command.modifiers?.sterile || command.modifiers?.breakSurgeryTools)) {
        throw new Error("STANDARD_SURGERY_MODIFIER_NOT_APPLICABLE");
      }
      let surgeryTools: FoundryItemDocument | undefined;
      if (command.kind === "advancedSurgery") {
        if (!procedure || procedureForInjuryId(canonicalInjury.id)?.id !== procedure.id
          || !procedure.canonicalInjuryEntryIds.includes(canonicalInjury.id)) throw new Error("ADVANCED_SURGERY_PROCEDURE_MISMATCH");
        surgeryTools = requireSurgeryTools(practitioner);
      }
      if (command.modifiers?.breakSurgeryTools && command.kind !== "advancedSurgery") throw new Error("SURGERY_TOOL_BREAK_REQUIRES_ADVANCED_SURGERY");
      const severity = integer(injury.system.damage);
      const baseTarget = command.kind === "medicalAid" ? medicalAidDifficulty(severity)
        : command.kind === "advancedSurgery" ? procedure!.primaryDifficulty : severity;
      const modifiers = structuredClone(command.modifiers ?? {});
      const modifierEvidence = await validateModifierEvidence(command, practitioner, env);
      const awaitingGmEvidence = (await Promise.all(modifierEvidence.map(async (entry) => {
        const unrepresentedHelper = entry.modifier === "extraHands" && entry.type === "actor"
          && !representedUser.isGM
          && !isOwner((await env.resolveActor(entry.actorUuid!))!, representedUser);
        return (["trainedTeam", "washed", "sterile"].includes(entry.modifier)
          || entry.modifier === "extraHands" && entry.type !== "actor"
          || unrepresentedHelper)
          && !entry.confirmedByGmUserId;
      }))).some(Boolean);
      const awaitingPatientAuthority = !representedUser.isGM && !ownsPatient;
      const targetHits = command.kind === "medicalAid"
        ? baseTarget
        : medicalDifficulty(baseTarget, modifiers, "surgery");
      const now = env.now();
      const situationKey = stableHash({
        patientActorUuid: patient.uuid, injuryItemUuid: injury.uuid, injuryRevision: injury.system.revision ?? 0,
        practitionerActorUuid: practitioner.uuid, kind: command.kind, procedureId: procedure?.id ?? "",
        modifiers, tools: actorItems(practitioner)
          .filter((entry) => entry.system.catalogId === "trapping.surgery-tools")
          .map((entry) => ({ uuid: entry.uuid, quantity: entry.system.quantity ?? 1, revision: entry.system.revision ?? 0 })),
      });
      if (command.kind === "medicalAid" && state.treatmentCases.some((entry) =>
        entry.sameSituationKey === situationKey && entry.primary?.outcome === "failure")
        && !(representedUser.isGM && command.auditNote?.trim())) {
        throw new Error("MEDICAL_AID_SAME_SITUATION_RETRY_REJECTED");
      }
      const treatment: MedicalTreatmentCaseV1 = {
        schemaVersion: MEDICAL_SCHEMA_VERSION, caseId: command.caseId, revision: 0, kind: command.kind,
        phase: awaitingGmEvidence || awaitingPatientAuthority ? "proposed" : "awaitingPrimaryCheck",
        patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
        injuryItemUuid: injury.uuid, injurySnapshot: itemSource(injury),
        patientEffectRevision: documentRevision(patient, "effects"),
        patientInventoryRevision: documentRevision(patient, "inventory"),
        practitionerInventoryRevision: documentRevision(practitioner, "inventory"),
        injuryRevision: integer(injury.system.revision),
        ...(procedure ? {
          procedureId: procedure.id,
          afterCareTargetHits: medicalDifficulty(procedure.afterCareDifficulty, modifiers, "afterCare"),
        } : {}),
        ...(surgeryTools ? {
          toolItemUuid: surgeryTools.uuid, toolRevision: integer(surgeryTools.system.revision), toolBroken: false,
          toolCommitments: [{
            itemUuid: surgeryTools.uuid, itemRevision: integer(surgeryTools.system.revision),
            use: modifiers.breakSurgeryTools ? "breakForHit" as const : "required" as const, committed: false,
          }],
        } : { toolCommitments: [] }),
        targetHits, modifiers, modifierEvidence,
        representedUserIds: [representedUser.id],
        ...(ownsPatient || representedUser.isGM ? { consentUserId: representedUser.id } : {}),
        ...(command.declaredDuration ? { declaredDuration: command.declaredDuration } : {}),
        ...(command.declaredStartTimestamp !== undefined ? { declaredStartTimestamp: command.declaredStartTimestamp } : {}),
        ...(command.declaredEndTimestamp !== undefined ? { declaredEndTimestamp: command.declaredEndTimestamp } : {}),
        ...(command.campaignTimeEventId ? { campaignTimeEventId: command.campaignTimeEventId } : {}),
        ...(command.auditNote ? { auditNote: command.auditNote } : {}),
        proposedByUserId: env.user().id, stressApplied: 0,
        sameSituationKey: situationKey,
        createdAt: now, updatedAt: now, eventIds: [], receiptIds: [], events: [], receipts: [],
      };
      return base({
        caseId: treatment.caseId, phase: treatment.phase, targetHits,
        awaitingGmEvidence, awaitingPatientAuthority,
        canonicalInjuryEntryId: canonicalInjury.id,
      }, [patient.uuid, practitioner.uuid], [...state.treatmentCases, treatment]);
    }
    case "medical.treatment.cancel": {
      const treatment = requireCase(state.treatmentCases, command.caseId);
      const patient = await actor(env, treatment.patientActorUuid);
      requireParticipant(patient, treatment, env.user());
      if (treatment.phase !== "awaitingPrimaryCheck") throw new Error("MEDICAL_CASE_OUTCOME_ALREADY_COMMITTED");
      const next = { ...treatment, revision: treatment.revision + 1, phase: "cancelled" as const, updatedAt: env.now() };
      return base({ caseId: next.caseId, phase: next.phase }, [treatment.patientActorUuid, treatment.practitionerActorUuid], replaceCase(state.treatmentCases, next));
    }
    case "medical.treatment.primary.resolve":
    case "medical.treatment.afterCare.resolve":
      return resolveTreatmentCheck(command, state, env);
    case "medical.treatment.gmAttest": {
      requireGm(env);
      if (!command.reason.trim()) throw new Error("GM attestation requires a reason.");
      const treatment = requireCase(state.treatmentCases, command.caseId);
      if (command.decision === "approve" && treatment.phase !== "proposed") throw new Error("MEDICAL_CASE_NOT_AWAITING_ATTESTATION");
      if (command.decision !== "approve" && treatment.phase !== "needsGmRuling") throw new Error("MEDICAL_CASE_NOT_AWAITING_RULING");
      const phase: MedicalTreatmentCaseV1["phase"] = command.decision === "approve" ? "awaitingPrimaryCheck" : command.decision === "fatal" ? "failedFatal" : "failedPermanent";
      if (command.decision === "fatal") await markDead(await actor(env, treatment.patientActorUuid), command.commandId, env);
      if (command.decision === "permanent") {
        await preserveInjuryPermanent(await actor(env, treatment.patientActorUuid), treatment.injuryItemUuid);
      }
      const modifierEvidence = command.decision === "approve"
        ? treatment.modifierEvidence.map((entry) => ({
          ...entry,
          ...((["trainedTeam", "washed", "sterile"].includes(entry.modifier)
            || entry.modifier === "extraHands")
            ? { confirmedByGmUserId: env.user().id }
            : {}),
        }))
        : treatment.modifierEvidence;
      const next = {
        ...treatment, revision: treatment.revision + 1, phase,
        modifierEvidence, auditNote: command.reason, updatedAt: env.now(),
        representedUserIds: [...new Set([...treatment.representedUserIds, env.user().id])],
      };
      return base({ caseId: next.caseId, phase, reason: command.reason }, [treatment.patientActorUuid], replaceCase(state.treatmentCases, next));
    }
    case "medical.treatment.gmCorrect":
    {
      requireGm(env);
      if (!command.reason.trim()) throw new Error("GM medical correction requires a reason.");
      const treatment = requireCase(state.treatmentCases, command.caseId);
      const { recovery: _recovery, ...withoutRecovery } = treatment;
      const next: MedicalTreatmentCaseV1 = { ...withoutRecovery, revision: treatment.revision + 1, phase: command.phase, updatedAt: env.now() };
      return base({ caseId: next.caseId, phase: command.phase, reason: command.reason }, [treatment.patientActorUuid], replaceCase(state.treatmentCases, next));
    }
    case "medical.treatment.recover": {
      requireGm(env);
      if (!command.reason.trim()) throw new Error("GM medical recovery requires a reason.");
      const failed = state.receipts.find((entry) => entry.commandId === command.failedCommandId);
      if (!failed || failed.status !== "compensated" || !failed.request) throw new Error("MEDICAL_RECOVERY_RECEIPT_NOT_FOUND");
      const original = failed.request as unknown as MedicalCommand;
      if ((original.type !== "medical.treatment.primary.resolve" && original.type !== "medical.treatment.afterCare.resolve")
        || original.caseId !== command.caseId) throw new Error("MEDICAL_RECOVERY_COMMAND_INVALID");
      const replay = { ...original, commandId: command.commandId } as Extract<MedicalCommand, {
        type: "medical.treatment.primary.resolve" | "medical.treatment.afterCare.resolve";
      }>;
      const treatment = requireCase(state.treatmentCases, command.caseId);
      const resumePhase = String((treatment.recovery as any)?.resumePhase ?? "");
      const expectedResume = original.type === "medical.treatment.afterCare.resolve"
        ? "awaitingAfterCare"
        : "awaitingPrimaryCheck";
      if (!["compensated", "needsRecovery"].includes(treatment.phase) || resumePhase !== expectedResume) {
        throw new Error("MEDICAL_RECOVERY_PHASE_INVALID");
      }
      const replayState = {
        ...state,
        treatmentCases: replaceCase(state.treatmentCases, {
          ...treatment, phase: expectedResume as MedicalTreatmentCaseV1["phase"],
        }),
      };
      const applied = await resolveTreatmentCheck(replay, replayState, env);
      const cases = applied.cases.map((entry) => {
        if (entry.caseId !== command.caseId) return entry;
        const { recovery: _recovery, ...recovered } = entry;
        return recovered;
      });
      return {
        ...applied,
        cases,
        data: { ...applied.data, recoveredFromCommandId: failed.commandId, recoveryReason: command.reason },
      };
    }
    case "medical.condition.care": {
      const target = await actor(env, command.actorUuid); requireOwner(target, env.user());
      if (!GENERAL_CARE_CONDITIONS.has(command.conditionId)) throw new Error("CONDITION_REQUIRES_SPECIAL_RECOVERY");
      if (command.intervalId && state.events.some((entry) =>
        entry.type === command.type && entry.actorUuids.includes(target.uuid)
        && entry.payload.conditionId === command.conditionId && entry.payload.intervalId === command.intervalId)) {
        throw new Error("CONDITION_INTERVAL_ALREADY_RESOLVED");
      }
      const existing = condition(target, command.conditionId);
      const check = command.checkReceiptUuid ? await requiredCheck(env, command.checkReceiptUuid) : undefined;
      if (check) validateCheckSnapshot(check, target.uuid, ["general"]);
      const tool = command.toolItemUuid ? item(target, command.toolItemUuid, "trapping") : undefined;
      validateCareTool(command.conditionId, tool, command.intervalId);
      if (command.conditionId === "fatigue" && tool?.system.catalogId !== "trapping.switchel") {
        throw new Error("FATIGUE_REQUIRES_REST_OR_SWITCHEL");
      }
      if (check && !checkSucceeded(check)) {
        return base({
          actorUuid: target.uuid, conditionId: command.conditionId, amount: 0,
          checkReceiptUuid: command.checkReceiptUuid, checkSnapshot: structuredClone(check.snapshot),
          checkOutcome: check.outcome, intervalId: command.intervalId,
        }, [target.uuid]);
      }
      const catalogId = String(tool?.system.catalogId ?? "");
      const passive = Boolean(command.intervalId && /^(round|hour):/u.test(command.intervalId));
      if (passive) {
        const requiredInterval = ["blind", "deaf", "pain"].includes(command.conditionId)
          ? "hour:"
          : ["entangle", "helpless", "stun"].includes(command.conditionId)
            ? "round:"
            : undefined;
        if (!requiredInterval || !command.intervalId!.startsWith(requiredInterval)) {
          throw new Error("CONDITION_PASSIVE_INTERVAL_NOT_APPLICABLE");
        }
      }
      const requested = catalogId === "trapping.switchel" ? 1 : check ? Math.max(0, check.hits) : passive ? 1 : 2;
      if (command.amount !== undefined && command.amount !== requested) throw new Error("MEDICAL_CARE_AMOUNT_NOT_AUTHORITATIVE");
      const amount = Math.min(existing, requested, reversibleConditionCapacity(target, command.conditionId, command.sourceContributionId));
      if (amount <= 0) throw new Error("NO_REVERSIBLE_CONDITION_TO_REDUCE");
      await adjustCondition(target, command.commandId, command.conditionId, -amount, env, command.sourceContributionId);
      if (catalogId === "trapping.waterskin") await tool!.update({
        "system.medicalUse": { emptiedAt: env.now(), commandId: command.commandId },
        "system.revision": integer(tool!.system.revision) + 1,
      });
      if (catalogId === "trapping.switchel") await tool!.update({
        "system.medicalUse": { intervalId: command.intervalId, commandId: command.commandId },
        "system.revision": integer(tool!.system.revision) + 1,
      });
      return base({
        actorUuid: target.uuid, conditionId: command.conditionId, amount, intervalId: command.intervalId,
        ...(check ? {
          checkReceiptUuid: command.checkReceiptUuid,
          checkSnapshot: structuredClone(check.snapshot),
          checkOutcome: check.outcome,
        } : {}),
      }, [target.uuid]);
    }
    case "medical.disease.applyTreatment": {
      const patient = await actor(env, command.patientActorUuid);
      const practitioner = await actor(env, command.practitionerActorUuid);
      requireOwner(practitioner, env.user()); requirePatientConsent(patient, env.user());
      const disease = item(patient, command.diseaseItemUuid, "disease");
      const data = requiredDisease(disease);
      if (data.state !== "active") throw new Error("DISEASE_NOT_ACTIVE");
      const evidenceItem = command.itemUuid
        ? [...actorItems(patient), ...actorItems(practitioner)].find((entry) => entry.uuid === command.itemUuid)
        : undefined;
      if (command.itemUuid && !evidenceItem) throw new Error("DISEASE_TREATMENT_EVIDENCE_NOT_FOUND");
      const attestation = command.gmAttestation;
      if (attestation) {
        requireGm(env);
        if (!attestation.reason.trim()) throw new Error("DISEASE_TREATMENT_ATTESTATION_REASON_REQUIRED");
      }
      if (data.diseaseId === "rotfever") {
        const usableMask = evidenceItem?.system.catalogId === "trapping.plague-mask"
          && evidenceItem.system.inventoryLocation !== "stored"
          && Number(evidenceItem.system.quantity ?? 1) > 0;
        if (!usableMask && !attestation) throw new Error("ROTFEVER_TREATMENT_EVIDENCE_REQUIRED");
      } else if (!attestation) throw new Error("DISEASE_TREATMENT_GM_ATTESTATION_REQUIRED");
      await disease.update({
        "system.treatment": {
          appliedByActorUuid: practitioner.uuid,
          ...(evidenceItem ? { itemUuid: evidenceItem.uuid } : {}),
          ...(attestation ? { gmAttestation: { ...attestation, userId: env.user().id } } : {}),
          appliedAt: env.now(), appliesToNightId: command.nightId,
        },
        "system.nextNightId": command.nightId,
        "system.revision": data.revision + 1,
      });
      return base({ actorUuid: patient.uuid, diseaseItemUuid: disease.uuid, nightId: command.nightId }, [patient.uuid, practitioner.uuid]);
    }
    case "medical.disease.resolveNight": {
      const patient = await actor(env, command.patientActorUuid); requireOwner(patient, env.user());
      if (state.nightlyResolutions.some((entry) => entry.diseaseItemUuid === command.diseaseItemUuid && entry.nightId === command.nightId)) throw new Error("DISEASE_NIGHT_ALREADY_RESOLVED");
      const disease = item(patient, command.diseaseItemUuid, "disease");
      const data = requiredDisease(disease); const definition = diseaseDefinition(data.diseaseId)!;
      if (data.state !== "active") throw new Error("DISEASE_NOT_ACTIVE");
      const check = await requiredCheck(env, command.checkReceiptUuid);
      validateCheckSnapshot(check, patient.uuid, ["quarrel"]);
      const outcome = checkOutcome(check, data.currentHits);
      const netHits = check.hits - data.currentHits;
      const treated = data.treatment?.appliesToNightId === command.nightId;
      const preview = resolveDiseaseNight(definition, data.currentHits, outcome, netHits, treated);
      const generatedSymptoms: DiseaseSymptomApplicationV1[] = preview.orderedApplications.map((application) => {
        const symptom = definition.symptoms.find((value) => value.id === application.symptomId)!;
        return {
          applicationId: `${command.nightId}:${application.applicationId}`,
          symptomId: symptom.id, ordinal: application.ordinal, kind: symptom.kind,
          ...(symptom.conditionId ? { conditionId: symptom.conditionId } : {}),
          ...(symptom.rating ? { rating: symptom.rating } : {}),
          ...(symptom.deprivation ? { deprivation: symptom.deprivation } : {}),
          ...(symptom.days ? { durationDays: symptom.days } : {}),
        };
      });
      const suppressedIds = new Set(preview.orderedApplications.filter((entry) => entry.suppressed).map((entry) => `${command.nightId}:${entry.applicationId}`));
      const suppressedSymptoms = generatedSymptoms.filter((entry) => suppressedIds.has(entry.applicationId));
      const appliedSymptoms = generatedSymptoms.filter((entry) => !suppressedIds.has(entry.applicationId));
      const symptomMutation = await applySymptoms(
        patient, disease, definition, appliedSymptoms, command.nightId, command.commandId, env,
      );
      const contributionIds = symptomMutation.contributionIds;
      if (preview.broken) {
        const untilBreak = new Set(definition.symptoms.filter((value) => value.duration === "untilDiseaseBreak").map((value) => value.id));
        const removable = data.symptomContributionIds.filter((id) => [...untilBreak].some((symptomId) => id.includes(`:${symptomId}:`)));
        await deactivateContributions(patient, removable, command.commandId, env);
      }
      const history = {
        nightId: command.nightId, checkReceiptUuid: command.checkReceiptUuid, outcome, netHits,
        hitsBefore: data.currentHits, hitsAfter: preview.hitsAfter, treatmentConsumed: preview.treatmentConsumed,
        generatedSymptoms, suppressedSymptoms, appliedSymptoms,
        suppressedSymptomIds: suppressedSymptoms.map((value) => value.symptomId),
        contributionIds, temporaryDeprivations: symptomMutation.temporaryDeprivations,
        resolvedAt: env.now(),
      };
      await disease.update({
        "system.currentHits": preview.hitsAfter, "system.state": preview.broken ? "broken" : "active",
        "system.lastNightId": command.nightId, "system.treatment": treated ? null : data.treatment ?? null,
        "system.nextNightId": data.nextNightId === command.nightId ? null : data.nextNightId ?? null,
        "system.nightlyHistory": [...data.nightlyHistory, history],
        "system.symptomContributionIds": [...data.symptomContributionIds, ...contributionIds],
        "system.temporaryDeprivations": [...data.temporaryDeprivations, ...symptomMutation.temporaryDeprivations],
        "system.revision": data.revision + 1,
      });
      const result = { actorUuid: patient.uuid, diseaseItemUuid: disease.uuid, ...preview, nightId: command.nightId };
      const applied = base(result, [patient.uuid]);
      return { ...applied, nightlyResolutions: [...state.nightlyResolutions, { actorUuid: patient.uuid, diseaseItemUuid: disease.uuid, nightId: command.nightId, eventId: command.commandId }] };
    }
    case "medical.disease.resolveExposure": {
      requireGm(env);
      const source = await actor(env, command.sourceActorUuid);
      const diseaseItem = item(source, command.diseaseItemUuid, "disease");
      const disease = requiredDisease(diseaseItem); const created: string[] = [];
      const targetResults: Record<string, unknown>[] = [];
      if (disease.exposureReceipts.includes(command.exposureId)) throw new Error("DISEASE_EXPOSURE_ALREADY_RESOLVED");
      const infectRating = condition(source, "infect");
      if (command.targets.length > infectRating) throw new Error("DISEASE_EXPOSURE_TARGET_LIMIT");
      if (new Set(command.targets.map((value) => value.actorUuid)).size !== command.targets.length) throw new Error("DISEASE_EXPOSURE_DUPLICATE_TARGET");
      for (const targetSpec of command.targets) {
        const target = await actor(env, targetSpec.actorUuid);
        const check = await requiredCheck(env, targetSpec.checkReceiptUuid);
        validateCheckSnapshot(check, target.uuid, ["quarrel"]);
        const outcome = checkOutcome(check, disease.currentHits);
        const alreadyInfected = activeDisease(target, disease.diseaseId);
        let createdDiseaseItemUuid: string | undefined;
        if (outcome === "failure" && !alreadyInfected) {
          const definition = diseaseDefinition(disease.diseaseId)!;
          const [made] = await target.createEmbeddedDocuments("Item", [{
            name: definition.name, type: "disease",
            system: defaultDiseaseData(disease.diseaseId, { type: "exposure", sourceActorUuid: source.uuid, exposureId: command.exposureId }),
          }]);
          if (made) { created.push(made.uuid); createdDiseaseItemUuid = made.uuid; }
        }
        targetResults.push({
          targetActorUuid: target.uuid, checkReceiptUuid: targetSpec.checkReceiptUuid,
          checkSnapshot: structuredClone(check.snapshot), outcome, alreadyInfected,
          ...(createdDiseaseItemUuid ? { createdDiseaseItemUuid } : {}),
        });
      }
      await diseaseItem.update({ "system.exposureReceipts": [...disease.exposureReceipts, command.exposureId], "system.revision": disease.revision + 1 });
      return base({
        exposureId: command.exposureId, nightId: command.nightId,
        sourceActorUuid: source.uuid, sourceDiseaseItemUuid: diseaseItem.uuid,
        sourceDiseaseHits: disease.currentHits, targetResults, createdDiseaseItemUuids: created,
      }, [source.uuid, ...command.targets.map((v) => v.actorUuid)]);
    }
    case "medical.disease.gmCorrect": {
      requireGm(env); if (!command.reason.trim()) throw new Error("Disease correction requires a reason.");
      if (!Number.isInteger(command.currentHits) || command.currentHits < 0) throw new Error("DISEASE_HITS_INVALID");
      const target = await actor(env, command.actorUuid); const disease = item(target, command.diseaseItemUuid, "disease");
      const data = requiredDisease(disease);
      await disease.update({ "system.currentHits": command.currentHits, "system.state": command.state, "system.revision": data.revision + 1 });
      return base({ actorUuid: target.uuid, diseaseItemUuid: disease.uuid, currentHits: command.currentHits, state: command.state, reason: command.reason }, [target.uuid]);
    }
    case "medical.deprivation.resolveDay": {
      requireGm(env);
      if (!command.reason.trim()) throw new Error("DEPRIVATION_RESOLUTION_REASON_REQUIRED");
      const target = await actor(env, command.actorUuid);
      const disease = item(target, command.diseaseItemUuid, "disease");
      const data = requiredDisease(disease);
      const deprivation = data.temporaryDeprivations.find((entry) => entry.effectId === command.effectId);
      if (!deprivation) throw new Error("TEMPORARY_DEPRIVATION_NOT_FOUND");
      if (deprivation.status === "expired") throw new Error("TEMPORARY_DEPRIVATION_ALREADY_RESOLVED");
      const resolvedAt = env.now();
      const temporaryDeprivations = data.temporaryDeprivations.map((entry) =>
        entry.effectId === command.effectId
          ? {
            ...entry, status: "expired" as const,
            ...(entry.startsAt === undefined ? { startsAt: resolvedAt - 86_400_000 } : {}),
            expiresAt: resolvedAt,
          }
          : entry);
      await disease.update({
        "system.temporaryDeprivations": temporaryDeprivations,
        "system.revision": data.revision + 1,
      });
      await (target as any).unsetFlag?.(
        "witch-iron",
        `medical.deprivation.${disease.id}.${deprivation.sourceNightId}.${deprivation.effectId.split(":").at(-1)}`,
      );
      return base({
        actorUuid: target.uuid, diseaseItemUuid: disease.uuid, effectId: command.effectId,
        resolvedAt, reason: command.reason,
        ...(command.campaignTimeEventId ? { campaignTimeEventId: command.campaignTimeEventId } : {}),
      }, [target.uuid]);
    }
    case "medical.rest.resolve": {
      const target = await actor(env, command.actorUuid); requireOwner(target, env.user());
      if (state.restResolutions.some((entry) => entry.actorUuid === target.uuid && entry.nightId === command.nightId)) throw new Error("REST_ALREADY_RESOLVED");
      const quality = command.quality ?? "good";
      const amount = quality === "good"
        ? Math.min(condition(target, "fatigue"), reversibleConditionCapacity(target, "fatigue", undefined, true))
        : 0;
      if (amount) await adjustCondition(target, command.commandId, "fatigue", -amount, env, undefined, "Good Night's Rest", true);
      const applied = base({
        actorUuid: target.uuid, nightId: command.nightId, quality,
        evidence: structuredClone(command.evidence ?? []), fatigueRemoved: amount,
      }, [target.uuid]);
      return { ...applied, restResolutions: [...state.restResolutions, { actorUuid: target.uuid, nightId: command.nightId, eventId: command.commandId }] };
    }
    case "medical.trauma.recover": {
      requireGm(env); const target = await actor(env, command.actorUuid);
      if (!Number.isInteger(command.amount) || command.amount < 1 || command.amount > 6) throw new Error("Trauma recovery requires a confirmed d6 result.");
      const proposal = command.proposalId
        ? state.traumaRecoveryProposals.find((entry) => entry.proposalId === command.proposalId)
        : undefined;
      if (command.proposalId && (!proposal || proposal.state !== "pending" || proposal.actorUuid !== target.uuid)) {
        throw new Error("TRAUMA_RECOVERY_PROPOSAL_INVALID");
      }
      const sourceContributionId = command.sourceContributionId ?? proposal?.sourceContributionId;
      const amount = Math.min(condition(target, "trauma"), command.amount, reversibleConditionCapacity(target, "trauma", sourceContributionId));
      if (amount) await adjustCondition(target, command.commandId, "trauma", -amount, env, sourceContributionId);
      const traumaRecoveryProposals = proposal
        ? state.traumaRecoveryProposals.map((entry) => entry.proposalId === proposal.proposalId ? {
          ...entry, state: "completed" as const, recoveryId: command.recoveryId, d6Result: command.amount,
          ...(command.futureSeasonalActionId ? { futureSeasonalActionId: command.futureSeasonalActionId } : {}),
        } : entry)
        : state.traumaRecoveryProposals;
      const applied = base({
        actorUuid: target.uuid, recoveryId: command.recoveryId, proposalId: command.proposalId,
        d6Result: command.amount, traumaRemoved: amount,
        futureSeasonalActionId: command.futureSeasonalActionId,
      }, [target.uuid]);
      return { ...applied, traumaRecoveryProposals };
    }
    case "medical.trauma.propose": {
      const target = await actor(env, command.actorUuid); requireOwner(target, env.user());
      if (state.traumaRecoveryProposals.some((entry) => entry.proposalId === command.proposalId)) {
        throw new Error("TRAUMA_RECOVERY_PROPOSAL_EXISTS");
      }
      if (reversibleConditionCapacity(target, "trauma", command.sourceContributionId) <= 0) {
        throw new Error("NO_REVERSIBLE_TRAUMA_TO_RECOVER");
      }
      const proposal = {
        proposalId: command.proposalId, actorUuid: target.uuid,
        ...(command.sourceContributionId ? { sourceContributionId: command.sourceContributionId } : {}),
        proposedByUserId: env.user().id, proposedAt: env.now(), state: "pending" as const,
      };
      const applied = base({ actorUuid: target.uuid, proposalId: proposal.proposalId, state: proposal.state }, [target.uuid]);
      return { ...applied, traumaRecoveryProposals: [...state.traumaRecoveryProposals, proposal] };
    }
    case "medical.actorRound.resolve": {
      const target = await actor(env, command.actorUuid);
      if (!env.user().isGM && !isOwner(target, env.user())) throw new Error("ACTOR_PERMISSION_DENIED");
      if (state.actorRoundResolutions.some((entry) => entry.actorUuid === target.uuid && entry.actorTurnId === command.actorTurnId)) throw new Error("ACTOR_ROUND_ALREADY_RESOLVED");
      if (!Number.isInteger(command.mortalityRoll) || command.mortalityRoll < 1 || command.mortalityRoll > 6) throw new Error("MORTALITY_ROLL_INVALID");
      const total = condition(target, "aflame") + condition(target, "bleed") + condition(target, "poison");
      if (!env.user().isGM) {
        if (!command.mortalityRollReceiptUuid || !env.resolveMortalityRollReceipt) throw new Error("MORTALITY_ROLL_RECEIPT_REQUIRED");
        const receipt = await env.resolveMortalityRollReceipt(command.mortalityRollReceiptUuid);
        if (!receipt || receipt.actorUuid !== target.uuid || receipt.actorTurnId !== command.actorTurnId
          || receipt.mortalityRoll !== command.mortalityRoll || receipt.mortalityTotal !== total) {
          throw new Error("MORTALITY_ROLL_RECEIPT_MISMATCH");
        }
      }
      let result = "noCheck";
      const removedContributionIds: string[] = [];
      if (total && command.mortalityRoll <= total) {
        if (!command.checkReceiptUuid) throw new Error("MORTALITY_QUARREL_REQUIRED");
        const check = await requiredCheck(env, command.checkReceiptUuid);
        validateCheckSnapshot(check, target.uuid, ["quarrel"]);
        const outcome = checkOutcome(check, total);
        result = outcome;
        if (outcome === "failure") await markDead(target, command.commandId, env);
        else for (const id of ["aflame", "bleed", "poison"] as const) {
          const amount = Math.min(condition(target, id), reversibleConditionCapacity(target, id));
          if (amount) removedContributionIds.push(...await adjustCondition(target, `${command.commandId}:${id}`, id, -amount, env));
        }
      }
      const applied = base({
        actorUuid: target.uuid, actorTurnId: command.actorTurnId, mortalityTotal: total,
        mortalityRoll: command.mortalityRoll, checkReceiptUuid: command.checkReceiptUuid,
        result, removedContributionIds,
      }, [target.uuid]);
      return { ...applied, actorRoundResolutions: [...state.actorRoundResolutions, { actorUuid: target.uuid, actorTurnId: command.actorTurnId, eventId: command.commandId }] };
    }
  }
}

async function resolveTreatmentCheck(
  command: Extract<MedicalCommand, { type: "medical.treatment.primary.resolve" | "medical.treatment.afterCare.resolve" }>,
  state: MedicalWorldStateV1, env: MedicalCommandEnvironment,
): Promise<Applied> {
  const treatment = requireCase(state.treatmentCases, command.caseId);
  const patient = await actor(env, treatment.patientActorUuid);
  const practitionerUuid = command.type === "medical.treatment.afterCare.resolve"
    ? command.practitionerActorUuid ?? treatment.practitionerActorUuid
    : treatment.practitionerActorUuid;
  const practitioner = await actor(env, practitionerUuid);
  const snapshot = {
    patientEffects: structuredClone(patient.system.effects),
    patientConditions: structuredClone(patient.system.conditions ?? []),
    injury: itemSource(item(patient, treatment.injuryItemUuid, "injury")),
    tools: actorItems(practitioner).filter((entry) => entry.system.catalogId === "trapping.surgery-tools").map(itemSource),
  };
  try {
    return await resolveTreatmentCheckUnsafe(command, state, env);
  } catch (error) {
    await restoreTreatmentSnapshot(patient, practitioner, treatment.injuryItemUuid, snapshot).catch(() => undefined);
    throw error;
  }
}

async function resolveTreatmentCheckUnsafe(
  command: Extract<MedicalCommand, { type: "medical.treatment.primary.resolve" | "medical.treatment.afterCare.resolve" }>,
  state: MedicalWorldStateV1, env: MedicalCommandEnvironment,
): Promise<Applied> {
  const treatment = requireCase(state.treatmentCases, command.caseId);
  const afterCare = command.type.endsWith("afterCare.resolve");
  if (treatment.phase !== (afterCare ? "awaitingAfterCare" : "awaitingPrimaryCheck")) throw new Error("MEDICAL_CASE_PHASE_CONFLICT");
  const patient = await actor(env, treatment.patientActorUuid);
  const practitionerUuid = afterCare && command.type === "medical.treatment.afterCare.resolve"
    ? command.practitionerActorUuid ?? treatment.practitionerActorUuid
    : treatment.practitionerActorUuid;
  const practitioner = await actor(env, practitionerUuid);
  requireOwner(practitioner, env.user());
  if (!afterCare) {
    if (documentRevision(patient, "effects") !== treatment.patientEffectRevision
      || documentRevision(patient, "inventory") !== treatment.patientInventoryRevision
      || documentRevision(practitioner, "inventory") !== treatment.practitionerInventoryRevision
      || integer(item(patient, treatment.injuryItemUuid, "injury").system.revision) !== treatment.injuryRevision) {
      throw new Error("MEDICAL_SOURCE_REVISION_CONFLICT");
    }
    if (treatment.toolItemUuid) {
      const tool = item(practitioner, treatment.toolItemUuid, "trapping");
      if (integer(tool.system.revision) !== (treatment.toolRevision ?? 0)) throw new Error("MEDICAL_TOOL_REVISION_CONFLICT");
    }
  }
  const check = await requiredCheck(env, command.checkReceiptUuid);
  const expectedPurpose = afterCare ? "after-care" : treatment.kind === "medicalAid" ? "medical-aid" : "surgery";
  validateCheckSnapshot(check, practitioner.uuid, [expectedPurpose]);
  const modifierIds: string[] = (check.snapshot as any)?.setup?.selectedModifierIds ?? (check.snapshot as any)?.selectedModifierIds ?? [];
  const ruleEvaluation = (check.snapshot as any)?.setup?.evaluation ?? (check.snapshot as any)?.evaluation;
  const declaredToolCosts = Array.isArray(ruleEvaluation?.declaredCosts)
    ? ruleEvaluation.declaredCosts.filter((entry: any) => entry?.cost?.kind === "destroyInventoryItem") : [];
  const brokeToolsInCheck = modifierIds.some((id) => String(id).startsWith("medical-tool-break:"))
    || declaredToolCosts.length > 0;
  if (!afterCare && treatment.modifiers.breakSurgeryTools && ruleEvaluation) {
    const costs = declaredToolCosts;
    if (costs.length !== 1 || costs[0]?.cost?.kind !== "destroyInventoryItem"
      || costs[0]?.resourceItemUuid !== treatment.toolItemUuid
      || costs[0]?.resourceRevision !== String(treatment.toolRevision ?? 0)) {
      throw new Error("SURGERY_TOOL_DECLARED_COST_MISMATCH");
    }
  }
  if (!afterCare && brokeToolsInCheck !== Boolean(treatment.modifiers.breakSurgeryTools)) throw new Error("SURGERY_TOOL_BREAK_RECEIPT_MISMATCH");
  const toolMutation = !afterCare && treatment.modifiers.breakSurgeryTools
    ? await breakSurgeryTools(practitioner, treatment.toolItemUuid)
    : undefined;
  const targetHits = afterCare ? treatment.afterCareTargetHits ?? 0 : treatment.targetHits;
  const outcome = checkOutcome(check, targetHits);
  let phase: MedicalTreatmentCaseV1["phase"];
  let stress = treatment.stressApplied;
  let failure: MedicalTreatmentCaseV1["failure"];
  let createdDiseaseItemUuid: string | undefined;
  if (outcome === "victoryAtCost") {
    const amount = victoryAtCostStress(targetHits);
    await adjustCondition(patient, `${command.commandId}:stress`, "stress", amount, env);
    stress += amount;
  }
  if (afterCare) {
    if (outcome === "failure") {
      const procedure = MEDICAL_PROCEDURES.find((value) => value.id === treatment.procedureId)!;
      createdDiseaseItemUuid = await createDisease(patient, procedure.failedAfterCareDiseaseId, {
        type: "surgeryAfterCare", treatmentCaseId: treatment.caseId,
        treatedInjuryItemUuid: treatment.injuryItemUuid,
      }, env);
      failure = procedure.failedAfterCareDiseaseId; phase = "completed";
    } else phase = "completed";
  } else if (outcome === "failure") {
    if (treatment.kind === "advancedSurgery") {
      const procedure = MEDICAL_PROCEDURES.find((value) => value.id === treatment.procedureId)!;
      failure = procedure.failedSurgery;
      if (failure === "Fatal") { await markDead(patient, command.commandId, env); phase = "failedFatal"; }
      else { await preserveInjuryPermanent(patient, treatment.injuryItemUuid); phase = "failedPermanent"; }
    } else if (treatment.kind === "standardSurgery") {
      const injury = item(patient, treatment.injuryItemUuid, "injury");
      const canonicalFailure = injury.system.treatment?.failure;
      if (canonicalFailure?.type === "fatal") { failure = "Fatal"; await markDead(patient, command.commandId, env); phase = "failedFatal"; }
      else if (canonicalFailure?.type === "permanent") { failure = "Permanent"; await preserveInjuryPermanent(patient, treatment.injuryItemUuid, canonicalFailure.effectIndexes); phase = "failedPermanent"; }
      else if (canonicalFailure?.type === "condition") {
        await adjustCondition(patient, `${command.commandId}:failure`, canonicalFailure.conditionId, Number(canonicalFailure.rating ?? 0), env);
        phase = "completed";
      } else phase = "needsGmRuling";
    }
    else phase = "completed";
  } else {
    await treatInjury(patient, treatment.injuryItemUuid);
    phase = treatment.kind === "advancedSurgery" ? "awaitingAfterCare" : "completed";
  }
  const checkResolution = (check.snapshot as any)?.resolution as ResolutionRecordV1 | undefined;
  if (!afterCare && treatment.modifiers.breakSurgeryTools
    && (!checkResolution || checkResolution.medicalCaseId !== treatment.caseId)) {
    throw new Error("SURGERY_TOOL_CHECK_CASE_MISMATCH");
  }
  const medicalResolutionId = check.resolutionId ? env.createId() : undefined;
  const costResolutionId = medicalResolutionId && toolMutation ? env.createId() : undefined;
  const resolution = {
    receiptUuid: command.checkReceiptUuid, hits: check.hits, netHits: check.hits - targetHits,
    ...(check.resolutionId ? { resolutionId: check.resolutionId } : {}),
    ...(medicalResolutionId ? { medicalResolutionId } : {}),
    ...(costResolutionId ? { committedCostResolutionIds: [costResolutionId] } : {}),
    outcome, targetHits, checkSnapshot: freeze(structuredClone(check.snapshot)), resolvedAt: env.now(),
  };
  const next: MedicalTreatmentCaseV1 = {
    ...treatment, revision: treatment.revision + 1, phase, updatedAt: env.now(), stressApplied: stress,
    ...(afterCare ? { afterCarePractitionerActorUuid: practitioner.uuid } : {}),
    ...(!afterCare && treatment.modifiers.breakSurgeryTools ? { toolBroken: true } : {}),
    patientEffectRevision: documentRevision(patient, "effects"),
    patientInventoryRevision: documentRevision(patient, "inventory"),
    practitionerInventoryRevision: documentRevision(practitioner, "inventory"),
    injuryRevision: actorItems(patient).some((entry) => entry.uuid === treatment.injuryItemUuid)
      ? integer(item(patient, treatment.injuryItemUuid, "injury").system.revision)
      : treatment.injuryRevision,
    ...(failure ? { failure } : {}),
    ...(createdDiseaseItemUuid ? { createdDiseaseItemUuid } : {}),
    ...(!afterCare && treatment.modifiers.breakSurgeryTools ? {
      toolCommitments: treatment.toolCommitments.map((entry) =>
        entry.use === "breakForHit" ? { ...entry, committed: true, committedAt: env.now() } : entry),
    } : {}),
    ...(afterCare ? { afterCare: resolution } : { primary: resolution }),
  };
  const resolutionRecords: ResolutionRecordV1[] = [];
  if (medicalResolutionId && check.resolutionId && checkResolution?.domain === "check") {
    const now = env.now();
    const medicalRecord = validateResolutionRecord({
      schemaVersion: 1, resolutionId: medicalResolutionId, revision: 0,
      domain: "medical", status: "completed", commandId: command.commandId,
      commandType: command.type, actingUserId: env.user().id, createdAt: now, updatedAt: now,
      actorUuids: [...new Set([patient.uuid, practitioner.uuid])],
      itemUuids: [...new Set([treatment.injuryItemUuid, ...(toolMutation ? [toolMutation.itemUuid] : [])])],
      medicalCaseId: treatment.caseId,
      sourceRevisions: checkResolution.sourceRevisions,
      contextDigest: checkResolution.contextDigest,
      evaluation: checkResolution.evaluation,
      inputSnapshot: {
        kind: "medical", caseId: treatment.caseId,
        phase: afterCare ? "awaitingAfterCare" : "awaitingPrimaryCheck",
        patientActorUuid: patient.uuid, practitionerActorUuid: practitioner.uuid,
        injuryItemUuid: treatment.injuryItemUuid,
        ...(treatment.procedureId ? { procedureId: treatment.procedureId } : {}),
        checkResolutionId: check.resolutionId,
        commitmentIds: treatment.toolCommitments.filter((entry) => entry.use === "breakForHit")
          .map((entry) => entry.itemUuid),
      },
      outputSnapshot: {
        kind: "medical", caseId: treatment.caseId, phase,
        outcome, targetHits, netHits: check.hits - targetHits,
        ...(failure ? { failure } : {}),
        ...(createdDiseaseItemUuid ? { createdDiseaseItemUuid } : {}),
        committedCostResolutionIds: costResolutionId ? [costResolutionId] : [],
      },
      declaredCosts: checkResolution.declaredCosts,
      committedCostReceiptIds: [], declaredConsequences: [],
      appliedConsequenceReceiptIds: [], eventIds: [], receiptIds: [],
      links: [
        { relation: "consumed", resolutionId: check.resolutionId },
        ...(costResolutionId ? [{ relation: "committedCost" as const, resolutionId: costResolutionId }] : []),
      ],
      auditReasonCode: costResolutionId ? "costCommit" : undefined,
    });
    resolutionRecords.push(medicalRecord);
    if (costResolutionId && toolMutation) {
      resolutionRecords.push(validateResolutionRecord({
        schemaVersion: 1, resolutionId: costResolutionId, revision: 0,
        domain: "inventory", status: "completed", commandId: command.commandId,
        commandType: command.type, actingUserId: env.user().id, createdAt: now, updatedAt: now,
        actorUuids: [practitioner.uuid], itemUuids: [toolMutation.itemUuid],
        medicalCaseId: treatment.caseId,
        sourceRevisions: [{
          documentUuid: toolMutation.itemUuid, revisionKind: "item",
          revision: toolMutation.itemRevisionBefore,
        }],
        inputSnapshot: {
          kind: "inventoryCost", actorUuid: practitioner.uuid,
          itemUuid: toolMutation.itemUuid, itemRevision: toolMutation.itemRevisionBefore,
          costId: checkResolution.declaredCosts[0]?.costId ?? "legacy-surgery-tools-cost",
          owningResolutionId: medicalResolutionId, quantity: 1,
        },
        outputSnapshot: {
          kind: "inventoryCost", itemUuid: toolMutation.itemUuid,
          quantityBefore: toolMutation.quantityBefore, quantityAfter: toolMutation.quantityAfter,
          itemDeleted: toolMutation.itemDeleted,
          inventoryRevisionAfter: toolMutation.itemRevisionAfter,
        },
        declaredCosts: [], committedCostReceiptIds: [],
        declaredConsequences: [], appliedConsequenceReceiptIds: [],
        eventIds: [], receiptIds: [],
        links: [{ relation: "originated", resolutionId: medicalResolutionId }],
        auditReasonCode: "costCommit",
      }));
    }
  }
  return {
    data: {
      caseId: next.caseId, phase, outcome, targetHits, stressApplied: stress, failure,
      ...(createdDiseaseItemUuid ? { createdDiseaseItemUuid } : {}),
    },
    actorUuids: [patient.uuid, practitioner.uuid], caseId: next.caseId,
    cases: replaceCase(state.treatmentCases, next), nightlyResolutions: state.nightlyResolutions,
    actorRoundResolutions: state.actorRoundResolutions, restResolutions: state.restResolutions,
    traumaRecoveryProposals: state.traumaRecoveryProposals,
    ...(resolutionRecords.length ? { resolutionRecords } : {}),
  };
}

async function restoreTreatmentSnapshot(
  patient: FoundryActorDocument, practitioner: FoundryActorDocument, injuryUuid: string,
  snapshot: { patientEffects: unknown; patientConditions: unknown; injury: Record<string, unknown>; tools: Record<string, unknown>[] },
): Promise<void> {
  const currentInjury = actorItems(patient).find((entry) => entry.uuid === injuryUuid || entry.id === (snapshot.injury as any)._id);
  if (currentInjury) await currentInjury.update({ system: structuredClone((snapshot.injury as any).system) });
  else await patient.createEmbeddedDocuments("Item", [structuredClone(snapshot.injury)], { keepId: true, witchIronEffectCommand: true });
  const currentTools = actorItems(practitioner).filter((entry) => entry.system.catalogId === "trapping.surgery-tools");
  for (const tool of currentTools) await practitioner.deleteEmbeddedDocuments?.("Item", [tool.id]);
  if (snapshot.tools.length) await practitioner.createEmbeddedDocuments("Item", structuredClone(snapshot.tools), { keepId: true });
  await patient.update({ "system.effects": structuredClone(snapshot.patientEffects), "system.conditions": structuredClone(snapshot.patientConditions) });
}

async function applySymptoms(
  target: FoundryActorDocument, diseaseItem: FoundryItemDocument, definition: (typeof DISEASES)[number],
  applications: readonly DiseaseSymptomApplicationV1[], nightId: string,
  commandId: string, env: MedicalCommandEnvironment,
): Promise<{ contributionIds: string[]; temporaryDeprivations: TemporaryDeprivationEffectV1[] }> {
  const ids: string[] = [];
  const temporaryDeprivations: TemporaryDeprivationEffectV1[] = [];
  for (const application of applications) {
    const symptom = definition.symptoms.find((value) => value.id === application.symptomId)!;
    if (symptom.kind === "condition" && symptom.conditionId && symptom.rating) {
      const id = `disease:${diseaseItem.id}:${commandId}:${symptom.id}:${application.ordinal}`;
      await adjustCondition(
        target, id, symptom.conditionId, symptom.rating, env, undefined,
        `Disease: ${definition.name}`, false, symptom.duration !== "untilDiseaseBreak",
      );
      ids.push(`manual:${id}`);
    } else if (symptom.deprivation && symptom.days) {
      const deprivation: TemporaryDeprivationEffectV1 = {
        effectId: `deprivation:${diseaseItem.id}:${nightId}:${application.ordinal}`,
        type: symptom.deprivation, durationDays: symptom.days,
        sourceDiseaseItemUuid: diseaseItem.uuid, sourceNightId: nightId,
        status: "needsClockResolution",
      };
      await (target as any).setFlag?.(
        "witch-iron",
        `medical.deprivation.${diseaseItem.id}.${nightId}.${application.ordinal}`,
        structuredClone(deprivation),
      );
      temporaryDeprivations.push(deprivation);
    }
  }
  return { contributionIds: ids, temporaryDeprivations };
}

async function adjustCondition(
  target: FoundryActorDocument, commandId: string, conditionId: any, delta: number,
  env: MedicalCommandEnvironment, sourceContributionId?: string, label = "Medical Care",
  excludeLingering = false, sourceReversible = true,
): Promise<string[]> {
  let state = readActorEffectState(target);
  const adjustedSourceIds: string[] = [];
  state = withPreparedReceipt(state, commandId, "medical.condition.adjust", [], env.now());
  if (delta > 0) {
    const contribution = manualConditionContribution(
      `manual:${commandId}`, { id: conditionId, rating: delta }, "manual", env.now(),
      { kind: "gmManual", label }, env.user().id,
    );
    if (contribution.manualSource) contribution.manualSource.reversible = sourceReversible;
    state.manualContributions.push(contribution);
  } else {
    const allocations = allocateConditionReduction(target, state, conditionId, -delta, sourceContributionId, excludeLingering);
    if (allocations.reduce((sum, entry) => sum + entry.amount, 0) !== -delta) throw new Error("MEDICAL_SOURCE_NOT_REVERSIBLE");
    for (let index = 0; index < allocations.length; index += 1) {
      const allocation = allocations[index]!;
      adjustedSourceIds.push(allocation.sourceId);
      const contribution = manualConditionAdjustment(
        `manual:${commandId}:${index}`, { id: conditionId }, -allocation.amount, env.now(),
        { kind: "gmManual", label }, env.user().id,
      );
      contribution.reason = `medical-source:${allocation.sourceId}`;
      state.manualContributions.push(contribution);
    }
  }
  const reconciled = reconcileActorEffectState(target, state);
  reconciled.state = completeReceipt(reconciled.state, commandId, { conditionId, delta, effectRevision: reconciled.state.revision });
  await persistReconciledEffectState(target, reconciled);
  return delta > 0 ? [`manual:${commandId}`] : adjustedSourceIds;
}

async function deactivateContributions(target: FoundryActorDocument, ids: readonly string[], commandId: string, env: MedicalCommandEnvironment): Promise<void> {
  if (!ids.length) return;
  let state = readActorEffectState(target); state = withPreparedReceipt(state, commandId, "medical.disease.break", [], env.now());
  for (const id of ids) { const entry = state.manualContributions.find((value) => value.id === id); if (entry?.lifecycle === "active") entry.lifecycle = "inactive"; }
  deactivateMedicalOffsets(state, ids);
  const reconciled = reconcileActorEffectState(target, state);
  reconciled.state = completeReceipt(reconciled.state, commandId, { contributionIds: ids });
  await persistReconciledEffectState(target, reconciled);
}

async function treatInjury(patient: FoundryActorDocument, injuryUuid: string): Promise<void> {
  const injury = item(patient, injuryUuid, "injury");
  const sourceIds = injuryContributions(patient).filter((entry) => entry.sourceUuid === injury.uuid).map((entry) => entry.id);
  const state = readActorEffectState(patient);
  deactivateMedicalOffsets(state, sourceIds);
  const resolvedEffects = (injury.system.resolvedEffects ?? []).map((value: any) => ({
    ...structuredClone(value),
    lifecycle: isPermanentEffect(value) ? "preservedPermanent" : "inactive",
  }));
  await injury.update({
    "system.resolvedEffects": resolvedEffects,
    "system.treated": true,
    "system.stabilized": true,
    "system.active": false,
    "system.revision": integer(injury.system.revision) + 1,
  });
  await persistReconciledEffectState(patient, reconcileActorEffectState(patient, state));
}
async function preserveInjuryPermanent(patient: FoundryActorDocument, injuryUuid: string, effectIndexes?: readonly number[]): Promise<void> {
  const injury = item(patient, injuryUuid, "injury");
  const effects = (injury.system.resolvedEffects ?? []).map((value: any) => ({
    ...structuredClone(value),
    ...(effectIndexes?.length && !effectIndexes.includes(value.effectIndex)
      ? {}
      : { lifecycle: "preservedPermanent" }),
  }));
  await injury.update({
    "system.resolvedEffects": effects,
    "system.treated": true,
    "system.revision": integer(injury.system.revision) + 1,
  });
  await persistReconciledEffectState(patient, reconcileActorEffectState(patient));
}
function isPermanentEffect(value: any): boolean {
  const definition = value?.definition;
  return value?.lifecycle === "preservedPermanent" || definition?.type === "quantityLoss"
    || (definition?.type === "anatomy" && definition.permanence === "permanent")
    || definition?.type === "mortalResult";
}
async function markDead(target: FoundryActorDocument, commandId: string, env: MedicalCommandEnvironment): Promise<void> {
  let state = readActorEffectState(target); state = withPreparedReceipt(state, commandId, "medical.mortality", [], env.now());
  state.manualContributions.push({
    id: `manual:${commandId}:dead`, sourceUuid: `ActorEffect.${commandId}`, sourceType: "override", effectIndex: 0, lifecycle: "active",
    occurredAt: env.now(),
    effect: { effectIndex: 0, definition: { type: "mortalResult", result: "dead" }, targetInstanceIds: [], resolution: "resolved" },
  });
  const reconciled = reconcileActorEffectState(target, state);
  reconciled.state = completeReceipt(reconciled.state, commandId, { mortalResult: "dead" });
  await persistReconciledEffectState(target, reconciled);
}

async function createDisease(target: FoundryActorDocument, id: any, source: Record<string, unknown>, env: MedicalCommandEnvironment): Promise<string> {
  const existing = activeDiseaseItem(target, id);
  if (existing) {
    const data = requiredDisease(existing);
    await existing.update({
      "system.sourceLinks": [...data.sourceLinks, structuredClone(source)],
      "system.revision": data.revision + 1,
    });
    return existing.uuid;
  }
  const definition = diseaseDefinition(id)!;
  const [created] = await target.createEmbeddedDocuments("Item", [{
    name: definition.name, type: "disease", system: defaultDiseaseData(id, source),
  }]);
  if (!created) throw new Error("DISEASE_CREATION_FAILED");
  return created.uuid;
}
function activeDisease(target: FoundryActorDocument, id: string): boolean {
  return Boolean(activeDiseaseItem(target, id));
}
function activeDiseaseItem(target: FoundryActorDocument, id: string): FoundryItemDocument | undefined {
  return actorItems(target).find((value) => value.type === "disease" && value.system.diseaseId === id && value.system.state === "active");
}
function canonicalInjuryForItem(injury: FoundryItemDocument) {
  const canonicalEntryId = String(injury.system.canonicalEntryId ?? "");
  const entry = CANONICAL_INJURY_REGISTRY.find((value) => value.id === canonicalEntryId);
  if (!entry || entry.sourceStatus !== "resolved") throw new Error("CANONICAL_INJURY_REQUIRED");
  return entry;
}
async function validateModifierEvidence(
  command: Extract<MedicalCommand, { type: "medical.treatment.propose" }>,
  practitioner: FoundryActorDocument,
  env: MedicalCommandEnvironment,
) {
  const selected = new Set<string>();
  if (command.modifiers?.extraHands) selected.add("extraHands");
  if (command.modifiers?.trainedTeam) selected.add("trainedTeam");
  if (command.modifiers?.washed) selected.add("washed");
  if (command.modifiers?.sterile) selected.add("sterile");
  const evidence = structuredClone(command.modifierEvidence ?? []);
  if (new Set(evidence.map((entry) => entry.evidenceId)).size !== evidence.length) throw new Error("MEDICAL_EVIDENCE_ID_DUPLICATE");
  for (const modifier of selected) {
    if (!evidence.some((entry) => entry.modifier === modifier)) throw new Error(`MEDICAL_EVIDENCE_REQUIRED:${modifier}`);
  }
  if (evidence.some((entry) => !selected.has(entry.modifier))) throw new Error("MEDICAL_EVIDENCE_NOT_APPLICABLE");
  const user = env.user();
  const activeGm = user.isGM && env.activeGmId() === user.id;
  return await Promise.all(evidence.map(async (entry) => {
    const expectedPhase = entry.modifier === "washed" || entry.modifier === "sterile" ? "afterCare" : "surgery";
    if (entry.phase !== expectedPhase) throw new Error("MEDICAL_EVIDENCE_PHASE_MISMATCH");
    if (entry.type === "actor") {
      if (!entry.actorUuid || entry.actorUuid === practitioner.uuid) throw new Error("MEDICAL_HELPER_ACTOR_REQUIRED");
      if (!await env.resolveActor(entry.actorUuid)) throw new Error("MEDICAL_HELPER_ACTOR_NOT_FOUND");
    }
    if (entry.type === "item" && !entry.itemUuid) throw new Error("MEDICAL_EVIDENCE_ITEM_REQUIRED");
    if ((entry.type === "follower" || entry.type === "service") && !entry.recordId) throw new Error("MEDICAL_EVIDENCE_RECORD_REQUIRED");
    if ((entry.type === "scene" || entry.type === "journal") && !entry.referenceUuid) throw new Error("MEDICAL_EVIDENCE_REFERENCE_REQUIRED");
    if (entry.type === "gmAttestation" && !entry.note?.trim()) throw new Error("MEDICAL_EVIDENCE_NOTE_REQUIRED");
    const narrative = entry.modifier === "trainedTeam" || entry.modifier === "washed" || entry.modifier === "sterile"
      || entry.modifier === "extraHands" && entry.type !== "actor";
    const { confirmedByGmUserId: _confirmedByGmUserId, ...baseEvidence } = entry;
    return {
      ...baseEvidence,
      proposedByUserId: user.id,
      ...(narrative && activeGm ? { confirmedByGmUserId: user.id } : {}),
    };
  }));
}
function validateCareTool(conditionId: string, tool: FoundryItemDocument | undefined, intervalId?: string): void {
  if (!tool) return;
  if (tool.system.inventoryLocation === "stored" || Number(tool.system.quantity ?? 1) <= 0) {
    throw new Error("MEDICAL_TOOL_NOT_AVAILABLE");
  }
  const allowed: Record<string, string[]> = {
    aflame: ["trapping.waterskin"], bleed: ["trapping.bandages"], poison: ["trapping.leech-jar"],
    pain: ["trapping.rum-bottle"], stun: ["trapping.smelling-salts"], fatigue: ["trapping.switchel"],
  };
  const catalogId = String(tool.system.catalogId ?? "");
  if (!allowed[conditionId]?.includes(catalogId)) throw new Error("MEDICAL_TOOL_NOT_APPLICABLE");
  if (catalogId === "trapping.waterskin" && tool.system.medicalUse?.emptiedAt) throw new Error("WATERSKIN_ALREADY_EMPTY");
  if (catalogId === "trapping.switchel") {
    if (!intervalId?.trim()) throw new Error("SWITCHEL_DAY_ID_REQUIRED");
    if (tool.system.medicalUse?.intervalId === intervalId) throw new Error("SWITCHEL_ALREADY_USED_TODAY");
  }
}
function requireSurgeryTools(actor: FoundryActorDocument): FoundryItemDocument {
  const tool = actorItems(actor).find((value) =>
    value.type === "trapping" && value.system.catalogId === "trapping.surgery-tools"
    && value.system.inventoryLocation !== "stored"
    && Number(value.system.quantity ?? 1) > 0);
  if (!tool) throw new Error("SURGERY_TOOLS_REQUIRED");
  return tool;
}
async function breakSurgeryTools(actor: FoundryActorDocument, toolItemUuid?: string): Promise<{
  itemUuid: string; itemRevisionBefore: string; itemRevisionAfter: string;
  quantityBefore: number; quantityAfter: number; itemDeleted: boolean;
}> {
  const tool = actorItems(actor).find((value) =>
    value.type === "trapping" && value.system.catalogId === "trapping.surgery-tools"
    && value.system.inventoryLocation !== "stored"
    && Number(value.system.quantity ?? 1) > 0
    && (!toolItemUuid || value.uuid === toolItemUuid || value.id === toolItemUuid));
  if (!tool) throw new Error("SURGERY_TOOLS_REQUIRED");
  const quantity = Number(tool.system.quantity ?? 1);
  const revision = integer(tool.system.revision);
  if (quantity <= 1) await actor.deleteEmbeddedDocuments?.("Item", [tool.id]);
  else await tool.update({ "system.quantity": quantity - 1, "system.revision": integer(tool.system.revision) + 1 });
  return {
    itemUuid: tool.uuid, itemRevisionBefore: String(revision),
    itemRevisionAfter: quantity <= 1 ? `deleted:${revision + 1}` : String(revision + 1),
    quantityBefore: quantity, quantityAfter: Math.max(0, quantity - 1),
    itemDeleted: quantity <= 1,
  };
}

function requiredDisease(item: FoundryItemDocument): DiseaseDataV1 { const value = normalizeDiseaseData(item.system); if (!value) throw new Error("DISEASE_DATA_INVALID"); return value; }
async function requiredCheck(env: MedicalCommandEnvironment, uuid: string) { const value = await env.resolveCheckReceipt(uuid); if (!value) throw new Error("CHECK_RECEIPT_NOT_FOUND"); return value; }
function validateCheckSnapshot(
  check: { snapshot: Readonly<Record<string, unknown>> },
  actorUuid: string,
  purposes: readonly string[],
): void {
  const context = (check.snapshot as any)?.setup?.context ?? (check.snapshot as any)?.context;
  if (!context || context.actorUuid !== actorUuid) throw new Error("MEDICAL_CHECK_ACTOR_MISMATCH");
  if (!purposes.includes(String(context.purpose ?? ""))) throw new Error("MEDICAL_CHECK_PURPOSE_MISMATCH");
}
function checkOutcome(check: { hits: number; outcome?: string }, target: number): MedicalCheckOutcome {
  if (!Number.isInteger(check.hits)) throw new Error("CHECK_HITS_INVALID");
  const netHits = check.hits - target;
  return netHits > 0 ? "victory" : netHits === 0 ? "victoryAtCost" : "failure";
}
function checkSucceeded(check: { hits: number; outcome?: string }): boolean {
  if (check.outcome) return check.outcome === "success" || check.outcome === "critical";
  return check.hits >= 0;
}
async function actor(env: MedicalCommandEnvironment, uuid: string): Promise<FoundryActorDocument> { const value = await env.resolveActor(uuid); if (!value) throw new Error(`ACTOR_NOT_FOUND:${uuid}`); return value; }
function item(actor: FoundryActorDocument, uuid: string, type: string): FoundryItemDocument {
  const value = actorItems(actor).find((entry) => entry.uuid === uuid || entry.id === uuid);
  if (!value || value.type !== type) throw new Error(`${type.toUpperCase()}_NOT_FOUND`);
  return value;
}
function actorItems(actor: FoundryActorDocument): FoundryItemDocument[] { return [...actor.items].map((value) => (Array.isArray(value) ? value[1] : value) as FoundryItemDocument); }
function itemSource(item: FoundryItemDocument): Record<string, unknown> { return structuredClone((item as any).toObject?.() ?? { _id: item.id, name: item.name, type: item.type, system: item.system }); }
function requireOwner(actor: FoundryActorDocument, user: { id: string; isGM: boolean }): void { if (!user.isGM && !isOwner(actor, user)) throw new Error("ACTOR_PERMISSION_DENIED"); }
function isOwner(actor: FoundryActorDocument, user: { id: string; isGM: boolean }): boolean { return user.isGM || actor.testUserPermission?.(user as any, "OWNER") === true; }
function requirePatientConsent(actor: FoundryActorDocument, user: { id: string; isGM: boolean }, consent?: string): void {
  if (user.isGM || isOwner(actor, user)) return;
  if (!consent || actor.testUserPermission?.({ id: consent } as any, "OWNER") !== true) throw new Error("PATIENT_CONSENT_REQUIRED");
}
function requireParticipant(actor: FoundryActorDocument, treatment: MedicalTreatmentCaseV1, user: { id: string; isGM: boolean }): void { if (!user.isGM && !isOwner(actor, user) && treatment.proposedByUserId !== user.id) throw new Error("MEDICAL_CASE_PERMISSION_DENIED"); }
function requireGm(env: MedicalCommandEnvironment): void { const user = env.user(); if (!user.isGM || env.activeGmId() !== user.id) throw new Error("ACTIVE_GM_REQUIRED"); }
function requireCase(values: readonly MedicalTreatmentCaseV1[], id: string): MedicalTreatmentCaseV1 { const value = values.find((entry) => entry.caseId === id); if (!value) throw new Error("MEDICAL_CASE_NOT_FOUND"); return value; }
function replaceCase(values: readonly MedicalTreatmentCaseV1[], next: MedicalTreatmentCaseV1): MedicalTreatmentCaseV1[] { return [...values.filter((value) => value.caseId !== next.caseId), next]; }
function condition(actor: FoundryActorDocument, id: string): number {
  const projected = integer((actor.system.conditions ?? []).find((entry: any) => entry.id === id)?.rating);
  if (projected > 0) return projected;
  if (id !== "infect") return 0;
  return readActorEffectState(actor).manualContributions.reduce((total, contribution) => {
    const definition = contribution.effect?.definition as any;
    return contribution.lifecycle === "active"
      && definition?.type === "ratedCondition"
      && definition.conditionId === "infect"
      ? total + integer(definition.rating)
      : total;
  }, 0);
}
function documentRevision(actor: FoundryActorDocument, key: "effects" | "inventory"): number {
  return integer((actor.system as any)[key]?.revision);
}
function reversibleConditionCapacity(
  actor: FoundryActorDocument, id: string, selectedId?: string, excludeLingering = false,
): number {
  const state = readActorEffectState(actor);
  const contributions = [...injuryContributions(actor), ...state.manualContributions];
  const matches = contributions.filter((entry) => {
    if (entry.lifecycle !== "active" || entry.effect.definition.type !== "ratedCondition" || entry.effect.definition.conditionId !== id) return false;
    if (entry.sourceType === "manual" && entry.manualSource?.reversible !== true) return false;
    if (excludeLingering && isLingeringContribution(entry)) return false;
    return true;
  });
  if (selectedId && !matches.some((entry) => entry.id === selectedId)) throw new Error("MEDICAL_SOURCE_NOT_REVERSIBLE");
  return matches.reduce((sum, entry) => {
    const spent = state.manualContributions
      .filter((offset) => offset.lifecycle === "active" && offset.reason === `medical-source:${entry.id}`
        && offset.effect.definition.type === "conditionAdjustment")
      .reduce((total, offset) => total + Math.max(0, -Number((offset.effect.definition as any).delta ?? 0)), 0);
    return sum + Math.max(0, integer((entry.effect.definition as any).rating) - spent);
  }, 0);
}

function allocateConditionReduction(
  actor: FoundryActorDocument, state: ReturnType<typeof readActorEffectState>,
  conditionId: string, amount: number, selectedId?: string, excludeLingering = false,
): { sourceId: string; amount: number }[] {
  const sources = [...state.manualContributions, ...injuryContributions(actor)]
    .filter((entry) => entry.lifecycle === "active"
      && entry.effect.definition.type === "ratedCondition"
      && entry.effect.definition.conditionId === conditionId
      && (entry.sourceType !== "manual" || entry.manualSource?.reversible === true)
      && (!excludeLingering || !isLingeringContribution(entry)))
    .sort((left, right) => {
      const leftSelected = left.id === selectedId ? 0 : 1;
      const rightSelected = right.id === selectedId ? 0 : 1;
      const leftManual = left.sourceType === "manual" ? 0 : 1;
      const rightManual = right.sourceType === "manual" ? 0 : 1;
      return leftSelected - rightSelected || leftManual - rightManual
        || Number(left.occurredAt ?? 0) - Number(right.occurredAt ?? 0) || left.id.localeCompare(right.id);
    });
  if (selectedId && !sources.some((entry) => entry.id === selectedId)) throw new Error("MEDICAL_SOURCE_NOT_REVERSIBLE");
  let remaining = amount;
  const allocations: { sourceId: string; amount: number }[] = [];
  for (const source of sources) {
    const spent = state.manualContributions
      .filter((offset) => offset.lifecycle === "active" && offset.reason === `medical-source:${source.id}`
        && offset.effect.definition.type === "conditionAdjustment")
      .reduce((sum, offset) => sum + Math.max(0, -Number((offset.effect.definition as any).delta ?? 0)), 0);
    const available = Math.max(0, integer((source.effect.definition as any).rating) - spent);
    const used = Math.min(remaining, available);
    if (used) allocations.push({ sourceId: source.id, amount: used });
    remaining -= used;
    if (!remaining) break;
  }
  return allocations;
}

function deactivateMedicalOffsets(state: ReturnType<typeof readActorEffectState>, sourceIds: readonly string[]): void {
  const sources = new Set(sourceIds.map((id) => `medical-source:${id}`));
  for (const contribution of state.manualContributions) {
    if (contribution.lifecycle === "active" && contribution.reason && sources.has(contribution.reason)) contribution.lifecycle = "inactive";
  }
}
function isLingeringContribution(entry: any): boolean {
  return /lingering|disease:/iu.test(`${entry.id} ${entry.manualSource?.label ?? ""} ${entry.reason ?? ""}`);
}
function integer(value: unknown): number { const number = Number(value); return Number.isSafeInteger(number) && number >= 0 ? number : 0; }
function stableHash(value: unknown): string { return JSON.stringify(sort(value)); }
function sort(value: any): any { if (Array.isArray(value)) return value.map(sort); if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sort(value[key])])); return value; }
function asEvent(value: MedicalEventV1): WitchIronEvent { return freeze({ id: value.eventId, type: value.type, timestamp: value.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: value.revisionAfter, actingUserId: value.actingUserId, payload: value.payload }); }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
