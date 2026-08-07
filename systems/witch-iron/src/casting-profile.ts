import type { CastingChannelV1, CastingChannelProfileV1, CastingProfileV1, CastingRatingAdjustmentV1, FaceId, PowerItemDataV1 } from "@witch-iron/contracts";
import { FACE_REGISTRY, POWER_CONTENT_REGISTRY, effectiveCastingRating } from "@witch-iron/rules";
import { buildActorCombatProfile } from "./combat-profile.ts";
import { normalizeActorCastingState } from "./casting-state.ts";

const RATING_TALENTS: Readonly<Record<string, { channel: CastingChannelV1; delta: number }>> = Object.freeze({
  "talent.true-devotion": { channel: "faith", delta: 1 },
  "talent.mastering-wickedness": { channel: "magick", delta: 1 },
  "talent.all-encompassing": { channel: "faith", delta: 1 },
  "talent.battle-prayers": { channel: "faith", delta: 1 },
  "talent.wicked-expertise": { channel: "magick", delta: 1 },
  "talent.natures-conduit": { channel: "magick", delta: 1 },
  "talent.void-gift": { channel: "magick", delta: 1 },
  "talent.holy-sustenance": { channel: "faith", delta: 1 },
  "talent.spirit-walker": { channel: "faith", delta: 1 },
  "talent.baneful-weapon": { channel: "faith", delta: 1 },
  "talent.divine-guardian": { channel: "faith", delta: 1 },
  "talent.natures-flesh": { channel: "magick", delta: 1 },
  "talent.beast-companion": { channel: "magick", delta: 1 },
  "talent.arcane-fusion": { channel: "magick", delta: 1 },
  "talent.spellweaver": { channel: "magick", delta: 1 },
  "talent.permanence": { channel: "magick", delta: 1 },
  "talent.sacrifice": { channel: "magick", delta: 1 },
});

