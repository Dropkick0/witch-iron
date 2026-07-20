import {
  HIT_LOCATIONS,
  RATED_CONDITION_IDS,
  type HitLocation,
  type InjuryRollRequest,
  type RatedCondition,
  type RatedConditionId,
  type ResolvedInjury,
} from "@witch-iron/contracts";
import { injurySeverity } from "./combat.ts";
import type { RandomSource } from "./checks.ts";

interface CanonicalInjuryTable {
  location: string;
  effects: readonly string[];
}

const table = (location: string, ...effects: string[]): CanonicalInjuryTable => Object.freeze({ location, effects: Object.freeze(effects) });

const nose = table("Nose",
  "Swollen Nose, Pain 1", "Nose Slash, Bleed 1", "Lose Smell, Trauma 2", "Nostril Ripped, Pain 2", "Bridge Gash, Bleed 2",
  "Bent & Broken, Pain 2‡", "Split Down Middle, Bleed 3", "Mangled, Lost Nose; Pain 2‡", "Removed, Lost Nose; Bleed 3", "Driven into Brain, Dead");
const jaw = table("Jaw",
  "Swollen Cheek, Pain 1", "Missing Teeth, Pain 2; d10 Lost", "Gushing Mouth, Bleed 1", "Hard Hit, Fall Prone", "Dislocated Jaw, Pain 2",
  "Tongue Cut, Speechless*", "Broken Jaw, Trauma 3‡", "Out Cold, Helpless 3", "Detached, Lost Jaw‡; Bleed 3", "Straight to Brain Stem, Dead");
const ear = table("Ear",
  "Tenderized Ear, Deaf 2", "Ear Infection, Pain 1", "Cauliflower Ear, Deaf 3", "Discombobulated, Stun 1", "Tinnitus, Deaf 2‡",
  "Half-Severed, Bleed 2", "Ear Drum Burst, Stun 2", "Ripped Off, Lost Ear; Bleed 2", "Hearing Loss, Deaf 4‡", "…And Out the Other, Dead");
const eye = table("Eye",
  "Black Eye, Blind 1", "Sliced Brow, Bleed 1", "Double-Vision, Blind 2", "Cut Orbit, Bleed 2", "Swollen Shut, Blind 3",
  "Lid Removed, Pain 2*", "Severe Injury, Blind 4", "Popped Out, Lost Eye‡", "Destroyed, Lost Eye; Bleed 4", "Run Through, Brain Dead");

const POPPED_OUT_EYE_TREATMENT = Object.freeze({
  name: "Popped Out Eye",
  treatmentType: "surgery",
  treatmentProcedure: "Eye Reinsertion",
  treatmentDifficulty: 6,
  failedTreatment: "Permanent",
  afterCare: "Clean Up",
  afterCareDifficulty: 3,
  failedAfterCare: "Consumption",
});
const neck = table("Neck",
  "Bruised Neck, Pain 1", "Nicked Throat, Bleed 2", "Whiplash, Pain 2", "Gashed Neck, Bleed 3", "Gasping, Stun 1",
  "Open Wound, Bleed 4", "Larynx Shut, Speechless‡", "Trachea Injury, Suffocate*", "Broken Neck, Helpless 5‡", "Head Torn Off, Dead");
const skull = table("Skull",
  "Vision Blurred, Blind 1", "Shocked, Stun 1", "Brain Bruised, Pain 2", "Amnesia, Stun 2; Forget d6 min", "Black Out, Helpless 1",
  "Concussion, Stun 3", "Out Cold, Helpless 2", "Brain Damage, Pain 5‡", "Skull Fracture, Helpless 5‡", "Brain Destroyed, Dead");

const shoulder = table("Shoulder",
  "Tenderized, Pain 1", "Beaten, Disarm", "Chipped, Pain 2", "Torn Rotator Cuff, Trauma 1", "Nerve Damage, Disarm; Pain 3",
  "Dislocated, Lost Arm*", "Fractured, Trauma 2", "Shattered, Lost Arm‡", "Torn Off, Lost Arm; Bleed 5", "Deflect into Neck, Dead");
const pelvis = table("Pelvis",
  "Bruised, Pain 1", "Checked, Fall Prone", "Chipped, Trauma 1", "Nerve Struck, Stun 1", "Hairline Fracture, Trauma 2",
  "Smashed Groin, Stun 2", "Major Break, Trauma 3", "Torn Artery, Bleed 3", "Shattered, Lost Legs‡; Pain 5", "Cut Abdominal Aorta, Dead");
