import {
  EQUIPMENT_SCHEMA_VERSION,
  INJURY_SCHEMA_VERSION,
  WITCH_IRON_API_VERSION,
  HIT_LOCATIONS,
  type ActorCheckStatId,
  type ArmorData,
  type CommandResult,
  type EquipmentCommandReceiptV1,
  type HitLocation,
  type InjuryData,
  type ResolvedInjury,
  type WeaponData,
  type WitchIronCommand,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import {
  applyArmorWear,
  applyWeaponWear,
  normalizeConditions,
  resolveCheck,
  resolveQuarrel,
  resolveInjury,
  CANONICAL_INJURY_REGISTRY,
  HUMANOID_ANATOMY_PROFILE,
  resolveAnatomySelector,
  setArmorWear,
  setWeaponWear,
  unsupportedWeaponQualityIds,
} from "@witch-iron/rules";
import { createCommandId, createDocumentId } from "./ids.ts";
import { postCheckCard, postQuarrelCard } from "./chat/cards.ts";
import { executeCombatCommand, type CombatMessageDocument, type CombatUser } from "./combat-workflow.ts";
import { assembleCheck } from "./check-builder.ts";
import {
  assertEffectRevision,
  acknowledgeInstruction,
  completeReceipt,
  contributionsFromInjury,
  deactivateManualContribution,
  deactivateReversibleConditionContributions,
  findReceipt,
  manualConditionAdjustment,
  manualConditionContribution,
  persistReconciledEffectState,
  readActorEffectState,
  reconcileActorEffectState,
  withPreparedReceipt,
} from "./effect-state.ts";
import { executeMobCommand } from "./mob-commands.ts";
import { CAMPAIGN_SETTING, executeCampaignCommand, normalizeCampaignState } from "./campaign-state.ts";
import { executeLineCommand } from "./line-commands.ts";
import { deterministicActiveGm } from "./socket.ts";
import { executeInventoryCommand } from "./inventory-commands.ts";
import { executeCommerceCommand } from "./commerce-commands.ts";
import { COMMERCE_SETTING } from "./commerce-state.ts";
import { executeMedicalCommand } from "./medical-commands.ts";
import { MEDICAL_SETTING } from "./medical-state.ts";
import { readWitchIronMessageFlags } from "./message-flags.ts";

export interface CommandEnvironment {
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  postCheck: typeof postCheckCard;
  postQuarrel: typeof postQuarrelCard;
  emit(createdEvent: WitchIronEvent): void;
  createId(): string;
  createDocumentId(): string;
  now(): number;
  user?(): CombatUser;
  resolveMessage?(uuid: string): Promise<CombatMessageDocument | null>;
  createMessage?(data: Record<string, unknown>): Promise<CombatMessageDocument>;
  random?(): number;
  createActor?(data: Record<string, unknown>): Promise<FoundryActorDocument>;
  readCampaign?(): unknown;
  writeCampaign?(state: import("@witch-iron/contracts").CampaignStateV1): Promise<void>;
  readCommerce?(): unknown;
  writeCommerce?(state: import("@witch-iron/contracts").CommerceWorldStateV1): Promise<void>;
  readMedical?(): unknown;
  writeMedical?(state: import("@witch-iron/contracts").MedicalWorldStateV1): Promise<void>;
  activeGmId?(): string | undefined;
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
    createId: createCommandId,
    createDocumentId,
    now: () => Date.now(),
    user: () => game.user,
    resolveMessage: async (uuid) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "ChatMessage" ? document : null;
    },
    createMessage: async (data) => await ChatMessage.create(data) as CombatMessageDocument,
    random: () => Math.random(),
    createActor: async (data) => await Actor.create(data),
    readCampaign: () => game.settings.get("witch-iron", CAMPAIGN_SETTING),
    writeCampaign: async (state) => { await game.settings.set("witch-iron", CAMPAIGN_SETTING, structuredClone(state)); },
    readCommerce: () => game.settings.get("witch-iron", COMMERCE_SETTING),
    writeCommerce: async (state) => { await game.settings.set("witch-iron", COMMERCE_SETTING, structuredClone(state)); },
    readMedical: () => game.settings.get("witch-iron", MEDICAL_SETTING),
    writeMedical: async (state) => { await game.settings.set("witch-iron", MEDICAL_SETTING, structuredClone(state)); },
    activeGmId: () => deterministicActiveGm()?.id,
    ...overrides,
  };

  return async (command) => {
    try {
      if (command.type.startsWith("campaign.")) {
        return await executeCampaignCommand(command as Extract<WitchIronCommand, { type: `campaign.${string}` }>, {
          user: environment.user!, activeGmId: environment.activeGmId!, read: environment.readCampaign!,
          write: environment.writeCampaign!, createId: environment.createId, now: environment.now,
          emit: (createdEvent) => environment.emit({ id: createdEvent.eventId, type: createdEvent.type, timestamp: createdEvent.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: createdEvent.revisionAfter, actingUserId: createdEvent.userId, payload: createdEvent.payload }),
        });
      }
      if (command.type.startsWith("line.")) {
        return await executeLineCommand(command as Extract<WitchIronCommand, { type: `line.${string}` }>, {
          user: environment.user!, activeGmId: environment.activeGmId!, resolveActor: environment.resolveActor,
          createActor: environment.createActor!, campaign: () => normalizeCampaignState(environment.readCampaign!()),
          listActors: () => game.actors ?? [],
          hasUser: (userId) => Boolean(game.users.get(userId)),
          createId: environment.createId, now: environment.now,
          emit: (createdEvent) => environment.emit({ id: createdEvent.eventId, type: createdEvent.type, timestamp: createdEvent.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: createdEvent.revisionAfter, actingUserId: createdEvent.userId, payload: createdEvent.payload }),
        });
      }
      if (command.type.startsWith("combat.")) {
        return await executeCombatCommand(command as Extract<WitchIronCommand, { type: `combat.${string}` }>, {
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
      if (command.type.startsWith("mob.")) {
        return await executeMobCommand(command as Extract<WitchIronCommand, { type: `mob.${string}` }>, {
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
      if (command.type.startsWith("inventory.")) {
        return await executeInventoryCommand(command as import("@witch-iron/contracts").InventoryCommand, {
          user: environment.user!, resolveActor: environment.resolveActor,
          createId: environment.createId, now: environment.now, emit: environment.emit,
        });
      }
      if (command.type.startsWith("commerce.")) {
        return await executeCommerceCommand(command as import("@witch-iron/contracts").CommerceCommand, {
          user: environment.user!,
          resolveActor: environment.resolveActor,
          resolveCheckReceipt: async (uuid: string) => {
            const document = await fromUuid(uuid);
            const check = readWitchIronMessageFlags(document as any);
            if (!check || check.type !== "check") return null;
            const result = structuredClone(check.result ?? {}) as Record<string, unknown>;
            const hits = Number(result.hits);
            return Number.isFinite(hits) ? { hits, outcome: String(result.outcome ?? ""), snapshot: result } : null;
          },
          read: environment.readCommerce!,
          write: environment.writeCommerce!,
          createId: environment.createId,
          now: environment.now,
          worldTime: () => Number((game as any).time?.worldTime ?? 0),
          campaignRevision: () => normalizeCampaignState(environment.readCampaign!()).revision,
          emit: environment.emit,
        });
      }
      if (command.type.startsWith("medical.")) {
        return await executeMedicalCommand(command as import("@witch-iron/contracts").MedicalCommand, {
          user: environment.user!, activeGmId: environment.activeGmId!,
          resolveActor: environment.resolveActor,
          resolveCheckReceipt: async (uuid: string) => {
            const document = await fromUuid(uuid);
            const flags = readWitchIronMessageFlags(document as any);
            if (!flags) return null;
            const result = structuredClone(flags.result ?? flags.quarrel ?? {}) as Record<string, unknown>;
            const hits = Number(result.hits ?? result.netHits);
            if (!Number.isFinite(hits)) return null;
            return { hits, outcome: String(result.outcome ?? ""), netHits: Number(result.netHits ?? hits), snapshot: result };
          },
          resolveMortalityRollReceipt: async (uuid: string) => {
            const document = await fromUuid(uuid);
            const receipt = readWitchIronMessageFlags(document as any)?.medicalMortality as
              | Record<string, unknown>
              | undefined;
            if (!receipt) return null;
            const mortalityRoll = Number(receipt.mortalityRoll);
            const mortalityTotal = Number(receipt.mortalityTotal);
            if (typeof receipt.actorUuid !== "string" || typeof receipt.actorTurnId !== "string"
              || !Number.isInteger(mortalityRoll) || !Number.isInteger(mortalityTotal)) return null;
            return {
              actorUuid: receipt.actorUuid, actorTurnId: receipt.actorTurnId,
              mortalityRoll, mortalityTotal,
            };
          },
          read: environment.readMedical!, write: environment.writeMedical!,
          createId: environment.createId, now: environment.now, emit: environment.emit,
          postCard: async (html, actorUuids) => {
            const actors = await Promise.all(actorUuids.map((uuid) => environment.resolveActor(uuid)));
            await ChatMessage.create({
              speaker: ChatMessage.getSpeaker(actors[0] ? { actor: actors[0] } : {}),
              content: html,
              flags: { "witch-iron": { type: "medical", actorUuids: [...actorUuids] } },
            });
          },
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
          if (!command.commandId || command.expectedEffectRevision === undefined) throw new Error("Condition application requires command ID and expected effect revision.");
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state.manualContributions.push(manualConditionContribution(`manual:${command.commandId}`, command.condition, "manual", environment.now(), command.manualSource, environment.user?.().id));
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, conditions: reconciled.conditions, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, reconciled.conditions, event(environment, "condition.applied", {
            actorUuid: actor.uuid,
            condition: command.condition,
            conditions: reconciled.conditions,
            effectRevision: reconciled.state.revision,
            commandId: command.commandId,
          }));
        }
        case "condition.reduce": {
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.commandId || command.expectedEffectRevision === undefined) throw new Error("Condition reduction requires command ID and expected effect revision.");
          assertNonNegativeInteger(command.amount, "Condition reduction");
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          const existing = (actor.system.conditions ?? []).find((value) => value.id === command.conditionId && (value.location ?? undefined) === command.location);
          const reduction = Math.min(existing?.rating ?? 0, command.amount);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          if (reduction > 0) state.manualContributions.push(manualConditionAdjustment(`manual:${command.commandId}`, { id: command.conditionId, ...(command.location ? { location: command.location } : {}) }, -reduction, environment.now(), command.manualSource, environment.user?.().id));
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, conditions: reconciled.conditions, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, reconciled.conditions, event(environment, "condition.reduced", {
            actorUuid: actor.uuid,
            conditionId: command.conditionId,
            amount: command.amount,
            ...(command.location === undefined ? {} : { location: command.location }),
            conditions: reconciled.conditions,
            effectRevision: reconciled.state.revision,
            commandId: command.commandId,
          }));
        }
        case "effect.contribution.remove": {
          requireGm(environment, "remove an effect contribution");
          const actor = await getActor(environment, command.actorUuid, true);
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state = deactivateManualContribution(state, command.contributionId);
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, contributionIds: [command.contributionId], conditions: reconciled.conditions, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "effect.contributionRemoved", resultData));
        }
        case "effect.reversible.remove": {
          requireGm(environment, "remove reversible effect contributions");
          const actor = await getActor(environment, command.actorUuid, true);
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          const removed = deactivateReversibleConditionContributions(state, command.conditionId, command.location);
          const reconciled = reconcileActorEffectState(actor, removed.state);
          const resultData = { actorUuid: actor.uuid, contributionIds: removed.contributionIds, conditions: reconciled.conditions, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "effect.reversibleRemoved", resultData));
        }
        case "effect.instruction.acknowledge": {
          requireGm(environment, "acknowledge an immediate instruction");
          const actor = await getActor(environment, command.actorUuid, true);
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state = acknowledgeInstruction(state, command.contributionId);
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, contributionId: command.contributionId, instructions: reconciled.state.instructions, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "effect.instructionAcknowledged", resultData));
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
          requireGm(environment, "apply direct equipment Wear");
          const actor = await getActor(environment, command.actorUuid, true);
          const item = getEmbeddedItem(actor, command.itemUuid, ["weapon", "armor"]);
          assertNonNegativeInteger(command.amount, "Equipment Wear amount");
          if (command.amount < 1) throw new Error("Equipment Wear amount must be positive.");
          const receipt = existingEquipmentReceipt(item, command.commandId, equipmentCommandHash(command));
          if (receipt) return { ok: true, commandType: command.type, data: structuredClone(receipt.result), events: [] };
          const beforeRevision = equipmentSourceRevision(item);
          if (beforeRevision !== command.expectedItemSourceRevision) throw new Error("ITEM_REVISION_CONFLICT");
          const previousWear = equipmentWearSnapshot(item);
          let data: Record<string, unknown>;
          let changes: Record<string, unknown>;
          if (item.type === "weapon") {
            if (command.location !== undefined) throw new Error("Weapon Wear does not use a Hit Location.");
            assertSupportedWearQualities(item);
            const durability = applyWeaponWear(item.system as WeaponData, command.amount);
            changes = { "system.wear": durability.wear };
            data = { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, itemType: item.type, ...durability };
          } else {
            assertArmorWearAllowed(item);
            const location = requireLocation(command.location, "Armor Wear");
            const durability = applyArmorWear(item.system as ArmorData, location, command.amount);
            changes = { [`system.wearByLocation.${location}`]: durability.wearByLocation[location] };
            data = { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, itemType: item.type, location, ...durability };
          }
          applyEquipmentChangesLocally(item, changes);
          const afterRevision = equipmentSourceRevision(item);
          const commandReceipt = makeEquipmentReceipt(command.commandId, command.type, equipmentCommandHash(command), beforeRevision, afterRevision, previousWear, equipmentWearSnapshot(item), environment.now(), data);
          await item.update({ ...changes, "system.commandReceipts": [...equipmentReceipts(item), commandReceipt] });
          return success(command.type, data, event(environment, "equipment.wearApplied", data));
        }
        case "equipment.setWear": {
          requireGm(environment, "set direct equipment Wear");
          const actor = await getActor(environment, command.actorUuid, true);
          const item = getEmbeddedItem(actor, command.itemUuid, ["weapon", "armor"]);
          assertNonNegativeInteger(command.resultingWear, "Equipment Wear");
          if (!command.reason.trim()) throw new Error("Direct Wear corrections require an audit reason.");
          const receipt = existingEquipmentReceipt(item, command.commandId, equipmentCommandHash(command));
          if (receipt) return { ok: true, commandType: command.type, data: structuredClone(receipt.result), events: [] };
          const beforeRevision = equipmentSourceRevision(item);
          if (beforeRevision !== command.expectedItemSourceRevision) throw new Error("ITEM_REVISION_CONFLICT");
          const previousWear = equipmentWearSnapshot(item);
          let data: Record<string, unknown>;
          let changes: Record<string, unknown>;
          if (item.type === "weapon") {
            if (command.location !== undefined) throw new Error("Weapon Wear does not use a Hit Location.");
            assertSupportedWearQualities(item);
            const durability = setWeaponWear(item.system as WeaponData, command.resultingWear);
            changes = { "system.wear": durability.wear };
            data = { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, itemType: item.type, reason: command.reason, ...durability };
          } else {
            assertArmorWearAllowed(item);
            const location = requireLocation(command.location, "Armor Wear");
            const durability = setArmorWear(item.system as ArmorData, location, command.resultingWear);
            changes = { [`system.wearByLocation.${location}`]: durability.wearByLocation[location] };
            data = { actorUuid: actor.uuid, itemId: item.id, itemUuid: item.uuid, itemType: item.type, location, reason: command.reason, ...durability };
          }
          applyEquipmentChangesLocally(item, changes);
          const afterRevision = equipmentSourceRevision(item);
          const commandReceipt = makeEquipmentReceipt(command.commandId, command.type, equipmentCommandHash(command), beforeRevision, afterRevision, previousWear, equipmentWearSnapshot(item), environment.now(), data);
          await item.update({ ...changes, "system.commandReceipts": [...equipmentReceipts(item), commandReceipt] });
          return success(command.type, data, event(environment, "equipment.wearSet", data));
        }
        case "injury.create": {
          const actor = await getActor(environment, command.actorUuid, true);
          if (command.canonicalEntryId) {
            requireGm(environment, "create a canonical Injury");
            if (!command.commandId || command.expectedEffectRevision === undefined || command.damage === undefined) throw new Error("Canonical Injury creation requires command ID, expected effect revision, and Damage.");
            let state = readActorEffectState(actor);
            const prior = findReceipt(state, command.commandId);
            if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
            assertEffectRevision(state, command.expectedEffectRevision);
            const entry = CANONICAL_INJURY_REGISTRY.find((value) => value.id === command.canonicalEntryId);
            if (!entry || entry.damageRank !== Math.min(10, Math.max(1, Math.floor(command.damage)))) throw new Error("Canonical Injury ID does not match the supplied Damage rank.");
            const priorRolls = prior?.rolls ?? [];
            const resolved = resolveInjury(entry.generalLocation, command.damage, { specificLocationRoll: entry.unitsRange[0]!, ...(priorRolls.length ? { quantityRolls: priorRolls } : {}) }, environment.random);
            const rolls = resolved.resolvedEffects?.flatMap((value) => value.roll ? [value.roll.result] : []) ?? [];
            const itemId = prior?.documentId ?? environment.createDocumentId();
            if (!prior) {
              state = withPreparedReceipt(state, command.commandId, command.type, rolls, environment.now(), itemId);
              await actor.update({ "system.effects": structuredClone(state) });
            }
            const injury = injuryDataFromResolved(resolved);
            const existingItem = actor.items.get(itemId);
            const [newlyCreated] = existingItem ? [] : await actor.createEmbeddedDocuments("Item", [{ _id: itemId, name: resolved.name, type: "injury", system: injury }], { keepId: true });
            const created = existingItem ?? newlyCreated;
            if (!created) throw new Error("Foundry did not create the Injury Item.");
            const resultData = { actorUuid: actor.uuid, itemId: created.id, itemUuid: created.uuid, injury };
            const reconciled = reconcileActorEffectState(actor, state, true, { additionalContributions: contributionsFromInjury(created.uuid, injury) });
            reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
            await persistReconciledEffectState(actor, reconciled);
            return success(command.type, resultData, event(environment, "injury.created", { ...resultData, priorEffectRevision: command.expectedEffectRevision, effectRevision: reconciled.state.revision, commandId: command.commandId }));
          }
          if (!command.injury) throw new Error("Legacy Injury creation requires Injury data.");
          const injury = validatedInjury(command.injury);
          if (!command.name?.trim()) throw new Error("Injury name is required.");
          const [created] = await actor.createEmbeddedDocuments("Item", [{
            name: command.name.trim(),
            type: "injury",
            system: injury,
          }]);
          if (!created) throw new Error("Foundry did not create the Injury Item.");
          const data = { actorUuid: actor.uuid, itemId: created.id, itemUuid: created.uuid, injury };
          return success(command.type, data, event(environment, "injury.created", data));
        }
        case "injury.remove": {
          requireGm(environment, "remove an Injury");
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.reason.trim()) throw new Error("Injury removal requires an audit reason.");
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          const item = getEmbeddedItem(actor, command.injuryItemId, ["injury"]);
          const injury = item.system as InjuryData;
          const sourceContributions = contributionsFromInjury(item.uuid, injury);
          const preserved = command.disposition === "preservePermanentEffects" ? sourceContributions.filter((value) => {
            const definition = value.effect.definition;
            return value.lifecycle === "preservedPermanent" || ((definition.type === "anatomy" || definition.type === "quantityLoss") && definition.permanence === "permanent");
          }).map((value) => ({ ...structuredClone(value), id: `preserved:${command.commandId}:${value.effectIndex}`, sourceUuid: `ActorEffect.${actor.uuid}`, sourceType: "manual" as const, lifecycle: "preservedPermanent" as const, reason: command.reason.trim() })) : [];
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state.manualContributions.push(...preserved);
          await actor.update({ "system.effects": structuredClone(state) });
          if (!actor.deleteEmbeddedDocuments) throw new Error("Actor does not support embedded Injury deletion.");
          await actor.deleteEmbeddedDocuments("Item", [item.id], { witchIronEffectCommand: true });
          const resultData = { actorUuid: actor.uuid, injuryItemId: item.id, disposition: command.disposition, preservedContributionIds: preserved.map((value) => value.id) };
          const reconciled = reconcileActorEffectState(actor, state, true, { excludedSourceUuids: [item.uuid] });
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "injury.removed", { ...resultData, reason: command.reason.trim(), priorEffectRevision: command.expectedEffectRevision, effectRevision: reconciled.state.revision, commandId: command.commandId }));
        }
        case "anatomy.correct": {
          requireGm(environment, "correct anatomy");
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.reason.trim()) throw new Error("Anatomy correction requires an audit reason.");
          if (command.effect.definition.type !== "anatomy" && command.effect.definition.type !== "quantityLoss") throw new Error("Anatomy corrections require an anatomy or quantity-loss effect.");
          const authoritativeTargetIds = [...resolveAnatomySelector(HUMANOID_ANATOMY_PROFILE, command.effect.definition.selector)];
          if (!authoritativeTargetIds.length) throw new Error("Anatomy correction selector does not match this anatomy profile.");
          if (command.effect.targetInstanceIds.length && !sameIds(command.effect.targetInstanceIds, authoritativeTargetIds)) {
            throw new Error("Anatomy correction targets do not match the authoritative selector.");
          }
          if (command.effect.definition.type === "quantityLoss") {
            if (command.effect.resolution !== "resolved" || !Number.isInteger(command.effect.resolvedQuantity) || command.effect.resolvedQuantity! < 0) {
              throw new Error("Quantity-loss corrections require a resolved non-negative quantity.");
            }
          }
          const authoritativeEffect = { ...structuredClone(command.effect), targetInstanceIds: authoritativeTargetIds };
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          state.anatomyOverrides.push({ id: `override:${command.commandId}`, sourceUuid: `ActorEffect.${actor.uuid}`, sourceType: "override", effectIndex: authoritativeEffect.effectIndex, lifecycle: "active", effect: authoritativeEffect, occurredAt: environment.now(), reason: command.reason.trim() });
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, contributionId: `override:${command.commandId}`, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "anatomy.corrected", { ...resultData, reason: command.reason.trim(), priorEffectRevision: command.expectedEffectRevision, commandId: command.commandId }));
        }
        case "anatomy.reconcile": {
          requireGm(environment, "reconcile anatomy");
          const actor = await getActor(environment, command.actorUuid, true);
          if (!command.reason.trim()) throw new Error("Anatomy reconciliation requires an audit reason.");
          let state = readActorEffectState(actor);
          const prior = findReceipt(state, command.commandId);
          if (prior?.state === "applied" && prior.result) return { ok: true, commandType: command.type, data: structuredClone(prior.result), events: [] };
          assertEffectRevision(state, command.expectedEffectRevision);
          state = withPreparedReceipt(state, command.commandId, command.type, [], environment.now());
          const reconciled = reconcileActorEffectState(actor, state);
          const resultData = { actorUuid: actor.uuid, effectRevision: reconciled.state.revision };
          reconciled.state = completeReceipt(reconciled.state, command.commandId, resultData);
          await persistReconciledEffectState(actor, reconciled);
          return success(command.type, resultData, event(environment, "anatomy.reconciled", { ...resultData, reason: command.reason.trim(), priorEffectRevision: command.expectedEffectRevision, commandId: command.commandId }));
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

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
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
  itemIdOrUuid: string,
  allowedTypes: readonly string[],
): FoundryItemDocument {
  const uuidId = itemIdOrUuid.split(".").at(-1) ?? itemIdOrUuid;
  const direct = actor.items.get(itemIdOrUuid) ?? actor.items.get(uuidId);
  const candidates = [...actor.items].map((entry) => (
    Array.isArray(entry) ? entry[1] : entry
  )) as FoundryItemDocument[];
  const item = direct ?? candidates.find((candidate) => (
    candidate.uuid === itemIdOrUuid || candidate.id === itemIdOrUuid
  ));
  if (!item) throw new Error(`Embedded Item not found on ${actor.name}: ${itemIdOrUuid}`);
  if (item.parent !== actor) throw new Error(`Item ${itemIdOrUuid} does not belong to ${actor.name}.`);
  if (!allowedTypes.includes(item.type)) {
    throw new Error(`Item ${itemIdOrUuid} must be ${allowedTypes.join(" or ")}; received ${item.type}.`);
  }
  return item;
}

