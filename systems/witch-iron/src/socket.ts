import type { CommandResult, WitchIronCommand } from "@witch-iron/contracts";
import { createCommandExecutor } from "./commands.ts";
import { createCommandId } from "./ids.ts";
import { createFoundryGmHubService } from "./gm-hub-foundry.ts";

const CHANNEL = "system.witch-iron";
const TIMEOUT_MS = 8000;

export interface SocketRequest {
  kind: "combatCommandRequest";
  requestId: string;
  commandId: string;
  userId: string;
  command: WitchIronCommand;
}

interface SocketResponse {
  kind: "combatCommandResponse";
  requestId: string;
  userId: string;
  result: CommandResult;
}

type SocketPayload = SocketRequest | SocketResponse;
const pending = new Map<string, { resolve(value: CommandResult): void; timer: ReturnType<typeof setTimeout> }>();

export function registerSystemSocket(): void {
  game.socket.on(CHANNEL, (payload: SocketPayload) => void receive(payload));
}

export async function executeCombatThroughSocket(command: WitchIronCommand): Promise<CommandResult> {
  const gm = deterministicActiveGm();
  if (!gm) return failure(command, "No active GM is available to execute this combat action.");
  const requestId = createCommandId();
  const request: SocketRequest = {
    kind: "combatCommandRequest", requestId, commandId: "commandId" in command ? String(command.commandId) : "",
    userId: game.user.id, command: structuredClone(command),
  };
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      resolve(failure(command, "The active GM did not answer the combat request in time."));
    }, TIMEOUT_MS);
    pending.set(requestId, { resolve, timer });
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
    clearTimeout(waiting.timer); pending.delete(payload.requestId); waiting.resolve(payload.result); return;
  }
  const chosen = deterministicActiveGm();
  if (!game.user.isGM || chosen?.id !== game.user.id) return;
  const represented = game.users.get(payload.userId);
  const result = await executeRepresentedSocketCommand(payload, represented);
  game.socket.emit(CHANNEL, { kind: "combatCommandResponse", requestId: payload.requestId, userId: payload.userId, result } satisfies SocketResponse);
}

export async function executeRepresentedSocketCommand(
  payload: SocketRequest,
  represented: FoundryUser | undefined,
  factory: typeof createCommandExecutor = createCommandExecutor,
): Promise<CommandResult> {
  if (!payload.command?.type || !["combat.", "mob.", "campaign.", "line.", "commerce.", "gmHub."].some((prefix) => payload.command.type.startsWith(prefix))) {
    return { ok: false, commandType: "combat.cancel", error: "The Witch Iron action socket accepts only combat, Mob, Campaign, Line, Commerce, or GM Hub validated system commands.", events: [] };
  }
  if (!represented?.active || represented.id !== payload.userId) return failure(payload.command, "The represented user is not active.");
  if (!("commandId" in payload.command) || payload.command.commandId !== payload.commandId) return failure(payload.command, "Socket command ID mismatch.");
  const execute = factory({ user: () => represented });
  if (payload.command.type.startsWith("gmHub.")) {
    if (!represented.isGM) return failure(payload.command, "Foundry GM permission is required for GM Hub commands.");
    return createFoundryGmHubService(execute, () => ({ id: represented.id, isGM: represented.isGM }))
      .executeCommand(payload.command as import("@witch-iron/contracts").GmHubCommand);
  }
  try {
    return await execute(payload.command);
  } catch (error) {
    return failure(payload.command, error instanceof Error ? error.message : String(error));
  }
}

function failure(command: WitchIronCommand, error: string): CommandResult {
  return { ok: false, commandType: command.type, error, events: [] };
}
