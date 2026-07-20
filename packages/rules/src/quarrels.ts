import type { QuarrelRequest, QuarrelResult } from "@witch-iron/contracts";
import { resolveCheck, type RandomSource } from "./checks.ts";

export function resolveQuarrel(
  request: QuarrelRequest,
  random: RandomSource = Math.random,
): QuarrelResult {
  const initiator = resolveCheck(request.initiator, random);
  const opposition = resolveCheck(request.opposition, random);
  const netHits = initiator.hits - opposition.hits;

  return {
    initiator,
    opposition,
    netHits,
    outcome: netHits >= 1 ? "victory" : netHits === 0 ? "victory-at-cost" : "failure",
  };
}
