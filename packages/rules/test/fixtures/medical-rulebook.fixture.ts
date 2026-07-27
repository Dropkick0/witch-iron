export const SURGERY_FIXTURE = [
  ["nasalRealignment", "Bent & Broken Nose", 2, "Permanent", "Clean Up", 1, "trench-bite"],
  ["nasalReconstruction", "Mangled Nose", 4, "Permanent", "Close Up", 2, "corpseblight"],
  ["eyeReinsertion", "Popped Out Eye", 6, "Permanent", "Clean Up", 3, "consumption"],
  ["jawboneSetting", "Broken Jaw", 2, "Permanent", "Clean Up", 1, "trench-bite"],
  ["jawboneReattachment", "Detached Jaw", 4, "Permanent", "Clean Up", 2, "corpseblight"],
  ["airwayClearance", "Larynx Shut", 2, "Fatal", "Close Up", 1, "trench-bite"],
  ["cervicalAlignment", "Broken Neck", 4, "Fatal", "Clean Up", 2, "corpseblight"],
  ["earCanalClearance", "Tinnitus", 2, "Permanent", "Clean Up", 1, "trench-bite"],
  ["innerEarRepair", "Hearing Loss", 4, "Permanent", "Clean Up", 2, "corpseblight"],
  ["brainPressureRelief", "Brain Damage", 6, "Fatal", "Clean Up", 3, "consumption"],
  ["skullMending", "Skull Fracture", 6, "Fatal", "Close Up", 3, "consumption"],
  ["shoulderReconstruction", "Shattered Shoulder", 4, "Permanent", "Close Up", 2, "corpseblight"],
  ["pelvicBoneMending", "Shattered Pelvis", 6, "Permanent", "Close Up", 3, "consumption"],
  ["spinalStabilization", "Severed Spine", 6, "Fatal", "Close Up", 3, "consumption"],
  ["abdominalStitching", "Ripped Abs", 2, "Permanent", "Close Up", 1, "trench-bite"],
  ["handRebuilding", "Mangled Hand", 2, "Permanent", "Close Up", 1, "trench-bite"],
  ["forearmBoneSetting", "Rent Forearm", 4, "Permanent", "Clean Up", 2, "corpseblight"],
  ["totalArmReconstruction", "Maimed Arm", 6, "Permanent", "Close Up", 3, "consumption"],
  ["footRebuilding", "Mangled Foot", 2, "Permanent", "Close Up", 1, "trench-bite"],
  ["shinBoneSetting", "Mutilated Shin", 4, "Permanent", "Clean Up", 2, "corpseblight"],
  ["totalLegReconstruction", "Maimed Thigh", 6, "Permanent", "Close Up", 3, "consumption"],
] as const;

export const DISEASE_FIXTURE = [
  ["trench-bite", 2, "Lice-infested bedding or unclean camps.", "Bear-skin blanket", [["sleep-deprived", 1]]],
  ["corpseblight", 4, "Touch of the infected or cursed corpses.", "Crushed-beetle and honey salve", [["infect", 2], ["fatigue", 1]]],
  ["consumption", 6, "Miasma of rotting graves.", "Bitter liquid diet of boiled tree bark and spirits", [["poison", 2], ["pain", 1]]],
  ["gravelhack", 2, "Stagnant marsh or smoky-hearth air.", "Salt-water gargle while standing on one foot", [["infect", 2], ["fatigue", 1]]],
  ["dysentery", 4, "Foul water or spoiled food.", "Raw flour, one cup each hour", [["water-deprived", 2], ["infect", 1]]],
  ["rotfever", 6, "Vermin and tainted air.", "Herb-and-spice beak mask", [["poison", 2], ["infect", 1]]],
] as const;

// Independent ordered-field checksums. These are literal transcription
// fixtures, not values imported from the implementation registry.
export const MEDICAL_FIXTURE_SHA256 = {
  surgery: "37ac0ce726bb226441967b4a5f216704aec3da94e9cd5a93256b496244df81bd",
  diseases: "317211d320f6ca971a94c126c7b387bb2362f7c02a1022d069c0c3d96e955159",
} as const;
