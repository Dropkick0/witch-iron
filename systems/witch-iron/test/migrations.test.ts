import test from "node:test";
import assert from "node:assert/strict";
import { collectMigratableActors, migrateActorCasting, migrateActorFrom060, migrateAlchemyFoundation, migrateCampaignFoundation, migrateConcoctionItem, migrateInventoryFoundation, migrateLegacyInjuryData, migrateLegacyMobState, migrateLegacyWeaponData, migrateMedicalFoundation, migratePowerItem, migrateRulesFoundation } from "../src/migrations.ts";
import { defaultCraftingWorldState } from "../src/alchemy-state.ts";
import { emptyActorEffectState, manualConditionContribution } from "../src/effect-state.ts";
import { defaultCombatInstinctProfile, normalizeCombatInstinctProfile } from "../src/combat-instincts.ts";
import { defaultCommerceState, normalizeCommerceState } from "../src/commerce-state.ts";
import { defaultMedicalState } from "../src/medical-state.ts";
import { emptySituationalGrantLedger } from "../src/rules-state.ts";
import { emptyResolutionIndex } from "../src/resolution-state.ts";

test("1.5 migration initializes empty rule and resolution state idempotently without inventing history", async () => {
  const priorGame = (globalThis as any).game;
  const values = new Map<string, unknown>([
    ["witch-iron.situationalGrantLedger", undefined],
    ["witch-iron.resolutionIndex", { schemaVersion: 99, records: [{ arbitrary: true }] }],
  ]);
  const writes: string[] = [];
  (globalThis as any).game = { settings: {
    get(namespace: string, key: string) { return values.get(`${namespace}.${key}`); },
    async set(namespace: string, key: string, value: unknown) {
      writes.push(`${namespace}.${key}`);
      values.set(`${namespace}.${key}`, structuredClone(value));
    },
  } };
  try {
    await migrateRulesFoundation();
    assert.deepEqual(values.get("witch-iron.situationalGrantLedger"), emptySituationalGrantLedger());
    assert.deepEqual(values.get("witch-iron.resolutionIndex"), emptyResolutionIndex());
    assert.equal(writes.length, 2);
    await migrateRulesFoundation();
    assert.equal(writes.length, 2);
  } finally {
    (globalThis as any).game = priorGame;
  }
});

test("1.2 worlds migrate to an empty fail-closed 1.3 Commerce ledger without inventing history", () => {
  assert.deepEqual(normalizeCommerceState(undefined), defaultCommerceState());
  const migrated = normalizeCommerceState({
    schemaVersion: 0,
    revision: 3,
    transactions: [{ transactionId: "legacy-review", status: "needsRecovery" }],
    hiredServices: [],
    events: [],
    receipts: [],
    migrationWarnings: ["GM review required"],
  });
  assert.equal(migrated.schemaVersion, 1);
  assert.equal(migrated.revision, 3);
  assert.equal(migrated.transactions.length, 1);
  assert.deepEqual(migrated.hiredServices, []);
  assert.deepEqual(migrated.migrationWarnings, ["GM review required"]);
});

