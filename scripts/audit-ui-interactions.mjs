import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { archiveEvidence, AUDIT_VIEWPORTS, sha256File, UiInteractionReport } from "./lib/ui-interaction-report.mjs";
import { FoundryClientSession, launchFoundryBrowser } from "./lib/foundry-client-session.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = parseArgs(process.argv.slice(2));
const config = {
  baseUrl: args.url ?? process.env.FOUNDRY_URL ?? "http://127.0.0.1:30000",
  gm: args.gm ?? process.env.FOUNDRY_GM ?? "Gamemaster",
  player: args.player ?? process.env.FOUNDRY_PLAYER ?? "Player2",
  gmPassword: args.gmPassword ?? process.env.FOUNDRY_GM_PASSWORD ?? "",
  playerPassword: args.playerPassword ?? process.env.FOUNDRY_PLAYER_PASSWORD ?? "",
  browser: args.browser ?? process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  evidence: path.resolve(args.evidence ?? process.env.WI_UI_AUDIT_DIR ?? path.join(ROOT, "..", "Witch-Iron-2.0.0-Interaction-Audit")),
  version: "2.0.0",
};
const runId = `wi-200-${Date.now()}-${randomUUID().slice(0, 8)}`;
const commitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const report = new UiInteractionReport({ outputDirectory: config.evidence, runId, commitSha });
await report.initialize();
const browser = await launchFoundryBrowser(config.browser);
const gm = new FoundryClientSession({ browser, baseUrl: config.baseUrl, userName: config.gm, password: config.gmPassword, role: "gm", expectedSystemVersion: config.version });
const player = new FoundryClientSession({ browser, baseUrl: config.baseUrl, userName: config.player, password: config.playerPassword, role: "player", expectedSystemVersion: config.version });
let createdMessageIds = [];
let initialState;
let workflowUuid;

