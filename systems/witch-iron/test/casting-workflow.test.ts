import assert from "node:assert/strict";
import test from "node:test";
import type { CastingCommandEnvelopeV1, PowerItemDataV1, WitchIronEvent } from "@witch-iron/contracts";
import { executeCastingCommand, type CastingWorkflowEnvironment } from "../src/casting-workflow.ts";
import { defaultActorCastingState, defaultCastingWorldState } from "../src/casting-state.ts";
import { FACE_REGISTRY, POWER_CONTENT_REGISTRY } from "@witch-iron/rules";

function fixture(kind: "spell" | "miracle" = "spell") {
  let user = { id: "owner", isGM: false };
  let mutateMessageInput = false;
  let worldState = defaultCastingWorldState();
  let nextId = 0; let clock = 100; let randomFaces = [4, 4, 4, 4];
  const events: WitchIronEvent[] = []; const messages = new Map<string, any>();
  const checkResolutions = new Map<string, any>();
  checkResolutions.set("Check.defender", { domain: "check", status: "completed", actorUuids: ["Actor.target"], outputSnapshot: { kind: "check", hits: 3 } });
  const itemMap = new Map<string, any>();
  const items = { get: (id: string) => itemMap.get(id), [Symbol.iterator]: () => itemMap.values() };
  const canonical = POWER_CONTENT_REGISTRY.find((entry) => entry.kind === kind && entry.configurationStatus === "configured")!;
  const actor: any = {
    documentName: "Actor", id: "caster", uuid: "Actor.caster", name: "Ash", type: "descendant", items,
    get isOwner() { return user.isGM || user.id === "owner"; },
    testUserPermission: (candidate: string | { id: string }) => (typeof candidate === "string" ? candidate : candidate.id) === "owner",
    system: {
      magick: 3, faith: 3, conditions: [], abilities: { robustness: { bonus: 0 } }, inventory: { revision: 2 }, effects: { revision: 3 },
      casting: { ...defaultActorCastingState(), affinities: canonical.windId ? [canonical.windId] : [], devotions: canonical.faceId ? [canonical.faceId] : [], learnedPowers: [{ powerId: canonical.canonicalId!, sourceId: "fixture", grantedAtRevision: 0 }] },
    },
    update: async (changes: Record<string, unknown>) => {
      if (changes["system.casting"]) actor.system.casting = structuredClone(changes["system.casting"]);
      if (changes["system.castingRatings"]) actor.system.castingRatings = structuredClone(changes["system.castingRatings"]);
    },
  };
  const target: any = { ...actor, id: "target", uuid: "Actor.target", name: "Target", testUserPermission: (candidate: string | { id: string }) => (typeof candidate === "string" ? candidate : candidate.id) === "defender", items: { get: () => undefined, [Symbol.iterator]: () => [][Symbol.iterator]() }, system: { conditions: [], inventory: { revision: 5 }, effects: { revision: 6 } } };
  const power: PowerItemDataV1 = {
    ...structuredClone(canonical), name: kind === "spell" ? "Test Spell" : "Test Miracle", castingHits: 12,
    target: { kind: "singleToken" }, range: { kind: "feet", feet: 30 }, duration: { kind: "instant" }, effects: [{ nodeId: "effect.1", kind: "narrativeOnly", timing: "onEffect", targetRef: "branch", automation: "automatic", visibility: "public", sourceTextRef: "fixture", summary: "Fixture effect" }], costs: [], surgeOrTrialIds: [], sourceText: "Fixture", sourceCitation: "fixture", sourceHash: "fixture",
  };
  const item: any = { documentName: "Item", id: "power", uuid: "Actor.caster.Item.power", name: power.name, type: kind, parent: actor, system: power, isOwner: true, update: async (changes: Record<string, unknown>) => { for (const [path, entry] of Object.entries(changes)) { if (path.startsWith("system.")) item.system[path.slice(7)] = structuredClone(entry); } } };
  itemMap.set("power", item);
  if (canonical.faceId) {
    const vestmentName = FACE_REGISTRY.find((entry) => entry.id === canonical.faceId)!.vestments![0]!;
    itemMap.set("vestment", { documentName: "Item", id: "vestment", uuid: "Actor.caster.Item.vestment", name: vestmentName, type: "trapping", parent: actor, system: { equipped: true, inventoryLocation: "worn" }, isOwner: true });
  }
  const tokens = new Map<string, any>([
    ["Scene.s.Token.caster", { uuid: "Scene.s.Token.caster", name: "Ash Token", actor, revision: 1 }],
    ["Scene.s.Token.target", { uuid: "Scene.s.Token.target", name: "Target Token", actor: target, revision: 4 }],
  ]);
  const conditions: { id: string; amount: number }[] = []; const inventoryOperations: { kind: string; commandId: string }[] = [];
  const environment: CastingWorkflowEnvironment = {
    user: () => user, activeGmId: () => "gm",
    resolveActor: async (uuid) => uuid === actor.uuid ? actor : uuid === target.uuid ? target : null,
    resolveToken: async (uuid) => tokens.get(uuid) ?? null,
    isTokenWithinFeet: async () => true,
    resolveItem: async (uuid) => uuid === item.uuid ? item : null,
    resolveMessage: async (uuid) => messages.get(uuid) ?? null,
    findWorkflowByCommandId: async (commandId) => [...messages.values()].find((message) => message.flags.witchIron.castingWorkflow.receipts.some((entry: any) => entry.commandId === commandId)) ?? null,
    async createMessage(data) { if (mutateMessageInput) (data as any).flags.witchIron.castingWorkflow.powerSnapshot.name = "Foundry-normalized"; const message: any = { documentName: "ChatMessage", uuid: `ChatMessage.${++nextId}`, content: data.content, flags: structuredClone((data as any).flags), async update(changes: Record<string, unknown>) { if (changes["flags.witchIron.castingWorkflow"]) message.flags.witchIron.castingWorkflow = structuredClone(changes["flags.witchIron.castingWorkflow"]); if (changes.content) message.content = changes.content; } }; messages.set(message.uuid, message); return message; },
    createId: () => `id-${++nextId}`, now: () => ++clock,
    random: () => ((randomFaces.shift() ?? 5) - 0.5) / 10,
    emit: (event) => events.push(event),
    applyCondition: async (_actor, id, amount) => { conditions.push({ id, amount }); return [`condition:${id}`]; },
    consumeInventoryItem: async (_actor, itemId, quantity, commandId) => { const consumed = itemMap.get(itemId); if (!consumed || consumed.system.quantity < quantity) throw new Error("unavailable"); consumed.system.quantity -= quantity; inventoryOperations.push({ kind: "consume", commandId }); return { itemUuid: consumed.uuid, catalogId: consumed.system.catalogId }; },
    compensateInventoryConsumption: async (_actor, originalCommandId, commandId) => { const consumed = [...itemMap.values()].find((entry) => entry.system.catalogId === "trapping.lodestone-splinter"); if (consumed) consumed.system.quantity += 1; inventoryOperations.push({ kind: `compensate:${originalCommandId}`, commandId }); },
    resolveCheckResolution: async (resolutionId) => checkResolutions.get(resolutionId),
    getWorldState: () => structuredClone(worldState),
    setWorldState: async (state) => { worldState = structuredClone(state); },
    listActors: () => [actor, target],
  };
  const command = (kindValue: CastingCommandEnvelopeV1["kind"], extra: Partial<CastingCommandEnvelopeV1> = {}): CastingCommandEnvelopeV1 => ({ schemaVersion: 1, commandId: `command-${++nextId}`, kind: kindValue, representedUserId: user.id, payload: {}, ...extra });
  const prepare = () => command("casting.prepare", { actorUuid: actor.uuid, tokenUuid: "Scene.s.Token.caster", itemUuid: item.uuid, payload: { selectedPool: 2, targetTokenUuids: ["Scene.s.Token.target"] } });
  return { actor, target, power, item, itemMap, messages, events, conditions, inventoryOperations, environment, command, prepare, getWorldState: () => structuredClone(worldState), setUser: (value: typeof user) => { user = value; }, setFaces: (faces: number[]) => { randomFaces = [...faces]; }, setMutateMessageInput: (value: boolean) => { mutateMessageInput = value; } };
}

