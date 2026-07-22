import {
  INJURY_TARGET_IDS,
  type AnatomyEffect,
  type BodySide,
  type CanonicalInjuryEntry,
  type HitLocation,
  type InjuryEffectDefinition,
  type InjuryTargetId,
  type InjuryTreatmentDefinition,
  type QuantityLossEffect,
  type RatedConditionId,
} from "@witch-iron/contracts";
import { HUMANOID_ANATOMY_PROFILE, validateCanonicalSelectors } from "./anatomy.ts";

interface Outcome {
  name: string;
  effectLabel: string;
  effects: InjuryEffectDefinition[];
  sourceStatus?: "resolved" | "unresolved";
  sourceNote?: string;
  requirement?: "medicalAid" | "surgery";
  treatment?: InjuryTreatmentDefinition;
}
interface TargetTable { targetId: InjuryTargetId; generalLocation: HitLocation; unitsRange: number[]; outcomes: Outcome[]; }

const c = (conditionId: RatedConditionId, rating: number, location?: HitLocation): InjuryEffectDefinition => ({ type: "ratedCondition", conditionId, rating, ...(location ? { location } : {}) });
const instruction = (instructionId: "fallProne" | "disarm"): InjuryEffectDefinition => ({ type: "immediateInstruction", instructionId });
const status = (statusId: "speechless" | "suffocating" | "lostSmell" | "amnesia"): InjuryEffectDefinition => ({ type: "status", statusId });
const mortal = (result: "dead" | "brainDead"): InjuryEffectDefinition => ({ type: "mortalResult", result });
const anatomy = (partId: AnatomyEffect["selector"] extends never ? never : Parameters<typeof matching>[0], side: BodySide | undefined, value: Omit<AnatomyEffect, "type" | "selector">, descendants = false): InjuryEffectDefinition => ({ type: "anatomy", selector: matching(partId, side, descendants), ...value });
const quantity = (partId: "finger" | "toe" | "tooth", side: BodySide | undefined, formula: "1d4" | "1d10"): QuantityLossEffect => ({ type: "quantityLoss", selector: matching(partId, side), formula, integrity: "missing", permanence: "permanent" });
function matching(partId: import("@witch-iron/contracts").AnatomyPartId, side?: BodySide, descendants = false): import("@witch-iron/contracts").AnatomyPartSelector {
  return descendants ? { type: "matchingWithDescendants", partId, ...(side ? { side } : {}), includeDescendants: true } : { type: "matching", partId, ...(side ? { side } : {}) };
}
const o = (name: string, effectLabel = "No additional effect", effects: InjuryEffectDefinition[] = [], requirement?: "medicalAid" | "surgery", treatment?: InjuryTreatmentDefinition): Outcome => ({ name, effectLabel, effects, ...(requirement ? { requirement } : {}), ...(treatment ? { treatment } : {}) });
const unresolved = (): Outcome => ({ name: "Unresolved Rulebook Entry", effectLabel: "Source row omitted", effects: [], sourceStatus: "unresolved", sourceNote: "The supplied rulebook leg table omits this damage rank." });
const damagedLost = (partId: import("@witch-iron/contracts").AnatomyPartId, side?: BodySide, descendants = false): InjuryEffectDefinition => anatomy(partId, side, { integrity: "damaged", function: "lost", permanence: "temporary" }, descendants);
const missing = (partId: import("@witch-iron/contracts").AnatomyPartId, side?: BodySide, descendants = false): InjuryEffectDefinition => anatomy(partId, side, { integrity: "missing", function: "lost", permanence: "permanent" }, descendants);