try {
  await Promise.all([gm.join(AUDIT_VIEWPORTS.default), player.join(AUDIT_VIEWPORTS.default)]);
  report.report.clients.gm = await gm.inventory();
  report.report.clients.player = await player.inventory();
  report.report.console = { gm: gm.consoleIssues, player: player.consoleIssues };
  await report.scenario("foundry-and-client-identity", async () => {
    assert(report.report.clients.gm.foundryBuild === 365, "Foundry build is not 365.");
    assert(report.report.clients.gm.user.isGM, "GM client is not a Gamemaster.");
    assert(!report.report.clients.player.user.isGM, "Player client unexpectedly has GM authority.");
    assert(report.report.clients.gm.systemVersion === config.version, "GM system version mismatch.");
    assert(report.report.clients.player.systemVersion === config.version, "Player system version mismatch.");
    return report.report.clients;
  });

  initialState = await snapshotAuditState(gm.page, player.page);

  await report.scenario("gm-hub-native-pointer-and-keyboard-selection", async () => {
    await openGmHub(gm.page);
    const select = gm.page.locator('.gm-hub-shell:visible select[name="providerId"]');
    await select.waitFor({ state: "visible" });
    const beforeNode = await select.evaluate((element) => {
      element.dataset.wiAuditNode = crypto.randomUUID();
      const index = element.selectedIndex;
      return { id: element.dataset.wiAuditNode, value: element.value, direction: index >= element.options.length - 1 ? "ArrowUp" : "ArrowDown" };
    });
    await gm.startEventTrace(".gm-hub-shell");
    const box = await select.boundingBox();
    assert(box, "GM Hub provider select has no pointer box.");
    await gm.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await gm.page.mouse.down();
    await gm.page.mouse.up();
    const openedNode = await select.evaluate((element) => element.dataset.wiAuditNode);
    assert(openedNode === beforeNode.id, "Provider node was replaced while its native menu opened.");
    await gm.page.keyboard.press(beforeNode.direction);
    await gm.page.keyboard.press("Enter");
    await gm.page.waitForTimeout(250);
    const trace = await gm.stopEventTrace();
    const current = gm.page.locator('.gm-hub-shell:visible select[name="providerId"]');
    const after = await current.evaluate((element) => ({ value: element.value, focused: document.activeElement === element }));
    const changes = trace.filter((entry) => entry.type === "change" && entry.phase === "bubble");
    assert(changes.length <= 1, `Provider committed ${changes.length} changes.`);
    assert(after.value !== beforeNode.value, "Provider selection did not commit a different value.");
    assert(after.focused, "Provider focus was not restored after committed render.");
    assert(trace.some((entry) => entry.type === "pointerdown"), "No real provider pointerdown was observed.");

    await gm.startEventTrace(".gm-hub-shell");
    await current.focus();
    await gm.page.keyboard.press("ArrowDown");
    await gm.page.keyboard.press("Enter");
    await gm.page.waitForTimeout(250);
    const keyboardTrace = await gm.stopEventTrace();
    assert(keyboardTrace.some((entry) => entry.type === "keydown" && entry.key === "ArrowDown"), "No native keyboard navigation was observed.");
    return { beforeNode, after, pointerTrace: trace, keyboardTrace };
  });

  await report.scenario("campaign-clock-containment-help-and-validation", async () => {
    await closeApplication(gm.page, "witch-iron-gm-operations-hub");
    const clock = gm.page.locator('[data-wi-surface="campaign-clock"]:visible');
    await clock.waitFor({ state: "visible" });
    const geometry = await clock.evaluate((root) => {
      const content = root.getBoundingClientRect();
      const controls = [...root.querySelectorAll("button,input,select,textarea")].filter((element) => element.checkVisibility()).map((element) => {
        const rect = element.getBoundingClientRect();
        return { tag: element.tagName, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
      });
      return { content: { left: content.left, right: content.right, top: content.top, bottom: content.bottom }, controls };
    });
    for (const control of geometry.controls) {
      assert(control.left >= geometry.content.left - 1 && control.right <= geometry.content.right + 1, `Clock ${control.tag} escaped horizontally.`);
      assert(control.height >= 32, `Clock ${control.tag} is smaller than 32 CSS pixels.`);
    }
    const help = clock.locator("[popovertarget]");
    await help.click();
    const overlay = gm.page.locator("#witch-iron-clock-help:popover-open");
    await overlay.waitFor({ state: "visible" });
    const overlayBox = await overlay.boundingBox();
    const viewport = gm.page.viewportSize();
    assert(overlayBox.x >= 8 && overlayBox.y >= 8, "Clock help violates the top/left viewport margin.");
    assert(overlayBox.x + overlayBox.width <= viewport.width - 8 && overlayBox.y + overlayBox.height <= viewport.height - 8, "Clock help violates the bottom/right viewport margin.");
    await gm.page.keyboard.press("Escape");
    const revision = await gm.page.evaluate(() => game.witchIron.api.campaign.getState().revision);
    const configure = clock.locator('button[data-action="configureClock"]');
    if (await configure.count()) {
      await configure.click();
      const dialog = gm.page.locator('[data-wi-surface="workflow-campaign-clock-correction"]:visible');
      await dialog.waitFor({ state: "visible" });
      const primary = gm.page.locator('.application:has([data-wi-surface="workflow-campaign-clock-correction"]) button[data-action="confirm"]');
      assert(await primary.isVisible(), "Clock primary action disappeared while invalid.");
      assert(await primary.isDisabled(), "Clock primary action should be disabled while invalid.");
      assert((await dialog.locator("[data-wi-validation-guidance]").textContent())?.trim(), "Clock validation guidance is empty.");
      await gm.page.locator('.application:has([data-wi-surface="workflow-campaign-clock-correction"]) button[data-action="cancel"]').click();
      await dialog.waitFor({ state: "hidden" });
    }
    assert(await gm.page.evaluate(() => game.witchIron.api.campaign.getState().revision) === revision, "Clock audit mutated campaign state.");
    await captureSurfaceMatrix({
      auditReport: report,
      gmSession: gm,
      playerSession: player,
      surface: { id: "campaign-clock", client: gm, selector: '[data-wi-surface="campaign-clock"]:visible' },
    });
    await Promise.all([
      gm.page.setViewportSize(AUDIT_VIEWPORTS.default),
      player.page.setViewportSize(AUDIT_VIEWPORTS.default),
      gm.setTheme("witch-iron"),
      player.setTheme("witch-iron"),
    ]);
    return { geometry, overlay: overlayBox };
  });

  await report.scenario("world-workflow-clarity-and-responsive-controls", async () => {
    const results = {};
    const surfaceIds = { time: "advance-time-dialog", needs: "actor-needs", travel: "travel-planner", terrain: "terrain-challenge", storm: "storm-action", season: "season-dashboard" };
    const selectedToken = await gm.page.evaluate(() => {
      const representedPlayer = [...game.users].find((entry) => entry.name === "Player2");
      const token = canvas.tokens.placeables.find((entry) => entry.actor?.type === "descendant"
        && representedPlayer && entry.actor?.testUserPermission?.(representedPlayer, "OWNER") === true);
      if (!token) return null;
      token.control({ releaseOthers: true });
      return { tokenUuid: token.document.uuid, tokenName: token.name, actorName: token.actor?.name ?? "" };
    });
    assert(selectedToken, "World workflow audit requires one owned Descendant Token on the active Scene.");
    for (const mode of ["time", "needs", "travel", "terrain", "storm", "season"]) {
      await gm.page.evaluate((surfaceMode) => Hooks.callAll("witchIron.openWorldSurface", surfaceMode), mode);
      const surface = gm.page.locator(`[data-wi-surface="${surfaceIds[mode]}"]:visible`);
      await surface.waitFor({ state: "visible" });
      results[mode] = await auditWorldWorkflowSurface(surface, mode);
      await closeApplication(gm.page, `witch-iron-world-${mode}`);
    }
    return { selectedToken, surfaces: results };
  });

  await report.scenario("world-outcome-transitions-and-reload-parity", async () => {
    return auditWorldOutcomeTransitions(gm.page, player.page, runId);
  });

  await report.scenario("dock-hotbar-geometry-native-macro-and-fallbacks", async () => {
    await player.page.waitForSelector("#witch-iron-combat-hud");
    const geometry = await dockGeometry(player.page);
    assert(Math.abs(geometry.hotbarCenter - geometry.usableCenter) <= 2, `Hotbar center drifted ${Math.abs(geometry.hotbarCenter - geometry.usableCenter)}px.`);
    assert(Math.abs(geometry.reserveCenter - geometry.hotbarCenter) <= 2, `Dock reserve drifted ${Math.abs(geometry.reserveCenter - geometry.hotbarCenter)}px.`);
    assert(geometry.slots.length >= 10, "Foundry slots 1–0 are not all visible.");
    const macro = await proveNativeMacroShortcut(player.page, runId);
    const fallback = await proveActorFallbacks(gm.page, player.page);
    return { geometry, macro, fallback };
  });

  const workflow = await report.scenario("single-target-response-setup", async () => {
    const value = await createAuditWorkflow(gm.page, player.page, runId, { initiatorRoll: 91 });
    workflowUuid = value.workflowMessageUuid;
    createdMessageIds.push(workflowUuid.split(".").at(-1));
    await player.showChat();
    await player.page.waitForSelector('[data-wi-surface="workflow-combat-response"]', { timeout: 10_000 });
    return value;
  });

  if (workflow) {
    await report.scenario("exact-36-image-responsive-theme-matrix", () => captureMatrix({ report, gm, player, workflowUuid }));
    await report.scenario("response-escape-recovery-and-reload", async () => {
      await player.reload();
      await player.showChat();
      await waitForWorkflowResponsePrompt(player.page, workflowUuid);
      const before = await workflowView(player.page, workflowUuid);
      await player.page.keyboard.press("Escape");
      await player.page.waitForFunction(() => !document.querySelector('[data-wi-surface="workflow-combat-response"]'));
      const afterEscape = await workflowView(player.page, workflowUuid);
      assert(afterEscape.revision === before.revision && afterEscape.status === "awaitingResponse", "Escape mutated the workflow.");
      const card = player.page.locator(`[data-message-id="${workflowUuid.split(".").at(-1)}"] [data-wi-surface="chat-combat-workflow"]`);
      await card.waitFor({ state: "visible" });
      await card.locator('[data-wi-response-fields] select').waitFor({ state: "visible", timeout: 5_000 }).catch(async (error) => {
        const diagnostics = await responseSurfaceDiagnostics(player.page, workflowUuid);
        throw new Error(`Persistent response form did not recover: ${JSON.stringify(diagnostics)}\n${error instanceof Error ? error.message : String(error)}`);
      });
      assert(await card.locator('[data-wi-response-fields] select').count() === 1, "Persistent card did not recover one response form.");
      await player.reload();
      await player.showChat();
      const afterReload = await workflowView(player.page, workflowUuid);
      assert(afterReload.status === "awaitingResponse" && afterReload.revision === before.revision, "Awaiting-response reload parity failed.");
      return { before, afterEscape, afterReload };
    });

    await report.scenario("response-submit-duplicate-prevention-and-resolved-reload", async () => {
      const before = await workflowView(player.page, workflowUuid);
      const result = await player.page.evaluate(async ({ uuid, revision }) => game.witchIron.api.commands.execute({
        type: "combat.respond",
        commandId: `audit-response-${crypto.randomUUID()}`,
        workflowMessageUuid: uuid,
        expectedRevision: revision,
        oppositionStatId: "muscle",
        responseManeuver: "lightFoot",
        rollRequest: { roll: 31 },
      }), { uuid: workflowUuid, revision: before.revision });
      assert(result.ok, result.error ?? "Response command failed.");
      const resolved = await workflowView(player.page, workflowUuid);
      assert(resolved.status === "resolved", `Expected resolved workflow, received ${resolved.status}.`);
      await Promise.all([gm.reload(), player.reload()]);
      const [gmView, playerView] = await Promise.all([workflowView(gm.page, workflowUuid), workflowView(player.page, workflowUuid)]);
      assert(JSON.stringify(gmView) === JSON.stringify(playerView), "GM/Player resolved workflow parity failed.");
      report.report.persistenceComparison.resolved = { gm: gmView, player: playerView, equal: true };
      return { before, resolved, commandCount: 1 };
    });
  }

  await report.scenario("after-response-reload-and-unauthorized-fail-closed", async () => {
    const landed = await createAuditWorkflow(gm.page, player.page, `${runId}-landed`, { initiatorRoll: 31 });
    const uuid = landed.workflowMessageUuid;
    createdMessageIds.push(uuid.split(".").at(-1));
    const response = await player.page.evaluate(async ({ uuid: messageUuid, revision }) => game.witchIron.api.commands.execute({
      type: "combat.respond", commandId: `audit-landed-${crypto.randomUUID()}`, workflowMessageUuid: messageUuid,
      expectedRevision: revision, oppositionStatId: "muscle", responseManeuver: "dodge", rollRequest: { roll: 91 },
    }), { uuid, revision: landed.workflow.revision });
    assert(response.ok, response.error ?? "Landed response failed.");
    await Promise.all([gm.reload(), player.reload()]);
    const [gmView, playerView] = await Promise.all([workflowView(gm.page, uuid), workflowView(player.page, uuid)]);
    assert(JSON.stringify(gmView) === JSON.stringify(playerView), "After-response reload parity failed.");
    const unauthorized = await createUnauthorizedWorkflowAndAttempt(gm.page, player.page, `${runId}-unauthorized`);
    createdMessageIds.push(unauthorized.messageId);
    assert(!unauthorized.result.ok, "Unauthorized response unexpectedly succeeded.");
    return { gmView, playerView, unauthorized };
  });

  await report.scenario("theme-reduced-motion-and-shared-geometry", async () => {
    const result = await player.page.evaluate(async () => {
      const rows = [...document.querySelectorAll("[data-wi-row]")].filter((element) => element.checkVisibility()).slice(0, 4);
      return {
        theme: document.documentElement.dataset.wiTheme,
        rows: rows.map((element) => {
          const style = getComputedStyle(element);
          return { borderWidth: style.borderWidth, borderRadius: style.borderRadius, paddingBlock: style.paddingBlock, paddingInline: style.paddingInline };
        }),
        motion: {
          fast: getComputedStyle(document.documentElement).getPropertyValue("--wi-motion-fast").trim(),
          normal: getComputedStyle(document.documentElement).getPropertyValue("--wi-motion-normal").trim(),
          reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
        },
      };
    });
    return result;
  });
} finally {
  await cleanupAudit(gm.page, player.page, initialState, createdMessageIds, runId).then((value) => { report.report.cleanup = value; }).catch((error) => {
    report.report.cleanup = { ok: false, error: error instanceof Error ? error.stack ?? error.message : String(error) };
  });
  report.report.console = { gm: gm.consoleIssues, player: player.consoleIssues };
  await Promise.allSettled([gm.close(), player.close()]);
  await browser.close();
}

const completed = await report.finish();
const zip = archiveEvidence(config.evidence);
const zipDigest = await sha256File(zip);
console.log(JSON.stringify({
  ok: completed.ok,
  scenarios: completed.report.summary,
  evidenceDirectory: config.evidence,
  zip,
  zipSha256: zipDigest.sha256,
}, null, 2));
if (!completed.ok || report.report.cleanup?.ok !== true || gm.consoleIssues.some(productConsoleIssue) || player.consoleIssues.some(productConsoleIssue)) process.exitCode = 1;

async function auditWorldWorkflowSurface(surface, mode) {
  const result = await surface.evaluate((root, surfaceMode) => {
    const visible = (selector) => [...root.querySelectorAll(selector)].filter((element) => element.checkVisibility());
    const text = root.innerText.replace(/\s+/g, " ").trim();
    const normalizedText = text.toLocaleLowerCase();
    const controls = visible("button,input,select,textarea").map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName,
        name: element.getAttribute("name") ?? "",
        action: element.dataset.action ?? "",
        disabled: "disabled" in element && element.disabled,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      };
    });
    const primaryActions = visible(".wi-primary-action");
    const disabledPrimaries = primaryActions.filter((element) => element.disabled);
    const guidance = visible(".wi-validation-hint").map((element) => element.textContent?.trim()).filter(Boolean);
    const bounds = root.getBoundingClientRect();
    return {
      mode: surfaceMode,
      text,
      controls,
      primaryActionCount: primaryActions.length,
      disabledPrimaryCount: disabledPrimaries.length,
      guidance,
      rawImplementationTokens: ["awaitingInput", "awaitingResponse", "pendingProvider", "oneForGroup", "activeAdventure"].filter((token) => text.includes(token)),
      rawUuidVisible: /(?:Actor|Token|Item|ChatMessage)\.[A-Za-z0-9]{8,}/.test(text),
      hasTargets: normalizedText.includes("targets"),
      hasPreview: normalizedText.includes("preview"),
      hasNextStep: /what happens next|next:|next consequence|next\b/.test(normalizedText),
      hasSeasonQueue: normalizedText.includes("advance seasons & send actions") && normalizedText.includes("your season"),
      horizontalOverflow: root.scrollWidth > root.clientWidth + 1,
      escapedControls: controls.filter((control) => control.left < bounds.left - 1 || control.right > bounds.right + 1).length,
      editableDerivedInputs: visible('[name="bandId"],[name="lengthCount"],[name="navigationHits"],[name="encounterChecks"],[name="rationUnits"]')
        .filter((element) => !element.closest("details")).map((element) => element.getAttribute("name")),
      needRatings: visible(".wi-needs-grid meter").length,
      needConsequences: visible(".wi-consequence-preview").length,
    };
  }, mode);
  assert(result.rawImplementationTokens.length === 0, `${mode} exposes raw implementation tokens: ${result.rawImplementationTokens.join(", ")}.`);
  assert(!result.rawUuidVisible, `${mode} exposes a raw document UUID.`);
  assert(!result.horizontalOverflow, `${mode} has horizontal overflow.`);
  assert(result.escapedControls === 0, `${mode} has ${result.escapedControls} controls outside its surface.`);
  assert(result.editableDerivedInputs.length === 0, `${mode} exposes editable derived values: ${result.editableDerivedInputs.join(", ")}.`);
  if (["time", "travel", "terrain", "storm"].includes(mode)) {
    assert(result.hasTargets, `${mode} is missing its Targets stage. Visible text: ${result.text.slice(0, 500)}`);
    assert(result.hasPreview, `${mode} is missing its Preview stage. Visible text: ${result.text.slice(0, 500)}`);
    assert(result.hasNextStep, `${mode} is missing next-action guidance.`);
    assert(result.primaryActionCount === 1, `${mode} exposes ${result.primaryActionCount} primary actions instead of one.`);
    assert(result.disabledPrimaryCount === 0 || result.guidance.length > 0, `${mode} disables its primary action without guidance.`);
  }
  if (mode === "season") {
    assert(result.hasSeasonQueue, "Season does not expose the GM advance action and independent player queue.");
    assert(result.primaryActionCount >= 1 && result.primaryActionCount <= 2, `season exposes ${result.primaryActionCount} primary actions instead of the campaign action and optional owned-Actor action.`);
    assert(result.disabledPrimaryCount === 0 || result.guidance.length > 0, "season disables its primary action without guidance.");
  }
  if (mode === "needs") {
    assert(result.needRatings >= 5, "Needs does not show all five ratings.");
    assert(result.needConsequences >= 5, "Needs does not show the next consequence for all five Needs.");
  }
  return result;
}

