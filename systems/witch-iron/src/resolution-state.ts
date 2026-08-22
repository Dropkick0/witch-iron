import {
  RESOLUTION_CHANGE_REASON_CODES,
  RESOLUTION_RECORD_SCHEMA_VERSION,
  WORLD_RESOLUTION_KINDS,
  type ResolutionDomain,
  type ResolutionIndexLocatorV1,
  type ResolutionIndexStateV1,
  type ResolutionInputSnapshotV1,
  type ResolutionInverseEligibilityV1,
  type ResolutionOutputSnapshotV1,
  type ResolutionRecordV1,
} from "@witch-iron/contracts";
import { stableRuleDigest } from "@witch-iron/rules";

export const RESOLUTION_INDEX_SETTING = "resolutionIndex";
export const RESOLUTION_MESSAGE_FLAG = "resolution";

export function emptyResolutionIndex(): ResolutionIndexStateV1 {
  return freeze({ schemaVersion: 1, revision: 0, locators: [] });
}

export function normalizeResolutionIndex(value: unknown): ResolutionIndexStateV1 {
  if (!value || typeof value !== "object" || (value as { schemaVersion?: unknown }).schemaVersion !== 1) return emptyResolutionIndex();
  const source = value as ResolutionIndexStateV1;
  if (!Number.isSafeInteger(source.revision) || source.revision < 0 || !Array.isArray(source.locators)
    || source.locators.length > 4096 || new Set(source.locators.map((entry) => entry.resolutionId)).size !== source.locators.length) {
    return emptyResolutionIndex();
  }
  for (const locator of source.locators) validateLocator(locator);
  return freeze(structuredClone(source));
}

export function registerResolutionState(): void {
  game.settings.register("witch-iron", RESOLUTION_INDEX_SETTING, {
    name: "Witch Iron Resolution Index", scope: "world", config: false,
    type: Object, default: emptyResolutionIndex(),
  });
}

export function validateResolutionRecord(value: unknown): ResolutionRecordV1 {
  if (!value || typeof value !== "object") throw new Error("RESOLUTION_RECORD_INVALID");
  const record = structuredClone(value as ResolutionRecordV1);
  if (record.schemaVersion !== RESOLUTION_RECORD_SCHEMA_VERSION) throw new Error("RESOLUTION_SCHEMA_INVALID");
  boundedId(record.resolutionId); boundedId(record.commandId);
  if (!Number.isSafeInteger(record.revision) || record.revision < 0) throw new Error("RESOLUTION_REVISION_INVALID");
  if (!["check", "combat", "medical", "inventory", "effects", "world"].includes(record.domain)) throw new Error("RESOLUTION_DOMAIN_INVALID");
  if (!["prepared", "provisional", "completed", "compensated", "needsRecovery", "inverted", "superseded"].includes(record.status)) throw new Error("RESOLUTION_STATUS_INVALID");
  for (const numeric of [record.createdAt, record.updatedAt]) if (!Number.isSafeInteger(numeric) || numeric < 0) throw new Error("RESOLUTION_TIME_INVALID");
  validateIds(record.actorUuids); validateIds(record.itemUuids); validateIds(record.eventIds);
  validateIds(record.receiptIds); validateIds(record.committedCostReceiptIds);
  validateIds(record.appliedConsequenceReceiptIds);
  if (record.links.length > 64) throw new Error("RESOLUTION_LINKS_INVALID");
  for (const link of record.links) {
    boundedId(link.resolutionId);
    if (!["originated", "consumed", "committedCost", "declaredConsequence", "appliedConsequence",
      "compensated", "recovered", "inverted", "amended", "corrected", "superseded"].includes(link.relation)) throw new Error("RESOLUTION_LINK_INVALID");
  }
  if (record.note !== undefined) plain(record.note, 500);
  validateSnapshot(record.domain, record.inputSnapshot, "input");
  if (record.outputSnapshot) validateSnapshot(record.domain, record.outputSnapshot, "output");
  const commandPrefixByDomain: Record<ResolutionDomain, readonly string[]> = {
    check: ["check.", "combat.", "mob."], combat: ["combat.", "mob."], medical: ["medical."],
    inventory: ["inventory.", "medical."], effects: ["effect.", "condition.", "injury.", "medical."],
    world: ["campaign.time.", "worldTime.", "needs.", "travel.", "terrain.", "storm.", "season."],
  };
  const crossDomainResolutionCommands = ["resolution.amend", "resolution.correct"];
  if (!crossDomainResolutionCommands.includes(record.commandType)
    && !commandPrefixByDomain[record.domain].some((prefix) => record.commandType.startsWith(prefix))) {
    throw new Error("RESOLUTION_COMMAND_DOMAIN_MISMATCH");
  }
  return freeze(record);
}

