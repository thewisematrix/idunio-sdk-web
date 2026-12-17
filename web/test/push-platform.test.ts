import { describe, expect, it } from "vitest";

import { createBrowserPushPlatform } from "../src/push/platform.js";

class FakeWorker extends EventTarget {
  constructor(public state: string) {
    super();
  }

  become(state: string): void {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

function registration(found: { active?: FakeWorker; waiting?: FakeWorker; installing?: FakeWorker }) {
  return { active: found.active ?? null, waiting: found.waiting ?? null, installing: found.installing ?? null };
}

async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  return done;
}

describe("the service worker the push platform waits for", () => {
  it("is ready at once when the worker is already active", async () => {
    const ready = createBrowserPushPlatform().ready(registration({ active: new FakeWorker("activated") }));
    expect(await settled(ready)).toBe(true);
  });

  it("waits for a worker registered for the first time until it is activated", async () => {
    const worker = new FakeWorker("installing");
    const ready = createBrowserPushPlatform().ready(registration({ installing: worker }));
    expect(await settled(ready)).toBe(false);
    worker.become("installed");
    expect(await settled(ready)).toBe(false);
    worker.become("activating");
    expect(await settled(ready)).toBe(false);
    worker.become("activated");
    expect(await settled(ready)).toBe(true);
  });

  it("waits for a waiting worker to be activated", async () => {
    const worker = new FakeWorker("installed");
    const ready = createBrowserPushPlatform().ready(registration({ waiting: worker }));
    expect(await settled(ready)).toBe(false);
    worker.become("activated");
    expect(await settled(ready)).toBe(true);
  });

  it("stops waiting when the installation fails", async () => {
    const worker = new FakeWorker("installing");
    const ready = createBrowserPushPlatform().ready(registration({ installing: worker }));
    worker.become("redundant");
    expect(await settled(ready)).toBe(true);
  });

  it("does not wait for an update while an older worker is active", async () => {
    const ready = createBrowserPushPlatform().ready(
      registration({ active: new FakeWorker("activated"), installing: new FakeWorker("installing") }),
    );
    expect(await settled(ready)).toBe(true);
  });
});
