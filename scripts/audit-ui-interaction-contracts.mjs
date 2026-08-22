import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const source = (path) => readFile(new URL(path, root), "utf8");
const checks = [];

async function check(name, run) {
  await run();
  checks.push(name);
}

await check("native GM Hub selection and focus restoration", async () => {
  const [app, template] = await Promise.all([
    source("systems/witch-iron/src/gm-hub-app.ts"),
    source("systems/witch-iron/templates/gm-hub/gm-hub.hbs"),
  ]);
  assert.doesNotMatch(template, /<select[^>]*data-action=/u);
  assert.match(template, /data-wi-provider-select/u);
  assert.match(app, /providerSelect\.addEventListener\("change"/u);
  assert.match(app, /requestAnimationFrame/u);
});

await check("persistent dock, native hotbar, and Calendar recovery", async () => {
  const [hud, template] = await Promise.all([
    source("systems/witch-iron/src/hud/combat-hud.ts"),
    source("systems/witch-iron/templates/hud/combat-hud.hbs"),
  ]);
  assert.match(hud, /openCampaignClock\(\) \{ openCampaignClock\(\); \}/u);
  assert.equal((template.match(/data-action="openCampaignClock"/gu) ?? []).length, 2);
  assert.match(template, /wi-action-dock__hotbar-reserve/u);
  assert.match(template, /wi-action-dock__minimize-toggle/u);
  assert.match(template, /Expand Dock/u);
});

await check("single response surface and persistent recovery", async () => {
  const [actions, card, dock] = await Promise.all([
    source("systems/witch-iron/src/chat/combat-actions.ts"),
    source("systems/witch-iron/src/chat/combat-card.ts"),
    source("systems/witch-iron/templates/hud/combat-hud.hbs"),
  ]);
  assert.match(actions, /deferredResponsePromptMessageUuids/u);
  assert.match(actions, /restoreUiFocus/u);
  assert.match(card, /data-wi-response-fields/u);
  assert.match(dock, /focusResponsePrompt/u);
});

await check("world surfaces and reload-safe recovery contracts", async () => {
  const [worldUi, clock, api] = await Promise.all([
    source("systems/witch-iron/src/world-ui.ts"),
    source("systems/witch-iron/templates/campaign/clock.hbs"),
    source("systems/witch-iron/src/api.ts"),
  ]);
  assert.match(worldUi, /presentPendingOwnedSeasonTurn/u);
  assert.match(clock, /data-action="openSeason"/u);
  assert.match(api, /value\.status === "active"/u);
});

await check("standalone evidence capture remains explicit and credential-free", async () => {
  const [pkg, standalone] = await Promise.all([
    source("package.json"),
    source("scripts/audit-ui-interactions.mjs"),
  ]);
  const parsed = JSON.parse(pkg);
  assert.equal(parsed.scripts["audit:ui-interactions"], "node scripts/audit-ui-interaction-contracts.mjs");
  assert.equal(parsed.scripts["audit:ui-interactions:standalone"], "node scripts/audit-ui-interactions.mjs");
  assert.doesNotMatch(
    standalone,
    /api\?\.version\s*===\s*["']\d+\.\d+\.\d+["']/,
    "Standalone reload waits must use the configured version instead of a stale hard-coded API version.",
  );
  assert.match(standalone, /FOUNDRY_GM_PASSWORD/u);
  assert.match(standalone, /FOUNDRY_PLAYER_PASSWORD/u);
  assert.doesNotMatch(standalone, /password:\s*["'][^"']+["']/u);
});

console.log(JSON.stringify({
  ok: true,
  mode: "contract-only",
  checks: checks.length,
  liveCertification: "Use the documented separate GM and Player2 sidebar-client matrix.",
  standaloneEvidence: "npm run audit:ui-interactions:standalone",
}, null, 2));