export function buildCastingProfile(actor: FoundryActorDocument): CastingProfileV1 {
  const state = normalizeActorCastingState(actor.system.casting);
  const conditions = Array.isArray(actor.system.conditions) ? actor.system.conditions : [];
  const ratingAdjustments: CastingRatingAdjustmentV1[] = [...state.adjustments.map((entry) => structuredClone(entry))];
  const talentIds = new Set<string>();
  const talentItems = new Map<string, FoundryItemDocument>();
  for (const item of actor.items) {
    if (item.type !== "talent") continue;
    const canonicalId = String(item.system.canonicalId ?? item.system.talentId ?? "");
    if (canonicalId) { talentIds.add(canonicalId); talentItems.set(canonicalId, item); }
  }
  for (const talentId of talentIds) {
    const provider = RATING_TALENTS[talentId];
    if (provider) {
      const sourceUuid = [...actor.items].find((item) => String(item.system.canonicalId ?? item.system.talentId ?? "") === talentId)?.uuid;
      ratingAdjustments.push({ adjustmentId: talentId, sourceKind: "talent", ...(sourceUuid ? { sourceUuid } : {}), label: talentLabel(talentId), delta: provider.delta });
    }
  }
  const movementPenalty = conditions.reduce((sum: number, entry: { id?: string; rating?: number; location?: string }) => {
    if (entry.id === "entangle" || entry.id === "fatigue") return sum + Math.max(0, Number(entry.rating ?? 0));
    if (entry.id === "trauma" && (entry.location === "leftLeg" || entry.location === "rightLeg")) return sum + Math.max(0, Number(entry.rating ?? 0));
    return sum;
  }, 0);
  const speechHearingPenalty = conditionRating(conditions, "deaf");
  const combatProfile = buildActorCombatProfile(actor);
  const mundaneArmorValue = Math.max(0, ...Object.values(combatProfile.armorValueByLocation));
  const affinities = derivedAffinities(state.affinities, talentItems);
  const devotions = derivedDevotions(state.devotions, talentItems);
  const faithFace = devotions.length === 1 ? devotions[0] : undefined;
  const vestmentCount = faithFace ? matchingVestmentCount(actor, faithFace) : talentIds.has("talent.all-encompassing") ? matchingAnyVestmentCount(actor) : 0;
  const npcRatings = actor.system.castingRatings as Partial<import("@witch-iron/contracts").CastingRatingsV1> | undefined;
  const baseMagick = actor.type === "npc" ? safeRating(npcRatings?.magick) : safeRating(actor.system.magick);
  const baseFaith = actor.type === "npc" ? safeRating(npcRatings?.faith) : safeRating(actor.system.faith);
  for (const channel of ["magick", "faith"] as const) {
    const effect = state.activeEffects.find((entry) => entry.status === "active" && entry.effectNodeId === `provider.lodestoneChunk.${channel}`);
    if (!effect) continue;
    const base = channel === "magick" ? baseMagick : baseFaith;
    const currentRating = Math.max(0, base + ratingAdjustments.filter((entry) => appliesTo(entry, channel)).reduce((sum, entry) => sum + entry.delta, 0));
    ratingAdjustments.push({ adjustmentId: `${channel}.temporary.lodestoneChunk`, sourceKind: "temporary", sourceUuid: effect.sourceItemUuid, label: "Lodestone Chunk ×2", delta: currentRating });
  }
  const magick = effectiveCastingRating({ channel: "magick", baseRating: baseMagick, adjustments: ratingAdjustments.filter((entry) => appliesTo(entry, "magick")), movementConditionRating: movementPenalty, mundaneArmorValue });
  const faith = effectiveCastingRating({ channel: "faith", baseRating: baseFaith, adjustments: ratingAdjustments.filter((entry) => appliesTo(entry, "faith")), speechOrHearingConditionRating: speechHearingPenalty, vestmentCount });
  const visiblePowerIds = [...new Set([
    ...state.learnedPowers.map((entry) => entry.powerId),
    ...state.memorizedPowers.filter((entry) => entry.status === "approved").map((entry) => entry.powerId),
  ])].filter((id) => POWER_CONTENT_REGISTRY.some((entry) => entry.canonicalId === id));
  const warnings = [...state.warnings];
  if (affinities.length > 1 && !talentIds.has("talent.natures-conduit")) warnings.push("Multiple ordinary Winds require GM reconciliation.");
  if (devotions.length > 1 && !talentIds.has("talent.all-encompassing")) warnings.push("Multiple Faces require an explicit provider.");
  return freeze({
    actorUuid: actor.uuid,
    actorLabel: actor.name,
    revision: state.revision,
    state: { ...state, affinities, devotions },
    magick: channelProfile(magick),
    faith: channelProfile(faith),
    visiblePowerIds,
    warnings: [...new Set(warnings)],
  });
}

export function canUseSpontaneousPower(actor: FoundryActorDocument, power: Pick<PowerItemDataV1, "kind" | "windId" | "faceId">): boolean {
  const profile = buildCastingProfile(actor);
  const talentIds = new Set([...actor.items].filter((item) => item.type === "talent").map((item) => String(item.system.canonicalId ?? item.system.talentId ?? "")));
  if (power.kind === "spell") {
    if (!power.windId || !profile.state.affinities.includes(power.windId)) return false;
    if (talentIds.has("talent.wicked-expertise") && !talentIds.has("talent.mastering-wickedness") && !talentIds.has("talent.natures-conduit") && !talentIds.has("talent.void-gift")) return false;
    return true;
  }
  if (!power.faceId || !profile.state.devotions.includes(power.faceId)) return false;
  if (talentIds.has("talent.battle-prayers") && !talentIds.has("talent.true-devotion") && !talentIds.has("talent.all-encompassing")) return false;
  return true;
}

