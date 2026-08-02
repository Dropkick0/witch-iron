import assert from "node:assert/strict";
import test from "node:test";
import { deduplicateReceivedRequest, executeCombatThroughSocket, executeRepresentedSocketCommand, registerSystemSocket, selectDeterministicActiveGm, socketSafeResult, type SocketRequest } from "../src/socket.ts";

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
  assert.match((await executeRepresentedSocketCommand({ ...base, command: { type: "condition.apply", actorUuid: "Actor.x", condition: { id: "pain", rating: 1 } } }, { id: "player", active: true, isGM: false, targets: new Set() }, factory)).error ?? "", /only validated Combat/);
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

test("socket retries share one in-flight authoritative execution", async () => {
  let executions = 0;
  let release!: (result: any) => void;
  const delayed = new Promise<any>((resolve) => { release = resolve; });
  const execute = async () => { executions += 1; return await delayed; };
  const first = deduplicateReceivedRequest("retry-deduplication", execute);
  const retry = deduplicateReceivedRequest("retry-deduplication", execute);
  assert.equal(first, retry);
  assert.equal(executions, 0);
  release({ ok: true, commandType: "medical.treatment.afterCare.resolve", events: [] });
  assert.equal((await first).ok, true);
  assert.equal((await retry).ok, true);
  assert.equal(executions, 1);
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

test("no GM account fails before emitting or mutating", async () => {
  let emitted = false;
  const users: any = Object.assign([{ id: "player", isGM: false, active: true }], { get() { return undefined; } });
  Object.assign(globalThis, { game: {
    user: { id: "player", isGM: false, active: true }, users,
    socket: { on() {}, emit() { emitted = true; } },
  } });
  const result = await executeCombatThroughSocket({ type: "combat.cancel", commandId: "socket", workflowMessageUuid: "ChatMessage.x", expectedRevision: 1 });
  assert.equal(result.ok, false); assert.match(result.error ?? "", /No GM account/); assert.equal(emitted, false);
});

test("the active GM executes a represented command locally without relying on socket echo", async () => {
  let emitted = false;
  const gm = { id: "gm", isGM: true, active: true, targets: new Set() };
  const users: any = Object.assign([gm], { get(id: string) { return id === "gm" ? gm : undefined; } });
  Object.assign(globalThis, { game: {
    user: gm, users,
    socket: { on() {}, emit() { emitted = true; } },
  } });
  const result = await executeCombatThroughSocket({
    type: "combat.cancel", commandId: "local-gm", workflowMessageUuid: "ChatMessage.x", expectedRevision: 1,
  });
  assert.equal(emitted, false);
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.error ?? "", /did not answer/);
});

test("a player request broadcasts through the registered V14 system socket while naming one GM", async () => {
  let receiver: ((payload: any) => void) | undefined;
  let request: SocketRequest | undefined;
  let recipients: string[] | undefined;
  const gm = { id: "gm", isGM: true, active: true };
  const player = { id: "player", isGM: false, active: true };
  const users: any = Object.assign([player, gm], { get(id: string) { return id === "gm" ? gm : id === "player" ? player : undefined; } });
  Object.assign(globalThis, { game: {
    user: player, users,
    socket: {
      on(channel: string, callback: (payload: any) => void) { assert.equal(channel, "system.witch-iron"); receiver = callback; },
      emit(channel: string, payload: SocketRequest, options?: { recipients?: string[] }) {
        assert.equal(channel, "system.witch-iron"); request = payload;
        recipients = options?.recipients;
        queueMicrotask(() => receiver?.({ kind: "combatCommandResponse", requestId: payload.requestId, userId: "player", result: { ok: true, commandType: payload.command.type, data: { transported: true }, events: [] } }));
      },
    },
  } });
  registerSystemSocket();
  const result = await executeCombatThroughSocket({ type: "combat.cancel", commandId: "socket-roundtrip", workflowMessageUuid: "ChatMessage.x", expectedRevision: 1 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, { transported: true });
  assert.equal(request?.userId, "player");
  assert.equal(request?.gmUserId, "gm");
  assert.equal(request?.commandId, "socket-roundtrip");
  assert.equal(recipients, undefined);
});

test("a player names a known GM when presence is hidden and uses reliable broadcast delivery", async () => {
  let receiver: ((payload: any) => void) | undefined;
  let recipients: string[] | undefined;
  let request: SocketRequest | undefined;
  const hiddenGm = { id: "gm", isGM: true, active: false };
  const player = { id: "player", isGM: false, active: true };
  const users: any = Object.assign([player, hiddenGm], {
    get(id: string) { return id === "gm" ? hiddenGm : id === "player" ? player : undefined; },
  });
  Object.assign(globalThis, { game: {
    user: player, users,
    socket: {
      on(_channel: string, callback: (payload: any) => void) { receiver = callback; },
      emit(_channel: string, payload: SocketRequest, options?: { recipients?: string[] }) {
        request = payload;
        recipients = options?.recipients;
        queueMicrotask(() => receiver?.({
          kind: "combatCommandResponse", requestId: payload.requestId, userId: "player",
          result: { ok: true, commandType: payload.command.type, events: [] },
        }));
      },
    },
  } });
  registerSystemSocket();
  const result = await executeCombatThroughSocket({
    type: "combat.cancel", commandId: "hidden-presence", workflowMessageUuid: "ChatMessage.x", expectedRevision: 1,
  });
  assert.equal(result.ok, true);
  assert.equal(request?.gmUserId, "gm");
  assert.equal(recipients, undefined);
});

test("socket registration is idempotent for one live socket object", () => {
  let registrations = 0;
  const socket = { on() { registrations += 1; }, emit() {} };
  Object.assign(globalThis, { game: {
    user: { id: "player", isGM: false, active: true },
    users: Object.assign([], { get() { return undefined; } }),
    socket,
  } });
  registerSystemSocket();
  registerSystemSocket();
  assert.equal(registrations, 1);
});

test("socket registration safely waits when Foundry has not created game.socket yet", () => {
  Object.assign(globalThis, { game: {
    user: { id: "player", isGM: false, active: true },
    users: Object.assign([], { get() { return undefined; } }),
    socket: undefined,
  } });
  assert.doesNotThrow(() => registerSystemSocket());
});

test("socket results reduce persistence operators to clone-safe JSON transport data", () => {
  class PersistenceOperator {
    constructor(readonly value: unknown) {}
    toJSON() { return this.value; }
  }
  const source: any = { ok: true, commandType: "combat.respond", data: { workflow: new PersistenceOperator({ schemaVersion: 4, revision: 2 }) }, events: [] };
  const projected: any = socketSafeResult(source);
  assert.deepEqual(projected.data.workflow, { schemaVersion: 4, revision: 2 });
  assert.equal(Object.getPrototypeOf(projected.data.workflow), Object.prototype);
});
