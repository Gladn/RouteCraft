import type { ColumnMapping, ImportColumnField } from "./types";

const ALIASES: Record<Exclude<ImportColumnField, "ignore">, string[]> = {
  address: ["address", "адрес", "место доставки", "точка доставки", "локация"],
  name: ["name", "client", "customer", "клиент", "название", "заказчик"],
  phone: ["phone", "telephone", "tel", "телефон", "номер", "номер телефона"],
  comment: ["comment", "note", "notes", "комментарий", "примечание"],
  priority: ["priority", "приоритет"],
  "time-window-start": ["window start", "time window start", "начало окна", "начало временного окна"],
  "time-window-end": ["window end", "time window end", "конец окна", "конец временного окна"],
  "service-duration": ["service duration", "service minutes", "время обслуживания", "обслуживание минут"],
};

export function normalizeColumnName(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("ru-RU")
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ");
}

export function inferColumnMapping(headers: readonly string[]): ColumnMapping {
  const used = new Set<ImportColumnField>();
  return Object.fromEntries(headers.map((header, index) => {
    const normalized = normalizeColumnName(header);
    const matched = (Object.entries(ALIASES) as Array<[Exclude<ImportColumnField, "ignore">, string[]]>)
      .find(([, aliases]) => aliases.includes(normalized))?.[0];
    if (!matched || used.has(matched)) return [index, "ignore"];
    used.add(matched);
    return [index, matched];
  })) as ColumnMapping;
}

export function validateColumnMapping(mapping: ColumnMapping): string[] {
  const fields = Object.values(mapping);
  const addressCount = fields.filter((field) => field === "address").length;
  const errors: string[] = [];
  if (addressCount === 0) errors.push("В файле не выбрана колонка с адресом.");
  if (addressCount > 1) errors.push("Основной колонкой адреса может быть только одна колонка.");
  for (const field of new Set(fields.filter((value) => value !== "ignore"))) {
    if (fields.filter((value) => value === field).length > 1) {
      errors.push(`Поле «${field}» выбрано для нескольких колонок.`);
    }
  }
  return errors;
}
