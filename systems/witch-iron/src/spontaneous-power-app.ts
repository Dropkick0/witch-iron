import {
  FACE_IDS,
  POWER_CONTENT_REGISTRY_VERSION,
  WIND_IDS,
  type CastingAffiliationIdV1,
  type PowerDurationV1,
  type PowerEffectNodeV1,
  type PowerItemDataV1,
  type PowerRangeV1,
  type PowerTargetPolicyV1,
  type SpontaneousPrecedentV1,
} from "@witch-iron/contracts";
import { stableRuleDigest } from "@witch-iron/rules";
import { createCommandId } from "./ids.ts";
import { castingAffiliationLabel, castingDisplayLabel } from "./casting-display.ts";

type BuilderDraft = {
  channel: "magick" | "faith";
  affiliationId: CastingAffiliationIdV1;
  name: string;
  intent: string;
  sphere: string;
  minimumBand: 0 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | 40 | 45 | 50;
  range: "self" | "touch" | "30" | "60" | "90" | "120";
  duration: "instant" | "d6Rounds" | "d6Minutes" | "d6x10Minutes" | "d6Hours" | "d6Days" | "permanent";
  target: "self" | "singleToken" | "multipleTokens" | "area" | "narrative";
  maximumTargets: number;
  radiusFeet: number;
  includesCasterToken: boolean;
  effect: "narrativeOnly" | "ratedCondition" | "directDamage";
  effectDetail: string;
  effectAmount: number;
};

const BANDS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50] as const;
export async function openSpontaneousBuilder(actor: FoundryActorDocument): Promise<void> {
  const profile = await game.witchIron!.api.casting.getProfile(actor.uuid);
  const magickAffiliations = profile.state.affinities.filter((id) => WIND_IDS.includes(id as any)) as CastingAffiliationIdV1[];
  const faithAffiliations = profile.state.devotions.filter((id) => FACE_IDS.includes(id as any)) as CastingAffiliationIdV1[];
  if (!magickAffiliations.length && !faithAffiliations.length) return ui.notifications.warn("This Actor has no legal Wind affinity or Face devotion for a spontaneous Power.");
  const channel = magickAffiliations.length ? "magick" : "faith";
  const draft: BuilderDraft = {
    channel, affiliationId: (channel === "magick" ? magickAffiliations[0] : faithAffiliations[0])!, name: "", intent: "", sphere: "",
    minimumBand: 0, range: "30", duration: "instant", target: "singleToken", maximumTargets: 2, radiusFeet: 5, includesCasterToken: false,
    effect: "narrativeOnly", effectDetail: "", effectAmount: 1,
  };
  if (!await intentStage(draft, magickAffiliations, faithAffiliations)) return;
  if (!await scopeStage(draft)) return;
  if (!await targetsStage(draft)) return;
  const power = buildPower(draft);
  if (!await previewStage(draft, power)) return;
  const world = await game.witchIron!.api.casting.getWorldState();
  const result = await game.witchIron!.api.casting.execute({
    schemaVersion: 1, commandId: createCommandId(), kind: "spontaneous.propose", representedUserId: game.user.id,
    actorUuid: actor.uuid, expectedWorldResolutionRevision: world.revision,
    payload: { affiliationId: draft.affiliationId, intent: draft.intent, minimumBand: draft.minimumBand, power },
  });
  if (!result.ok) return ui.notifications.error(result.error ?? "The spontaneous Power proposal could not be submitted.");
  ui.notifications.info(`${draft.name} was submitted for GM review.`);
}

