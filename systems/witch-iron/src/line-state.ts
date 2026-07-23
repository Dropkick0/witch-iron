import {
  LINE_SCHEMA_VERSION,
  type CampaignStateV1,
  type ElderEntitlementView,
  type LegacySpendPreview,
  type LineDashboardView,
  type LineEventV1,
  type LineStateV1,
  type LineageId,
  type LegalActionDescriptorV1,
} from "@witch-iron/contracts";
import {
  LEGACY_SPENDS, LINEAGES, PROJECTS, backfillCap, elderContactQuality, projectSilverCost,
  replacementPreview, requiredProjectProgress,
} from "@witch-iron/rules";

export function emptyLineState(lineId: string, ownerUserIds: readonly string[] = []): LineStateV1 {
  return {
    schemaVersion: LINE_SCHEMA_VERSION, lineId, revision: 0,
    setup: { status: "unconfigured", allocations: [] }, ownerUserIds: [...new Set(ownerUserIds)],
    unlockedLineages: [], projects: {}, heirs: 0, legacy: 0, members: [], relationships: [], elders: [],
    annualElderUses: [], receipts: [], events: [],
  };
}

export function normalizeLineState(value: unknown, fallbackId = ""): LineStateV1 {
  if (!value || typeof value !== "object") return { ...emptyLineState(fallbackId), needsConfiguration: true, legacyUnmapped: { value } };
  const raw = structuredClone(value) as Partial<LineStateV1> & Record<string, unknown>;
  try {
    if (raw.schemaVersion !== LINE_SCHEMA_VERSION || typeof raw.lineId !== "string" || !raw.lineId) throw new Error("schema");
    if (!Number.isInteger(raw.revision) || Number(raw.revision) < 0) throw new Error("revision");
    if (!raw.setup || !["unconfigured", "inProgress", "complete"].includes(raw.setup.status) || !Array.isArray(raw.setup.allocations)) throw new Error("setup");
    if (!Array.isArray(raw.ownerUserIds) || !Array.isArray(raw.unlockedLineages) || !raw.projects || typeof raw.projects !== "object") throw new Error("content");
    if (!Number.isInteger(raw.heirs) || Number(raw.heirs) < 0 || Number(raw.heirs) > 5 || !Number.isInteger(raw.legacy) || Number(raw.legacy) < 0) throw new Error("resources");
    for (const key of ["members", "relationships", "elders", "annualElderUses", "receipts", "events"] as const) if (!Array.isArray(raw[key])) throw new Error(key);
    return raw as unknown as LineStateV1;
  } catch {
    return { ...emptyLineState(typeof raw.lineId === "string" ? raw.lineId : fallbackId), needsConfiguration: true, legacyUnmapped: structuredClone(raw) };
  }
}

export function confirmedLineageIds(state: LineStateV1): readonly LineageId[] {
  const status = new Map<LineageId, "confirmed" | "revoked">();
  for (const record of state.unlockedLineages) if (record.status !== "proposed") status.set(record.lineageId, record.status);
  return [...status.entries()].filter(([, value]) => value === "confirmed").map(([id]) => id);
}

export function elderEntitlement(state: LineStateV1, campaign: CampaignStateV1): ElderEntitlementView {
  const eligibleElders = state.elders.filter((elder) => elder.status === "living").map((elder) => ({ ...structuredClone(elder), quality: elderContactQuality(elder.tier) }));
  const existingUse = campaign.year === null ? undefined : state.annualElderUses.find((use) => use.year === campaign.year);
  const reason = campaign.year === null ? "Campaign Year is unconfigured."
    : eligibleElders.length === 0 ? "No Living Elder is available."
    : existingUse ? "The Line-wide Elder Contact entitlement has already been used this Year." : undefined;
  return freeze({
    campaignYear: campaign.year, hasLivingElder: eligibleElders.length > 0, available: reason === undefined,
    eligibleElders, ...(existingUse ? { existingUse: structuredClone(existingUse) } : {}), ...(reason ? { reason } : {}),
  });
}

export function legacySpendPreviews(state: LineStateV1): readonly LegacySpendPreview[] {
  return freeze(LEGACY_SPENDS.map((definition) => ({
    ...definition, affordable: state.legacy >= definition.cost, executable: false as const,
    reason: state.legacy < definition.cost ? "Insufficient Legacy." : "Preview only—consumer workflow not implemented.",
  })));
}

