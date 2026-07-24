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

Version 1.1.0 adds the GM Operations Hub Foundation while retaining the complete Campaign, Line, combat, anatomy, Cover, Combat Instinct, Mob, and formation regression suite.

The system includes Foundry V14 `ActorSheetV2` sheets for Descendants and NPCs plus `ItemSheetV2` sheets for embedded Weapons, Armor, and Injuries. Ability/Score rolls, Conditions, equipment state, Wear, and Injury creation use the versioned command API exposed to the optional AI GM. The smoke command loads the built system bundle against a minimal V14-compatible runtime harness; it does not replace an in-Foundry test.

Version 0.6.0 adds a revision-checked, permission-aware one-on-one combat workflow persisted on ChatMessage flags. It carries Actor-backed Checks through Quarrel, defender-first Hit Location selection, attacker adjustment, two-sided Battle Wear commitment, and an idempotent GM resolution transaction that persists Wear, Injury, and Conditions exactly once. See [`docs/legacy-combat-review.md`](docs/legacy-combat-review.md) for the comparison with the earlier implementation.

The interactive card uses local-only anatomical drafts before confirmation, and the system-owned lower-left Combat Readiness HUD presents the selected Actor's Damage, Weapon Wear, per-location Soak/AV/Armor Wear/Trauma, Conditions, and Injuries. The HUD is read-only and all persistent combat actions continue through `game.witchIron.api.commands.execute`.

The 1.0 Line Dashboard is a dedicated `line` Actor sheet. One revisioned world Campaign Clock supplies shared Year, Season, and phase state. Lineage unlocks, Projects, Heirs, Legacy, members, relationships, and Living Elders use the same validated command/event/receipt boundary and frozen API consumed by the optional AI-GM. See [`docs/1.0.0-campaign-line-state-contract.md`](docs/1.0.0-campaign-line-state-contract.md).

The 1.1 GM Operations Hub is a GM-only, revisioned orchestration surface for batch Conditions, percentile Quarrels, direct Harm, canonical Injuries, audited Wear, and Mob/Rout navigation. Prepared previews receipt all authoritative randomness before mutation; atomic batches compensate in reverse order and persist recovery plans when an inverse cannot complete. Disabled providers remain visible with explicit reasons. See [`docs/1.1.0-gm-operations-hub-foundation-contract.md`](docs/1.1.0-gm-operations-hub-foundation-contract.md).

## Source data and derived combat data

Item documents persist only authoritative source values such as base Damage, base Armor Value, coverage, Wear, equipped state, stable trait IDs, and Injury treatment metadata. Effective Damage, per-location effective AV, destruction state, and Actor combat profiles are derived from those source values by `@witch-iron/rules` and the system profile adapter. They are never independently editable state.

Read a profile without mutating documents:

```js
await game.witchIron.api.combat.profileForActor(actor.uuid, selectedWeaponItemId)
await game.witchIron.api.combat.workflowForMessage(message.uuid)
await game.witchIron.api.combat.legalActionsForWorkflow(message.uuid)
```

See [`docs/architecture.md`](docs/architecture.md) for boundaries and [`docs/rules-decisions.md`](docs/rules-decisions.md) for provisional interpretations that must be reconciled with the living rules document.