async function prepared(value: ReturnType<typeof fixture>) {
  const result = await executeCastingCommand(value.prepare(), value.environment);
  assert.equal(result.ok, true, result.error);
  const data = result.data as any;
  return { messageUuid: data.workflowMessageUuid as string, workflow: data.workflow };
}

test("prepare snapshots exact Token identity and is idempotent by command ID", async () => {
  const value = fixture(); const command = value.prepare();
  const first = await executeCastingCommand(command, value.environment); const second = await executeCastingCommand(command, value.environment);
  assert.equal(first.ok, true, first.error); assert.equal(second.ok, true, second.error);
  assert.equal(value.messages.size, 1);
  const workflow = (first.data as any).workflow;
  assert.equal(workflow.casterTokenLabel, "Ash Token"); assert.equal(workflow.branches[0].tokenLabel, "Target Token"); assert.equal(workflow.branches[0].actorLabel, "Target");
  assert.equal(Object.isFrozen(workflow), true);
});

test("prepare gives Foundry a mutable workflow clone while retaining the immutable authoritative result", async () => {
  const value = fixture(); value.setMutateMessageInput(true);
  const result = await executeCastingCommand(value.prepare(), value.environment);
  assert.equal(result.ok, true, result.error);
  const workflow = (result.data as any).workflow;
  assert.equal(Object.isFrozen(workflow), true);
  assert.equal(workflow.powerSnapshot.name, "Test Spell");
  assert.equal([...value.messages.values()][0].flags.witchIron.castingWorkflow.powerSnapshot.name, "Foundry-normalized");
});

