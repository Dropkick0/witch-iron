import type {
  AbilityId, ElderContactQuality, LegacySpendDefinition, LineageDefinition, LineProjectStateV1,
  MajorSeasonalActionDefinition, MinorSeasonalActionDefinition, ProjectDefinition, ProjectId,
  ReplacementPreview, SeasonId,
} from "@witch-iron/contracts";

const starting = (id: LineageDefinition["id"], name: string, identity: string, projectId: ProjectId, abilityBonuses: readonly AbilityId[], unlockPrompt: string): LineageDefinition =>
  ({ id, name, category: "starting", identity, projectId, abilityBonuses, unlockPrompt });
const unlockable = (id: LineageDefinition["id"], name: string, projectId: ProjectId, unlockPrompt: string): LineageDefinition =>
  ({ id, name, category: "unlockable", identity: name, projectId, abilityBonuses: [], unlockPrompt });

export const LINEAGES: readonly LineageDefinition[] = freeze([
  starting("academic", "Academic", "Forbidden Learning", "university", ["finesse", "intelligence", "willpower", "personality"], "Find a truth that someone powerful buried—a forbidden text, impossible map, false law, censored history, or dead professor’s notes—and translate, prove, publish, or use it while the Line survives the fallout."),
  starting("musician", "Musician", "Song, Rumor & Taste", "theatre", ["agility", "quickness", "finesse", "personality"], "Move a crowd ready to riot, mourn, mutiny, confess, or crown the wrong hero through song, speech, scandal, or spectacle, and survive the fallout."),
  starting("pit-born", "Pit-Born", "Dirty Wins & Hard Living", "pit", ["muscle", "robustness", "agility", "quickness"], "When someone is broken for sport, debt, prison, or public example, win, free them, take the purse, or become the monster the crowd demanded."),
  starting("ordained", "Ordained", "Faith, Marks & Miracles", "temple", ["robustness", "intelligence", "willpower", "personality"], "Face a community whose faith is breaking under plague, famine, witch-panic, false saints, or a preacher; save or expose it, carry the relic, or bury the dead."),
  starting("shadow", "Shadow", "Theft, Luck & Lies", "syndicate", ["agility", "quickness", "willpower", "personality"], "Complete an impossible job behind honest doors: steal, move, forge, hide, or make the guilty thank you."),
  starting("veteran", "Veteran", "Orders & Battlefields", "regiment", ["muscle", "robustness", "willpower", "personality"], "In a collapsing campaign of starvation, mutiny, lost roads, or bad officers, hold the line, save the guns, lead the retreat, or make soldiers follow."),
  starting("witch", "Witch", "Tapping the Wicked Winds", "coven", ["agility", "intelligence", "willpower", "personality"], "Hear the Wicked Winds through fever, storm, birth, corpse, black tree, or child; bargain, steal the lesson, survive the curse, or prove the hearing."),
  starting("workhorse", "Workhorse", "Labor, Burden & Brawl", "club", ["muscle", "robustness", "finesse", "willpower"], "When a dock, mill, road, mine, or crew collapses under debt, hunger, bosses, strikebreakers, or impossible labor, outwork, outdrink, outfight, or move the impossible."),
  unlockable("anchorite", "Anchorite", "monastery", "Endure a desperate pilgrimage through hunger, cold, silence, or disease; carry the prayer, shelter another, or answer the plea."),
  unlockable("alchemist", "Alchemist", "alchemist-guild", "Produce, test, expose, or survive a needed cure, poison, draught, antidote, or tonic."),
  unlockable("arcanist", "Arcanist", "arcane-reliquary", "Decipher, bind, cast, disprove, or stop reckless use of a spell, crystal, meteor shard, codex, or formula that survived its maker."),
  unlockable("beast", "Beast", "wolfs-den", "When moon, hunger, fire, or blood reveals the beast, survive the change, kill the maker, or protect the pack."),
  unlockable("berserker", "Berserker", "war-hall", "Pass a red trial of feud, massacre, challenge, or doomed charge by winning glory, refusing retreat, or breaking the champion."),
  unlockable("black-thumb", "Black-Thumb", "league", "When a machine, weapon, bridge, press, or prototype is needed, steal the plans, expose the fraud, or survive the test."),
  unlockable("blooded", "Blooded", "blood-crypt", "Confront vampire hunger in a drained village, coffin, bargain, noble predator, or midnight claim; drink blood, break the claim, or steal the curse."),
  unlockable("crusader", "Crusader", "crusaders-fortress", "When a holy road, shrine, convoy, village, or pilgrim is marked, swear the oath, hold the gate, name the heretic, or shield the helpless."),
  unlockable("curseling", "Curseling", "curselings-haven", "When a Descendant, child, prisoner, or neighbor changes, hide them, save them, flee with them, prove them useful, or punish the mob."),
  unlockable("devil-bound", "Devil-Bound", "demons-cabal", "Face a bargain at impossible cost: sign, tempt, collect, betray, or survive the collector."),
  unlockable("dreadnaught", "Dreadnaught", "armory", "When the body must become a weapon before a wall, gate, or cannon is lost, survive the fusion, make the breach, or drag the machine home."),
  unlockable("druid", "Druid", "druids-grove", "When a grove, trail, river, corn ground, or boundary is cut, burned, or poisoned, bind the spirit, heal it, or answer its debt."),
  unlockable("flesh-sculptor", "Flesh Sculptor", "hospital", "When a body is dying, changing, or worth opening, attempt impossible surgery, preserve the monster, or save the patient."),
  unlockable("inquisitor", "Inquisitor", "stronghold", "Find proof and break the mask of a cult, conspiracy, false miracle, witch, or possessed official; brand the guilty."),
  unlockable("noble", "Noble", "court", "Secure or expose a title, inheritance, marriage, pardon, charter, scandal, or vote, and make the family need the name."),
  unlockable("occultist", "Occultist", "cult", "When a corpse, relic, cult text, soul, or tomb proves death negotiable, speak, steal the rite, bind, survive, or prove the dead can serve."),
  unlockable("red-hand", "Red-Hand", "assassins-guild", "Reach and kill an untouchable target through disguise, silence, steel, or one perfect stroke."),
  unlockable("revenant", "Revenant", "necropolis", "When a Descendant dies with a debt, oath, name, or family wrong unresolved, carry the grudge, expose or bury the lie, or drag justice back."),
  unlockable("rune-carver", "Rune-Carver", "clanhall", "Restore the Pattern, tame, bind, or prove the craft of a wild rune, relic, clan debt, carved weapon, gate, or craft law."),
  unlockable("warden", "Warden", "hunters-guild", "Track, mark, prove, save others from, or kill what stalks a road, coast, marsh, forest, or settlement."),
  unlockable("wind-forged", "Wind-Forged", "nexus", "When a Wicked Wind storm changes flesh, consume the essence, survive the weakness, seal the breach, or become it."),
]);

