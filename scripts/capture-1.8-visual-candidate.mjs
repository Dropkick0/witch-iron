import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FoundryClientSession, launchFoundryBrowser } from "./lib/foundry-client-session.mjs";
import { auditVisualCandidate, WORLD_SURFACE_IDS } from "./visual-candidate-audit.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RUN_ID = `wi-180-visual-${Date.now()}-${randomUUID().slice(0, 8)}`;
const OUTPUT = path.resolve(process.env.WI_VISUAL_CANDIDATE_DIR ?? path.join(ROOT, "..", `Witch-Iron-1.8.0-Visual-Candidate-${RUN_ID}`));
const BASE_URL = process.env.FOUNDRY_URL ?? "http://127.0.0.1:30000";
const BROWSER = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const VIEWPORTS = Object.freeze({
  small: Object.freeze({ width: 1024, height: 768 }),
  default: Object.freeze({ width: 1440, height: 900 }),
  expanded: Object.freeze({ width: 1920, height: 1080 }),
});
const THEMES = Object.freeze(["witch-iron", "neutral-proof"]);
const SURFACES = Object.freeze([
  Object.freeze({ id: "campaign-clock", role: "gm", selector: '[data-wi-surface="campaign-clock"]:visible', state: "precise-clock-with-checkpoint" }),
  Object.freeze({ id: "advance-time-dialog", role: "gm", selector: '[data-wi-surface="advance-time-dialog"]:visible', state: "prepared-advance" }),
  Object.freeze({ id: "actor-needs", role: "player", selector: '[data-wi-surface="actor-needs"]:visible', state: "rated-needs" }),
  Object.freeze({ id: "travel-planner", role: "gm", selector: '[data-wi-surface="travel-planner"]:visible', state: "planned-journey" }),
  Object.freeze({ id: "travel-encounter-card", role: "gm", selector: '[data-wi-surface="travel-encounter-card"]:visible', state: "journey-created", chat: true }),
  Object.freeze({ id: "terrain-challenge", role: "gm", selector: '[data-wi-surface="terrain-challenge"]:visible', state: "canonical-minor-challenge" }),
  Object.freeze({ id: "storm-card", role: "gm", selector: '[data-wi-surface="storm-card"]:visible', state: "active-blue-wind", chat: true }),
  Object.freeze({ id: "season-dashboard", role: "gm", selector: '[data-wi-surface="season-dashboard"]:visible', state: "open-season-ledger" }),
  Object.freeze({ id: "seasonal-event-card", role: "gm", selector: '[data-wi-surface="seasonal-event-card"]:visible', state: "persisted-seasonal-event", chat: true }),
  Object.freeze({ id: "gm-hub-world", role: "gm", selector: '.gm-hub-shell[data-wi-surface="gm-hub-world"]:visible', state: "world-stage" }),
]);

assert(JSON.stringify(SURFACES.map((entry) => entry.id)) === JSON.stringify(WORLD_SURFACE_IDS), "Capture surfaces do not match the visual-audit contract.");
const commitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
await rm(OUTPUT, { recursive: true, force: true });
await mkdir(path.join(OUTPUT, "screenshots"), { recursive: true });
await mkdir(path.join(OUTPUT, "review"), { recursive: true });

const browser = await launchFoundryBrowser(BROWSER);
const gm = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: process.env.FOUNDRY_GM ?? "Gamemaster", password: process.env.FOUNDRY_GM_PASSWORD ?? "", role: "gm", expectedSystemVersion: "1.8.0" });
const player = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: process.env.FOUNDRY_PLAYER ?? "Player2", password: process.env.FOUNDRY_PLAYER_PASSWORD ?? "", role: "player", expectedSystemVersion: "1.8.0" });
const screenshots = [];
const runtimeSelectors = new Map();
let fixture;
let failure;

