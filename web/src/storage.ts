import type { Row, Store } from "./types.js";

export class MemoryStore implements Store {
  private readonly meta = new Map<string, unknown>();
  private readonly rows = new Map<number, Row>();
  private sequence = 0;

  async getMeta(key: string): Promise<unknown> {
    return this.meta.get(key);
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    this.meta.set(key, value);
  }

  async deleteMeta(key: string): Promise<void> {
    this.meta.delete(key);
  }

  async addItem(row: Omit<Row, "seq">): Promise<number> {
    this.sequence += 1;
    this.rows.set(this.sequence, { ...row, seq: this.sequence });
    return this.sequence;
  }

  async listItems(): Promise<Row[]> {
    return Array.from(this.rows.values());
  }

  async deleteItems(seqs: number[]): Promise<void> {
    for (const seq of seqs) this.rows.delete(seq);
  }

  async clearItems(): Promise<void> {
    this.rows.clear();
  }
}
