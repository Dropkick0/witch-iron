import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { compilePack } from "@foundryvtt/foundryvtt-cli";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspace = resolve(root, "../..");
// Windows can keep live Foundry pack logs open. Automated certification may
// select an isolated output directory without touching the installed bundle.
// The default build is staged beside dist and swapped into place only after the
// complete bundle succeeds, so a lock or build failure cannot erase the
// currently installed system.
const configuredOut = process.env.WITCH_IRON_BUILD_OUT
  ? resolve(process.env.WITCH_IRON_BUILD_OUT)
  : undefined;
const liveOut = resolve(root, "dist");
const atomicInstall = configuredOut === undefined;
const out = configuredOut ?? await mkdtemp(resolve(root, ".dist-build-"));
const virtualSource = {
  name: "witch-iron-virtual-source",
  setup(builder) {
    builder.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind === "entry-point" && args.path === "witch-iron-entry") return { path: resolve(root, "src/main.ts"), namespace: "witch-iron-source" };
      if (args.kind === "entry-point") return { path: resolve(args.path), namespace: "witch-iron-source" };
      if (args.path === "@witch-iron/contracts") return { path: resolve(workspace, "packages/contracts/src/index.ts"), namespace: "witch-iron-source" };
      if (args.path === "@witch-iron/rules") return { path: resolve(workspace, "packages/rules/src/index.ts"), namespace: "witch-iron-source" };
      if (args.path.startsWith(".")) return { path: resolve(dirname(args.importer), args.path), namespace: "witch-iron-source" };
      return { path: args.path, external: true };
    });
    builder.onLoad({ filter: /.*/, namespace: "witch-iron-source" }, async (args) => ({ contents: await readFile(args.path, "utf8"), loader: "ts" }));
  },
};

let installed = false;
try {
  await rm(out, { recursive: true, force: true });
  await mkdir(resolve(out, "scripts"), { recursive: true });
  await build({
  entryPoints: ["witch-iron-entry"],
  outfile: resolve(out, "scripts/witch-iron.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  plugins: [virtualSource],
  sourcemap: true,
  target: "es2022",
  });

  for (const path of ["system.json", "styles", "fonts", "lang", "templates"]) {
    await cp(resolve(root, path), resolve(out, path), { recursive: true });
  }

  const generatorBuild = await build({
  entryPoints: [resolve(root, "src/catalog-items.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  plugins: [virtualSource],
  write: false,
  target: "es2022",
  });
  const temporaryRoot = await mkdtemp(resolve(tmpdir(), "witch-iron-packs-"));
  try {
    const generatorPath = resolve(temporaryRoot, "catalog-items.mjs");
    await writeFile(generatorPath, generatorBuild.outputFiles[0].text, "utf8");
    const { catalogPackSources } = await import(`${pathToFileURL(generatorPath).href}?build=${Date.now()}`);
    const sources = catalogPackSources();
    const packs = [
      ["witch-iron-trappings", sources.trappings],
      ["witch-iron-services", sources.services],
      ["witch-iron-qualities", sources.qualities],
      ["witch-iron-spells", sources.spells],
      ["witch-iron-miracles", sources.miracles],
    ];
    for (const [name, documents] of packs) {
      const sourceDirectory = resolve(temporaryRoot, name);
      const outputDirectory = resolve(out, "packs", name);
      await mkdir(sourceDirectory, { recursive: true });
      for (const source of documents) {
        const idSource = source.system?.canonicalId
          || source.system?.catalogId
          || (source.system?.stableId ? `${source.system.qualityType}:${source.system.stableId}` : undefined)
          || `${source.type}:${source.name}`;
        const id = createHash("sha256").update(String(idSource)).digest("hex").slice(0, 16);
        const document = {
          _key: `!items!${id}`,
          _id: id,
          name: source.name,
          type: source.type,
          img: source.type === "spell" ? "icons/svg/explosion.svg" : source.type === "miracle" ? "icons/svg/angel.svg" : "icons/svg/item-bag.svg",
          system: source.system,
          effects: [],
          folder: null,
          sort: 0,
          ownership: { default: 0 },
          flags: {},
        };
        await writeFile(resolve(sourceDirectory, `${id}.json`), `${JSON.stringify(document)}\n`, "utf8");
      }
      await compilePack(sourceDirectory, outputDirectory);
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }

  if (atomicInstall) {
    const backup = resolve(root, `.dist-backup-${process.pid}-${Date.now()}`);
    let movedExisting = false;
    try {
      try {
        await rename(liveOut, backup);
        movedExisting = true;
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
      await rename(out, liveOut);
      installed = true;
      if (movedExisting) {
        await rm(backup, { recursive: true, force: true }).catch((error) => {
          console.warn(`Installed the new bundle, but could not remove ${backup}: ${error.message}`);
        });
      }
    } catch (error) {
      if (movedExisting) {
        try {
          await rename(backup, liveOut);
        } catch {
          // Preserve the original error; the backup remains recoverable.
        }
      }
      throw error;
    }
  } else {
    installed = true;
  }
} finally {
  if (atomicInstall && !installed) {
    await rm(out, { recursive: true, force: true });
  }
}
