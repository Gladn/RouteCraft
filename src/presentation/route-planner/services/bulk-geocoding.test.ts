import { describe, expect, it, vi } from "vitest";
import { parseMultilineAddresses } from "@/domain/import/parse-text";
import { geocodeImportRows } from "./bulk-geocoding";

describe("bulk geocoding", () => {
  it("deduplicates geocoding queries while preserving business stops", async () => {
    const search = vi.fn(async () => [{ id: "1", displayName: "Абая 25, Алматы", lat: 43, lon: 76, type: null }]);
    const result = await geocodeImportRows(parseMultilineAddresses("Абая 25\n  абая   25 "), {
      signal: new AbortController().signal,
      search,
    });
    expect(search).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(2);
    expect(result.every((row) => row.status === "resolved")).toBe(true);
  });

  it("keeps partial failures, ambiguity and not-found rows independent", async () => {
    const search = vi.fn(async (query: string) => {
      if (query === "Ошибка") throw new Error("temporary");
      if (query === "Нет") return [];
      if (query === "Несколько") return [
        { id: "1", displayName: "A", lat: 1, lon: 1, type: null },
        { id: "2", displayName: "B", lat: 2, lon: 2, type: null },
      ];
      return [{ id: "3", displayName: "Готово", lat: 3, lon: 3, type: null }];
    });
    const result = await geocodeImportRows(parseMultilineAddresses("Готово\nНесколько\nНет\nОшибка"), {
      signal: new AbortController().signal,
      search,
    });
    expect(result.map((row) => row.status)).toEqual(["resolved", "ambiguous", "not-found", "error"]);
  });
});
