import type {
  NeedStageDefinitionV1, RationRequirementV1, SeasonalActionDefinitionV1, SeasonalEventDefinitionV1,
  StormDefinitionV1, TerrainDefinitionV1, TravelBandDefinitionV1, TravelModeDefinitionV1, WorldSeasonId,
  WorldRuleDefinitionV1,
} from "@witch-iron/contracts";

export const WORLD_TIME_SECONDS = Object.freeze({
  round: 10, minute: 60, hour: 3_600, day: 86_400, week: 604_800,
  month: 2_419_200, season: 7_257_600, year: 29_030_400,
} as const);
export const WORLD_SEASONS = Object.freeze(["spring", "summer", "autumn", "winter"] as const);

const conditions = (...values: readonly [string, number][]) => Object.freeze({ kind: "conditions" as const, conditions: Object.freeze(values.map(([conditionId, rating]) => Object.freeze({ conditionId, rating }))) });
const death = Object.freeze({ kind: "death" as const });
const choice = (...choices: string[]) => Object.freeze({ kind: "choice" as const, choices: Object.freeze(choices) });
export const NEED_STAGE_REGISTRY: readonly NeedStageDefinitionV1[] = Object.freeze([
  { id: "air.minor.short-of-breath", needId: "air", rank: 1, label: "Short of Breath", thresholdSeconds: 10, consequence: conditions(["pain", 1]) },
  { id: "air.moderate.gasping", needId: "air", rank: 2, label: "Gasping", thresholdSeconds: 20, consequence: conditions(["pain", 3]) },
  { id: "air.major.asphyxiation", needId: "air", rank: 3, label: "Asphyxiation", thresholdSeconds: 30, consequence: death },
  { id: "water.minor.thirsty", needId: "water", rank: 1, label: "Thirsty", thresholdSeconds: 86_400, consequence: conditions(["fatigue", 1]) },
  { id: "water.moderate.parched", needId: "water", rank: 2, label: "Parched", thresholdSeconds: 172_800, consequence: conditions(["fatigue", 2], ["stress", 1]) },
  { id: "water.major.dehydrated", needId: "water", rank: 3, label: "Dehydrated", thresholdSeconds: 259_200, consequence: death },
  { id: "food.minor.hungry", needId: "food", rank: 1, label: "Hungry", thresholdSeconds: 86_400, consequence: conditions(["fatigue", 1]) },
  { id: "food.moderate.ravenous", needId: "food", rank: 2, label: "Ravenous", thresholdSeconds: 604_800, consequence: conditions(["fatigue", 2], ["pain", 1]) },
  { id: "food.major.starving", needId: "food", rank: 3, label: "Starving", thresholdSeconds: 1_814_400, consequence: death },
  { id: "sleep.minor.tired", needId: "sleep", rank: 1, label: "Tired", thresholdSeconds: 86_400, consequence: conditions(["stress", 1]) },
  { id: "sleep.moderate.exhausted", needId: "sleep", rank: 2, label: "Exhausted", thresholdSeconds: 172_800, consequence: conditions(["stress", 2], ["fatigue", 1]) },
  { id: "sleep.major.corpse-like", needId: "sleep", rank: 3, label: "Corpse-Like", thresholdSeconds: 259_200, consequence: choice("Stress 3", "Sleep for 12 uninterrupted hours") },
  { id: "light.minor.dim", needId: "light", rank: 1, label: "Dim", thresholdSeconds: 600, consequence: conditions(["stress", 1]) },
  { id: "light.moderate.dark", needId: "light", rank: 2, label: "Dark", thresholdSeconds: 3_600, consequence: conditions(["stress", 2], ["blind", 1]) },
  { id: "light.major.pitch-black", needId: "light", rank: 3, label: "Pitch Black", thresholdSeconds: 86_400, consequence: choice("Stress 3", "Spend two full days hiding in darkness and fleeing from light") },
]);