test("1.3 medical migration initializes an empty ledger and migrates world and embedded Diseases without healing or inference", async () => {
  const update = async function(this: any, patch: Record<string, unknown>) {
    for (const [key, value] of Object.entries(patch)) {
      if (key === "system.legacy") this.system.legacy = structuredClone(value);
      else if (key === "system.state") this.system.state = structuredClone(value);
      else if (key.startsWith("system.")) this.system[key.slice(7)] = structuredClone(value);
    }
  };
  const worldDisease: any = {
    documentName: "Item", uuid: "Item.trench", type: "disease",
    system: { diseaseId: "trenchBite", legacyNote: "preserve source" }, update,
  };
  const embeddedUnknown: any = {
    documentName: "Item", uuid: "Actor.patient.Item.unknown", type: "disease",
    system: { diseaseId: "Homebrew Fever", description: "Unknown prose remains inert." }, update,
  };
  const injurySystem = {
    canonicalEntryId: "head.eye.left.8", treated: false, active: true,
    resolvedEffects: [{ lifecycle: "active", definition: { type: "ratedCondition", condition: { id: "blind", rating: 1 } } }],
  };
  const injury: any = {
    documentName: "Item", uuid: "Actor.patient.Item.injury", type: "injury",
    system: structuredClone(injurySystem), update,
  };
  const actor: any = {
    documentName: "Actor", uuid: "Actor.patient",
    system: {
      conditions: [{ id: "blind", rating: 1 }],
      effects: { schemaVersion: 2, revision: 17, anatomy: { schemaVersion: 1, profileId: "humanoid", revision: 9, parts: {} } },
      commerceMarker: { preserved: true },
    },
    items: [embeddedUnknown, injury],
  };
  const settings = new Map<string, unknown>();
  const priorGame = (globalThis as any).game;
  (globalThis as any).game = {
    settings: {
      get: (_scope: string, key: string) => settings.get(key),
      set: async (_scope: string, key: string, value: unknown) => { settings.set(key, structuredClone(value)); },
    },
    items: [worldDisease],
    actors: [actor],
    scenes: [],
  };
  try {
    const protectedActorState = structuredClone(actor.system);
    await migrateMedicalFoundation();
    assert.deepEqual(settings.get("medicalState"), defaultMedicalState());
    assert.equal(worldDisease.system.diseaseId, "trench-bite");
    assert.equal(worldDisease.system.currentHits, 2);
    assert.equal(embeddedUnknown.system.state, "needsGmRuling");
    assert.equal(embeddedUnknown.system.legacy.unmapped, true);
    assert.equal(embeddedUnknown.system.diseaseId, "Homebrew Fever");
    assert.deepEqual(actor.system, protectedActorState);
    assert.deepEqual(injury.system, injurySystem);
    const first = structuredClone({
      medical: settings.get("medicalState"),
      worldDisease: worldDisease.system,
      unknownDisease: embeddedUnknown.system,
      actor: actor.system,
      injury: injury.system,
    });
    await migrateMedicalFoundation();
    assert.deepEqual({
      medical: settings.get("medicalState"),
      worldDisease: worldDisease.system,
      unknownDisease: embeddedUnknown.system,
      actor: actor.system,
      injury: injury.system,
    }, first);
  } finally {
    (globalThis as any).game = priorGame;
  }
});

test("Combat Instinct profiles fail closed on unknown policy IDs", () => {
  const valid = defaultCombatInstinctProfile();
  assert.deepEqual(normalizeCombatInstinctProfile({}), valid);
  assert.deepEqual(
    normalizeCombatInstinctProfile({ coverPolicy: {}, battleWearPolicy: {} }),
    valid,
  );
  assert.throws(() => normalizeCombatInstinctProfile({ ...valid, locationPolicy: "parse-the-label" }), /Unknown location policy/);
  assert.throws(() => normalizeCombatInstinctProfile({ ...valid, battleWearPolicy: { ...valid.battleWearPolicy, defensiveGoal: "guess" } }), /Unknown defensive Battle Wear goal/);
});

test("Weapon migration never infers ranged mode from Range and marks ambiguous mechanics for review", () => {
  const rangeOnly = migrateLegacyWeaponData({ schemaVersion: 1, range: 1, traitIds: [] }, false);
  assert.equal(rangeOnly.attackMode, "melee");
  assert.equal(rangeOnly.configurationStatus, "needsConfiguration");
  const migrated = migrateLegacyWeaponData({ schemaVersion: 2, range: 1, attackMode: "ranged", checkStatId: "muscle", traitIds: [] }, false);
  assert.equal(migrated.configurationStatus, "needsConfiguration");
  assert.equal(migrated.mechanicsSource, "provisional");
  // The provisional render value is not authoritative and cannot enter combat.
  assert.equal(migrated.attackMode, "ranged");
});

test("Weapon migration uses exact catalog IDs and explicit stable mechanics without name matching", () => {
  const catalog = migrateLegacyWeaponData({ schemaVersion: 1, catalogId: "witch-iron.weapon.long-sword", range: 1 }, false);
  assert.deepEqual({ status: catalog.configurationStatus, source: catalog.mechanicsSource, mode: catalog.attackMode, check: catalog.checkStatId },
    { status: "configured", source: "catalog", mode: "melee", check: "muscle" });
  const explicit = migrateLegacyWeaponData({ schemaVersion: 1, range: 1, attackMode: "melee", checkStatId: "finesse", traitIds: [] }, false);
  assert.deepEqual({ status: explicit.configurationStatus, source: explicit.mechanicsSource, mode: explicit.attackMode, check: explicit.checkStatId },
    { status: "configured", source: "explicit", mode: "melee", check: "finesse" });
  const npc = migrateLegacyWeaponData({ schemaVersion: 1, traitIds: ["mode:melee"] }, true);
  assert.equal(npc.checkStatId, "score");
  assert.equal(npc.configurationStatus, "configured");
  assert.equal(migrateLegacyWeaponData({ schemaVersion: 1, catalogId: "weapon.bomb", traitIds: ["area:2"] }, false).areaIncludesSelf, true);
  assert.equal(migrateLegacyWeaponData({ schemaVersion: 1, catalogId: "weapon.blunderbuss", traitIds: ["area:1"] }, false).areaIncludesSelf, false);
});