async function auditWorldOutcomeTransitions(gmPage, playerPage, runIdValue) {
  const prepared = await gmPage.evaluate(async (auditId) => {
    const copy = (value) => structuredClone(value);
    const campaignBefore = copy(game.settings.get("witch-iron", "campaignState"));
    const representedPlayer = [...game.users].find((entry) => entry.name === "Player2");
    const token = canvas.tokens.placeables.find((entry) => entry.actor?.type === "descendant"
      && representedPlayer && entry.actor?.testUserPermission?.(representedPlayer, "OWNER") === true);
    if (!token?.actor || !representedPlayer) throw new Error("World outcome audit requires a Player2-owned Descendant Token.");
    const actor = token.actor;
    const survivalBefore = copy(actor.system.survival);
    const commandPrefix = `${auditId}-world-${crypto.randomUUID()}`;
    const execute = async (command) => {
      const result = await game.witchIron.api.commands.execute(command);
      if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
      return result;
    };
    try {
      const needsBefore = await game.witchIron.api.needs.get(actor.uuid);
      await execute({ type: "needs.fulfill", schemaVersion: 1, commandId: `${commandPrefix}-needs`, expectedRevision: needsBefore.revision, actorUuid: actor.uuid, needId: "water", sourceMode: "gmAttested" });
      let campaign = game.witchIron.api.campaign.getState();
      await execute({
        type: "travel.create", schemaVersion: 1, commandId: `${commandPrefix}-travel`, expectedRevision: campaign.revision,
        modeId: "on-foot", bandId: "days", lengthCount: 1, destination: "Audit Ford",
        tokenUuids: [token.document.uuid], representedOwnerUserIds: { [token.document.uuid]: representedPlayer.id }, seasonalEncounterDelta: 0,
      });
      campaign = game.witchIron.api.campaign.getState();
      const travel = campaign.travelWorkflows.at(-1);
      await execute({
        type: "terrain.challenge.start", schemaVersion: 1, commandId: `${commandPrefix}-terrain`, expectedRevision: campaign.revision,
        terrainId: "bygorr-forests", challengeId: "bygorr-forests.minor", sceneLabel: canvas.scene.name,
        participantTokenUuids: [token.document.uuid], representedOwnerUserIds: { [token.document.uuid]: representedPlayer.id },
        groupMode: "oneForGroup", checkerTokenUuid: token.document.uuid, methods: [], exposedTargetUuids: [],
      });
      campaign = game.witchIron.api.campaign.getState();
      const terrain = campaign.terrainWorkflows.at(-1);
      await execute({
        type: "storm.create", schemaVersion: 1, commandId: `${commandPrefix}-storm`, expectedRevision: campaign.revision,
        canonicalId: "blue-wind", sceneLabel: canvas.scene.name, participantTokenUuids: [token.document.uuid],
        durationKind: "hunting", durationAmount: 3, reason: "World interaction audit fixture",
      });
      campaign = game.witchIron.api.campaign.getState();
      const storm = campaign.activeStorms.at(-1);
      const ledger = game.witchIron.api.seasons.getLedger();
      if (!ledger) throw new Error("Season ledger is unavailable.");
      await execute({
        type: "season.action.declare", schemaVersion: 1, commandId: `${commandPrefix}-season`, expectedRevision: ledger.revision,
        actorUuid: actor.uuid, representedOwnerUserId: representedPlayer.id, actionId: "contacts-errands", publicNote: "Audit declaration",
      });
      const season = game.witchIron.api.seasons.getLedger();
      const seasonEntry = season?.actionEntries.at(-1);
      return {
        snapshot: { campaign: campaignBefore, actorUuid: actor.uuid, survival: survivalBefore },
        ids: {
          actorUuid: actor.uuid, tokenUuid: token.document.uuid,
          travelWorkflowId: travel?.workflowId, terrainWorkflowId: terrain?.workflowId, stormId: storm?.stormId, seasonEntryId: seasonEntry?.entryId,
        },
        transitions: {
          needs: { fromRevision: needsBefore.revision, toRevision: (await game.witchIron.api.needs.get(actor.uuid)).revision, outcome: "Water fulfilled" },
          travel: { status: travel?.status, next: "Reserve supplies or depart" },
          terrain: { status: terrain?.status, next: "Make the required Check" },
          storm: { status: storm?.status, next: "Choose a Storm action" },
          season: { status: seasonEntry?.status, next: "Complete or attest the declared provider" },
          time: { revision: game.witchIron.api.worldTime.getState().revision, next: "Resolve the prepared checkpoint" },
        },
      };
    } catch (error) {
      await game.settings.set("witch-iron", "campaignState", campaignBefore);
      await actor.update({ "system.survival": survivalBefore });
      throw error;
    }
  }, runIdValue);

  let fingerprintBeforeReload;
  let gmFingerprint;
  let playerFingerprint;
  let auditError;
  try {
    fingerprintBeforeReload = await worldOutcomeFingerprint(gmPage, prepared.ids);
    await Promise.all([gmPage.reload({ waitUntil: "domcontentloaded" }), playerPage.reload({ waitUntil: "domcontentloaded" })]);
    await Promise.all([
      gmPage.waitForFunction((expectedVersion) => game?.ready === true && game.witchIron?.api?.version === expectedVersion, config.version),
      playerPage.waitForFunction((expectedVersion) => game?.ready === true && game.witchIron?.api?.version === expectedVersion, config.version),
    ]);
    [gmFingerprint, playerFingerprint] = await Promise.all([
      worldOutcomeFingerprint(gmPage, prepared.ids), worldOutcomeFingerprint(playerPage, prepared.ids),
    ]);
    assert(JSON.stringify(gmFingerprint) === JSON.stringify(fingerprintBeforeReload), "GM World outcome fingerprint changed after reload.");
    assert(JSON.stringify(playerFingerprint) === JSON.stringify(fingerprintBeforeReload), "Player2 World outcome fingerprint differs after reload.");
  } catch (error) {
    auditError = error;
  } finally {
    await gmPage.evaluate(async (snapshot) => {
      await game.settings.set("witch-iron", "campaignState", snapshot.campaign);
      const actor = await fromUuid(snapshot.actorUuid);
      if (!actor || actor.documentName !== "Actor") throw new Error("World audit Actor disappeared before restoration.");
      await actor.update({ "system.survival": snapshot.survival });
    }, prepared.snapshot);
    await Promise.all([gmPage.reload({ waitUntil: "domcontentloaded" }), playerPage.reload({ waitUntil: "domcontentloaded" })]);
    await Promise.all([
      gmPage.waitForFunction((expectedVersion) => game?.ready === true && game.witchIron?.api?.version === expectedVersion, config.version),
      playerPage.waitForFunction((expectedVersion) => game?.ready === true && game.witchIron?.api?.version === expectedVersion, config.version),
    ]);
  }
  const restored = await gmPage.evaluate(async (snapshot) => {
    const actor = await fromUuid(snapshot.actorUuid);
    return {
      campaignEqual: JSON.stringify(game.settings.get("witch-iron", "campaignState")) === JSON.stringify(snapshot.campaign),
      survivalEqual: JSON.stringify(actor?.system?.survival) === JSON.stringify(snapshot.survival),
    };
  }, prepared.snapshot);
  assert(restored.campaignEqual && restored.survivalEqual, "World outcome audit did not restore its Campaign and Needs state exactly.");
  if (auditError) throw auditError;
  return { transitions: prepared.transitions, fingerprintBeforeReload, gmFingerprint, playerFingerprint, restored };
}

