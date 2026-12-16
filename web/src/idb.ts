import type { Row, Store } from "./types.js";

const DATABASE = "idunio";
const META = "meta";
const ITEMS = "items";

function wrap<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

class IdbStore implements Store {
  constructor(private readonly db: IDBDatabase) {}

  async getMeta(key: string): Promise<unknown> {
    return wrap(this.db.transaction(META, "readonly").objectStore(META).get(key));
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    const transaction = this.db.transaction(META, "readwrite");
    transaction.objectStore(META).put(value, key);
    await done(transaction);
  }

  async deleteMeta(key: string): Promise<void> {
    const transaction = this.db.transaction(META, "readwrite");
    transaction.objectStore(META).delete(key);
    await done(transaction);
  }

  async addItem(row: Omit<Row, "seq">): Promise<number> {
    const transaction = this.db.transaction(ITEMS, "readwrite");
    const key = await wrap(transaction.objectStore(ITEMS).add(row));
    await done(transaction);
    return key as number;
  }

  async listItems(): Promise<Row[]> {
    const transaction = this.db.transaction(ITEMS, "readonly");
    const store = transaction.objectStore(ITEMS);
    const [rows, keys] = await Promise.all([wrap(store.getAll()), wrap(store.getAllKeys())]);
    return (rows as Omit<Row, "seq">[]).map((row, at) => ({ ...row, seq: keys[at] as number }));
  }

  async deleteItems(seqs: number[]): Promise<void> {
    if (seqs.length === 0) return;
    const transaction = this.db.transaction(ITEMS, "readwrite");
    const store = transaction.objectStore(ITEMS);
    for (const seq of seqs) store.delete(seq);
    await done(transaction);
  }

  async clearItems(): Promise<void> {
    const transaction = this.db.transaction(ITEMS, "readwrite");
    transaction.objectStore(ITEMS).clear();
    await done(transaction);
  }
}

export async function openIndexedDb(factory: IDBFactory | undefined): Promise<Store | null> {
  if (!factory) return null;
  try {
    const request = factory.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      if (!db.objectStoreNames.contains(ITEMS)) db.createObjectStore(ITEMS, { autoIncrement: true });
    };
    return new IdbStore(await wrap(request));
  } catch {
    return null;
  }
}