try {
  await Promise.all([gm.join(VIEWPORTS.default), player.join(VIEWPORTS.default)]);
  fixture = await prepareFixture(gm.page);
  await player.page.waitForFunction((actorUuid) => game.actors.get(actorUuid.split(".").at(-1))?.system?.survival?.revision >= 0, fixture.actorUuid);
  for (const surface of SURFACES) {
    await openSurface(surface, fixture);
    await captureSurface(surface);
  }
  const gmInventory = await gm.inventory();
  const playerInventory = await player.inventory();
  const manifest = {
    schemaVersion: 2,
    runId: RUN_ID,
    generatedAt: new Date().toISOString(),
    sourceRevision: commitSha,
    capture: {
      foundryVersion: `${String(gmInventory.foundryVersion).split(".")[0]} build ${gmInventory.foundryBuild}`,
      systemVersion: gmInventory.systemVersion,
      browserZoom: "100%",
      devicePixelRatio: 1,
      clients: { gm: gmInventory, player: playerInventory },
      fixture: { actorUuid: fixture.actorUuid, tokenUuid: fixture.tokenUuid, messageIds: fixture.messageIds },
    },
    surfaces: SURFACES.map(({ id, role, state }) => ({ id, role, state })),
    triads: SURFACES.flatMap((surface) => THEMES.map((themeId) => ({ surfaceId: surface.id, themeId, complete: true, variants: Object.keys(VIEWPORTS) }))),
    screenshots,
    neutralProofs: [],
    reviewNotes: [
      "All workflow surfaces are real 1.8.0 renderers backed by temporary command-created World state.",
      "The exact pre-capture campaign state, Actor survival state, controlled Tokens, messages, themes, and open applications are restored during cleanup.",
      "Primary captures are full viewport at 100% zoom and DPR 1; review crops are taken from the exact data-wi-surface element.",
    ],
  };
  await writeFile(path.join(OUTPUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const audit = await auditVisualCandidate(OUTPUT);
  assert(audit.ok, `Visual candidate audit failed:\n${audit.failures.join("\n")}`);
  await writeFile(path.join(OUTPUT, "review-notes.md"), reviewNotes(manifest), "utf8");
  const witchIronErrors = [...gm.consoleIssues, ...player.consoleIssues].filter((issue) => issue.type !== "warning" && /witch[ -]iron|systems\/witch-iron/iu.test(issue.text));
  assert(witchIronErrors.length === 0, `Witch Iron console errors: ${JSON.stringify(witchIronErrors)}`);
} catch (error) {
  failure = error;
} finally {
  if (fixture && !gm.page.isClosed()) await cleanupFixture(gm.page).catch((error) => { failure ??= error; });
  await Promise.allSettled([gm.close(), player.close()]);
  await browser.close();
}

if (failure) throw failure;
const zip = `${OUTPUT}.zip`;
execFileSync("powershell.exe", ["-NoProfile", "-Command", `Compress-Archive -Path '${OUTPUT.replaceAll("'", "''")}\\*' -DestinationPath '${zip.replaceAll("'", "''")}' -Force`], { stdio: "inherit" });
const zipBytes = await readFile(zip);
console.log(JSON.stringify({ ok: true, output: OUTPUT, zip, zipSha256: createHash("sha256").update(zipBytes).digest("hex"), screenshots: screenshots.length, reviewCrops: screenshots.length }, null, 2));

async function prepareFixture(page) {
  return page.evaluate(async (runId) => {
    const clone = (value) => foundry.utils.deepClone(value);
    const rawCampaign = clone(game.settings.get("witch-iron", "campaignState"));
    const playerUser = game.users.find((user) => user.name === "Player2");
    const actor = playerUser?.character?.type === "descendant"
      ? playerUser.character
      : game.actors.find((entry) => entry.type === "descendant" && entry.testUserPermission?.(playerUser, "OWNER") === true);
    const scene = canvas.scene;
    if (!playerUser || !actor || !scene) throw new Error("The 1.8 visual fixture requires Player2, an owned Descendant, and an active Scene.");
    let token = scene.tokens.find((entry) => entry.actor?.uuid === actor.uuid);
    let createdTokenId;
    if (!token) {
      const [created] = await scene.createEmbeddedDocuments("Token", [{ name: "World Traveler (QA)", actorId: actor.id, actorLink: true, x: scene.dimensions.sceneX + canvas.grid.size, y: scene.dimensions.sceneY + canvas.grid.size, hidden: false }]);
      token = created; createdTokenId = created.id;
    }
    const priorControlled = canvas.tokens.controlled.map((entry) => entry.document.uuid);
    const priorSurvival = clone(actor.system.survival);
    const priorMessageIds = game.messages.contents.map((message) => message.id);
    const priorTheme = game.settings.get("witch-iron", "uiTheme");
    globalThis.__wi180VisualSnapshot = { rawCampaign, actorUuid: actor.uuid, priorSurvival, priorMessageIds, priorControlled, priorTheme, createdTokenId, sceneUuid: scene.uuid };

    const campaign = clone(rawCampaign);
    campaign.phase = "activeAdventure"; campaign.needsConfiguration = false;
    campaign.travelWorkflows = []; campaign.terrainWorkflows = []; campaign.activeStorms = []; campaign.seasonLedger = undefined; campaign.seasonHistory = [];
    campaign.events = []; campaign.receipts = [];
    campaign.worldTime ??= game.witchIron.api.worldTime.getState();
    campaign.worldTime = clone(campaign.worldTime);
    campaign.worldTime.instant = { ...campaign.worldTime.instant, precision: "minute", totalSeconds: 32_486_400, year: 1, season: "spring", monthOfSeason: 2, weekOfMonth: 2, dayOfWeek: 6, secondOfDay: 0 };
    campaign.worldTime.transactions = []; campaign.worldTime.events = []; campaign.worldTime.receipts = [];
    campaign.year = 1; campaign.season = "spring"; campaign.revision = Number(campaign.revision ?? 0) + 1;
    await game.settings.set("witch-iron", "campaignState", campaign);

    const survival = clone(actor.system.survival);
    survival.actorUuid = actor.uuid; survival.anchoredAt = campaign.worldTime.instant.totalSeconds; survival.revision = Number(survival.revision ?? 0) + 1;
    survival.needs.food = { ...survival.needs.food, trackingMode: "active", currentStage: 1, deprivationStartedAt: campaign.worldTime.instant.totalSeconds - 86_400, appliedStageIds: ["food.minor.hungry"], sourceMode: "worldTime" };
    survival.needs.water = { ...survival.needs.water, trackingMode: "active", currentStage: 2, deprivationStartedAt: campaign.worldTime.instant.totalSeconds - 172_800, appliedStageIds: ["water.minor.thirsty", "water.moderate.parched"], sourceMode: "worldTime" };
    survival.needs.sleep = { ...survival.needs.sleep, trackingMode: "active", currentStage: 1, deprivationStartedAt: campaign.worldTime.instant.totalSeconds - 86_400, appliedStageIds: ["sleep.minor.tired"], sourceMode: "worldTime" };
    await actor.update({ "system.survival": survival });
    token.object?.control({ releaseOthers: true });

    const execute = async (command) => {
      const result = await game.witchIron.api.commands.execute(command);
      if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
      return result;
    };
    let state = game.witchIron.api.campaign.getState();
    await execute({ type: "travel.create", schemaVersion: 1, commandId: `${runId}-travel`, expectedRevision: state.revision, modeId: "on-foot", bandId: "days", lengthCount: 2, destination: "Saint’s Ford", tokenUuids: [token.uuid], representedOwnerUserIds: { [token.uuid]: playerUser.id }, seasonalEncounterDelta: 1 });
    state = game.witchIron.api.campaign.getState();
    await execute({ type: "terrain.challenge.start", schemaVersion: 1, commandId: `${runId}-terrain`, expectedRevision: state.revision, terrainId: "bygorr-forests", challengeId: "bygorr-forests.minor", sceneLabel: scene.name, participantTokenUuids: [token.uuid], representedOwnerUserIds: { [token.uuid]: playerUser.id }, groupMode: "oneForGroup", checkerTokenUuid: token.uuid, methods: [], exposedTargetUuids: [] });
    state = game.witchIron.api.campaign.getState();
    await execute({ type: "storm.create", schemaVersion: 1, commandId: `${runId}-storm`, expectedRevision: state.revision, canonicalId: "blue-wind", sceneLabel: scene.name, participantTokenUuids: [token.uuid], durationKind: "hunting", durationAmount: 3, reason: "Visual certification fixture" });
    let ledger = game.witchIron.api.seasons.getLedger();
    await execute({ type: "season.event.choose", schemaVersion: 1, commandId: `${runId}-season`, expectedRevision: ledger?.revision ?? 0, eventId: "spring.2", reason: "Visual certification fixture" });
    state = game.witchIron.api.campaign.getState();
    await execute({ type: "campaign.time.prepareAdvance", schemaVersion: 1, commandId: `${runId}-time`, expectedRevision: state.revision, amount: 1, unit: "hour", publicNote: "Make camp and resolve the next checkpoint" });
    await new Promise((resolve) => setTimeout(resolve, 750));
    const createdMessages = () => game.messages.contents.filter((message) => !priorMessageIds.includes(message.id));
    const messageFor = (surface) => createdMessages().find((message) => message.content.includes(`data-wi-surface=\"${surface}\"`))?.id;
    const requiredCards = [
      ["travel-encounter-card", (event) => event.type.startsWith("travel.")],
      ["storm-card", (event) => event.type.startsWith("storm.")],
      ["seasonal-event-card", (event) => event.type.startsWith("season.")],
    ];
    const currentCampaign = game.witchIron.api.campaign.getState();
    for (const [surface, accepts] of requiredCards) {
      if (messageFor(surface)) continue;
      const event = [...currentCampaign.events].reverse().find(accepts);
      if (event) Hooks.callAll("witchIron.event", event);
    }
    await new Promise((resolve) => setTimeout(resolve, 750));
    const messageIds = { travel: messageFor("travel-encounter-card"), storm: messageFor("storm-card"), season: messageFor("seasonal-event-card") };
    if (!messageIds.travel || !messageIds.storm || !messageIds.season) throw new Error(`World ChatMessage fixture incomplete: ${JSON.stringify(messageIds)}`);
    return { actorUuid: actor.uuid, tokenUuid: token.uuid, messageIds };
  }, RUN_ID);
}

async function openSurface(surface, value) {
  const session = surface.role === "gm" ? gm : player;
  await closeCaptureApplications(session.page, surface.id);
  if (surface.id === "campaign-clock") {
    await session.page.evaluate(() => Hooks.callAll("witchIron.openCampaignClock"));
  } else if (surface.id === "advance-time-dialog") {
    await session.page.evaluate(() => Hooks.callAll("witchIron.openWorldSurface", "time"));
  } else if (surface.id === "actor-needs") {
    await session.page.evaluate(async (tokenUuid) => { const token = await fromUuid(tokenUuid); token?.object?.control({ releaseOthers: true }); Hooks.callAll("witchIron.openWorldSurface", "needs"); }, value.tokenUuid);
  } else if (surface.id === "travel-planner") {
    await session.page.evaluate(() => Hooks.callAll("witchIron.openWorldSurface", "travel"));
  } else if (surface.id === "terrain-challenge") {
    await session.page.evaluate(() => Hooks.callAll("witchIron.openWorldSurface", "terrain"));
  } else if (surface.id === "season-dashboard") {
    await session.page.evaluate(() => Hooks.callAll("witchIron.openWorldSurface", "season"));
  } else if (surface.id === "gm-hub-world") {
    await openGmHubWorld(session.page);
  } else if (surface.chat) {
    await session.showChat();
    const messageId = surface.id === "travel-encounter-card" ? value.messageIds.travel : surface.id === "storm-card" ? value.messageIds.storm : value.messageIds.season;
    runtimeSelectors.set(surface.id, `[data-message-id="${messageId}"] [data-wi-surface="${surface.id}"]:visible`);
  }
  await session.page.locator(runtimeSelectors.get(surface.id) ?? surface.selector).last().waitFor({ state: "visible", timeout: 10_000 });
}

async function captureSurface(surface) {
  const session = surface.role === "gm" ? gm : player;
  for (const themeId of THEMES) {
    await Promise.all([gm.setTheme(themeId), player.setTheme(themeId)]);
    for (const [variant, viewport] of Object.entries(VIEWPORTS)) {
      await Promise.all([gm.page.setViewportSize(viewport), player.page.setViewportSize(viewport)]);
      const selector = runtimeSelectors.get(surface.id) ?? surface.selector;
      const locator = session.page.locator(selector).last();
      await locator.waitFor({ state: "visible", timeout: 10_000 });
      await resizeAndCenter(session.page, selector, surface, variant);
      await locator.scrollIntoViewIfNeeded().catch(() => undefined);
      const identity = await locator.evaluate((element, expected) => {
        const actual = element.getAttribute("data-wi-surface");
        if (actual !== expected) throw new Error(`Expected ${expected}, captured ${actual ?? "none"}.`);
        const heading = element.querySelector("h1,h2,h3,h4,legend,header strong,.wi-eyebrow")?.textContent?.trim() ?? "";
        if (!heading) throw new Error(`${expected} has no identifying heading.`);
        const content = element.getBoundingClientRect(); const application = element.closest(".application")?.getBoundingClientRect() ?? content;
        const box = (value) => ({ x: value.x, y: value.y, width: value.width, height: value.height });
        const visible = (node) => {
          if (!(node instanceof HTMLElement) || !node.checkVisibility()) return false;
          const rect = node.getBoundingClientRect();
          return rect.right > content.left && rect.left < content.right && rect.bottom > content.top && rect.top < content.bottom;
        };
        const text = element.textContent?.replace(/\s+/g, " ").trim() ?? "";
        const rawImplementationTokens = ["awaitingInput", "awaitingMethods", "roadTravelLengthSteps", "riverEncounterChecks"].filter((token) => text.includes(token));
        const primaryActions = [...element.querySelectorAll(".wi-primary-action")].filter(visible);
        const unexplainedDisabledPrimaries = primaryActions.filter((button) => button.hasAttribute("disabled") && !button.closest("footer")?.querySelector(".wi-validation-hint"));
        const controls = [...element.querySelectorAll("button,input,select,textarea")].filter(visible);
        const clippedControls = controls.filter((control) => {
          const rect = control.getBoundingClientRect();
          const escapes = rect.left < content.left - 1 || rect.right > content.right + 1 || rect.top < content.top - 1 || rect.bottom > content.bottom + 1;
          if (!escapes) return false;
          for (let ancestor = control.parentElement; ancestor; ancestor = ancestor.parentElement) {
            const style = getComputedStyle(ancestor);
            const clips = /(auto|scroll|hidden|clip)/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`);
            const overflows = ancestor.scrollHeight > ancestor.clientHeight + 1 || ancestor.scrollWidth > ancestor.clientWidth + 1;
            if (clips && overflows) return false;
            if (ancestor === element) break;
          }
          return true;
        }).length;
        const editableDerivedInputs = [...element.querySelectorAll('input[name="bandId"],input[name="lengthCount"],input[name="encounterCount"],input[name="rationUnits"],select[name="bandId"]')].filter(visible).length;
        return { actual, heading, content: box(content), application: box(application), audit: { rawImplementationTokens, primaryActionCount: primaryActions.length, unexplainedDisabledPrimaries: unexplainedDisabledPrimaries.length, clippedControls, editableDerivedInputs, horizontalOverflow: element.scrollWidth > element.clientWidth + 1, hasTargets: Boolean(element.querySelector(".wi-target-chips")), hasPreview: Boolean(element.querySelector(".wi-preview-card")), hasNextStep: Boolean(element.querySelector(".wi-next-step")) } };
      }, surface.id);
      const base = `${surface.id}--${themeId}--${variant}.png`;
      const fullPath = path.join(OUTPUT, "screenshots", base); const reviewPath = path.join(OUTPUT, "review", base);
      await session.page.screenshot({ path: fullPath });
      const reviewBox = await locator.boundingBox();
      assert(reviewBox && reviewBox.width > 0 && reviewBox.height > 0, `${surface.id} has no review crop box.`);
      await session.page.screenshot({ path: reviewPath, clip: clampClip(reviewBox, viewport) });
      const bytes = await readFile(fullPath); const reviewBytes = await readFile(reviewPath); const reviewDimensions = pngDimensions(reviewBytes);
      screenshots.push({ surfaceId: surface.id, themeId, variant, viewport, width: viewport.width, height: viewport.height, browserZoom: "100%", devicePixelRatio: 1,
        applicationContentBox: identity.content, applicationBoundingBox: identity.application, reviewSurfaceId: identity.actual, reviewHeading: identity.heading, uiAudit: identity.audit,
        role: surface.role, state: surface.state, disclosureLevel: "normal", sourceRevision: commitSha,
        relativePath: `screenshots/${base}`, reviewRelativePath: `review/${base}`, reviewWidth: reviewDimensions.width, reviewHeight: reviewDimensions.height,
        reviewBytes: reviewBytes.byteLength, reviewSha256: createHash("sha256").update(reviewBytes).digest("hex"), bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
}

async function resizeAndCenter(page, selector, surface, variant) {
  await page.evaluate(({ rawSelector, surfaceId, variantId }) => {
    const target = document.querySelector(rawSelector.replace(":visible", "")); const app = target?.closest(".application");
    if (!app) return;
    const viewport = { width: innerWidth, height: innerHeight };
    const widths = surfaceId === "campaign-clock" ? { small: 420, default: 560, expanded: 760 } : surfaceId === "gm-hub-world" ? { small: 720, default: 960, expanded: 1200 } : { small: 560, default: 720, expanded: 1040 };
    const heights = surfaceId === "campaign-clock" ? { small: 150, default: 170, expanded: 190 } : { small: 650, default: 700, expanded: 800 };
    const width = Math.min(widths[variantId], viewport.width - 24); const height = Math.min(heights[variantId], viewport.height - 32);
    app.style.width = `${width}px`; app.style.height = `${height}px`; app.style.left = `${Math.max(8, (viewport.width - width) / 2)}px`; app.style.top = `${Math.max(8, (viewport.height - height) / 2)}px`;
    app.dispatchEvent(new Event("resize"));
  }, { rawSelector: selector, surfaceId: surface.id, variantId: variant });
}

async function openGmHubWorld(page) {
  let hub = page.locator(".gm-hub-shell:visible");
  if (!await hub.count()) {
    await page.evaluate(() => {
      const controls = ui.controls.controls; const group = controls?.find?.((entry) => entry.name === "tokens") ?? controls?.tokens ?? controls?.token;
      const candidate = group?.tools?.find?.((entry) => entry.name === "gmOperationsHub") ?? group?.tools?.gmOperationsHub;
      if (!candidate?.onChange) throw new Error("GM Operations Hub control unavailable."); candidate.onChange(true);
    });
    hub = page.locator(".gm-hub-shell:visible"); await hub.waitFor({ state: "visible" });
  }
  const world = hub.locator('[data-action="selectTab"][data-tab="world"]'); await world.click();
  await page.locator('.gm-hub-shell[data-wi-surface="gm-hub-world"]:visible').waitFor({ state: "visible" });
}

async function closeCaptureApplications(page, keep) {
  if (["campaign-clock", "gm-hub-world"].includes(keep)) return;
  await page.evaluate(async () => {
    const ids = ["witch-iron-gm-operations-hub", "witch-iron-world-time", "witch-iron-world-needs", "witch-iron-world-travel", "witch-iron-world-terrain", "witch-iron-world-storm", "witch-iron-world-season"];
    for (const id of ids) await foundry.applications.instances?.get?.(id)?.close?.();
  });
}

async function cleanupFixture(page) {
  await page.evaluate(async () => {
    const snapshot = globalThis.__wi180VisualSnapshot; if (!snapshot) return;
    await game.settings.set("witch-iron", "campaignState", snapshot.rawCampaign);
    const actor = await fromUuid(snapshot.actorUuid); if (actor) await actor.update({ "system.survival": snapshot.priorSurvival });
    const newMessageIds = game.messages.contents.filter((message) => !snapshot.priorMessageIds.includes(message.id)).map((message) => message.id);
    if (newMessageIds.length) await ChatMessage.deleteDocuments(newMessageIds);
    const scene = await fromUuid(snapshot.sceneUuid); if (snapshot.createdTokenId && scene?.tokens.get(snapshot.createdTokenId)) await scene.deleteEmbeddedDocuments("Token", [snapshot.createdTokenId]);
    canvas.tokens.releaseAll();
    for (const uuid of snapshot.priorControlled) (await fromUuid(uuid))?.object?.control({ releaseOthers: false });
    await game.settings.set("witch-iron", "uiTheme", snapshot.priorTheme);
    delete globalThis.__wi180VisualSnapshot;
  });
}

function reviewNotes(manifest) {
  return `# Witch Iron 1.8.0 visual candidate\n\n- Run: ${manifest.runId}\n- Source revision: ${manifest.sourceRevision}\n- Foundry: ${manifest.capture.foundryVersion}\n- System: ${manifest.capture.systemVersion}\n- Primary screenshots: ${manifest.screenshots.length}\n- Exact-element review crops: ${manifest.screenshots.length}\n- Themes: Witch Iron and Neutral Proof\n- Variants: compact 1024×768, default 1440×900, expanded 1920×1080\n- Zoom: 100%\n- DPR: 1\n\nEach surface is a real renderer backed by temporary command-created state. The test world is restored after capture.\n`;
}
function clampClip(box, viewport) { const x = Math.max(0, box.x); const y = Math.max(0, box.y); return { x, y, width: Math.min(box.width, viewport.width - x), height: Math.min(box.height, viewport.height - y) }; }
function pngDimensions(bytes) { assert(bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a", "Capture is not PNG."); return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }; }
function assert(condition, message) { if (!condition) throw new Error(message); }