export function validateSnapshot(
  domain: ResolutionDomain,
  value: ResolutionInputSnapshotV1 | ResolutionOutputSnapshotV1,
  direction: "input" | "output",
): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("RESOLUTION_SNAPSHOT_INVALID");
  const kindByDomain = { check: ["check"], combat: ["combat"], medical: ["medical"], inventory: ["inventoryCost"], effects: ["effectConsequence"], world: WORLD_RESOLUTION_KINDS } as const;
  if (!(kindByDomain[domain] as readonly string[]).includes(value.kind)) throw new Error("RESOLUTION_SNAPSHOT_DOMAIN_MISMATCH");
  const allowed = SNAPSHOT_KEYS[`${domain}:${direction}`];
  if (!allowed) throw new Error("RESOLUTION_SNAPSHOT_INVALID");
  for (const key of Object.keys(value)) if (!allowed.has(key)) throw new Error(`RESOLUTION_SNAPSHOT_FIELD_INVALID:${key}`);
  rejectUnsafe(value);
  for (const entry of Object.values(value)) {
    if (typeof entry === "string" && entry.length > 255) throw new Error("RESOLUTION_SNAPSHOT_STRING_INVALID");
    if (Array.isArray(entry)) {
      if (entry.length > 64 || new Set(entry.filter((part) => typeof part === "string")).size !== entry.length) throw new Error("RESOLUTION_SNAPSHOT_ARRAY_INVALID");
    }
    if (typeof entry === "number" && !Number.isFinite(entry)) throw new Error("RESOLUTION_SNAPSHOT_NUMBER_INVALID");
  }
  validateTypedSnapshot(value, direction);
}

