import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { copySw } from "../bin/copy-sw.mjs";

describe("idunio-web copy-sw", () => {
  it("copies the worker into a folder it creates", () => {
    const base = mkdtempSync(path.join(tmpdir(), "idunio-"));
    const source = path.join(base, "worker.js");
    writeFileSync(source, "worker");
    const target = copySw(path.join(base, "public", "deep"), "idunio-sw.js", source);
    expect(readFileSync(target, "utf8")).toBe("worker");
    expect(path.basename(target)).toBe("idunio-sw.js");
  });

  it("says to build first when the file is missing", () => {
    expect(() => copySw(tmpdir(), "x.js", "/nope/missing.js")).toThrow(/build the package first/);
  });
});