async function worldOutcomeFingerprint(page, ids) {
  return page.evaluate(async (value) => {
    const needs = await game.witchIron.api.needs.get(value.actorUuid);
    const travel = await game.witchIron.api.travel.get(value.travelWorkflowId);
    const terrain = await game.witchIron.api.terrain.get(value.terrainWorkflowId);
    const storm = game.witchIron.api.storms.preview(value.stormId);
    const season = game.witchIron.api.seasons.getLedger();
    const entry = season?.actionEntries.find((candidate) => candidate.entryId === value.seasonEntryId);
    const time = game.witchIron.api.worldTime.getState();
    return {
      needs: { actorUuid: needs.actorUuid, revision: needs.revision, water: needs.needs.water },
      travel: travel && { workflowId: travel.workflowId, revision: travel.revision, status: travel.status, destination: travel.destination, participantTokenUuids: travel.participants.map((candidate) => candidate.tokenUuid) },
      terrain: terrain && { workflowId: terrain.workflowId, revision: terrain.revision, status: terrain.status, challengeId: terrain.challengeId, participantTokenUuids: terrain.participantTokenUuids },
      storm: storm && { stormId: storm.stormId, revision: storm.revision, status: storm.status, canonicalId: storm.canonicalId, participantTokenUuids: storm.participantTokenUuids },
      season: entry && { entryId: entry.entryId, actionId: entry.actionId, status: entry.status, actorUuid: entry.actorUuid },
      time: { revision: time.revision, transactionStatuses: time.transactions.map((candidate) => candidate.status) },
    };
  }, ids);
}