const PROJECT_NAMES: Readonly<Record<ProjectId, string>> = {
  university: "University", theatre: "Theatre", pit: "Pit", temple: "Temple", syndicate: "Syndicate", regiment: "Regiment", coven: "Coven", club: "Club",
  monastery: "Monastery", "alchemist-guild": "Alchemist Guild", "arcane-reliquary": "Arcane Reliquary", "wolfs-den": "Wolf’s Den", "war-hall": "War Hall",
  league: "League", "blood-crypt": "Blood Crypt", "crusaders-fortress": "Crusader’s Fortress", "curselings-haven": "Curseling’s Haven", "demons-cabal": "Demon’s Cabal",
  armory: "Armory", "druids-grove": "Druid’s Grove", hospital: "Hospital", stronghold: "Stronghold", court: "Court", cult: "Cult",
  "assassins-guild": "Assassin’s Guild", necropolis: "Necropolis", clanhall: "Clanhall", "hunters-guild": "Hunter’s Guild", nexus: "Nexus",
};
export const PROJECTS: readonly ProjectDefinition[] = freeze(LINEAGES.map((lineage) => ({
  id: lineage.projectId, name: PROJECT_NAMES[lineage.projectId], lineageId: lineage.id,
  effectEntries: [], missingEffectText: "Project effect content not yet encoded",
})));
export const PROJECT_SILVER_COSTS = freeze([0, 1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000, 256_000, 512_000] as const);
export const LEGACY_SPENDS: readonly LegacySpendDefinition[] = freeze([
  { id: "prevent-heir-loss", cost: 1, label: "Prevent Heir Loss", effect: "Prevent the loss of 1 Heir.", execution: "deferred" },
  { id: "extra-replacement-candidate", cost: 1, label: "Extra Replacement Candidate", effect: "Generate one extra replacement candidate, maximum 3 candidates.", execution: "deferred" },
  { id: "gain-heir", cost: 2, label: "Gain Heir", effect: "Gain +1 Heir, maximum 5.", execution: "previewOnly" },
  { id: "finish-project-early", cost: 3, label: "Finish Project Early", effect: "Finish one Project 1 Season earlier.", execution: "deferred" },
  { id: "backfill-above-cap", cost: 3, label: "Backfill Above Cap", effect: "A replacement enters +1 Tier above the Project cap, maximum Tier 10, using the higher Backfill Age.", execution: "deferred" },
]);
export const SEASONS: readonly SeasonId[] = freeze(["spring", "summer", "autumn", "winter"]);
export const MAJOR_SEASONAL_ACTIONS: readonly MajorSeasonalActionDefinition[] = freeze([
  { id: "train", label: "Train", outcome: "+1 Training Progress. Advance when Progress equals current Tier and enough XP exists." },
  { id: "recover-trauma", label: "Recover Trauma", outcome: "Reduce Trauma by d6." },
  { id: "work-project", label: "Work a Project", outcome: "Report listed silver and gain +1 Project Progress; payment automation remains disabled." },
  { id: "season-travel", label: "Season Travel", outcome: "Choose a destination and arrive by Season end." },
  { id: "field-heir", label: "Field an Heir", outcome: "+1 Heir to maximum 5; at 5 gain +1 Legacy instead." },
  { id: "retire", label: "Retire", outcome: "Leave active play, gain an Heir and Tier Legacy, and become a Living Elder." },
  { id: "fit-prosthesis", label: "Fit Prosthesis", outcome: "Rebuild a compatible missing part with the matching Prosthesis Talent." },
]);
export const MINOR_SEASONAL_ACTIONS: readonly MinorSeasonalActionDefinition[] = freeze([
  { id: "indulge-vice", label: "Indulge Vice", outcome: "Reduce Stress by 1." },
  { id: "shop", label: "Shop", outcome: "Find and buy one listed trapping, service, or batch." },
  { id: "craft", label: "Craft", outcome: "Perform workshop work under the relevant specialist rules." },
  { id: "contacts-errands", label: "Contacts & Errands", outcome: "Gain one Adept Contact or useful errand; record names, wants, and debts." },
]);

