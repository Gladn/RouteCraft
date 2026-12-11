import type { ImportedTable } from "./types";

type CsvDelimiter = "," | ";" | "\t";

const CSV_DELIMITERS: readonly CsvDelimiter[] = [",", ";", "\t"];

export function detectCsvDelimiter(value: string): CsvDelimiter {
  const counts = new Map<CsvDelimiter, number>(CSV_DELIMITERS.map((delimiter) => [delimiter, 0]));
  let quoted = false;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character === '"') {
      if (quoted && value[index + 1] === '"') index += 1;
      else quoted = !quoted;
      continue;
    }
    if (!quoted && (character === "\n" || character === "\r")) break;
    if (!quoted && CSV_DELIMITERS.includes(character as CsvDelimiter)) {
      const delimiter = character as CsvDelimiter;
      counts.set(delimiter, (counts.get(delimiter) ?? 0) + 1);
    }
  }

  return CSV_DELIMITERS.reduce((selected, candidate) => (
    (counts.get(candidate) ?? 0) > (counts.get(selected) ?? 0) ? candidate : selected
  ), ",");
}

function parseCsvRows(value: string, delimiter: CsvDelimiter): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character === '"') {
      if (quoted && value[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (character === delimiter && !quoted) {
      row.push(cell);
      cell = "";
      continue;
    }
    if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && value[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((item) => item.trim())) rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += character;
  }
  if (quoted) throw new Error("CSV-файл содержит незакрытое поле в кавычках.");
  row.push(cell);
  if (row.some((item) => item.trim())) rows.push(row);
  return rows;
}

export function parseCsv(value: string, sourceName = "import.csv"): ImportedTable {
  const normalized = value.replace(/^\uFEFF/, "");
  const rows = parseCsvRows(normalized, detectCsvDelimiter(normalized));
  const header = rows[0]?.map((cell) => cell.trim()) ?? [];
  if (!header.length || header.every((cell) => !cell)) {
    throw new Error("CSV-файл не содержит заголовков колонок.");
  }
  const width = header.length;
  return {
    sourceName,
    headers: header,
    rows: rows.slice(1).map((row) => Array.from({ length: width }, (_, index) => row[index] ?? "")),
  };
}
