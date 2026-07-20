import type { CheckRequest, CheckResult } from "@witch-iron/contracts";

export type RandomSource = () => number;

export function rollD100(random: RandomSource = Math.random): number {
  return Math.floor(random() * 100) + 1;
}

export function reverseD100(roll: number): number {
  assertD100(roll);
  if (roll === 100) return 100;
  const tens = Math.floor(roll / 10);
  const units = roll % 10;
  const reversed = units * 10 + tens;
  return reversed === 0 ? 100 : reversed;
}

export function resolveCheck(
  request: CheckRequest,
  random: RandomSource = Math.random,
): CheckResult {
  assertTarget(request.target);
  const originalRoll = request.roll ?? rollD100(random);
  assertD100(originalRoll);

  const reversedRoll = request.reverse ? reverseD100(originalRoll) : originalRoll;
  const luckModifier = request.luckModifier ?? 0;
  if (!Number.isInteger(luckModifier)) throw new RangeError(`Luck modifier must be an integer; received ${luckModifier}`);
  const roll = Math.min(100, Math.max(1, reversedRoll + luckModifier));
  const modifiedTarget = request.target + (request.difficultyModifier ?? 0);
  const succeeded = roll <= modifiedTarget;
  const double = roll !== 100 && Math.floor(roll / 10) === roll % 10;
  // Spending Luck suppresses only the special Doubles result. Numeric critical
  // and fumble bands still use the final, post-Reverse/post-Luck roll.
  const critical = succeeded && (roll <= 5 || (double && luckModifier === 0));
  const fumble = !succeeded && (roll >= 96 || (double && luckModifier === 0));
  const rollTens = roll === 100 ? 10 : Math.floor(roll / 10);
  const targetTens = Math.floor(modifiedTarget / 10);

  let naturalHits = succeeded ? rollTens : targetTens - rollTens;
  if (critical) naturalHits = Math.max(6, naturalHits);
  if (fumble) naturalHits = Math.min(-6, naturalHits);

  return {
    target: request.target,
    modifiedTarget,
    originalRoll,
    roll,
    reversed: Boolean(request.reverse),
    naturalHits,
    // +Hits (including Skills) benefit successful Checks only.
    hits: naturalHits + (succeeded ? (request.hitModifier ?? 0) : 0),
    outcome: critical ? "critical" : fumble ? "fumble" : succeeded ? "success" : "failure",
  };
}

function assertD100(roll: number): void {
  if (!Number.isInteger(roll) || roll < 1 || roll > 100) {
    throw new RangeError(`d100 roll must be an integer from 1 to 100; received ${roll}`);
  }
}

function assertTarget(target: number): void {
  if (!Number.isFinite(target) || target < 0) {
    throw new RangeError(`Check target must be a non-negative number; received ${target}`);
  }
}