export const TRAVEL_MODE_REGISTRY: readonly TravelModeDefinitionV1[] = Object.freeze([
  { id: "on-foot", label: "On Foot", navigationHitsEasier: 0, encounterReduction: 0, resolution: "perTraveler", rationMultiplier: 1 },
  { id: "mounted", label: "Mounted", navigationHitsEasier: 1, encounterReduction: 1, resolution: "perTraveler", rationMultiplier: 1 },
  { id: "coach", label: "Coach", navigationHitsEasier: 2, encounterReduction: 2, resolution: "pilot", rationMultiplier: 1 },
  { id: "ship", label: "Ship", navigationHitsEasier: 3, encounterReduction: 3, resolution: "pilot", rationMultiplier: 2 },
]);
export const TRAVEL_BAND_REGISTRY: readonly TravelBandDefinitionV1[] = Object.freeze([
  { id: "days", label: "1–7 Days", navigationOppositionHits: 2, baseEncounterChecks: 1 },
  { id: "weeks", label: "2–4 Weeks", navigationOppositionHits: 4, baseEncounterChecks: 2 },
  { id: "months", label: "2–12 Months", navigationOppositionHits: 6, baseEncounterChecks: 3 },
]);
const rationUnits = { tiny: [1, 2, 4], small: [2, 4, 8], medium: [4, 8, 16], large: [8, 16, 32], huge: [16, 32, 64], gigantic: [32, 64, 128] } as const;
export const RATION_REQUIREMENT_REGISTRY: readonly RationRequirementV1[] = Object.freeze(Object.entries(rationUnits).flatMap(([size, values]) =>
  (["days", "weeks", "months"] as const).map((band, index) => Object.freeze({ id: `${size}.${band}`, size: size as RationRequirementV1["size"], band, units: values[index]! }))));
export const RATION_SHORTAGE_REGISTRY = Object.freeze([
  Object.freeze({ id: "gravelhack", minimum: 1, maximum: 2, diseaseId: "gravelhack", oppositionHits: 2 }),
  Object.freeze({ id: "dysentery", minimum: 3, maximum: 4, diseaseId: "dysentery", oppositionHits: 4 }),
  Object.freeze({ id: "rotfever", minimum: 5, maximum: null, diseaseId: "rotfever", oppositionHits: 6 }),
] as const);
export function shortageOpposition(shortage: number): { diseaseId: string; oppositionHits: number } | undefined {
  if (!Number.isInteger(shortage) || shortage <= 0) return undefined;
  if (shortage <= 2) return { diseaseId: "gravelhack", oppositionHits: 2 };
  if (shortage <= 4) return { diseaseId: "dysentery", oppositionHits: 4 };
  return { diseaseId: "rotfever", oppositionHits: 6 + 2 * Math.floor(shortage / 5) };
}

export function rationRequirement(size: RationRequirementV1["size"], bandId: RationRequirementV1["band"], modeId: TravelModeDefinitionV1["id"]): number {
  const base = RATION_REQUIREMENT_REGISTRY.find((entry) => entry.size === size && entry.band === bandId);
  const mode = TRAVEL_MODE_REGISTRY.find((entry) => entry.id === modeId);
  if (!base || !mode) throw new Error("UNKNOWN_TRAVEL_REQUIREMENT");
  return base.units * mode.rationMultiplier;
}

export function navigationOpposition(bandId: TravelBandDefinitionV1["id"], modeId: TravelModeDefinitionV1["id"]): number {
  const band = TRAVEL_BAND_REGISTRY.find((entry) => entry.id === bandId); const mode = TRAVEL_MODE_REGISTRY.find((entry) => entry.id === modeId);
  if (!band || !mode) throw new Error("UNKNOWN_TRAVEL_PLAN");
  return Math.max(0, band.navigationOppositionHits - mode.navigationHitsEasier);
}

export function travelEncounterCount(bandId: TravelBandDefinitionV1["id"], modeId: TravelModeDefinitionV1["id"], seasonalDelta: number, partyEncumbered: boolean): number {
  const band = TRAVEL_BAND_REGISTRY.find((entry) => entry.id === bandId); const mode = TRAVEL_MODE_REGISTRY.find((entry) => entry.id === modeId);
  if (!band || !mode || !Number.isInteger(seasonalDelta)) throw new Error("INVALID_ENCOUNTER_COUNT_INPUT");
  const count = Math.max(0, band.baseEncounterChecks + seasonalDelta - mode.encounterReduction);
  return partyEncumbered ? count * 2 : count;
}

