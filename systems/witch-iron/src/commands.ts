import {
  EQUIPMENT_SCHEMA_VERSION,
  HIT_LOCATIONS,
  type ActorCheckStatId,
  type ArmorData,
  type CommandResult,
  type HitLocation,
  type InjuryData,
  type WeaponData,
  type WitchIronCommand,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import {
  applyArmorWear,
  applyCondition,
  applyWeaponWear,
  normalizeConditions,
  reduceCondition,
  resolveCheck,
  resolveQuarrel,
  setArmorWear,
  setWeaponWear,
} from "@witch-iron/rules";
import { postCheckCard, postQuarrelCard } from "./chat/cards.ts";
import { executeCombatCommand, type CombatMessageDocument, type CombatUser } from "./combat-workflow.ts";
import { assembleCheck } from "./check-builder.ts";

export interface CommandEnvironment {
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  postCheck: typeof postCheckCard;
  postQuarrel: typeof postQuarrelCard;
  emit(createdEvent: WitchIronEvent): void;
  createId(): string;
  now(): number;
  user?(): CombatUser;
  resolveMessage?(uuid: string): Promise<CombatMessageDocument | null>;
  createMessage?(data: Record<string, unknown>): Promise<CombatMessageDocument>;
  random?(): number;
}

export function createCommandExecutor(
  overrides: Partial<CommandEnvironment> = {},
): (command: WitchIronCommand) => Promise<CommandResult> {
  const environment: CommandEnvironment = {
    resolveActor: async (uuid) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "Actor" ? document : null;
    },
    postCheck: postCheckCard,
    postQuarrel: postQuarrelCard,
    emit: (createdEvent) => Hooks.callAll("witchIron.event", createdEvent),
    createId: () => crypto.randomUUID(),
    now: () => Date.now(),
    user: () => ({ id: game.user.id, isGM: game.user.isGM }),
    resolveMessage: async (uuid) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "ChatMessage" ? document : null;
    },
    createMessage: async (data) => await ChatMessage.create(data) as CombatMessageDocument,
    random: () => Math.random(),
    ...overrides,
  };

  return async (command) => {
    try {
      if (command.type.startsWith("combat.")) {
        return executeCombatCommand(command as Extract<WitchIronCommand, { type: `combat.${string}` }>, {
          user: environment.user!,
          resolveActor: environment.resolveActor,
          resolveMessage: environment.resolveMessage!,
          createMessage: environment.createMessage!,
          emit: environment.emit,
          createId: environment.createId,
          now: environment.now,
          random: environment.random!,
        });
      }
      switch (command.type) {
        case "check.roll": {
          const actor = command.actorUuid
            ? await getActor(environment, command.actorUuid, false)
            : undefined;
          const setup = actor && command.context && command.setup
            ? assembleCheck(actor, command.context, command.setup, environment.user?.() ?? { id: "local", isGM: false })
            : undefined;
          if ((command.context && !command.setup) || (!command.context && command.setup)) throw new Error("Check context and setup selection must be supplied together.");
          const target = setup?.finalTarget ?? (actor
            ? getActorCheckTarget(actor, command.statId)
            : getFixedTarget(command.request.target));
          const data = { ...resolveCheck({ ...command.request, target, hitModifier: (command.request.hitModifier ?? 0) + (setup?.hitsDelta ?? 0) }), ...(setup ? { setup } : {}) };
          if (command.createChatMessage !== false) await environment.postCheck(command.label, data, actor);
          return success(command.type, data, event(environment, "check.resolved", {
            ...(actor === undefined ? {} : { actorUuid: actor.uuid }),
            label: command.label,
            ...(setup ? { setup } : {}),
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
        case "equipment.setEquipped": {
          const actor = await getActor(environment, command.actorUuid, true);
          const item = getEmbeddedItem(actor, command.itemId, ["weapon", "armor"]);
          if (typeof command.equipped !== "boolean") throw new Error("Equipped state must be a boolean.");
          await item.update({ "system.equipped": command.equipped });
          const data = { actorUuid: actor.uuid, itemId: item.id, itemType: item.type, equipped: command.equipped };
          return success(command.type, data, event(environment, "equipment.equipped", data));
        }
        case "equipment.applyWear": {
          const actor = await getActor(environment, command.actorUuid, true);
          const item = getEmbeddedItem(actor, command.itemId, ["weapon", "armor"]);
          assertNonNegativeInteger(command.amount, "Equipment Wear amount");
          if (item.type === "weapon") {
            if (command.location !== undefined) throw new Error("Weapon Wear does not use a Hit Location.");
            const durability = applyWeaponWear(item.system as WeaponData, command.amount);
            await item.update({ "system.wear": durability.wear });
            const data = { actorUuid: actor.uuid, itemId: item.id, itemType: item.type, ...durability };
            return success(command.type, data, event(environment, "equipment.wearApplied", data));
          }
          const location = requireLocation(command.location, "Armor Wear");
          const durability = applyArmorWear(item.system as ArmorData, location, command.amount);
          await item.update({ [`system.wearByLocation.${location}`]: durability.wearByLocation[location] });
          const data = { actorUuid: actor.uuid, itemId: item.id, itemType: item.type, location, ...durability };
          return success(command.type, data, event(environment, "equipment.wearApplied", data));
        }
        case "equipment.setWear": {
          const actor = await getActor(environment, command.actorUuid, true);
          const item = getEmbeddedItem(actor, command.itemId, ["weapon", "armor"]);
          assertNonNegativeInteger(command.wear, "Equipment Wear");
          if (item.type === "weapon") {
            if (command.location !== undefined) throw new Error("Weapon Wear does not use a Hit Location.");
            const durability = setWeaponWear(item.system as WeaponData, command.wear);
            await item.update({ "system.wear": durability.wear });
            const data = { actorUuid: actor.uuid, itemId: item.id, itemType: item.type, ...durability };
            return success(command.type, data, event(environment, "equipment.wearSet", data));
          }
          const location = requireLocation(command.location, "Armor Wear");
          const durability = setArmorWear(item.system as ArmorData, location, command.wear);
          await item.update({ [`system.wearByLocation.${location}`]: durability.wearByLocation[location] });
          const data = { actorUuid: actor.uuid, itemId: item.id, itemType: item.type, location, ...durability };
          return success(command.type, data, event(environment, "equipment.wearSet", data));
        }
        case "injury.create": {
          const actor = await getActor(environment, command.actorUuid, true);
          const injury = validatedInjury(command.injury);
          if (!command.name.trim()) throw new Error("Injury name is required.");
          const [created] = await actor.createEmbeddedDocuments("Item", [{
            name: command.name.trim(),
            type: "injury",
            system: injury,
          }]);
          if (!created) throw new Error("Foundry did not create the Injury Item.");
          const data = { actorUuid: actor.uuid, itemId: created.id, itemUuid: created.uuid, injury };
          return success(command.type, data, event(environment, "injury.created", data));
        }
      }
      throw new Error(`Unsupported Witch Iron command: ${(command as WitchIronCommand).type}`);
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

function getActorCheckTarget(actor: FoundryActorDocument, statId: ActorCheckStatId | undefined): number {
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

function getEmbeddedItem(
  actor: FoundryActorDocument,
  itemId: string,
  allowedTypes: readonly string[],
): FoundryItemDocument {
  const item = actor.items.get(itemId);
  if (!item) throw new Error(`Embedded Item not found on ${actor.name}: ${itemId}`);
  if (item.parent !== actor) throw new Error(`Item ${itemId} does not belong to ${actor.name}.`);
  if (!allowedTypes.includes(item.type)) {
    throw new Error(`Item ${itemId} must be ${allowedTypes.join(" or ")}; received ${item.type}.`);
  }
  return item;
}

function requireLocation(location: HitLocation | undefined, label: string): HitLocation {
  if (location === undefined) throw new Error(`${label} requires a Hit Location.`);
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
  return location;
}

function validatedInjury(
  source: Omit<InjuryData, "schemaVersion"> & { schemaVersion?: typeof EQUIPMENT_SCHEMA_VERSION },
): InjuryData {
  if (source.schemaVersion !== undefined && source.schemaVersion !== EQUIPMENT_SCHEMA_VERSION) {
    throw new Error(`Unsupported Injury schema version: ${source.schemaVersion}`);
  }
  requireLocation(source.generalLocation, "Injury");
  assertNonNegativeInteger(source.damage, "Injury Damage");
  assertNonNegativeInteger(source.treatmentDifficulty, "Injury treatment Difficulty");
  if (source.afterCareDifficulty !== undefined) assertNonNegativeInteger(source.afterCareDifficulty, "Injury After Care Difficulty");
  if (typeof source.stabilized !== "boolean" || typeof source.treated !== "boolean") {
    throw new Error("Injury treatment state must use boolean values.");
  }
  if (!(["deflected", "minor", "major", "severe"] as const).includes(source.severity)) {
    throw new Error(`Unknown Injury severity: ${source.severity}`);
  }
  const specificLocationId = source.specificLocationId.trim();
  if (!specificLocationId) throw new Error("Injury specific Location ID is required.");
  return {
    ...source,
    schemaVersion: EQUIPMENT_SCHEMA_VERSION,
    specificLocationId,
    specificLocationLabel: source.specificLocationLabel.trim(),
    description: source.description.trim(),
    effect: source.effect.trim(),
    treatmentType: source.treatmentType.trim(),
    treatmentProcedure: source.treatmentProcedure?.trim() ?? "",
    failedTreatment: source.failedTreatment?.trim() ?? "",
    afterCare: source.afterCare?.trim() ?? "",
    afterCareDifficulty: source.afterCareDifficulty ?? 0,
    failedAfterCare: source.failedAfterCare?.trim() ?? "",
    appliedConditions: normalizeConditions(source.appliedConditions),
  };
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer; received ${value}`);
  }
}

function event(
  environment: CommandEnvironment,
  type: string,
  payload: Record<string, unknown>,
): WitchIronEvent {
  const value = freezeDeep({
    id: environment.createId(),
    type,
    timestamp: environment.now(),
    payload,
  });
  environment.emit(value);
  return value;
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}

function success<T>(
  commandType: WitchIronCommand["type"],
  data: T,
  createdEvent: WitchIronEvent,
): CommandResult<T> {
  return { ok: true, commandType, data, events: [createdEvent] };
}
