import type { CombatActionId, CombatAttackManeuver, CombatAttackMode, CombatResponseManeuver } from "@witch-iron/contracts";

export interface AttackManeuverDefinition {
  id: CombatAttackManeuver;
  label: string;
  hitModifier: number;
  modes: readonly CombatAttackMode[];
  actionIds: readonly CombatActionId[];
  requiresCalledShot?: boolean;
}

export interface ResponseManeuverDefinition {
  id: CombatResponseManeuver;
  label: string;
  hitModifier: number;
  modes: readonly CombatAttackMode[];
  actionIds: readonly CombatActionId[];
  canCounterInjure: boolean;
  movementInstruction?: string;
}

export const ATTACK_MANEUVERS: readonly AttackManeuverDefinition[] = Object.freeze([
  { id: "standard", label: "Standard", hitModifier: 0, modes: ["melee", "ranged"], actionIds: ["weaponAttack"] },
  { id: "charge", label: "Charge · +2 Hits", hitModifier: 2, modes: ["melee"], actionIds: ["weaponAttack"] },
  { id: "calledShot", label: "Called Shot · −4 Hits", hitModifier: -4, modes: ["melee", "ranged"], actionIds: ["weaponAttack"], requiresCalledShot: true },
]);

export const RESPONSE_MANEUVERS: readonly ResponseManeuverDefinition[] = Object.freeze([
  { id: "melee", label: "Weapon Response · may counter-injure", hitModifier: 0, modes: ["melee", "ranged"], actionIds: ["weaponResponse"], canCounterInjure: true },
  { id: "dodge", label: "Dodge · avoids damage only", hitModifier: 0, modes: ["melee", "ranged"], actionIds: ["dodge"], canCounterInjure: false },
  { id: "giveGround", label: "Give Ground · +2 Hits", hitModifier: 2, modes: ["melee", "ranged"], actionIds: ["dodge"], canCounterInjure: false,
    movementInstruction: "Move 10 feet away in the attacker's chosen direction; a second consecutive use causes Prone." },
  { id: "brace", label: "Brace · +2 Hits, no counter-injury", hitModifier: 2, modes: ["melee"], actionIds: ["weaponResponse"], canCounterInjure: false },
]);

export function attackManeuverDefinition(id: string, mode: CombatAttackMode): AttackManeuverDefinition {
  const definition = ATTACK_MANEUVERS.find((entry) => entry.id === id && entry.modes.includes(mode));
  if (!definition) throw new Error(`${id} is not a valid maneuver for a ${mode} attack.`);
  return definition;
}

export function responseManeuverDefinition(id: string, mode: CombatAttackMode): ResponseManeuverDefinition {
  // Persisted 0.6 cards used lightFoot. It is a compatibility alias for the
  // same Dodge action, never a second player-facing response.
  const normalized = id === "lightFoot" ? "dodge" : id;
  const definition = RESPONSE_MANEUVERS.find((entry) => entry.id === normalized && entry.modes.includes(mode));
  if (!definition) throw new Error(`${id} is not a valid response to a ${mode} attack.`);
  return definition;
}
