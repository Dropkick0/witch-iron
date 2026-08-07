import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { castingAffiliationLabel, castingDisplayLabel, castingSourceLabel, castingTimedEffectLabel } from "../src/casting-display.ts";
import { restoreCastingDialogFocus } from "../src/casting-dialog.ts";
import { spontaneousIntentValidation } from "../src/spontaneous-power-app.ts";
import { activateSidebarTab } from "../src/sidebar-navigation.ts";

test("listed Casting dialogs restore focus to the connected opener after closing", () => {
  let focused = 0;
  let scheduled = 0;
  const target = { isConnected: true, focus: (options?: FocusOptions) => { assert.equal(options?.preventScroll, true); focused += 1; } };
  restoreCastingDialogFocus(target, (callback) => { scheduled += 1; callback(); });
  assert.equal(scheduled, 1);
  assert.equal(focused, 1);

  target.isConnected = false;
  restoreCastingDialogFocus(target, (callback) => { scheduled += 1; callback(); });
  assert.equal(scheduled, 1);
  assert.equal(focused, 1);
});

test("every listed Casting surface passes its exact action control as the focus-return target", async () => {
  const actorSheet = await readFile(new URL("../src/sheets/actor-sheets.ts", import.meta.url), "utf8");
  const itemSheet = await readFile(new URL("../src/sheets/item-sheets.ts", import.meta.url), "utf8");
  const dock = await readFile(new URL("../src/hud/combat-hud.ts", import.meta.url), "utf8");
  assert.match(actorSheet, /openCastingDialog\(this\.actor, itemId, target\)/);
  assert.match(itemSheet, /openCastingDialog\(parent, this\.item\.id, target\)/);
  assert.match(dock, /openCastingDialog\(actor, item\.id, target\)/);
});

test("Spontaneous intent validation explains every missing player-facing field", () => {
  assert.equal(spontaneousIntentValidation({ name: "", sphere: "", intent: "" }), "Complete Power name, Domain or Office, Declared intent before continuing.");
  assert.equal(spontaneousIntentValidation({ name: "Gale Step", sphere: "Motion", intent: "Move safely through the storm." }), undefined);
});

test("GM Casting review activates Chat before locating the requested record", async () => {
  const calls: string[] = [];
  await activateSidebarTab({ changeTab: async (tab, group) => { calls.push(`${group}:${tab}`); } }, "chat");
  assert.deepEqual(calls, ["primary:chat"]);

  await activateSidebarTab({ activateTab: async (tab) => { calls.push(`legacy:${tab}`); } }, "chat");
  assert.deepEqual(calls, ["primary:chat", "legacy:chat"]);

  const gmHub = await readFile(new URL("../src/gm-hub-app.ts", import.meta.url), "utf8");
  assert.match(gmHub, /await activateSidebarTab\(\(ui as any\)\.sidebar, "chat"\);[\s\S]*querySelector<HTMLElement>/);
});

test("Casting display adapters never expose stable IDs, Markdown headings, or internal enums", () => {
  assert.equal(castingAffiliationLabel("blue.crosswind"), "Crosswind, Blue Wind");
  assert.equal(castingAffiliationLabel("bygorr"), "Bygorr, God’s Hunter");
  assert.equal(castingAffiliationLabel("unknown.affiliation"), "Unknown Wind or Face");
  assert.equal(castingDisplayLabel("ratedCondition"), "Applies a Condition");
  assert.equal(castingDisplayLabel("quarrelRequest"), "Requires a Quarrel");
  assert.equal(castingDisplayLabel("automatic"), "Applies automatically");
  assert.equal(castingDisplayLabel("approved"), "Approved");
  assert.equal(castingSourceLabel("## Appendix A / Crosswind, Blue Wind"), "Appendix A · Crosswind, Blue Wind");
  assert.equal(castingTimedEffectLabel("provider.lodestoneChunk.magick"), "Lodestone empowerment");
  assert.equal(castingTimedEffectLabel("spell.blue.crosswind.unknown"), "Timed Casting effect");
});