test("1.2 inventory migration matches only high-confidence catalog mechanics and is idempotent", async () => {
  const makeItem = (id: string, name: string, baseDamage: number): any => {
    const value: any = {
      documentName: "Item", id, uuid: `Actor.inventory-migration.Item.${id}`, type: "weapon", name,
      system: { schemaVersion: 4, baseDamage, wear: 1, equipped: false, commandReceipts: [{ commandId: "old" }] },
      async update(changes: Record<string, unknown>) {
        for (const [key, nested] of Object.entries(changes)) if (key.startsWith("system.")) value.system[key.slice(7)] = structuredClone(nested);
      },
    };
    return value;
  };
  const exact = makeItem("dirk", "Dirk", 3);
  const ambiguous = makeItem("wrong-dirk", "Dirk", 99);
  const actor: any = {
    documentName: "Actor", uuid: "Actor.inventory-migration", type: "descendant",
    system: { encumbrance: { carried: 7 } },
    items: { *[Symbol.iterator]() { yield exact; yield ambiguous; } },
    async update(changes: Record<string, unknown>) {
      if (changes["system.inventory"]) actor.system.inventory = structuredClone(changes["system.inventory"]);
    },
  };
  await migrateInventoryFoundation(actor);
  assert.equal(exact.system.catalogId, "weapon.dirk");
  assert.equal(exact.system.configurationStatus, "configured");
  assert.equal(exact.system.damageBonusStatId, "muscle");
  assert.equal(exact.system.wear, 1);
  assert.deepEqual(exact.system.commandReceipts, [{ commandId: "old" }]);
  assert.equal(ambiguous.system.catalogId, "");
  assert.equal(ambiguous.system.configurationStatus, "needsConfiguration");
  assert.equal(actor.system.inventory.legacyManualEncumbrance, 7);
  assert.equal(actor.system.inventory.migrationWarnings.length, 1);
  const snapshot = structuredClone({ inventory: actor.system.inventory, exact: exact.system, ambiguous: ambiguous.system });
  await migrateInventoryFoundation(actor);
  assert.deepEqual({ inventory: actor.system.inventory, exact: exact.system, ambiguous: ambiguous.system }, snapshot);
});

test("known 0.6 Injuries migrate by exact IDs without reading display prose", () => {
  const migrated = migrateLegacyInjuryData({
    schemaVersion: 1, generalLocation: "head", specificLocationId: "head-left-eye-5", specificLocationLabel: "wrong prose",
    damage: 8, severity: "severe", description: "not authoritative", effect: "not authoritative", appliedConditions: [{ id: "blind", rating: 99 }], treatmentType: "", treatmentDifficulty: 0, stabilized: false, treated: false,
  });
  assert.equal(migrated.canonicalEntryId, "head.eye.left.8");
  assert.equal(migrated.targetId, "head.eye.left");
  assert.equal(migrated.resolvedEffects[0]?.definition.type, "anatomy");
  assert.equal(migrated.treatment.procedureId, "eyeReinsertion");
});

test("early structured Injuries migrate dotted body-part keys to Foundry-safe stable IDs", () => {
  const current = migrateLegacyInjuryData({
    schemaVersion: 1, generalLocation: "head", specificLocationId: "head-left-eye-5", damage: 8,
    severity: "severe", description: "", effect: "", appliedConditions: [], treatmentType: "surgery",
    treatmentDifficulty: 6, stabilized: false, treated: false,
  });
  current.resolvedEffects[0]!.targetInstanceIds = ["humanoid.007"];
  const remigrated = migrateLegacyInjuryData(current as any);
  assert.deepEqual(remigrated.resolvedEffects[0]?.targetInstanceIds, ["humanoid-007"]);
});

