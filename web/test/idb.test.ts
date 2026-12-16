import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";

import { openIndexedDb } from "../src/idb.js";

describe("the IndexedDB store", () => {
  it("is null without IndexedDB", async () => {
    expect(await openIndexedDb(undefined)).toBeNull();
  });

  it("keeps meta values and the queue in order", async () => {
    const store = (await openIndexedDb(new IDBFactory()))!;
    await store.setMeta("anonymous_id", "abc");
    expect(await store.getMeta("anonymous_id")).toBe("abc");
    expect(await store.getMeta("missing")).toBeUndefined();
    await store.deleteMeta("anonymous_id");
    expect(await store.getMeta("anonymous_id")).toBeUndefined();

    const first = await store.addItem({ kind: "events", createdAt: 1, bytes: 10, item: { wire: { n: 1 } } });
    const second = await store.addItem({ kind: "identifications", createdAt: 2, bytes: 20, item: { wire: { n: 2 } } });
    expect(second).toBeGreaterThan(first);
    const rows = await store.listItems();
    expect(rows.map((row) => [row.seq, row.kind])).toEqual([
      [first, "events"],
      [second, "identifications"],
    ]);
    await store.deleteItems([first]);
    expect((await store.listItems()).map((row) => row.seq)).toEqual([second]);
    await store.clearItems();
    expect(await store.listItems()).toEqual([]);
  });

  it("survives being opened again", async () => {
    const factory = new IDBFactory();
    const one = (await openIndexedDb(factory))!;
    await one.setMeta("known", { email: "a@b.c" });
    const two = (await openIndexedDb(factory))!;
    expect(await two.getMeta("known")).toEqual({ email: "a@b.c" });
  });
});
