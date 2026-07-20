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

export function createSystemApi(): WitchIronSystemApi {
  const execute = createCommandExecutor();
  return Object.freeze({
    version: WITCH_IRON_API_VERSION,
    checks: Object.freeze({ resolve: resolveCheck }),
    quarrels: Object.freeze({ resolve: resolveQuarrel }),
    combat: Object.freeze({
      resolveDamage: resolveCombatDamage,
      resolveMobDamage,
      overwhelmModifier,
      sizeModifier,
      async profileForActor(actorUuid: string, selectedWeaponItemId?: string) {
        const document = await fromUuid(actorUuid);
        if (!document || document.documentName !== "Actor") throw new Error(`Actor not found: ${actorUuid}`);
        return buildActorCombatProfile(document, selectedWeaponItemId);
      },
    }),
    commands: Object.freeze({ execute }),
  });
}
