"use client";

import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  FileUp,
  ListPlus,
  LoaderCircle,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { mapImportedTable, validateImportCapacity } from "@/domain/import/map-import";
import { inferColumnMapping, validateColumnMapping } from "@/domain/import/normalize-columns";
import { parseCsv } from "@/domain/import/parse-csv";
import { parseMultilineAddresses } from "@/domain/import/parse-text";
import type {
  ColumnMapping,
  ImportColumnField,
  ImportFlowState,
  ImportedTable,
  MappedImportRow,
} from "@/domain/import/types";
import type { GeocodedImportRow } from "../import.types";
import { geocodeImportRows } from "../services/bulk-geocoding";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 500;

const FIELD_OPTIONS: Array<{ value: ImportColumnField; label: string }> = [
  { value: "ignore", label: "Не использовать" },
  { value: "address", label: "Адрес" },
  { value: "name", label: "Название / клиент" },
  { value: "phone", label: "Телефон" },
  { value: "comment", label: "Комментарий" },
  { value: "priority", label: "Приоритет" },
  { value: "time-window-start", label: "Начало временного окна" },
  { value: "time-window-end", label: "Конец временного окна" },
  { value: "service-duration", label: "Время обслуживания" },
];

type Props = {
  maximum: number;
  currentCount: number;
  onImport: (rows: readonly GeocodedImportRow[]) => boolean;
};

function rowStatusLabel(row: GeocodedImportRow): string {
  if (row.status === "resolved") return "Распознано";
  if (row.status === "ambiguous") return "Требует уточнения";
  if (row.status === "not-found") return "Не найдено";
  if (row.status === "error") return "Ошибка";
  return "Ожидает";
}

