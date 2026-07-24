/**
 * Independent transcription fingerprint of the seven supplied 1.2 Trappings
 * images. This fixture intentionally imports no implementation registry.
 *
 * Every image field participates in the canonical projection hash: identity,
 * type, subgroup, name, Encumbrance, price, purchase unit/quantity,
 * availability, use text, Damage/AV, locations, Range, Ammo, Toxicity,
 * qualities, faction, and follower terms.
 */
export const TRAPPINGS_IMAGE_FIXTURE = Object.freeze({
  total: 166,
  counts: Object.freeze({ weapon: 41, ammunition: 4, armor: 20, concoction: 15, trapping: 72, service: 14 }),
  projectionSha256: "be9db603a786ddb93e372854a5f5c82e4605ce2ed9a1d757b8de2e63c27bca04",
  typeSha256: Object.freeze({
    weapon: "2a06ab1dcaaa380a94743e2ef8f6a526c2e5e28c4a44fba33f9570cbf8ad4c55",
    ammunition: "e75028923dbe4da3264fc5124ea78206a060b683d82994117bba96b7bb25e5f0",
    armor: "a60418dcf965525c3c4bf00afc2641e97d2d2a24995fd000d1f60752cc1cbe3b",
    concoction: "587783d62ca9790ce529019336d5419726c0ebfc109a251e9ebfd39b1a56dccd",
    trapping: "45f65e19d9ea0b0ae0862956d7c2d0d7e2cba211de3557610236356fe309b466",
    service: "5fcd12c7a55ddf3a451c4a4b828afa96f950d11dadf9ecea51024376617acfae",
  }),
  imageSpotChecks: Object.freeze({
    warbow: Object.freeze({ id: "weapon.warbow", listedDamage: "QB+7", encumbrance: 2, priceSilver: 145, range: "long", ammunitionType: "Arrow" }),
    siegeHarness: Object.freeze({ id: "armor.siege-harness", listedArmorValue: 5, encumbrance: 5, priceSilver: 600, coveredLocations: Object.freeze(["Head", "Torso"]) }),
    feralFury: Object.freeze({ id: "concoction.feral-fury", toxicity: 2, description: "Hands become beast-like claws dealing 2d6 Damage for d6 × 10 minutes." }),
    spectacles: Object.freeze({ id: "trapping.spectacles", encumbrance: 0, priceSilver: 1000 }),
    delver: Object.freeze({ id: "service.delver", hiringCostSilver: 250, weeklyUpkeepText: "1 Share", hd: 5, ability: 50, hits: 2 }),
  }),
});
