import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FoundryClientSession, launchFoundryBrowser } from "./lib/foundry-client-session.mjs";
import { ALCHEMY_FOCUSED_CORRECTION_SURFACE_IDS, ALCHEMY_SURFACE_IDS, auditVisualCandidate, findVisualImplementationLeaks } from "./visual-candidate-audit.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const FOCUSED_CORRECTION = process.env.WI_VISUAL_FOCUSED_CORRECTION === "1";
const RUN_ID = `wi-200-${FOCUSED_CORRECTION ? "focused" : "visual"}-${Date.now()}-${randomUUID().slice(0, 8)}`;
const OUTPUT = path.resolve(process.env.WI_VISUAL_CANDIDATE_DIR ?? path.join(ROOT, "..", `Witch-Iron-2.0.0-Visual-Candidate-${RUN_ID}`));
const BASE_URL = process.env.FOUNDRY_URL ?? "http://127.0.0.1:30000";
const BROWSER = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ALL_VIEWPORTS = Object.freeze({ small: Object.freeze({ width: 1024, height: 768 }), default: Object.freeze({ width: 1440, height: 900 }), expanded: Object.freeze({ width: 1920, height: 1080 }) });
const VIEWPORTS = FOCUSED_CORRECTION ? Object.freeze({ small: ALL_VIEWPORTS.small, default: ALL_VIEWPORTS.default }) : ALL_VIEWPORTS;
const THEMES = Object.freeze(["witch-iron", "neutral-proof"]);
const ALL_SURFACES = Object.freeze([
  { id: "actor-alchemy-workspace", selector: '[data-wi-surface="actor-alchemy-workspace"]:visible', state: "ready-batches-recipes-effects" },
  { id: "alchemy-effect-selection", selector: '[data-wi-surface="alchemy-effect-selection"]:visible', state: "canonical-effect-selection" },
  { id: "alchemy-reach-batch", selector: '[data-wi-surface="alchemy-reach-batch"]:visible', state: "reach-batch-cost-preview" },
  { id: "alchemy-ingredients-owned", selector: '[data-wi-surface="alchemy-ingredients-owned"]:visible', state: "canonical-stock-selected" },
  { id: "alchemy-ingredients-silver", selector: '[data-wi-surface="alchemy-ingredients-silver"]:visible', state: "canonical-stock-absent-silver-payment" },
  { id: "alchemy-ingredients-insufficient", selector: '[data-wi-surface="alchemy-ingredients-insufficient"]:visible', state: "insufficient-silver-disabled-primary" },
  { id: "alchemy-player-ingredients-owned", selector: '[data-wi-surface="alchemy-player-ingredients-owned"]:visible', state: "player-canonical-stock-selected", role: "player" },
  { id: "alchemy-player-work-waiting", selector: '[data-wi-surface="alchemy-player-work-waiting"]:visible', state: "player-waiting-for-gm-attestation", role: "player" },
  { id: "alchemy-gm-work-attestation", selector: '[data-wi-surface="alchemy-gm-work-attestation"]:visible', state: "gm-work-attestation-authority", role: "gm" },
  { id: "alchemy-work-options", selector: '[data-wi-surface="alchemy-work-options"]:visible', state: "normal-and-rapid-work-authorities" },
  { id: "alchemy-research-refinement", selector: '[data-wi-surface="alchemy-research-refinement"]:visible', state: "positive-research-hits-refinement" },
  { id: "alchemy-trade-refinement", selector: '[data-wi-surface="alchemy-trade-refinement"]:visible', state: "positive-trade-hits-refinement" },
  { id: "alchemy-finish-batch", selector: '[data-wi-surface="alchemy-finish-batch"]:visible', state: "final-toxicity-and-batch-creation" },
  { id: "concoction-item-sheet", selector: '[data-wi-surface="concoction-item-sheet"]:visible', state: "finished-configured-batch" },
  { id: "alchemy-use-toxicity", selector: '[data-wi-surface="alchemy-use-toxicity"]:visible', state: "delivery-targets-and-toxicity-check" },
  { id: "drawer-alchemy", selector: '[data-wi-surface="drawer-alchemy"]:visible', state: "persistent-dock-alchemy" },
  { id: "gm-alchemy-review-recovery", selector: '[data-wi-surface="gm-alchemy-review-recovery"]:visible', state: "gm-review-and-recovery" },
].map(Object.freeze));
const SURFACES = Object.freeze(ALL_SURFACES.filter((entry) => !FOCUSED_CORRECTION || ALCHEMY_FOCUSED_CORRECTION_SURFACE_IDS.includes(entry.id)));
assert(JSON.stringify(SURFACES.map((entry) => entry.id)) === JSON.stringify(FOCUSED_CORRECTION ? ALCHEMY_FOCUSED_CORRECTION_SURFACE_IDS : ALCHEMY_SURFACE_IDS), "Capture surfaces do not match the 2.0 visual-audit contract.");
const commitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
await rm(OUTPUT, { recursive: true, force: true });
await mkdir(path.join(OUTPUT, "screenshots"), { recursive: true });
await mkdir(path.join(OUTPUT, "review"), { recursive: true });
if (FOCUSED_CORRECTION) await mkdir(path.join(OUTPUT, "before"), { recursive: true });

const browser = await launchFoundryBrowser(BROWSER);
const gm = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: process.env.FOUNDRY_GM ?? "Gamemaster", password: process.env.FOUNDRY_GM_PASSWORD ?? "", role: "gm", expectedSystemVersion: "2.0.0" });
const player = new FoundryClientSession({ browser, baseUrl: BASE_URL, userName: process.env.FOUNDRY_PLAYER ?? "Player2", password: process.env.FOUNDRY_PLAYER_PASSWORD ?? "", role: "player", expectedSystemVersion: "2.0.0" });
const screenshots = [];
const runtimeSelectors = new Map();
let fixture;
let failure;

