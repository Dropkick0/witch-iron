import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FoundryClientSession, launchFoundryBrowser } from "./lib/foundry-client-session.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RUN_ID = `wi-190-token-casting-dock-${Date.now()}-${randomUUID().slice(0, 8)}`;
const OUTPUT = path.resolve(process.env.WI_TOKEN_CASTING_DOCK_DIR ?? path.join(ROOT, "..", `Witch-Iron-1.9.0-Token-Casting-Dock-${RUN_ID}`));
const BASE_URL = process.env.FOUNDRY_URL ?? "http://127.0.0.1:30000";
const BROWSER = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const VIEWPORTS = Object.freeze({ compact: Object.freeze({ width: 1024, height: 768 }), default: Object.freeze({ width: 1440, height: 900 }), expanded: Object.freeze({ width: 1920, height: 1080 }) });
const THEMES = Object.freeze(["witch-iron", "neutral-proof"]);
const STATES = Object.freeze(["initial", "in-progress", "terminal"]);
const expectedButtons = Object.freeze({
  initial: Object.freeze(["Roll Casting Check", "Cancel Cast"]),
  "in-progress": Object.freeze(["Channel", "Continue Casting", "Cancel Cast"]),
  terminal: Object.freeze([]),
});
const commitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();

await rm(OUTPUT, { recursive: true, force: true });
await mkdir(path.join(OUTPUT, "screenshots"), { recursive: true });
await mkdir(path.join(OUTPUT, "dock-crops"), { recursive: true });
await mkdir(path.join(OUTPUT, "token-switch-proof"), { recursive: true });

const browser = await launchFoundryBrowser(BROWSER);
const gm = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: process.env.FOUNDRY_GM ?? "Gamemaster", password: process.env.FOUNDRY_GM_PASSWORD ?? "", role: "gm", expectedSystemVersion: "1.9.0" });
const player = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: process.env.FOUNDRY_PLAYER ?? "Player2", password: process.env.FOUNDRY_PLAYER_PASSWORD ?? "", role: "player", expectedSystemVersion: "1.9.0" });
const screenshots = [];
const switchProof = [];
let fixture;
let clientPrior;
let failure;

