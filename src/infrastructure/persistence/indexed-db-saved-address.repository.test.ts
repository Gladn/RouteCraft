import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { SavedAddress } from "@/domain/address/saved-address";
import { RouteCraftDatabase } from "./indexed-db/routecraft-database";
import { IndexedDbSavedAddressRepository } from "./indexed-db-saved-address.repository";

const address: SavedAddress = {
  id: "a",
  name: "ИП Садыков",
  address: "ул. Абая, 127, Алматы",
  normalizedAddress: "ул абая 127 алматы",
  coordinates: { lat: 43.24, lon: 76.91 },
  createdAt: "2026-07-15T10:00:00.000Z",
  updatedAt: "2026-07-15T10:00:00.000Z",
};

describe("IndexedDbSavedAddressRepository", () => {
  it("creates, searches, updates and deletes saved addresses", async () => {
    const repository = new IndexedDbSavedAddressRepository(new RouteCraftDatabase(new IDBFactory()));
    await repository.save(address);
    expect((await repository.search("Садыков"))[0]).toMatchObject({ id: "a" });
    await repository.update({ ...address, name: "Главный склад", updatedAt: "2026-07-15T11:00:00.000Z" });
    expect(await repository.getById("a")).toMatchObject({ name: "Главный склад", coordinates: address.coordinates });
    await repository.delete("a");
    expect(await repository.getById("a")).toBeNull();
  });
});