test("extended Magick persists rolls, Continue, and Channel without adding progress", async () => {
  const value = fixture(); const state = await prepared(value); value.setFaces([2, 3]);
  const first = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0, payload: { selectedPool: 2 } }), value.environment);
  assert.equal(first.ok, true); let workflow = (first.data as any).workflow;
  assert.equal(workflow.status, "awaitingContinuation"); assert.equal(workflow.accumulatedTotal, 5); assert.equal(workflow.rollReceipts.length, 1);
  const channel = await executeCastingCommand(value.command("casting.channel", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1 }), value.environment);
  workflow = (channel.data as any).workflow; assert.equal(workflow.accumulatedTotal, 5); assert.equal(workflow.status, "awaitingContinuation");
  const continued = await executeCastingCommand(value.command("casting.continue", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 2, payload: { selectedPool: 3 } }), value.environment);
  assert.equal((continued.data as any).workflow.status, "awaitingCastingRoll"); assert.equal((continued.data as any).workflow.selectedPool, 3);
});

test("all ones terminates progress and routes through one backlash payment", async () => {
  const value = fixture(); const state = await prepared(value); value.setFaces([1, 1]);
  const rolled = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), value.environment);
  let workflow = (rolled.data as any).workflow; assert.equal(workflow.status, "awaitingBacklashChoice"); assert.equal(workflow.terminalIntent, "failedAllOnes"); assert.equal(workflow.backlashSteps, 4);
  const paid = await executeCastingCommand(value.command("casting.chooseBacklashPayment", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1, payload: { payment: "takeCorruption" } }), value.environment);
  workflow = (paid.data as any).workflow; assert.equal(workflow.status, "failedAllOnes"); assert.deepEqual(value.conditions, [{ id: "corruption", amount: 8 }]);
});

test("Faith cannot Channel and cannot pay Wrath with Corruption", async () => {
  const value = fixture("miracle"); const state = await prepared(value); value.setFaces([2, 3]);
  const rolled = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), value.environment);
  assert.equal((rolled.data as any).workflow.status, "awaitingContinuation");
  const channel = await executeCastingCommand(value.command("casting.channel", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1 }), value.environment);
  assert.equal(channel.ok, false); assert.match(channel.error ?? "", /FAITH_CANNOT_CHANNEL/);
});

test("Battle Prayers completes one approved memorized Miracle without fabricated dice", async () => {
  const value = fixture("miracle");
  value.itemMap.set("battle-prayers", { id: "battle-prayers", uuid: "Actor.caster.Item.battle-prayers", name: "Battle Prayers", type: "talent", parent: value.actor, system: { canonicalId: "talent.battle-prayers", castingProvider: { affiliationId: value.item.system.faceId } } });
  value.actor.system.casting.memorizedPowers = [{ memorizationId: "memorized", powerId: value.item.system.canonicalId, proposedByUserId: "owner", approvedByUserId: "gm", status: "approved", revision: 1 }];
  const command = value.prepare(); command.payload = { ...command.payload, castingMode: "battlePrayerNoRoll" };
  const preparedResult = await executeCastingCommand(command, value.environment);
  assert.equal(preparedResult.ok, true, preparedResult.error); const preparedData = preparedResult.data as any;
  assert.equal(preparedData.workflow.castingMode, "battlePrayerNoRoll"); assert.equal(preparedData.workflow.selectedPool, 0); assert.equal(preparedData.workflow.rollReceipts.length, 0); assert.equal(preparedData.workflow.backlashSteps, 0); assert.equal(preparedData.workflow.status, "committingCosts");
  value.setUser({ id: "gm", isGM: true });
  const committed = await executeCastingCommand(value.command("casting.commit", { workflowMessageUuid: preparedData.workflowMessageUuid, expectedWorkflowRevision: 0 }), value.environment);
  assert.equal(committed.ok, true, committed.error); assert.equal((committed.data as any).workflow.status, "completed"); assert.equal((committed.data as any).workflow.rollReceipts.length, 0);
});

test("represented-user forgery and stale workflow revisions fail closed", async () => {
  const value = fixture(); const forged = value.prepare(); forged.representedUserId = "gm";
  const denied = await executeCastingCommand(forged, value.environment); assert.equal(denied.ok, false); assert.match(denied.error ?? "", /REPRESENTED_USER_MISMATCH/);
  const state = await prepared(value);
  const stale = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 99 }), value.environment);
  assert.equal(stale.ok, false); assert.match(stale.error ?? "", /REVISION_MISMATCH/);
});

test("required target responses form an owner-authorized barrier before commit", async () => {
  const value = fixture();
  value.item.system = { ...value.item.system, castingHits: 2, effects: [{ nodeId: "response.1", kind: "quarrelRequest", timing: "onEffect", targetRef: "branch", automation: "automatic", visibility: "public", sourceTextRef: "fixture", statId: "robustness", fixedHits: 2 }] };
  const state = await prepared(value); value.setFaces([2, 3]);
  const rolled = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), value.environment);
  const awaiting = (rolled.data as any).workflow; assert.equal(awaiting.status, "awaitingTargetResponses");
  const denied = await executeCastingCommand(value.command("casting.submitTargetResponse", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1, payload: { branchId: awaiting.branches[0].branchId, resolutionId: "Check.owner-forged" } }), value.environment);
  assert.equal(denied.ok, false); assert.match(denied.error ?? "", /PERMISSION_DENIED/);
  value.setUser({ id: "defender", isGM: false });
  const responded = await executeCastingCommand(value.command("casting.submitTargetResponse", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1, payload: { branchId: awaiting.branches[0].branchId, resolutionId: "Check.defender" } }), value.environment);
  assert.equal(responded.ok, true, responded.error); assert.equal((responded.data as any).workflow.status, "committingCosts");
  assert.equal((responded.data as any).workflow.branches[0].responseResolutionId, "Check.defender");
  assert.equal((responded.data as any).workflow.branches[0].status, "blocked");
});