async function captureMatrix({ report: auditReport, gm: gmSession, player: playerSession, workflowUuid: uuid }) {
  const surfaces = [
    { id: "gm-hub", client: gmSession, selector: ".gm-hub-shell:visible" },
    { id: "integrated-dock", client: playerSession, selector: "#witch-iron-combat-hud:visible" },
    { id: "response-popup", client: playerSession, selector: '[data-wi-surface="workflow-combat-response"]:visible' },
    { id: "response-card", client: playerSession, selector: `[data-message-id="${uuid.split(".").at(-1)}"] [data-wi-surface="chat-combat-workflow"]:visible`, requiresClosedPrompt: true },
    { id: "component-showroom", client: gmSession, selector: '[data-wi-surface="wi-component-showroom"]:visible' },
  ];
  for (const surface of surfaces) {
    if (surface.id === "gm-hub") await openGmHub(gmSession.page);
    if (surface.id === "component-showroom") {
      await gmSession.page.evaluate(() => game.witchIron.themes.openShowroom());
      await gmSession.page.locator('[data-wi-surface="wi-component-showroom"]:visible').waitFor({ state: "visible" });
    }
    if (surface.requiresClosedPrompt && await playerSession.page.locator('[data-wi-surface="workflow-combat-response"]:visible').count()) {
      await dismissResponsePrompts(playerSession.page);
    }
    if (surface.id === "response-popup") {
      await waitForWorkflowResponsePrompt(playerSession.page, uuid);
    }
    await captureSurfaceMatrix({ auditReport, gmSession, playerSession, surface });
  }
}

