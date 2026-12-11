import type { GeoPoint } from "@/domain/route/route.types";
import { haversineDistanceMeters } from "@/domain/route/optimization/fast/haversine";

export type SavedAddress = {
  id: string;
  name: string;
  address: string;
  normalizedAddress?: string;
  coordinates: GeoPoint;
  providerMetadata?: { providerId?: string; type?: string | null };
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
};

export function normalizeSavedAddress(value: string): string {
  return value.trim().toLocaleLowerCase("ru-RU").replace(/[.,]/g, " ").replace(/\s+/g, " ");
}

export function findLikelySavedAddressDuplicate(
  candidate: SavedAddress,
  existing: readonly SavedAddress[],
  excludeId?: string,
): SavedAddress | null {
  const normalized = normalizeSavedAddress(candidate.normalizedAddress ?? candidate.address);
  return existing.find((address) => {
    if (address.id === excludeId) return false;
    const existingNormalized = normalizeSavedAddress(address.normalizedAddress ?? address.address);
    return existingNormalized === normalized
      || normalizeSavedAddress(address.address) === normalizeSavedAddress(candidate.address)
      || haversineDistanceMeters(address.coordinates, candidate.coordinates) <= 20;
  }) ?? null;
}
