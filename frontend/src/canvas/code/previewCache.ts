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
  private bytes = 0;

  constructor(
    private readonly maxEntries = 240,
    private readonly maxBytes = 32 * 1024 * 1024,
  ) {}

  get(id: string): PreviewEntry | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    this.entries.delete(id);
    this.entries.set(id, entry);
    return entry;
  }

  set(id: string, entry: PreviewEntry): void {
    const existing = this.entries.get(id);
    if (existing) {
      this.entries.delete(id);
      this.bytes -= entryBytes(existing);
    }
    this.entries.set(id, entry);
    this.bytes += entryBytes(entry);
    while (this.entries.size > this.maxEntries || (this.bytes > this.maxBytes && this.entries.size > 1)) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      const evicted = this.entries.get(oldest.value);
      this.entries.delete(oldest.value);
      if (evicted) this.bytes -= entryBytes(evicted);
    }
  }

  delete(id: string): void {
    const existing = this.entries.get(id);
    if (!existing) return;
    this.entries.delete(id);
    this.bytes -= entryBytes(existing);
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }

  get byteSize(): number {
    return this.bytes;
  }

  get size(): number {
    return this.entries.size;
  }
}
function entryBytes(entry: PreviewEntry): number {
  return entry.content.length * 2 + 256;
}
