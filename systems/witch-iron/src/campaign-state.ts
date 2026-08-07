import {
  CAMPAIGN_SCHEMA_VERSION,
  WITCH_IRON_API_VERSION,
  type CampaignCommandReceiptV1,
  type CampaignEventV1,
  type CampaignStateV1,
  type CampaignTimeSnapshot,
  type CommandResult,
  type WitchIronCommand,
} from "@witch-iron/contracts";
import { durationSeconds, seasonStart, validateWorldTimeInstant, worldTimeAt } from "./world-time.ts";

export const CAMPAIGN_SETTING = "campaignState";
type CampaignCommand = Extract<WitchIronCommand, { type: `campaign.${string}` }>;

export interface CampaignEnvironment {
  user(): { id: string; isGM: boolean };
  activeGmId(): string | undefined;
  read(): unknown;
  write(state: CampaignStateV1): Promise<void>;
  createId(): string;
  now(): number;
  emit(event: CampaignEventV1): void;
}

export function registerCampaignStateSetting(): void {
  game.settings.register("witch-iron", CAMPAIGN_SETTING, {
    name: "Witch Iron Campaign state", scope: "world", config: false, type: Object, default: {},
    onChange: () => Hooks.callAll("witchIron.campaignChanged"),
  });
}

export function emptyCampaignState(campaignId: string): CampaignStateV1 {
  return {
    schemaVersion: CAMPAIGN_SCHEMA_VERSION, campaignId, revision: 0, year: null, season: null, phase: "unconfigured", receipts: [], events: [], needsConfiguration: true,
    worldTime: { schemaVersion: 1, revision: 0, instant: worldTimeAt(0), transactions: [] },
    travelWorkflows: [], terrainWorkflows: [], activeStorms: [], seasonHistory: [],
  };
}

export function normalizeCampaignState(value: unknown): CampaignStateV1 {
  if (!value || typeof value !== "object") return { ...emptyCampaignState("campaign-unconfigured"), legacyUnmapped: { value }, needsConfiguration: true };
  const raw = structuredClone(value) as Partial<CampaignStateV1> & Record<string, unknown>;
  try {
    if (raw.schemaVersion !== CAMPAIGN_SCHEMA_VERSION || typeof raw.campaignId !== "string" || !raw.campaignId) throw new Error("schema");
    raw.seasonHistory ??= [];
    if (!Number.isInteger(raw.revision) || Number(raw.revision) < 0) throw new Error("revision");
    validateClock(raw.year, raw.season, raw.phase);
    if (!Array.isArray(raw.receipts) || !Array.isArray(raw.events)) throw new Error("history");
    if (!raw.worldTime || raw.worldTime.schemaVersion !== 1 || !Number.isInteger(raw.worldTime.revision) || !validateWorldTimeInstant(raw.worldTime.instant) || !Array.isArray(raw.worldTime.transactions)) throw new Error("worldTime");
    for (const transaction of raw.worldTime.transactions) {
      transaction.preparedCampaignRevision ??= 0;
      transaction.checkpointPlan ??= (transaction.checkpointIds ?? []).map((checkpointId) => ({ checkpointId, atTotalSeconds: legacyCheckpointSeconds(checkpointId, transaction.from?.totalSeconds ?? 0, transaction.to?.totalSeconds ?? 0) }));
    }
    if (!Array.isArray(raw.travelWorkflows) || !Array.isArray(raw.terrainWorkflows) || !Array.isArray(raw.activeStorms) || !Array.isArray(raw.seasonHistory)) throw new Error("world workflows");
    return raw as CampaignStateV1;
  } catch {
    return { ...emptyCampaignState(typeof raw.campaignId === "string" && raw.campaignId ? raw.campaignId : "campaign-unconfigured"), legacyUnmapped: structuredClone(raw), needsConfiguration: true };
  }
}

