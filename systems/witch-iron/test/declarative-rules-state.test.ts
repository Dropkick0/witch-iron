import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type {
  CheckIntentV1,
  ResolutionRecordV1,
  SituationalGrantLedgerV1,
} from "@witch-iron/contracts";
import { RATED_CONDITION_IDS } from "@witch-iron/contracts";
import {
  appendResolutionLocator,
  emptyResolutionIndex,
  inverseEligibility,
  normalizeResolutionIndex,
  projectResolutionRecord,
  validateResolutionRecord,
  validateSnapshot,
} from "../src/resolution-state.ts";
import {
  buildCheckIntentPreview,
  cachedCheckPreview,
  clearCheckPreviewCache,
  projectCheckPreviewForViewer,
  rebuildCheckPreview,
} from "../src/rules-context.ts";
import {
  consumeOneUseGrants,
  emptySituationalGrantLedger,
  executeSituationalGrantCommand,
  normalizeSituationalGrantLedger,
  visibleGrants,
} from "../src/rules-state.ts";
import {
  emptyActorEffectState,
  manualConditionContribution,
  persistReconciledEffectState,
  reconcileActorEffectState,
} from "../src/effect-state.ts";

function actor() {
  const weapon: any = {
    id: "blade", uuid: "Actor.test.Item.blade", parent: undefined,
    name: "Blade", type: "weapon",
    system: {
      equipped: true, configurationStatus: "configured", attackMode: "melee",
      checkStatId: "muscle", traitIds: ["accurate:2"], catalogId: "weapon.blade",
      quantity: 1, inventoryLocation: "carried",
    },
  };
  const items: any = {
    get: (id: string) => id === "blade" ? weapon : undefined,
    *[Symbol.iterator]() { yield weapon; },
  };
  return {
    uuid: "Actor.test", name: "Test", type: "descendant", items, isOwner: true,
    testUserPermission: () => true,
    system: {
      abilities: { muscle: { value: 60, bonus: 6 } },
      conditions: [{ id: "pain", rating: 2 }],
      effects: { revision: 3 }, inventory: { revision: 4 },
    },
  } as any;
}

const intent = (): CheckIntentV1 => ({
  schemaVersion: 1, actorUuid: "Actor.test", actionId: "combat.weaponAttack",
  statId: "muscle", weaponItemId: "blade", maneuverIds: ["charge"],
});

test("server-built previews apply converted mechanics, are frozen, cached only in memory, and rebuild on source revision", () => {
  clearCheckPreviewCache();
  let ids = 0;
  const target = actor();
  const environment = {
    user: { id: "player", isGM: false }, now: () => 100,
    createId: () => `id-${++ids}`, grantLedger: emptySituationalGrantLedger(),
  };
  const preview = buildCheckIntentPreview(target, intent(), environment);
  assert.equal(preview.baseTarget, 60);
  assert.equal(preview.finalTarget, 40);
  assert.equal(preview.provisionalSuccessHitsDelta, 4);
  assert.equal(preview.evaluation.traces.some((entry) => entry.ruleKey === "condition.pain.checkTarget"), true);
  assert.equal(Object.isFrozen(preview), true);
  assert.equal(cachedCheckPreview(preview.previewId, 100)?.preview.previewId, preview.previewId);
  assert.equal(cachedCheckPreview(preview.previewId, 300_101), undefined);

  target.system.conditions[0].rating = 3;
  const rebuilt = rebuildCheckPreview(target, preview, environment);
  assert.equal(rebuilt.preview.finalTarget, 30);
  assert.notEqual(rebuilt.preview.sourceRevision, preview.sourceRevision);
  assert.notEqual(rebuilt.preview.contextDigest, preview.contextDigest);
});

test("owner previews apply authoritative over-capacity penalties without a GM situational grant", () => {
  const target = actor();
  target.system.inventory = { revision: 4, silver: 10_000, legacyManualEncumbrance: 0 };
  const preview = buildCheckIntentPreview(target, {
    schemaVersion: 1,
    actorUuid: target.uuid,
    actionId: "general.ability",
    statId: "muscle",
  }, {
    user: { id: "player", isGM: false },
    now: () => 100,
    createId: () => "over-capacity-preview",
    grantLedger: emptySituationalGrantLedger(),
  });
  const trace = preview.evaluation.traces.find((entry) => entry.ruleKey === "inventory.overCapacity.checkTarget");
  assert.equal(trace?.numericContribution, -40);
  assert.equal(trace?.source.label, "Over Capacity");
  assert.equal(trace?.source.role, "activeCondition");
  assert.equal(preview.finalTarget, 0);
  assert.equal(preview.legalSelections.length, 0);
});

