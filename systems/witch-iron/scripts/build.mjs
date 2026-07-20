import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "dist");

await rm(out, { recursive: true, force: true });
await mkdir(resolve(out, "scripts"), { recursive: true });
await build({
  entryPoints: [resolve(root, "src/main.ts")],
  outfile: resolve(out, "scripts/witch-iron.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  sourcemap: true,
  target: "es2022",
});

for (const path of ["system.json", "styles", "fonts", "lang", "templates"]) {
  await cp(resolve(root, path), resolve(out, path), { recursive: true });
}
