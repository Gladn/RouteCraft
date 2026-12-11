import type { GeoPoint } from "@/domain/route/route.types";

export type AddressSuggestion = GeoPoint & {
  id: string;
  displayName: string;
  originalAddress?: string;
  type: string | null;
};

export type AddressSearchOptions = {
  countryCodes?: string[];
  limit?: number;
};