export function lineLegalActions(actor: FoundryActorDocument, state: LineStateV1, user: FoundryUser): readonly LegalActionDescriptorV1[] {
  const owner = user.isGM || actor.testUserPermission?.(user, "OWNER") === true || state.ownerUserIds.includes(user.id);
  const setupOpen = state.setup.status !== "complete";
  return freeze([
    { type: "line.lineage.proposeUnlock", enabled: owner, ...(owner ? {} : { reason: "Line ownership required." }) },
    {
      type: "line.setup.addAllocation", enabled: owner && setupOpen,
      ...(!owner ? { reason: "Line ownership required." } : !setupOpen ? { reason: "Completed setup must be reopened by the active GM." } : {}),
    },
    { type: "line.project.recordContribution", enabled: owner, ...(owner ? {} : { reason: "Line ownership required." }) },
    { type: "line.elder.recordAnnualUse", enabled: owner, ...(owner ? {} : { reason: "Line ownership required." }) },
    { type: "line.legacy.spend", enabled: false, reason: "Preview only—consumer workflow not implemented." },
  ]);
}

export function buildLineDashboard(actor: FoundryActorDocument, campaign: CampaignStateV1, user: FoundryUser): LineDashboardView {
  const state = normalizeLineState(actor.system.state, actor.uuid);
  const fullAccess = user.isGM || actor.testUserPermission?.(user, "OWNER") === true || state.ownerUserIds.includes(user.id);
  const unlockedLineageIds = confirmedLineageIds(state);
  const projects = PROJECTS.filter((definition) => state.projects[definition.id]).map((definition) => {
    const project = state.projects[definition.id]!;
    return {
      ...structuredClone(project), name: definition.name, lineageId: definition.lineageId,
      requiredProgress: requiredProjectProgress(project.rating), listedSilver: projectSilverCost(project.rating),
      paymentAutomation: "disabledPendingRuleDecision" as const,
    };
  });
  return freeze({
    actorUuid: actor.uuid, name: actor.name, revision: state.revision, state: publicLineState(state, user.isGM, fullAccess),
    campaign: { year: campaign.year, season: campaign.season, phase: campaign.phase, ...(campaign.calendarLabel ? { calendarLabel: campaign.calendarLabel } : {}) },
    unlockedLineageIds, projects, replacement: replacementPreview(state.heirs), legacySpends: legacySpendPreviews(state),
    elderEntitlement: elderEntitlement(state, campaign), legalActions: lineLegalActions(actor, state, user),
  });
}

export function previewBackfill(state: LineStateV1, lineageIds: readonly [LineageId, LineageId]): number | null {
  return backfillCap(state.projects, lineageIds, new Set(confirmedLineageIds(state)), state.heirs === 0);
}

function publicLineState(state: LineStateV1, gm: boolean, fullAccess = true): LineStateV1 {
  const copy = structuredClone(state);
  if (!gm) {
    for (const event of copy.events) delete event.gmAuditNote;
    for (const unlock of copy.unlockedLineages) delete unlock.gmAuditNote;
  }
  if (!fullAccess) {
    copy.ownerUserIds = [];
    copy.setup.allocations = [];
    copy.receipts = [];
    copy.events = [];
    copy.relationships = [];
    for (const unlock of copy.unlockedLineages) {
      delete unlock.publicNote; delete unlock.sourceUuid; delete unlock.proposedByUserId;
      delete unlock.confirmedByUserId; delete unlock.revokedByUserId;
    }
    for (const project of Object.values(copy.projects)) if (project) project.contributions = [];
    for (const member of copy.members) { delete member.actorUuid; delete member.sourceUuid; }
    for (const elder of copy.elders) delete elder.actorUuid;
    for (const use of copy.annualElderUses) { delete use.sourceUuid; delete use.purpose; }
  }
  return copy;
}
export function publicLineEvents(state: LineStateV1, gm: boolean): readonly LineEventV1[] {
  return freeze(publicLineState(state, gm, true).events);
}
export function lineRegistrySummary() { return freeze({ lineages: structuredClone(LINEAGES), projects: structuredClone(PROJECTS) }); }
function freeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested); Object.freeze(value); } return value; }
