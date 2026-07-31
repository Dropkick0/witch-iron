import assert from "node:assert/strict";
import test from "node:test";
import type { CommandResult, GmHubPreviewPrepareCommand, WitchIronCommand, WitchIronEvent } from "@witch-iron/contracts";
import { previewCheck } from "../src/check-builder.ts";
import { createGmHubService, type GmHubServiceEnvironment } from "../src/gm-hub-service.ts";
import { emptyGmHubWorldState, type GmHubStoreDocument } from "../src/gm-hub-store.ts";

function actor(uuid: string, type = "npc", system: Record<string, any> = {}) {
  const items = new Map<string, any>();
  const value: any = {
    documentName: "Actor", uuid, id: uuid.split(".").at(-1), name: uuid, type, isOwner: true,
    ownership: { owner: 3 }, system: { stats: { score: 50, damage: 0, soak: 0, armorValue: 0 }, conditions: [], ...system },
    items,
    async update(changes: Record<string, any>) {
      if (changes.system) value.system = structuredClone(changes.system);
      if (changes["system.effects"]) value.system.effects = structuredClone(changes["system.effects"]);
      if (changes["system.conditions"]) value.system.conditions = structuredClone(changes["system.conditions"]);
    },
    async deleteEmbeddedDocuments(_type: string, ids: string[]) { for (const id of ids) items.delete(id); },
  };
  return value;
}
function item(parent: any, id: string, type: "weapon" | "armor", system: Record<string, any>) {
  const value: any = {
    documentName: "Item", id, uuid: `${parent.uuid}.Item.${id}`, name: id, type, parent, system,
    async update(changes: Record<string, any>) {
      if (changes.system) value.system = structuredClone(changes.system);
      for (const [path, nested] of Object.entries(changes)) {
        if (path === "system.wear") value.system.wear = nested;
        if (path.startsWith("system.wearByLocation.")) value.system.wearByLocation[path.split(".").at(-1)!] = nested;
        if (path === "system.commandReceipts") value.system.commandReceipts = structuredClone(nested);
      }
    },
  };
  parent.items.set(id, value);
  return value;
}
function harness(options: { represented?: { id: string; isGM: boolean }; active?: string; random?: number[] } = {}) {
  const actors = new Map<string, any>();
  const items = new Map<string, any>();
  const commands: WitchIronCommand[] = [];
  const events: WitchIronEvent[] = [];
  const presentations: Record<string, unknown>[] = [];
  let ids = 0;
  const store: GmHubStoreDocument = {
    uuid: "JournalEntry.hub", name: "Hub",
    flags: { witchIron: { gmHubStore: true, gmHubState: emptyGmHubWorldState() } },
    async update() {},
  };
  const random = [...(options.random ?? [0.5, 0.5, 0.5, 0.5])];
  const represented = options.represented ?? { id: "gm", isGM: true };
  const environment: GmHubServiceEnvironment = {
    user: () => represented,
    executingUserId: () => "gm",
    activeGmId: () => options.active ?? "gm",
    now: () => 1_000 + ids,
    random: () => random.shift() ?? 0.5,
    createId: () => `id-${++ids}`,
    store: { journals: () => [store], async create() { throw new Error("unexpected create"); } },
    targets: {
      actors: () => actors.values(),
      tokens: () => [],
      resolveActor: async (uuid) => actors.get(uuid) ?? null,
      resolveToken: async () => null,
      savedGroups: () => [],
    },
    resolveActor: async (uuid) => actors.get(uuid) ?? null,
    resolveItem: async (uuid) => items.get(uuid) ?? null,
    resolveMessage: async () => null,
    async executeDomain(command) {
      commands.push(structuredClone(command));
      const data = command.type === "injury.create"
        ? { actorUuid: command.actorUuid, itemUuid: `${command.actorUuid}.Item.createdInjury`, injury: { canonicalEntryId: command.canonicalEntryId } }
        : command.type === "equipment.applyWear"
          ? { actorUuid: command.actorUuid, itemUuid: command.itemUuid, itemType: "weapon", wear: 2, remaining: 6, destroyed: false }
        : { applied: command.type };
      return { ok: true, commandType: command.type, data, events: [] } as CommandResult;
    },
    async postPresentation(data) { presentations.push(data); return { uuid: `ChatMessage.${presentations.length}` }; },
    emit: (event) => events.push(event),
  };
  Object.assign(globalThis, { game: { users: [{ id: "gm", isGM: true }, { id: "owner", isGM: false }] } });
  return {
    actors, items, commands, events, presentations, store, environment,
    addActor(value: any) { actors.set(value.uuid, value); for (const embedded of value.items.values()) items.set(embedded.uuid, embedded); return value; },
    service: createGmHubService(environment),
  };
}
function conditionPreview(expectedHubRevision = 0): GmHubPreviewPrepareCommand {
  return {
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: "preview-1", expectedHubRevision,
    providerId: "condition.apply",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: ["Actor.target"], filters: { mob: "include" } },
    procedureRequest: { kind: "condition.apply", conditionId: "pain", rating: 2, source: { kind: "gmManual", label: "Falling rocks" } },
    overrides: [], presentationPolicy: "auditOnly",
  };
}

