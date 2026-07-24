import {
  CATALOG_CONTENT_VERSION,
  CATALOG_SCHEMA_VERSION,
  type CatalogEntryV1,
  type CatalogQualityRef,
  type PurchaseAvailability,
  type RangeBand,
} from "@witch-iron/contracts";

const meleeRows = `
Stab|Dirk|1|8|MB+3|Size (Small), Defend 1
Stab|Bayonet|1|15|MB+4|Size (Small), Brutal 1, Disrupt 1
Stab|Hunting Spear|2|18|MB+4|Reach 1
Stab|Smallsword|1|80|MB+4|Accurate 1, Defend 1
Stab|Rapier|1|90|MB+4|Defend 1, Blade-Trap
Stab|Lance|2|60|MB+4|Cavalry (Brutal 4, Reach 1)
Stab|Long Pike|4|195|MB+7|Size (Large), Reach 2, Inaccurate 1
Chop|Tomahawk|1|15|MB+4|Size (Small), Brutal 1, Versatile
Chop|Cutlass|1|18|MB+4|Bleed 1
Chop|Woodsman’s Axe|3|50|MB+5|Brutal 1, Rend 1, Disrupt 1
Chop|Officer’s Sabre|2|55|MB+4|Accurate 1, Bleed 1
Chop|Boarding Axe|2|95|MB+8|Size (Large), Brutal 1, Rend 1, Exhaust 1
Chop|Pole-Cleaver|3|320|MB+7|Size (Large), Reach 1, Bleed 1, Inaccurate 1
Chop|Claymore|3|360|MB+9|Size (Large), Brutal 2
Chop|Halberd|3|330|MB+7|Size (Large), Reach 1, Rend 1, Inaccurate 1
Bash|Unarmed|0|0|MB+3|Size (one smaller than creature), Superficial
Bash|Improvised Weapon|1|0|MB+4|Size (varies), Superficial
Bash|Club|1|4|MB+4|Stun 1
Bash|Spiked War-Club|2|28|MB+5|Stun 1, Bleed 1
Bash|Iron-Head Mace|2|32|MB+4|Stun 1, Defend 1
Bash|War-Flail|3|375|MB+9|Size (Large), Brutal 2, Stun 1, Hazardous
Bash|Buckler|1|30|MB+3|Size (Small), Shield 1, Defend 1
Bash|Militia Shield|2|80|MB+4|Shield 2, Defend 1, Inaccurate 1
Bash|Pavise Board|3|115|MB+4|Shield 3, Defend 1, Inaccurate 2, Superficial`;

const rangedRows = `
Draw|Sling|0|5|QB+4|short|Bullet|Size (Small), Stun 1, Brutal 1
Draw|Sling Staff|2|80|QB+5|medium|Bullet|Size (Large), Versatile, Reload 1
Draw|Shortbow|2|15|MB+7|medium|Arrow|Size (Large), Accurate 1, Fragile
Draw|Longbow|2|80|MB+8|long|Arrow|Size (Large), Accurate 1, Brutal 1, Fragile
Draw|Warbow|2|145|QB+7|long|Arrow|Size (Large), Accurate 2, Fragile
Draw|Crossbow|2|45|QB+7|long|Bolt|Size (Large), Reload 1
Draw|Crossbow-Pistol|1|30|QB+5|short|Bolt|Size (Small), Pistol, Reload 1, Brutal 2
Draw|Volley Crossbow|3|170|QB+7|medium|Bolt|Size (Large), Multi-Barrel 3, Reload 1
Shot|Flintlock Pistol|1|75|QB+6|short|Shot|Size (Small), Gunpowder, Pistol, Reload 1
Shot|Musket|2|140|QB+10|long|Shot|Size (Large), Gunpowder, Accurate 1, Reload 3, Rend 1
Shot|Blunderbuss|2|105|QB+10|short|Shot|Size (Large), Gunpowder, Area 1, Reload 1
Shot|Duck-Foot Pistol|1|150|QB+6|short|Shot|Size (Small), Gunpowder, Multi-Barrel 2, Reload 2, Pistol, Inaccurate 1
Shot|Long Rifle|2|400|QB+10|extreme|Shot|Size (Large), Gunpowder, Accurate 3, Reload 4
Throw|Throwing Knife (6)|1|30|MB+3|short||Size (Small), Versatile
Throw|Harpoon|1|25|MB+4|short||Versatile
Throw|Bomb|1|250|QB+9|short||Gunpowder, Area 2, Brutal 2, Single Use
Throw|Fire Flask|1|200|QB+3|short||Size (Small), Area 1, Aflame 3, Single Use`;

