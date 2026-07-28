import {
  SITUATIONAL_GRANT_REASON_CODES,
  type CheckActionId,
  type SituationalGrantIssueCommand,
  type SituationalGrantLedgerV1,
  type SituationalGrantRevokeCommand,
  type SituationalModifierGrantV1,
} from "@witch-iron/contracts";
import { stableRuleDigest } from "@witch-iron/rules";

export const SITUATIONAL_GRANT_SETTING = "situationalGrantLedger";
export const SITUATIONAL_GRANT_SCHEMA_VERSION = 1 as const;

export function emptySituationalGrantLedger(): SituationalGrantLedgerV1 {
  return freeze({ schemaVersion: 1, revision: 0, grants: [], receiptIds: [] });
}

export function normalizeSituationalGrantLedger(value: unknown): SituationalGrantLedgerV1 {
  if (!value || typeof value !== "object" || (value as { schemaVersion?: unknown }).schemaVersion !== 1) return emptySituationalGrantLedger();
  const source = value as SituationalGrantLedgerV1;
  if (!Number.isSafeInteger(source.revision) || source.revision < 0 || !Array.isArray(source.grants)
    || !Array.isArray(source.receiptIds) || source.receiptIds.length > 4096
    || new Set(source.receiptIds).size !== source.receiptIds.length) {
    return emptySituationalGrantLedger();
  }
  return freeze(structuredClone(source));
}

export function registerRulesState(): void {
  game.settings.register("witch-iron", SITUATIONAL_GRANT_SETTING, {
    name: "Witch Iron Situational Grant Ledger", scope: "world", config: false,
    type: Object, default: emptySituationalGrantLedger(),
  });
}

export interface SituationalGrantExecutionEnvironment {
  user: { id: string; isGM: boolean };
  activeGmId: string | undefined;
  now(): number;
  createId(): string;
  read(): unknown;
  write(state: SituationalGrantLedgerV1): Promise<void>;
}

export async function executeSituationalGrantCommand(
  command: SituationalGrantIssueCommand | SituationalGrantRevokeCommand,
  environment: SituationalGrantExecutionEnvironment,
): Promise<{ ledger: SituationalGrantLedgerV1; grant: SituationalModifierGrantV1; replay: boolean }> {
  requireActiveGm(environment);
  const ledger = normalizeSituationalGrantLedger(environment.read());
  const commandHash = stableRuleDigest(command);
  const receiptPrefix = grantReceiptPrefix(command.commandId);
  const receiptId = `${receiptPrefix}${commandHash}`;
  const prior = ledger.receiptIds.find((entry) => entry.startsWith(receiptPrefix));
  if (prior) {
    if (prior !== receiptId) throw new Error("SITUATIONAL_GRANT_COMMAND_REUSE");
    const grantId = command.type === "rules.situationalGrant.issue"
      ? grantIdForIssue(command.commandId) : command.grantId;
    const grant = ledger.grants.find((entry) => entry.grantId === grantId);
    if (!grant) throw new Error("SITUATIONAL_GRANT_RECEIPT_CORRUPT");
    return { ledger, grant, replay: true };
  }
  if (command.expectedGrantLedgerRevision !== ledger.revision) throw new Error("SITUATIONAL_GRANT_LEDGER_STALE");
  validateCommandId(command.commandId);
  const now = environment.now();
  const next = structuredClone(ledger);
  const revisionAfter = ledger.revision + 1;
  let grant: SituationalModifierGrantV1;
  if (command.type === "rules.situationalGrant.issue") {
    validateIssue(command);
    grant = {
      schemaVersion: 1, grantId: grantIdForIssue(command.commandId), revision: 0,
      actorUuid: command.actorUuid, actionIds: [...new Set(command.actionIds)],
      targetDelta: command.targetDelta, hitsDelta: command.hitsDelta,
      label: plain(command.label, 120), reasonCode: command.reasonCode,
      ...(command.note ? { note: plain(command.note, 500) } : {}),
      visibility: command.visibility, duration: structuredClone(command.duration),
      status: "active", issuedByGmUserId: environment.user.id, issuedAt: now,
    };
    (next.grants as SituationalModifierGrantV1[]).push(grant);
  } else {
    const existing = next.grants.find((entry) => entry.grantId === command.grantId);
    if (!existing || existing.status !== "active") throw new Error("SITUATIONAL_GRANT_NOT_ACTIVE");
    if (existing.revision !== command.expectedGrantRevision) throw new Error("SITUATIONAL_GRANT_STALE");
    if (!["mistake", "situationEnded", "superseded", "gmRuling"].includes(command.reasonCode)) throw new Error("SITUATIONAL_GRANT_REASON_INVALID");
    if (command.note) plain(command.note, 500);
    existing.status = "revoked";
    existing.revision += 1;
    existing.revokedByGmUserId = environment.user.id;
    existing.revokedAt = now;
    grant = existing;
  }
  next.revision = revisionAfter;
  (next.receiptIds as string[]).push(receiptId);
  prune(next);
  const frozen = freeze(next);
  await environment.write(frozen);
  return { ledger: frozen, grant: freeze(structuredClone(grant)), replay: false };
}

