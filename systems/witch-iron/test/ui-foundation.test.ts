import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { presentUiError } from "../src/ui-errors.ts";

const values = new Map<string, unknown>([
  ["witch-iron.uiTheme", "witch-iron"],
  ["witch-iron.uiDisclosure", "normal"],
  ["witch-iron.uiDensity", "standard"],
  ["witch-iron.uiReadableFont", false],
  ["witch-iron.uiReducedOrnament", false],
]);
const registrations = new Map<string, Record<string, unknown>>();
class MockApplicationV2 { render() {} }
Object.assign(globalThis, {
  foundry: {
    applications: { api: { ApplicationV2: MockApplicationV2, HandlebarsApplicationMixin: (Base: unknown) => Base } },
  },
  Hooks: { on() {}, callAll() {} },
  game: {
    settings: {
      register(namespace: string, key: string, options: Record<string, unknown>) {
        registrations.set(`${namespace}.${key}`, options);
      },
      get(namespace: string, key: string) { return values.get(`${namespace}.${key}`); },
      async set(namespace: string, key: string, value: unknown) {
        values.set(`${namespace}.${key}`, value);
        return value;
      },
    },
  },
});

const {
  DEFAULT_UI_THEME,
  NEUTRAL_PROOF_THEME,
  activeThemeId,
  registerTheme,
  registerUiFoundation,
  themeApi,
} = await import("../src/ui-foundation.ts");

test("UI foundation registers client-only themes and disclosure preferences", () => {
  registerUiFoundation();
  assert.deepEqual(themeApi.list().map((entry) => entry.id), [DEFAULT_UI_THEME, NEUTRAL_PROOF_THEME]);
  for (const key of ["uiTheme", "uiDisclosure", "uiDensity", "uiReadableFont", "uiReducedOrnament"]) {
    assert.equal(registrations.get(`witch-iron.${key}`)?.scope, "client");
  }
});

test("theme registry accepts only inert namespaced definitions", () => {
  assert.throws(() => registerTheme({ id: "Bad Theme", label: "Bad", className: "unsafe" }), /lowercase slug/);
  assert.throws(() => registerTheme({ id: "safe-theme", label: "Safe", className: "other-safe" }), /wi-theme/);
  registerTheme({ id: "proof-extension", label: "Proof Extension", className: "wi-theme-proof-extension" });
  assert.throws(() => registerTheme({ id: "proof-extension", label: "Duplicate", className: "wi-theme-proof-extension" }), /already registered/);
});

test("unknown theme IDs fail safely to the Witch Iron theme", async () => {
  values.set("witch-iron.uiTheme", "not-registered");
  assert.equal(activeThemeId(), DEFAULT_UI_THEME);
  assert.equal(await themeApi.setActive("also-unknown"), DEFAULT_UI_THEME);
  assert.equal(values.get("witch-iron.uiTheme"), DEFAULT_UI_THEME);
});

test("plain-language UI errors preserve recovery and no-change semantics", () => {
  const target = presentUiError(new Error("GM_HUB_NO_ELIGIBLE_TARGETS"));
  assert.equal(target.title, "No eligible targets");
  assert.match(target.recovery, /Select an eligible Actor/);
  assert.equal(target.changedState, false);
  assert.equal(presentUiError(new Error("stale revision 4")).code, "STALE_REVISION");
  assert.equal(presentUiError(new Error("permission denied")).code, "FORBIDDEN");
});

