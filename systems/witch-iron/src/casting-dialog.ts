import { HIT_LOCATIONS, type PowerItemDataV1 } from "@witch-iron/contracts";
import { createCommandId } from "./ids.ts";
import { castingAffiliationLabel, castingDisplayLabel } from "./casting-display.ts";

type FocusReturnTarget = Pick<HTMLElement, "focus" | "isConnected">;
type FocusScheduler = (callback: () => void) => unknown;

export function restoreCastingDialogFocus(target: FocusReturnTarget | undefined, schedule: FocusScheduler = (callback) => globalThis.requestAnimationFrame(callback)): void {
  if (!target?.isConnected) return;
  schedule(() => {
    if (target.isConnected) target.focus({ preventScroll: true });
  });
}

function castingDialogReturnTarget(): FocusReturnTarget | undefined {
  return document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
}

export async function openLodestoneChunkDialog(actor: FoundryActorDocument): Promise<void> {
  const chunks = [...actor.items].filter((entry) => entry.system.catalogId === "trapping.lodestone-chunk" && entry.system.inventoryLocation === "carried" && Number(entry.system.quantity ?? 0) > 0);
  if (!chunks.length) return ui.notifications.warn("This Actor has no carried Lodestone Chunk.");
  const profile = await game.witchIron!.api.casting.getProfile(actor.uuid);
  const casterToken = casterTokenFor(actor);
  if (!casterToken?.document?.uuid) return ui.notifications.warn("Select or place an exact Token for this Actor first.");
  const activeChannels = new Set(profile.state.activeEffects.filter((entry) => entry.status === "active" && entry.effectNodeId.startsWith("provider.lodestoneChunk.")).map((entry) => entry.effectNodeId.split(".").at(-1)));
  const content = `<section class="wi-casting-dialog wi-app-body"><header><p class="wi-eyebrow">Casting consumable</p><h2>Lodestone Chunk</h2></header><p>Consume one Chunk. Its authoritative d6 rolls set the duration and Corruption.</p><label>Carried Chunk<select name="itemId">${chunks.map((entry) => `<option value="${entry.id}">${escapeHtml(entry.name)} · ${Number(entry.system.quantity)} carried</option>`).join("")}</select></label><label>Channel<select name="channel"><option value="magick"${activeChannels.has("magick") ? " disabled" : ""}>Magick${activeChannels.has("magick") ? " · already active" : ""}</option><option value="faith"${activeChannels.has("faith") ? " disabled" : ""}>Faith${activeChannels.has("faith") ? " · already active" : ""}</option></select></label><p class="wi-validation-note">The chosen current rating is doubled for d6 × 10 minutes. The same channel cannot stack.</p></section>`;
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const result = await DialogV2.wait({ classes: ["witch-iron", "wi-dialog", "wi-casting-dialog-shell"], position: { width: 480, height: "auto" }, window: { title: "Consume Lodestone Chunk", resizable: true }, content, buttons: [{ action: "consume", label: "Consume Chunk", icon: "fa-solid fa-gem", default: true, disabled: activeChannels.size >= 2, callback: (_event: Event, button: HTMLButtonElement) => ({ itemId: button.closest("form")?.querySelector<HTMLSelectElement>('[name="itemId"]')?.value, channel: button.closest("form")?.querySelector<HTMLSelectElement>('[name="channel"]')?.value }) }, { action: "cancel", label: "Cancel" }] });
  if (!result || typeof result !== "object") return;
  const commandResult = await game.witchIron!.api.casting.execute({ schemaVersion: 1, commandId: createCommandId(), kind: "casting.provider.lodestoneChunk.consume", representedUserId: game.user.id, actorUuid: actor.uuid, tokenUuid: casterToken.document.uuid, expectedCastingStateRevision: profile.revision, payload: { itemId: String((result as any).itemId ?? ""), channel: String((result as any).channel ?? "") } });
  if (!commandResult.ok) ui.notifications.error(commandResult.error ?? "The Lodestone Chunk could not be consumed.");
  else ui.notifications.info(`Lodestone empowers ${(result as any).channel} and inflicts its Corruption.`);
}

