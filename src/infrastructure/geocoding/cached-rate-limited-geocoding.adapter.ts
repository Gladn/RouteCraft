import type { AddressSearchOptions, AddressSuggestion } from "@/application/models/geocoding.models";
import type { GeocodingPort } from "@/application/ports/geocoding.port";
import { MemoryCache } from "@/infrastructure/cache/memory-cache";

export class CachedRateLimitedGeocodingAdapter implements GeocodingPort {
  private readonly cache: MemoryCache<AddressSuggestion[]>;
  private queue: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly delegate: GeocodingPort,
    options: { cacheTtlMs: number; minimumIntervalMs: number },
  ) {
    this.cache = new MemoryCache<AddressSuggestion[]>(options.cacheTtlMs);
    this.minimumIntervalMs = options.minimumIntervalMs;
  }

  private readonly minimumIntervalMs: number;

  async search(query: string, options: AddressSearchOptions = {}): Promise<AddressSuggestion[]> {
    const cacheKey = `${query.trim().toLocaleLowerCase("ru-RU")}|${options.countryCodes?.join(",") ?? "all"}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const results = await this.runLimited(() => this.delegate.search(query, options));
    this.cache.set(cacheKey, results);
    return results;
  }

  reverse(lat: number, lon: number): Promise<AddressSuggestion | null> {
    return this.runLimited(() => this.delegate.reverse(lat, lon));
  }

  private runLimited<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      const waitMs = Math.max(0, this.minimumIntervalMs - (Date.now() - this.lastRequestAt));
      if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
      this.lastRequestAt = Date.now();
      return operation();
    });
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
}