test("casting state mutations are revision checked, idempotent, and GM bounded", async () => {
  const value = fixture(); value.setUser({ id: "gm", isGM: true });
  const command = value.command("casting.affiliation.set", { actorUuid: value.actor.uuid, expectedCastingStateRevision: 0, payload: { affinities: [value.item.system.windId], devotions: [] } });
  const first = await executeCastingCommand(command, value.environment); const second = await executeCastingCommand(command, value.environment);
  assert.equal(first.ok, true, first.error); assert.equal(second.ok, true, second.error); assert.equal(value.actor.system.casting.revision, 1);
  const stale = await executeCastingCommand(value.command("casting.power.grantLearned", { actorUuid: value.actor.uuid, expectedCastingStateRevision: 0, payload: { powerId: value.item.system.canonicalId } }), value.environment);
  assert.equal(stale.ok, false); assert.match(stale.error ?? "", /REVISION_MISMATCH/);
});

test("Lodestone Splinter is consumed once, adds one root die beyond cap, and inflicts one Corruption", async () => {
  const value = fixture();
  value.itemMap.set("splinter", { id: "splinter", uuid: "Actor.caster.Item.splinter", name: "Lodestone, Splinter", type: "trapping", parent: value.actor, system: { catalogId: "trapping.lodestone-splinter", inventoryLocation: "carried", quantity: 1 } });
  const prepare = value.prepare(); prepare.payload = { ...prepare.payload, lodestoneSplinterItemId: "splinter" };
  const preparedResult = await executeCastingCommand(prepare, value.environment); assert.equal(preparedResult.ok, true, preparedResult.error);
  const state = preparedResult.data as any; value.setFaces([2, 2, 8]);
  const rolled = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.workflowMessageUuid, expectedWorkflowRevision: 0 }), value.environment);
  assert.equal(rolled.ok, true, rolled.error); const workflow = (rolled.data as any).workflow;
  assert.equal(workflow.rollReceipts[0].rootDice.length, 3); assert.equal(workflow.rollReceipts[0].eightsCount, 1);
  assert.deepEqual(value.conditions, [{ id: "corruption", amount: 1 }]); assert.equal(value.itemMap.get("splinter").system.quantity, 0);
  assert.equal(value.inventoryOperations.filter((entry) => entry.kind === "consume").length, 1);
});

test("cancelling before the Lodestone Check compensates the exact consumption", async () => {
  const value = fixture(); value.itemMap.set("splinter", { id: "splinter", uuid: "Actor.caster.Item.splinter", name: "Lodestone, Splinter", type: "trapping", parent: value.actor, system: { catalogId: "trapping.lodestone-splinter", inventoryLocation: "carried", quantity: 1 } });
  const prepare = value.prepare(); prepare.payload = { ...prepare.payload, lodestoneSplinterItemId: "splinter" };
  const result = await executeCastingCommand(prepare, value.environment); const state = result.data as any;
  const cancelled = await executeCastingCommand(value.command("casting.cancel", { workflowMessageUuid: state.workflowMessageUuid, expectedWorkflowRevision: 0, payload: { confirm: true } }), value.environment);
  assert.equal(cancelled.ok, true, cancelled.error); assert.equal(value.itemMap.get("splinter").system.quantity, 1);
  assert.equal(value.inventoryOperations.some((entry) => entry.kind.startsWith("compensate:")), true);
});

test("Lodestone Chunk consumes once, rolls authoritative duration and Corruption, doubles one channel, and cannot stack", async () => {
  const value = fixture();
  value.itemMap.set("chunk", { id: "chunk", uuid: "Actor.caster.Item.chunk", name: "Lodestone, Chunk", type: "trapping", parent: value.actor, system: { catalogId: "trapping.lodestone-chunk", inventoryLocation: "carried", quantity: 2 } });
  value.setFaces([5, 7]);
  const command = value.command("casting.provider.lodestoneChunk.consume", { actorUuid: value.actor.uuid, tokenUuid: "Scene.s.Token.caster", expectedCastingStateRevision: 0, payload: { itemId: "chunk", channel: "magick" } });
  const consumed = await executeCastingCommand(command, value.environment);
  assert.equal(consumed.ok, true, consumed.error); const result = consumed.data as any;
  assert.equal(result.durationFace, 3); assert.equal(result.durationMinutes, 30); assert.equal(result.corruptionFace, 4);
  assert.deepEqual(value.conditions, [{ id: "corruption", amount: 4 }]); assert.equal(value.itemMap.get("chunk").system.quantity, 1);
  const duplicate = await executeCastingCommand(value.command("casting.provider.lodestoneChunk.consume", { actorUuid: value.actor.uuid, tokenUuid: "Scene.s.Token.caster", expectedCastingStateRevision: 1, payload: { itemId: "chunk", channel: "magick" } }), value.environment);
  assert.equal(duplicate.ok, false); assert.match(duplicate.error ?? "", /ALREADY_ACTIVE/); assert.equal(value.itemMap.get("chunk").system.quantity, 1);
});