export async function openCastingProviderDialog(actor: FoundryActorDocument, kind: "anointment" | "circleOfPower"): Promise<void> {
  const profile = await game.witchIron!.api.casting.getProfile(actor.uuid); const casterToken = casterTokenFor(actor);
  if (!casterToken?.document?.uuid) return ui.notifications.warn("Select or place the provider's exact Token first.");
  const target = kind === "anointment" ? [...canvas.tokens.placeables].find((entry: any) => entry.isTargeted && entry.document?.uuid) as any : undefined;
  if (kind === "anointment" && !target?.document?.uuid) return ui.notifications.warn("Target the exact Token to anoint first.");
  const label = kind === "anointment" ? "Anointment" : "Circle of Power";
  const content = `<section class="wi-casting-dialog wi-app-body"><header><p class="wi-eyebrow">Typed Casting provider</p><h2>${label}</h2></header><dl><dt>Source Token</dt><dd>${escapeHtml(casterToken.name)}</dd>${target ? `<dt>Target Token</dt><dd>${escapeHtml(target.name)}</dd>` : `<dt>Area</dt><dd>10-foot Circle centered on the source Token</dd>`}</dl><label>Duration in rounds<input name="remainingRounds" type="number" min="1" step="1" value="1"></label><p class="wi-validation-note">The mark or Circle grants one root-die reroll while its exact requirements remain legal.</p></section>`;
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const result = await DialogV2.wait({ classes: ["witch-iron", "wi-dialog", "wi-casting-dialog-shell"], position: { width: 480, height: "auto" }, window: { title: `Create ${label}`, resizable: true }, content, buttons: [{ action: "create", label: `Create ${label}`, icon: "fa-solid fa-stamp", default: true, callback: (_event: Event, button: HTMLButtonElement) => Number(button.closest("form")?.querySelector<HTMLInputElement>('[name="remainingRounds"]')?.value ?? 0) }, { action: "cancel", label: "Cancel" }] });
  if (!Number.isSafeInteger(Number(result)) || Number(result) < 1) return;
  const commandResult = await game.witchIron!.api.casting.execute({ schemaVersion: 1, commandId: createCommandId(), kind: kind === "anointment" ? "casting.provider.anointment.create" : "casting.provider.circleOfPower.create", representedUserId: game.user.id, actorUuid: actor.uuid, tokenUuid: casterToken.document.uuid, expectedCastingStateRevision: profile.revision, payload: { remainingRounds: Number(result), ...(target?.document?.uuid ? { targetTokenUuid: target.document.uuid } : {}) } });
  if (!commandResult.ok) ui.notifications.error(commandResult.error ?? `${label} could not be created.`); else ui.notifications.info(`${label} is active.`);
}

