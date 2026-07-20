import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const config = {
  baseUrl: process.env.FOUNDRY_URL ?? "http://127.0.0.1:30002",
  chrome: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  gm: process.env.FOUNDRY_GM ?? "Gamemaster",
  player: process.env.FOUNDRY_PLAYER ?? "Player2",
  descendantActorUuid: process.env.WI_DESCENDANT_UUID ?? "Actor.sfuAPqR1IrtaEeQ9",
  npcActorUuid: process.env.WI_NPC_UUID ?? "Actor.3XSAizmY6KYu2kCA",
  descendantTokenId: process.env.WI_DESCENDANT_TOKEN_ID ?? "G318WzWKAg2wiTaP",
  npcTokenId: process.env.WI_NPC_TOKEN_ID ?? "2tRJMI8CiIyLNZLU",
  output: path.resolve(process.env.WI_SCREENSHOT_DIR ?? "../Witch-Iron-Live-Certification"),
};

await mkdir(config.output, { recursive: true });
const browser = await chromium.launch({ executablePath: config.chrome, headless: true, args: ["--disable-gpu"] });
const report = { foundry: {}, workflow: {}, screenshots: [], console: { gm: [], player: [] } };

async function join(label, consoleTarget) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) consoleTarget.push({ type: message.type(), text: message.text() });
  });
  page.on("pageerror", (error) => consoleTarget.push({ type: "pageerror", text: error.stack ?? error.message }));
  await page.goto(`${config.baseUrl}/join`, { waitUntil: "domcontentloaded" });
  await page.selectOption('select[name="userid"]', { label });
  await Promise.all([page.waitForURL(/\/game(?:$|\?)/), page.click('button[name="join"]')]);
  await page.waitForFunction(() => game.ready && game.witchIron?.api?.version === "0.6.0");
  return page;
}

async function screenshot(locator, name) {
  const destination = path.join(config.output, name);
  await locator.evaluate(() => document.querySelectorAll(".notification").forEach((element) => element.remove()));
  await locator.scrollIntoViewIfNeeded();
  await locator.screenshot({ path: destination });
  report.screenshots.push(destination);
}

async function showChat(page) {
  await page.evaluate(async () => {
    await ui.sidebar.expand();
    ui.sidebar.changeTab("chat", "primary");
  });
  await page.locator("#chat").waitFor({ state: "visible" });
}

async function workflow(page, uuid) {
  return page.evaluate((value) => game.witchIron.api.combat.workflowForMessage(value), uuid);
}

async function waitForStatus(page, uuid, status) {
  await page.waitForFunction(
    async ({ uuid, status }) => (await game.witchIron.api.combat.workflowForMessage(uuid))?.status === status,
    { uuid, status },
    { timeout: 12_000 },
  );
  await page.waitForTimeout(250);
  return workflow(page, uuid);
}

async function execute(page, command) {
  const result = await page.evaluate((value) => game.witchIron.api.commands.execute(value), command);
  if (!result.ok) throw new Error(`${command.type} failed: ${result.error ?? "unknown error"}`);
  return result.data;
}

const gm = await join(config.gm, report.console.gm);
const player = await join(config.player, report.console.player);