export function travelDurationWithinPrintedRange(bandId: TravelBandDefinitionV1["id"], count: number): boolean {
  if (!Number.isInteger(count) || count < 1) return false;
  return bandId === "days" ? count <= 7 : bandId === "weeks" ? count >= 2 && count <= 4 : count >= 2 && count <= 12;
}

export function encounterChecker<T extends { tokenUuid: string; luck: number }>(participants: readonly T[]): T {
  if (!participants.length) throw new Error("TRAVEL_REQUIRES_PARTICIPANT");
  return [...participants].sort((a, b) => b.luck - a.luck || a.tokenUuid.localeCompare(b.tokenUuid))[0]!;
}

const terrainSource = [
  ["bygorr-forests", "Bygorr’s Forests", "To Chew You Up", [
    ["Disturb forest floor", "Insects and thorns", "Stress 1 or Gravelhack vs 2", "Sacrifice a trophy or Fatigue 1"],
    ["Hunt or kill a creature", "Sudden wildlife aggression", "Related Quarrels +1 Hit until leaving or one Encounter", "Lose exact key supplies or Fatigue 2"],
    ["Light a fire or visibly wound the forest", "Predators and chaos", "Stress 3 + Fatigue 2 or two Encounters", "Lose half current rations or related Quarrels +2 Hits until leaving"],
  ], ["Lone Wolf HD1", "Goblins Small Mob 5 HD1", "Blighted Treefolk HD2", "Carrion Harvesters Medium Mob 20 HD3", "Barkskin Wyrm HD6", "Beastbound HD8"]],
  ["corvis-alleys", "Corvis’ Alleys", "To Drag You Down", [
    ["Act suspiciously/display wealth", "", "Stress 1 or exact minor Item loss", "Lose d6×10s or Fatigue 1"], ["Bribe, steal, or deceive", "", "Stress 2 plus exact key Item loss, or one Encounter", "One named ally unavailable one week or Fatigue 2"], ["Attack/challenge a powerful local figure", "", "Stress 2 + Corruption 1 or two Encounters", "Exact significant resource loss"],
  ], ["Ratkin Scavenger HD1", "Small Mob Feral Hounds HD2", "Ashen Gargoyles HD3", "Spectral Reavers Medium Mob HD3", "Bloodgorge Butcher HD5", "Shadowclaws HD8"]],
  ["dominus-quarters", "Dominus’ Quarters", "To Crush Dissent", [
    ["Appear out of place/challenge authority", "", "Stress 1", "Public repentance or named service"], ["Publicly defy local rulership", "", "Stress 2 + Fatigue 1 or one Encounter", "Exact key equipment loss or cannot gain Contacts for one month"], ["Attack/challenge a high-ranking official", "", "Stress 3 plus cannot gain allies in the city, or two Encounters", "Named grueling task or Trauma 1 to right hand or jaw"],
  ], ["Crypt Walker HD1", "Small Mob Ratkin HD2", "Spectral Sentinel HD4", "Ashen Gargoyles HD3", "Stonejaw Crusher HD4", "Dreadknight HD7"]],
  ["furnos-mountains", "Furnos’ Mountains", "To Break You", [
    ["Scale mountainside/traverse ice", "", "One named time interval sheltering or Stress 1", "Fatigue 1 or exact minor warm gear loss"], ["Disturb mountain balance", "", "Stress 2 + Fatigue 1 or one Encounter", "Exact critical equipment loss or Fatigue 2"], ["Scale a peak", "", "Stress 3 + Trauma 1 to hands, or two Encounters", "Shelter one day or Trauma 1 to feet"],
  ], ["Highway Gobb HD2", "Ashen Gargoyles Small Mob HD3", "Bloodgorge Butcher HD3", "Thunderwing Drake HD5", "Griffon HD6", "Frostfang HD8"]],
  ["minera-swamps", "Minera’s Swamps", "To Corrupt and Change", [
    ["Enter murky water", "", "Stress 1 or Gravelhack vs 2", "Exact minor ration loss or named time delay"], ["Disturb alchemic hotspot/poisoned water", "", "Dysentery vs 4 or one Encounter", "Exact key supplies lost to rot"], ["Harm swamp spirit/drain waters", "", "Rotfever vs 6 or two Encounters", "d6 Concoctions or Corruption 1"],
  ], ["Bog Lurker HD1", "Small Mob Carrion Skulkers HD2", "Blighted Treefolk HD2", "Bog Behemoth HD4", "Violet Venomstalker HD5", "Alchemic Abomination HD7"]],
  ["nox-caves", "Nox’s Caves", "To Break Your Spirit", [
    ["Enter unstable cave", "", "Stress 1 or cave Quarrels +1 Hit until leaving", "Exact minor Item loss or Fatigue 1"], ["Disturb dead/linger with light", "", "Stress 2 + half current light sources, or one Encounter", "Exact key supply loss or Fatigue 2"], ["Settle for a day or more", "", "Stress 3 + Fatigue 1 or two Encounters", "Half current light sources or Trauma 1 to a chosen arm/leg"],
  ], ["Crypt Walker HD1", "Small Mob Feral Hounds HD2", "Carrion Harvesters Medium Mob HD3", "Spectral Sentinel HD4", "Stonejaw Crusher HD4", "Nightmare HD9"]],
  ["thonjun-seas", "Thonjun’s Seas", "To Swallow You Whole", [
    ["Sail uncharted water", "", "Stress 1 or exact minor supplies", "d6×10s ship supplies or Fatigue 1"], ["Cross reefs/defy tides", "", "Stress 2 + Fatigue 1 or one Encounter", "Exact navigation tool/crew-member loss or Fatigue 2"], ["Sail into storm/kill great sea creature", "", "Stress 3 + Fatigue 2 or two Encounters", "Half current provisions or related Quarrels +2 Hits until landing"],
  ], ["Lone Sea Drake HD1", "Small Mob Carrion Skulkers HD2", "Ashen Gargoyles HD3", "Leviathan Spawn HD7", "Sand Wyrm HD6", "Drowner HD8"]],
  ["ynir-fields", "Ynir’s Fields", "To Reap What You Sow", [
    ["Cross overgrowth/disturb crops", "", "Stress 1 or named time delay", "Exact ration loss or Fatigue 1"], ["Harm land", "", "Stress 2 + d6 rations or one Encounter", "Exact pest-damaged supplies or Fatigue 2"], ["Burn fields/start construction", "", "Stress 3 + all carried rations or two Encounters", "Exact critical resource or Fatigue 3 from grueling labor"],
  ], ["Crypt Walker HD1", "Small Mob Goblins HD1", "Blighted Treefolk HD2", "Carrion Skulkers Medium Mob HD3", "Basilisk HD5", "Harvest Horror HD7"]],
] as const;
const scales = ["minor", "moderate", "major"] as const;
export const TERRAIN_REGISTRY: readonly TerrainDefinitionV1[] = Object.freeze(terrainSource.map(([id, label, goal, rows, encounters]) => Object.freeze({
  id, label, goal, encounters: Object.freeze([...encounters]), challenges: Object.freeze(rows.map((row, index) => Object.freeze({
    id: `${id}.${scales[index]}`, terrainId: id, scale: scales[index]!, oppositionHits: (index * 2 + 2) as 2 | 4 | 6,
    trigger: row[0], ...(row[1] ? { response: row[1] } : {}), failure: row[2], victoryAtCost: row[3],
    requiresExactMethod: /exact|named|half current|all carried|d6|2d6/i.test(`${row[2]} ${row[3]}`),
    unresolved: id === "minera-swamps" && index === 1,
    ...(id === "minera-swamps" && index === 1 ? { unresolvedReason: "The source omits the second Victory-at-a-Cost method." } : {}),
  }))),
})));