test("unknown legacy Injuries stay visible and mechanically inert", () => {
  const migrated = migrateLegacyInjuryData({ schemaVersion: 1, generalLocation: "torso", specificLocationId: "homebrew", damage: 4, severity: "major", description: "Lost all limbs", effect: "Dead", appliedConditions: [], treatmentType: "none", treatmentDifficulty: 0, stabilized: false, treated: false });
  assert.equal(migrated.canonicalEntryId, null);
  assert.equal(migrated.legacy?.unmapped, true);
  assert.deepEqual(migrated.resolvedEffects, []);
});

test("historical quantity loss never rolls and immediate instructions migrate as history", () => {
  const digits = migrateLegacyInjuryData({ schemaVersion: 1, generalLocation: "leftArm", specificLocationId: "leftArm-left-hand-1", damage: 8, severity: "severe", description: "", effect: "", appliedConditions: [], treatmentType: "none", treatmentDifficulty: 0, stabilized: false, treated: false });
  assert.equal(digits.resolvedEffects.find((value) => value.definition.type === "quantityLoss")?.resolution, "legacyUnknown");
  const prone = migrateLegacyInjuryData({ schemaVersion: 1, generalLocation: "head", specificLocationId: "head-jaw-2", damage: 4, severity: "major", description: "", effect: "", appliedConditions: [], treatmentType: "none", treatmentDifficulty: 0, stabilized: false, treated: false });
  assert.equal(prone.resolvedEffects.find((value) => value.definition.type === "immediateInstruction")?.instructionState, "historical");
});

test("Actor migration preserves existing Conditions as legacy sources, not Injury ownership", async () => {
  const injury: any = { documentName: "Item", id: "old", uuid: "Actor.a.Item.old", type: "injury", system: { schemaVersion: 1, generalLocation: "head", specificLocationId: "head-nose-1", damage: 1, severity: "minor", description: "", effect: "Pain 1", appliedConditions: [{ id: "pain", rating: 1 }], treatmentType: "none", treatmentDifficulty: 0, stabilized: false, treated: false }, async update(changes: Record<string, unknown>) { for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) injury.system[key.slice(7)] = value; } };
  const weapon: any = { documentName: "Item", id: "old-sword", uuid: "Actor.a.Item.old-sword", type: "weapon", system: { schemaVersion: 1, range: 0 }, async update(changes: Record<string, unknown>) { for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) weapon.system[key.slice(7)] = value; } };
  const actor: any = { documentName: "Actor", uuid: "Actor.a", name: "Legacy", system: { conditions: [{ id: "pain", rating: 4 }] }, items: { get(id: string) { return id === injury.id ? injury : id === weapon.id ? weapon : undefined; }, *[Symbol.iterator]() { yield injury; yield weapon; } }, async update(changes: Record<string, unknown>) { if (changes["system.effects"]) actor.system.effects = changes["system.effects"]; if (changes["system.conditions"]) actor.system.conditions = changes["system.conditions"]; } };
  await migrateActorFrom060(actor);
  assert.equal(actor.system.effects.revision, 1);
  assert.equal(actor.system.effects.manualContributions[0].sourceType, "legacy");
  assert.equal(actor.system.effects.manualContributions[0].id, "legacy-condition:Actor.a:0");
  assert.equal(actor.system.conditions[0].rating, 4);
  assert.equal(injury.system.resolvedEffects.find((value: any) => value.definition.type === "ratedCondition").lifecycle, "inactive");
  assert.deepEqual({ schemaVersion: weapon.system.schemaVersion, attackMode: weapon.system.attackMode, checkStatId: weapon.system.checkStatId,
    configurationStatus: weapon.system.configurationStatus, mechanicsSource: weapon.system.mechanicsSource },
  { schemaVersion: 5, attackMode: "melee", checkStatId: "muscle", configurationStatus: "needsConfiguration", mechanicsSource: "provisional" });
  assert.deepEqual(weapon.system.commandReceipts, []);
  const firstState = structuredClone(actor.system.effects);
  await migrateActorFrom060(actor);
  assert.deepEqual(actor.system.effects, firstState);
});

