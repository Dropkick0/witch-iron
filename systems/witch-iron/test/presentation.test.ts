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
    assert.match(template, /^<div class="wi-sheet-content">/);
    assert.match(template, /<\/div>$/);
  }
});

test("every ActorSheetV2 template part keeps one explicit root element", async () => {
  for (const path of ["actor/descendant.hbs", "actor/npc.hbs", "actor/line.hbs", "actor/parts/identity.hbs", "actor/parts/equipment.hbs"]) {
    const template = (await readFile(new URL(`../templates/${path}`, import.meta.url), "utf8")).trim();
    assert.match(template, /^<(div|section|header)\b/);
    assert.match(template, /<\/(div|section|header)>$/);
  }
});

test("Line Dashboard and Campaign Clock expose the authorized foundation without deferred execution controls", async () => {
  const line = await readFile(new URL("../templates/actor/line.hbs", import.meta.url), "utf8");
  const clock = (await readFile(new URL("../templates/campaign/clock.hbs", import.meta.url), "utf8")).trim();
  const css = await readFile(new URL("../styles/witch-iron.css", import.meta.url), "utf8");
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
  assert.match(clock, /^<section\b/); assert.match(clock, /This changes campaign time only|Time changes do not resolve/);
  assert.match(css, /\.wi-line-dashboard/); assert.match(css, /@media \(max-width: 720px\)/);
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
  for (const template of [overview, equipment]) {
    assert.match(template, /wi-sheet-tab tab scrollable/);
    assert.match(template, /data-group="\{\{tab\.group\}\}"/);
    assert.match(template, /data-tab="\{\{tab\.id\}\}"/);
  }
});

test("Condition selector retains a readable practical width", async () => {
  const css = await readFile(new URL("../styles/witch-iron.css", import.meta.url), "utf8");
  assert.match(css, /\.wi-condition-entry select:first-child[\s\S]*?min-width:\s*10rem/);
});

