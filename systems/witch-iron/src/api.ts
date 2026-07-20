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
    }),
    commands: Object.freeze({ execute }),
  });
}
