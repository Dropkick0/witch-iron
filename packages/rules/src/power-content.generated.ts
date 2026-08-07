/* Generated source registry from the independently supplied 1.9.0 living-document brief.
 * Runtime never parses effect prose. Regenerate only through scripts/build-magick-faith-registry.mjs. */
import type { PowerItemDataV1 } from "@witch-iron/contracts";

export const POWER_CONTENT_REGISTRY: readonly PowerItemDataV1[] = deepFreeze([
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "blue.crosswind.dramatic.intervention",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Dramatic Intervention",
    "castingHits": 40,
    "windId": "blue.crosswind",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 10,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "blue.crosswind.dramatic.intervention.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "blue.crosswind.dramatic.intervention",
        "kind": "unsupported",
        "reasonCode": "advanced-state-authority-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "You unleash the Blue Wind's power to intervene on your behalf. If you die within d6 x 10 min, make a +20% Luck Check and you succeed, death becomes merely a temporary setback as you miraculously survive and reset your Luck to zero.",
    "sourceCitation": "## Appendix A / Crosswind, Blue Wind",
    "sourceHash": "7CAA328A4009FE6903A731E81096F24C128960C9BF43B214971AF05DB99A41F0"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "blue.crosswind.loathsome.squall",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Loathsome Squall",
    "castingHits": 30,
    "windId": "blue.crosswind",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "blue.crosswind.loathsome.squall.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "blue.crosswind.loathsome.squall",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "You unleash the Blue Wind's fury, summoning a storm that wreaks havoc in a 10 ft area(r) within short range (30ft). Quarrel using 6 Hits to send objects flying and launch people violently (QB x 5) ft away.",
    "sourceCitation": "## Appendix A / Crosswind, Blue Wind",
    "sourceHash": "879E206A8C9E1547470C26A1EF55CE64DF33F32AFC0BF1595FBBD0DF0DC16988"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "blue.crosswind.the.doom.curse",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Doom Curse",
    "castingHits": 30,
    "windId": "blue.crosswind",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "blue.crosswind.the.doom.curse.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "blue.crosswind.the.doom.curse",
        "kind": "gmChoice",
        "choiceId": "blue.crosswind.the.doom.curse.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "You curse your target's fate with the Blue Wind's power, a target within short range (30ft) automatically fails a Check of your choice with -2 Hits within d6 min.",
    "sourceCitation": "## Appendix A / Crosswind, Blue Wind",
    "sourceHash": "0D4AE40CCE41A47E0D3A44EAF70E78A1008381AB8BF9D067AF4D9822C7E0A12A"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "blue.crosswind.thunderstrike",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Thunderstrike",
    "castingHits": 30,
    "windId": "blue.crosswind",
    "target": {
      "kind": "multipleTokens",
      "maximum": 2
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "blue.crosswind.thunderstrike.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "blue.crosswind.thunderstrike",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 4,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "You unleash the Blue Wind's wrath, calling forth lightning to strike Two targets in medium range (60ft) with 4d6E dmg.",
    "sourceCitation": "## Appendix A / Crosswind, Blue Wind",
    "sourceHash": "67DA1574838148936195B0BA450FE607AA6CB64E0330875A0502B675DD72CDDD"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "blue.crosswind.tempests.touch",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Tempest's Touch",
    "castingHits": 30,
    "windId": "blue.crosswind",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "touch"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "blue.crosswind.tempests.touch.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "blue.crosswind.tempests.touch",
        "kind": "gmChoice",
        "choiceId": "blue.crosswind.tempests.touch.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "You imbue your weapon with the power of the Blue Wind, granting it the power to ignore AV for d6 min.",
    "sourceCitation": "## Appendix A / Crosswind, Blue Wind",
    "sourceHash": "B4D80FD7DFFD6D4383BB3B2BBC030802568BA719BFB0E854DADE4B59646E8F1F"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "blue.crosswind.sky.watcher",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Sky-Watcher",
    "castingHits": 20,
    "windId": "blue.crosswind",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "blue.crosswind.sky.watcher.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "blue.crosswind.sky.watcher",
        "kind": "gmChoice",
        "choiceId": "blue.crosswind.sky.watcher.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "You call upon the Blue Wind to guide a bird as your eyes in the sky. For d6 min, you can see through the bird's eyes, turning it sky blue.",
    "sourceCitation": "## Appendix A / Crosswind, Blue Wind",
    "sourceHash": "80A292D463DC1F5506A7203C6161054B713C7F6FE2E09397FFA4905A7E415165"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "brown.howler.feast.for.crows",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Feast for Crows",
    "castingHits": 30,
    "windId": "brown.howler",
    "target": {
      "kind": "mob"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "brown.howler.feast.for.crows.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "brown.howler.feast.for.crows",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Brown Wind calls a flock of crows. Command a Large Mob of (MB - 4) HD, Tiny Sized crows for d6 rounds.",
    "sourceCitation": "## Appendix A / Howler, Brown Wind",
    "sourceHash": "2A0F28D22B3AA743BE5FE3FCACFBE63069B06AECE40D013C8C26F7E9B089ACC0"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "brown.howler.howlers.maw",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Howler’s Maw",
    "castingHits": 15,
    "windId": "brown.howler",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "brown.howler.howlers.maw.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "brown.howler.howlers.maw",
        "kind": "ratedCondition",
        "conditionId": "pain",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Brown Wind shows its teeth. A target in short range grows a monstrous biting maw for d6 rounds. It uses Intimidate, deals MB+4 damage, and inflicts Pain 2 on Injury.",
    "sourceCitation": "## Appendix A / Howler, Brown Wind",
    "sourceHash": "A7B834523DB9B3DB9544FAFB81B597059C129DD3DAADC473EDBFC94CB0D765E7"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "brown.howler.king.of.savagery",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "King of Savagery",
    "castingHits": 10,
    "windId": "brown.howler",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "brown.howler.king.of.savagery.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "brown.howler.king.of.savagery",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 2
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Brown Wind controls the wild. Target a beast within short range (30ft) & Quarrel using 2 Hits to issue it a command that it will suicidally follow.",
    "sourceCitation": "## Appendix A / Howler, Brown Wind",
    "sourceHash": "3847AB2F36D1E92794061A65AA2050BED4228C4A5D3A6632FCB6B96C2B1D6113"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "brown.howler.shed.skin",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Shed Skin",
    "castingHits": 30,
    "windId": "brown.howler",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "brown.howler.shed.skin.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "brown.howler.shed.skin",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Brown Wind unleashes the inner beast. Shedding your flesh and bursting through your clothes, you become a (MB) HD, Large Sized beast for d6 min.",
    "sourceCitation": "## Appendix A / Howler, Brown Wind",
    "sourceHash": "EDFC0954C78E54B62FAD36E150968621675ED75093FBFFB6F805FA1270CA96DB"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "brown.howler.predators.roar",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Predator’s Roar",
    "castingHits": 15,
    "windId": "brown.howler",
    "target": {
      "kind": "area",
      "radiusFeet": 5,
      "includesCasterToken": false
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "brown.howler.predators.roar.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "brown.howler.predators.roar",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 2
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "With the Brown Wind, you unleash a roar that intimidates your enemies. All targets within a 5 ft area(r) must Quarrel against 2 Hits or become routed.",
    "sourceCitation": "## Appendix A / Howler, Brown Wind",
    "sourceHash": "E8CBC1A870AB25C471BEA834633827880D2968CC7DB8147D7138FEF0C2F6E3B8"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "brown.howler.beastial.hide",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Beastial Hide",
    "castingHits": 30,
    "windId": "brown.howler",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "brown.howler.beastial.hide.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "brown.howler.beastial.hide",
        "kind": "unsupported",
        "reasonCode": "inventory-policy-requires-configuration"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Brown Wind hardens your skin like a beast's hide bursting through your clothes. You gain +3 AV for d6 min, this destroys anything you're wearing and you cannot wear armor over this hide.",
    "sourceCitation": "## Appendix A / Howler, Brown Wind",
    "sourceHash": "3CFB5797E99DB36C8C7E198C463A9D133D03E4F2DEFCD1A30B56646A53FE20F3"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "yellow.cairn.buried.will",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Buried Will",
    "castingHits": 20,
    "windId": "yellow.cairn",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "yellow.cairn.buried.will.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "yellow.cairn.buried.will",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Yellow Wind fights the old fight. Target one Rune within short range (30ft). For d6 rounds, its Will is 0.",
    "sourceCitation": "## Appendix A / Cairn, Yellow Wind",
    "sourceHash": "6B60504D80ED2161EED6AC063259E29925DA97FAE8E64405429745D87EEDECF4"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "yellow.cairn.cairn.hammer",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Cairn Hammer",
    "castingHits": 25,
    "windId": "yellow.cairn",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "yellow.cairn.cairn.hammer.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "yellow.cairn.cairn.hammer",
        "kind": "ratedCondition",
        "conditionId": "trauma",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Yellow Wind says stone came first. A target in short range gains a stone-headed hammer for d6 rounds. It uses Trade, deals FB+6 damage, and inflicts Trauma 3 on Injury.",
    "sourceCitation": "## Appendix A / Cairn, Yellow Wind",
    "sourceHash": "74146DEA49AF42DA6186C90B4C123E319CFC125EF72A0457052A01798F6C94B8"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "yellow.cairn.carved.memory",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Carved Memory",
    "castingHits": 10,
    "windId": "yellow.cairn",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "touch"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "yellow.cairn.carved.memory.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "yellow.cairn.carved.memory",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Yellow Wind wakes what old matter remembers. Ask one question of stonework, worked earth, or buried remains you touch: What do you hold? Protected, sacred, or impossible truths require the caster to win an Art Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix A / Cairn, Yellow Wind",
    "sourceHash": "89318F684071A2B79415420DF85A39DF0FF0BC49F212EE57E3A62C10F6CF141D"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "yellow.cairn.clay.shape",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Clay Shape",
    "castingHits": 30,
    "windId": "yellow.cairn",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 10,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "yellow.cairn.clay.shape.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "yellow.cairn.clay.shape",
        "kind": "gmChoice",
        "choiceId": "yellow.cairn.clay.shape.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Yellow Wind softens old earth beneath your hands. You may mold a FB ft cube of earth or stone like wet clay for d6 x 10 minutes into any shape you wish.",
    "sourceCitation": "## Appendix A / Cairn, Yellow Wind",
    "sourceHash": "AE8FD8A8F7F291C9BF397A487FCF9C8AC1FF10B9E7A478E6DBF1711C93A44CD5"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "yellow.cairn.sinkhole",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Sinkhole",
    "castingHits": 20,
    "windId": "yellow.cairn",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "yellow.cairn.sinkhole.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "yellow.cairn.sinkhole",
        "kind": "forcedOutcome",
        "outcome": "fallProne"
      },
      {
        "nodeId": "yellow.cairn.sinkhole.effect.2",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "yellow.cairn.sinkhole",
        "kind": "ratedCondition",
        "conditionId": "entangle",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Yellow Wind opens the ground like a hungry grave. Target a 10 ft area(r) within short range (30ft). All standing creatures in the area fall Prone and suffer 2 Entangle as earth, clay, and broken stone drag them down.",
    "sourceCitation": "## Appendix A / Cairn, Yellow Wind",
    "sourceHash": "A0E596A3E1B0537233131ABD601C0516108FF59A9957E3B767CC9F6E3CAC5206"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "yellow.cairn.stonefall",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Stonefall",
    "castingHits": 30,
    "windId": "yellow.cairn",
    "target": {
      "kind": "area",
      "radiusFeet": 5,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "yellow.cairn.stonefall.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "yellow.cairn.stonefall",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 4,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      },
      {
        "nodeId": "yellow.cairn.stonefall.effect.2",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "yellow.cairn.stonefall",
        "kind": "forcedOutcome",
        "outcome": "fallProne"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Yellow Wind calls down the anger of cliffs, caves, and foundations. Target a 5 ft area(r) within medium range (60ft). Jagged stone, or falling rubble inflicts 4d6E dmg and knocks all standing targets Prone.",
    "sourceCitation": "## Appendix A / Cairn, Yellow Wind",
    "sourceHash": "2A125B68C9D5BF11D53C12EFD17284324399D30D050996CD784910715B6A75D7"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "green.briar.bramble.whip",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Bramble Whip",
    "castingHits": 15,
    "windId": "green.briar",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "green.briar.bramble.whip.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "green.briar.bramble.whip",
        "kind": "ratedCondition",
        "conditionId": "entangle",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Green Wind lashes out. A target in short (30ft) range gains a living thorn-whip for d6 rounds. It uses Labor, deals RB+4 damage, and inflicts Entangle 2 on Injury.",
    "sourceCitation": "## Appendix A / Briar, Green Wind",
    "sourceHash": "5CEDC63F9EC427FF852D59436B3B8546A28C7F1BCAAB64A0F207C0B75DCA89D4"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "green.briar.divert.river",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Divert River",
    "castingHits": 55,
    "windId": "green.briar",
    "target": {
      "kind": "area",
      "radiusFeet": 20,
      "includesCasterToken": false
    },
    "range": {
      "kind": "miles",
      "miles": 0.5
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "green.briar.divert.river.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "green.briar.divert.river",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      },
      {
        "nodeId": "green.briar.divert.river.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "green.briar.divert.river",
        "kind": "unsupported",
        "reasonCode": "inventory-policy-requires-configuration"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Green Wind briefly moves a river. If you are standing in a river, target a 20 ft area(r) within artillery range (1/2 mile). Ordinary roads, ships and buildings are destroyed. Anchored, fortified, or sacred structures require the caster to win a Labor Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix A / Briar, Green Wind",
    "sourceHash": "3AE6F99C79E38EC078B9D4665B4737A47009D9F805A1EE3C906D5C6F197ECA7F"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "green.briar.green.blood",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Green Blood",
    "castingHits": 25,
    "windId": "green.briar",
    "target": {
      "kind": "narrative"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "green.briar.green.blood.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "green.briar.green.blood",
        "kind": "gmChoice",
        "choiceId": "green.briar.green.blood.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Green Wind bubbles a life-giving pool from the earth. Create a pool within short range (30ft) for d6 rounds; anyone who drinks from the pool heals 4 in Bleed or Poison.",
    "sourceCitation": "## Appendix A / Briar, Green Wind",
    "sourceHash": "4F9CCA7F70A28F7E87AD8B16392FE5495862CA4A2B12B76091B60C4906370605"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "green.briar.natures.guardian",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Nature’s Guardian",
    "castingHits": 35,
    "windId": "green.briar",
    "target": {
      "kind": "narrative"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 10,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "green.briar.natures.guardian.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "green.briar.natures.guardian",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Green Wind concentrates local natural growth into a powerful construct. Summon a (RB) HD, Large Sized Treefolk for d6 x 10 min, with Plant: Cannot Bleed.",
    "sourceCitation": "## Appendix A / Briar, Green Wind",
    "sourceHash": "A32A68EE9A06C0669E7C7E80551C851B0EA9D55400DB8AC954D7A505502A67FB"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "green.briar.lifes.embrace",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Life's Embrace",
    "castingHits": 10,
    "windId": "green.briar",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "green.briar.lifes.embrace.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "green.briar.lifes.embrace",
        "kind": "gmChoice",
        "choiceId": "green.briar.lifes.embrace.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Green Wind soothes a target's wounds. Heal a creature within short range (30ft), removing 2 in Bleed, Poison, Pain and Trauma.",
    "sourceCitation": "## Appendix A / Briar, Green Wind",
    "sourceHash": "BDE06FC4C2751FA57D866881927A48A1AADC43F83680704F3841D55D5CE9AF6E"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "green.briar.verdant.burst",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Verdant Burst",
    "castingHits": 15,
    "windId": "green.briar",
    "target": {
      "kind": "area",
      "radiusFeet": 5,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "green.briar.verdant.burst.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "green.briar.verdant.burst",
        "kind": "ratedCondition",
        "conditionId": "entangle",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Green Wind causes rapid growth of plant life. You can cause plants to erupt from the ground in a 5 ft area(r) within short range (30ft) inflicting 2 Entangle.",
    "sourceCitation": "## Appendix A / Briar, Green Wind",
    "sourceHash": "0A706B7214B6F963FE73D15CF67EABC92C817AE26F3B5D09BC1338A4F8368201"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "gray.murk.the.mind.killer",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Mind Killer",
    "castingHits": 25,
    "windId": "gray.murk",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "gray.murk.the.mind.killer.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "gray.murk.the.mind.killer",
        "kind": "ratedCondition",
        "conditionId": "stress",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      },
      {
        "nodeId": "gray.murk.the.mind.killer.effect.2",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "gray.murk.the.mind.killer",
        "kind": "ratedCondition",
        "conditionId": "stress",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Gray Wind weaponizes the mind. A target in short range gains a shadowy blade for d6 rounds. It uses Light-Foot, deals AB+6 damage, and inflicts Stress 3 on Injury. If the target is already suffering Stress, they rout.",
    "sourceCitation": "## Appendix A / Murk, Gray Wind",
    "sourceHash": "5DE357F1227A76E62312DB39A0DC2A25C68C74EA4DC6D7A59094D8546BAE5A50"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "gray.murk.false.face",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "False Face",
    "castingHits": 35,
    "windId": "gray.murk",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "gray.murk.false.face.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "gray.murk.false.face",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Gray Wind transforms your appearance. You are identical to someone else for d6 hours. Quarrel using 6 Hits against someone identifying you.",
    "sourceCitation": "## Appendix A / Murk, Gray Wind",
    "sourceHash": "D3DB81C64770BD966B5B80EB7B8B0F5ACB770ECCD3D1329B3BF0F9412E54F29E"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "gray.murk.shadow.puppet",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Shadow Puppet",
    "castingHits": 25,
    "windId": "gray.murk",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "gray.murk.shadow.puppet.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "gray.murk.shadow.puppet",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Gray Wind controls thought & action. Force a target within short range (30ft) to take an action of your choice for d6 rounds, and Quarrel using 6 Hits against them.",
    "sourceCitation": "## Appendix A / Murk, Gray Wind",
    "sourceHash": "CA56115E34EB3B54509B564FBB8D2A098E53CC3AEB664E85E02BDA661BAE2A60"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "gray.murk.the.gray.behemoth",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Gray Behemoth",
    "castingHits": 30,
    "windId": "gray.murk",
    "target": {
      "kind": "mob"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "gray.murk.the.gray.behemoth.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "gray.murk.the.gray.behemoth",
        "kind": "gmChoice",
        "choiceId": "gray.murk.the.gray.behemoth.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Gray Wind falsifies a huge illusion. Create a mobile house-sized illusion within short range (30 ft) for d6 min; it is utterly convincing but harmlessly passes through anything physical. Touch reveals the lie.",
    "sourceCitation": "## Appendix A / Murk, Gray Wind",
    "sourceHash": "DCEC0D934601A9EF5136C34AA32BFE306ED90CD800A1483AF9C3F5F2F48C179C"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "gray.murk.shade.stride",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Shade Stride",
    "castingHits": 30,
    "windId": "gray.murk",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "feet",
      "feet": 90
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "gray.murk.shade.stride.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "gray.murk.shade.stride",
        "kind": "gmChoice",
        "choiceId": "gray.murk.shade.stride.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Gray Wind merges you with shadows. You can teleport from one shadow to another within long range (90ft), for d6 rounds.",
    "sourceCitation": "## Appendix A / Murk, Gray Wind",
    "sourceHash": "9F2CC7459B842DEB8A7466E4AF9C2F68AE35982745569250CC99C405C25F8820"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "gray.murk.mental.mirage",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Mental Mirage",
    "castingHits": 30,
    "windId": "gray.murk",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "gray.murk.mental.mirage.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "gray.murk.mental.mirage",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 8
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Gray Wind projects an illusion into a target's mind. Quarrel using 8 Hits against a target within short range (30ft) or they perceive a false reality for d6 rounds.",
    "sourceCitation": "## Appendix A / Murk, Gray Wind",
    "sourceHash": "11430E21354197874355BE718BD786F3A50B5894DAC658C390BDD4601B02A201"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "purple.toll.dust.to.dust",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Dust to Dust",
    "castingHits": 20,
    "windId": "purple.toll",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "years"
    },
    "effects": [
      {
        "nodeId": "purple.toll.dust.to.dust.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "purple.toll.dust.to.dust",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      },
      {
        "nodeId": "purple.toll.dust.to.dust.effect.2",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "purple.toll.dust.to.dust",
        "kind": "ratedCondition",
        "conditionId": "helpless",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      },
      {
        "nodeId": "purple.toll.dust.to.dust.effect.3",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "purple.toll.dust.to.dust",
        "kind": "unsupported",
        "reasonCode": "advanced-state-authority-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Purple Wind moves the wheel of time. Quarrel using 6 Hits against a living or non-living target within short range (30ft), or it is aged by d6 years, healing all Conditions & suffers one Helpless.",
    "sourceCitation": "## Appendix A / Toll, Purple Wind",
    "sourceHash": "52E2A47BEA3848E1AAE611ECD6F3B250FDD1798A69C52271AA7B2EE206E8900B"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "purple.toll.grim.watcher",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Grim Watcher",
    "castingHits": 35,
    "windId": "purple.toll",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "touch"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "purple.toll.grim.watcher.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "purple.toll.grim.watcher",
        "kind": "ratedCondition",
        "conditionId": "stress",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      },
      {
        "nodeId": "purple.toll.grim.watcher.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "purple.toll.grim.watcher",
        "kind": "unsupported",
        "reasonCode": "inventory-policy-requires-configuration"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Purple Wind infuses a skull. Connect yourself to a skull you’re holding for d6 hours. You may see, speak and cast spells through the skull during this time, wherever it is. You suffer one Stress if it is destroyed during this time.",
    "sourceCitation": "## Appendix A / Toll, Purple Wind",
    "sourceHash": "64AC31B34F759EF7E9A3256CB5871B5DA20FD2936FD9232B44433C1E6A210B9D"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "purple.toll.purple.torrent",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Purple Torrent",
    "castingHits": 25,
    "windId": "purple.toll",
    "target": {
      "kind": "area",
      "radiusFeet": 5,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "purple.toll.purple.torrent.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "purple.toll.purple.torrent",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 3,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Purple Wind slices through the area. Target a 5 ft area(r) within short range (30ft); for d6 rounds, it inflicts 3d6E dmg to all within each round.",
    "sourceCitation": "## Appendix A / Toll, Purple Wind",
    "sourceHash": "B2A6DB9E50E87187684E0EAB3D6D0DF06F33935BA73DED757A74C15BD727B8A0"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "purple.toll.welcomed.with.open.arms",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Welcomed with Open Arms",
    "castingHits": 10,
    "windId": "purple.toll",
    "target": {
      "kind": "area",
      "radiusFeet": 5,
      "includesCasterToken": true
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "purple.toll.welcomed.with.open.arms.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "purple.toll.welcomed.with.open.arms",
        "kind": "ratedCondition",
        "conditionId": "poison",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      },
      {
        "nodeId": "purple.toll.welcomed.with.open.arms.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "purple.toll.welcomed.with.open.arms",
        "kind": "unsupported",
        "reasonCode": "advanced-state-authority-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Purple Wind opens death’s door. You & everyone in a 5 ft area(r) around you suffer Two Poison.",
    "sourceCitation": "## Appendix A / Toll, Purple Wind",
    "sourceHash": "1E2F300E941D78D2BFB52D2BFCAE7D2A93409A4D6D15BC385D2F98952A6C02BE"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "purple.toll.bones.of.time",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Bones of Time",
    "castingHits": 25,
    "windId": "purple.toll",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "purple.toll.bones.of.time.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "purple.toll.bones.of.time",
        "kind": "ratedCondition",
        "conditionId": "pain",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Purple Wind hardens and sharpens bones. Extract the bones of a deceased creature as a spiked bone whip for d6 rounds. It uses Steel, deals WB+6 damage, and inflicts Pain 3 on Injury. An injured living target also ages d6 years.",
    "sourceCitation": "## Appendix A / Toll, Purple Wind",
    "sourceHash": "B903109747095BE3EAC217AB686E5043142816BF3BC4D90AC230E99970EE597C"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "purple.toll.ghostly.whispers",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Ghostly Whispers",
    "castingHits": 15,
    "windId": "purple.toll",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "purple.toll.ghostly.whispers.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "purple.toll.ghostly.whispers",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Purple Wind converses with the departed. You can extract three facts it believed during life. Protected, oath-bound, or impossible truths require the caster to win a Steel Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix A / Toll, Purple Wind",
    "sourceHash": "5E6E65130F3991418B81CB74C70DEAEEA5C60A14FDBA04BCD6F42B8E3AC37B85"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "red.brand.burning.fury",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Burning Fury",
    "castingHits": 20,
    "windId": "red.brand",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "red.brand.burning.fury.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "red.brand.burning.fury",
        "kind": "gmChoice",
        "choiceId": "red.brand.burning.fury.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Red Wind instills a red rage. Target a 10 ft area(r) within short range (30ft). All targets Charge & fight any enemy they’re aware of; if there are none, they attack their allies. They gain +one Hit to all Checks related to hand-to-hand combat for d6 rounds.",
    "sourceCitation": "## Appendix A / Brand, Red Wind",
    "sourceHash": "F735A2E0F819E8F6A37CEE6C2E2E0D7E763A0078B6612354718C87076B020EE1"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "red.brand.hellfire",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Hellfire",
    "castingHits": 40,
    "windId": "red.brand",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "red.brand.hellfire.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "red.brand.hellfire",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 4,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Red Wind burns hot enough to melt bone. Target a 10 ft area(r) within medium range (60ft) and inflicting 4d6E Dmg & 4 Aflame.",
    "sourceCitation": "## Appendix A / Brand, Red Wind",
    "sourceHash": "0E3EBBE3C3C9513727AF60BAB4C31F9A977CAAC7A476E96576B85E9C2B15F671"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "red.brand.the.red.brand",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Red Brand",
    "castingHits": 15,
    "windId": "red.brand",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "red.brand.the.red.brand.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "red.brand.the.red.brand",
        "kind": "ratedCondition",
        "conditionId": "aflame",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Red Wind manifests as a fiery blade. A target in short range gains a fiery blade for d6 rounds. It uses Coerce, deals PB+4 damage, and inflicts Aflame 2 on Injury.",
    "sourceCitation": "## Appendix A / Brand, Red Wind",
    "sourceHash": "0765A825F133408C35C7D92047901A890FD90ED82CA652B3BD72726B61692E0E"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "red.brand.unburning",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Unburning",
    "castingHits": 35,
    "windId": "red.brand",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "red.brand.unburning.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "red.brand.unburning",
        "kind": "ratedCondition",
        "conditionId": "aflame",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Red Wind protects against flame. You and all allies within 5 ft cannot suffer Aflame Conditions for d6 min.",
    "sourceCitation": "## Appendix A / Brand, Red Wind",
    "sourceHash": "C07EA5C7D10A026849D166DE9148420AFB70D059C27634668172104BB5C483EA"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "red.brand.infernos.kiss",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Inferno's Kiss",
    "castingHits": 35,
    "windId": "red.brand",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "red.brand.infernos.kiss.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "red.brand.infernos.kiss",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 2
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Red Wind ignites a passionate flame. Target a 10 ft area(r) within medium range (60ft), for d6 min, Quarrel using 2 Hits vs all in the area or they are aflame with your choice passion and will act out without inhibition.",
    "sourceCitation": "## Appendix A / Brand, Red Wind",
    "sourceHash": "3CA1179D9FE8025891B78CD5E502E68157D1BDC3368384AA4B8C5419D2CB7D80"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "red.brand.phoenixs.birth",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Phoenix's Birth",
    "castingHits": 20,
    "windId": "red.brand",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "red.brand.phoenixs.birth.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "red.brand.phoenixs.birth",
        "kind": "unsupported",
        "reasonCode": "advanced-state-authority-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The Red Wind revives a dying flame. Target a burning creature or extinguishing fire within medium range (60ft); it will reignite with the heat of a bonfire or retain Aflame Conditions even if they would be put out for d6 rounds.",
    "sourceCitation": "## Appendix A / Brand, Red Wind",
    "sourceHash": "830D7DD26F59D8222B57BE4B7D5C95B73DE13DF198D9CA1DAC3C09BF97D587FE"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "white.lye.begone",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Begone!",
    "castingHits": 20,
    "windId": "white.lye",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "white.lye.begone.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "white.lye.begone",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      },
      {
        "nodeId": "white.lye.begone.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "white.lye.begone",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The White Wind turns back a demon or spirit. Target a demon or undead within short range (30ft) and Quarrel using 6 Hits against them or banish them.",
    "sourceCitation": "## Appendix A / Lye, White Wind",
    "sourceHash": "70EAF240BF96AF960A1F3F787BB4D112B00B321CD6C4026B37C6AA90F9F88A53"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "white.lye.cleanse.the.mind",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Cleanse the Mind",
    "castingHits": 35,
    "windId": "white.lye",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "white.lye.cleanse.the.mind.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "white.lye.cleanse.the.mind",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 4
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The White Wind rids impure thoughts. Target someone within short range (30ft) and Quarrel using 4 Hits against them to rid them of any mental state of your choice for d6 hours.",
    "sourceCitation": "## Appendix A / Lye, White Wind",
    "sourceHash": "4A9A3CB0667FE3A669B0EBF997F34A5600CCCAF88C3C40C03382CE4E32DA9AB0"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "white.lye.white.light",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "White Light",
    "castingHits": 25,
    "windId": "white.lye",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "white.lye.white.light.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "white.lye.white.light",
        "kind": "ratedCondition",
        "conditionId": "blind",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The White Wind creates light. A target within short range (30ft) and create a bonfire light for d6 hours, this can inflict 2 Blind when targeting eyes.",
    "sourceCitation": "## Appendix A / Lye, White Wind",
    "sourceHash": "75F2BB9017291DC1ED56E2E1F9DD15761511F061566269B99C1E3A62D408A327"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "white.lye.irradiant.column",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Irradiant Column",
    "castingHits": 35,
    "windId": "white.lye",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "white.lye.irradiant.column.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "white.lye.irradiant.column",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 3,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The White Wind casts a pillar of brutal light. Target a 10ft area(r) within medium range (60ft) outdoors and inflict 3d6E dmg & 4 Blind.",
    "sourceCitation": "## Appendix A / Lye, White Wind",
    "sourceHash": "89B043DBA45D1DC1AFA479C214518BCE5BBCA2CD025956924CD65342C74A3B46"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "white.lye.purification.wave",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Purification Wave",
    "castingHits": 30,
    "windId": "white.lye",
    "target": {
      "kind": "mob"
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "white.lye.purification.wave.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "white.lye.purification.wave",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      },
      {
        "nodeId": "white.lye.purification.wave.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "white.lye.purification.wave",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The White Wind washes over the tainted. Target a Mob of demons or undead creatures within medium range (60ft) and Quarrel using 6 Hits to banish them.",
    "sourceCitation": "## Appendix A / Lye, White Wind",
    "sourceHash": "CEA9C6FB33324720C18EA0A5896FC8A0CF427CBF3F94576A725CB2DF5B73B184"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "white.lye.luminous.aegis",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Luminous Aegis",
    "castingHits": 30,
    "windId": "white.lye",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "white.lye.luminous.aegis.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "white.lye.luminous.aegis",
        "kind": "gmChoice",
        "choiceId": "white.lye.luminous.aegis.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The White Wind clothes you in pure light. You, or an ally within short range (30ft), are protected by a shield of solid light, deflecting any attack with less than 6 Net Hits for d6 rounds.",
    "sourceCitation": "## Appendix A / Lye, White Wind",
    "sourceHash": "239FCBF267F23D91387EA506EE98D9FD90378371252600AC502B1982D6C9B1DA"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "foul.miasma.corrupt.strength",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Corrupt Strength",
    "castingHits": 20,
    "windId": "foul.miasma",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 10,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "foul.miasma.corrupt.strength.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "foul.miasma.corrupt.strength",
        "kind": "gmChoice",
        "choiceId": "foul.miasma.corrupt.strength.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [
      {
        "costId": "foul.miasma.corrupt.strength.foul-corruption",
        "timing": "onSuccess",
        "kind": "corruption",
        "amount": 1
      }
    ],
    "surgeOrTrialIds": [],
    "sourceText": "The Foul Winds strengthen you with a great command over the Wicked Winds. For the next d6 x 10 min, gain +2 Magick. The caster suffers 1 Corruption.",
    "sourceCitation": "## Appendix A / Miasma, Foul Winds",
    "sourceHash": "F471CAC98C91930F93FF882B8E480CAD8875776E433F221F5129447937B97FF2"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "foul.miasma.demonic.command",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Demonic Command",
    "castingHits": 15,
    "windId": "foul.miasma",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "foul.miasma.demonic.command.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "foul.miasma.demonic.command",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      },
      {
        "nodeId": "foul.miasma.demonic.command.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "foul.miasma.demonic.command",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [
      {
        "costId": "foul.miasma.demonic.command.foul-corruption",
        "timing": "onSuccess",
        "kind": "corruption",
        "amount": 1
      }
    ],
    "surgeOrTrialIds": [],
    "sourceText": "The Foul Winds rule over demons. Target a Demon within short range (30ft) and Quarrel using 6 Hits or will suicidally follow a command you issue until it is completed. The caster suffers 1 Corruption.",
    "sourceCitation": "## Appendix A / Miasma, Foul Winds",
    "sourceHash": "C6A4B071C4B40E5433BBB33D9AF68338C64E68E871442259221635F0B0633021"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "foul.miasma.the.dread.verse",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Dread Verse",
    "castingHits": 30,
    "windId": "foul.miasma",
    "target": {
      "kind": "area",
      "radiusFeet": 20,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "foul.miasma.the.dread.verse.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "foul.miasma.the.dread.verse",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 2,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      }
    ],
    "costs": [
      {
        "costId": "foul.miasma.the.dread.verse.foul-corruption",
        "timing": "onSuccess",
        "kind": "corruption",
        "amount": 1
      }
    ],
    "surgeOrTrialIds": [],
    "sourceText": "The Foul Winds resonate a foul note. All targets in a 20 ft(r) area within medium range (60ft) suffer 2d6E damage and 4 Pain. The caster suffers 1 Corruption.",
    "sourceCitation": "## Appendix A / Miasma, Foul Winds",
    "sourceHash": "E7F1E6C4BCA5A411945B7CA1F06C989A406C0F40E0CC0E7F227E57A713D02533"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "foul.miasma.curse.of.mutation",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Curse of Mutation",
    "castingHits": 20,
    "windId": "foul.miasma",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "foul.miasma.curse.of.mutation.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "foul.miasma.curse.of.mutation",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 8
      },
      {
        "nodeId": "foul.miasma.curse.of.mutation.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "foul.miasma.curse.of.mutation",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [
      {
        "costId": "foul.miasma.curse.of.mutation.foul-corruption",
        "timing": "onSuccess",
        "kind": "corruption",
        "amount": 1
      }
    ],
    "surgeOrTrialIds": [],
    "sourceText": "The Foul Winds twist flesh and bone. Target a living creature within short range (30ft) and Quarrel using 8 Hits, they become feral for d6 rounds and suffer a permanent Mutation. The caster suffers 1 Corruption.",
    "sourceCitation": "## Appendix A / Miasma, Foul Winds",
    "sourceHash": "77CAB256B811360C4FF7A7F35C10A6FF0CA2F9BA2C7ACD5A95367491F36CC4C1"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "foul.miasma.gate.of.the.void",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Gate of the Void",
    "castingHits": 20,
    "windId": "foul.miasma",
    "target": {
      "kind": "narrative"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "foul.miasma.gate.of.the.void.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "foul.miasma.gate.of.the.void",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [
      {
        "costId": "foul.miasma.gate.of.the.void.foul-corruption",
        "timing": "onSuccess",
        "kind": "corruption",
        "amount": 1
      }
    ],
    "surgeOrTrialIds": [],
    "sourceText": "The Foul Winds tear open reality. A gate to the Void is opened within short range (30ft) for d6 rounds, summoning a demon with (HB*) HD each round, they are not under your control. The caster suffers 1 Corruption.",
    "sourceCitation": "## Appendix A / Miasma, Foul Winds",
    "sourceHash": "A460FC3727704BE1B4127C67D22AC6EDFBB811CA305202E7A542F4578B331C37"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "first.aether.step.through.the.veil",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Step Through the Veil",
    "castingHits": 30,
    "windId": "first.aether",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "knownLocation"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "first.aether.step.through.the.veil.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "first.aether.step.through.the.veil",
        "kind": "gmChoice",
        "choiceId": "first.aether.step.through.the.veil.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The First Winds send you through the veil. You travel across the void to any location you’ve been to before. The journey takes d6 rounds, during which you must defend yourself against the horrors of the void.",
    "sourceCitation": "## Appendix A / Aether, First Winds",
    "sourceHash": "F1CB474D267FA4345BFD265CE06078AFFC97877A64BD5AF7DF2A9254A9EC1796"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "first.aether.sunder.magick",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Sunder Magick",
    "castingHits": 15,
    "windId": "first.aether",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "first.aether.sunder.magick.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "first.aether.sunder.magick",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The First Winds can shatter any Wicked Wind. Immediately end all spells affecting a target or destroy any handheld Magick item within short range (30ft) by using the galeforce of the First Winds. Witch-Iron requires the caster to win a Quarrel vs 6 Hits using any Skill.",
    "sourceCitation": "## Appendix A / Aether, First Winds",
    "sourceHash": "D4B5C1B1892C145B816D499E61D95911AE6E1E5CDA431A4700DFD88EE3720058"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "first.aether.theurgic.grounding",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Theurgic Grounding",
    "castingHits": 15,
    "windId": "first.aether",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "first.aether.theurgic.grounding.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "first.aether.theurgic.grounding",
        "kind": "gmChoice",
        "choiceId": "first.aether.theurgic.grounding.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The First Winds ground you from the harmful backlash of the Wicked Winds. For the next d6 min, prevent the next Miscast, regardless of its severity.",
    "sourceCitation": "## Appendix A / Aether, First Winds",
    "sourceHash": "4F62F6743F327A9B3EE576A10F9DAC974BAE1C2F7BB0365296636F25DF5DE02B"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "spell",
    "canonicalId": "first.aether.vortex.of.the.arcane",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Vortex of the Arcane",
    "castingHits": 45,
    "windId": "first.aether",
    "target": {
      "kind": "area",
      "radiusFeet": 20,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 90
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "first.aether.vortex.of.the.arcane.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "first.aether.vortex.of.the.arcane",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 4,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "The First Winds spiral into the gaping maw of magick. A powerful vortex is created within long range (90ft) covering a 20 ft area(r), for d6 rounds it draws in all and deals 4d6E dmg & inflicts a random 2 Conditions each round.",
    "sourceCitation": "## Appendix A / Aether, First Winds",
    "sourceHash": "FB3DEA138E6C480A7014BFE097E04B049ACD7FC69B3CBE4F40FE52FA7081A636"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "bygorr.bygorrs.armory",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Bygorr’s Armory",
    "castingHits": 15,
    "faceId": "bygorr",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "bygorr.bygorrs.armory.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "bygorr.bygorrs.armory",
        "kind": "ratedCondition",
        "conditionId": "bleed",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "A target in short range (30ft) gains a hunting weapon for d6 rounds: thorn bow, antler spear, or fang sling. It uses Ranged, deals QB+4 damage, and inflicts Bleed 2 on Injury. It may attack in melee or at short range (30 ft).",
    "sourceCitation": "## Appendix B / Bygorr, God’s Hunter",
    "sourceHash": "ED399C975CA25504427F975942140A3F98770872FD281D67CC4512232C35DBBC"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "bygorr.hunters.eye",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Hunter’s Eye",
    "castingHits": 30,
    "faceId": "bygorr",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "bygorr.hunters.eye.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "bygorr.hunters.eye",
        "kind": "gmChoice",
        "choiceId": "bygorr.hunters.eye.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Bygorr grants the senses of the wild. A target in short range (30ft) gains +one Hit to all Checks related to hunting or tracking, for d6 hours.",
    "sourceCitation": "## Appendix B / Bygorr, God’s Hunter",
    "sourceHash": "07D7BCAF67323F12C5C0A1233BAA475B02A1A7440882C077C1E6F14F4AE394BF"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "bygorr.race.to.survive",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Race to Survive",
    "castingHits": 25,
    "faceId": "bygorr",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "bygorr.race.to.survive.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "bygorr.race.to.survive",
        "kind": "gmChoice",
        "choiceId": "bygorr.race.to.survive.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Bygorr grants unnatural speed. A target in short range (30ft) doubles their Speed for d6 minutes.",
    "sourceCitation": "## Appendix B / Bygorr, God’s Hunter",
    "sourceHash": "2D7801212780D7078EBECBE72DBEFB3F4D9485A9BABCDDAF8A9D55B9917073C7"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "bygorr.the.wild.remembers",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Wild Remembers",
    "castingHits": 10,
    "faceId": "bygorr",
    "target": {
      "kind": "narrative"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "bygorr.the.wild.remembers.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "bygorr.the.wild.remembers",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Bygorr commands the wild. Ask any wild location or animal a question. The GM gives a brief, true answer. Protected, sacred, or impossible truths require the caster to win a Perception Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix B / Bygorr, God’s Hunter",
    "sourceHash": "3DC42EF5EEE2F69049FE2B26082B5A266AB7C27E956DF1E41C2CF0E2A648EC43"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "bygorr.natures.resilience",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Nature's Resilience",
    "castingHits": 30,
    "faceId": "bygorr",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "bygorr.natures.resilience.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "bygorr.natures.resilience",
        "kind": "gmChoice",
        "choiceId": "bygorr.natures.resilience.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Bygorr bolsters your natural toughness. A target in short range (30ft) gains +one Hit to all Checks related to deprivation and survival, for d6 hours.",
    "sourceCitation": "## Appendix B / Bygorr, God’s Hunter",
    "sourceHash": "103138142EDC496ED1B45BCD31FA38A8757DDC39B05D7F1BE12E49AB08A0C1DF"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "bygorr.forests.embrace",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Forest's Embrace",
    "castingHits": 30,
    "faceId": "bygorr",
    "target": {
      "kind": "mob"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "bygorr.forests.embrace.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "bygorr.forests.embrace",
        "kind": "ratedCondition",
        "conditionId": "entangle",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      },
      {
        "nodeId": "bygorr.forests.embrace.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "bygorr.forests.embrace",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Bygorr commands the forest. Vines and branches within short range (30ft) assault your foes. Becoming a Small Mob of (QB - 4 ) HD hateful forest spirits for d6 rounds, with Plant: Cannot Bleed & inflict Entangle 1.",
    "sourceCitation": "## Appendix B / Bygorr, God’s Hunter",
    "sourceHash": "C4B11864BBDEACB37CA250B5CC266514FBF9CA1FA32E260A09C83986F509460B"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "corvis.great.gamble",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Great Gamble",
    "castingHits": 15,
    "faceId": "corvis",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "corvis.great.gamble.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "corvis.great.gamble",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 4
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Corvis tricks a target into doing what you want. Force a target within short range (30ft) to take an additional action of your choice, but if it is unwanted make a Quarrel using 4 Hits against your target. If this fails they will be able to recognize you and know what you tried to do.",
    "sourceCitation": "## Appendix B / Corvis, God’s Thief",
    "sourceHash": "B5F0830CB60B420CE3BD83ABD537B57230FF39252C10B0AD040FEF6B7BD16423"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "corvis.luck.of.corvis",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Luck of Corvis",
    "castingHits": 25,
    "faceId": "corvis",
    "target": {
      "kind": "multipleTokens",
      "maximum": 4
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "corvis.luck.of.corvis.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "corvis.luck.of.corvis",
        "kind": "gmChoice",
        "choiceId": "corvis.luck.of.corvis.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Corvis grants their blessing. Four targets within short range (30ft) may Reverse any one Check they make.",
    "sourceCitation": "## Appendix B / Corvis, God’s Thief",
    "sourceHash": "4F7F9BD48639AC3ADF8B6E7E72648FDD9A9951057D6201D177F521A7A24A72E5"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "corvis.must.be.nothing",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Must be Nothing",
    "castingHits": 25,
    "faceId": "corvis",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 10,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "corvis.must.be.nothing.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "corvis.must.be.nothing",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 2
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Corvis forbids others from noticing you. For d6 x 10 min, if someone attempts to, Quarrel using 2 Hits, against them to make them forget.",
    "sourceCitation": "## Appendix B / Corvis, God’s Thief",
    "sourceHash": "E1761697B1BB3151F39405B6B2FDEE8157F0D3C63014DC328DBC913DEFAFD32A"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "corvis.trick.latch",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Trick Latch",
    "castingHits": 10,
    "faceId": "corvis",
    "target": {
      "kind": "narrative"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "corvis.trick.latch.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "corvis.trick.latch",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Corvis’ blessing pops open an ordinary door, window, chest, pouch, or latch within short range. Guarded, sacred, or impossible locks require the caster to win a Skulk Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix B / Corvis, God’s Thief",
    "sourceHash": "BF2C017609FD8745C9A830B0628E73701C9BEA09351587BD1123F30D1F9E5788"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "corvis.shadows.grasp",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Shadow's Grasp",
    "castingHits": 25,
    "faceId": "corvis",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "feet",
      "feet": 90
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "corvis.shadows.grasp.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "corvis.shadows.grasp",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Corvis allows you to pilfer from afar. Corvis allows you to pilfer from afar. Take or move one unattended item within long range (90 ft). Worn, guarded, or sacred objects require the caster to win a Skulk Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix B / Corvis, God’s Thief",
    "sourceHash": "3FB19D0B0A9488BCF5D6A8C374A4E765D4871F129992050A0A3B3F0291375E32"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "corvis.fates.favor",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Fate's Favor",
    "castingHits": 35,
    "faceId": "corvis",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "corvis.fates.favor.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "corvis.fates.favor",
        "kind": "gmChoice",
        "choiceId": "corvis.fates.favor.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Corvis bends the threads of fate in your favor. The next Check you Succeed on is a Critical Hit within d6 min.",
    "sourceCitation": "## Appendix B / Corvis, God’s Thief",
    "sourceHash": "67D9F294F014D6D5E7C33D5077B7A3B192F4295EEE3547D5197EF7C474FB05F6"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "dominus.cleansing.flame",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Cleansing Flame",
    "castingHits": 35,
    "faceId": "dominus",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "dominus.cleansing.flame.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "dominus.cleansing.flame",
        "kind": "ratedCondition",
        "conditionId": "aflame",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Domnius brutally cleanses corruption. A target in short range (30ft) loses up to 3 Corruption and suffers 2 Aflame per Corruption lost.",
    "sourceCitation": "## Appendix B / Dominus, God’s King",
    "sourceHash": "26A8D8C7C978C43F67FD3E9534B6FE5443D1F314C4739F7A3863EE829087FDAA"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "dominus.for.dominus",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "For Dominus!",
    "castingHits": 25,
    "faceId": "dominus",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "dominus.for.dominus.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "dominus.for.dominus",
        "kind": "gmChoice",
        "choiceId": "dominus.for.dominus.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Dominus grants the blessing of an indomitable will. You and all allies within 10 ft area(r) cannot be routed for d6 min.",
    "sourceCitation": "## Appendix B / Dominus, God’s King",
    "sourceHash": "6A01955209C222C8FEBE7761FA0A25D0870F332F48DEFD7EAF852D911918C6C8"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "dominus.shackled.in.witch.irons",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Shackled in Witch Irons",
    "castingHits": 20,
    "faceId": "dominus",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 60
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "dominus.shackled.in.witch.irons.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "dominus.shackled.in.witch.irons",
        "kind": "ratedCondition",
        "conditionId": "deaf",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Dominus shackles any witch or heretic. Inflict 2 Deaf & Entangle on a target within medium range (60ft).",
    "sourceCitation": "## Appendix B / Dominus, God’s King",
    "sourceHash": "E9DAD55A4CA4FBE41B6F2BF6BB5D58AD3B402426F49259F25A73C1CB09F6D44E"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "dominus.meteor.hammer.of.dominus",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Meteor Hammer of Dominus",
    "castingHits": 20,
    "faceId": "dominus",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "dominus.meteor.hammer.of.dominus.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "dominus.meteor.hammer.of.dominus",
        "kind": "ratedCondition",
        "conditionId": "stun",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Dominus bestows his weapon of judgment. A target in short range gains a black-chain meteor hammer for d6 rounds. It uses Leadership, deals PB+6 damage, and inflicts Stun 1 on Injury, or Stun 3 if it Injures the Head.",
    "sourceCitation": "## Appendix B / Dominus, God’s King",
    "sourceHash": "AEB78865F50C2CA305512B2F4D3D841E3133E93F4F6144381AE48838AC015B1C"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "dominus.kings.decree",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "King's Decree",
    "castingHits": 30,
    "faceId": "dominus",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "dominus.kings.decree.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "dominus.kings.decree",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Dominus lends you his voice of command. Your words hold power, compelling others to obey your orders. Make a Quarrel using 6 Hits against a target to command them for any one task for d6 minutes.",
    "sourceCitation": "## Appendix B / Dominus, God’s King",
    "sourceHash": "601DFDA10B5793F56EEB7217A9D8843F9092F8D4409683473D97511F94DDD58A"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "dominus.dominus.favor",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Dominus' Favor",
    "castingHits": 25,
    "faceId": "dominus",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "dominus.dominus.favor.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "dominus.dominus.favor",
        "kind": "gmChoice",
        "choiceId": "dominus.dominus.favor.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Dominus bestows a divine favor. A target in short range (30ft) is wrapped in a cloak of divinity, that increases their AV by 3 for d6 rounds.",
    "sourceCitation": "## Appendix B / Dominus, God’s King",
    "sourceHash": "62C3A6559ED0231136F7C0B3641E84AB05F630133BE45D99EC7C172D13FEDA77"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "furnos.battle.rage",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Battle Rage",
    "castingHits": 35,
    "faceId": "furnos",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "furnos.battle.rage.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "furnos.battle.rage",
        "kind": "gmChoice",
        "choiceId": "furnos.battle.rage.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Furnos grants the blessing of fury and savagery. You and all allies within 20 ft gains of +one Hit to all Checks related to hand-to-hand combat, for d6 min.",
    "sourceCitation": "## Appendix B / Furnos, God’s Wolf",
    "sourceHash": "8058A09E78A2D9BC151BF761842C562B797B2E667E1EC5EC404D28E26DB554A6"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "furnos.biting.blizzard",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Biting Blizzard",
    "castingHits": 30,
    "faceId": "furnos",
    "target": {
      "kind": "area",
      "radiusFeet": 20,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "furnos.biting.blizzard.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "furnos.biting.blizzard",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 2,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Furnos calls down a brutal blizzard. Target a 20 ft area(r) within short range (30ft) each round it inflicts 2d6E dmg to all within from its ice and cold, this lasts d6 rounds.",
    "sourceCitation": "## Appendix B / Furnos, God’s Wolf",
    "sourceHash": "B56C1304B3A9F5242771521B8EDA57C8F74FE2BE35B2E3F41A9F019C4BD2BD51"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "furnos.furnos.axe",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Furnos’ Axe",
    "castingHits": 20,
    "faceId": "furnos",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "furnos.furnos.axe.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "furnos.furnos.axe",
        "kind": "ratedCondition",
        "conditionId": "pain",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Furnos bestows his cruel, frozen blade. A target in short range gains a frost axe for d6 rounds. It uses Melee, deals MB+6 damage, and inflicts Pain 3 on Injury.",
    "sourceCitation": "## Appendix B / Furnos, God’s Wolf",
    "sourceHash": "2C6C53B87279F2A897B9CD0A24F384FFF3FEDEF6E1752B76397FF5AF12F8A6F3"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "furnos.ice.in.the.veins",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Ice in the Veins",
    "castingHits": 35,
    "faceId": "furnos",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "furnos.ice.in.the.veins.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "furnos.ice.in.the.veins",
        "kind": "gmChoice",
        "choiceId": "furnos.ice.in.the.veins.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Furnos forbids you from feeling pain. You ignore Pain Conditions for d6 hours.",
    "sourceCitation": "## Appendix B / Furnos, God’s Wolf",
    "sourceHash": "883D9E45EF2BB7B26B7404EEB0244263B0E3E8B8B5C4A590167073581DF510D6"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "furnos.winters.fury",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Winter's Fury",
    "castingHits": 20,
    "faceId": "furnos",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "furnos.winters.fury.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "furnos.winters.fury",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 4
      },
      {
        "nodeId": "furnos.winters.fury.effect.2",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "furnos.winters.fury",
        "kind": "ratedCondition",
        "conditionId": "helpless",
        "rating": {
          "kind": "fixed",
          "value": 1
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Furnos stirs the fury of the winter storm. A target in short range (30ft) becomes encased in frost, Quarrel using 4 Hits or they suffer one Helpless.",
    "sourceCitation": "## Appendix B / Furnos, God’s Wolf",
    "sourceHash": "2BD4EB6F8691A186A917999751050940F9E048DB6986AC8A2FD9F14168907BCD"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "furnos.wolf.pack",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Wolf Pack",
    "castingHits": 25,
    "faceId": "furnos",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "furnos.wolf.pack.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "furnos.wolf.pack",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Furnos summons a pack of ethereal wolves. The wolves aid you in combat, a Small Mob of (MB - 2) HD, dire wolves for d6 rounds.",
    "sourceCitation": "## Appendix B / Furnos, God’s Wolf",
    "sourceHash": "C9787D3E1D00630F30C42B4D3878A5BC17F4673268E53855DD3839D5F5B2F1A9"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "minera.alms.for.the.wounded",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Alms for the Wounded",
    "castingHits": 20,
    "faceId": "minera",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "minera.alms.for.the.wounded.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "minera.alms.for.the.wounded",
        "kind": "gmChoice",
        "choiceId": "minera.alms.for.the.wounded.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Minera grants good health to the wounded. A target within short range (30ft) heals 4 Bleed, Pain, or Trauma Conditions.",
    "sourceCitation": "## Appendix B / Minera, God’s Tonic",
    "sourceHash": "CEB7F4F3418B899BD3120C49E12A31FA468C326634C0DA921C8C9F33B7DDE02A"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "minera.find.the.source",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Find the Source",
    "castingHits": 15,
    "faceId": "minera",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "minera.find.the.source.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "minera.find.the.source",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Minera commands an illness to tell you its origin or cure. Ask any disease one question. The GM gives a brief, true answer. Protected, sacred, or impossible causes require the caster to win a Heal Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix B / Minera, God’s Tonic",
    "sourceHash": "CCADD35D826E03EE61E30C7880ABA9E609CDEB31C06A9C2281F118705653BD3F"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "minera.mineras.gift",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Minera's Gift",
    "castingHits": 35,
    "faceId": "minera",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "minera.mineras.gift.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "minera.mineras.gift",
        "kind": "gmChoice",
        "choiceId": "minera.mineras.gift.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Minera fortifies against a potent disease. Target someone within short range (30ft) and gain +2 Hits against any disease and suppresses all symptoms for the next d6 hours.",
    "sourceCitation": "## Appendix B / Minera, God’s Tonic",
    "sourceHash": "20B23453753B0FD276CF5C2FB4EA1FD25CDBC179C28E5068BCBE7E3B3E16BA78"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "minera.plague.mask",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Plague Mask",
    "castingHits": 35,
    "faceId": "minera",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "minera.plague.mask.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "minera.plague.mask",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Minera forbids disease from infecting you. You cannot gain an ordinary disease for d6 hours. Supernatural diseases require the caster to win a Heal Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix B / Minera, God’s Tonic",
    "sourceHash": "62C3B7F4BCF3FB4270553B2114A0C4555F66793CC5C074EA719537AD36B7FE1A"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "minera.tonic.transmutation",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Tonic Transmutation",
    "castingHits": 25,
    "faceId": "minera",
    "target": {
      "kind": "narrative"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "minera.tonic.transmutation.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "minera.tonic.transmutation",
        "kind": "gmChoice",
        "choiceId": "minera.tonic.transmutation.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Minera transforms any liquid into a potent tonic. The transmuted tonic has (IB) Tiers of alchemic effects and zero Toxicity, becoming inert in d6 minutes.",
    "sourceCitation": "## Appendix B / Minera, God’s Tonic",
    "sourceHash": "DA1B2131E352188A8557B624B5577BD626591DA6C1F77B97EECBBE68F558BE7C"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "minera.liquid.mercy",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Liquid Mercy",
    "castingHits": 20,
    "faceId": "minera",
    "target": {
      "kind": "narrative"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "minera.liquid.mercy.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "minera.liquid.mercy",
        "kind": "ratedCondition",
        "conditionId": "poison",
        "rating": {
          "kind": "fixed",
          "value": 4
        },
        "locationPolicy": "none"
      },
      {
        "nodeId": "minera.liquid.mercy.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "minera.liquid.mercy",
        "kind": "unsupported",
        "reasonCode": "advanced-state-authority-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Minera distills up to one Enc of any liquid into a sweet and powerful poison, which offers a painless death. The transmuted elixir inflicts 4 Poison to those who consume it and loses all other effects.",
    "sourceCitation": "## Appendix B / Minera, God’s Tonic",
    "sourceHash": "AF676C5D3C22CF99B76C2BFB9FE2DACFF27EAA01A6ABB534FCA038A37A614D8B"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "nox.resting.veil",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Resting Veil",
    "castingHits": 10,
    "faceId": "nox",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "nox.resting.veil.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "nox.resting.veil",
        "kind": "ratedCondition",
        "conditionId": "stun",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Nox halts the dead. A target within short range (30ft) stops, inflicting 2 Stun Conditions to an undead target or preserves a corpse for a day.",
    "sourceCitation": "## Appendix B / Nox, God’s Tomb",
    "sourceHash": "B94777D6F9120B143B2CF425449284E5A6B37AF5B2E737501CE1DEED0FD0CB20"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "nox.sleeping.omens",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Sleeping Omens",
    "castingHits": 15,
    "faceId": "nox",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "nox.sleeping.omens.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "nox.sleeping.omens",
        "kind": "gmChoice",
        "choiceId": "nox.sleeping.omens.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Nox grants you a messenger raven that travels in the resting world. Send a (WB) word long message to someone you know, who is asleep.",
    "sourceCitation": "## Appendix B / Nox, God’s Tomb",
    "sourceHash": "031827BC12F6477338B66F7868BEB5C8591D4F1F8658712A9546B17B25D4397C"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "nox.the.fear.of.nox",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Fear of Nox",
    "castingHits": 25,
    "faceId": "nox",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "nox.the.fear.of.nox.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "nox.the.fear.of.nox",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 2
      },
      {
        "nodeId": "nox.the.fear.of.nox.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "nox.the.fear.of.nox",
        "kind": "unsupported",
        "reasonCode": "advanced-state-authority-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Nox blesses you with the face of death. You terrorize everyone looking at you within short range (30ft). Make a Quarrel using 2 Hits against them or they rout.",
    "sourceCitation": "## Appendix B / Nox, God’s Tomb",
    "sourceHash": "706CC26DBC01EB9B375E1EFDB9FE2DBD318032F97D434A17334480C9300107BD"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "nox.tomb.quake",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Tomb Quake",
    "castingHits": 25,
    "faceId": "nox",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "nox.tomb.quake.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "nox.tomb.quake",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 3,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Nox smites the most hated undead. Target a 10 ft area(r) within short range (30ft) and inflict 3d6E dmg to all undead within the area.",
    "sourceCitation": "## Appendix B / Nox, God’s Tomb",
    "sourceHash": "4A8F76088269E1AE0B6CDDCEC05AD279FD79086E30B72AC379439ED4B9EF3EDF"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "nox.specter.touch",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Specter Touch",
    "castingHits": 10,
    "faceId": "nox",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "touch"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "nox.specter.touch.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "nox.specter.touch",
        "kind": "directDamage",
        "damage": {
          "kind": "dice",
          "count": 2,
          "faces": 6,
          "exploding": true
        },
        "protectionPolicy": "declared",
        "locationPolicy": "declared"
      },
      {
        "nodeId": "nox.specter.touch.effect.2",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "nox.specter.touch",
        "kind": "unsupported",
        "reasonCode": "advanced-state-authority-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Nox bestows a touch of death. Your touch deals 2d6E damage to a living creature or heals 2 in Pain or Trauma to an undead creature.",
    "sourceCitation": "## Appendix B / Nox, God’s Tomb",
    "sourceHash": "031AFBA1830E436E1C38552247D9618FEC80C2C02ABC71CAA0AD2EB3452AF81C"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "nox.realm.of.dreams",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Realm of Dreams",
    "castingHits": 35,
    "faceId": "nox",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "nox.realm.of.dreams.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "nox.realm.of.dreams",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Nox sends a target into a deep sleep. The target sleeps peacefully and receives a prophetic dream of your choice for d6 hours. If they resist Quarrel using 6 Hits against them.",
    "sourceCitation": "## Appendix B / Nox, God’s Tomb",
    "sourceHash": "4D10B2A9656990FA2B7C3B00C53590ABADB6B74A6E373D8E3DC66331A05207FE"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "thonjun.all.aboard",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "All Aboard!",
    "castingHits": 15,
    "faceId": "thonjun",
    "target": {
      "kind": "area",
      "radiusFeet": 5,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "thonjun.all.aboard.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "thonjun.all.aboard",
        "kind": "forcedOutcome",
        "outcome": "fallProne"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Thonjun flash floods an area, which swiftly sinks back into the ground. Target a 5 ft area(r) within short range (30ft) and cause all to fall Prone.",
    "sourceCitation": "## Appendix B / Thonjun, God’s Whale",
    "sourceHash": "9D5DA58E7D3B15FA38EDC0952F398137B65422625EA31391A0560B5BE592026B"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "thonjun.eye.of.the.storm",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Eye of the Storm",
    "castingHits": 35,
    "faceId": "thonjun",
    "target": {
      "kind": "area",
      "radiusFeet": 5,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "thonjun.eye.of.the.storm.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "thonjun.eye.of.the.storm",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Thonjun forbids storm or wind from affecting an area. Create a 5 ft area(r) within short range (30 ft) that ordinary storm or wind cannot enter for d6 hours. Supernatural storms require the caster to win a Labor Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix B / Thonjun, God’s Whale",
    "sourceHash": "8DBC5849805699A4E9A16E8A43D8C748F8567F08DA995DFE9D91FC0C187365B0"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "thonjun.the.sunken.curse",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Sunken Curse",
    "castingHits": 25,
    "faceId": "thonjun",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "rounds"
    },
    "effects": [
      {
        "nodeId": "thonjun.the.sunken.curse.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "thonjun.the.sunken.curse",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 4
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Thonjun curses a target’s lungs to fill with seawater. A target within short range (30ft) is Air DeprivedL for d6 rounds and Quarrel using 4 Hits if someone tries to save them.",
    "sourceCitation": "## Appendix B / Thonjun, God’s Whale",
    "sourceHash": "BE11AEAA5092CF5308A892B4EEE99CECA40ABE524FFD1972835FB8CEE562B618"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "thonjun.unsinking",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Unsinking",
    "castingHits": 30,
    "faceId": "thonjun",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 10,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "thonjun.unsinking.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "thonjun.unsinking",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Thonjun forbids a target from sinking. A target within short range will not sink for d6 x 10 minutes. Monstrous, supernatural, or impossible pressure requires the caster to win a Hardship Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix B / Thonjun, God’s Whale",
    "sourceHash": "BF14C63F9B4750FBBEB98C936E9804D681C1142F5ECF8F50042F13CCAD60EC29"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "thonjun.leviathans.roar",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Leviathan's Roar",
    "castingHits": 30,
    "faceId": "thonjun",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "thonjun.leviathans.roar.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "thonjun.leviathans.roar",
        "kind": "ratedCondition",
        "conditionId": "stun",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Thonjun calls upon the roar of the sea. All within a 10 ft area(r) of you suffer 2 Stun and 4 Deaf.",
    "sourceCitation": "## Appendix B / Thonjun, God’s Whale",
    "sourceHash": "E09009A28525C25688BCA7FDF721AF1B369CFD70ACC556E53466C7081B1F2E49"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "thonjun.storms.fury",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Storm's Fury",
    "castingHits": 45,
    "faceId": "thonjun",
    "target": {
      "kind": "area",
      "radiusFeet": 20,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 90
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "minutes"
    },
    "effects": [
      {
        "nodeId": "thonjun.storms.fury.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "thonjun.storms.fury",
        "kind": "ratedCondition",
        "conditionId": "deaf",
        "rating": {
          "kind": "fixed",
          "value": 2
        },
        "locationPolicy": "none"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Thonjun opens the sky. A 20 ft area(r) within long range (90ft) is affected by a powerful storm for d6 minutes. All within the area suffer 2 Deaf & Fatigue, each round.",
    "sourceCitation": "## Appendix B / Thonjun, God’s Whale",
    "sourceHash": "08678A7C7D450774C2A66431DA8248F018361218A299F5DEE83B56A2CB1A22E7"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "ynir.ready.for.harvest",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Ready for Harvest",
    "castingHits": 15,
    "faceId": "ynir",
    "target": {
      "kind": "area",
      "radiusFeet": 5,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "ynir.ready.for.harvest.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "ynir.ready.for.harvest",
        "kind": "gmChoice",
        "choiceId": "ynir.ready.for.harvest.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Ynir commands a crop to grow. Target a 5 ft area(r) within short range (30ft) and cause all plant life to fully grow, this inflicts 2 in Entangle Conditions to anyone in the area.",
    "sourceCitation": "## Appendix B / Ynir, God’s Harvest",
    "sourceHash": "A28413653C0CF6842163B100F8199E29853C187D0135337444F8052563103D10"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "ynir.the.rite.of.ynir",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "The Rite of Ynir",
    "castingHits": 30,
    "faceId": "ynir",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "ynir.the.rite.of.ynir.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "ynir.the.rite.of.ynir",
        "kind": "unsupported",
        "reasonCode": "external-content-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Ynir grants a great blessing. Target someone within short range (30ft) and Reroll their Genetic Phenotype, someone may only gain this benefit once.",
    "sourceCitation": "## Appendix B / Ynir, God’s Harvest",
    "sourceHash": "97D4E310C735B8717E1967A74490349863DFB5228E310F90F1EC8B06BAC27B40"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "ynir.calm.the.cattle",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Calm the Cattle",
    "castingHits": 30,
    "faceId": "ynir",
    "target": {
      "kind": "singleToken"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "hours"
    },
    "effects": [
      {
        "nodeId": "ynir.calm.the.cattle.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "gmInput",
        "visibility": "ownersAndGm",
        "sourceTextRef": "ynir.calm.the.cattle",
        "kind": "gmChoice",
        "choiceId": "ynir.calm.the.cattle.canonical-ruling",
        "options": [
          "Apply canonical narrative outcome",
          "Record external content"
        ]
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Ynir settles the mind of a beast. Target a domesticated animal, they will not rout for any reason for d6 hours.",
    "sourceCitation": "## Appendix B / Ynir, God’s Harvest",
    "sourceHash": "42F79886E880BA0E366312DA7AAF04E5C34331C3F1B56EB89D85FB6D4672ED3E"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "ynir.ear.to.the.ground",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Ear to the Ground",
    "castingHits": 10,
    "faceId": "ynir",
    "target": {
      "kind": "self"
    },
    "range": {
      "kind": "narrative"
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "ynir.ear.to.the.ground.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "ynir.ear.to.the.ground",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 6
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Ynir allows you to commune. Ask any tamed land, road, or domesticated animal one question. The GM gives a brief, true answer. Protected, sacred, or impossible truths require the caster to win a Trade Quarrel vs 6 Hits.",
    "sourceCitation": "## Appendix B / Ynir, God’s Harvest",
    "sourceHash": "BB0A25138BE5DD331B22290B73C51D15493121D4D9F237040F49A41E7718B402"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "ynir.fruits.of.labor",
    "configurationStatus": "unsupported",
    "mechanicsSource": "canonicalRegistry",
    "name": "Fruits of Labor",
    "castingHits": 20,
    "faceId": "ynir",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "instant"
    },
    "effects": [
      {
        "nodeId": "ynir.fruits.of.labor.effect.1",
        "timing": "onEffect",
        "targetRef": "gmChoice",
        "automation": "unsupported",
        "visibility": "ownersAndGm",
        "sourceTextRef": "ynir.fruits.of.labor",
        "kind": "unsupported",
        "reasonCode": "advanced-state-authority-required"
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Ynir ensures a bountiful harvest. Target a 10 ft area(r) within short range (30ft) all plants and pregnant creatures within the area will immediately produce their offspring.",
    "sourceCitation": "## Appendix B / Ynir, God’s Harvest",
    "sourceHash": "204CAB3BBF5E3AB685D141DAF83B3EF3060BB85B42DBCD709BD19955191E09F0"
  },
  {
    "schemaVersion": 1,
    "registryVersion": "1.9.0",
    "kind": "miracle",
    "canonicalId": "ynir.sacred.grove",
    "configurationStatus": "configured",
    "mechanicsSource": "canonicalRegistry",
    "name": "Sacred Grove",
    "castingHits": 50,
    "faceId": "ynir",
    "target": {
      "kind": "area",
      "radiusFeet": 10,
      "includesCasterToken": false
    },
    "range": {
      "kind": "feet",
      "feet": 30
    },
    "duration": {
      "kind": "dice",
      "count": 1,
      "faces": 6,
      "multiplier": 1,
      "unit": "days"
    },
    "effects": [
      {
        "nodeId": "ynir.sacred.grove.effect.1",
        "timing": "onEffect",
        "targetRef": "branch",
        "automation": "automatic",
        "visibility": "public",
        "sourceTextRef": "ynir.sacred.grove",
        "kind": "quarrelRequest",
        "statId": "contextual",
        "fixedHits": 4
      }
    ],
    "costs": [],
    "surgeOrTrialIds": [],
    "sourceText": "Ynir grows a grove of sacred trees. You can grow a grove of trees within a 10 ft area(r) within short range (30ft). The grove lasts for d6 days and will Quarrel using 4 Hits against anyone committing violence or they rout.",
    "sourceCitation": "## Appendix B / Ynir, God’s Harvest",
    "sourceHash": "99261D879DA6881ECE75F1084BF8B85559D2C19F2B2A13F37538A58A1A43ED06"
  }
] as const);

export const POWER_REFERENCE_CONTENT = deepFreeze({
  "backlash": {
    "Petty Miscast": [
      {
        "value": 1,
        "text": "Foul Magick, for your next Spell, take 2d6 damage to an arm & gain +1 Magick",
        "sourceHash": "333B47AC49A3C6DE14A8ECCB0CB9FC01209C706F648448218606C30D800329FA"
      },
      {
        "value": 2,
        "text": "Carried Aloft, The spell is delayed d6 rounds.",
        "sourceHash": "3252F5CD3D45F23A993F5019C963B5DD38BC12FE48BC055DD20D3103BC954071"
      },
      {
        "value": 3,
        "text": "Toppled, you buckled under Domain, Fall Prone",
        "sourceHash": "A88EE528EF0CD1C865EF5E0B39EC0503CEC3F45BF4291C5A53DB53812A15235E"
      },
      {
        "value": 4,
        "text": "Jolted, you drop anything you're holding.",
        "sourceHash": "6CBB28AA9CB01038319375F843C68415C8781DCE71318B1C44C611FEECC0941D"
      },
      {
        "value": 5,
        "text": "Switched, the Winds control your Spell and use it unexpectedly (i.e., target someone else).",
        "sourceHash": "A87CCDDEE2C900AEA476E235EBFB0D6BA2B0DE952129DA0AC48657302DEAE0C5"
      },
      {
        "value": 6,
        "text": "Discharge, a Domain surge jets from you, all within short range (30ft) behold you but are unharmed.",
        "sourceHash": "B990BD1D386078B628072D6DB4F556E2530AC197C84ABADF439045EEA746E8A4"
      },
      {
        "value": 7,
        "text": "Release, you suffer a fierce release of Domain, suffer a Condition (Whatever’s Appropriate).",
        "sourceHash": "F16F3B81BACBE495BFEB477195E8F83076565F88EF50C02599F2B6EA8173B983"
      },
      {
        "value": 8,
        "text": "Bewitched, a playful Demon controls you for a round and will act childishly.",
        "sourceHash": "CC0EB3BE3FE3CFB01A0BAF3EC3F13FA805D76D9AD3FD207DD069D690A7364DEC"
      },
      {
        "value": 9,
        "text": "Disjoint, lose 1 Magick until you cultivate for 10 min.",
        "sourceHash": "E3694C1D87C6D877E45A33C62FE43430B68DBC870BBAC0A0CE2DA23F12424D2C"
      },
      {
        "value": 0,
        "text": "It’s Worse, roll Great Miscast",
        "sourceHash": "3A747728F12BF2801792602A20285D6F8B1F6DD63925B1D0D52F3C8006DC7599"
      }
    ],
    "Great Miscast": [
      {
        "value": 1,
        "text": "Corrupt Magick, for your next Spell, take 3d6 damage to an arm & gain +2 Magick",
        "sourceHash": "3294E6561A63E151F894216330C2713454CEBC6B4E4158A2DED7FEAD12963223"
      },
      {
        "value": 2,
        "text": "Anguish, you are racked by Domain, suffer 2 Pain.",
        "sourceHash": "4C9E6595D412FD8520896BF1E35C277C2265A28EB8F3E7E325303A70B2EFB705"
      },
      {
        "value": 3,
        "text": "Shatter, break anything you’re holding.",
        "sourceHash": "60A1BEE7544482B4DC93A59FA0853FF7DB9A2E63BCEDC1CB6C5AB280FBF7E3F3"
      },
      {
        "value": 4,
        "text": "Horrors, your mind is filled with Domain gain 1 Stress.",
        "sourceHash": "B0ECFEB911D23216BB4CCA8CF66D4676D8639A35F37D23B07C50DC6A37D9A1E1"
      },
      {
        "value": 5,
        "text": "Reversed, the Winds control your Spell and use it least beneficially (i.e., benefits an enemy).",
        "sourceHash": "710310D4AE4413FE290CC0D4BCAA8C982C9088448E7E78A3932FA49357835226"
      },
      {
        "value": 6,
        "text": "Seized, a mischievous Demon controls you for a round and will be actively disruptive without the intent to kill.",
        "sourceHash": "E753700E9FF32BC1AF4CF6A5B7BD6807C42D458651C1C82C35F5ADBC98158084"
      },
      {
        "value": 7,
        "text": "Vent, you suffer a violent venting of Domain, suffer d6 Conditions (Whatever’s Appropriate).",
        "sourceHash": "A47C68E7FF77DE94C7A2E6290D9274EFCDE878620C5DC8863B8E8DDBCCD95516"
      },
      {
        "value": 8,
        "text": "The Devil Intercept, d6 5 Hit Dice Demons are summoned",
        "sourceHash": "3B6E5606EDE19A92090768D224415E3D0117F6BCDDE59EB4FAD3BC450633D1E4"
      },
      {
        "value": 9,
        "text": "Cut Off, lose 2 Magick until you cultivate for one day.",
        "sourceHash": "AB69632561D714189A6650A9B01E15D74DF192543E0164BC4CBBA82DAA1FD7DF"
      },
      {
        "value": 0,
        "text": "It’s Even Worse, roll Cataclysmic Miscast",
        "sourceHash": "1683D57EE3D8BAE57A8E1DD4E77380BC3B0AC884EC6F28680395FE94343270AE"
      }
    ],
    "Cataclysmic Miscast": [
      {
        "value": 1,
        "text": "Wicked Magick, for your next Spell, take 4d6 damage to an arm & gain +3 Magick",
        "sourceHash": "97B8DAE5A333C499ACDAE3B68B51AA10D9F3BA15EBF8D29AE3EAFA15987882BD"
      },
      {
        "value": 2,
        "text": "Overwhelming Torment, you are flooded with unholy visions of Domain, suffer d6 Helpless Conditions.",
        "sourceHash": "83EB973275CA7DE5EAD0B4D4FDBECC25B7A61080C3D0C343ED668DF73C12D029"
      },
      {
        "value": 3,
        "text": "Warped, an influx of Domain invades your body, suffer d6 Conditions (Whatever’s Appropriate).",
        "sourceHash": "BAB2AA5B6FA4E4D8783E7FD0ABF73D7B17FB3F48BAC3B44D956DC3007CF0722E"
      },
      {
        "value": 4,
        "text": "Possessed, a malicious Demon controls you for a round and will cause maximum destruction at any cost.",
        "sourceHash": "1C7B8AB9676A3F76CBFA748776C6EE10E72556B1BA8EA0B00BA09A0A025F7884"
      },
      {
        "value": 5,
        "text": "Severed, lose 3 Magick until you cultivate for 1 month.",
        "sourceHash": "D66F80A0DA06FF6A9886AA4E5DFF1344EADB1DC7EC59F182B10F054F50DAC535"
      },
      {
        "value": 6,
        "text": "Dismembered, a Limb is violently torn off by Domain. Roll d6 1-3: Arm, 4-6: Leg; even= left, odd= right.",
        "sourceHash": "6ED3FF298EDE29D2EF0DCECF1051421CD93A307C2EF17B3BB459D59BC58455A0"
      },
      {
        "value": 7,
        "text": "Explosive Expulsion, roll Great Miscast all within short range (30ft), yourself included, suffer from it, or take 5d6 damage to the head if no one is within short range (30ft).",
        "sourceHash": "C949F9BA2648675BD7D7577C37D94EAD1B066092E98EF88836EBAFDA99C6916A"
      },
      {
        "value": 8,
        "text": "Magick Eruption, your body erupts with a Domain for d6 rounds, and you suffer Stun for that time. During this time, all within short range (30ft) suffer 2d6 damage or d6 Condition from this Domain each round.",
        "sourceHash": "4B62EE0472D67CCED3E927923FDB8097D08A07F5D38026DF5A9960FF34D5FBA6"
      },
      {
        "value": 9,
        "text": "Wicked Tempest, A Domain storm is summoned, causing destruction and hysteria for d6 hours in the local area.",
        "sourceHash": "56B354AD5432C9AECC3EFAF3E2E9E460E525771AEEC01B2EB1685A28F570713E"
      },
      {
        "value": 0,
        "text": "The Devil Answer, and a Gigantic Sized 15 Hit Dice Demon is summoned.",
        "sourceHash": "A9C48563C0B25FD92065A5DBD9DD8F373031CF3821210C753BB1A382F68D95CD"
      }
    ],
    "Petty Divine Wrath": [
      {
        "value": 1,
        "text": "Tried, for your next Miracle, take 2d6 damage to an arm & gain +1 Faith.",
        "sourceHash": "5B73882F0A2DA2DBD7AAD24A9F440444E6248D4CEEA01C3651624445ABC8A875"
      },
      {
        "value": 2,
        "text": "Abandoned? The miracle is delayed for d6 rounds.",
        "sourceHash": "857DD55A5800E84FFF5F1F05E1B54DAA110AB9CCF20FAE3C4B6A2E2BD625D100"
      },
      {
        "value": 3,
        "text": "Kneel, you buckled under Office, Fall Prone",
        "sourceHash": "1B9A9058E339CF2A7BDF5CA4F039E5C4035AB50432FC4FC6CA28E88FF6C876F8"
      },
      {
        "value": 4,
        "text": "Vain, you drop anything you're holding.",
        "sourceHash": "8F49AF8AF98F777E09E247618479CD5C4B48052E206BC6F5AC26326BCCDB569F"
      },
      {
        "value": 5,
        "text": "Witness Me, God controls your miracle and uses it unexpectedly (i.e., target someone else).",
        "sourceHash": "CD0E90911D110B8AEFB8D34C4C96F0CB0499FEDA40C6304BB00D19C834034E21"
      },
      {
        "value": 6,
        "text": "Grand Display, an Office explosion discharges from you, all within short range (30ft), beholding you but unharmed.",
        "sourceHash": "3915223235A0E2AEC5D240645CCE5B991D63393F80483D032C39CFBE2B66B207"
      },
      {
        "value": 7,
        "text": "Divine Feedback, you suffer Office feedback suffer a Condition (Whatever’s Appropriate).",
        "sourceHash": "3C33BF7AFD3F510E4E579DAD1D76237CF8FD02F119F862A3E53B00082474CA25"
      },
      {
        "value": 8,
        "text": "Tribute, God takes d6 random consumable items or d6 x 10 silver (i.e., torches, rations, potions).",
        "sourceHash": "8C203C013A679E3A0E21085396D21D8EE36CF011E6EE7C25074AFD106F904061"
      },
      {
        "value": 9,
        "text": "Penance, lose 1 Faith until you repent for 10 min.",
        "sourceHash": "D99A147B2F87058A8A79438CF33DADF7C07F26F0FC19E3610AD4C0009C89053A"
      },
      {
        "value": 0,
        "text": "It’s Worse, roll Great Wrath",
        "sourceHash": "AE5E05348F9AD50EE79F235F72885071739BAEE4F52730FD2768CB2288C88951"
      }
    ],
    "Great Divine Wrath": [
      {
        "value": 1,
        "text": "Tested, for your next Miracle, take 4d6 damage to an arm & gain +2 Faith.",
        "sourceHash": "619ED43DAAFC237681C7DD0D3035AEAD84A52DEBE953D2F3A21B663136A53EEA"
      },
      {
        "value": 2,
        "text": "Pray, you see Office visions, suffer a Stun Condition.",
        "sourceHash": "52F7B836E4203BD6D97B950412E605ADAECD699077001F114B3ECE65E89C1938"
      },
      {
        "value": 3,
        "text": "Conceited, break anything you’re holding.",
        "sourceHash": "4419B4F494A53E6C6E0C8BF206A01160BC60A31B97B75180C003D741AE815E46"
      },
      {
        "value": 4,
        "text": "Visions, your mind is filled with Office gain 1 Stress.",
        "sourceHash": "EE984840A1AFE4F1A144CE578CA78768D7D6D02130AEF31F03010F574F88E37F"
      },
      {
        "value": 5,
        "text": "I Tire of You, God controls your miracle and uses it least beneficially (i.e., benefits an enemy).",
        "sourceHash": "47FCD2D53BB8DF8A8B958039ADCFD284B8169FF750F4EBD9FEB397E3280F740A"
      },
      {
        "value": 6,
        "text": "Shared Burden, roll Petty Wrath all within short range (30ft), yourself included, suffer from it, or take 3d6 damage to the head.",
        "sourceHash": "E5B707F34BB771465376278D51E1CD9EA35F84DC34F211291F9E4145076DB2AA"
      },
      {
        "value": 7,
        "text": "Divine Backlash, you suffer an Office backlash, suffer d6 Condition (Whatever’s Appropriate).",
        "sourceHash": "A0E8D2E33EE1D9B64EC8A167E4A563985AC77ED4039FCF2623B95F860238876A"
      },
      {
        "value": 8,
        "text": "The Devil Intercept, d6 5 Hit Dice Demons are summoned.",
        "sourceHash": "0FDAC17EAA295E660C8BC971DFFA9B4DFF703B0A5A8BEF8E7A4C7EB5DC691C1C"
      },
      {
        "value": 9,
        "text": "Atonement, lose 2 Faith until you repent for one day.",
        "sourceHash": "3FF53C36168E315E8A55F7FA3F4BEA7FE3404B9EAD5B71E893F4CBE0BA63526D"
      },
      {
        "value": 0,
        "text": "It’s Even Worse, roll Cataclysmic Wrath",
        "sourceHash": "F1022B3EA97E95472AF602741C127937C2D4B3BB36605542986E24D821B5DA3A"
      }
    ],
    "Cataclysmic Divine Wrath": [
      {
        "value": 1,
        "text": "Evaluated, for your next Miracle, take 6d6 damage to an arm & gain +3 Faith",
        "sourceHash": "0847195F5D33558F9C25034B41F856DE28D8C01ABF95C5688AF032F247A88390"
      },
      {
        "value": 2,
        "text": "Overwhelming Torment, you are flooded with visions of Office, suffer d6 Helpless Conditions.",
        "sourceHash": "00E4C42231671D5647F83DAA88F7EAF520C4CDA939B3F273C54BD306A7A759D5"
      },
      {
        "value": 3,
        "text": "Maddening, apocalyptic messages of Office replace your thoughts, gain d6 Stress.",
        "sourceHash": "A3308EF1505F3D350F8B3BF2A65F14E2984B5279C4B567F94412DDA711FA6812"
      },
      {
        "value": 4,
        "text": "Narcissistic, you are bathed in Office and lose all items on your person. Any magick items you had on you can be found at the nearest holy location related to your Face of God.",
        "sourceHash": "8FBE0C6F2239529005A518AF4DFE0F03B0C257C27C48691B9BE6A7ED1818ACE2"
      },
      {
        "value": 5,
        "text": "Punishment, lose 3 Faith until you repent for one month.",
        "sourceHash": "E375F69E527DCEC14AF7C437F23A8D4587F7F92C21C4E3493C6526C64F43E8E6"
      },
      {
        "value": 6,
        "text": "Fade Away, a Limb is slowly amputated by Office. Roll d6 1-3: Arm, 4-6: Leg; even= left, odd= right.",
        "sourceHash": "5F1F76BA27EC1A4A186CF574D31273BFF9BBEED7F714A605F6E72891364BC7BC"
      },
      {
        "value": 7,
        "text": "Allotted Suffering, roll Great Wrath all within short range (30ft), yourself included, suffer from it, or take 5d6 damage to the head if no one is within short range (30ft).",
        "sourceHash": "845FC063E45CB5BE39EEA24E6C0519940900486BB62C51999F8632CCD3310635"
      },
      {
        "value": 8,
        "text": "Divine Eruption, your body erupts with an Office for d6 rounds, you suffer Stun for that time. During this time all within short range (30ft) suffer 2d6 damage or d6 Conditions from this Office, each round.",
        "sourceHash": "163278800E375F0472BB1796A869923D025B037D71B834474820ED613BDC72AE"
      },
      {
        "value": 9,
        "text": "Feel My Wrath, A Office storm is summoned, causing destruction and hysteria for d6 hours in the local area.",
        "sourceHash": "D78E657710CEC25358EE0F76BCBBE03981FF5183B3E087594949B38BC0B7C011"
      },
      {
        "value": 0,
        "text": "The Devil Answer, a Gigantic Sized 15 Hit Dice Demon is summoned.",
        "sourceHash": "ACBEE31240270835A2EB84926F299E10DC4E482FEED0FC0B24A8C0DB047118B0"
      }
    ],
    "Spell Surges": [
      {
        "value": 1,
        "text": "Twisted: Spell inflicts one Corruption as wicked energies invade the caster.",
        "sourceHash": "A727C27BBC6F0BBECE86FEEE8B8B2197D2917C1605ED888276BC8019EB58B90C"
      },
      {
        "value": 2,
        "text": "Volatile: Caster violently thrown d6×5ft backward by explosive magick backlash.",
        "sourceHash": "87253D15EC2AEFD4881C9AA72C263C4D76DBF0F8F69C80594980C84EF3D3270B"
      },
      {
        "value": 3,
        "text": "Incomplete: Spell is unfinished, requiring 20s worth of arcane materials per casting.",
        "sourceHash": "9353C386E91901A357B96B97B215EA9EA778E85E37093049634586A3292C8177"
      },
      {
        "value": 4,
        "text": "Cursed: Spell is hexed; always add +1 step to Magick Miscast results rolled.",
        "sourceHash": "0F68CAFE45D5F5379E99DB91103D48E0A2009CA321EA0B1EBF31FEAFF49670D0"
      },
      {
        "value": 5,
        "text": "Intricate: Spell is complex, always requiring two full rounds per Casting Check.",
        "sourceHash": "D2D2C27BA48FB97C28B42384A6032D8325CD4BD998B430E2C03A4D1989E17D14"
      },
      {
        "value": 6,
        "text": "Draining: Casting drains life energy, inflicting one Fatigue to the caster.",
        "sourceHash": "7231FF0E8FE339FBE6C0084EF7683BD9F4841C90B0D3AA82E9D6F4FCF4F71182"
      },
      {
        "value": 7,
        "text": "Slippery: Spell rapidly fades; caster has only 2 rounds to finish casting successfully.",
        "sourceHash": "7F29D0201D1E41065B370720AA2E86D847CD28E3E652150C9C38F0D0A6473122"
      },
      {
        "value": 8,
        "text": "Demanding: Immediately fails if you become distracted during casting.",
        "sourceHash": "5E992DA7FB3CD95712D0BC30C1C6519A12A1F72AEEC2423BBB206A62820EDCBD"
      },
      {
        "value": 9,
        "text": "Fickle: When determining random effects, roll twice and always use the lower result.",
        "sourceHash": "7DA093DF273C1E74E92A08D660573DD71031A2BDEE25E54939093C15549F85D2"
      },
      {
        "value": 10,
        "text": "Maddening: Spell whispers chaotic truths, inflicting one Stress to the caster.",
        "sourceHash": "E75C16B5807E76DA09383C144E7DA5A409D69DD51DFD49F3082EAA857B741AEB"
      }
    ],
    "Miracle Trials": [
      {
        "value": 1,
        "text": "Mental Endurance: Miracle strains the Devotee's mind, inflicting one Stress.",
        "sourceHash": "F7B828CE2F88CA9A5195935200864C156D8775322CA66E9D6816A0768B25F6BE"
      },
      {
        "value": 2,
        "text": "Terrible Vision: A terrible glimpse of divine truth, inflicting one Blind to the Devotee.",
        "sourceHash": "E47C1691AD268B1EC2A3A315596C975D10DFB4F19BCDDD8AAD2E7BB09B8203F1"
      },
      {
        "value": 3,
        "text": "Life Drain: Drains vital essence from the Devotee, inflicting one Fatigue.",
        "sourceHash": "DDDF67595D8311C0CE7F42D5E32886A1CA7DCB2CD1744D0744ADEF0CD5494544"
      },
      {
        "value": 4,
        "text": "Prayer Needed: Requires 10 minutes of uninterrupted prayer before each use.",
        "sourceHash": "3D2F1F478652731508D99B4128312A5890371AFBD19DCC2E8F73D53E6BDD0564"
      },
      {
        "value": 5,
        "text": "Dark Touch: Touched by shadow, inflicting one Corruption upon use.",
        "sourceHash": "3B2325E82B8D5ACEB611E5FCB7B95A106CE3F7B93247E8526C82BB2154ADB917"
      },
      {
        "value": 6,
        "text": "Forceful Blast: Devotee hurled d6×5ft backward after use.",
        "sourceHash": "7954A4CACE906CC5C36BF37A58A9ECDC0C5AA8DFB2E4180431035F8AA8DE1D93"
      },
      {
        "value": 7,
        "text": "Sacrifice: Consumes 20s of divine materials with every use.",
        "sourceHash": "C3D9012E7AF29601FA1314CEC487CC0B741FF3EF16D2D3618BE83BB217C9C981"
      },
      {
        "value": 8,
        "text": "Cursed: Miracle increases any Divine Wrath severity by one step.",
        "sourceHash": "F90BB369D93955D0D01AB64B3D3A4F9DDD7B9C29226F19D50F25CA1BF34F5861"
      },
      {
        "value": 9,
        "text": "Riddling: Miracle demands intricate focus, requiring two rounds per Casting Check.",
        "sourceHash": "1B2709F399F684F4104CCBE7545CD460446601E040CF95C3081DF1BD5BB811E6"
      },
      {
        "value": 10,
        "text": "Divine Challenge: Miracle fails if the Devotee becomes distracted during casting.",
        "sourceHash": "D59BD54268FAB122694D89876B1D81214EBF2855A4EB9F5CD49C2978871D0E30"
      }
    ]
  },
  "spontaneous": {
    "Crosswind, Blue Wind": [
      {
        "value": 0,
        "text": "The wind gusts lightly around you, letting you sense shifts in direction and speed.",
        "sourceHash": "B3B78ED2873DB0E81BFF6328D30D494E318F17953B51060FB8AD9CEBEE101EAA"
      },
      {
        "value": 5,
        "text": "Manipulate the weather, creating small changes such as a breeze or cooling the air.",
        "sourceHash": "BA11773ADA5D2AAF952561DC58BEB33F935FA0DCCF0C4DDC99775940553E1F72"
      },
      {
        "value": 10,
        "text": "Summon a small storm or gust of wind strong enough to rattle windows or scatter objects.",
        "sourceHash": "8A4C3D7D990BCFE517341AEA214465AA7BCAFA43FC234E84A2BC0B4A53365B23"
      },
      {
        "value": 15,
        "text": "Influence the fate of someone nearby, tilting their fortune for good or ill in minor ways.",
        "sourceHash": "8E8E186BDC211388DBA8ADD2106BC17A0D2E4BB21CDC3D221A8D45DE42100467"
      },
      {
        "value": 20,
        "text": "Create powerful localized winds capable of knocking people down or hurling objects",
        "sourceHash": "6542431ABB7257C3F7AB5C2704959A9F59FA5FA3692AF09A055B3DE2BE2757EC"
      },
      {
        "value": 25,
        "text": "Summon a vortex that affects a medium-sized area, damaging structures and displacing enemies.",
        "sourceHash": "AB4182E10BD7E6F8D5918BC740A0ABA19C3F1F1DA5591F9F8121B01ACA75F4A5"
      },
      {
        "value": 30,
        "text": "Command the weather in a large area, creating storms, heavy rain, or lightning strikes at will.",
        "sourceHash": "19FE8C345878EABE20A4B92702C5D56B55AC48F1810C5FD4B2BC1873F6572598"
      },
      {
        "value": 35,
        "text": "Bend fate to alter significant events, such as ensuring a critical success or failure.",
        "sourceHash": "6C80BAB55085638A5F0D1A948814081D3231B49948E34306EA1832114331F3FE"
      },
      {
        "value": 40,
        "text": "Summon a massive storm system that can devastate a region or battlefield.",
        "sourceHash": "940F375F0EEDE32A055482BE086D9F4C594CCFD7DC87EB0B22ECC7565915DC36"
      },
      {
        "value": 45,
        "text": "Shape reality by manipulating wind and fate together, such as reversing a tornado’s path or ensuring an army’s collapse due to bad luck.",
        "sourceHash": "9D0146389863E61F250FB76C514D4BFB19BAC390FBF330B054BB5EA13EE02E64"
      },
      {
        "value": 50,
        "text": "Command the winds across a continent, bending storms, altering destinies, or even lifting entire cities into the air.",
        "sourceHash": "CBF68A06990B3EFFB669738332CC5625FE124DB44D6815ED93FAABFE4F2FE641"
      }
    ],
    "Howler, Brown Wind": [
      {
        "value": 0,
        "text": "The wind whispers faintly through the trees, allowing you to sense nearby animals.",
        "sourceHash": "681C1216057FA7677F8031C089F0DC7D38E54F7F37F729D65A2CCB7304D94619"
      },
      {
        "value": 5,
        "text": "Summon a single small wild animal, such as a mouse, sparrow, or squirrel, to assist you.",
        "sourceHash": "0C6C0CCAABB335D267E90EF616E0D29249921FFD9D971E75B2BEB69F8436E94C"
      },
      {
        "value": 10,
        "text": "Communicate with and understand the thoughts of nearby animals, establishing a connection with their instincts.",
        "sourceHash": "DE563DDE46C2D5695CB03D7BF67EB9674F3930B8C3C161D11D80650C82151B01"
      },
      {
        "value": 15,
        "text": "Summon and briefly control a small pack of wild animals, such as rats or a flock of crows.",
        "sourceHash": "6455A1A21763D470D721C9D24DCF394FD662506CD402A4C8AC5D7FBF4C822BDD"
      },
      {
        "value": 20,
        "text": "Transform into a common wild animal, such as a bear, wolf, or eagle.",
        "sourceHash": "B20981570F5D106C0B9B55F7B35196EFAA0B2EB02A86F5D315F5C995811500B8"
      },
      {
        "value": 25,
        "text": "Summon and command a large group of animals, such as a herd of deer, swarm of insects, or pack of wolves.",
        "sourceHash": "B53607D13BBEC4F5149F11B64DD079E39E0312F4E561E519CE544029240E560E"
      },
      {
        "value": 30,
        "text": "Dominate a wide area, controlling all natural beasts within it, bending them to your will.",
        "sourceHash": "E9C79618BC67345026F32EB8D4BD425DE453DA6C08995806DEC158963DCB8AF7"
      },
      {
        "value": 35,
        "text": "Transform into a mythical or legendary beast, such as a griffin, chimera, or dire wolf.",
        "sourceHash": "6EEDD48E1C8A13242774662406192662FE5218206322FC30F1491E780162F026"
      },
      {
        "value": 40,
        "text": "Summon and control an entire ecosystem of wild creatures, causing nature itself to rise up in your defense or to destroy your enemies.",
        "sourceHash": "DA11D8F04317BED252FD874CD8ED8AAB614CE5D7D380624C7D00411DB1764022"
      },
      {
        "value": 45,
        "text": "Awaken and command all wild creatures within a large region, bending them to your will.",
        "sourceHash": "192F27C167DFE9F2272B04C41D764BC782575B2BE71B397E597B77368D0AB798"
      },
      {
        "value": 50,
        "text": "Command all of the wilds and its creatures, creating new forms of life or molding beasts to suit your vision of nature’s primal power.",
        "sourceHash": "F5C61F9FCF6A8EFCDEC8A9F19D40A21259D2133962F742D33443B1F9BBE0955C"
      }
    ],
    "Cairn, Yellow Wind": [
      {
        "value": 0,
        "text": "Sense nearby stone, worked earth, buried remains, unstable ground, or carved marks.",
        "sourceHash": "FC581B36725BB78040F7C7587ECD12FDA078CBF8A4DFCF2B3B12936B817AED34"
      },
      {
        "value": 5,
        "text": "Shift loose dirt, dust, clay, or stones enough to mark a path, reveal a seam, or cover tracks.",
        "sourceHash": "FBDDAFA61B5CB704605D6AB4A067CC3BB6ACF67FCCF26AAD87EA4C6CADF5BC02"
      },
      {
        "value": 10,
        "text": "Shape clay, packed earth, or loose stone into a tool, step, seal, marker, or simple carving.",
        "sourceHash": "285C82CE9C845F05D339EA14FB980013CF357C38160B5C980B908FD70E74F719"
      },
      {
        "value": 15,
        "text": "Wake deep memory in stonework, worked earth, or buried remains, asking what it holds or what last changed it.",
        "sourceHash": "F000B4BAF337AD5666337D45768BC51F7A89A2B9DE6F15B726B78D67B3598C01"
      },
      {
        "value": 20,
        "text": "Sense movement through the ground, harden flesh like stone, or make carved marks briefly stir with old Will.",
        "sourceHash": "92F974FD075BC49C051EE265F7A1AE474EA7ACFB6D7773EFDA16C80DD58969A3"
      },
      {
        "value": 25,
        "text": "Mold a section of stone, packed earth, masonry, or raw mineral like wet clay.",
        "sourceHash": "AAF9F19A6075F88273962789C9C94A80D12C40CED39DB7DE96ECDE7351C4C9C5"
      },
      {
        "value": 30,
        "text": "Raise a cairn, wall, pit, bridge, stone hand, grave-marker, or simple shelter from earth.",
        "sourceHash": "EB7BAE2B906C0ADD0BA9846E934148DACD4BF9BBB134021A6E2DD7FC8C9FE781"
      },
      {
        "value": 35,
        "text": "Bury, pin, crush, trap, or partly petrify a target under earth and stone.",
        "sourceHash": "0AC730F1C797E02EB5A587F27D7E9594E8FF6B3A83AF5A5A40793B5D30EFD4FD"
      },
      {
        "value": 40,
        "text": "Reshape a battlefield with trenches, ridges, sinkholes, stone barriers, caves, or cairns.",
        "sourceHash": "55372561669B58D59136F7EB42A5F2F70C6892CFD25BD1D0CE7809685F300B36"
      },
      {
        "value": 45,
        "text": "Wake the deep memory of a region, exposing old roads, graves, ruins, fossils, tunnels, broken vows, and buried crimes.",
        "sourceHash": "D49427906C5CE171FD862ED8EA64307D828B253BF4C8B9B638D6777E4D85E147"
      },
      {
        "value": 50,
        "text": "Command the deep earth, raising hills, swallowing settlements, sealing valleys, or making the land remember every buried thing.",
        "sourceHash": "0286E9FA4D458EC8FBD4DFE4FBDF98D3547C8B388A4475D087B37F91D2E7F5BA"
      }
    ],
    "Briar, Green Wind": [
      {
        "value": 0,
        "text": "Sense the presence and vitality of nearby plants or animals, understanding their health and age.",
        "sourceHash": "BE457B5ACBCE243644B8BC74824321B47DC865674A6A79F5AD1C4C4E7C9EBDBF"
      },
      {
        "value": 5,
        "text": "Cause moss or ivy to rapidly grow, covering an object or wall to obscure it or make it slippery.",
        "sourceHash": "09CE9ACD61909F23A6AB028FF89AA368919DF4E623772D3C4C4CEEB6B72F7926"
      },
      {
        "value": 10,
        "text": "Mend a minor wound or broken item (e.g., fixing a cracked bowl or closing a small gash).",
        "sourceHash": "88AE0189EBAABBDB1CE064FFE46CAFE6F7B9969327EBDEE4E4DC1C51BC7C7804"
      },
      {
        "value": 15,
        "text": "Summon a swarm of insects, such as bees or fireflies, to distract or illuminate an area.",
        "sourceHash": "6FA4AFB95628941E6B854C523F807EB6D8926A2B9858B1880E43C63593B6299C"
      },
      {
        "value": 20,
        "text": "Transform part of your body into plant material, giving it enhanced strength, reach, or defensive properties",
        "sourceHash": "4917BB7A33F3E30BA8792C3BEF37097395D1B7C4BC8B7F871D5FEB431E0D6728"
      },
      {
        "value": 25,
        "text": "Purify water, soil, or air in a medium area, removing toxins or corruptive influences.",
        "sourceHash": "E151754709BB4A5EA43270119C3B3EC8137612377D536B8940BDE867A37E4E74"
      },
      {
        "value": 30,
        "text": "Create a sudden burst of life, such as trees erupting from the ground.",
        "sourceHash": "234C5BC41DDEB039B26346438647B7EB76664941DD6CECDA8F9C6FBFFB841681"
      },
      {
        "value": 35,
        "text": "Summon a natural construct, such as a treefolk, a massive flytrap, or a shifting mass of vines.",
        "sourceHash": "C858CA612849F069A6855415A584B579605CB6699DDF4A1E6BC1DB51721A2DCD"
      },
      {
        "value": 40,
        "text": "Reshape a landscape, transforming a barren field into a lush forest, or diverting rivers to flood or irrigate areas.",
        "sourceHash": "DC1DDC383D8ED4AF1E5003CD44A33555050EB86AEE5B2A7BD63FCF5232AFBE64"
      },
      {
        "value": 45,
        "text": "Revitalize all living beings in a vast area to perfect health, curing disease, regrowing limbs, and granting sight to the blind.",
        "sourceHash": "3F3E152C4B835917DD6678ACA26A89B41E26D0B156D1AC3FBECAC476EE2DF7D2"
      },
      {
        "value": 50,
        "text": "Bring a region to life under your will, awakening ancient forests, or commanding entire ecosystems to grow or act as one.",
        "sourceHash": "B7DE86BBE45DB4190BA42FC12AAACFB06782C6E71A98FA888EB3F2BA1F17E983"
      }
    ],
    "Murk, Gray Wind": [
      {
        "value": 0,
        "text": "Sense the presence and movement of shadows or detect lingering emotions in the area.",
        "sourceHash": "7264F37E70F8EC3248027F44BCE5E2880F8980A5AA09C8FE1DEA3652C0437B93"
      },
      {
        "value": 5,
        "text": "Create a small, subtle illusion, such as a shadowy shape or a subtle sound.",
        "sourceHash": "24A8E5857D97E64B29191E1F6A4EDB462AE697F40A3F8392230F683A71480864"
      },
      {
        "value": 10,
        "text": "Cloak yourself in flickering shadows, muffling your sounds and making you harder to notice.",
        "sourceHash": "50F6ABC77C2550552B69024D38C4C840F7295C990DB1F1897BFA5B4CD4AC4DEB"
      },
      {
        "value": 15,
        "text": "Implant a fleeting suggestion or thought into someone’s mind, such as urging them to investigate something or just leave.",
        "sourceHash": "F3007B89B2D40045E647E6B387E95464A0449958C66C9CFA883E4B73C58801A1"
      },
      {
        "value": 20,
        "text": "Animate a nearby shadow, causing it to move and act independently, such as grappling someone or interacting with objects.",
        "sourceHash": "9183BB6A2F4AC2C9FEC8F7F0A57BBB6169B2C5026FEB35D1AEC4368F7128EF27"
      },
      {
        "value": 25,
        "text": "Project an illusion into multiple minds, such as making them believe they’re at a grand ball.",
        "sourceHash": "2FC45B8DA1859DBBF7EC49E5DE065C1ECDF3EA78C320D55DBA775A3E739904AD"
      },
      {
        "value": 30,
        "text": "Create a large, mobile illusion, such as an illusory building, or a stalking beast.",
        "sourceHash": "338CC6C5A4B1F64C857C7F2CDDF669C70A60B46731D4367500F7475C67687E2F"
      },
      {
        "value": 35,
        "text": "Trap a creature in a waking nightmare, causing them to only perceive terrifying visions.",
        "sourceHash": "B146709F637BB5666BE32B4F298B80713A017F39E9CE9FAE5CBE545BA6D1F87E"
      },
      {
        "value": 40,
        "text": "Command shadows to envelop an area, giving you full control of all sights and sounds within.",
        "sourceHash": "79A2EF80DE83E5016221D51AB6730530F66058AE48F982A44B32B6F62FB705FB"
      },
      {
        "value": 45,
        "text": "Rewrite memories of an entire town or district.",
        "sourceHash": "7CD8E825F4BDC18B0D47E48971E5E6BDC3357F0B470DBB08C2DB5894EE89EC43"
      },
      {
        "value": 50,
        "text": "Merge shadow and reality, creating immense illusions that can physically affect the world, such as summoning massive, semi-real dragons.",
        "sourceHash": "B7617A7FF2DF7D5088605D05E6D8F05B53CDA6B046C9D3880334C4BCC32D442E"
      }
    ],
    "Toll, Purple Wind": [
      {
        "value": 0,
        "text": "Sense faint traces of mortality or decay in the area, such as identifying deaths or failing items.",
        "sourceHash": "852BAA16E9137C0643299F31C18782AD8E95B199831041CF9E65CC1404D11DAF"
      },
      {
        "value": 5,
        "text": "Instill a creeping awareness of time’s passage in a single target, instilling existential unease.",
        "sourceHash": "C6FE46FB8CF934AAC3C7C41E03FACF50164DDBD69A71FC51981836DDBFB0543C"
      },
      {
        "value": 10,
        "text": "Cause an object to show signs of wear or age, such as rusting a blade or cracking a stone.",
        "sourceHash": "36E8E7D66BD14869D6789AD677D4B60D24FCA0616B3081812445D58D91FEA55D"
      },
      {
        "value": 15,
        "text": "Reach beyond the veil to speak with a nearby spirit, asking it a question or final thoughts.",
        "sourceHash": "CFAA4B1C6136289B336A96866F7A746D0ECAB4BAC706AE1544ABA01A53642450"
      },
      {
        "value": 20,
        "text": "Manipulate time for a single object or creature, causing it to slowly fall or quickly run.",
        "sourceHash": "C0A35AC42655C92263F1622E5EEEB6CCA20A0C374B783534FA74C03B573A703A"
      },
      {
        "value": 25,
        "text": "Create a ripple in time, allowing you to rewind a single action by a few moments.",
        "sourceHash": "2D79614E247C234F6F7AF71FE8BED8F0ABB8BED20C63C188BEE93F9D254BF4A2"
      },
      {
        "value": 30,
        "text": "Erode an object or creature, reducing walls to crumbling dust or decay someone to bones.",
        "sourceHash": "C9663170E84868173C6DE08CFFE50E7F8479BE63D3C5ABA33B006BD1F43C3492"
      },
      {
        "value": 35,
        "text": "Slow or hasten the flow of time in a localized area, making everything within it moving unnaturally fast or excruciatingly slow.",
        "sourceHash": "777A3168CBA38CADF206A1A102DCD90BB437E3A6B825A347066738EA4AE08EF6"
      },
      {
        "value": 40,
        "text": "Summon a host of spirits forcing them to reveal lost knowledge, fight for you or haunt an area.",
        "sourceHash": "CE3512AD6C55B9C6F7AB94D823F9046FAC6BE964396D8D261B2E74E0BD854B98"
      },
      {
        "value": 45,
        "text": "Halt time within a small area for a brief moment, freezing all movement and actions except your own.",
        "sourceHash": "2F0A2F25D53DD42B09120D3900BFC4073D37205B582DC38D7E1D78ADE368ABE3"
      },
      {
        "value": 50,
        "text": "Command the entire flow of time and death within a region, aging cities into ruins or rewinding catastrophic events.",
        "sourceHash": "8E74CC6A3CCA95DD43E151A58B411ED02CE063A78EC266CBE665B7C4C0CD086A"
      }
    ],
    "Brand, Red Wind": [
      {
        "value": 0,
        "text": "Sense the intensity of heat sources or detect emotions such as anger, or love.",
        "sourceHash": "70E792158871580E9BEBA8638B55C415D82DC2E8BFF68BD17671A784D33C91A0"
      },
      {
        "value": 5,
        "text": "Summon a small flame in your hand, enough to light a campfire or torch.",
        "sourceHash": "B005053F8D5FEC9F1D6B99106D04B85FAD0FB1E929B64830B5E94B4A13607164"
      },
      {
        "value": 10,
        "text": "Ignite an object with a touch, such as setting fire to a cart or causing metal to glow red-hot.",
        "sourceHash": "C4C437188CA2F07FBBD534A6EAD45F3825CCFFAA6CD0FB5267062E34930DBF5D"
      },
      {
        "value": 15,
        "text": "Stoke the emotions of a single target, filling them with courage, rage, or unbridled desire.",
        "sourceHash": "9545565FDE5F7957FD22D6CD129A41607F727DA4C91F5FFBD1A7E9BBEF899AC8"
      },
      {
        "value": 20,
        "text": "Summon a whip-like tendril of flame, allowing you to lash out at range.",
        "sourceHash": "FA7B40678C13674B4510A7331AF8C6EA28C6D4002A5068215095ED7A6CAD007B"
      },
      {
        "value": 25,
        "text": "Release a controlled explosion, causing a burst of flame in a medium area.",
        "sourceHash": "97D3F150F55244CBD8A03D41544639A0BBC87DB5B8C441925AB54382313C0067"
      },
      {
        "value": 30,
        "text": "Command fire in a large area, shaping it into a fiery wall or advancing wave of flame.",
        "sourceHash": "CC2D59549B2B81D5D9EE4136E8CFF1E5D962928598E6C2F6448C26897043D34F"
      },
      {
        "value": 35,
        "text": "Ignite the passions of a group, inspiring a riot, driving a crowd to frenzy, or overwhelming enemies with despair or rage.",
        "sourceHash": "BF6DAE5DEA4544E3AF705C99D871A830398A359522E932BBDFB648EE23C05262"
      },
      {
        "value": 40,
        "text": "Summon a massive elemental of flame or create fire that behaves unnaturally, like underwater.",
        "sourceHash": "A08AC4299FD5001CA69AD7B3EBDEAA42573889B7E411B9344033808721250108"
      },
      {
        "value": 45,
        "text": "Take control of all fire in a great area, shaping it into walls, weapons, extinguishing it, causing explosions or moving it a far distance.",
        "sourceHash": "179B30A72874E2178C909C7EFA1A2067EF866B29AFBFF8BCE1D6E494AC58B1C9"
      },
      {
        "value": 50,
        "text": "Bend fire in a region to your will, melting armies, reducing cities to ash or force flames to freeze, or burn memories instead of matter.",
        "sourceHash": "3BC9FBF3FDCCEB7F314529AE24F54763F35D3E14A7D3F2FAEB1B2B43AA68C862"
      }
    ],
    "Lye, White Wind": [
      {
        "value": 0,
        "text": "Sense the presence and purity of light and the level of taint in the area.",
        "sourceHash": "D6A04DEEB863942CA4BB27C65F57E42AE69643E71BE2245A5A60449C20D2A0A2"
      },
      {
        "value": 5,
        "text": "Create a small, steady orb of light that hovers near you, bright enough to illuminate a room.",
        "sourceHash": "50AA579DF03FD29DA98044F9B1A2014C145F695D22E2504E95D824A5E405EB75"
      },
      {
        "value": 10,
        "text": "Infuse an object with radiance, such as creating holy water that harms undead or anointed weapons that glow faintly.",
        "sourceHash": "065EA35DDA6069BD5EB608DE085E46A8FCE6146B2143EA8338B38B120BBBAFA3"
      },
      {
        "value": 15,
        "text": "Create a floating shield of blinding light, protection and dazzling those who strike it.",
        "sourceHash": "FE1B685EAA4A5CE872166C42BCCB79B6FD2D1EB041B2D103018556DCC63CC954"
      },
      {
        "value": 20,
        "text": "Banish possession from a person, object, or area, routing hidden demons or undead.",
        "sourceHash": "C1307E724EDF256F26CD3F368120284E511CFFF31DD33E5004B998D76B2311E4"
      },
      {
        "value": 25,
        "text": "Release a radiant burst of light that blinds foes, reveals hidden creatures, or disrupts illusions.",
        "sourceHash": "E876F8D7EAA75035DB50E5366B53D3FB2191E769B1B83311BBC054FDAC94967D"
      },
      {
        "value": 30,
        "text": "Surround yourself and allies with an aura of protective and fearless radiance.",
        "sourceHash": "8BAE2E4C48AAD35C0D3453017691467A63DB7843591AC70937E0ECF3E4AF55C7"
      },
      {
        "value": 35,
        "text": "Call down a pillar of burning light to smite enemies and cleanse an area.",
        "sourceHash": "85513A73FF275CB580CCDA7138709AD4E3423F1B1AB71F6C13878C5F353C3D88"
      },
      {
        "value": 40,
        "text": "Manifest a crystalline construct of living light to guide you or smite enemies.",
        "sourceHash": "5487D8F2627A936DCF32ED6E8340D87A1235C719C520245F221AE2E1215CE0B2"
      },
      {
        "value": 45,
        "text": "Banish all corruption or dark influences from a region, rending lodestone inert, sealing off shadowy realms or exorcising entire towns.",
        "sourceHash": "2B0ED620DF6B289A347AF9414A3EF22009105DD230E3274CBF3B2E7D6603EEE0"
      },
      {
        "value": 50,
        "text": "Command a colossal wave of horrific light, turning battlefields barren, minds blank, demons into mortals, and cities forever in awe.",
        "sourceHash": "A7C2088105748E7147E946B72B533462A3196933C8B43F4880B8C8385C1AD795"
      }
    ],
    "Miasma, Foul Winds": [
      {
        "value": 0,
        "text": "Sense corruption in the area, detecting tainted winds, poisoned water, or diseased plants.",
        "sourceHash": "556847F928E61202AED8123D15D665A9199B65FA665B2AA836FA8D3CF5AD290F"
      },
      {
        "value": 5,
        "text": "Summon a faint, corrupted breeze that carries unsettling whispers, foul odors.",
        "sourceHash": "E4C8F067B8B92A68F26ACE8A95CF93ADC3767F0D7DC8C08F2900587C383B8D65"
      },
      {
        "value": 10,
        "text": "Rot and corrupt a small area, causing plants to ooze toxic sap, or water to turn poisonous.",
        "sourceHash": "AACE103A777867DFC05C1D8ACC9DFF5F8B1028BF8FF202559A864E298929F980"
      },
      {
        "value": 15,
        "text": "Corrupt and empower an object, such as a sword that drips acid or a doll that hunts.",
        "sourceHash": "2A10EA1CFEF34C0CC4B8E40BF9600737B6D136904406A79056599543B8BDEDD8"
      },
      {
        "value": 20,
        "text": "Summon a twisted and corrupted version of a creature, such as a wolf too long with extra legs.",
        "sourceHash": "BA1F8DE4B1EC6CC1F435E564EB784140E5ACC9446DC50899DC5C6667ED6A8694"
      },
      {
        "value": 25,
        "text": "Unleash a violent vortex of corrupted wind in a medium area.",
        "sourceHash": "0EC131EF9513A7E609AD03CE40D7FF37CDF515A00D60568FC73CE66A6061E53D"
      },
      {
        "value": 30,
        "text": "Infect a creature with a grotesque mutation, leaving them a writhing mass of pain.",
        "sourceHash": "A671E272EA7CFEFEDE16E36FCCE6E5FED16798499ED11E147F9502F74AA26C82"
      },
      {
        "value": 35,
        "text": "Summon a massive, corrupted version of a mythical beast, such as a hydra with rotting heads or a phoenix that burns with toxic fire.",
        "sourceHash": "6D625B5FD1C0088494005F7E13314E3E83385B9F9EFE035DCDC6E9985E3F25B0"
      },
      {
        "value": 40,
        "text": "Corrupt an entire ecosystem, turning trees into grasping horrors, water into poison, and animals into mindless, hostile creatures.",
        "sourceHash": "08250DDBE0D154BA3531CC79DB7FA8523CFD9C3C2491272873A9CA1E1D77AA8E"
      },
      {
        "value": 45,
        "text": "Warp an entire region with Foul Winds, creating nightmarish landscapes where buildings melt and the skies burn.",
        "sourceHash": "87C5148050AFF6B90537B74EF86BD58FB526CAD1923D3BA636B3E3AA7051FA40"
      },
      {
        "value": 50,
        "text": "Command the full power of the Foul Winds, and become Death, the Destroyer of Worlds.",
        "sourceHash": "8EC5E21A12FF39ED5FDC66268410B6F6FE35A2405CFB7CD1602B13BAFB92F149"
      }
    ],
    "Aether, First Winds": [
      {
        "value": 0,
        "text": "Feel the balance of the Winds around you, intuitively sensing their intensity.",
        "sourceHash": "9684AEAEF740FAF63E9F469C1FEC12ED952E590A9E8B1DA81C20D1DDCD8CF770"
      },
      {
        "value": 5,
        "text": "Adjust a natural phenomenon, such as calming a rain storm or intensifying a breeze.",
        "sourceHash": "BE9AF929870CABC839CBE7FE9673AADC16C8A35BC91F781736B6FC8F1A04F8AA"
      },
      {
        "value": 10,
        "text": "Create a perfect microclimate in a small area, such as a circle of warmth in freezing weather.",
        "sourceHash": "1353E80B315E3FDC7E1613928A2FDB60FC231F09391195A62B5A93F5F35C9462"
      },
      {
        "value": 15,
        "text": "Bind a single Wicked Wind into an object, such as a sword with fire or a cloak with shadow.",
        "sourceHash": "D98282635B85CB69A0A530A2559936030C86A54B69BCF00C161477B73B188AE9"
      },
      {
        "value": 20,
        "text": "Summon an ephemeral made from harmonized Winds, such as a shadowy wolf, or a water horse.",
        "sourceHash": "C3D29D773094F4D971B2168BF2289ECB3A5FE6882EB2D1FF96AAF148DE1CA600"
      },
      {
        "value": 25,
        "text": "Control nearby magick, nullifying a magickal effect or amplifying it to chaotic extremes.",
        "sourceHash": "3DA47037389C0AA10AADA4FCEB2F85BDD8102A4692AB7012ECE4CB0823181072"
      },
      {
        "value": 30,
        "text": "Unleash a storm of converging elements-such as ice shards spinning in fire or lightning bolts crackling through shadow.",
        "sourceHash": "D9272C72052C02A4A1EA1B6609D05F2AD7F2413D7B984076F0082CF18558C2AC"
      },
      {
        "value": 35,
        "text": "Reshape the terrain around you, altering its physical properties-for example, raising hills, creating rivers, or opening temporary pathways.",
        "sourceHash": "354F32AEF701C2FCC648D8C0CB92AFAEFD9D37FBCE19252950F099A100E3962A"
      },
      {
        "value": 40,
        "text": "Summon a construct of perfection, such as a crystalline being of light or an arcane colossus.",
        "sourceHash": "9FC50F910B66312E468B0B21C61084483516FC50BBF7E592D57F82E4327FDD7E"
      },
      {
        "value": 45,
        "text": "Rewrite the rules of a region with the First Winds, altering gravity, stopping time, or merging the elements into a surreal landscape.",
        "sourceHash": "C5408096EB0A9E49B7C33BF6F2778F5070E2BA01C75A710F14FCAC8CD741A03D"
      },
      {
        "value": 50,
        "text": "Merge completely with the First Winds, gaining ultimate control over creation, destruction, and the laws of reality itself.",
        "sourceHash": "264215F3B74EEB5DAF15CC00651EF4BEDA71F9327A0569AAA90D29A1253605AE"
      }
    ],
    "Bygorr": [
      {
        "value": 0,
        "text": "Sense nearby animals and subtle changes in the environment, the Office of predators.",
        "sourceHash": "1F0EDBC20ECB5D3863C1D82D8F19AADB303EE9388C2466B6578E1B0BE0EB1CDD"
      },
      {
        "value": 5,
        "text": "Borrow a sense from a wild creature, such as the eyesight of a hawk or the keen nose of a wolf.",
        "sourceHash": "45446AAC55AB37371449C6660BB30AB1142EBAA67DEDFCFBBF49EC0E6A4BAE96"
      },
      {
        "value": 10,
        "text": "Leap or climb like a predator, scaling trees, cliffs, or walls with unnatural ease.",
        "sourceHash": "048EBCC0548FCFFD6D2BAA0C4C3DE93D794C8B85C9C96B92E1004996C878FC2B"
      },
      {
        "value": 15,
        "text": "Coat a weapon or some ammo with a spectral toxin, harming or hindering those struck.",
        "sourceHash": "C2957D8FFAFAD09EF5DAA9759BB5CECD8CB4D57788EE05E2F4718C8D5CB0936B"
      },
      {
        "value": 20,
        "text": "Communicate with an animal or swarm, sending them to scout, track, distract, or harass.",
        "sourceHash": "C219A7AB87ECDF372546988B1EF4E6601923DFEA383B8E6DD301D16D07BC7BFC"
      },
      {
        "value": 25,
        "text": "Summon a vicious animal, such as a gray wolf, bear, or large falcon, to guide or fight for you.",
        "sourceHash": "6C144AB29B8EAC993BC3A901606AE6C9BA39F69BB69438EB659C8D675810A2BF"
      },
      {
        "value": 30,
        "text": "Call upon Bygorr’s favor to heal yourself or an ally by drawing strength from the wild around you, mending wounds and restoring vitality.",
        "sourceHash": "10020B960960ECC3F45CE4539A5FEF6A779542D9A547EB1471DA530D9E002109"
      },
      {
        "value": 35,
        "text": "Summon a large stampede of wild animals (e.g., deer, boars, ravens, or snakes).",
        "sourceHash": "F9B88FEE699D2B6BB6364E61FB64E9359B203076199B822A83DDF2BA8A708CEA"
      },
      {
        "value": 40,
        "text": "Command the wild itself causing trees to entangle enemies, rivers to reroute, winds to scatter your foes or rock to crush them.",
        "sourceHash": "2F917C0EB65720A47B974C2FD68293D16A5CD49EF53C78CAEABAC7F011DDA627"
      },
      {
        "value": 45,
        "text": "Unleash Bygorr’s wrath-a massive storm that combines howling winds, lashing rain, and striking lightning to devastate a battlefield.",
        "sourceHash": "C6DA540D101C430045C85E7509B82F921246770C63C6FB653EF727348105FE29"
      },
      {
        "value": 50,
        "text": "Become an Avatar of the Hunt, gaining godlike mastery over the wilds- hunt any foe, dominate all beasts, and reshape the wild to your will.",
        "sourceHash": "7A3620CA7ACACAC0A44E63A4765B6A4F47719ABED18B0908CC7126E48BDF7035"
      }
    ],
    "Corvis": [
      {
        "value": 0,
        "text": "Sense the flow of luck in your surroundings, detecting opportunities or danger.",
        "sourceHash": "06B2CF7D795CB09AAB426F4A4BDFB30B834E74E754D84EDB4D8DB8226CC36EBB"
      },
      {
        "value": 5,
        "text": "Flicker out of attention for a moment, causing someone nearby to lose track of you.",
        "sourceHash": "775E0C2C7899EBFF2EE395A38C1F43B3A28D92CD07653DD4B4E545EF6E05B85D"
      },
      {
        "value": 10,
        "text": "Plant a seed of doubt in someone’s mind, making them second-guess their next action.",
        "sourceHash": "C232668F65A6B276257FFEF95E9AEF5B317306B258E8090ACE2BF56D1F8D1D3F"
      },
      {
        "value": 15,
        "text": "Tip the scales of chance, such as causing a die to roll favorably or a lockpick to click.",
        "sourceHash": "E0F748220B3F07DE4C4C02F08DF934996751FD9A02D81FA98376B3722070FDAB"
      },
      {
        "value": 20,
        "text": "Curse a single target, causing them to stumble, miss their attacks, or drop something crucial.",
        "sourceHash": "20E33B62EADB2F8EE118C9C80D5E9B417AD100D5B1F682D27C4272E3160D7357"
      },
      {
        "value": 25,
        "text": "Steal someone’s good fortune, granting you a stroke of luck while transferring them bad luck.",
        "sourceHash": "67EF8F8689A5EF69548A22D204337B2692C88A22306784166A206AEDFA4D6D3D"
      },
      {
        "value": 30,
        "text": "Summon an ethereal “shadow double” to assist you in subtle manipulations, such as stealing, planting items, or picking locks.",
        "sourceHash": "0E0A9A501266A370E8C920920ED546E98584B42F171F5A47658B46A4DF9F9962"
      },
      {
        "value": 35,
        "text": "Manipulate the perception of everyone in a large area, causing confusion or diverting attention away from a critical location or event.",
        "sourceHash": "19C286DB1EF94751EB590DC19CC70505EFC380D24410816EEE847C84DF15F4E7"
      },
      {
        "value": 40,
        "text": "Twist fate itself, forcing all nearby enemies to critically fail, or allies critically succeed.",
        "sourceHash": "ABA4BC69007A30949A11FC99E9238E095F37B75E9AEC1288F4DC71BB96D95BCE"
      },
      {
        "value": 45,
        "text": "Summon Corvis’ storm of chaos-a tide of improbable events (e.g., collapsing buildings, exploding mills) causing havoc across a region.",
        "sourceHash": "AD685D37E7CC16E27E7659EDC3E681D5E74479B4AA9FEA7D129BA869B47772EB"
      },
      {
        "value": 50,
        "text": "Become the Avatar of Luck, granting you complete control over probabilities, and illusion-nothing occurs without your consent.",
        "sourceHash": "28DF619383741479B79D6E6C7A9600524AB7D8AA57CE227767226CA83F2B0423"
      }
    ],
    "Dominus": [
      {
        "value": 0,
        "text": "Sense the balance of order and chaos in the area, discerning unrest, or corruption.",
        "sourceHash": "9881EBEF183744A42DEC85D8FD57C457F75434C011EB00F1D54E13D17AC0AE6D"
      },
      {
        "value": 5,
        "text": "Speak with a commanding tone, forcing a single creature to hesitate, or lose focus briefly.",
        "sourceHash": "F517EC4AAA97F454DC11DF46F15CE62FC562A1BC73DEB324A824A4031C96BAC1"
      },
      {
        "value": 10,
        "text": "Enhance a weapon or shield with Dominus’ blessing, making it blackened and hardened.",
        "sourceHash": "00E4467672ED8DE7A409B0005AFAC3EA1067BDB85B9D009FFD1BA01E43042E1E"
      },
      {
        "value": 15,
        "text": "Project an aura of command that compels all nearby allies to focus and act as one.",
        "sourceHash": "20C1A9843E00D42749B93795B9B2F5A4EACF9D239BE19CDC0F29427554C02189"
      },
      {
        "value": 20,
        "text": "Issue a royal command, forcing a group of enemies to kneel, or drop their weapons.",
        "sourceHash": "99AA921E1054A377F274F75250C9C0E45B33FF35621EDAB8179857B305ADCA94"
      },
      {
        "value": 25,
        "text": "Raise an ethereal shield over your allies, protecting them from ranged attacks or magickal harm in a small area.",
        "sourceHash": "E87A8DDDAFD7CD16541A6210354274615B60D9CF852CEEFA101EA6EC1CFF1CA7"
      },
      {
        "value": 30,
        "text": "Summon temporary battlements or fortifications, such as black walls or barriers.",
        "sourceHash": "98486B91F070850E20E35AC9B010FA7CA4753CC0714078DBBF2F02857A3ED57A"
      },
      {
        "value": 35,
        "text": "Deliver an edict in Dominus’ name, compelling all who hear it to obey a single task or action, such as surrendering or retreating.",
        "sourceHash": "5E006B565C4F5F526CDC687F003D6B1CF994CE984FDC3F188FE61B48B314191A"
      },
      {
        "value": 40,
        "text": "Use Dominus’ flame to cleanse a large area of corruption, setting fire to it all.",
        "sourceHash": "33F7C3AC92D2A72E3B7E5B7C57101D24E7B49BD5C88DD0063012AAC9165DF1DB"
      },
      {
        "value": 45,
        "text": "Summon Dominus’ guard, a giant heavy metal dreadknight that acts as both a devastating weapon and an inspiring beacon.",
        "sourceHash": "EE02E526616578700C16131A974BEC4A349E795DF1D5F54A77C42DCBDA90EDDE"
      },
      {
        "value": 50,
        "text": "Become the Avatar of Domination, break armies, reshaping land with your will alone and, bend the hearts and minds of all who see you.",
        "sourceHash": "A4A2C910C9B3D78E737F60002FE0A6C5058B5C6A77CAB9DAA86D871F6072496B"
      }
    ],
    "Furnos": [
      {
        "value": 0,
        "text": "Sense nearby heat and cold, discerning the presence of living creatures or coming storms.",
        "sourceHash": "FE7FA0067E8C8E189AF308267CD4A002077992664C40B8C66CA017293EA4ADA3"
      },
      {
        "value": 5,
        "text": "Summon a chilling breeze that carries your scent away or conceals the sounds of your steps.",
        "sourceHash": "D8B9DF738FFE8BED7575A9FF1FF229A887837B1E3AA2A22DA6756EA62C049086"
      },
      {
        "value": 10,
        "text": "Frostbite a target’s weapon or armor, making plates brittle and edges dull.",
        "sourceHash": "170FAC62C51428596DA1C6A45A19684F06D8E912099EBFE693C1E05A0A975421"
      },
      {
        "value": 15,
        "text": "Emit a savage howl that strikes fear into enemies and emboldens allies within earshot.",
        "sourceHash": "4EFAA1F48FD661A3C49BDDCA58804C73F783072A3EADA333267DD4138241B1F1"
      },
      {
        "value": 20,
        "text": "Blast the ground with frost, forcing creatures to lose balance or painful frostbitten feet.",
        "sourceHash": "11263E9225E15706E6C78367B9483469C0F2B0E9815BCAAB0C22BE3AD304870B"
      },
      {
        "value": 25,
        "text": "Call upon Furnos’ frost-fueled fury, sheathing yourself in icy armor that bites attackers back.",
        "sourceHash": "551599B2E4F8BF57156AB9A97CE72A6A056E694F5AC0D939A7E92224A23CD53D"
      },
      {
        "value": 30,
        "text": "Summon a white wolf pack to aid you in battle, chasing down and tearing through foes.",
        "sourceHash": "FDC3CE2A930BA1C92174037E6054068B3FA5BFB6CA1070A8DEA75B7A33D1E4AD"
      },
      {
        "value": 35,
        "text": "Transform into a massive, ice-clad wolf, gaining enhanced strength, speed.",
        "sourceHash": "556D088549E7000E10729396995F1F9583AAFB849165386DDA97580BE58AECCF"
      },
      {
        "value": 40,
        "text": "Unleash a brutal winter storm that blinds a battlefield, freezing rivers, collapsing weak structures, and crippling morale.",
        "sourceHash": "5EBFFF3775A2BD317BBA7C88C3AF295EC9915566615E193607015480DC7F20EF"
      },
      {
        "value": 45,
        "text": "Command winter itself, forcing an entire region to fall under heavy snow and ice, disrupting travel and crushing resistance.",
        "sourceHash": "D8B40FCB95D22F827F40D0C23B1E6CFDFC1AE96BB21EAA71E351FFD6CB6F4313"
      },
      {
        "value": 50,
        "text": "Become the Avatar of Winter, taking the form of a colossal uber-wolf with godlike strength, wreathed in frost and storms, bending the winds, snow, and icy terrain at will.",
        "sourceHash": "885612C3675D3ABD6648F876AB467CB19A577469A2A55C9716C26754AAF28BE0"
      }
    ],
    "Minera": [
      {
        "value": 0,
        "text": "Sense the purity of nearby substances, detecting poison, or contamination.",
        "sourceHash": "A8E6932EDEBC40887E26F2E6EA5C237C9E9527570255BA2AE5325E9566CF6E94"
      },
      {
        "value": 5,
        "text": "Transmute a single drop of water into a minor elixir, granting slight relief to exhaustion.",
        "sourceHash": "6AA745DE39F3EE9D082CE4F1E6BF471B72E8DB39A537A92EA3A1A14CA69AD7A7"
      },
      {
        "value": 10,
        "text": "Summon a soft, glowing mist that lingers in the air, slowly knitting wounds and soothing pain.",
        "sourceHash": "AC2CC93390F6AE2CB67D5E6F9485233A37BE11566FEF35F4C90B4BAC1EB58840"
      },
      {
        "value": 15,
        "text": "Neutralize a toxin afflicting a target, turning it crystallize and falls harmlessly from their body.",
        "sourceHash": "895595DEF6869ADB554CB6F76E8D56B28034EEA0B3A3130C5EDE058B6EBACDA5"
      },
      {
        "value": 20,
        "text": "Create an aura of clarity that shields allies from mental afflictions, such as confusion, fear.",
        "sourceHash": "94D76587340513FADA5770E4007E3D650DF86F60AFF5A2DF5C3911ED99F43B42"
      },
      {
        "value": 25,
        "text": "Infuse a lantern or staff with curative energy, it can douse fire or close wounds when touched.",
        "sourceHash": "AC32FD6EE766D5CEF701B318E9DB2EEF7DC79F0F191FF91A4793AE7393EDA64F"
      },
      {
        "value": 30,
        "text": "Enchant a small area with the essence of life, blooming plants and healing the injured.",
        "sourceHash": "FA71F3C4164547AB379773F29293D3C4394CA7A5DEC75DE02BD0933FCDCA3371"
      },
      {
        "value": 35,
        "text": "Instantly mend critical injuries, regrowing limbs, and stops life threatening ailments.",
        "sourceHash": "7B2610D46F1EAD78C7B211256E6991827EF88351A6AC22EAE1AC68735C1C51F3"
      },
      {
        "value": 40,
        "text": "Summon an alchemical abomination that heals allies and weakens enemies within its radius.",
        "sourceHash": "2975DD3F3C1C71A8C89BAB5C3E9465F72440E36C6AF438025ED8A54657AA98EA"
      },
      {
        "value": 45,
        "text": "Unleash Minera’s Elixir of Renewal, bathing a large area that revives the recently deceased and renews the bodies and minds of the living.",
        "sourceHash": "E2CF7236990CD48A30B661A19AF5430023D9D921E2F547828877E76D18C27272"
      },
      {
        "value": 50,
        "text": "Become the Avatar of Life, gaining godlike healing powers to restore entire cities, fully reconstruct bodies, cure plagues, and purge corruption with a touch.",
        "sourceHash": "EBA2D28CA5E3840640E36328B4977D3E5F1BA894B2C49641C792A263A36D7395"
      }
    ],
    "Nox": [
      {
        "value": 0,
        "text": "Sense the presence of lingering spirits, sleeping souls, or areas touched by death.",
        "sourceHash": "1701C0389A8CB7DD2B854BBB932C79092B848A3F18D51A11B96C064668D5E12B"
      },
      {
        "value": 5,
        "text": "Whisper into a sleeping mind, delivering a message, planting a thought, or sowing unease.",
        "sourceHash": "4F11CF27B03DFFAD9EA94B3C6EEAF6A8331EB04E328B9E4E55A357847FDBDE2F"
      },
      {
        "value": 10,
        "text": "Summon a spectral raven or other minor spirit to scout, deliver a message, or as an omen.",
        "sourceHash": "5D7AC5F044D5D12DA9689E373718F252F647C079E0E2CF4B6236E6881A8A4401"
      },
      {
        "value": 15,
        "text": "Shroud yourself in death’s veil, becoming partially incorporeal and harder to perceive.",
        "sourceHash": "EC8C097A9BDD8FCC4C0642FED2098D9968CE5760062C9875BA2693893FD64559"
      },
      {
        "value": 20,
        "text": "Animate the corpse of a small creature, such as a hound or crow, to follow your orders.",
        "sourceHash": "D498915F3F06F2D5B3CC684C6E01BA7CDEC6AE5A6E3BA4754714856FCF33DA50"
      },
      {
        "value": 25,
        "text": "Infect an area with decay, causing plants to wither, metal to tarnish, and weaken enemies.",
        "sourceHash": "B674AD982D364144A67D7F54BA6DB0CF3358F9CB7FAC5F5646D45EC86A1DBFC1"
      },
      {
        "value": 30,
        "text": "Summon a field of spectral hands that emerge from the ground to restrain enemies.",
        "sourceHash": "0222CCFC82BCCA71E6DA2E4516BBE6D34A2E5580A0FF6A07EA8C78D7BAFCAEF4"
      },
      {
        "value": 35,
        "text": "Force an enemy into a waking nightmare, overwhelming them with their worst fears.",
        "sourceHash": "2F35B67EBE5E5D4BB2877754DC950C1AE6ABA2B0B63EFFD88A0E30F1CCF7312F"
      },
      {
        "value": 40,
        "text": "Call forth a legion of spectral undead that fight alongside you, dissolving into ash upon defeat.",
        "sourceHash": "DAE30D3A1AEA8F51F0C2D34C2D23E71292E7F2F13675EBF42A19EB1423CA8054"
      },
      {
        "value": 45,
        "text": "Blanket a region in a pall of death, turning the land hostile, sapping life and awakening death.",
        "sourceHash": "257A5B95517501437D172B98D247CDF8E98CE79B32348A25D65C0BD18895FC00"
      },
      {
        "value": 50,
        "text": "Become the Avatar of Death, taking on a spectral, godlike form that controls life and death, commanding souls, extinguishing life, and sealing or opening the veil between worlds.",
        "sourceHash": "920861A55CD568D353C6087D58ECDD5701196BBBD71A5796B4AADC4F93B65FCE"
      }
    ],
    "Thonjun": [
      {
        "value": 0,
        "text": "Sense the rhythm of the ocean, detecting nearby currents, tides, or coming storms.",
        "sourceHash": "1DC63D95FE39478E589113F8A3149379CE484C9A84A2F78B468BC3D6A71E7C6A"
      },
      {
        "value": 5,
        "text": "Call upon a playful breeze or gentle wave to guide a ship, carry a scent, or knock over items.",
        "sourceHash": "CF5ECC3E1C23A838F64A7678235E67EDF0AE6951A4853B1B46DF9C871C3967CD"
      },
      {
        "value": 10,
        "text": "Harden your skin like a whale’s blubber, reducing impacts or cold temperatures.",
        "sourceHash": "78227F4B23035EA31C92657D74B663C3BB108FACFDD881440559FB7DF43B2E4F"
      },
      {
        "value": 15,
        "text": "Trap an enemy in a localized whirlpool or sinkhole, leaving them sick and disoriented.",
        "sourceHash": "A56702CCBA207A8475AB5C4046F00FBF0E62246F196FF444696ACBDC7684BFCD"
      },
      {
        "value": 20,
        "text": "Call upon Thonjun’s blessing to breathe underwater or resist crushing pressure.",
        "sourceHash": "EDFC09EFF22801CC8255B18444EEB4F189D26686E666166CD96FA6CCFDD751B0"
      },
      {
        "value": 25,
        "text": "Summon a school of ethereal fish or spectral jellyfish that confuse enemies and light the way.",
        "sourceHash": "682ECA6BC4E4D3D531BA9EFE7E56C92832544AA7A9CC624A1B2062C66185C47F"
      },
      {
        "value": 30,
        "text": "Call upon Thonjun’s wrath to summon a massive crashing wave no matter where you are.",
        "sourceHash": "1B00C3BAFCD67E7E4DB56C97E2C6BA32D41486CCE0F4B57020C1F7C75FF8AA8C"
      },
      {
        "value": 35,
        "text": "Animate the ocean’s creatures, commanding sharks, or giant crabs to follow your orders.",
        "sourceHash": "C3B10651C894434236D73F3B214ADF02F9D53F2976483F9CB7815B85A84AC0B7"
      },
      {
        "value": 40,
        "text": "Alter the ocean’s behavior, parting the waves or raising tides to engulf a settlement.",
        "sourceHash": "D79918B0BC7AC004CFF709B583FD1EB4EA5F230B6CDB1A7EECE015E0B8620D16"
      },
      {
        "value": 45,
        "text": "Summon a colossal leviathan that fights at your side, crushing foes and leveling the battlefield.",
        "sourceHash": "A2442875B6EB787E1927AA2687E58A0B0B11B67BA475CF8FDEBDF0ACBE299A90"
      },
      {
        "value": 50,
        "text": "Become the Avatar of the Deep, taking on a towering, leviathan-like form with godlike control over storms, tides, and fish of the sea.",
        "sourceHash": "098E321BBF50BE6F10E3F37B78DB51427107A77E97501F9E503DCF63D8BDF3A8"
      }
    ],
    "Ynir": [
      {
        "value": 0,
        "text": "Sense the cycles of nature, detecting the health of soil, the age of plants, or the fertility.",
        "sourceHash": "80A3811802E515DF6415EA0905F9892847B4CC8256651B4ED3ADBB645C2397A0"
      },
      {
        "value": 5,
        "text": "Enrich a small patch of land or a plant, making it grow faster, bloom brighter, or yield a fruit.",
        "sourceHash": "F6FD2CDEAB19D801CAB0BF64593C5FACC1DD74E8AA1A5104167CEDE744B3867D"
      },
      {
        "value": 10,
        "text": "Summon creeping vines or roots to secure a small area, covering objects or mild protection.",
        "sourceHash": "525CBAF576A95E7D0262A739B5D22F26218CEFF9D85658E7E9A7A950DC6BF425"
      },
      {
        "value": 15,
        "text": "Transform a handful of seeds into a full crop instantly, enough to feed a few for a day.",
        "sourceHash": "B6AB94D913FD6F5C316120BEFB1B1BCD6F6B3A6F89FD9BF466D72E04F1168B5D"
      },
      {
        "value": 20,
        "text": "Command a herd of livestock or a swarm of bees, guiding their movement and purpose.",
        "sourceHash": "2D1016878784972D3F28D85B0B4526A9744508C62214B6B048C9EE44FE8B4051"
      },
      {
        "value": 25,
        "text": "Animate a scarecrow or agricultural tool (e.g., plow, hoe) to assist in work or defend you.",
        "sourceHash": "5374EAD784D5942493C0DAFC5F7B97B45421F5E917FEA92AA49FB179643BE909"
      },
      {
        "value": 30,
        "text": "Create an area of rapid growth, causing plants to erupt into tall grasses, fruit-bearing trees, thick brambles or thorny hedges.",
        "sourceHash": "66C4E4E1002C546264A6DFD142ACD66E80423CDC8A780B3122A7C650B1525ED8"
      },
      {
        "value": 35,
        "text": "Summon a massive harvest horror, a towering protector made of straw, vines, and earth.",
        "sourceHash": "0218EB4A1EFFD7DBF066DD98C5963E9C9ADEFCC7D0EEFEA5F34DD422A4C31988"
      },
      {
        "value": 40,
        "text": "Blanket an area in rejuvenating rain, healing allies, and encouraging miraculous growth.",
        "sourceHash": "1CE0E77FA58EE812944040DAE5C9420121D8D1B8E32D574A4D6EB45EEB5B087F"
      },
      {
        "value": 45,
        "text": "Call forth an army of sentient plants-walking trees, grasping vines, and animate grain fields.",
        "sourceHash": "C161FA56A46E65F2493F8E9B464E63DB1F5B34E85696A87E164B7038A1499347"
      },
      {
        "value": 50,
        "text": "Become the Avatar of Abundance, embodying a verdant godlike form that commands all nature, reshaping the land to your will and vast bounty.",
        "sourceHash": "F7125027DFF604D837A5ACAA993DF03FBE9B080B2F50861937C066D30B487A16"
      }
    ]
  },
  "transformations": {
    "Blue Wind-Scars": [
      {
        "value": 1,
        "name": "The Storm-Skin",
        "text": "Cold static pebbles your skin, blue veins stand at wrist and throat, and touch wakes the weather in you. The first creature each round to Engage you or land a melee hit is thrown back 10ft; when Grappled, Bound, or otherwise physically restrained, suffer Pain (1).",
        "sourceHash": "D659482DF41A9B3719D03072939CFE4F2A73EB129ABD0202061245574159DDDC"
      },
      {
        "value": 2,
        "name": "The Gale-Hollowed",
        "text": "Loose blue sail-skin runs from wrist to flank and thigh to side, leaving you bird-light and sharp-ribbed. You take 1/2 fall damage and may glide 1ft for every 1ft fallen; reduce your Encumbrance Capacity by 5.",
        "sourceHash": "BBBD6FB5975E64963DC68DD89DDBCDE51581E0926B3431E8A40F5A9F0F9539D7"
      },
      {
        "value": 3,
        "name": "The Crosswinded",
        "text": "A constant draft runs through your clothes, and ropes, nets, and grips never sit right on you. As an Action, remove all Entangle on yourself or escape a grapple without a Check; afterward, suffer Deaf (2).",
        "sourceHash": "79C938C279898F9F56C9F7F37A556BE79A6E71616C4C44899CD440366233663B"
      },
      {
        "value": 4,
        "name": "The Lightning Hook",
        "text": "Blue corded veins stand along one forearm, and small things tug back toward that hand. Once per round, when a thrown weapon, piece of ammunition, or other Size (Small) object leaves your hand, it returns at the start of your next turn; suffer -1 Hit to Trade.",
        "sourceHash": "5A9F5DD55DEC1CDC510AC17A4331A0604CC4AB50F4917B2507A8FDD8E22E2F8F"
      },
      {
        "value": 5,
        "name": "The Sign-Talker",
        "text": "Bird-turns, ash-fall, guttering candles, and dropped spoons make your mouth start speaking omens. At the start of every session, gain d10 Luck; you still gain the normal d10 Luck at the end of each session, but suffer -1 Hit to Carouse.",
        "sourceHash": "A3D0DB39B624A7C20C3E630E6F32330016BE261A192BA32B4D85CCB60E3DA3D9"
      },
      {
        "value": 6,
        "name": "The Wind’s Answer",
        "text": "When you ask the wind for judgment, you go flat-voiced and deathly still. Once per session, ask the GM one yes-or-no question about what will happen; the GM must answer truthfully, but people find you eerie after hearing it.",
        "sourceHash": "97562722888E1944763CF30F7135A7153C4656EFFE7911FFC6703A5CFEA9972C"
      },
      {
        "value": 7,
        "name": "The Dream Number",
        "text": "One number comes to you in sleep and hangs behind your eyes all day. At the start of every session, roll 1d100 and record it; once that session, you may replace any d100 roll with that result, but people find you unsettling.",
        "sourceHash": "1646CF99C75A0E601CC69988AB056CBF48D0D445DF4AF4AC6978289762E94C57"
      },
      {
        "value": 8,
        "name": "The False Start",
        "text": "You are always a heartbeat early, moving before the room fully turns dangerous. Once per scene, when a fight or panic begins, immediately reposition to any nearby plausible spot; you cannot wait your turn and suffer -1 Hit to Steel.",
        "sourceHash": "236A5508AD911EFE6A73ECE44EF8C905A18C3E0202AA92CE8F424AD2076463A8"
      },
      {
        "value": 9,
        "name": "The Ill-Watcher",
        "text": "Bad timing follows your attention, and careful people dislike being watched by you. When someone in your sight Fumbles, you may immediately take a free extra turn; afterward, suffer Stun (1).",
        "sourceHash": "B4A225D9F2CDCBCCEFE584C77D38B44FFDBD5D7DCF03114E9CAD49A130D83C55"
      },
      {
        "value": 10,
        "name": "The Wind-Taken Step",
        "text": "Your heels never settle, and even at rest you look halfway through leaving. Once per round, at any time, move 10ft without provoking free attacks; you cannot Brace.",
        "sourceHash": "BEE6E20FA6369C975CFD0923AC813D26C5053C81EA08B60C7750311854E0D630"
      }
    ],
    "Brown Wind-Scars": [
      {
        "value": 1,
        "name": "The Scent-Drawn",
        "text": "Your nostrils have gone wet and dark, and scent turns your head before thought can. If you smell a creature, corpse, wound, garment, or spoor, you know its current direction and may follow its trail without a Check until broken by fire, deep water, or deliberate concealment; suffer -1 Hit to Carouse.",
        "sourceHash": "B7ED0C0F0C9D684A06B2304487A605C37DF7751DC5F83531E320B37CB8E30320"
      },
      {
        "value": 2,
        "name": "The Hound-Kneed",
        "text": "Your legs have gone hound-set: tight-corded, spring-loaded, and wrong-looking when you crouch. While using Charge, your Speed is doubled; suffer -1 Hit to Ride.",
        "sourceHash": "7E6D79288C4AE9FFB0DDE95189C637482B7B5577D4A06337EBFFD3249940E4F5"
      },
      {
        "value": 3,
        "name": "The Long-Tooth’d",
        "text": "Your canines hang too long past the lip, and even a grin looks like warning. You gain a natural bite that deals MB +4 damage and inflicts Bleed (2); people take your smile for a threat.",
        "sourceHash": "1EA836D1F7CDA1D7E7D3B69F8848C5299AA86F21803AEED2422BD25A11A02AC5"
      },
      {
        "value": 4,
        "name": "The Carrion Gut",
        "text": "Your belly has gone over to the old laws, and foul meat sits better than clean supper. You may safely eat carrion, spoiled meat, blood, and foul water; once per day, after feeding on raw flesh, remove Poison (1), but only meat counts as a meal.",
        "sourceHash": "62A05700E1375EA9609E602932A225E678FB4447F98FEC85230D707485EC0E34"
      },
      {
        "value": 5,
        "name": "The Scar-Hide",
        "text": "Your shoulders, ribs, and flanks have tightened into coarse scar-hide, ugly as old animal healing. Gain +3 AV to all hit locations, and this hide fully repairs overnight; you cannot wear armor over it.",
        "sourceHash": "EAE7D5769EA57FCEC1027E6A7D7B1A5E709D286BDF536CB83D2252D58D4D0D73"
      },
      {
        "value": 6,
        "name": "The Blood-Roused",
        "text": "The smell of fresh blood changes your breathing. The first time each combat that a creature within 30ft begins Bleeding or dies, move up to 30ft toward it and make one Melee attack; if no one Bleeds or dies during that combat, gain Stress (1).",
        "sourceHash": "94502F9F113E8CFDA1C28850AB4B1DD1D9466A44F98D3E4A5F1F8CFEF9F9B939"
      },
      {
        "value": 7,
        "name": "The Ground-Scruple",
        "text": "No ground feels neutral anymore: it is yours, theirs, or waiting to be claimed. You always know whether your sleeping place or marked territory was crossed since you left it, and roughly how many creatures crossed it; before sleep, spend 1 hour marking your ground or gain Stress (1).",
        "sourceHash": "A3BDB29A2C5274C3CA331CF2A82191074D6832B769D41AF387BAC47C481694E0"
      },
      {
        "value": 8,
        "name": "The Pack-Hunger",
        "text": "Solitude feels wrong in your bones, and you count company by nearness, rank, and use. Choose your pack; you know the direction of packmates within 1 mile, and may not be Surprised while one is already alert, but a full day without pack or substitute company gives Stress (1).",
        "sourceHash": "F16939F88A7FCE0FF56EF88387F630283C32219FEA2F3B88024D2351C3B08323"
      },
      {
        "value": 9,
        "name": "The Quarry Drive",
        "text": "Once something becomes quarry, the line between you and it becomes the most honest thing in the world. Once per day, name a creature you have seen or scented; you know its direction and suffer no travel Fatigue moving toward it, but turning away before the hunt is settled gives Stress (2).",
        "sourceHash": "7C2AD4D2DAA334C882A7077C4D4FF920B52F0389AA9985EEEE5EFDE6A8BE7A93"
      },
      {
        "value": 10,
        "name": "The Rank Fever",
        "text": "Insult, injury, and defiance feel like invitation to settle rank. Once per combat, name one creature as your challenge; your first failed Melee, Intimidate, or Steel Quarrel against them becomes +0 Net Hits, but if combat ends before flight, surrender, or blood, gain Stress (1).",
        "sourceHash": "94E30071513BD823251DBFCFC580B79D2D5CADF4D36FB0F2A2B55110C5CEF29F"
      }
    ],
    "Yellow Wind-Scars": [
      {
        "value": 1,
        "name": "The Stone-Blooded",
        "text": "Your blood thickens with grit and yellow dust, clotting like wet mortar; but filtering slower than normal. Reduce incoming Bleed by 1; increase incoming Poison by 1.",
        "sourceHash": "AB4E2C8B95C0FACE805AE88EDEA53DBFB17CE4D540AEC98A1A8C41772647D9B3"
      },
      {
        "value": 2,
        "name": "The Tremor-Tooth’d",
        "text": "Your teeth click softly when anything walks nearby, and your jaw aches with distant footsteps, wagon-rumble, and shifting stone. While touching earth, stone, or worked flooring, you cannot be Surprised; suffer -1 Hit to Carouse.",
        "sourceHash": "BC0678C22DD50E19599E70119F7A666F4D9DC611CEB35F1E094C683ED401038A"
      },
      {
        "value": 3,
        "name": "The Clay-Hand",
        "text": "One hand has gone damp, heavy, and pale-yellow at the joints, shaping matter by pressure rather than grace. As an Action, touch earth, clay, stone, or masonry and shape a small tool, wedge, seal, marker, or handhold; suffer -1 Hit to Ranged.",
        "sourceHash": "A3CF8A3AF6B450ECFCCEE333292ABB8A97A2B17B441CCAD24C0FB11E741962C5"
      },
      {
        "value": 4,
        "name": "The Weight-Bones",
        "text": "Your bones remember the mountain and resent being hurried. Your joints settle like stones in a wall, and sudden movement feels like a cracked foundation. You cannot be forcibly moved, knocked Prone, or made to Give Ground; you cannot Sprint.",
        "sourceHash": "D0832C374AC6C45F10869807E6F8A12CB2BC64D3FD9C4CAF01FA6AD0B94868FF"
      },
      {
        "value": 5,
        "name": "The Burial-Lung’d",
        "text": "Your breath comes slow and dusty, like air trapped in a sealed tomb. You have no Need for Air and cannot suffer Air Deprived; your body no longer understands quick exertion, and you suffer Fatigue (1) whenever you Charge, Climb, or Swim.",
        "sourceHash": "25B7C7F5057B9D0AC7A8BE8775EE3829BB2C5640ED59B414C47DD367FB14A3AC"
      },
      {
        "value": 6,
        "name": "The Rune-Scarr’d",
        "text": "Thin, shallow marks crawl across your skin like unfinished carvings, deepest around old wounds and knuckles. By touching a Rune, carved mark, or inscription, you know whether it is active, broken, dormant, or dangerous; if you deface a meaningful carving, gain Stress (1).",
        "sourceHash": "1FE36D68F9220A19D9153014922AC9A49DBCE51ECF243DD2A9CF6E5B73ED1B3C"
      },
      {
        "value": 7,
        "name": "The Deep Recall",
        "text": "Old matter leaves pressure in your mind, settling into thought like silt in still water. After studying a creature, object, structure, Rune, place, or remains for 10 minutes, gain +1 Hit to your next Check involving it; reduce your Speed by 5.",
        "sourceHash": "EA683B03B43B81EEEFF18754CB66A76C157B8FD5D05398B5ED44B3170A23F823"
      },
      {
        "value": 8,
        "name": "The Foundation Scruple",
        "text": "Cairn makes weak supports offend you like lies. Sagging beams, cracked stone, rotten stairs, and failing ground tug at your attention like shouted warnings. You always know when a nearby wall, bridge, floor, tunnel, or foundation is unstable; if you knowingly let allies trust a failing structure, gain Stress (1).",
        "sourceHash": "38BF1792343FA721A5F9D7F614EB1BCA7EAB0338CEA6DAEB143AFA4C7CEFFE61"
      },
      {
        "value": 9,
        "name": "The Slab-Ribbed",
        "text": "Your flesh plates over in overlapping stone scales that loudly scrape, click, and shed dust. Gain +2 AV to all hit locations; you cannot use Cunning.",
        "sourceHash": "1A4AE6C1D626B49C25A6A94059E755CFFD33CFD6AA26469C2C8BEA2B4244DA51"
      },
      {
        "value": 10,
        "name": "The Old Weight",
        "text": "Cairn makes guilt feel physical. Once per scene, after touching an object or structure for a moment, ask the GM: “What burden does it carry?” The answer is one word and true. If you do not try to ease this burden, even in a small way, gain Stress (1).",
        "sourceHash": "C168753BC62E2A004135EFCFC1F5538661C5215E467C267D08205FCEDAA47B31"
      }
    ],
    "Green Wind-Scars": [
      {
        "value": 1,
        "name": "The Root-Vein’d",
        "text": "Green-black veins branch under your skin like roots under wet soil. When you Brace while touching earth, wood, or living growth, you root in place and cannot be forcibly moved, knocked Prone, or made to Give Ground until your next turn; reduce your Speed by 5.",
        "sourceHash": "FA0C2B5292F649B5733755D022E63957F87D46A1ECC15C3A93A594F4FA1CD486"
      },
      {
        "value": 2,
        "name": "The Sap-Blooded",
        "text": "Your blood has thickened into sticky green-gold sap, sweet-smelling and slow to spill. Reduce incoming Bleed and Poison by 1; whenever you suffer Aflame, increase it by 1.",
        "sourceHash": "88BD15DB22EF7FAD872D84C0AE50C47B093CEA569D723BCA8D688FBB7B869A78"
      },
      {
        "value": 3,
        "name": "The Thorn-Sprung",
        "text": "Hard thorns push through your shoulders, elbows, ribs, and spine, tearing clothes and making embrace dangerous. The first creature each round to Engage you or land a melee hit on you suffers Bleed (1); people cannot hold, carry, or comfort you without harm.",
        "sourceHash": "3D075456A42E5FBCFCCD8B97243C6C4D63DC105206C46DEDD5B63ED411332F21"
      },
      {
        "value": 4,
        "name": "The Vine-Hand",
        "text": "One hand has gone long-fingered and green at the joints, with tendons that uncoil like living vine. You may manipulate something within 10ft as though your hand were there; successful unarmed Grapples with this hand inflict Entangle (1), but you suffer -1 Hit to Trade.",
        "sourceHash": "C35092E988AF0A08EF371F7F1C7DE4D32724E2FD54D2A262749B5F8326EE4830"
      },
      {
        "value": 5,
        "name": "The Green Wound",
        "text": "Your wounds do not only bleed; they weep warm sap that smells of rain, roots, and opened fruit. Once per scene, a creature may drink from or smear one of your fresh wounds to remove Bleed (2), Poison (2), or Pain (1); you suffer Bleed (1) each time.",
        "sourceHash": "DB63B2C6C41D7FD8AF76FC02D197AFDCF855EC165DCAAE12B8A4EE791412265B"
      },
      {
        "value": 6,
        "name": "The Loam-Lung’d",
        "text": "Your breath carries damp earth, leaf-mold, and the wet sweetness of buried things. As an Action, inhale smoke, poison gas, foul air, or miasma in a 10ft radius, clearing it from the area; afterward, suffer Poison (1) each time.",
        "sourceHash": "026A4ECAD288E165500486FC2A5BB33A6A8622F21E85D4F11BE3136FDD70B4D6"
      },
      {
        "value": 7,
        "name": "The Rot-Sweet",
        "text": "Decay smells intoxicating to you now. By smelling food, soil, plants, wounds, or corpses, you know whether they are ripe, spoiled, poisoned, diseased, corrupted, or useful as medicine; suffer -1 Hit to Cunning.",
        "sourceHash": "F8CB4290FF3A367DABBD2D06AF7FF298011B96675D613F7ADAB5B7A18F3849AD"
      },
      {
        "value": 8,
        "name": "The Gardener’s Smile",
        "text": "You have begun to believe mercy and pruning are the same art. Once per day, when you remove Bleed, Poison, Pain, or Trauma from another creature, also remove Stress (1) from yourself; suffer -1 Hit to Carouse, and people fear and avoid your care.",
        "sourceHash": "D0AFAD005145D4FE0E5459E1DE4BEF793A20CC23F4A57F68353D81DFE7A94C0C"
      },
      {
        "value": 9,
        "name": "The Pruning Law",
        "text": "You see people as growths: some thriving, some choked, some already rotting from the root. By touching a creature for a moment, you know its worst current Condition, disease, poison, or hidden bodily harm; if you knowingly leave spreading sickness, poison, or corruption untreated, gain Stress (1).",
        "sourceHash": "74F1476CECF59211C468BACF1071F76789CCCC2865CDCA67E3B3944539A90E62"
      },
      {
        "value": 10,
        "name": "The Almanac Fever",
        "text": "The year turns inside your head before it turns in the world. At the start of each Season, ask the GM one question: What will grow? What will rot? The answer is brief and true; if you ignore it, gain Stress (1).",
        "sourceHash": "55E6410FD457BA9C73736E5475A2B0F1F39405294285FA93A49672F17235B926"
      }
    ],
    "Gray Wind-Scars": [
      {
        "value": 1,
        "name": "The Soft-Fall’d",
        "text": "Your feet land half a breath wrong, and sound forgets to follow you cleanly. You and what you carry make no footstep, clothing, or gear noise while moving at normal Speed; you cannot shout or raise your voice above soft speech.",
        "sourceHash": "BD0359FF0F75ED4F78A3F8F80F4C6FD01E5E9CFBA26DC54DC8BA25B555D3A133"
      },
      {
        "value": 2,
        "name": "The Smoke-Hand",
        "text": "One hand has gone gray and indistinct, better at slipping than holding. You may palm, conceal, steal, or plant a Size (Small) object within reach without using an Action; Checks still apply if resisted, and you suffer -1 Hit to Trade.",
        "sourceHash": "745790CB8146DC00AFC94000E44EAE8BE63CA9080B9244F44CBB4F9939AB1992"
      },
      {
        "value": 3,
        "name": "The Borrowed Face",
        "text": "Your features no longer sit loyally on your skull, and your true expression looks borrowed even at rest. Once per day, after touching a living person’s bare skin, your face may pass for theirs until you sleep; anyone scrutinizing you must Quarrel vs 3 Hits to identify you, but people find your true face untrustworthy.",
        "sourceHash": "F1DC5430328A0AA99313FC50B73BF263E9705D3EA6F3978289BB3E5F905E89C7"
      },
      {
        "value": 4,
        "name": "The Shadow-Seam",
        "text": "Darkness gathers at your cuffs, collar, and hems, as if your body was stitched badly to the world. Step from one shadow to another within 60ft; afterward, suffer Stun (1).",
        "sourceHash": "E4FB7CF4D457E79B89C44B4C6019EC2CE2C73011A63299B04B5CF517AD3CF4CC"
      },
      {
        "value": 5,
        "name": "The Hollow Eye",
        "text": "Your eyes reflect no clean light, only depth, motion, and things half-seen. You have no Need for Light and can see normally, even if blindfolded within 30ft; sudden bright light inflicts Blind (1).",
        "sourceHash": "82413C4ADF388DDC4959D40B11E0C1B86F17C4BA78D7EF5329C0C89445EB3D27"
      },
      {
        "value": 6,
        "name": "The Paper Flesh",
        "text": "Your body has gone thin, foldable, and easy to hurt, with joints that close too flat and ribs that press like folded card. You may squeeze through any gap wide enough for your head; increase incoming Pain by 1.",
        "sourceHash": "5CA06D151EB2BED0A7B93D85AE49AA667D96201A8975B630353DDE82C9924BA2"
      },
      {
        "value": 7,
        "name": "The Mask-Habit",
        "text": "You no longer enter a room as yourself, but as whichever version might survive it. At the start of each scene, your first failed Cunning or Art Check becomes a +0 Net Hits Success, but people find your true manner false.",
        "sourceHash": "91206FAF7A5B63AD80900A5A0289912DE5E5A8DDF0EC1CAC809DDCA6337B68D6"
      },
      {
        "value": 8,
        "name": "The Mirage Mind",
        "text": "Your thoughts leak pictures strong enough for weaker minds to mistake as truth. Make one creature within 30ft perceive a false sound, motion, face, smell, or object for one round; afterward, suffer Pain (1).",
        "sourceHash": "BAB6AD71A843BA388684823565DB8A11DFD187D8C7BC3CAFDD1B4AA55249596D"
      },
      {
        "value": 9,
        "name": "The Quiet Intrusion",
        "text": "Other minds feel less sealed than they should, and your voice sometimes arrives behind another person’s eyes instead of from your mouth. As an Action, speak one short sentence into the mind of a creature you can see; afterward, you are Speechless until the end of your next turn.",
        "sourceHash": "4B788E5D83935D96235EE131B9D46F72D7D45D346B46DB81E21C06A6E6FAA74C"
      },
      {
        "value": 10,
        "name": "The Name-Shed",
        "text": "Names have become clothing to you: useful, warm, and easily abandoned. Once per session, abandon one name, title, or identifying detail; ordinary strangers cannot use it to track or describe you for the rest of the session, but people who know you find you hollow.",
        "sourceHash": "CE75C85E333B6F0ECC37D45F5BA4F964637B54C721724552E9AC9A3425A9B964"
      }
    ],
    "Purple Wind-Scars": [
      {
        "value": 1,
        "name": "The Grave-Cold",
        "text": "Your skin holds the chill of cellar stone, and your heart nearly stops. You may appear dead, stop breathing, and lie utterly still for up to 1 hour; afterward, suffer Stun (6).",
        "sourceHash": "6C08D37CE3DF491512D796A93FCAE07CCF4AA9A960B21D08C7F2DABA408F4EB6"
      },
      {
        "value": 2,
        "name": "The Dust-Jointed",
        "text": "Your joints grind softly, and fine gray dust gathers at knees, wrists, and spine. Reduce incoming Stun by 1; suffer -1 Hit to Light-Foot.",
        "sourceHash": "0458AB6AA94BA08C96722F17455BF1460F1C1F307C4BB923DB65CF23821EBCAA"
      },
      {
        "value": 3,
        "name": "The Wither-Hand",
        "text": "One hand has gone dry, thin, and old, with nails like coffin-wood. As an Action, touch an unattended object, weapon, armor, lock, rope, door, or tool; weapons lose 1 Damage, armor loses 1 AV, and other objects become cracked, rusted, frayed, or brittle, breaking if small or yielding to force if large. Afterward, suffer Pain (1).",
        "sourceHash": "6796FE368CED1B30F9E45C36719242E0F3E275F69736A2082E2A82A7A902C6B0"
      },
      {
        "value": 4,
        "name": "The Time-Bruise",
        "text": "Your wounds arrive wrong, purple-black and old-looking before pain catches up. Once per scene, delay incoming Conditions until the end of your next turn.",
        "sourceHash": "1C3E546F7ED65749CCF1070D0AD031DD6EDFA151DEE8A5F89CABF5CDEC25614C"
      },
      {
        "value": 5,
        "name": "The Pallid Clock",
        "text": "Your age does not sit still; some mornings you wake younger-eyed, some evenings nearer the grave. Once per Session, age yourself d6 years to remove all non-Stress and Corruption Conditions from yourself.",
        "sourceHash": "44412F7F3DF0F8AC461E30530DDE67584D76A4A02D5DA66FC537D72476F84F9C"
      },
      {
        "value": 6,
        "name": "The Bone Witness",
        "text": "You count death without meaning to: graves dug, bodies buried, years wasted, the bones speak. By holding a bone or touching a corpse for one minute, you know whether it was human, beast, monster, or stranger thing, and the broad manner of death; afterward, suffer Stress (1).",
        "sourceHash": "151572771C5A1D2F587AD0C62026618B1135D75E085B65BF37E86E3D7C1E9C18"
      },
      {
        "value": 7,
        "name": "The Hour-Stiff",
        "text": "Your body locks into moments too long, as if each second must be dragged free of you. You cannot be forcibly moved, knocked Prone, or made to Give Ground, but reduce your Speed by 10 (min Speed 10).",
        "sourceHash": "727A733516439E9C982909B7E6FA65B9424E73E6F382199EABA123C25E4FE537"
      },
      {
        "value": 8,
        "name": "The Late Bell",
        "text": "You hear a funeral bell before quick things happen, though no chapel rang it. Once per scene, when a creature you can see declares an Action, make it resolve after every other creature has acted this round; afterward, suffer Fatigue (1).",
        "sourceHash": "0255D49269A72A46C74A9CB2BB650EC259D74D6C51E54FFD23522E98DFF40A11"
      },
      {
        "value": 9,
        "name": "The Last Breath",
        "text": "Death reaches your ear before it fully leaves the body. Once per scene, when a creature dies within 30ft, you learn one final sense, fear, regret, name, or image that passed through it; afterward, suffer Stun (1) as the dead crowd you out of your skull momentarily.",
        "sourceHash": "2F39F6750D78C2A6D7BF9EC4472F72176CA264D095704D19A07D272463ACE205"
      },
      {
        "value": 10,
        "name": "The Unwound Moment",
        "text": "One moment can be made to limp backward, but never cleanly. Once per session, force any one visible d100 roll to be rerolled; you must keep the second result, and you suffer Fatigue (2).",
        "sourceHash": "FDA6024E5CC57A2DF0DE8CC97AC334D841E64A80F15B0CC66754DF038910AA28"
      }
    ],
    "Red Wind-Scars": [
      {
        "value": 1,
        "name": "The Ember-Skinn’d",
        "text": "Your skin runs fever-warm, and old scars glow dull red when your temper rises. Reduce incoming Aflame by 1; whenever you are drenched, submerged, or deliberately doused, suffer Pain (1).",
        "sourceHash": "2379D01F9FFEAA094390D62F1CAA9346CB12025360F4ACABCD3886A955FADF91"
      },
      {
        "value": 2,
        "name": "The Brand-Palm",
        "text": "One palm is marked like a coal pressed too long into flesh. As an Action, touch a creature or unattended object to inflict Aflame (1) or kindle ordinary flame; afterward, suffer Pain (1).",
        "sourceHash": "A75296684390A5C4E1ED16303E336F746076AAA4F51A5BF952DE44E6433A80FC"
      },
      {
        "value": 3,
        "name": "The Coal-Lung’d",
        "text": "Your breath smells of smoke, pitch, and hot iron. You may breathe smoke without harm, and as an Action cough black smoke into a 10ft radius until the end of your next turn; sight through it is blocked, and afterward you are Speechless until your next turn.",
        "sourceHash": "65F4722C6B0053D9931ED380F7D389E4C2EEDC0F0F46596DFB5CF59698372E0E"
      },
      {
        "value": 4,
        "name": "The Boil-Heart",
        "text": "Your heart runs too hot for terror; fear comes out as rage, tears, and red-faced fury. Once per scene, when you would Rout, you may instead act normally and gain Stress (1); until the scene ends, you cannot willingly calm, surrender, or hide from the thing that broke you.",
        "sourceHash": "21ADB9429673FA30B77AFE0CEA29650C659A3259D8E3CA6E3745D229CD2C7489"
      },
      {
        "value": 5,
        "name": "The Spark-Blooded",
        "text": "Your blood hisses when it spills, bright and hot as slag. As an Action, open a hot wound and suffer Bleed (1); one creature Engaged with you suffers Aflame (1).",
        "sourceHash": "92785CD67AE61DC9E27E745347E20B1650659AC255C97D3E08ACCB9192068E00"
      },
      {
        "value": 6,
        "name": "The Riot-Mood",
        "text": "Your feelings do not stay inside your skull. As an Action, shout, laugh, weep, or curse; one creature within 30ft is filled with your strongest present emotion and must act on it or win a Steel Quarrel to hold still; afterward, gain Stress (1).",
        "sourceHash": "98700AFD269262E8E40E3FB5DD0CA28BC4AE47A6515A8B5EB4AAAE0B674D0ACA"
      },
      {
        "value": 7,
        "name": "The Spark-Answer",
        "text": "Insult, injury, and desire reach your mouth before judgment does. Once per scene, when insulted, injured, tempted, or openly challenged, immediately speak, move 10ft, or take one quick Action; if you swallow the answer, gain Stress (1).",
        "sourceHash": "343D2BEB50759EEEADA0B8844FAAEB6B3E4DE96CC50A17A74293ACD98C1E9AB0"
      },
      {
        "value": 8,
        "name": "The Burning Certainty",
        "text": "When conviction takes you, doubt feels like treason. Once per scene, after declaring a belief, demand, or cause aloud, your first failed Leadership or Coerce Check for it becomes +0 Net Hits; if you later renounce it, gain Stress (2).",
        "sourceHash": "6C65EFA231A4F8B9D0B537ACB7BDB2083DC701F306CBB2DE88DF5FA14D06748E"
      },
      {
        "value": 9,
        "name": "The Passion-Leak",
        "text": "Your strongest feeling bleeds into your face, voice, hands, and the air around you. Anyone who speaks with you for a minute knows what you most want right now; their next response to that want is obvious and extreme, either for it or against it, and you suffer -1 Hit to Cunning.",
        "sourceHash": "7BD38D78865AEF9B2843643AB1B444C1E570619DAC4E69A26BCED701E5E023F8"
      },
      {
        "value": 10,
        "name": "The Wild Cheer",
        "text": "Panic, courage, and celebration have become one red noise in your mouth. Once per scene, when an ally who can hear you would Rout, shout over their fear; they do not Rout or stop Routing, and you suffer Fatigue (1).",
        "sourceHash": "001C1796DC3A340BC617CE609B50C2F4C1418683C92B9BA5EE92BE8BE226FDAC"
      }
    ],
    "White Wind-Scars": [
      {
        "value": 1,
        "name": "The Candle-Eye",
        "text": "Your eyes burn pale in shadow, and clean light leaks from them whether you want it or not. You always shed candlelight out to 30ft, and always know when a creature in that light is possessed, undead, demonic, or corrupted; you cannot benefit from darkness or hide your gaze.",
        "sourceHash": "D4437F8410D8DA6725FF2DAB0229CBABEFC05DCCDE88BE9F2CF819FF40E3BA3D"
      },
      {
        "value": 2,
        "name": "The Bleach-Mark’d",
        "text": "Hair, lashes, scars, and fingertips lose color until you look scrubbed by lye and moonlight. Reduce incoming Corruption by 1; increase incoming Stress by 1.",
        "sourceHash": "46DABA2CB9BBB0C40CDBD6C68015515EAD30AB9F2CF29B300E2591D32508100A"
      },
      {
        "value": 3,
        "name": "The Glass Nerves",
        "text": "Filth, rot, blasphemy, and corruption feel like grit beneath your skin. You always know when an object you touch is diseased, poisoned, corrupted, or possessed but not which; if you knowingly carry such a thing, gain Stress (1).",
        "sourceHash": "47097EEB065AC443EE1EB375A9F9177F3FE9550948C16D48FC054BED23A21E54"
      },
      {
        "value": 4,
        "name": "The Ashless Skin",
        "text": "Smoke, soot, blood, mud, and grave-dirt refuse to sit naturally on you. As an Action, shed all of the following from yourself: Aflame or Poison; afterward, suffer Pain equal to the number of conditions removed.",
        "sourceHash": "428EBAE792B70B688DA6A2EF42F907AD591F1C065D5A05FAC657D39034272E66"
      },
      {
        "value": 5,
        "name": "The Blinding Brow",
        "text": "When anger, judgment, or prayer takes you, your brow shines like a shutter thrown open. As an Action, force one creature within 60ft that can see you to suffer Blind (2); afterward, suffer Blind (1).",
        "sourceHash": "EF90A4F4851B31108245EDACC083B9699EA5A024E03402FBF3F55002A9697F2B"
      },
      {
        "value": 6,
        "name": "The Truth Itch",
        "text": "Lies feel like dirt under your nails. When someone knowingly lies in your presence, you know a falsehood was spoken, but not which words; suffer -1 Hit to Cunning.",
        "sourceHash": "B2BF833EBADAB27D423A34FFD42E5D452E0C4D9A630C19687F1889F934B93161"
      },
      {
        "value": 7,
        "name": "The Severe Mercy",
        "text": "You no longer believe kindness must be gentle. Once per day, touch a willing creature and transfer Corruption (1) to Stress (1) or vice-versa; suffer -1 Hit to Carouse, and people guard themselves around you, ready for you to attack or accuse them of something.",
        "sourceHash": "2A5F89D110CF1D914EB4DCDF46CC1641895E6F7E804BB0EC46DD459A252E11F6"
      },
      {
        "value": 8,
        "name": "The Banishment Ritual",
        "text": "Your first instinct is no longer to persuade, but to remove. As an Action perform a Steel Quarrel vs one demon, undead, possessed creature. On success, it cannot use a Move or Action while you spend your Action each turn maintaining the command. On failure, it resists The Banishment Ritual and you cannot use this God-Stain on it again this scene.",
        "sourceHash": "9D0B9A2A69AE18A3C0EEE3551A51D45C1922E0FB4055D091E28E6CC06547C54E"
      },
      {
        "value": 9,
        "name": "The Verdict",
        "text": "Half-measures have begun to rot in your mind. Once per scene, after studying a creature, object, place, or act for a moment, ask the GM what would cleanse, expose, or remove its impurity; the answer is one word and true. If you choose a softer half-measure, gain Stress (1).",
        "sourceHash": "9421C36C5CECB28F3CCF3DEE601BAA06943CB73904A15E57E10A1E10C499C827"
      },
      {
        "value": 10,
        "name": "The Exorcist’s Doubt",
        "text": "Ordinary faces no longer reassure you; you look for the thing behind them. After speaking with someone for one minute, you know whether they are hiding guilt, or possession but not which; people don’t want to deal with you.",
        "sourceHash": "F3FAEFD3E5CB00E5FB4DD5C76DD4B33C1E3692246551B8AEAA471A49E92BB4E1"
      }
    ],
    "Foul Wind-Scars": [
      {
        "value": 1,
        "name": "The Black Seep",
        "text": "Your sweat, tears, and wound-leak darken cloth like spoiled oil. As an Action, coat a weapon, tool, threshold, or wound with your seep; the next creature touched, struck, or cut by it suffers Poison (2). Each use gives you Corruption (1).",
        "sourceHash": "6C8EEF1FCEA9C474A953B4B088E1C12806D789020ED2D6FAA11F1380F0D8729F"
      },
      {
        "value": 2,
        "name": "The Devil’s Kindling",
        "text": "Corruption burns in you like damp fuel finally catching. Whenever you gain Corruption, reduce any one non-Corruption Condition by 1. If you refuse a clear chance to gain power through corruption, gain Stress (1).",
        "sourceHash": "B53DFBF390CCDFF56458CD3021F10D581C84C5D2407E2E6D2B77524424E03B6B"
      },
      {
        "value": 3,
        "name": "The Wound That Answers",
        "text": "Your injuries answer the Foul Winds before your mouth can. When you suffer an Injury, you may gain Corruption (1) to immediately memorize one Foul Wind Spell without using an Action; this does not let you exceed your memorized spell limits.",
        "sourceHash": "5E706F8423FE265616DDB685C5ED44311C687D442A8F4407C35575CB8E777960"
      },
      {
        "value": 4,
        "name": "The Spoiled Offering",
        "text": "The Foul Winds prefer gifts already ruined. When casting a Foul Wind Spell, destroy one valuable object, medicine, relic, ration bundle, clean tool, or helpless offering worth at least 100s to ignore the spell’s automatic Corruption (1); suffer -1 Hit to Carouse.",
        "sourceHash": "CE363BB6C12BCB30C4E88196C76E494FE65001057042990366E21BC38ACC6BD9"
      },
      {
        "value": 5,
        "name": "The Crooked Echo",
        "text": "Your existing wrongness answers new wrongness gladly. Whenever you gain a Mutation or Madness, immediately remove all non-Corruption and non-Stress Conditions from yourself as well; people who see the change know you welcomed it and treat you as the devil’s agent.",
        "sourceHash": "D2BA6488BADB4A2C572FAFECA08DABBDC13708290FF7935CCE5EF28FC064CB31"
      },
      {
        "value": 6,
        "name": "The Blight-Sign",
        "text": "Your scars, tics, and deformities arrange themselves into warnings no priest wants to read. Anyone studying you for a minute knows you are corrupted, mutated, or mad, but not how; gain +2 Hits to Intimidate and suffer -2 Hits to Carouse.",
        "sourceHash": "6D22E9DD80A09D25890722A724EFCF101F4A732CED73DF94D6CC75F957E1A4F4"
      },
      {
        "value": 7,
        "name": "The Hell-Scent",
        "text": "Demons know your smell, and something in you knows them back. You always know the direction of demons within 120ft, and demons within that range know the direction to you; you cannot be Surprised by demons, but cannot Hide from them.",
        "sourceHash": "302DAEE1B11040C4BB3E813AAB6393A88AEC29F6282DCF4256389779EBF0BCFE"
      },
      {
        "value": 8,
        "name": "The Devil’s Courtesy",
        "text": "Hell recognizes its ruined diplomats. A demon with HD lower than twice your Tier must obey one spoken command from you once; a demon with HD equal to or higher than twice your Tier may instead give you one command once. Either way, it learns your name.",
        "sourceHash": "D596874828522EE20F89614601F5E451F98E4E420DFD7D6B9CB8486E8D365E95"
      },
      {
        "value": 9,
        "name": "The Sour Hearth",
        "text": "Shelter remembers you badly. After sleeping in a place, leave one foul sign by morning: curdled milk, dead insects, black mold, sour water, bad dreams, or animals refusing the door; remove Stress (1), and you always know if someone entered while you slept.",
        "sourceHash": "3B6B28B9391BCF436A7A36AC477245DAAB060ED9B890348E17DE55A2BA754061"
      },
      {
        "value": 10,
        "name": "The Breach-Shadow",
        "text": "Your shadow hangs wrong, like a tear in the world. As an Action, send it through a crack, door, threshold, wall, or patch of darkness within 120ft; until your next turn, you may see, speak, open, unbar, snuff small flames, point toward corruption, or cast Foul Wind Spells through it. Afterward, gain Corruption (1).",
        "sourceHash": "3DCFFBF56AC6DD69BB83639EA32998D82EF8EB547A74FE6119624E3005E58A33"
      }
    ],
    "First Wind-Scars": [
      {
        "value": 1,
        "name": "The Veil-Thinn’d",
        "text": "Your outline sometimes shows the room behind you too clearly, as if flesh were only a thin agreement. Once per scene, step through a wall, locked door, barrier, or visible gap within 60ft as though distance folded around you; afterward, suffer Stun (2).",
        "sourceHash": "F53630DE1615036D84012A19300FBBC21335992A8C2706A415DBCF121B182302"
      },
      {
        "value": 2,
        "name": "The Elsewhere Shadow",
        "text": "Your shadow appears a breath before your body, pale and precise, doing the thing before the rest of you arrives. Once per scene, take one Action as though you stood at any visible point within 60ft; afterward, suffer Stun (1).",
        "sourceHash": "64F88C741CA3AC7CE306B86C8421E985B47C2538BB18DD03BA6F8D180DD064FB"
      },
      {
        "value": 3,
        "name": "The Severing Hand",
        "text": "One hand has gone pale, exact, and too still, made to cut invisible knots. As an Action, touch a spell effect, enchanted object, or magickal barrier and suppress it until your next turn; afterward, suffer Fatigue (2).",
        "sourceHash": "1E1BADB4FDEA8792EB4057BC955B134A3178AC14995C534CE3AB56A5DDC6F247"
      },
      {
        "value": 4,
        "name": "The Glass Halo",
        "text": "A thin ring of clear light hovers behind your head, impossible to hide under hats or hoods. You always know when active magick is within 120ft and its rough direction; you cannot benefit from darkness, disguise, or anonymity.",
        "sourceHash": "774CE4F3FC67A39BC19065427697F223B929313439F4B6E0D38CECE7DBF73631"
      },
      {
        "value": 5,
        "name": "The World-Hinge",
        "text": "Your joints bend on stranger principles now, as though the body has become a diagram. Once per scene, rotate your own gravity for one round, letting you walk on walls, ceilings, ship-sides, cliffs, or falling debris as level ground; afterward, suffer Pain (1).",
        "sourceHash": "EE7DE1FEF042EAD9FE582B5177BC1A91FF672756A479C4EA327FA29258FC7D83"
      },
      {
        "value": 6,
        "name": "The Aegis-Bones",
        "text": "Your skeleton briefly shines through your flesh when struck, like white lines of force correcting the shape of harm. Once per scene, when you would suffer an Injury, cancel it entirely; afterward, gain Corruption (2).",
        "sourceHash": "CF4505403D61313E1DA14D26F1E0122A772BA2814DFC8327116F5D3A9099441B"
      },
      {
        "value": 7,
        "name": "The First Principle",
        "text": "Your mind keeps reducing the world to the rule beneath the rule. Ask the GM for the single truest weakness, or law governing a creature, object, spell, or place; if you directly act on this knowledge, gain Stress (3). You can describe this to others in riddle.",
        "sourceHash": "EA006301255AAF75A9B0FD88A573BAE7E2B744F3D8ED006B3048B7ECC661D769"
      },
      {
        "value": 8,
        "name": "The Grounding Thought",
        "text": "Miscast gathers around you like thunder around a steeple, then falls silent under your attention. Once per session, when you or an ally within 30ft would suffer a Miscast, cancel it entirely; you suffer Fatigue (3).",
        "sourceHash": "F9421C477320169BF0D00E89FB1FBE5E0F1A39E036D882FDAE8F78482A541A7D"
      },
      {
        "value": 9,
        "name": "The Perfected Working",
        "text": "Your spells come out too clean, like something older than craft correcting your hand. Once per session, when casting any spell, choose one: double its duration, double its range, or double its area; afterward, suffer Stress (2).",
        "sourceHash": "8D514428D2FB83E124E62E5EA039F249C66419EFB7ABCFC7705AF0B233A7F6C7"
      },
      {
        "value": 10,
        "name": "The Impossible Correction",
        "text": "A moment that should not be allowed may be rewritten once, at terrible cost. Once per session, after any visible d100 roll resolves, declare it impossible and replace it with 00 or 01; afterward, suffer Helpless (1) and Corruption (1).",
        "sourceHash": "6AD0B1440E5D93A5586BBB1DF7969258572498FF3AED0E74141AFE41616539D9"
      }
    ],
    "Bygorr God-Stains": [
      {
        "value": 1,
        "name": "The Trophy-Skin",
        "text": "Bygorr writes survival into your hide as scars, bites, bark-scrapes, and weathered callus. Gain +1 AV to all hit locations; a full night in comfort, soft bedding, or closed domestic safety gives Stress (1).",
        "sourceHash": "5A8AB7D877701E8C92473B1FB61129858A90CFA8DF7C7994EAC8EDB95F17109C"
      },
      {
        "value": 2,
        "name": "The God-Claw’d",
        "text": "Bygorr lends your hands the clean cruelty of a predator. Your unarmed attacks may use Ranged instead of Melee, deal QB +4, and inflict Bleed (1); silver touching your bare flesh inflicts Pain (1).",
        "sourceHash": "F315E084CC6E3116568BF4092A585CFAFC9DD4F60371D9770277CA254B50818C"
      },
      {
        "value": 3,
        "name": "The Hare-Sinew",
        "text": "Bygorr tightens your legs for survival, not dignity. Once per scene, when you flee, pursue, or leap from danger, double your Speed until your next turn; afterward, suffer Fatigue (1).",
        "sourceHash": "CC58BD3FDD03ABCCD8543C96CA27A37244346CD6493AF753A6F862652664EF4C"
      },
      {
        "value": 4,
        "name": "The Wolf-Nose",
        "text": "Bygorr opens your nose to blood, fear, spoor, weather, and hunger. If you smell a creature, wound, track, bed, or kill for a moment, you know its direction until the trail is broken by fire, deep water, or deliberate concealment; suffer -1 Hit to Research.",
        "sourceHash": "3C668EA7159020B13D1AA1E8B03F0309E73AC5E9264DC8AA81EEAFF7125E3B36"
      },
      {
        "value": 5,
        "name": "The Bitter-Marrow",
        "text": "Bygorr stores hard weather inside your bones. Once per day, ignore the first Fatigue, Pain, or Poison gained from hunger, thirst, exposure, bad food, or forced travel; afterward, eat meat or gain Stress (1).",
        "sourceHash": "0AA01EFD34DEB8080348663158072DCF16749D5C0FCDD9FE890892B82934328C"
      },
      {
        "value": 6,
        "name": "The Thorn-Mantled",
        "text": "Bygorr clothes you in the forest’s spite when danger comes near. Once per scene, when a creature Engages you, thorns, burrs, insects, or briars catch them and inflict Entangle (1); if you waste a kill, lose a trophy, or burn living growth, gain Stress (1).",
        "sourceHash": "AA2140B3F66F174AD7CAA30BD858CEF92F0BE796BB7ED3BC75109254F1972117"
      },
      {
        "value": 7,
        "name": "The Trophy Scruple",
        "text": "Bygorr does not allow a worthy kill to pass unmarked. After you kill or help kill a worthy creature, take a trophy or gain Stress (1); once per session, destroy one trophy to reroll a failed Survival, Perception, or Ranged Check.",
        "sourceHash": "0C20F077EFA90B58B98905E579957715B9A44494A33E2E8A0B256163B670FA8E"
      },
      {
        "value": 8,
        "name": "The Forest’s Ear",
        "text": "Bygorr lets wild places answer like old witnesses. Once per scene, ask a wild place or animal one question about prey, danger, shelter, water, weather, or passage; the answer is one word and true. If you contaminate the wild, gain Stress (1).",
        "sourceHash": "6295460E42E15DA78FE8C2F0D681899A06EA6C0B6F3D3DC7A65184D84605C862"
      },
      {
        "value": 9,
        "name": "The Waste-Hatred",
        "text": "Bygorr teaches that waste is sin against survival. You always know whether meat, water, or shelter is safe; if you knowingly waste useful remains or supplies, gain Stress (1).",
        "sourceHash": "D831125978C4B15E60CA3897BAD894DAEE7F2E6E47B61370C07003E7776DC390"
      },
      {
        "value": 10,
        "name": "The Animal Answer",
        "text": "Bygorr’s reply reaches your body before thought does. Once per scene, when sudden danger appears, immediately choose fight or flee and take that Move or Action before danger resolves; if you choose any other answer or no answer, gain Stun (1).",
        "sourceHash": "FD1D791F2D98B5C913D9071EE75526846C5DD8005C0A84E377271FA0C96F8D98"
      }
    ],
    "Corvis God-Stains": [
      {
        "value": 1,
        "name": "The Coin-Eye",
        "text": "Corvis sets a tarnished glint behind one eye, always catching the nearest unfair opening. Once per scene, ask the GM what nearby object, door, pocket, or exit is easiest to take, or open; if you don’t act on the opening, gain Stress (1).",
        "sourceHash": "60367159FBAAE9F3BC89740BFD8D21BD46F5F36EA25757E5392600235FC69165"
      },
      {
        "value": 2,
        "name": "The Beak-Fingers",
        "text": "Corvis narrows your fingertips into quick, clever hooks made for latches, knots, and purses. You may palm, plant, steal, or conceal a Size (Small) object within reach without using an Action or being seen; Checks still apply if resisted, and you suffer -1 Hit to Labor.",
        "sourceHash": "5FAD32E4F6C7B0D701ADDD63F83EC1796D675E55931E2C339CEB38BCFBE7D9D8"
      },
      {
        "value": 3,
        "name": "The Hollow Muscle",
        "text": "Corvis takes weight from your limbs and puts it into luck. At the start of each session, gain d10 Luck (in addition to d10 Luck at end); reduce your Encumbrance Capacity by 5.",
        "sourceHash": "A3E3F36BC73A4EEEB064187B3AFEDC1B291D8296499AB84C24165A8DA40608E9"
      },
      {
        "value": 4,
        "name": "The Cloak-Slip",
        "text": "Corvis pulls your outline loose when no one deserves a clean look at you. Once per scene, when someone begins watching, following, or aiming at you, immediately move 10ft without provoking free attacks; afterward, suffer Fatigue (1).",
        "sourceHash": "443B8A0FE53BD94114FFDEB44A13652F8393976BDC494D128A1A01F5C737E949"
      },
      {
        "value": 5,
        "name": "The Thief’s Shadow",
        "text": "Corvis lets your shadow steal what your body cannot reach. As an Action, take, place, unlatch, or move one unattended Size (Small) object within 60ft; in direct sunlight, suffer Pain (1).",
        "sourceHash": "F0ABEAA489BF097C7C4E3B816D9FB60492704EB4E99347C0A10D6FB942BFD4DA"
      },
      {
        "value": 6,
        "name": "The Wager-Prayer",
        "text": "Corvis does not answer certainty, only risk. Once per session, before a visible roll, call odds or evens; if right, you may Reverse the roll, and if wrong, gain Stress (1).",
        "sourceHash": "1CB09B7F5E89C61E29B11BE5A631602601AFEBABA5EB0A570B9A127AEDB24A93"
      },
      {
        "value": 7,
        "name": "The Borrowed Fortune",
        "text": "Corvis lets luck be stolen like bread. Once per session, when a creature within 30ft succeeds on a Check, steal d6 Luck from that success; afterward suffer Stress (1) and you cannot give it back.",
        "sourceHash": "246F84B781AA2CC717FC347F2397C3CBFADB1922A94204F6D4B8CD1A38C1D29F"
      },
      {
        "value": 8,
        "name": "The Necessary Lie",
        "text": "Corvis teaches that truth is only holy when it escapes alive. Once per session, your first failed Cunning Check becomes +0 Net Hits; if you tell the plain truth when a useful lie would protect you, gain Stress (1).",
        "sourceHash": "91685B6D3B98388BACEF72239F246FD5321D30A8120230CADE239792827EFE19"
      },
      {
        "value": 9,
        "name": "The Latch-Hunger",
        "text": "Closed things itch under your skin. You always know whether a nearby door, chest, pouch, window, gate, or lock has been opened recently; if you pass a locked thing within reach without touching it, gain Stress (1).",
        "sourceHash": "260946627AE77ECA1D0B6D8913929DB2922B66FB52F2CCEF9807B8FD7461200A"
      },
      {
        "value": 10,
        "name": "The Bad Alibi",
        "text": "Corvis writes escape routes into your sins. Once per session, when accused of theft, deceit, trespass, or cowardice, name one plausible alibi; one nearby circumstance immediately supports it. If you later confess, gain Stress (2).",
        "sourceHash": "0552FF247DC6C20132BDE9DA806E9BB504D1335BEC30565F8718AF0F8B94530F"
      }
    ],
    "Dominus God-Stains": [
      {
        "value": 1,
        "name": "The Black-Crowned",
        "text": "Dominus presses an unseen crown into your skull; shadows gather there like black iron. Gain +1 Hit to Leadership; if you publicly obey someone beneath your station, gain Stress (1).",
        "sourceHash": "05A7DC683A7CF1E9E9483532BC22C6CAFF9F977E335F71078A17A63E7928F76E"
      },
      {
        "value": 2,
        "name": "The Chain-Shouldered",
        "text": "Dominus lays invisible chain across your shoulders until your posture becomes heavy, upright, and hard to hurry. You cannot be forcibly moved, knocked Prone, or made to Give Ground; reduce your Speed by 10.",
        "sourceHash": "E8A82DFE20C0FE6F75CA7F9545159F94D6FF3F6CC4011988B157EE70504AECC2"
      },
      {
        "value": 3,
        "name": "The Witch Iron Grip",
        "text": "Dominus blackens your fingers like a jailer’s irons. When you successfully Grapple a creature, it suffers Entangle (1) and Deaf (1); if it is a witch, demon, undead, or corrupted thing, increase both by 1.",
        "sourceHash": "458D6648370B7C8F3F676D41373D38F231D8FA12F5757BAF29923E856E87232A"
      },
      {
        "value": 4,
        "name": "The Dreadplate Skin",
        "text": "Dominus plates your ribs, forearms, and throat with dark, nail-hard shine beneath the skin. Gain +2 AV to all hit locations; you cannot Skulk or hide in a crowd and will always be recognised as a member of the Chainforged Order.",
        "sourceHash": "E271011ACEE28BD54194670AEE18301F0DDD351C5D48B8B244A4C7B0AA828D88"
      },
      {
        "value": 5,
        "name": "The Unrouted Heart",
        "text": "Dominus forbids your fear from becoming disorder. You cannot Rout while allies can see or hear you; if you willingly flee before your followers, gain Stress (2).",
        "sourceHash": "6F2F5372755D642A9684D0691AD7CEF786CD81326B322D738A2E424B4123931F"
      },
      {
        "value": 6,
        "name": "The Decree Hunger",
        "text": "Dominus does not let disorder remain unnamed. Once per scene, declare one clear order, or boundary aloud; the first creature to knowingly break it must win a Steel Quarrel or suffer Stun (1) and stop. People view you as stubborn and avoid making deals with you if possible.",
        "sourceHash": "5525564A235FCE60C2EB1F52967E6D83C9CBD8EBF706FF79C76CDF2189A48A55"
      },
      {
        "value": 7,
        "name": "The Throne-Sight",
        "text": "Dominus lets you see rank before character. The first time you see a group in a scene, you know who leads, who follows, and who will challenge authority first; suffer -1 Hit to Cunning.",
        "sourceHash": "BCB591E056748B656FDCD1D1F441AE214C55F128E55B2A88FEE9A698BC2983ED"
      },
      {
        "value": 8,
        "name": "The Witch-Hammer Oath",
        "text": "Dominus sharpens your soul toward witches and foul practitioners. You always know when a spell has been cast within 30ft since dawn; if you knowingly ignore an obvious witch or Magick practitioner, gain Stress (2).",
        "sourceHash": "DBCFCDB4B9C22B8E261CA09FF20DEEE1A54CC07CE47735E7B33D1EE0CDD49E74"
      },
      {
        "value": 9,
        "name": "The Corruption Ledger",
        "text": "Dominus records rot like unpaid tax. By touching a creature or object for a moment, you know whether it bears Corruption, possession, witchcraft, or demonic influence, but not which; if you fail to act toward its destruction or quarantine, gain Stress (1).",
        "sourceHash": "D55A4AF35EB4AEEC1E51A600B917B1F7432289B99AEA2D34A72D868E4A762A66"
      },
      {
        "value": 10,
        "name": "The Sentence Complete",
        "text": "Dominus does not like unfinished punishment. Once per session, when a creature you judged guilty is defeated, bound, banished, or publicly humbled, remove Stress (2); if it escapes your declared sentence, gain Stress (2).",
        "sourceHash": "02194D6F3722FD87FA7A868925B3A3921EAB770B731D51D1CEAAB9E474690DC8"
      }
    ],
    "Furnos God-Stains": [
      {
        "value": 1,
        "name": "The Ice-Vein’d",
        "text": "Furnos freezes pain before it can reach your soul, leaving your veins pale-blue and slow beneath the skin. Reduce incoming Pain by 2; whenever you suffer Aflame, also suffer Poison (1).",
        "sourceHash": "787994996946AADB7CD2A8F57D5FD181347051455847C15112B6F2C5613E4166"
      },
      {
        "value": 2,
        "name": "The Wolf-Axe Hand",
        "text": "Furnos makes one hand close around violence like an axehead around a haft, the knuckles white and split from old cold. While holding an axe, cleaver, club, or heavy blade, your successful attacks inflict Pain (1); suffer -1 Hit to Operate.",
        "sourceHash": "8BE61D05D789B5BF14B71CB071A9A8CC05294485C52E56165B1FCD0927D1ABFF"
      },
      {
        "value": 3,
        "name": "The Winter Pelt",
        "text": "Furnos lays a white-gray frost-pelt under your skin and along your spine, too coarse for plate and too alive for harness. Gain +1 AV to all hit locations and ignore ordinary cold; you cannot wear armor with Bulk or Stiff.",
        "sourceHash": "C70230A8BD1D4701712E9E5C4E50830A5D1F0391AAA19F91366DCC7E3081AE9C"
      },
      {
        "value": 4,
        "name": "The Bitter Aura",
        "text": "Furnos lets the cold around your heart leak into the air, frosting breath, beard, blade, and blood. As an Action, all creatures Engaged with you suffer Pain (2); afterward, suffer Fatigue (1).",
        "sourceHash": "DA9C3D85659BD16CB2646C005C398D475461CA9A6EE035CA143A7360CA913125"
      },
      {
        "value": 5,
        "name": "The Avalanche Shoulders",
        "text": "Furnos makes your charge heavy, not graceful; when you hit, it feels like the mountain came down. When you Charge and hit, the target also falls Prone; you cannot Brace.",
        "sourceHash": "25C3349E7DFA0F70F1F92DA5833E2F4576856C59DFBB2D8C92DDDA4C86F022F3"
      },
      {
        "value": 6,
        "name": "The Battle-Hunger",
        "text": "Furnos does not bless a bloodless wolf. Once per scene, when combat begins, name the strongest visible enemy; your first failed Melee, Intimidate, or Steel Quarrel against them becomes +0 Net Hits, but if you don’t directly confront them, gain Stress (2).",
        "sourceHash": "C0C59DEC12771676587A0FD17EE3EEFBE7F4143009DCAF84DD53B8190DE17173"
      },
      {
        "value": 7,
        "name": "The Pack-Howl",
        "text": "Furnos puts winter courage into your throat, raw enough to make the frightened remember their teeth. Once per scene, when you howl, bark, or roar, one ally who hears you may immediately stop Routing; afterward, suffer Deaf (1) from the answering wind.",
        "sourceHash": "4C344DCA5AAF19C76243B76C3384B123F7FA6432044AAACDA0BFB7E1FF0302E3"
      },
      {
        "value": 8,
        "name": "The Wolf-Line",
        "text": "Furnos shows you where the pack must stand, shoulder to shoulder, tooth to throat. Once per scene, when you and at least one ally are Engaged with the same enemy, that enemy cannot Give Ground from either of you; if you abandon an Engaged ally, gain Stress (1).",
        "sourceHash": "46777F498253EF7C66278DE4CE7D7373AE6C02B821E2E7ABC56400AA7EA70B52"
      },
      {
        "value": 9,
        "name": "The White-Wolf Step",
        "text": "Furnos teaches your feet to circle on snow-crust, never rooted, never still, always looking for the side of the throat. Gain +1 Hit to Light-Foot Checks; when you Give Ground, you move 10ft in any direction of your choice instead of your opponent’s. Suffer -1 Hit to Ranged.",
        "sourceHash": "D428818F74334DFCB8D8063B48EF9AB03D33CF79BE7DEB898A6C1B8A2B2C89AD"
      },
      {
        "value": 10,
        "name": "The Last Warmth",
        "text": "Furnos teaches that comfort makes cowards and warmth fattens the soul for slaughter. If you spend a full day without cold, hardship, combat, hunting, or hard labor, gain Stress (1); after enduring one of them, remove Stress (1) once per day.",
        "sourceHash": "367D1BCFB1AE3B6BA34CAC524053C6C0FFDA403B17113064A029B299B9328DFA"
      }
    ],
    "Minera God-Stains": [
      {
        "value": 1,
        "name": "The Tonic-Blooded",
        "text": "Minera thins your blood into pale, sweet-smelling medicine. As an Action, open a wound and suffer Bleed (1); a creature that drinks from or smears it may remove Poison (1), Pain (1), or Bleed (1).",
        "sourceHash": "EC655B96487047611D262FC9BEB86A3EA9ED969EDA4875E1AD03CCB07D292382"
      },
      {
        "value": 2,
        "name": "The Mercy-Tentacle",
        "text": "Minera grows a soft, pale limb from rib, wrist, or shoulder, made for dosing and binding the meek. You may touch, dose, bind, or administer medicine to a creature within 15ft without using an Action; the limb twitches toward wounds and sick mouths, and you suffer -1 Hit to Trade.",
        "sourceHash": "1578E73AEEC05A8314C563B859BB9EAF15D51B482DDC3B0BBD9010B16C1A2C84"
      },
      {
        "value": 3,
        "name": "The Corrosive Regrowth",
        "text": "Minera teaches your wounds to close with hissing, alchemic foam. Once per scene, when you suffer Bleed or Poison, reduce it by 2; afterward, one item of gear, armor, or weapon touching the wound is ruined.",
        "sourceHash": "EFCB8E52A98C433A91D337A9FFC7121D24E8F772122C76126DE9819DB2726F53"
      },
      {
        "value": 4,
        "name": "The Innocent Seal",
        "text": "Minera leaves a pale mark over your heart that warms near the harmless. By touching a creature, you know whether it is an innocent soul; if you knowingly harm an innocent, suffer Aflame (2).",
        "sourceHash": "0696F5A1D565E190F2DE9EBB46C1F88B140E97246724B862AF3B322990FC8D0D"
      },
      {
        "value": 5,
        "name": "The Charity-Sickness",
        "text": "Minera does not let need remain someone else’s problem. Once per day, when you treat a wounded, poisoned, sick, or starving creature, remove Stress (1) from yourself; if you refuse to aid, gain Stress (1).",
        "sourceHash": "85BE2CB4F0B899E0F3402A7CA3CBD856C3BD7FE5DC96AFD8AE356C1FB11ED01F"
      },
      {
        "value": 6,
        "name": "The Source-Listener",
        "text": "Minera lets sickness speak through symptom, stink, color, and fever. By studying a disease, poison, tonic, or wound for one minute, ask the GM its source or cure; the answer is one word and true. If you conceal a known cure, gain Stress (1).",
        "sourceHash": "C8DCC26BFF387C745DF051A8A97FC309DC15E1DA2CEDB2E09ACB0D0BB3F8E3CE"
      },
      {
        "value": 7,
        "name": "The Good Dose",
        "text": "Minera teaches that every medicine leaves a burden, and charity means drinking the dregs. Once per day, when a creature within reach drinks a Concoction, you may make its Imbibe Quarrel vs Toxicity for them. They count as a Victory regardless of your result; you suffer the Quarrel’s result instead.",
        "sourceHash": "C11DCB00C32DE09EFD1B1CF9896EB2F372DE81B4738CA5866631B12FEBC53807"
      },
      {
        "value": 8,
        "name": "The Last Draught",
        "text": "Minera gives mercy for those beyond mending. Once per session, give a willing or Helpless dying creature a painless death; remove Stress (2) from one witness. If you leave hopeless suffering to linger, gain Stress (1).",
        "sourceHash": "4054B758A8B29C04485435C458EB42003927FED0EEC3BF6FF3974E02BC67B943"
      },
      {
        "value": 9,
        "name": "The Clean Bottle Rule",
        "text": "Minera does not trust hidden doses, dirty tonics, or false remedies. You always know whether a bottle, cup, flask, or vial holds clean drink, poison, tonic, disease, or Concoction, and whether its Toxicity is greater than 0; if you knowingly leave a dangerous drink unlabeled, gain Stress (1).",
        "sourceHash": "E51121FDE2D11CDEB4D7348A6BDE72DA97C97E41B398A45AB707D36F01244DAD"
      },
      {
        "value": 10,
        "name": "The Abomination’s Promise",
        "text": "Minera has shown you that ugliness can still serve the helpless. Once per session, when Pain would make you Helpless, remain standing until the end of your next turn; if you use that turn to aid another creature, reduce your Pain by 2, otherwise gain Stress (2).",
        "sourceHash": "F73D7F98BDD47EC134B2D73214E6E2F91412A39852409B9836ECEC70487A2647"
      }
    ],
    "Nox God-Stains": [
      {
        "value": 1,
        "name": "The Black-Veil Face",
        "text": "Nox hangs the look of death behind your eyes, even uncovered. Once per creature, reveal your face to a creature within 30ft; it must win a Steel Quarrel or Rout. Suffer Blind (1) in bright light.",
        "sourceHash": "091E99D91186B8DAE8AAC89180B2A26F0473197AD7709EDCFC599F62AF7E13DD"
      },
      {
        "value": 2,
        "name": "The Raven-Sign’d",
        "text": "Nox marks your shoulders, windowsills, and resting places with black feathers. Ravens will not attack you and warn you when death, undead, or sleeping souls are near; wherever you sleep, ravens gather by morning.",
        "sourceHash": "DAD9E7C866B01140CAE45C71BD0066AD979CA197A670C918A2D19E8E7D99DC4D"
      },
      {
        "value": 3,
        "name": "The Dream-Hand",
        "text": "Nox makes one hand soft, cold, and heavy as sleep. By touching a sleeping creature, you may learn one word from its current dream: fear, desire, guilt, name, place, or omen; if you wake it, gain Stress (1).",
        "sourceHash": "8F68329E5D75759DF3A34CABE287ACEA62D0E67AF8EB67D6DD65BDEB0F0EA262"
      },
      {
        "value": 4,
        "name": "The Grave-Nail’d",
        "text": "Nox blackens your nails like polished coffin tacks. As an Action, touch a corpse to preserve it for one day, or touch an undead creature to inflict Stun (1); if you defile a corpse, gain Stress (1).",
        "sourceHash": "5DF50195326D305C33CD18166A13BCE959DFB01D1981F7B7D66F287714497AB4"
      },
      {
        "value": 5,
        "name": "The Fear-Hunger",
        "text": "Nox lets fear feed what meat, prayer, and medicine cannot; terror becomes a black draught in your throat. Once per round, when a creature within 30ft gains Stress, reduce one of your non-Stress Conditions by 1; if a full day passes without witnessing fear, grief, or nightmare, gain Stress (1).",
        "sourceHash": "616DDBBCFBECAF4EDCF40222E863ACADAED76D3C04966AE38DF995454D4DBD0E"
      },
      {
        "value": 6,
        "name": "The Commandment",
        "text": "Nox hates the dead being dragged from stillness. As an Action, command one corpse, ghost, or undead within 30ft to be still and make a Steel Quarrel. On success, it cannot use a Move or Action while you spend your Action each turn maintaining the command. On failure, it resists The Commandment and you cannot use this God-Stain on it again this scene.",
        "sourceHash": "92B4F2B4840B515372649F407D8FF27088601A13696391310F366E2FF70B5045"
      },
      {
        "value": 7,
        "name": "The Fear Shepherd",
        "text": "Nox teaches that terror is a flock, not a fire. When a creature within 30ft would Rout, choose the direction it flees; afterward, suffer Deaf (1) from the beating of unseen wings.",
        "sourceHash": "9B7B78586526AD830CFE02432084EFD6DA664B262BA10D63C643F15D23775163"
      },
      {
        "value": 8,
        "name": "The Tomb Courtesy",
        "text": "Nox expects quiet around endings. If you pass a fresh corpse, grave, or deathbed without a moment of silence, covering, prayer, or witness, gain Stress (1); once per day after honoring the dead for 1 hour, remove Stress (1).",
        "sourceHash": "F6B4F1EBC58E5634FA471282309101F18CFFFCD598AC34D4A17007A7940500C7"
      },
      {
        "value": 9,
        "name": "The Dark Keeps Counsel",
        "text": "Nox teaches your eyes to rest open in the dark, seeing by tomb-stillness instead of flame. You have no Need for Light, while in darkness and can see normally within 30ft; suffer -1 Hit to Perception.",
        "sourceHash": "3B9C9AABA645FECDAF5AECE56689529303122B21553B564FA58966BCF34D4B3B"
      },
      {
        "value": 10,
        "name": "The Last Dream",
        "text": "Nox lets you guide one soul’s final rest. Once per session, when a creature dies within 30ft, choose whether its final dream is peace, warning, confession, or nightmare; one witness of your choice removes or gains Stress (1).",
        "sourceHash": "FC5B742CB7ADA67543675A17E8C88D19F80653B5C26C5BD29F7F47A5C367DA84"
      }
    ],
    "Thonjun God-Stains": [
      {
        "value": 1,
        "name": "The Brine-Lung’d",
        "text": "Thonjun fills your lungs with the memory of deep water, leaving your breath wet and salt-heavy. You may breathe underwater and do not suffer Air Deprived while submerged; if you spend a full day without touching open water, rain, or sea-salt, gain Stress (1).",
        "sourceHash": "3EFA7B5D92D703B301B197BD54F780F46FF01202115CCA9AE511FEC1011DDE08"
      },
      {
        "value": 2,
        "name": "The Whale-Hide",
        "text": "Thonjun thickens your skin with pale blubber, salt scars, and the pressure of the deep. Gain +2 AV to all hit locations; you cannot wear Under-Layer armor.",
        "sourceHash": "B522963AD00BE4E3EBC3477FC05131EA9C56E92A9E61FB08ECF00DEE6BA7BDF3"
      },
      {
        "value": 3,
        "name": "The Drowning Grip",
        "text": "Thonjun puts the pull of undertow into your hands. When you successfully Grapple a creature, it cannot hold its breath while you hold it and immediately suffers Air Deprived; if you save someone from drowning, gain Stress (1).",
        "sourceHash": "4C10C2CEFCB6D0CE013714BAC7254EC1CADE677FB10363BD5F60233AF7FBD5CC"
      },
      {
        "value": 4,
        "name": "The Leviathan Throat",
        "text": "Thonjun hollows your chest into a drum for the deep. As an Action, roar; all creatures Engaged with you suffer Deaf (1) and Stun (1). Afterward, you are Speechless until your next turn.",
        "sourceHash": "8CEC3B4F0CCFC1C0CBA6802251137BD99FAE52014CCE4631554F15153B608E74"
      },
      {
        "value": 5,
        "name": "The Unsinking Bones",
        "text": "Thonjun forbids the water from fully taking you before He is ready. You cannot sink unless you choose to; while in water, you cannot Hide, and you leave a visible wake.",
        "sourceHash": "25FE625BC83E17B4997892CC1D092125D259C1EA4FF80BFE3D6BE4D7CEE10BB8"
      },
      {
        "value": 6,
        "name": "The Storm-Spine",
        "text": "Thonjun sets pressure, thunder, and tide into your backbone. You always know whether a storm or flood is coming before it arrives; if you don’t shout or drum a warning, gain Stress (1).",
        "sourceHash": "2A22E1F82C089CD743BE33EB6B446E126AA1A603E0CB0E654185D1597F09E583"
      },
      {
        "value": 7,
        "name": "The Wave-Borne",
        "text": "Thonjun teaches your body to ride force instead of resisting it. Once per scene, when you would be knocked Prone or forcibly moved, move 20ft in any direction instead and remain standing; afterward, suffer Stun (1).",
        "sourceHash": "3723C1CF440287699EE7BDBFEA511578CE5E38094D8132502DACFD2C2CCDD8B9"
      },
      {
        "value": 8,
        "name": "The Drowned Courtesy",
        "text": "Thonjun hears every choking prayer, and now so do you. You always know when a creature within 60ft is Air Deprived; while you can sense one, you cannot hear anything short of shouting, drums or gunfire.",
        "sourceHash": "F0113A010FABBB2C5D3299CF8E6C446065A7F4AA04F8425EF8758A53275D3ABE"
      },
      {
        "value": 9,
        "name": "The Captainless Dread",
        "text": "Thonjun hates crews without command when the waves rise. Once per scene, when allies within 30ft would panic, scatter, or Rout, shout or drum one clear command; those who obey do not Rout, but if any refuse suffer Stress (1).",
        "sourceHash": "1881867BB80502B8BA65CF065D6ADEBBFCD6EE205EFFA4C4CE4BD50FE3279197"
      },
      {
        "value": 10,
        "name": "The Wreck-Omen",
        "text": "Thonjun marks doomed passages before the sail is raised. Before a voyage, river-crossing, flood crossing, or storm march, ask the GM one word: Doomed?. If you knowingly allow others into a doomed passage, gain Stress (2).",
        "sourceHash": "DD0252E4E7F1C45D0FFE6125DEBD24594042E553225AB6D4F036E2E51EEB4191"
      }
    ],
    "Ynir God-Stains": [
      {
        "value": 1,
        "name": "The Seed-Belly",
        "text": "Ynir sets small hard seeds beneath your skin, warmest at belly, throat, and palms. As an Action, press one into soil, flesh, or a corpse; by dawn it sprouts edible growth enough for one meal. If you waste food, gain Stress (1).",
        "sourceHash": "04C29240D8BBF8180D58F6435B799F197A4EE8E3AD41B22CE1C4E2EF9D3ACEF2"
      },
      {
        "value": 2,
        "name": "The Straw-Blooded",
        "text": "Ynir dries your blood into pale sap and rustling chaff. Reduce incoming Bleed by 2; whenever you suffer Aflame, increase it by 1.",
        "sourceHash": "7D19A3A15BD0D9D2F41FE959F8024A437221435912B34321FEF56E11F91EB47C"
      },
      {
        "value": 3,
        "name": "The Reaping Arm",
        "text": "Ynir turns one forearm hard and hooked like a sickle haft. While holding a sickle, scythe, hoe, axe, or harvesting tool, your attacks inflict Entangle (1) as roots, straw, or cords catch the target; if you enter a field without a small blood offering, gain Stress (1).",
        "sourceHash": "667CF55E483CC2ED869F5CBC8592386B438EFD72CDF031E0DAA34F74FE232617"
      },
      {
        "value": 4,
        "name": "The Bee-Crowned",
        "text": "Ynir crowns you with the soft attention of pollinators. Bees, moths, and field insects gather near you and will not harm you; Once per scene, send the swarm at one creature within 30ft; it suffers Blind (2), this doesn’t take an Action. People find your presence unsettling indoors.",
        "sourceHash": "8B1862F819B74E4293255C573C97AB158F4A501EEEC876A45A95A0B6FCE72733"
      },
      {
        "value": 5,
        "name": "The Harvest-Hide",
        "text": "Ynir patches your skin with bark, straw, husk, and soft green shoots. Gain +1 AV to all hit locations; whenever you suffer Aflame, also suffer Pain (1).",
        "sourceHash": "FFFC005337ECF7A2A735805634B6E6AA53E9E78CA3E97E5AE34E4318DEBF4A46"
      },
      {
        "value": 6,
        "name": "The Sudden Sheaf",
        "text": "Ynir makes every handful of seed remember the whole field. Once per scene as an Action, scatter seed at a 5 ft area (r) spot within 30ft; grain, roots, and straw erupt, inflicting Entangle (2). If you burn useful growth, gain Stress (1).",
        "sourceHash": "49EB1FF8A405536C3281D6C8BB102F49BD2230B11390BAB6F2CD85F85E90EBBE"
      },
      {
        "value": 7,
        "name": "The Furrow Memory",
        "text": "Ynir lets tamed land remember every footstep. Once per scene, while standing in a field, pasture, garden, orchard, road, or worked land, ask the GM who last crossed, harmed, tended, or stole from it; the answer is one word and true.",
        "sourceHash": "20A7B4C4DAB8EFE5DCF5DF3180DCB9BA320D8F9D5D4B5406230BE90136F9E07D"
      },
      {
        "value": 8,
        "name": "The Labor Hunger",
        "text": "Ynir does not bless idle hands. Once per day, after one hour of planting, harvesting, cooking, mending, tending animals, or honest field labor, remove Stress (1); if you pass a full day without useful labor, gain Stress (1).",
        "sourceHash": "89CD7D3B6CEC07A4B956B022C7DAD05DE49FD3CCC3A73EC44B8EAB69192D56D9"
      },
      {
        "value": 9,
        "name": "The Cattle-Peace",
        "text": "Ynir settles the herd through your breath and posture. Domesticated animals within 30ft cannot Rout while you remain calm and visible; if you panic before them, gain Stress (1).",
        "sourceHash": "2A8798E95D6D4738B3806DD1E2241A77163445A0D7E91CDBEE43C9C3D94E9989"
      },
      {
        "value": 10,
        "name": "The Scarecrow Saint",
        "text": "Ynir teaches stillness to frighten wolves, thieves, and hungry things from the rows. As an Action, stand utterly still and make a Steel Quarrel against one creature within 30ft that can see you. On success, it cannot use a Move or Action while you spend your Action each turn maintaining the stillness. On failure, it resists the Scarecrow Saint and you cannot use this God-Stain on it again this scene.",
        "sourceHash": "62408ED7E1E2F48176C26AA2BF5A433800F1A07ABFA14ED98E37406527FF0B6F"
      }
    ]
  }
} as const);

export function getPowerContent(canonicalId: string): PowerItemDataV1 | undefined {
  return POWER_CONTENT_REGISTRY.find((entry) => entry.canonicalId === canonicalId);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}