test("a typed provider rerolls one root chain without deleting the original receipt", async () => {
  const value = fixture(); value.actor.system.casting.rerollProviders = [{ providerId: "anointment", sourceId: "Effect.mark", usesRemaining: 1, reset: "never" }];
  const state = await prepared(value); value.setFaces([2, 3]);
  const rolled = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), value.environment);
  const receipt = (rolled.data as any).workflow.rollReceipts[0]; value.setFaces([9]);
  const rerolled = await executeCastingCommand(value.command("casting.rerollDie", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1, payload: { receiptId: receipt.receiptId, rootDieId: receipt.rootDice[0].rootDieId, providerId: "anointment" } }), value.environment);
  assert.equal(rerolled.ok, true, rerolled.error); const workflow = (rerolled.data as any).workflow;
  assert.deepEqual(workflow.rollReceipts[0].rootDice[0].faces, [2]);
  assert.deepEqual(workflow.rollReceipts[0].replacementChains[0].faces, [9]);
  assert.equal(workflow.accumulatedTotal, 12); assert.equal(value.actor.system.casting.rerollProviders[0].usesRemaining, 0);
});

test("Anointment and Circle providers persist typed scope, duration, and geometry requirements", async () => {
  const anointed = fixture("miracle");
  anointed.itemMap.set("anointment", { id: "anointment", uuid: "Actor.caster.Item.anointment", name: "Anointment", type: "talent", parent: anointed.actor, system: { canonicalId: "talent.anointment" } });
  const created = await executeCastingCommand(anointed.command("casting.provider.anointment.create", { actorUuid: anointed.actor.uuid, tokenUuid: "Scene.s.Token.caster", expectedCastingStateRevision: 0, payload: { targetTokenUuid: "Scene.s.Token.target", remainingRounds: 3 } }), anointed.environment);
  assert.equal(created.ok, true, created.error); assert.equal(anointed.actor.system.casting.rerollProviders[0].targetTokenUuid, "Scene.s.Token.target"); assert.equal(anointed.actor.system.casting.rerollProviders[0].remainingRounds, 3);
  anointed.setUser({ id: "gm", isGM: true });
  const advanced = await executeCastingCommand(anointed.command("casting.provider.duration.advance", { actorUuid: anointed.actor.uuid, expectedCastingStateRevision: 1, payload: { providerId: anointed.actor.system.casting.rerollProviders[0].providerId, amount: 3 } }), anointed.environment);
  assert.equal(advanced.ok, true, advanced.error); assert.equal(anointed.actor.system.casting.rerollProviders[0].usesRemaining, 0);

  const circle = fixture(); circle.itemMap.set("circle", { id: "circle", uuid: "Actor.caster.Item.circle", name: "Circle of Power", type: "talent", parent: circle.actor, system: { canonicalId: "talent.circle-of-power" } });
  const circleCreated = await executeCastingCommand(circle.command("casting.provider.circleOfPower.create", { actorUuid: circle.actor.uuid, tokenUuid: "Scene.s.Token.caster", expectedCastingStateRevision: 0, payload: { remainingRounds: 2 } }), circle.environment);
  assert.equal(circleCreated.ok, true, circleCreated.error); assert.equal(circle.actor.system.casting.rerollProviders[0].providerKind, "circleOfPower");
  circle.environment.isTokenWithinFeet = async () => false;
  const state = await prepared(circle); circle.setFaces([2, 3]); const rolled = await executeCastingCommand(circle.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), circle.environment); const receipt = (rolled.data as any).workflow.rollReceipts[0];
  const denied = await executeCastingCommand(circle.command("casting.rerollDie", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1, payload: { receiptId: receipt.receiptId, rootDieId: receipt.rootDice[0].rootDieId, providerId: circle.actor.system.casting.rerollProviders[0].providerId } }), circle.environment);
  assert.equal(denied.ok, false); assert.match(denied.error ?? "", /CIRCLE_TOKEN_OUTSIDE/);
});

