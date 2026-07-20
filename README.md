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

The system currently includes Foundry V14 `ActorSheetV2` sheets for Descendants and NPCs. Ability/Score rolls and Condition changes use the same versioned command API exposed to the optional AI GM. The smoke command loads the built system bundle against a minimal V14-compatible runtime harness; it does not replace an in-Foundry test.

Version 0.4.0 adds deterministic combat calculations for Hit Location movement, Damage, Battle Wear, Mob casualties and scale, Rout triggers, and Overwhelm. See [`docs/legacy-combat-review.md`](docs/legacy-combat-review.md) for the comparison with the earlier interactive implementation.

See [`docs/architecture.md`](docs/architecture.md) for boundaries and [`docs/rules-decisions.md`](docs/rules-decisions.md) for provisional interpretations that must be reconciled with the living rules document.
