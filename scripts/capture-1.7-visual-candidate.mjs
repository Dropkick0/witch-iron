import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FoundryClientSession, launchFoundryBrowser } from "./lib/foundry-client-session.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RUN_ID = `wi-170-visual-${Date.now()}-${randomUUID().slice(0, 8)}`;
const OUTPUT = path.resolve(process.env.WI_VISUAL_CANDIDATE_DIR ?? path.join(ROOT, "..", `Witch-Iron-1.7.0-Visual-Candidate-${RUN_ID}`));
const BASE_URL = process.env.FOUNDRY_URL ?? "http://127.0.0.1:30000";
const BROWSER = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const VIEWPORTS = Object.freeze({
  small: Object.freeze({ width: 1024, height: 768 }),
  default: Object.freeze({ width: 1440, height: 900 }),
  expanded: Object.freeze({ width: 1920, height: 1080 }),
});
const THEMES = Object.freeze(["witch-iron", "neutral-proof"]);
const LIVE_CERTIFICATION = process.env.WI_LIVE_CERT === "1";
const SURFACES = Object.freeze([
  Object.freeze({ id: "workflow-area-targeting", role: "gm", selector: '[data-wi-surface="workflow-area-targeting"]:visible', state: "area-preview" }),
  Object.freeze({ id: "workflow-combat-response", role: "player", selector: '[data-wi-surface="workflow-combat-response"]:visible', state: "two-defenders-pending" }),
  Object.freeze({ id: "chat-combat-exchange", role: "gm", selector: '[data-wi-surface="chat-combat-exchange"]:visible', state: "response-barrier" }),
  Object.freeze({ id: "drawer-combat-responses", role: "player", selector: '[data-wi-surface="drawer-combat-responses"]:visible', state: "two-defenders-pending" }),
  Object.freeze({ id: "workflow-combat-branch-intervention", role: "gm", selector: '[data-wi-surface="workflow-combat-branch-intervention"]:visible', state: "gm-branch-intervention" }),
  Object.freeze({ id: "chat-combat-exchange-terminal", role: "gm", selector: '[data-wi-surface="chat-combat-exchange-terminal"]:visible', state: "resolved" }),
  Object.freeze({ id: "item-weapon-area-setting", role: "gm", selector: '[data-wi-surface="item-weapon-area-setting"]:visible', state: "configured-area-weapon" }),
]);

const commitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
await rm(OUTPUT, { recursive: true, force: true });
await mkdir(path.join(OUTPUT, "screenshots"), { recursive: true });
await mkdir(path.join(OUTPUT, "review"), { recursive: true });
await mkdir(path.join(OUTPUT, "proof"), { recursive: true });

const browser = await launchFoundryBrowser(BROWSER);
const gm = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: "Gamemaster", role: "gm", expectedSystemVersion: "1.7.0" });
const player = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: "Player2", role: "player", expectedSystemVersion: "1.7.0" });
const screenshots = [];
const areaSelfTargetProofs = [];
const liveCertification = { reloadParity: [], commands: [], console: {} };
let fixture;
let workflowMessageUuid;
let failure;

function readPngDimensions(bytes) {
  if (bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || bytes.subarray(12, 16).toString("ascii") !== "IHDR") {
    throw new Error("review capture is not a valid PNG");
  }
  return Object.freeze({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });
}

