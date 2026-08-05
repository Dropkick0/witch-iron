import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the system manifest provisions the custom combat socket namespace", async () => {
  const manifest = JSON.parse(await readFile(new URL("../system.json", import.meta.url), "utf8"));
  assert.equal(manifest.socket, true);
});

test("ItemSheetV2 templates keep a single explicit root element", async () => {
  for (const type of ["weapon", "armor", "injury"]) {
    const template = (await readFile(new URL(`../templates/item/${type}.hbs`, import.meta.url), "utf8")).trim();
    assert.match(template, /^<(div class="wi-sheet-content\b|article class="wi-weapon-workspace\b)/);
    assert.match(template, /<\/(div|article)>$/);
  }
});

test("every ActorSheetV2 template part keeps one explicit root element", async () => {
  for (const path of ["actor/descendant.hbs", "actor/npc.hbs", "actor/line.hbs", "actor/parts/identity.hbs", "actor/parts/equipment.hbs", "actor/parts/context-inspector.hbs"]) {
    const template = (await readFile(new URL(`../templates/${path}`, import.meta.url), "utf8")).trim();
    assert.match(template, /^<(aside|div|section|header)\b/);
    assert.match(template, /<\/(aside|div|section|header)>$/);
  }
});

test("Line Dashboard and Campaign Clock expose the authorized foundation without deferred execution controls", async () => {
  const line = await readFile(new URL("../templates/actor/line.hbs", import.meta.url), "utf8");
  const clock = (await readFile(new URL("../templates/campaign/clock.hbs", import.meta.url), "utf8")).trim();
  const css = await readUiCss();
  assert.match(line, /Line Dashboard/); assert.match(line, /Lineage Projects/); assert.match(line, /Book of Bones/);
  assert.match(line, /<strong>Owners:<\/strong>/);
  assert.match(line, /Living Elders/); assert.match(line, /Replacement Preview/); assert.match(line, /History \/ Audit/);
  assert.match(line, /allocationRows/); assert.match(line, /relationshipRows/); assert.match(line, /availabilityLabel/);
  assert.match(line, /data-history-filter="resources"/); assert.match(line, /data-history-category/);
  assert.doesNotMatch(line, /\{\{userId\}\}|\{\{fromMemberId\}\}|\{\{toMemberId\}\}|ID \{\{memberId\}\}/);
  assert.match(line, /automatic payment disabled|Payments are reported/);
  assert.match(line, /Project effect content not yet encoded/); assert.match(line, /Preview only—replacement workflow is not implemented/);
  assert.doesNotMatch(line, /Spend Legacy|Create Replacement|Submit Seasonal Action|Advance Season/);
  assert.doesNotMatch(line, /LEGACY_CONSUMER_NOT_IMPLEMENTED/);
  assert.match(clock, /^<section\b/); assert.match(clock, /Advance one or more Seasons/);
  assert.match(clock, /Show campaign phase and calendar detail/);
  assert.match(clock, /<strong>Phase:<\/strong> \{\{phaseLabel\}\}/);
  assert.doesNotMatch(css, /\.campaign-clock-panel \.window-content\s*\{[^}]*overflow:\s*visible/);
  assert.match(clock, /popovertarget="witch-iron-clock-help"/);
  assert.match(clock, /popover="auto"/);
  assert.match(css, /\.wi-line-dashboard/); assert.match(css, /@container wi-app \(max-width: 699px\)/);
  const clockSource = await readFile(new URL("../src/campaign-clock.ts", import.meta.url), "utf8");
  assert.match(clockSource, /position:\s*\{[^}]*left:\s*\d+/s);
  assert.doesNotMatch(clockSource, /position:\s*\{[^}]*right:/s);
  assert.match(clockSource, /witchIron\.campaignChanged/);
  const campaignSource = await readFile(new URL("../src/campaign-state.ts", import.meta.url), "utf8");
  assert.match(campaignSource, /onChange:\s*\(\)\s*=>\s*Hooks\.callAll\("witchIron\.campaignChanged"\)/);
  const sheetSource = await readFile(new URL("../src/sheets/actor-sheets.ts", import.meta.url), "utf8");
  assert.match(sheetSource, /entry\.type\.includes\("\.project"\)/);
  assert.match(sheetSource, /actions:\s*\{\s*lineSetupAllocation,\s*lineSimpleAction,\s*lineHistoryFilter\s*\}/);
});