const surgeryPlans: Readonly<Record<string, InjuryTreatmentDefinition>> = {
  "Bent & Broken Nose": surgeryPlan("nasalRealignment", 2, "permanent", "cleanUp", 1, "trenchBite", [1]),
  "Mangled Nose": surgeryPlan("nasalReconstruction", 4, "permanent", "closeUp", 2, "corpseblight", [0]),
  "Popped Out Eye": surgeryPlan("eyeReinsertion", 6, "permanent", "cleanUp", 3, "consumption", [0]),
  "Broken Jaw": surgeryPlan("jawboneSetting", 2, "permanent", "cleanUp", 1, "trenchBite", [1]),
  "Detached Jaw": surgeryPlan("jawboneReattachment", 4, "permanent", "cleanUp", 2, "corpseblight", [0]),
  "Larynx Shut": surgeryPlan("airwayClearance", 2, "fatal", "closeUp", 1, "trenchBite"),
  "Broken Neck": surgeryPlan("cervicalAlignment", 4, "fatal", "cleanUp", 2, "corpseblight"),
  Tinnitus: surgeryPlan("earCanalClearance", 2, "permanent", "cleanUp", 1, "trenchBite", [1]),
  "Hearing Loss": surgeryPlan("innerEarRepair", 4, "permanent", "cleanUp", 2, "corpseblight", [1]),
  "Brain Damage": surgeryPlan("brainPressureRelief", 6, "fatal", "cleanUp", 3, "consumption"),
  "Skull Fracture": surgeryPlan("skullMending", 6, "fatal", "closeUp", 3, "consumption"),
  "Shattered Shoulder": surgeryPlan("shoulderReconstruction", 4, "permanent", "closeUp", 2, "corpseblight", [0]),
  "Shattered Pelvis": surgeryPlan("pelvicBoneMending", 6, "permanent", "closeUp", 3, "consumption", [0]),
  "Severed Spine": surgeryPlan("spinalStabilization", 6, "fatal", "closeUp", 3, "consumption"),
  "Ripped Abs": surgeryPlan("abdominalStitching", 2, "permanent", "closeUp", 1, "trenchBite"),
  "Mangled Hand": surgeryPlan("handRebuilding", 2, "permanent", "closeUp", 1, "trenchBite", [0]),
  "Rent Forearm": surgeryPlan("forearmBoneSetting", 4, "permanent", "cleanUp", 2, "corpseblight", [0]),
  "Maimed Arm": surgeryPlan("totalArmReconstruction", 6, "permanent", "closeUp", 3, "consumption", [0]),
  "Mangled Foot": surgeryPlan("footRebuilding", 2, "permanent", "closeUp", 1, "trenchBite", [0]),
  "Mutilated Shin": surgeryPlan("shinBoneSetting", 4, "permanent", "cleanUp", 2, "corpseblight", [0]),
  "Maimed Thigh": surgeryPlan("totalLegReconstruction", 6, "permanent", "closeUp", 3, "consumption", [0]),
};