try {
  console.log("stage: join clients");
  await Promise.all([gm.join(VIEWPORTS.default), player.join(VIEWPORTS.default)]);
  console.log("stage: create fixture");
  fixture = await createFixture(gm.page);
  console.log("stage: open Area Weapon setting");
  await openAreaWeaponSetting(gm.page, fixture);
  await captureSurface(SURFACES[6]);
  console.log("stage: captured Area Weapon setting");
  await closeDocumentWindows(gm.page);
  console.log("stage: open real Area dialog");
  await prepareAreaDialog(gm.page, fixture);
  await captureSurface(SURFACES[0]);
  areaSelfTargetProofs.push(await captureAreaSelfProof(gm.page, "enabled", fixture));
  console.log("stage: captured Area dialog");
  await gm.page.keyboard.press("Escape");
  await gm.page.locator(SURFACES[0].selector).waitFor({ state: "hidden", timeout: 5_000 });
  await closeDocumentWindows(gm.page);

  await setAreaIncludesSelf(gm.page, fixture, false);
  await prepareAreaDialog(gm.page, fixture);
  areaSelfTargetProofs.push(await captureAreaSelfProof(gm.page, "disabled", fixture));
  await gm.page.keyboard.press("Escape");
  await gm.page.locator(SURFACES[0].selector).waitFor({ state: "hidden", timeout: 5_000 });
  await closeDocumentWindows(gm.page);
  await setAreaIncludesSelf(gm.page, fixture, true);

  console.log("stage: start deterministic exchange");
  const started = await gm.page.evaluate(async (value) => game.witchIron.api.commands.execute({
    type: "combat.start",
    commandId: `${value.runId}-start`,
    initiatorActorUuid: value.attackerActorUuid,
    initiatorTokenUuid: value.attackerTokenUuid,
    initiatorStatId: "score",
    initiatorWeaponItemId: value.weaponItemId,
    attackMode: "ranged",
    areaCenter: { kind: "tokenCenter", sceneUuid: value.sceneUuid, tokenUuid: value.defenderTokenUuids[0] },
    rollRequest: { roll: 91 },
  }), { ...fixture, runId: RUN_ID });
  assert(started.ok, started.error ?? "Area exchange did not start.");
  workflowMessageUuid = started.data.workflowMessageUuid;
  console.log(`stage: exchange ${workflowMessageUuid}`);
  await gm.page.waitForFunction((uuid) => game.messages.get(uuid.split(".").at(-1))?.flags?.witchIron?.combatWorkflow?.schemaVersion === 4, workflowMessageUuid);
  if (LIVE_CERTIFICATION) {
    await certifyReloadParity("pending-responses");
    const deferred = await deferOwnedBranch(player.page, workflowMessageUuid, fixture.defenderActorUuid);
    liveCertification.commands.push({ stage: "deferred", ...deferred });
    await certifyReloadParity("deferred-response");
    const partial = await gmResolveOnePendingBranch(gm.page, workflowMessageUuid, deferred.defenderId);
    liveCertification.commands.push({ stage: "partially-completed", ...partial });
    await certifyReloadParity("partially-completed-responses");
  }
  await waitForPopup(player.page, workflowMessageUuid);
  await captureSurface(SURFACES[1]);
  console.log("stage: captured response popup");
  await player.page.keyboard.press("Escape");
  await player.page.locator(SURFACES[1].selector).waitFor({ state: "hidden", timeout: 5_000 });
  const gmResponsePrompt = gm.page.locator(SURFACES[1].selector);
  if (await gmResponsePrompt.count()) {
    await gm.page.keyboard.press("Escape");
    await gmResponsePrompt.waitFor({ state: "hidden", timeout: 5_000 });
  }

  await gm.showChat();
  await focusWorkflowCard(gm.page, workflowMessageUuid, "chat-combat-exchange");
  await captureSurface(SURFACES[2]);
  console.log("stage: captured active card");

  await openResponseDrawer(player.page, fixture);
  await captureSurface(SURFACES[3]);
  console.log("stage: captured response drawer");

  await gm.showChat();
  await focusWorkflowCard(gm.page, workflowMessageUuid, "chat-combat-exchange");
  const intervene = gm.page.locator(`[data-message-id="${workflowMessageUuid.split(".").at(-1)}"] [data-wi-combat-action="branchIntervene"]`).first();
  await intervene.click();
  await gm.page.locator(SURFACES[4].selector).waitFor({ state: "visible" });
  await captureSurface(SURFACES[4]);
  console.log("stage: captured branch intervention");
  await gm.page.keyboard.press("Escape");
  await gm.page.locator(SURFACES[4].selector).waitFor({ state: "hidden", timeout: 5_000 });

  await resolveAllBranches(gm.page, workflowMessageUuid);
  if (LIVE_CERTIFICATION) await certifyReloadParity("fully-resolved-exchange");
  console.log("stage: resolved exchange");
  await gm.showChat();
  await focusWorkflowCard(gm.page, workflowMessageUuid, "chat-combat-exchange-terminal");
  await captureSurface(SURFACES[5]);
  console.log("stage: captured terminal card");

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
      fixture: { defenderTokenLabels: fixture.defenderTokenNames, defenderActorName: fixture.defenderActorName, workflowMessageUuid },
    },
    surfaces: SURFACES.map(({ id, role, state }) => ({ id, role, state })),
    triads: SURFACES.flatMap((surface) => THEMES.map((themeId) => ({ surfaceId: surface.id, themeId, complete: true, variants: Object.keys(VIEWPORTS) }))),
    screenshots,
    areaSelfTargetProofs,
    liveCertification: LIVE_CERTIFICATION ? liveCertification : undefined,
    neutralProofs: [],
  };
  await writeFile(path.join(OUTPUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  if (LIVE_CERTIFICATION) {
    liveCertification.console = { gm: gm.consoleIssues, player: player.consoleIssues };
    const witchIronErrors = [...gm.consoleIssues, ...player.consoleIssues].filter((issue) => issue.type !== "warning" && /witch[ -]iron|systems\/witch-iron/iu.test(issue.text));
    assert(witchIronErrors.length === 0, `Witch Iron console errors: ${JSON.stringify(witchIronErrors)}`);
    await writeFile(path.join(OUTPUT, "live-certification.json"), `${JSON.stringify(liveCertification, null, 2)}\n`);
  }
} catch (error) {
  failure = error;
} finally {
  if (fixture && !gm.page?.isClosed()) await cleanupFixture(gm.page, fixture, workflowMessageUuid).catch((error) => { failure ??= error; });
  await Promise.allSettled([gm.close(), player.close()]);
  await browser.close();
}

if (failure) throw failure;
const zip = `${OUTPUT}.zip`;
execFileSync("powershell.exe", ["-NoProfile", "-Command", `Compress-Archive -Path '${OUTPUT.replaceAll("'", "''")}\\*' -DestinationPath '${zip.replaceAll("'", "''")}' -Force`], { stdio: "inherit" });
const zipBytes = await readFile(zip);
console.log(JSON.stringify({ ok: true, output: OUTPUT, zip, zipSha256: createHash("sha256").update(zipBytes).digest("hex"), screenshots: screenshots.length }, null, 2));

async function workflowFingerprint(page, uuid) {
  return page.evaluate(async (workflowUuid) => {
    const message = game.messages.get(workflowUuid.split(".").at(-1));
    const view = await game.witchIron.api.combat.workflowForMessage(workflowUuid);
    return {
      messageUuid: message?.uuid,
      schemaVersion: view?.schemaVersion,
      status: view?.status,
      revision: view?.revision,
      targetPolicy: view?.targetPolicy,
      areaCenter: view?.areaCenter,
      sharedCosts: view?.sharedCosts,
      currentDefenderId: view?.currentDefenderId,
      defenders: view?.defenders,
    };
  }, uuid);
}

async function certifyReloadParity(label) {
  const before = { gm: await workflowFingerprint(gm.page, workflowMessageUuid), player: await workflowFingerprint(player.page, workflowMessageUuid) };
  await Promise.all([gm.reload(), player.reload()]);
  await Promise.all([gm.page.waitForTimeout(750), player.page.waitForTimeout(750)]);
  const after = { gm: await workflowFingerprint(gm.page, workflowMessageUuid), player: await workflowFingerprint(player.page, workflowMessageUuid) };
  assert(JSON.stringify(before.gm) === JSON.stringify(after.gm), `${label}: GM workflow fingerprint changed across reload. Before=${JSON.stringify(before.gm)} After=${JSON.stringify(after.gm)}`);
  assert(JSON.stringify(before.player) === JSON.stringify(after.player), `${label}: Player2 workflow fingerprint changed across reload. Before=${JSON.stringify(before.player)} After=${JSON.stringify(after.player)}`);
  liveCertification.reloadParity.push({ label, gm: after.gm, player: after.player });
}

async function deferOwnedBranch(page, uuid, actorUuid) {
  return page.evaluate(async ({ workflowUuid, ownerActorUuid }) => {
    const view = await game.witchIron.api.combat.workflowForMessage(workflowUuid);
    const branch = view.defenders.find((entry) => entry.participant?.actorUuid === ownerActorUuid && entry.responseState === "pending");
    if (!branch) throw new Error("No Player2-owned Area branch is available to defer.");
    const result = await game.witchIron.api.commands.execute({
      type: "combat.response.defer", commandId: `live-defer-${crypto.randomUUID()}`, workflowMessageUuid: workflowUuid,
      expectedRevision: view.revision, defenderId: branch.defenderId, expectedDefenderRevision: branch.revision,
    });
    if (!result.ok) throw new Error(result.error ?? "Player2 defer failed.");
    return { defenderId: branch.defenderId, revision: result.data.revision };
  }, { workflowUuid: uuid, ownerActorUuid: actorUuid });
}

async function gmResolveOnePendingBranch(page, uuid, excludedDefenderId) {
  return page.evaluate(async ({ workflowUuid, excluded }) => {
    const view = await game.witchIron.api.combat.workflowForMessage(workflowUuid);
    const branch = view.defenders.find((entry) => entry.defenderId !== excluded && entry.responseState === "pending");
    if (!branch) throw new Error("No second Area branch is available for partial completion.");
    const result = await game.witchIron.api.commands.execute({
      type: "combat.response.gmResolve", commandId: `live-partial-${crypto.randomUUID()}`, workflowMessageUuid: workflowUuid,
      expectedRevision: view.revision, defenderId: branch.defenderId, expectedDefenderRevision: branch.revision,
      oppositionStatId: "quickness", responseManeuver: "dodge", rollRequest: { roll: 1 },
    });
    if (!result.ok) throw new Error(result.error ?? "Partial GM resolution failed.");
    return { defenderId: branch.defenderId, revision: result.data.revision };
  }, { workflowUuid: uuid, excluded: excludedDefenderId });
}

async function createFixture(page) {
  return page.evaluate(async (runId) => {
    const qaTokenNames = new Set(["Area Artillerist (QA)", "Reserve Artillerist (QA)", "North Gate Warden (QA)", "South Gate Warden (QA)"]);
    for (const scene of game.scenes.contents) {
      const staleTokenIds = scene.tokens.filter((token) => token.name.startsWith("wi-170-visual-") || qaTokenNames.has(token.name)).map((token) => token.id);
      if (staleTokenIds.length) await scene.deleteEmbeddedDocuments("Token", staleTokenIds);
    }
    for (const actor of game.actors.filter((entry) => entry.name.startsWith("wi-170-visual-"))) await actor.delete();
    for (const actor of game.actors.contents) {
      const staleItemIds = actor.items.filter((item) => item.name.startsWith("wi-170-visual-") || item.name === "Blackpowder Bomb (QA)").map((item) => item.id);
      if (staleItemIds.length) await actor.deleteEmbeddedDocuments("Item", staleItemIds);
    }
    for (const message of game.messages.filter((entry) => JSON.stringify(entry.flags?.witchIron ?? {}).includes("wi-170-visual-"))) await message.delete();
    const playerUser = game.users.find((user) => user.name === "Player2");
    const assigned = playerUser?.character;
    const defender = assigned?.testUserPermission?.(playerUser, "OWNER") === true
      ? assigned
      : game.actors.find((actor) => actor.type !== "line" && actor.testUserPermission?.(playerUser, "OWNER") === true);
    const attacker = game.actors.find((actor) => actor.type === "npc" && actor.uuid !== defender?.uuid);
    const scene = canvas.scene;
    if (!playerUser || !attacker || !defender || !scene) throw new Error("Visual certification requires Player2, an owned Descendant, a certified NPC, and an active Scene.");
    const [weapon] = await attacker.createEmbeddedDocuments("Item", [{ name: "Blackpowder Bomb (QA)", type: "weapon", system: {
      schemaVersion: 5, baseDamage: 6, wear: 0, maximumWear: 6, equipped: true, range: 60,
      attackMode: "ranged", checkStatId: "score", catalogId: "", catalogVersion: "",
      configurationStatus: "configured", mechanicsSource: "explicit", traitIds: ["area:2"], encumbrance: 0,
      areaIncludesSelf: true,
      weaponUse: { shotCapacity: 6, loadedShots: 6, reloadAttacksRequired: 0, reloadAttacksSpent: 0, readyAttacksRequired: 0, readyAttacksSpent: 0 }, description: "Disposable visual-certification fixture.",
    } }]);
    const grid = Number(canvas.grid?.size ?? 100);
    const dimensions = scene.dimensions;
    const occupied = [...scene.tokens].map((token) => ({ x: Number(token.x), y: Number(token.y) }));
    const candidates = [];
    for (let y = dimensions.sceneY + grid; y <= dimensions.sceneY + dimensions.sceneHeight - grid * 2; y += grid * 3) {
      for (let x = dimensions.sceneX + grid; x <= dimensions.sceneX + dimensions.sceneWidth - grid * 5; x += grid * 3) {
        const minimumDistance = occupied.length ? Math.min(...occupied.map((point) => Math.hypot(point.x - x, point.y - y))) : Number.POSITIVE_INFINITY;
        candidates.push({ x, y, minimumDistance });
      }
    }
    candidates.sort((left, right) => right.minimumDistance - left.minimumDistance || left.y - right.y || left.x - right.x);
    const { x, y } = candidates[0] ?? { x: dimensions.sceneX + grid, y: dimensions.sceneY + grid };
    const created = await scene.createEmbeddedDocuments("Token", [
      { name: "Area Artillerist (QA)", actorId: attacker.id, actorLink: true, x, y, hidden: false },
      { name: "Reserve Artillerist (QA)", actorId: attacker.id, actorLink: true, x: x + grid, y, hidden: false },
      { name: "North Gate Warden (QA)", actorId: defender.id, actorLink: true, x: x + grid * 2, y, hidden: false },
      { name: "South Gate Warden (QA)", actorId: defender.id, actorLink: true, x: x + grid * 3, y, hidden: false },
    ]);
    const tokenNamed = (name) => {
      const token = created.find((entry) => entry.name === name);
      if (!token) throw new Error(`Visual fixture Token was not created: ${name}`);
      return token;
    };
    const attackerToken = tokenNamed("Area Artillerist (QA)");
    const sameActorToken = tokenNamed("Reserve Artillerist (QA)");
    const defenderTokens = [tokenNamed("North Gate Warden (QA)"), tokenNamed("South Gate Warden (QA)")];
    return {
      sceneUuid: scene.uuid,
      attackerActorUuid: attacker.uuid,
      attackerTokenUuid: attackerToken.uuid,
      weaponItemId: weapon.id,
      defenderActorUuid: defender.uuid,
      defenderActorName: defender.name,
      sameActorTokenUuid: sameActorToken.uuid,
      sameActorTokenName: sameActorToken.name,
      defenderTokenUuids: defenderTokens.map((token) => token.uuid),
      defenderTokenNames: defenderTokens.map((token) => token.name),
      tokenIds: created.map((token) => token.id),
      initialMessageIds: game.messages.contents.map((message) => message.id),
    };
  }, RUN_ID);
}

async function openAreaWeaponSetting(page, value) {
  await page.evaluate(async (fixtureValue) => {
    const actor = await fromUuid(fixtureValue.attackerActorUuid);
    const item = actor?.items.get(fixtureValue.weaponItemId);
    if (!item) throw new Error("The Area Weapon fixture is missing.");
    item.sheet.render(true);
  }, value);
  const application = page.locator('.application:has([data-wi-surface="item-weapon"])').last();
  await application.waitFor({ state: "visible" });
  await application.locator('[data-action="setWeaponMode"][data-mode="advanced"]').first().click();
  const setting = page.locator(SURFACES[6].selector).last();
  await setting.waitFor({ state: "visible" });
  const help = setting.locator("details");
  if (!(await help.evaluate((element) => element.open))) await help.locator("summary").click();
}

async function closeDocumentWindows(page) {
  const applications = page.locator('.application:has([data-wi-surface^="actor-"]), .application:has([data-wi-surface="item-weapon"])');
  for (let index = (await applications.count()) - 1; index >= 0; index -= 1) {
    const application = applications.nth(index);
    const close = application.locator('.window-header [data-action="close"], .window-header .close').last();
    if (await close.count()) await close.click();
  }
  await applications.first().waitFor({ state: "hidden", timeout: 5_000 }).catch(() => undefined);
}

async function setAreaIncludesSelf(page, value, enabled) {
  await page.evaluate(async ({ fixtureValue, next }) => {
    const actor = await fromUuid(fixtureValue.attackerActorUuid);
    const item = actor?.items.get(fixtureValue.weaponItemId);
    if (!item) throw new Error("The Area Weapon fixture is missing.");
    await item.update({ "system.areaIncludesSelf": next });
  }, { fixtureValue: value, next: enabled });
}

async function captureAreaSelfProof(page, state, value) {
  const locator = page.locator(SURFACES[0].selector).last();
  await locator.waitFor({ state: "visible" });
  const details = locator.locator("details");
  if (!(await details.evaluate((element) => element.open))) await details.locator("summary").click();
  const names = await details.locator("li").allTextContents();
  const relativePath = `proof/area-self-target-${state}.png`;
  const absolutePath = path.join(OUTPUT, relativePath);
  await locator.screenshot({ path: absolutePath });
  const bytes = await readFile(absolutePath);
  return {
    case: state,
    relativePath,
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    attackingTokenName: "Area Artillerist (QA)",
    sameActorTokenName: value.sameActorTokenName,
    visibleTokenNames: names.map((name) => name.trim()),
    attackingTokenIncluded: names.some((name) => name.trim() === "Area Artillerist (QA)"),
    sameActorTokenIncluded: names.some((name) => name.trim() === value.sameActorTokenName),
  };
}

async function prepareAreaDialog(page, value) {
  await page.evaluate(async (fixtureValue) => {
    const attacker = await fromUuid(fixtureValue.attackerTokenUuid);
    const center = await fromUuid(fixtureValue.defenderTokenUuids[0]);
    attacker.object.control({ releaseOthers: true });
    center.object.setTarget(true, { releaseOthers: true, groupSelection: false });
    const actor = await fromUuid(fixtureValue.attackerActorUuid);
    actor.sheet.render(true);
  }, value);
  const sheet = page.locator('.application:has([data-wi-surface="actor-descendant-overview"]), .application:has([data-wi-surface="actor-npc-overview"])').last();
  await sheet.waitFor({ state: "visible" });
  const tab = sheet.locator('[data-tab="equipment"]').first();
  await tab.click();
  const attack = sheet.locator(`[data-action="startAttack"][data-item-id="${value.weaponItemId}"]`).first();
  await attack.waitFor({ state: "visible" });
  await attack.click();
  const builder = page.locator('[data-wi-surface="workflow-check-builder"]:visible');
  await builder.waitFor({ state: "visible" });
  await builder.locator('[data-action="rollCheck"]').click();
  try {
    await page.locator('[data-wi-surface="workflow-area-targeting"]:visible').waitFor({ state: "visible", timeout: 10_000 });
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      notifications: Array.from(document.querySelectorAll("#notifications .notification")).map((node) => node.textContent?.trim()),
      surfaces: Array.from(document.querySelectorAll("[data-wi-surface]")).map((node) => ({ surface: node.getAttribute("data-wi-surface"), text: node.textContent?.trim().slice(0, 300) })),
    }));
    console.error("Area dialog diagnostic", JSON.stringify(diagnostic, null, 2));
    throw error;
  }
}

