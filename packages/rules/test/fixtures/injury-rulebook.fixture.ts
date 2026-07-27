/**
 * Independent transcription of the Witch Iron Injury and Advanced Surgery tables.
 *
 * This fixture intentionally does not import the implementation registry.  The source
 * is the rulebook excerpt supplied for the 0.7.0 content audit.  The excerpt omits
 * ranks 1, 4, 5, and 6 from all three leg tables; those cells remain explicitly
 * unresolved rather than borrowing the corresponding arm rows.
 */

export type FixtureLocation = "head" | "torso" | "leftArm" | "rightArm" | "leftLeg" | "rightLeg";
export type FixtureSide = "left" | "right";
export type FixtureCondition = readonly [id: string, rating: number, location?: FixtureLocation];
export interface FixtureAnatomyEffect {
  partId: string;
  side?: FixtureSide;
  includeDescendants?: true;
  integrity?: "damaged" | "missing";
  function?: "impaired" | "lost";
  permanence?: "temporary" | "permanent";
}
export interface FixtureTreatment {
  requirement: "medicalAid" | "surgery";
  procedure: string;
  difficulty: number;
  failedSurgery?: "permanent" | "fatal";
  afterCare?: { procedure: "cleanUp" | "closeUp"; difficulty: number; disease: "trench-bite" | "corpseblight" | "consumption" };
}
export interface FixtureRow {
  sourceStatus: "resolved" | "unresolved";
  label?: string;
  conditions?: readonly FixtureCondition[];
  statuses?: readonly string[];
  instructions?: readonly string[];
  mortality?: readonly string[];
  anatomy?: readonly FixtureAnatomyEffect[];
  quantities?: readonly { partId: "finger" | "toe" | "tooth"; side?: FixtureSide; formula: "1d4" | "1d10" }[];
  treatment?: FixtureTreatment;
  sourceNote?: string;
}
export interface FixtureTarget {
  targetId: string;
  generalLocation: FixtureLocation;
  side?: FixtureSide;
  unitsRange: readonly number[];
  rows: readonly FixtureRow[];
}
export interface ExpandedFixtureEntry extends FixtureRow {
  targetId: string;
  generalLocation: FixtureLocation;
  side?: FixtureSide;
  unitsRange: readonly number[];
  damageRank: number;
}

const r = (label: string, value: Omit<FixtureRow, "sourceStatus" | "label"> = {}): FixtureRow => ({ sourceStatus: "resolved", label, ...value });
const u = (): FixtureRow => ({ sourceStatus: "unresolved", sourceNote: "The supplied rulebook table omits this leg-table rank." });
const c = (id: string, rating: number, location?: FixtureLocation): FixtureCondition => location ? [id, rating, location] : [id, rating];
const lost = (partId: string, side?: FixtureSide, descendants = false, permanent = false): FixtureAnatomyEffect => ({
  partId, ...(side ? { side } : {}), ...(descendants ? { includeDescendants: true as const } : {}),
  integrity: permanent ? "missing" : "damaged", function: "lost", permanence: permanent ? "permanent" : "temporary",
});
const temporarilyMissing = (partId: string, side?: FixtureSide): FixtureAnatomyEffect => ({ partId, ...(side ? { side } : {}), integrity: "missing", function: "lost", permanence: "temporary" });
const impaired = (partId: string, side?: FixtureSide): FixtureAnatomyEffect => ({ partId, ...(side ? { side } : {}), integrity: "damaged", function: "impaired", permanence: "temporary" });

