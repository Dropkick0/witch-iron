import type { ActorCheckStatId, CheckActionId, CheckSkillContextId, ResolutionRecordV1 } from "@witch-iron/contracts";

export interface WorldCheckProviderResult {
  resolutionId: string;
  actorUuid: string;
  actionId: CheckActionId;
  statId?: ActorCheckStatId;
  skillContextId?: CheckSkillContextId;
  hits: number;
  outcome: "critical" | "success" | "failure" | "fumble";
  roll: number;
  modifiedTarget: number;
}

export function worldCheckProviderFromRecord(record: ResolutionRecordV1, actorUuid: string): Readonly<WorldCheckProviderResult> | undefined {
  if (record.domain !== "check" || record.status !== "completed" || !record.actorUuids.includes(actorUuid)) return undefined;
  const input = record.inputSnapshot;
  if (input.kind !== "check") return undefined;
  const output = record.outputSnapshot;
  if (!output || output.kind !== "check") return undefined;
  return freeze({ resolutionId: record.resolutionId, actorUuid, actionId: input.actionId, ...(input.statId ? { statId: input.statId } : {}), ...(input.skillContextId ? { skillContextId: input.skillContextId } : {}), hits: output.hits, outcome: output.outcome, roll: output.roll, modifiedTarget: output.modifiedTarget });
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested);
    Object.freeze(value);
  }
  return value;
}
