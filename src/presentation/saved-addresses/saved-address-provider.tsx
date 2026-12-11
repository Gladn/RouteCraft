"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { AddressSuggestion } from "@/application/models/geocoding.models";
import { findLikelySavedAddressDuplicate, normalizeSavedAddress, type SavedAddress } from "@/domain/address/saved-address";
import { savedAddressRepository } from "@/infrastructure/persistence/indexed-db-saved-address.repository";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import { createClientId } from "@/shared/ids/client-id";

type SaveResult = { saved: SavedAddress | null; duplicate: SavedAddress | null };
type SavedAddressContextValue = {
  addresses: SavedAddress[];
  loading: boolean;
  save: (name: string, suggestion: AddressSuggestion, force?: boolean, editing?: SavedAddress) => Promise<SaveResult>;
  remove: (id: string) => Promise<void>;
  markUsed: (address: SavedAddress) => Promise<void>;
};

const SavedAddressContext = createContext<SavedAddressContextValue | null>(null);

export function SavedAddressProvider({ children }: { children: React.ReactNode }) {
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void savedAddressRepository.getAll().then((items) => { if (active) setAddresses(items); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const save = useCallback(async (name: string, suggestion: AddressSuggestion, force = false, editing?: SavedAddress): Promise<SaveResult> => {
    const now = new Date().toISOString();
    const value: SavedAddress = {
      id: editing?.id ?? createClientId("saved-address"),
      name: name.trim(),
      address: suggestion.originalAddress ?? suggestion.displayName,
      normalizedAddress: normalizeSavedAddress(suggestion.originalAddress ?? suggestion.displayName),
      coordinates: { lat: suggestion.lat, lon: suggestion.lon },
      providerMetadata: { providerId: suggestion.id, type: suggestion.type },
      createdAt: editing?.createdAt ?? now,
      updatedAt: now,
      lastUsedAt: editing?.lastUsedAt,
    };
    const duplicate = findLikelySavedAddressDuplicate(value, addresses, editing?.id);
    if (duplicate && !force) return { saved: null, duplicate };
    if (editing) await savedAddressRepository.update(value); else await savedAddressRepository.save(value);
    setAddresses((current) => [value, ...current.filter((item) => item.id !== value.id)]);
    trackClientEvent(editing ? "saved_address_updated" : "saved_address_created", { savedAddressId: value.id });
    return { saved: value, duplicate: null };
  }, [addresses]);

  const remove = useCallback(async (id: string) => {
    await savedAddressRepository.delete(id);
    setAddresses((current) => current.filter((item) => item.id !== id));
    trackClientEvent("saved_address_deleted", { savedAddressId: id });
  }, []);

  const markUsed = useCallback(async (address: SavedAddress) => {
    const next = { ...address, lastUsedAt: new Date().toISOString() };
    await savedAddressRepository.update(next);
    setAddresses((current) => [next, ...current.filter((item) => item.id !== next.id)]);
    trackClientEvent("saved_address_used", { savedAddressId: address.id });
  }, []);

  const value = useMemo(() => ({ addresses, loading, save, remove, markUsed }), [addresses, loading, markUsed, remove, save]);
  return <SavedAddressContext.Provider value={value}>{children}</SavedAddressContext.Provider>;
}

export function useSavedAddresses(): SavedAddressContextValue {
  const value = useContext(SavedAddressContext);
  if (!value) throw new Error("useSavedAddresses requires SavedAddressProvider");
  return value;
}

export function savedAddressToSuggestion(address: SavedAddress): AddressSuggestion {
  return {
    id: `saved:${address.id}`,
    displayName: address.name,
    originalAddress: address.address,
    lat: address.coordinates.lat,
    lon: address.coordinates.lon,
    type: "saved-address",
  };
}
