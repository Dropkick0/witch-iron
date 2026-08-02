import {
  COMBAT_WORKFLOW_SCHEMA_VERSION,
  type AreaCenterSnapshotV1,
  type CheckResult,
  type CombatDefenderBranchV4,
  type CombatExchangeReceiptV4,
  type CombatParticipant,
  type CombatSharedCostStateV4,
  type CombatTargetPolicySnapshotV1,
  type CombatWorkflowRecord,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import { resolveAreaDamageBasis, resolveQuarrel, stableRuleDigest } from "@witch-iron/rules";

export interface AreaTokenCandidateV1 {
  tokenUuid: string;
  tokenName: string;
  actorUuid: string;
  actorName: string;
  hidden: boolean;
  actorKind: "individual" | "mob";
  minimumDistanceFeet: number;
}

export interface AreaDiscoveryRequestV1 {
  center: AreaCenterSnapshotV1;
  radiusFeet: number;
  candidates: readonly AreaTokenCandidateV1[];
  viewerIsGM: boolean;
}

export interface CombatExchangeViewerV1 {
  userId: string;
  isGM: boolean;
  ownsActor(actorUuid: string): boolean;
  canObserveToken(tokenUuid: string): boolean;
}

export function discoverAreaTargets(request: AreaDiscoveryRequestV1): readonly AreaTokenCandidateV1[] {
  if (!Number.isFinite(request.radiusFeet) || request.radiusFeet <= 0) throw new Error("Area radius must be positive.");
  const duplicate = duplicateOf(request.candidates.map((entry) => entry.tokenUuid));
  if (duplicate) throw new Error(`Area target discovery contains duplicate Token ${duplicate}.`);
  const included = request.candidates.filter((entry) => {
    if (!Number.isFinite(entry.minimumDistanceFeet) || entry.minimumDistanceFeet < 0) throw new Error("Area geometry returned an invalid Token distance.");
    return entry.minimumDistanceFeet <= request.radiusFeet;
  });
  if (included.some((entry) => entry.actorKind === "mob")) {
    if (!request.viewerIsGM) throw new Error("This Area cannot be resolved automatically; ask the GM.");
    throw new Error("Mixed individual/Mob Area exchanges are not supported.");
  }
  if (included.length < 1) throw new Error("The Area contains no eligible individual Tokens.");
  if (included.length > 256) throw new Error("The Area contains more than the 256-Token safety limit.");
  return freezeDeep(structuredClone(included.sort((a, b) => a.tokenUuid.localeCompare(b.tokenUuid))));
}

export function defenderIdFor(workflowId: string, tokenUuid: string): string {
  if (!workflowId || !tokenUuid) throw new Error("A workflow and Token UUID are required for defender identity.");
  return `defender:${stableRuleDigest([workflowId, tokenUuid])}`;
}

export function initialSharedCosts(weaponItemUuid?: string): CombatSharedCostStateV4 {
  return {
    revision: 0,
    resources: { status: "pending", checkCostReceiptIds: [], receiptIds: [] },
    weaponBattleWear: { status: "pending", ...(weaponItemUuid ? { weaponItemUuid } : {}), amount: 0, damageBonus: 0, receiptIds: [] },
  };
}

export function createDefenderBranches(workflowId: string, targets: readonly AreaTokenCandidateV1[]): CombatDefenderBranchV4[] {
  return targets.map((target) => ({
    defenderId: defenderIdFor(workflowId, target.tokenUuid), revision: 0,
    participant: { actorUuid: target.actorUuid, actorName: target.actorName, tokenUuid: target.tokenUuid, tokenName: target.tokenName, hidden: target.hidden },
    responseState: "pending", status: "awaitingResponse", events: [], receipts: [],
  }));
}

export function applyAreaBranchResponse(
  branch: CombatDefenderBranchV4,
  initiatorCheck: CheckResult,
  oppositionCheck: CheckResult,
  response: NonNullable<CombatDefenderBranchV4["response"]>,
  receipt: CombatExchangeReceiptV4,
  event: WitchIronEvent,
  gmResolved = false,
): CombatDefenderBranchV4 {
  if (branch.responseState !== "pending" && branch.responseState !== "deferred") throw new Error("This defender branch already has a committed response.");
  const quarrel = resolveQuarrel({ initiator: checkRequest(initiatorCheck), opposition: checkRequest(oppositionCheck) });
  const damageBasis = resolveAreaDamageBasis(0, quarrel.netHits);
  return {
    ...structuredClone(branch), revision: branch.revision + 1,
    responseState: gmResolved ? "gmResolved" : "committed",
    status: quarrel.netHits === 0 ? "awaitingCost" : "awaitingCoverReview",
    oppositionCheck: structuredClone(oppositionCheck), response: structuredClone(response),
    quarrel: { ...quarrel, initiator: initiatorCheck, opposition: oppositionCheck, signedNetHits: quarrel.netHits, ...(damageBasis.reduction ? { areaDamageReduction: damageBasis.reduction } : {}) },
    location: { initial: "torso", path: ["torso"], final: "torso", hitsSpent: 0, hitsRemaining: Math.max(0, quarrel.netHits) },
    events: [...branch.events, structuredClone(event)], receipts: [...branch.receipts, structuredClone(receipt)],
  };
}

export function recalculateAreaBranch(
  branch: CombatDefenderBranchV4,
  initiatorCheck: CheckResult,
  oppositionCheck: CheckResult,
): CombatDefenderBranchV4 {
  if (!branch.response) throw new Error("The Area branch response snapshot is missing.");
  if (branch.resolution || branch.status === "blockedByCover") throw new Error("Resolved Area consequences require the Resolution inverse authority.");
  const quarrel = resolveQuarrel({ initiator: checkRequest(initiatorCheck), opposition: checkRequest(oppositionCheck) });
  const damageBasis = resolveAreaDamageBasis(0, quarrel.netHits);
  const next: CombatDefenderBranchV4 = {
    ...structuredClone(branch),
    revision: branch.revision + 1,
    oppositionCheck: structuredClone(oppositionCheck),
    status: quarrel.netHits === 0 ? "awaitingCost" : "awaitingCoverReview",
    quarrel: { ...quarrel, initiator: initiatorCheck, opposition: oppositionCheck, signedNetHits: quarrel.netHits,
      ...(damageBasis.reduction ? { areaDamageReduction: damageBasis.reduction } : {}) },
    location: { initial: "torso", path: ["torso"], final: "torso", hitsSpent: 0, hitsRemaining: Math.max(0, quarrel.netHits) },
  };
  if (quarrel.netHits !== 0) delete next.cost;
  delete next.cover;
  delete next.defenderBattleWear;
  delete next.error;
  return next;
}

export function deferAreaBranch(branch: CombatDefenderBranchV4, receipt: CombatExchangeReceiptV4, event: WitchIronEvent): CombatDefenderBranchV4 {
  if (branch.responseState !== "pending") throw new Error("Only a pending branch can be deferred.");
  return { ...structuredClone(branch), revision: branch.revision + 1, responseState: "deferred", events: [...branch.events, structuredClone(event)], receipts: [...branch.receipts, structuredClone(receipt)] };
}

export function responseBarrierSatisfied(branches: readonly CombatDefenderBranchV4[]): boolean {
  return branches.filter((branch) => branch.status !== "cancelled").every((branch) => branch.responseState === "committed" || branch.responseState === "gmResolved");
}

export function nextPendingDefenderId(branches: readonly CombatDefenderBranchV4[]): string | undefined {
  return branches.find((branch) => branch.status !== "cancelled" && (branch.responseState === "pending" || branch.responseState === "deferred"))?.defenderId;
}

export function publicExchangeView(record: CombatWorkflowRecord, viewer: CombatExchangeViewerV1): Readonly<Record<string, unknown>> {
  const branches = record.defenders ?? [];
  let hiddenAwaiting = false;
  const defenders = branches.flatMap((branch) => {
    const own = viewer.ownsActor(branch.participant.actorUuid);
    const visible = viewer.isGM || own || viewer.canObserveToken(branch.participant.tokenUuid);
    if (!visible) { if (!terminalBranch(branch)) hiddenAwaiting = true; return []; }
    return [{
      defenderId: branch.defenderId, revision: branch.revision,
      participant: { actorUuid: branch.participant.actorUuid, actorName: branch.participant.actorName, tokenUuid: branch.participant.tokenUuid, tokenName: branch.participant.tokenName },
      responseState: own || viewer.isGM ? branch.responseState : branch.responseState === "pending" || branch.responseState === "deferred" ? "pending" : "committed",
      status: branch.status,
      ...(own || viewer.isGM ? { oppositionCheck: branch.oppositionCheck, response: branch.response, cost: branch.cost } : {}),
      ...(branch.cover ? { cover: branch.cover } : {}), ...(branch.location ? { location: branch.location } : {}),
      ...(branch.resolution ? { resolution: branch.resolution } : {}),
    }];
  });
  const policy = record.targetPolicy?.id === "weaponQuality.area" && !viewer.isGM
    ? { ...record.targetPolicy, maximumTargets: undefined }
    : record.targetPolicy;
  return freezeDeep(structuredClone({
    workflowId: record.workflowId, revision: record.revision, status: record.status,
    initiator: record.initiator, attack: record.attack, targetPolicy: policy,
    areaCenter: record.areaCenter, sharedCosts: publicSharedCosts(record.sharedCosts),
    targetOrder: defenders.map((entry) => entry.defenderId), currentDefenderId: record.currentDefenderId,
    defenders, ...(hiddenAwaiting ? { hiddenExchangeState: "Awaiting GM" } : {}),
    legalActions: legalActions(record, viewer),
  }));
}

export function normalizeHistoricalExchange(record: CombatWorkflowRecord): CombatWorkflowRecord {
  const rawVersion = Number((record as { schemaVersion: number }).schemaVersion);
  if (rawVersion === COMBAT_WORKFLOW_SCHEMA_VERSION && record.defenders?.length) return structuredClone(record);
  if (![1, 2, 3, 4].includes(rawVersion)) throw new Error("Unsupported combat workflow schema version.");
  const tokenUuid = record.opposition.tokenUuid ?? `historical:${record.opposition.actorUuid}`;
  const workflowId = record.workflowId;
  const branch: CombatDefenderBranchV4 = {
    defenderId: defenderIdFor(workflowId, tokenUuid), revision: record.revision,
    participant: { actorUuid: record.opposition.actorUuid, actorName: record.opposition.actorName, tokenUuid, tokenName: record.opposition.tokenName ?? record.opposition.actorName, hidden: false },
    responseState: record.oppositionCheck ? "committed" : "pending", status: legacyStatus(record.status),
    ...(record.oppositionCheck ? { oppositionCheck: structuredClone(record.oppositionCheck) } : {}),
    ...(record.response ? { response: structuredClone(record.response) } : {}), ...(record.quarrel ? { quarrel: { ...structuredClone(record.quarrel), signedNetHits: record.quarrel.netHits } } : {}),
    ...(record.cost ? { cost: structuredClone(record.cost) } : {}), ...(record.cover ? { cover: structuredClone(record.cover) } : {}),
    ...(record.location ? { location: structuredClone(record.location) } : {}), ...(record.resolution ? { resolution: structuredClone(record.resolution) } : {}),
    events: [], receipts: [], ...(record.error ? { error: structuredClone(record.error) } : {}),
  };
  return { ...structuredClone(record), schemaVersion: COMBAT_WORKFLOW_SCHEMA_VERSION, targetPolicy: { id: "single", mode: "singleToken", minimumTargets: 1, maximumTargets: 1, allowedTargetKinds: ["individual"], source: "default" }, sharedCosts: initialSharedCosts(record.initiator.weaponItemUuid), targetOrder: [branch.defenderId], defenders: [branch] };
}

function legalActions(record: CombatWorkflowRecord, viewer: CombatExchangeViewerV1): string[] {
  const actions: string[] = [];
  for (const branch of record.defenders ?? []) {
    if (!viewer.isGM && !viewer.ownsActor(branch.participant.actorUuid)) continue;
    if (branch.responseState === "pending" || branch.responseState === "deferred") actions.push(`combat.respond:${branch.defenderId}`, `combat.response.defer:${branch.defenderId}`);
    if (viewer.isGM && (branch.responseState === "pending" || branch.responseState === "deferred")) actions.push(`combat.response.gmResolve:${branch.defenderId}`);
    if (viewer.isGM && !terminalBranch(branch)) actions.push(`combat.branch.cancel:${branch.defenderId}`);
  }
  return actions;
}
function publicSharedCosts(value: CombatSharedCostStateV4 | undefined): Record<string, unknown> | undefined {
  if (!value) return undefined;
  return { revision: value.revision, resources: { status: value.resources.status }, weaponBattleWear: { status: value.weaponBattleWear.status, amount: value.weaponBattleWear.amount, damageBonus: value.weaponBattleWear.damageBonus } };
}
function terminalBranch(branch: CombatDefenderBranchV4): boolean { return ["resolved", "blockedByCover", "cancelled", "error"].includes(branch.status); }
function legacyStatus(status: CombatWorkflowRecord["status"]): CombatDefenderBranchV4["status"] {
  if (status === "awaitingResponse" || status === "awaitingCost" || status === "resolved" || status === "blockedByCover" || status === "cancelled" || status === "error") return status;
  if (status === "awaitingCoverAndInitialLocation" || status === "awaitingCoverReview" || status === "awaitingLocation" || status === "awaitingAdjustment") return "awaitingCoverReview";
  if (status === "awaitingBattleWear") return "awaitingArmorWear";
  return "readyToResolve";
}
function checkRequest(result: CheckResult) { return { target: result.target, roll: result.originalRoll, reverse: result.reversed, difficultyModifier: result.modifiedTarget - result.target, hitModifier: result.outcome === "success" || result.outcome === "critical" ? result.hits - result.naturalHits : 0 }; }
function duplicateOf(values: readonly string[]): string | undefined { const seen = new Set<string>(); for (const value of values) { if (seen.has(value)) return value; seen.add(value); } return undefined; }
function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