test("new declarative document data fails closed while the legacy quality resolver remains outside this context", () => {
  const target = actor();
  target.system.declarativeRules = [{ key: "arbitrary.script" }];
  assert.throws(() => buildCheckIntentPreview(target, intent(), {
    user: { id: "gm", isGM: true }, now: () => 1, createId: () => "id",
    grantLedger: emptySituationalGrantLedger(),
  }), /RULE_DECLARATIVE_DATA_INVALID/);
  delete target.system.declarativeRules;
  target.items.get("blade").system.traitIds = ["future-quality:9"];
  assert.throws(() => buildCheckIntentPreview(target, intent(), {
    user: { id: "gm", isGM: true }, now: () => 1, createId: () => "id",
    grantLedger: emptySituationalGrantLedger(),
  }), /RULE_DECLARATIVE_DATA_INVALID/);
});

test("preview intents reject caller-supplied evaluator sources, options, phases, and revisions", () => {
  const target = actor();
  const environment = {
    user: { id: "gm", isGM: true }, now: () => 1, createId: () => "id",
    grantLedger: emptySituationalGrantLedger(),
  };
  for (const injected of [
    { options: ["combat.attackMode.ranged"] },
    { sources: [{ ruleKey: "weapon.accurate.attackHits", rating: 99 }] },
    { evaluationKind: "combatProtection" },
    { sourceRevisions: [{ documentUuid: "Actor.fake", revision: "999" }] },
  ]) {
    assert.throws(() => buildCheckIntentPreview(target, {
      ...intent(), ...injected,
    } as any, environment), /CHECK_INTENT_FIELD_INVALID/);
  }
  assert.throws(() => buildCheckIntentPreview(target, {
    ...intent(), weaponItemId: "foreign-or-missing-weapon",
  }, environment), /selected combat Weapon is missing or unequipped/);
});

test("preview authority uses the represented authenticated owner and redacts hidden GM grant provenance", () => {
  const target = actor();
  target.testUserPermission = () => false;
  assert.throws(() => buildCheckIntentPreview(target, intent(), {
    user: { id: "stranger", isGM: false }, now: () => 1, createId: () => "id",
    grantLedger: emptySituationalGrantLedger(),
  }), /RULE_PREVIEW_PERMISSION_DENIED/);

  target.testUserPermission = () => true;
  const ledger: SituationalGrantLedgerV1 = {
    schemaVersion: 1, revision: 1, receiptIds: ["receipt-1"],
    grants: [{
      schemaVersion: 1, grantId: "secret-grant", revision: 0, actorUuid: target.uuid,
      actionIds: ["combat.weaponAttack"], targetDelta: 10, hitsDelta: 0,
      label: "Hidden ambush detail", note: "private", reasonCode: "gmRuling",
      visibility: "gmOnly", duration: { kind: "persistentUntilRevoked" },
      status: "active", issuedByGmUserId: "gm", issuedAt: 1,
    }],
  };
  const preview = buildCheckIntentPreview(target, intent(), {
    user: { id: "owner", isGM: false }, now: () => 1, createId: () => "preview",
    grantLedger: ledger,
  });
  const projected = projectCheckPreviewForViewer(preview, ledger, { id: "owner", isGM: false });
  const hiddenTrace = projected.evaluation.traces.find((entry) => entry.source.role === "situationalGrant");
  assert.equal(hiddenTrace?.source.label, "GM situational modifier");
  assert.equal(String(hiddenTrace?.source.stableSourceId).includes("secret-grant"), false);
  assert.equal(JSON.stringify(projected).includes("Hidden ambush detail"), false);
  assert.equal(JSON.stringify(projected).includes("private"), false);
});

