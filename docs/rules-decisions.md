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

## Unresolved blockers

- Encumbrance capacity is stated as both `(MB + RB) x 2` and `(MB + RB) x 3`.
- Side initiative in v4 conflicts with individual initiative in the legacy VTT.
- Attack/Action/extra-turn stacking needs a formal timing rule.
- Scores above 100 require explicit success, Critical, and Fumble behavior.