test("component styles contain no brand color, font, texture, asset, or shadow literals", async () => {
  const components = await Promise.all([
    "../styles/components/legacy.css",
    "../styles/components/foundation.css",
    "../styles/components/prototypes.css",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  const css = components.join("\n");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/iu);
  assert.doesNotMatch(css, /\brgba?\s*\(/iu);
  assert.doesNotMatch(css, /\burl\s*\(/iu);
  for (const declaration of css.matchAll(/font-family\s*:\s*([^;]+);/giu)) {
    assert.match(declaration[1]!, /^\s*var\(/u);
  }
  for (const declaration of css.matchAll(/box-shadow\s*:\s*([^;]+);/giu)) {
    assert.match(declaration[1]!, /^\s*(?:var\(|none)/u);
  }
  assert.match(css, /\.application\.witch-iron\s*>\s*\.window-header\s*\{[^}]*background:\s*var\(--wi-color-frame\)/su);
  assert.doesNotMatch(css, /var\(--wi-color-strong\)/u);
});

test("system stylesheet order establishes tokens, themes, then components", async () => {
  const manifest = JSON.parse(await readFile(new URL("../system.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.styles, [
    "styles/tokens.css",
    "styles/themes/witch-iron.css",
    "styles/themes/neutral-proof.css",
    "styles/components/legacy.css",
    "styles/components/foundation.css",
    "styles/components/prototypes.css",
    "styles/components/rollout.css",
    "styles/components/casting.css",
    "styles/components/alchemy.css",
  ]);
});

test("Casting surfaces keep compact cards, two-channel ratings, and separated GM workflow identity", async () => {
  const [styles, itemSheets, gmHub] = await Promise.all([
    "../styles/components/casting.css",
    "../src/sheets/item-sheets.ts",
    "../src/gm-hub-app.ts",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  assert.match(styles, /\.wi-casting-card\s*\{[^}]*container-type:\s*inline-size;/u);
  assert.match(styles, /\.wi-casting-ratings\s*\{\s*grid-template-columns:\s*repeat\(2,/u);
  assert.match(styles, /\.gm-hub-casting \.wi-consequence-list article > div:first-child\s*\{[^}]*display:\s*grid;/u);
  assert.match(styles, /\.gm-hub-casting \.wi-consequence-list article > div:first-child :is\(strong, span, small\)\s*\{[^}]*display:\s*block;/u);
  assert.match(itemSheets, /describePowerTarget\(power\.target\)[\s\S]*describePowerRange\(power\.range\)[\s\S]*describePowerDuration\(power\.duration\)/u);
  assert.match(itemSheets, /singleToken"\) return "One Token"/u);
  assert.match(gmHub, /awaitingTargetResponses:\s*"Awaiting target responses"/u);
});

test("corrected prototypes expose task, disclosure, semantic-location, projection, and responsive contracts", async () => {
  const [weapon, overview, equipment, inspector, hud, anatomy, hub, shop, monster, css, weaponUse, actorSheets, combatActions] = await Promise.all([
    "../templates/item/weapon.hbs",
    "../templates/actor/descendant.hbs",
    "../templates/actor/parts/equipment.hbs",
    "../templates/actor/parts/context-inspector.hbs",
    "../templates/hud/combat-hud.hbs",
    "../templates/shared/anatomy-body.hbs",
    "../templates/gm-hub/gm-hub.hbs",
    "../templates/commerce/shop.hbs",
    "../templates/ui/monster-quick-inspect.hbs",
    "../styles/components/prototypes.css",
    "../src/weapon-use.ts",
    "../src/sheets/actor-sheets.ts",
    "../src/chat/combat-actions.ts",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  for (const marker of [
    [weapon, "item-weapon"],
    [overview, "descendant-overview"],
    [hud, "combat-action-dock"],
    [hub, "gm-hub-harm"],
    [shop, "trappings-shop"],
    [monster, "monster-quick-inspect"],
  ] as const) assert.match(marker[0], new RegExp(`data-wi-(?:surface|prototype)="${marker[1]}"`));
  assert.match(equipment, /actor-descendant-combat-gear/);
  assert.match(equipment, /actor-npc-combat-gear/);
  assert.match(weapon, /normalMode[\s\S]*advancedMode[\s\S]*debugMode/);
  assert.match(equipment, /Ready actions[\s\S]*Equipped[\s\S]*Ready Access[\s\S]*Carried[\s\S]*Stored/);
  assert.match(equipment, /wi-weapon-action-row/);
  assert.doesNotMatch(equipment, /wi-action-card-grid/);
  assert.doesNotMatch(hud, /anatomy-body\.hbs/);
  assert.match(hud, /data-drawer="readiness"[\s\S]*data-drawer="anatomy"[\s\S]*data-drawer="effects"/);
  assert.match(monster, /Read-only field projection/);
  assert.match(monster, /\{\{#if canControl\}\}[\s\S]*Open Full Sheet[\s\S]*Read-only projection/);
  assert.doesNotMatch(monster, /data-action="attack"/);
  assert.doesNotMatch(monster, /knowledge|loot|hit points|initiative/iu);
  assert.match(inspector, /wi-context-inspector-drawer" open/);
  assert.match(inspector, /activeInspectorTask/);
  assert.match(actorSheets, /openMonsterInspect[\s\S]*requestAnimationFrame[\s\S]*button\.disabled = false/);
  assert.match(anatomy, /role="group" aria-label="Hit Locations"/);
  assert.doesNotMatch(anatomy, /<svg\b/);
  assert.match(hub, /data-stage="task"[\s\S]*data-stage="targets"[\s\S]*data-stage="configure"[\s\S]*data-stage="preview"/);
  assert.match(hub, /\{\{#if \(eq harmStage "task"\)\}\}[\s\S]*\{\{#if \(eq harmStage "targets"\)\}\}[\s\S]*\{\{#if \(eq harmStage "configure"\)\}\}[\s\S]*\{\{#if \(eq harmStage "preview"\)\}\}/);
  assert.match(hub, /data-active-stage="\{\{harmStage\}\}"/);
  assert.match(hud, /data-wi-layout="integrated-hotbar"/);
  assert.match(hud, /\{\{#if responsePromptOpen\}\}[\s\S]*\{\{else\}\}\{\{#each responseRows\}\}[\s\S]*data-response-message/);
  assert.match(combatActions, /isResponsePromptOpen[\s\S]*witchIron\.responsePromptChanged/);
  assert.match(hud, /data-drawer="actions"[\s\S]*data-drawer="readiness"[\s\S]*data-drawer="anatomy"[\s\S]*data-drawer="effects"[\s\S]*data-drawer="gear"[\s\S]*data-drawer="record"/);
  assert.match(css, /data-active-drawer="casting"\] \[data-drawer-panel="casting"\]/);
  assert.match(shop, /data-task="buy"[\s\S]*data-task="sell"[\s\S]*data-task="trade"/);
  assert.match(css, /@container wi-weapon/);
  assert.match(css, /@container wi-actor-task/);
  assert.match(css, /@container wi-harm/);
  assert.match(css, /@container wi-shop/);
  assert.match(css, /@container wi-overview/);
  assert.match(css, /@container wi-monster/);
  assert.match(weaponUse, /export async function startAttackWithWeapon/);
});

test("proof surfaces expose stable semantic component and accessibility contracts", async () => {
  const [overview, hub, anatomy, showroom] = await Promise.all([
    "../templates/actor/descendant.hbs",
    "../templates/gm-hub/gm-hub.hbs",
    "../templates/shared/anatomy-body.hbs",
    "../templates/ui/component-showroom.hbs",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  assert.match(overview, /data-wi-surface="actor-descendant-overview"/);
  assert.match(hub, /data-wi-surface="\{\{surfaceId\}\}"/);
  assert.match(anatomy, /data-wi-component="wi-anatomy-map"/);
  assert.match(anatomy, /data-wi-component="wi-anatomy-text-fallback"/);
  assert.match(showroom, /data-wi-surface="wi-component-showroom"/);
  assert.match(showroom, /disabled aria-describedby="wi-showroom-disabled-reason">Disabled/);
  assert.match(showroom, /data-state="pending"/);
  assert.match(showroom, /data-state="success"/);
  assert.match(showroom, /data-state="warning"/);
  assert.match(showroom, /data-state="error"/);
  for (const component of [
    "wi-action-footer",
    "wi-field",
    "wi-number-stepper",
    "wi-status-chip",
    "wi-warning-panel",
    "wi-item-row",
    "wi-target-selector",
    "wi-preview-panel",
    "wi-search-filter",
    "wi-rule-explanation",
    "wi-notification",
    "wi-help-popover",
    "wi-empty-state",
    "wi-loading-state",
    "wi-error-state",
    "wi-permission-state",
  ]) {
    assert.match(showroom, new RegExp(`data-wi-component="${component}"`));
  }
});

test("grouped response prompts preserve every request as an ordered queue", async () => {
  const actions = await readFile(new URL("../src/chat/combat-actions.ts", import.meta.url), "utf8");
  assert.match(actions, /requests\.slice\(1\)/);
  assert.match(actions, /pendingResponsePrompts\.set\(request\.key, request\)/);
  assert.match(actions, /restoreUiFocus\(first\.origin, persistentCard\)/);
  assert.match(actions, /focusOpenResponsePrompt/);
  assert.match(actions, /deferredResponsePromptMessageUuids/);
  assert.doesNotMatch(actions, /deliveredResponsePrompts\.delete\(request\.key\)/);
});

test("visual candidate audit enforces complete, correctly sized, non-duplicate triads and neutral proofs", async () => {
  const audit = await readFile(new URL("../../../scripts/visual-candidate-audit.mjs", import.meta.url), "utf8");
  assert.match(audit, /expectedScreenshots = focusedAlchemyCorrection \? 44 : alchemyCandidate \? 84 : focusedCastingCorrection \? 42 : castingCandidate \? 72 : worldCandidate \? 60 : exchangeCandidate \? 42 : 135/);
  assert.match(audit, /expectedTriads = focusedAlchemyCorrection \? 22 : alchemyCandidate \? 28 : focusedCastingCorrection \? 14 : castingCandidate \? 24 : worldCandidate \? 20 : exchangeCandidate \? 14 : 45/);
  assert.match(audit, /CANONICAL_SURFACE_IDS/);
  assert.match(audit, /EXCHANGE_SURFACE_IDS/);
  assert.match(audit, /WORLD_SURFACE_IDS/);
  assert.match(audit, /CASTING_FOCUSED_CORRECTION_SURFACE_IDS/);
  assert.match(audit, /ALCHEMY_SURFACE_IDS/);
  assert.match(audit, /ALCHEMY_FOCUSED_CORRECTION_SURFACE_IDS/);
  assert.match(audit, /activePrimaryOutsideApplication/u);
  assert.match(audit, /unexplainedDisabledPrimaries/u);
  assert.match(audit, /headingOverflow/u);
  assert.match(audit, /applicationOutOfViewport/u);
  assert.match(audit, /reviewBoundsExact/u);
  assert.match(audit, /reviewContainsOnlyApplication/u);
  assert.match(audit, /conflictingStepNumbers/u);
  assert.match(audit, /ambiguousPurchaseTotals/u);
  assert.match(audit, /alchemy-player-work-waiting/u);
  assert.match(audit, /alchemy-gm-work-attestation/u);
  assert.match(audit, /item-weapon-area-setting/);
  assert.match(audit, /review crop surface identity mismatch/);
  assert.match(audit, /review SHA-256 mismatch/);
  assert.match(audit, /review dimensions mismatch/);
  const liveCapture = await readFile(new URL("../../../scripts/capture-1.7-visual-candidate.mjs", import.meta.url), "utf8");
  assert.match(liveCapture, /workflowMessageUuid:\s*workflowUuid/);
  assert.match(audit, /disabled Area proof must retain a separate Token representing the same Actor/);
  assert.match(audit, /EXCHANGE_THEMES/);
  assert.match(audit, /missing canonical surface/);
  assert.match(audit, /browserZoom === "100%"/);
  assert.match(audit, /devicePixelRatio === 1/);
  assert.match(audit, /applicationContentBox/);
  assert.match(audit, /applicationBoundingBox/);
  assert.match(audit, /duplicate image within triad/);
  const worldCapture = await readFile(new URL("../../../scripts/capture-1.8-visual-candidate.mjs", import.meta.url), "utf8");
  assert.match(worldCapture, /auditVisualCandidate\(OUTPUT\)/);
  assert.match(worldCapture, /__wi180VisualSnapshot/);
  assert.match(worldCapture, /cleanupFixture/);
  assert.match(worldCapture, /reviewRelativePath/);
  assert.match(worldCapture, /screenshots\.length/);
  assert.match(worldCapture, /rawImplementationTokens/);
  assert.match(worldCapture, /unexplainedDisabledPrimaries/);
  assert.match(worldCapture, /editableDerivedInputs/);
  assert.match(worldCapture, /primaryActionCount/);
  for (const surfaceId of ["campaign-clock", "advance-time-dialog", "actor-needs", "travel-planner", "travel-encounter-card", "terrain-challenge", "storm-card", "season-dashboard", "seasonal-event-card", "gm-hub-world"]) assert.match(worldCapture, new RegExp(surfaceId));
  assert.match(audit, /player-facing raw implementation language/);
  assert.match(audit, /disabled primary action lacks guidance/);
  assert.match(audit, /commit workflow has no consequence preview/);
  for (const surfaceId of [
    "actor-descendant-overview",
    "gm-hub-conditions",
    "workflow-hit-location-cover",
    "wi-component-showroom",
  ]) {
    assert.match(audit, new RegExp(surfaceId));
  }
  for (const surfaceId of [
    "workflow-area-targeting",
    "workflow-combat-response",
    "chat-combat-exchange",
    "drawer-combat-responses",
    "workflow-combat-branch-intervention",
    "chat-combat-exchange-terminal",
    "item-weapon-area-setting",
  ]) assert.match(audit, new RegExp(surfaceId));
});

test("every canonical visual surface is bound to a real template or renderer", async () => {
  const audit = await readFile(new URL("../../../scripts/visual-candidate-audit.mjs", import.meta.url), "utf8");
  const block = audit.match(/CANONICAL_SURFACE_IDS = Object\.freeze\(\[([\s\S]*?)\]\);/u)?.[1] ?? "";
  const ids = [...block.matchAll(/"([^"]+)"/gu)].map((match) => match[1]!);
  assert.equal(ids.length, 45);
  const roots = [new URL("../templates/", import.meta.url), new URL("../src/", import.meta.url)];
  const sourceFiles = (await Promise.all(roots.map((root) => readdir(root, { recursive: true, withFileTypes: true })
    .then((entries) => entries.filter((entry) => entry.isFile() && /\.(?:hbs|ts)$/u.test(entry.name))
      .map((entry) => `${entry.parentPath}/${entry.name}`))))).flat();
  const corpus = (await Promise.all(sourceFiles.map((file) => readFile(file, "utf8")))).join("\n");
  for (const id of ids) assert.match(corpus, new RegExp(id.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")), `${id} has no real surface binding`);
});

test("Monster Quick Inspect opens as a compact scroll-safe field card", async () => {
  const source = await readFile(
    new URL("../src/monster-quick-inspect.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /position: \{ width: 560, height: 340 \}/);
  assert.match(source, /scrollable: \["\.wi-monster-inspect__body"\]/);
  assert.match(source, /root\.style\.height = `\$\{Math\.min\(340, window\.innerHeight - 72\)\}px`/);
  assert.doesNotMatch(source, /requestAnimationFrame/);
  const styles = await readFile(
    new URL("../styles/components/prototypes.css", import.meta.url),
    "utf8",
  );
  assert.match(styles, /height: min\(340px, calc\(100vh - 72px\)\) !important/);
});

test("every Witch Iron DialogV2 surface opts into the semantic themed shell", async () => {
  const sources = await Promise.all([
    "../src/campaign-clock.ts",
    "../src/chat/combat-actions.ts",
    "../src/commerce-app.ts",
    "../src/gm-hub-app.ts",
    "../src/sheets/actor-sheets.ts",
    "../src/trappings-catalog-app.ts",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  for (const source of sources) {
    for (const match of source.matchAll(/DialogV2\.(?:wait|confirm)\(\{/gu)) {
      const optionsPrefix = source.slice(match.index, match.index + 220);
      assert.match(optionsPrefix, /classes:\s*\["witch-iron"[\s\S]{0,100}"wi-(?:dialog|response-request-dialog|injury-preview)"/u);
    }
  }
});

test("DialogV2 proof surfaces do not use a form root that Foundry strips", async () => {
  const campaign = await readFile(new URL("../src/campaign-clock.ts", import.meta.url), "utf8");
  const commerce = await readFile(new URL("../src/commerce-app.ts", import.meta.url), "utf8");
  for (const source of [campaign, commerce]) {
    assert.doesNotMatch(source, /content:\s*`<form[^>]*data-wi-surface=/u);
  }
  for (const surfaceId of [
    "workflow-campaign-clock-correction",
    "workflow-line-create",
    "commerce-actor-selector",
    "commerce-actor-trade",
  ]) {
    assert.match(`${campaign}\n${commerce}`, new RegExp(`<section[^>]*data-wi-surface="${surfaceId}"`));
  }
});

test("semantic anatomy cards reset legacy absolute Cover controls into card flow", async () => {
  const styles = await readFile(new URL("../styles/components/prototypes.css", import.meta.url), "utf8");
  assert.match(styles, /\.witch-iron \.wi-anatomy-map \.wi-cover-toggle\s*\{[\s\S]*?position:\s*static;/u);
  assert.match(styles, /\.witch-iron \.wi-anatomy-map \.wi-cover-toggle\s*\{[\s\S]*?width:\s*auto;/u);
});

test("Gate D corrections preserve full-width Line, contextual audit, visible validation, and useful item density", async () => {
  const [rollout, tokens, theme, line, hub, disease, trapping, campaign, commerce, certification] = await Promise.all([
    "../styles/components/rollout.css",
    "../styles/tokens.css",
    "../styles/themes/witch-iron.css",
    "../templates/actor/line.hbs",
    "../templates/gm-hub/gm-hub.hbs",
    "../templates/item/disease.hbs",
    "../templates/item/trapping.hbs",
    "../src/campaign-clock.ts",
    "../src/commerce-app.ts",
    "../../../scripts/certify-ui-1.6.mjs",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  assert.match(rollout, /\.witch-iron\.actor-sheet\.line-sheet \.window-content\s*\{[\s\S]*?display:\s*block !important;/u);
  assert.match(rollout, /\.wi-line-dashboard \.wi-line-header h1\s*\{[\s\S]*?--wi-color-on-frame-heading/u);
  assert.match(rollout, /\.wi-line-dashboard \.wi-line-body\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/u);
  assert.match(line, /wi-line-summary[\s\S]*wi-lineage-grid/u);
  assert.match(hub, /gm-hub-audit-disclosure[\s\S]*Source label[\s\S]*GM audit note/u);
  assert.doesNotMatch(hub, /<\/details>\s*<label[^>]*>\s*Source label/u);
  assert.match(campaign, /disabled:\s*true[\s\S]*bindDialogValidation/u);
  assert.match(campaign, /Enter a Line name to continue\./u);
  assert.match(certification, /action:\s*"create",\s*label:\s*"Create Line",\s*disabled:\s*true/u);
  assert.match(certification, /action:\s*"confirm",\s*label:\s*"Apply Clock",\s*disabled:\s*true/u);
  for (const token of ["--wi-color-on-frame-heading", "--wi-color-on-frame-metadata", "--wi-color-value", "--wi-color-value-emphasis"]) {
    assert.match(tokens, new RegExp(token));
    assert.match(theme, new RegExp(token));
  }
  assert.match(disease, /wi-disease-detail-grid/u);
  assert.match(trapping, /wi-trapping-workspace/u);
  assert.match(rollout, /@container wi-app \(min-width: 50rem\)[\s\S]*wi-disease-detail-grid[\s\S]*wi-trapping-workspace/u);
  assert.match(commerce, /position:\s*\{\s*width:\s*560,\s*height:\s*"auto"\s*\}/u);
  assert.match(rollout, /\.wi-catalog-inspect\s*\{[\s\S]*?width:\s*min\(34rem/u);
});

test("Alchemy surfaces are responsive, progressively disclosed, and contain no ordinary stable IDs", async () => {
  const [app, workspace, actor, item, review, styles, display, hud, hudTemplate] = await Promise.all([
    "../src/alchemy-app.ts", "../templates/alchemy/workspace.hbs", "../templates/actor/parts/alchemy.hbs",
    "../templates/item/concoction.hbs", "../templates/alchemy/review.hbs", "../styles/components/alchemy.css", "../src/alchemy-display.ts",
    "../src/hud/combat-hud.ts", "../templates/hud/combat-hud.hbs",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  assert.match(app, /window:\s*\{ title: "Alchemy Workshop", resizable: true \}/u);
  assert.match(app, /window:\s*\{ title: `Use \$\{item\.name\}`, resizable: true \}/u);
  assert.match(app, /window:\s*\{ title: "Alchemy Review & Recovery", resizable: true \}/u);
  assert.match(app, /private formElement\(\): HTMLFormElement/u);
  assert.doesNotMatch(app, /private form\(\): HTMLFormElement/u);
  assert.match(app, /newAlchemyRecipe[^}]*this\.creatingNew = true/u);
  assert.match(app, /selectAlchemyRecipe[^}]*this\.creatingNew = false/u);
  assert.match(app, /const recipe = this\.creatingNew\s*\? undefined\s*:/u);
  assert.match(app, /this\.recipeId = String\(receipt\.result\?\.recipeId[\s\S]*?this\.creatingNew = false/u);
  assert.match(app, /if \(recipe\.status !== "approved"\) await this\.execute\("crafting\.alchemy\.recipe\.amend"/u);
  assert.match(app, /private actorRevision\(\): Promise<number> \{ return currentActorRevision\(this\.actor\); \}/u);
  assert.match(app, /async function currentActorRevision\(actor:[\s\S]*?resolveAlchemyActor\(actor\.uuid\)[\s\S]*?inventory\?\.revision/u);
  assert.match(app, /Hooks\.on\("updateSetting"[\s\S]*?CRAFTING_WORLD_SETTING[\s\S]*?this\.render\(true\)/u);
  assert.match(app, /Hooks\.off\(hook\.event, hook\.id\)/u);
  assert.match(app, /openAlchemyUseDialog\(actor:[\s\S]*?focusReturn\?: HTMLElement[\s\S]*?restoreUiFocus\(focusReturn\)/u);
  const alchemyCommands = await readFile(new URL("../src/alchemy-commands.ts", import.meta.url), "utf8");
  assert.match(alchemyCommands, /Cross-client fromUuid resolution can collapse a Scene\.Token\.Actor UUID/u);
  assert.match(alchemyCommands, /canvas\.tokens\.placeables[\s\S]*?entry\.document\?\.uuid[\s\S]*?placeable\?\.actor\?\.documentName === "Actor"/u);
  assert.match(alchemyCommands, /game as any\)\.scenes\?\.get\(match\[1\]\)\?\.tokens\?\.get\(match\[2\]\)\?\.actor/u);
  assert.match(alchemyCommands, /fromUuid\(tokenUuid\)[\s\S]*?token\?\.actor\?\.documentName === "Actor"/u);
  assert.match(app, /async function rollAuthoritativeAlchemyCheck[\s\S]*?actionId: "general\.ability"[\s\S]*?rules\.preview\(/u);
  assert.match(app, /type: "check\.rollV2"[\s\S]*?previewId: preview\.previewId[\s\S]*?selectedIds: preview\.legalSelections/u);
  assert.match(app, /refine\(phase:[\s\S]*?rollAuthoritativeAlchemyCheck\(assembledContext/u);
  assert.match(app, /continueAlchemyUse[\s\S]*?rollAuthoritativeAlchemyCheck\(assembledContext, selection, "Imbibe Toxicity"\)/u);
  assert.match(app, /current\?\.status === "awaitingToxicity"[\s\S]*?entry\.branchId === branch\.branchId[\s\S]*?entry\.status === "awaitingToxicity"/u);
  const checkBuilder = await readFile(new URL("../src/check-builder-dialog.ts", import.meta.url), "utf8");
  assert.match(checkBuilder, /INVALIDATION_EVENTS = \["updateSetting", "updateActor", "updateItem", "createChatMessage", "updateChatMessage"\]/u);
  assert.match(checkBuilder, /This Check was resolved in another client\./u);
  assert.match(checkBuilder, /Hooks\.off\(hook\.event, hook\.id\)/u);
  assert.doesNotMatch(app, /type: "check\.roll",/u);
  assert.doesNotMatch(app, /\b(?:window\.)?prompt\(/u);
  assert.match(app, /requestAlchemyReason[\s\S]*?DialogV2\.wait[\s\S]*?data-wi-surface="alchemy-reason"/u);
  assert.match(app, /window: \{ title, resizable: true \}/u);
  assert.match(app, /number: index \+ 1/u);
  assert.doesNotMatch(workspace, /\{\{add /u);
  assert.match(app, /deliveryId === "ingestSelf" \|\| deliveryId === "applyToWeapon"[\s\S]*\? \(sourceTokenUuid \? \[sourceTokenUuid\] : \[\]\)/u);
  assert.match(workspace, /data-custom-field="condition"/u);
  assert.match(workspace, /data-custom-field="damageOrSoak"/u);
  assert.match(workspace, /data-area-source/u);
  assert.match(workspace, /A GM must approve the relevant ingredient/u);
  assert.match(workspace, /Browse the full Essence example matrix/u);
  assert.match(workspace, /General Effects table/u);
  assert.match(workspace, /Effect Strength by Rank/u);
  assert.match(workspace, /Each Essence and Rank starts with one example\. Additional examples can be added to any cell/u);
  assert.match(workspace, /Your inventory is checked automatically/u);
  assert.match(workspace, /Listed Ingredient Value/u);
  assert.match(workspace, /Covered by Inventory/u);
  assert.match(workspace, /Due Now/u);
  assert.match(workspace, /Wallet After Purchase/u);
  assert.match(workspace, /Unidentified inventory/u);
  assert.match(workspace, /Assign to this ingredient/u);
  assert.doesNotMatch(workspace, /Batch Step 1/u);
  assert.match(workspace, /Ingredient Funding/u);
  assert.match(workspace, /Waiting for GM attestation/u);
  assert.match(workspace, /Gather & Pay/u);
  assert.doesNotMatch(workspace, /name="ingredientSource"/u);
  assert.match(app, /fundingMode: "automatic"/u);
  assert.match(app, /enabled: stageAvailable\(id, recipe, workflow\)/u);
  assert.doesNotMatch(workspace, /selectedEffect\.essenceId/u);
  assert.match(item, /<details class="wi-local-disclosure"><summary>Advanced \/ Audit<\/summary>/u);
  assert.match(review, /Advanced \/ Audit/u);
  assert.match(actor, /Ready to Use[\s\S]*Active Batches[\s\S]*Active Effects/u);
  assert.match(styles, /@container \(max-width: 32rem\)/u);
  assert.match(workspace, /<h1>Alchemy Workshop<\/h1>[\s\S]*?wi-alchemy-context[\s\S]*?\{\{actor\.name\}\}/u);
  assert.doesNotMatch(workspace, /\{\{actor\.name\}\}’s Workshop/u);
  assert.match(workspace, /wi-alchemy-funding-summary[\s\S]*?shortfallSilver[\s\S]*?data-action="commitAlchemyIngredients"/u);
  assert.match(workspace, /wi-alchemy-refine-footer[\s\S]*?refineAlchemyResearch[\s\S]*?refineAlchemyTrade/u);
  assert.match(item, /textarea class="wi-concoction-title"/u);
  assert.match(item, /<\/div>\s*<footer class="wi-sheet-actions">[\s\S]*?Use Concoction[\s\S]*?Open Recipe/u);
  assert.match(styles, /\.wi-alchemy-stage-strip \{ grid-template-columns: repeat\(6/u);
  assert.match(styles, /\.wi-alchemy-funding-summary/u);
  assert.match(styles, /\.wi-concoction-sheet \{ display: grid; grid-template-rows: auto minmax\(0, 1fr\) auto/u);
  assert.match(styles, /\.wi-concoction-sheet \.wi-consequence-list article > div \{ display: grid/u);
  assert.match(styles, /\.wi-alchemy-summary dd \{[^}]*color: var\(--wi-color-value-emphasis\)/u);
  assert.match(display, /conditionAdjust: "Applies a Condition"/u);
  assert.match(hudTemplate, /data-hud-actor-uuid="\{\{actorUuid\}\}"/u);
  assert.match(hud, /async resolveActionActor\(target\?: HTMLElement\)/u);
  assert.match(hud, /assigned\?\.uuid === actor\.uuid/u);
  assert.match(hud, /async openAlchemy[\s\S]*?resolveActionActor\(target\)[\s\S]*?getActorAlchemy\(actor\.uuid\)[\s\S]*?openAlchemyWorkspace\(actor, active \? \{ workflowId: active\.workflowId, recipeId: active\.recipeId \} : \{\}\)/u);
  assert.match(hud, /async openActor[\s\S]*?resolveActionActor\(target\)[\s\S]*?actor\?\.sheet\?\.render\(true\)/u);
  assert.match(await readFile(new URL("../styles/components/prototypes.css", import.meta.url), "utf8"), /data-active-drawer="alchemy"[^\n]*data-drawer-panel="alchemy"/u);
  assert.match(await readFile(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8"), /data-wi-surface="drawer-alchemy"[\s\S]*?<h3 class="sr-only">Alchemy<\/h3>/u);
  assert.match(await readFile(new URL("../lang/en.json", import.meta.url), "utf8"), /"concoction": "Concoction"/u);
  const interactionAudit = await readFile(new URL("../../../scripts/audit-ui-interactions.mjs", import.meta.url), "utf8");
  assert.match(interactionAudit, /version: "2\.0\.0"/u);
  assert.match(interactionAudit, /Witch-Iron-2\.0\.0-Interaction-Audit/u);
});