const storms = [
  ["blue", "Blue Wind’s Tempest", "Scatter and disorient", "Haste, prophecy, lightning, gunfire, fate-breaking", "Stun 1 + Corruption 1", "Lose next Move or Action + Corruption 2", "Trapped d6 rounds, return with Stress 3 + Corruption 3", "Sapphire"],
  ["brown", "Brown Wind’s Gale", "Shred", "Blood, fear, fleeing prey, exposed meat, wounded beasts", "Pain 1 + Corruption 1", "Bleed 2 or d6×10s exact gear breaks + Corruption 2", "Bleed 4 + random Trauma 1 + Corruption 3", "Amber"],
  ["yellow", "Yellow Wind’s Sink", "Bury and preserve", "Digging, loads, ruins, graves, broken oaths", "Blind 1 + Corruption 1", "Prone + Entangle 2 + Corruption 2", "Entangle 6 + Air deprivation + Corruption 3", "Topaz"],
  ["green", "Green Wind’s Bloom", "Overwhelm with life", "Blood in soil, corpses, rot, seeds, stagnant camps", "Poison 1 + Corruption 1", "Entangle 2 + Corruption 2", "Entangle 4 + Air deprivation + Corruption 3", "Jade"],
  ["gray", "Gray Wind’s Shroud", "Confuse and consume fear", "Lies, secrets, lanterns, lone travelers, guilt", "Stress 1 + Corruption 1", "Blind 2 + Corruption 2", "Blind 4 + Stress 3 + Corruption 3", "Obsidian"],
  ["purple", "Purple Wind’s Eon", "Drag into decay", "Old and dying things, clocks, graves, ruins", "Fatigue 1 + Corruption 1", "Named exposed Item crumbles + Fatigue 2 + Corruption 2", "Fatigue 3 + random limb Trauma 1 + Corruption 3", "Amethyst"],
  ["red", "Red Wind’s Inferno", "Burn", "Fire, anger, wood, gunpowder, panic, violence", "Aflame 1 + Corruption 1", "Aflame 2 + Pain 1 + Corruption 2", "Aflame 4 + Air deprivation + Corruption 3", "Ruby"],
  ["white", "White Wind’s Glare", "Scour imperfection", "Corruption, demons, undead, shadows, lies, disease", "Blind 1 + Corruption 1", "Blind 2 + Pain 1 + Corruption 2", "Blind 4 + Stress 3 + Corruption 3", "Diamond"],
] as const;
export const STORM_REGISTRY: readonly StormDefinitionV1[] = Object.freeze(storms.map(([windId, label, goal, draw, edge, body, heart, gem]) => Object.freeze({ id: `${windId}-wind`, windId, label, goal, draw, failures: Object.freeze({ edge, body, heart }), gem })));
export const STORM_ZONE_OPPOSITION = Object.freeze({ edge: 2, body: 4, heart: 6 } as const);
export const STORM_DURATION_REGISTRY = Object.freeze([
  Object.freeze({ id: "passing", rollMinimum: 1, rollMaximum: 3, unit: "round", die: 6 }),
  Object.freeze({ id: "hunting", rollMinimum: 4, rollMaximum: 5, unit: "hour", die: 6 }),
  Object.freeze({ id: "settled", rollMinimum: 6, rollMaximum: 6, unit: "day", die: 6 }),
] as const);

