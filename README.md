# Witch Iron

Witch Iron is developed as three cooperating products:

- `packages/rules`: deterministic, Foundry-independent game rules.
- `systems/witch-iron`: the Foundry VTT system and its public integration API.
- `modules/witch-iron-ai-gm`: an optional AI GM module that uses that API.

The AI module is not required to play Witch Iron. The system never imports the AI module, and the rules package never imports Foundry or an LLM provider.

## Development

```bash
npm install
npm run check
npm test
npm run build
npm run smoke
```

The 0.5.0 automated baseline is 45 passing tests: 31 rules tests and 14 Foundry-system tests, followed by both production builds and the built-bundle V14 smoke harness.

The system includes Foundry V14 `ActorSheetV2` sheets for Descendants and NPCs plus `ItemSheetV2` sheets for embedded Weapons, Armor, and Injuries. Ability/Score rolls, Conditions, equipment state, Wear, and Injury creation use the versioned command API exposed to the optional AI GM. The smoke command loads the built system bundle against a minimal V14-compatible runtime harness; it does not replace an in-Foundry test.

Version 0.5.0 adds the persistent combat-data foundation: deterministic durability rules, migration-versioned Weapon/Armor/Injury data, equipment displays, validated mutation commands, and a canonical read-only Actor combat profile. Interactive combat resolution remains planned for 0.6.0. See [`docs/legacy-combat-review.md`](docs/legacy-combat-review.md) for the comparison with the earlier implementation.

## Source data and derived combat data

Item documents persist only authoritative source values such as base Damage, base Armor Value, coverage, Wear, equipped state, stable trait IDs, and Injury treatment metadata. Effective Damage, per-location effective AV, destruction state, and Actor combat profiles are derived from those source values by `@witch-iron/rules` and the system profile adapter. They are never independently editable state.

Read a profile without mutating documents:

```js
await game.witchIron.api.combat.profileForActor(actor.uuid, selectedWeaponItemId)
```

See [`docs/architecture.md`](docs/architecture.md) for boundaries and [`docs/rules-decisions.md`](docs/rules-decisions.md) for provisional interpretations that must be reconciled with the living rules document.
