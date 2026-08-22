import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const VARIANTS = Object.freeze({
  small: Object.freeze({ width: 1024, height: 768 }),
  default: Object.freeze({ width: 1440, height: 900 }),
  expanded: Object.freeze({ width: 1920, height: 1080 })
});
const PROOF_SURFACES = new Set([
  "actor-descendant-overview",
  "gm-hub-conditions",
  "workflow-hit-location-cover",
  "wi-component-showroom"
]);
export const CANONICAL_SURFACE_IDS = Object.freeze([
  "actor-descendant-overview",
  "actor-descendant-combat-gear",
  "actor-descendant-medicine",
  "actor-npc-overview",
  "actor-npc-combat-gear",
  "actor-npc-medicine",
  "actor-line-dashboard",
  "item-weapon",
  "item-armor",
  "item-injury",
  "item-disease",
  "item-trapping-service",
  "combat-readiness-hud",
  "combat-readiness-hud-minimized",
  "combat-readiness-hud-player",
  "drawer-armor-details",
  "drawer-combat-record",
  "workflow-check-builder",
  "workflow-combat-response",
  "workflow-hit-location-cover",
  "workflow-medical-treatment",
  "workflow-campaign-clock-correction",
  "workflow-line-create",
  "campaign-clock",
  "gm-hub-conditions",
  "gm-hub-medicine",
  "gm-hub-quarrels",
  "gm-hub-harm-wear",
  "gm-hub-world",
  "gm-hub-campaign",
  "gm-hub-history",
  "commerce-actor-selector",
  "commerce-shop",
  "commerce-actor-trade",
  "commerce-item-inspector",
  "trappings-catalog",
  "chat-check",
  "chat-combat-workflow",
  "chat-combat-location-phase",
  "chat-combat-battle-wear",
  "chat-combat-resolved",
  "chat-medical",
  "chat-resolution",
  "inspector-rule-traces",
  "notification-error-recovery"
]);
export const EXCHANGE_SURFACE_IDS = Object.freeze([
  "workflow-area-targeting",
  "workflow-combat-response",
  "chat-combat-exchange",
  "drawer-combat-responses",
  "workflow-combat-branch-intervention",
  "chat-combat-exchange-terminal",
  "item-weapon-area-setting",
]);
export const WORLD_SURFACE_IDS = Object.freeze([
  "campaign-clock",
  "advance-time-dialog",
  "actor-needs",
  "travel-planner",
  "travel-encounter-card",
  "terrain-challenge",
  "storm-card",
  "season-dashboard",
  "seasonal-event-card",
  "gm-hub-world",
]);
export const CASTING_SURFACE_IDS = Object.freeze([
  "spell-item-sheet",
  "miracle-item-sheet",
  "actor-casting-workspace",
  "casting-workflow-dialog",
  "chat-casting-extended",
  "chat-casting-backlash",
  "chat-casting-gm-input",
  "chat-casting-target-response",
  "spontaneous-builder",
  "precedent-browser",
  "gm-hub-casting-inspection",
  "drawer-casting",
]);
export const CASTING_FOCUSED_CORRECTION_SURFACE_IDS = Object.freeze([
  "spell-item-sheet",
  "miracle-item-sheet",
  "actor-casting-workspace",
  "casting-workflow-dialog",
  "spontaneous-builder",
  "precedent-browser",
  "gm-hub-casting-inspection",
]);
export const ALCHEMY_SURFACE_IDS = Object.freeze([
  "actor-alchemy-workspace",
  "alchemy-effect-selection",
  "alchemy-reach-batch",
  "alchemy-ingredients-owned",
  "alchemy-ingredients-silver",
  "alchemy-ingredients-insufficient",
  "alchemy-work-options",
  "alchemy-research-refinement",
  "alchemy-trade-refinement",
  "alchemy-finish-batch",
  "concoction-item-sheet",
  "alchemy-use-toxicity",
  "drawer-alchemy",
  "gm-alchemy-review-recovery",
]);
export const ALCHEMY_FOCUSED_CORRECTION_SURFACE_IDS = Object.freeze([
  "alchemy-effect-selection",
  "alchemy-ingredients-owned",
  "alchemy-ingredients-silver",
  "alchemy-ingredients-insufficient",
  "alchemy-player-ingredients-owned",
  "alchemy-player-work-waiting",
  "alchemy-gm-work-attestation",
  "alchemy-research-refinement",
  "alchemy-trade-refinement",
  "concoction-item-sheet",
  "gm-alchemy-review-recovery",
]);
const EXCHANGE_THEMES = Object.freeze(["witch-iron", "neutral-proof"]);
const MAX_REPORTED_FAILURES = 100;