export async function openCastingDialog(actor: FoundryActorDocument, itemId: string, returnTarget?: HTMLElement): Promise<void> {
  const returnFocus = returnTarget ?? castingDialogReturnTarget();
  const item = actor.items.get(itemId);
  if (!item || (item.type !== "spell" && item.type !== "miracle")) return ui.notifications.error("Choose a Spell or Miracle to cast.");
  const power = item.system as PowerItemDataV1;
  const profile = await game.witchIron!.api.casting.getProfile(actor.uuid);
  const channel = power.kind === "spell" ? "magick" : "faith";
  const rating = profile[channel];
  const casterToken = casterTokenFor(actor);
  if (!casterToken?.document?.uuid) return ui.notifications.warn("Select or place an exact Token for this caster before casting.");
  const targetTokens = declaredTargetTokens(power, casterToken);
  const targetSummary = power.target.kind === "self" ? casterToken.name : targetTokens.map((token) => token.name).join(", ") || "No legal Token targets selected";
  const canPrepare = power.configurationStatus === "configured" && rating.effectiveMaximum > 0 && targetDeclarationReady(power, targetTokens);
  const needsLocation = power.effects.some((node) => "locationPolicy" in node && node.locationPolicy === "declared");
  const splinters = [...actor.items].filter((entry) => entry.system.catalogId === "trapping.lodestone-splinter" && entry.system.inventoryLocation === "carried" && Number(entry.system.quantity ?? 0) > 0);
  const battlePrayerEligible = power.kind === "miracle" && Boolean(power.canonicalId) && [...actor.items].some((entry) => entry.type === "talent" && String(entry.system.canonicalId ?? entry.system.talentId ?? "") === "talent.battle-prayers") && profile.state.memorizedPowers.some((entry) => entry.status === "approved" && entry.powerId === power.canonicalId) && power.castingHits <= rating.effectiveMaximum * 10;
  const content = `<section class="wi-casting-dialog wi-staged-workflow wi-app-body" data-wi-surface="casting-workflow-dialog">
    <header><p class="wi-eyebrow">${power.kind === "spell" ? "Magick" : "Faith"} · ${escapeHtml(castingAffiliationLabel(power.windId ?? power.faceId))}</p><h2>${escapeHtml(power.name)}</h2><p>${power.castingHits} Casting Hits required</p></header>
    <div class="wi-casting-preview"><div><span>Caster Token</span><strong>${escapeHtml(casterToken.name)}</strong><small>${escapeHtml(actor.name)}</small></div><div><span>Targets</span><strong>${escapeHtml(targetSummary)}</strong></div></div>
    <label>Dice pool <input name="selectedPool" type="number" min="1" max="${rating.effectiveMaximum}" value="${Math.max(1, rating.effectiveMaximum)}"></label>
    ${needsLocation ? `<label>Hit location <select name="location">${HIT_LOCATIONS.map((location) => `<option value="${location}"${location === "torso" ? " selected" : ""}>${locationLabel(location)}</option>`).join("")}</select></label>` : ""}
    ${splinters.length ? `<label>Optional Casting consumable<select name="lodestoneSplinterItemId"><option value="">None</option>${splinters.map((entry) => `<option value="${entry.id}">Lodestone Splinter · ${Number(entry.system.quantity)} carried</option>`).join("")}</select></label>` : ""}
    ${battlePrayerEligible ? `<label class="wi-inline-check"><input name="battlePrayerNoRoll" type="checkbox"> Invoke with Battle Prayers (spend an Attack; no Casting roll)</label>` : ""}
    <p class="wi-validation-note">Effective maximum ${rating.effectiveMaximum}${rating.cap === null ? "" : ` · Vestment cap ${rating.cap}`}</p>
    ${rating.blockers.length ? `<div class="wi-callout is-warning">${rating.blockers.map(escapeHtml).join(" · ")}</div>` : ""}
    <details class="wi-local-disclosure"><summary>Power details</summary><p>${escapeHtml(power.sourceText)}</p><dl><dt>Range</dt><dd>${escapeHtml(formatObject(power.range))}</dd><dt>Duration</dt><dd>${escapeHtml(formatObject(power.duration))}</dd></dl></details>
  </section>`;
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const result = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog", "wi-casting-dialog-shell"], position: { width: 620, height: "auto" },
    window: { title: `Cast ${power.name}`, resizable: true }, content,
    buttons: [
      { action: "prepare", label: "Prepare Casting", icon: "fa-solid fa-wand-sparkles", default: true, disabled: !canPrepare, callback: (_event: Event, button: HTMLButtonElement) => ({ selectedPool: Number(button.closest("form")?.querySelector<HTMLInputElement>('input[name="selectedPool"]')?.value ?? 0), location: button.closest("form")?.querySelector<HTMLSelectElement>('select[name="location"]')?.value, lodestoneSplinterItemId: button.closest("form")?.querySelector<HTMLSelectElement>('select[name="lodestoneSplinterItemId"]')?.value, battlePrayerNoRoll: button.closest("form")?.querySelector<HTMLInputElement>('input[name="battlePrayerNoRoll"]')?.checked === true }) },
      { action: "cancel", label: "Cancel", callback: () => undefined },
    ],
  });
  restoreCastingDialogFocus(returnFocus);
  if (!result || typeof result !== "object" || !Number.isSafeInteger(Number((result as any).selectedPool)) || Number((result as any).selectedPool) < 1) return;
  const commandResult = await game.witchIron!.api.casting.execute({
    schemaVersion: 1, commandId: createCommandId(), kind: "casting.prepare", representedUserId: game.user.id,
    actorUuid: actor.uuid, tokenUuid: casterToken.document.uuid, itemUuid: item.uuid,
    expectedCastingStateRevision: profile.revision,
    payload: { selectedPool: Number((result as any).selectedPool), targetTokenUuids: targetTokens.map((token) => token.document.uuid), ...((result as any).battlePrayerNoRoll ? { castingMode: "battlePrayerNoRoll" } : {}), ...((result as any).location ? { location: String((result as any).location) } : {}), ...((result as any).lodestoneSplinterItemId ? { lodestoneSplinterItemId: String((result as any).lodestoneSplinterItemId) } : {}) },
  });
  if (!commandResult.ok) ui.notifications.error(commandResult.error ?? "The Casting could not be prepared.");
  else ui.notifications.info(`${power.name} is ready for its first Casting Check.`);
}

function casterTokenFor(actor: FoundryActorDocument): any | undefined {
  const controlled = canvas.tokens.controlled.find((token: any) => token.actor?.uuid === actor.uuid && token.document?.uuid);
  if (controlled) return controlled;
  return canvas.tokens.placeables.find((token: any) => token.actor?.uuid === actor.uuid && token.document?.uuid && token.visible !== false);
}
function declaredTargetTokens(power: PowerItemDataV1, caster: any): any[] {
  if (power.target.kind === "self") return [caster];
  return canvas.tokens.placeables.filter((token: any) => token.isTargeted && token.document?.uuid && token.actor);
}
function targetDeclarationReady(power: PowerItemDataV1, targets: readonly any[]): boolean {
  if (power.target.kind === "self") return targets.length === 1;
  if (power.target.kind === "singleToken") return targets.length === 1;
  if (power.target.kind === "multipleTokens") return targets.length > 0 && targets.length <= power.target.maximum;
  if (power.target.kind === "fixedTokenCount") return targets.length === power.target.count;
  if (power.target.kind === "formulaTokenCount") return false;
  if (power.target.kind === "area" || power.target.kind === "mob") return targets.length > 0;
  return targets.length === 0;
}
function locationLabel(value: string): string { return value.replace(/([A-Z])/g, " $1").replace(/^./, (character) => character.toUpperCase()); }
function formatObject(value: object): string { return Object.entries(value).map(([key, entry]) => `${castingDisplayLabel(key)}: ${typeof entry === "string" ? castingDisplayLabel(entry) : String(entry)}`).join(" · "); }
function escapeHtml(value: string): string { return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!); }
