import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { RouteCraftDatabase } from "./routecraft-database";

describe("RouteCraftDatabase lifecycle", () => {
  it("closes and clears the cached connection on versionchange", async () => {
    const database = new RouteCraftDatabase(new IDBFactory());
    const first = await database.open();
    first.onversionchange?.(new Event("versionchange") as IDBVersionChangeEvent);
    const reopened = await database.open();
    expect(reopened).not.toBe(first);
  });
});