test("active GM situational grants are revisioned, replay-safe, and reject spoofing and races", async () => {
  let ledger: SituationalGrantLedgerV1 = emptySituationalGrantLedger();
  let ids = 0;
  const environment = {
    user: { id: "gm", isGM: true }, activeGmId: "gm", now: () => 100,
    createId: () => `grant-id-${++ids}`, read: () => ledger,
    write: async (next: SituationalGrantLedgerV1) => { ledger = next; },
  };
  const command = {
    type: "rules.situationalGrant.issue" as const, commandId: "issue-1",
    expectedGrantLedgerRevision: 0, actorUuid: "Actor.test",
    actionIds: ["general.ability" as const], targetDelta: 20, hitsDelta: 1,
    label: "High ground", reasonCode: "position" as const,
    visibility: "affectedOwnersAndGm" as const, duration: { kind: "oneUse" as const },
  };
  const issued = await executeSituationalGrantCommand(command, environment);
  assert.equal(issued.replay, false);
  assert.equal(ledger.revision, 1);
  assert.equal(issued.grant.status, "active");
  const replay = await executeSituationalGrantCommand(command, environment);
  assert.equal(replay.replay, true);
  assert.equal(ledger.revision, 1);
  await assert.rejects(executeSituationalGrantCommand({ ...command, targetDelta: 10 }, environment), /COMMAND_REUSE/);
  await assert.rejects(executeSituationalGrantCommand({ ...command, commandId: "issue-stale" }, environment), /LEDGER_STALE/);
  await assert.rejects(executeSituationalGrantCommand({ ...command, commandId: "issue-player", expectedGrantLedgerRevision: 1 }, {
    ...environment, user: { id: "player", isGM: false },
  }), /ACTIVE_GM_REQUIRED/);
});

test("one-use grants consume exactly once and visibility redacts GM notes", async () => {
  let ledger: SituationalGrantLedgerV1 = emptySituationalGrantLedger();
  let ids = 0;
  const environment = {
    user: { id: "gm", isGM: true }, activeGmId: "gm", now: () => 100,
    createId: () => `id-${++ids}`, read: () => ledger,
    write: async (next: SituationalGrantLedgerV1) => { ledger = next; },
  };
  const issued = await executeSituationalGrantCommand({
    type: "rules.situationalGrant.issue", commandId: "issue-visible",
    expectedGrantLedgerRevision: 0, actorUuid: "Actor.test",
    actionIds: ["general.ability"], targetDelta: 10, hitsDelta: 0,
    label: "Covering ally", note: "GM detail", reasonCode: "assistance",
    visibility: "affectedOwnersAndGm", duration: { kind: "oneUse" },
  }, environment);
  assert.equal(visibleGrants(ledger, "Actor.test", "general.ability", { id: "player", isGM: false }, true)[0]?.note, undefined);
  assert.equal(visibleGrants(ledger, "Actor.test", "general.ability", { id: "other", isGM: false }, false).length, 0);

  ledger = await consumeOneUseGrants(ledger, [issued.grant.grantId], "roll-1", 110, () => `receipt-${++ids}`, environment.write);
  assert.equal(ledger.grants[0]?.status, "consumed");
  assert.equal(ledger.grants[0]?.consumedByCommandId, "roll-1");
  await assert.rejects(consumeOneUseGrants(ledger, [issued.grant.grantId], "roll-2", 120, () => "receipt", environment.write),
    /NOT_ACTIVE/);
});

function checkRecord(): ResolutionRecordV1 {
  return {
    schemaVersion: 1, resolutionId: "resolution-1", revision: 0,
    domain: "check", status: "completed", commandId: "roll-1", commandType: "check.rollV2",
    actingUserId: "player", representedUserId: "player", createdAt: 100, updatedAt: 100,
    actorUuids: ["Actor.test"], itemUuids: ["Actor.test.Item.blade"],
    sourceRevisions: [{ documentUuid: "Actor.test", revisionKind: "actor", revision: "1" }],
    contextDigest: "rules-deadbeef",
    inputSnapshot: {
      kind: "check", actorUuid: "Actor.test", actionId: "combat.weaponAttack",
      previewId: "preview-1", contextDigest: "rules-deadbeef", selectedIds: [],
      originalRollIntent: "manual", reverse: false, luckModifier: 0,
    },
    outputSnapshot: {
      kind: "check", target: 60, modifiedTarget: 40, originalRoll: 31, roll: 31,
      reversed: false, naturalHits: 3, hits: 7, outcome: "success", evaluationId: "evaluation-1",
    },
    declaredCosts: [], committedCostReceiptIds: [], declaredConsequences: [],
    appliedConsequenceReceiptIds: [], eventIds: [], receiptIds: [], links: [],
    note: "GM note",
  };
}