async function captureSurfaceMatrix({ auditReport, gmSession, playerSession, surface }) {
  for (const theme of ["witch-iron", "neutral-proof"]) {
    await Promise.all([gmSession.setTheme(theme), playerSession.setTheme(theme)]);
    for (const [viewport, size] of Object.entries(AUDIT_VIEWPORTS)) {
      await Promise.all([gmSession.page.setViewportSize(size), playerSession.page.setViewportSize(size)]);
      if (surface.id === "campaign-clock") await ensureCampaignClock(gmSession.page);
      if (surface.id === "response-card") await playerSession.showChat();
      const locator = surface.client.page.locator(surface.selector).last();
      await locator.waitFor({ state: "visible", timeout: 10_000 });
      await isolateSurface(surface.client.page, surface.selector, surface.id);
      const file = path.join(auditReport.outputDirectory, "screenshots", `${surface.id}--${theme}--${viewport}.png`);
      await surface.client.page.screenshot({ path: file });
      await restoreSurfaceIsolation(surface.client.page);
      await auditReport.addScreenshot({ absolutePath: file, surface: surface.id, client: surface.client.role, viewport, theme });
    }
  }
}

async function waitForWorkflowResponsePrompt(page, messageUuid) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const prompt = page.locator('[data-wi-surface="workflow-combat-response"]:visible');
    await prompt.waitFor({ state: "visible", timeout: 10_000 });
    if (await prompt.locator(`[data-message-uuid="${messageUuid}"]`).count()) return;
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[data-wi-surface="workflow-combat-response"]'));
  }
  throw new Error(`No response popup was delivered for ${messageUuid}.`);
}

async function dismissResponsePrompts(page) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const prompt = page.locator('[data-wi-surface="workflow-combat-response"]:visible');
    if (!await prompt.count()) {
      await page.waitForTimeout(250);
      if (!await prompt.count()) return;
    }
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[data-wi-surface="workflow-combat-response"]'));
  }
  throw new Error("Response popup queue did not settle.");
}

async function openGmHub(page) {
  const existing = page.locator(".gm-hub-shell:visible");
  if (await existing.count()) return;
  const tool = page.locator('[data-tool="gmOperationsHub"]:visible').last();
  if (await tool.count()) await tool.click();
  else await page.evaluate(() => {
    const controls = ui.controls.controls;
    const group = controls?.find?.((entry) => entry.name === "tokens") ?? controls?.tokens ?? controls?.token;
    const candidate = group?.tools?.find?.((entry) => entry.name === "gmOperationsHub") ?? group?.tools?.gmOperationsHub;
    if (!candidate?.onChange) throw new Error("GM Operations Hub scene control is unavailable.");
    candidate.onChange(true);
  });
  await page.locator(".gm-hub-shell:visible").waitFor({ state: "visible" });
}

async function closeApplication(page, id) {
  await page.evaluate(async (applicationId) => {
    const modern = foundry.applications.instances?.get?.(applicationId);
    const legacy = ui.windows?.[applicationId] ?? Object.values(ui.windows ?? {}).find((entry) => entry?.id === applicationId);
    await (modern ?? legacy)?.close?.();
  }, id);
  await page.locator(`#${id}`).waitFor({ state: "hidden", timeout: 5_000 }).catch(() => undefined);
}

async function ensureCampaignClock(page) {
  const diagnostics = await page.evaluate(async () => {
    let application = foundry.applications.instances?.get?.("witch-iron-campaign-clock")
      ?? Object.values(ui.windows ?? {}).find((entry) => entry?.id === "witch-iron-campaign-clock");
    if (!application) {
      Hooks.callAll("witchIron.openCampaignClock");
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      application = foundry.applications.instances?.get?.("witch-iron-campaign-clock")
        ?? Object.values(ui.windows ?? {}).find((entry) => entry?.id === "witch-iron-campaign-clock");
    }
    await application?.render?.(true);
    await application?.maximize?.();
    const element = document.querySelector("#witch-iron-campaign-clock");
    for (const property of ["display", "opacity", "visibility"]) element?.style.removeProperty(property);
    if (element) {
      element.hidden = false;
      element.classList.remove("minimized");
    }
    return {
      foundApplication: Boolean(application),
      rendered: application?.rendered,
      minimized: application?.minimized,
      foundElement: Boolean(element),
      style: element?.getAttribute("style"),
      display: element ? getComputedStyle(element).display : null,
      visibility: element ? getComputedStyle(element).visibility : null,
      dimensions: element ? { width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height } : null,
    };
  });
  await page.locator('[data-wi-surface="campaign-clock"]:visible').waitFor({ state: "visible", timeout: 5_000 }).catch((error) => {
    throw new Error(`Campaign Clock did not recover after surface isolation: ${JSON.stringify(diagnostics)}\n${error instanceof Error ? error.message : String(error)}`);
  });
}

async function responseSurfaceDiagnostics(page, messageUuid) {
  return page.evaluate((uuid) => {
    const id = uuid.split(".").at(-1) ?? "";
    const roots = [...document.querySelectorAll(`[data-message-id="${CSS.escape(id)}"]`)];
    return {
      responsePromptVisible: Boolean(document.querySelector('[data-wi-surface="workflow-combat-response"]')),
      roots: roots.map((root) => ({
        visible: root.checkVisibility(),
        hosts: root.querySelectorAll("[data-wi-response-fields]").length,
        selects: root.querySelectorAll("[data-wi-response-fields] select").length,
        focusButtons: root.querySelectorAll("[data-wi-focus-response]").length,
        controlsText: root.querySelector(".wi-combat-controls")?.textContent?.replace(/\s+/g, " ").trim(),
      })),
    };
  }, messageUuid);
}

