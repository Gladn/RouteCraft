import { describe, expect, it } from "vitest";
import { savedAddressToSuggestion } from "./saved-address-provider";

describe("savedAddressToSuggestion", () => {
  it("keeps the custom name and original geocoded address separately", () => {
    const suggestion = savedAddressToSuggestion({
      id: "warehouse",
      name: "Склад на Абая",
      address: "проспект Абая, 25, Алматы",
      coordinates: { lat: 43.24, lon: 76.91 },
      createdAt: "2026-07-15T10:00:00.000Z",
      updatedAt: "2026-07-15T10:00:00.000Z",
    });

    expect(suggestion).toMatchObject({
      displayName: "Склад на Абая",
      originalAddress: "проспект Абая, 25, Алматы",
    });
  });
});
