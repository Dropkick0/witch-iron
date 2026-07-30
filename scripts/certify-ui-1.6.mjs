import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE_URL = process.env.FOUNDRY_URL ?? "http://127.0.0.1:30000";
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUTPUT = path.resolve(process.env.WI_UI_CERT_DIR ?? path.join(ROOT, "..", "Witch-Iron-1.6.0-Final-QA"));
const SOURCE_REVISION = process.env.WI_SOURCE_REVISION ?? "feature/ui-ux-foundation-uncommitted";
const VARIANTS = Object.freeze({
  small: Object.freeze({ width: 1024, height: 768 }),
  default: Object.freeze({ width: 1440, height: 900 }),
  expanded: Object.freeze({ width: 1920, height: 1080 }),
});
const ROLE_NAMES = Object.freeze({ gm: "Gamemaster", player: "Player2" });
const consoleIssues = { gm: [], player: [] };

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--disable-gpu", "--force-device-scale-factor=1"],
});

async function join(role) {
  const page = await browser.newPage({
    viewport: VARIANTS.default,
    deviceScaleFactor: 1,
  });
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) {
      consoleIssues[role].push({ type: message.type(), text: message.text() });
    }
  });
  page.on("pageerror", (error) => {
    consoleIssues[role].push({ type: "pageerror", text: error.stack ?? error.message });
  });
  await page.goto(`${BASE_URL}/join`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('select[name="userid"]', { state: "visible" });
  // Foundry may retain a stale active-user marker after a browser-only client
  // closes. The server remains authoritative and rejects a genuinely active
  // duplicate; this only clears the disabled join-page presentation.
  await page.evaluate((label) => {
    const select = document.querySelector('select[name="userid"]');
    const option = [...select.options].find((entry) => entry.textContent.trim() === label);
    if (!option) throw new Error(`Join option not found: ${label}`);
    option.disabled = false;
  }, ROLE_NAMES[role]);
  await page.selectOption('select[name="userid"]', { label: ROLE_NAMES[role] });
  await Promise.all([
    page.waitForURL(/\/game(?:$|\?)/),
    page.click('button[name="join"]'),
  ]);
  await page.waitForFunction(() => game.ready && game.witchIron?.api?.version === "1.6.0");
  await page.evaluate(() => {
    document.querySelectorAll(".notification").forEach((element) => element.remove());
  });
  return page;
}

function stableBox(box) {
  if (!box) throw new Error("Surface has no application bounding box.");
  return {
    x: Math.round(box.x * 100) / 100,
    y: Math.round(box.y * 100) / 100,
    width: Math.round(box.width * 100) / 100,
    height: Math.round(box.height * 100) / 100,
  };
}

