import assert from "node:assert/strict";
import test from "node:test";
import type { ActorCombatProfile, CombatWorkflowRecord, HitLocation } from "@witch-iron/contracts";
import { HIT_LOCATIONS } from "@witch-iron/contracts";
import { adjustmentDraft, authoritativePreviewPaths, confirmedLocationCommand, initialLocationDraft, legalDraftLocations, locationPreviews, moveLocationDraft, randomHitLocation, selectInitialLocation } from "../src/chat/anatomical-selector.ts";

const locations = (value: number) => Object.fromEntries(HIT_LOCATIONS.map((location) => [location, value])) as Record<HitLocation, number>;
const wear = Object.fromEntries(HIT_LOCATIONS.map((location) => [location, { current: 0, maximum: 2, remaining: 2 }])) as any;
function profile(name: string, damage: number, soak: number): ActorCombatProfile {
  return { actorUuid: `Actor.${name}`, actorName: name, baseDamage: damage, legacyWeaponDamageFallback: 0, weapons: [], equippedWeapons: [], ambiguousWeaponItemIds: [], armor: [], armorValueByLocation: locations(soak - 2), baseSoakByLocation: locations(2), finalSoakByLocation: locations(soak), armorWearCapacityByLocation: wear, injuries: [], trauma: [] };
}
const record = { availableHits: 6 } as CombatWorkflowRecord;

test("the defender anatomy draft covers every location and remains local until confirmation", () => {
  const original = initialLocationDraft(6);
  assert.deepEqual(Object.keys(legalDraftLocations(original)), HIT_LOCATIONS);
  const selected = selectInitialLocation(original, "head");
  assert.equal(original.current, undefined);
  assert.equal(selected.current, "head");
  assert.equal(Object.isFrozen(selected), true);
});

test("adjustment allows canonical movement and immediate backtracking refunds two Hits", () => {
  const start = adjustmentDraft("leftArm", 6);
  const torso = moveLocationDraft(start, "torso");
  const head = moveLocationDraft(torso, "head");
  assert.deepEqual(head.path, ["leftArm", "torso", "head"]);
  assert.equal(head.hitsSpent, 4);
  const refunded = moveLocationDraft(head, "torso");
  assert.deepEqual(refunded.path, ["leftArm", "torso"]);
  assert.equal(refunded.hitsSpent, 2);
  assert.equal(refunded.hitsRemaining, 4);
  assert.equal(legalDraftLocations(refunded).rightLeg, true);
  assert.throws(() => moveLocationDraft(head, "rightArm"), /not adjacent/);
});

test("forced Cover review previews only its fixed location and never proposes movement", () => {
  const draft = adjustmentDraft("head", 6);
  assert.deepEqual(authoritativePreviewPaths(draft, true), [{ location: "head", path: ["head"] }]);
  assert.ok(authoritativePreviewPaths(draft).some((entry) => entry.path.join(",") === "head,torso"));
});

test("insufficient Hits disable movement while a one-location path remains confirmable", () => {
  const draft = adjustmentDraft("head", 1);
  assert.equal(legalDraftLocations(draft).torso, false);
  assert.deepEqual(draft.path, ["head"]);
  assert.equal(draft.hitsRemaining, 1);
});

test("random location selection uses injected randomness and rejects invalid values", () => {
  assert.equal(randomHitLocation(() => 0), "head");
  assert.equal(randomHitLocation(() => 0.999), "rightLeg");
  assert.throws(() => randomHitLocation(() => 1), /less than one/);
});

test("previews use acting-role profiles, Soak, AV, and remaining Hits", () => {
  const previews = locationPreviews(record, profile("attacker", 8, 2), profile("defender", 2, 5), adjustmentDraft("torso", 6));
  const torso = previews.find((value) => value.location === "torso")!;
  assert.equal(torso.finalSoak, 5);
  assert.equal(torso.armorValue, 3);
  assert.equal(torso.projectedDamage, 9);
  const reversed = locationPreviews(record, profile("defender", 2, 5), profile("attacker", 8, 2), adjustmentDraft("torso", 6));
  assert.equal(reversed.find((value) => value.location === "torso")?.projectedDamage, 6);
});

test("adjacent preview spends two Hits and confirmed commands preserve revision and full path", () => {
  const state = adjustmentDraft("leftArm", 6);
  const previews = locationPreviews(record, profile("attacker", 8, 2), profile("defender", 2, 5), state);
  assert.equal(previews.find((value) => value.location === "leftArm")?.projectedDamage, 9);
  assert.equal(previews.find((value) => value.location === "torso")?.projectedDamage, 7);
  const path = moveLocationDraft(moveLocationDraft(state, "torso"), "head");
  const command = confirmedLocationCommand({ ...record, revision: 7 }, "ChatMessage.workflow", "command-1", "adjustment", path.path);
  assert.equal(command.expectedRevision, 7);
  assert.deepEqual((command as any).path, ["leftArm", "torso", "head"]);
  const location = confirmedLocationCommand({ ...record, revision: 4 }, "ChatMessage.workflow", "command-2", "initial", ["rightLeg"]);
  assert.equal(location.expectedRevision, 4);
  assert.equal((location as any).initialLocation, "rightLeg");
});