export function canCastListedPower(actor: FoundryActorDocument, power: Pick<PowerItemDataV1, "kind" | "canonicalId">): boolean {
  if (!power.canonicalId) return false;
  const state = normalizeActorCastingState(actor.system.casting);
  const talentIds = new Set([...actor.items].filter((item) => item.type === "talent").map((item) => String(item.system.canonicalId ?? item.system.talentId ?? "")));
  if (power.kind === "miracle" && talentIds.has("talent.all-encompassing")) return false;
  const requiresMemorization = power.kind === "spell"
    ? ["talent.mastering-wickedness", "talent.wicked-expertise", "talent.natures-conduit", "talent.void-gift"].some((id) => talentIds.has(id))
    : ["talent.true-devotion", "talent.battle-prayers"].some((id) => talentIds.has(id));
  return !requiresMemorization || state.memorizedPowers.some((entry) => entry.powerId === power.canonicalId && entry.status === "approved");
}

export function castingTotalContributions(actor: FoundryActorDocument, power: PowerItemDataV1): readonly { sourceId: string; label: string; amount: number }[] {
  const channel = power.kind === "spell" ? "magick" : "faith";
  const conditions = Array.isArray(actor.system.conditions) ? actor.system.conditions : [];
  const talentIds = new Set([...actor.items].filter((item) => item.type === "talent").map((item) => String(item.system.canonicalId ?? item.system.talentId ?? "")).filter(Boolean));
  const contributions: { sourceId: string; label: string; amount: number }[] = [];
  if (channel === "magick" && talentIds.has("talent.fueled-by-corruption")) {
    const amount = conditionRating(conditions, "corruption");
    if (amount) contributions.push({ sourceId: "talent.fueled-by-corruption", label: "Fueled by Corruption", amount });
  }
  if (channel === "faith" && talentIds.has("talent.mad-enlightenment")) {
    const amount = conditions.reduce((sum: number, entry: { rating?: number }) => sum + Math.max(0, Number(entry.rating ?? 0)), 0);
    if (amount) contributions.push({ sourceId: "talent.mad-enlightenment", label: "Mad Enlightenment", amount });
  }
  const blessed = [...actor.items].filter((item) => item.type === "prosthesis" && item.system.castingProvider?.blessedGift === true && item.system.equipped !== false);
  if (blessed.length) contributions.push({ sourceId: "talent.blessed-gift", label: "Blessed Gift", amount: blessed.length });
  return freeze(contributions);
}

export function legalCastingActions(profile: CastingProfileV1): readonly import("@witch-iron/contracts").CastingCommandKindV1[] {
  const actions: import("@witch-iron/contracts").CastingCommandKindV1[] = [];
  if (profile.magick.effectiveMaximum > 0 && profile.state.affinities.length > 0) actions.push("casting.prepare", "spontaneous.prepare");
  if (profile.faith.effectiveMaximum > 0 && profile.state.devotions.length > 0) actions.push("casting.prepare", "spontaneous.prepare");
  actions.push("casting.memorization.propose");
  return Object.freeze([...new Set(actions)]);
}

export interface CastingMemorizationPolicy {
  readonly spellCapacity: number;
  readonly miracleCapacity: number;
  readonly legalWindIds: readonly import("@witch-iron/contracts").CastingWindId[];
  readonly legalFaceIds: readonly FaceId[];
  readonly blocksAllMiracles: boolean;
  readonly sources: readonly string[];
}

