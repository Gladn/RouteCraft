import { isValidTimeWindow } from "@/domain/route/schedule";
import type {
  ColumnMapping,
  ImportCell,
  ImportedTable,
  MappedImportRow,
} from "./types";
import { validateColumnMapping } from "./normalize-columns";

function cellToString(cell: ImportCell | undefined): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return cell.toISOString();
  return String(cell).trim();
}

function valueFor(row: ImportCell[], mapping: ColumnMapping, field: ColumnMapping[number]): string {
  const entry = Object.entries(mapping).find(([, mapped]) => mapped === field);
  return entry ? cellToString(row[Number(entry[0])]) : "";
}

export function mapImportedTable(table: ImportedTable, mapping: ColumnMapping): MappedImportRow[] {
  const mappingErrors = validateColumnMapping(mapping);
  if (mappingErrors.length) throw new Error(mappingErrors[0]);
  return table.rows
    .filter((row) => row.some((cell) => cellToString(cell)))
    .map((row, index) => {
      const start = valueFor(row, mapping, "time-window-start");
      const end = valueFor(row, mapping, "time-window-end");
      const durationValue = valueFor(row, mapping, "service-duration");
      const duration = durationValue ? Number(durationValue.replace(",", ".")) : 0;
      if (!Number.isFinite(duration) || duration < 0 || duration > 1_440) {
        throw new Error(`Строка ${index + 2}: время обслуживания должно быть от 0 до 1440 минут.`);
      }
      const timeWindow = start || end ? { start, end } : undefined;
      if (timeWindow && !isValidTimeWindow(timeWindow)) {
        throw new Error(`Строка ${index + 2}: временное окно заполнено неверно.`);
      }
      const priorityValue = valueFor(row, mapping, "priority").toLocaleLowerCase("ru-RU");
      return {
        id: `import-${index + 2}`,
        sourceRowNumber: index + 2,
        address: valueFor(row, mapping, "address"),
        metadata: {
          name: valueFor(row, mapping, "name") || undefined,
          phone: valueFor(row, mapping, "phone") || undefined,
          comment: valueFor(row, mapping, "comment") || undefined,
        },
        priority: ["high", "высокий", "высокая"].includes(priorityValue) ? "high" as const : "normal" as const,
        timeWindow,
        serviceDurationMinutes: Math.round(duration),
      };
    });
}

export function validateImportCapacity(selectedCount: number, currentCount: number, maximum: number): string | null {
  const available = Math.max(0, maximum - currentCount);
  return selectedCount > available
    ? `Выбрано ${selectedCount} адресов, но в маршрут можно добавить еще только ${available}.`
    : null;
}