function assertSupportedWearQualities(item: FoundryItemDocument): void {
  if ((item.system.traitIds ?? []).includes("meteoric-iron")) throw new Error(`${item.name} is Meteoric Iron and cannot gain Wear.`);
  const unsupported = unsupportedWeaponQualityIds((item.system as WeaponData).traitIds ?? []);
  if (unsupported.length) throw new Error(`Unsupported Weapon qualities: ${unsupported.join(", ")}.`);
}

function assertArmorWearAllowed(item: FoundryItemDocument): void {
  if ((item.system.traitIds ?? []).includes("meteoric-iron")) throw new Error(`${item.name} is Meteoric Iron and cannot gain Wear.`);
  if ((item.system.traitIds ?? []).some((id: string) => id === "scaled" || id.startsWith("scaled:"))) throw new Error(`${item.name} is Scaled and cannot use Battle Wear.`);
}

export function equipmentSourceRevision(item: FoundryItemDocument): string {
  const mechanical = structuredClone(item.system) as Record<string, unknown>;
  delete mechanical.commandReceipts;
  return stableHash({ itemUuid: item.uuid, type: item.type, system: mechanical });
}

function equipmentCommandHash(command: Extract<WitchIronCommand, { type: "equipment.applyWear" | "equipment.setWear" }>): string {
  return stableHash(command);
}