function validateTypedSnapshot(
  value: ResolutionInputSnapshotV1 | ResolutionOutputSnapshotV1,
  direction: "input" | "output",
): void {
  const record = value as unknown as Record<string, unknown>;
  if (value.kind === "check" && direction === "input") {
    boundedId(record.actorUuid); boundedId(record.actionId); boundedId(record.previewId); boundedId(record.contextDigest);
    if (record.statId !== undefined) boundedId(record.statId);
    if (record.skillContextId !== undefined && !["navigation", "hardship", "research", "trade", "imbibe"].includes(String(record.skillContextId))) throw new Error("RESOLUTION_CHECK_SKILL_CONTEXT_INVALID");
    validateIds(record.selectedIds as readonly string[]);
    if (!["system", "manual"].includes(String(record.originalRollIntent))
      || typeof record.reverse !== "boolean") throw new Error("RESOLUTION_CHECK_INPUT_INVALID");
    boundedInteger(record.luckModifier, -100, 100);
  } else if (value.kind === "check") {
    boundedInteger(record.target, 0, 200); boundedInteger(record.modifiedTarget, 0, 200);
    boundedInteger(record.originalRoll, 1, 100); boundedInteger(record.roll, 1, 100);
    // Natural Hits use the rolled tens digit. The ordinary percentile range is
    // therefore -10..+10; Critical/Fumble establish a floor/ceiling of 6, not
    // an absolute clamp to six Hits. In particular, 00 against a 0% target is
    // a valid -10-Hit Fumble and must remain persistable.
    boundedInteger(record.naturalHits, -10, 10); boundedInteger(record.hits, -106, 106);
    if (typeof record.reversed !== "boolean"
      || !["success", "failure", "critical", "fumble"].includes(String(record.outcome))) {
      throw new Error("RESOLUTION_CHECK_OUTPUT_INVALID");
    }
    boundedId(record.evaluationId);
  } else if (value.kind === "combat") {
    if (direction === "input") {
      boundedId(record.workflowId);
      boundedInteger(record.workflowRevision, 0, Number.MAX_SAFE_INTEGER);
      boundedId(record.actingAttackerActorUuid); boundedId(record.actingDefenderActorUuid);
      boundedId(record.attackCheckResolutionId);
      optionalId(record.responseCheckResolutionId); optionalId(record.protectionEvaluationId);
    } else {
      boundedInteger(record.availableHits, -106, 106);
      if (typeof record.blockedByCover !== "boolean") throw new Error("RESOLUTION_COMBAT_OUTPUT_INVALID");
      optionalInteger(record.finalDamage, 0, 1_000);
      if (record.severity !== undefined
        && !["deflected", "minor", "major", "severe"].includes(String(record.severity))) {
        throw new Error("RESOLUTION_COMBAT_SEVERITY_INVALID");
      }
      optionalId(record.injuryItemUuid);
    }
  } else if (value.kind === "medical") {
    boundedId(record.caseId); boundedId(record.phase);
    if (direction === "input") {
      boundedId(record.patientActorUuid); boundedId(record.practitionerActorUuid);
      boundedId(record.injuryItemUuid); boundedId(record.checkResolutionId);
      optionalId(record.procedureId); validateIds(record.commitmentIds as readonly string[]);
    } else {
      boundedInteger(record.targetHits, 0, 100); optionalInteger(record.netHits, -106, 106);
      optionalId(record.outcome); optionalId(record.failure); optionalId(record.createdDiseaseItemUuid);
      validateIds(record.committedCostResolutionIds as readonly string[]);
    }
  } else if (value.kind === "inventoryCost") {
    boundedId(record.itemUuid);
    if (direction === "input") {
      boundedId(record.actorUuid); boundedId(record.itemRevision); boundedId(record.costId); boundedId(record.owningResolutionId);
      if (record.quantity !== 1) throw new Error("RESOLUTION_INVENTORY_INPUT_INVALID");
    } else {
      boundedInteger(record.quantityBefore, 1, 1_000_000); boundedInteger(record.quantityAfter, 0, 1_000_000);
      if (typeof record.itemDeleted !== "boolean") throw new Error("RESOLUTION_INVENTORY_OUTPUT_INVALID");
      boundedId(record.inventoryRevisionAfter);
    }
  } else if (value.kind === "effectConsequence") {
    boundedId(record.actorUuid);
    if (direction === "input") {
      boundedId(record.effectRevision); boundedId(record.consequenceId); boundedId(record.owningEvaluationId);
      if (record.conditionId !== "helpless" || record.minimumRating !== 1) throw new Error("RESOLUTION_EFFECT_INPUT_INVALID");
    } else {
      boundedId(record.contributionId); boundedId(record.effectRevisionAfter);
      if (!["created", "retained", "removed"].includes(String(record.action))) throw new Error("RESOLUTION_EFFECT_OUTPUT_INVALID");
    }
  } else if ((WORLD_RESOLUTION_KINDS as readonly string[]).includes(value.kind)) {
    if (direction === "input") {
      boundedId(record.operation); boundedId(record.stateId);
      boundedInteger(record.expectedRevision, 0, Number.MAX_SAFE_INTEGER);
      validateIds(record.actorUuids as readonly string[]);
      validateIds(record.providerResolutionIds as readonly string[]);
    } else {
      boundedInteger(record.stateRevision, 0, Number.MAX_SAFE_INTEGER);
      boundedId(record.status); boundedId(record.resultCode);
      validateIds(record.randomRollReceiptIds as readonly string[]);
      validateIds(record.relatedResolutionIds as readonly string[]);
    }
  }
}

export async function appendResolutionLocator(
  locator: ResolutionIndexLocatorV1,
  expectedRevision: number,
  read: () => unknown,
  write: (state: ResolutionIndexStateV1) => Promise<void>,
): Promise<ResolutionIndexStateV1> {
  validateLocator(locator);
  const current = normalizeResolutionIndex(read());
  if (current.revision !== expectedRevision) throw new Error("RESOLUTION_INDEX_STALE");
  if (current.locators.some((entry) => entry.resolutionId === locator.resolutionId)) throw new Error("RESOLUTION_INDEX_DUPLICATE");
  const next = freeze({
    schemaVersion: 1 as const, revision: current.revision + 1,
    locators: [...current.locators, structuredClone(locator)].slice(-4096),
  });
  await write(next);
  return next;
}