test("a secondary GM can prepare through active-GM execution with separate audit identities", async () => {
  const h = harness({ represented: { id: "secondary", isGM: true } });
  h.addActor(actor("Actor.target"));
  const availability = await h.service.getAvailability();
  assert.equal(availability.available, true);
  assert.equal(availability.activeGmUserId, "gm");
  const preview = await h.service.preview(conditionPreview());
  assert.equal(preview.ok, true);
  assert.equal(preview.data?.preparedByUserId, "secondary");
  const batch = await h.service.execute({
    type: "gmHub.batch.execute", schemaVersion: 1, commandId: "batch-1", expectedHubRevision: 1,
    previewId: preview.data!.previewId, expectedPreviewRevision: 1,
  });
  assert.equal(batch.ok, true);
  assert.equal(batch.data?.requestedByUserId, "secondary");
  assert.equal(batch.data?.executedByUserId, "gm");
  assert.equal(h.commands[0]?.type, "condition.apply");
  assert.equal(h.events.some((event) => event.type === "gmHub.batchCompleted"), true);
});

test("presentation success and failure are audited without changing completed domain state", async () => {
  const success = harness();
  success.addActor(actor("Actor.target"));
  const command = { ...conditionPreview(), presentationPolicy: "public" as const };
  const preview = await success.service.preview(command);
  const batch = await success.service.execute({
    type: "gmHub.batch.execute", schemaVersion: 1, commandId: "present-success", expectedHubRevision: 1,
    previewId: preview.data!.previewId, expectedPreviewRevision: 1,
  });
  assert.equal(batch.ok, true);
  assert.equal(batch.data!.state, "completed");
  assert.deepEqual(batch.events.map((event) => event.type), ["gmHub.presentationPosted", "gmHub.batchCompleted"]);
  assert.equal(success.presentations.length, 1);

  const failed = harness();
  failed.addActor(actor("Actor.target"));
  failed.environment.postPresentation = async () => { throw new Error("chat unavailable"); };
  const failedPreview = await failed.service.preview(command);
  const failedBatch = await failed.service.execute({
    type: "gmHub.batch.execute", schemaVersion: 1, commandId: "present-failed", expectedHubRevision: 1,
    previewId: failedPreview.data!.previewId, expectedPreviewRevision: 1,
  });
  assert.equal(failedBatch.ok, true);
  assert.equal(failedBatch.data!.state, "completed");
  assert.equal(failedBatch.data!.presentation?.state, "failed");
  assert.deepEqual(failedBatch.events.map((event) => event.type), ["gmHub.presentationFailed", "gmHub.batchCompleted"]);
});