const VISUAL_LEAK_PATTERNS = Object.freeze([
  ["localization key", /\b(?:TYPES|WITCHIRON|WI)\.[A-Za-z0-9_.-]+\b/g],
  ["stable affiliation ID", /\b(?:blue\.crosswind|brown\.howler|yellow\.cairn|green\.briar|gray\.murk|purple\.toll|red\.brand|white\.lye|foul\.miasma|first\.aether|bygorr|corvis|dominus|furnos|minera|nox|thonjun|ynir)\b/g],
  ["stable content ID", /\b(?:spell|miracle|power|precedent|effect|provider|talent|alchemy|recipe|workflow|batch)\.[a-z0-9][a-z0-9._-]*\b/g],
  ["Foundry document ID", /\b(?:Actor|Token|ChatMessage|Item|Scene)\.[A-Za-z0-9]{8,}(?:\.[A-Za-z0-9.]+)?\b/g],
  ["Markdown heading", /(?:^|\s)#{1,6}\s+\S+/gm],
  ["internal enum", /\b(?:RatedCondition|QuarrelRequest|Automatic)\b/g],
  ["implementation label", /\b(?:Typed Execution|Authoritative Timing|Quarrel Request|Rated Condition|Effect Node|Provider|Condition Adjust|Status Adjust|Check Adjust|Damage Or Soak|Weapon On Next Hit)\b/gi],
  ["JSON payload", /(?:^|\s)[\[{]\s*"[A-Za-z0-9_-]+"\s*:/gm],
]);

export function findVisualImplementationLeaks(value) {
  const text = String(value ?? "");
  const leaks = [];
  for (const [kind, pattern] of VISUAL_LEAK_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) leaks.push(`${kind}: ${match[0].trim()}`);
  }
  return [...new Set(leaks)];
}

function invariant(condition, message, failures) {
  if (!condition) failures.push(message);
}

function isBox(value) {
  return value
    && Number.isFinite(value.x)
    && Number.isFinite(value.y)
    && Number.isFinite(value.width)
    && Number.isFinite(value.height)
    && value.width > 0
    && value.height > 0;
}

function readPngDimensions(bytes) {
  const signature = "89504e470d0a1a0a";
  if (bytes.subarray(0, 8).toString("hex") !== signature) {
    throw new Error("capture is not a PNG");
  }
  if (bytes.subarray(12, 16).toString("ascii") !== "IHDR") {
    throw new Error("capture has no PNG IHDR");
  }
  return Object.freeze({
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20)
  });
}

async function inspectCapture(root, entry, failures, label) {
  invariant(typeof entry.relativePath === "string" && entry.relativePath.length > 0, `${label}: missing relativePath`, failures);
  if (!entry.relativePath) return null;
  const absolutePath = resolve(root, entry.relativePath);
  let bytes;
  try {
    bytes = await readFile(absolutePath);
  } catch {
    failures.push(`${label}: missing file ${entry.relativePath}`);
    return null;
  }
  let dimensions;
  try {
    dimensions = readPngDimensions(bytes);
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
    return null;
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  invariant(entry.bytes === bytes.byteLength, `${label}: byte count mismatch`, failures);
  invariant(entry.sha256 === sha256, `${label}: SHA-256 mismatch`, failures);
  invariant(entry.width === dimensions.width && entry.height === dimensions.height, `${label}: image dimensions mismatch`, failures);
  return Object.freeze({ sha256, dimensions });
}

export async function auditVisualCandidate(candidateRoot) {
  const root = resolve(candidateRoot);
  const failures = [];
  let manifest;
  try {
    manifest = JSON.parse(await readFile(resolve(root, "manifest.json"), "utf8"));
  } catch (error) {
    return Object.freeze({ ok: false, failures: [`manifest.json: ${error.message}`] });
  }

  invariant(manifest.schemaVersion === 2, "manifest schemaVersion must be 2", failures);
  invariant(manifest.capture?.foundryVersion === "14 build 365", "Foundry capture version must be 14 build 365", failures);
  const exchangeCandidate = manifest.capture?.systemVersion === "1.7.0";
  const worldCandidate = manifest.capture?.systemVersion === "1.8.0";
  const castingCandidate = manifest.capture?.systemVersion === "1.9.0";
  const alchemyCandidate = manifest.capture?.systemVersion === "2.0.0";
  const focusedAlchemyCorrection = alchemyCandidate && manifest.capture?.focusedCorrection === true;
  const focusedCastingCorrection = castingCandidate && manifest.capture?.focusedCorrection === true;
  invariant(exchangeCandidate || worldCandidate || castingCandidate || alchemyCandidate || manifest.capture?.systemVersion === "1.6.0", "system capture version must be 1.6.0 through 2.0.0", failures);
  invariant(manifest.capture?.browserZoom === "100%", "browser zoom must be 100%", failures);
  invariant(manifest.capture?.devicePixelRatio === 1, "devicePixelRatio must be 1", failures);
  const expectedSurfaces = focusedAlchemyCorrection ? ALCHEMY_FOCUSED_CORRECTION_SURFACE_IDS : alchemyCandidate ? ALCHEMY_SURFACE_IDS : focusedCastingCorrection ? CASTING_FOCUSED_CORRECTION_SURFACE_IDS : castingCandidate ? CASTING_SURFACE_IDS : worldCandidate ? WORLD_SURFACE_IDS : exchangeCandidate ? EXCHANGE_SURFACE_IDS : CANONICAL_SURFACE_IDS;
  const expectedVariants = focusedAlchemyCorrection ? Object.freeze({ small: VARIANTS.small, default: VARIANTS.default }) : VARIANTS;
  const expectedTriads = focusedAlchemyCorrection ? 22 : alchemyCandidate ? 28 : focusedCastingCorrection ? 14 : castingCandidate ? 24 : worldCandidate ? 20 : exchangeCandidate ? 14 : 45;
  const expectedScreenshots = focusedAlchemyCorrection ? 44 : alchemyCandidate ? 84 : focusedCastingCorrection ? 42 : castingCandidate ? 72 : worldCandidate ? 60 : exchangeCandidate ? 42 : 135;
  invariant(Array.isArray(manifest.surfaces) && manifest.surfaces.length === expectedSurfaces.length, `exactly ${expectedSurfaces.length} surfaces are required`, failures);
  invariant(Array.isArray(manifest.triads) && manifest.triads.length === expectedTriads, `exactly ${expectedTriads} triads are required`, failures);
  invariant(Array.isArray(manifest.screenshots) && manifest.screenshots.length === expectedScreenshots, `exactly ${expectedScreenshots} primary screenshots are required`, failures);
  if (alchemyCandidate) {
    invariant(Number.isSafeInteger(manifest.ordinaryCanonicalPath?.workshopLocalActions) && manifest.ordinaryCanonicalPath.workshopLocalActions >= 8 && manifest.ordinaryCanonicalPath.workshopLocalActions <= 10, "ordinary canonical Alchemy path must report 8–10 Workshop-local actions", failures);
    invariant(Number.isSafeInteger(manifest.ordinaryCanonicalPath?.checkBuilderConfirmations) && manifest.ordinaryCanonicalPath.checkBuilderConfirmations >= 0, "ordinary canonical Alchemy path must report Check Builder inputs", failures);
    invariant(Number.isSafeInteger(manifest.ordinaryCanonicalPath?.gmApprovalOrAttestationInputs) && manifest.ordinaryCanonicalPath.gmApprovalOrAttestationInputs >= 0, "ordinary canonical Alchemy path must report GM authority inputs", failures);
    invariant(Number.isSafeInteger(manifest.ordinaryCanonicalPath?.windowContextSwitches) && manifest.ordinaryCanonicalPath.windowContextSwitches >= 0, "ordinary canonical Alchemy path must report window/context switches", failures);
    invariant(manifest.ordinaryCanonicalPath?.requiredScrollToDiscoverActions === 0, "ordinary canonical Alchemy path must require no scrolling to discover a primary action", failures);
    invariant(manifest.ordinaryCanonicalPath?.totalEndToEndInputs === manifest.ordinaryCanonicalPath.workshopLocalActions + manifest.ordinaryCanonicalPath.checkBuilderConfirmations + manifest.ordinaryCanonicalPath.windowContextSwitches, "ordinary canonical Alchemy total must equal its non-overlapping input categories", failures);
    invariant(manifest.ordinaryCanonicalPath?.onePrimaryActionPerStage === true, "ordinary canonical Alchemy stages must expose one primary action", failures);
    invariant(manifest.ordinaryCanonicalPath?.redundantConfirmation === false, "ordinary canonical Alchemy path must not repeat an already reviewed confirmation", failures);
    if (focusedAlchemyCorrection) {
      invariant(Array.isArray(manifest.beforeEvidence) && manifest.beforeEvidence.length === 32, "focused Alchemy correction retains the 32 available rejected-candidate before images", failures);
      invariant(manifest.sharedShellThemeProofs?.intentional === true && Array.isArray(manifest.sharedShellThemeProofs.surfaceIds), "focused Alchemy correction must document intentional shared-shell theme proofs", failures);
      invariant((manifest.surfaces ?? []).find((entry) => entry.id === "alchemy-player-ingredients-owned")?.role === "player", "Player2 ingredient evidence must be identified as player-operated", failures);
      invariant((manifest.surfaces ?? []).find((entry) => entry.id === "alchemy-player-work-waiting")?.role === "player", "Player2 waiting evidence must be identified as player-operated", failures);
      invariant((manifest.surfaces ?? []).find((entry) => entry.id === "alchemy-gm-work-attestation")?.role === "gm", "GM attestation evidence must be identified as GM-operated", failures);
      for (const entry of manifest.beforeEvidence ?? []) await inspectCapture(root, entry, failures, `before/${entry.surfaceId ?? "unknown"}/${entry.variant ?? "unknown"}`);
    }
  }

  const surfaceIds = new Set((manifest.surfaces ?? []).map((surface) => surface.id));
  const surfaceRoles = new Map((manifest.surfaces ?? []).map((surface) => [surface.id, surface.role]));
  invariant(surfaceIds.size === expectedSurfaces.length, "surface IDs must be unique", failures);
  const canonicalIds = new Set(expectedSurfaces);
  for (const surfaceId of canonicalIds) {
    invariant(surfaceIds.has(surfaceId), `missing canonical surface ${surfaceId}`, failures);
  }
  for (const surfaceId of surfaceIds) {
    invariant(canonicalIds.has(surfaceId), `unexpected surface ${surfaceId}`, failures);
  }
  const screenshotKeys = new Set();
  const triadHashes = new Map();

  for (const entry of manifest.screenshots ?? []) {
    const label = `${entry.surfaceId ?? "unknown"}/${entry.variant ?? "unknown"}`;
    invariant(surfaceIds.has(entry.surfaceId), `${label}: unknown surface ID`, failures);
    invariant(Object.hasOwn(expectedVariants, entry.variant), `${label}: invalid variant`, failures);
    const expected = expectedVariants[entry.variant];
    if (expected) {
      invariant(entry.viewport?.width === expected.width && entry.viewport?.height === expected.height, `${label}: incorrect viewport`, failures);
      invariant(entry.width === expected.width && entry.height === expected.height, `${label}: primary capture must be full viewport`, failures);
    }
    invariant(entry.browserZoom === "100%", `${label}: capture zoom must be 100%`, failures);
    invariant(entry.devicePixelRatio === 1, `${label}: capture DPR must be 1`, failures);
    invariant(isBox(entry.applicationContentBox), `${label}: missing application content box`, failures);
    invariant(isBox(entry.applicationBoundingBox), `${label}: missing application bounding box`, failures);
    invariant(typeof entry.role === "string" && entry.role.length > 0, `${label}: missing role`, failures);
    invariant(entry.role === surfaceRoles.get(entry.surfaceId), `${label}: screenshot role does not match its declared surface role`, failures);
    invariant(typeof entry.state === "string" && entry.state.length > 0, `${label}: missing state`, failures);
    invariant(["normal", "advanced", "debug"].includes(entry.disclosureLevel), `${label}: invalid disclosure level`, failures);
    invariant(typeof entry.sourceRevision === "string" && entry.sourceRevision.length > 0, `${label}: missing source revision`, failures);
    if (exchangeCandidate || worldCandidate || castingCandidate || alchemyCandidate) invariant(EXCHANGE_THEMES.includes(entry.themeId), `${label}: invalid or missing themeId`, failures);
    const themedCandidate = exchangeCandidate || worldCandidate || castingCandidate || alchemyCandidate;
    const key = `${entry.surfaceId}:${themedCandidate ? `${entry.themeId}:` : ""}${entry.variant}`;
    invariant(!screenshotKeys.has(key), `${label}: duplicate manifest entry`, failures);
    screenshotKeys.add(key);
    const inspected = await inspectCapture(root, entry, failures, label);
    if (inspected) {
      const triadKey = `${entry.surfaceId}:${themedCandidate ? entry.themeId : "default"}`;
      const hashes = triadHashes.get(triadKey) ?? new Set();
      invariant(!hashes.has(inspected.sha256), `${label}: duplicate image within triad`, failures);
      hashes.add(inspected.sha256);
      triadHashes.set(triadKey, hashes);
    }
    invariant(typeof entry.reviewRelativePath === "string", `${label}: missing cropped review image`, failures);
    invariant(entry.reviewCapture === "application", `${label}: review crop must contain the complete application`, failures);
    invariant(entry.uiAudit?.applicationActionCount > 0, `${label}: complete review application has no visible action`, failures);
    invariant(entry.reviewSurfaceId === entry.surfaceId, `${label}: review crop surface identity mismatch`, failures);
    invariant(typeof entry.reviewHeading === "string" && entry.reviewHeading.trim().length > 0, `${label}: review crop has no identifying heading`, failures);
    if (castingCandidate) {
      invariant(Array.isArray(entry.uiAudit?.rawImplementationTokens), `${label}: missing implementation-language audit`, failures);
      invariant((entry.uiAudit?.rawImplementationTokens?.length ?? 1) === 0, `${label}: player-facing raw implementation language (${entry.uiAudit?.rawImplementationTokens?.join(", ") ?? "audit missing"})`, failures);
      invariant(entry.uiAudit?.rawIdVisible === false, `${label}: ordinary content exposes a raw stable ID`, failures);
      if (entry.surfaceId === "actor-casting-workspace") invariant(entry.uiAudit?.actorCastingReachable === true, `${label}: Casting content or compact inspector summary is not reachable`, failures);
      invariant(findVisualImplementationLeaks(entry.reviewHeading).length === 0, `${label}: review heading exposes implementation language`, failures);
      invariant(findVisualImplementationLeaks(entry.windowTitle ?? "").length === 0, `${label}: application title exposes implementation language`, failures);
    }
    if (alchemyCandidate) {
      invariant(Array.isArray(entry.uiAudit?.rawImplementationTokens) && entry.uiAudit.rawImplementationTokens.length === 0, `${label}: player-facing raw implementation language`, failures);
      invariant(entry.uiAudit?.rawIdVisible === false, `${label}: ordinary content exposes a raw stable ID`, failures);
      invariant(entry.uiAudit?.clippedControls === 0, `${label}: controls are clipped outside the surface`, failures);
      invariant(entry.uiAudit?.horizontalOverflow === false, `${label}: surface requires horizontal scrolling`, failures);
      invariant(entry.uiAudit?.activePrimaryOutsideApplication === 0, `${label}: active-stage primary action is outside the visible application`, failures);
      invariant(entry.uiAudit?.unexplainedDisabledPrimaries === 0, `${label}: disabled primary action lacks a visible nearby reason`, failures);
      invariant(entry.uiAudit?.headingOverflow === 0, `${label}: heading text overflows its available box`, failures);
      invariant(entry.uiAudit?.applicationOutOfViewport === false, `${label}: application bounds exceed the viewport`, failures);
      invariant(entry.uiAudit?.reviewBoundsExact === true, `${label}: review crop does not exactly match application bounds`, failures);
      invariant(entry.uiAudit?.reviewContainsOnlyApplication === true, `${label}: review crop may include parent or sibling pixels`, failures);
      invariant(entry.uiAudit?.conflictingStepNumbers === 0, `${label}: active navigation and visible nested step numbering conflict`, failures);
      invariant(entry.uiAudit?.ambiguousPurchaseTotals === 0, `${label}: ingredient funding totals are ambiguous or arithmetically inconsistent`, failures);
      if (entry.surfaceId !== "drawer-alchemy") invariant(entry.uiAudit?.resizable === true, `${label}: framed application is not resizable`, failures);
      invariant(entry.uiAudit?.mandatoryFreeText === 0, `${label}: ordinary workflow requires free-text commentary`, failures);
      invariant(findVisualImplementationLeaks(entry.reviewHeading).length === 0, `${label}: review heading exposes implementation language`, failures);
      invariant(findVisualImplementationLeaks(entry.windowTitle ?? "").length === 0, `${label}: application title exposes implementation language`, failures);
    }
    if (worldCandidate) {
      invariant(Array.isArray(entry.uiAudit?.rawImplementationTokens) && entry.uiAudit.rawImplementationTokens.length === 0, `${label}: player-facing raw implementation language`, failures);
      invariant(entry.uiAudit?.unexplainedDisabledPrimaries === 0, `${label}: disabled primary action lacks guidance`, failures);
      invariant(entry.uiAudit?.clippedControls === 0, `${label}: controls are clipped outside the surface`, failures);
      invariant(entry.uiAudit?.horizontalOverflow === false, `${label}: surface requires horizontal scrolling`, failures);
      invariant(entry.uiAudit?.editableDerivedInputs === 0, `${label}: derived World values remain editable`, failures);
      if (["travel-planner", "terrain-challenge", "season-dashboard"].includes(entry.surfaceId)) {
        invariant(entry.uiAudit?.hasTargets === true, `${label}: commit workflow has no target summary`, failures);
        invariant(entry.uiAudit?.hasPreview === true, `${label}: commit workflow has no consequence preview`, failures);
        invariant(entry.uiAudit?.hasNextStep === true, `${label}: workflow does not explain what happens next`, failures);
        invariant(entry.uiAudit?.primaryActionCount === 1, `${label}: workflow must expose exactly one primary action`, failures);
      }
    }
    if (entry.reviewRelativePath) {
      try {
        const reviewBytes = await readFile(resolve(root, entry.reviewRelativePath));
        const reviewDimensions = readPngDimensions(reviewBytes);
        invariant(entry.reviewBytes === reviewBytes.byteLength, `${label}: review byte count mismatch`, failures);
        invariant(entry.reviewSha256 === createHash("sha256").update(reviewBytes).digest("hex"), `${label}: review SHA-256 mismatch`, failures);
        invariant(entry.reviewWidth === reviewDimensions.width && entry.reviewHeight === reviewDimensions.height, `${label}: review dimensions mismatch`, failures);
        invariant(reviewDimensions.width > 0 && reviewDimensions.height > 0, `${label}: empty cropped review image`, failures);
      } catch {
        failures.push(`${label}: missing cropped review image ${entry.reviewRelativePath}`);
      }
    }
  }

  if (exchangeCandidate) {
    const proofs = manifest.areaSelfTargetProofs ?? [];
    invariant(proofs.length === 2, "Area self-targeting requires enabled and disabled focused proofs", failures);
    const byCase = new Map(proofs.map((proof) => [proof.case, proof]));
    const enabled = byCase.get("enabled");
    const disabled = byCase.get("disabled");
    invariant(enabled?.attackingTokenIncluded === true, "enabled Area proof must include the attacking Token", failures);
    invariant(disabled?.attackingTokenIncluded === false, "disabled Area proof must exclude the attacking Token", failures);
    invariant(disabled?.sameActorTokenIncluded === true, "disabled Area proof must retain a separate Token representing the same Actor", failures);
    for (const proof of proofs) {
      const label = `area-self-target/${proof.case ?? "unknown"}`;
      invariant(typeof proof.relativePath === "string" && proof.relativePath.startsWith("proof/"), `${label}: invalid proof path`, failures);
      if (!proof.relativePath) continue;
      try {
        const bytes = await readFile(resolve(root, proof.relativePath));
        invariant(proof.bytes === bytes.byteLength, `${label}: byte count mismatch`, failures);
        invariant(proof.sha256 === createHash("sha256").update(bytes).digest("hex"), `${label}: SHA-256 mismatch`, failures);
      } catch {
        failures.push(`${label}: missing focused proof ${proof.relativePath}`);
      }
    }
  }

  for (const surfaceId of surfaceIds) {
    const themes = exchangeCandidate || worldCandidate || castingCandidate || alchemyCandidate ? EXCHANGE_THEMES : ["default"];
    for (const theme of themes) for (const variant of Object.keys(expectedVariants)) {
      invariant(screenshotKeys.has(`${surfaceId}:${exchangeCandidate || worldCandidate || castingCandidate || alchemyCandidate ? `${theme}:` : ""}${variant}`), `${surfaceId}/${theme}: missing ${variant} capture`, failures);
    }
    for (const theme of themes) invariant(triadHashes.get(`${surfaceId}:${theme}`)?.size === Object.keys(expectedVariants).length, `${surfaceId}/${theme}: responsive set does not contain distinct captures`, failures);
  }

  const triads = new Map((manifest.triads ?? []).map((triad) => [`${triad.surfaceId}:${exchangeCandidate || worldCandidate || castingCandidate || alchemyCandidate ? triad.themeId : "default"}`, triad]));
  invariant(triads.size === expectedTriads, "triad surface/theme IDs must be unique", failures);
  for (const surfaceId of surfaceIds) for (const theme of exchangeCandidate || worldCandidate || castingCandidate || alchemyCandidate ? EXCHANGE_THEMES : ["default"]) {
    const triad = triads.get(`${surfaceId}:${theme}`);
    invariant(triad?.complete === true, `${surfaceId}/${theme}: triad is not marked complete`, failures);
    invariant(JSON.stringify(triad?.variants) === JSON.stringify(Object.keys(expectedVariants)), `${surfaceId}/${theme}: responsive variants are incomplete or out of order`, failures);
  }

  const neutralProofs = manifest.neutralProofs ?? [];
  if (!exchangeCandidate && !worldCandidate && !castingCandidate && !alchemyCandidate) invariant(neutralProofs.length >= 4, "neutralProofs must include the showroom and three proof surfaces", failures);
  const neutralIds = new Set();
  for (const entry of neutralProofs) {
    const label = `neutral/${entry.surfaceId ?? "unknown"}`;
    invariant(PROOF_SURFACES.has(entry.surfaceId), `${label}: not an approved neutral proof surface`, failures);
    invariant(entry.themeId === "neutral-proof", `${label}: wrong theme ID`, failures);
    invariant(!neutralIds.has(entry.surfaceId), `${label}: duplicate neutral proof`, failures);
    neutralIds.add(entry.surfaceId);
    await inspectCapture(root, entry, failures, label);
  }
  for (const surfaceId of exchangeCandidate || worldCandidate || castingCandidate || alchemyCandidate ? [] : PROOF_SURFACES) {
    invariant(neutralIds.has(surfaceId), `neutral/${surfaceId}: missing required neutral proof`, failures);
  }

  return Object.freeze({
    ok: failures.length === 0,
    failures: Object.freeze(failures),
    summary: Object.freeze({
      surfaces: surfaceIds.size,
      triads: triads.size,
      screenshots: screenshotKeys.size,
      neutralProofs: neutralIds.size
    })
  });
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll("\\", "/")}`).href) {
  const candidateRoot = process.argv[2] ?? process.env.WI_VISUAL_CANDIDATE_DIR;
  if (!candidateRoot) {
    console.error("Usage: npm run cert:visual -- <candidate-folder>");
    process.exitCode = 2;
  } else {
    const result = await auditVisualCandidate(candidateRoot);
    if (!result.ok) {
      console.error(`Visual candidate audit failed with ${result.failures.length} issue(s):`);
      for (const failure of result.failures.slice(0, MAX_REPORTED_FAILURES)) console.error(`- ${failure}`);
      if (result.failures.length > MAX_REPORTED_FAILURES) {
        console.error(`- … ${result.failures.length - MAX_REPORTED_FAILURES} additional issue(s) omitted`);
      }
      process.exitCode = 1;
    } else {
      console.log(`Visual candidate audit passed: ${result.summary.surfaces} surfaces, ${result.summary.triads} triads, ${result.summary.screenshots} screenshots, ${result.summary.neutralProofs} neutral proofs.`);
    }
  }
}