async function resolveAllBranches(page, uuid) {
  for (;;) {
    const view = await page.evaluate(async (workflowUuid) => game.witchIron.api.combat.workflowForMessage(workflowUuid), uuid);
    const persistedOrder = await page.evaluate((workflowUuid) => {
      const stored = game.messages.get(workflowUuid.split(".").at(-1))?.flags?.witchIron?.combatWorkflow;
      const record = foundry.data.operators?.ForcedReplacement?.get?.(stored) ?? stored;
      return {
        currentDefenderId: record?.currentDefenderId,
        defenders: record?.defenders?.map((entry) => ({
          defenderId: entry.defenderId,
          status: entry.status,
          revision: entry.revision,
          participant: { actorUuid: entry.participant.actorUuid },
        })) ?? [],
      };
    }, uuid);
    if (view.status === "resolved") return;
    const branch = view.status === "awaitingResponses"
      ? view.defenders.find((entry) => entry.responseState === "pending" || entry.responseState === "deferred")
      : undefined;
    let command;
    if (branch) command = { type: "combat.response.gmResolve", defenderId: branch.defenderId,
      expectedDefenderRevision: branch.revision, oppositionStatId: "quickness", responseManeuver: "dodge", rollRequest: { roll: 1 } };
    else if (view.status === "awaitingBranchCover") {
      const selected = persistedOrder.defenders.find((entry) => entry.defenderId === persistedOrder.currentDefenderId && entry.status === "awaitingCoverReview")
        ?? view.defenders.find((entry) => entry.status === "awaitingCoverReview");
      if (!selected) throw new Error("No Area branch is awaiting Cover review.");
      command = { type: "combat.cover.confirm", defenderId: selected.defenderId, expectedDefenderRevision: selected.revision,
        actingDefenderActorUuid: selected.participant.actorUuid,
        locations: { head: false, torso: false, leftArm: false, rightArm: false, leftLeg: false, rightLeg: false } };
    } else if (view.status === "awaitingSharedWeaponWear") {
      command = { type: "combat.commitBattleWear", role: "attacker", weaponWear: 0,
        expectedSharedCostRevision: view.sharedCosts.revision };
    } else if (view.status === "active") {
      const selected = persistedOrder.defenders.find((entry) => entry.defenderId === persistedOrder.currentDefenderId && entry.status === "awaitingArmorWear")
        ?? view.defenders.find((entry) => entry.status === "awaitingArmorWear");
      if (!selected) throw new Error("No active Area branch is awaiting Armor Wear.");
      command = { type: "combat.commitBattleWear", role: "defender", defenderId: selected.defenderId,
        expectedDefenderRevision: selected.revision, armorWearAllocations: [] };
    } else throw new Error(`No deterministic visual-fixture transition exists for ${view.status}.`);
    const result = await page.evaluate(async ({ workflowUuid, revision, command }) => {
      const response = await game.witchIron.api.commands.execute({ ...command,
        commandId: `visual-gm-transition-${crypto.randomUUID()}`,
        workflowMessageUuid: workflowUuid, expectedRevision: revision });
      return { ok: response.ok, error: response.error };
    }, { workflowUuid: uuid, revision: view.revision, command });
    assert(result.ok, `${result.error ?? "GM branch transition failed."} Command: ${JSON.stringify(command)} Persisted order: ${JSON.stringify(persistedOrder)}`);
  }
}