const ammoRows = `
Arrows (20)|1|12|arrow
Bolts (20)|1|12|bolt
Shot & Powder (20)|1|25|shot
Sling Bullets (20)|1|0|bullet`;

const armorRows = `
Skins|Linen Cap|0|12|Head|1|Under-Layer, Weak-Spot 1|
Skins|Hide Jerkin|1|30|Torso|1|Under-Layer, Weak-Spot 1|
Skins|Sail-cloth Wraps|1|20|Arms|1|Under-Layer, Weak-Spot 1|
Skins|Leather Boots|1|20|Legs|1|Under-Layer, Weak-Spot 1|
Militia|Militia Cap|1|60|Head|2|Under-Layer|
Militia|Buff Jacket|2|115|Arms, Torso|2|Under-Layer, Bulk 1|
Militia|Militia Leggings|1|80|Legs|2|Under-Layer|
Field|Field Sallet|1|140|Head|3|Bulk 1, Weak-Spot 1|
Field|Field Cuirass|3|260|Torso|3|Bulk 1, Weak-Spot 1|
Field|Field Vambraces|2|180|Arms|3|Bulk 1, Weak-Spot 1|
Field|Field Tassets|2|180|Legs|3|Bulk 1, Weak-Spot 1|
Siege|Siege Harness|5|600|Head, Torso|5|Stiff, Bulk 2, Noisy, Scaled 2, Fluted 1|
Siege|Siege Gauntlets|3|300|Arms|5|Stiff, Bulk 2, Noisy, Scaled 2, Fluted 1|
Siege|Siege Greaves|3|300|Legs|5|Stiff, Bulk 2, Noisy, Scaled 2, Fluted 1|
Regalia|Sash & Gorget|1|60|Torso|1|Under-Layer, Noisy|Crown
Regalia|Liberty Tabard|1|90|Torso|2|Under-Layer, Bulk 1, Fluted 1|Marchers
Regalia|Laminar Sleeves|3|140|Arms|3|Bulk 2, Built-In (Buckler)|Company
Regalia|Bear Cloak|2|70|Head, Torso|1|Beastskin|Pact
Regalia|Mirror-Silks|1|140|Head, Torso|1|Under-Layer, Scaled 1|Échelon
Regalia|Board-Plated Coat|4|325|Arms, Torso|4|Stiff, Scaled 2|Reavers`;

const concoctionRows = `
Feral Fury|1|100|2|Hands become beast-like claws dealing 2d6 Damage for d6 × 10 minutes.
Wyrm Tongue|1|150|3|Communicate with reptiles for d6 hours.
Nerve Toxin|1|100|2|Applied to a weapon; target suffers Poison 2.
Rat’s Reprieve|1|50|1|Undetectable to rodents for d6 minutes.
Gale Sprint|1|150|3|Double Speed for d6 × 10 minutes.
Stonehide Salve|1|100|2|Gain +d6 Soak for 1 hour.
Rat Killer|1|50|1|Consumer suffers Poison 1.
Iron Gut|1|100|2|Immune to ingested poisons for d6 hours.
Scar Serum|1|50|1|Remove d6 Bleed when applied to wounds.
Venom’s Bane|1|100|2|Remove d6 Poison when consumed.
Serpent’s Kiss|1|150|3|Tongue becomes a venomous snake weapon dealing Poison 2 for 1 hour.
Lantern’s Glow|1|50|1|Body illuminates a 30-foot radius for d6 hours.
Nightseer Brew|1|150|3|See at night as clearly as day for d6 hours.
Gorgon’s Glare|1|150|3|Gaze petrifies creatures no larger than a dog for d6 minutes.
Liquid Courage|1|100|2|Immune to fear for d6 hours.`;