test("resolution records accept only bounded typed snapshots and are deeply frozen", () => {
  const record = validateResolutionRecord(checkRecord());
  assert.equal(Object.isFrozen(record), true);
  assert.equal(Object.isFrozen(record.inputSnapshot), true);
  assert.throws(() => validateResolutionRecord({ ...checkRecord(), inputSnapshot: {
    ...checkRecord().inputSnapshot, arbitraryDocumentPath: "system.silver",
  } } as any), /SNAPSHOT_FIELD_INVALID/);
  assert.throws(() => validateSnapshot("check", { ...checkRecord().inputSnapshot, note: "<script>" } as any, "input"),
    /SNAPSHOT_FIELD_INVALID|UNSAFE/);
  assert.deepEqual(inverseEligibility(record), {
    eligible: false, reasonCode: "randomnessNotReversible", blockingResolutionIds: [],
  });
});

test("resolution projections derive authority from the authenticated viewer and redact private provenance", () => {
  const record = checkRecord();
  assert.equal(projectResolutionRecord(record, { id: "stranger", isGM: false }, new Set()), undefined);
  const owner = projectResolutionRecord(record, { id: "owner", isGM: false }, new Set(["Actor.test"]));
  assert.ok(owner);
  assert.equal(owner?.note, undefined);
  assert.equal(owner?.representedUserId, undefined);
  assert.deepEqual(owner?.itemUuids, ["Actor.test.Item.blade"]);
  const gm = projectResolutionRecord(record, { id: "gm", isGM: true }, new Set());
  assert.equal(gm?.note, "GM note");
  assert.deepEqual(gm?.itemUuids, ["Actor.test.Item.blade"]);
});

test("resolution projections retain hidden grant arithmetic but redact its provenance", () => {
  const target = actor();
  const ledger: SituationalGrantLedgerV1 = {
    schemaVersion: 1, revision: 1, receiptIds: ["receipt-hidden"],
    grants: [{
      schemaVersion: 1, grantId: "secret-grant", revision: 0, actorUuid: target.uuid,
      actionIds: ["combat.weaponAttack"], targetDelta: 10, hitsDelta: 0,
      label: "Secret ambush", note: "private", reasonCode: "gmRuling",
      visibility: "gmOnly", duration: { kind: "persistentUntilRevoked" },
      status: "active", issuedByGmUserId: "gm", issuedAt: 1,
    }],
  };
  const evaluation = buildCheckIntentPreview(target, intent(), {
    user: { id: "gm", isGM: true }, now: () => 1, createId: () => "preview-hidden",
    grantLedger: ledger,
  }).evaluation;
  const source = checkRecord();
  const record = {
    ...source, contextDigest: evaluation.contextDigest, evaluation,
    outputSnapshot: { ...source.outputSnapshot!, evaluationId: evaluation.evaluationId },
  } as ResolutionRecordV1;
  const owner = projectResolutionRecord(
    record, { id: "owner", isGM: false }, new Set(["Actor.test"]), new Set(["secret-grant"]),
  )!;
  const trace = owner.evaluation?.traces.find((entry) => entry.source.role === "situationalGrant");
  assert.equal(trace?.numericContribution, 10);
  assert.equal(trace?.source.label, "GM situational modifier");
  assert.equal(trace?.source.sourceRevision, "hidden");
  assert.equal(JSON.stringify(trace).includes("secret-grant"), false);
  assert.equal(JSON.stringify(trace).includes("Secret ambush"), false);
});

