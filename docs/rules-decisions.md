# Provisional Rules Decisions

This file records executable interpretations without silently rewriting the living rules document.

## WI-RULE-001: Core Check Hits

- Roll `d100` equal to or under the modified target to succeed.
- On success, base Hits equal the tens digit (`42` gives `+4`; `09` gives `+0`).
- On failure, Hits equal the target's tens digit minus the roll's tens digit (`56` versus `63` gives `-1`).
- A successful `01-05` or successful double is a Critical and has at least `+6 Hits`.
- A failed `96-100` or failed double is a Fumble and has at most `-6 Hits`.
- Hit modifiers apply after the natural result.

Open question: confirm whether the document's alternate `95-00` wording exists intentionally and whether difficulty may raise a target above 100.

## WI-RULE-002: Quarrel outcomes

- Net Hits are initiator Hits minus opposition Hits.
- `+1` or more: Victory.
- `0`: Victory at a Cost.
- `-1` or less: Failure.

## WI-RULE-003: Combat Damage and Hit Locations

- The defender selects the initial Hit Location.
- The attacker may move the location through the body adjacency map by spending `2 Hits` per step.
- Damage is `attacker Damage + remaining Net Hits - location Soak`, minimum `0`.
- Injury severity is Deflected at `0`, Minor at `1–3`, Major at `4–6`, and Severe at `7+`.
- One weapon Battle Wear grants `+1 Damage`; one armor Battle Wear grants `+1d6 Soak`.

## WI-RULE-004: Mobs and Overwhelm

- Mobs lose one body per `5 net Damage`.
- Scales are Small at `5`, Medium at `20`, Large at `50`, and Huge at `100` bodies.
- Those scales grant `2`, `3`, `4`, and `5` Mob attacks respectively.
- A surviving Mob tests Rout when it drops a scale.
- Overwhelm grants `+20%` at `2:1`, `+40%` at `3:1`, and `+60%` at `4:1` or greater.
- Huge and Gigantic creatures both apply `+10` Damage and Soak; the legacy VTT's `+20` Gigantic value is obsolete.

## WI-RULE-005: Equipment durability and aggregation

- Effective Weapon Damage is `max(0, base Damage - Wear)`.
- Effective Armor Value at a covered Hit Location is `max(0, base AV - Wear at that location)`.
- Weapon Wear capacity equals base Damage. Armor Wear capacity at each covered location equals base AV.
- Validated commands clamp Wear to capacity; Item source validation rejects direct values above capacity. This prevents negative effective values while preserving an explicit destroyed state at zero effectiveness.
- Wear at uncovered Armor locations is invalid and cannot partially update the Item.
- An Armor location is destroyed when its effective AV reaches zero. An Armor Item is completely destroyed when every covered location is destroyed.
- Equipped Armor Items currently aggregate by adding their effective AV at each covered location. An NPC's existing scalar Armor Value applies at every location and is added to embedded Armor until the exact Armor stacking rule is resolved.
- Multiple Weapons may be marked equipped, but the combat profile does not silently choose one. A caller must supply an equipped embedded Item ID or handle the reported ambiguity.
- Repair automation is intentionally absent. Trade Checks, tools, time, failed-repair consequences, and possible destruction require a later validated workflow.

## Unresolved blockers

- Encumbrance capacity is stated as both `(MB + RB) x 2` and `(MB + RB) x 3`.
- Side initiative in v4 conflicts with individual initiative in the legacy VTT.
- Attack/Action/extra-turn stacking needs a formal timing rule.
- Scores above 100 require explicit success, Critical, and Fumble behavior.
- Exact Armor stacking limitations remain unresolved; the current additive profile is provisional.
- Whether multiple Weapons may remain equipped simultaneously remains unresolved; 0.5.0 surfaces ambiguity.
- The full repair workflow and failed-repair destruction remain unresolved.