async function dockGeometry(page) {
  return page.evaluate(() => {
    const hotbar = document.querySelector("#hotbar");
    const reserve = document.querySelector(".wi-action-dock__hotbar-reserve");
    if (!hotbar || !reserve) throw new Error("Dock/hotbar geometry elements are missing.");
    const hotbarRect = hotbar.getBoundingClientRect();
    const reserveRect = reserve.getBoundingClientRect();
    const usableCenter = Number.parseFloat(getComputedStyle(document.body).getPropertyValue("--wi-hotbar-center-x"));
    const slots = [...hotbar.querySelectorAll("[data-slot], .macro")].filter((element) => element.checkVisibility()).map((element) => element.getBoundingClientRect().width);
    return {
      hotbarCenter: hotbarRect.left + hotbarRect.width / 2,
      reserveCenter: reserveRect.left + reserveRect.width / 2,
      usableCenter,
      hotbar: rect(hotbarRect),
      reserve: rect(reserveRect),
      slots,
    };
    function rect(value) { return { left: value.left, right: value.right, top: value.top, bottom: value.bottom, width: value.width, height: value.height }; }
  });
}

async function proveNativeMacroShortcut(page, runIdValue) {
  const setup = await page.evaluate(async (name) => {
    const original = game.user.getHotbarMacros?.(1, 1)?.[0]?.macro ?? game.user.hotbar?.[1] ?? null;
    const macro = await Macro.create({ name, type: "script", command: "globalThis.__wiAuditMacroHits = (globalThis.__wiAuditMacroHits ?? 0) + 1;" });
    await game.user.assignHotbarMacro(macro, 1);
    globalThis.__wiAuditMacroHits = 0;
    return { macroId: macro.id, originalId: typeof original === "string" ? original : original?.id ?? null };
  }, `${runIdValue}-macro`);
  await page.locator("#board").click({ position: { x: 8, y: 8 }, force: true });
  await page.keyboard.press("1");
  await page.waitForFunction(() => globalThis.__wiAuditMacroHits === 1);
  const hits = await page.evaluate(() => globalThis.__wiAuditMacroHits);
  await page.evaluate(async ({ macroId, originalId }) => {
    const original = originalId ? game.macros.get(originalId) : null;
    await game.user.assignHotbarMacro(original ?? null, 1);
    await game.macros.get(macroId)?.delete();
    delete globalThis.__wiAuditMacroHits;
  }, setup);
  return { hits, restored: true };
}

async function proveActorFallbacks(gmPage, playerPage) {
  const playerResult = await playerPage.evaluate(async () => {
    const before = document.querySelector("#witch-iron-combat-hud [data-actor-uuid]")?.dataset.actorUuid ?? null;
    const unowned = canvas.tokens.placeables.find((token) => token.actor && !token.actor.isOwner);
    if (unowned) unowned.control({ releaseOthers: true });
    await new Promise((resolve) => setTimeout(resolve, 180));
    const after = document.querySelector("#witch-iron-combat-hud [data-actor-uuid]")?.dataset.actorUuid ?? null;
    canvas.tokens.releaseAll();
    return { before, after, unownedToken: unowned?.document.uuid ?? null };
  });
  assert(playerResult.before === playerResult.after, "Unowned Player token selection changed the dock.");
  const gmResult = await gmPage.evaluate(async () => {
    const token = canvas.tokens.placeables.find((entry) => entry.actor);
    if (!token) return { skipped: true };
    token.control({ releaseOthers: true });
    await new Promise((resolve) => setTimeout(resolve, 180));
    const selected = document.querySelector("#witch-iron-combat-hud [data-actor-uuid]")?.dataset.actorUuid ?? null;
    canvas.tokens.releaseAll();
    await new Promise((resolve) => setTimeout(resolve, 180));
    const fallback = document.querySelector("#witch-iron-combat-hud [data-actor-uuid]")?.dataset.actorUuid ?? null;
    return { selected, fallback, tokenActorUuid: token.actor.uuid };
  });
  if (!gmResult.skipped) assert(gmResult.selected === gmResult.fallback, "GM last-valid Token fallback was not retained.");
  return { gm: gmResult, player: playerResult };
}

async function createAuditWorkflow(gmPage, playerPage, auditId, { initiatorRoll }) {
  const fixtures = await gmPage.evaluate((id) => {
    const playerUser = game.users.find((user) => user.name === id.playerName);
    const opposition = playerUser?.character ?? game.actors.find((actor) => actor.type !== "line" && actor.testUserPermission?.(playerUser, "OWNER"));
    const initiator = game.actors.find((actor) => actor.type === "npc" && actor.uuid !== opposition?.uuid)
      ?? game.actors.find((actor) => actor.type !== "line" && actor.uuid !== opposition?.uuid);
    if (!opposition || !initiator) throw new Error("Audit requires one Player-owned Actor and one distinct GM Actor.");
    const token = canvas.tokens.placeables.find((entry) => entry.actor?.uuid === opposition.uuid);
    return { id: id.auditId, initiatorActorUuid: initiator.uuid, oppositionActorUuid: opposition.uuid, oppositionTokenUuid: token?.document.uuid, initiatorStatId: initiator.type === "npc" ? "score" : "muscle" };
  }, { auditId, playerName: config.player });
  const result = await gmPage.evaluate(async ({ fixtures: value, roll }) => game.witchIron.api.commands.execute({
    type: "combat.start",
    commandId: `${value.id}-${crypto.randomUUID()}`,
    initiatorActorUuid: value.initiatorActorUuid,
    oppositionActorUuid: value.oppositionActorUuid,
    ...(value.oppositionTokenUuid ? { oppositionTokenUuid: value.oppositionTokenUuid } : {}),
    initiatorStatId: value.initiatorStatId,
    rollRequest: { roll },
  }), { fixtures, roll: initiatorRoll });
  assert(result.ok, result.error ?? "Audit combat start failed.");
  await playerPage.waitForFunction((uuid) => game.messages.get(uuid.split(".").at(-1))?.flags?.witchIron?.combatWorkflow?.status === "awaitingResponse", result.data.workflowMessageUuid);
  return result.data;
}