export async function consumeOneUseGrants(
  ledgerValue: unknown,
  grantIds: readonly string[],
  commandId: string,
  now: number,
  createId: () => string,
  write: (state: SituationalGrantLedgerV1) => Promise<void>,
): Promise<SituationalGrantLedgerV1> {
  if (!grantIds.length) return normalizeSituationalGrantLedger(ledgerValue);
  const ledger = normalizeSituationalGrantLedger(ledgerValue);
  const next = structuredClone(ledger);
  let changed = false;
  for (const grantId of [...new Set(grantIds)]) {
    const grant = next.grants.find((entry) => entry.grantId === grantId);
    if (!grant || grant.status !== "active") throw new Error("SITUATIONAL_GRANT_NOT_ACTIVE");
    if (grant.duration.kind !== "oneUse") continue;
    grant.status = "consumed";
    grant.revision += 1;
    grant.consumedByCommandId = commandId;
    grant.consumedAt = now;
    next.revision += 1;
    const receiptId = `${grantReceiptPrefix(commandId)}${stableRuleDigest({ commandId, grantId, operation: "consumed" })}`;
    if (!(next.receiptIds as string[]).includes(receiptId)) (next.receiptIds as string[]).push(receiptId);
    changed = true;
  }
  if (!changed) return ledger;
  prune(next);
  const result = freeze(next);
  await write(result);
  return result;
}

export function visibleGrants(
  ledgerValue: unknown,
  actorUuid: string,
  actionId: CheckActionId,
  viewer: { id: string; isGM: boolean },
  ownsActor: boolean,
): readonly SituationalModifierGrantV1[] {
  const ledger = normalizeSituationalGrantLedger(ledgerValue);
  return freeze(ledger.grants.filter((grant) =>
    grant.status === "active" && grant.actorUuid === actorUuid && grant.actionIds.includes(actionId)
    && (viewer.isGM || (ownsActor && grant.visibility === "affectedOwnersAndGm")))
    .map((grant) => {
      const copy = structuredClone(grant);
      if (!viewer.isGM) delete copy.note;
      return copy;
    }));
}

function validateIssue(command: SituationalGrantIssueCommand): void {
  plain(command.actorUuid, 255);
  if (!Array.isArray(command.actionIds) || command.actionIds.length < 1 || command.actionIds.length > 12
    || new Set(command.actionIds).size !== command.actionIds.length) throw new Error("SITUATIONAL_GRANT_ACTIONS_INVALID");
  const actions: readonly CheckActionId[] = [
    "general.ability", "combat.weaponAttack", "combat.weaponResponse", "combat.dodge",
    "initiative", "medical.aid", "medical.surgery", "medical.afterCare",
    "quarrel.side", "mob.routSteel", "mob.routLeadership",
  ];
  if (command.actionIds.some((entry) => !actions.includes(entry))) throw new Error("SITUATIONAL_GRANT_ACTIONS_INVALID");
  for (const value of [command.targetDelta, command.hitsDelta]) {
    if (!Number.isSafeInteger(value) || value < -100 || value > 100) throw new Error("SITUATIONAL_GRANT_VALUE_INVALID");
  }
  if (command.targetDelta === 0 && command.hitsDelta === 0) throw new Error("SITUATIONAL_GRANT_VALUE_INVALID");
  plain(command.label, 120);
  if (command.note) plain(command.note, 500);
  if (!SITUATIONAL_GRANT_REASON_CODES.includes(command.reasonCode)) throw new Error("SITUATIONAL_GRANT_REASON_INVALID");
  if (!["affectedOwnersAndGm", "gmOnly"].includes(command.visibility)) throw new Error("SITUATIONAL_GRANT_VISIBILITY_INVALID");
  if (!["oneUse", "persistentUntilRevoked"].includes(command.duration?.kind)) throw new Error("SITUATIONAL_GRANT_DURATION_INVALID");
}
function requireActiveGm(environment: SituationalGrantExecutionEnvironment): void {
  if (!environment.user.isGM || environment.activeGmId !== environment.user.id) throw new Error("ACTIVE_GM_REQUIRED");
}
function validateCommandId(value: string): void { plain(value, 255); }
function plain(value: string, maximum: number): string {
  const result = value.trim();
  if (result.length < 1 || result.length > maximum || /[<>]/.test(result)) throw new Error("PLAIN_TEXT_INVALID");
  return result;
}
function prune(ledger: SituationalGrantLedgerV1): void {
  const active = ledger.grants.filter((entry) => entry.status === "active");
  const terminal = ledger.grants.filter((entry) => entry.status !== "active").sort((a, b) =>
    (b.consumedAt ?? b.revokedAt ?? b.issuedAt) - (a.consumedAt ?? a.revokedAt ?? a.issuedAt)).slice(0, 512);
  if (active.length + terminal.length > 4096) throw new Error("SITUATIONAL_GRANT_LEDGER_FULL");
  (ledger.grants as SituationalModifierGrantV1[]) = [...active, ...terminal];
  (ledger.receiptIds as string[]) = [...ledger.receiptIds].slice(-4096);
}
function grantIdForIssue(commandId: string): string {
  return `situational-grant-${stableRuleDigest(commandId)}`;
}
function grantReceiptPrefix(commandId: string): string {
  return `situational-grant-receipt-${stableRuleDigest(commandId)}-`;
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
