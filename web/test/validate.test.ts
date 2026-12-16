import { describe, expect, it } from "vitest";

import { byteLength } from "../src/bytes.js";
import { checkChannel, checkEventLimits, checkIdentifiers, checkInitOptions, checkName, checkProperties } from "../src/validate.js";

describe("names", () => {
  it("accepts 1 to 200 characters and refuses the rest", () => {
    expect(checkName("Product Viewed")).toBeNull();
    expect(checkName("x".repeat(200))).toBeNull();
    expect(checkName("😀".repeat(200))).toBeNull();
    expect(checkName("")?.reason).toBe("too_short");
    expect(checkName("x".repeat(201))?.reason).toBe("too_long");
    expect(checkName("a\u0007b")?.reason).toBe("control_characters");
    expect(checkName(5)?.reason).toBe("invalid_format");
  });

  it("reserves the prefix idunio. only with the dot", () => {
    expect(checkName("idunio.message_clicked")?.reason).toBe("reserved_prefix");
    expect(checkName("idunio.")?.reason).toBe("reserved_prefix");
    expect(checkName("idunio_message_clicked")).toBeNull();
    expect(checkName("idunio.page", true)).toBeNull();
  });
});

describe("properties and limits of the whole event", () => {
  it("wants an object", () => {
    expect(checkProperties(undefined)).toBeNull();
    expect(checkProperties({ a: 1 })).toBeNull();
    expect(checkProperties([1])?.reason).toBe("invalid_format");
    expect(checkProperties("x")?.reason).toBe("invalid_format");
  });

  it("counts depth with the event as level 1", () => {
    let nested: Record<string, unknown> = {};
    for (let level = 1; level < 8; level += 1) nested = { a: nested };
    expect(checkEventLimits({ properties: { deep: nested } }, 100)).toBeNull();
    expect(checkEventLimits({ properties: { deep: { a: nested } } }, 100)?.reason).toBe("too_deep");
  });

  it("counts keys, text bytes and size", () => {
    const keys: Record<string, number> = {};
    for (let at = 0; at < 600; at += 1) keys[`k${at}`] = 1;
    expect(checkEventLimits({ properties: keys }, 100)?.reason).toBe("too_many");
    expect(checkEventLimits({ properties: { t: "x".repeat(8192) } }, 100)).toBeNull();
    expect(checkEventLimits({ properties: { t: "x".repeat(8193) } }, 100)?.reason).toBe("too_large");
    expect(checkEventLimits({ properties: {} }, 65536)).toBeNull();
    expect(checkEventLimits({ properties: {} }, 65537)?.reason).toBe("too_large");
    expect(byteLength("é😀")).toBe(6);
  });
});

describe("identifiers, consent and init options", () => {
  it("checks types and values", () => {
    expect(checkIdentifiers({ email: "a@b.c", customer_id: 7 })).toBeNull();
    expect(checkIdentifiers({ Email: "a" })).toMatchObject({ field: "identifiers.Email", reason: "invalid_format" });
    expect(checkIdentifiers({ email: "" })).toMatchObject({ field: "identifiers.email", reason: "required" });
    expect(checkIdentifiers({ email: "x".repeat(513) })).toMatchObject({ reason: "too_long" });
    expect(checkIdentifiers({})).toMatchObject({ field: "identifiers", reason: "required" });
    const many: Record<string, string> = {};
    for (let at = 0; at < 21; at += 1) many[`t${at}`] = "v";
    expect(checkIdentifiers(many)).toMatchObject({ field: "identifiers", reason: "too_many" });
  });

  it("checks channels and statuses", () => {
    expect(checkChannel("push_web", "granted")).toBeNull();
    expect(checkChannel("fax", "granted")).toMatchObject({ field: "channel" });
    expect(checkChannel("sms", "maybe")).toMatchObject({ field: "status" });
  });

  it("refuses an environment option and a missing key", () => {
    expect(checkInitOptions({ key: "k" })).toEqual([]);
    expect(checkInitOptions({ key: "k", environment: "staging" })).toEqual([{ code: "invalid_option", field: "environment" }]);
    expect(checkInitOptions({})).toEqual([{ code: "invalid_option", field: "key" }]);
    expect(checkInitOptions({ key: "k", tracking: "denied" })).toEqual([{ code: "invalid_option", field: "tracking" }]);
  });
});
