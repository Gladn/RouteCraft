import type { AddressSuggestion } from "../models/geocoding.models";
import type { GeocodingPort } from "../ports/geocoding.port";

export class SearchAddressesUseCase {
  constructor(
    private readonly geocoding: GeocodingPort,
    private readonly countryCodes?: string[],
  ) {}

  execute(query: string): Promise<AddressSuggestion[]> {
    return this.geocoding.search(query, { countryCodes: this.countryCodes, limit: 5 });
  }
}