test("opposed Quarrel presentation shows both Checks, winner, role reversal semantics, and Luck boundary", async () => {
  const h = harness();
  const initiator = actor("Actor.initiator");
  const opposition = actor("Actor.opposition");
  initiator.name = "Initiating Descendant";
  opposition.name = "Opposing NPC";
  h.addActor(initiator); h.addActor(opposition);
  const side = (actorUuid: string, roll: number) => ({
    actorUuid,
    context: { actorUuid, statId: "score" as const, purpose: "quarrel" as const, tags: [] },
    selection: { sourceRevision: "", selectedModifierIds: [], selectedManeuverIds: [] },
    rollMode: { kind: "manual" as const, roll, reason: "Deterministic presentation test" },
    reverse: false,
    situationalModifiers: [],
  });
  const initiatorPreview = previewCheck(initiator, side(initiator.uuid, 20).context);
  const oppositionPreview = previewCheck(opposition, side(opposition.uuid, 90).context);
  const preview = await h.service.preview({
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: "quarrel-preview", expectedHubRevision: 0,
    providerId: "quarrel.opposed",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [initiator.uuid, opposition.uuid], filters: { mob: "exclude" } },
    procedureRequest: {
      kind: "quarrel.opposed",
      initiator: {
        ...side(initiator.uuid, 20),
        selection: { sourceRevision: initiatorPreview.sourceRevision, selectedModifierIds: initiatorPreview.defaultModifierIds, selectedManeuverIds: [] },
        situationalModifiers: [{ id: "live-bonus", label: "Live bonus", targetDelta: 0, hitsDelta: 3 }],
      },
      opposition: { ...side(opposition.uuid, 90), selection: { sourceRevision: oppositionPreview.sourceRevision, selectedModifierIds: oppositionPreview.defaultModifierIds, selectedManeuverIds: [] } },
      visibility: "public",
    },
    overrides: [], presentationPolicy: "public",
  });
  assert.equal(preview.ok, true);
  const batch = await h.service.execute({
    type: "gmHub.batch.execute", schemaVersion: 1, commandId: "quarrel-batch", expectedHubRevision: 1,
    previewId: preview.data!.previewId, expectedPreviewRevision: 1,
  });
  assert.equal(batch.ok, true);
  const content = String(h.presentations[0]!.content);
  assert.match(content, /Initiator Victory/);
  assert.match(content, /Initiator — Initiating Descendant/);
  assert.match(content, /20 \/ 50% · \+5 Hits/);
  assert.match(content, /Opposition — Opposing NPC/);
  assert.match(content, /90 \/ 50% · -4 Hits/);
  assert.match(content, /Available Luck: 0 \/ 0 · Luck unavailable for spending/);
  assert.doesNotMatch(content, /Actor\.opposition.*Initiator/);
});

test("player and no-active-GM requests fail before target or domain mutation", async () => {
  const player = harness({ represented: { id: "player", isGM: false } });
  player.addActor(actor("Actor.target"));
  assert.equal((await player.service.getAvailability()).available, false);
  assert.equal((await player.service.preview(conditionPreview())).ok, false);
  assert.equal(player.commands.length, 0);
  const none = harness({ active: "" });
  none.addActor(actor("Actor.target"));
  assert.equal((await none.service.preview(conditionPreview())).ok, false);
  assert.equal(none.commands.length, 0);
});

test("preview and batch retries are idempotent while command-ID payload conflicts fail closed", async () => {
  const h = harness();
  h.addActor(actor("Actor.target"));
  const first = await h.service.preview(conditionPreview());
  const replay = await h.service.preview(conditionPreview());
  assert.equal(replay.ok, true);
  assert.equal(replay.data?.previewId, first.data?.previewId);
  const command = { type: "gmHub.batch.execute" as const, schemaVersion: 1 as const, commandId: "batch", expectedHubRevision: 1, previewId: first.data!.previewId, expectedPreviewRevision: 1 };
  const batch = await h.service.execute(command);
  const batchReplay = await h.service.execute(command);
  assert.equal(batchReplay.data?.batchId, batch.data?.batchId);
  assert.equal(h.commands.length, 1);
  const conflict = await h.service.execute({ ...command, previewId: "other" });
  assert.equal(conflict.ok, false);
  assert.match(conflict.error ?? "", /REUSE_CONFLICT/);
});

