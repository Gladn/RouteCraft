import type { AddressSearchOptions, AddressSuggestion } from "../models/geocoding.models";

export interface GeocodingPort {
  search(query: string, options?: AddressSearchOptions): Promise<AddressSuggestion[]>;
  reverse(lat: number, lon: number): Promise<AddressSuggestion | null>;
}
