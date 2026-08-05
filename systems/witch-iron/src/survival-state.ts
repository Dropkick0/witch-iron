import type { ActorNeedStateV1, ActorSurvivalStateV1, NeedId, NeedStageDefinitionV1, NeedTrackingMode } from "@witch-iron/contracts";
import { NEED_STAGE_REGISTRY } from "@witch-iron/rules";

const NEED_IDS: readonly NeedId[] = ["air", "water", "food", "sleep", "light"];

export function defaultSurvivalState(actorUuid: string, actorType: string, anchoredAt: number): ActorSurvivalStateV1 {
  const descendant = actorType === "descendant";
  return {
    schemaVersion: 1, revision: 0, actorUuid, anchoredAt,
    needs: Object.fromEntries(NEED_IDS.map((needId) => {
      const mode = descendant && ["water", "food", "sleep"].includes(needId) ? "active" : "exempt";
      return [needId, { ...defaultNeedState(needId, mode), ...(mode === "active" ? { deprivationStartedAt: anchoredAt, lastFulfilledAt: anchoredAt } : {}) }];
    })) as Record<NeedId, ActorNeedStateV1>,
    events: [], receipts: [], resolutionRecords: [], migrationWarnings: [],
  };
}

export function normalizeSurvivalState(value: unknown, actorUuid: string, actorType: string, anchoredAt: number): ActorSurvivalStateV1 {
  const fallback = defaultSurvivalState(actorUuid, actorType, anchoredAt);
  if (!value || typeof value !== "object") return fallback;
  const raw = structuredClone(value) as Partial<ActorSurvivalStateV1>;
  if (raw.schemaVersion !== 1 || !Number.isInteger(raw.revision) || Number(raw.revision) < 0) return { ...fallback, migrationWarnings: ["Legacy survival state was invalid and remains unconfigured."] };
  const needs = {} as Record<NeedId, ActorNeedStateV1>;
  for (const needId of NEED_IDS) needs[needId] = normalizeNeed(raw.needs?.[needId], fallback.needs[needId]);
  return {
    schemaVersion: 1, revision: Number(raw.revision), actorUuid, anchoredAt: nonNegative(raw.anchoredAt, anchoredAt), needs,
    events: Array.isArray(raw.events) ? raw.events : [], receipts: Array.isArray(raw.receipts) ? raw.receipts : [],
    resolutionRecords: Array.isArray(raw.resolutionRecords) ? raw.resolutionRecords : [],
    migrationWarnings: Array.isArray(raw.migrationWarnings) ? raw.migrationWarnings.filter((entry): entry is string => typeof entry === "string") : [],
  };
}

export function needStageAt(state: ActorNeedStateV1, at: number): NeedStageDefinitionV1 | undefined {
  if (state.trackingMode !== "active" || state.deprivationStartedAt === undefined || at < state.deprivationStartedAt) return undefined;
  const elapsed = at - state.deprivationStartedAt;
  return [...NEED_STAGE_REGISTRY].filter((entry) => entry.needId === state.needId && entry.thresholdSeconds <= elapsed).sort((a, b) => b.rank - a.rank)[0];
}

export function reconcileNeedStages(state: ActorSurvivalStateV1, at: number): readonly NeedStageDefinitionV1[] {
  return NEED_IDS.flatMap((needId) => {
    const need = state.needs[needId]; const stage = needStageAt(need, at);
    if (!stage || need.appliedStageIds.includes(stage.id)) return [];
    return NEED_STAGE_REGISTRY.filter((entry) => entry.needId === needId && entry.rank <= stage.rank && !need.appliedStageIds.includes(entry.id));
  });
}

/**
 * Needs are advanced deliberately by play, never by elapsed World Time.  The
 * legacy timestamp fields remain readable so existing 1.8.0 drafts migrate
 * without data loss, but they are not consulted by this operation.
 */
export function advanceNeedStage(state: ActorSurvivalStateV1, needId: NeedId): { state: ActorSurvivalStateV1; stage: NeedStageDefinitionV1 } {
  const next = structuredClone(state);
  const need = next.needs[needId];
  const rank = need.currentStage + 1;
  if (rank > 3) throw new Error("NEED_ALREADY_AT_MAXIMUM_STAGE");
  const stage = NEED_STAGE_REGISTRY.find((entry) => entry.needId === needId && entry.rank === rank);
  if (!stage) throw new Error("NEED_STAGE_NOT_FOUND");
  need.currentStage = rank as 1 | 2 | 3;
  if (stage.consequence.kind === "choice") need.pendingChoiceId = stage.id;
  else if (!need.appliedStageIds.includes(stage.id)) need.appliedStageIds.push(stage.id);
  delete need.deprivationStartedAt;
  delete need.exposureId;
  next.revision += 1;
  return { state: next, stage };
}

