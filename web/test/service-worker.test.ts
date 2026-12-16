import { describe, expect, it } from "vitest";

import { MemoryStore } from "../src/storage.js";
import type { HttpRequest } from "../src/types.js";
import { createWorker, withClick } from "../src/sw/worker.js";

describe("idu_click on a destination", () => {
  it("goes before the fragment and keeps the query", () => {
    expect(withClick("https://a.test/p", "t")).toBe("https://a.test/p?idu_click=t");
    expect(withClick("https://a.test/p?x=1#f", "t")).toBe("https://a.test/p?x=1&idu_click=t#f");
  });

  it("leaves a redirect link alone", () => {
    expect(withClick("https://ingest.idunio.com/r/abc", "abc")).toBe("https://ingest.idunio.com/r/abc");
  });

  it("encodes the token", () => {
    expect(withClick("https://a.test/", "a b&c")).toBe("https://a.test/?idu_click=a%20b%26c");
  });
});

describe("the worker queue", () => {
  async function setup(status: number | "network") {
    const store = new MemoryStore();
    await store.setMeta("sw_config", { key: "k", endpoint: "https://ingest.test" });
    const sent: HttpRequest[] = [];
    let answer: number | "network" = status;
    const worker = createWorker({
      now: () => 1_000,
      randomBytes: () => new Uint8Array(10),
      fetch: async (request) => {
        sent.push(request);
        if (answer === "network") throw new Error("down");
        return { status: answer, header: () => null, json: async () => ({}) };
      },
      openStore: async () => store,
      showNotification: async () => undefined,
      matchWindows: async () => [],
      openWindow: async () => undefined,
      scope: "https://shop.test/",
    });
    return { store, sent, worker, answer: (next: number | "network") => void (answer = next) };
  }

  const delivered = { data: { idunio: { token: "tok", targets: { body: "https://shop.test/" }, click_behavior: {} } } };

  it("keeps a click it could not send and sends it on the next sync", async () => {
    const { store, sent, worker, answer } = await setup("network");
    await worker.click(delivered, "");
    expect(((await store.getMeta("sw_queue")) as unknown[]).length).toBe(1);
    answer(202);
    await worker.sync();
    expect(sent).toHaveLength(2);
    expect(await store.getMeta("sw_queue")).toBeUndefined();
  });

  it("drops what the server refuses for good", async () => {
    const { store, worker } = await setup(400);
    await worker.click(delivered, "");
    expect(await store.getMeta("sw_queue")).toBeUndefined();
  });

  it("keeps only the last 200 shown messages", async () => {
    const { store, worker } = await setup(202);
    for (let at = 0; at < 205; at += 1) {
      await worker.push({ web_push: 8030, notification: { title: "t", tag: `s${at}`, data: { idunio: { send_id: `s${at}`, token: `t${at}` } } } }, false);
    }
    const shown = (await store.getMeta("sw_shown")) as string[];
    expect(shown).toHaveLength(200);
    expect(shown[199]).toBe("s204");
  });

  it("does nothing without the settings the page stored", async () => {
    const store = new MemoryStore();
    const sent: HttpRequest[] = [];
    const worker = createWorker({
      now: () => 1,
      randomBytes: () => new Uint8Array(10),
      fetch: async (request) => {
        sent.push(request);
        return { status: 202, header: () => null, json: async () => ({}) };
      },
      openStore: async () => store,
      showNotification: async () => undefined,
      matchWindows: async () => [],
      openWindow: async () => undefined,
      scope: "https://shop.test/",
    });
    await worker.click(delivered, "");
    await worker.install();
    expect(sent).toEqual([]);
  });
});