export function castingMemorizationPolicy(actor: FoundryActorDocument): CastingMemorizationPolicy {
  const tier = Math.max(0, Math.floor(Number(actor.system.tier ?? 0)));
  const talents = new Map([...actor.items].filter((item) => item.type === "talent").map((item) => [String(item.system.canonicalId ?? item.system.talentId ?? ""), item]));
  const winds = new Set<import("@witch-iron/contracts").CastingWindId>(); const faces = new Set<FaceId>(); const sources: string[] = [];
  let spellCapacity = 0; let miracleCapacity = 0;
  const selectedWind = (id: string): import("@witch-iron/contracts").CastingWindId | undefined => {
    const value = String(talents.get(id)?.system.castingProvider?.affiliationId ?? "");
    return ["blue.crosswind", "brown.howler", "yellow.cairn", "green.briar", "gray.murk", "purple.toll", "red.brand", "white.lye"].includes(value) ? value as import("@witch-iron/contracts").CastingWindId : undefined;
  };
  const selectedFace = (id: string): FaceId | undefined => { const value = String(talents.get(id)?.system.castingProvider?.affiliationId ?? ""); return FACE_REGISTRY.some((entry) => entry.id === value) ? value as FaceId : undefined; };
  if (talents.has("talent.mastering-wickedness")) { const wind = selectedWind("talent.mastering-wickedness"); if (wind) winds.add(wind); spellCapacity += tier; sources.push("talent.mastering-wickedness"); }
  if (talents.has("talent.wicked-expertise")) { const wind = selectedWind("talent.wicked-expertise"); if (wind) winds.add(wind); spellCapacity += tier * 2; sources.push("talent.wicked-expertise"); }
  if (talents.has("talent.natures-conduit")) { winds.add("brown.howler"); winds.add("green.briar"); spellCapacity += tier; sources.push("talent.natures-conduit"); }
  if (talents.has("talent.void-gift")) { winds.add("foul.miasma"); spellCapacity += tier; sources.push("talent.void-gift"); }
  if (talents.has("talent.true-devotion")) { const face = selectedFace("talent.true-devotion"); if (face) faces.add(face); miracleCapacity += tier; sources.push("talent.true-devotion"); }
  if (talents.has("talent.battle-prayers")) { const face = selectedFace("talent.battle-prayers"); if (face) faces.add(face); miracleCapacity += Math.floor(tier / 2); sources.push("talent.battle-prayers"); }
  const blocksAllMiracles = talents.has("talent.all-encompassing");
  if (blocksAllMiracles) { miracleCapacity = 0; faces.clear(); sources.push("talent.all-encompassing"); }
  return freeze({ spellCapacity, miracleCapacity, legalWindIds: [...winds], legalFaceIds: [...faces], blocksAllMiracles, sources });
}

export function validateMemorizationProposal(actor: FoundryActorDocument, powerId: string, replacingMemorizationId?: string): void {
  const state = normalizeActorCastingState(actor.system.casting); const power = POWER_CONTENT_REGISTRY.find((entry) => entry.canonicalId === powerId);
  if (!power) throw new Error("CASTING_POWER_UNKNOWN");
  if (!state.learnedPowers.some((entry) => entry.powerId === powerId)) throw new Error("CASTING_MEMORIZATION_REQUIRES_LEARNED_POWER");
  const policy = castingMemorizationPolicy(actor);
  const occupied = state.memorizedPowers.filter((entry) => entry.memorizationId !== replacingMemorizationId && (entry.status === "approved" || entry.status === "proposed"));
  if (power.kind === "spell") {
    if (!power.windId || !policy.legalWindIds.includes(power.windId)) throw new Error("CASTING_MEMORIZATION_WIND_ILLEGAL");
    if (occupied.filter((entry) => POWER_CONTENT_REGISTRY.find((candidate) => candidate.canonicalId === entry.powerId)?.kind === "spell").length >= policy.spellCapacity) throw new Error("CASTING_MEMORIZATION_SPELL_CAPACITY_EXCEEDED");
  } else {
    if (policy.blocksAllMiracles) throw new Error("CASTING_MEMORIZATION_ALL_ENCOMPASSING_FORBIDDEN");
    if (!power.faceId || !policy.legalFaceIds.includes(power.faceId)) throw new Error("CASTING_MEMORIZATION_FACE_ILLEGAL");
    if (occupied.filter((entry) => POWER_CONTENT_REGISTRY.find((candidate) => candidate.canonicalId === entry.powerId)?.kind === "miracle").length >= policy.miracleCapacity) throw new Error("CASTING_MEMORIZATION_MIRACLE_CAPACITY_EXCEEDED");
  }
}