function equipmentReceipts(item: FoundryItemDocument): EquipmentCommandReceiptV1[] {
  return Array.isArray(item.system.commandReceipts) ? structuredClone(item.system.commandReceipts) : [];
}

function existingEquipmentReceipt(item: FoundryItemDocument, commandId: string, commandHash: string): EquipmentCommandReceiptV1 | undefined {
  const receipt = equipmentReceipts(item).find((candidate) => candidate.commandId === commandId);
  if (receipt && receipt.commandHash !== commandHash) throw new Error("COMMAND_ID_REUSE_CONFLICT");
  return receipt?.state === "applied" ? receipt : undefined;
}

function equipmentWearSnapshot(item: FoundryItemDocument): number | Record<HitLocation, number> {
  return item.type === "weapon"
    ? Number(item.system.wear ?? 0)
    : structuredClone(item.system.wearByLocation ?? Object.fromEntries(HIT_LOCATIONS.map((location) => [location, 0])));
}

function applyEquipmentChangesLocally(item: FoundryItemDocument, changes: Record<string, unknown>): void {
  for (const [path, value] of Object.entries(changes)) {
    if (path === "system.wear") item.system.wear = value;
    else if (path.startsWith("system.wearByLocation.")) {
      const location = path.slice("system.wearByLocation.".length);
      item.system.wearByLocation ??= {};
      item.system.wearByLocation[location] = value;
    }
  }
}

