import { describe, expect, it } from "vitest";

import { isRobotAgent, parseUserAgent } from "../src/user-agent.js";

const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1";
const FIREFOX_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";

describe("user agents", () => {
  it("names the browser and the system", () => {
    expect(parseUserAgent(CHROME_MAC)).toEqual({ browser: "chrome", osSlug: "macos", os: { name: "macOS", version: "10.15.7" } });
    expect(parseUserAgent(SAFARI_IPHONE)).toEqual({ browser: "safari", osSlug: "ios", os: { name: "iOS", version: "18.4" } });
    expect(parseUserAgent(FIREFOX_WINDOWS).browser).toBe("firefox");
    expect(parseUserAgent(CHROME_ANDROID)).toMatchObject({ browser: "chrome", osSlug: "android" });
    expect(parseUserAgent(EDGE).browser).toBe("edge");
  });

  it("knows robots", () => {
    const markers = ["bot", "headlesschrome"];
    expect(isRobotAgent("Mozilla/5.0 (compatible; Googlebot/2.1)", markers)).toBe(true);
    expect(isRobotAgent("Mozilla/5.0 HeadlessChrome/120", markers)).toBe(true);
    expect(isRobotAgent(CHROME_MAC, markers)).toBe(false);
  });
});
