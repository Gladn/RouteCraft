import readXlsxFile from "read-excel-file/browser";
import { inferColumnMapping } from "./normalize-columns";
import type { ImportCell, ImportedTable } from "./types";

function toHeader(cell: unknown, index: number): string {
  if (cell === null || cell === undefined || cell === "") return `Колонка ${index + 1}`;
  return cell instanceof Date ? cell.toISOString() : String(cell).trim();
}

export async function parseXlsxFile(file: File): Promise<ImportedTable> {
  try {
    const sheets = await readXlsxFile(file);
    return selectXlsxTable(sheets, file.name);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("В Excel")) throw error;
    throw new Error("Не удалось прочитать Excel-файл.");
  }
}

export function selectXlsxTable(
  sheets: Array<{ sheet: string; data: unknown[][] }>,
  sourceName: string,
): ImportedTable {
  const available = sheets.filter((sheet) => sheet.data.some((row) => row.some((cell) => cell !== null)));
  const selected = available.find((sheet) => {
    const headers = (sheet.data[0] ?? []).map(toHeader);
    return Object.values(inferColumnMapping(headers)).includes("address");
  }) ?? available[0];
  if (!selected) throw new Error("В Excel-файле нет заполненных таблиц.");
  const headers = (selected.data[0] ?? []).map(toHeader);
  if (!headers.length) throw new Error("В Excel-файле нет заголовков колонок.");
  return {
    sourceName,
    sheetName: selected.sheet,
    headers,
    rows: selected.data.slice(1) as unknown as ImportCell[][],
  };
}