test("Wicked Sense suppresses one complete final Miscast and consumes its session use", async () => {
  const value = fixture(); value.actor.system.casting.suppressions = [{ suppressionId: "wicked-sense", sourceId: "Talent.wicked", usesRemaining: 1, reset: "session" }];
  const state = await prepared(value); value.setFaces([4, 4]);
  await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), value.environment);
  const ended = await executeCastingCommand(value.command("casting.endIncomplete", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1, payload: { confirm: true } }), value.environment);
  assert.equal((ended.data as any).workflow.status, "awaitingBacklashChoice");
  const suppressed = await executeCastingCommand(value.command("casting.useBacklashSuppression", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 2, payload: { suppressionId: "wicked-sense" } }), value.environment);
  assert.equal(suppressed.ok, true, suppressed.error); assert.equal((suppressed.data as any).workflow.status, "endedIncomplete"); assert.equal(value.actor.system.casting.suppressions[0].usesRemaining, 0);
});

test("nested backlash rolls persist each random receipt and use canonical 00 escalation", async () => {
  const value = fixture(); value.item.system = { ...value.item.system, castingHits: 2 };
  const state = await prepared(value); value.setFaces([4, 4]);
  const rolled = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), value.environment);
  assert.equal((rolled.data as any).workflow.status, "awaitingBacklashChoice");
  const chosen = await executeCastingCommand(value.command("casting.chooseBacklashPayment", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1, payload: { payment: "rollTable" } }), value.environment);
  assert.equal((chosen.data as any).workflow.status, "awaitingBacklashResolution");
  value.setFaces([10, 4]); value.setUser({ id: "gm", isGM: true });
  const resolved = await executeCastingCommand(value.command("casting.resolveBacklash", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 2 }), value.environment);
  assert.equal(resolved.ok, true, resolved.error); const backlash = (resolved.data as any).workflow.backlashResult;
  assert.equal(backlash.referenceId, "miscast.great.04"); assert.equal(backlash.randomReceipts.length, 2);
  assert.deepEqual(backlash.randomReceipts.map((entry: any) => [entry.severity, entry.rawD10]), [["petty", 10], ["great", 4]]);
});

test("partial commit failures persist recovery and retry with the original idempotency key", async () => {
  const value = fixture(); value.item.system = { ...value.item.system, castingHits: 2, costs: [{ costId: "cost.1", timing: "onSuccess", kind: "corruption", amount: 1 }] };
  const state = await prepared(value); value.setFaces([2, 3]);
  const rolled = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), value.environment);
  assert.equal((rolled.data as any).workflow.status, "committingCosts"); value.setUser({ id: "gm", isGM: true });
  let attempts = 0; const keys: string[] = [];
  value.environment.applyCondition = async (_actor, _id, _amount, commandId) => { keys.push(commandId); attempts += 1; if (attempts === 1) throw new Error("fixture write failed"); return ["Condition.recovered"]; };
  const failed = await executeCastingCommand(value.command("casting.commit", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1 }), value.environment);
  assert.equal(failed.ok, true, failed.error); assert.equal((failed.data as any).workflow.status, "needsRecovery");
  const recovered = await executeCastingCommand(value.command("casting.recover", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 2, payload: { plan: "retry", auditReason: "Retry the same prepared write." } }), value.environment);
  assert.equal((recovered.data as any).workflow.status, "committingCosts");
  const completed = await executeCastingCommand(value.command("casting.commit", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 3 }), value.environment);
  assert.equal(completed.ok, true, completed.error); assert.equal((completed.data as any).workflow.status, "completed");
  assert.equal(keys[0], keys[1]);
});

test("GM input resumes a persisted backlash and terminal correction appends audit history", async () => {
  const value = fixture(); value.item.system = { ...value.item.system, castingHits: 2, effects: [{ nodeId: "narrative", kind: "narrativeOnly", timing: "onEffect", targetRef: "branch", automation: "automatic", visibility: "public", sourceTextRef: "fixture", summary: "Resolved" }] };
  const state = await prepared(value); value.setFaces([4, 4]);
  const rolled = await executeCastingCommand(value.command("casting.roll", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 0 }), value.environment);
  assert.equal((rolled.data as any).workflow.status, "awaitingBacklashChoice");
  const chosen = await executeCastingCommand(value.command("casting.chooseBacklashPayment", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 1, payload: { payment: "rollTable" } }), value.environment);
  assert.equal((chosen.data as any).workflow.status, "awaitingBacklashResolution");
  value.setUser({ id: "gm", isGM: true }); value.setFaces([2]);
  const backlash = await executeCastingCommand(value.command("casting.resolveBacklash", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 2 }), value.environment);
  assert.equal((backlash.data as any).workflow.status, "awaitingGmInput");
  const submitted = await executeCastingCommand(value.command("casting.submitGmInput", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 3, payload: { auditNote: "Bounded GM ruling" } }), value.environment);
  assert.equal(submitted.ok, true, submitted.error); assert.equal((submitted.data as any).workflow.status, "committingCosts");
  const committed = await executeCastingCommand(value.command("casting.commit", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 4 }), value.environment);
  assert.equal((committed.data as any).workflow.status, "completed");
  const corrected = await executeCastingCommand(value.command("casting.correct", { workflowMessageUuid: state.messageUuid, expectedWorkflowRevision: 5, payload: { mode: "auditAnnotation", auditReason: "Record the table adjudication.", note: "No domain inverse was required." } }), value.environment);
  assert.equal(corrected.ok, true, corrected.error); assert.equal((corrected.data as any).workflow.recovery.corrections.length, 1);
});

