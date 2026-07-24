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

## WI-RULE-006: Derived combat statistics and provisional Injury fallback

- Descendant base Damage is Muscle Bonus; Descendant base Soak is Robustness Bonus.
- NPC base Damage and Soak use `system.stats.damage` and `system.stats.soak`.
- Effective embedded Weapon Damage adds to base Damage. NPC `system.stats.weaponDamage` is used only when the NPC has no selected embedded Weapon.
- Descendant location Soak adds effective equipped embedded Armor to Robustness Bonus.
- NPC location Soak adds NPC Soak, legacy scalar Armor Value, and effective equipped embedded Armor.
- Embedded Armor remains additive by location for 0.6.0; this does not settle the final Armor-stacking rule.
- The legacy specific-location labels are stored as stable deterministic rules data. The legacy table contains inconsistent and non-rated effects outside the current Condition schema. Until the living rules document provides a reconciled table, 0.6.0 clearly labels generated descriptions as provisional and applies a generic schema-valid fallback: Minor applies Pain, Major applies location-aware Trauma 2, and Severe applies location-aware Trauma 3 plus Bleed. This is unresolved content, not a silent rewrite of the rulebook.

## Unresolved blockers

- Encumbrance capacity is stated as both `(MB + RB) x 2` and `(MB + RB) x 3`.
- Side initiative in v4 conflicts with individual initiative in the legacy VTT.
- Attack/Action/extra-turn stacking needs a formal timing rule.
- Scores above 100 require explicit success, Critical, and Fumble behavior.
- Exact Armor stacking limitations remain unresolved; the current additive profile is provisional.
- Whether multiple Weapons may remain equipped simultaneously remains unresolved; 0.6.0 requires an explicit selection when more than one is equipped.
- The full repair workflow and failed-repair destruction remain unresolved.
- Specific Injury prose and non-rated legacy effects still require line-by-line reconciliation with the living rules document.

## 1.0 Campaign and Line foundation decisions

- **Project silver frequency/timing:** 1.0 displays the listed next-Rating amount and records GM-attested `reportedSilverPaid` per contribution. It does not deduct or claim to verify silver. Whether payment occurs per action or per Rating remains unresolved.
- **Project XP timing/reversal:** 1.0 awards no XP. XP timing, cancellation, and compensation must be settled before automation.
- **Project Access/Gravity:** stable effect-entry structure is reserved, but absent rules content displays “Project effect content not yet encoded.”
- **Shared versus personal Lines:** the model is cardinality-neutral. Worlds may hold multiple Lines and Lines may have multiple owners; setup history does not derive from current users.
- **Multiple active Descendants:** 1.0 permits one active member per Line and fails closed on a second. A future explicit campaign option must define multi-active behavior.

## 1.1 GM Operations Hub decisions

- Manual Condition sources are authored by the server and reversible. Clients supply only the source kind and label.
- Registered external Hub providers are disabled in 1.1.
- The hidden Hub JournalEntry rejects ordinary sheet access and direct update/delete operations.
- Meteoric Iron prevents Weapon Battle Wear only; audited direct durability Wear remains legal.
- Condition changes never trigger the mortal d6 automatically.
- Custom non-percentile Quarrels, free Luck adjustment, trusted final Hits, and arbitrary formulas remain deferred.
- Preview may record selection, Damage, location, and Check randomness. Effect dice for Armor Wear, Injury specificity/quantity, and Mob Area materialize only in a persisted committing batch.
- Independent structured Area Harm forces Torso. Canonical Called Shot targeting is not a legal Area substitute.
