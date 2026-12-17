import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];

vi.mock("../src/sw/worker.js", () => ({
  createWorker: () => ({
    install: () => {
      calls.push("install");
      return new Promise<void>(() => undefined);
    },
    sync: () => {
      calls.push("sync");
      return new Promise<void>(() => undefined);
    },
    push: async () => undefined,
    click: async () => undefined,
    close: async () => undefined,
    subscriptionChanged: async () => undefined,
  }),
}));

type Listener = (event: { waitUntil(work: Promise<unknown>): void }) => void;

const listeners = new Map<string, Listener>();

async function settled(work: Promise<unknown>[]): Promise<boolean> {
  let done = false;
  void Promise.all(work).then(() => {
    done = true;
  });
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  return done;
}

function fire(name: string): Promise<unknown>[] {
  const work: Promise<unknown>[] = [];
  listeners.get(name)!({ waitUntil: (promise) => void work.push(promise) });
  return work;
}

describe("the events of the service worker file", () => {
  beforeEach(async () => {
    calls.length = 0;
    listeners.clear();
    vi.resetModules();
    (globalThis as unknown as Record<string, unknown>).self = {
      registration: { scope: "https://shop.example.com/", showNotification: async () => undefined, pushManager: {} },
      clients: { claim: async () => undefined, matchAll: async () => [], openWindow: async () => undefined },
      skipWaiting: async () => undefined,
      navigator: { language: "pt-BR" },
      addEventListener: (type: string, listener: Listener) => void listeners.set(type, listener),
    };
    await import("../src/sw/entry.js");
  });

  afterEach(() => {
    delete (globalThis as unknown as Record<string, unknown>).self;
  });

  it("installs without waiting for the record of the installation, which goes over the network", async () => {
    const work = fire("install");
    expect(calls).toEqual(["install"]);
    expect(await settled(work)).toBe(true);
  });

  it("activates without waiting for the interactions it sends from its queue", async () => {
    const work = fire("activate");
    expect(await settled(work)).toBe(true);
    expect(calls).toEqual(["sync"]);
  });
});
