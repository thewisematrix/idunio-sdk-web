import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const shared = { bundle: true, target: "es2020", legalComments: "none" };

await build({
  ...shared,
  entryPoints: { index: "src/index.ts", push: "src/push/index.ts", react: "src/react/index.ts" },
  external: ["react"],
  outdir: "dist",
  format: "esm",
  splitting: true,
  chunkNames: "chunks/[name]-[hash]",
});
await build({ ...shared, entryPoints: ["src/snippet.ts"], outfile: "dist/snippet-render.mjs", format: "esm" });
await build({ ...shared, entryPoints: ["src/sw/entry.ts"], outfile: "dist/idunio-sw.js", format: "iife", minify: true });
await build({
  ...shared,
  entryPoints: ["src/browser-entry.ts"],
  outfile: "dist/idunio.min.js",
  format: "iife",
  minify: true,
});

const hash = createHash("sha384").update(readFileSync("dist/idunio.min.js")).digest("base64");
writeFileSync("dist/idunio.min.js.integrity", `sha384-${hash}\n`);
const workerHash = createHash("sha384").update(readFileSync("dist/idunio-sw.js")).digest("base64");
writeFileSync("dist/idunio-sw.js.integrity", `sha384-${workerHash}\n`);

const tsc = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.build.json", "--emitDeclarationOnly"], {
  stdio: "inherit",
});
process.exit(tsc.status ?? 1);
