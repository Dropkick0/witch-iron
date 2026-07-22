import type {
  ActorAnatomyProjection,
  ActorMortalResultProjection,
  ActorStatusProjection,
  AnatomyProfileDefinition,
  AppliedEffectContribution,
  ImmediateInstructionRecord,
  RatedCondition,
} from "@witch-iron/contracts";
import { buildAnatomyProjection } from "./anatomy.ts";

export interface ActorEffectProjections {
  anatomy: ActorAnatomyProjection;
  conditions: RatedCondition[];
  statuses: ActorStatusProjection[];
  mortalResults: ActorMortalResultProjection[];
  instructions: ImmediateInstructionRecord[];
}

export function buildActorEffectProjections(
  profile: AnatomyProfileDefinition,
  revision: number,
  contributions: readonly AppliedEffectContribution[],
  previousInstructions: readonly ImmediateInstructionRecord[] = [],
): Readonly<ActorEffectProjections> {
  const effective = contributions.filter((value) => value.lifecycle !== "inactive");
  const conditionMap = new Map<string, { value: RatedCondition; sources: string[] }>();
  const statusMap = new Map<string, ActorStatusProjection>();
  const mortalMap = new Map<string, ActorMortalResultProjection>();
  const instructions = previousInstructions.map((value) => ({ ...value }));
  for (const contribution of effective) {
    const definition = contribution.effect.definition;
    if (definition.type === "ratedCondition" || definition.type === "conditionAdjustment") {
      const key = `${definition.conditionId}:${definition.location ?? "global"}`;
      const current = conditionMap.get(key) ?? { value: { id: definition.conditionId, rating: 0, ...(definition.location ? { location: definition.location } : {}) }, sources: [] };
      current.value.rating += definition.type === "ratedCondition" ? definition.rating : definition.delta;
      current.sources.push(contribution.id);
      conditionMap.set(key, current);
    } else if (definition.type === "status") {
      const current = statusMap.get(definition.statusId) ?? { statusId: definition.statusId, contributionIds: [] };
      current.contributionIds.push(contribution.id);
      statusMap.set(definition.statusId, current);
    } else if (definition.type === "mortalResult") {
      const current = mortalMap.get(definition.result) ?? { result: definition.result, contributionIds: [] };
      current.contributionIds.push(contribution.id);
      mortalMap.set(definition.result, current);
    } else if (definition.type === "immediateInstruction" && !instructions.some((value) => value.contributionId === contribution.id)) {
      instructions.push({ contributionId: contribution.id, sourceUuid: contribution.sourceUuid, occurredAt: contribution.occurredAt ?? 0, state: contribution.effect.instructionState ?? (contribution.sourceType === "legacy" ? "historical" : "recorded"), instructionId: definition.instructionId });
    }
  }
  const activeInstructionIds = new Set(effective.filter((value) => value.effect.definition.type === "immediateInstruction").map((value) => value.id));
  for (const record of instructions) if (!activeInstructionIds.has(record.contributionId) && record.state === "recorded") record.state = "historical";
  return deepFreeze({
    anatomy: buildAnatomyProjection(profile, revision, contributions),
    conditions: [...conditionMap.values()].map(({ value, sources }) => ({ ...value, rating: Math.max(0, value.rating), source: sources[0]!, sources })).filter((value) => value.rating > 0),
    statuses: [...statusMap.values()],
    mortalResults: [...mortalMap.values()],
    instructions,
  });
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}