test("1.1 migration adds reversible provenance to legacy manual effects without inferring presets or groups", async () => {
  const effects: any = emptyActorEffectState();
  effects.revision = 2;
  const contribution: any = manualConditionContribution("manual:old", { id: "pain", rating: 1 }, "manual", 50);
  delete contribution.manualSource;
  effects.manualContributions.push(contribution);
  effects.schemaVersion = 1;
  const actor: any = {
    documentName: "Actor", uuid: "Actor.manual-old", name: "Manual legacy",
    system: { conditions: [], effects },
    items: { *[Symbol.iterator]() {} },
    async update(changes: Record<string, unknown>) {
      if (changes["system.effects"]) actor.system.effects = structuredClone(changes["system.effects"]);
      if (changes["system.conditions"]) actor.system.conditions = structuredClone(changes["system.conditions"]);
    },
  };
  await migrateActorFrom060(actor);
  assert.deepEqual(actor.system.effects.manualContributions[0].manualSource, {
    kind: "gmManual",
    label: "Migrated manual effect",
    sourceUuid: "WitchIron.GmHub.Migration.Actor.manual-old.manual:old",
    authoredByUserId: "migration",
    reversible: true,
  });
  assert.equal("gmHubPresets" in actor.system, false);
  assert.equal("gmHubGroups" in actor.system, false);
  const first = structuredClone(actor.system.effects);
  await migrateActorFrom060(actor);
  assert.deepEqual(actor.system.effects, first);
});

test("Actor migration imports legacy Conditions when the new DataModel supplied an empty default effect state", async () => {
  const actor: any = {
    documentName: "Actor", uuid: "Actor.default-effects", name: "Legacy with defaults",
    system: { conditions: [{ id: "pain", rating: 4 }], effects: emptyActorEffectState() },
    items: { *[Symbol.iterator]() {} },
    async update(changes: Record<string, unknown>) {
      if (changes["system.effects"]) actor.system.effects = changes["system.effects"];
      if (changes["system.conditions"]) actor.system.conditions = changes["system.conditions"];
    },
  };
  await migrateActorFrom060(actor);
  assert.equal(actor.system.effects.manualContributions.length, 1);
  assert.equal(actor.system.effects.manualContributions[0].id, "legacy-condition:Actor.default-effects:0");
  assert.equal(actor.system.conditions[0].rating, 4);
  const first = structuredClone(actor.system.effects);
  await migrateActorFrom060(actor);
  assert.deepEqual(actor.system.effects, first);
});

test("Actor migration repairs a partial anatomy projection without discarding existing state", async () => {
  const effects: any = structuredClone(emptyActorEffectState());
  effects.revision = 3;
  effects.instructions.push({ id: "preserved", text: "Preserve me", state: "pending" });
  delete effects.anatomy.parts["humanoid-008"];
  const actor: any = {
    documentName: "Actor", uuid: "Actor.partial", name: "Partial", system: { conditions: [], effects },
    items: { *[Symbol.iterator]() {} },
    async update(changes: Record<string, unknown>) {
      if (changes["system.effects"]) actor.system.effects = changes["system.effects"];
      if (changes["system.conditions"]) actor.system.conditions = changes["system.conditions"];
    },
  };
  await migrateActorFrom060(actor);
  assert.equal(Object.keys(actor.system.effects.anatomy.parts).length, 32);
  assert.equal(actor.system.effects.anatomy.parts["humanoid-008"].integrity, "intact");
  assert.equal(actor.system.effects.instructions.some((value: any) => value.id === "preserved"), true);
  assert.equal(actor.system.effects.revision, 4);
});

test("Actor migration repairs dotted Injury targets even when the anatomy projection is already complete", async () => {
  const effects: any = structuredClone(emptyActorEffectState());
  effects.revision = 3;
  const injurySystem = migrateLegacyInjuryData({
    schemaVersion: 1, generalLocation: "head", specificLocationId: "head-left-eye-5", damage: 8,
    severity: "severe", description: "", effect: "", appliedConditions: [], treatmentType: "surgery",
    treatmentDifficulty: 6, stabilized: false, treated: false,
  });
  injurySystem.resolvedEffects[0]!.targetInstanceIds = ["humanoid.007"];
  const injury: any = {
    documentName: "Item", id: "eye", uuid: "Actor.complete.Item.eye", type: "injury", system: injurySystem,
    async update(changes: Record<string, unknown>) {
      for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) injury.system[key.slice(7)] = value;
    },
  };
  const actor: any = {
    documentName: "Actor", uuid: "Actor.complete", name: "Complete", system: { conditions: [], effects },
    items: { get(id: string) { return id === injury.id ? injury : undefined; }, *[Symbol.iterator]() { yield injury; } },
    async update(changes: Record<string, unknown>) {
      if (changes["system.effects"]) actor.system.effects = changes["system.effects"];
      if (changes["system.conditions"]) actor.system.conditions = changes["system.conditions"];
    },
  };
  await migrateActorFrom060(actor);
  assert.deepEqual(injury.system.resolvedEffects[0].targetInstanceIds, ["humanoid-007"]);
  assert.equal(actor.system.effects.revision, 4);
  assert.equal(actor.system.effects.anatomy.parts["humanoid-007"].integrity, "missing");
});

