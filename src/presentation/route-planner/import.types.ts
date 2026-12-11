import type { AddressSuggestion } from "@/application/models/geocoding.models";
import type { ImportRowStatus, MappedImportRow } from "@/domain/import/types";

export type GeocodedImportRow = MappedImportRow & {
  status: ImportRowStatus;
  suggestions: AddressSuggestion[];
  selectedSuggestion?: AddressSuggestion;
  message?: string;
  included: boolean;
};