const commonRows = `
Animal Trap, Small|2|10|Set with Survival or Trade. Triggering creature Quarrels vs 2 Hits or suffers Entangle 2.
Animal Trap, Large|5|50|Set with Survival or Trade. Triggering creature Quarrels vs 4 Hits or suffers Entangle 4 and Prone.
Armor Kit|2|25|Repair 1 AV per hour with Trade. Spend to repair 1 AV in 1 minute.
Bandages|0|5|Action: reduce Bleed by 2 without a Check, or by 1 Rating per Hit with Heal.
Bedroll|1|2|Allows proper rest outdoors and supports recovery in rough camps.
Bottle or Flask|0|3|Holds liquid, poison, samples, oil, medicine, or evidence. Break for +1 Hit to splash.
Caltrops, Bag|1|5|Scatter across 5 ft. Moving through Quarrels vs 2 Hits or suffers Pain 1 and Prone.
Camp Kit|2|20|Allows Survival to camp, cook, dry gear, and shelter from ordinary exposure.
Chain, 10 ft|2|30|Bind, drag, secure, lock, or anchor. Escape Quarrels vs 4 Hits.
Chalk & Marks|0|2|Allows Navigation, Skulk, or Research to mark trails, doors, maps, or warnings.
Climbing Gear|2|25|Rope, hook, spikes, and crampons. Allows Athletics or Survival to climb or cross.
Clothing, Rich|1|120|Allows Carouse, Leadership, or Coerce in courts, churches, and polite company.
Clothing, Winter|2|10|Allows Survival or Hardship against ordinary cold, snow, wind, or winter travel.
Compass|0|160|Allows reliable direction finding and overland Navigation.
Fire Kit|0|5|Allows fire-making. Spend tinder for +1 Hit to Survival.
Hand Tools|2|20|Allows Trade to repair, sabotage, force, or build common mechanisms.
Lantern & Oil|1|15|Bright light out to 60 ft for 1 hour. May be shuttered or set down.
Leech Jar|1|10|Action: reduce Poison by 2 without a Check, or by 1 Rating per Hit with Heal.
Lock & Key|1|40|Secures a chest, gate, cart, or manacles. Picking or breaking Quarrels vs 4 Hits.
Lockpicks|0|25|Allows Cunning to pick locks and shackles. Break for +1 Hit on that attempt.
Manacles|1|15|Bind a helpless or subdued creature. Escape Quarrels vs 4 Hits.
Map|1|15|Local 15s, Regional 80s. Allows Navigation or Research for roads and landmarks.
Mirror|1|30|Signal, inspect angles, check breath, aid disguise, or expose hidden sightlines.
Net|2|10|Set with Survival. Target Quarrels vs 2 Hits or suffers Entangle 2.
Pole, 10 ft|2|5|Probe floors, push objects, vault gaps, test water, or keep distance.
Rations, Two Day|1|10|Feeds one Medium creature for two days. Prevents Hunger and supports travel.
Rope, 50 ft|2|3|Climb, lower, bind, drag, lash, measure, or secure people and gear.
Rum, Bottle|1|5|Action: reduce Pain by 2 without a Check, or by 1 Rating per Hit with Imbibe.
Saddle & Bridle|3|360|Gain +1 Hit to Ride; can be broken to Reverse one Ride Check.
Smelling Salts|0|10|Action: reduce Stun by 2 without a Check, or by 1 Rating per Hit with Heal.
Soap, Brick|1|3|Allows Heal for washing, aftercare, infection prevention, and filthy wounds.
Switchel|1|3|Sour field drink. Once per day, remove 1 Fatigue.
Tent, Two-Person|2|60|Allows Survival to shelter two people from ordinary weather and proper rest.
Torch (60 ft)|1|1|Bright light and open flame. Useful for smoke, signaling, fire, beasts, and webs.
Waterskin|1|1|Carries enough water for one day. Empty to reduce Aflame by 2.
Whetstone|1|1|Repair 1 Weapon Damage per hour. Spend to repair 1 Weapon Damage in 1 minute.`;