test("equipped Weapon rows own combat initiation and the identity header has no attack form", async () => {
  const identity = await readFile(new URL("../templates/actor/parts/identity.hbs", import.meta.url), "utf8");
  const equipment = await readFile(new URL("../templates/actor/parts/equipment.hbs", import.meta.url), "utf8");
  const weapon = await readFile(new URL("../templates/item/weapon.hbs", import.meta.url), "utf8");
  assert.doesNotMatch(identity, /data-attack-controls|Attack a Target|data-action="startAttack"/);
  assert.match(equipment, /#if equipped[\s\S]*data-action="startAttack"[\s\S]*data-item-id="{{itemId}}"/);
  assert.match(weapon, /name="system\.attackMode"/);
  assert.match(weapon, /name="system\.checkStatId"/);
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
  assert.doesNotMatch(actions, /dataset\.wiResponseManeuver|dataset\.wiResponseStat|dataset\.wiResponseWeapon/);
  assert.match(actions, /record\.status === \"readyToResolve\"[\s\S]*resolveAutomatically/);
  assert.match(actions, /if \(existingCard\) existingCard\.outerHTML = renderCombatWorkflowCard\(record\)/);
  assert.match(actions, /if \(!record\)[\s\S]*data-wi-injury-uuid[\s\S]*openLinkedInjury/);
  assert.match(actions, /confirmCombatCancellation/);
  assert.doesNotMatch(actions, /\bprompt\s*\(/);
  assert.match(body, /role=\"group\" aria-label=\"Hit Locations\"/);
  assert.match(body, /<button type=\"button\" class=\"wi-body-marker/);
  assert.match(dialog, /aria-live=\"polite\"/);
  assert.match(dialog, /Select a Hit Location before confirming\./);
  assert.match(dialog, /^<section class=\"wi-location-dialog-content/);
  assert.match(dialogSource, /position:\s*\{\s*width:\s*540,\s*height:\s*680,\s*top:\s*40\s*\}/);
  assert.match(checkBuilderSource, /position:\s*\{\s*width:\s*470,\s*height:\s*"auto",\s*top:\s*40\s*\}/);
  assert.doesNotMatch(card, /style=/);
  assert.doesNotMatch(dialog + body, /style=/);
  assert.match(hud, /^<div class="wi-hud-shell/);
  assert.match(hud, /<button type="button" class="wi-hud-injury-link" data-action="openInjury" data-item-id="{{itemId}}"/);
  assert.match(hud, /aria-label="Witch Iron combat HUD"/);
  assert.match(hud, /data-action="selectActor"/);
  assert.match(hud, /aria-pressed="\{\{pinned\}\}"/);
  assert.doesNotMatch(hud, /data-action="scaleHud"/);
  assert.match(hud, /anatomy-body\.hbs/);
  assert.match(hud, /Effective Weapon Damage/);
  assert.match(hud, /aria-label="\{\{label\}\} Condition icon"/);
  assert.doesNotMatch(hud, /style=/);
});

test("combat UI CSS is scoped, bundles local fonts, and has responsive HUD safeguards", async () => {
  const css = await readFile(new URL("../styles/witch-iron.css", import.meta.url), "utf8");
  assert.match(css, /IMFellEnglish-Regular\.ttf/);
  assert.match(css, /IMFellEnglishSC-Regular\.ttf/);
  assert.match(css, /EBGaramond-Variable\.ttf/);
  assert.match(css, /\.witch-iron-combat-hud\s*\{/);
  assert.match(css, /resize:\s*both/);
  assert.match(css, /\.witch-iron-combat-hud\.wi-hud-minimized/);
  assert.match(css, /\.witch-iron\.actor-sheet \.wi-sheet-tab\s*\{[\s\S]*?overflow-y:\s*auto/);
  assert.match(css, /\.witch-iron\.actor-sheet \.wi-sheet-tabs a\.active\s*\{/);
  assert.match(css, /\.witch-iron-combat-hud \.wi-body-marker\s*\{[\s\S]*?width:/);
  assert.match(css, /\.wi-body-marker-head\s*\{[^}]*left:\s*1%/);
  assert.match(css, /\.wi-body-marker-torso\s*\{[^}]*right:\s*1%/);
  assert.match(css, /\.wi-body-marker-leftLeg\s*\{[^}]*top:\s*252px/);
  assert.match(css, /\.witch-iron-location-dialog \.wi-body-silhouette\s*\{[^}]*width:\s*172px;[^}]*height:\s*390px/);
  assert.match(css, /grid-template-rows:\s*repeat\(5,\s*auto\)\s*402px\s*auto/);
  assert.match(css, /\.wi-location-dialog-actions\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*10/);
  assert.match(css, /@media \(max-width: 700px\), \(max-height: 760px\)[\s\S]*grid-template-rows:\s*repeat\(5,\s*auto\)\s*340px\s*auto/);
  assert.match(css, /\.wi-body-marker\.is-covered/);
  assert.match(css, /\.wi-cover-toggle\.is-covered/);
  assert.match(css, /\.wi-wear-slider input\[type="range"\]/);
  assert.match(css, /\.wi-opposed-check-strip/);
  assert.match(css, /\.witch-iron-check-dialog/);
  assert.match(css, /@media \(max-width: 900px\), \(max-height: 720px\)/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.doesNotMatch(css, /background:\s*linear-gradient/);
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

test("Commerce UI is a responsive two-panel book with cart, restrictions, services, and trade lifecycle controls", async () => {
  const template = await readFile(new URL("../templates/commerce/shop.hbs", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/commerce-app.ts", import.meta.url), "utf8");
  const css = await readFile(new URL("../styles/witch-iron.css", import.meta.url), "utf8");
  assert.match(template, /wi-commerce-sell/);
  assert.match(template, /wi-commerce-buy/);
  assert.match(template, /data-commerce-search/);
  assert.match(template, /data-commerce-subgroup/);
  assert.match(template, /data-action="resolveRestriction"/);
  assert.match(template, /data-action="selectService"/);
  assert.match(template, /Confirm Atomic Transaction/);
  assert.match(template, /data-action="amendTrade"/);
  assert.match(template, /data-action="acceptTrade"/);
  assert.match(template, /data-action="rejectTrade"/);
  assert.match(template, /data-action="cancelTrade"/);
  assert.doesNotMatch(template, /json|finite stock|restock/i);
  assert.match(app, /commerce\.shop\.commit/);
  assert.match(app, /commerce\.trade\.propose/);
  assert.match(app, /commerce\.trade\.amend/);
  assert.match(css, /\.wi-commerce-book\s*\{[^}]*grid-template-columns:/);
  assert.match(css, /@media \(max-width: 820px\)/);
});

test("Check Builder preserves the GM-modified preview revision across its rolling rerender", async () => {
  const source = await readFile(new URL("../src/check-builder-dialog.ts", import.meta.url), "utf8");
  assert.match(source, /let sourceRevision = this\.preview\.sourceRevision/u);
  assert.match(source, /sourceRevision = this\.preview\.sourceRevision;[\s\S]*this\.rolling = true/u);
  assert.match(source, /this\.onConfirm\(context, \{ sourceRevision,/u);
});
