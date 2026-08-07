import assert from "node:assert/strict";
import test from "node:test";
import { buildCastingProfile, canCastListedPower, canUseSpontaneousPower, castingMemorizationPolicy, castingTotalContributions, legalCastingActions, validateMemorizationProposal } from "../src/casting-profile.ts";
import { defaultActorCastingState, defaultNpcCastingRatings } from "../src/casting-state.ts";
import { POWER_CONTENT_REGISTRY } from "@witch-iron/rules";

function actor(type: "descendant" | "npc" = "descendant") {
  const itemMap = new Map<string, any>();
  const items = { get: (id: string) => itemMap.get(id), [Symbol.iterator]: () => itemMap.values() };
  const value: any = {
    documentName: "Actor", uuid: `Actor.${type}`, name: type, type, isOwner: true, items,
    system: {
      tier: 1, magick: 7, faith: 8, stats: { score: 99, armorValue: 0, damage: 0, soak: 0 }, castingRatings: defaultNpcCastingRatings(),
      casting: { ...defaultActorCastingState(), affinities: ["blue.crosswind"], devotions: ["bygorr"] },
      conditions: [], abilities: { robustness: { bonus: 0 } },
    },
  };
  return { value, add(id: string, name: string, typeValue: string, system: Record<string, unknown>) { itemMap.set(id, { documentName: "Item", id, uuid: `${value.uuid}.Item.${id}`, name, type: typeValue, parent: value, system }); } };
}

test("NPC Casting uses explicit Magick and Faith ratings and never NPC Score", () => {
  const fixture = actor("npc"); fixture.value.system.castingRatings = { magick: 3, faith: 2 };
  fixture.add("vestment", "Claw Pendant", "trapping", { equipped: true, inventoryLocation: "worn" });
  const profile = buildCastingProfile(fixture.value);
  assert.equal(profile.magick.baseRating, 3); assert.equal(profile.magick.effectiveMaximum, 3);
  assert.equal(profile.faith.baseRating, 2); assert.equal(profile.faith.effectiveMaximum, 2);
  assert.notEqual(profile.magick.baseRating, fixture.value.system.stats.score);
});

test("Faith vestments block, cap at two and four, then allow the full rating", () => {
  const fixture = actor();
  assert.deepEqual(buildCastingProfile(fixture.value).faith.blockers, ["No matching canonical Vestment is visible and equipped."]);
  fixture.add("one", "Claw Pendant", "trapping", { equipped: true, inventoryLocation: "worn" });
  assert.equal(buildCastingProfile(fixture.value).faith.effectiveMaximum, 2);
  fixture.add("two", "Blade", "weapon", { equipped: true, inventoryLocation: "carried", schemaVersion: 3, baseDamage: 1, wear: 0, range: 0, attackMode: "melee", checkStatId: "muscle", catalogId: "", configurationStatus: "configured", mechanicsSource: "explicit", traitIds: [], encumbrance: 0, description: "" });
  assert.equal(buildCastingProfile(fixture.value).faith.effectiveMaximum, 4);
  fixture.add("three", "Stag Antlers", "trapping", { equipped: true, inventoryLocation: "worn" });
  assert.equal(buildCastingProfile(fixture.value).faith.effectiveMaximum, 8);
});

test("movement, mundane armor, and typed Talent providers assemble without prose parsing", () => {
  const fixture = actor();
  fixture.value.system.conditions = [{ id: "fatigue", rating: 2 }, { id: "trauma", rating: 1, location: "leftLeg" }, { id: "corruption", rating: 3 }];
  fixture.add("armor", "Coat", "armor", { schemaVersion: 1, armorValue: 2, coveredLocations: ["torso"], wearByLocation: { head: 0, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 }, equipped: true, traitIds: [], encumbrance: 0, description: "" });
  fixture.add("talent-a", "Mastering Wickedness", "talent", { canonicalId: "talent.mastering-wickedness" });
  fixture.add("talent-b", "Fueled by Corruption", "talent", { canonicalId: "talent.fueled-by-corruption" });
  const profile = buildCastingProfile(fixture.value);
  assert.equal(profile.magick.baseRating, 7);
  assert.equal(profile.magick.effectiveMaximum, 3); // 7 + 1 - 3 movement - 2 AV. Casting-total bonuses do not increase the pool.
  assert.deepEqual(profile.magick.adjustments.map((entry) => entry.adjustmentId), ["talent.mastering-wickedness", "condition.movement", "armor.mundane"]);
  assert.deepEqual(castingTotalContributions(fixture.value, { kind: "spell" } as any), [{ sourceId: "talent.fueled-by-corruption", label: "Fueled by Corruption", amount: 3 }]);
  assert.deepEqual(legalCastingActions(profile), ["casting.prepare", "spontaneous.prepare", "casting.memorization.propose"]);
});