const lineageById = new Map(LINEAGES.map((entry) => [entry.id, entry]));
const projectById = new Map(PROJECTS.map((entry) => [entry.id, entry]));
export function getLineage(id: string): LineageDefinition | undefined { return lineageById.get(id as LineageDefinition["id"]); }
export function getProject(id: string): ProjectDefinition | undefined { return projectById.get(id as ProjectId); }
export function projectSilverCost(currentRating: number): number | null { assertRating(currentRating); return currentRating >= 10 ? null : PROJECT_SILVER_COSTS[currentRating + 1]!; }
export function requiredProjectProgress(currentRating: number): number | null { assertRating(currentRating); return currentRating >= 10 ? null : currentRating + 1; }
export function recordProjectContribution(project: LineProjectStateV1): LineProjectStateV1 {
  assertProjectState(project);
  if (project.rating >= 10) throw new Error("PROJECT_COMPLETE");
  const required = project.rating + 1;
  if (project.progress + 1 > required) throw new Error("PROJECT_PROGRESS_OVERFLOW");
  return project.progress + 1 === required ? { ...project, rating: project.rating + 1, progress: 0 } : { ...project, progress: project.progress + 1 };
}
export function assertProjectState(project: Pick<LineProjectStateV1, "rating" | "progress">): void {
  assertRating(project.rating);
  if (!Number.isInteger(project.progress) || project.progress < 0 || (project.rating === 10 ? project.progress !== 0 : project.progress >= project.rating + 1)) throw new Error("INVALID_PROJECT_PROGRESS");
}
export function replacementPreview(heirs: number): ReplacementPreview {
  assertHeirs(heirs);
  if (heirs === 0) return freeze({ mode: "distantBlood", candidateCount: 1, heirCost: 0, tier: 1, phenotypeCount: 1, backfillAvailable: false, startingStress: 3 });
  const candidateCount = Math.min(3, heirs) as 1 | 2 | 3;
  return freeze({ mode: "properHeir", candidateCount, heirCost: candidateCount, phenotypeCount: 3, backfillAvailable: true });
}
export function backfillCap(projects: Readonly<Record<string, LineProjectStateV1>>, lineageIds: readonly string[], unlocked: ReadonlySet<string>, distantBlood = false): number | null {
  if (distantBlood) return null;
  if (lineageIds.length !== 2 || lineageIds[0] === lineageIds[1]) throw new Error("TWO_DISTINCT_LINEAGES_REQUIRED");
  const lineages = lineageIds.map((id) => {
    const lineage = getLineage(id);
    if (!lineage) throw new Error("UNKNOWN_LINEAGE");
    if (!unlocked.has(id)) throw new Error("LINEAGE_LOCKED");
    return lineage;
  });
  return Math.max(...lineages.map((lineage) => projects[lineage.projectId]?.rating ?? 0));
}
export function elderContactQuality(tier: number): ElderContactQuality {
  if (!Number.isInteger(tier) || tier < 1 || tier > 10) throw new Error("INVALID_ELDER_TIER");
  return tier <= 2 ? "adept" : tier <= 5 ? "professional" : "master";
}
export function assertHeirs(heirs: number): void { if (!Number.isInteger(heirs) || heirs < 0 || heirs > 5) throw new Error("INVALID_HEIRS"); }
function assertRating(rating: number): void { if (!Number.isInteger(rating) || rating < 0 || rating > 10) throw new Error("INVALID_PROJECT_RATING"); }
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested);
    Object.freeze(value);
  }
  return value;
}
