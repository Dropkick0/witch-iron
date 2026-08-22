import type { CastingCommandEnvelopeV1, CheckBuildPreviewV1, CheckIntentV1, CommandResult, WitchIronCommand } from "@witch-iron/contracts";
import { createCommandExecutor } from "./commands.ts";
import { createCastingCommandExecutor } from "./casting-commands.ts";
import { createAlchemyCommandExecutor } from "./alchemy-commands.ts";
import { createCommandId } from "./ids.ts";
import { createFoundryGmHubService } from "./gm-hub-foundry.ts";
import { buildCheckIntentPreview, projectCheckPreviewForViewer } from "./rules-context.ts";
import { SITUATIONAL_GRANT_SETTING } from "./rules-state.ts";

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
interface CastingSocketRequest {
  kind: "castingCommandRequest";
  requestId: string;
  commandId: string;
  userId: string;
  gmUserId?: string;
  command: CastingCommandEnvelopeV1;
}
interface CastingSocketResponse {
  kind: "castingCommandResponse";
  requestId: string;
  userId: string;
  result: CommandResult;
}
interface RulesPreviewRequest {
  kind: "rulesPreviewRequest";
  requestId: string;
  userId: string;
  gmUserId: string;
  intent: CheckIntentV1;
}
interface RulesPreviewResponse {
  kind: "rulesPreviewResponse";
  requestId: string;
  userId: string;
  preview?: CheckBuildPreviewV1;
  error?: string;
}

type SocketPayload = SocketRequest | SocketResponse | CastingSocketRequest | CastingSocketResponse | RulesPreviewRequest | RulesPreviewResponse;
const pending = new Map<string, {
  resolve(value: CommandResult): void;
  timer: ReturnType<typeof setTimeout>;
  retries: ReturnType<typeof setTimeout>[];
}>();
const pendingPreviews = new Map<string, {
  resolve(value: CheckBuildPreviewV1): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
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

export async function executeCastingThroughSocket(command: CastingCommandEnvelopeV1): Promise<CommandResult> {
  const activeGm = deterministicActiveGm();
  const gmRecipients = [...game.users].filter((user) => user.isGM).sort((left, right) => left.id.localeCompare(right.id)).map((user) => user.id);
  if (!gmRecipients.length) return castingFailure(command, "No GM account is available to execute this Casting action.");
  const gmUserId = activeGm?.id ?? gmRecipients[0]!;
  const requestId = createCommandId();
  const request: CastingSocketRequest = { kind: "castingCommandRequest", requestId, commandId: command.commandId, userId: game.user.id, gmUserId, command: structuredClone(command) };
  if (activeGm?.id === game.user.id) return executeRepresentedCastingCommand(request, game.user);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const waiting = pending.get(requestId); for (const retry of waiting?.retries ?? []) clearTimeout(retry); pending.delete(requestId);
      resolve(castingFailure(command, "The active GM did not answer the Casting request in time."));
    }, TIMEOUT_MS);
    const retries = RETRY_DELAYS_MS.map((delay) => setTimeout(() => { if (pending.has(requestId)) game.socket.emit(CHANNEL, request); }, delay));
    pending.set(requestId, { resolve, timer, retries }); game.socket.emit(CHANNEL, request);
  });
}

export async function previewRulesThroughSocket(intent: CheckIntentV1): Promise<Readonly<CheckBuildPreviewV1>> {
  const activeGm = deterministicActiveGm();
  if (!activeGm) throw new Error("No active GM is available to prepare this Check.");
  if (game.user.isGM && activeGm.id === game.user.id) {
    const document = await fromUuid(intent.actorUuid);
    if (!document || document.documentName !== "Actor") throw new Error("CHECK_ACTOR_NOT_FOUND");
    return buildCheckIntentPreview(document, intent, {
      user: game.user, now: () => Date.now(), createId: () => foundry.utils.randomID(32),
      grantLedger: game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING),
    });
  }
  const requestId = createCommandId();
  const request: RulesPreviewRequest = {
    kind: "rulesPreviewRequest", requestId, userId: game.user.id,
    gmUserId: activeGm.id, intent: structuredClone(intent),
  };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingPreviews.delete(requestId);
      reject(new Error("The active GM did not answer the rules preview request in time."));
    }, TIMEOUT_MS);
    pendingPreviews.set(requestId, { resolve, reject, timer });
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
  if (payload.kind === "castingCommandResponse") {
    if (payload.userId !== game.user.id) return;
    const waiting = pending.get(payload.requestId); if (!waiting) return;
    clearTimeout(waiting.timer); for (const retry of waiting.retries) clearTimeout(retry); pending.delete(payload.requestId); waiting.resolve(payload.result); return;
  }
  if (payload.kind === "castingCommandRequest") {
    if (!isDesignatedCastingGmReceiver(payload)) return;
    const represented = game.users.get(payload.userId);
    const result = await deduplicateReceivedRequest(payload.requestId, () => executeRepresentedCastingCommand(payload, represented));
    game.socket.emit(CHANNEL, { kind: "castingCommandResponse", requestId: payload.requestId, userId: payload.userId, result: socketSafeResult(result) } satisfies CastingSocketResponse);
    return;
  }
  if (payload.kind === "rulesPreviewResponse") {
    if (payload.userId !== game.user.id) return;
    const waiting = pendingPreviews.get(payload.requestId);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    pendingPreviews.delete(payload.requestId);
    if (payload.preview) waiting.resolve(payload.preview);
    else waiting.reject(new Error(payload.error ?? "Rules preview failed."));
    return;
  }
  if (payload.kind === "rulesPreviewRequest") {
    if (!game.user.isGM || payload.gmUserId !== game.user.id) return;
    const represented = game.users.get(payload.userId);
    let response: RulesPreviewResponse;
    try {
      if (!represented?.active) throw new Error("The represented user is not active.");
      const document = await fromUuid(payload.intent.actorUuid);
      if (!document || document.documentName !== "Actor") throw new Error("CHECK_ACTOR_NOT_FOUND");
      const preview = buildCheckIntentPreview(document, payload.intent, {
        user: represented, now: () => Date.now(), createId: () => foundry.utils.randomID(32),
        grantLedger: game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING),
      });
      response = {
        kind: "rulesPreviewResponse", requestId: payload.requestId, userId: payload.userId,
        preview: structuredClone(projectCheckPreviewForViewer(
          preview, game.settings.get("witch-iron", SITUATIONAL_GRANT_SETTING), represented,
        )),
      };
    } catch (error) {
      response = { kind: "rulesPreviewResponse", requestId: payload.requestId, userId: payload.userId, error: error instanceof Error ? error.message : String(error) };
    }
    game.socket.emit(CHANNEL, response);
    return;
  }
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
    { kind: "combatCommandResponse", requestId: payload.requestId, userId: payload.userId, result: socketSafeResult(result) } satisfies SocketResponse,
  );
}