const specialistRows = `
Astrolabe|1|600|Gain +1 Hit to Navigation. Allows Navigation by stars and sea routes.
Banner or Colors|1|30|Allows Leadership to rally, mark authority, identify a side, or hold formation.
Blackpowder, Charge|1|50|Properly placed and fired: 2d6 Damage in 5 ft radius. Destruction: loose items and tools.
Blackpowder, Keg|3|150|Placed and fired: 4d6 Damage in 10 ft radius. Destruction: doors, Cover, and carts.
Blackpowder, Barrel|10|500|Placed and fired: 5d6 Damage in 20 ft radius. Destruction: rooms, boats, and bridges.
Block & Tackle|1|30|Allows Labor to lift, drag, hoist, brace, or lower heavy objects.
Book|1|10|Blank 10s, Reading 20s. Allows notes, records, Research, or formula work.
Candles, Bundle|0|5|Dim light, timing, prayer, sealing, and quiet work.
Clean Bedding|2|10|Allows proper rest, aftercare, and recovery for sick or wounded patients.
Disguise Kit|1|30|Allows Art or Cunning to pass as another station, trade, faction, or identity.
False Pieces|0|5|Wooden teeth, gilded nose, wig, patch, or false marks. Hides disgrace.
Forgery Kit|1|50|Allows Cunning or Trade to forge papers, seals, signatures, or cargo records.
Holy Symbol|1|50|Needed where true worship, rites, exorcism, or sacred authority matter.
Holy Scripture|1|200|Gain +1 Hit to Leadership. Allows Leadership for doctrine, rites, and vows.
Hourglass|1|100|Gain +1 Hit to Trade. Allows precise timing during brewing or experiments.
Instrument|1|20|Allows Art to perform, rally, distract, soothe, mourn, or signal.
Lantern Mirror|1|40|Reflect light, signal at range, inspect corners, or aid surgery.
Lodestone, Splinter|0|100|Black Market: pass Cunning Quarrel vs 4 Hits to purchase. Snuff or ingest before a Casting Check, roll +1d10E, then suffer 1 Corruption.
Lodestone, Chunk|1|500|Black Market: pass Cunning Quarrel vs 4 Hits to purchase. Snuff or ingest before a Casting Check, double Magick/Faith, then suffer d6 Corruption.
Lodestone, Powder|1|300|Black Market: pass Cunning Quarrel vs 4 Hits to purchase. Mix into Blackpowder: +1d6 Damage, makes the attack Magick, handlers suffer 1 Corruption.
Merchant’s Scale|1|10|Allows Trade to weigh silver, ingredients, powder, medicine, and goods.
Official Papers|0|25|Warrants, passes, licenses, contracts, and letters. Allows claims of authority.
Plague Mask|1|25|Allows Heal, Imbibe, or Hardship against miasma, corpse-fumes, and rot.
Road Kit|2|20|Axe, wedges, nails, and cord. Allows Labor or Survival to clear or mark routes.
Sailor’s Kit|2|25|Tar, line, sailcloth, and hooks. Allows Operate or Trade to repair boats.
Seal & Wax Kit|0|15|Allows sealing, certifying, or tampering with documents or evidence.
Shovel|2|5|Allows Labor or Survival to dig, bury, trench, drain, clear, or uncover.
Signal Horn|1|10|Allows Leadership, Survival, or Operate to carry orders, alarms, or musters.
Silver Dust|0|25|Coat a weapon or throw as powder. Exposes creatures harmed by Silver.
Silver Manacles|1|120|Bind a prisoner or creature weak to Silver.
Spectacles|0|1000|Gain +1 Hit to Heal, Trade, and Perception; break to Reverse one Heal, Trade, or Perception Check.
Spyglass|1|480|Gain +1 Hit to Perception or Navigation over long distance or at sea.
Surgery Tools|2|100|Allows Advanced Surgery. Break tools for +1 Hit on one Surgery Check.
Survey Kit|1|80|Compass, chalk, stakes, and notes. Allows Navigation or Research survey.
Tarp|2|5|Cover cargo, hide supplies, catch rain, improvise shelter, or conceal a body.
Writing & Seal Kit|1|20|Paper, quill, ink, wax, and seals. Allows writing, proof, contracts, and records.`;

const serviceRows = `
Porter|50|20|1|30|1|Carries 10 Enc|Will not risk life or provide light
Torchbearer|50|20|1|30|1|Provides light; carries up to 10 Torches|Will not risk life
Laborer|100|50|1|30|1|Excavation and construction|Will not risk life
Crew|100|50|1|30|1|Crews vessels|Will not risk life
Indentured|250||1|30|1|Bonded service|Will try to run away
Barber-Surgeon|200|100|5|50|2|Medical care|Will not risk life
Mercenary|250|150|5|50|2|Combat; owns Side-Sword and Gambeson|Will not enter Dungeons
Delver|250|1 Share|5|50|2|Anything; needs Trappings|Equal share of all treasure
Coachman|250|150|5|50|2|Travel; carries 50 Enc|Will not risk life
Captain|1000|1000|5|50|2|Travel; carries 200 Enc|Will not risk life
Light Horse|250|100|1|30|1|Travel; carries 20 Enc|Will not risk life
War Horse|500|200|5|50|2|Travel, combat; carries 20 Enc|None
Small & Vicious Dog|20||1|30|1|Fighting rats, barking|None
War Dog|200|20|5|50|2|Watch dog, combat|None`;