test("shared and per-target Damage dice produce distinct persisted receipt policies", async () => {
  const h = harness({ random: [0.5, 0.1, 0.8, 0.2, 0.3, 0.4] });
  h.addActor(actor("Actor.one"));
  h.addActor(actor("Actor.two"));
  const command = (policy: "shared" | "perTarget", id: string, expectedHubRevision: number): GmHubPreviewPrepareCommand => ({
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: id, expectedHubRevision,
    providerId: "harm.incomingDamage",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: ["Actor.one", "Actor.two"], filters: { mob: "exclude" } },
    procedureRequest: { mode: "incomingDamage", source: { kind: "dice", count: 1, faces: 6 }, location: { kind: "general", location: "torso" }, damageRollPolicy: policy },
    overrides: [], presentationPolicy: "auditOnly",
  });
  const shared = await h.service.preview(command("shared", "shared", 0));
  assert.equal(shared.ok, true);
  const sharedDamage = shared.data!.randomReceipts.filter((value) => value.kind === "damage");
  assert.equal(sharedDamage.length, 1);
  assert.deepEqual(new Set(sharedDamage[0]!.targetIds).size, 2);
  const perTarget = await h.service.preview(command("perTarget", "each", 1));
  assert.equal(perTarget.ok, true);
  assert.equal(perTarget.data!.randomReceipts.filter((value) => value.kind === "damage").length, 2);
});

test("weapon-backed Harm uses Actor, effective Weapon, Brutal, protection, and legal Wear", async () => {
  const h = harness({ random: [0.2] });
  const attacker = actor("Actor.attacker", "npc", { stats: { score: 50, damage: 3, soak: 0, armorValue: 0 } });
  const weapon = item(attacker, "blade", "weapon", {
    schemaVersion: 4, baseDamage: 6, wear: 1, equipped: true, range: 0, attackMode: "melee",
    checkStatId: "score", catalogId: "blade", configurationStatus: "configured", mechanicsSource: "catalog",
    traitIds: ["brutal:2"], encumbrance: 1, description: "", commandReceipts: [],
  });
  const target = actor("Actor.target", "npc", { stats: { score: 50, damage: 0, soak: 1, armorValue: 0 } });
  h.addActor(attacker); h.items.set(weapon.uuid, weapon); h.addActor(target);
  const result = await h.service.preview({
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: "weapon", expectedHubRevision: 0,
    providerId: "harm.incomingDamage",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [target.uuid], filters: { mob: "exclude" } },
    procedureRequest: { mode: "incomingDamage", source: { kind: "weaponBacked", attackerActorUuid: attacker.uuid, weaponItemUuid: weapon.uuid }, location: { kind: "general", location: "torso" }, damageRollPolicy: "perTarget", weaponWearPoints: 1 },
    overrides: [], presentationPolicy: "auditOnly",
  });
  assert.equal(result.ok, true);
  assert.equal(result.data!.targetPlans[0]!.expectedResult.finalDamage, 10);
  assert.equal((result.data!.targetPlans[0]!.normalizedInput as any).weaponItemUuid, weapon.uuid);
  weapon.system.traitIds = ["meteoric-iron"];
  const blocked = await h.service.preview({ ...(conditionPreview(1) as any), commandId: "meteoric", providerId: "harm.incomingDamage", targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [target.uuid], filters: { mob: "exclude" } }, procedureRequest: { mode: "incomingDamage", source: { kind: "weaponBacked", attackerActorUuid: attacker.uuid, weaponItemUuid: weapon.uuid }, location: { kind: "general", location: "torso" }, damageRollPolicy: "perTarget", weaponWearPoints: 1 } });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error ?? "", /Meteoric Iron/);
});