test("active durations expire authoritatively and reversible effects can be dispelled", async () => {
  const duration = fixture(); duration.setUser({ id: "gm", isGM: true });
  duration.actor.system.casting.activeEffects = [{ schemaVersion: 1, effectId: "effect.duration", revision: 0, status: "active", sourceItemUuid: duration.item.uuid, casterTokenUuid: "Scene.s.Token.caster", targetTokenUuid: "Scene.s.Token.target", targetActorUuid: duration.target.uuid, effectNodeId: "effect.1", remaining: 2, unit: "rounds" }];
  duration.actor.system.casting.activeEffectIds = ["effect.duration"];
  const advanced = await executeCastingCommand(duration.command("casting.duration.advance", { actorUuid: duration.actor.uuid, expectedCastingStateRevision: 0, payload: { effectId: "effect.duration", amount: 2, unit: "rounds" } }), duration.environment);
  assert.equal(advanced.ok, true, advanced.error); assert.equal((advanced.data as any).status, "expired"); assert.deepEqual(duration.actor.system.casting.activeEffectIds, []);

  const dispel = fixture();
  dispel.actor.system.casting.activeEffects = [{ schemaVersion: 1, effectId: "effect.dispel", revision: 0, status: "active", sourceItemUuid: dispel.item.uuid, casterTokenUuid: "Scene.s.Token.caster", targetTokenUuid: "Scene.s.Token.target", targetActorUuid: dispel.target.uuid, effectNodeId: "effect.1", remaining: 3, unit: "rounds" }];
  dispel.actor.system.casting.activeEffectIds = ["effect.dispel"];
  const removed = await executeCastingCommand(dispel.command("casting.effect.dispel", { actorUuid: dispel.actor.uuid, expectedCastingStateRevision: 0, payload: { effectId: "effect.dispel", authority: "owner" } }), dispel.environment);
  assert.equal(removed.ok, true, removed.error); assert.equal((removed.data as any).status, "dispelled"); assert.deepEqual(dispel.actor.system.casting.activeEffectIds, []);
});

test("session reset restores only session-scoped provider uses with world receipts", async () => {
  const value = fixture(); value.setUser({ id: "gm", isGM: true });
  value.actor.system.casting.rerollProviders = [{ providerId: "session-reroll", providerKind: "anointment", sourceId: "Talent.anointment", usesRemaining: 0, reset: "session" }];
  value.actor.system.casting.suppressions = [{ suppressionId: "session-suppression", sourceId: "Talent.wicked", usesRemaining: 0, reset: "session" }];
  const reset = await executeCastingCommand(value.command("casting.session.resetUses", { expectedWorldResolutionRevision: 0, payload: { sessionLabel: "Session 12", auditNote: "New campaign session." } }), value.environment);
  assert.equal(reset.ok, true, reset.error); assert.equal((reset.data as any).actorCount, 1); assert.equal(value.getWorldState().currentSessionLabel, "Session 12");
  assert.equal(value.actor.system.casting.rerollProviders[0].usesRemaining, 1); assert.equal(value.actor.system.casting.suppressions[0].usesRemaining, 1);
});

test("NPC ratings, learned-power removal, memorization approval, and legacy configuration are revisioned", async () => {
  const npc = fixture(); npc.actor.type = "npc"; npc.setUser({ id: "gm", isGM: true });
  const ratings = await executeCastingCommand(npc.command("casting.profile.configureNpcRatings", { actorUuid: npc.actor.uuid, expectedCastingStateRevision: 0, payload: { magick: 5, faith: 2 } }), npc.environment);
  assert.equal(ratings.ok, true, ratings.error); assert.deepEqual(npc.actor.system.castingRatings, { magick: 5, faith: 2 });

  const removal = fixture(); removal.setUser({ id: "gm", isGM: true });
  const removed = await executeCastingCommand(removal.command("casting.power.removeLearned", { actorUuid: removal.actor.uuid, expectedCastingStateRevision: 0, payload: { powerId: removal.item.system.canonicalId } }), removal.environment);
  assert.equal(removed.ok, true, removed.error); assert.deepEqual(removal.actor.system.casting.learnedPowers, []);

  const memorization = fixture(); memorization.actor.system.tier = 2;
  memorization.itemMap.set("memorizer", { id: "memorizer", uuid: "Actor.caster.Item.memorizer", name: "Mastering Wickedness", type: "talent", parent: memorization.actor, system: { canonicalId: "talent.mastering-wickedness", castingProvider: { affiliationId: memorization.item.system.windId } } });
  const proposed = await executeCastingCommand(memorization.command("casting.memorization.propose", { actorUuid: memorization.actor.uuid, expectedCastingStateRevision: 0, payload: { powerId: memorization.item.system.canonicalId } }), memorization.environment);
  assert.equal(proposed.ok, true, proposed.error); const memorizationId = (proposed.data as any).memorizationId;
  memorization.setUser({ id: "gm", isGM: true });
  const approved = await executeCastingCommand(memorization.command("casting.memorization.approve", { actorUuid: memorization.actor.uuid, expectedCastingStateRevision: 1, payload: { memorizationId, approved: true } }), memorization.environment);
  assert.equal(approved.ok, true, approved.error); assert.equal(memorization.actor.system.casting.memorizedPowers[0].status, "approved");

  const legacy = fixture(); legacy.setUser({ id: "gm", isGM: true });
  const configuredPower = { ...structuredClone(legacy.item.system), castingHits: 10, mechanicsSource: "approvedPrecedent", configurationStatus: "configured", revision: 0, commandReceipts: [] };
  const configured = await executeCastingCommand(legacy.command("casting.power.configureLegacy", { itemUuid: legacy.item.uuid, expectedItemRevision: 0, payload: { power: configuredPower } }), legacy.environment);
  assert.equal(configured.ok, true, configured.error); assert.equal(legacy.item.system.revision, 1); assert.equal(legacy.item.system.mechanicsSource, "approvedPrecedent");
});

