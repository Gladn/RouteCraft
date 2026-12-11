import { describe, expect, it } from "vitest";
import { findLikelySavedAddressDuplicate, normalizeSavedAddress, type SavedAddress } from "./saved-address";

const value: SavedAddress = { id: "1", name: "ИП Садыков", address: "ул. Абая, 127", coordinates: { lat: 43.24, lon: 76.91 }, createdAt: "2026-07-15T10:00:00.000Z", updatedAt: "2026-07-15T10:00:00.000Z" };

describe("saved address", () => {
  it("normalizes punctuation and detects address duplicates", () => {
    expect(normalizeSavedAddress("  УЛ. Абая, 127 ")).toBe("ул абая 127");
    expect(findLikelySavedAddressDuplicate({ ...value, id: "2", address: "ул Абая 127" }, [value])?.id).toBe("1");
  });

  it("detects nearly identical coordinates but allows explicit exclusion", () => {
    const near = { ...value, id: "2", address: "другое", coordinates: { lat: 43.24005, lon: 76.91005 } };
    expect(findLikelySavedAddressDuplicate(near, [value])?.id).toBe("1");
    expect(findLikelySavedAddressDuplicate(value, [value], "1")).toBeNull();
  });
});
