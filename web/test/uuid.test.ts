import { describe, expect, it } from "vitest";

import { uuidv7 } from "../src/uuid.js";

describe("uuidv7", () => {
  it("has version 7, the variant bits and the time in the first 48 bits", () => {
    const random = new Uint8Array([0xff, 0xff, 0xff, 0xff, 1, 2, 3, 4, 5, 6]);
    const id = uuidv7(Date.parse("2026-12-15T12:00:00.000Z"), random);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const time = parseInt(id.replace("-", "").slice(0, 12), 16);
    expect(time).toBe(Date.parse("2026-12-15T12:00:00.000Z"));
    expect(id.endsWith("010203040506")).toBe(true);
  });

  it("differs when the random bytes differ and sorts by time", () => {
    const zero = new Uint8Array(10);
    const first = uuidv7(1000, zero);
    const second = uuidv7(2000, zero);
    expect(first < second).toBe(true);
    expect(uuidv7(1000, new Uint8Array(10).fill(9))).not.toBe(first);
  });
});
