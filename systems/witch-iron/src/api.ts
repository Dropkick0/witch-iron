import { WITCH_IRON_API_VERSION, type ArmorWearAllocation, type CheckContext, type WitchIronSystemApi } from "@witch-iron/contracts";
import {
  overwhelmModifier,
  resolveCheck,
  resolveCombatDamage,
  resolveMobDamage,
  resolveQuarrel,
  sizeModifier,
} from "@witch-iron/rules";
import { createCommandExecutor } from "./commands.ts";
import { buildActorCombatProfile } from "./combat-profile.ts";
import { coverViewForWorkflow, legalActionsForWorkflow, legalPreviewsForWorkflow, previewDamageForWorkflow, workflowForMessage } from "./combat-workflow.ts";
import { executeCombatThroughSocket } from "./socket.ts";
import { previewCheck } from "./check-builder.ts";
import { buildActorAnatomyProfile, legalAnatomyActionsForActor } from "./anatomy-profile.ts";
import { normalizeCombatInstinctProfile } from "./combat-instincts.ts";
import { buildMobProjection, normalizeMobState } from "./mob-state.ts";

export function createSystemApi(): WitchIronSystemApi {
  const executeLocal = createCommandExecutor();
  const execute: WitchIronSystemApi["commands"]["execute"] = (command) =>
    (command.type.startsWith("combat.") || command.type.startsWith("mob.")) && !game.user.isGM
      ? executeCombatThroughSocket(command)
      : executeLocal(command);
  const lookupEnvironment = {
    user: () => ({ id: game.user.id, isGM: game.user.isGM }),
    resolveActor: async (uuid: string) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "Actor" ? document : null;
    },
    resolveMessage: async (uuid: string) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "ChatMessage" ? document : null;
    },
    createId: () => foundry.utils.randomID(32),
  };
  return Object.freeze({
    version: WITCH_IRON_API_VERSION,
    checks: Object.freeze({ resolve: resolveCheck, async preview(context: CheckContext) {
      const document = await fromUuid(context.actorUuid);
      if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${context.actorUuid}`);
      return previewCheck(document, context);
    } }),
    quarrels: Object.freeze({ resolve: resolveQuarrel }),
    combat: Object.freeze({
      resolveDamage: resolveCombatDamage,
      resolveMobDamage,
      overwhelmModifier,
      sizeModifier,
      resolveDamagePreview: resolveCombatDamage,
      async profileForActor(actorUuid: string, selectedWeaponItemId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return buildActorCombatProfile(document, selectedWeaponItemId);
      },
      workflowForMessage: (messageUuid: string) => workflowForMessage(lookupEnvironment, messageUuid),
      legalActionsForWorkflow: (messageUuid: string, userId?: string) => legalActionsForWorkflow(lookupEnvironment, messageUuid, userId),
      coverViewForWorkflow: (messageUuid: string) => coverViewForWorkflow(lookupEnvironment, messageUuid),
      legalPreviewsForWorkflow: (messageUuid: string) => legalPreviewsForWorkflow(lookupEnvironment, messageUuid),
      previewDamageForWorkflow: (messageUuid: string, weaponWear: number, armorWearAllocations: readonly ArmorWearAllocation[], locationPath?: readonly import("@witch-iron/contracts").HitLocation[]) => previewDamageForWorkflow(lookupEnvironment, messageUuid, weaponWear, armorWearAllocations, locationPath),
    }),
    combatInstincts: Object.freeze({
      async profileForActor(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor" || document.system.stats?.score === undefined) throw new Error(`NPC Actor not found: ${actorUuid}`);
        return freezeDeep(structuredClone(normalizeCombatInstinctProfile(document.system.combatInstincts)));
      },
      async proposalForWorkflow(messageUuid: string, proposalId?: string) {
        const record = await workflowForMessage(lookupEnvironment, messageUuid);
        const proposals = record?.proposals ?? [];
        const proposal = proposalId ? proposals.find((value) => value.proposalId === proposalId) : [...proposals].reverse().find((value) => value.valid);
        return proposal ? freezeDeep(structuredClone(proposal)) : undefined;
      },
    }),
    anatomy: Object.freeze({
      async profileForActor(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return buildActorAnatomyProfile(document);
      },
      async legalActionsForActor(actorUuid: string, userId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return legalAnatomyActionsForActor(document, userId);
      },
    }),
    mobs: Object.freeze({
      async getProfile(actorUuid: string, userId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const user = userId ? game.users.get(userId) : game.user;
        return buildMobProjection(document, { id: user?.id ?? "", isGM: user?.isGM === true });
      },
      async getLegalActions(actorUuid: string, userId?: string) {
        return (await this.getProfile(actorUuid, userId)).legalActions;
      },
      async previewDamage(actorUuid: string, finalDamage: number, areaRadiusFeet?: number) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const state = normalizeMobState(document.system.mob, document.uuid);
        if (!state.enabled) throw new Error("This NPC is not configured as a Mob.");
        return freezeDeep(resolveMobDamage({ bodies: state.bodies, netDamage: finalDamage, ...(areaRadiusFeet === undefined ? {} : { areaRadiusFeet }) }));
      },
      async getAttackSequence(workflowMessageUuid: string) {
        const document = await fromUuid(workflowMessageUuid);
        const sequence = document?.documentName === "ChatMessage" ? document.flags.witchIron?.mobAttackSequence : undefined;
        return sequence ? freezeDeep(structuredClone(sequence)) : undefined;
      },
      async getRoutCheckpoint(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        const checkpoint = normalizeMobState(document.system.mob, document.uuid).routCheckpoint;
        return checkpoint ? freezeDeep(structuredClone(checkpoint)) : undefined;
      },
      async getFormation(actorUuid: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return freezeDeep(structuredClone(normalizeMobState(document.system.mob, document.uuid).formation));
      },
    }),
    commands: Object.freeze({ execute }),
  });
}

function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