const surgeries: Record<string, Omit<FixtureTreatment, "requirement">> = {
  "Bent & Broken Nose": { procedure: "nasalRealignment", difficulty: 2, failedSurgery: "permanent", afterCare: { procedure: "cleanUp", difficulty: 1, disease: "trench-bite" } },
  "Mangled Nose": { procedure: "nasalReconstruction", difficulty: 4, failedSurgery: "permanent", afterCare: { procedure: "closeUp", difficulty: 2, disease: "corpseblight" } },
  "Popped Out Eye": { procedure: "eyeReinsertion", difficulty: 6, failedSurgery: "permanent", afterCare: { procedure: "cleanUp", difficulty: 3, disease: "consumption" } },
  "Broken Jaw": { procedure: "jawboneSetting", difficulty: 2, failedSurgery: "permanent", afterCare: { procedure: "cleanUp", difficulty: 1, disease: "trench-bite" } },
  "Detached Jaw": { procedure: "jawboneReattachment", difficulty: 4, failedSurgery: "permanent", afterCare: { procedure: "cleanUp", difficulty: 2, disease: "corpseblight" } },
  "Larynx Shut": { procedure: "airwayClearance", difficulty: 2, failedSurgery: "fatal", afterCare: { procedure: "closeUp", difficulty: 1, disease: "trench-bite" } },
  "Broken Neck": { procedure: "cervicalAlignment", difficulty: 4, failedSurgery: "fatal", afterCare: { procedure: "cleanUp", difficulty: 2, disease: "corpseblight" } },
  Tinnitus: { procedure: "earCanalClearance", difficulty: 2, failedSurgery: "permanent", afterCare: { procedure: "cleanUp", difficulty: 1, disease: "trench-bite" } },
  "Hearing Loss": { procedure: "innerEarRepair", difficulty: 4, failedSurgery: "permanent", afterCare: { procedure: "cleanUp", difficulty: 2, disease: "corpseblight" } },
  "Brain Damage": { procedure: "brainPressureRelief", difficulty: 6, failedSurgery: "fatal", afterCare: { procedure: "cleanUp", difficulty: 3, disease: "consumption" } },
  "Skull Fracture": { procedure: "skullMending", difficulty: 6, failedSurgery: "fatal", afterCare: { procedure: "closeUp", difficulty: 3, disease: "consumption" } },
  "Shattered Shoulder": { procedure: "shoulderReconstruction", difficulty: 4, failedSurgery: "permanent", afterCare: { procedure: "closeUp", difficulty: 2, disease: "corpseblight" } },
  "Shattered Pelvis": { procedure: "pelvicBoneMending", difficulty: 6, failedSurgery: "permanent", afterCare: { procedure: "closeUp", difficulty: 3, disease: "consumption" } },
  "Severed Spine": { procedure: "spinalStabilization", difficulty: 6, failedSurgery: "fatal", afterCare: { procedure: "closeUp", difficulty: 3, disease: "consumption" } },
  "Ripped Abs": { procedure: "abdominalStitching", difficulty: 2, failedSurgery: "permanent", afterCare: { procedure: "closeUp", difficulty: 1, disease: "trench-bite" } },
  "Mangled Hand": { procedure: "handRebuilding", difficulty: 2, failedSurgery: "permanent", afterCare: { procedure: "closeUp", difficulty: 1, disease: "trench-bite" } },
  "Rent Forearm": { procedure: "forearmBoneSetting", difficulty: 4, failedSurgery: "permanent", afterCare: { procedure: "cleanUp", difficulty: 2, disease: "corpseblight" } },
  "Maimed Arm": { procedure: "totalArmReconstruction", difficulty: 6, failedSurgery: "permanent", afterCare: { procedure: "closeUp", difficulty: 3, disease: "consumption" } },
  "Mangled Foot": { procedure: "footRebuilding", difficulty: 2, failedSurgery: "permanent", afterCare: { procedure: "closeUp", difficulty: 1, disease: "trench-bite" } },
  "Mutilated Shin": { procedure: "shinBoneSetting", difficulty: 4, failedSurgery: "permanent", afterCare: { procedure: "cleanUp", difficulty: 2, disease: "corpseblight" } },
  "Maimed Thigh": { procedure: "totalLegReconstruction", difficulty: 6, failedSurgery: "permanent", afterCare: { procedure: "closeUp", difficulty: 3, disease: "consumption" } },
};
const surgery = (label: string): FixtureTreatment => ({ requirement: "surgery", ...surgeries[label]! });
const aid = (rank: number): FixtureTreatment => ({ requirement: "medicalAid", procedure: "genericMedicalAid", difficulty: rank / 2 });