const nose = [
  o("Swollen Nose", "Pain 1", [c("pain", 1)]), o("Nose Slash", "Bleed 1", [c("bleed", 1)]), o("Lose Smell", "Trauma 2", [status("lostSmell"), c("trauma", 2, "head")]), o("Nostril Ripped", "Pain 2", [c("pain", 2)]), o("Bridge Gash", "Bleed 2", [c("bleed", 2)]),
  o("Bent & Broken Nose", "Pain 2", [c("pain", 2), anatomy("nose", undefined, { integrity: "damaged", function: "impaired", permanence: "temporary" })], "surgery"), o("Split Down Middle", "Bleed 3", [c("bleed", 3)]), o("Mangled Nose", "Lost Nose; Pain 2", [damagedLost("nose"), c("pain", 2)], "surgery"), o("Removed", "Lost Nose; Bleed 3", [missing("nose"), c("bleed", 3)]), o("Driven into Brain", "Dead", [mortal("dead")]),
];
const jaw = [
  o("Swollen Cheek", "Pain 1", [c("pain", 1)]), o("Missing Teeth", "Pain 2; d10 Lost", [c("pain", 2), quantity("tooth", undefined, "1d10")]), o("Gushing Mouth", "Bleed 1", [c("bleed", 1)]), o("Hard Hit", "Fall Prone", [instruction("fallProne")]), o("Dislocated Jaw", "Pain 2", [c("pain", 2), anatomy("jaw", undefined, { integrity: "damaged", function: "impaired", permanence: "temporary" })]),
  o("Tongue Cut", "Speechless", [status("speechless")], "medicalAid"), o("Broken Jaw", "Trauma 3", [c("trauma", 3, "head"), anatomy("jaw", undefined, { integrity: "damaged", function: "impaired", permanence: "temporary" })], "surgery"), o("Out Cold", "Helpless 3", [c("helpless", 3)]), o("Detached Jaw", "Lost Jaw; Bleed 3", [anatomy("jaw", undefined, { integrity: "missing", function: "lost", permanence: "temporary" }), c("bleed", 3)], "surgery"), o("Straight to Brain Stem", "Dead", [mortal("dead")]),
];
const ear = (side: BodySide) => [
  o("Tenderized Ear", "Deaf 2", [c("deaf", 2)]), o("Ear Infection", "Pain 1", [c("pain", 1)]), o("Cauliflower Ear", "Deaf 3", [c("deaf", 3)]), o("Discombobulated", "Stun 1", [c("stun", 1)]), o("Tinnitus", "Deaf 2", [c("deaf", 2), anatomy("ear", side, { function: "impaired", permanence: "temporary" })], "surgery"),
  o("Half-Severed", "Bleed 2", [c("bleed", 2), anatomy("ear", side, { integrity: "damaged", permanence: "temporary" })]), o("Ear Drum Burst", "Stun 2", [c("stun", 2), anatomy("ear", side, { function: "impaired", permanence: "temporary" })]), o("Ripped Off", "Lost Ear; Bleed 2", [missing("ear", side), c("bleed", 2)]), o("Hearing Loss", "Deaf 4", [c("deaf", 4), anatomy("ear", side, { function: "lost", permanence: "temporary" })], "surgery"), o("…And Out the Other", "Dead", [mortal("dead")]),
];
const eye = (side: BodySide) => [
  o("Black Eye", "Blind 1", [c("blind", 1)]), o("Sliced Brow", "Bleed 1", [c("bleed", 1)]), o("Double-Vision", "Blind 2", [c("blind", 2)]), o("Cut Orbit", "Bleed 2", [c("bleed", 2)]), o("Swollen Shut", "Blind 3", [c("blind", 3), anatomy("eye", side, { function: "impaired", permanence: "temporary" })]),
  o("Lid Removed", "Pain 2", [c("pain", 2)], "medicalAid"), o("Severe Injury", "Blind 4", [c("blind", 4), anatomy("eye", side, { integrity: "damaged", function: "impaired", permanence: "temporary" })]), o("Popped Out Eye", "Lost Eye", [anatomy("eye", side, { integrity: "missing", function: "lost", permanence: "temporary" })], "surgery"), o("Destroyed", "Lost Eye; Bleed 4", [missing("eye", side), c("bleed", 4)]), o("Run Through", "Brain Dead", [mortal("brainDead")]),
];
const neck = [
  o("Bruised Neck", "Pain 1", [c("pain", 1)]), o("Nicked Throat", "Bleed 2", [c("bleed", 2)]), o("Whiplash", "Pain 2", [c("pain", 2)]), o("Gashed Neck", "Bleed 3", [c("bleed", 3)]), o("Gasping", "Stun 1", [c("stun", 1)]),
  o("Open Wound", "Bleed 4", [c("bleed", 4)]), o("Larynx Shut", "Speechless", [status("speechless")], "surgery"), o("Trachea Injury", "Suffocate", [status("suffocating")], "medicalAid"), o("Broken Neck", "Helpless 5", [c("helpless", 5), anatomy("neck", undefined, { integrity: "damaged", function: "lost", permanence: "temporary" })], "surgery"), o("Head Torn Off", "Dead", [missing("head", undefined, true), mortal("dead")]),
];
const skull = [
  o("Vision Blurred", "Blind 1", [c("blind", 1)]), o("Shocked", "Stun 1", [c("stun", 1)]), o("Brain Bruised", "Pain 2", [c("pain", 2)]), o("Amnesia", "Stun 2; Forget d6 minutes", [c("stun", 2), status("amnesia")]), o("Black Out", "Helpless 1", [c("helpless", 1)]),
  o("Concussion", "Stun 3", [c("stun", 3)]), o("Out Cold", "Helpless 2", [c("helpless", 2)]), o("Brain Damage", "Pain 5", [c("pain", 5)], "surgery"), o("Skull Fracture", "Helpless 5", [c("helpless", 5)], "surgery"), o("Brain Destroyed", "Dead", [mortal("dead")]),
];
const shoulder = (side: BodySide) => [
  o("Tenderized", "Pain 1", [c("pain", 1)]), o("Beaten", "Disarm", [instruction("disarm")]), o("Chipped", "Pain 2", [c("pain", 2)]), o("Torn Rotator Cuff", "Trauma 1", [c("trauma", 1, side === "left" ? "leftArm" : "rightArm")]), o("Nerve Damage", "Disarm; Pain 3", [instruction("disarm"), c("pain", 3)]),
  o("Dislocated", "Lost Arm", [damagedLost("arm", side, true)], "medicalAid"), o("Fractured", "Trauma 2", [c("trauma", 2, side === "left" ? "leftArm" : "rightArm")]), o("Shattered Shoulder", "Lost Arm", [damagedLost("arm", side, true)], "surgery"), o("Torn Off", "Lost Arm; Bleed 5", [missing("arm", side, true), c("bleed", 5)]), o("Deflect into Neck", "Dead", [mortal("dead")]),
];
const pelvis = [
  o("Bruised", "Pain 1", [c("pain", 1)]), o("Checked", "Fall Prone", [instruction("fallProne")]), o("Chipped", "Trauma 1", [c("trauma", 1, "torso")]), o("Nerve Struck", "Stun 1", [c("stun", 1)]), o("Hairline Fracture", "Trauma 2", [c("trauma", 2, "torso")]),
  o("Smashed Groin", "Stun 2", [c("stun", 2)]), o("Major Break", "Trauma 3", [c("trauma", 3, "torso")]), o("Torn Artery", "Bleed 3", [c("bleed", 3)]), o("Shattered Pelvis", "Lost Legs; Pain 5", [damagedLost("leg", undefined, true), c("pain", 5)], "surgery"), o("Cut Abdominal Aorta", "Dead", [mortal("dead")]),
];
const ribCage = [
  o("Throbbing Hit", "Pain 1", [c("pain", 1)]), o("Organ Press", "Fall Prone", [instruction("fallProne")]), o("Fractured Rib", "Trauma 1", [c("trauma", 1, "torso")]), o("Nerve Struck", "Stun 1", [c("stun", 1)]), o("Few Broken Ribs", "Trauma 2", [c("trauma", 2, "torso")]),
  o("Vessel Rip", "Bleed 2", [c("bleed", 2)]), o("Many Broken Ribs", "Trauma 3", [c("trauma", 3, "torso")]), o("Bone Shrapnel", "Bleed 4", [c("bleed", 4)]), o("Severed Spine", "Helpless 5", [c("helpless", 5)], "surgery"), o("Chopped in Half", "Dead", [mortal("dead")]),
];
const guts = [
  o("Bruised", "Pain 1", [c("pain", 1)]), o("Checked", "Fall Prone", [instruction("fallProne")]), o("Internal Bleed", "Bleed 1", [c("bleed", 1)]), o("Vomiting", "Stun 1", [c("stun", 1)]), o("Punctured Gut", "Bleed 2", [c("bleed", 2)]),
  o("Ripped Abs", "Pain 2; Bleed 2", [c("pain", 2), c("bleed", 2)], "surgery"), o("Lining Damage", "Pain 3", [c("pain", 3)]), o("Exposed Intestine", "Bleed 4", [c("bleed", 4)]), o("Fecal Seep", "Poison 5", [c("poison", 5)]), o("Disemboweled", "Dead", [mortal("dead")]),
];
const liverKidney = [
  o("Bruised", "Pain 1", [c("pain", 1)]), o("Shocked", "Fall Prone", [instruction("fallProne")]), o("Nick", "Bleed 1", [c("bleed", 1)]), o("Spasmed", "Stun 1", [c("stun", 1)]), o("Profuse Bleeding", "Bleed 2", [c("bleed", 2)]),
  o("Organ Leak", "Poison 2", [c("poison", 2)]), o("Rupture", "Bleed 3", [c("bleed", 3)]), o("Toxic Shock", "Poison 4", [c("poison", 4)]), o("Extraction", "Bleed 5", [c("bleed", 5)]), o("Lacerated Vena Cava", "Dead", [mortal("dead")]),
];
const heartLung = [
  o("Knocked out Wind", "Stun 1", [c("stun", 1)]), o("Heart Bounce", "Fall Prone", [instruction("fallProne")]), o("Interrupt Breathing", "Stun 2", [c("stun", 2)]), o("Bruised Heart", "Trauma 1", [c("trauma", 1, "torso")]), o("Paralyzed Diaphragm", "Stun 3", [c("stun", 3)]),
  o("Heart Damage", "Trauma 2", [c("trauma", 2, "torso")]), o("Bleeding Lung", "Bleed 5", [c("bleed", 5)]), o("Punctured Lung", "Suffocate", [status("suffocating")], "medicalAid"), o("Nicked Heart", "Bleed 7", [c("bleed", 7)]), o("Heart Ripped Out", "Dead", [mortal("dead")]),
];
const limb = (partId: "hand" | "forearm" | "upperArm" | "foot" | "shin" | "thigh", side: BodySide, location: HitLocation) => {
  const arm = partId === "hand" || partId === "forearm" || partId === "upperArm";
  const names = partId === "hand" ? ["Bruised", "Bashed", "Twisted Wrist", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Carpal", "Cut", "Mangled", "Severed"]
    : partId === "forearm" ? ["Bruised", "Battered", "Extended Elbow", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Ulna", "Torn Artery", "Rent", "Split"]
    : partId === "upperArm" ? ["Bruised", "Beaten", "Tendon Sprain", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Humerus", "Ripped Artery", "Maimed", "Severed"]
    : partId === "foot" ? ["Bruised", "Bashed", "Twisted Ankle", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Tarsal", "Hacked", "Mangled", "Severed"]
    : partId === "shin" ? ["Bruised", "Battered", "Extended Knee", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Tibia", "Torn Artery", "Mutilated", "Severed"]
    : ["Bruised", "Beaten", "Tendon Sprain", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Femur", "Ripped Artery", "Maimed", "Severed"];
  const action = arm ? "disarm" : "fallProne";
  const distal = partId === "hand" ? "finger" : partId === "foot" ? "toe" : undefined;
  const lostPart = partId === "upperArm" ? "arm" : partId === "thigh" ? "leg" : partId;
  const treatmentName = partId === "hand" ? "Mangled Hand" : partId === "forearm" ? "Rent Forearm" : partId === "upperArm" ? "Maimed Arm"
    : partId === "foot" ? "Mangled Foot" : partId === "shin" ? "Mutilated Shin" : "Maimed Thigh";
  const rows = [
    o(names[0]!, "Pain 1", [c("pain", 1)]), o(names[1]!, arm ? "Disarmed" : "Fall Prone", [instruction(action)]), o(names[2]!, "Trauma 1", [c("trauma", 1, location)]), o(names[3]!, "Pain 2", [c("pain", 2)]), o(names[4]!, "Trauma 2", [c("trauma", 2, location)]),
    o(names[5]!, partId === "hand" || partId === "foot" ? "Pain 1; Bleed 1" : "Pain 1; Bleed 2", [c("pain", 1), c("bleed", partId === "hand" || partId === "foot" ? 1 : 2)]), o(names[6]!, "Trauma 3", [c("trauma", 3, location)]), distal ? o(names[7]!, `d4 Lost ${distal === "finger" ? "Fingers" : "Toes"}; Bleed 1`, [quantity(distal, side, "1d4"), c("bleed", 1)]) : o(names[7]!, partId === "upperArm" || partId === "thigh" ? "Bleed 4" : "Bleed 3", [c("bleed", partId === "upperArm" || partId === "thigh" ? 4 : 3)]),
    o(treatmentName, `Lost ${lostPart === "arm" ? "Arm" : lostPart === "leg" ? "Leg" : partId.replace(/^./, (v) => v.toUpperCase())}; Bleed ${partId === "hand" || partId === "foot" ? 2 : partId === "forearm" || partId === "shin" ? 3 : 4}`, [damagedLost(lostPart, side, true), c("bleed", partId === "hand" || partId === "foot" ? 2 : partId === "forearm" || partId === "shin" ? 3 : 4)], "surgery"),
    o(names[9]!, `Lost ${lostPart === "arm" ? "Arm" : lostPart === "leg" ? "Leg" : partId.replace(/^./, (v) => v.toUpperCase())}; Bleed ${partId === "hand" || partId === "foot" ? 3 : partId === "forearm" || partId === "shin" ? 4 : 5}`, [missing(lostPart, side, true), c("bleed", partId === "hand" || partId === "foot" ? 3 : partId === "forearm" || partId === "shin" ? 4 : 5)]),
  ];
  if (!arm) for (const index of [0, 3, 4, 5]) rows[index] = unresolved();
  return rows;
};

const tables: TargetTable[] = [
  { targetId: "head.nose", generalLocation: "head", unitsRange: [1], outcomes: nose },
  { targetId: "head.jaw", generalLocation: "head", unitsRange: [2], outcomes: jaw },
  { targetId: "head.ear.left", generalLocation: "head", unitsRange: [3], outcomes: ear("left") },
  { targetId: "head.ear.right", generalLocation: "head", unitsRange: [4], outcomes: ear("right") },
  { targetId: "head.eye.left", generalLocation: "head", unitsRange: [5], outcomes: eye("left") },
  { targetId: "head.eye.right", generalLocation: "head", unitsRange: [6], outcomes: eye("right") },
  { targetId: "head.neck", generalLocation: "head", unitsRange: [7, 8], outcomes: neck },
  { targetId: "head.skull", generalLocation: "head", unitsRange: [9, 10], outcomes: skull },
  { targetId: "torso.shoulder.left", generalLocation: "torso", unitsRange: [1], outcomes: shoulder("left") },
  { targetId: "torso.shoulder.right", generalLocation: "torso", unitsRange: [2], outcomes: shoulder("right") },
  { targetId: "torso.pelvis", generalLocation: "torso", unitsRange: [3, 4], outcomes: pelvis },
  { targetId: "torso.ribCage", generalLocation: "torso", unitsRange: [5, 6], outcomes: ribCage },
  { targetId: "torso.guts", generalLocation: "torso", unitsRange: [7, 8], outcomes: guts },
  { targetId: "torso.liverKidney", generalLocation: "torso", unitsRange: [9], outcomes: liverKidney },
  { targetId: "torso.heartLung", generalLocation: "torso", unitsRange: [10], outcomes: heartLung },
  ...(["left", "right"] as const).flatMap((side) => {
    const armLocation = side === "left" ? "leftArm" as const : "rightArm" as const;
    const legLocation = side === "left" ? "leftLeg" as const : "rightLeg" as const;
    return [
      { targetId: `arm.hand.${side}` as InjuryTargetId, generalLocation: armLocation, unitsRange: [1, 2, 3], outcomes: limb("hand", side, armLocation) },
      { targetId: `arm.forearm.${side}` as InjuryTargetId, generalLocation: armLocation, unitsRange: [4, 5, 6, 7], outcomes: limb("forearm", side, armLocation) },
      { targetId: `arm.upperArm.${side}` as InjuryTargetId, generalLocation: armLocation, unitsRange: [8, 9, 10], outcomes: limb("upperArm", side, armLocation) },
      { targetId: `leg.foot.${side}` as InjuryTargetId, generalLocation: legLocation, unitsRange: [1, 2, 3], outcomes: limb("foot", side, legLocation) },
      { targetId: `leg.shin.${side}` as InjuryTargetId, generalLocation: legLocation, unitsRange: [4, 5, 6, 7], outcomes: limb("shin", side, legLocation) },
      { targetId: `leg.thigh.${side}` as InjuryTargetId, generalLocation: legLocation, unitsRange: [8, 9, 10], outcomes: limb("thigh", side, legLocation) },
    ];
  }),
];

export interface CanonicalInjuryRecord extends CanonicalInjuryEntry { name: string; effectLabel: string; }
export const CANONICAL_INJURY_REGISTRY: readonly CanonicalInjuryRecord[] = deepFreeze(tables.flatMap((target) => target.outcomes.map((outcome, index) => {
  const damageRank = index + 1;
  const treatment = outcome.sourceStatus === "unresolved" ? { requirement: "none" as const } : outcome.treatment ?? treatmentFor(outcome.requirement, damageRank, outcome.name);
  return {
    id: `${target.targetId}.${damageRank}`,
    labelId: `injury.${target.targetId}.${damageRank}`,
    name: outcome.name,
    effectLabel: outcome.effectLabel,
    generalLocation: target.generalLocation,
    targetId: target.targetId,
    unitsRange: [...target.unitsRange],
    damageRank,
    sourceStatus: outcome.sourceStatus ?? "resolved",
    ...(outcome.sourceNote ? { sourceNote: outcome.sourceNote } : {}),
    effects: [...outcome.effects],
    treatment,
  };
})));

if (tables.length !== INJURY_TARGET_IDS.length || new Set(tables.map((value) => value.targetId)).size !== INJURY_TARGET_IDS.length) throw new Error("Canonical Injury registry must define exactly 27 unique targets.");
validateCanonicalSelectors(HUMANOID_ANATOMY_PROFILE, CANONICAL_INJURY_REGISTRY);

export function canonicalInjuryEntry(location: HitLocation, unitsDigit: number, damage: number): CanonicalInjuryRecord {
  const roll = unitsDigit === 0 ? 10 : unitsDigit;
  if (!Number.isInteger(roll) || roll < 1 || roll > 10) throw new RangeError(`Specific Injury location roll must be an integer from 0 through 10; received ${unitsDigit}`);
  const rank = Math.min(10, Math.max(1, Math.floor(damage)));
  const value = CANONICAL_INJURY_REGISTRY.find((entry) => entry.generalLocation === location && entry.unitsRange.includes(roll) && entry.damageRank === rank);
  if (!value) throw new Error(`No canonical Injury entry for ${location}, units ${roll}, damage ${rank}.`);
  return value;
}

export function targetLabels(location: HitLocation): readonly string[] {
  return Object.freeze(Array.from({ length: 10 }, (_, index) => canonicalInjuryEntry(location, index + 1, 1).targetId));
}

function treatmentFor(requirement: Outcome["requirement"], damage: number, name: string): InjuryTreatmentDefinition {
  if (!requirement) return { requirement: "none" };
  return requirement === "surgery"
    ? surgeryPlans[name] ?? { requirement, procedureId: "genericSurgery", difficulty: damage }
    : { requirement, procedureId: "genericMedicalAid", difficulty: Math.ceil(damage / 2) };
}

function surgeryPlan(
  procedureId: import("@witch-iron/contracts").TreatmentProcedureId,
  difficulty: number,
  failure: "permanent" | "fatal",
  afterCareProcedureId: import("@witch-iron/contracts").AfterCareProcedureId,
  afterCareDifficulty: number,
  diseaseId: import("@witch-iron/contracts").DiseaseId,
  effectIndexes?: number[],
): InjuryTreatmentDefinition {
  return {
    requirement: "surgery", procedureId, difficulty,
    failure: failure === "fatal" ? { type: "fatal" } : { type: "permanent", ...(effectIndexes ? { effectIndexes } : {}) },
    afterCare: { procedureId: afterCareProcedureId, difficulty: afterCareDifficulty, failure: { type: "disease", diseaseId } },
  };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}