export const SEASONAL_ACTION_REGISTRY: readonly SeasonalActionDefinitionV1[] = Object.freeze([
  { id: "train", label: "Train", size: "major", outcome: "+1 Training Progress", provider: "manual" }, { id: "recover-trauma", label: "Recover Trauma", size: "major", outcome: "Reduce d6 Trauma", provider: "medical" },
  { id: "work-project", label: "Work a Project", size: "major", outcome: "Report payment and gain +1 Project Progress", provider: "line" }, { id: "season-travel", label: "Season Travel", size: "major", outcome: "Arrive at a chosen destination by Season end", provider: "travel" },
  { id: "field-heir", label: "Field an Heir", size: "major", outcome: "+1 Heir, or +1 Legacy at the Heir cap", provider: "line" }, { id: "retire", label: "Retire", size: "major", outcome: "Leave active play and become a Living Elder", provider: "line" },
  { id: "fit-prosthesis", label: "Fit Prosthesis", size: "major", outcome: "Fit a compatible Prosthesis", provider: "manualFailClosed" }, { id: "indulge-vice", label: "Indulge Vice", size: "minor", outcome: "Reduce Stress by 1", provider: "effects" },
  { id: "shop", label: "Shop", size: "minor", outcome: "Link one canonical Commerce transaction", provider: "commerce" }, { id: "craft", label: "Craft", size: "minor", outcome: "Perform specialist crafting", provider: "manualFailClosed" },
  { id: "contacts-errands", label: "Contacts & Errands", size: "minor", outcome: "Gain one Adept Contact or useful errand", provider: "manual" },
]);