/** Reduce persistence operators and document-backed values to plain socket data. */
export function socketSafeResult(result: CommandResult): CommandResult {
  return JSON.parse(JSON.stringify(result)) as CommandResult;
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
  if (payload?.kind === "castingCommandRequest") {
    if (!isDesignatedCastingGmReceiver(payload)) return;
    game.socket.emit(CHANNEL, { kind: "castingCommandResponse", requestId: payload.requestId, userId: payload.userId, result: castingFailure(payload.command, error instanceof Error ? error.message : String(error)) } satisfies CastingSocketResponse);
    return;
  }
  if (payload?.kind !== "combatCommandRequest") return;
  if (!isDesignatedGmReceiver(payload)) return;
  const result = failure(payload.command, error instanceof Error ? error.message : String(error));
  game.socket.emit(
    CHANNEL,
    { kind: "combatCommandResponse", requestId: payload.requestId, userId: payload.userId, result } satisfies SocketResponse,
  );
}

function isDesignatedCastingGmReceiver(payload: CastingSocketRequest): boolean {
  if (!game.user.isGM) return false;
  if (payload.gmUserId) return payload.gmUserId === game.user.id;
  return deterministicActiveGm()?.id === game.user.id;
}

export async function executeRepresentedCastingCommand(payload: CastingSocketRequest, represented: FoundryUser | undefined, factory: typeof createCastingCommandExecutor = createCastingCommandExecutor): Promise<CommandResult> {
  if (!payload.command?.kind?.startsWith("casting.") && !payload.command?.kind?.startsWith("spontaneous.")) return castingFailure(payload.command, "The Witch Iron Casting socket accepts only validated Casting commands.");
  if (!represented?.active || represented.id !== payload.userId) return castingFailure(payload.command, "The represented user is not active.");
  if (payload.command.representedUserId !== payload.userId || payload.command.commandId !== payload.commandId) return castingFailure(payload.command, "Casting socket identity mismatch.");
  try { return await factory({ user: () => represented })(payload.command); }
  catch (error) { return castingFailure(payload.command, error instanceof Error ? error.message : String(error)); }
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
  if (!payload.command?.type || !["combat.", "mob.", "campaign.", "line.", "commerce.", "medical.", "gmHub.", "rules.", "resolution.", "check.", "effect.painConsequence.", "worldTime.", "needs.", "travel.", "terrain.", "storm.", "season.", "crafting.", "alchemy."].some((prefix) => payload.command.type.startsWith(prefix))) {
    return { ok: false, commandType: "combat.cancel", error: "The Witch Iron action socket accepts only validated Combat and other closed Witch Iron commands.", events: [] };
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
    if (payload.command.type.startsWith("crafting.") || payload.command.type.startsWith("alchemy.")) {
      const receipt = await createAlchemyCommandExecutor({ user: () => ({ id: represented.id, isGM: represented.isGM }) })(payload.command as import("@witch-iron/contracts").CraftingCommandEnvelopeV1);
      return { ok: true, commandType: payload.command.type, data: structuredClone(receipt), events: [] };
    }
    return await execute(payload.command);
  } catch (error) {
    return failure(payload.command, error instanceof Error ? error.message : String(error));
  }
}

function failure(command: WitchIronCommand, error: string): CommandResult {
  return { ok: false, commandType: command.type, error, events: [] };
}
function castingFailure(command: CastingCommandEnvelopeV1, error: string): CommandResult {
  return { ok: false, commandType: command.kind as CommandResult["commandType"], error, events: [] };
}