const nose = [
  r("Swollen Nose", { conditions: [c("pain", 1)] }), r("Nose Slash", { conditions: [c("bleed", 1)] }), r("Lose Smell", { statuses: ["lostSmell"], conditions: [c("trauma", 2, "head")] }), r("Nostril Ripped", { conditions: [c("pain", 2)] }), r("Bridge Gash", { conditions: [c("bleed", 2)] }),
  r("Bent & Broken Nose", { conditions: [c("pain", 2)], anatomy: [impaired("nose")], treatment: surgery("Bent & Broken Nose") }), r("Split Down Middle", { conditions: [c("bleed", 3)] }), r("Mangled Nose", { conditions: [c("pain", 2)], anatomy: [lost("nose")], treatment: surgery("Mangled Nose") }), r("Removed", { conditions: [c("bleed", 3)], anatomy: [lost("nose", undefined, false, true)] }), r("Driven into Brain", { mortality: ["dead"] }),
];
const jaw = [
  r("Swollen Cheek", { conditions: [c("pain", 1)] }), r("Missing Teeth", { conditions: [c("pain", 2)], quantities: [{ partId: "tooth", formula: "1d10" }] }), r("Gushing Mouth", { conditions: [c("bleed", 1)] }), r("Hard Hit", { instructions: ["fallProne"] }), r("Dislocated Jaw", { conditions: [c("pain", 2)], anatomy: [impaired("jaw")] }),
  r("Tongue Cut", { statuses: ["speechless"], treatment: aid(6) }), r("Broken Jaw", { conditions: [c("trauma", 3, "head")], anatomy: [impaired("jaw")], treatment: surgery("Broken Jaw") }), r("Out Cold", { conditions: [c("helpless", 3)] }), r("Detached Jaw", { conditions: [c("bleed", 3)], anatomy: [temporarilyMissing("jaw")], treatment: surgery("Detached Jaw") }), r("Straight to Brain Stem", { mortality: ["dead"] }),
];
const ear = (side: FixtureSide) => [
  r("Tenderized Ear", { conditions: [c("deaf", 2)] }), r("Ear Infection", { conditions: [c("pain", 1)] }), r("Cauliflower Ear", { conditions: [c("deaf", 3)] }), r("Discombobulated", { conditions: [c("stun", 1)] }), r("Tinnitus", { conditions: [c("deaf", 2)], anatomy: [{ partId: "ear", side, function: "impaired", permanence: "temporary" }], treatment: surgery("Tinnitus") }),
  r("Half-Severed", { conditions: [c("bleed", 2)], anatomy: [{ partId: "ear", side, integrity: "damaged", permanence: "temporary" }] }), r("Ear Drum Burst", { conditions: [c("stun", 2)], anatomy: [{ partId: "ear", side, function: "impaired", permanence: "temporary" }] }), r("Ripped Off", { conditions: [c("bleed", 2)], anatomy: [lost("ear", side, false, true)] }), r("Hearing Loss", { conditions: [c("deaf", 4)], anatomy: [{ partId: "ear", side, function: "lost", permanence: "temporary" }], treatment: surgery("Hearing Loss") }), r("…And Out the Other", { mortality: ["dead"] }),
];
const eye = (side: FixtureSide) => [
  r("Black Eye", { conditions: [c("blind", 1)] }), r("Sliced Brow", { conditions: [c("bleed", 1)] }), r("Double-Vision", { conditions: [c("blind", 2)] }), r("Cut Orbit", { conditions: [c("bleed", 2)] }), r("Swollen Shut", { conditions: [c("blind", 3)], anatomy: [{ partId: "eye", side, function: "impaired", permanence: "temporary" }] }),
  r("Lid Removed", { conditions: [c("pain", 2)], treatment: aid(6) }), r("Severe Injury", { conditions: [c("blind", 4)], anatomy: [impaired("eye", side)] }), r("Popped Out Eye", { anatomy: [temporarilyMissing("eye", side)], treatment: surgery("Popped Out Eye") }), r("Destroyed", { conditions: [c("bleed", 4)], anatomy: [lost("eye", side, false, true)] }), r("Run Through", { mortality: ["brainDead"] }),
];
const neck = [
  r("Bruised Neck", { conditions: [c("pain", 1)] }), r("Nicked Throat", { conditions: [c("bleed", 2)] }), r("Whiplash", { conditions: [c("pain", 2)] }), r("Gashed Neck", { conditions: [c("bleed", 3)] }), r("Gasping", { conditions: [c("stun", 1)] }),
  r("Open Wound", { conditions: [c("bleed", 4)] }), r("Larynx Shut", { statuses: ["speechless"], treatment: surgery("Larynx Shut") }), r("Trachea Injury", { statuses: ["suffocating"], treatment: aid(8) }), r("Broken Neck", { conditions: [c("helpless", 5)], anatomy: [lost("neck")], treatment: surgery("Broken Neck") }), r("Head Torn Off", { anatomy: [lost("head", undefined, true, true)], mortality: ["dead"] }),
];
const skull = [
  r("Vision Blurred", { conditions: [c("blind", 1)] }), r("Shocked", { conditions: [c("stun", 1)] }), r("Brain Bruised", { conditions: [c("pain", 2)] }), r("Amnesia", { conditions: [c("stun", 2)], statuses: ["amnesia"] }), r("Black Out", { conditions: [c("helpless", 1)] }),
  r("Concussion", { conditions: [c("stun", 3)] }), r("Out Cold", { conditions: [c("helpless", 2)] }), r("Brain Damage", { conditions: [c("pain", 5)], treatment: surgery("Brain Damage") }), r("Skull Fracture", { conditions: [c("helpless", 5)], treatment: surgery("Skull Fracture") }), r("Brain Destroyed", { mortality: ["dead"] }),
];
const shoulder = (side: FixtureSide, location: FixtureLocation) => [
  r("Tenderized", { conditions: [c("pain", 1)] }), r("Beaten", { instructions: ["disarm"] }), r("Chipped", { conditions: [c("pain", 2)] }), r("Torn Rotator Cuff", { conditions: [c("trauma", 1, location)] }), r("Nerve Damage", { instructions: ["disarm"], conditions: [c("pain", 3)] }),
  r("Dislocated", { anatomy: [lost("arm", side, true)], treatment: aid(6) }), r("Fractured", { conditions: [c("trauma", 2, location)] }), r("Shattered Shoulder", { anatomy: [lost("arm", side, true)], treatment: surgery("Shattered Shoulder") }), r("Torn Off", { conditions: [c("bleed", 5)], anatomy: [lost("arm", side, true, true)] }), r("Deflect into Neck", { mortality: ["dead"] }),
];
const pelvis = [
  r("Bruised", { conditions: [c("pain", 1)] }), r("Checked", { instructions: ["fallProne"] }), r("Chipped", { conditions: [c("trauma", 1, "torso")] }), r("Nerve Struck", { conditions: [c("stun", 1)] }), r("Hairline Fracture", { conditions: [c("trauma", 2, "torso")] }),
  r("Smashed Groin", { conditions: [c("stun", 2)] }), r("Major Break", { conditions: [c("trauma", 3, "torso")] }), r("Torn Artery", { conditions: [c("bleed", 3)] }), r("Shattered Pelvis", { conditions: [c("pain", 5)], anatomy: [lost("leg", undefined, true)], treatment: surgery("Shattered Pelvis") }), r("Cut Abdominal Aorta", { mortality: ["dead"] }),
];
const ribCage = [
  r("Throbbing Hit", { conditions: [c("pain", 1)] }), r("Organ Press", { instructions: ["fallProne"] }), r("Fractured Rib", { conditions: [c("trauma", 1, "torso")] }), r("Nerve Struck", { conditions: [c("stun", 1)] }), r("Few Broken Ribs", { conditions: [c("trauma", 2, "torso")] }),
  r("Vessel Rip", { conditions: [c("bleed", 2)] }), r("Many Broken Ribs", { conditions: [c("trauma", 3, "torso")] }), r("Bone Shrapnel", { conditions: [c("bleed", 4)] }), r("Severed Spine", { conditions: [c("helpless", 5)], treatment: surgery("Severed Spine") }), r("Chopped in Half", { mortality: ["dead"] }),
];
const guts = [
  r("Bruised", { conditions: [c("pain", 1)] }), r("Checked", { instructions: ["fallProne"] }), r("Internal Bleed", { conditions: [c("bleed", 1)] }), r("Vomiting", { conditions: [c("stun", 1)] }), r("Punctured Gut", { conditions: [c("bleed", 2)] }),
  r("Ripped Abs", { conditions: [c("pain", 2), c("bleed", 2)], treatment: surgery("Ripped Abs") }), r("Lining Damage", { conditions: [c("pain", 3)] }), r("Exposed Intestine", { conditions: [c("bleed", 4)] }), r("Fecal Seep", { conditions: [c("poison", 5)] }), r("Disemboweled", { mortality: ["dead"] }),
];
const liverKidney = [
  r("Bruised", { conditions: [c("pain", 1)] }), r("Shocked", { instructions: ["fallProne"] }), r("Nick", { conditions: [c("bleed", 1)] }), r("Spasmed", { conditions: [c("stun", 1)] }), r("Profuse Bleeding", { conditions: [c("bleed", 2)] }),
  r("Organ Leak", { conditions: [c("poison", 2)] }), r("Rupture", { conditions: [c("bleed", 3)] }), r("Toxic Shock", { conditions: [c("poison", 4)] }), r("Extraction", { conditions: [c("bleed", 5)] }), r("Lacerated Vena Cava", { mortality: ["dead"] }),
];
const heartLung = [
  r("Knocked out Wind", { conditions: [c("stun", 1)] }), r("Heart Bounce", { instructions: ["fallProne"] }), r("Interrupt Breathing", { conditions: [c("stun", 2)] }), r("Bruised Heart", { conditions: [c("trauma", 1, "torso")] }), r("Paralyzed Diaphragm", { conditions: [c("stun", 3)] }),
  r("Heart Damage", { conditions: [c("trauma", 2, "torso")] }), r("Bleeding Lung", { conditions: [c("bleed", 5)] }), r("Punctured Lung", { statuses: ["suffocating"], treatment: aid(8) }), r("Nicked Heart", { conditions: [c("bleed", 7)] }), r("Heart Ripped Out", { mortality: ["dead"] }),
];

