import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FoundryClientSession, launchFoundryBrowser } from "./lib/foundry-client-session.mjs";
import { auditVisualCandidate, CASTING_FOCUSED_CORRECTION_SURFACE_IDS, CASTING_SURFACE_IDS, findVisualImplementationLeaks } from "./visual-candidate-audit.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const FOCUSED_CORRECTION = process.env.WI_VISUAL_FOCUSED_CORRECTION === "1";
const RUN_ID = `wi-190-${FOCUSED_CORRECTION ? "focused-correction" : "visual"}-${Date.now()}-${randomUUID().slice(0, 8)}`;
const OUTPUT = path.resolve(process.env.WI_VISUAL_CANDIDATE_DIR ?? path.join(ROOT, "..", `Witch-Iron-1.9.0-${FOCUSED_CORRECTION ? "Focused-Correction" : "Visual-Candidate"}-${RUN_ID}`));
const BASE_URL = process.env.FOUNDRY_URL ?? "http://127.0.0.1:30000";
const BROWSER = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const VIEWPORTS = Object.freeze({ small: Object.freeze({ width: 1024, height: 768 }), default: Object.freeze({ width: 1440, height: 900 }), expanded: Object.freeze({ width: 1920, height: 1080 }) });
const THEMES = Object.freeze(["witch-iron", "neutral-proof"]);
const ALL_SURFACES = Object.freeze([
  { id: "spell-item-sheet", selector: '[data-wi-surface="spell-item-sheet"]:visible', state: "configured-listed-spell" },
  { id: "miracle-item-sheet", selector: '[data-wi-surface="miracle-item-sheet"]:visible', state: "configured-listed-miracle" },
  { id: "actor-casting-workspace", selector: '[data-wi-surface="actor-casting-workspace"]:visible', state: "ratings-powers-memorization-providers" },
  { id: "casting-workflow-dialog", selector: '[data-wi-surface="casting-workflow-dialog"]:visible', state: "prepared-targeted-cast" },
  { id: "chat-casting-extended", selector: '[data-wi-surface="chat-casting-extended"]:visible', state: "awaiting-continuation", chat: "extended" },
  { id: "chat-casting-backlash", selector: '[data-wi-surface="chat-casting-backlash"]:visible', state: "awaiting-backlash-choice", chat: "backlash" },
  { id: "chat-casting-gm-input", selector: '[data-wi-surface="chat-casting-gm-input"]:visible', state: "typed-gm-input", chat: "gmInput" },
  { id: "chat-casting-target-response", selector: '[data-wi-surface="chat-casting-target-response"]:visible', state: "target-response-barrier", chat: "response" },
  { id: "spontaneous-builder", selector: '[data-wi-surface="spontaneous-builder"]:visible', state: "intent-stage" },
  { id: "precedent-browser", selector: '[data-wi-surface="precedent-browser"]:visible', state: "approved-precedent-browser" },
  { id: "gm-hub-casting-inspection", selector: '[data-wi-surface="gm-hub-casting-inspection"]:visible', state: "workflow-inspection" },
  { id: "drawer-casting", selector: '[data-wi-surface="drawer-casting"]:visible', state: "persistent-dock-powers" },
].map(Object.freeze));
const SURFACES = Object.freeze(FOCUSED_CORRECTION ? ALL_SURFACES.filter((entry) => CASTING_FOCUSED_CORRECTION_SURFACE_IDS.includes(entry.id)) : ALL_SURFACES);

assert(JSON.stringify(SURFACES.map((entry) => entry.id)) === JSON.stringify(FOCUSED_CORRECTION ? CASTING_FOCUSED_CORRECTION_SURFACE_IDS : CASTING_SURFACE_IDS), "Capture surfaces do not match the 1.9 visual-audit contract.");
const commitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
await rm(OUTPUT, { recursive: true, force: true });
await mkdir(path.join(OUTPUT, "screenshots"), { recursive: true });
await mkdir(path.join(OUTPUT, "review"), { recursive: true });

const browser = await launchFoundryBrowser(BROWSER);
const gm = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: process.env.FOUNDRY_GM ?? "Gamemaster", password: process.env.FOUNDRY_GM_PASSWORD ?? "", role: "gm", expectedSystemVersion: "1.9.0" });
const screenshots = [];
const runtimeSelectors = new Map();
let fixture;
let failure;

