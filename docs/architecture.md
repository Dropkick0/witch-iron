# Architecture

## Dependency direction

```text
Witch Iron rules document
          |
          v
  @witch-iron/rules <--- @witch-iron/contracts
          |                       ^
          v                       |
  Foundry system API -------------+
          ^
          |
  optional AI GM module ---> LLM provider (Groq first)
```

Dependencies point inward. The rules engine knows nothing about Foundry, chat messages, scenes, actors, Groq, prompts, or campaign prose.

## Ownership

### Rules package

Owns deterministic calculations and their versioned inputs and outputs: Checks, Reverse, Quarrels, Conditions, damage, Injuries, action economy, Magick/Faith accumulation, projects, advancement, and faction transitions.

Every random operation accepts injected randomness or an explicit roll. This makes replays and balance simulations possible.

### Foundry system

Owns Foundry documents, sheets, persistence, permissions, chat cards, combat integration, migrations, compendia, and presentation. It exposes a versioned `game.witchIron.api`; consumers must not reach into private actor fields.

### AI GM module

Owns provider configuration, prompts, tool dispatch, campaign/scene memory views, NPC portrayal, and proposed GM actions. It reads state through the public API and changes state only through validated commands.

The module must distinguish:

- **Narration:** free text with no state mutation.
- **Proposal:** a suggested rule or state change awaiting validation or confirmation.
- **Command:** a schema-validated operation executed by the system.
- **Event:** an immutable record of what the system actually did.

## Compatibility

Contracts carry a semantic API version. The Foundry system reports its supported contract version at runtime. An incompatible AI module disables mutation tools but may remain available for narration.

Campaign data will receive independent schema versions and migrations. Rules content IDs must remain stable even if names or prose change.

## Command boundary

The command union includes Checks, Quarrels, Conditions, `equipment.setEquipped`, `equipment.applyWear`, `equipment.setWear`, and `injury.create`. Commands return structured results and emit deeply immutable `witchIron.event` events. Equipment commands resolve Actors by UUID and embedded Items by ID, validate ownership and Item type, and finish validation before the first document update.

Read-only rule calculations remain available under `game.witchIron.api.checks` and `.quarrels`. Persistent mutations go through `.commands.execute()` so permission checks, validation, chat output, and event logging cannot be bypassed accidentally.

Deterministic combat previews and read-only Actor combat profiles are available under `game.witchIron.api.combat`. They do not mutate Actors or Items. The final transactional combat-resolution command, interactive cards, repair workflow, and Mob persistence remain deferred.

Actor sheet buttons also use this boundary. A Check names an actor stat (`muscle`, `robustness`, and so on, or NPC `score`); the command executor resolves the stored target from the Actor rather than trusting a caller-provided number.

## Foundry presentation layer

Descendant and NPC sheets use Foundry V14's `ActorSheetV2`; Weapon, Armor, and Injury sheets use `ItemSheetV2`. All are wrapped with `HandlebarsApplicationMixin`, use native form submission, and keep templates and CSS inside the system package. Actor sheets show embedded combat Items and open their system-owned sheets. The optional AI GM owns no sheets and does not register or replace system documents.

## Item data and derived profiles

`CONFIG.Item.dataModels` registers schema-versioned source models for `weapon`, `armor`, and `injury`. Source values contain base statistics, coverage, Wear, stable IDs, flags, and descriptive metadata. Effective Weapon Damage, effective Armor by Hit Location, partial/complete destruction, and aggregated durability are pure derivations in `@witch-iron/rules`.

The system adapter builds one canonical `ActorCombatProfile` from an Actor and embedded Items. It includes every Weapon, explicit Weapon-selection ambiguity, equipped Armor aggregation, base and final Soak by location, Injuries, and Trauma. Both future combat UI and the optional AI GM consume this public representation instead of duplicating calculations or reading chat HTML.

An offline harness loads both the TypeScript entry point and built browser bundle against a minimal mock of the V14 globals. This catches broken initialization, model/sheet registration, API publication, and sheet-to-command wiring before Foundry is available. Browser rendering and native form behavior still require an eventual Foundry integration pass.

## Security

Groq credentials belong to the AI module, never the game system or world documents. A relay endpoint is the production-safe default. A direct browser credential may be allowed only as an explicit development mode and should remain session-only.
