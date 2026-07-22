import {
  HIT_LOCATIONS,
  type HitLocation,
  type InjuryRollRequest,
  type RatedCondition,
  type ResolvedInjury,
  type ResolvedInjuryEffect,
} from "@witch-iron/contracts";
import { injurySeverity } from "./combat.ts";
import type { RandomSource } from "./checks.ts";
import { HUMANOID_ANATOMY_PROFILE, resolveAnatomySelector } from "./anatomy.ts";
import { canonicalInjuryEntry, targetLabels } from "./injury-registry.ts";

export function resolveInjury(location: HitLocation, damage: number, request: InjuryRollRequest = {}, random: RandomSource = Math.random): ResolvedInjury {
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
  const severity = injurySeverity(damage);
  if (severity === "deflected") throw new Error("A deflected attack cannot create an Injury.");
  const roll = request.specificLocationRoll ?? Math.floor(random() * 10) + 1;
  if (!Number.isInteger(roll) || roll < 1 || roll > 10) throw new RangeError(`Specific Injury location roll must be an integer from 1 to 10; received ${roll}`);
  const entry = canonicalInjuryEntry(location, roll, damage);
  if (entry.sourceStatus === "unresolved") throw new Error(`The rulebook does not define ${injuryTargetLabel(entry.targetId)} Injury rank ${entry.damageRank}; resolution is blocked.`);
  let suppliedQuantityIndex = 0;
  const resolvedEffects: ResolvedInjuryEffect[] = entry.effects.map((definition, effectIndex) => {
    const targetInstanceIds = definition.type === "anatomy" || definition.type === "quantityLoss" ? [...resolveAnatomySelector(HUMANOID_ANATOMY_PROFILE, definition.selector)] : [];
    if (definition.type !== "quantityLoss") return { effectIndex, definition, targetInstanceIds, resolution: "resolved" };
    const supplied = request.quantityRolls?.[suppliedQuantityIndex++];
    const maximum = definition.formula === "1d4" ? 4 : 10;
    const result = supplied ?? Math.floor(random() * maximum) + 1;
    if (!Number.isInteger(result) || result < 1 || result > maximum) throw new RangeError(`${definition.formula} Injury quantity roll must be an integer from 1 through ${maximum}; received ${result}`);
    return { effectIndex, definition, targetInstanceIds, resolution: "resolved", roll: { formula: definition.formula, result }, resolvedQuantity: result };
  });
  if (request.quantityRolls && suppliedQuantityIndex !== request.quantityRolls.length) throw new Error("Unexpected Injury quantity rolls were supplied.");
  const appliedConditions: RatedCondition[] = entry.effects.filter((effect) => effect.type === "ratedCondition").map((effect) => ({ id: effect.conditionId, rating: effect.rating, ...(effect.location ? { location: effect.location } : {}) }));
  const specificLocationLabel = injuryTargetLabel(entry.targetId);
  const treatmentType = entry.treatment.requirement === "medicalAid" ? "medical-aid" : entry.treatment.requirement;
  return {
    id: `${location}-${entry.targetId.replace(/[^a-zA-Z0-9]+/g, "-")}-${roll}`,
    canonicalEntryId: entry.id,
    targetId: entry.targetId,
    name: entry.name,
    generalLocation: location,
    specificLocationId: entry.targetId,
    specificLocationLabel,
    damage,
    severity,
    description: `${entry.name} at the ${specificLocationLabel}. Injury Severity ${damage}.${treatmentNote(treatmentType, entry.treatment.difficulty ?? 0)}`,
    effect: entry.effectLabel,
    treatmentType,
    treatmentDifficulty: entry.treatment.difficulty ?? 0,
    ...(entry.treatment.procedureId ? { treatmentProcedure: labelId(entry.treatment.procedureId) } : {}),
    ...(entry.treatment.failure ? { failedTreatment: entry.treatment.failure.type === "permanent" ? "Permanent" : labelId(entry.treatment.failure.type) } : {}),
    ...(entry.treatment.afterCare ? { afterCare: labelId(entry.treatment.afterCare.procedureId), afterCareDifficulty: entry.treatment.afterCare.difficulty, failedAfterCare: labelId(entry.treatment.afterCare.failure.diseaseId) } : {}),
    appliedConditions,
    resolvedEffects,
    treatment: entry.treatment,
  };
}

export function specificInjuryLocations(location: HitLocation): readonly string[] {
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
  return Object.freeze(targetLabels(location).map(injuryTargetLabel));
}

function treatmentNote(type: string, difficulty: number): string { return type === "none" ? "" : ` Requires ${type === "surgery" ? "Surgery" : "Medical Aid"} at ${difficulty} Hits.`; }
export function injuryTargetLabel(value: string): string { const parts = value.split("."); const side = parts.at(-1); const base = side === "left" || side === "right" ? parts.at(-2)! : parts.at(-1)!; return `${side === "left" || side === "right" ? `${labelId(side)} ` : ""}${labelId(base)}`; }
function labelId(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