test("Actor sheets expose native V14 Overview and Combat tabs with scrollable roots", async () => {
  const source = await readFile(new URL("../src/sheets/actor-sheets.ts", import.meta.url), "utf8");
  const overview = await readFile(new URL("../templates/actor/descendant.hbs", import.meta.url), "utf8");
  const equipment = await readFile(new URL("../templates/actor/parts/equipment.hbs", import.meta.url), "utf8");
  assert.match(source, /tabs:\s*\{\s*template:\s*"templates\/generic\/tab-navigation\.hbs"\s*\}/);
  assert.match(source, /id:\s*"overview"/);
  assert.match(source, /id:\s*"equipment"/);
  assert.match(source, /scrollable:\s*\[""\]/);
  assert.match(source, /window:\s*\{\s*resizable:\s*true\s*\}/);
  for (const template of [overview, equipment]) {
    assert.match(template, /wi-sheet-tab\b[^"]*\btab scrollable/);
    assert.match(template, /data-group="\{\{tab\.group\}\}"/);
    assert.match(template, /data-tab="\{\{tab\.id\}\}"/);
  }
});

test("Actor sheets use the rail, active workspace, and contextual inspector composition without a Mortality projection", async () => {
  const source = await readFile(new URL("../src/sheets/actor-sheets.ts", import.meta.url), "utf8");
  const identity = await readFile(new URL("../templates/actor/parts/identity.hbs", import.meta.url), "utf8");
  const overview = await readFile(new URL("../templates/actor/descendant.hbs", import.meta.url), "utf8");
  const medicine = await readFile(new URL("../templates/actor/parts/medicine.hbs", import.meta.url), "utf8");
  const inspector = await readFile(new URL("../templates/actor/parts/context-inspector.hbs", import.meta.url), "utf8");
  const hud = await readFile(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8");
  const hub = await readFile(new URL("../templates/gm-hub/gm-hub.hbs", import.meta.url), "utf8");
  const automation = await readFile(new URL("../src/medical-automation.ts", import.meta.url), "utf8");
  const css = await readUiCss();
  assert.match(identity, /wi-actor-task-rail/);
  assert.match(source, /context-inspector\.hbs/);
  assert.match(inspector, /wi-actor-context-inspector/);
  assert.match(inspector, /activeInspectorTask "overview"[\s\S]*activeInspectorTask "equipment"[\s\S]*activeInspectorTask "medicine"/);
  assert.match(inspector, /wi-context-inspector-drawer/);
  assert.match(css, /@container wi-actor-shell \(max-width: 48\.99rem\)/);
  assert.match(css, /@container wi-actor-shell \(min-width: 49rem\) and \(max-width: 64\.99rem\)/);
  assert.match(css, /@container wi-actor-shell \(min-width: 65rem\)/);
  assert.match(identity, /Silver \{\{equipment\.inventory\.wallet\.silver\}\}/);
  assert.match(overview, /Combat Injury records/);
  assert.match(inspector, /Active medical Injuries/);
  assert.doesNotMatch(overview + medicine + inspector + hud + hub, /\bMortality\b|mortalityTotal/);
  assert.doesNotMatch(automation, /["`][^"`]*\bMortality\b/);
});

test("Descendant Ability Bonus is never presented as Check +Hits", async () => {
  const overview = await readFile(new URL("../templates/actor/descendant.hbs", import.meta.url), "utf8");
  assert.match(overview, /AB \+\{\{bonus\}\}/);
  assert.match(overview, /used by derived values, not Check \+Hits/);
  assert.doesNotMatch(overview, /\+\{\{bonus\}\} Hits/);
});

test("Condition selector retains a readable practical width", async () => {
  const css = await readUiCss();
  assert.match(css, /\.wi-condition-entry select:first-child[\s\S]*?min-width:\s*10rem/);
});

test("ready Weapon actions own combat initiation and the identity header stays decision-focused", async () => {
  const identity = await readFile(new URL("../templates/actor/parts/identity.hbs", import.meta.url), "utf8");
  const equipment = await readFile(new URL("../templates/actor/parts/equipment.hbs", import.meta.url), "utf8");
  const weapon = await readFile(new URL("../templates/item/weapon.hbs", import.meta.url), "utf8");
  assert.doesNotMatch(identity, /data-attack-controls|Attack a Target|data-action="startAttack"/);
  assert.match(equipment, /#each equipment\.weapons[\s\S]*data-action="startAttack"[\s\S]*data-item-id="{{itemId}}"/);
  assert.match(equipment, /Combat &amp; Equipment/);
  assert.match(equipment, /Equipped[\s\S]*Ready Access[\s\S]*Carried[\s\S]*Stored/);
  assert.match(weapon, /data-wi-surface="item-weapon"/);
  assert.match(weapon, /data-action="\{\{primaryAction\.action\}\}"/);
  assert.match(weapon, /name="system\.attackMode"/);
  assert.match(weapon, /name="system\.checkStatId"/);
  assert.match(weapon, /normalMode[\s\S]*advancedMode[\s\S]*debugMode/);
  assert.match(weapon, /#if areaWeapon[\s\S]*data-wi-surface="item-weapon-area-setting"[\s\S]*Area includes wielder[\s\S]*only that exact Token is excluded/);
});

test("schema-4 branch intervention and terminal cards retain readable semantic rows", async () => {
  const card = await readFile(new URL("../src/chat/combat-card.ts", import.meta.url), "utf8");
  const actions = await readFile(new URL("../src/chat/combat-actions.ts", import.meta.url), "utf8");
  const css = await readFile(new URL("../styles/components/rollout.css", import.meta.url), "utf8");
  assert.match(actions, /wi-branch-intervention__participant[\s\S]*wi-field-label">Token[\s\S]*wi-field-label">Actor/);
  assert.match(card, /wi-exchange-branch__metrics[\s\S]*<small>Response<\/small>[\s\S]*<small>Result<\/small>[\s\S]*<small>State<\/small>[\s\S]*<small>Damage<\/small>/);
  assert.match(card, /class="wi-exchange-terminal__totals" role="list" aria-label="Exchange branch totals"[\s\S]*Resolved[\s\S]*Covered[\s\S]*Cancelled[\s\S]*Errors/);
  assert.match(css, /\.wi-exchange-branch__metrics\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /@media \(max-width: 560px\)[\s\S]*\.wi-exchange-branch__metrics,[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});

test("combat anatomy and HUD templates use accessible native controls and one root", async () => {
  const card = await readFile(new URL("../src/chat/combat-card.ts", import.meta.url), "utf8");
  const actions = await readFile(new URL("../src/chat/combat-actions.ts", import.meta.url), "utf8");
  const checkBuilderSource = await readFile(new URL("../src/check-builder-dialog.ts", import.meta.url), "utf8");
  const dialogSource = await readFile(new URL("../src/chat/combat-location-dialog.ts", import.meta.url), "utf8");
  const dialog = (await readFile(new URL("../templates/dialogs/combat-location.hbs", import.meta.url), "utf8")).trim();
  const body = (await readFile(new URL("../templates/shared/anatomy-body.hbs", import.meta.url), "utf8")).trim();
  const hud = (await readFile(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8")).trim();
  assert.match(card, /data-wi-combat-action=\"openLocation\"/);
  assert.doesNotMatch(card, /data-wi-armor-rolls/);
  assert.match(card, /data-wi-injury-uuid/);
  assert.doesNotMatch(card, /Armor d6 Rolls/);
  assert.match(card, /Resolution paused safely[\s\S]*data-wi-combat-action="resolve"[\s\S]*Retry Resolution/);
  assert.match(card, /Rolling Armor Wear and resolving damage/);
  assert.match(card, /Right-Click to Modify Roll/);
  assert.match(actions, /dataset\.wiResponseAction/);
  assert.match(actions, /pendingResponsePrompts/);
  assert.match(actions, /renderResponseRequestCollection\(requests\.map/);
  assert.match(actions, /Prepare First Response/);
  assert.match(actions, /Use Persistent Cards/);
  assert.match(actions, /is-selected/);
  assert.match(actions, /Selected defender/);
  assert.match(actions, /data-defender-id/);
  assert.match(actions, /invalidateStaleResponsePrompt\(message\.uuid, record\)/);
  assert.match(actions, /responsePromptApplication\?\.close/);
  assert.doesNotMatch(actions, /dataset\.wiResponseManeuver|dataset\.wiResponseStat|dataset\.wiResponseWeapon/);
  assert.match(actions, /record\.status === \"readyToResolve\"[\s\S]*resolveAutomatically/);
  assert.match(actions, /if \(existingCard\) existingCard\.outerHTML = renderCombatWorkflowCard\(record\)/);
  assert.match(actions, /if \(!record\)[\s\S]*data-wi-injury-uuid[\s\S]*openLinkedInjury/);
  assert.match(actions, /confirmCombatCancellation/);
  assert.doesNotMatch(actions, /\bprompt\s*\(/);
  assert.match(body, /role=\"group\" aria-label=\"Hit Locations\"/);
  assert.match(body, /<button type=\"button\" class=\"wi-anatomy-target__choice/);
  assert.match(body, /data-wi-component=\"wi-anatomy-text-fallback\"/);
  assert.match(dialog, /aria-live=\"polite\"/);
  assert.match(dialog, /Select a Hit Location before confirming\./);
  assert.match(dialog, /^<section class=\"wi-location-dialog-content/);
  assert.match(dialogSource, /position:\s*\{\s*width:\s*720,\s*height:\s*680,\s*top:\s*32\s*\}/);
  assert.match(checkBuilderSource, /position:\s*\{\s*width:\s*470,\s*height:\s*"auto",\s*top:\s*40\s*\}/);
  assert.doesNotMatch(card, /style=/);
  assert.doesNotMatch(dialog + body, /style=/);
  assert.match(hud, /^<aside class="wi-action-dock/);
  assert.match(hud, /<button type="button" class="wi-text-action" data-action="openInjury" data-item-id="{{itemId}}"/);
  assert.match(hud, /aria-label="Witch Iron combat actions"/);
  assert.match(hud, /data-action="selectActor"/);
  assert.doesNotMatch(hud, /data-action="pinActor"/);
  assert.doesNotMatch(hud, /data-action="scaleHud"/);
  assert.doesNotMatch(hud, /anatomy-body\.hbs/);
  assert.match(hud, /#each readyActions[\s\S]*data-action="\{\{action\}\}"/);
  assert.match(hud, /Urgent status/);
  assert.match(hud, /data-drawer="readiness"[\s\S]*data-drawer="anatomy"[\s\S]*data-drawer="effects"/);
  assert.match(hud, /data-drawer="responses"/);
  assert.doesNotMatch(hud, /style=/);
});

test("combat UI CSS is scoped, theme-owned, tokenized, and responsive", async () => {
  const css = await readUiCss();
  const theme = await readFile(new URL("../styles/themes/witch-iron.css", import.meta.url), "utf8");
  assert.match(css, /IMFellEnglish-Regular\.ttf/);
  assert.match(css, /IMFellEnglishSC-Regular\.ttf/);
  assert.match(css, /EBGaramond-Variable\.ttf/);
  assert.match(theme, /--wi-color-accent:/);
  assert.match(css, /\.witch-iron-combat-hud\s*\{/);
  assert.match(css, /resize:\s*both/);
  assert.match(css, /\.witch-iron-combat-hud\.wi-hud-minimized/);
  assert.match(css, /\.witch-iron\.actor-sheet \.wi-sheet-tab\s*\{[\s\S]*?overflow-y:\s*auto/);
  assert.match(css, /\.witch-iron\.actor-sheet \.wi-sheet-tabs a\.active\s*\{/);
  assert.match(css, /\.wi-anatomy-map\s*\{/);
  assert.match(css, /\.wi-anatomy-target/);
  assert.match(css, /\.wi-location-dialog-actions\s*\{[^}]*position:\s*sticky/);
  assert.match(css, /@container wi-anatomy \(max-width: 699px\)/);
  assert.match(css, /\.wi-anatomy-target\.is-covered/);
  assert.match(css, /\.wi-cover-toggle\.is-covered/);
  assert.match(css, /\.wi-wear-slider input\[type="range"\]/);
  assert.match(css, /\.wi-opposed-check-strip/);
  assert.match(css, /\.witch-iron-check-dialog/);
  assert.match(css, /@media \(max-width: 1024px\), \(max-height: 768px\)/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /var\(--wi-color-surface\)/);
  assert.doesNotMatch(css, /(^|\n)\s*(button|input|select|table|article|aside)\b/);
});

test("Mob UI exposes derived state, validated controls, linked workflows, and visual-only formations", async () => {
  const npc = await readFile(new URL("../templates/actor/npc.hbs", import.meta.url), "utf8");
  const hud = await readFile(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8");
  const actions = await readFile(new URL("../src/chat/combat-actions.ts", import.meta.url), "utf8");
  const actorSheets = await readFile(new URL("../src/sheets/actor-sheets.ts", import.meta.url), "utf8");
  const renderer = await readFile(new URL("../src/formation-renderer.ts", import.meta.url), "utf8");
  assert.match(npc, /Bodies[\s\S]*Scale and Mob Attacks are derived/);
  assert.match(npc, /data-action="correctMobBodies"/);
  assert.match(npc, /data-action="resolveMobRoutSteel"/);
  assert.match(npc, /GM Attest &amp; Roll Leader/);
  assert.doesNotMatch(npc, /name="system\.mob\.(?:bodies|routed|formation)"/);
  assert.match(hud, /data-action="startMobAttack"/);
  assert.match(actions, /data-wi-mob-action/);
  assert.match(actions, /openMobResponseBuilder/);
  assert.match(actions, /else if \(action === "respond"\)[\s\S]*responseOverwhelm[\s\S]*label: `Overwhelm \(\$\{respondingCount\}:\$\{initiatingCount\}\)`/);
  assert.match(actorSheets, /const isInitialSetup = !current\.enabled/);
  assert.match(actorSheets, /const bodies = isInitialSetup[\s\S]*: current\.bodies/);
  assert.match(actorSheets, /const maximum = isInitialSetup[\s\S]*: current\.maximumBodies \?\? current\.bodies/);
  assert.match(actorSheets, /action: "cancel", label: "Cancel", callback: \(\) => \(\{ cancelled: true \}\)/);
  assert.match(renderer, /formationOffsets/);
  assert.doesNotMatch(renderer, /Token\.create|Tile\.create|createEmbeddedDocuments/);
});

test("Commerce UI is a responsive Buy, Sell, and Trade task flow with one focused inspector", async () => {
  const template = await readFile(new URL("../templates/commerce/shop.hbs", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/commerce-app.ts", import.meta.url), "utf8");
  const css = await readUiCss();
  assert.match(template, /data-task="\{\{task\}\}"/);
  assert.match(template, /data-action="setTask" data-task="buy"/);
  assert.match(template, /data-action="setTask" data-task="sell"/);
  assert.match(template, /data-action="setTask" data-task="trade"/);
  assert.match(template, /wi-shop-inspector/);
  assert.match(template, /data-commerce-search/);
  assert.match(template, /data-commerce-subgroup/);
  assert.match(template, /data-action="resolveRestriction"/);
  assert.match(template, /data-action="selectService"/);
  assert.match(template, /Complete Transaction/);
  assert.match(template, /data-action="amendTrade"/);
  assert.match(template, /data-action="acceptTrade"/);
  assert.match(template, /data-action="rejectTrade"/);
  assert.match(template, /data-action="cancelTrade"/);
  assert.doesNotMatch(template, /json|finite stock|restock/i);
  assert.match(app, /commerce\.shop\.commit/);
  assert.match(app, /commerce\.trade\.propose/);
  assert.match(app, /commerce\.trade\.amend/);
  assert.match(css, /\.wi-shop-workflow\[data-task="buy"\] \.wi-shop-stage\s*\{[^}]*grid-template-columns:/);
  assert.match(css, /@container wi-shop \(max-width: 50rem\)/);
});

async function readUiCss(): Promise<string> {
  const paths = [
    "../styles/tokens.css",
    "../styles/themes/witch-iron.css",
    "../styles/themes/neutral-proof.css",
    "../styles/components/legacy.css",
    "../styles/components/foundation.css",
    "../styles/components/prototypes.css",
  ];
  return (await Promise.all(paths.map((path) => readFile(new URL(path, import.meta.url), "utf8")))).join("\n");
}

test("Check Builder preserves the GM-modified preview revision across its rolling rerender", async () => {
  const source = await readFile(new URL("../src/check-builder-dialog.ts", import.meta.url), "utf8");
  assert.match(source, /let sourceRevision = this\.preview\.sourceRevision/u);
  assert.match(source, /sourceRevision = this\.preview\.sourceRevision;[\s\S]*this\.rolling = true/u);
  assert.match(source, /this\.onConfirm\(context, \{ sourceRevision,/u);
});

test("World operations expose responsive proof surfaces and universal semantic Checks", async () => {
  const workspace = await readFile(new URL("../templates/world/workspace.hbs", import.meta.url), "utf8");
  const clock = await readFile(new URL("../templates/campaign/clock.hbs", import.meta.url), "utf8");
  const hub = await readFile(new URL("../templates/gm-hub/gm-hub.hbs", import.meta.url), "utf8");
  const chat = await readFile(new URL("../src/world-chat.ts", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/world-ui.ts", import.meta.url), "utf8");
  const css = await readFile(new URL("../styles/components/rollout.css", import.meta.url), "utf8");
  assert.match(clock, /campaign-clock/);
  for (const surface of ["advance-time-dialog", "actor-needs", "travel-planner", "terrain-challenge", "storm-action", "season-dashboard"]) assert.match(app, new RegExp(surface));
  assert.match(workspace, /seasonal-event-card/);
  assert.match(chat, /travel-encounter-card/); assert.match(hub, /World Operations/);
  for (const action of [
    "advanceNeed", "fulfillNeed", "resolveNeedChoice", "commitTravelSupplies",
    "rollTravelCheck", "chooseTravelCompromise", "resolveTravelEncounter", "rollTerrainCheck",
    "chooseTerrainOutcome", "rollStormCheck", "resolveStormChoice", "linkSeasonProvider",
    "continueSeasonTransition",
  ]) assert.match(app, new RegExp(action));
  assert.match(app, /actionId: "general\.ability"/); assert.match(app, /skillContextId/);
  assert.match(app, /season\.batch\.advance/);
  assert.doesNotMatch(app, /campaign\.time\.prepareAdvance/);
  assert.match(workspace, /Advanced \/ provider link/);
  assert.match(css, /\.wi-world-workspace/); assert.match(css, /@container[^\n]*wi-world|@media/u);
});

test("World operations keep Needs manual and reduce campaign time to Season batches", async () => {
  const workspace = await readFile(new URL("../templates/world/workspace.hbs", import.meta.url), "utf8");
  const clock = await readFile(new URL("../templates/campaign/clock.hbs", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/world-ui.ts", import.meta.url), "utf8");

  for (const control of ["Increase Stage", "Fulfill", "Reset Stages"]) assert.match(workspace, new RegExp(control));
  for (const target of ["Selected Tokens", "One Actor", "All active PCs", "Every Actor on this Scene"]) assert.match(app, new RegExp(target));
  assert.match(workspace, /Advance Seasons &amp; Send Actions/);
  assert.match(clock, /data-action="openSeason"[\s\S]*Seasonal Actions/u);
  assert.match(app, /Hooks\.once\("ready", presentPendingOwnedSeasonTurn\)/u);
  assert.match(app, /type: "season\.batch\.advance"/);
  assert.match(app, /async advanceSeasonBatch[\s\S]*const actors = activeDescendantActors\(\)/u);
  assert.doesNotMatch(app, /async advanceSeasonBatch[\s\S]{0,500}\.filter\(\(entry\) => entry\.type === "descendant"\)/u);
  assert.match(app, /Hooks\.on\("witchIron\.campaignChanged"[\s\S]*presentPendingOwnedSeasonTurn\(\)/u);
  assert.match(app, /representedOwnerUserId === game\.user\.id[\s\S]*entry\.status === "open"/u);
  assert.match(app, /Hooks\.once\("ready", presentPendingOwnedSeasonTurn\)/u);
  assert.doesNotMatch(workspace, /Continue World Time|Second|Minute|Hour|Day|Week|Month/);
  assert.doesNotMatch(clock, /pendingCheckpoints|checkpoints remain/);
  assert.doesNotMatch(workspace, /Begin Exposure/);
});

test("World workflows present targets, choices, consequences, and next actions without raw implementation language", async () => {
  const workspace = await readFile(new URL("../templates/world/workspace.hbs", import.meta.url), "utf8");
  const chat = await readFile(new URL("../src/world-chat.ts", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/world-ui.ts", import.meta.url), "utf8");
  const css = await readFile(new URL("../styles/components/rollout.css", import.meta.url), "utf8");

  for (const heading of [">Targets<", ">Choice<", ">Preview<", "What happens next"]) assert.match(workspace, new RegExp(heading));
  for (const rawInterpolation of [">{{status}}<", ">{{terrainId}}<", ">{{challengeId}}<", ">{{actorUuid}}<", "· {{tokenUuid}}<", ">{{@key}}:"]) assert.doesNotMatch(workspace, new RegExp(rawInterpolation.replace(/[{}]/g, "\\$&")));
  assert.doesNotMatch(workspace, /name="bandId"|name="lengthCount"/);
  assert.match(workspace, /name="destination"[\s\S]*name="modeId"[\s\S]*name="durationAmount"[\s\S]*name="durationUnit"/u);
  assert.match(workspace, /Journey band[\s\S]*Navigation[\s\S]*Rations[\s\S]*Encounter checks/u);
  assert.match(workspace, /Advanced \/ situational overrides/);
  assert.match(workspace, /Next:<\/b> \{\{nextConsequence\}\}/);
  assert.match(app, /statusLabel: travelStatus/); assert.match(app, /statusLabel: terrainStatus/);
  assert.match(app, /eventEffectLabels\[key\]/); assert.match(chat, /nextStep/);
  assert.doesNotMatch(chat, /label\(workflow\.status\)|label\(workflow\.challengeId\)/);
  assert.match(css, /\.wi-workflow-grid/); assert.match(css, /\.wi-target-chips/); assert.match(css, /\.wi-validation-hint/);
  assert.doesNotMatch(css, /\.wi-primary-action[^}]*display\s*:\s*none/u);
});

test("Storm active projections omit expired terminal records", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /listActive:[\s\S]*\.filter\(\(value\) => value\.status === "active"\)\.map\(\(value\) => projectStorm/u);
});

test("persistent GM and player docks can always restore the Campaign Clock", async () => {
  const hud = await readFile(new URL("../templates/hud/combat-hud.hbs", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/hud/combat-hud.ts", import.meta.url), "utf8");
  assert.equal((hud.match(/data-action="openCampaignClock"/g) ?? []).length, 2);
  assert.match(app, /openCampaignClock\(\) \{ openCampaignClock\(\); \}/u);
});