export function projectResolutionRecord(
  value: ResolutionRecordV1,
  viewer: { id: string; isGM: boolean },
  visibleActorUuids: ReadonlySet<string>,
  hiddenSituationalGrantIds: ReadonlySet<string> = new Set(),
): Readonly<ResolutionRecordV1> | undefined {
  const record = validateResolutionRecord(value);
  if (!viewer.isGM && !record.actorUuids.some((uuid) => visibleActorUuids.has(uuid))) return undefined;
  const projected = structuredClone(record);
  if (!viewer.isGM) {
    delete projected.note;
    delete projected.representedUserId;
    projected.links = projected.links.map(({ relation, resolutionId }) => ({ relation, resolutionId }));
    if (projected.evaluation) {
      (projected.evaluation as any).traces = projected.evaluation.traces.filter((trace) =>
        trace.source.kind === "invalid" || trace.source.role !== "situationalGrant"
        || trace.source.actorUuid === undefined || visibleActorUuids.has(trace.source.actorUuid));
      for (const trace of projected.evaluation.traces) {
        if (trace.source.role !== "situationalGrant") continue;
        const hidden = [...hiddenSituationalGrantIds].some((grantId) =>
          String(trace.source.stableSourceId).startsWith(`${grantId}:`)
          || String(trace.source.sourceInstanceId).includes(grantId));
        if (!hidden) continue;
        const source = trace.source as {
          sourceInstanceId: string; stableSourceId: string; sourceRevision: string; label: string;
        };
        source.sourceInstanceId = `hidden-grant-${stableRuleDigest(source.sourceInstanceId)}`;
        source.stableSourceId = `hidden-grant-${stableRuleDigest(source.stableSourceId)}`;
        source.sourceRevision = "hidden";
        source.label = "GM situational modifier";
      }
    }
  }
  return freeze(projected);
}

export function inverseEligibility(
  record: ResolutionRecordV1,
  runtime: {
    currentEffectRevision?: string;
    activeContributionIds?: readonly string[];
    dependentResolutionIds?: readonly string[];
    supersedingResolutionIds?: readonly string[];
  } = {},
): Readonly<ResolutionInverseEligibilityV1> {
  if (record.status !== "completed") {
    const reasonCode = record.status === "inverted" ? "alreadyInverted"
      : record.status === "superseded" ? "alreadySuperseded" : "notCompleted";
    return freeze({ eligible: false, reasonCode, blockingResolutionIds: [] });
  }
  if (runtime.supersedingResolutionIds?.length) {
    return freeze({
      eligible: false, reasonCode: "alreadySuperseded",
      blockingResolutionIds: [...runtime.supersedingResolutionIds],
    });
  }
  if (record.outputSnapshot?.kind === "check") return freeze({ eligible: false, reasonCode: "randomnessNotReversible", blockingResolutionIds: [] });
  if (record.domain === "effects"
    && record.inputSnapshot.kind === "effectConsequence"
    && record.outputSnapshot?.kind === "effectConsequence"
    && record.inputSnapshot.conditionId === "helpless"
    && record.outputSnapshot.action === "created"
    && record.outputSnapshot.contributionId === `derived:pain:helpless:${record.inputSnapshot.actorUuid}`
    && record.appliedConsequenceReceiptIds.length === 1) {
    if (runtime.currentEffectRevision !== undefined
      && runtime.currentEffectRevision !== record.outputSnapshot.effectRevisionAfter) {
      return freeze({ eligible: false, reasonCode: "sourceRevisionConflict", blockingResolutionIds: [] });
    }
    if (runtime.activeContributionIds
      && !runtime.activeContributionIds.includes(record.outputSnapshot.contributionId)) {
      return freeze({ eligible: false, reasonCode: "sourceRevisionConflict", blockingResolutionIds: [] });
    }
    if (runtime.dependentResolutionIds?.length) {
      return freeze({
        eligible: false, reasonCode: "dependentResolution",
        blockingResolutionIds: [...runtime.dependentResolutionIds],
      });
    }
    return freeze({
      eligible: true,
      inversePlanId: `effect-contribution-remove:${record.resolutionId}`,
      commandTypes: ["effect.contribution.remove"],
    });
  }
  if (record.committedCostReceiptIds.length) return freeze({ eligible: false, reasonCode: "costNotReversible", blockingResolutionIds: [] });
  if (record.appliedConsequenceReceiptIds.length) return freeze({ eligible: false, reasonCode: "consequenceNotReversible", blockingResolutionIds: [] });
  return freeze({ eligible: false, reasonCode: "noRegisteredInverse", blockingResolutionIds: [] });
}

export function validateResolutionChangeReason(value: unknown): void {
  if (!RESOLUTION_CHANGE_REASON_CODES.includes(value as never)) throw new Error("RESOLUTION_REASON_INVALID");
}