const QUALITY_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  "blade-trap": "blade-trap", "single-use": "single-use", "under-layer": "under-layer",
  "weak-spot": "weak-spot", "built-in": "built-in",
});

function id(value: string): string {
  return value.normalize("NFKD").replace(/[^\p{Letter}\p{Number}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase();
}

function lines(value: string): string[] {
  return value.trim().split("\n").map((row) => row.trim()).filter(Boolean);
}

export function parseQualities(value: string): CatalogQualityRef[] {
  if (!value || value === "—") return [];
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) { parts.push(current.trim()); current = ""; }
    else current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts.map((part) => {
    const nestedMatch = /^Cavalry \((.*)\)$/i.exec(part);
    if (nestedMatch) return { id: "cavalry", nested: parseQualities(nestedMatch[1]!) };
    const valueMatch = /^(.+?) \((.+)\)$/.exec(part);
    if (valueMatch) return { id: QUALITY_ALIASES[id(valueMatch[1]!)] ?? id(valueMatch[1]!), value: valueMatch[2]! };
    const ratingMatch = /^(.+?) (\d+)$/.exec(part);
    if (ratingMatch) return { id: QUALITY_ALIASES[id(ratingMatch[1]!)] ?? id(ratingMatch[1]!), rating: Number(ratingMatch[2]) };
    return { id: QUALITY_ALIASES[id(part)] ?? id(part) };
  });
}

function base(type: CatalogEntryV1["type"], subgroup: string, name: string, encumbrance: number, priceSilver: number, description = ""): CatalogEntryV1 {
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION, catalogVersion: CATALOG_CONTENT_VERSION,
    id: `${type}.${id(name)}`, type, subgroup, name, encumbrance, priceSilver,
    purchaseUnit: type === "concoction" ? "dose" : type === "service" ? "service" : "item",
    purchaseQuantity: 1, availability: type === "service" ? "notPurchasable" : "ordinary",
    description, qualities: [],
  };
}

const melee = lines(meleeRows).map((row) => {
  const [subgroup, name, enc, price, damage, qualities] = row.split("|");
  return { ...base("weapon", subgroup!, name!, Number(enc), Number(price)), listedDamage: damage, range: "none" as RangeBand, qualities: parseQualities(qualities!) };
});
const ranged = lines(rangedRows).map((row) => {
  const [subgroup, name, enc, price, damage, range, ammo, qualities] = row.split("|");
  return { ...base("weapon", subgroup!, name!, Number(enc), Number(price)), listedDamage: damage, range: range as RangeBand, ammunitionType: ammo || undefined, qualities: parseQualities(qualities!) };
});
const ammunition = lines(ammoRows).map((row) => {
  const [name, enc, price, ammoType] = row.split("|");
  return { ...base("ammunition", "Ammo", name!, Number(enc), Number(price)), purchaseUnit: "bundle" as const, purchaseQuantity: 20, ammunitionType: ammoType, qualities: [] };
});
const armor = lines(armorRows).map((row) => {
  const [subgroup, name, enc, price, locations, av, qualities, faction] = row.split("|");
  return { ...base("armor", subgroup!, name!, Number(enc), Number(price)), listedArmorValue: Number(av), coveredLocations: locations!.split(", "), qualities: parseQualities(qualities!), ...(faction ? { faction } : {}) };
});
const concoctions = lines(concoctionRows).map((row) => {
  const [name, enc, price, toxicity, description] = row.split("|");
  return { ...base("concoction", "Common Concoctions", name!, Number(enc), Number(price), description), purchaseUnit: "dose" as const, toxicity: Number(toxicity) };
});
function availability(name: string, description: string): { availability: PurchaseAvailability; availabilityText?: string } {
  if (name === "Lodestone, Splinter" || name === "Lodestone, Chunk" || name === "Lodestone, Powder") return { availability: "blackMarket", availabilityText: "Cunning Quarrel vs 4 Hits" };
  if (/Official|Holy|Blackpowder|Silver|Surgery/i.test(name)) return { availability: "restricted", availabilityText: "GM-authorized access" };
  return { availability: "ordinary" };
}
const common = lines(commonRows).map((row) => {
  const [name, enc, price, description] = row.split("|");
  return { ...base("trapping", "Miscellaneous", name!, Number(enc), Number(price), description), ...availability(name!, description!) };
});
const specialist = lines(specialistRows).map((row) => {
  const [name, enc, price, description] = row.split("|");
  return { ...base("trapping", "Specialist & Restricted", name!, Number(enc), Number(price), description), ...availability(name!, description!) };
});
const services = lines(serviceRows).map((row) => {
  const [name, hire, upkeep, hd, ability, hits, assists, terms] = row.split("|");
  const numericUpkeep = /^\d+$/.test(upkeep!) ? Number(upkeep) : undefined;
  return {
    ...base("service", "Followers", name!, 0, Number(hire), `${assists}. ${terms}.`),
    availability: "notPurchasable" as const,
    service: {
      hiringCostSilver: Number(hire), ...(numericUpkeep === undefined ? {} : { weeklyUpkeepSilver: numericUpkeep }),
      ...(!upkeep ? {} : { weeklyUpkeepText: /^\d+$/.test(upkeep) ? `${upkeep}s` : upkeep }),
      hd: Number(hd), ability: Number(ability), hits: Number(hits), assists: assists!, terms: terms!,
    },
  };
});