test("resolution index appends revision-bound locators and fails stale or duplicate writes closed", async () => {
  let state = emptyResolutionIndex();
  const locator = {
    resolutionId: "resolution-1", domain: "check" as const, status: "completed" as const,
    actorUuids: ["Actor.test"], documentUuid: "ChatMessage.message-1",
    recordPath: "flags.witch-iron.resolution" as const, updatedAt: 100, links: [],
  };
  state = await appendResolutionLocator(locator, 0, () => state, async (next) => { state = next; });
  assert.equal(state.revision, 1);
  assert.equal(state.locators.length, 1);
  await assert.rejects(appendResolutionLocator({ ...locator, resolutionId: "resolution-2" }, 0, () => state, async () => {}),
    /INDEX_STALE/);
  await assert.rejects(appendResolutionLocator(locator, 1, () => state, async () => {}), /INDEX_DUPLICATE/);
  assert.equal(normalizeResolutionIndex({ schemaVersion: 1, revision: -1, locators: [] }).revision, 0);
});

test("malformed grant ledgers and resolution indexes migrate to safe empty state without inferred history", () => {
  assert.deepEqual(normalizeSituationalGrantLedger({ schemaVersion: 99, grants: [{ arbitrary: true }] }), emptySituationalGrantLedger());
  assert.deepEqual(normalizeResolutionIndex({ schemaVersion: 99, locators: [{ arbitrary: true }] }), emptyResolutionIndex());
});

test("aggregate Pain reconciles exactly one derived Helpless contribution and preserves independent Helpless", () => {
  const target: any = {
    uuid: "Actor.pain", items: { *[Symbol.iterator]() {} },
    system: { effects: emptyActorEffectState(), conditions: [] },
  };
  const state = emptyActorEffectState();
  state.manualContributions.push(
    manualConditionContribution("pain-a", { id: "pain", rating: 3 }, "manual", 1),
    manualConditionContribution("pain-b", { id: "pain", rating: 3 }, "manual", 1),
    manualConditionContribution("independent-helpless", { id: "helpless", rating: 2 }, "manual", 1),
  );
  const first = reconcileActorEffectState(target, state);
  assert.equal(first.conditions.find((entry) => entry.id === "pain")?.rating, 6);
  assert.equal(first.conditions.find((entry) => entry.id === "helpless")?.rating, 3);
  assert.equal(first.state.manualContributions.filter((entry) => entry.id.startsWith("derived:pain:helpless")).length, 1);

  const second = reconcileActorEffectState(target, first.state);
  assert.equal(second.state.manualContributions.filter((entry) => entry.id.startsWith("derived:pain:helpless")).length, 1);
  const lowered = structuredClone(second.state);
  for (const contribution of lowered.manualContributions) {
    if (contribution.id === "pain-b") contribution.lifecycle = "inactive";
  }
  const third = reconcileActorEffectState(target, lowered);
  assert.equal(third.conditions.find((entry) => entry.id === "pain")?.rating, 3);
  assert.equal(third.conditions.find((entry) => entry.id === "helpless")?.rating, 2);
  assert.equal(third.state.manualContributions.find((entry) => entry.id.startsWith("derived:pain:helpless"))?.lifecycle, "inactive");
});

test("synthetic Token Actors atomically persist the effect ledger and projected Conditions", async () => {
  const actorUpdates: Record<string, unknown>[] = [];
  const deltaUpdates: Record<string, unknown>[] = [];
  const target: any = {
    uuid: "Scene.scene.Token.token.Actor.actor",
    update: async (changes: Record<string, unknown>) => {
      actorUpdates.push(structuredClone(changes));
    },
    token: { delta: { update: async (changes: Record<string, unknown>) => { deltaUpdates.push(structuredClone(changes)); } } },
  };
  const state = emptyActorEffectState();
  state.manualContributions.push(manualConditionContribution("toxicity", { id: "corruption", rating: 1 }, "manual", 1));
  const reconciled = {
    state,
    conditions: [{ id: "corruption" as const, rating: 1 }],
  };

  await persistReconciledEffectState(target, reconciled);

  assert.deepEqual(actorUpdates, []);
  assert.deepEqual(deltaUpdates, [{
    "system.effects": state,
    "system.conditions": [{ id: "corruption", rating: 1 }],
  }]);
});

test("the canonical rated Condition contract includes the Disease contagion rating", async () => {
  const source = await readFile(new URL("../src/data-models/fields.ts", import.meta.url), "utf8");
  assert.match(source, /choices: RATED_CONDITION_IDS/);
  assert.equal(RATED_CONDITION_IDS.includes("infect"), true);
});
