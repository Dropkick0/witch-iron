import assert from "node:assert/strict";
import test from "node:test";
import { executeCombatThroughSocket, executeRepresentedSocketCommand, registerSystemSocket, selectDeterministicActiveGm, type SocketRequest } from "../src/socket.ts";

test("one deterministic active GM is selected", () => {
  const users: any[] = [
    { id: "gm-z", isGM: true, active: true },
    { id: "player", isGM: false, active: true },
    { id: "gm-a", isGM: true, active: true },
    { id: "gm-offline", isGM: true, active: false },
  ];
  assert.equal(selectDeterministicActiveGm(users)?.id, "gm-a");
});

test("the GM socket rejects inactive, mismatched, and non-combat payloads before execution", async () => {
  let executed = false;
  const factory: any = () => async () => { executed = true; return { ok: true, commandType: "combat.cancel", events: [] }; };
  const base: SocketRequest = { kind: "combatCommandRequest", requestId: "r", commandId: "c", userId: "player",
    command: { type: "combat.cancel", commandId: "c", workflowMessageUuid: "ChatMessage.x", expectedRevision: 1 } };
  assert.match((await executeRepresentedSocketCommand(base, undefined, factory)).error ?? "", /not active/);
  assert.match((await executeRepresentedSocketCommand({ ...base, commandId: "wrong" }, { id: "player", active: true, isGM: false, targets: new Set() }, factory)).error ?? "", /mismatch/);
  assert.match((await executeRepresentedSocketCommand({ ...base, command: { type: "condition.apply", actorUuid: "Actor.x", condition: { id: "pain", rating: 1 } } }, { id: "player", active: true, isGM: false, targets: new Set() }, factory)).error ?? "", /only combat/);
  assert.equal(executed, false);
});

test("the GM socket executes once as the represented active user", async () => {
  let representedId = ""; let executions = 0;
  const factory: any = (overrides: any) => async (command: any) => {
    representedId = overrides.user().id; executions += 1;
    return { ok: false, commandType: command.type, error: "Stale combat workflow revision", events: [] };
  };
  const request: SocketRequest = { kind: "combatCommandRequest", requestId: "r", commandId: "c", userId: "player",
    command: { type: "combat.cancel", commandId: "c", workflowMessageUuid: "ChatMessage.x", expectedRevision: 0 } };
  const result = await executeRepresentedSocketCommand(request, { id: "player", active: true, isGM: false, targets: new Set() }, factory);
  assert.equal(executions, 1); assert.equal(representedId, "player"); assert.match(result.error ?? "", /Stale/);
});

test("the GM socket returns an executor failure instead of leaving the requesting player to time out", async () => {
  const factory: any = () => async () => { throw new Error("Actor ownership is required."); };
  const request: SocketRequest = {
    kind: "combatCommandRequest", requestId: "commerce-request", commandId: "commerce-command", userId: "player",
    command: {
      type: "commerce.shop.commit",
      commandId: "commerce-command",
      expectedCommerceRevision: 0,
      cart: { actorUuid: "Actor.player", actorInventoryRevision: 0, buys: [], sells: [], services: [] },
    },
  };
  const represented: any = { id: "player", active: true, isGM: false, targets: new Set() };
  const result = await executeRepresentedSocketCommand(request, represented, factory);
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /ownership/);
});

test("the active-GM socket accepts Mob commands without broadening to unrelated mutations", async () => {
  let receivedType = "";
  const factory: any = () => async (command: any) => {
    receivedType = command.type;
    return { ok: true, commandType: command.type, events: [] };
  };
  const request: SocketRequest = {
    kind: "combatCommandRequest",
    requestId: "mob-request",
    commandId: "mob-command",
    userId: "player",
    command: {
      type: "mob.attack.start",
      commandId: "mob-command",
      mobActorUuid: "Actor.mob",
      targetActorUuid: "Actor.target",
      weaponItemId: "weapon",
      expectedRevision: 2,
    },
  };
  const result = await executeRepresentedSocketCommand(request, { id: "player", active: true, isGM: false, targets: new Set() }, factory);
  assert.equal(result.ok, true);
  assert.equal(receivedType, "mob.attack.start");
});

test("the active-GM socket transports owner Line proposals through the same represented-user boundary", async () => {
  let represented = ""; let received = "";
  const factory: any = (overrides: any) => async (command: any) => {
    represented = overrides.user().id; received = command.type;
    return { ok: true, commandType: command.type, events: [] };
  };
  const request: SocketRequest = {
    kind: "combatCommandRequest", requestId: "line-request", commandId: "line-command", userId: "player",
    command: { type: "line.lineage.proposeUnlock", commandId: "line-command", lineActorUuid: "Actor.line", expectedRevision: 4, lineageId: "academic", note: "Recovered the forbidden map" },
  };
  const result = await executeRepresentedSocketCommand(request, { id: "player", active: true, isGM: false, targets: new Set() }, factory);
  assert.equal(result.ok, true); assert.equal(received, "line.lineage.proposeUnlock"); assert.equal(represented, "player");
});

test("no active GM fails before emitting or mutating", async () => {
  let emitted = false;
  const users: any = Object.assign([{ id: "player", isGM: false, active: true }], { get() { return undefined; } });
  Object.assign(globalThis, { game: {
    user: { id: "player", isGM: false, active: true }, users,
    socket: { on() {}, emit() { emitted = true; } },
  } });
  const result = await executeCombatThroughSocket({ type: "combat.cancel", commandId: "socket", workflowMessageUuid: "ChatMessage.x", expectedRevision: 1 });
  assert.equal(result.ok, false); assert.match(result.error ?? "", /No active GM/); assert.equal(emitted, false);
});

test("a player request completes through the registered V14 system socket response", async () => {
  let receiver: ((payload: any) => void) | undefined;
  let request: SocketRequest | undefined;
  const gm = { id: "gm", isGM: true, active: true };
  const player = { id: "player", isGM: false, active: true };
  const users: any = Object.assign([player, gm], { get(id: string) { return id === "gm" ? gm : id === "player" ? player : undefined; } });
  Object.assign(globalThis, { game: {
    user: player, users,
    socket: {
      on(channel: string, callback: (payload: any) => void) { assert.equal(channel, "system.witch-iron"); receiver = callback; },
      emit(channel: string, payload: SocketRequest) {
        assert.equal(channel, "system.witch-iron"); request = payload;
        queueMicrotask(() => receiver?.({ kind: "combatCommandResponse", requestId: payload.requestId, userId: "player", result: { ok: true, commandType: payload.command.type, data: { transported: true }, events: [] } }));
      },
    },
  } });
  registerSystemSocket();
  const result = await executeCombatThroughSocket({ type: "combat.cancel", commandId: "socket-roundtrip", workflowMessageUuid: "ChatMessage.x", expectedRevision: 1 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, { transported: true });
  assert.equal(request?.userId, "player");
  assert.equal(request?.commandId, "socket-roundtrip");
});