async function waitForPopup(page, uuid) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const popup = page.locator('[data-wi-surface="workflow-combat-response"]:visible');
    await popup.waitFor({ state: "visible", timeout: 10_000 });
    if (await popup.locator(`[data-message-uuid="${uuid}"]`).count()) return;
    await page.keyboard.press("Escape");
  }
  throw new Error("The schema-4 response popup was not delivered.");
}

async function openResponseDrawer(page, fixtureValue) {
  if (await page.locator('[data-wi-surface="workflow-combat-response"]:visible').count()) {
    await page.keyboard.press("Escape");
    await page.locator('[data-wi-surface="workflow-combat-response"]:visible').waitFor({ state: "hidden", timeout: 5_000 });
  }
  await page.evaluate(async (value) => {
    if (game.settings.get("witch-iron", "combatHudMinimized") === true) await game.settings.set("witch-iron", "combatHudMinimized", false);
    const token = await fromUuid(value.defenderTokenUuids[0]);
    token?.object?.control({ releaseOthers: true });
    Hooks.callAll("witchIron.responsePromptChanged", false);
  }, fixtureValue);
  await page.waitForTimeout(750);
  const dock = page.locator("#witch-iron-combat-hud:visible");
  await dock.waitFor({ state: "visible" });
  const button = dock.locator('[data-dock-drawer][data-drawer="responses"]');
  await button.waitFor({ state: "visible" });
  await button.click();
  await page.locator('[data-wi-surface="drawer-combat-responses"]:visible').waitFor({ state: "visible" });
}