const ribCage = table("Rib Cage",
  "Throbbing Hit, Pain 1", "Organ Press, Fall Prone", "Fractured Rib, Trauma 1", "Nerve Struck, Stun 1", "Few Broken Ribs, Trauma 2",
  "Vessel Rip, Bleed 2", "Many Broken Ribs, Trauma 3", "Bone Shrapnel, Bleed 4", "Severed Spine, Helpless 5‡", "Chopped in Half, Dead");
const guts = table("Guts",
  "Bruised, Pain 1", "Checked, Fall Prone", "Internal Bleed, Bleed 1", "Vomiting, Stun 1", "Punctured Gut, Bleed 2",
  "Ripped Abs, Pain 2*; Bleed 2", "Lining Damage, Pain 3", "Exposed Intestine, Bleed 4", "Fecal Seep, Poison 5", "Disemboweled, Dead");
const liverKidney = table("Liver/Kidney",
  "Bruised, Pain 1", "Shocked, Fall Prone", "Nick, Bleed 1", "Spasmed, Stun 1", "Profuse Bleeding, Bleed 2",
  "Organ Leak, Poison 2", "Rupture, Bleed 3", "Toxic Shock, Poison 4", "Extraction, Bleed 5", "Lacerated Vena Cava, Dead");
const heartLung = table("Heart/Lung",
  "Knocked out Wind, Stun 1", "Heart Bounce, Fall Prone", "Interrupt Breathing, Stun 2", "Bruised Heart, Trauma 1", "Paralyzed Diaphragm, Stun 3",
  "Heart Damage, Trauma 2", "Bleeding Lung, Bleed 5", "Punctured Lung, Suffocate*", "Nicked Heart, Bleed 7", "Heart Ripped Out, Dead");

const hand = table("Hand",
  "Bruised, Pain 1", "Bashed, Disarmed", "Twisted Wrist, Trauma 1", "Nerve Struck, Pain 2", "Hairline Fracture, Trauma 2",
  "Transfixed, Pain 1; Bleed 1", "Broken Carpal, Trauma 3", "Cut, d4 Lost Fingers; Bleed 1", "Mangled, Lost Hand‡; Bleed 2", "Severed, Lost Hand; Bleed 3");
const forearm = table("Forearm",
  "Bruised, Pain 1", "Battered, Disarmed", "Extended Elbow, Trauma 1", "Nerve Struck, Pain 2", "Hairline Fracture, Trauma 2",
  "Transfixed, Pain 1; Bleed 2", "Broken Ulna, Trauma 3", "Torn Artery, Bleed 3", "Rent, Lost Forearm‡; Bleed 3", "Split, Lost Forearm; Bleed 4");
const upperArm = table("Upper Arm",
  "Bruised, Pain 1", "Beaten, Disarmed", "Tendon Sprain, Trauma 1", "Nerve Struck, Pain 2", "Hairline Fracture, Trauma 2",
  "Transfixed, Pain 1; Bleed 2", "Broken Humerus, Trauma 3", "Ripped Artery, Bleed 4", "Maimed, Lost Arm‡; Bleed 4", "Severed, Lost Arm; Bleed 5");
const foot = table("Foot",
  "Bruised, Pain 1", "Bashed, Fall Prone", "Twisted Ankle, Trauma 1", "Nerve Struck, Pain 2", "Hairline Fracture, Trauma 2",
  "Transfixed, Pain 1; Bleed 1", "Broken Tarsal, Trauma 3", "Hacked, d4 Lost Toes; Bleed 1", "Mangled, Lost Foot‡; Bleed 2", "Severed, Lost Foot; Bleed 3");
const shin = table("Shin",
  "Bruised, Pain 1", "Battered, Fall Prone", "Extended Knee, Trauma 1", "Nerve Struck, Pain 2", "Hairline Fracture, Trauma 2",
  "Transfixed, Pain 1; Bleed 2", "Broken Tibia, Trauma 3", "Torn Artery, Bleed 3", "Mutilated, Lost Shin‡; Bleed 3", "Severed, Lost Shin; Bleed 4");
const thigh = table("Thigh",
  "Bruised, Pain 1", "Beaten, Fall Prone", "Tendon Sprain, Trauma 1", "Nerve Struck, Pain 2", "Hairline Fracture, Trauma 2",
  "Transfixed, Pain 1; Bleed 2", "Broken Femur, Trauma 3", "Ripped Artery, Bleed 4", "Maimed, Lost Leg‡; Bleed 4", "Severed, Lost Leg; Bleed 5");