export async function openPrecedentBrowser(actor?: FoundryActorDocument): Promise<void> {
  const precedents = await game.witchIron!.api.casting.listPrecedents();
  const visible = actor ? precedents.filter((entry) => entry.ownerActorUuid === actor.uuid || entry.status === "approved") : precedents;
  const rows = visible.map((entry) => precedentRow(entry, actor)).join("") || `<p class="wi-empty-state">No visible spontaneous precedents.</p>`;
  const content = `<section class="wi-app-body wi-precedent-browser" data-wi-surface="precedent-browser"><header><p class="wi-eyebrow">Reusable rulings</p><h2>Spontaneous Precedents</h2><p>Only GM-approved precedents are castable.</p></header><div class="wi-precedent-list">${rows}</div></section>`;
  const DialogV2 = dialogApi();
  const result = await DialogV2.wait({ classes: ["witch-iron", "wi-dialog", "wi-precedent-browser-shell"], position: { width: 760, height: 620 }, window: { title: "Spontaneous Precedents", resizable: true }, content,
    buttons: [{ action: "act", label: "Apply selected action", icon: "fa-solid fa-check", default: true, callback: (_event: Event, button: HTMLButtonElement) => selectedPrecedentAction(button) }, { action: "close", label: "Close" }] });
  if (!result || typeof result !== "object") return;
  const action = String((result as any).action ?? ""); const precedentId = String((result as any).precedentId ?? "");
  const precedent = precedents.find((entry) => entry.precedentId === precedentId); if (!precedent || !action) return;
  if (action === "cast") return await castPrecedent(actor, precedent);
  const note = await decisionNote(action); if (!note) return;
  const world = await game.witchIron!.api.casting.getWorldState();
  const kind = action === "approve" ? "spontaneous.approve" : action === "reject" ? "spontaneous.reject" : "casting.precedent.archive";
  const outcome = await game.witchIron!.api.casting.execute({ schemaVersion: 1, commandId: createCommandId(), kind, representedUserId: game.user.id, expectedWorldResolutionRevision: world.revision, payload: { precedentId, expectedPrecedentRevision: precedent.revision, decisionNote: note } });
  if (!outcome.ok) ui.notifications.error(outcome.error ?? "The precedent action failed."); else ui.notifications.info(`Precedent ${action} completed.`);
}

async function intentStage(draft: BuilderDraft, magick: readonly CastingAffiliationIdV1[], faith: readonly CastingAffiliationIdV1[]): Promise<boolean> {
  while (true) {
    const channels = [magick.length ? `<option value="magick"${draft.channel === "magick" ? " selected" : ""}>Magick</option>` : "", faith.length ? `<option value="faith"${draft.channel === "faith" ? " selected" : ""}>Faith</option>` : ""].join("");
    const affiliations = [...new Set([...magick, ...faith])].map((id) => `<option value="${id}"${id === draft.affiliationId ? " selected" : ""}>${escapeHtml(castingAffiliationLabel(id))}</option>`).join("");
    const value = await stage("Intent", 1, `<label>Channel<select name="channel">${channels}</select></label><label>Wind or Face<select name="affiliationId">${affiliations}</select></label><label class="wi-builder-wide">Power name<input name="name" value="${escapeHtml(draft.name)}" required></label><label class="wi-builder-wide">Domain or Office<input name="sphere" value="${escapeHtml(draft.sphere)}" required></label><label class="wi-builder-wide">Declared intent<textarea name="intent" required>${escapeHtml(draft.intent)}</textarea></label>`);
    if (!value) return false;
    Object.assign(draft, value);
    const allowed = draft.channel === "magick" ? magick : faith;
    if (!allowed.includes(draft.affiliationId)) { draft.affiliationId = allowed[0]!; ui.notifications.warn("The selected Wind or Face was adjusted to match the chosen channel."); }
    const validation = spontaneousIntentValidation(draft);
    if (!validation) return true;
    ui.notifications.warn(validation);
  }
}

async function scopeStage(draft: BuilderDraft): Promise<boolean> {
  const value = await stage("Scope", 2, `<label>Minimum CH band<select name="minimumBand">${BANDS.map((band) => `<option value="${band}"${band === draft.minimumBand ? " selected" : ""}>+${band} CH</option>`).join("")}</select></label><label>Range<select name="range"><option value="self">Self</option><option value="touch">Touch</option><option value="30">Short · 30 ft</option><option value="60">Medium · 60 ft</option><option value="90">Long · 90 ft</option><option value="120">Extreme · 120 ft</option></select></label><label>Duration<select name="duration"><option value="instant">Instant</option><option value="d6Rounds">d6 rounds</option><option value="d6Minutes">d6 minutes</option><option value="d6x10Minutes">d6 × 10 minutes</option><option value="d6Hours">d6 hours</option><option value="d6Days">d6 days</option><option value="permanent">Permanent</option></select></label>`, draft);
  if (!value) return false; Object.assign(draft, value, { minimumBand: Number((value as any).minimumBand) }); return true;
}