export function RouteImportDialog({ maximum, currentCount, onImport }: Props) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ImportFlowState>("idle");
  const [bulkText, setBulkText] = useState("");
  const [table, setTable] = useState<ImportedTable | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [rows, setRows] = useState<GeocodedImportRow[]>([]);
  const [progress, setProgress] = useState({ processed: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const available = Math.max(0, maximum - currentCount);
  const selectedCount = rows.filter((row) => row.included && row.selectedSuggestion).length;
  const summary = useMemo(() => ({
    resolved: rows.filter((row) => row.status === "resolved").length,
    ambiguous: rows.filter((row) => row.status === "ambiguous").length,
    failed: rows.filter((row) => row.status === "not-found" || row.status === "error").length,
  }), [rows]);

  const reset = () => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setState("idle");
    setBulkText("");
    setTable(null);
    setMapping({});
    setRows([]);
    setProgress({ processed: 0, total: 0 });
    setError(null);
  };

  const close = () => {
    reset();
    setOpen(false);
  };

  const startGeocoding = async (mappedRows: MappedImportRow[]) => {
    if (!mappedRows.length) {
      setError("Не найдено ни одной строки с адресом.");
      return;
    }
    if (mappedRows.length > MAX_IMPORT_ROWS) {
      setError(`За один раз можно обработать не более ${MAX_IMPORT_ROWS} строк.`);
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    setState("geocoding");
    setError(null);
    setProgress({ processed: 0, total: mappedRows.length });
    try {
      const geocoded = await geocodeImportRows(mappedRows, {
        signal: controller.signal,
        concurrency: 2,
        onProgress: setProgress,
      });
      setRows(geocoded);
      setState("review");
    } catch (geocodingError) {
      if (geocodingError instanceof DOMException && geocodingError.name === "AbortError") {
        setState("cancelled");
        return;
      }
      setError("Не удалось обработать список адресов. Уже введенные данные сохранены в окне импорта.");
      setState("error");
    } finally {
      controllerRef.current = null;
    }
  };

  const processBulkText = () => void startGeocoding(parseMultilineAddresses(bulkText));

  const readFile = async (file?: File) => {
    if (!file) return;
    setError(null);
    if (file.size > MAX_FILE_SIZE) {
      setError("Файл слишком большой. Максимальный размер — 5 МБ.");
      return;
    }
    const extension = file.name.split(".").pop()?.toLocaleLowerCase("ru-RU");
    if (extension !== "csv" && extension !== "tsv" && extension !== "xlsx") {
      setError("Поддерживаются только файлы CSV, TSV и XLSX.");
      return;
    }
    setState("reading-file");
    try {
      setState("parsing");
      const parsed = extension === "csv" || extension === "tsv"
        ? parseCsv(await file.text(), file.name)
        : await (await import("@/domain/import/parse-xlsx")).parseXlsxFile(file);
      if (parsed.rows.length > MAX_IMPORT_ROWS) {
        throw new Error(`В файле ${parsed.rows.length} строк. Максимум для одного импорта — ${MAX_IMPORT_ROWS}.`);
      }
      const inferred = inferColumnMapping(parsed.headers);
      setTable(parsed);
      setMapping(inferred);
      setState("mapping-columns");
    } catch (fileError) {
      setError(fileError instanceof Error ? fileError.message : "Не удалось прочитать файл.");
      setState("error");
    }
  };

  const processTable = () => {
    if (!table) return;
    const errors = validateColumnMapping(mapping);
    if (errors.length) {
      setError(errors[0]);
      return;
    }
    try {
      void startGeocoding(mapImportedTable(table, mapping));
    } catch (mappingError) {
      setError(mappingError instanceof Error ? mappingError.message : "Не удалось сопоставить колонки.");
    }
  };

  const patchRow = (id: string, patch: Partial<GeocodedImportRow>) => {
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));
  };

  const retryRow = async (row: GeocodedImportRow) => {
    const controller = new AbortController();
    patchRow(row.id, { status: "pending", message: undefined, suggestions: [], included: false });
    const [updated] = await geocodeImportRows([row], { signal: controller.signal, concurrency: 1 });
    setRows((current) => current.map((item) => item.id === row.id ? updated : item));
  };

  const commit = () => {
    const capacityError = validateImportCapacity(selectedCount, currentCount, maximum);
    if (capacityError) {
      setError(`${capacityError} Снимите выбор с лишних строк.`);
      return;
    }
    if (!selectedCount) {
      setError("Выберите хотя бы один распознанный адрес.");
      return;
    }
    if (onImport(rows)) {
      setState("completed");
      close();
    }
  };

  return (
    <>
      <button className="import-open-button" type="button" onClick={() => setOpen(true)}>
        <ListPlus size={18} /> Вставить список или импортировать файл
      </button>
      {open && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && close()}>
          <section className="import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
            <header className="dialog-header">
              <div>
                <span><FileSpreadsheet size={18} /></span>
                <div><h2 id="import-title">Импорт остановок</h2><p>Текст, CSV или XLSX</p></div>
              </div>
              <button type="button" onClick={close} aria-label="Закрыть окно импорта"><X size={20} /></button>
            </header>

            {state === "idle" && (
              <div className="import-start">
                <label htmlFor="bulk-addresses">Вставьте адреса <small>Один адрес на каждой строке</small></label>
                <textarea
                  id="bulk-addresses"
                  rows={8}
                  value={bulkText}
                  placeholder={"Алматы, Абая 25\nАлматы, Толе би 101\nАлматы, Достык 48"}
                  onChange={(event) => setBulkText(event.target.value)}
                />
                <button className="primary-dialog-button" type="button" disabled={!bulkText.trim()} onClick={processBulkText}>
                  Обработать адреса
                </button>
                <div className="import-separator"><span>или</span></div>
                <label className="file-import-button">
                  <FileUp size={19} /> Выбрать CSV, TSV или XLSX
                  <input type="file" accept=".csv,.tsv,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void readFile(event.target.files?.[0])} />
                </label>
                <p className="import-limit-note">До {MAX_IMPORT_ROWS} строк и 5 МБ. В текущем режиме доступно еще {available} из {maximum} остановок.</p>
              </div>
            )}

            {(["reading-file", "parsing", "geocoding"] as ImportFlowState[]).includes(state) && (
              <div className="import-progress" aria-live="polite">
                <LoaderCircle className="spin" size={34} />
                <h3>{state === "geocoding" ? `Обработано ${progress.processed} из ${progress.total} адресов` : "Читаем файл…"}</h3>
                <p>{state === "geocoding" ? "Поиск выполняется ограниченной очередью, чтобы не перегружать геокодер." : "Проверяем таблицу и заголовки колонок."}</p>
                {state === "geocoding" && <progress value={progress.processed} max={Math.max(1, progress.total)} />}
                <button type="button" onClick={() => controllerRef.current?.abort()}>Отменить</button>
              </div>
            )}

            {state === "mapping-columns" && table && (
              <div className="column-mapping">
                <div className="import-file-summary">
                  <strong>{table.sourceName}</strong>
                  <span>{table.sheetName ? `Лист «${table.sheetName}» · ` : ""}${table.rows.length} строк</span>
                </div>
                <h3>Сопоставьте колонки</h3>
                <div className="mapping-list">
                  {table.headers.map((header, index) => (
                    <label key={`${header}-${index}`}>
                      <span>{header || `Колонка ${index + 1}`}</span>
                      <select value={mapping[index] ?? "ignore"} onChange={(event) => setMapping((current) => ({ ...current, [index]: event.target.value as ImportColumnField }))}>
                        {FIELD_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <div className="import-preview-table" aria-label="Предпросмотр первых строк">
                  {table.rows.slice(0, 4).map((row, rowIndex) => (
                    <div key={rowIndex}>{row.slice(0, 4).map((cell, cellIndex) => <span key={cellIndex}>{cell instanceof Date ? cell.toLocaleString("ru-RU") : String(cell ?? "—")}</span>)}</div>
                  ))}
                </div>
                <div className="dialog-actions">
                  <button type="button" onClick={reset}>Назад</button>
                  <button className="primary-dialog-button" type="button" onClick={processTable}>Импортировать и найти адреса</button>
                </div>
              </div>
            )}

            {state === "review" && (
              <div className="import-review">
                <div className="import-summary-grid">
                  <span><strong>{rows.length}</strong><small>Загружено</small></span>
                  <span className="success"><strong>{summary.resolved}</strong><small>Распознано</small></span>
                  <span className="warning"><strong>{summary.ambiguous}</strong><small>Уточнить</small></span>
                  <span className="danger"><strong>{summary.failed}</strong><small>Не найдено</small></span>
                </div>
                <div className="import-row-list">
                  {rows.map((row) => (
                    <article className={`import-row ${row.status}`} key={row.id}>
                      <div className="import-row-heading">
                        <label>
                          <input
                            type="checkbox"
                            checked={row.included}
                            disabled={!row.selectedSuggestion}
                            onChange={(event) => patchRow(row.id, { included: event.target.checked })}
                          />
                          {row.status === "resolved" ? <Check size={16} /> : <AlertTriangle size={16} />}
                          <span>{rowStatusLabel(row)}</span>
                        </label>
                        <button type="button" onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))} aria-label="Удалить строку"><Trash2 size={16} /></button>
                      </div>
                      <input value={row.address} onChange={(event) => patchRow(row.id, { address: event.target.value })} />
                      {row.metadata.name && <small>{row.metadata.name}</small>}
                      {row.message && <p>{row.message}</p>}
                      {row.status === "ambiguous" && (
                        <div className="ambiguity-options">
                          {row.suggestions.map((suggestion) => (
                            <button key={suggestion.id} type="button" onClick={() => patchRow(row.id, { status: "resolved", selectedSuggestion: suggestion, included: true, message: undefined })}>
                              {suggestion.displayName}
                            </button>
                          ))}
                        </div>
                      )}
                      {(row.status === "not-found" || row.status === "error") && (
                        <button className="retry-row-button" type="button" onClick={() => void retryRow(row)}><RefreshCw size={14} /> Повторить поиск</button>
                      )}
                    </article>
                  ))}
                </div>
                <div className="import-selection-note">Выбрано: {selectedCount}. Можно добавить: {available}.</div>
                <div className="dialog-actions">
                  <button type="button" onClick={reset}>Начать заново</button>
                  <button className="primary-dialog-button" type="button" disabled={!selectedCount} onClick={commit}>Добавить выбранные в маршрут</button>
                </div>
              </div>
            )}

            {(state === "error" || state === "cancelled") && (
              <div className="import-error-state">
                <AlertTriangle size={32} />
                <h3>{state === "cancelled" ? "Импорт отменен" : "Не удалось завершить импорт"}</h3>
                <p>{error ?? "Адреса не были добавлены в маршрут."}</p>
                <button type="button" onClick={reset}>Вернуться к импорту</button>
              </div>
            )}
            {error && state !== "error" && <div className="dialog-error" role="alert">{error}</div>}
          </section>
        </div>
      )}
    </>
  );
}
