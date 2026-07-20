import { WITCH_IRON_API_VERSION, type WitchIronSystemApi } from "@witch-iron/contracts";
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
import { legalActionsForWorkflow, workflowForMessage } from "./combat-workflow.ts";
import { executeCombatThroughSocket } from "./socket.ts";

export function createSystemApi(): WitchIronSystemApi {
  const executeLocal = createCommandExecutor();
  const execute: WitchIronSystemApi["commands"]["execute"] = (command) =>
    command.type.startsWith("combat.") && !game.user.isGM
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
  };
  return Object.freeze({
    version: WITCH_IRON_API_VERSION,
    checks: Object.freeze({ resolve: resolveCheck }),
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
    }),
    commands: Object.freeze({ execute }),
  });
}