async function targetsStage(draft: BuilderDraft): Promise<boolean> {
  while (true) {
    const value = await stage("Targets", 3, `<label>Target policy<select name="target"><option value="self">Self</option><option value="singleToken">One Token</option><option value="multipleTokens">Multiple Tokens</option><option value="area">Area</option><option value="narrative">Narrative</option></select></label><label>Maximum targets<input name="maximumTargets" type="number" min="1" max="100" value="${draft.maximumTargets}"></label><label>Area radius (ft)<input name="radiusFeet" type="number" min="1" max="1000" value="${draft.radiusFeet}"></label><label class="wi-inline-check">Area includes caster Token <input name="includesCasterToken" type="checkbox"${draft.includesCasterToken ? " checked" : ""}></label><label>Supported effect<select name="effect"><option value="narrativeOnly">Narrative ruling</option><option value="ratedCondition">Rated Condition</option><option value="directDamage">Direct Damage</option></select></label><label>Effect description or Condition ID<input name="effectDetail" value="${escapeHtml(draft.effectDetail)}" required></label><label>Fixed amount / rating<input name="effectAmount" type="number" min="0" max="1000" value="${draft.effectAmount}"></label>`, draft);
    if (!value) return false;
    Object.assign(draft, value, { maximumTargets: Number((value as any).maximumTargets), radiusFeet: Number((value as any).radiusFeet), effectAmount: Number((value as any).effectAmount), includesCasterToken: Boolean((value as any).includesCasterToken) });
    if (draft.effectDetail.trim()) return true;
    ui.notifications.warn("Describe the intended effect before continuing.");
  }
}

export function spontaneousIntentValidation(value: Pick<BuilderDraft, "name" | "sphere" | "intent">): string | undefined {
  const missing = [!value.name.trim() ? "Power name" : "", !value.sphere.trim() ? "Domain or Office" : "", !value.intent.trim() ? "Declared intent" : ""].filter(Boolean);
  return missing.length ? `Complete ${missing.join(", ")} before continuing.` : undefined;
}

async function previewStage(draft: BuilderDraft, power: PowerItemDataV1): Promise<boolean> {
  const content = `<div class="wi-preview-grid"><div><span>Power</span><strong>${escapeHtml(draft.name)}</strong></div><div><span>Channel</span><strong>${castingDisplayLabel(draft.channel)}</strong></div><div><span>Affiliation</span><strong>${escapeHtml(castingAffiliationLabel(draft.affiliationId))}</strong></div><div><span>CH</span><strong>${draft.minimumBand}</strong></div><div><span>Target</span><strong>${escapeHtml(formatObject(power.target))}</strong></div><div><span>Effect</span><strong>${escapeHtml(draft.effectDetail)}</strong></div></div><details class="wi-local-disclosure"><summary>Advanced / Audit</summary><code>${escapeHtml(power.sourceHash)}</code></details>`;
  return Boolean(await stage("Preview", 4, content, undefined, "Propose to GM"));
}

async function stage(title: string, number: number, body: string, selected?: Partial<BuilderDraft>, primary = "Continue"): Promise<Record<string, unknown> | undefined> {
  const content = `<section class="wi-app-body wi-spontaneous-builder" data-wi-surface="spontaneous-builder"><nav class="wi-stage-strip" aria-label="Spontaneous builder progress">${["Intent", "Scope", "Targets", "Preview", "Propose"].map((label, index) => `<span class="${index + 1 === number ? "is-active" : index + 1 < number ? "is-complete" : ""}">${index + 1} ${label}</span>`).join("")}</nav><header><p class="wi-eyebrow">Spontaneous Power</p><h2>${title}</h2></header><div class="wi-staged-workflow__body">${body}</div></section>`;
  const result = await dialogApi().wait({ classes: ["witch-iron", "wi-dialog", "wi-spontaneous-builder-shell"], position: { width: 680, height: "auto" }, window: { title: `Spontaneous Power · ${title}`, resizable: true }, content,
    buttons: [{ action: "next", label: primary, icon: number === 4 ? "fa-solid fa-paper-plane" : "fa-solid fa-arrow-right", default: true, callback: (_event: Event, button: HTMLButtonElement) => formValues(button, selected) }, { action: "cancel", label: "Cancel" }] });
  return result && typeof result === "object" ? result as Record<string, unknown> : undefined;
}