async function createUnauthorizedWorkflowAndAttempt(gmPage, playerPage, auditId) {
  const fixture = await gmPage.evaluate(() => {
    const npcs = game.actors.filter((actor) => actor.type === "npc");
    if (npcs.length < 2) throw new Error("Unauthorized audit requires two NPC Actors.");
    return { initiatorActorUuid: npcs[0].uuid, oppositionActorUuid: npcs[1].uuid };
  });
  const started = await gmPage.evaluate(async ({ fixture: value, id }) => game.witchIron.api.commands.execute({
    type: "combat.start", commandId: `${id}-${crypto.randomUUID()}`, ...value, initiatorStatId: "score", rollRequest: { roll: 31 },
  }), { fixture, id: auditId });
  assert(started.ok, started.error ?? "Unauthorized fixture start failed.");
  const result = await playerPage.evaluate(async ({ uuid, revision }) => game.witchIron.api.commands.execute({
    type: "combat.respond", commandId: `unauthorized-${crypto.randomUUID()}`, workflowMessageUuid: uuid,
    expectedRevision: revision, oppositionStatId: "score", responseManeuver: "dodge", rollRequest: { roll: 91 },
  }), { uuid: started.data.workflowMessageUuid, revision: started.data.workflow.revision });
  return { messageId: started.data.workflowMessageUuid.split(".").at(-1), result };
}

async function workflowView(page, uuid) {
  return page.evaluate(async (value) => {
    const record = await game.witchIron.api.combat.workflowForMessage(value);
    return record ? {
      workflowId: record.workflowId,
      revision: record.revision,
      status: record.status,
      initiator: record.initiator.actorUuid,
      opposition: record.opposition.actorUuid,
      initiatorRoll: record.initiatorCheck?.roll,
      oppositionRoll: record.oppositionCheck?.roll,
      resolutionCount: record.resolutionRecords?.length ?? 0,
    } : null;
  }, uuid);
}

async function isolateSurface(page, selector, surfaceId) {
  await page.evaluate(({ selector: value, id }) => {
    const target = document.querySelector(value.replace(":visible", ""));
    const targetApplication = target?.closest(".application");
    const changed = [];
    for (const app of document.querySelectorAll(".application")) {
      if (app === targetApplication || app.contains(target)) continue;
      changed.push({ element: app, visibility: app.style.visibility });
      app.style.setProperty("visibility", "hidden", "important");
    }
    globalThis.__wiAuditIsolation = changed;
    document.querySelectorAll(".notification").forEach((element) => element.remove());
    document.body.dataset.wiAuditSurface = id;
  }, { selector, id: surfaceId });
}

async function restoreSurfaceIsolation(page) {
  await page.evaluate(() => {
    for (const entry of globalThis.__wiAuditIsolation ?? []) entry.element.style.visibility = entry.visibility;
    delete globalThis.__wiAuditIsolation;
    delete document.body.dataset.wiAuditSurface;
  });
}

async function snapshotAuditState(gmPage, playerPage) {
  const world = await gmPage.evaluate(() => ({
    messageIds: game.messages.contents.map((message) => message.id),
    macroIds: game.macros.contents.map((macro) => macro.id),
  }));
  const clients = await Promise.all([gmPage, playerPage].map((page) => page.evaluate(() => ({
    theme: game.settings.get("witch-iron", "uiTheme"),
    disclosure: game.settings.get("witch-iron", "uiDisclosure"),
    density: game.settings.get("witch-iron", "uiDensity"),
    lastToken: game.settings.get("witch-iron", "combatHudLastToken"),
  }))));
  return { world, clients };
}

async function cleanupAudit(gmPage, playerPage, snapshot, messageIds, runIdValue) {
  if (!snapshot) return { ok: false, reason: "Initial audit snapshot was unavailable." };
  if (!gmPage?.isClosed()) {
    await gmPage.evaluate(async ({ initialMessageIds, explicitMessageIds, id }) => {
      const allowed = new Set([...initialMessageIds, ...explicitMessageIds]);
      const created = game.messages.contents.filter((message) => !initialMessageIds.includes(message.id)
        && (explicitMessageIds.includes(message.id) || JSON.stringify(message.flags?.witchIron ?? {}).includes(id)));
      for (const message of created) await message.delete();
      for (const macro of game.macros.filter((entry) => entry.name.includes(id))) await macro.delete();
      return allowed.size;
    }, { initialMessageIds: snapshot.world.messageIds, explicitMessageIds: messageIds, id: runIdValue });
  }
  for (const [index, page] of [gmPage, playerPage].entries()) {
    if (!page || page.isClosed()) continue;
    await page.evaluate(async (state) => {
      await game.settings.set("witch-iron", "uiTheme", state.theme);
      await game.settings.set("witch-iron", "uiDisclosure", state.disclosure);
      await game.settings.set("witch-iron", "uiDensity", state.density);
      await game.settings.set("witch-iron", "combatHudLastToken", state.lastToken);
      canvas.tokens.releaseAll();
    }, snapshot.clients[index]);
  }
  const remaining = await gmPage.evaluate(({ initialMessageIds, id }) => ({
    messages: game.messages.contents.filter((message) => !initialMessageIds.includes(message.id) && JSON.stringify(message.flags?.witchIron ?? {}).includes(id)).map((message) => message.id),
    macros: game.macros.filter((macro) => macro.name.includes(id)).map((macro) => macro.id),
  }), { initialMessageIds: snapshot.world.messageIds, id: runIdValue });
  return { ok: remaining.messages.length === 0 && remaining.macros.length === 0, remaining };
}

function parseArgs(values) {
  const result = {};
  const keys = { "--url": "url", "--gm": "gm", "--player": "player", "--gm-password": "gmPassword", "--player-password": "playerPassword", "--browser": "browser", "--evidence": "evidence" };
  for (let index = 0; index < values.length; index += 1) {
    const key = keys[values[index]];
    if (key) result[key] = values[++index];
  }
  return result;
}

function productConsoleIssue(entry) {
  const text = String(entry.text ?? "");
  return ["error", "pageerror"].includes(entry.type) && /witch.?iron/iu.test(text) && !/source map/iu.test(text);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
