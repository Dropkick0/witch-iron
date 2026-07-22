import type { ActorAnatomyProfile, LegalActionDescriptor } from "@witch-iron/contracts";
import { HUMANOID_ANATOMY_PROFILE } from "@witch-iron/rules";
import { hasCompleteAnatomyProjection, readActorEffectState, reconcileActorEffectState } from "./effect-state.ts";

export function buildActorAnatomyProfile(actor: FoundryActorDocument): ActorAnatomyProfile {
  const stored = readActorEffectState(actor);
  const state = hasCompleteAnatomyProjection(stored) ? stored : reconcileActorEffectState(actor, stored, false).state;
  const injuryItemUuids: string[] = [];
  for (const item of actor.items) if (item.type === "injury") injuryItemUuids.push(item.uuid);
  return deepFreeze({
    actorUuid: actor.uuid,
    actorName: actor.name,
    schemaVersion: state.anatomy.schemaVersion,
    effectRevision: state.revision,
    profileId: state.profileId,
    parts: HUMANOID_ANATOMY_PROFILE.parts.map((definition) => ({ ...structuredClone(definition), state: structuredClone(state.anatomy.parts[definition.instanceId]!) })),
    conditions: structuredClone(actor.system.conditions ?? []),
    statuses: structuredClone(state.statuses),
    mortalResults: structuredClone(state.mortalResults),
    instructions: structuredClone(state.instructions),
    injuryItemUuids,
    legalActions: [],
  });
}

export function legalAnatomyActionsForActor(_actor: FoundryActorDocument, _userId?: string): readonly LegalActionDescriptor[] {
  // Administrative correction and reconciliation are deliberately excluded.
  // Treatment and Prosthesis actions enter through later validated workflows.
  return Object.freeze([]);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}
