import type { MappedImportRow } from "./types";

export function parseMultilineAddresses(value: string): MappedImportRow[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((address, index) => ({
      id: `paste-${index + 1}`,
      sourceRowNumber: index + 1,
      address,
      metadata: {},
      priority: "normal" as const,
      serviceDurationMinutes: 0,
    }));
}