try {
  report.foundry = await gm.evaluate(() => ({
    version: game.version,
    build: game.release?.build,
    systemVersion: game.witchIron.api.version,
    world: game.world.id,
  }));

  // Prove the player can discover and initiate combat through the actual ActorSheetV2 control.
  const existing = await gm.evaluate(() => game.messages.contents.map((message) => message.id));
  await player.evaluate(({ actorId, targetId }) => {
    canvas.tokens.get(targetId)?.setTarget(true, { releaseOthers: true });
    game.actors.get(actorId)?.sheet?.render(true);
  }, { actorId: config.descendantActorUuid.split(".").at(-1), targetId: config.npcTokenId });
  const sheet = player.locator(".witch-iron.actor-sheet").last();
  await sheet.locator(".wi-quick-combat").waitFor({ state: "visible" });
  await screenshot(sheet, "player-descendant-sheet-1366x768.png");
  await sheet.locator('[data-action="startAttack"]').click();
  await gm.waitForFunction((ids) => game.messages.contents.some((message) => !ids.includes(message.id) && message.flags?.witchIron?.combatWorkflow?.status === "awaitingResponse"), existing);
  const uiStarted = await gm.evaluate((ids) => {
    const message = game.messages.contents.find((entry) => !ids.includes(entry.id) && entry.flags?.witchIron?.combatWorkflow?.status === "awaitingResponse");
    return { uuid: message.uuid, revision: message.flags.witchIron.combatWorkflow.revision };
  }, existing);
  await execute(gm, { type: "combat.cancel", commandId: crypto.randomUUID(), workflowMessageUuid: uiStarted.uuid, expectedRevision: uiStarted.revision, reason: "Automated UI initiation check" });
  await player.evaluate((actorId) => game.actors.get(actorId)?.sheet?.close(), config.descendantActorUuid.split(".").at(-1));
  report.workflow.playerUiInitiation = "passed";

  // Use injected rolls for a repeatable visual and permission certification.
  const started = await execute(player, {
    type: "combat.start", commandId: crypto.randomUUID(), initiatorActorUuid: config.descendantActorUuid,
    oppositionActorUuid: config.npcActorUuid, initiatorStatId: "muscle", rollRequest: { roll: 41 },
  });
  const uuid = started.workflowMessageUuid;
  let record = started.workflow;
  record = await execute(gm, {
    type: "combat.respond", commandId: crypto.randomUUID(), workflowMessageUuid: uuid,
    expectedRevision: record.revision, oppositionStatId: "score", rollRequest: { roll: 99 },
  });

  await showChat(gm);
  const messageId = uuid.split(".").at(-1);
  const gmCard = gm.locator(`#chat .message[data-message-id="${messageId}"] .combat-workflow-card`);
  await gmCard.locator('[data-wi-combat-action="openLocation"]').waitFor({ state: "visible" });
  await screenshot(gmCard, "gm-defender-location-card.png");
  await gmCard.locator('[data-wi-combat-action="openLocation"]').click();
  const gmDialog = gm.locator("#witch-iron-combat-location");
  await gmDialog.waitFor({ state: "visible" });
  await screenshot(gmDialog, "gm-defender-location-dialog.png");
  await gmDialog.locator('button[data-action="selectLocation"][data-location="torso"]').click();
  await screenshot(gmDialog, "gm-defender-torso-selected.png");
  await gmDialog.locator('[data-action="confirmLocation"]').click();
  await gmDialog.waitFor({ state: "detached" });
  record = await waitForStatus(gm, uuid, "awaitingAdjustment");

  await showChat(player);
  const playerCard = player.locator(`#chat .message[data-message-id="${messageId}"] .combat-workflow-card`);
  await playerCard.locator('[data-wi-combat-action="openLocation"]').waitFor({ state: "visible" });
  await screenshot(playerCard, "player-attacker-location-card.png");
  await playerCard.locator('[data-wi-combat-action="openLocation"]').click();
  const playerDialog = player.locator("#witch-iron-combat-location");
  await playerDialog.waitFor({ state: "visible" });
  await screenshot(playerDialog, "player-attacker-location-dialog.png");
  await playerDialog.locator('button[data-action="selectLocation"][data-location="leftArm"]').click();
  await screenshot(playerDialog, "player-attacker-left-arm-preview.png");
  await playerDialog.locator('[data-action="confirmLocation"]').click();
  await playerDialog.waitFor({ state: "detached" });
  record = await waitForStatus(player, uuid, "awaitingBattleWear");

  record = await execute(player, {
    type: "combat.commitBattleWear", commandId: crypto.randomUUID(), workflowMessageUuid: uuid,
    expectedRevision: record.revision, role: "attacker", weaponWear: 0,
  });
  record = await execute(gm, {
    type: "combat.commitBattleWear", commandId: crypto.randomUUID(), workflowMessageUuid: uuid,
    expectedRevision: record.revision, role: "defender", armorWearAllocations: [],
  });
  record = await execute(gm, {
    type: "combat.resolve", commandId: crypto.randomUUID(), workflowMessageUuid: uuid,
    expectedRevision: record.revision, armorWearRolls: [], injuryRollRequest: { specificLocationRoll: 1 },
  });
  record = await waitForStatus(player, uuid, "resolved");
  await screenshot(playerCard, "player-resolved-combat-card-1366x768.png");

  await player.evaluate((tokenId) => {
    canvas.tokens.releaseAll();
    canvas.tokens.get(tokenId)?.control({ releaseOthers: true });
  }, config.descendantTokenId);
  const hud = player.locator("#witch-iron-combat-hud");
  await hud.waitFor({ state: "visible" });
  await player.waitForTimeout(350);
  await screenshot(hud, "player-combat-hud-1366x768.png");

  for (const viewport of [{ width: 1920, height: 1080 }, { width: 2560, height: 1440 }]) {
    await player.setViewportSize(viewport);
    await player.waitForTimeout(200);
    await screenshot(playerCard, `player-resolved-combat-card-${viewport.width}x${viewport.height}.png`);
    await screenshot(hud, `player-combat-hud-${viewport.width}x${viewport.height}.png`);
  }

  report.workflow = {
    ...report.workflow,
    uuid,
    playerLocationConfirmation: "passed",
    finalStatus: record.status,
    finalRevision: record.revision,
    finalLocation: record.location?.final,
    finalDamage: record.resolution?.finalDamage,
    severity: record.resolution?.severity,
  };
} finally {
  await writeFile(path.join(config.output, "live-certification-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
}

console.log(JSON.stringify(report, null, 2));