async function focusWorkflowCard(page, uuid, surfaceId) {
  const id = uuid.split(".").at(-1);
  const card = page.locator(`[data-message-id="${id}"] [data-wi-surface="${surfaceId}"]`).last();
  await card.waitFor({ state: "visible", timeout: 10_000 });
  await card.scrollIntoViewIfNeeded();
}

async function captureSurface(surface) {
  if (process.env.WI_VISUAL_FAST === "1") return;
  const session = surface.role === "gm" ? gm : player;
  for (const themeId of THEMES) {
    await Promise.all([gm.setTheme(themeId), player.setTheme(themeId)]);
    for (const [variant, viewport] of Object.entries(VIEWPORTS)) {
      await Promise.all([gm.page.setViewportSize(viewport), player.page.setViewportSize(viewport)]);
      const locator = surfaceLocator(session.page, surface);
      await locator.waitFor({ state: "visible", timeout: 10_000 });
      await locator.scrollIntoViewIfNeeded().catch(() => undefined);
      await centerApplication(session.page, surface.selector);
      const identity = await locator.evaluate((element, expectedSurfaceId) => {
        const actualSurfaceId = element.getAttribute("data-wi-surface");
        if (actualSurfaceId !== expectedSurfaceId) throw new Error(`Review crop resolved ${actualSurfaceId ?? "no surface"}; expected ${expectedSurfaceId}.`);
        const heading = element.querySelector("h1, h2, legend, header strong, .wi-eyebrow")?.textContent?.trim() ?? "";
        if (!heading) throw new Error(`Review crop for ${expectedSurfaceId} has no identifying heading.`);
        const content = element.getBoundingClientRect();
        const application = element.closest(".application")?.getBoundingClientRect() ?? content;
        const box = (value) => ({ x: value.x, y: value.y, width: value.width, height: value.height });
        return { surfaceId: actualSurfaceId, heading, content: box(content), application: box(application) };
      }, surface.id);
      const base = `${surface.id}--${themeId}--${variant}.png`;
      const fullPath = path.join(OUTPUT, "screenshots", base);
      const reviewPath = path.join(OUTPUT, "review", base);
      await session.page.screenshot({ path: fullPath });
      const originalViewport = session.page.viewportSize();
      const isolatedChatCard = surface.id.startsWith("chat-combat-exchange");
      if (isolatedChatCard) await isolateChatCardForReview(session.page, locator);
      try {
        let reviewBox = await locator.boundingBox();
        if (!reviewBox || reviewBox.width <= 0 || reviewBox.height <= 0) throw new Error(`Review crop for ${surface.id} has no visible bounding box.`);
        if (isolatedChatCard && originalViewport && reviewBox.y + reviewBox.height > originalViewport.height) {
          await session.page.setViewportSize({ width: originalViewport.width, height: Math.ceil(reviewBox.y + reviewBox.height) });
          reviewBox = await locator.boundingBox();
          if (!reviewBox || reviewBox.width <= 0 || reviewBox.height <= 0) throw new Error(`Expanded review crop for ${surface.id} has no visible bounding box.`);
        }
        await session.page.screenshot({ path: reviewPath, clip: reviewBox });
      } finally {
        if (isolatedChatCard) await restoreChatCardAfterReview(session.page);
        if (originalViewport && (session.page.viewportSize()?.width !== originalViewport.width || session.page.viewportSize()?.height !== originalViewport.height)) {
          await session.page.setViewportSize(originalViewport);
        }
      }
      const bytes = await readFile(fullPath);
      const reviewBytes = await readFile(reviewPath);
      const reviewDimensions = readPngDimensions(reviewBytes);
      screenshots.push({
        surfaceId: surface.id,
        themeId,
        variant,
        viewport,
        width: viewport.width,
        height: viewport.height,
        browserZoom: "100%",
        devicePixelRatio: 1,
        applicationContentBox: identity.content,
        applicationBoundingBox: identity.application,
        reviewSurfaceId: identity.surfaceId,
        reviewHeading: identity.heading,
        role: surface.role,
        state: surface.state,
        disclosureLevel: "normal",
        sourceRevision: commitSha,
        relativePath: `screenshots/${base}`,
        reviewRelativePath: `review/${base}`,
        reviewWidth: reviewDimensions.width,
        reviewHeight: reviewDimensions.height,
        reviewBytes: reviewBytes.byteLength,
        reviewSha256: createHash("sha256").update(reviewBytes).digest("hex"),
        bytes: bytes.byteLength,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }
  }
}

function surfaceLocator(page, surface) {
  if (surface.id.startsWith("chat-combat-exchange") && workflowMessageUuid) {
    const messageId = workflowMessageUuid.split(".").at(-1);
    return page.locator(`[data-message-id="${messageId}"] [data-wi-surface="${surface.id}"]:visible`).last();
  }
  return page.locator(surface.selector).last();
}

async function isolateChatCardForReview(page, locator) {
  await locator.evaluate((element) => {
    const placeholder = document.createComment("wi-review-card-placeholder");
    element.parentNode?.insertBefore(placeholder, element);
    const host = document.createElement("div");
    host.dataset.wiReviewHost = "true";
    host.dataset.messageId = element.closest("[data-message-id]")?.getAttribute("data-message-id") ?? "";
    host.style.cssText = "position:absolute;inset:0 auto auto 0;width:320px;z-index:2147483647;padding:0;background:var(--wi-color-surface);";
    document.body.append(host);
    host.append(element);
    globalThis.__wiReviewCard = { element, placeholder, host };
  });
}

async function restoreChatCardAfterReview(page) {
  await page.evaluate(() => {
    const review = globalThis.__wiReviewCard;
    if (!review) return;
    review.placeholder.parentNode?.insertBefore(review.element, review.placeholder);
    review.placeholder.remove();
    review.host.remove();
    delete globalThis.__wiReviewCard;
  });
}

async function centerApplication(page, selector) {
  await page.evaluate((value) => {
    const target = document.querySelector(value.replace(":visible", ""));
    const app = target?.closest(".application");
    if (!app) return;
    const rect = app.getBoundingClientRect();
    const left = Math.max(8, (innerWidth - Math.min(rect.width, innerWidth - 16)) / 2);
    const top = Math.max(8, (innerHeight - Math.min(rect.height, innerHeight - 16)) / 2);
    app.style.left = `${left}px`;
    app.style.top = `${top}px`;
  }, selector);
}

async function cleanupFixture(page, value, uuid) {
  await page.evaluate(async ({ fixtureValue, workflowUuid, runId }) => {
    const scene = await fromUuid(fixtureValue.sceneUuid);
    await scene?.deleteEmbeddedDocuments("Token", fixtureValue.tokenIds.filter((id) => scene.tokens.get(id)));
    const attacker = await fromUuid(fixtureValue.attackerActorUuid);
    if (attacker?.items.get(fixtureValue.weaponItemId)) await attacker.deleteEmbeddedDocuments("Item", [fixtureValue.weaponItemId]);
    const initial = new Set(fixtureValue.initialMessageIds);
    for (const message of game.messages.contents.filter((entry) => !initial.has(entry.id) && (entry.uuid === workflowUuid || JSON.stringify(entry.flags?.witchIron ?? {}).includes(runId)))) await message.delete();
  }, { fixtureValue: value, workflowUuid: uuid, runId: RUN_ID });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