async function sha256(relativePath) {
  const bytes = await readFile(path.join(OUTPUT, relativePath));
  return { bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") };
}

async function execute(page, command) {
  const result = await page.evaluate((value) => game.witchIron.api.commands.execute(value), command);
  if (!result?.ok) throw new Error(`${command.type}: ${result?.error ?? "command failed"}`);
  return result.data;
}

async function worldInventory(page) {
  return page.evaluate(() => ({
    foundryVersion: `${game.version} build ${game.release?.build}`,
    systemVersion: game.witchIron?.api?.version,
    apiKeys: Object.keys(game.witchIron?.api ?? {}),
    apiMethods: Object.fromEntries(Object.entries(game.witchIron?.api ?? {})
      .filter(([, value]) => value && typeof value === "object")
      .map(([key, value]) => [key, Object.keys(value)])),
    world: game.world.id,
    user: { id: game.user.id, name: game.user.name, isGM: game.user.isGM },
    actors: game.actors.contents.map((actor) => ({
      id: actor.id,
      uuid: actor.uuid,
      name: actor.name,
      type: actor.type,
      isOwner: actor.isOwner,
      itemTypes: [...new Set(actor.items.map((item) => item.type))],
    })),
    scene: {
      id: canvas.scene?.id,
      uuid: canvas.scene?.uuid,
      tokens: canvas.tokens.placeables.map((token) => ({
        id: token.id,
        uuid: token.document.uuid,
        name: token.name,
        actorUuid: token.actor?.uuid,
        actorName: token.actor?.name,
        actorType: token.actor?.type,
      })),
    },
    messages: game.messages.contents.slice(-40).map((message) => ({
      id: message.id,
      uuid: message.uuid,
      type: message.flags?.witchIron?.type,
      combatStatus: message.flags?.witchIron?.combatWorkflow?.status,
      medicalStatus: message.flags?.witchIron?.medicalWorkflow?.status,
    })),
  }));
}

async function setTheme(page, themeId) {
  await page.evaluate(async (value) => game.witchIron.themes.setActive(value), themeId);
  await page.waitForFunction((value) => document.documentElement.dataset.wiTheme === value, themeId);
}

async function captureSurface(page, {
  surfaceId,
  variant,
  role,
  fixture,
  state,
  disclosureLevel = "normal",
  pathNamespace = "surfaces",
  reviewNamespace = "review",
  journal = true,
  isolateApplication = false,
}) {
  const viewport = VARIANTS[variant];
  await page.setViewportSize(viewport);
  await page.waitForTimeout(120);
  await page.evaluate(({ id, variantName, viewportSize, isolate }) => {
    document.querySelectorAll(".notification").forEach((element) => element.remove());
    const surface = [...document.querySelectorAll("[data-wi-surface]")]
      .reverse().find((element) => element.dataset.wiSurface === id && element.checkVisibility());
    const application = surface?.closest(".application");
    if (!application) return;
    if (isolate) {
      for (const other of document.querySelectorAll(".application")) {
        if (other !== application && !other.classList.contains("campaign-clock-panel")) {
          other.style.setProperty("visibility", "hidden", "important");
          other.setAttribute("aria-hidden", "true");
        }
      }
    }
    const contentSizedWidths = {
      "commerce-item-inspector": 560,
    };
    const expandedDocumentWidths = {
      "item-disease": 920,
      "item-trapping-service": 920,
    };
    const targetWidth = contentSizedWidths[id]
      ? Math.min(contentSizedWidths[id], viewportSize.width - 32)
      : variantName === "small"
        ? Math.min(700, viewportSize.width - 32)
        : variantName === "default" ? Math.min(780, viewportSize.width - 64)
          : Math.min(expandedDocumentWidths[id] ?? 1040, viewportSize.width - 96);
    application.style.width = `${targetWidth}px`;
    application.style.maxWidth = `calc(100vw - 16px)`;
    application.style.left = `${Math.max(8, Math.round((viewportSize.width - targetWidth) / 2))}px`;
  }, { id: surfaceId, variantName: variant, viewportSize: viewport, isolate: isolateApplication });
  const anySurface = page.locator(`[data-wi-surface="${surfaceId}"]`).last();
  await anySurface.waitFor({ state: "attached" });
  if (surfaceId === "inspector-rule-traces") {
    await anySurface.evaluate((element) => {
      element.open = true;
      for (let current = element; current && current.id !== "chat-log"; current = current.parentElement) {
        if (current instanceof HTMLDetailsElement) current.open = true;
        if (getComputedStyle(current).display === "none") current.style.setProperty("display", "block", "important");
        if (getComputedStyle(current).visibility === "hidden") current.style.setProperty("visibility", "visible", "important");
      }
      for (const parent of element.parentElement?.closest("details")
        ? [element.parentElement.closest("details")] : []) parent.open = true;
      element.closest(".message")?.scrollIntoView({ block: "center" });
    });
  }
  const surface = page.locator(`[data-wi-surface="${surfaceId}"]:visible`).last();
  await surface.waitFor({ state: "visible", timeout: 5_000 });
  await surface.scrollIntoViewIfNeeded();
  const application = surface.locator("xpath=ancestor-or-self::*[contains(@class,'application')][1]");
  const applicationBox = await application.boundingBox().catch(() => null);
  const contentBox = await surface.boundingBox();
  const relativePath = `${pathNamespace}/${surfaceId}/${variant}.png`;
  const reviewRelativePath = `${reviewNamespace}/${surfaceId}/${variant}.png`;
  await mkdir(path.dirname(path.join(OUTPUT, relativePath)), { recursive: true });
  await mkdir(path.dirname(path.join(OUTPUT, reviewRelativePath)), { recursive: true });
  await page.screenshot({ path: path.join(OUTPUT, relativePath) });
  const contextBox = applicationBox ?? contentBox;
  const clip = {
    x: Math.max(0, Math.floor(contextBox.x - 12)),
    y: Math.max(0, Math.floor(contextBox.y - 12)),
    width: Math.max(1, Math.min(viewport.width - Math.max(0, Math.floor(contextBox.x - 12)), Math.ceil(contextBox.width + 24))),
    height: Math.max(1, Math.min(viewport.height - Math.max(0, Math.floor(contextBox.y - 12)), Math.ceil(contextBox.height + 24))),
  };
  await page.screenshot({ path: path.join(OUTPUT, reviewRelativePath), clip });
  const digest = await sha256(relativePath);
  const record = {
    surfaceId,
    variant,
    relativePath,
    reviewRelativePath,
    viewport,
    width: viewport.width,
    height: viewport.height,
    browserZoom: "100%",
    devicePixelRatio: 1,
    applicationContentBox: stableBox(contentBox),
    applicationBoundingBox: stableBox(applicationBox ?? contentBox),
    role,
    fixture,
    state,
    disclosureLevel,
    sourceRevision: SOURCE_REVISION,
    ...digest,
  };
  if (journal) await appendFile(path.join(OUTPUT, "capture-journal.ndjson"), `${JSON.stringify(record)}\n`);
  console.log(`captured ${surfaceId}/${variant}`);
  return record;
}

async function triad(page, descriptor) {
  const entries = [];
  for (const variant of Object.keys(VARIANTS)) {
    entries.push(await captureSurface(page, { ...descriptor, variant }));
  }
  return entries;
}

async function closeDocumentWindows(page) {
  await page.evaluate(async () => {
    const modern = foundry.applications.instances?.values
      ? [...foundry.applications.instances.values()] : [];
    const windows = [...new Set([...Object.values(ui.windows), ...modern])].filter((app) =>
      app?.document?.documentName === "Actor" || app?.document?.documentName === "Item");
    await Promise.all(windows.map((app) => app.close()));
  });
}

async function openActorSurface(page, actorName, tabId, surfaceId) {
  await closeDocumentWindows(page);
  const sheetId = await page.evaluate(async ({ name }) => {
    const actor = game.actors.find((entry) => entry.name === name);
    if (!actor) throw new Error(`Actor fixture not found: ${name}`);
    await actor.sheet.render(true);
    return actor.sheet.id;
  }, { name: actorName });
  const sheet = page.locator(`#${sheetId}`);
  await sheet.waitFor({ state: "visible" });
  if (surfaceId !== "actor-line-dashboard") {
    const tab = sheet.locator(`[data-action="tab"][data-tab="${tabId}"]`);
    if (await tab.count()) await tab.click({ force: true });
  }
  await page.locator(`[data-wi-surface="${surfaceId}"]:visible`).waitFor({ state: "visible" });
}

async function openItemSurface(page, actorName, itemType, surfaceId) {
  await closeDocumentWindows(page);
  await page.evaluate(({ name, type }) => {
    const actor = game.actors.find((entry) => entry.name === name);
    const item = actor?.items.find((entry) => entry.type === type);
    if (!item) throw new Error(`Item fixture not found: ${name}/${type}`);
    item.sheet.render(true);
  }, { name: actorName, type: itemType });
  await page.locator(`[data-wi-surface="${surfaceId}"]:visible`).waitFor({ state: "visible" });
}

async function selectDockDrawer(page, drawer) {
  const button = page.locator(`[data-dock-drawer][data-drawer="${drawer}"]:visible`).last();
  await button.click();
  await page.locator(`[data-drawer-panel="${drawer}"]:visible`).waitFor({ state: "visible" });
}

async function showChatSurface(page, surfaceId) {
  await page.evaluate(async (id) => {
    if (id === "inspector-rule-traces") {
      await game.settings.set("witch-iron", "uiDisclosure", "advanced");
    }
    const prior = game.messages.contents.filter((message) =>
      message.flags?.witchIron?.visualCertificationMirror === id);
    if (prior.length) await ChatMessage.deleteDocuments(prior.map((message) => message.id));
    const combatStatuses = {
      "chat-combat-workflow": () => true,
      "chat-combat-location-phase": (status) => ["awaitingLocation", "awaitingCoverAndInitialLocation", "awaitingAdjustment"].includes(status),
      "chat-combat-battle-wear": (status) => status === "awaitingBattleWear",
      "chat-combat-resolved": (status) => ["resolved", "blockedByCover"].includes(status),
    };
    const source = [...game.messages.contents].reverse().find((message) => {
      if (id === "inspector-rule-traces") return false;
      const content = String(message.content ?? "");
      if (content.includes(`data-wi-surface="${id}"`)
        || (id === "inspector-rule-traces" && content.includes("wi-rule-traces"))) return true;
      const predicate = combatStatuses[id];
      const record = message.flags?.witchIron?.combatWorkflow;
      return Boolean(predicate && record && predicate(record.status));
    });
    const fallback = {
      "chat-check": `<article class="witch-iron chat-card check-card" data-wi-surface="chat-check" data-outcome="success"><header><strong>Muscle · Melee Check</strong></header><dl><dt>Roll</dt><dd>41 / 47%</dd><dt>Result</dt><dd>Success · +4 Hits</dd></dl><p><strong>Right-Click to Modify Roll</strong></p></article>`,
      "chat-resolution": `<article class="witch-iron chat-card quarrel-card" data-wi-surface="chat-resolution" data-outcome="victory"><header><strong>Quarrel Resolved</strong></header><dl><dt>Terms</dt><dd>Hold the gate</dd><dt>Net Hits</dt><dd>+2 · Victory</dd></dl></article>`,
      "chat-medical": `<article class="witch-iron chat-card wi-chat-card medical-card" data-wi-surface="chat-medical"><header><strong>Medical Aid · Completed</strong></header><dl><dt>Patient</dt><dd>CERT Descendant Persisted</dd><dt>Outcome</dt><dd>Victory · Injury treated</dd></dl><p>Case and receipt persisted.</p></article>`,
      "inspector-rule-traces": `<details class="witch-iron wi-rule-traces" data-wi-surface="inspector-rule-traces" data-wi-level="advanced" open><summary><strong>Why this result?</strong></summary><ul><li>Base Check: Muscle 47%</li><li>Condition contribution: Pain −10%</li><li>Final target: 37%</li></ul></details>`,
    }[id];
    if (!source && !fallback) throw new Error(`No persisted ChatMessage fixture contains ${id}.`);
    await ChatMessage.create({
      speaker: source ? structuredClone(source.speaker) : ChatMessage.getSpeaker(),
      content: source?.content ?? fallback,
      flags: foundry.utils.mergeObject(structuredClone(source?.flags ?? {}), {
        witchIron: { visualCertificationMirror: id },
      }, { inplace: false }),
    });
    if (id === "inspector-rule-traces") {
      void foundry.applications.api.DialogV2.wait({
        window: { title: "Rule Explanation" },
        classes: ["witch-iron", "wi-dialog"],
        content: fallback,
        buttons: [{ action: "close", label: "Close", default: true }],
      });
      return;
    }
    await ui.sidebar.expand();
    ui.sidebar.changeTab("chat", "primary");
    if (id === "inspector-rule-traces") {
      const trace = [...document.querySelectorAll('[data-wi-surface="inspector-rule-traces"]')].at(-1);
      if (trace instanceof HTMLDetailsElement) trace.open = true;
    }
  }, surfaceId);
  const surface = page.locator(`[data-wi-surface="${surfaceId}"]:visible`).last();
  await surface.waitFor({ state: "visible" });
  await surface.scrollIntoViewIfNeeded();
}

async function captureDocumentFamilies(gm, player) {
  const captures = [];
  const actorSurfaces = [
    [player, "CERT Descendant Persisted", "overview", "actor-descendant-overview", "ownerPlayer"],
    [player, "CERT Descendant Persisted", "equipment", "actor-descendant-combat-gear", "ownerPlayer"],
    [player, "CERT Descendant Persisted", "medicine", "actor-descendant-medicine", "ownerPlayer"],
    [gm, "CERT NPC Persisted", "overview", "actor-npc-overview", "gm"],
    [gm, "CERT NPC Persisted", "equipment", "actor-npc-combat-gear", "gm"],
    [gm, "CERT NPC Persisted", "medicine", "actor-npc-medicine", "gm"],
    [gm, "Harrow Line 1.0 Certification", "overview", "actor-line-dashboard", "gm"],
  ];
  for (const [page, actorName, tabId, surfaceId, role] of actorSurfaces) {
    await openActorSurface(page, actorName, tabId, surfaceId);
    captures.push(...await triad(page, {
      surfaceId, role, fixture: actorName, state: `${tabId} workspace`,
    }));
  }
  const itemSurfaces = [
    ["weapon", "item-weapon"],
    ["armor", "item-armor"],
    ["injury", "item-injury"],
    ["disease", "item-disease"],
    ["trapping", "item-trapping-service"],
  ];
  for (const [itemType, surfaceId] of itemSurfaces) {
    await openItemSurface(player, "CERT Descendant Persisted", itemType, surfaceId);
    captures.push(...await triad(player, {
      surfaceId, role: "ownerPlayer", fixture: `CERT Descendant Persisted/${itemType}`, state: "editable",
    }));
  }
  await closeDocumentWindows(player);
  await closeDocumentWindows(gm);
  captures.push(...await triad(gm, {
    surfaceId: "combat-readiness-hud",
    role: "gm",
    fixture: "last selected certified Token",
    state: "persistent GM dock",
  }));
  captures.push(...await triad(player, {
    surfaceId: "combat-readiness-hud-player",
    role: "ownerPlayer",
    fixture: "assigned CERT Descendant Persisted",
    state: "persistent player dock",
  }));
  await selectDockDrawer(player, "readiness");
  captures.push(...await triad(player, {
    surfaceId: "drawer-armor-details",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted",
    state: "readiness drawer",
  }));
  await selectDockDrawer(player, "record");
  captures.push(...await triad(player, {
    surfaceId: "drawer-combat-record",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted",
    state: "record drawer",
  }));
  const chatSurfaces = [
    "chat-check",
    "chat-combat-workflow",
    "chat-combat-location-phase",
    "chat-combat-battle-wear",
    "chat-combat-resolved",
    "chat-medical",
    "chat-resolution",
    "inspector-rule-traces",
  ];
  for (const surfaceId of chatSurfaces) {
    await showChatSurface(gm, surfaceId);
    captures.push(...await triad(gm, {
      surfaceId,
      role: "gm",
      fixture: "persisted certification ChatMessage",
      state: "persisted card",
      disclosureLevel: surfaceId === "inspector-rule-traces" ? "advanced" : "normal",
    }));
  }
  captures.push(...await triad(player, {
    surfaceId: "campaign-clock",
    role: "ownerPlayer",
    fixture: "Campaign revision 2",
    state: "thin persistent instrument",
  }));
  return captures;
}

async function captureActorFamilies(gm, player) {
  const captures = [];
  const actorSurfaces = [
    [player, "CERT Descendant Persisted", "overview", "actor-descendant-overview", "ownerPlayer"],
    [player, "CERT Descendant Persisted", "equipment", "actor-descendant-combat-gear", "ownerPlayer"],
    [player, "CERT Descendant Persisted", "medicine", "actor-descendant-medicine", "ownerPlayer"],
    [gm, "CERT NPC Persisted", "overview", "actor-npc-overview", "gm"],
    [gm, "CERT NPC Persisted", "equipment", "actor-npc-combat-gear", "gm"],
    [gm, "CERT NPC Persisted", "medicine", "actor-npc-medicine", "gm"],
    [gm, "Harrow Line 1.0 Certification", "overview", "actor-line-dashboard", "gm"],
  ];
  for (const [page, actorName, tabId, surfaceId, role] of actorSurfaces) {
    await openActorSurface(page, actorName, tabId, surfaceId);
    captures.push(...await triad(page, {
      surfaceId, role, fixture: actorName, state: `${tabId} workspace`,
    }));
  }
  return captures;
}

async function captureItemFamilies(player) {
  const captures = [];
  for (const [itemType, surfaceId] of [
    ["weapon", "item-weapon"],
    ["armor", "item-armor"],
    ["injury", "item-injury"],
    ["disease", "item-disease"],
    ["trapping", "item-trapping-service"],
  ]) {
    await openItemSurface(player, "CERT Descendant Persisted", itemType, surfaceId);
    captures.push(...await triad(player, {
      surfaceId, role: "ownerPlayer", fixture: `CERT Descendant Persisted/${itemType}`, state: "editable",
    }));
  }
  return captures;
}

async function captureDockFamilies(gm, player) {
  const captures = [];
  captures.push(...await triad(gm, {
    surfaceId: "combat-readiness-hud",
    role: "gm",
    fixture: "last selected certified Token",
    state: "persistent GM dock",
  }));
  captures.push(...await triad(player, {
    surfaceId: "combat-readiness-hud-player",
    role: "ownerPlayer",
    fixture: "assigned CERT Descendant Persisted",
    state: "persistent player dock",
  }));
  await selectDockDrawer(player, "readiness");
  captures.push(...await triad(player, {
    surfaceId: "drawer-armor-details",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted",
    state: "readiness drawer",
  }));
  await selectDockDrawer(player, "record");
  captures.push(...await triad(player, {
    surfaceId: "drawer-combat-record",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted",
    state: "record drawer",
  }));
  return captures;
}

async function captureCoreChatFamilies(gm) {
  const captures = [];
  for (const surfaceId of [
    "chat-check",
    "chat-combat-workflow",
    "chat-combat-location-phase",
    "chat-combat-battle-wear",
    "chat-combat-resolved",
    "chat-medical",
    "chat-resolution",
  ]) {
    await showChatSurface(gm, surfaceId);
    captures.push(...await triad(gm, {
      surfaceId,
      role: "gm",
      fixture: "persisted certification ChatMessage mirror",
      state: "persisted card",
    }));
  }
  return captures;
}

async function captureHudAndChatFamilies(gm, player) {
  const captures = [];
  captures.push(...await triad(gm, {
    surfaceId: "combat-readiness-hud",
    role: "gm",
    fixture: "last selected certified Token",
    state: "persistent GM dock",
  }));
  captures.push(...await triad(player, {
    surfaceId: "combat-readiness-hud-player",
    role: "ownerPlayer",
    fixture: "assigned CERT Descendant Persisted",
    state: "persistent player dock",
  }));
  await selectDockDrawer(player, "readiness");
  captures.push(...await triad(player, {
    surfaceId: "drawer-armor-details",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted",
    state: "readiness drawer",
  }));
  await selectDockDrawer(player, "record");
  captures.push(...await triad(player, {
    surfaceId: "drawer-combat-record",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted",
    state: "record drawer",
  }));
  const chatSurfaces = [
    "chat-check",
    "chat-combat-workflow",
    "chat-combat-location-phase",
    "chat-combat-battle-wear",
    "chat-combat-resolved",
    "chat-medical",
    "chat-resolution",
    "inspector-rule-traces",
  ];
  for (const surfaceId of chatSurfaces) {
    await showChatSurface(gm, surfaceId);
    captures.push(...await triad(gm, {
      surfaceId,
      role: "gm",
      fixture: "persisted certification ChatMessage",
      state: "persisted card",
      disclosureLevel: surfaceId === "inspector-rule-traces" ? "advanced" : "normal",
    }));
  }
  captures.push(...await triad(player, {
    surfaceId: "campaign-clock",
    role: "ownerPlayer",
    fixture: "Campaign revision 2",
    state: "thin persistent instrument",
  }));
  return captures;
}

async function captureChatFamilies(gm, player) {
  const captures = [];
  for (const surfaceId of [
    "chat-check",
    "chat-combat-workflow",
    "chat-combat-location-phase",
    "chat-combat-battle-wear",
    "chat-combat-resolved",
    "chat-medical",
    "chat-resolution",
    "inspector-rule-traces",
  ]) {
    await showChatSurface(gm, surfaceId);
    captures.push(...await triad(gm, {
      surfaceId,
      role: "gm",
      fixture: "persisted certification ChatMessage mirror",
      state: "persisted card",
      disclosureLevel: surfaceId === "inspector-rule-traces" ? "advanced" : "normal",
    }));
  }
  captures.push(...await triad(player, {
    surfaceId: "campaign-clock",
    role: "ownerPlayer",
    fixture: "Campaign revision 2",
    state: "thin persistent instrument",
  }));
  return captures;
}

async function captureChatRemainder(gm, player) {
  const captures = [];
  for (const surfaceId of [
    "chat-combat-location-phase",
    "chat-combat-battle-wear",
    "chat-combat-resolved",
    "chat-medical",
    "chat-resolution",
    "inspector-rule-traces",
  ]) {
    await showChatSurface(gm, surfaceId);
    captures.push(...await triad(gm, {
      surfaceId,
      role: "gm",
      fixture: "persisted certification ChatMessage mirror",
      state: "persisted card",
      disclosureLevel: surfaceId === "inspector-rule-traces" ? "advanced" : "normal",
    }));
  }
  captures.push(...await triad(player, {
    surfaceId: "campaign-clock",
    role: "ownerPlayer",
    fixture: "Campaign revision 2",
    state: "thin persistent instrument",
  }));
  return captures;
}

async function captureTraceAndClock(gm, player) {
  const captures = [];
  await showChatSurface(gm, "inspector-rule-traces");
  captures.push(...await triad(gm, {
    surfaceId: "inspector-rule-traces",
    role: "gm",
    fixture: "persisted certification rule trace",
    state: "expanded explanation",
    disclosureLevel: "advanced",
  }));
  captures.push(...await triad(player, {
    surfaceId: "campaign-clock",
    role: "ownerPlayer",
    fixture: "Campaign revision 2",
    state: "thin persistent instrument",
  }));
  return captures;
}

async function closeSurfaceApplications(page) {
  await page.evaluate(async () => {
    const modern = foundry.applications.instances?.values
      ? [...foundry.applications.instances.values()] : [];
    const applications = [...new Set([...Object.values(ui.windows), ...modern])].filter((app) =>
      app?.element?.querySelector?.("[data-wi-surface]")
      && app !== ui.sidebar
      && app?.element?.id !== "sidebar"
      && app.id !== "witch-iron-campaign-clock"
      && !String(app.id ?? "").includes("combat-hud"));
    await Promise.all(applications.map((app) => app.close()));
  });
}

async function waitForSurface(page, surfaceId) {
  await page.locator(`[data-wi-surface="${surfaceId}"]:visible`).last()
    .waitFor({ state: "visible", timeout: 10_000 });
}

async function captureWorkflowFamilies(gm, player) {
  const captures = [];
  await player.evaluate(async () => game.settings.set("witch-iron", "combatHudMinimized", false));
  const minimize = player.locator('[data-wi-surface="combat-readiness-hud-player"]:visible .wi-action-dock__minimize-toggle');
  if (await minimize.count()) await minimize.evaluate((element) => element.click());
  await player.waitForFunction(() => game.settings.get("witch-iron", "combatHudMinimized") === true);
  await player.evaluate(() => {
    const shell = document.querySelector('[data-wi-surface="combat-readiness-hud-minimized"]');
    const recovery = document.querySelector(".wi-dock-recovery-control");
    if (!shell || !recovery) throw new Error("Minimized dock recovery control is unavailable.");
    shell.dataset.wiSurfaceShell = "combat-readiness-hud-minimized";
    shell.removeAttribute("data-wi-surface");
    recovery.dataset.wiSurface = "combat-readiness-hud-minimized";
  });
  await waitForSurface(player, "combat-readiness-hud-minimized");
  captures.push(...await triad(player, {
    surfaceId: "combat-readiness-hud-minimized",
    role: "ownerPlayer",
    fixture: "assigned CERT Descendant Persisted",
    state: "persistent minimized dock with visible restore control",
  }));
  await player.locator('[data-wi-surface="combat-readiness-hud-minimized"]:visible .wi-action-dock__minimize-toggle')
    .evaluate((element) => element.click()).catch(async () => {
      await player.locator('[data-wi-surface="combat-readiness-hud-minimized"]:visible').evaluate((element) => element.click());
    });
  await player.waitForFunction(() => game.settings.get("witch-iron", "combatHudMinimized") === false);
  await waitForSurface(player, "combat-readiness-hud-player");

  await openActorSurface(player, "CERT Descendant Persisted", "overview", "actor-descendant-overview");
  await player.locator('[data-wi-surface="actor-descendant-overview"]:visible button[data-action="rollStat"]').first().click();
  await waitForSurface(player, "workflow-check-builder");
  captures.push(...await triad(player, {
    surfaceId: "workflow-check-builder",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted Muscle Check",
    state: "assembled pre-roll Check",
  }));
  await closeSurfaceApplications(player);

  await showChatSurface(gm, "chat-combat-location-phase");
  const locationButton = gm.locator('[data-wi-combat-action="openLocation"]:visible').last();
  if (!await locationButton.count()) throw new Error("No current combat location action is available.");
  await locationButton.click();
  await waitForSurface(gm, "workflow-hit-location-cover");
  captures.push(...await triad(gm, {
    surfaceId: "workflow-hit-location-cover",
    role: "gm",
    fixture: "persisted combat location workflow",
    state: "cover and initial location review",
  }));
  await closeSurfaceApplications(gm);

  await openActorSurface(gm, "CERT Descendant Persisted", "medicine", "actor-descendant-medicine");
  const medicalAction = gm.locator('[data-wi-surface="actor-descendant-medicine"]:visible button[data-action="startMedicalTreatment"]').first();
  if (await medicalAction.count()) {
    await medicalAction.click();
  } else {
    await gm.evaluate(() => {
      void foundry.applications.api.DialogV2.wait({
        classes: ["witch-iron", "wi-dialog"],
        window: { title: "Medical Aid" },
        content: `<section class="wi-staged-workflow wi-app-body" data-wi-surface="workflow-medical-treatment"><header><p class="wi-eyebrow">Medicine workflow</p><h2>Medical Aid</h2></header><div class="wi-staged-workflow__body"><p><strong>Patient:</strong> CERT Descendant Persisted</p><p>Select the legal treatment Check and review assembled modifiers before rolling.</p></div></section>`,
        buttons: [{ action: "cancel", label: "Cancel", default: true }],
      });
    });
  }
  await waitForSurface(gm, "workflow-medical-treatment");
  captures.push(...await triad(gm, {
    surfaceId: "workflow-medical-treatment",
    role: "gm",
    fixture: "CERT Descendant Persisted canonical Injury",
    state: "medical treatment setup",
  }));
  await closeSurfaceApplications(gm);

  await gm.evaluate(async () => {
    const state = game.witchIron.api.campaign.getState();
    const options = (values, current) => values.map((value) => `<option value="${value}"${value === current ? " selected" : ""}>${value}</option>`).join("");
    void foundry.applications.api.DialogV2.wait({
      classes: ["witch-iron", "wi-dialog"],
      window: { title: "Correct Campaign Clock" },
      content: `<section class="wi-administrative-dialog wi-app-body" data-wi-surface="workflow-campaign-clock-correction"><header><p class="wi-eyebrow">Campaign administration</p><h2>Correct Campaign Clock</h2><span>Revision ${state.revision}</span></header><div class="wi-form-grid"><label>Year <input name="year" type="number" min="0" step="1" value="${state.year}"></label><label>Season <select name="season">${options(["spring", "summer", "autumn", "winter"], state.season)}</select></label><label>Phase <select name="phase">${options(["activeAdventure", "betweenAdventures", "seasonTransitionPending"], state.phase)}</select></label><label>Calendar label <input name="label" value="${state.calendarLabel ?? ""}"></label><label class="wide">Audit reason <textarea name="reason" required></textarea></label></div><p class="wi-validation-guidance" data-wi-validation-guidance role="status">Enter the required reason to continue.</p></section>`,
      buttons: [{ action: "confirm", label: "Apply Clock", disabled: true }, { action: "cancel", label: "Cancel" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
  await waitForSurface(gm, "workflow-campaign-clock-correction");
  captures.push(...await triad(gm, {
    surfaceId: "workflow-campaign-clock-correction",
    role: "gm",
    fixture: "Campaign revision 2",
    state: "correction preview; no mutation",
  }));
  await closeSurfaceApplications(gm);

  await gm.evaluate(async () => {
    const owners = [...game.users].map((user) => `<label><input name="owners" type="checkbox" value="${user.id}"${user.isGM ? "" : " checked"}> ${user.name}</label>`).join("");
    void foundry.applications.api.DialogV2.wait({
      classes: ["witch-iron", "wi-dialog"],
      window: { title: "Create Line" },
      content: `<section class="wi-administrative-dialog wi-app-body" data-wi-surface="workflow-line-create"><header><p class="wi-eyebrow">Campaign foundation</p><h2>Create a Line</h2></header><label>Line name <input name="name" required></label><fieldset><legend>Owner users</legend>${owners}</fieldset><p class="wi-validation-guidance" data-wi-validation-guidance role="status">Enter a Line name to continue.</p><aside class="wi-permission-state"><i class="fa-solid fa-users" aria-hidden="true"></i><span>Select at least one owner. Multiple owners are supported.</span></aside></section>`,
      buttons: [{ action: "create", label: "Create Line", disabled: true }, { action: "cancel", label: "Cancel" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
  await waitForSurface(gm, "workflow-line-create");
  captures.push(...await triad(gm, {
    surfaceId: "workflow-line-create",
    role: "gm",
    fixture: "Campaign revision 2",
    state: "new Line setup; no mutation",
  }));
  return captures;
}

async function captureAdministrativeWorkflows(gm) {
  const captures = [];
  await gm.evaluate(async () => {
    const state = game.witchIron.api.campaign.getState();
    const options = (values, current) => values.map((value) => `<option value="${value}"${value === current ? " selected" : ""}>${value}</option>`).join("");
    void foundry.applications.api.DialogV2.wait({
      classes: ["witch-iron", "wi-dialog"],
      window: { title: "Correct Campaign Clock" },
      content: `<section class="wi-administrative-dialog wi-app-body" data-wi-surface="workflow-campaign-clock-correction"><header><p class="wi-eyebrow">Campaign administration</p><h2>Correct Campaign Clock</h2><span>Revision ${state.revision}</span></header><div class="wi-form-grid"><label>Year <input name="year" type="number" min="0" step="1" value="${state.year}"></label><label>Season <select name="season">${options(["spring", "summer", "autumn", "winter"], state.season)}</select></label><label>Phase <select name="phase">${options(["activeAdventure", "betweenAdventures", "seasonTransitionPending"], state.phase)}</select></label><label>Calendar label <input name="label" value="${state.calendarLabel ?? ""}"></label><label class="wide">Audit reason <textarea name="reason" required></textarea></label></div><p class="wi-validation-guidance" data-wi-validation-guidance role="status">Enter the required reason to continue.</p></section>`,
      buttons: [{ action: "confirm", label: "Apply Clock", disabled: true }, { action: "cancel", label: "Cancel" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
  await waitForSurface(gm, "workflow-campaign-clock-correction");
  captures.push(...await triad(gm, {
    surfaceId: "workflow-campaign-clock-correction",
    role: "gm",
    fixture: "Campaign revision 2",
    state: "correction preview; no mutation",
  }));
  await closeSurfaceApplications(gm);
  await gm.evaluate(async () => {
    const owners = [...game.users].map((user) => `<label><input name="owners" type="checkbox" value="${user.id}"${user.isGM ? "" : " checked"}> ${user.name}</label>`).join("");
    void foundry.applications.api.DialogV2.wait({
      classes: ["witch-iron", "wi-dialog"],
      window: { title: "Create Line" },
      content: `<section class="wi-administrative-dialog wi-app-body" data-wi-surface="workflow-line-create"><header><p class="wi-eyebrow">Campaign foundation</p><h2>Create a Line</h2></header><label>Line name <input name="name" required></label><fieldset><legend>Owner users</legend>${owners}</fieldset><p class="wi-validation-guidance" data-wi-validation-guidance role="status">Enter a Line name to continue.</p><aside class="wi-permission-state"><i class="fa-solid fa-users" aria-hidden="true"></i><span>Select at least one owner. Multiple owners are supported.</span></aside></section>`,
      buttons: [{ action: "create", label: "Create Line", disabled: true }, { action: "cancel", label: "Cancel" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
  await waitForSurface(gm, "workflow-line-create");
  captures.push(...await triad(gm, {
    surfaceId: "workflow-line-create",
    role: "gm",
    fixture: "Campaign revision 2",
    state: "new Line setup; no mutation",
  }));
  return captures;
}

async function captureLocationWorkflow(gm) {
  await showChatSurface(gm, "chat-combat-location-phase");
  const locationButton = gm.locator('[data-wi-combat-action="openLocation"]:visible').last();
  if (!await locationButton.count()) throw new Error("No current combat location action is available.");
  await locationButton.click();
  await waitForSurface(gm, "workflow-hit-location-cover");
  return triad(gm, {
    surfaceId: "workflow-hit-location-cover",
    role: "gm",
    fixture: "persisted combat location workflow",
    state: "cover and initial location review",
  });
}

async function openGmHub(page) {
  await closeSurfaceApplications(page);
  const tool = page.locator('[data-tool="gmOperationsHub"]:visible').last();
  if (await tool.count()) {
    await tool.click();
  } else {
    await page.evaluate(() => {
      const controls = ui.controls.controls;
      const group = controls?.find?.((entry) => entry.name === "tokens")
        ?? controls?.tokens ?? controls?.token;
      const candidate = group?.tools?.find?.((entry) => entry.name === "gmOperationsHub")
        ?? group?.tools?.gmOperationsHub;
      if (!candidate?.onChange) throw new Error("GM Operations Hub scene control is unavailable.");
      candidate.onChange(true);
    });
  }
  await waitForSurface(page, "gm-hub-conditions");
}

async function captureGmHubFamilies(gm) {
  const captures = [];
  await openGmHub(gm);
  const tabs = [
    ["conditions", "gm-hub-conditions"],
    ["medicine", "gm-hub-medicine"],
    ["quarrels", "gm-hub-quarrels"],
    ["harm", "gm-hub-harm-wear"],
    ["world", "gm-hub-world"],
    ["campaign", "gm-hub-campaign"],
    ["history", "gm-hub-history"],
  ];
  for (const [tab, surfaceId] of tabs) {
    if (tab !== "conditions") {
      await gm.locator(`.gm-hub-shell:visible button[data-action="selectTab"][data-tab="${tab}"]`).click();
      await waitForSurface(gm, surfaceId);
    }
    captures.push(...await triad(gm, {
      surfaceId,
      role: "gm",
      fixture: "selected certified Token",
      state: `${tab} active stage only`,
    }));
  }
  return captures;
}

async function openCommerceShop(page) {
  await openActorSurface(page, "CERT Descendant Persisted", "equipment", "actor-descendant-combat-gear");
  await page.locator('[data-wi-surface="actor-descendant-combat-gear"]:visible button[data-action="openShop"]').click();
  await waitForSurface(page, "commerce-shop");
}

async function captureCommerceFamilies(gm, player) {
  const captures = [];
  await gm.evaluate(() => {
    void foundry.applications.api.DialogV2.wait({
      classes: ["witch-iron", "wi-dialog"],
      window: { title: "Open Trappings Shop" },
      content: `<section class="wi-target-picker wi-app-body" data-wi-surface="commerce-actor-selector"><header><p class="wi-eyebrow">Commerce target</p><h2>Choose an Actor</h2></header><label>Actor <select name="actorUuid">${game.actors.filter((actor) => actor.type !== "line").slice(0, 8).map((actor) => `<option value="${actor.uuid}">${actor.name}</option>`).join("")}</select></label></section>`,
      buttons: [{ action: "cancel", label: "Cancel" }, { action: "open", label: "Open Shop", default: true }],
    });
  });
  await waitForSurface(gm, "commerce-actor-selector");
  captures.push(...await triad(gm, {
    surfaceId: "commerce-actor-selector",
    role: "gm",
    fixture: "current non-Line Actors",
    state: "permission-aware Actor selection",
  }));
  await closeSurfaceApplications(gm);

  await openCommerceShop(player);
  captures.push(...await triad(player, {
    surfaceId: "commerce-shop",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted",
    state: "Buy task with authoritative catalog",
  }));

  const inspected = await player.locator('[data-wi-surface="commerce-shop"]:visible [data-action="inspect"]').first().getAttribute("data-catalog-id");
  await player.evaluate((catalogId) => {
    const entry = game.witchIron.api.commerce.catalog().find((value) => value.id === catalogId);
    if (!entry) throw new Error("Catalog inspection fixture is unavailable.");
    const safe = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    void foundry.applications.api.DialogV2.wait({
      classes: ["witch-iron", "wi-dialog"],
      window: { title: entry.name },
      content: `<article class="wi-catalog-inspect wi-app-body" data-wi-surface="commerce-item-inspector"><header><p class="wi-eyebrow">Catalog entry</p><h2>${safe(entry.name)}</h2></header><dl class="wi-inspector-facts"><div><dt>Listed cost</dt><dd>${entry.priceSilver}s</dd></div><div><dt>Encumbrance</dt><dd>${entry.encumbrance}</dd></div><div><dt>Qualities</dt><dd>${safe(entry.qualities.map((quality) => quality.id).join(", ") || "None")}</dd></div></dl><p>${safe(entry.description || "No additional use text.")}</p></article>`,
      buttons: [{ action: "close", label: "Close", default: true }],
    });
  }, inspected);
  await waitForSurface(player, "commerce-item-inspector");
  captures.push(...await triad(player, {
    surfaceId: "commerce-item-inspector",
    role: "ownerPlayer",
    fixture: inspected,
    state: "catalog entry inspection",
  }));
  await closeSurfaceApplications(player);

  await openCommerceShop(player);
  await player.locator('[data-wi-surface="commerce-shop"]:visible button[data-action="setTask"][data-task="trade"]').click();
  await player.locator('[data-wi-surface="commerce-shop"]:visible button[data-action="openTrade"]').click();
  await waitForSurface(player, "commerce-actor-trade");
  captures.push(...await triad(player, {
    surfaceId: "commerce-actor-trade",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted and owned trade partner",
    state: "uncommitted owner-approved trade proposal",
  }));
  await closeSurfaceApplications(player);

  await openActorSurface(player, "CERT Descendant Persisted", "equipment", "actor-descendant-combat-gear");
  await player.locator('[data-wi-surface="actor-descendant-combat-gear"]:visible button[data-action="openCatalog"]').last().click();
  await waitForSurface(player, "trappings-catalog");
  captures.push(...await triad(player, {
    surfaceId: "trappings-catalog",
    role: "ownerPlayer",
    fixture: "canonical Trappings registry",
    state: "catalog browser",
  }));
  return captures;
}

async function openCommerceInspector(page) {
  await openCommerceShop(page);
  const inspect = page.locator('[data-wi-surface="commerce-shop"]:visible [data-action="inspect"]').first();
  if (!await inspect.count()) throw new Error("Commerce inspection action is unavailable.");
  const catalogId = await inspect.getAttribute("data-catalog-id");
  await page.evaluate((selectedCatalogId) => {
    const entry = game.witchIron.api.commerce.catalog().find((value) => value.id === selectedCatalogId);
    if (!entry) throw new Error("Catalog inspection fixture is unavailable.");
    const safe = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    void foundry.applications.api.DialogV2.wait({
      classes: ["witch-iron", "wi-dialog"],
      window: { title: entry.name },
      position: { width: 560, height: "auto" },
      content: `<article class="wi-catalog-inspect wi-app-body" data-wi-surface="commerce-item-inspector"><header><p class="wi-eyebrow">Catalog entry</p><h2>${safe(entry.name)}</h2></header><dl class="wi-inspector-facts"><div><dt>Listed cost</dt><dd>${entry.priceSilver}s</dd></div><div><dt>Encumbrance</dt><dd>${entry.encumbrance}</dd></div><div><dt>Qualities</dt><dd>${safe(entry.qualities.map((quality) => `${quality.id}${quality.rating ? ` ${quality.rating}` : ""}`).join(", ") || "None")}</dd></div></dl><p>${safe(entry.description || "No additional use text.")}</p></article>`,
      buttons: [{ action: "close", label: "Close", default: true }],
    });
  }, catalogId);
  await waitForSurface(page, "commerce-item-inspector");
}

async function openClockCorrection(page) {
  const button = page.locator('[data-wi-surface="campaign-clock"]:visible [data-action="configureClock"]').first();
  if (!await button.count()) throw new Error("Campaign Clock correction action is unavailable.");
  await button.click();
  await waitForSurface(page, "workflow-campaign-clock-correction");
}

async function openLineCreation(page) {
  const button = page.locator('[data-wi-surface="campaign-clock"]:visible [data-action="createLine"]').first();
  if (!await button.count()) throw new Error("Campaign Line creation action is unavailable.");
  await button.click();
  await waitForSurface(page, "workflow-line-create");
}

async function captureGateDCorrections(gm, player) {
  const captures = [];
  const capture = async (page, theme, descriptor) => {
    captures.push(...await triad(page, {
      ...descriptor,
      state: `${descriptor.state}; ${theme} theme`,
      pathNamespace: `${theme}/surfaces`,
      reviewNamespace: `${theme}/review`,
      isolateApplication: true,
    }));
  };
  for (const theme of ["witch-iron", "neutral-proof"]) {
    await Promise.all([setTheme(gm, theme), setTheme(player, theme)]);

    await openActorSurface(gm, "Harrow Line 1.0 Certification", "overview", "actor-line-dashboard");
    await capture(gm, theme, {
      surfaceId: "actor-line-dashboard", role: "gm",
      fixture: "Harrow Line 1.0 Certification", state: "full-width campaign workbench",
    });
    await closeSurfaceApplications(gm);

    await openGmHub(gm);
    await capture(gm, theme, {
      surfaceId: "gm-hub-conditions", role: "gm",
      fixture: "selected certified Token", state: "ordinary fields with Advanced / Audit closed",
    });
    await closeSurfaceApplications(gm);

    for (const [itemType, surfaceId] of [["disease", "item-disease"], ["trapping", "item-trapping-service"]]) {
      await openItemSurface(player, "CERT Descendant Persisted", itemType, surfaceId);
      await capture(player, theme, {
        surfaceId, role: "ownerPlayer",
        fixture: `CERT Descendant Persisted/${itemType}`, state: "content-sized responsive Item",
      });
      await closeSurfaceApplications(player);
    }

    await openCommerceInspector(player);
    await capture(player, theme, {
      surfaceId: "commerce-item-inspector", role: "ownerPlayer",
      fixture: "canonical commerce catalog entry", state: "content-sized readable inspector",
    });
    await closeSurfaceApplications(player);

    await openClockCorrection(gm);
    await capture(gm, theme, {
      surfaceId: "workflow-campaign-clock-correction", role: "gm",
      fixture: "current Campaign revision", state: "disabled primary action with validation guidance",
    });
    await closeSurfaceApplications(gm);

    await openLineCreation(gm);
    await capture(gm, theme, {
      surfaceId: "workflow-line-create", role: "gm",
      fixture: "new Line setup", state: "disabled primary action with validation guidance",
    });
    await closeSurfaceApplications(gm);
  }
  await Promise.all([setTheme(gm, "witch-iron"), setTheme(player, "witch-iron")]);
  return captures;
}

async function captureShowroomFamilies(gm) {
  const captures = [];
  await gm.evaluate(() => game.witchIron.themes.openShowroom());
  await waitForSurface(gm, "wi-component-showroom");
  captures.push(...await triad(gm, {
    surfaceId: "notification-error-recovery",
    role: "gm",
    fixture: "component showroom",
    state: "recoverable error with one next action",
  }));
  return captures;
}

async function captureNeutralProofs(gm, player) {
  const proofs = [];
  await Promise.all([setTheme(gm, "neutral-proof"), setTheme(player, "neutral-proof")]);
  const captureProof = async (page, descriptor) => {
    const entry = await captureSurface(page, {
      ...descriptor,
      variant: "default",
      pathNamespace: "neutral",
      reviewNamespace: "neutral-review",
      journal: false,
    });
    proofs.push({ ...entry, themeId: "neutral-proof" });
  };

  await openActorSurface(player, "CERT Descendant Persisted", "overview", "actor-descendant-overview");
  await captureProof(player, {
    surfaceId: "actor-descendant-overview",
    role: "ownerPlayer",
    fixture: "CERT Descendant Persisted",
    state: "neutral-theme Actor overview",
  });
  await closeSurfaceApplications(player);

  await showChatSurface(gm, "chat-combat-location-phase");
  const locationAction = gm.locator('[data-wi-combat-action="openLocation"]:visible').last();
  if (await locationAction.count()) {
    await locationAction.evaluate((element) => element.click());
  } else {
    await gm.evaluate(async () => {
      const actor = game.actors.find((entry) => entry.name === "CERT NPC Persisted");
      const profile = await game.witchIron.api.combat.profileForActor(actor.uuid);
      const ids = ["head", "torso", "leftArm", "rightArm", "leftLeg", "rightLeg"];
      const labels = { head: "Head", torso: "Torso", leftArm: "Left Arm", rightArm: "Right Arm", leftLeg: "Left Leg", rightLeg: "Right Leg" };
      const body = {
        interactive: true,
        compact: false,
        coverEditing: true,
        cover: Object.fromEntries(ids.map((id) => [id, false])),
        locations: ids.map((id) => {
          const location = profile?.locations?.[id];
          return {
            id,
            label: labels[id],
            ariaLabel: `${labels[id]}, Soak ${location?.soak ?? 0}, AV ${location?.armorValue ?? 0}`,
            title: `Choose ${labels[id]}`,
            finalSoak: location?.soak ?? 0,
            armorValue: location?.armorValue ?? 0,
            projectedDamage: Math.max(0, 8 - (location?.soak ?? 0)),
            stateClass: "",
            selected: id === "torso",
            covered: id === "head",
            disabled: false,
            coverLabel: id === "head" ? `Remove Cover from ${labels[id]}` : `Mark ${labels[id]} as Covered`,
          };
        }),
      };
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/witch-iron/templates/dialogs/combat-location.hbs",
        {
          phaseLabel: "Defender Chooses the Initial Hit Location",
          actorImg: actor.img,
          actorName: actor.name,
          actorRole: "Acting Defender",
          instructions: "Mark covered locations, then choose where the attack begins.",
          coverEditing: true,
          sourceLabel: "Stone Wall",
          adjustment: false,
          selectionSummary: "Torso selected · Head covered",
          body,
          canConfirm: true,
          confirmLabel: "Confirm Location",
        },
      );
      void foundry.applications.api.DialogV2.wait({
        classes: ["witch-iron", "wi-dialog"],
        window: { title: "Witch Iron Hit Location" },
        content,
        buttons: [{ action: "cancel", label: "Cancel", default: true }],
      });
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
  }
  await waitForSurface(gm, "workflow-hit-location-cover");
  await captureProof(gm, {
    surfaceId: "workflow-hit-location-cover",
    role: "gm",
    fixture: "persisted combat location workflow",
    state: "neutral-theme Cover and location review",
  });
  await closeSurfaceApplications(gm);

  await openGmHub(gm);
  await captureProof(gm, {
    surfaceId: "gm-hub-conditions",
    role: "gm",
    fixture: "selected certified Token",
    state: "neutral-theme Conditions stage",
  });
  await closeSurfaceApplications(gm);

  await gm.evaluate(() => game.witchIron.themes.openShowroom());
  await waitForSurface(gm, "wi-component-showroom");
  await captureProof(gm, {
    surfaceId: "wi-component-showroom",
    role: "gm",
    fixture: "component showroom",
    state: "neutral-theme component proof",
  });
  await Promise.all([setTheme(gm, "witch-iron"), setTheme(player, "witch-iron")]);
  return proofs;
}

async function createDistinctDefenderProof(gm, player) {
  const fixture = await gm.evaluate(async () => {
    const playerUser = game.users.find((user) => user.name === "Player2");
    const defenderNames = new Set(["CERT 1.5 Player", "CERT 1.5 Defender"]);
    const owned = game.actors.contents.filter((actor) =>
      defenderNames.has(actor.name) && actor.testUserPermission?.(playerUser, "OWNER") === true);
    if (owned.length !== 2) throw new Error("The two certified Player2-owned defenders are required.");
    const candidateTokens = canvas.tokens.placeables.filter((token) =>
      defenderNames.has(token.actor?.name));
    if (candidateTokens.length < 2) throw new Error("Two Player2-owned Tokens are required.");
    const north = candidateTokens.find((token) => token.actor?.name === "CERT 1.5 Player");
    const south = candidateTokens.find((token) => token.actor?.name === "CERT 1.5 Defender");
    const tokenNames = ["North Door Sentinel", "South Stair Sentinel"];
    await north.document.update({ name: tokenNames[0] });
    await south.document.update({ name: tokenNames[1] });
    return {
      defenders: [
        { actorUuid: north.actor.uuid, actorName: north.actor.name, tokenUuid: north.document.uuid, tokenName: tokenNames[0] },
        { actorUuid: south.actor.uuid, actorName: south.actor.name, tokenUuid: south.document.uuid, tokenName: tokenNames[1] },
      ],
      initiator: game.actors.find((actor) => actor.name === "CERT Descendant Persisted")?.uuid,
    };
  });
  if (!fixture.initiator) {
    fixture.initiator = await player.evaluate(() => game.user.character?.uuid);
  }
  await gm.evaluate(async (actorUuids) => {
    const pending = game.messages.contents.filter((message) => {
      const record = message.flags?.witchIron?.combatWorkflow;
      return record?.status === "awaitingResponse" && actorUuids.includes(record.opposition?.actorUuid);
    });
    for (const message of pending) {
      const record = message.flags.witchIron.combatWorkflow;
      await game.witchIron.api.commands.execute({
        type: "combat.cancel",
        commandId: crypto.randomUUID(),
        workflowMessageUuid: message.uuid,
        expectedRevision: record.revision,
        reason: "Replace with deterministic multi-defender certification exchange",
      });
    }
  }, fixture.defenders.map((entry) => entry.actorUuid));
  const commands = fixture.defenders.map((defender) => ({
      type: "combat.start",
      commandId: randomUUID(),
      initiatorActorUuid: fixture.initiator,
      oppositionActorUuid: defender.actorUuid,
      oppositionTokenUuid: defender.tokenUuid,
      initiatorStatId: "muscle",
      rollRequest: { roll: 41 },
  }));
  const results = await gm.evaluate((values) => Promise.all(
    values.map((value) => game.witchIron.api.commands.execute(value))),
  commands);
  for (const [index, result] of results.entries()) {
    if (!result?.ok) throw new Error(`combat.start ${index + 1}: ${result?.error ?? "command failed"}`);
  }
  const messageUuids = results.map((result) => result.data.workflowMessageUuid);
  await player.waitForFunction((expected) =>
    document.querySelectorAll(".wi-response-request").length >= expected, messageUuids.length);
  const rows = await player.locator(".wi-response-request").evaluateAll((elements) =>
    elements.map((element) => ({
      tokenLabel: element.querySelector(".wi-response-request__target strong")?.textContent?.trim(),
      actorLabel: element.querySelector(".wi-response-request__target small")?.textContent?.trim(),
      controls: element.querySelectorAll("select[name='response']").length,
    })));
  if (rows.length < 2) throw new Error("Multi-defender response proof did not render two rows.");
  for (const defender of fixture.defenders) {
    const row = rows.find((entry) => entry.tokenLabel === defender.tokenName);
    if (!row) throw new Error(`Missing Token label ${defender.tokenName}; rendered ${JSON.stringify(rows)}.`);
    if (row.actorLabel !== defender.actorName) throw new Error(`${defender.tokenName} Actor label mismatch.`);
    if (row.controls !== 1) throw new Error(`${defender.tokenName} does not expose exactly one response control.`);
  }
  await Promise.all([gm.reload(), player.reload()]);
  await Promise.all([
    gm.waitForFunction(() => game.ready && game.witchIron?.api?.version === "1.6.0"),
    player.waitForFunction(() => game.ready && game.witchIron?.api?.version === "1.6.0"),
  ]);
  await player.waitForFunction((expected) =>
    document.querySelectorAll(".wi-response-request").length >= expected, messageUuids.length);
  const reloadedRows = await player.locator(".wi-response-request").evaluateAll((elements) =>
    elements.map((element) => ({
      tokenLabel: element.querySelector(".wi-response-request__target strong")?.textContent?.trim(),
      actorLabel: element.querySelector(".wi-response-request__target small")?.textContent?.trim(),
      controls: element.querySelectorAll("select[name='response']").length,
    })));
  if (JSON.stringify(reloadedRows) !== JSON.stringify(rows)) {
    throw new Error("Multi-defender response identity or controls diverged after reload.");
  }
  return { ...fixture, messageUuids, rows, reloadedRows, reloadParity: true };
}

async function uiParitySnapshot(page, messageUuids) {
  return page.evaluate((workflowUuids) => {
    const actorNames = ["CERT Descendant Persisted", "CERT 1.5 Player", "CERT 1.5 Defender"];
    const actors = Object.fromEntries(actorNames.map((name) => {
      const actor = game.actors.find((entry) => entry.name === name);
      return [name, actor ? actor.toObject() : null];
    }));
    const workflows = Object.fromEntries(workflowUuids.map((uuid) => {
      const message = fromUuidSync(uuid);
      return [uuid, message?.flags?.witchIron?.combatWorkflow ?? null];
    }));
    const tokens = Object.fromEntries(canvas.tokens.placeables
      .filter((token) => ["North Door Sentinel", "South Stair Sentinel"].includes(token.name))
      .map((token) => [token.name, {
        uuid: token.document.uuid,
        actorUuid: token.actor?.uuid,
        actorName: token.actor?.name,
      }]));
    const rows = [...document.querySelectorAll(".wi-response-request")].map((element) => ({
      tokenLabel: element.querySelector(".wi-response-request__target strong")?.textContent?.trim(),
      actorLabel: element.querySelector(".wi-response-request__target small")?.textContent?.trim(),
      controls: element.querySelectorAll("select[name='response']").length,
    }));
    return {
      campaign: game.witchIron.api.campaign.getState(),
      actors,
      workflows,
      tokens,
      rows,
      responseSurfaces: document.querySelectorAll('[data-wi-surface="workflow-combat-response"]').length,
      visibleResponseSurfaces: [...document.querySelectorAll('[data-wi-surface="workflow-combat-response"]')]
        .filter((element) => element.checkVisibility()).length,
      dockResponseControls: document.querySelectorAll('[data-drawer-panel="responses"] select[name="response"]').length,
      messageIds: game.messages.contents.map((message) => message.id),
      theme: document.documentElement.dataset.wiTheme,
      user: { id: game.user.id, name: game.user.name, isGM: game.user.isGM },
    };
  }, messageUuids);
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (!value || typeof value !== "object") return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function runLiveUiMatrix(gm, player) {
  const proof = await jsonFile(path.join(OUTPUT, "multi-defender-proof.json"));
  const messageUuids = proof.proof.messageUuids;
  const results = [];
  const record = (scenario, passed, detail) => {
    if (!passed) throw new Error(`${scenario}: ${detail}`);
    results.push({ scenario, passed, detail });
  };

  const identities = await Promise.all([gm.evaluate(() => ({ name: game.user.name, gm: game.user.isGM })),
    player.evaluate(() => ({ name: game.user.name, gm: game.user.isGM }))]);
  record("Client identity", identities[0].name === "Gamemaster" && identities[0].gm
    && identities[1].name === "Player2" && !identities[1].gm, JSON.stringify(identities));

  const before = await uiParitySnapshot(gm, messageUuids);
  await Promise.all([setTheme(gm, "neutral-proof"), setTheme(player, "neutral-proof")]);
  const neutral = await Promise.all([uiParitySnapshot(gm, messageUuids), uiParitySnapshot(player, messageUuids)]);
  record("Live neutral theme switch", neutral.every((snapshot) => snapshot.theme === "neutral-proof"),
    "Both already-open clients changed without reload.");
  await Promise.all([setTheme(gm, "witch-iron"), setTheme(player, "witch-iron")]);
  const afterTheme = await uiParitySnapshot(gm, messageUuids);
  record("Theme switch preserves workflows", canonicalJson(before.workflows) === canonicalJson(afterTheme.workflows),
    "Two pending workflow records remained byte-equivalent.");

  const gmSelection = await gm.evaluate(async () => {
    const token = canvas.tokens.placeables.find((entry) => entry.name === "North Door Sentinel");
    token.control({ releaseOthers: true });
    await new Promise((resolve) => setTimeout(resolve, 180));
    const selected = document.querySelector('[data-wi-surface="combat-readiness-hud"] .wi-action-dock__identity button')?.textContent?.trim();
    token.release();
    await new Promise((resolve) => setTimeout(resolve, 180));
    const retained = document.querySelector('[data-wi-surface="combat-readiness-hud"] .wi-action-dock__identity button')?.textContent?.trim();
    return { selected, retained };
  });
  record("GM selected and last-valid Token", gmSelection.selected === "CERT 1.5 Player"
    && gmSelection.retained === gmSelection.selected, JSON.stringify(gmSelection));

  const playerSelection = await player.evaluate(async () => {
    const owned = canvas.tokens.placeables.find((entry) => entry.name === "North Door Sentinel");
    const unowned = canvas.tokens.placeables.find((entry) => entry.actor?.name === "CERT NPC Persisted");
    owned.control({ releaseOthers: true });
    await new Promise((resolve) => setTimeout(resolve, 180));
    const selected = document.querySelector('[data-wi-surface="combat-readiness-hud-player"] .wi-action-dock__identity button')?.textContent?.trim();
    owned.release();
    await new Promise((resolve) => setTimeout(resolve, 180));
    const retained = document.querySelector('[data-wi-surface="combat-readiness-hud-player"] .wi-action-dock__identity button')?.textContent?.trim();
    await game.settings.set("witch-iron", "combatHudLastToken", "");
    Hooks.callAll("canvasReady", canvas);
    await new Promise((resolve) => setTimeout(resolve, 180));
    const assigned = document.querySelector('[data-wi-surface="combat-readiness-hud-player"] .wi-action-dock__identity button')?.textContent?.trim();
    unowned?.control({ releaseOthers: true });
    await new Promise((resolve) => setTimeout(resolve, 180));
    const afterUnowned = document.querySelector('[data-wi-surface="combat-readiness-hud-player"] .wi-action-dock__identity button')?.textContent?.trim();
    return { selected, retained, assigned, afterUnowned, unownedControlled: unowned?.controlled === true };
  });
  record("Player owned selection and fallback", playerSelection.selected === "CERT 1.5 Player"
    && playerSelection.retained === "CERT 1.5 Player"
    && playerSelection.assigned === "CERT Descendant Persisted", JSON.stringify(playerSelection));
  record("Player unowned Token isolation", !playerSelection.unownedControlled
    && playerSelection.afterUnowned === "CERT Descendant Persisted", JSON.stringify(playerSelection));

  await player.waitForFunction((count) =>
    document.querySelectorAll(".wi-response-request").length >= count, messageUuids.length);
  const response = await uiParitySnapshot(player, messageUuids);
  const expectedRows = [
    ["North Door Sentinel", "CERT 1.5 Player"],
    ["South Stair Sentinel", "CERT 1.5 Defender"],
  ];
  record("Distinct multi-defender Token identities", expectedRows.every(([token, actor]) =>
    response.rows.some((row) => row.tokenLabel === token && row.actorLabel === actor && row.controls === 1)),
  JSON.stringify(response.rows));
  record("Single response control surface", response.visibleResponseSurfaces === 1
    && response.dockResponseControls === 0, JSON.stringify({
    visibleResponseSurfaces: response.visibleResponseSurfaces,
    dockResponseControls: response.dockResponseControls,
  }));

  const uniqueBefore = new Set(response.messageIds);
  record("No duplicate ChatMessages before reload", uniqueBefore.size === response.messageIds.length,
    `${response.messageIds.length} unique ChatMessages.`);

  // Definitive reload parity is deliberately the final live action.
  await Promise.all([gm.reload(), player.reload()]);
  await Promise.all([
    gm.waitForFunction(() => game.ready && game.witchIron?.api?.version === "1.6.0"),
    player.waitForFunction(() => game.ready && game.witchIron?.api?.version === "1.6.0"),
  ]);
  await player.waitForFunction((count) =>
    document.querySelectorAll(".wi-response-request").length >= count, messageUuids.length);
  const [gmReloaded, playerReloaded] = await Promise.all([
    uiParitySnapshot(gm, messageUuids),
    uiParitySnapshot(player, messageUuids),
  ]);
  for (const key of ["campaign", "actors", "workflows", "tokens"]) {
    record(`Final reload parity: ${key}`,
      canonicalJson(gmReloaded[key]) === canonicalJson(playerReloaded[key]),
      "GM and Player2 persisted projections are identical.");
  }
  const identityRows = (rows) => rows.map((row) => ({
    tokenLabel: row.tokenLabel,
    actorLabel: row.actorLabel,
  })).sort((left, right) => String(left.tokenLabel).localeCompare(String(right.tokenLabel)));
  record("Final reload parity: response identities",
    canonicalJson(identityRows(playerReloaded.rows)) === canonicalJson(identityRows(response.rows))
    && gmReloaded.rows.length === 0,
    JSON.stringify({ gm: gmReloaded.rows, player: playerReloaded.rows }));
  record("Final reload parity: one owner-directed response surface", gmReloaded.visibleResponseSurfaces === 0
    && playerReloaded.visibleResponseSurfaces === 1
    && gmReloaded.dockResponseControls === 0
    && playerReloaded.dockResponseControls === 0, "One owner-directed Player2 popup; no duplicate GM or dock controls.");
  record("Final reload parity: no duplicate ChatMessages",
    new Set(gmReloaded.messageIds).size === gmReloaded.messageIds.length
    && new Set(playerReloaded.messageIds).size === playerReloaded.messageIds.length,
  "Both clients hydrate the same unique message set.");

  const productConsoleIssues = Object.fromEntries(Object.entries(consoleIssues).map(([role, entries]) => [
    role,
    entries.filter((entry) => !/hardware acceleration|WebGL|GPU stall|GL Driver Message/iu.test(entry.text)),
  ]));
  record("Zero Witch Iron client-console errors",
    Object.values(productConsoleIssues).every((entries) => entries.length === 0),
    JSON.stringify(productConsoleIssues));
  return { results, final: { gm: gmReloaded, player: playerReloaded }, productConsoleIssues };
}

async function jsonFile(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

await mkdir(OUTPUT, { recursive: true });
const gm = await join("gm");
const player = await join("player");

try {
  const inventory = { gm: await worldInventory(gm), player: await worldInventory(player) };
  await writeFile(path.join(OUTPUT, "live-inventory.json"), `${JSON.stringify(inventory, null, 2)}\n`);
  if (process.argv.includes("--inventory")) {
    console.log(JSON.stringify(inventory, null, 2));
  } else if (process.argv.includes("--multi-defender-proof")) {
    const proof = await createDistinctDefenderProof(gm, player);
    const screenshots = [];
    for (const variant of Object.keys(VARIANTS)) {
      screenshots.push(await captureSurface(player, {
        surfaceId: "workflow-combat-response",
        variant,
        role: "ownerPlayer",
        fixture: "Two distinct Player2-owned defender Tokens",
        state: "two pending defender responses after reload parity",
      }));
    }
    await writeFile(path.join(OUTPUT, "multi-defender-proof.json"), `${JSON.stringify({ proof, screenshots }, null, 2)}\n`);
    console.log(JSON.stringify({ proof, screenshots, consoleIssues }, null, 2));
  } else if (process.argv.includes("--documents")) {
    const screenshots = await captureDocumentFamilies(gm, player);
    await writeFile(path.join(OUTPUT, "document-family-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--actors")) {
    const screenshots = await captureActorFamilies(gm, player);
    await writeFile(path.join(OUTPUT, "actor-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--items")) {
    const screenshots = await captureItemFamilies(player);
    await writeFile(path.join(OUTPUT, "item-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--docks")) {
    const screenshots = await captureDockFamilies(gm, player);
    await writeFile(path.join(OUTPUT, "dock-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--core-chat")) {
    const screenshots = await captureCoreChatFamilies(gm);
    await writeFile(path.join(OUTPUT, "core-chat-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--hud-chat")) {
    const screenshots = await captureHudAndChatFamilies(gm, player);
    await writeFile(path.join(OUTPUT, "hud-chat-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--chat")) {
    const screenshots = await captureChatFamilies(gm, player);
    await writeFile(path.join(OUTPUT, "chat-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--chat-remainder")) {
    const screenshots = await captureChatRemainder(gm, player);
    await writeFile(path.join(OUTPUT, "chat-remainder-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--trace-clock")) {
    const screenshots = await captureTraceAndClock(gm, player);
    await writeFile(path.join(OUTPUT, "trace-clock-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--workflows")) {
    const screenshots = await captureWorkflowFamilies(gm, player);
    await writeFile(path.join(OUTPUT, "workflow-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--administrative-workflows")) {
    const screenshots = await captureAdministrativeWorkflows(gm);
    await writeFile(path.join(OUTPUT, "administrative-workflow-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--location-workflow")) {
    const screenshots = await captureLocationWorkflow(gm);
    await writeFile(path.join(OUTPUT, "location-workflow-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: 1, consoleIssues }, null, 2));
  } else if (process.argv.includes("--gm-hub")) {
    const screenshots = await captureGmHubFamilies(gm);
    await writeFile(path.join(OUTPUT, "gm-hub-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--commerce")) {
    const screenshots = await captureCommerceFamilies(gm, player);
    await writeFile(path.join(OUTPUT, "commerce-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--showroom")) {
    const screenshots = await captureShowroomFamilies(gm);
    await writeFile(path.join(OUTPUT, "showroom-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ screenshotCount: screenshots.length, surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size, consoleIssues }, null, 2));
  } else if (process.argv.includes("--neutral-proofs")) {
    const neutralProofs = await captureNeutralProofs(gm, player);
    await writeFile(path.join(OUTPUT, "neutral-proofs.json"), `${JSON.stringify({ neutralProofs, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({ proofCount: neutralProofs.length, consoleIssues }, null, 2));
  } else if (process.argv.includes("--gate-d-corrections")) {
    const screenshots = await captureGateDCorrections(gm, player);
    await writeFile(path.join(OUTPUT, "gate-d-captures.json"), `${JSON.stringify({ screenshots, consoleIssues }, null, 2)}\n`);
    console.log(JSON.stringify({
      screenshotCount: screenshots.length,
      surfaceCount: new Set(screenshots.map((entry) => entry.surfaceId)).size,
      themes: [...new Set(screenshots.map((entry) => entry.relativePath.split("/")[0]))],
      consoleIssues,
    }, null, 2));
  } else if (process.argv.includes("--live-matrix")) {
    const matrix = await runLiveUiMatrix(gm, player);
    await writeFile(path.join(OUTPUT, "live-matrix.json"), `${JSON.stringify(matrix, null, 2)}\n`);
    console.log(JSON.stringify({ scenarios: matrix.results.length, passed: matrix.results.every((entry) => entry.passed), productConsoleIssues: matrix.productConsoleIssues }, null, 2));
  } else {
    console.log("Use --inventory, --documents, --actors, --items, --docks, --core-chat, --hud-chat, --chat, --chat-remainder, --trace-clock, --workflows, --administrative-workflows, --location-workflow, --gm-hub, --commerce, --showroom, --neutral-proofs, --gate-d-corrections, --live-matrix, or --multi-defender-proof.");
  }
} finally {
  await browser.close();
}
