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

Campaign data has independent schema versions and migrations. Rules content IDs remain stable even if names or prose change.

Version 1.0 introduces one world-scoped revisioned Campaign record and dedicated `line` Actor documents. Campaign time and each Line have independent optimistic-concurrency boundaries. The rules registry owns all 29 Lineages, their one-to-one Projects, Project costs and thresholds, Legacy definitions, replacement previews, Elder quality, and Seasonal Action definitions. The Foundry layer owns only mutable Campaign and Line state.

## Command boundary

The command union includes Checks, Quarrels, Conditions, equipment and Injury commands, plus the revision-checked `combat.*` workflow. Commands return structured results and emit deeply immutable `witchIron.event` events. Equipment and combat commands resolve Actors by UUID and embedded Items by ID, validate ownership and Item type, and finish validation before the first document update.

Read-only rule calculations remain available under `game.witchIron.api.checks` and `.quarrels`. Persistent mutations go through `.commands.execute()` so permission checks, validation, chat output, and event logging cannot be bypassed accidentally.

Deterministic combat previews, read-only Actor combat profiles, workflow lookup, and legal-action lookup are available under `game.witchIron.api.combat`. The authoritative combat record is `flags.witchIron.combatWorkflow` on one ChatMessage; HTML is presentation only. Intermediate commands update only that record and card. `combat.resolve` is the sole transactional equipment/Condition/Injury or Mob-casualty mutation boundary and compensates failed document updates while keeping the workflow retryable.

Persistent Mob state is Actor-backed and exposed as frozen projections under `game.witchIron.api.mobs`. Ordered Mob Attacks persist in `flags.witchIron.mobAttackSequence`; every proceeding slot links to the ordinary combat workflow instead of reproducing Cover, Battle Wear, or Damage. Formation followers are capped, deterministic PIXI presentation owned by the authoritative Mob token and never create Foundry documents. Repair, initiative, action economy, and multi-target Mob allocation remain deferred.

Non-GM card actions use the native `system.witch-iron` socket. Exactly one active GM—the lexically first active GM user ID—executes and revalidates each represented user, workflow revision, Actor, Item, phase, and numeric input. The socket never applies payloads directly to documents.

The same socket carries typed `campaign.*` and `line.*` commands. Narrative Lineage proposals may originate with an owner, but the active GM remains authoritative for attestations, Project contributions, resources, members, relationships, Elders, and Campaign time. The API returns redacted copied/frozen projections and never exposes mutable Foundry documents.

Version 1.1 adds the GM Operations Hub as orchestration, not a second rules engine. One protected JournalEntry stores immutable previews, exact execution plans, random receipts, atomic batches, compensation/recovery records, and history. The active GM resolves all targets and revisions and delegates mutations only to typed domain commands. Effect dice are recorded in the committing batch before the first domain write. Chat is optional presentation; deleting or rerendering it cannot change Hub state. The detailed boundary is recorded in `docs/1.1.0-gm-operations-hub-contract.md`.

Actor sheet buttons also use this boundary. A Check names an actor stat (`muscle`, `robustness`, and so on, or NPC `score`); the command executor resolves the stored target from the Actor rather than trusting a caller-provided number.

## Foundry presentation layer

Descendant and NPC sheets use Foundry V14's `ActorSheetV2`; Weapon, Armor, and Injury sheets use `ItemSheetV2`. All are wrapped with `HandlebarsApplicationMixin`, use native form submission, and keep templates and CSS inside the system package. Actor sheets show embedded combat Items and open their system-owned sheets. The optional AI GM owns no sheets and does not register or replace system documents.

Combat cards use a reusable anatomical decision surface. Defender location selection and attacker path adjustment are client-local drafts until their explicit confirmation dispatches the appropriate revision-checked command. The selector consumes the canonical rules adjacency graph and combat profiles; it does not persist previews or reconstruct state from HTML.

Combat Workflow schema 4 preserves the schema-3 single-target path and adds one closed multi-target policy: canonical `Area (Rating)`. One ChatMessage and initiator Check own an immutable ordered set of Token branches. Each defender owns its response, Cover, Armor Wear, Damage, Injury, and Condition consequence; fixed attack resources and Weapon Battle Wear are shared. A response barrier prevents Cover or consequences until every live branch is committed or GM-resolved. Schemas 1–3 normalize in memory to a one-branch schema-4 view and historical documents are not bulk rewritten. While a response popup is open it is the only editable response surface; closing with Escape creates no command, revision, event, or receipt.

The persistent integrated dock is a frameless V14 `ApplicationV2` around Foundry's real native `1–0` hotbar. GM selection uses the selected or last-valid Scene Token; players use an owned selected/last-controlled Token and then their assigned character. Unowned selection cannot disclose or bind player data. One client geometry controller measures the visible Foundry chrome and centers both the native hotbar and dock reserve on the usable horizontal viewport. Actor, Item, Token, control, canvas, sidebar, player-list, hotbar-page, viewport, and user changes schedule one debounced read-only refresh. The dock never mutates an Actor or Item directly.

The Campaign Clock is a contained thin instrument. Ordinary controls remain inside its content box; only its help popover enters the browser top layer, where it maintains an eight-pixel viewport margin.

The UI follows the Witch Iron formatting guide's typography and hierarchy with locally bundled OFL fonts: IM FELL English Roman for body text, IM FELL English SC for headings and labels, and EB Garamond Bold for prominent numbers. Parchment surfaces, black category bars, thin outlines, and restrained crimson accents are scoped to Witch Iron applications and cards; no runtime font CDN is used.

## Item data and derived profiles

`CONFIG.Item.dataModels` registers schema-versioned source models for `weapon`, `armor`, and `injury`. Source values contain base statistics, coverage, Wear, stable IDs, flags, and descriptive metadata. Effective Weapon Damage, effective Armor by Hit Location, partial/complete destruction, and aggregated durability are pure derivations in `@witch-iron/rules`.

The system adapter builds one canonical `ActorCombatProfile` from an Actor and embedded Items. It includes Actor-derived base Damage and Soak, every Weapon, explicit Weapon-selection ambiguity, equipped Armor aggregation, final Soak by location, Injuries, and Trauma. Interactive combat and the optional AI GM consume this public representation instead of duplicating calculations or reading chat HTML.

An offline harness loads both the TypeScript entry point and built browser bundle against a minimal mock of the V14 globals. This catches broken initialization, model/sheet registration, API publication, and sheet-to-command wiring before Foundry is available. Browser rendering and native form behavior still require an eventual Foundry integration pass.

## Security

Groq credentials belong to the AI module, never the game system or world documents. A relay endpoint is the production-safe default. A direct browser credential may be allowed only as an explicit development mode and should remain session-only.
