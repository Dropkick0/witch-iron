import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const source = (path: string) => readFile(new URL(path, root), "utf8");

test("the GM Operations Hub template has one root, complete tabs, target modes, and no JSON escape hatch", async () => {
  const [html, app] = await Promise.all([source("templates/gm-hub/gm-hub.hbs"), source("src/gm-hub-app.ts")]);
  assert.equal((html.match(/<form\b/g) ?? []).length, 1);
  assert.match(html, /^<form[\s\S]*<\/form>\s*$/);
  for (const label of ["Conditions", "Quarrels", "Harm & Wear", "World", "Campaign", "History"]) assert.match(app, new RegExp(label));
  for (const mode of ["selectedTokens", "chosenActors", "chosenPlayerCharacters", "randomPlayerCharacters", "allPlayerCharacters", "sceneActors", "savedGroup"]) assert.match(html, new RegExp(`value="${mode}"`));
  assert.match(app, /Apply Atomic Batch/);
  assert.match(html, /\{\{applyLabel\}\}/);
  assert.match(app, /Open Mob Sheet/);
  assert.match(app, /Open Rout Checkpoint/);
  assert.match(app, /actor\.sheet\?\.render\(true\)/);
  assert.match(html, /Reset window position/);
  for (const control of ["Manual d100", "Reverse digits", "Situational modifiers", "Disable required modifier IDs", "Override reason"]) {
    assert.match(html, new RegExp(control));
  }
  for (const control of ["Acting stat", "Initiator stat", "Opposition stat"]) assert.match(html, new RegExp(control));
  assert.match(app, /providerId === "quarrel\.opposed" && targetQuery\.mode === "chosenActors"/);
  assert.match(app, /targetQuery\.actorUuids.*filter/s);
  assert.match(html, /Luck is read-only/);
  assert.doesNotMatch(html, /Edit JSON|generic Undo/i);
});

test("Hub presentation is scoped, responsive, resizable, pinnable, and compact", async () => {
  const [css, app] = await Promise.all([
    Promise.all([
      source("styles/components/legacy.css"),
      source("styles/components/foundation.css"),
    ]).then((parts) => parts.join("\n")),
    source("src/gm-hub-app.ts"),
  ]);
  assert.match(css, /\.witch-iron-gm-hub/);
  assert.match(css, /@container wi-gm-hub \(max-width: 699px\)/);
  assert.match(css, /\.gm-hub-compact/);
  assert.match(app, /resizable: true/);
  assert.match(app, /gm-hub-pinned/);
  assert.match(app, /select\[name="providerId"\].*addEventListener\("change"/s);
  assert.match(app, /window\.innerWidth/);
  assert.match(app, /scope: "client"/);
  assert.match(app, /measureActiveHarmStageHeight/);
  assert.match(app, /scrollHeight/);
  assert.match(app, /element\.style\.minHeight[\s\S]*\["task", "targets"\]\.includes/);
});

test("the launcher and application both deny non-GMs", async () => {
  const app = await source("src/gm-hub-app.ts");
  assert.match(app, /if \(!game\.user\.isGM\) return/);
  assert.match(app, /available only to Foundry GMs/);
  assert.match(app, /getSceneControlButtons/);
});