export function setNeedTracking(state: ActorSurvivalStateV1, needId: NeedId, mode: NeedTrackingMode, at: number): ActorSurvivalStateV1 {
  const next = structuredClone(state); const need = next.needs[needId]; need.trackingMode = mode;
  if (mode === "active" && need.deprivationStartedAt === undefined) need.deprivationStartedAt = at;
  if (mode !== "active") delete need.deprivationStartedAt;
  next.revision += 1; return next;
}

export function fulfillNeed(state: ActorSurvivalStateV1, needId: NeedId, at: number): ActorSurvivalStateV1 {
  const next = structuredClone(state); const need = next.needs[needId]; need.lastFulfilledAt = at; need.currentStage = 0; need.appliedStageIds = []; delete need.pendingChoiceId; delete need.exposureId; delete need.lockedReduction; delete need.forcedCommitment;
  delete need.deprivationStartedAt;
  next.revision += 1; return next;
}

export function beginNeedExposure(state: ActorSurvivalStateV1, needId: "air" | "light", exposureId: string, at: number): ActorSurvivalStateV1 {
  if (!exposureId.trim()) throw new Error("A stable exposure ID is required.");
  const next = structuredClone(state); const need = next.needs[needId]; need.trackingMode = "active"; need.exposureId = exposureId; need.deprivationStartedAt = at; need.currentStage = 0; next.revision += 1; return next;
}

export function endNeedExposure(state: ActorSurvivalStateV1, needId: "air" | "light", exposureId: string, at: number): ActorSurvivalStateV1 {
  const current = state.needs[needId]; if (current.exposureId !== exposureId) throw new Error("NEED_EXPOSURE_ID_MISMATCH");
  const next = fulfillNeed(state, needId, at); next.needs[needId].trackingMode = "exempt"; return next;
}

function defaultNeedState(needId: NeedId, trackingMode: NeedTrackingMode): ActorNeedStateV1 { return { needId, trackingMode, currentStage: 0, appliedStageIds: [] }; }
function normalizeNeed(value: ActorNeedStateV1 | undefined, fallback: ActorNeedStateV1): ActorNeedStateV1 {
  if (!value || value.needId !== fallback.needId || !["active", "suspended", "exempt"].includes(value.trackingMode)) return structuredClone(fallback);
  return { needId: fallback.needId, trackingMode: value.trackingMode, currentStage: [0, 1, 2, 3].includes(value.currentStage) ? value.currentStage : 0, appliedStageIds: Array.isArray(value.appliedStageIds) ? value.appliedStageIds.filter((id) => NEED_STAGE_REGISTRY.some((entry) => entry.id === id && entry.needId === fallback.needId)) : [],
    ...(Number.isSafeInteger(value.deprivationStartedAt) && Number(value.deprivationStartedAt) >= 0 ? { deprivationStartedAt: Number(value.deprivationStartedAt) } : {}), ...(Number.isSafeInteger(value.lastFulfilledAt) && Number(value.lastFulfilledAt) >= 0 ? { lastFulfilledAt: Number(value.lastFulfilledAt) } : {}),
    ...(typeof value.exposureId === "string" && value.exposureId ? { exposureId: value.exposureId } : {}), ...(typeof value.pendingChoiceId === "string" && value.pendingChoiceId ? { pendingChoiceId: value.pendingChoiceId } : {}),
    ...(typeof value.dangerousPlace === "boolean" ? { dangerousPlace: value.dangerousPlace } : {}), ...(typeof value.sourceMode === "string" ? { sourceMode: value.sourceMode } : {}), ...(typeof value.lockedReduction === "boolean" ? { lockedReduction: value.lockedReduction } : {}),
    ...(validCommitment(value.forcedCommitment) ? { forcedCommitment: structuredClone(value.forcedCommitment) } : {}) };
}
function validCommitment(value: ActorNeedStateV1["forcedCommitment"]): boolean { return Boolean(value && ["sleep", "hide"].includes(value.kind) && Number.isSafeInteger(value.startedAt) && value.startedAt >= 0 && [43_200, 172_800].includes(value.requiredSeconds) && (value.completedAt === undefined || (Number.isSafeInteger(value.completedAt) && value.completedAt >= value.startedAt))); }
function nonNegative(value: unknown, fallback: number): number { return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : fallback; }
