import type { CommandResult, WitchIronCommand } from "@witch-iron/contracts";
import { createCommandExecutor } from "./commands.ts";
import { createCommandId } from "./ids.ts";
import { createFoundryGmHubService } from "./gm-hub-foundry.ts";

const CHANNEL = "system.witch-iron";
const TIMEOUT_MS = 14000;
const RETRY_DELAYS_MS = [1500, 4000, 7000, 10500] as const;
const RECEIVED_REQUEST_TTL_MS = 30000;
const registeredSockets = new WeakSet<object>();
const receivedRequestExecutions = new Map<string, Promise<CommandResult>>();

export interface SocketRequest {
  kind: "combatCommandRequest";
  requestId: string;
  commandId: string;
  userId: string;
  gmUserId?: string;
  command: WitchIronCommand;
}

interface SocketResponse {
  kind: "combatCommandResponse";
  requestId: string;
  userId: string;
  result: CommandResult;
}

type SocketPayload = SocketRequest | SocketResponse;
const pending = new Map<string, {
  resolve(value: CommandResult): void;
  timer: ReturnType<typeof setTimeout>;
  retries: ReturnType<typeof setTimeout>[];
}>();

export function registerSystemSocket(): void {
  const socket = game.socket as typeof game.socket | undefined;
  if (!socket || registeredSockets.has(socket)) return;
  registeredSockets.add(socket);
  socket.on(CHANNEL, (payload: SocketPayload) => {
    void receive(payload).catch((error) => void respondToUnexpectedReceiveError(payload, error));
  });
}

export async function executeCombatThroughSocket(command: WitchIronCommand): Promise<CommandResult> {
  const activeGm = deterministicActiveGm();
  const gmRecipients = [...game.users]
    .filter((user) => user.isGM)
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((user) => user.id);
  if (!gmRecipients.length) return failure(command, "No GM account is available to execute this combat action.");
  const gmUserId = activeGm?.id ?? gmRecipients[0]!;
  const requestId = createCommandId();
  const request: SocketRequest = {
    kind: "combatCommandRequest", requestId, commandId: "commandId" in command ? String(command.commandId) : "",
    userId: game.user.id, gmUserId, command: structuredClone(command),
  };
  if (activeGm?.id === game.user.id) return executeRepresentedSocketCommand(request, game.user);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const waiting = pending.get(requestId);
      for (const retry of waiting?.retries ?? []) clearTimeout(retry);
      pending.delete(requestId);
      resolve(failure(command, "The active GM did not answer the combat request in time."));
    }, TIMEOUT_MS);
    const retries = RETRY_DELAYS_MS.map((delay) => setTimeout(() => {
      if (pending.has(requestId)) game.socket.emit(CHANNEL, request);
    }, delay));
    pending.set(requestId, { resolve, timer, retries });
    // Foundry's custom system socket has historically delivered broadcast
    // messages reliably even when client presence or per-user socket routing is
    // stale after a reconnect. The payload still binds one designated GM, and
    // receive() rejects the request on every other client.
    game.socket.emit(CHANNEL, request);
  });
}

export function deterministicActiveGm(): FoundryUser | undefined {
  return selectDeterministicActiveGm([...game.users]);
}

export function selectDeterministicActiveGm(users: readonly FoundryUser[]): FoundryUser | undefined {
  return [...users]
    .filter((user) => user.active && user.isGM)
    .sort((left, right) => left.id.localeCompare(right.id))[0];
}

async function receive(payload: SocketPayload): Promise<void> {
  if (!payload || typeof payload !== "object") return;
  if (payload.kind === "combatCommandResponse") {
    if (payload.userId !== game.user.id) return;
    const waiting = pending.get(payload.requestId);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    for (const retry of waiting.retries) clearTimeout(retry);
    pending.delete(payload.requestId); waiting.resolve(payload.result); return;
  }
  if (!isDesignatedGmReceiver(payload)) return;
  const represented = game.users.get(payload.userId);
  const result = await deduplicateReceivedRequest(
    payload.requestId,
    () => executeRepresentedSocketCommand(payload, represented),
  );
  game.socket.emit(
    CHANNEL,
    { kind: "combatCommandResponse", requestId: payload.requestId, userId: payload.userId, result } satisfies SocketResponse,
  );
}

export function deduplicateReceivedRequest(
  requestId: string,
  execute: () => Promise<CommandResult>,
): Promise<CommandResult> {
  const existing = receivedRequestExecutions.get(requestId);
  if (existing) return existing;
  const execution = Promise.resolve().then(execute);
  receivedRequestExecutions.set(requestId, execution);
  void execution.finally(() => {
    const cleanup = setTimeout(() => {
      if (receivedRequestExecutions.get(requestId) === execution) receivedRequestExecutions.delete(requestId);
    }, RECEIVED_REQUEST_TTL_MS);
    (cleanup as unknown as { unref?(): void }).unref?.();
  }).catch(() => undefined);
  return execution;
}

function respondToUnexpectedReceiveError(payload: SocketPayload, error: unknown): void {
  if (payload?.kind !== "combatCommandRequest") return;
  if (!isDesignatedGmReceiver(payload)) return;
  const result = failure(payload.command, error instanceof Error ? error.message : String(error));
  game.socket.emit(
    CHANNEL,
    { kind: "combatCommandResponse", requestId: payload.requestId, userId: payload.userId, result } satisfies SocketResponse,
  );
}

function isDesignatedGmReceiver(payload: SocketRequest): boolean {
  if (!game.user.isGM) return false;
  if (payload.gmUserId) return payload.gmUserId === game.user.id;
  return deterministicActiveGm()?.id === game.user.id;
}

export async function executeRepresentedSocketCommand(
  payload: SocketRequest,
  represented: FoundryUser | undefined,
  factory: typeof createCommandExecutor = createCommandExecutor,
): Promise<CommandResult> {
  if (!payload.command?.type || !["combat.", "mob.", "campaign.", "line.", "commerce.", "medical.", "gmHub."].some((prefix) => payload.command.type.startsWith(prefix))) {
    return { ok: false, commandType: "combat.cancel", error: "The Witch Iron action socket accepts only validated Combat, Mob, Campaign, Line, Commerce, Medical, or GM Hub commands.", events: [] };
  }
  if (!represented?.active || represented.id !== payload.userId) return failure(payload.command, "The represented user is not active.");
  if (!("commandId" in payload.command) || payload.command.commandId !== payload.commandId) return failure(payload.command, "Socket command ID mismatch.");
  try {
    const execute = factory({ user: () => represented });
    if (payload.command.type.startsWith("gmHub.")) {
      if (!represented.isGM) return failure(payload.command, "Foundry GM permission is required for GM Hub commands.");
      return createFoundryGmHubService(execute, () => ({ id: represented.id, isGM: represented.isGM }))
        .executeCommand(payload.command as import("@witch-iron/contracts").GmHubCommand);
    }
    return await execute(payload.command);
  } catch (error) {
    return failure(payload.command, error instanceof Error ? error.message : String(error));
  }
}

function failure(command: WitchIronCommand, error: string): CommandResult {
  return { ok: false, commandType: command.type, error, events: [] };
}