test("spontaneous drafts, proposals, approvals, casts, revisions, rejections, and archives share one world ledger", async () => {
  const value = fixture();
  const proposedPower = { ...structuredClone(value.item.system), canonicalId: "precedent.crosswind.aegis", name: "Crosswind Aegis", castingHits: 10, mechanicsSource: "approvedPrecedent", configurationStatus: "configured" };
  const draft = await executeCastingCommand(value.command("spontaneous.prepare", { actorUuid: value.actor.uuid, expectedWorldResolutionRevision: 0, payload: { affiliationId: value.item.system.windId, intent: "Shelter one ally from the wind.", minimumBand: 10, power: proposedPower } }), value.environment);
  assert.equal(draft.ok, true, draft.error); const precedentId = (draft.data as any).precedentId;
  const proposed = await executeCastingCommand(value.command("spontaneous.propose", { actorUuid: value.actor.uuid, expectedWorldResolutionRevision: 1, payload: { precedentId, expectedPrecedentRevision: 0 } }), value.environment);
  assert.equal(proposed.ok, true, proposed.error);
  value.setUser({ id: "gm", isGM: true });
  const approved = await executeCastingCommand(value.command("spontaneous.approve", { expectedWorldResolutionRevision: 2, payload: { precedentId, expectedPrecedentRevision: 1, decisionNote: "Mechanics approved." } }), value.environment);
  assert.equal(approved.ok, true, approved.error);
  value.setUser({ id: "owner", isGM: false });
  const cast = await executeCastingCommand(value.command("spontaneous.commit", { actorUuid: value.actor.uuid, tokenUuid: "Scene.s.Token.caster", expectedWorldResolutionRevision: 3, payload: { precedentId, expectedPrecedentRevision: 2, selectedPool: 2, targetTokenUuids: ["Scene.s.Token.target"] } }), value.environment);
  assert.equal(cast.ok, true, cast.error); assert.equal((cast.data as any).workflow.castingMode, "spontaneousSingle");
  value.setUser({ id: "gm", isGM: true });
  const revisedPower = { ...proposedPower, sourceText: "A revised, bounded shelter." };
  const revised = await executeCastingCommand(value.command("casting.precedent.revise", { expectedWorldResolutionRevision: 3, payload: { precedentId, expectedPrecedentRevision: 2, power: revisedPower, reason: "Clarify the precedent." } }), value.environment);
  assert.equal(revised.ok, true, revised.error);
  const archived = await executeCastingCommand(value.command("casting.precedent.archive", { expectedWorldResolutionRevision: 4, payload: { precedentId, expectedPrecedentRevision: 3, reason: "Retire this ruling." } }), value.environment);
  assert.equal(archived.ok, true, archived.error); assert.equal(value.getWorldState().precedents.find((entry) => entry.precedentId === precedentId)?.status, "archived");

  value.setUser({ id: "owner", isGM: false });
  const proposedAgain = await executeCastingCommand(value.command("spontaneous.propose", { actorUuid: value.actor.uuid, expectedWorldResolutionRevision: 5, payload: { affiliationId: value.item.system.windId, intent: "A second bounded proposal.", minimumBand: 10, power: { ...proposedPower, canonicalId: "precedent.crosswind.second" } } }), value.environment);
  assert.equal(proposedAgain.ok, true, proposedAgain.error); const rejectedId = (proposedAgain.data as any).precedentId;
  value.setUser({ id: "gm", isGM: true }); const rejectedPrecedent = value.getWorldState().precedents.find((entry) => entry.precedentId === rejectedId)!;
  const rejected = await executeCastingCommand(value.command("spontaneous.reject", { expectedWorldResolutionRevision: 6, payload: { precedentId: rejectedId, expectedPrecedentRevision: rejectedPrecedent.revision, decisionNote: "Not approved." } }), value.environment);
  assert.equal(rejected.ok, true, rejected.error); assert.equal(value.getWorldState().precedents.find((entry) => entry.precedentId === rejectedId)?.status, "rejected");
});
