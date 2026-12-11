import { describe, expect, it, vi } from "vitest";
import type { GeocodingPort } from "../ports/geocoding.port";
import { SearchAddressesUseCase } from "./search-addresses.use-case";

describe("SearchAddressesUseCase", () => {
  it("передает provider ограничения стран и лимит выдачи", async () => {
    const search = vi.fn(async () => []);
    const geocoding: GeocodingPort = {
      search,
      reverse: async () => null,
    };
    const useCase = new SearchAddressesUseCase(geocoding, ["kz", "ru"]);

    await useCase.execute("Алматы, Абая 10");

    expect(search).toHaveBeenCalledWith("Алматы, Абая 10", {
      countryCodes: ["kz", "ru"],
      limit: 5,
    });
  });
});
