import type { SavedAddressRepository } from "@/application/ports/saved-address-repository.port";
import { normalizeSavedAddress, type SavedAddress } from "@/domain/address/saved-address";
import { RouteCraftDatabase, routeCraftDatabase, routeCraftStores } from "./indexed-db/routecraft-database";

export class IndexedDbSavedAddressRepository implements SavedAddressRepository {
  constructor(private readonly database: RouteCraftDatabase) {}

  async getAll(): Promise<SavedAddress[]> {
    const addresses = await this.database.getAll<SavedAddress>(routeCraftStores.savedAddresses);
    return addresses.sort((left, right) => Date.parse(right.lastUsedAt ?? right.updatedAt) - Date.parse(left.lastUsedAt ?? left.updatedAt));
  }

  async getById(id: string): Promise<SavedAddress | null> {
    return await this.database.get<SavedAddress>(routeCraftStores.savedAddresses, id) ?? null;
  }

  async search(query: string): Promise<SavedAddress[]> {
    const normalized = normalizeSavedAddress(query);
    const addresses = await this.getAll();
    if (!normalized) return addresses;
    return addresses.filter((address) => normalizeSavedAddress(address.name).includes(normalized)
      || normalizeSavedAddress(address.address).includes(normalized)
      || normalizeSavedAddress(address.normalizedAddress ?? "").includes(normalized));
  }

  async save(address: SavedAddress): Promise<void> { await this.database.put(routeCraftStores.savedAddresses, address); }
  async update(address: SavedAddress): Promise<void> { await this.database.put(routeCraftStores.savedAddresses, address); }
  async delete(id: string): Promise<void> { await this.database.delete(routeCraftStores.savedAddresses, id); }
}

export const savedAddressRepository = new IndexedDbSavedAddressRepository(routeCraftDatabase);