const seasonalRows: readonly (readonly string[])[] = [
  ["Blue Wind’s Tempest: Blue storm; haste, gunfire, lightning, prophecy, fate-breaking draw it.", "Red Wind’s Inferno: Red storm; fire, anger, dry wood, gunpowder, panic, violence draw it.", "Brown Wind’s Gale: Brown storm; blood, fear, fleeing prey, exposed meat, wounded beasts draw it.", "Gray Wind’s Shroud: Gray storm; lies, secrets, lanterns, lone travelers, hidden guilt draw it."],
  ["Muddy Roads, Full Rivers: road travel +1 length step; river travel −1 Encounter Check.", "Drought on the Flats: water costs double; road/field/dry travel demands ration planning.", "Harvest Reckoning: debts due; favors, livestock, tools, weapons, family accepted as payment.", "Frozen Roads: overland travel +1 length step; coach/sled valuable and contested."],
  ["Early Muster: Militia Contacts 1 Hit easier; evasion draws trouble.", "Cash Harvest: markets full; rare mundane goods 1 Hit easier to shop; thieves active.", "Bonfire Nights: rites grant passage; ignored rites make rural Contacts 1 Hit harder.", "Ration Lines: food watched; bulk buying draws attention; food jobs/theft pay double."],
  ["Short Grain: rations/cheap drink cost double; theft, riots, food jobs common.", "Militia on the March: patrols/raids/conscription; refusal draws trouble.", "Refugees on the Road: crowded roads; rumors easy; +1 Encounter Check.", "Bone Cold: shelter matters; poor camps/ruins/forced marches invite cold trouble."],
  ["Thaw-Sickness: Disease Treatment 1 Hit easier if paying double.", "Spikeball Blood Season: pit fights/gambling/duels available; violent Contacts 1 Hit easier.", "Rot in the Corn: rations cost double; curse accusations common.", "Night Watch: lawful Contacts easier; criminal movement harder after dark."],
  ["Runaways on the Move: tracking/hiding/betrayal work; bounty hunters everywhere.", "Rot & Swarm: wounds/corpses/camps attract vermin; disease trouble justified.", "Militia Justice: accusation becomes evidence; legal escalation; framing public enemies easier.", "Ghost Walkers: dead places active; spirit rumors reliable."],
  ["Witch Panic in the Chapel: occult acts draw suspicion; church/legal Contacts 1 Hit easier.", "Hurricane Rumblings: ship travel cheaper/riskier; sea/river +1 Encounter Check.", "Witch-Fear Spreads: occult/foreign/herbal gear suspicious; witch-hunters/informants abound.", "Church Crackdown: confession/purity/denunciation; hiding sin/witchcraft/corruption dangerous."],
  ["River Trade Opens Early: illegal/foreign goods easier; river smuggling pays double.", "Rebellion Talk: political jobs pay double and draw law attention.", "Smugglers Get Bold: contraband 1 Hit easier; law attention follows.", "Snowbound Justice: prisoners vanish; rescue/revenge hooks abundant."],
  ["Border Skirmish: checkpoints; military work pays double; crossings questioned.", "Heat Madness: insults escalate; social failures may become duels/brawls/mobs.", "Coven Work: witches/hedge practitioners easier to find; help creates debt/danger.", "Cabin Feuds: trapped neighbors; public grudges and hooks."],
  ["Green Wind’s Bloom: unchecked growth; blood/rot/seeds/stagnant camps draw it.", "White Wind’s Glare: corruption/demons/undead/shadows/lies/disease draw it.", "Yellow Wind’s Sink: digging/loads/ruins/graves/stonework/oaths draw it.", "Purple Wind’s Eon: old/dying things/clocks/graves/ruins/abandonment draw it."],
];
const seasonIds: readonly WorldSeasonId[] = ["spring", "summer", "autumn", "winter"];
function eventEffects(season: WorldSeasonId, roll: number): Readonly<Record<string, number>> {
  if (season === "spring" && roll === 2) return Object.freeze({ roadTravelLengthSteps: 1, riverEncounterChecks: -1 });
  if (season === "spring" && roll === 3) return Object.freeze({ militiaContactHits: 1 });
  if (season === "spring" && roll === 4) return Object.freeze({ rationPriceMultiplier: 2, cheapDrinkPriceMultiplier: 2 });
  if (season === "spring" && roll === 5) return Object.freeze({ diseaseTreatmentHits: 1, diseaseTreatmentPriceMultiplier: 2 });
  if (season === "spring" && roll === 7) return Object.freeze({ churchLegalContactHits: 1 });
  if (season === "summer" && roll === 7) return Object.freeze({ seaRiverEncounterChecks: 1 });
  if (season === "summer" && roll === 3) return Object.freeze({ rareMundaneShopHits: 1 });
  if (season === "summer" && roll === 5) return Object.freeze({ violentContactHits: 1 });
  if (season === "autumn" && roll === 3) return Object.freeze({ ruralContactHits: -1 });
  if (season === "autumn" && roll === 4) return Object.freeze({ encounterChecks: 1 });
  if (season === "autumn" && roll === 5) return Object.freeze({ rationPriceMultiplier: 2 });
  if (season === "autumn" && roll === 8) return Object.freeze({ contrabandShopHits: 1 });
  if (season === "winter" && roll === 2) return Object.freeze({ overlandTravelLengthSteps: 1 });
  if (season === "winter" && roll === 5) return Object.freeze({ lawfulContactHits: 1 });
  return Object.freeze({});
}
function eventTags(description: string): readonly string[] {
  const tags: string[] = [];
  if (/storm/i.test(description)) tags.push("storm");
  if (/travel|road|river|ship|sea|encounter/i.test(description)) tags.push("travel");
  if (/market|goods|buying|cost|shop|contraband|rations/i.test(description)) tags.push("commerce");
  if (/disease|treatment|healer/i.test(description)) tags.push("medical");
  if (/contact/i.test(description)) tags.push("contact");
  return Object.freeze(tags);
}
export const SEASONAL_EVENT_REGISTRY: readonly SeasonalEventDefinitionV1[] = Object.freeze(seasonalRows.flatMap((row, rowIndex) => seasonIds.map((season, seasonIndex) => {
  const text = row[seasonIndex]!; const split = text.indexOf(":"); const label = split < 0 ? text : text.slice(0, split);
  const description = split < 0 ? text : text.slice(split + 1).trim();
  return Object.freeze({ id: `${season}.${rowIndex + 1}`, season, roll: rowIndex + 1, label, description, tags: eventTags(description), numericEffects: eventEffects(season, rowIndex + 1) });
})));

