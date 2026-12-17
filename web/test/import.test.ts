import { describe, expect, it } from "vitest";

describe("importing the package", () => {
  it("touches nothing outside a browser and init does nothing", async () => {
    expect(typeof (globalThis as Record<string, unknown>).window).toBe("undefined");
    const sdk = await import("../src/index.js");
    expect(() => sdk.init({ key: "idu_web_x" })).not.toThrow();
    expect(() => sdk.track("Product Viewed")).not.toThrow();
    expect(sdk.tracking.get()).toBe("pending");
    expect(sdk.inspect().queue_items).toBe(0);
    await expect(sdk.flush()).resolves.toBeUndefined();
  });

  it("imports the push subpath without a window and answers as unsupported", async () => {
    const push = await import("../src/push/index.js");
    expect(push.permission()).toBe("unsupported");
    expect(push.isSupported()).toBe(false);
    expect(push.canAsk()).toBe(false);
    expect(() => push.subscribe()).not.toThrow();
    expect(() => push.unsubscribe()).not.toThrow();
    expect(push.state()).toEqual({ permission: "unsupported", is_subscribed: false, subscription_id: null, is_asking: false });
  });
});
