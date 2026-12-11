import type { AddressSearchOptions, AddressSuggestion } from "@/application/models/geocoding.models";
import type { GeocodingPort } from "@/application/ports/geocoding.port";

export class FallbackGeocodingAdapter implements GeocodingPort {
  constructor(private readonly providers: readonly GeocodingPort[]) {}

  async search(
    query: string,
    options?: AddressSearchOptions,
  ): Promise<AddressSuggestion[]> {
    let lastError: unknown;
    for (const provider of this.providers) {
      try {
        const results = await provider.search(query, options);
        if (results.length) return results;
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError instanceof Error) throw lastError;
    return [];
  }

  async reverse(lat: number, lon: number): Promise<AddressSuggestion | null> {
    let lastError: unknown;
    for (const provider of this.providers) {
      try {
        const result = await provider.reverse(lat, lon);
        if (result) return result;
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError instanceof Error) throw lastError;
    return null;
  }
}