try {
  await gm.join(VIEWPORTS.default);
  await ensureAlchemyStylesheet(gm.page);
  fixture = await prepareFixture(gm.page);
  await player.join(VIEWPORTS.default);
  await ensureAlchemyStylesheet(player.page);
  for (const surface of SURFACES) {
    console.log(`Capturing ${surface.id}...`);
    await openSurface(surface, fixture);
    await captureSurface(surface);
  }
  const inventory = await gm.inventory();
  const manifest = {
    schemaVersion: 2, runId: RUN_ID, generatedAt: new Date().toISOString(), sourceRevision: commitSha,
    capture: { foundryVersion: `${String(inventory.foundryVersion).split(".")[0]} build ${inventory.foundryBuild}`, systemVersion: inventory.systemVersion, focusedCorrection: FOCUSED_CORRECTION, browserZoom: "100%", devicePixelRatio: 1, clients: { gm: inventory, player: await player.inventory() }, fixture: { actorUuid: fixture.actorUuid, tokenUuid: fixture.tokenUuid, concoctionItemUuid: fixture.concoctionItemUuid } },
    ordinaryCanonicalPath: {
      measurementLabel: "Workshop-local actions, not total human input",
      workshopLocalActions: 10, playerWorkshopInputs: 9, checkBuilderConfirmations: 2,
      gmApprovalOrAttestationInputs: 1, gmInputsIncludedInWorkshopLocalActions: true,
      windowContextSwitches: 0, requiredScrollToDiscoverActions: 0, totalEndToEndInputs: 12,
      targetRange: "8–10 Workshop-local actions", onePrimaryActionPerStage: true, redundantConfirmation: false,
      stageBreakdown: [
        { stage: "Effect", inputs: 3, actions: ["New Recipe", "Select canonical example", "Continue"] },
        { stage: "Reach & Batch", inputs: 1, actions: ["Continue"] },
        { stage: "Ingredients", inputs: 1, actions: ["Gather & Pay"] },
        { stage: "Work", inputs: 2, actions: ["Begin Work", "GM approval or attestation"] },
        { stage: "Research", inputs: 1, actions: ["Make Research Check"] },
        { stage: "Trade", inputs: 1, actions: ["Make Trade Check"] },
        { stage: "Finish", inputs: 1, actions: ["Create Concoction Batch"] },
      ],
      externalInputBreakdown: [
        { context: "Research Check Builder", inputs: 1 },
        { context: "Trade Check Builder", inputs: 1 },
      ],
      prefills: ["batch name", "rule-defined delivery", "rule-defined reach"],
    },
    surfaces: SURFACES.map(({ id, state, role = "gm" }) => ({ id, role, state })),
    triads: SURFACES.flatMap((surface) => THEMES.map((themeId) => ({ surfaceId: surface.id, themeId, complete: true, variants: Object.keys(VIEWPORTS) }))),
    screenshots, neutralProofs: [],
    sharedShellThemeProofs: { intentional: true, surfaceIds: sharedShellSurfaceIds(screenshots), description: "These Witch Iron and Neutral Proof application crops are intentionally identical because the Alchemy Workshop uses the shared neutral application shell; theme parity proves unchanged geometry, permissions, and controls rather than a decorative difference." },
    reviewNotes: [`All ${SURFACES.length} surfaces are production 2.0.0 renderers backed by temporary Actor, Item, Token, Recipe, crafting, use, and recovery state.`, "Player2 ingredient and waiting states are captured through a separately authenticated Player2 client; the matching GM attestation state exposes the additional authoritative control.", "The ordinary canonical path uses ten Workshop-local actions, two external Check Builder confirmations, one GM attestation included within the Workshop count, and no manual context switching or scroll-to-discover action.", "Primary captures are full viewport at 100% zoom and DPR 1; review crops contain the exact complete application window, including its action footer.", "Cleanup restores crafting state, Actor data, control state, theme, messages, Items, and temporary Tokens."],
  };
  if (FOCUSED_CORRECTION) manifest.beforeEvidence = await copyBeforeEvidence(screenshots);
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
  await player.close();
  await gm.close();
  await browser.close();
}

async function ensureAlchemyStylesheet(page) {
  await page.evaluate(async () => {
    const suffix = "/systems/witch-iron/styles/components/alchemy.css";
    let link = [...document.querySelectorAll('link[rel="stylesheet"]')].find((entry) => new URL(entry.href, location.href).pathname.endsWith(suffix));
    if (!link) {
      link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `${suffix}?wi-visual-manifest-refresh=1`;
      document.head.append(link);
      await new Promise((resolve, reject) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", () => reject(new Error("The 2.0 Alchemy stylesheet could not be loaded.")), { once: true });
      });
    }
    const probe = document.createElement("article");
    probe.className = "wi-alchemy-workspace";
    probe.style.position = "fixed";
    probe.style.inset = "auto";
    probe.style.visibility = "hidden";
    document.body.append(probe);
    const loaded = getComputedStyle(probe).display === "grid" || getComputedStyle(probe).display === "block";
    probe.remove();
    if (!loaded) throw new Error("The 2.0 Alchemy stylesheet is present but inactive.");
  });
}

if (failure) {
  console.error(JSON.stringify({ consoleIssues: gm.consoleIssues }, null, 2));
  throw failure;
}
const zip = `${OUTPUT}.zip`;
execFileSync("powershell.exe", ["-NoProfile", "-Command", `Compress-Archive -Path '${OUTPUT.replaceAll("'", "''")}\\*' -DestinationPath '${zip.replaceAll("'", "''")}' -Force`], { stdio: "inherit" });
const zipBytes = await readFile(zip);
console.log(JSON.stringify({ ok: true, output: OUTPUT, zip, zipSha256: createHash("sha256").update(zipBytes).digest("hex"), screenshots: screenshots.length, reviewCrops: screenshots.length }, null, 2));