test("effect dice materialize only when committing and persist in the exact target plan", async () => {
  const h = harness({ random: [0.2, 0.5] });
  const target = actor("Actor.target");
  const armor = item(target, "coat", "armor", {
    schemaVersion: 1, armorValue: 4, coveredLocations: ["torso"],
    wearByLocation: { head: 0, torso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 },
    equipped: true, traitIds: [], encumbrance: 0, description: "", commandReceipts: [],
  });
  h.addActor(target); h.items.set(armor.uuid, armor);
  const preview = await h.service.preview({
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: "effect-preview", expectedHubRevision: 0,
    providerId: "harm.incomingDamage",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [target.uuid], filters: { mob: "exclude" } },
    procedureRequest: {
      mode: "incomingDamage", source: { kind: "fixed", value: 12 },
      location: { kind: "general", location: "torso" }, damageRollPolicy: "perTarget",
      armorWearAllocationsByActorUuid: {
        [target.uuid]: [{ armorItemUuid: armor.uuid, location: "torso", points: 1 }],
      },
    },
    overrides: [], presentationPolicy: "auditOnly",
  });
  assert.equal(preview.ok, true);
  assert.equal(preview.data!.randomReceipts.some((receipt) => receipt.kind === "armorWear" || receipt.kind === "injurySpecific"), false);
  assert.equal((preview.data!.targetPlans[0]!.normalizedInput as any).pendingArmorWearDice, 1);
  const batch = await h.service.execute({
    type: "gmHub.batch.execute", schemaVersion: 1, commandId: "effect-batch", expectedHubRevision: 1,
    previewId: preview.data!.previewId, expectedPreviewRevision: 1,
  });
  assert.equal(batch.ok, true);
  assert.deepEqual(batch.data!.randomReceipts.map((receipt) => receipt.kind).sort(), ["armorWear", "injurySpecific"]);
  const exact = batch.data!.targets[0]!.plan.normalizedInput as any;
  assert.equal(exact.pendingArmorWearDice, undefined);
  assert.equal(exact.pendingInjurySpecific, undefined);
  assert.deepEqual(exact.armorRolls, [2]);
  assert.equal(exact.specificLocationRoll, 5);
  assert.equal(typeof exact.canonicalEntryId, "string");
});

test("independent structured Area Harm forces Torso before any receipt or command", async () => {
  const h = harness();
  h.addActor(actor("Actor.target"));
  const result = await h.service.preview({
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: "area", expectedHubRevision: 0,
    providerId: "harm.incomingDamage",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: ["Actor.target"], filters: { mob: "exclude" } },
    procedureRequest: {
      mode: "incomingDamage", source: { kind: "fixed", value: 5 },
      location: { kind: "general", location: "head" }, damageRollPolicy: "perTarget", areaRadiusFeet: 10,
    },
    overrides: [], presentationPolicy: "auditOnly",
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /Area Harm requires Torso/);
  assert.equal(h.commands.length, 0);
});

test("Harm presentation names and links the exact created Injury", async () => {
  const h = harness();
  const target = actor("Actor.target");
  target.name = "Wounded Descendant";
  h.addActor(target);
  const preview = await h.service.preview({
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: "linked-injury-preview", expectedHubRevision: 0,
    providerId: "harm.incomingDamage",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [target.uuid], filters: { mob: "exclude" } },
    procedureRequest: {
      mode: "incomingDamage", source: { kind: "fixed", value: 8 },
      location: { kind: "canonicalTarget", targetId: "head.eye.left" }, damageRollPolicy: "perTarget",
    },
    overrides: [], presentationPolicy: "public",
  });
  assert.equal(preview.ok, true);
  const batch = await h.service.execute({
    type: "gmHub.batch.execute", schemaVersion: 1, commandId: "linked-injury-batch", expectedHubRevision: 1,
    previewId: preview.data!.previewId, expectedPreviewRevision: 1,
  });
  assert.equal(batch.ok, true);
  const content = String(h.presentations[0]!.content);
  assert.match(content, /Wounded Descendant/);
  assert.match(content, /8 Damage · Severe · Head/);
  assert.match(content, /data-wi-injury-uuid="Actor\.target\.Item\.createdInjury"/);
  assert.match(content, /Popped Out Eye/);
});