function matchingVestmentCount(actor: FoundryActorDocument, faceId: FaceId): number {
  const definition = FACE_REGISTRY.find((entry) => entry.id === faceId);
  if (!definition?.vestments) return 0;
  const names = new Set(definition.vestments.map(normalizeName));
  return Math.min(3, [...actor.items].filter((item) => item.system.equipped === true && item.system.inventoryLocation !== "stored" && names.has(normalizeName(item.name))).length);
}
function matchingAnyVestmentCount(actor: FoundryActorDocument): number {
  const names = new Set(FACE_REGISTRY.flatMap((entry) => entry.vestments ?? []).map(normalizeName));
  return Math.min(3, [...actor.items].filter((item) => item.system.equipped === true && item.system.inventoryLocation !== "stored" && names.has(normalizeName(item.name))).length);
}

function derivedAffinities(base: readonly import("@witch-iron/contracts").CastingWindId[], talents: ReadonlyMap<string, FoundryItemDocument>): import("@witch-iron/contracts").CastingWindId[] {
  const values = new Set(base);
  if (talents.has("talent.natures-conduit")) { values.add("brown.howler"); values.add("green.briar"); }
  if (talents.has("talent.void-gift")) values.add("foul.miasma");
  for (const id of ["talent.mastering-wickedness", "talent.wicked-expertise"] as const) {
    const selected = String(talents.get(id)?.system.castingProvider?.affiliationId ?? "");
    if (["blue.crosswind", "brown.howler", "yellow.cairn", "green.briar", "gray.murk", "purple.toll", "red.brand", "white.lye"].includes(selected)) values.add(selected as import("@witch-iron/contracts").CastingWindId);
  }
  return [...values];
}
function derivedDevotions(base: readonly FaceId[], talents: ReadonlyMap<string, FoundryItemDocument>): FaceId[] {
  const values = new Set(base);
  if (talents.has("talent.all-encompassing")) for (const face of FACE_REGISTRY) values.add(face.id as FaceId);
  for (const id of ["talent.true-devotion", "talent.battle-prayers"] as const) {
    const selected = String(talents.get(id)?.system.castingProvider?.affiliationId ?? "");
    if (FACE_REGISTRY.some((face) => face.id === selected)) values.add(selected as FaceId);
  }
  return [...values];
}

function appliesTo(adjustment: CastingRatingAdjustmentV1, channel: CastingChannelV1): boolean {
  const provider = RATING_TALENTS[adjustment.adjustmentId];
  if (provider) return provider.channel === channel;
  return adjustment.adjustmentId.startsWith(`${channel}.`) || adjustment.adjustmentId.includes(`.${channel}.`) || adjustment.sourceKind === "gmAttested" || adjustment.sourceKind === "temporary";
}

function channelProfile(value: ReturnType<typeof effectiveCastingRating>): CastingChannelProfileV1 {
  return { channel: value.channel, baseRating: value.baseRating, effectiveMaximum: value.effectiveMaximum, cap: value.cap, adjustments: value.adjustments, blockers: value.blockers };
}

function conditionRating(conditions: readonly { id?: string; rating?: number }[], id: string): number {
  return conditions.filter((entry) => entry.id === id).reduce((sum, entry) => sum + Math.max(0, Number(entry.rating ?? 0)), 0);
}
function safeRating(value: unknown): number { const result = Number(value); return Number.isSafeInteger(result) && result >= 0 ? result : 0; }
function normalizeName(value: string): string { return value.normalize("NFKD").replace(/[^\p{Letter}\p{Number}]+/gu, " ").trim().toLocaleLowerCase(); }
function talentLabel(id: string): string { return id.replace(/^talent\./, "").split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" "); }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { Object.freeze(value); for (const child of Object.values(value as Record<string, unknown>)) freeze(child); } return value; }
