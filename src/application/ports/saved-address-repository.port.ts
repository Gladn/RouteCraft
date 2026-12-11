import type { SavedAddress } from "@/domain/address/saved-address";

export interface SavedAddressRepository {
  getAll(): Promise<SavedAddress[]>;
  getById(id: string): Promise<SavedAddress | null>;
  search(query: string): Promise<SavedAddress[]>;
  save(address: SavedAddress): Promise<void>;
  update(address: SavedAddress): Promise<void>;
  delete(id: string): Promise<void>;
}
