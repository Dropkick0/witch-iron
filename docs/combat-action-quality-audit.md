# Combat Action and Weapon Quality Audit

This handoff records the authoritative rules used by the 0.7 combat-action correction. The source is the supplied rulebook (`Witch Iron.md`, Weapon Qualities and Combat sections); that source currently lives outside the repository. Runtime code consumes stable IDs only; it never parses Item names, descriptions, or quality display prose.

## Implemented stable quality IDs

| Stable ID | Authoritative rule | Implemented boundary |
| --- | --- | --- |
| `accurate:N` | Gain `N` Hits when attacking. | Required attack Check source. |
| `inaccurate:N` | Suffer `N` fewer Hits when attacking. | Required attack Check source. |
| `defend:N` | Gain `N` Hits when defending. | Required Weapon-response Check source. |
| `brutal:N` | Gain `N` Damage. | Added once during server damage resolution and preview. |
| `area:N` | Damage everyone within an `N × 5 ft` radius. | Marks the attack as Area, forces Torso, and makes Called Shot illegal. Multi-target orchestration remains deferred. |
| `shield:N` | Add `N` AV while defending; a Shield may use Melee to defend against ranged attacks. | Enables an equipped melee Shield response to ranged attacks and adds its AV during resolution. |
| `superficial` | Double effective AV at the struck location. | Doubles effective armor during server damage resolution and preview. |
| `meteoric-iron` | The material cannot be damaged and cannot be used for Battle Wear. | Weapon Battle Wear is capped at zero in the UI and rejected by the command boundary. |

Ratings must be positive integers. Unknown spellings and prose such as `Accurate 2` are not interpreted.

## Explicitly blocked qualities

Unsupported stable IDs cause the combat command to fail closed instead of silently ignoring mechanics. Important blocked cases include:

- `rend:N`: the rule damages Armor Value, but layered-armor allocation is not defined. It cannot be implemented safely by choosing an arbitrary Armor Item.
- `pistol`: the rule gives a ranged weapon a second melee attack mode. The current Weapon action has one authoritative mode, so accepting this without a typed multi-mode action would be misleading.
- `reload:N`, Ammo, Multi-Barrel, Multi-shot, Single Use, Hazardous, Exhaust, Cavalry, Reach, and other stateful qualities: these require ammunition, attacks/readiness, movement, mounted state, or additional target/effect state not present in the current combat workflow.
- Aflame, Bleed, Entangle, Stun, Disrupt, Blade-Trap, Fragile, Gunpowder, and Wrap: these require typed post-hit effects or special outcome commands before they can mutate state safely.

This is a deliberate content gate: displaying one of these qualities is not treated as mechanical support.

## Maneuver rules and current validation

- Dodge is the player-facing name for the former Light-Foot defense. Persisted `lightFoot` records normalize to the same Dodge definition; it is not a second response.
- Give Ground is available only on Dodge and retains `+2 Hits`, ten feet of forced movement, and the recorded consecutive-use warning.
- A Weapon response requires an equipped, configured melee Weapon. Against ranged attacks it additionally requires `shield:N`.
- Brace grants `+2 Hits` and prevents counter-injury, but is offered and accepted only when the Actor has the structured `flags.witchIron.braceReady` state. No character-sheet maneuver toggle was added. A future round-state command must own this flag.
- Charge requires an equipped, configured melee Weapon attack.
- Called Shot requires a canonical general location and units-table index, applies `−4 Hits` once, bypasses normal location selection, and is illegal for Area attacks.
- Charge and Called Shot can coexist only when both rules independently pass.

## Exact migration order

1. Resolve an exact stable `catalogId` through the authoritative catalog map.
2. Otherwise preserve mechanics explicitly stored in legacy source data or stable `mode:*` / `check:*` metadata.
3. NPC Weapons may use `score` only after their attack mode is otherwise known, because NPCs intentionally use their general Score.
4. Everything else receives renderable provisional values and `configurationStatus: needsConfiguration` with `mechanicsSource: provisional`.

Range is never used to classify attack mode. A provisional Weapon cannot display an Attack button, enter a Check Builder as equipment, or pass a combat command until its Attack Type and governing Check are explicitly confirmed.