const worldRule = (id: string, scope: WorldRuleDefinitionV1["scope"], sourceId: string, selector: WorldRuleDefinitionV1["selector"], kind: WorldRuleDefinitionV1["declaration"]["kind"], value: number | string): WorldRuleDefinitionV1 =>
  Object.freeze({ schemaVersion: 1, id, scope, sourceId, selector: Object.freeze(selector), declaration: Object.freeze({ kind, value }) });
export const WORLD_DECLARATIVE_RULE_REGISTRY: readonly Readonly<WorldRuleDefinitionV1>[] = Object.freeze([
  ...TRAVEL_MODE_REGISTRY.map((mode) => worldRule(`travel.navigation.${mode.id}`, "travelNavigation", mode.id, { modeId: mode.id }, "hitsDelta", mode.navigationHitsEasier)),
  worldRule("travel.encounter.target", "encounterCheck", "canonical.travel", { action: "encounterCheck" }, "targetPercentDelta", 40),
  ...SEASONAL_EVENT_REGISTRY.flatMap((event) => Object.entries(event.numericEffects).map(([field, value]) => worldRule(`season.${event.id}.${field}`, "seasonalModifier", event.id, { eventId: event.id, field }, field.toLowerCase().includes("encounter") ? "encounterCountDelta" : field.toLowerCase().includes("travel") ? "travelLengthSteps" : "hitsDelta", value))),
  worldRule("terrain.bygorr.moderate.related", "terrainQuarrel", "bygorr-forests.moderate", { terrainId: "bygorr-forests", whilePresent: true }, "hitsDelta", 1),
  worldRule("terrain.bygorr.major.related", "terrainQuarrel", "bygorr-forests.major", { terrainId: "bygorr-forests", whilePresent: true }, "hitsDelta", 2),
  worldRule("terrain.nox.minor.related", "terrainQuarrel", "nox-caves.minor", { terrainId: "nox-caves", whilePresent: true }, "hitsDelta", 1),
  worldRule("terrain.thonjun.major.related", "terrainQuarrel", "thonjun-seas.major", { terrainId: "thonjun-seas", whilePresent: true }, "hitsDelta", 2),
  worldRule("storm.appease", "stormAction", "canonical.storm", { actionKind: "appease" }, "hitsDelta", 2),
  worldRule("storm.defy", "stormAction", "canonical.storm", { actionKind: "defy" }, "hitsDelta", -2),
  ...NEED_STAGE_REGISTRY.map((stage) => worldRule(`need.lock.${stage.id}`, "needContribution", stage.id, { needId: stage.needId, stageId: stage.id }, "sourceLock", `NeedStage.{actorUuid}.${stage.id}`)),
]);