test("world migration includes unlinked synthetic token Actors and deduplicates linked Actors", () => {
  const base = { uuid: "Actor.base" } as any;
  const synthetic = { uuid: "Scene.scene.Token.token.Actor.base" } as any;
  const actors = collectMigratableActors([base], [
    { tokens: [{ actor: base }, { actor: synthetic }, { actor: null }] },
    { tokens: [{ actor: synthetic }] },
  ]);
  assert.deepEqual(actors.map((actor) => actor.uuid), [base.uuid, synthetic.uuid]);
});

test("0.8 NPC Mob migration is idempotent, maps only explicit structured Bodies, and never parses prose", () => {
  const ordinary = migrateLegacyMobState({ name: "Large Mob", notes: "52 soldiers routed in a wedge" }, "Actor.ordinary");
  assert.equal(ordinary.enabled, false);
  assert.equal(ordinary.bodies, 0);
  assert.equal(ordinary.needsConfiguration, false);

  const known = migrateLegacyMobState({
    mobEnabled: true,
    mobBodies: 52,
    mobScale: "small",
    mobAttacks: 99,
    formation: "wedge",
    routed: true,
  }, "Actor.known");
  assert.equal(known.enabled, true);
  assert.equal(known.bodies, 52);
  assert.equal(known.origin?.sourceType, "legacy");
  assert.deepEqual(known.legacyUnmapped, { mobScale: "small", mobAttacks: 99, formation: "wedge", routed: true });

  const ambiguous = migrateLegacyMobState({ mobEnabled: true, mobBodies: "fifty", mobScale: "large" }, "Actor.ambiguous");
  assert.equal(ambiguous.enabled, false);
  assert.equal(ambiguous.needsConfiguration, true);
  assert.equal(ambiguous.legacyUnmapped?.mobBodies, "fifty");
});

test("malformed structured Mob migration fails closed without blocking the world migration", async () => {
  const actor: any = {
    documentName: "Actor",
    uuid: "Actor.malformed-mob",
    name: "Malformed Mob",
    system: {
      stats: { score: 40 },
      conditions: [],
      effects: emptyActorEffectState(),
      mob: { enabled: true, bodies: "many", formation: { layoutId: "phalanx" } },
    },
    items: { *[Symbol.iterator]() {} },
    async update(changes: Record<string, unknown>) {
      if (changes["system.mob"]) actor.system.mob = structuredClone(changes["system.mob"]);
      if (changes["system.combatInstincts"]) actor.system.combatInstincts = structuredClone(changes["system.combatInstincts"]);
      if (changes["system.effects"]) actor.system.effects = structuredClone(changes["system.effects"]);
      if (changes["system.conditions"]) actor.system.conditions = structuredClone(changes["system.conditions"]);
    },
  };
  await migrateActorFrom060(actor);
  assert.equal(actor.system.mob.enabled, false);
  assert.equal(actor.system.mob.needsConfiguration, true);
  assert.equal(actor.system.mob.legacyUnmapped.mob.formation.layoutId, "phalanx");
});

test("0.7 NPCs receive safe Propose Combat Instinct defaults exactly once", async () => {
  const updates: Record<string, unknown>[] = [];
  const actor: any = {
    documentName: "Actor", uuid: "Actor.legacy-npc", name: "Legacy NPC",
    system: { stats: { score: 40 }, conditions: [], effects: emptyActorEffectState() },
    items: { *[Symbol.iterator]() {} },
    async update(changes: Record<string, unknown>) {
      updates.push(structuredClone(changes));
      if (changes["system.combatInstincts"]) actor.system.combatInstincts = structuredClone(changes["system.combatInstincts"]);
      if (changes["system.effects"]) actor.system.effects = changes["system.effects"];
      if (changes["system.conditions"]) actor.system.conditions = changes["system.conditions"];
    },
  };
  await migrateActorFrom060(actor);
  assert.equal(actor.system.combatInstincts.executionMode, "propose");
  assert.equal(actor.system.combatInstincts.coverPolicy.mode, "none");
  assert.equal(actor.system.combatInstincts.battleWearPolicy.maximumWeaponWear, 0);
  assert.equal(actor.system.combatInstincts.battleWearPolicy.maximumArmorWear, 0);
  const firstUpdateCount = updates.length;
  await migrateActorFrom060(actor);
  assert.equal(updates.length, firstUpdateCount);
});

