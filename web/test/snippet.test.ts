import { describe, expect, it } from "vitest";

import { makeApi } from "../src/api.js";
import { Client } from "../src/client.js";
import { activateStub, renderSnippet, takeOverQueue } from "../src/snippet.js";
import { contract } from "./support/contract.js";

function run(code: string) {
  const scripts: Array<Record<string, unknown>> = [];
  const fakeWindow: Record<string, any> = {};
  const fakeDocument = {
    createElement: () => ({}) as Record<string, unknown>,
    head: { appendChild: (element: Record<string, unknown>) => void scripts.push(element) },
  };
  new Function("window", "document", code)(fakeWindow, fakeDocument);
  return { fakeWindow, scripts };
}

describe("the snippet", () => {
  const code = renderSnippet({ version: "1.0.0", integrity: "sha384-abc" });

  it("renders the example of the contract exactly, as the generator of the docs does", () => {
    const example = contract.snippet;
    expect(renderSnippet({ version: example.version, integrity: example.integrity, baseUrl: example.base_url })).toBe(example.rendered);
  });

  it("refuses to render without an integrity hash", () => {
    expect(() => renderSnippet({ version: "1.0.0", integrity: "" })).toThrow(/integrity/);
    expect(() => renderSnippet({ version: "1.0.0", integrity: "md5-abc" })).toThrow(/integrity/);
  });

  it("loads the versioned file with its hash and no credentials", () => {
    const { scripts } = run(code);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatchObject({
      src: "https://ingest.idunio.com/sdk/web/1.0.0/idunio.min.js",
      integrity: "sha384-abc",
      crossOrigin: "anonymous",
      async: true,
    });
  });

  it("queues every method that returns nothing and none that returns a value", () => {
    const { fakeWindow } = run(code);
    const queue = fakeWindow.idunio;
    for (const path of ["init", "track", "page", "identify", "reset", "flush", "on", "debug"]) expect(typeof queue[path]).toBe("function");
    expect(typeof queue.tracking.set).toBe("function");
    expect(typeof queue.consent.set).toBe("function");
    for (const path of ["subscribe", "unsubscribe", "showPrompt", "declinedSoftPrompt"]) {
      expect(typeof queue.push[path]).toBe("function");
      expect(queue.push_[path]).toBe(queue.push[path]);
    }
    expect(queue.inspect).toBeUndefined();
    expect(queue.push.canAsk).toBeUndefined();
    queue.track("A", { n: 1 });
    queue.tracking.set("denied");
    queue.push.showPrompt({ title: "T" });
    queue.push_.subscribe();
    expect(queue.push(["page"])).toBe(5);
    expect(Array.prototype.slice.call(queue)).toEqual([
      ["track", "A", { n: 1 }],
      ["tracking.set", "denied"],
      ["push.showPrompt", { title: "T" }],
      ["push.subscribe"],
      ["page"],
    ]);
  });

  it("is a no-op the second time and replays in order on activation", () => {
    const { fakeWindow } = run(code);
    const queue = fakeWindow.idunio;
    queue.loaded = true;
    new Function("window", "document", code)(fakeWindow, { createElement: () => ({}), head: { appendChild: () => undefined } });
    expect(fakeWindow.idunio).toBe(queue);

    const calls: string[] = [];
    const client = new Client(() => {
      throw new Error("no platform needed");
    });
    const api = makeApi(client);
    api.track = (name: string) => void calls.push(`track:${name}`);
    api.consent.set = (channel: string, status: string) => void calls.push(`consent:${channel}:${status}`);
    fakeWindow.idunio = [["track", "A"], ["consent.set", "email", "granted"], ["nope.nothing"], ["track", "B"]];
    let ready = 0;
    client.on("ready", () => (ready += 1));
    activateStub(fakeWindow.idunio, api as never, client);
    expect(calls).toEqual(["track:A", "consent:email:granted", "track:B"]);
    expect(ready).toBe(1);
  });

  it("takes over a queue made by a tag manager and keeps accepting pushes", () => {
    const calls: string[] = [];
    const client = new Client(() => {
      throw new Error("no platform needed");
    });
    const api = makeApi(client);
    api.track = (name: string) => void calls.push(`track:${name}`);
    const queue = takeOverQueue([["track", "A"]], api as never);
    queue.push(["track", "B"], ["track", "C"]);
    expect(calls).toEqual(["track:A", "track:B", "track:C"]);
  });
});
