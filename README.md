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
npm run audit:ui-interactions
```

Witch Iron 1.6.2 targets Foundry VTT V14 build 365. Version 1.6 established the responsive three-region Actor workspace, persistent integrated dock around Foundry's real `1–0` hotbar, staged GM Hub, compact Monster Quick Inspect, Campaign Clock instrument, and swappable Witch Iron and Neutral Proof themes. Version 1.6.1 corrected native-control handling, Clock containment, dock/hotbar geometry, focus restoration, interaction feedback, reduced motion, and the existing single-target combat-response presentation. Version 1.6.2 completes the maintenance line with responsive framed windows, compact and matched hit-location workflows, and accurate Battle Wear presentation without changing combat mechanics.

The interaction audit launches real GM and Player2 Foundry clients with `playwright-core`, exercises pointer and keyboard input, validates geometry and accessibility, checks cleanup, and writes its evidence outside the repository. Runtime configuration is supplied through environment variables; credentials are never stored:

```powershell
$env:FOUNDRY_URL = "http://127.0.0.1:30000"
$env:FOUNDRY_GM = "Gamemaster"
$env:FOUNDRY_PLAYER = "Player2"
$env:WI_UI_AUDIT_DIR = "C:\path\outside\repository\Witch-Iron-1.6.2-Audit"
npm run audit:ui-interactions
```

Use `npm run cert:live` only for the separately authorized two-client live certification pass. `npm run cert:visual -- <candidate-directory>` audits an existing visual package; it does not replace the interaction audit.

The system includes Foundry V14 `ActorSheetV2` sheets for Descendants and NPCs plus `ItemSheetV2` sheets for embedded Weapons, Armor, and Injuries. Ability/Score rolls, Conditions, equipment state, Wear, and Injury creation use the versioned command API exposed to the optional AI GM. The smoke command loads the built system bundle against a minimal V14-compatible runtime harness; it does not replace an in-Foundry test.

Version 0.6.0 adds a revision-checked, permission-aware one-on-one combat workflow persisted on ChatMessage flags. It carries Actor-backed Checks through Quarrel, defender-first Hit Location selection, attacker adjustment, two-sided Battle Wear commitment, and an idempotent GM resolution transaction that persists Wear, Injury, and Conditions exactly once. See [`docs/legacy-combat-review.md`](docs/legacy-combat-review.md) for the comparison with the earlier implementation.

The interactive card uses local-only anatomical drafts before confirmation. The persistent bottom dock presents the current permission-safe Actor, contextual Actions, Readiness, Anatomy, Effects, Gear, Responses, and Record drawers around Foundry's unchanged native `1–0` hotbar. Its geometry is derived from the currently usable viewport rather than a fixed sidebar width. The dock remains presentation-only: all persistent combat actions continue through `game.witchIron.api.commands.execute`.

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
The 1.6.1 interaction and lifecycle boundary is recorded in [`docs/1.6.1-interaction-reliability-architecture.md`](docs/1.6.1-interaction-reliability-architecture.md).