test("1.0 migration initializes one unconfigured Campaign, preserves legacy content, and infers no Lines", async () => {
  const priorGame = (globalThis as any).game; const priorFoundry = (globalThis as any).foundry;
  const values = new Map<string, unknown>([["witch-iron.campaignState", {}]]);
  const worldItem = { uuid: "Item.lineage", type: "lineage" };
  const embeddedItem = { uuid: "Actor.old.Item.project", type: "project" };
  const actors = [{ uuid: "Actor.old", type: "descendant", items: [embeddedItem] }];
  Object.assign(globalThis, {
    game: { items: [worldItem], actors, settings: {
      get(namespace: string, key: string) { return values.get(`${namespace}.${key}`); },
      async set(namespace: string, key: string, value: unknown) { values.set(`${namespace}.${key}`, structuredClone(value)); },
    } },
    foundry: { utils: { randomID: () => "campaign-stable-id" } },
  });
  try {
    await migrateCampaignFoundation();
    const campaign: any = values.get("witch-iron.campaignState");
    assert.deepEqual({ id: campaign.campaignId, year: campaign.year, season: campaign.season, phase: campaign.phase, revision: campaign.revision }, { id: "campaign-stable-id", year: null, season: null, phase: "unconfigured", revision: 0 });
    assert.deepEqual(values.get("witch-iron.lineMigrationReview"), { itemUuids: ["Actor.old.Item.project", "Item.lineage"], inferred: false });
    await migrateCampaignFoundation();
    assert.equal((values.get("witch-iron.campaignState") as any).campaignId, "campaign-stable-id");
    assert.equal(actors.length, 1);
  } finally {
    (globalThis as any).game = priorGame; (globalThis as any).foundry = priorFoundry;
  }
});

test("1.9 Actor Casting migration preserves Descendant ratings and gives NPCs explicit zero ratings", async () => {
  const updates: Record<string, unknown>[] = [];
  const npc: any = { uuid: "Actor.npc", type: "npc", system: { magick: 77, faith: 66 }, items: [], async update(changes: Record<string, unknown>) { updates.push(structuredClone(changes)); } };
  await migrateActorCasting(npc);
  assert.deepEqual(npc.system.castingRatings, { magick: 0, faith: 0 });
  assert.equal(npc.system.casting.schemaVersion, 1); assert.equal(npc.system.magick, 77); assert.equal(npc.system.faith, 66);
  const count = updates.length; await migrateActorCasting(npc); assert.equal(updates.length, count);
});

test("1.9 Power migration maps one exact canonical name and preserves unmatched legacy data fail closed", async () => {
  const canonical: any = { uuid: "Item.canonical", type: "spell", name: "Thunderstrike", system: { description: "old prose" }, async update(changes: Record<string, unknown>) { for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) canonical.system[key.slice(7)] = structuredClone(value); } };
  await migratePowerItem(canonical); assert.equal(canonical.system.configurationStatus, "configured"); assert.equal(canonical.system.canonicalId, "blue.crosswind.thunderstrike");
  const legacy: any = { uuid: "Item.legacy", type: "miracle", name: "Homebrew Prayer", system: { description: "Do not parse me", arbitrary: 9 }, async update(changes: Record<string, unknown>) { for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) legacy.system[key.slice(7)] = structuredClone(value); } };
  await migratePowerItem(legacy); assert.equal(legacy.system.configurationStatus, "needsConfiguration"); assert.deepEqual(legacy.system.legacy.original, { description: "Do not parse me", arbitrary: 9 }); assert.deepEqual(legacy.system.effects, []);
});