export function publicWorldRuleRegistry(): readonly Readonly<WorldRuleDefinitionV1>[] {
  return deepFreeze(structuredClone(WORLD_DECLARATIVE_RULE_REGISTRY));
}
function deepFreeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child); Object.freeze(value); } return value; }

export function assertWorldRegistryIntegrity(): void {
  const exact: readonly [string, number, number][] = [
    ["Need stages", NEED_STAGE_REGISTRY.length, 15], ["Travel modes", TRAVEL_MODE_REGISTRY.length, 4], ["Travel bands", TRAVEL_BAND_REGISTRY.length, 3],
    ["Ration requirements", RATION_REQUIREMENT_REGISTRY.length, 18], ["Terrain profiles", TERRAIN_REGISTRY.length, 8],
    ["Terrain challenges", TERRAIN_REGISTRY.flatMap((value) => value.challenges).length, 24], ["Terrain encounters", TERRAIN_REGISTRY.flatMap((value) => value.encounters).length, 48],
    ["Storms", STORM_REGISTRY.length, 8], ["Storm failures", STORM_REGISTRY.flatMap((value) => Object.values(value.failures)).length, 24],
    ["Seasonal actions", SEASONAL_ACTION_REGISTRY.length, 11], ["Seasonal events", SEASONAL_EVENT_REGISTRY.length, 40],
  ];
  for (const [label, actual, expected] of exact) if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
  if (new Set(NEED_STAGE_REGISTRY.map((value) => value.id)).size !== 15) throw new Error("Need stage IDs must be unique.");
  if (new Set(SEASONAL_EVENT_REGISTRY.map((value) => value.id)).size !== 40) throw new Error("Seasonal Event IDs must be unique.");
  if (new Set(WORLD_DECLARATIVE_RULE_REGISTRY.map((value) => value.id)).size !== WORLD_DECLARATIVE_RULE_REGISTRY.length) throw new Error("World rule IDs must be unique.");
}
assertWorldRegistryIntegrity();
