export interface PreviewEntry {
  readonly content: string;
  readonly language: string;
  readonly binary: boolean;
  readonly truncated: boolean;
  readonly error: string | null;
  readonly fetchedAt: number;
  readonly lineCount: number;
}

/**
 * LRU cache of capped file previews. The map only needs the first lines of the
 * files currently on screen, so keeping a few hundred entries is enough and
 * bounds memory even on 500k datasets.
 */
export class PreviewCache {
  private readonly entries = new Map<string, PreviewEntry>();

  constructor(private readonly maxEntries = 240) {}

  get(id: string): PreviewEntry | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    this.entries.delete(id);
    this.entries.set(id, entry);
    return entry;
  }

  set(id: string, entry: PreviewEntry): void {
    if (this.entries.has(id)) this.entries.delete(id);
    this.entries.set(id, entry);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
  }

  delete(id: string): void {
    this.entries.delete(id);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}