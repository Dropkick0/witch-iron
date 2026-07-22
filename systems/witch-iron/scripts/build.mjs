import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspace = resolve(root, "../..");
const out = resolve(root, "dist");
const virtualSource = {
  name: "witch-iron-virtual-source",
  setup(builder) {
    builder.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind === "entry-point") return { path: resolve(root, "src/main.ts"), namespace: "witch-iron-source" };
      if (args.path === "@witch-iron/contracts") return { path: resolve(workspace, "packages/contracts/src/index.ts"), namespace: "witch-iron-source" };
      if (args.path === "@witch-iron/rules") return { path: resolve(workspace, "packages/rules/src/index.ts"), namespace: "witch-iron-source" };
      if (args.path.startsWith(".")) return { path: resolve(dirname(args.importer), args.path), namespace: "witch-iron-source" };
      return { path: args.path, external: true };
    });
    builder.onLoad({ filter: /.*/, namespace: "witch-iron-source" }, async (args) => ({ contents: await readFile(args.path, "utf8"), loader: "ts" }));
  },
};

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
