import type { StopMetadata, StopPriority, TimeWindow } from "@/domain/route/stop.types";

export type ImportFlowState =
  | "idle"
  | "reading-file"
  | "parsing"
  | "mapping-columns"
  | "geocoding"
  | "review"
  | "completed"
  | "cancelled"
  | "error";

export type ImportRowStatus = "pending" | "resolved" | "ambiguous" | "not-found" | "error";

export type ImportColumnField =
  | "ignore"
  | "address"
  | "name"
  | "phone"
  | "comment"
  | "priority"
  | "time-window-start"
  | "time-window-end"
  | "service-duration";

export type ImportCell = string | number | boolean | Date | null;

export type ImportedTable = {
  sourceName: string;
  sheetName?: string;
  headers: string[];
  rows: ImportCell[][];
};

export type ColumnMapping = Record<number, ImportColumnField>;

export type MappedImportRow = {
  id: string;
  sourceRowNumber: number;
  address: string;
  metadata: StopMetadata;
  priority: StopPriority;
  timeWindow?: TimeWindow;
  serviceDurationMinutes: number;
};
