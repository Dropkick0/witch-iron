import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const source = (path: string) => readFile(new URL(path, root), "utf8");

test("native GM Hub provider selection has one committed change path and no delegated select action", async () => {
  const [app, template] = await Promise.all([source("src/gm-hub-app.ts"), source("templates/gm-hub/gm-hub.hbs")]);
  assert.doesNotMatch(template, /<select[^>]*data-action=/);
  assert.match(template, /data-wi-provider-select/);
  assert.match(app, /providerSelect\.addEventListener\("change"/);
  assert.match(app, /committedProviderId === this\.providerId/);
  assert.match(app, /requestAnimationFrame\(\(\) => element\.querySelector<HTMLElement>\(selector\)\?\.focus\(\)\)/);
});

test("contextual forms hide irrelevant fields and clear hidden condition locations", async () => {
  const [interactions, app, template] = await Promise.all([
    source("src/ui-interactions.ts"),
    source("src/gm-hub-app.ts"),
    source("templates/gm-hub/gm-hub.hbs"),
  ]);
  assert.match(interactions, /condition\.value === "trauma"/);
  assert.match(interactions, /location\.value = ""/);
  assert.match(interactions, /location\.disabled = !available/);
  assert.match(app, /bindContextualConditionLocations/);
  assert.match(app, /bindContextualHarmFields/);
  assert.match(template, /data-wi-damage-fixed/);
  assert.match(template, /data-wi-harm-general-location/);
  assert.match(template, /data-wi-harm-specific-location/);
  assert.match(template, /data-wi-wear-location/);
});

test("Campaign Clock owns one width contract and only its popover escapes clipping", async () => {
  const [app, template, css] = await Promise.all([
    source("src/campaign-clock.ts"),
    source("templates/campaign/clock.hbs"),
    source("styles/components/prototypes.css"),
  ]);
  assert.match(app, /position: \{ width: 360/);
  assert.match(template, /popovertarget="witch-iron-clock-help"/);
  assert.match(template, /popover="auto"/);
  assert.doesNotMatch(css, /campaign-clock-panel[\s\S]{0,180}overflow:\s*visible/);
  assert.match(css, /\.wi-clock-help-popover[\s\S]*inset:\s*8px 8px/);
});

test("every framed Witch Iron application and transient dialog is responsively resizable", async () => {
  const paths = (await readdir(new URL("src/", root), { recursive: true }))
    .filter((path) => path.endsWith(".ts"))
    .map((path) => `src/${path.replaceAll("\\", "/")}`);
  for (const path of paths) {
    const text = await source(path);
    for (const match of text.matchAll(/DialogV2\.(?:wait|confirm|prompt)\(\{/gu)) {
      const options = text.slice(match.index, match.index + 600);
      assert.match(options, /window:[\s\S]{0,400}resizable:\s*true/u, `${path} contains a non-resizable DialogV2 call`);
    }
    for (const match of text.matchAll(/static DEFAULT_OPTIONS\s*=\s*\{/gu)) {
      const options = text.slice(match.index, match.index + 800);
      const framed = !/window:\s*\{[^}]*frame:\s*false/u.test(options);
      if (framed) assert.match(options, /window:\s*\{[^}]*resizable:\s*true/u, `${path} contains a non-resizable framed application`);
    }
  }
  const dock = await source("src/hud/combat-hud.ts");
  assert.match(dock, /window:\s*\{\s*frame:\s*false,\s*positioned:\s*false\s*\}/u);
});

test("ordinary authoritative Check cards expose a resizable post-roll editor", async () => {
  const [actions, template, main] = await Promise.all([
    source("src/chat/check-actions.ts"),
    source("templates/dialogs/check-correction.hbs"),
    source("src/main.ts"),
  ]);
  assert.match(actions, /\.resolution-card\[data-resolution-id\]/);
  assert.match(actions, /addEventListener\("contextmenu"/);
  assert.match(actions, /window:\s*\{ title: "Modify Check", resizable: true \}/);
  assert.match(actions, /type: "check\.correct"/);
  assert.match(actions, /type: "check\.resetOriginal"/);
  assert.match(template, /Right-click to Modify Roll/);
  assert.match(template, /Reset Original/);
  assert.match(main, /registerCheckCardActions\(\)/);
});

test("Alchemy Check Builder adjustments cross the authoritative V2 grant boundary", async () => {
  const app = await source("src/alchemy-app.ts");
  assert.match(app, /async \(assembledContext, selection\)/);
  assert.match(app, /rollAuthoritativeAlchemyCheck\(assembledContext, selection/);
  assert.match(app, /type: "rules\.situationalGrant\.issue"/);
  assert.match(app, /situationalGrantIds: \[situationalGrantId\]/);
  assert.match(app, /expectedGrantLedgerRevision/);
  assert.match(app, /type: "check\.rollV2"/);
});

test("Alchemy recipe rerenders tolerate array-like option collections", async () => {
  const app = await source("src/alchemy-app.ts");
  assert.match(app, /querySelector<HTMLSelectElement>\('select\[name="rankedEffectId"\]'\)/);
  assert.match(app, /querySelector<HTMLSelectElement>\('select\[name="essenceId"\]'\)/);
  assert.match(app, /querySelector<HTMLSelectElement>\('select\[name="effectRank"\]'\)/);
  assert.match(app, /const options = Array\.from\(effectSelect\.options\)/);
  assert.doesNotMatch(app, /\[\.\.\.effectSelect\.options\]/);
});

test("approved Alchemy recipes begin from their immutable approved revision", async () => {
  const app = await source("src/alchemy-app.ts");
  assert.match(app, /if \(!existing \|\| existing\.status !== "approved"\) await this\.saveRecipe\(\)/);
  assert.match(app, /const recipe = await this\.requireRecipe\(\)[\s\S]*crafting\.alchemy\.workflow\.start/);
});

test("hit-location phases share one compact selection surface with visible actions", async () => {
  const [app, dialog, anatomy, css] = await Promise.all([
    source("src/chat/combat-location-dialog.ts"),
    source("templates/dialogs/combat-location.hbs"),
    source("templates/shared/anatomy-body.hbs"),
    source("styles/components/rollout.css"),
  ]);
  assert.match(app, /position:\s*\{\s*width:\s*720,\s*height:\s*680/u);
  assert.match(dialog, /wi-app-shell\{\{#if coverEditing\}\} is-cover-editing\{\{\/if\}\}/u);
  assert.match(dialog, /<details class="wi-cover-editor"/u);
  assert.match(dialog, /wi-cover-editor__body/u);
  assert.match(anatomy, /<details class="wi-anatomy-text-interface"/u);
  assert.match(css, /\.witch-iron-location-dialog \.wi-location-dialog-content[\s\S]*grid-template-rows:[^;]*minmax\(18rem, 1fr\)[^;]*;/u);
  assert.match(css, /\.wi-location-dialog-content\.is-cover-editing[\s\S]*grid-template-rows:\s*auto auto auto auto auto minmax\(18rem, 1fr\)/u);
  assert.match(css, /\.witch-iron-location-dialog \.wi-location-dialog-actions[\s\S]*position:\s*relative/u);
  assert.match(css, /\.witch-iron-location-dialog \.wi-anatomy-text-interface\[open\][\s\S]*max-height:\s*11rem/u);
});

test("Battle Wear cards preserve base values and use full-width centered controls", async () => {
  const [actions, css] = await Promise.all([
    source("src/chat/combat-actions.ts"),
    source("styles/components/rollout.css"),
  ]);
  assert.match(actions, /basePreview[\s\S]*previewDamageForWorkflow\(messageUuid, 0, \[\]\)/u);
  assert.match(actions, /baseDamageOutput\.textContent = basePreview \? compactNumber\(basePreview\.averageDamage\)/u);
  assert.match(actions, /baseSoakOutput\.textContent = basePreview \? compactNumber\(basePreview\.effectiveProtection\)/u);
  assert.doesNotMatch(actions, /baseDamageOutput\.textContent = String\(preview\.averageDamage\)/u);
  assert.doesNotMatch(actions, /baseSoakOutput\.textContent = String\(preview\.effectiveProtection\)/u);
  assert.match(css, /\.witch-iron\.chat-card \.wi-battle-wear-controls[\s\S]*grid-template-columns:\s*1fr/u);
  assert.match(css, /\.witch-iron\.chat-card \.wi-wear-choice[\s\S]*text-align:\s*center/u);
});

test("dock and native hotbar share measured usable-viewport geometry through one controller", async () => {
  const [app, template, css] = await Promise.all([
    source("src/hud/combat-hud.ts"),
    source("templates/hud/combat-hud.hbs"),
    source("styles/components/prototypes.css"),
  ]);
  assert.match(app, /class CombatHudGeometryController/);
  assert.match(app, /computeHudUsableHorizontalRect/);
  assert.match(app, /--wi-hotbar-center-x/);
  assert.match(app, /visualViewport\?\.addEventListener\("resize"/);
  assert.match(template, /wi-action-dock__core-left[\s\S]*wi-action-dock__hotbar-reserve[\s\S]*wi-action-dock__core-right/);
  assert.doesNotMatch(css, /--wi-hotbar-center-x,\s*calc\(\(100vw - 19rem\)/);
});

test("shared row and panel geometry is semantic and theme-independent", async () => {
  const [tokens, css, showroom] = await Promise.all([
    source("styles/tokens.css"),
    source("styles/components/foundation.css"),
    source("templates/ui/component-showroom.hbs"),
  ]);
  for (const token of [
    "--wi-row-min-compact", "--wi-row-min-standard", "--wi-row-padding-block", "--wi-row-padding-inline",
    "--wi-row-border-width", "--wi-row-radius", "--wi-panel-padding-block", "--wi-panel-padding-inline",
    "--wi-panel-border-width", "--wi-panel-radius", "--wi-state-edge-width",
  ]) assert.match(tokens, new RegExp(token));
  assert.match(css, /\[data-wi-row\]/);
  assert.match(css, /\[data-wi-panel\]/);
  assert.match(showroom, /data-wi-row data-state="pending"/);
});

test("all required interaction states and reduced-motion behavior remain visible", async () => {
  const [tokens, css, showroom] = await Promise.all([
    source("styles/tokens.css"),
    source("styles/components/foundation.css"),
    source("templates/ui/component-showroom.hbs"),
  ]);
  for (const state of ["pending", "success", "warning", "error"]) assert.match(css + showroom, new RegExp(`data-state="${state}"`));
  assert.match(css, /:active/);
  assert.match(css, /\[aria-pressed="true"\]/);
  assert.match(css, /\[aria-busy="true"\]/);
  assert.match(tokens, /@media \(prefers-reduced-motion: reduce\)[\s\S]*--wi-motion-fast:\s*0ms[\s\S]*--wi-motion-normal:\s*0ms/);
});

test("single-target response presentation has one editable owner surface and safe close recovery", async () => {
  const [actions, card, dock] = await Promise.all([
    source("src/chat/combat-actions.ts"),
    source("src/chat/combat-card.ts"),
    source("templates/hud/combat-hud.hbs"),
  ]);
  assert.match(actions, /responsePromptMessageUuids/);
  assert.match(actions, /__witchIronDeferredResponsePrompts/);
  assert.match(actions, /deferredResponsePromptMessageUuids\(\)\.has\(messageUuid\)/);
  assert.match(actions, /deferredResponsePromptMessageUuids\(\)\.add\(request\.messageUuid\)/);
  assert.match(actions, /typeof choice !== "string"/);
  assert.match(actions, /respondButton\.hidden = true/);
  assert.match(actions, /Focus response/);
  assert.doesNotMatch(actions, /deliveredResponsePrompts\.delete\(request\.key\)/);
  assert.match(actions, /real client reload[\s\S]*clears these transient Sets/);
  assert.match(actions, /restoreUiFocus\(first\.origin, persistentCard\)/);
  assert.match(card, /tabindex="-1"/);
  assert.match(dock, /data-action="focusResponsePrompt"/);
});

test("1.7.0 uses Combat Workflow schema 4 while ordinary Weapons remain single-target", async () => {
  const [contracts, weaponUse] = await Promise.all([source("../../packages/contracts/src/index.ts"), source("src/weapon-use.ts")]);
  assert.match(contracts, /COMBAT_WORKFLOW_SCHEMA_VERSION = 4 as const/);
  assert.match(weaponUse, /targets\.length !== 1/);
  assert.match(weaponUse, /Target exactly one token with an Actor before attacking/);
  assert.match(weaponUse, /qualities\.area > 0/);
});

test("schema-4 exchange UI exposes authoritative Area centers, one response surface, GM intervention, and persistent dock recovery", async () => {
  const targeting = await readFile(new URL("../src/chat/area-targeting.ts", import.meta.url), "utf8");
  const actions = await readFile(new URL("../src/chat/combat-actions.ts", import.meta.url), "utf8");
  const card = await readFile(new URL("../src/chat/combat-card.ts", import.meta.url), "utf8");
  const dock = await readFile(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8");
  assert.match(targeting, /Use Target Center/);
  assert.match(targeting, /Choose Canvas Point/);
  assert.match(targeting, /kind: "scenePoint"/);
  assert.match(targeting, /window: \{ title: "Choose Area Center", resizable: true \}/);
  assert.match(actions, /workflow-combat-branch-intervention/);
  assert.match(actions, /combat\.response\.gmResolve/);
  assert.match(actions, /combat\.branch\.cancel/);
  assert.match(card, /chat-combat-exchange-terminal/);
  assert.match(card, /Awaiting GM/);
  assert.doesNotMatch(card, /Hidden Guard/);
  assert.match(dock, /drawer-combat-responses/);
});

test("interaction certification separates deterministic contracts, sidebar clients, and optional standalone evidence", async () => {
  const [rootPackage, contractAudit, audit, session, report, sidebarGuide] = await Promise.all([
    source("../../package.json"),
    source("../../scripts/audit-ui-interaction-contracts.mjs"),
    source("../../scripts/audit-ui-interactions.mjs"),
    source("../../scripts/lib/foundry-client-session.mjs"),
    source("../../scripts/lib/ui-interaction-report.mjs"),
    source("../../docs/sidebar-live-interaction-certification.md"),
  ]);
  assert.match(rootPackage, /"audit:ui-interactions": "node scripts\/audit-ui-interaction-contracts\.mjs"/);
  assert.match(rootPackage, /"audit:ui-interactions:standalone": "node scripts\/audit-ui-interactions\.mjs"/);
  assert.doesNotMatch(contractAudit, /launchFoundryBrowser/);
  assert.match(contractAudit, /mode: "contract-only"/);
  assert.match(sidebarGuide, /Reload both clients only after all other scenarios/);
  assert.match(sidebarGuide, /exactly matches its own pre-reload fingerprint/);
  assert.match(audit, /FOUNDRY_GM_PASSWORD/);
  assert.match(audit, /FOUNDRY_PLAYER_PASSWORD/);
  assert.match(audit, /version: "2\.0\.0"/);
  assert.match(audit, /Witch-Iron-2\.0\.0-Interaction-Audit/);
  assert.doesNotMatch(audit, /api\?\.version\s*===\s*["']\d+\.\d+\.\d+["']/);
  assert.match(audit, /hasSeasonQueue/);
  assert.match(audit, /page\.mouse\.down\(\)/);
  assert.match(audit, /page\.keyboard\.press/);
  assert.match(audit, /surface: \{ id: "campaign-clock"/);
  assert.match(audit, /world-workflow-clarity-and-responsive-controls/);
  assert.match(audit, /world-outcome-transitions-and-reload-parity/);
  assert.match(audit, /surfaces = \[[\s\S]*gm-hub[\s\S]*integrated-dock[\s\S]*response-popup[\s\S]*response-card[\s\S]*component-showroom/);
  assert.match(session, /pointerdown[\s\S]*mousedown[\s\S]*click[\s\S]*input[\s\S]*change[\s\S]*focusin[\s\S]*keydown/);
  assert.match(report, /screenshots\.length === 36/);
  assert.doesNotMatch(audit, /password:\s*["'][^"']+["']/);
});