test("Casting templates use presentation labels and keep identifiers inside Advanced Audit", async () => {
  const actor = await readFile(new URL("../templates/actor/parts/casting.hbs", import.meta.url), "utf8");
  const item = await readFile(new URL("../templates/item/power.hbs", import.meta.url), "utf8");
  const inspector = await readFile(new URL("../templates/actor/parts/context-inspector.hbs", import.meta.url), "utf8");
  const language = JSON.parse(await readFile(new URL("../lang/en.json", import.meta.url), "utf8"));
  const styles = await readFile(new URL("../styles/components/casting.css", import.meta.url), "utf8");
  assert.doesNotMatch(actor, /\{\{affiliationId\}\}|\{\{memorization\.status\}\}|\{\{effectNodeId\}\}/);
  assert.match(actor, /affiliationLabel/);
  assert.match(actor, /memorization\.statusLabel/);
  assert.match(actor, /effectLabel/);
  assert.match(item, /sourceCitationLabel/);
  assert.doesNotMatch(item, /\{\{sourceTextRef\}\}/);
  assert.match(item, /<summary>Advanced \/ Audit<\/summary>[\s\S]*power\.canonicalId/);
  assert.match(item, /<p class="wi-eyebrow">Resolution<\/p><h2>What it does<\/h2>/);
  assert.doesNotMatch(item, /Typed execution|Authoritative timing/);
  assert.match(inspector, /Casting Summary/);
  assert.match(inspector, /Known Powers/);
  assert.equal(language.TYPES.Item.spell, "Spell");
  assert.equal(language.TYPES.Item.miracle, "Miracle");
  assert.match(styles, /wi-casting-rating-card :is\(dt, dd\).*wi-color-ink/);
  assert.match(styles, /wi-casting-dialog-shell \.dialog-content/);
  assert.match(styles, /wi-casting-rating-card dl div[^}]*grid-template-columns: minmax\(0, 1fr\) auto/);
  assert.match(styles, /wi-spontaneous-builder \.wi-staged-workflow__body[^}]*grid-template-columns: 1fr/);
});

test("Casting visual audit detects title, heading, ID, Markdown, and enum leaks", async () => {
  const audit = await import(new URL("../../../scripts/visual-candidate-audit.mjs", import.meta.url).href);
  const leaks = audit.findVisualImplementationLeaks("TYPES.Item.spell ## Appendix A blue.crosswind spell.blue.crosswind.gale RatedCondition QuarrelRequest Automatic");
  assert.ok(leaks.some((entry: string) => entry.startsWith("localization key:")));
  assert.ok(leaks.some((entry: string) => entry.startsWith("Markdown heading:")));
  assert.ok(leaks.some((entry: string) => entry.startsWith("stable affiliation ID:")));
  assert.ok(leaks.some((entry: string) => entry.startsWith("stable content ID:")));
  assert.ok(leaks.filter((entry: string) => entry.startsWith("internal enum:")).length >= 3);
  assert.ok(audit.findVisualImplementationLeaks("Typed Execution · Authoritative Timing · Quarrel Request · Rated Condition").every((entry: string) => entry.startsWith("implementation label:")));
  assert.deepEqual(audit.findVisualImplementationLeaks("Spell · Crosswind, Blue Wind · Applies a Condition · Requires a Quarrel · Approved"), []);
});

test("focused visual fixtures recover any interrupted 1.9 capture family", async () => {
  const capture = await readFile(new URL("../../../scripts/capture-1.9-visual-candidate.mjs", import.meta.url), "utf8");
  assert.match(capture, /startsWith\("wi-190-"\)/);
  assert.doesNotMatch(capture, /startsWith\("wi-190-visual-"\)/);
});

test("precedent and GM casting rows expose explicit actions", async () => {
  const builder = await readFile(new URL("../src/spontaneous-power-app.ts", import.meta.url), "utf8");
  const gmHub = await readFile(new URL("../templates/gm-hub/gm-hub.hbs", import.meta.url), "utf8");
  const gmHubApp = await readFile(new URL("../src/gm-hub-app.ts", import.meta.url), "utf8");
  assert.match(builder, /<legend>Actions<\/legend>/);
  assert.match(builder, /type="radio" name="precedentAction"/);
  assert.match(builder, /aria-hidden="true"><\/i> Cast/);
  assert.match(builder, /aria-hidden="true"><\/i> Approve/);
  assert.match(builder, /aria-hidden="true"><\/i> Reject/);
  assert.match(builder, /aria-hidden="true"><\/i> Archive/);
  assert.match(gmHub, /data-action="reviewCasting"[\s\S]*Review in Chat/);
  assert.match(gmHub, /data-action="recoverCasting"[\s\S]*Continue Recovery/);
  assert.match(gmHubApp, /reviewCasting/);
});

test("focused visual review captures the complete seven-surface application", async () => {
  const capture = await readFile(new URL("../../../scripts/capture-1.9-visual-candidate.mjs", import.meta.url), "utf8");
  const audit = await readFile(new URL("../../../scripts/visual-candidate-audit.mjs", import.meta.url), "utf8");
  assert.match(capture, /reviewCapture: "application"/);
  assert.match(capture, /applicationActionCount/);
  assert.match(capture, /Review the seven affected/);
  assert.doesNotMatch(capture, /all twelve surfaces/i);
  assert.match(audit, /entry\.reviewCapture === "application"/);
  assert.match(audit, /applicationActionCount > 0/);
});