function formValues(button: HTMLButtonElement, selected?: Partial<BuilderDraft>): Record<string, unknown> {
  const form = button.closest("form"); const values: Record<string, unknown> = {};
  for (const element of Array.from(form?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[name]") ?? [])) values[element.name] = element instanceof HTMLInputElement && element.type === "checkbox" ? element.checked : element.value;
  return { ...(selected ?? {}), ...values };
}

function buildPower(draft: BuilderDraft): PowerItemDataV1 {
  const kind = draft.channel === "magick" ? "spell" : "miracle";
  const effect = buildEffect(draft); const target = buildTarget(draft); const range = buildRange(draft); const duration = buildDuration(draft);
  const identity = { kind, name: draft.name.trim(), intent: draft.intent.trim(), affiliationId: draft.affiliationId, minimumBand: draft.minimumBand, target, range, duration, effect };
  return { schemaVersion: 1, registryVersion: POWER_CONTENT_REGISTRY_VERSION, kind, canonicalId: null, configurationStatus: "configured", mechanicsSource: "approvedPrecedent", name: draft.name.trim(), castingHits: draft.minimumBand,
    ...(kind === "spell" ? { windId: draft.affiliationId as any, domains: [draft.sphere.trim()] } : { faceId: draft.affiliationId as any, offices: [draft.sphere.trim()] }), target, range, duration, effects: [effect], costs: [], surgeOrTrialIds: [], sourceText: draft.intent.trim(), sourceCitation: "GM-approved spontaneous precedent", sourceHash: stableRuleDigest(identity) };
}
function buildTarget(draft: BuilderDraft): PowerTargetPolicyV1 { if (draft.target === "self") return { kind: "self" }; if (draft.target === "singleToken") return { kind: "singleToken" }; if (draft.target === "multipleTokens") return { kind: "multipleTokens", maximum: Math.max(1, draft.maximumTargets) }; if (draft.target === "area") return { kind: "area", radiusFeet: Math.max(1, draft.radiusFeet), includesCasterToken: draft.includesCasterToken }; return { kind: "narrative" }; }
function buildRange(draft: BuilderDraft): PowerRangeV1 { if (draft.range === "self" || draft.range === "touch") return { kind: draft.range }; return { kind: "feet", feet: Number(draft.range) as 30 | 60 | 90 | 120 }; }
function buildDuration(draft: BuilderDraft): PowerDurationV1 { if (draft.duration === "instant" || draft.duration === "permanent") return { kind: draft.duration }; const map = { d6Rounds: [1, "rounds"], d6Minutes: [1, "minutes"], d6x10Minutes: [10, "minutes"], d6Hours: [1, "hours"], d6Days: [1, "days"] } as const; const [multiplier, unit] = map[draft.duration]; return { kind: "dice", count: 1, faces: 6, multiplier, unit }; }
function buildEffect(draft: BuilderDraft): PowerEffectNodeV1 { const base = { nodeId: `precedent-effect:${stableRuleDigest([draft.name, draft.effect, draft.effectDetail])}`, timing: "onEffect" as const, targetRef: "branch" as const, visibility: "public" as const, sourceTextRef: "spontaneous.intent" };
  if (draft.effect === "ratedCondition") return { ...base, kind: "ratedCondition", automation: "automatic", conditionId: draft.effectDetail.trim().toLowerCase(), rating: { kind: "fixed", value: Math.max(0, draft.effectAmount) }, locationPolicy: "none" };
  if (draft.effect === "directDamage") return { ...base, kind: "directDamage", automation: "automatic", damage: { kind: "fixed", value: Math.max(0, draft.effectAmount) }, protectionPolicy: "soak", locationPolicy: "none" };
  return { ...base, kind: "narrativeOnly", automation: "gmInput", summary: draft.effectDetail.trim() };
}

function precedentRow(entry: Readonly<SpontaneousPrecedentV1>, actor?: FoundryActorDocument): string { const actions: string[] = []; if (entry.status === "approved" && actor) actions.push(`<label><input type="radio" name="precedentAction" value="cast" data-precedent-id="${entry.precedentId}"><i class="fa-solid fa-wand-sparkles" aria-hidden="true"></i> Cast</label>`); if (game.user.isGM && entry.status === "proposed") actions.push(`<label><input type="radio" name="precedentAction" value="approve" data-precedent-id="${entry.precedentId}"><i class="fa-solid fa-check" aria-hidden="true"></i> Approve</label><label><input type="radio" name="precedentAction" value="reject" data-precedent-id="${entry.precedentId}"><i class="fa-solid fa-xmark" aria-hidden="true"></i> Reject</label>`); if (game.user.isGM && entry.status !== "archived") actions.push(`<label><input type="radio" name="precedentAction" value="archive" data-precedent-id="${entry.precedentId}"><i class="fa-solid fa-box-archive" aria-hidden="true"></i> Archive</label>`);
  return `<article class="wi-precedent-row"><div><span class="wi-chip">${castingDisplayLabel(entry.status)}</span><strong>${escapeHtml(entry.power.name)}</strong><small>${escapeHtml(castingAffiliationLabel(entry.affiliationId))} · CH ${entry.minimumBand}</small><p>${escapeHtml(entry.intent)}</p></div>${actions.length ? `<fieldset class="wi-precedent-actions"><legend>Actions</legend>${actions.join("")}</fieldset>` : `<p class="wi-empty">No action is currently available.</p>`}<details class="wi-local-disclosure"><summary>Advanced / Audit</summary><code>${entry.precedentId}</code><span>Revision ${entry.revision}</span></details></article>`; }
function selectedPrecedentAction(button: HTMLButtonElement): Record<string, string> | undefined { const choice = button.closest("form")?.querySelector<HTMLInputElement>('input[name="precedentAction"]:checked'); return choice ? { action: choice.value, precedentId: String(choice.dataset.precedentId ?? "") } : undefined; }
async function decisionNote(action: string): Promise<string | undefined> { const result = await dialogApi().wait({ classes: ["witch-iron", "wi-dialog"], position: { width: 480, height: "auto" }, window: { title: `${action[0]!.toUpperCase()}${action.slice(1)} Precedent`, resizable: true }, content: `<section class="wi-app-body"><label>Decision note<textarea name="note" required></textarea></label></section>`, buttons: [{ action: "confirm", label: "Confirm", default: true, callback: (_event: Event, button: HTMLButtonElement) => button.closest("form")?.querySelector<HTMLTextAreaElement>('[name="note"]')?.value.trim() }, { action: "cancel", label: "Cancel" }] }); return typeof result === "string" && result ? result : undefined; }
async function castPrecedent(actor: FoundryActorDocument | undefined, precedent: Readonly<SpontaneousPrecedentV1>): Promise<void> { if (!actor) return ui.notifications.warn("Open the precedent from an Actor to cast it."); const controlled = canvas.tokens.controlled as any[]; const placeables = canvas.tokens.placeables as any[]; const token = controlled.find((entry) => entry.actor?.uuid === actor.uuid) ?? placeables.find((entry) => entry.actor?.uuid === actor.uuid && entry.visible !== false); if (!token?.document?.uuid) return ui.notifications.warn("Select or place the caster Token first."); const profile = await game.witchIron!.api.casting.getProfile(actor.uuid); const pool = precedent.channel === "magick" ? profile.magick.effectiveMaximum : profile.faith.effectiveMaximum; const targets: any[] = precedent.power.target.kind === "self" ? [token] : placeables.filter((entry) => entry.isTargeted && entry.document?.uuid); const result = await game.witchIron!.api.casting.execute({ schemaVersion: 1, commandId: createCommandId(), kind: "spontaneous.commit", representedUserId: game.user.id, actorUuid: actor.uuid, tokenUuid: token.document.uuid, expectedCastingStateRevision: profile.revision, expectedWorldResolutionRevision: (await game.witchIron!.api.casting.getWorldState()).revision, payload: { precedentId: precedent.precedentId, expectedPrecedentRevision: precedent.revision, selectedPool: pool, targetTokenUuids: targets.map((entry) => entry.document.uuid) } }); if (!result.ok) ui.notifications.error(result.error ?? "The precedent could not be cast."); }
function dialogApi(): { wait(options: Record<string, unknown>): Promise<unknown> } { return (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2; }
function formatObject(value: object): string { return Object.entries(value).map(([key, entry]) => `${castingDisplayLabel(key)}: ${typeof entry === "string" ? castingDisplayLabel(entry) : String(entry)}`).join(" · "); }
function escapeHtml(value: string): string { return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!); }
