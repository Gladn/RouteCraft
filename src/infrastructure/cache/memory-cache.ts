type CacheEntry<T> = { value: T; expiresAt: number };

export class MemoryCache<T> {
  private readonly values = new Map<string, CacheEntry<T>>();

  constructor(private readonly ttlMs: number, private readonly maxEntries = 200) {}

  get(key: string): T | undefined {
    const entry = this.values.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.values.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.values.size >= this.maxEntries) {
      const firstKey = this.values.keys().next().value as string | undefined;
      if (firstKey) this.values.delete(firstKey);
    }
    this.values.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }
}
