# Legacy Combat Review

This review compares the combat implementation in `Dropkick0/witch-iron` with the modular rebuild. The legacy repository is a design reference, not a source dependency.

## Mechanics retained

- A combat Check becomes a Quarrel against one or more targeted tokens.
- The winner is the attacker and absolute Net Hits contribute to Damage.
- The defender selects the initial Hit Location. The attacker may move the hit along the body map for 2 Hits per adjacent step. Torso connects to Head and all four limbs; each other location connects to Torso.
- Damage is `attacker Damage + remaining Net Hits - location Soak`, with a minimum of zero.
- Spending one point of weapon Battle Wear grants +1 Damage for the attack.
- Spending one point of armor Battle Wear grants +1d6 Soak for the attack.
- Injury bands are Deflected at 0, Minor at 1–3, Major at 4–6, and Severe at 7+.
- A Mob loses one body per 5 net Damage.
- Mob scale thresholds remain Small 5+, Medium 20+, Large 50+, and Huge 100+, providing 2–5 attacks respectively.
- A surviving Mob makes a Rout test when casualties reduce its scale.
- Overwhelm remains +20% at 2:1, +40% at 3:1, and +60% at 4:1 or greater.
- The legacy `+20` Gigantic size modifier is replaced by the current `+10` rule; Huge and Gigantic both use `+10` Damage and Soak.
- Formation visuals remain desirable, but are a presentation feature rather than a combat rule.

## Architecture retained in spirit, rebuilt in implementation

- Interactive chat cards should still show the Quarrel, location choice, Battle Wear choices, final Damage, casualties, and Injury creation.
- Specific Injury tables and Medical Aid/Surgery metadata should remain structured data.
- Multi-target attacks should resolve independently per target from one declared attack, producing separate immutable events.
- Mob formation followers should move with their leader, but they should be non-interactive visual representations rather than substitute Actors.

## Legacy behavior not carried forward

- Actor resolution by display name. The rebuild uses UUIDs so duplicate names and synthetic tokens are safe.
- Parsing chat HTML or `data-*` attributes as authoritative combat state.
- Storing workflow state in ad-hoc globals such as `game.witch.currentInjury`.
- Recalculating Damage separately in the Quarrel tracker, location dialog, chat renderer, and Battle Wear handler.
- Direct DOM mutation as synchronization. Chat cards will render from persisted workflow data and immutable events.
- Legacy compatibility branches for multiple Foundry generations. The rebuild targets Foundry V14.
- Automatic injury persistence before the final Battle Wear roll and GM/player confirmation.
- Ghost followers implemented as overhead Tiles without collision/lifecycle ownership. The visual concept remains, but its V14 implementation needs a dedicated scene adapter.

## Current 0.6.0 boundary

The deterministic rules package owns Hit Location movement, Damage, Battle Wear dice, Injury severity, Mob calculations, Weapon/Armor durability, destruction, and Armor aggregation. The Foundry system now owns migration-versioned Weapon, Armor, and Injury Item models, V14 Item sheets, validated equipment commands, and one public Actor combat profile.

Unlike the legacy system, source Item data is authoritative while effective Damage, effective AV, and destruction are derived. Embedded Items are resolved by ID under an Actor UUID, and multiple equipped Weapons produce an explicit ambiguity rather than a name-based or first-item selection.

Version 0.6.0 replaces the legacy pending-combat globals and DOM synchronization with one revisioned ChatMessage flag, validated `combat.*` commands, a native system socket, and an idempotent compensating resolution transaction. Repair automation, initiative, Mob persistence/formations, multi-target combat, and scene visuals remain deliberately deferred.