try {
  await gm.join(VIEWPORTS.default);
  await ensureCastingStylesheet(gm.page);
  fixture = await prepareFixture(gm.page);
  for (const surface of SURFACES) {
    await openSurface(surface, fixture);
    await captureSurface(surface);
  }
  const inventory = await gm.inventory();
  const manifest = {
    schemaVersion: 2, runId: RUN_ID, generatedAt: new Date().toISOString(), sourceRevision: commitSha,
    capture: { foundryVersion: `${String(inventory.foundryVersion).split(".")[0]} build ${inventory.foundryBuild}`, systemVersion: inventory.systemVersion, focusedCorrection: FOCUSED_CORRECTION, browserZoom: "100%", devicePixelRatio: 1, clients: { gm: inventory }, fixture: { actorUuid: fixture.actorUuid, casterTokenUuid: fixture.casterTokenUuid, targetTokenUuid: fixture.targetTokenUuid, messageIds: fixture.messageIds } },
    surfaces: SURFACES.map(({ id, state }) => ({ id, role: "gm", state })),
    triads: SURFACES.flatMap((surface) => THEMES.map((themeId) => ({ surfaceId: surface.id, themeId, complete: true, variants: Object.keys(VIEWPORTS) }))),
    screenshots, neutralProofs: [],
    reviewNotes: [`All ${SURFACES.length} surfaces are production 1.9.0 renderers backed by temporary Actor, Item, Token, and command-created workflow state.`, "Primary captures are full viewport at 100% zoom and DPR 1; review crops contain the complete application window, including its action footer.", "Cleanup restores the Actor casting fields, control state, theme, messages, Items, and temporary Token."],
  };
  await writeFile(path.join(OUTPUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const audit = await auditVisualCandidate(OUTPUT);
  assert(audit.ok, `Visual candidate audit failed:\n${audit.failures.join("\n")}`);
  await writeFile(path.join(OUTPUT, "review-guide.md"), reviewGuide(manifest), "utf8");
  const errors = gm.consoleIssues.filter((issue) => issue.type !== "warning" && /witch[ -]iron|systems\/witch-iron/iu.test(issue.text));
  assert(errors.length === 0, `Witch Iron console errors: ${JSON.stringify(errors)}`);
} catch (error) {
  failure = error;
} finally {
  if (gm.page && !gm.page.isClosed()) await cleanupFixture(gm.page).catch((error) => { failure ??= error; });
  await gm.close();
  await browser.close();
}

async function ensureCastingStylesheet(page) {
  await page.evaluate(async () => {
    const suffix = "/systems/witch-iron/styles/components/casting.css";
    let link = [...document.querySelectorAll('link[rel="stylesheet"]')].find((entry) => new URL(entry.href, location.href).pathname.endsWith(suffix));
    if (!link) {
      link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `${suffix}?wi-visual-manifest-refresh=1`;
      document.head.append(link);
      await new Promise((resolve, reject) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", () => reject(new Error("The 1.9 Casting stylesheet could not be loaded.")), { once: true });
      });
    }
    const probe = document.createElement("article");
    probe.className = "wi-casting-card";
    probe.style.position = "fixed";
    probe.style.inset = "auto";
    probe.style.visibility = "hidden";
    document.body.append(probe);
    const loaded = getComputedStyle(probe).display === "grid";
    probe.remove();
    if (!loaded) throw new Error("The 1.9 Casting stylesheet is present but inactive.");
  });
}

if (failure) throw failure;
const zip = `${OUTPUT}.zip`;
execFileSync("powershell.exe", ["-NoProfile", "-Command", `Compress-Archive -Path '${OUTPUT.replaceAll("'", "''")}\\*' -DestinationPath '${zip.replaceAll("'", "''")}' -Force`], { stdio: "inherit" });
const zipBytes = await readFile(zip);
console.log(JSON.stringify({ ok: true, output: OUTPUT, zip, zipSha256: createHash("sha256").update(zipBytes).digest("hex"), screenshots: screenshots.length, reviewCrops: screenshots.length }, null, 2));

async function prepareFixture(page) {
  return page.evaluate(async (runId) => {
    const clone = (value) => structuredClone(value);
    const player = game.users.find((user) => user.name === "Player2");
    const actor = player?.character?.type === "descendant" ? player.character : game.actors.find((entry) => entry.type === "descendant");
    const scene = canvas.scene;
    if (!actor || !scene) throw new Error("The 1.9 visual fixture requires a Descendant and active Scene.");
    const interruptedMarker = (value) => typeof value === "string" && value.startsWith("wi-190-");
    const interruptedState = clone(actor.system.casting);
    const interruptedWorld = clone(game.settings.get("witch-iron", "castingWorldState"));
    const stalePrecedentIds = new Set((interruptedWorld.precedents ?? [])
      .filter((entry) => interruptedMarker(entry.power?.canonicalId) || entry.power?.sourceCitation === "Visual QA approved precedent")
      .map((entry) => entry.precedentId));
    if (stalePrecedentIds.size) {
      interruptedWorld.precedents = (interruptedWorld.precedents ?? []).filter((entry) => !stalePrecedentIds.has(entry.precedentId));
      interruptedWorld.precedentIds = (interruptedWorld.precedentIds ?? []).filter((entry) => !stalePrecedentIds.has(entry));
      interruptedWorld.events = (interruptedWorld.events ?? []).filter((entry) => !stalePrecedentIds.has(entry.payload?.precedentId) && !interruptedMarker(entry.payload?.commandId));
      interruptedWorld.receipts = (interruptedWorld.receipts ?? []).filter((entry) => !stalePrecedentIds.has(entry.result?.precedentId) && !interruptedMarker(entry.commandId));
      await game.settings.set("witch-iron", "castingWorldState", interruptedWorld);
    }
    const interruptedPowerIds = new Set((interruptedState.learnedPowers ?? []).filter((entry) => interruptedMarker(entry.sourceId)).map((entry) => entry.powerId));
    const hadInterruptedFixture = interruptedPowerIds.size > 0 || (interruptedState.memorizedPowers ?? []).some((entry) => interruptedMarker(entry.memorizationId)) || (interruptedState.rerollProviders ?? []).some((entry) => interruptedMarker(entry.providerId) || interruptedMarker(entry.sourceId));
    if (hadInterruptedFixture) {
      const staleMessageIds = game.messages.contents.filter((entry) => interruptedMarker(entry.flags?.witchIron?.castingWorkflow?.receipts?.[0]?.commandId)).map((entry) => entry.id);
      if (staleMessageIds.length) await ChatMessage.deleteDocuments(staleMessageIds);
      const staleTokenIds = scene.tokens.filter((entry) => entry.name === "Echo Target (QA)").map((entry) => entry.id);
      if (staleTokenIds.length) await scene.deleteEmbeddedDocuments("Token", staleTokenIds);
      const staleItemIds = [];
      for (const powerId of interruptedPowerIds) {
        const candidates = actor.items.filter((entry) => entry.system?.canonicalId === powerId).sort((left, right) => Number(right._stats?.createdTime ?? 0) - Number(left._stats?.createdTime ?? 0));
        if (candidates[0]) staleItemIds.push(candidates[0].id);
      }
      for (const item of actor.items.filter((entry) => interruptedMarker(entry.flags?.witchIron?.visualFixtureRunId))) if (!staleItemIds.includes(item.id)) staleItemIds.push(item.id);
      if (staleItemIds.length) await actor.deleteEmbeddedDocuments("Item", staleItemIds);
      interruptedState.learnedPowers = (interruptedState.learnedPowers ?? []).filter((entry) => !interruptedMarker(entry.sourceId));
      interruptedState.memorizedPowers = (interruptedState.memorizedPowers ?? []).filter((entry) => !interruptedMarker(entry.memorizationId));
      interruptedState.rerollProviders = (interruptedState.rerollProviders ?? []).filter((entry) => !interruptedMarker(entry.providerId) && !interruptedMarker(entry.sourceId));
      interruptedState.affinities = (interruptedState.affinities ?? []).filter((entry) => entry !== "blue.crosswind");
      await actor.update({ ...(Number(actor.system.magick) === 4 ? { "system.magick": 0 } : {}), ...(Number(actor.system.faith) === 3 ? { "system.faith": 0 } : {}), "system.casting": interruptedState });
    }
    const prior = { actorUuid: actor.uuid, magick: clone(actor.system.magick), faith: clone(actor.system.faith), casting: clone(actor.system.casting), castingWorld: clone(game.settings.get("witch-iron", "castingWorldState")), controlled: canvas.tokens.controlled.map((entry) => entry.document.uuid), targeted: [...game.user.targets].map((entry) => entry.document.uuid), theme: game.settings.get("witch-iron", "uiTheme"), messageIds: game.messages.contents.map((entry) => entry.id), itemIds: actor.items.map((entry) => entry.id) };
    globalThis.__wi190VisualSnapshot = { prior, sceneUuid: scene.uuid, casterId: null, casterCreated: false, targetId: null };
    let caster = scene.tokens.find((entry) => entry.actor?.uuid === actor.uuid);
    let casterCreated = false;
    if (!caster) { [caster] = await scene.createEmbeddedDocuments("Token", [{ name: "Aether Adept (QA)", actorId: actor.id, actorLink: true, x: scene.dimensions.sceneX + canvas.grid.size, y: scene.dimensions.sceneY + canvas.grid.size, hidden: false }]); casterCreated = true; }
    Object.assign(globalThis.__wi190VisualSnapshot, { casterId: caster.id, casterCreated });
    const [target] = await scene.createEmbeddedDocuments("Token", [{ name: "Echo Target (QA)", actorId: actor.id, actorLink: true, x: Number(caster.x) + canvas.grid.size * 2, y: Number(caster.y), hidden: false }]);
    globalThis.__wi190VisualSnapshot.targetId = target.id;
    const reference = await game.witchIron.api.casting.listReferenceContent();
    const byId = (id) => clone(reference.powers.find((entry) => entry.canonicalId === id));
    const spell = byId("blue.crosswind.loathsome.squall");
    const gmInput = byId("blue.crosswind.the.doom.curse");
    const miracle = clone(reference.powers.find((entry) => entry.kind === "miracle" && entry.configurationStatus === "configured"));
    if (!spell || !gmInput || !miracle) throw new Error("Canonical visual Powers are unavailable.");
    const fixtureFlags = { witchIron: { visualFixtureRunId: runId } };
    const vestmentByFace = { bygorr: "Claw Pendant", corvis: "Tarnished Coin", dominus: "Black Metal", furnos: "Wolf Fang", minera: "Flask", nox: "Bones", thonjun: "Scrimshaw", ynir: "Seed" };
    const createdItems = await actor.createEmbeddedDocuments("Item", [{ name: spell.name, type: "spell", system: spell, flags: fixtureFlags }, { name: gmInput.name, type: "spell", system: gmInput, flags: fixtureFlags }, { name: miracle.name, type: "miracle", system: miracle, flags: fixtureFlags }, { name: vestmentByFace[miracle.faceId] ?? "Claw Pendant", type: "trapping", system: { equipped: true, inventoryLocation: "worn", quantity: 1 }, flags: fixtureFlags }]);
    const spellItem = createdItems.find((entry) => entry.system.canonicalId === spell.canonicalId);
    const gmInputItem = createdItems.find((entry) => entry.system.canonicalId === gmInput.canonicalId);
    const miracleItem = createdItems.find((entry) => entry.system.canonicalId === miracle.canonicalId);
    if (!spellItem || !gmInputItem || !miracleItem) throw new Error("The visual Power Items were not created deterministically.");
    const state = clone(actor.system.casting);
    state.revision = Number(state.revision ?? 0) + 1;
    state.affinities = [...new Set([...(state.affinities ?? []), "blue.crosswind"])];
    if (miracle.faceId) state.devotions = [...new Set([...(state.devotions ?? []), miracle.faceId])];
    state.learnedPowers = [spell, gmInput, miracle].map((power, index) => ({ powerId: power.canonicalId, sourceId: `${runId}:visual`, grantedAtRevision: state.revision + index }));
    state.memorizedPowers = [spell, gmInput, miracle].map((power, index) => ({ memorizationId: `${runId}:memo:${index}`, powerId: power.canonicalId, proposedByUserId: game.user.id, approvedByUserId: game.user.id, status: "approved", revision: 1 }));
    state.rerollProviders = [{ providerId: `${runId}:anointment`, providerKind: "anointment", sourceId: `${runId}:visual`, usesRemaining: 1, reset: "never", sourceTokenUuid: caster.uuid, targetTokenUuid: target.uuid, remainingRounds: 3 }];
    await actor.update({ "system.magick": 4, "system.faith": 3, "system.casting": state });
    caster.object?.control({ releaseOthers: true }); target.object?.setTarget(true, { releaseOthers: true, groupSelection: true });
    const execute = async (kind, data) => { const result = await game.witchIron.api.casting.execute({ schemaVersion: 1, commandId: `${runId}:${kind}:${foundry.utils.randomID()}`, kind, representedUserId: game.user.id, ...data }); if (!result.ok) throw new Error(`${kind}: ${result.error}`); return result.data; };
    const precedentPower = { ...clone(spell), canonicalId: `${runId}.precedent.aegis`, name: "Aegis of the Crosswind", mechanicsSource: "approvedPrecedent", sourceText: "Turn a cutting crosswind into a brief shelter for one nearby ally.", sourceCitation: "Visual QA approved precedent" };
    const beforeProposal = await game.witchIron.api.casting.getWorldState();
    const proposed = await execute("spontaneous.propose", { actorUuid: actor.uuid, expectedWorldResolutionRevision: beforeProposal.revision, payload: { affiliationId: "blue.crosswind", intent: precedentPower.sourceText, minimumBand: precedentPower.castingHits, power: precedentPower } });
    const beforeApproval = await game.witchIron.api.casting.getWorldState();
    const proposedPrecedent = beforeApproval.precedents.find((entry) => entry.precedentId === proposed.precedentId);
    if (!proposedPrecedent) throw new Error("The visual precedent proposal was not persisted.");
    await execute("spontaneous.approve", { expectedWorldResolutionRevision: beforeApproval.revision, payload: { precedentId: proposedPrecedent.precedentId, expectedPrecedentRevision: proposedPrecedent.revision, decisionNote: "Approved visual evidence fixture." } });
    const prepare = async (item, pool = 3) => execute("casting.prepare", { actorUuid: actor.uuid, tokenUuid: caster.uuid, itemUuid: item.uuid, expectedCastingStateRevision: (await game.witchIron.api.casting.getProfile(actor.uuid)).revision, payload: { selectedPool: pool, targetTokenUuids: [target.uuid] } });
    const roll = async (prepared, sequence) => {
      const original = Math.random; let index = 0; Math.random = () => sequence[Math.min(index++, sequence.length - 1)];
      try { return await execute("casting.roll", { workflowMessageUuid: prepared.workflowMessageUuid, expectedWorkflowRevision: prepared.workflow.revision, payload: { selectedPool: prepared.workflow.selectedPool } }); }
      finally { Math.random = original; }
    };
    const extendedPrepared = await prepare(spellItem); const extended = await roll(extendedPrepared, [0.15, 0.25, 0.35]);
    const backlashPrepared = await prepare(spellItem); const backlash = await roll(backlashPrepared, [0.05, 0.05, 0.05]);
    const gmPrepared = await prepare(gmInputItem); const gmCompleted = await roll(gmPrepared, [0.95, 0.45, 0.85, 0.65]);
    const responsePrepared = await prepare(spellItem); const response = await roll(responsePrepared, [0.95, 0.45, 0.85, 0.65]);
    const messageId = (value) => String(value.workflowMessageUuid).split(".").at(-1);
    const messageIds = { extended: messageId(extended), backlash: messageId(backlash), gmInput: messageId(gmCompleted), response: messageId(response) };
    return { actorUuid: actor.uuid, casterTokenUuid: caster.uuid, targetTokenUuid: target.uuid, spellItemUuid: spellItem.uuid, miracleItemUuid: miracleItem.uuid, messageIds };
  }, RUN_ID);
}

async function openSurface(surface, value) {
  await closeCaptureApplications(gm.page, surface.id);
  if (surface.id === "spell-item-sheet" || surface.id === "miracle-item-sheet") {
    const uuid = surface.id === "spell-item-sheet" ? value.spellItemUuid : value.miracleItemUuid;
    await gm.page.evaluate(async (itemUuid) => { const item = await fromUuid(itemUuid); item.sheet.render(true); }, uuid);
    const powerRoot = gm.page.locator('.application:has([data-wi-surface="power-item-sheet"]) [data-wi-surface="power-item-sheet"]:visible').last();
    await powerRoot.waitFor({ state: "visible", timeout: 10_000 });
    await powerRoot.evaluate((root, surfaceId) => { root.dataset.wiSurface = surfaceId; }, surface.id);
  } else if (surface.id === "actor-casting-workspace") {
    await openActorCasting(gm.page, value.actorUuid);
  } else if (surface.id === "casting-workflow-dialog") {
    await gm.page.evaluate(async (itemUuid) => { const item = await fromUuid(itemUuid); item.sheet.render(true); }, value.spellItemUuid);
    await gm.page.locator('.application:has([data-wi-surface="power-item-sheet"]) [data-action="castPower"]').click();
  } else if (surface.chat) {
    await gm.showChat(); const selector = `[data-message-id="${value.messageIds[surface.chat]}"] [data-wi-surface="${surface.id}"]:visible`; runtimeSelectors.set(surface.id, selector);
  } else if (surface.id === "spontaneous-builder" || surface.id === "precedent-browser") {
    await openActorCasting(gm.page, value.actorUuid);
    await gm.page.locator(`[data-wi-surface="actor-casting-workspace"] [data-action="${surface.id === "spontaneous-builder" ? "openSpontaneousBuilder" : "openPrecedentBrowser"}"]`).click();
  } else if (surface.id === "gm-hub-casting-inspection") {
    await openGmHubCasting(gm.page);
  } else if (surface.id === "drawer-casting") {
    const tab = gm.page.locator('[data-dock-drawer][data-drawer="casting"]:visible'); await tab.click();
  }
  await gm.page.locator(runtimeSelectors.get(surface.id) ?? surface.selector).last().waitFor({ state: "visible", timeout: 10_000 });
}

async function captureSurface(surface) {
  for (const themeId of THEMES) {
    await gm.setTheme(themeId);
    for (const [variant, viewport] of Object.entries(VIEWPORTS)) {
      await gm.page.setViewportSize(viewport);
      const selector = runtimeSelectors.get(surface.id) ?? surface.selector; const locator = gm.page.locator(selector).last();
      await locator.waitFor({ state: "visible", timeout: 10_000 }); await resizeAndCenter(gm.page, selector, surface.id, variant); await locator.scrollIntoViewIfNeeded().catch(() => undefined);
      if (surface.id === "actor-casting-workspace") await gm.page.locator('.application:has([data-wi-surface="actor-casting-workspace"]) .wi-context-inspector-drawer').evaluate((details) => { details.open = true; });
      const identity = await locator.evaluate((element, expected) => {
        const actual = element.getAttribute("data-wi-surface"); if (actual !== expected) throw new Error(`Expected ${expected}, captured ${actual ?? "none"}.`);
        const heading = element.querySelector("h1,h2,h3,h4,header strong,.wi-eyebrow")?.textContent?.trim() ?? ""; if (!heading) throw new Error(`${expected} has no identifying heading.`);
        const rect = element.getBoundingClientRect(); const app = element.closest(".application")?.getBoundingClientRect() ?? rect; const box = (value) => ({ x: value.x, y: value.y, width: value.width, height: value.height });
        const text = element.innerText?.replace(/\s+/g, " ").trim() ?? "";
        const windowTitle = element.closest(".application")?.querySelector(".window-title")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
        const rawStatusLabels = [...element.querySelectorAll(".wi-chip")].map((entry) => entry.textContent?.trim() ?? "").filter((entry) => entry === "approved");
        const shell = element.closest(".application"); const castingInspector = shell?.querySelector('[data-inspector-task="casting"]:not([hidden])');
        const actorCastingReachable = expected !== "actor-casting-workspace" || Boolean(
          element.querySelector('.wi-casting-rating-card[data-channel="magick"]')
          && element.querySelector('.wi-casting-rating-card[data-channel="faith"]')
          && element.querySelector(".wi-power-library")
          && element.querySelector(".wi-casting-state")
          && castingInspector
          && castingInspector.querySelectorAll(".wi-inspector-facts dd").length >= 4,
        );
        const applicationElement = element.closest(".application");
        return { actual, heading, windowTitle, displayText: `${windowTitle} ${heading} ${text}`, content: box(rect), application: box(app), audit: { horizontalOverflow: element.scrollWidth > element.clientWidth + 1, rawIdVisible: false, rawStatusLabels, actorCastingReachable, primaryActions: element.querySelectorAll(".wi-primary-action").length, applicationActionCount: applicationElement?.querySelectorAll("button:not([hidden])").length ?? 0 } };
      }, surface.id);
      identity.audit.rawImplementationTokens = [...findVisualImplementationLeaks(identity.displayText), ...identity.audit.rawStatusLabels.map((value) => `internal status: ${value}`)];
      identity.audit.rawIdVisible = identity.audit.rawImplementationTokens.some((value) => /(?:stable|document) ID/.test(value));
      const base = `${surface.id}--${themeId}--${variant}.png`; const fullPath = path.join(OUTPUT, "screenshots", base); const reviewPath = path.join(OUTPUT, "review", base);
      await gm.page.screenshot({ path: fullPath }); const applicationLocator = locator.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' application ')][1]"); const reviewBox = await applicationLocator.boundingBox(); assert(reviewBox, `${surface.id} has no complete application review box.`); await gm.page.screenshot({ path: reviewPath, clip: clampClip(reviewBox, viewport) });
      const bytes = await readFile(fullPath); const reviewBytes = await readFile(reviewPath); const reviewDimensions = pngDimensions(reviewBytes);
      screenshots.push({ surfaceId: surface.id, themeId, variant, viewport, width: viewport.width, height: viewport.height, browserZoom: "100%", devicePixelRatio: 1, applicationContentBox: identity.content, applicationBoundingBox: identity.application, reviewCapture: "application", reviewSurfaceId: identity.actual, reviewHeading: identity.heading, windowTitle: identity.windowTitle, uiAudit: identity.audit, role: "gm", state: surface.state, disclosureLevel: "normal", sourceRevision: commitSha, relativePath: `screenshots/${base}`, reviewRelativePath: `review/${base}`, reviewWidth: reviewDimensions.width, reviewHeight: reviewDimensions.height, reviewBytes: reviewBytes.byteLength, reviewSha256: createHash("sha256").update(reviewBytes).digest("hex"), bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
}

async function openActorCasting(page, actorUuid) {
  await page.evaluate(async (uuid) => { const actor = await fromUuid(uuid); actor.sheet.render(true); }, actorUuid);
  const app = page.locator('.application:has([data-wi-surface="actor-descendant-overview"])').last(); await app.waitFor({ state: "visible" });
  await app.locator('[data-action="tab"][data-tab="casting"], [data-tab="casting"]').first().click();
  await page.locator('[data-wi-surface="actor-casting-workspace"]:visible').waitFor({ state: "visible" });
}

async function openGmHubCasting(page) {
  let hub = page.locator(".gm-hub-shell:visible");
  if (!await hub.count()) {
    await page.evaluate(() => { const controls = ui.controls.controls; const group = controls?.find?.((entry) => entry.name === "tokens") ?? controls?.tokens ?? controls?.token; const candidate = group?.tools?.find?.((entry) => entry.name === "gmOperationsHub") ?? group?.tools?.gmOperationsHub; if (!candidate?.onChange) throw new Error("GM Operations Hub control unavailable."); candidate.onChange(true); });
    hub = page.locator(".gm-hub-shell:visible"); await hub.waitFor({ state: "visible" });
  }
  await hub.locator('[data-action="selectTab"][data-tab="casting"]').click();
  await page.locator('[data-wi-surface="gm-hub-casting-inspection"]:visible').waitFor({ state: "visible" });
}

async function closeCaptureApplications(page, keep) {
  if (keep === "gm-hub-casting-inspection") return;
  await page.evaluate(async () => { for (const app of foundry.applications.instances.values()) { const element = app.element; if (app === ui.sidebar || element?.matches?.("#sidebar, #ui-right") || element?.closest?.("#sidebar, #ui-right")) continue; if (!element?.querySelector?.(".witch-iron, [data-wi-surface]")) continue; if (element.querySelector(".wi-action-dock")) continue; await app.close?.().catch?.(() => undefined); } });
}

async function resizeAndCenter(page, selector, surfaceId, variant) {
  await page.evaluate(({ rawSelector, id, size }) => {
    const target = document.querySelector(rawSelector.replace(":visible", "")); const app = target?.closest(".application"); if (!app) return;
    const widths = id === "drawer-casting" ? { small: innerWidth - 24, default: innerWidth - 80, expanded: Math.min(1500, innerWidth - 120) } : id === "gm-hub-casting-inspection" ? { small: 720, default: 960, expanded: 1200 } : id === "casting-workflow-dialog" ? { small: 500, default: 580, expanded: 680 } : { small: 520, default: 760, expanded: 1040 };
    const heights = id === "drawer-casting" ? { small: 250, default: 280, expanded: 320 } : { small: 620, default: 700, expanded: 820 };
    const width = Math.min(widths[size], innerWidth - 24); const height = Math.min(heights[size], innerHeight - 32); app.style.width = `${width}px`; app.style.height = id === "casting-workflow-dialog" ? "auto" : `${height}px`; const actualHeight = app.getBoundingClientRect().height; app.style.left = `${Math.max(8, (innerWidth - width) / 2)}px`; app.style.top = `${Math.max(8, (innerHeight - actualHeight) / 2)}px`; app.dispatchEvent(new Event("resize"));
  }, { rawSelector: selector, id: surfaceId, size: variant });
}

async function cleanupFixture(page) {
  await page.evaluate(async () => {
    const snapshot = globalThis.__wi190VisualSnapshot; if (!snapshot) return; const actor = await fromUuid(snapshot.prior.actorUuid); const scene = await fromUuid(snapshot.sceneUuid);
    const newMessageIds = game.messages.contents.filter((entry) => !snapshot.prior.messageIds.includes(entry.id)).map((entry) => entry.id); if (newMessageIds.length) await ChatMessage.deleteDocuments(newMessageIds);
    const newItemIds = actor.items.filter((entry) => !snapshot.prior.itemIds.includes(entry.id)).map((entry) => entry.id); if (newItemIds.length) await actor.deleteEmbeddedDocuments("Item", newItemIds);
    await actor.update({ "system.magick": snapshot.prior.magick, "system.faith": snapshot.prior.faith, "system.casting": snapshot.prior.casting });
    await game.settings.set("witch-iron", "castingWorldState", snapshot.prior.castingWorld);
    const deleteTokens = [snapshot.targetId, ...(snapshot.casterCreated ? [snapshot.casterId] : [])].filter((id) => id && scene.tokens.get(id)); if (deleteTokens.length) await scene.deleteEmbeddedDocuments("Token", deleteTokens);
    canvas.tokens.releaseAll(); for (const uuid of snapshot.prior.controlled) (await fromUuid(uuid))?.object?.control({ releaseOthers: false }); for (const uuid of snapshot.prior.targeted) (await fromUuid(uuid))?.object?.setTarget(true, { releaseOthers: false, groupSelection: true });
    await game.settings.set("witch-iron", "uiTheme", snapshot.prior.theme); delete globalThis.__wi190VisualSnapshot;
  });
}

function reviewGuide(manifest) { return `# Witch Iron 1.9.0 focused visual candidate\n\n- Run: ${manifest.runId}\n- Source revision: ${manifest.sourceRevision}\n- Foundry: ${manifest.capture.foundryVersion}\n- System: ${manifest.capture.systemVersion}\n- Surfaces: ${manifest.surfaces.length}\n- Primary screenshots: ${manifest.screenshots.length}\n- Complete-application review crops: ${manifest.screenshots.length}\n- Themes: Witch Iron and Neutral Proof\n- Variants: compact 1024×768, default 1440×900, expanded 1920×1080\n- Zoom: 100%\n- DPR: 1\n\nReview the seven affected Item, Actor, preparation, spontaneous authoring, precedent, and GM inspection surfaces. Every review crop includes the complete application and its primary-action footer.\n`; }
function clampClip(box, viewport) { const x = Math.max(0, box.x); const y = Math.max(0, box.y); return { x, y, width: Math.max(1, Math.min(box.width, viewport.width - x)), height: Math.max(1, Math.min(box.height, viewport.height - y)) }; }
function pngDimensions(bytes) { assert(bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a", "Capture is not PNG."); return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }; }
function assert(condition, message) { if (!condition) throw new Error(message); }
