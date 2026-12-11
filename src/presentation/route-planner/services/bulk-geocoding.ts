import type { AddressSuggestion } from "@/application/models/geocoding.models";
import type { MappedImportRow } from "@/domain/import/types";
import type { GeocodedImportRow } from "../import.types";
import { RoutePlannerApiError, searchAddresses } from "./route-planner-api";

export type BulkGeocodingProgress = {
  processed: number;
  total: number;
};

type SearchFunction = (query: string, signal: AbortSignal) => Promise<AddressSuggestion[]>;

function normalizedQuery(value: string): string {
  return value.trim().toLocaleLowerCase("ru-RU").replace(/\s+/g, " ");
}

function waitForRetry(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(resolve, 450);
    signal.addEventListener("abort", () => {
      window.clearTimeout(timeout);
      reject(new DOMException("Операция отменена", "AbortError"));
    }, { once: true });
  });
}

async function searchWithSafeRetry(
  query: string,
  signal: AbortSignal,
  search: SearchFunction,
): Promise<AddressSuggestion[]> {
  try {
    return await search(query, signal);
  } catch (error) {
    if (!(error instanceof RoutePlannerApiError) || !error.retryable || signal.aborted) throw error;
    await waitForRetry(signal);
    return search(query, signal);
  }
}

function applyResult(row: MappedImportRow, result: AddressSuggestion[] | Error): GeocodedImportRow {
  if (!row.address.trim()) {
    return {
      ...row,
      status: "error",
      suggestions: [],
      message: "В строке не указан адрес.",
      included: false,
    };
  }
  if (result instanceof Error) {
    return {
      ...row,
      status: "error",
      suggestions: [],
      message: result instanceof RoutePlannerApiError
        ? result.message
        : "Не удалось выполнить поиск этого адреса.",
      included: false,
    };
  }
  if (!result.length) {
    return {
      ...row,
      status: "not-found",
      suggestions: [],
      message: "Адрес не найден.",
      included: false,
    };
  }
  if (result.length === 1) {
    return {
      ...row,
      status: "resolved",
      suggestions: result,
      selectedSuggestion: result[0],
      included: true,
    };
  }
  return {
    ...row,
    status: "ambiguous",
    suggestions: result,
    message: "Найдено несколько подходящих адресов. Выберите правильный.",
    included: false,
  };
}

export async function geocodeImportRows(
  rows: readonly MappedImportRow[],
  options: {
    signal: AbortSignal;
    concurrency?: number;
    onProgress?: (progress: BulkGeocodingProgress) => void;
    search?: SearchFunction;
  },
): Promise<GeocodedImportRow[]> {
  const search = options.search ?? searchAddresses;
  const concurrency = Math.max(1, Math.min(4, options.concurrency ?? 2));
  const groups = new Map<string, MappedImportRow[]>();
  for (const row of rows) {
    const key = normalizedQuery(row.address);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const entries = Array.from(groups.entries());
  const results = new Map<string, AddressSuggestion[] | Error>();
  let nextIndex = 0;
  let processed = 0;
  options.onProgress?.({ processed, total: rows.length });

  const worker = async () => {
    while (nextIndex < entries.length) {
      if (options.signal.aborted) throw new DOMException("Операция отменена", "AbortError");
      const entryIndex = nextIndex;
      nextIndex += 1;
      const [key, matchingRows] = entries[entryIndex];
      if (!key) {
        results.set(key, []);
      } else {
        try {
          results.set(key, await searchWithSafeRetry(matchingRows[0].address, options.signal, search));
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") throw error;
          results.set(key, error instanceof Error ? error : new Error("Не удалось выполнить поиск."));
        }
      }
      processed += matchingRows.length;
      options.onProgress?.({ processed, total: rows.length });
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, () => worker()));
  return rows.map((row) => applyResult(
    row,
    results.get(normalizedQuery(row.address)) ?? new Error("Результат поиска потерян."),
  ));
}
