import { gzipSync } from "node:zlib";

import { build } from "esbuild";
import { describe, expect, it } from "vitest";

async function bundled(entry: string): Promise<number> {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2020",
    write: false,
    legalComments: "none",
  });
  return gzipSync(result.outputFiles[0]!.contents).length;
}

describe("size of the package", () => {
  it("keeps the core under 12 KiB compressed", async () => {
    expect(await bundled("src/index.ts")).toBeLessThanOrEqual(12 * 1024);
  });

  it("keeps the service worker under 4 KiB compressed", async () => {
    const result = await build({
      entryPoints: ["src/sw/entry.ts"],
      bundle: true,
      minify: true,
      format: "iife",
      target: "es2020",
      write: false,
      legalComments: "none",
    });
    expect(gzipSync(result.outputFiles[0]!.contents).length).toBeLessThanOrEqual(4 * 1024);
  });

  it("keeps the push subpath out of the core", async () => {
    const result = await build({ entryPoints: ["src/index.ts"], bundle: true, write: false, format: "esm", target: "es2020" });
    expect(result.outputFiles[0]!.text).not.toContain("PushManager");
  });
});