test("an active Lodestone Chunk doubles the current channel before penalties and the Faith cap", () => {
  const fixture = actor();
  fixture.add("master", "Mastering Wickedness", "talent", { canonicalId: "talent.mastering-wickedness" });
  fixture.value.system.conditions = [{ id: "fatigue", rating: 2 }];
  fixture.value.system.casting.activeEffects = [{ schemaVersion: 1, effectId: "chunk", revision: 0, status: "active", sourceItemUuid: "Actor.descendant.Item.chunk", casterTokenUuid: "Scene.s.Token.caster", targetTokenUuid: "Scene.s.Token.caster", targetActorUuid: fixture.value.uuid, effectNodeId: "provider.lodestoneChunk.magick", remaining: 30, unit: "minutes", durationReceiptId: "duration" }];
  const profile = buildCastingProfile(fixture.value);
  assert.equal(profile.magick.effectiveMaximum, 14); // (7 base + 1 Talent) ×2, then Fatigue 2.
  assert.equal(profile.magick.adjustments.find((entry) => entry.adjustmentId === "magick.temporary.lodestoneChunk")?.delta, 8);
});

test("typed access Talents derive exact affiliations and spontaneous restrictions", () => {
  const nature = actor(); nature.value.system.casting.affinities = [];
  nature.add("nature", "Nature's Conduit", "talent", { canonicalId: "talent.natures-conduit" });
  assert.deepEqual(buildCastingProfile(nature.value).state.affinities, ["brown.howler", "green.briar"]);
  assert.equal(canUseSpontaneousPower(nature.value, { kind: "spell", windId: "green.briar" }), true);

  const expert = actor(); expert.value.system.casting.affinities = [];
  expert.add("expert", "Wicked Expertise", "talent", { canonicalId: "talent.wicked-expertise", castingProvider: { affiliationId: "red.brand" } });
  assert.deepEqual(buildCastingProfile(expert.value).state.affinities, ["red.brand"]);
  assert.equal(canUseSpontaneousPower(expert.value, { kind: "spell", windId: "red.brand" }), false);

  const all = actor(); all.value.system.casting.devotions = [];
  all.add("all", "All-Encompassing Devotion", "talent", { canonicalId: "talent.all-encompassing" });
  all.add("vestment", "Claw Pendant", "trapping", { equipped: true, inventoryLocation: "worn" });
  assert.equal(buildCastingProfile(all.value).state.devotions.length, 8);
  assert.equal(buildCastingProfile(all.value).faith.effectiveMaximum, 2);
  assert.equal(canUseSpontaneousPower(all.value, { kind: "miracle", faceId: "ynir" }), true);
});

test("memorization policy enforces provider affiliation, learned state, and Tier capacity", () => {
  const fixture = actor(); fixture.value.system.casting.affinities = [];
  fixture.add("master", "Mastering Wickedness", "talent", { canonicalId: "talent.mastering-wickedness", castingProvider: { affiliationId: "blue.crosswind" } });
  const spells = POWER_CONTENT_REGISTRY.filter((entry) => entry.kind === "spell" && entry.windId === "blue.crosswind" && entry.canonicalId).slice(0, 2);
  fixture.value.system.casting.learnedPowers = spells.map((entry) => ({ powerId: entry.canonicalId, sourceId: "test", grantedAtRevision: 0 }));
  assert.equal(castingMemorizationPolicy(fixture.value).spellCapacity, 1);
  assert.doesNotThrow(() => validateMemorizationProposal(fixture.value, spells[0]!.canonicalId!));
  fixture.value.system.casting.memorizedPowers = [{ memorizationId: "m1", powerId: spells[0]!.canonicalId!, proposedByUserId: "owner", status: "approved", revision: 1 }];
  assert.throws(() => validateMemorizationProposal(fixture.value, spells[1]!.canonicalId!), /SPELL_CAPACITY_EXCEEDED/);

  const all = actor(); all.value.system.casting.devotions = [];
  all.add("all", "All-Encompassing Devotion", "talent", { canonicalId: "talent.all-encompassing" });
  const miracle = POWER_CONTENT_REGISTRY.find((entry) => entry.kind === "miracle" && entry.canonicalId)!;
  all.value.system.casting.learnedPowers = [{ powerId: miracle.canonicalId!, sourceId: "test", grantedAtRevision: 0 }];
  assert.throws(() => validateMemorizationProposal(all.value, miracle.canonicalId!), /ALL_ENCOMPASSING_FORBIDDEN/);
});

test("Talent-gated listed Powers require approved memorization while All-Encompassing remains spontaneous-only", () => {
  const fixture = actor(); const power = POWER_CONTENT_REGISTRY.find((entry) => entry.kind === "spell" && entry.windId === "blue.crosswind" && entry.canonicalId)!;
  fixture.add("master", "Mastering Wickedness", "talent", { canonicalId: "talent.mastering-wickedness", castingProvider: { affiliationId: "blue.crosswind" } });
  assert.equal(canCastListedPower(fixture.value, power), false);
  fixture.value.system.casting.memorizedPowers = [{ memorizationId: "m", powerId: power.canonicalId, proposedByUserId: "owner", approvedByUserId: "gm", status: "approved", revision: 1 }];
  assert.equal(canCastListedPower(fixture.value, power), true);
  const all = actor(); all.add("all", "All-Encompassing Devotion", "talent", { canonicalId: "talent.all-encompassing" });
  const miracle = POWER_CONTENT_REGISTRY.find((entry) => entry.kind === "miracle" && entry.canonicalId)!;
  assert.equal(canCastListedPower(all.value, miracle), false);
});
