import type { CombatAttackManeuver, CombatAttackMode, CombatResponseManeuver } from "@witch-iron/contracts";

export interface AttackManeuverDefinition {
  id: CombatAttackManeuver;
  label: string;
  hitModifier: number;
  modes: readonly CombatAttackMode[];
  requiresCalledShot?: boolean;
}

export interface ResponseManeuverDefinition {
  id: CombatResponseManeuver;
  label: string;
  hitModifier: number;
  modes: readonly CombatAttackMode[];
  canCounterInjure: boolean;
  movementInstruction?: string;
}

export const ATTACK_MANEUVERS: readonly AttackManeuverDefinition[] = Object.freeze([
  { id: "standard", label: "Standard", hitModifier: 0, modes: ["melee", "ranged"] },
  { id: "charge", label: "Charge · +2 Hits", hitModifier: 2, modes: ["melee"] },
  { id: "calledShot", label: "Called Shot · −4 Hits", hitModifier: -4, modes: ["melee", "ranged"], requiresCalledShot: true },
]);

export const RESPONSE_MANEUVERS: readonly ResponseManeuverDefinition[] = Object.freeze([
  { id: "melee", label: "Melee · may counter-injure", hitModifier: 0, modes: ["melee"], canCounterInjure: true },
  { id: "lightFoot", label: "Light-Foot · dodge only", hitModifier: 0, modes: ["melee", "ranged"], canCounterInjure: false },
  { id: "giveGround", label: "Give Ground · +2, dodge only", hitModifier: 2, modes: ["melee", "ranged"], canCounterInjure: false,
    movementInstruction: "Move 10 feet away in the attacker's chosen direction; a second consecutive use causes Prone." },
  { id: "brace", label: "Brace · +2, no damage (readied)", hitModifier: 2, modes: ["melee"], canCounterInjure: false },
]);

export function attackManeuverDefinition(id: string, mode: CombatAttackMode): AttackManeuverDefinition {
  const definition = ATTACK_MANEUVERS.find((entry) => entry.id === id && entry.modes.includes(mode));
  if (!definition) throw new Error(`${id} is not a valid maneuver for a ${mode} attack.`);
  return definition;
}

export function responseManeuverDefinition(id: string, mode: CombatAttackMode): ResponseManeuverDefinition {
  const definition = RESPONSE_MANEUVERS.find((entry) => entry.id === id && entry.modes.includes(mode));
  if (!definition) throw new Error(`${id} is not a valid response to a ${mode} attack.`);
  return definition;
}