function validateLocator(locator: ResolutionIndexLocatorV1): void {
  boundedId(locator.resolutionId); boundedId(locator.documentUuid);
  if (!["check", "combat", "medical", "inventory", "effects", "world"].includes(locator.domain)) throw new Error("RESOLUTION_LOCATOR_DOMAIN_INVALID");
  if (!["flags.witch-iron.resolution", "system.combatWorkflow", "medical.treatmentCase", "system.inventoryReceipt", "system.effectReceipt", "campaign.worldResolution"].includes(locator.recordPath)) throw new Error("RESOLUTION_LOCATOR_PATH_INVALID");
  validateIds(locator.actorUuids);
  if (locator.links.length > 64) throw new Error("RESOLUTION_LOCATOR_LINKS_INVALID");
}
function validateIds(values: readonly string[]): void {
  if (!Array.isArray(values) || values.length > 64 || new Set(values).size !== values.length) throw new Error("RESOLUTION_IDS_INVALID");
  for (const value of values) boundedId(value);
}
function boundedId(value: unknown): asserts value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 255 || /[<>\s]/.test(value)) throw new Error("RESOLUTION_ID_INVALID");
}
function optionalId(value: unknown): void {
  if (value !== undefined) boundedId(value);
}
function boundedInteger(value: unknown, minimum: number, maximum: number): void {
  if (!Number.isSafeInteger(value) || Number(value) < minimum || Number(value) > maximum) {
    throw new Error("RESOLUTION_SNAPSHOT_NUMBER_INVALID");
  }
}
function optionalInteger(value: unknown, minimum: number, maximum: number): void {
  if (value !== undefined) boundedInteger(value, minimum, maximum);
}
function plain(value: string, maximum: number): void {
  if (value.length < 1 || value.length > maximum || /[<>]/.test(value)) throw new Error("RESOLUTION_NOTE_INVALID");
}
function rejectUnsafe(value: object): void {
  const text = JSON.stringify(value);
  if (/<[^>]+>|\"flags\"|\"commandHash\"|\"recoverySnapshot\"|data:|base64/i.test(text)) throw new Error("RESOLUTION_SNAPSHOT_UNSAFE");
}

const SNAPSHOT_KEYS: Readonly<Record<string, ReadonlySet<string>>> = {
  "check:input": new Set(["kind", "actorUuid", "actionId", "statId", "skillContextId", "previewId", "contextDigest", "selectedIds", "originalRollIntent", "reverse", "luckModifier"]),
  "check:output": new Set(["kind", "target", "modifiedTarget", "originalRoll", "roll", "reversed", "naturalHits", "hits", "outcome", "evaluationId"]),
  "combat:input": new Set(["kind", "workflowId", "workflowRevision", "actingAttackerActorUuid", "actingDefenderActorUuid", "attackCheckResolutionId", "responseCheckResolutionId", "protectionEvaluationId", "finalLocation"]),
  "combat:output": new Set(["kind", "status", "availableHits", "finalLocation", "finalDamage", "severity", "injuryItemUuid", "blockedByCover"]),
  "medical:input": new Set(["kind", "caseId", "phase", "patientActorUuid", "practitionerActorUuid", "injuryItemUuid", "procedureId", "checkResolutionId", "commitmentIds"]),
  "medical:output": new Set(["kind", "caseId", "phase", "outcome", "targetHits", "netHits", "failure", "createdDiseaseItemUuid", "committedCostResolutionIds"]),
  "inventory:input": new Set(["kind", "actorUuid", "itemUuid", "itemRevision", "costId", "owningResolutionId", "quantity"]),
  "inventory:output": new Set(["kind", "itemUuid", "quantityBefore", "quantityAfter", "itemDeleted", "inventoryRevisionAfter"]),
  "effects:input": new Set(["kind", "actorUuid", "effectRevision", "consequenceId", "owningEvaluationId", "conditionId", "minimumRating"]),
  "effects:output": new Set(["kind", "actorUuid", "contributionId", "action", "effectRevisionAfter"]),
  "world:input": new Set(["kind", "operation", "stateId", "expectedRevision", "actorUuids", "providerResolutionIds"]),
  "world:output": new Set(["kind", "stateRevision", "status", "resultCode", "randomRollReceiptIds", "relatedResolutionIds"]),
};

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