test("direct Wear presentation names the Item and shows readable durability", async () => {
  const h = harness();
  const target = actor("Actor.target");
  target.name = "Armed Descendant";
  const weapon = item(target, "blade", "weapon", {
    schemaVersion: 4, baseDamage: 6, wear: 1, equipped: true, range: 0, attackMode: "melee",
    checkStatId: "score", catalogId: "blade", configurationStatus: "configured", mechanicsSource: "catalog",
    traitIds: [], encumbrance: 1, description: "", commandReceipts: [],
  });
  weapon.name = "Iron Blade";
  h.addActor(target); h.items.set(weapon.uuid, weapon);
  const preview = await h.service.preview({
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: "wear-preview", expectedHubRevision: 0,
    providerId: "wear.apply",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [target.uuid], filters: { mob: "exclude" } },
    procedureRequest: { kind: "wear.apply", itemUuid: weapon.uuid, amount: 1 },
    overrides: [], presentationPolicy: "public",
  });
  assert.equal(preview.ok, true);
  const batch = await h.service.execute({
    type: "gmHub.batch.execute", schemaVersion: 1, commandId: "wear-batch", expectedHubRevision: 1,
    previewId: preview.data!.previewId, expectedPreviewRevision: 1,
  });
  assert.equal(batch.ok, true);
  const content = String(h.presentations[0]!.content);
  assert.match(content, /Armed Descendant<\/strong>: Iron Blade · Wear 2 · 6 remaining/);
  assert.doesNotMatch(content, /Actor\.target\.Item/);
});

test("group Wear resolves one shared Weapon by name per Actor and can remove Wear", async () => {
  const h = harness();
  const first = actor("Actor.first");
  const second = actor("Actor.second");
  const firstWeapon = item(first, "blade-one", "weapon", {
    schemaVersion: 4, baseDamage: 6, wear: 4, equipped: true, range: 0, attackMode: "melee",
    checkStatId: "score", catalogId: "blade", configurationStatus: "configured", mechanicsSource: "catalog",
    traitIds: [], encumbrance: 1, description: "", commandReceipts: [],
  });
  const secondWeapon = item(second, "blade-two", "weapon", { ...firstWeapon.system, wear: 3 });
  firstWeapon.name = "Iron Blade";
  secondWeapon.name = "Iron Blade";
  h.addActor(first);
  h.addActor(second);

  const preview = await h.service.preview({
    type: "gmHub.preview.prepare", schemaVersion: 1, commandId: "group-wear-preview", expectedHubRevision: 0,
    providerId: "wear.apply",
    targetQuery: { schemaVersion: 1, mode: "chosenActors", actorUuids: [first.uuid, second.uuid], filters: { mob: "exclude" } },
    procedureRequest: { kind: "wear.apply", itemName: "Iron Blade", itemType: "weapon", operation: "remove", amount: 2 },
    overrides: [], presentationPolicy: "public",
  });
  assert.equal(preview.ok, true);
  const normalizedWear = preview.data?.targetPlans
    .map((plan) => [plan.actorUuid, plan.normalizedInput.itemUuid, plan.normalizedInput.resultingWear])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  assert.deepEqual(normalizedWear, [
    [first.uuid, firstWeapon.uuid, 2],
    [second.uuid, secondWeapon.uuid, 1],
  ]);

  const batch = await h.service.execute({
    type: "gmHub.batch.execute", schemaVersion: 1, commandId: "group-wear-batch", expectedHubRevision: 1,
    previewId: preview.data!.previewId, expectedPreviewRevision: 1,
  });
  assert.equal(batch.ok, true);
  const wearCommands = h.commands.filter((command) => command.type === "equipment.setWear");
  assert.deepEqual(wearCommands
    .map((command: any) => [command.actorUuid, command.itemUuid, command.resultingWear])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0]))), [
    [first.uuid, firstWeapon.uuid, 2],
    [second.uuid, secondWeapon.uuid, 1],
  ]);
});
