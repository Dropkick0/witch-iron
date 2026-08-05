import type { ActiveStormV1, CampaignStateV1, SeasonLedgerV1, TerrainChallengeWorkflowV1, TravelWorkflowV1 } from "@witch-iron/contracts";
type Viewer = { id: string; isGM: boolean };
export function projectTravel(workflow: TravelWorkflowV1, viewer: Viewer): Readonly<TravelWorkflowV1> | undefined {
  if (!viewer.isGM && !workflow.participants.some((entry) => entry.representedOwnerUserId === viewer.id)) return undefined;
  const copy = structuredClone(workflow);
  if (!viewer.isGM) {
    const ownedActors = new Set(copy.participants.filter((entry) => entry.representedOwnerUserId === viewer.id).map((entry) => entry.actorUuid));
    for (const entry of copy.participants) { const own = entry.representedOwnerUserId === viewer.id; entry.representedOwnerUserId = own ? viewer.id : ""; if (!own) { entry.inventoryRevision = 0; entry.effectRevision = 0; entry.survivalRevision = 0; entry.rationUnitsCommitted = 0; } }
    copy.supplyCommitments = copy.supplyCommitments.filter((entry) => ownedActors.has(entry.actorUuid));
    for (const event of copy.events) delete event.gmAuditNote;
    for (const receipt of copy.receipts) delete receipt.result;
    delete copy.recoveryReason;
    delete copy.resolutionRecords;
  }
  return freeze(copy);
}
export function projectTerrain(workflow: TerrainChallengeWorkflowV1, viewer: Viewer): Readonly<TerrainChallengeWorkflowV1> | undefined {
  if (!viewer.isGM && !workflow.checkEntries.some((entry) => entry.representedOwnerUserId === viewer.id)) return undefined;
  const copy = structuredClone(workflow); if (!viewer.isGM) { for (const entry of copy.checkEntries) { const own = entry.representedOwnerUserId === viewer.id; entry.representedOwnerUserId = own ? viewer.id : ""; if (!own) delete entry.resolutionId; } for (const event of copy.events) delete event.gmAuditNote; for (const receipt of copy.receipts) delete receipt.result; delete copy.recoveryReason; delete copy.resolutionRecords; } return freeze(copy);
}
export function projectStorm(storm: ActiveStormV1, viewer: Viewer): Readonly<ActiveStormV1> {
  const copy = structuredClone(storm); if (!viewer.isGM) { for (const action of copy.actionEntries) { const own = action.representedOwnerUserId === viewer.id; action.representedOwnerUserId = own ? viewer.id : ""; if (!own) { delete action.resolutionId; action.consequenceProviderResolutionIds = []; } } for (const event of copy.events) delete event.gmAuditNote; for (const receipt of copy.receipts) delete receipt.result; delete copy.recoveryReason; delete copy.resolutionRecords; } return freeze(copy);
}
export function projectSeason(ledger: SeasonLedgerV1, viewer: Viewer): Readonly<SeasonLedgerV1> {
  const copy = structuredClone(ledger); if (!viewer.isGM) { for (const budget of copy.actorBudgets) budget.representedOwnerUserId = budget.representedOwnerUserId === viewer.id ? viewer.id : ""; for (const entry of copy.actionEntries) { const owned = copy.actorBudgets.some((budget) => budget.actorUuid === entry.actorUuid && budget.representedOwnerUserId === viewer.id); delete entry.gmAuditNote; if (!owned) delete entry.providerResolutionId; } for (const event of copy.events) delete event.gmAuditNote; for (const receipt of copy.receipts) delete receipt.result; delete copy.resolutionRecords; } return freeze(copy);
}
export function projectWorldTime(state: import("@witch-iron/contracts").WorldTimeStateV1, viewer: Viewer): Readonly<import("@witch-iron/contracts").WorldTimeStateV1> {
  const copy = structuredClone(state);
  if (!viewer.isGM) { for (const transaction of copy.transactions) { delete transaction.reason; delete transaction.recoveryReason; } delete copy.resolutionRecords; }
  return freeze(copy);
}
export function projectSurvival(state: import("@witch-iron/contracts").ActorSurvivalStateV1, viewer: Viewer): Readonly<import("@witch-iron/contracts").ActorSurvivalStateV1> {
  const copy = structuredClone(state);
  if (!viewer.isGM) { for (const event of copy.events) delete event.gmAuditNote; for (const receipt of copy.receipts) delete receipt.result; delete copy.resolutionRecords; }
  return freeze(copy);
}
export function projectCampaign(state: CampaignStateV1, viewer: Viewer): Readonly<CampaignStateV1> {
  const copy = structuredClone(state);
  for (const event of copy.events) if (!viewer.isGM) delete event.gmAuditNote;
  if (!viewer.isGM) {
    for (const receipt of copy.receipts) delete receipt.result;
    delete copy.legacyUnmapped;
  }
  if (copy.worldTime) copy.worldTime = structuredClone(projectWorldTime(copy.worldTime, viewer));
  copy.travelWorkflows = (copy.travelWorkflows ?? []).flatMap((workflow) => {
    const projected = projectTravel(workflow, viewer); return projected ? [structuredClone(projected)] : [];
  });
  copy.terrainWorkflows = (copy.terrainWorkflows ?? []).flatMap((workflow) => {
    const projected = projectTerrain(workflow, viewer); return projected ? [structuredClone(projected)] : [];
  });
  copy.activeStorms = (copy.activeStorms ?? []).map((storm) => structuredClone(projectStorm(storm, viewer)));
  if (copy.seasonLedger) copy.seasonLedger = structuredClone(projectSeason(copy.seasonLedger, viewer));
  copy.seasonHistory = (copy.seasonHistory ?? []).map((ledger) => structuredClone(projectSeason(ledger, viewer)));
  return freeze(copy);
}
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
