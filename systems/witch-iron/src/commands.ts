import type {
  ActorCheckStatId,
  CommandResult,
  WitchIronCommand,
  WitchIronEvent,
} from "@witch-iron/contracts";
import {
  applyCondition,
  reduceCondition,
  resolveCheck,
  resolveQuarrel,
} from "@witch-iron/rules";
import { postCheckCard, postQuarrelCard } from "./chat/cards.ts";

export interface CommandEnvironment {
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  postCheck: typeof postCheckCard;
  postQuarrel: typeof postQuarrelCard;
  emit(createdEvent: WitchIronEvent): void;
  createId(): string;
  now(): number;
}

export function createCommandExecutor(
  overrides: Partial<CommandEnvironment> = {},
): (command: WitchIronCommand) => Promise<CommandResult> {
  const environment: CommandEnvironment = {
    resolveActor: (uuid) => fromUuid(uuid),
    postCheck: postCheckCard,
    postQuarrel: postQuarrelCard,
    emit: (createdEvent) => Hooks.callAll("witchIron.event", createdEvent),
    createId: () => crypto.randomUUID(),
    now: () => Date.now(),
    ...overrides,
  };

  return async (command) => {
    try {
      switch (command.type) {
        case "check.roll": {
          const actor = command.actorUuid
            ? await getActor(environment, command.actorUuid, false)
            : undefined;
          const target = actor
            ? getActorCheckTarget(actor, command.statId)
            : getFixedTarget(command.request.target);
          const data = resolveCheck({ ...command.request, target });
          if (command.createChatMessage !== false) await environment.postCheck(command.label, data, actor);
          return success(command.type, data, event(environment, "check.resolved", {
            ...(actor === undefined ? {} : { actorUuid: actor.uuid }),
            label: command.label,
            result: data,
          }));
        }
        case "quarrel.roll": {
          const data = resolveQuarrel(command.request);
          if (command.createChatMessage !== false) {
            await environment.postQuarrel(command.initiatorLabel, command.oppositionLabel, data);
          }
          return success(command.type, data, event(environment, "quarrel.resolved", {
            initiatorLabel: command.initiatorLabel,
            oppositionLabel: command.oppositionLabel,
            result: data,
          }));
        }
        case "condition.apply": {
          const actor = await getActor(environment, command.actorUuid, true);
          const conditions = applyCondition(actor.system.conditions ?? [], command.condition);
          await actor.update({ "system.conditions": conditions });
          return success(command.type, conditions, event(environment, "condition.applied", {
            actorUuid: actor.uuid,
            condition: command.condition,
            conditions,
          }));
        }
        case "condition.reduce": {
          const actor = await getActor(environment, command.actorUuid, true);
          const conditions = reduceCondition(
            actor.system.conditions ?? [],
            command.conditionId,
            command.amount,
            command.location,
          );
          await actor.update({ "system.conditions": conditions });
          return success(command.type, conditions, event(environment, "condition.reduced", {
            actorUuid: actor.uuid,
            conditionId: command.conditionId,
            amount: command.amount,
            ...(command.location === undefined ? {} : { location: command.location }),
            conditions,
          }));
        }
      }
    } catch (error) {
      return {
        ok: false,
        commandType: command.type,
        error: error instanceof Error ? error.message : String(error),
        events: [],
      };
    }
  };
}

function getActorCheckTarget(
  actor: FoundryActorDocument,
  statId: ActorCheckStatId | undefined,
): number {
  if (!statId) throw new Error("Actor Checks require a stat ID.");
  if (statId === "score") {
    const score = actor.system.stats?.score;
    if (score === undefined) throw new Error(`${actor.name} has no NPC Score.`);
    return score;
  }
  const ability = actor.system.abilities?.[statId];
  if (!ability) throw new Error(`${actor.name} has no ${statId} Ability.`);
  return ability.value;
}

function getFixedTarget(target: number | undefined): number {
  if (target === undefined) throw new Error("A fixed Check requires a target.");
  return target;
}

async function getActor(
  environment: CommandEnvironment,
  uuid: string,
  requireOwnership: boolean,
): Promise<FoundryActorDocument> {
  const actor = await environment.resolveActor(uuid);
  if (!actor || actor.documentName !== "Actor") throw new Error(`Actor not found: ${uuid}`);
  if (requireOwnership && !actor.isOwner) throw new Error(`You do not own ${actor.name}.`);
  return actor;
}

function event(
  environment: CommandEnvironment,
  type: string,
  payload: Record<string, unknown>,
): WitchIronEvent {
  const value = Object.freeze({
    id: environment.createId(),
    type,
    timestamp: environment.now(),
    payload: Object.freeze(payload),
  });
  environment.emit(value);
  return value;
}

function success<T>(
  commandType: WitchIronCommand["type"],
  data: T,
  createdEvent: WitchIronEvent,
): CommandResult<T> {
  return { ok: true, commandType, data, events: [createdEvent] };
}