function makeEquipmentReceipt(
  commandId: string,
  commandType: EquipmentCommandReceiptV1["commandType"],
  commandHash: string,
  itemSourceRevisionBefore: string,
  itemSourceRevisionAfter: string,
  previousWear: number | Record<HitLocation, number>,
  resultingWear: number | Record<HitLocation, number>,
  createdAt: number,
  result: Record<string, unknown>,
): EquipmentCommandReceiptV1 {
  return {
    schemaVersion: 1, commandId, commandHash, commandType, state: "applied",
    itemSourceRevisionBefore, itemSourceRevisionAfter, previousWear, resultingWear,
    createdAt, result: structuredClone(result),
  };
}

function stableHash(value: unknown): string {
  const input = stableStringify(value);
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function requireLocation(location: HitLocation | undefined, label: string): HitLocation {
  if (location === undefined) throw new Error(`${label} requires a Hit Location.`);
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
  return location;
}

function validatedInjury(source: NonNullable<Extract<WitchIronCommand, { type: "injury.create" }>["injury"]>): InjuryData {
  if (source.schemaVersion !== undefined && source.schemaVersion !== 1 && source.schemaVersion !== INJURY_SCHEMA_VERSION) {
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
    schemaVersion: INJURY_SCHEMA_VERSION,
    canonicalEntryId: source.canonicalEntryId ?? null,
    targetId: source.targetId ?? null,
    resolvedEffects: structuredClone(source.resolvedEffects ?? []),
    treatment: structuredClone(source.treatment ?? { requirement: "none" }),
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

function requireGm(environment: CommandEnvironment, action: string): void {
  if (!environment.user?.().isGM) throw new Error(`Only a GM may ${action}.`);
}

function injuryDataFromResolved(injury: ResolvedInjury): InjuryData {
  return {
    schemaVersion: INJURY_SCHEMA_VERSION,
    canonicalEntryId: injury.canonicalEntryId ?? null,
    targetId: injury.targetId ?? null,
    generalLocation: injury.generalLocation,
    specificLocationId: injury.specificLocationId,
    specificLocationLabel: injury.specificLocationLabel,
    damage: injury.damage,
    severity: injury.severity,
    description: injury.description,
    effect: injury.effect,
    appliedConditions: injury.appliedConditions.map((value) => ({ ...value })),
    treatmentType: injury.treatmentType,
    treatmentDifficulty: injury.treatmentDifficulty,
    treatmentProcedure: injury.treatmentProcedure ?? "",
    failedTreatment: injury.failedTreatment ?? "",
    afterCare: injury.afterCare ?? "",
    afterCareDifficulty: injury.afterCareDifficulty ?? 0,
    failedAfterCare: injury.failedAfterCare ?? "",
    stabilized: false,
    treated: false,
    resolvedEffects: structuredClone(injury.resolvedEffects ?? []),
    treatment: structuredClone(injury.treatment ?? { requirement: "none" }),
  };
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
    contractVersion: WITCH_IRON_API_VERSION,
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