test("2.0 Concoction migration uses exact catalog IDs, never names, and is idempotent", async () => {
  const update = async function(this: any, changes: Record<string, unknown>) { for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) this.system[key.slice(7)] = structuredClone(value); };
  const canonical: any = { uuid: "Item.canonical-concoction", type: "concoction", name: "Completely Renamed", parent: null, system: { catalogId: "concoction.feral-fury", quantity: 2, toxicity: 99 }, update };
  const lookalike: any = { uuid: "Item.lookalike", type: "concoction", name: "Feral Fury", parent: null, system: { catalogId: "", quantity: 1, toxicity: 7, description: "Legacy prose remains inert." }, update };
  await migrateConcoctionItem(canonical); await migrateConcoctionItem(lookalike);
  assert.equal(canonical.system.alchemy.configurationStatus, "configured"); assert.equal(canonical.system.alchemy.recipeId, "concoction.feral-fury"); assert.equal(canonical.system.toxicity, 2);
  assert.equal(lookalike.system.alchemy.configurationStatus, "needsConfiguration"); assert.equal(lookalike.system.configurationStatus, "needsConfiguration"); assert.deepEqual(lookalike.system.alchemy.effects, []); assert.equal(lookalike.system.toxicity, 7);
  const first = structuredClone({ canonical: canonical.system, lookalike: lookalike.system }); await migrateConcoctionItem(canonical); await migrateConcoctionItem(lookalike); assert.deepEqual({ canonical: canonical.system, lookalike: lookalike.system }, first);
});

test("2.0 Concoction migration upgrades canonical possessive catalog IDs that already have the inert default envelope", async () => {
  const updates: Record<string, unknown>[] = [];
  const item: any = { uuid: "Actor.alchemist.Item.venom", type: "concoction", name: "Renamed by user", parent: { uuid: "Actor.alchemist" }, system: {
    catalogId: "concoction.venom-s-bane", quantity: 1, toxicity: 2,
    alchemy: { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "needsConfiguration", deliveryIds: [], automation: "needsGmRuling", effects: [], useNotes: [] },
  }, async update(changes: Record<string, unknown>) { updates.push(structuredClone(changes)); for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) item.system[key.slice(7)] = structuredClone(value); } };
  await migrateConcoctionItem(item);
  assert.equal(item.system.alchemy.configurationStatus, "configured");
  assert.equal(item.system.alchemy.recipeId, "concoction.venoms-bane");
  assert.deepEqual(item.system.alchemy.deliveryIds, ["ingestSelf", "ingestTarget"]);
  assert.equal(updates.length, 1);
  await migrateConcoctionItem(item);
  assert.equal(updates.length, 1);
});

test("2.0 Alchemy foundation initializes one world ledger and upgrades embedded Items without duplication", async () => {
  const priorGame = (globalThis as any).game; const values = new Map<string, unknown>([["craftingWorldState", defaultCraftingWorldState()]]); const updates: unknown[] = [];
  const item: any = { uuid: "Actor.alchemist.Item.serum", id: "serum", type: "concoction", name: "Scar Serum", parent: { uuid: "Actor.alchemist" }, system: { catalogId: "concoction.scar-serum", quantity: 1 }, async update(changes: Record<string, unknown>) { updates.push(structuredClone(changes)); for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) item.system[key.slice(7)] = structuredClone(value); } };
  const actor: any = { documentName: "Actor", uuid: "Actor.alchemist", system: {}, items: [item], async update(changes: Record<string, unknown>) { for (const [key, value] of Object.entries(changes)) if (key.startsWith("system.")) actor.system[key.slice(7)] = structuredClone(value); } };
  (globalThis as any).game = { settings: { get: (_scope: string, key: string) => values.get(key), set: async (_scope: string, key: string, value: unknown) => { values.set(key, structuredClone(value)); } }, items: [], actors: [actor], scenes: [] };
  try {
    await migrateAlchemyFoundation(); const firstWorld: any = structuredClone(values.get("craftingWorldState")); const firstItem = structuredClone(item.system); const itemCount = actor.items.length;
    assert.equal(firstWorld.migrationReceipts.filter((entry: any) => entry.commandId === "migration:alchemy:2.0.0").length, 1); assert.equal(firstWorld.revision, 1); assert.equal(firstItem.alchemy.configurationStatus, "configured"); assert.deepEqual(actor.system.alchemyEffects, []); assert.equal(actor.system.alchemyEligibility.eligible, false);
    await migrateAlchemyFoundation(); assert.deepEqual(values.get("craftingWorldState"), firstWorld); assert.deepEqual(item.system, firstItem); assert.equal(actor.items.length, itemCount); assert.equal(updates.length, 1);
  } finally { (globalThis as any).game = priorGame; }
});