function legacyCheckpointSeconds(checkpointId: string, from: number, to: number): number {
  const [kind, , indexText] = checkpointId.split(":");
  const index = Number(indexText);
  const unit = kind === "hour" ? "hour" : kind === "night" ? "day" : kind === "season" ? "season" : kind === "year" ? "year" : undefined;
  const value = kind === "storm" ? index : unit && Number.isSafeInteger(index) ? index * durationSeconds(1, unit) : to;
  return Number.isSafeInteger(value) && value > from && value <= to ? value : to;
}

export function campaignClock(state: CampaignStateV1): CampaignTimeSnapshot {
  const instant = state.worldTime?.instant;
  return freeze({ year: state.phase === "unconfigured" ? null : instant?.year ?? state.year, season: state.phase === "unconfigured" ? null : instant?.season ?? state.season, phase: state.phase, ...(state.calendarLabel ? { calendarLabel: state.calendarLabel } : {}) });
}

export function migrateCampaignStateV1(value: unknown): CampaignStateV1 {
  if (!value || typeof value !== "object") return emptyCampaignState("campaign-unconfigured");
  const raw = structuredClone(value) as Record<string, unknown>;
  if (raw.schemaVersion === CAMPAIGN_SCHEMA_VERSION) return normalizeCampaignState(raw);
  if (raw.schemaVersion !== 1 || typeof raw.campaignId !== "string" || !raw.campaignId) {
    return { ...emptyCampaignState(typeof raw.campaignId === "string" && raw.campaignId ? raw.campaignId : "campaign-unconfigured"), legacyUnmapped: raw };
  }
  const phase = ["unconfigured", "activeAdventure", "betweenAdventures", "seasonTransitionPending"].includes(String(raw.phase)) ? raw.phase as CampaignStateV1["phase"] : "unconfigured";
  const configured = phase !== "unconfigured" && Number.isInteger(raw.year) && Number(raw.year) >= 0 && ["spring", "summer", "autumn", "winter"].includes(String(raw.season));
  const instant = configured ? seasonStart(Number(raw.year), raw.season as NonNullable<CampaignStateV1["season"]>, "season") : worldTimeAt(0);
  return {
    ...emptyCampaignState(raw.campaignId),
    revision: Number.isInteger(raw.revision) && Number(raw.revision) >= 0 ? Number(raw.revision) : 0,
    year: configured ? instant.year : null, season: configured ? instant.season : null, phase: configured ? phase : "unconfigured",
    ...(typeof raw.calendarLabel === "string" && raw.calendarLabel ? { calendarLabel: raw.calendarLabel } : {}),
    receipts: Array.isArray(raw.receipts) ? raw.receipts as CampaignStateV1["receipts"] : [],
    events: Array.isArray(raw.events) ? raw.events as CampaignStateV1["events"] : [],
    needsConfiguration: !configured,
    worldTime: { schemaVersion: 1, revision: 0, instant, transactions: [] },
    legacyUnmapped: { migratedFromCampaignSchema: 1 },
  };
}

export function publicCampaignState(state: CampaignStateV1): Readonly<CampaignStateV1> {
  const copy = structuredClone(state);
  for (const event of copy.events) delete event.gmAuditNote;
  return freeze(copy);
}

