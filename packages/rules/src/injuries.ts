import {
  HIT_LOCATIONS,
  type HitLocation,
  type InjuryRollRequest,
  type RatedCondition,
  type ResolvedInjury,
} from "@witch-iron/contracts";
import { injurySeverity } from "./combat.ts";
import type { RandomSource } from "./checks.ts";

const SPECIFIC_LOCATIONS: Readonly<Record<HitLocation, readonly string[]>> = {
  head: ["Nose", "Jaw", "Left Ear", "Right Ear", "Left Eye", "Right Eye", "Neck", "Neck", "Skull", "Skull"],
  torso: ["Shoulder", "Chest", "Ribs", "Abdomen", "Spine", "Kidney", "Hip", "Groin", "Back", "Heart"],
  leftArm: ["Left Shoulder", "Left Upper Arm", "Left Elbow", "Left Forearm", "Left Wrist", "Left Palm", "Left Thumb", "Left Fingers", "Left Hand", "Left Arm"],
  rightArm: ["Right Shoulder", "Right Upper Arm", "Right Elbow", "Right Forearm", "Right Wrist", "Right Palm", "Right Thumb", "Right Fingers", "Right Hand", "Right Arm"],
  leftLeg: ["Left Hip", "Left Thigh", "Left Knee", "Left Shin", "Left Calf", "Left Ankle", "Left Heel", "Left Foot", "Left Toes", "Left Leg"],
  rightLeg: ["Right Hip", "Right Thigh", "Right Knee", "Right Shin", "Right Calf", "Right Ankle", "Right Heel", "Right Foot", "Right Toes", "Right Leg"],
};

export function resolveInjury(
  location: HitLocation,
  damage: number,
  request: InjuryRollRequest = {},
  random: RandomSource = Math.random,
): ResolvedInjury {
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
  const severity = injurySeverity(damage);
  if (severity === "deflected") throw new Error("A deflected attack cannot create an Injury.");
  const roll = request.specificLocationRoll ?? Math.floor(random() * 10) + 1;
  if (!Number.isInteger(roll) || roll < 1 || roll > 10) {
    throw new RangeError(`Specific Injury location roll must be an integer from 1 to 10; received ${roll}`);
  }
  const label = SPECIFIC_LOCATIONS[location][roll - 1]!;
  const id = `${location}-${slug(label)}-${roll}`;
  const conditions = conditionsFor(severity, location, damage);
  const treatmentType = severity === "minor" ? "medical-aid" : "chirurgy";
  const treatmentDifficulty = severity === "minor" ? 10 : severity === "major" ? 20 : 30;
  return {
    id,
    name: `${label} Injury`,
    generalLocation: location,
    specificLocationId: id,
    specificLocationLabel: label,
    damage,
    severity,
    description: `Provisional legacy-table injury at ${label}.`,
    effect: conditions.map((condition) => `${condition.id} ${condition.rating}`).join(", "),
    treatmentType,
    treatmentDifficulty,
    appliedConditions: conditions,
  };
}

export function specificInjuryLocations(location: HitLocation): readonly string[] {
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
  return Object.freeze([...SPECIFIC_LOCATIONS[location]]);
}

function conditionsFor(
  severity: "minor" | "major" | "severe",
  location: HitLocation,
  damage: number,
): RatedCondition[] {
  if (severity === "minor") return [{ id: "pain", rating: Math.max(1, Math.min(3, damage)) }];
  if (severity === "major") return [{ id: "trauma", rating: 2, location }];
  return [
    { id: "trauma", rating: 3, location },
    { id: "bleed", rating: Math.max(1, Math.min(4, damage - 5)) },
  ];
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
