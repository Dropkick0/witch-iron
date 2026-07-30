import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CANONICAL_SURFACE_IDS } from "./visual-candidate-audit.mjs";

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "..", "..", "Witch-Iron-1.6.0-Final-QA"));
const variants = ["small", "default", "expanded"];

async function json(name) {
  return JSON.parse(await readFile(path.join(root, name), "utf8"));
}

const journal = (await readFile(path.join(root, "capture-journal.ndjson"), "utf8"))
  .split(/\r?\n/u)
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const supplement = [
  ...(await json("trace-clock-captures.json")).screenshots,
  ...(await json("multi-defender-proof.json")).screenshots,
];
const latest = new Map();
for (const entry of [...supplement, ...journal]) {
  latest.set(`${entry.surfaceId}:${entry.variant}`, entry);
}
const screenshots = CANONICAL_SURFACE_IDS.flatMap((surfaceId) =>
  variants.map((variant) => latest.get(`${surfaceId}:${variant}`)));
const missing = screenshots.flatMap((entry, index) =>
  entry ? [] : [`${CANONICAL_SURFACE_IDS[Math.floor(index / 3)]}:${variants[index % 3]}`]);
if (missing.length) throw new Error(`Missing capture metadata: ${missing.join(", ")}`);

const neutralProofs = (await json("neutral-proofs.json")).neutralProofs;
const manifest = {
  schemaVersion: 2,
  title: "Witch Iron 1.6.0 Final UI/UX Candidate",
  capture: {
    foundryVersion: "14 build 365",
    systemVersion: "1.6.0",
    browserZoom: "100%",
    devicePixelRatio: 1,
    sourceRevision: "feature/ui-ux-foundation-uncommitted",
    generatedAt: new Date().toISOString(),
  },
  surfaces: CANONICAL_SURFACE_IDS.map((id) => ({
    id,
    label: id.split("-").map((word) => word.replace(/^\w/u, (letter) => letter.toUpperCase())).join(" "),
  })),
  triads: CANONICAL_SURFACE_IDS.map((surfaceId) => ({
    surfaceId,
    variants,
    complete: true,
  })),
  screenshots,
  neutralProofs,
  certificationNotes: {
    gateCDesignDirection: "approved",
    nativeHotbar: "Foundry real 1–0 slots preserved",
    responseSurface: "single owner-directed response surface",
    multiDefenderProof: "North Door Sentinel / CERT 1.5 Player and South Stair Sentinel / CERT 1.5 Defender persisted identically across reload",
    publicationState: "uncommitted and unpushed",
  },
};

await writeFile(path.join(root, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Assembled ${screenshots.length} screenshots for ${manifest.surfaces.length} canonical surfaces and ${neutralProofs.length} neutral proofs.`);