const CANONICAL_TABLES: Readonly<Record<HitLocation, readonly CanonicalInjuryTable[]>> = Object.freeze({
  head: Object.freeze([nose, jaw, ear, ear, eye, eye, neck, neck, skull, skull]),
  torso: Object.freeze([shoulder, shoulder, pelvis, pelvis, ribCage, ribCage, guts, guts, liverKidney, heartLung]),
  leftArm: Object.freeze([hand, hand, hand, forearm, forearm, forearm, forearm, upperArm, upperArm, upperArm]),
  rightArm: Object.freeze([hand, hand, hand, forearm, forearm, forearm, forearm, upperArm, upperArm, upperArm]),
  leftLeg: Object.freeze([foot, foot, foot, shin, shin, shin, shin, thigh, thigh, thigh]),
  rightLeg: Object.freeze([foot, foot, foot, shin, shin, shin, shin, thigh, thigh, thigh]),
});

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

  const selectedTable = CANONICAL_TABLES[location][roll - 1]!;
  const raw = selectedTable.effects[Math.min(10, Math.max(1, Math.floor(damage))) - 1]!;
  const comma = raw.indexOf(",");
  const injuryRank = Math.min(10, Math.max(1, Math.floor(damage)));
  const treatmentPlan = selectedTable === eye && injuryRank === 8 ? POPPED_OUT_EYE_TREATMENT : undefined;
  const name = treatmentPlan?.name ?? stripTreatmentMarker(comma < 0 ? raw : raw.slice(0, comma)).trim();
  const effect = stripTreatmentMarker(comma < 0 ? "No additional effect" : raw.slice(comma + 1)).trim();
  const locationLabel = sidedLocation(location, selectedTable.location, roll);
  const id = `${location}-${slug(locationLabel)}-${roll}`;
  const treatmentType = treatmentPlan?.treatmentType ?? (raw.includes("‡") ? "surgery" : raw.includes("*") ? "medical-aid" : "none");
  const treatmentDifficulty = treatmentPlan?.treatmentDifficulty ?? (treatmentType === "surgery" ? damage : treatmentType === "medical-aid" ? Math.ceil(damage / 2) : 0);
  const conditions = parseRatedConditions(effect, location);
  return {
    id,
    name,
    generalLocation: location,
    specificLocationId: id,
    specificLocationLabel: locationLabel,
    damage,
    severity,
    description: `${name} at the ${locationLabel}. Injury Severity ${damage}.${treatmentNote(treatmentType, treatmentDifficulty)}`,
    effect,
    treatmentType,
    treatmentDifficulty,
    ...(treatmentPlan ? {
      treatmentProcedure: treatmentPlan.treatmentProcedure,
      failedTreatment: treatmentPlan.failedTreatment,
      afterCare: treatmentPlan.afterCare,
      afterCareDifficulty: treatmentPlan.afterCareDifficulty,
      failedAfterCare: treatmentPlan.failedAfterCare,
    } : {}),
    appliedConditions: conditions,
  };
}

export function specificInjuryLocations(location: HitLocation): readonly string[] {
  if (!(HIT_LOCATIONS as readonly string[]).includes(location)) throw new Error(`Unknown Hit Location: ${location}`);
  return Object.freeze(CANONICAL_TABLES[location].map((entry, index) => sidedLocation(location, entry.location, index + 1)));
}

function sidedLocation(general: HitLocation, specific: string, roll: number): string {
  if (general === "leftArm" || general === "leftLeg") return `Left ${specific}`;
  if (general === "rightArm" || general === "rightLeg") return `Right ${specific}`;
  if (general === "head" && (specific === "Ear" || specific === "Eye")) return `${roll % 2 === 1 ? "Left" : "Right"} ${specific}`;
  if (general === "torso" && specific === "Shoulder") return `${roll === 1 ? "Left" : "Right"} Shoulder`;
  return specific;
}

function parseRatedConditions(effect: string, location: HitLocation): RatedCondition[] {
  const known = new Set<string>(RATED_CONDITION_IDS);
  const conditions: RatedCondition[] = [];
  for (const match of effect.matchAll(/\b([A-Za-z]+)\s+(\d+)\b/g)) {
    const id = match[1]!.toLowerCase();
    if (!known.has(id)) continue;
    const condition: RatedCondition = { id: id as RatedConditionId, rating: Number(match[2]) };
    if (id === "trauma") condition.location = location;
    conditions.push(condition);
  }
  return conditions;
}

function treatmentNote(type: string, difficulty: number): string {
  if (type === "surgery") return ` Requires Surgery against ${difficulty} Hits.`;
  if (type === "medical-aid") return ` Requires Medical Aid against ${difficulty} Hits.`;
  return "";
}

function stripTreatmentMarker(value: string): string { return value.replace(/[‡*]/g, ""); }
function slug(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