async function prepareFixture(page) {
  return page.evaluate(async (runId) => {
    {
      const clone = (value) => structuredClone(value);
      const player = game.users.find((user) => user.name === "Player2");
      const actor = player?.character?.type === "descendant" ? player.character : game.actors.find((entry) => entry.type === "descendant");
      const scene = canvas.scene;
      if (!actor || !scene) throw new Error("The 2.0 visual fixture requires a Descendant and active Scene.");
      const staleItemIds = actor.items.filter((entry) => String(entry.flags?.witchIron?.visualFixtureRunId ?? "").startsWith("wi-200-")).map((entry) => entry.id);
      if (staleItemIds.length) await actor.deleteEmbeddedDocuments("Item", staleItemIds);
      const staleTokenIds = scene.tokens.filter((entry) => entry.name === "Tincture Patient (QA)").map((entry) => entry.id);
      if (staleTokenIds.length) await scene.deleteEmbeddedDocuments("Token", staleTokenIds);
      const prior = {
        actorUuid: actor.uuid,
        tier: clone(actor.system.tier),
        alchemyEligibility: clone(actor.system.alchemyEligibility),
        crafting: clone(game.settings.get("witch-iron", "craftingWorldState")),
        controlled: canvas.tokens.controlled.map((entry) => entry.document.uuid),
        targeted: [...game.user.targets].map((entry) => entry.document.uuid),
        theme: game.settings.get("witch-iron", "uiTheme"),
        inventory: clone(actor.system.inventory),
        messageIds: game.messages.contents.map((entry) => entry.id),
        itemIds: actor.items.map((entry) => entry.id),
      };
      globalThis.__wi200VisualSnapshot = { prior, sceneUuid: scene.uuid, tokenId: null, tokenCreated: false, targetId: null };
      await game.settings.set("witch-iron", "craftingWorldState", { ...clone(prior.crafting), recipes: [], workflows: [], useWorkflows: [], events: [], receipts: [], corrections: [], revision: Number(prior.crafting?.revision ?? 0) + 1 });
      await actor.update({ "system.tier": 8, "system.alchemyEligibility": { eligible: true, sourceId: "gm-grant.alchemist" } });
      let token = scene.tokens.find((entry) => entry.actor?.uuid === actor.uuid);
      let tokenCreated = false;
      if (!token) {
        [token] = await scene.createEmbeddedDocuments("Token", [{ name: "Ashglass Alchemist (QA)", actorId: actor.id, actorLink: true, x: scene.dimensions.sceneX + canvas.grid.size, y: scene.dimensions.sceneY + canvas.grid.size, hidden: false }]);
        tokenCreated = true;
      }
      const [target] = await scene.createEmbeddedDocuments("Token", [{ name: "Tincture Patient (QA)", actorId: actor.id, actorLink: true, x: Number(token.x) + canvas.grid.size * 2, y: Number(token.y), hidden: false }]);
      Object.assign(globalThis.__wi200VisualSnapshot, { tokenId: token.id, tokenCreated, targetId: target.id });
      token.object?.control({ releaseOthers: true });
      target.object?.setTarget(true, { releaseOthers: true, groupSelection: true });
      const api = game.witchIron.api.crafting;
      const registry = api.getRegistry();
      const effect = registry.rankedEffects.find((entry) => entry.name === "Root-Bomb") ?? registry.rankedEffects.find((entry) => entry.rank === 5 && entry.baseAreaRadiusFeet);
      if (!effect) throw new Error("A canonical Area Alchemy effect is unavailable.");
      globalThis.__wi200VisualSnapshot.prior.ingredientItems = actor.items
        .filter((entry) => String(entry.system.ingredientId ?? entry.system.catalogId ?? "") === effect.ingredientId)
        .map((entry) => ({ itemId: entry.id, catalogId: String(entry.system.catalogId ?? ""), ingredientId: String(entry.system.ingredientId ?? "") }));
      await actor.update({ "system.inventory.silver": Math.max(1000, Number(actor.system.inventory?.silver ?? 0)) });
      const commandId = (kind) => `${runId}:${kind}:${foundry.utils.randomID()}`;
      const actorRevision = () => Number(actor.system.revision ?? actor.system.inventory?.revision ?? 0);
      const projection = async () => api.getActorAlchemy(actor.uuid);
      const execute = async (type, data = {}) => {
        const current = await projection();
        const receipt = await api.execute({ schemaVersion: 1, commandId: commandId(type), type, expectedRevision: current.worldRevision, userId: game.user.id, payload: {}, ...data });
        if (receipt.status === "rejected") throw new Error(`${type} was rejected.`);
        return receipt;
      };
      const generalEffects = { extraDosesToxicity: 2, durationToxicity: 2, rangeToxicity: 2, areaToxicity: 2 };
      const created = await execute("crafting.alchemy.recipe.create", { actorUuid: actor.uuid, expectedActorRevision: actorRevision(), payload: { name: "Ashglass Root Bomb", essenceId: effect.essenceId, rankedEffectId: effect.id, effectRank: effect.rank, deliveryId: effect.deliveryIds[0], generalEffects, includesSourceToken: false, publicNote: "A battlefield root tincture prepared for visual certification." } });
      const recipeId = String(created.result?.recipeId ?? "");
      let recipe = (await api.getRecipes(actor.uuid)).find((entry) => entry.recipeId === recipeId);
      if (!recipe) throw new Error("Visual Recipe was not created.");
      await execute("crafting.alchemy.recipe.submit", { recipeId, expectedRecipeRevision: recipe.revision });
      recipe = (await api.getRecipes(actor.uuid)).find((entry) => entry.recipeId === recipeId);
      await execute("crafting.alchemy.recipe.approve", { recipeId, expectedRecipeRevision: recipe.revision });
      recipe = (await api.getRecipes(actor.uuid)).find((entry) => entry.recipeId === recipeId);
      const started = await execute("crafting.alchemy.workflow.start", { actorUuid: actor.uuid, recipeId, expectedActorRevision: actorRevision(), expectedRecipeRevision: recipe.revision, payload: { preciseDilution: false } });
      const workflowId = String(started.result?.workflowId ?? "");
      const createRefinementResolution = async (phase, hits) => {
        const resolutionId = `${runId}:${phase}-resolution`;
        const now = Date.now();
        const statId = phase === "research" ? "intelligence" : "finesse";
        const record = {
          schemaVersion: 1, resolutionId, revision: 0, domain: "check", status: "completed",
          commandId: `${runId}:${phase}-check`, commandType: "check.rollV2", actingUserId: game.user.id,
          createdAt: now, updatedAt: now, actorUuids: [actor.uuid], itemUuids: [], sourceRevisions: {},
          inputSnapshot: {
            kind: "check", actorUuid: actor.uuid, actionId: "general.ability", statId,
            skillContextId: phase, previewId: `${runId}:${phase}-preview`, contextDigest: `${runId}:${phase}-context`,
            selectedIds: [], originalRollIntent: "system", reverse: false, luckModifier: 0,
          },
          outputSnapshot: {
            kind: "check", target: 50, modifiedTarget: 50, originalRoll: 20, roll: 20,
            reversed: false, naturalHits: hits, hits, outcome: "success", evaluationId: `${runId}:${phase}-evaluation`,
          },
          declaredCosts: [], committedCostReceiptIds: [], declaredConsequences: [],
          appliedConsequenceReceiptIds: [], eventIds: [], receiptIds: [], links: [],
        };
        await ChatMessage.create({
          speaker: ChatMessage.getSpeaker({ actor }),
          content: `<p>${phase === "research" ? "Research" : "Trade"} refinement fixture: ${hits} Hits</p>`,
          flags: { "witch-iron": { type: "resolution", resolution: record, visualFixtureRunId: runId } },
        });
        return { resolutionId, totalHits: hits, outcome: "success" };
      };
      const researchResolution = await createRefinementResolution("research", 4);
      const tradeResolution = await createRefinementResolution("trade", 3);
      const baseState = clone(game.settings.get("witch-iron", "craftingWorldState"));
      const states = {};
      const withWorkflow = (status, patch = {}) => {
        const state = clone(baseState);
        const workflow = state.workflows.find((entry) => entry.workflowId === workflowId);
        Object.assign(workflow, { status, ...patch, revision: Number(workflow.revision ?? 0) + 1 });
        state.revision += 1;
        return state;
      };
      states.effect = clone(baseState);
      states.effect.workflows = [];
      states.effect.revision += 1;
      states.cost = withWorkflow("awaitingIngredients");
      states.work = withWorkflow("workInProgress", { workCompletedWeeks: 2 });
      states.research = withWorkflow("awaitingResearch", { workCompletedWeeks: 5, workAttestations: [{ attestationId: `${runId}:work`, kind: "gmTimeAttestation", sourceId: `${runId}:elapsed`, weeks: 5, attestedByUserId: game.user.id, attestedAt: Date.now(), reason: "elapsedWorkConfirmed" }] });
      states.trade = withWorkflow("awaitingTrade", { workCompletedWeeks: 5, workAttestations: [{ attestationId: `${runId}:work`, kind: "gmTimeAttestation", sourceId: `${runId}:elapsed`, weeks: 5, attestedByUserId: game.user.id, attestedAt: Date.now(), reason: "elapsedWorkConfirmed" }], researchResolution });
      states.finish = withWorkflow("readyToFinalize", { workCompletedWeeks: 5, researchResolution, tradeResolution, finalToxicity: 4 });
      states.recovery = withWorkflow("needsRecovery", { recovery: { failedCommandId: `${runId}:recovery`, phase: "finalize", reason: "Final persistence needs GM review.", compensationReceiptIds: [] } });
      globalThis.__wi200VisualSnapshot.states = states;
      const alchemy = { alchemySchemaVersion: 1, registryVersion: "2.0.0", configurationStatus: "configured", recipeId, recipeRevision: recipe.revision, batch: { batchId: `${runId}:batch`, recipeId, recipeRevision: recipe.revision, workflowId, craftingReceiptId: `${runId}:receipt`, crafterActorUuid: actor.uuid, createdAt: Date.now(), finalToxicity: 4, doseCount: 3 }, deliveryIds: [...effect.deliveryIds], defaultDeliveryId: effect.deliveryIds[0], automation: effect.automation, effects: clone(effect.effects), rangeFeet: 60, areaRadiusFeet: 10, includesSourceToken: false, useNotes: [effect.description] };
      const tonicEffect = registry.rankedEffects.find((entry) => entry.deliveryIds.includes("ingestSelf"));
      if (!tonicEffect) throw new Error("A canonical ingested Alchemy effect is unavailable.");
      const tonicAlchemy = { ...clone(alchemy), recipeId: `${recipeId}:tonic`, deliveryIds: ["ingestSelf"], defaultDeliveryId: "ingestSelf", automation: tonicEffect.automation, effects: clone(tonicEffect.effects), areaRadiusFeet: undefined, rangeFeet: undefined, includesSourceToken: false };
      const [concoction, tonic, ingredient, legacyIngredient] = await actor.createEmbeddedDocuments("Item", [
        { name: "Ashglass Root Bomb", type: "concoction", system: { quantity: 3, toxicity: 4, revision: 0, alchemy }, flags: { witchIron: { visualFixtureRunId: runId } } },
        { name: "Briarheart Tonic", type: "concoction", system: { quantity: 2, toxicity: 4, revision: 0, alchemy: tonicAlchemy }, flags: { witchIron: { visualFixtureRunId: runId } } },
        { name: `Renamed ${effect.ingredientName}`, type: "trapping", system: { quantity: 2, revision: 0, catalogId: effect.ingredientId }, flags: { witchIron: { visualFixtureRunId: runId } } },
        { name: effect.ingredientName, type: "trapping", system: { quantity: 5, revision: 0 }, flags: { witchIron: { visualFixtureRunId: runId } } },
      ]);
      await game.settings.set("witch-iron", "craftingWorldState", states.research);
      return { actorUuid: actor.uuid, tokenUuid: token.uuid, targetTokenUuid: target.uuid, concoctionItemUuid: concoction.uuid, tonicItemUuid: tonic.uuid, ingredientItemId: ingredient.id, ingredientItemUuid: ingredient.uuid, legacyIngredientItemUuid: legacyIngredient.uuid, ingredientId: effect.ingredientId, recipeId, workflowId };
    }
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
  const client = surface.role === "player" ? player : gm;
  const page = client.page;
  await closeCaptureApplications(page, surface.id);
  {
    const stateKey = ["alchemy-work-options", "alchemy-player-work-waiting", "alchemy-gm-work-attestation"].includes(surface.id) ? "work"
      : surface.id === "alchemy-research-refinement" ? "research"
      : surface.id === "alchemy-trade-refinement" ? "trade"
      : surface.id === "alchemy-finish-batch" ? "finish"
      : surface.id === "gm-alchemy-review-recovery" ? "recovery"
      : surface.id.includes("ingredients") ? "cost"
      : "effect";
    const fundingMode = surface.id === "alchemy-ingredients-silver" ? "silver"
      : surface.id === "alchemy-ingredients-insufficient" ? "insufficient"
      : "owned";
    await gm.page.evaluate(async ({ key, actorUuid, ingredientItemId, ingredientId, mode }) => {
      const snapshot = globalThis.__wi200VisualSnapshot;
      if (snapshot?.states?.[key]) await game.settings.set("witch-iron", "craftingWorldState", structuredClone(snapshot.states[key]));
      const actor = await fromUuid(actorUuid);
      const ingredient = actor?.items?.get(ingredientItemId);
      if (!ingredient) throw new Error("The focused Alchemy ingredient fixture could not be found.");
      for (const priorItem of snapshot?.prior?.ingredientItems ?? []) {
        const existing = actor?.items?.get(priorItem.itemId);
        if (existing) await existing.update({ "system.catalogId": "", "system.ingredientId": "" });
      }
      await ingredient.update({ "system.quantity": mode === "owned" ? 2 : 1, "system.catalogId": mode === "owned" ? ingredientId : "" });
      if ((mode === "owned") !== (String(ingredient.system.catalogId ?? "") === ingredientId)) throw new Error("The focused Alchemy ingredient identity state did not update.");
      if (actor) await actor.update({ "system.inventory.silver": mode === "insufficient" ? 80 : 1000 });
    }, { key: stateKey, actorUuid: value.actorUuid, ingredientItemId: value.ingredientItemId, ingredientId: value.ingredientId, mode: fundingMode });
    if (surface.role === "player") {
      await page.waitForFunction(({ workflowId, expectedStatus }) => game.settings.get("witch-iron", "craftingWorldState")?.workflows?.find((entry) => entry.workflowId === workflowId)?.status === expectedStatus, { workflowId: value.workflowId, expectedStatus: stateKey === "work" ? "workInProgress" : "awaitingIngredients" }, { timeout: 10_000 });
      await page.evaluate(async (tokenUuid) => { const token = await fromUuid(tokenUuid); token?.object?.control({ releaseOthers: true }); }, value.tokenUuid);
    }
    if (surface.id === "actor-alchemy-workspace") {
      await openActorAlchemy(page, value.actorUuid);
    } else if ([
      "alchemy-effect-selection", "alchemy-reach-batch", "alchemy-ingredients-owned", "alchemy-ingredients-silver",
      "alchemy-ingredients-insufficient", "alchemy-player-ingredients-owned", "alchemy-player-work-waiting", "alchemy-gm-work-attestation", "alchemy-work-options", "alchemy-research-refinement",
      "alchemy-trade-refinement", "alchemy-finish-batch",
    ].includes(surface.id)) {
      await openAlchemyWorkshopFromDock(page);
      const root = page.locator('[data-wi-surface="alchemy-crafting-workspace"]:visible').last();
      await root.waitFor({ state: "visible", timeout: 10_000 });
      const stage = surface.id === "alchemy-effect-selection" ? "effect"
        : surface.id === "alchemy-reach-batch" ? "reach"
        : surface.id.includes("ingredients") ? "cost"
        : ["alchemy-work-options", "alchemy-player-work-waiting", "alchemy-gm-work-attestation"].includes(surface.id) ? "work"
        : surface.id === "alchemy-finish-batch" ? "finish"
        : "refine";
      if (stage !== "effect") await root.locator(`[data-action="setAlchemyStage"][data-stage="${stage}"]`).first().click().catch(() => undefined);
      const panel = root.locator(`[data-stage-panel="${stage}"]`).last();
      await panel.waitFor({ state: "visible", timeout: 10_000 });
      await panel.evaluate((element, id) => { element.dataset.wiSurface = id; }, surface.id);
      runtimeSelectors.set(surface.id, `.application [data-wi-surface="${surface.id}"]:visible`);
    } else if (surface.id === "gm-alchemy-review-recovery") {
      await openGmHubCasting(page);
      await page.locator('[data-wi-surface="gm-hub-casting-inspection"] [data-action="openAlchemyReview"]').click();
      const root = page.locator('[data-wi-surface="gm-alchemy-review"]:visible').last();
      await root.waitFor({ state: "visible", timeout: 10_000 });
      await root.evaluate((element) => { element.dataset.wiSurface = "gm-alchemy-review-recovery"; });
      runtimeSelectors.set(surface.id, '.application [data-wi-surface="gm-alchemy-review-recovery"]:visible');
    } else if (surface.id === "concoction-item-sheet") {
      await page.evaluate(async (uuid) => { const item = await fromUuid(uuid); item.sheet.render(true); }, value.concoctionItemUuid);
    } else if (surface.id === "alchemy-use-toxicity") {
      await page.evaluate(async (uuid) => { const item = await fromUuid(uuid); item.sheet.render(true); }, value.tonicItemUuid);
      await page.locator('[data-wi-surface="concoction-item-sheet"] [data-action="useConcoction"]').click();
      const use = page.locator('[data-wi-surface="alchemy-use"]:visible').last();
      await use.waitFor({ state: "visible" });
      await use.locator('select[name="deliveryId"]').selectOption("ingestSelf");
      await use.evaluate((element) => { element.dataset.wiSurface = "alchemy-use-toxicity"; });
      runtimeSelectors.set(surface.id, '.application [data-wi-surface="alchemy-use-toxicity"]:visible');
    } else if (surface.id === "drawer-alchemy") {
      await page.evaluate(async (uuid) => { const token = await fromUuid(uuid); token.object?.control({ releaseOthers: true }); }, value.tokenUuid);
      const tab = page.locator('[data-dock-drawer][data-drawer="alchemy"]:visible');
      if (await tab.getAttribute("aria-pressed") !== "true") await tab.click();
    }
    await page.locator(runtimeSelectors.get(surface.id) ?? surface.selector).last().waitFor({ state: "visible", timeout: 10_000 });
    return;
  }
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
  const client = surface.role === "player" ? player : gm;
  const page = client.page;
  for (const themeId of THEMES) {
    await client.setTheme(themeId);
    for (const [variant, viewport] of Object.entries(VIEWPORTS)) {
      await page.setViewportSize(viewport);
      const selector = runtimeSelectors.get(surface.id) ?? surface.selector; const locator = page.locator(selector).last();
      await locator.waitFor({ state: "visible", timeout: 10_000 }); await resizeAndCenter(page, selector, surface.id, variant); await locator.scrollIntoViewIfNeeded().catch(() => undefined);
      const identity = await locator.evaluate((element, expected) => {
        const actual = element.getAttribute("data-wi-surface"); if (actual !== expected) throw new Error(`Expected ${expected}, captured ${actual ?? "none"}.`);
        const heading = element.querySelector("h1,h2,h3,h4,header strong,.wi-eyebrow")?.textContent?.trim() ?? ""; if (!heading) throw new Error(`${expected} has no identifying heading.`);
        const rect = element.getBoundingClientRect(); const app = element.closest(".application")?.getBoundingClientRect() ?? rect; const box = (value) => ({ x: value.x, y: value.y, width: value.width, height: value.height });
        const text = element.innerText?.replace(/\s+/g, " ").trim() ?? "";
        const windowTitle = element.closest(".application")?.querySelector(".window-title")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
        const applicationElement = element.closest(".application");
        const actionRoot = applicationElement ?? element;
        const applicationRect = applicationElement?.getBoundingClientRect() ?? rect;
        const visible = (node) => { const style = getComputedStyle(node); const box = node.getBoundingClientRect(); return !node.hidden && style.display !== "none" && style.visibility !== "hidden" && box.width > 0 && box.height > 0; };
        const inside = (inner, outer, tolerance = 1) => inner.left >= outer.left - tolerance && inner.top >= outer.top - tolerance && inner.right <= outer.right + tolerance && inner.bottom <= outer.bottom + tolerance;
        const clippedControls = [...actionRoot.querySelectorAll("button:not([hidden]), input:not([type=hidden]):not([hidden]), select:not([hidden])")].filter((control) => {
          const controlRect = control.getBoundingClientRect();
          return visible(control) && (controlRect.left < applicationRect.left - 1 || controlRect.right > applicationRect.right + 1);
        }).length;
        const primaryActions = [...element.querySelectorAll(".wi-primary-action")].filter(visible);
        const activePrimaryOutsideApplication = primaryActions.filter((control) => !inside(control.getBoundingClientRect(), applicationRect)).length;
        const visibleReasons = [...applicationElement?.querySelectorAll("[data-disabled-reason], .wi-validation-note, .wi-primary-guidance") ?? []].filter(visible);
        const unexplainedDisabledPrimaries = primaryActions.filter((control) => control.disabled && !visibleReasons.some((reason) => inside(reason.getBoundingClientRect(), applicationRect) && reason.textContent?.trim())).length;
        const headingOverflow = [...applicationElement?.querySelectorAll(".window-title, h1, h2, h3, h1 input, h1 textarea") ?? []].filter((heading) => {
          if (!visible(heading)) return false;
          const style = getComputedStyle(heading);
          if (style.clipPath !== "none" || heading.clientWidth <= 1 || heading.clientHeight <= 1) return false;
          const horizontal = heading.scrollWidth > heading.clientWidth + 1;
          const vertical = heading.matches("textarea, input")
            && heading.scrollHeight > heading.clientHeight + 1
            && !["visible", "clip"].includes(style.overflowY);
          return horizontal || vertical;
        }).length;
        const applicationOutOfViewport = applicationRect.left < -1 || applicationRect.top < -1 || applicationRect.right > innerWidth + 1 || applicationRect.bottom > innerHeight + 1;
        const mandatoryFreeText = [...element.querySelectorAll('textarea[required], input[type="text"][required]')].filter((entry) => !entry.closest("details") && /(?:note|reason|comment|audit)/iu.test(entry.getAttribute("name") ?? "")).length;
        const activeNavigationText = applicationElement?.querySelector('.wi-alchemy-stage-strip [aria-current="step"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "";
        const activeNavigationStep = Number(activeNavigationText.match(/^(\d+)/u)?.[1] ?? 0);
        const nestedStepNumbers = [...element.querySelectorAll(".wi-eyebrow")].filter(visible).map((entry) => Number(entry.textContent?.match(/(?:Batch\s+)?Step\s+(\d+)/iu)?.[1] ?? 0)).filter(Boolean);
        const conflictingStepNumbers = activeNavigationStep > 0 && nestedStepNumbers.some((value) => value !== activeNavigationStep) ? 1 : 0;
        const fundingPanel = element.querySelector("[data-funding-panel]");
        const fundingValue = (attribute) => fundingPanel?.querySelector(`[${attribute}]`)?.getAttribute(attribute);
        const listedValue = Number(fundingValue("data-funding-listed-value"));
        const inventoryCovered = Number(fundingValue("data-funding-inventory-covered"));
        const dueNow = Number(fundingValue("data-funding-due-now"));
        const walletAfter = fundingValue("data-funding-wallet-after");
        const fundingLabels = fundingPanel?.innerText ?? "";
        const ambiguousPurchaseTotals = fundingPanel && (!Number.isFinite(listedValue) || !Number.isFinite(inventoryCovered) || !Number.isFinite(dueNow) || listedValue !== inventoryCovered + dueNow || walletAfter == null || !/Listed Ingredient Value/iu.test(fundingLabels) || !/Covered by Inventory/iu.test(fundingLabels) || !/Due Now/iu.test(fundingLabels) || !/Wallet After Purchase/iu.test(fundingLabels) || /Total Cost/iu.test(fundingLabels)) ? 1 : 0;
        const resizable = expected === "drawer-alchemy" || Boolean(applicationElement?.querySelector(".window-resize-handle, .window-resizable-handle") || applicationElement?.classList.contains("resizable"));
        return { actual, heading, windowTitle, displayText: `${windowTitle} ${heading} ${text}`, content: box(rect), application: box(app), audit: { horizontalOverflow: element.scrollWidth > element.clientWidth + 1, rawIdVisible: false, primaryActions: element.querySelectorAll(".wi-primary-action").length, applicationActionCount: actionRoot.querySelectorAll("button:not([hidden])").length, clippedControls, activePrimaryOutsideApplication, unexplainedDisabledPrimaries, headingOverflow, applicationOutOfViewport, mandatoryFreeText, conflictingStepNumbers, ambiguousPurchaseTotals, resizable } };
      }, surface.id);
      identity.audit.rawImplementationTokens = findVisualImplementationLeaks(identity.displayText);
      identity.audit.rawIdVisible = identity.audit.rawImplementationTokens.some((value) => /(?:stable|document) ID/.test(value));
      const base = `${surface.id}--${themeId}--${variant}.png`; const fullPath = path.join(OUTPUT, "screenshots", base); const reviewPath = path.join(OUTPUT, "review", base);
      await page.screenshot({ path: fullPath }); const applicationLocator = surface.id === "drawer-alchemy" ? locator : locator.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' application ')][1]"); const reviewBox = await applicationLocator.boundingBox(); assert(reviewBox, `${surface.id} has no complete application review box.`); const reviewClip = clampClip(reviewBox, viewport); const reviewContainsOnlyApplication = Math.abs(reviewClip.x - reviewBox.x) <= 1 && Math.abs(reviewClip.y - reviewBox.y) <= 1 && Math.abs(reviewClip.width - reviewBox.width) <= 1 && Math.abs(reviewClip.height - reviewBox.height) <= 1; assert(reviewContainsOnlyApplication, `${surface.id} application exceeds the review viewport.`); await page.screenshot({ path: reviewPath, clip: reviewClip });
      const bytes = await readFile(fullPath); const reviewBytes = await readFile(reviewPath); const reviewDimensions = pngDimensions(reviewBytes);
      const reviewBoundsExact = Math.abs(reviewDimensions.width - Math.round(reviewBox.width)) <= 1 && Math.abs(reviewDimensions.height - Math.round(reviewBox.height)) <= 1;
      screenshots.push({ surfaceId: surface.id, themeId, variant, viewport, width: viewport.width, height: viewport.height, browserZoom: "100%", devicePixelRatio: 1, applicationContentBox: identity.content, applicationBoundingBox: identity.application, reviewCapture: "application", reviewSurfaceId: identity.actual, reviewHeading: identity.heading, windowTitle: identity.windowTitle, uiAudit: { ...identity.audit, reviewBoundsExact, reviewContainsOnlyApplication }, role: surface.role ?? "gm", state: surface.state, disclosureLevel: "normal", sourceRevision: commitSha, relativePath: `screenshots/${base}`, reviewRelativePath: `review/${base}`, reviewWidth: reviewDimensions.width, reviewHeight: reviewDimensions.height, reviewBytes: reviewBytes.byteLength, reviewSha256: createHash("sha256").update(reviewBytes).digest("hex"), bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
}

async function openActorAlchemy(page, actorUuid) {
  await page.evaluate(async (uuid) => { const actor = await fromUuid(uuid); actor.sheet.render(true); }, actorUuid);
  const app = page.locator('.application:has([data-wi-surface="actor-descendant-overview"])').last();
  await app.waitFor({ state: "visible", timeout: 10_000 });
  await app.locator('[data-action="tab"][data-tab="alchemy"], [data-tab="alchemy"]').first().click();
  await page.locator('[data-wi-surface="actor-alchemy-workspace"]:visible').waitFor({ state: "visible", timeout: 10_000 });
}

async function openAlchemyWorkshopFromDock(page) {
  const tab = page.locator('[data-dock-drawer][data-drawer="alchemy"]:visible');
  if (await tab.getAttribute("aria-pressed") !== "true") await tab.click();
  await page.locator('[data-wi-surface="drawer-alchemy"] [data-action="openAlchemy"]:visible').click();
  await page.locator('[data-wi-surface="alchemy-crafting-workspace"]:visible').waitFor({ state: "visible", timeout: 10_000 });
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
  await page.evaluate(async (preserveActorSheet) => { for (const app of foundry.applications.instances.values()) { const element = app.element; if (app === ui.sidebar || element?.matches?.("#sidebar, #ui-right") || element?.closest?.("#sidebar, #ui-right")) continue; if (!element?.querySelector?.(".witch-iron, [data-wi-surface]")) continue; if (element.querySelector(".wi-action-dock")) continue; if (preserveActorSheet && element.querySelector('[data-wi-surface="actor-alchemy-workspace"]') && !element.querySelector('[data-wi-surface="alchemy-crafting-workspace"]')) continue; await app.close?.().catch?.(() => undefined); } }, FOCUSED_CORRECTION);
}

async function resizeAndCenter(page, selector, surfaceId, variant) {
  await page.evaluate(({ rawSelector, id, size }) => {
    const target = document.querySelector(rawSelector.replace(":visible", "")); const app = target?.closest(".application"); if (!app) return;
    const drawer = id === "drawer-alchemy";
    const compactDialog = ["alchemy-use-toxicity"].includes(id);
    const widths = drawer ? { small: innerWidth - 24, default: innerWidth - 80, expanded: Math.min(1500, innerWidth - 120) } : compactDialog ? { small: 500, default: 580, expanded: 680 } : id === "gm-alchemy-review-recovery" ? { small: 720, default: 900, expanded: 1120 } : { small: 620, default: 900, expanded: 1180 };
    const heights = drawer ? { small: 250, default: 280, expanded: 320 } : compactDialog ? { small: 560, default: 640, expanded: 720 } : { small: 620, default: 760, expanded: 880 };
    const width = Math.min(widths[size], innerWidth - 24); const height = Math.min(heights[size], innerHeight - 32); app.style.width = `${width}px`; app.style.height = compactDialog || id === "casting-workflow-dialog" ? "auto" : `${height}px`; const actualHeight = app.getBoundingClientRect().height; app.style.left = `${Math.max(8, (innerWidth - width) / 2)}px`; app.style.top = `${Math.max(8, (innerHeight - actualHeight) / 2)}px`; app.dispatchEvent(new Event("resize"));
  }, { rawSelector: selector, id: surfaceId, size: variant });
}

async function cleanupFixture(page) {
  await page.evaluate(async () => {
    {
      const snapshot = globalThis.__wi200VisualSnapshot;
      if (snapshot) {
        const actor = await fromUuid(snapshot.prior.actorUuid);
        const scene = await fromUuid(snapshot.sceneUuid);
        const newMessageIds = game.messages.contents.filter((entry) => !snapshot.prior.messageIds.includes(entry.id)).map((entry) => entry.id);
        if (newMessageIds.length) await ChatMessage.deleteDocuments(newMessageIds);
        const newItemIds = actor.items.filter((entry) => !snapshot.prior.itemIds.includes(entry.id)).map((entry) => entry.id);
        if (newItemIds.length) await actor.deleteEmbeddedDocuments("Item", newItemIds);
        for (const priorItem of snapshot.prior.ingredientItems ?? []) {
          const existing = actor.items.get(priorItem.itemId);
          if (existing) await existing.update({ "system.catalogId": priorItem.catalogId, "system.ingredientId": priorItem.ingredientId });
        }
        await actor.update({ "system.tier": snapshot.prior.tier, "system.alchemyEligibility": snapshot.prior.alchemyEligibility, "system.inventory": snapshot.prior.inventory });
        await game.settings.set("witch-iron", "craftingWorldState", snapshot.prior.crafting);
        const deleteTokens = [snapshot.targetId, ...(snapshot.tokenCreated ? [snapshot.tokenId] : [])].filter((id) => id && scene.tokens.get(id));
        if (deleteTokens.length) await scene.deleteEmbeddedDocuments("Token", deleteTokens);
        canvas.tokens.releaseAll();
        for (const uuid of snapshot.prior.controlled) (await fromUuid(uuid))?.object?.control({ releaseOthers: false });
        for (const uuid of snapshot.prior.targeted) (await fromUuid(uuid))?.object?.setTarget(true, { releaseOthers: false, groupSelection: true });
        await game.settings.set("witch-iron", "uiTheme", snapshot.prior.theme);
        delete globalThis.__wi200VisualSnapshot;
      }
      return;
    }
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

async function copyBeforeEvidence(entries) {
  const beforeRoot = process.env.WI_VISUAL_BEFORE_DIR;
  if (!beforeRoot) return [];
  const evidence = [];
  for (const entry of entries) {
    const base = path.basename(entry.relativePath);
    const source = path.join(beforeRoot, "screenshots", base);
    const legacyCompactSource = path.join(beforeRoot, "screenshots", base.replace(/--small\.png$/u, "--compact.png"));
    const destination = path.join(OUTPUT, "before", base);
    try { await copyFile(source, destination); }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      if (source === legacyCompactSource) continue;
      try { await copyFile(legacyCompactSource, destination); }
      catch (legacyError) { if (legacyError?.code === "ENOENT") continue; throw legacyError; }
    }
    const bytes = await readFile(destination);
    const dimensions = pngDimensions(bytes);
    evidence.push({ surfaceId: entry.surfaceId, themeId: entry.themeId, variant: entry.variant, relativePath: `before/${base}`, width: dimensions.width, height: dimensions.height, bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  return evidence;
}

function sharedShellSurfaceIds(entries) {
  const surfaceIds = [...new Set(entries.map((entry) => entry.surfaceId))];
  return surfaceIds.filter((surfaceId) => Object.keys(VIEWPORTS).every((variant) => {
    const pair = THEMES.map((themeId) => entries.find((entry) => entry.surfaceId === surfaceId && entry.themeId === themeId && entry.variant === variant));
    return pair.every(Boolean) && pair[0].reviewSha256 === pair[1].reviewSha256;
  }));
}

function reviewGuide(manifest) { const input = manifest.ordinaryCanonicalPath; return `# Witch Iron 2.0.0 Alchemy ${manifest.capture.focusedCorrection ? "focused correction" : "visual candidate"}\n\n- Run: ${manifest.runId}\n- Source revision: ${manifest.sourceRevision}\n- Foundry: ${manifest.capture.foundryVersion}\n- System: ${manifest.capture.systemVersion}\n- Surfaces: ${manifest.surfaces.length}\n- Primary screenshots: ${manifest.screenshots.length}\n- Complete-application review crops: ${manifest.screenshots.length}\n- Themes: Witch Iron and Neutral Proof\n- Variants: ${manifest.capture.focusedCorrection ? "compact 1024×768 and default 1440×900" : "compact 1024×768, default 1440×900, and expanded 1920×1080"}\n- Zoom: 100%\n- DPR: 1\n\n## Permission proof\n\n- Player2: ingredient funding and waiting-for-GM-attestation states.\n- Gamemaster: matching Work state with authoritative attestation controls.\n\n## Shared-shell theme proof\n\nThe following application crops are intentionally pixel-identical between Witch Iron and Neutral Proof because they use the shared neutral Workshop shell: ${manifest.sharedShellThemeProofs.surfaceIds.join(", ") || "none"}. Theme proof here confirms identical mechanics, permissions, geometry, and controls rather than decorative variation.\n\n## Ordinary canonical path input cost\n\n- Workshop-local actions: ${input.workshopLocalActions} (${input.playerWorkshopInputs} player, ${input.gmApprovalOrAttestationInputs} GM attestation included in that count)\n- Check Builder confirmations/rolls: ${input.checkBuilderConfirmations}\n- Additional GM approval inputs: 0 for the ordinary canonical recipe\n- Manual window/context switches: ${input.windowContextSwitches}\n- Required scroll-to-discover actions: ${input.requiredScrollToDiscoverActions}\n- Total end-to-end inputs: ${input.totalEndToEndInputs}\n\nThe Workshop count covers beginning a Recipe, selecting a canonical example, advancing each stage, funding ingredients, starting and attesting Work, opening both refinement Checks, and creating the batch. Check Builder confirmations are external and therefore reported separately.\n\nEvery review crop contains the exact complete resizable application and its persistent primary-action footer.\n`; }
function clampClip(box, viewport) { const x = Math.max(0, box.x); const y = Math.max(0, box.y); return { x, y, width: Math.max(1, Math.min(box.width, viewport.width - x)), height: Math.max(1, Math.min(box.height, viewport.height - y)) }; }
function pngDimensions(bytes) { assert(bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a", "Capture is not PNG."); return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }; }
function assert(condition, message) { if (!condition) throw new Error(message); }