export async function executeCampaignCommand(command: CampaignCommand, environment: CampaignEnvironment): Promise<CommandResult> {
  try {
    const user = environment.user();
    if (!user.isGM || environment.activeGmId() !== user.id) throw new Error("Only the deterministic active GM may change Campaign time.");
    const current = normalizeCampaignState(environment.read());
    const hash = commandHash(command);
    const existing = current.receipts.find((receipt) => receipt.commandId === command.commandId);
    if (existing) {
      if (existing.commandHash !== hash) throw new Error("COMMAND_ID_CONFLICT");
      if (existing.status === "completed") return { ok: true, commandType: command.type, data: structuredClone(existing.result), events: [] };
      throw new Error("CAMPAIGN_COMMAND_REQUIRES_RECOVERY");
    }
    if (current.revision !== command.expectedRevision) throw new Error("STALE_REVISION");
    validateClock(command.year, command.season, command.phase);
    if (command.type === "campaign.configure" && current.phase !== "unconfigured") throw new Error("CAMPAIGN_ALREADY_CONFIGURED");
    if (command.type !== "campaign.configure" && !("reason" in command && command.reason.trim())) throw new Error("Campaign correction requires a reason.");
    const now = environment.now();
    const nextRevision = current.revision + 1;
    const event: CampaignEventV1 = freeze({
      eventId: environment.createId(), schemaVersion: 1,
      type: command.type === "campaign.configure" ? "campaign.configured" : command.type === "campaign.recover" ? "campaign.recovered" : "campaign.clockCorrected",
      campaignId: current.campaignId, revisionBefore: current.revision, revisionAfter: nextRevision,
      commandId: command.commandId, userId: user.id, timestamp: now,
      payload: freeze({ before: campaignClock(current), after: { year: command.year, season: command.season, phase: command.phase, calendarLabel: command.calendarLabel ?? "" } }),
      ...("note" in command && command.note ? { publicNote: command.note.trim() } : {}),
      ...("reason" in command ? { gmAuditNote: command.reason.trim() } : {}),
    });
    const result = freeze({ campaignId: current.campaignId, revision: nextRevision, clock: event.payload.after });
    const receipt: CampaignCommandReceiptV1 = {
      commandId: command.commandId, commandHash: hash, commandType: command.type, previousRevision: current.revision,
      resultingRevision: nextRevision, status: "completed", createdAt: now, completedAt: now, eventIds: [event.eventId], result,
    };
    const nextInstant = seasonStart(command.year ?? 0, command.season ?? "spring", "season");
    const next: CampaignStateV1 = {
      ...current, revision: nextRevision, year: command.year, season: command.season, phase: command.phase,
      worldTime: { schemaVersion: 1, revision: (current.worldTime?.revision ?? 0) + 1, instant: nextInstant, transactions: current.worldTime?.transactions ?? [] },
      ...(command.calendarLabel?.trim() ? { calendarLabel: command.calendarLabel.trim() } : {}),
      needsConfiguration: false, receipts: [...current.receipts, receipt], events: [...current.events, event],
    };
    if (!command.calendarLabel?.trim()) delete next.calendarLabel;
    await environment.write(next);
    environment.emit(event);
    return { ok: true, commandType: command.type, data: result, events: [asSystemEvent(event)] };
  } catch (error) {
    return { ok: false, commandType: command.type, error: error instanceof Error ? error.message : String(error), events: [] };
  }
}

function validateClock(year: unknown, season: unknown, phase: unknown): void {
  if (phase === "unconfigured") {
    if (year !== null || season !== null) throw new Error("Unconfigured Campaign time requires null Year and Season.");
    return;
  }
  if (!Number.isInteger(year) || Number(year) < 0) throw new Error("Campaign Year must be a non-negative integer.");
  if (!["spring", "summer", "autumn", "winter"].includes(String(season))) throw new Error("Unknown Campaign Season.");
  if (!["activeAdventure", "betweenAdventures", "seasonTransitionPending"].includes(String(phase))) throw new Error("Unknown Campaign phase.");
}
function commandHash(command: CampaignCommand): string { return fnv1a(stable(command)); }
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stable(nested)}`).join(",")}}`;
  return JSON.stringify(value);
}
function fnv1a(value: string): string { let hash = 0x811c9dc5; for (let index = 0; index < value.length; index += 1) { hash ^= value.charCodeAt(index); hash = Math.imul(hash, 0x01000193); } return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`; }
function asSystemEvent(event: CampaignEventV1) { return freeze({ id: event.eventId, type: event.type, timestamp: event.timestamp, contractVersion: WITCH_IRON_API_VERSION, revision: event.revisionAfter, actingUserId: event.userId, payload: event.payload }); }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