export const CANONICAL_TRAPPINGS_CATALOG: readonly CatalogEntryV1[] = Object.freeze(
  [...melee, ...ranged, ...ammunition, ...armor, ...concoctions, ...common, ...specialist, ...services]
    .map((entry) => Object.freeze(entry as CatalogEntryV1)),
);

const byId = new Map(CANONICAL_TRAPPINGS_CATALOG.map((entry) => [entry.id, entry]));
export function catalogEntry(catalogId: string): CatalogEntryV1 | undefined { return byId.get(catalogId); }
export function catalogEntriesByType(type: CatalogEntryV1["type"]): readonly CatalogEntryV1[] { return CANONICAL_TRAPPINGS_CATALOG.filter((entry) => entry.type === type); }

export const WEAPON_QUALITY_DEFINITIONS = Object.freeze({
  accurate: "Add Rating Hits when attacking.", aflame: "Inflict Rating Aflame when attacking.", ammo: "Requires the named ammunition type.",
  area: "Attack everyone within Rating × 5 feet.", bleed: "Inflict Rating Bleed when an Injury is inflicted.",
  brutal: "Construction Damage already included in canonical listed Damage.", "blade-trap": "May disarm after a successful defense.",
  cavalry: "Nested qualities operate only during a Mounted Charge.", defend: "Add Rating Hits when defending.",
  disrupt: "May force the opponent back Rating × 5 feet.", entangle: "Inflict Rating Entangle when attacking.",
  exhaust: "Suffer Rating Fatigue unless Charging.", fragile: "Breaks if struck or forcefully dropped.", gunpowder: "Requires Reload and Shot & Powder or Single Use.",
  hazardous: "On a Fumble, strike the wielder's wielding limb.", inaccurate: "Subtract Rating Hits when attacking.",
  "multi-barrel": "Capacity is Rating + 1.", pistol: "May attack while Engaged.", reach: "Engage at Rating × 5 feet + 5 feet.",
  range: "Range band.", rend: "Damage Rating AV.", reload: "Requires Rating Attacks to reload.", siege: "Ready according to Scale.",
  "single-use": "Destroyed after authoritative attack commit.", size: "Construction Damage and wielding scale.",
  shield: "Add Rating AV when defending.", stun: "Inflict Rating Stun on a successful Head hit.",
  superficial: "Double effective AV at the struck location.", versatile: "Melee or Short Range using the appropriate Check.",
} as const);

export const ARMOR_QUALITY_DEFINITIONS = Object.freeze({
  "armor-value": "Final AV used for Soak.", beastskin: "Half source creature AV and one passive Monster Quality.",
  "built-in": "Embeds the named weapon or tool.", bulk: "Swimming or Climbing Quarrel against highest Rating.",
  fluted: "Reduce incoming Rend by Rating.", "hit-location": "Protects one location per instance.", noisy: "Failed Stealth becomes a Critical Failure.",
  scaled: "Add Rating Soak against Ranged attacks; cannot Battle Wear.", size: "Wearer must match Armor Size.",
  stiff: "Cannot combine with Under-Layer; listed AV includes construction bonus.", unbalanced: "Cannot fire Pistols or dual wield.",
  "under-layer": "May be worn beneath one outer layer.", "weak-spot": "Critical Hits ignore Rating AV.",
} as const);
