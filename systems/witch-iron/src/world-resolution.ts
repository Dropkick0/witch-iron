import type { ResolutionRecordV1, WorldCommand, WorldResolutionKindV1 } from "@witch-iron/contracts";

export interface WorldResolutionDraft {
  id: string; kind: WorldResolutionKindV1; stateId: string; expectedRevision: number; stateRevision: number;
  status: ResolutionRecordV1["status"]; resultCode: string; command: WorldCommand; userId: string; now: number;
  actorUuids?: readonly string[]; providerResolutionIds?: readonly string[]; randomRollReceiptIds?: readonly string[];
  relatedResolutionIds?: readonly string[]; eventIds?: readonly string[]; receiptIds?: readonly string[]; workflowId?: string;
}
export function createWorldResolution(draft: WorldResolutionDraft): ResolutionRecordV1 {
  return freeze({
    schemaVersion: 1, resolutionId: draft.id, revision: 0, domain: "world", status: draft.status,
    commandId: draft.command.commandId, commandType: draft.command.type, actingUserId: draft.userId,
    createdAt: draft.now, updatedAt: draft.now, actorUuids: [...new Set(draft.actorUuids ?? [])], itemUuids: [],
    ...(draft.workflowId ? { workflowId: draft.workflowId } : {}), sourceRevisions: [],
    inputSnapshot: { kind: draft.kind, operation: draft.command.type, stateId: draft.stateId, expectedRevision: draft.expectedRevision, actorUuids: [...new Set(draft.actorUuids ?? [])], providerResolutionIds: [...new Set(draft.providerResolutionIds ?? [])] },
    outputSnapshot: { kind: draft.kind, stateRevision: draft.stateRevision, status: draft.status, resultCode: draft.resultCode, randomRollReceiptIds: [...new Set(draft.randomRollReceiptIds ?? [])], relatedResolutionIds: [...new Set(draft.relatedResolutionIds ?? [])] },
    declaredCosts: [], committedCostReceiptIds: [], declaredConsequences: [], appliedConsequenceReceiptIds: [],
    eventIds: [...new Set(draft.eventIds ?? [])], receiptIds: [...new Set(draft.receiptIds ?? [])], links: [],
  });
}
export function worldResolutionKind(commandType: string): WorldResolutionKindV1 | undefined {
  if (commandType === "campaign.time.continue" || commandType === "worldTime.continue") return "worldTimeSegment";
  if (commandType === "needs.reconcile" || commandType === "needs.choice.resolve") return "needStage";
  if (commandType === "travel.navigation.submit") return "travelNavigation";
  if (commandType === "travel.shortage.submit") return "travelShortage";
  if (commandType.startsWith("travel.encounter.")) return "encounterCheck";
  if (commandType === "terrain.challenge.submitCheck" || commandType === "terrain.challenge.chooseOutcome") return "terrainChallenge";
  if (commandType === "storm.action.submit" || commandType === "storm.action.resolveChoice") return "stormAction";
  if (commandType === "storm.harvest.commit") return "stormHarvest";
  if (commandType.startsWith("season.action.")) return "seasonalAction";
  if (commandType === "season.transition.continue") return "seasonTransition";
  return undefined;
}
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