try {
  await gm.join(VIEWPORTS.default);
  fixture = await prepareFixture(gm.page);
  await player.join(VIEWPORTS.default);
  clientPrior = await snapshotClient(player.page);
  await configureDockClient(player.page);

  for (const state of STATES) {
    await selectFixtureToken(player.page, fixture.tokens[state].uuid);
    for (const themeId of THEMES) {
      await player.setTheme(themeId);
      for (const [variant, viewport] of Object.entries(VIEWPORTS)) {
        await player.page.setViewportSize(viewport);
        await openCastingDrawer(player.page, state);
        screenshots.push(await captureState({ state, themeId, variant, viewport }));
      }
    }
  }

  await player.setTheme("witch-iron");
  await player.page.setViewportSize(VIEWPORTS.default);
  for (const state of ["initial", "in-progress"]) {
    await selectFixtureToken(player.page, fixture.tokens[state].uuid);
    await openCastingDrawer(player.page, state);
    switchProof.push(await captureSwitchState(state));
  }
  assert(switchProof[0].actorUuid === switchProof[1].actorUuid, "Token-switch proof must use one Actor.");
  assert(switchProof[0].tokenUuid !== switchProof[1].tokenUuid, "Token-switch proof must use two distinct Tokens.");
  assert(switchProof[0].castingInstanceId !== switchProof[1].castingInstanceId, "Same-Actor Tokens must have independent Casting identities.");
  assert(switchProof[0].progress !== switchProof[1].progress, "Same-Actor Tokens must retain independent progress.");

  const preReload = await parityFingerprint(player.page, fixture.tokens.terminal.uuid, "player");
  await Promise.all([gm.reload(), player.reload()]);
  await configureDockClient(gm.page);
  await configureDockClient(player.page);
  const [gmParity, playerParity] = await Promise.all([
    parityFingerprint(gm.page, fixture.tokens.terminal.uuid, "gm"),
    parityFingerprint(player.page, fixture.tokens.terminal.uuid, "player"),
  ]);
  assert(JSON.stringify(gmParity.state) === JSON.stringify(playerParity.state), "GM and Player2 terminal dock state diverged after reload.");
  assert(JSON.stringify(preReload.state) === JSON.stringify(playerParity.state), "Player2 terminal dock state changed after reload.");

  const hashes = new Set(screenshots.map((entry) => entry.sha256));
  assert(screenshots.length === 18, `Expected 18 primary screenshots, received ${screenshots.length}.`);
  assert(hashes.size === 18, `Expected 18 unique primary screenshots, received ${hashes.size}.`);
  const cropHashes = new Set(screenshots.map((entry) => entry.dockCropSha256));
  assert(screenshots.every((entry) => /^[a-f0-9]{64}$/u.test(entry.dockCropSha256)), "Every exact-dock crop must carry its own SHA-256.");

  const [gmInventory, playerInventory] = await Promise.all([gm.inventory(), player.inventory()]);
  const manifest = {
    schemaVersion: 1,
    runId: RUN_ID,
    generatedAt: new Date().toISOString(),
    sourceRevision: commitSha,
    capture: {
      foundryVersion: `${String(gmInventory.foundryVersion).split(".")[0]} build ${gmInventory.foundryBuild}`,
      systemVersion: gmInventory.systemVersion,
      browserZoom: "100%",
      devicePixelRatio: 1,
      clients: { gm: gmInventory, player: playerInventory },
      fixture: { actorName: fixture.actorName, actorUuid: fixture.actorUuid, tokens: fixture.tokens },
    },
    matrix: { states: STATES, themes: THEMES, viewports: VIEWPORTS, expectedPrimaryScreenshots: 18 },
    screenshots,
    tokenSwitchProof: switchProof,
    reloadParity: { before: preReload, gm: gmParity, player: playerParity, exact: true },
    audit: {
      primaryCount: screenshots.length,
      uniquePrimaryHashes: hashes.size,
      exactDockCropCount: screenshots.length,
      uniqueDockCropHashes: cropHashes.size,
      identicalThemePairs: cropHashes.size === 9,
      clippingFailures: screenshots.filter((entry) => entry.uiAudit.clippedControls).length,
      overflowFailures: screenshots.filter((entry) => entry.uiAudit.horizontalOverflow).length,
      duplicateControlFailures: screenshots.filter((entry) => entry.uiAudit.duplicateControls).length,
      identifierLeaks: screenshots.flatMap((entry) => entry.uiAudit.identifierLeaks),
      wrongTokenFailures: screenshots.filter((entry) => entry.uiAudit.wrongTokenState).length,
      terminalControlFailures: screenshots.filter((entry) => entry.state === "terminal" && entry.uiAudit.castingButtons.length).length,
    },
  };
  assert(manifest.audit.identicalThemePairs, "The shared neutral dock shell unexpectedly diverged between themes.");
  assert(manifest.audit.clippingFailures === 0, "One or more dock controls were clipped.");
  assert(manifest.audit.overflowFailures === 0, "One or more dock states overflowed horizontally.");
  assert(manifest.audit.duplicateControlFailures === 0, "Duplicate dock controls were detected.");
  assert(manifest.audit.identifierLeaks.length === 0, `Visible implementation identifiers were detected: ${manifest.audit.identifierLeaks.join(", ")}`);
  assert(manifest.audit.wrongTokenFailures === 0, "A dock displayed the wrong Token's Casting state.");
  assert(manifest.audit.terminalControlFailures === 0, "A terminal Casting retained Casting progress controls.");
  await writeFile(path.join(OUTPUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  await writeFile(path.join(OUTPUT, "review-guide.md"), reviewGuide(manifest), "utf8");
  const consoleErrors = [...gm.consoleIssues, ...player.consoleIssues].filter((issue) => issue.type !== "warning" && /witch[ -]iron|systems\/witch-iron/iu.test(issue.text));
  assert(consoleErrors.length === 0, `Witch Iron console errors: ${JSON.stringify(consoleErrors)}`);
} catch (error) {
  failure = error;
} finally {
  if (player.page && !player.page.isClosed() && clientPrior) await restoreClient(player.page, clientPrior).catch((error) => { failure ??= error; });
  if (gm.page && !gm.page.isClosed() && fixture) await cleanupFixture(gm.page, fixture).catch((error) => { failure ??= error; });
  await player.close();
  await gm.close();
  await browser.close();
}

if (failure) throw failure;
const zip = `${OUTPUT}.zip`;
execFileSync("powershell.exe", ["-NoProfile", "-Command", `Compress-Archive -Path '${OUTPUT.replaceAll("'", "''")}\\*' -DestinationPath '${zip.replaceAll("'", "''")}' -Force`], { stdio: "inherit" });
const zipBytes = await readFile(zip);
console.log(JSON.stringify({ ok: true, output: OUTPUT, zip, zipSha256: sha(zipBytes), primaryScreenshots: screenshots.length, exactDockCrops: screenshots.length, tokenSwitchProofCrops: switchProof.length }, null, 2));

async function prepareFixture(page) {
  return page.evaluate(async (runId) => {
    const player = game.users.find((entry) => entry.name === "Player2");
    const actor = player?.character?.documentName === "Actor" ? player.character : game.actors.find((entry) => entry.type === "descendant" && entry.testUserPermission?.(player, "OWNER"));
    const scene = canvas.scene;
    if (!player || !actor || !scene) throw new Error("The focused dock fixture requires Player2's owned Descendant and an active Scene.");
    const prior = {
      gmControlled: canvas.tokens.controlled.map((entry) => entry.document.uuid),
      gmTargets: [...game.user.targets].map((entry) => entry.document.uuid),
      messageIds: game.messages.contents.map((entry) => entry.id),
      theme: game.settings.get("witch-iron", "uiTheme"),
      minimized: game.settings.get("witch-iron", "combatHudMinimized"),
      lastToken: game.settings.get("witch-iron", "combatHudLastToken"),
    };
    const baseX = Number(scene.dimensions.sceneX) + canvas.grid.size * 2;
    const baseY = Number(scene.dimensions.sceneY) + canvas.grid.size * 2;
    const tokenData = [
      { key: "initial", name: "North Aether Adept", x: baseX, y: baseY },
      { key: "in-progress", name: "South Aether Adept", x: baseX + canvas.grid.size * 2, y: baseY },
      { key: "terminal", name: "West Aether Adept", x: baseX + canvas.grid.size * 4, y: baseY },
    ];
    const created = await scene.createEmbeddedDocuments("Token", tokenData.map((entry) => ({ name: entry.name, actorId: actor.id, actorLink: true, x: entry.x, y: entry.y, hidden: false })));
    const tokens = Object.fromEntries(created.map((token, index) => [tokenData[index].key, { uuid: token.uuid, id: token.id, name: token.name }]));
    const baseRecord = (state, status, accumulatedTotal, backlashSteps, revision) => ({
      schemaVersion: 1,
      workflowId: `${runId}-${state}`,
      revision,
      status,
      castingMode: "listedExtended",
      casterActorUuid: actor.uuid,
      casterTokenUuid: tokens[state].uuid,
      casterActorLabel: actor.name,
      casterTokenLabel: tokens[state].name,
      sourceItemUuid: `${actor.uuid}.Item.visual-casting-focus`,
      powerSnapshot: { schemaVersion: 1, registryVersion: "1.9.0", kind: "spell", canonicalId: "visual.focused.cast", configurationStatus: "configured", mechanicsSource: "canonicalRegistry", name: "Loathsome Squall", castingHits: 15, windId: "blue.crosswind", target: { kind: "narrative" }, range: { kind: "narrative" }, duration: { kind: "instant" }, effects: [], costs: [], surgeOrTrialIds: [], sourceText: "Focused visual evidence.", sourceCitation: "Focused visual evidence", sourceHash: "FOCUSEDVISUALEVIDENCE" },
      selectedPool: 3,
      castingHits: 15,
      accumulatedTotal,
      backlashSteps,
      rollReceipts: state === "initial" ? [] : [{ receiptId: `${runId}-${state}-roll`, rootFaces: [1, 2, 3], explodedFaces: [], hits: accumulatedTotal, backlashSteps }],
      branches: [],
      resolutionIds: [],
      receipts: [],
      events: [],
      createdByUserId: game.user.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const records = {
      initial: baseRecord("initial", "awaitingCastingRoll", 0, 0, 0),
      "in-progress": baseRecord("in-progress", "awaitingContinuation", 6, 1, 1),
      terminal: baseRecord("terminal", "completed", 18, 0, 3),
    };
    const messageIds = [];
    for (const state of ["initial", "in-progress", "terminal"]) {
      const message = await ChatMessage.create({ content: `<p>${tokens[state].name}: focused listed Casting fixture.</p>`, whisper: [game.user.id, player.id], flags: { witchIron: { castingWorkflow: records[state] } } });
      messageIds.push(message.id);
    }
    return { runId, actorUuid: actor.uuid, actorName: actor.name, sceneUuid: scene.uuid, tokenIds: created.map((entry) => entry.id), tokens, records, messageIds, prior };
  }, RUN_ID);
}

async function snapshotClient(page) {
  return page.evaluate(() => ({ theme: game.settings.get("witch-iron", "uiTheme"), minimized: game.settings.get("witch-iron", "combatHudMinimized"), lastToken: game.settings.get("witch-iron", "combatHudLastToken") }));
}

async function configureDockClient(page) {
  await page.evaluate(async () => {
    for (const app of foundry.applications.instances.values()) {
      const element = app.element;
      if (!element || element.matches?.("#witch-iron-combat-hud, #sidebar, #ui-right") || element.closest?.("#witch-iron-combat-hud, #sidebar, #ui-right")) continue;
      if (!element.classList?.contains("witch-iron") && !element.querySelector?.(".witch-iron, [data-wi-surface]")) continue;
      await app.close?.().catch?.(() => undefined);
    }
    await game.settings.set("witch-iron", "combatHudMinimized", false);
    await game.settings.set("witch-iron", "combatHudVisible", true);
  });
  await page.locator("#witch-iron-combat-hud .wi-action-dock").waitFor({ state: "visible", timeout: 15_000 });
}

async function selectFixtureToken(page, tokenUuid) {
  await page.evaluate(async (uuid) => {
    const token = await fromUuid(uuid);
    if (!token?.object) throw new Error(`Fixture Token unavailable: ${uuid}`);
    token.object.control({ releaseOthers: true });
  }, tokenUuid);
  await page.waitForFunction((uuid) => canvas.tokens.controlled.some((token) => token.document.uuid === uuid), tokenUuid);
}

async function openCastingDrawer(page, state) {
  const dock = page.locator("#witch-iron-combat-hud .wi-action-dock");
  await dock.waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForFunction((expected) => {
    const dock = document.querySelector("#witch-iron-combat-hud .wi-action-dock");
    if (!dock) return false;
    if (expected === "terminal") return Boolean(dock.querySelector("[data-casting-terminal]"));
    return Boolean(dock.querySelector(`[data-casting-instance-id*="${expected === "initial" ? "initial" : "in-progress"}"]`));
  }, state);
  if (await dock.getAttribute("data-active-drawer") !== "casting") await dock.locator('[data-dock-drawer][data-drawer="casting"]').click();
  await dock.locator('[data-drawer-panel="casting"]:not([hidden])').waitFor({ state: "visible" });
}

async function captureState({ state, themeId, variant, viewport }) {
  const page = player.page;
  const dock = page.locator("#witch-iron-combat-hud .wi-action-dock");
  const audit = await dock.evaluate((element, input) => {
    const visible = (node) => node instanceof HTMLElement && !node.hidden && getComputedStyle(node).display !== "none" && getComputedStyle(node).visibility !== "hidden";
    const buttons = [...element.querySelectorAll('[data-action="progressCasting"]')].filter(visible);
    const buttonLabels = buttons.map((entry) => entry.textContent?.replace(/\s+/g, " ").trim() ?? "");
    const expected = input.expected;
    const counts = new Map(buttonLabels.map((label) => [label, buttonLabels.filter((entry) => entry === label).length]));
    const dockRect = element.getBoundingClientRect();
    const clipped = buttons.some((button) => { const rect = button.getBoundingClientRect(); return rect.left < dockRect.left - 1 || rect.right > dockRect.right + 1 || rect.top < dockRect.top - 1 || rect.bottom > dockRect.bottom + 1; });
    const visibleText = element.innerText.replace(/\s+/g, " ").trim();
    const identifierLeaks = [];
    for (const pattern of [/\b(?:Actor|Scene|ChatMessage|Item)\.[A-Za-z0-9.]+\b/g, /\bwi-190-[A-Za-z0-9-]+\b/g, /\b(?:awaitingCastingRoll|awaitingContinuation|completed|listedExtended)\b/g, /visual\.focused\.cast/g]) for (const match of visibleText.matchAll(pattern)) identifierLeaks.push(match[0]);
    const selectedName = input.tokenName;
    const wrongNames = input.allTokenNames.filter((name) => name !== selectedName && visibleText.includes(name));
    const terminal = element.querySelector("[data-casting-terminal]");
    const active = element.querySelector(".wi-dock-active-castings article");
    const instance = (terminal ?? active)?.getAttribute("data-casting-instance-id") ?? "";
    const progressText = (terminal ?? active)?.querySelector(".wi-dock-active-castings__progress strong")?.textContent?.trim() ?? "";
    const statusText = terminal?.querySelector(".wi-chip")?.textContent?.trim() ?? active?.querySelector(".wi-dock-active-castings__progress small")?.textContent?.trim() ?? "";
    return {
      castingButtons: buttonLabels,
      duplicateControls: [...counts.values()].some((count) => count > 1) || buttonLabels.length !== expected.length || expected.some((label) => !buttonLabels.includes(label)),
      clippedControls: clipped,
      horizontalOverflow: element.scrollWidth > element.clientWidth + 1,
      identifierLeaks,
      wrongTokenState: wrongNames.length > 0 || !visibleText.includes(selectedName),
      selectedTokenLabel: selectedName,
      actorLabel: input.actorName,
      castingInstanceId: instance,
      progressText,
      statusText,
      terminalSummaryVisible: Boolean(terminal),
      dockBox: { x: dockRect.x, y: dockRect.y, width: dockRect.width, height: dockRect.height },
    };
  }, { expected: expectedButtons[state], tokenName: fixture.tokens[state].name, actorName: fixture.actorName, allTokenNames: Object.values(fixture.tokens).map((entry) => entry.name) });
  assert(!audit.duplicateControls, `${state}/${themeId}/${variant}: incorrect or duplicate controls: ${audit.castingButtons.join(", ")}`);
  assert(!audit.clippedControls, `${state}/${themeId}/${variant}: a Casting control is clipped.`);
  assert(!audit.horizontalOverflow, `${state}/${themeId}/${variant}: the dock overflows horizontally.`);
  assert(audit.identifierLeaks.length === 0, `${state}/${themeId}/${variant}: visible identifier leak: ${audit.identifierLeaks.join(", ")}`);
  assert(!audit.wrongTokenState, `${state}/${themeId}/${variant}: wrong Token state is visible.`);
  if (state === "terminal") assert(audit.terminalSummaryVisible && audit.statusText === "Casting Complete", `${state}/${themeId}/${variant}: terminal status is not explicit.`);
  const base = `${state}--${themeId}--${variant}.png`;
  const screenshotPath = path.join(OUTPUT, "screenshots", base);
  const cropPath = path.join(OUTPUT, "dock-crops", base);
  await page.screenshot({ path: screenshotPath });
  await dock.screenshot({ path: cropPath });
  const [bytes, cropBytes] = await Promise.all([readFile(screenshotPath), readFile(cropPath)]);
  const cropDimensions = pngDimensions(cropBytes);
  return { state, themeId, variant, viewport, width: viewport.width, height: viewport.height, browserZoom: "100%", devicePixelRatio: 1, role: "player", selectedToken: fixture.tokens[state], actorName: fixture.actorName, uiAudit: audit, relativePath: `screenshots/${base}`, bytes: bytes.byteLength, sha256: sha(bytes), dockCropRelativePath: `dock-crops/${base}`, dockCropWidth: cropDimensions.width, dockCropHeight: cropDimensions.height, dockCropBytes: cropBytes.byteLength, dockCropSha256: sha(cropBytes) };
}

async function captureSwitchState(state) {
  const dock = player.page.locator("#witch-iron-combat-hud .wi-action-dock");
  const value = await dock.evaluate((element) => {
    const row = element.querySelector(".wi-dock-active-castings article");
    return { castingInstanceId: row?.getAttribute("data-casting-instance-id") ?? "", progress: row?.querySelector(".wi-dock-active-castings__progress strong")?.textContent?.trim() ?? "", text: element.innerText.replace(/\s+/g, " ").trim() };
  });
  const token = fixture.tokens[state];
  assert(value.text.includes(token.name), `${state}: selected Token label is missing from switch proof.`);
  for (const other of Object.values(fixture.tokens)) if (other.uuid !== token.uuid) assert(!value.text.includes(other.name), `${state}: another Token's state leaked into switch proof.`);
  const base = `${state}--same-actor-token-switch.png`;
  const filePath = path.join(OUTPUT, "token-switch-proof", base);
  await dock.screenshot({ path: filePath });
  const bytes = await readFile(filePath);
  return { state, actorUuid: fixture.actorUuid, actorName: fixture.actorName, tokenUuid: token.uuid, tokenName: token.name, castingInstanceId: value.castingInstanceId, progress: value.progress, relativePath: `token-switch-proof/${base}`, width: pngDimensions(bytes).width, height: pngDimensions(bytes).height, bytes: bytes.byteLength, sha256: sha(bytes) };
}

async function parityFingerprint(page, tokenUuid, role) {
  await selectFixtureToken(page, tokenUuid);
  await openCastingDrawer(page, "terminal");
  const state = await page.locator("#witch-iron-combat-hud .wi-action-dock").evaluate((element) => {
    const terminal = element.querySelector("[data-casting-terminal]");
    return { tokenLabel: terminal?.querySelector(".wi-dock-active-castings__identity small")?.textContent?.trim() ?? "", powerName: terminal?.querySelector(".wi-dock-active-castings__identity strong")?.textContent?.trim() ?? "", progress: terminal?.querySelector(".wi-dock-active-castings__progress strong")?.textContent?.trim() ?? "", status: terminal?.querySelector(".wi-chip")?.textContent?.trim() ?? "", castingControlCount: element.querySelectorAll('[data-action="progressCasting"]').length };
  });
  assert(state.status === "Casting Complete" && state.castingControlCount === 0, `${role}: terminal reload state is invalid.`);
  return { role, tokenUuid, state };
}

async function restoreClient(page, prior) {
  await page.evaluate(async (value) => {
    canvas.tokens.releaseAll();
    await game.settings.set("witch-iron", "uiTheme", value.theme);
    await game.settings.set("witch-iron", "combatHudMinimized", value.minimized);
    await game.settings.set("witch-iron", "combatHudLastToken", value.lastToken);
  }, prior);
}

async function cleanupFixture(page, value) {
  await page.evaluate(async (fixtureValue) => {
    const scene = await fromUuid(fixtureValue.sceneUuid);
    const messageIds = fixtureValue.messageIds.filter((id) => game.messages.get(id));
    if (messageIds.length) await ChatMessage.deleteDocuments(messageIds);
    const tokenIds = fixtureValue.tokenIds.filter((id) => scene?.tokens.get(id));
    if (tokenIds.length) await scene.deleteEmbeddedDocuments("Token", tokenIds);
    canvas.tokens.releaseAll();
    for (const uuid of fixtureValue.prior.gmControlled) (await fromUuid(uuid))?.object?.control({ releaseOthers: false });
    for (const uuid of fixtureValue.prior.gmTargets) (await fromUuid(uuid))?.object?.setTarget(true, { releaseOthers: false, groupSelection: true });
    await game.settings.set("witch-iron", "uiTheme", fixtureValue.prior.theme);
    await game.settings.set("witch-iron", "combatHudMinimized", fixtureValue.prior.minimized);
    await game.settings.set("witch-iron", "combatHudLastToken", fixtureValue.prior.lastToken);
  }, value);
}

function reviewGuide(manifest) {
  return `# Witch Iron 1.9.0 Token-bound listed Casting dock\n\n- Run: ${manifest.runId}\n- Source revision: ${manifest.sourceRevision}\n- Foundry: ${manifest.capture.foundryVersion}\n- System: ${manifest.capture.systemVersion}\n- Primary screenshots: 18 (three states × two themes × three sizes)\n- Exact dock crops: 18, independently hashed\n- Same-Actor Token-switch crops: 2, independently hashed\n- Reload parity: exact between Gamemaster and Player2\n- Zoom: 100%\n- DPR: 1\n\nThe dock intentionally uses the shared neutral application shell. Its nine Witch Iron/Neutral crop pairs are pixel-identical; each file is retained and independently hashed while the complete viewport captures remain 18/18 unique.\n\n## Expected state controls\n\n- Initial: **Roll Casting Check**, **Cancel Cast**\n- In progress: accumulated Hits, **Continue Casting**, **Channel**, **Cancel Cast**\n- Terminal: **Casting Complete**, with no progress or cancellation controls\n\nThe manifest contains clipping, overflow, duplicate-control, visible-identifier, wrong-Token, terminal-control, and reload-parity assertions for every capture.\n`;
}

function sha(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
function pngDimensions(bytes) { assert(bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a", "Capture is not PNG."); return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }; }
function assert(condition, message) { if (!condition) throw new Error(message); }
