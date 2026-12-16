import { describe, expect, it } from "vitest";

import { loadCases } from "./support/contract.js";
import { runCase } from "./support/run-case.js";

const cases = loadCases();

describe("conformance cases of the shared contract", () => {
  for (const found of cases) {
    it(found.name, async () => {
      await runCase(found.data);
    });
  }

  it("has every case of the contract folder", () => {
    expect(cases.length).toBeGreaterThanOrEqual(84);
  });
});