const armRows = (part: "hand" | "forearm" | "upperArm", side: FixtureSide, location: FixtureLocation): FixtureRow[] => {
  const hand = part === "hand"; const upper = part === "upperArm";
  const labels = hand ? ["Bruised", "Bashed", "Twisted Wrist", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Carpal", "Cut", "Mangled Hand", "Severed"]
    : part === "forearm" ? ["Bruised", "Battered", "Extended Elbow", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Ulna", "Torn Artery", "Rent Forearm", "Split"]
    : ["Bruised", "Beaten", "Tendon Sprain", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Humerus", "Ripped Artery", "Maimed Arm", "Severed"];
  const lostPart = upper ? "arm" : part;
  return [
    r(labels[0]!, { conditions: [c("pain", 1)] }), r(labels[1]!, { instructions: ["disarm"] }), r(labels[2]!, { conditions: [c("trauma", 1, location)] }), r(labels[3]!, { conditions: [c("pain", 2)] }), r(labels[4]!, { conditions: [c("trauma", 2, location)] }),
    r(labels[5]!, { conditions: [c("pain", 1), c("bleed", hand ? 1 : 2)] }), r(labels[6]!, { conditions: [c("trauma", 3, location)] }), hand ? r(labels[7]!, { conditions: [c("bleed", 1)], quantities: [{ partId: "finger", side, formula: "1d4" }] }) : r(labels[7]!, { conditions: [c("bleed", upper ? 4 : 3)] }),
    r(labels[8]!, { conditions: [c("bleed", hand ? 2 : upper ? 4 : 3)], anatomy: [lost(lostPart, side, true)], treatment: surgery(labels[8]!) }), r(labels[9]!, { conditions: [c("bleed", hand ? 3 : upper ? 5 : 4)], anatomy: [lost(lostPart, side, true, true)] }),
  ];
};
const legRows = (part: "foot" | "shin" | "thigh", side: FixtureSide, location: FixtureLocation): FixtureRow[] => {
  const foot = part === "foot"; const thigh = part === "thigh";
  const labels = foot ? ["Bruised", "Bashed", "Twisted Ankle", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Tarsal", "Hacked", "Mangled Foot", "Severed"]
    : part === "shin" ? ["Bruised", "Battered", "Extended Knee", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Tibia", "Torn Artery", "Mutilated Shin", "Severed"]
    : ["Bruised", "Beaten", "Tendon Sprain", "Nerve Struck", "Hairline Fracture", "Transfixed", "Broken Femur", "Ripped Artery", "Maimed Thigh", "Severed"];
  const lostPart = thigh ? "leg" : part;
  return [
    r(labels[0]!, { conditions: [c("pain", 1)] }), r(labels[1]!, { instructions: ["fallProne"] }), r(labels[2]!, { conditions: [c("trauma", 1, location)] }), r(labels[3]!, { conditions: [c("pain", 2)] }), r(labels[4]!, { conditions: [c("trauma", 2, location)] }), r(labels[5]!, { conditions: [c("pain", 1), c("bleed", foot ? 1 : 2)] }),
    r(labels[6]!, { conditions: [c("trauma", 3, location)] }), foot ? r(labels[7]!, { conditions: [c("bleed", 1)], quantities: [{ partId: "toe", side, formula: "1d4" }] }) : r(labels[7]!, { conditions: [c("bleed", thigh ? 4 : 3)] }),
    r(labels[8]!, { conditions: [c("bleed", foot ? 2 : thigh ? 4 : 3)], anatomy: [lost(lostPart, side, true)], treatment: surgery(labels[8]!) }), r(labels[9]!, { conditions: [c("bleed", foot ? 3 : thigh ? 5 : 4)], anatomy: [lost(lostPart, side, true, true)] }),
  ];
};

export const INJURY_RULEBOOK_TARGETS: readonly FixtureTarget[] = [
  { targetId: "head.nose", generalLocation: "head", unitsRange: [1], rows: nose },
  { targetId: "head.jaw", generalLocation: "head", unitsRange: [2], rows: jaw },
  { targetId: "head.ear.left", generalLocation: "head", side: "left", unitsRange: [3], rows: ear("left") },
  { targetId: "head.ear.right", generalLocation: "head", side: "right", unitsRange: [4], rows: ear("right") },
  { targetId: "head.eye.left", generalLocation: "head", side: "left", unitsRange: [5], rows: eye("left") },
  { targetId: "head.eye.right", generalLocation: "head", side: "right", unitsRange: [6], rows: eye("right") },
  { targetId: "head.neck", generalLocation: "head", unitsRange: [7, 8], rows: neck },
  { targetId: "head.skull", generalLocation: "head", unitsRange: [9, 10], rows: skull },
  { targetId: "torso.shoulder.left", generalLocation: "torso", side: "left", unitsRange: [1], rows: shoulder("left", "leftArm") },
  { targetId: "torso.shoulder.right", generalLocation: "torso", side: "right", unitsRange: [2], rows: shoulder("right", "rightArm") },
  { targetId: "torso.pelvis", generalLocation: "torso", unitsRange: [3, 4], rows: pelvis },
  { targetId: "torso.ribCage", generalLocation: "torso", unitsRange: [5, 6], rows: ribCage },
  { targetId: "torso.guts", generalLocation: "torso", unitsRange: [7, 8], rows: guts },
  { targetId: "torso.liverKidney", generalLocation: "torso", unitsRange: [9], rows: liverKidney },
  { targetId: "torso.heartLung", generalLocation: "torso", unitsRange: [10], rows: heartLung },
  ...(["left", "right"] as const).flatMap((side) => {
    const arm = side === "left" ? "leftArm" as const : "rightArm" as const;
    const leg = side === "left" ? "leftLeg" as const : "rightLeg" as const;
    return [
      { targetId: `arm.hand.${side}`, generalLocation: arm, side, unitsRange: [1, 2, 3], rows: armRows("hand", side, arm) },
      { targetId: `arm.forearm.${side}`, generalLocation: arm, side, unitsRange: [4, 5, 6, 7], rows: armRows("forearm", side, arm) },
      { targetId: `arm.upperArm.${side}`, generalLocation: arm, side, unitsRange: [8, 9, 10], rows: armRows("upperArm", side, arm) },
      { targetId: `leg.foot.${side}`, generalLocation: leg, side, unitsRange: [1, 2, 3], rows: legRows("foot", side, leg) },
      { targetId: `leg.shin.${side}`, generalLocation: leg, side, unitsRange: [4, 5, 6, 7], rows: legRows("shin", side, leg) },
      { targetId: `leg.thigh.${side}`, generalLocation: leg, side, unitsRange: [8, 9, 10], rows: legRows("thigh", side, leg) },
    ];
  }),
];

export const INJURY_RULEBOOK_FIXTURE: readonly ExpandedFixtureEntry[] = INJURY_RULEBOOK_TARGETS.flatMap((target) =>
  target.rows.map((row, index) => ({ ...row, targetId: target.targetId, generalLocation: target.generalLocation, ...(target.side ? { side: target.side } : {}), unitsRange: [...target.unitsRange], damageRank: index + 1 })),
);
