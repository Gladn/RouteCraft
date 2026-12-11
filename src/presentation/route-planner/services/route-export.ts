import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import type { RouteFormPoint } from "../route-planner.types";

export type RouteExportRow = {
  sequence: number;
  name: string;
  address: string;
  phone: string;
  comment: string;
  eta: string;
  serviceDurationMinutes: number | "";
  timeWindowStatus: string;
};

function activeSchedule(result: RoutePlanningResult) {
  return result.variants?.find((variant) => variant.id === result.activeVariantId)?.schedule
    ?? result.variants?.find((variant) => variant.objective === result.objective)?.schedule
    ?? result.variants?.[0]?.schedule;
}

export function buildRouteExportRows(points: RouteFormPoint[], result: RoutePlanningResult): RouteExportRow[] {
  const schedule = activeSchedule(result);
  const scheduleByPoint = new Map(schedule?.items.map((item) => [item.pointIndex, item]) ?? []);
  let sequence = 0;
  return result.optimized.orderedPointIndexes.flatMap((pointIndex, pathIndex) => {
    if (pathIndex === 0 || pointIndex === 0) return [];
    sequence += 1;
    const point = points[pointIndex];
    if (!point) return [];
    const scheduleItem = scheduleByPoint.get(pointIndex);
    return [{
      sequence,
      name: point.metadata?.name ?? (point.originalAddress && point.originalAddress !== point.displayName ? point.displayName : ""),
      address: point.originalAddress ?? point.displayName,
      phone: point.metadata?.phone ?? "",
      comment: point.metadata?.comment ?? "",
      eta: scheduleItem ? new Date(scheduleItem.arrivalAt).toLocaleString("ru-RU") : "",
      serviceDurationMinutes: point.serviceDurationMinutes ?? "",
      timeWindowStatus: scheduleItem
        ? scheduleItem.timeWindowViolation ? "Нарушено" : scheduleItem.timeWindow ? "Соблюдено" : ""
        : "",
    }];
  });
}

function escapeCsv(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function createRouteCsv(rows: RouteExportRow[]): string {
  const header = ["Порядковый номер", "Название / клиент", "Адрес", "Телефон", "Комментарий", "Расчетное прибытие", "Время обслуживания", "Статус временного окна"];
  const data = rows.map((row) => [row.sequence, row.name, row.address, row.phone, row.comment, row.eta, row.serviceDurationMinutes, row.timeWindowStatus]);
  return `\uFEFF${[header, ...data].map((row) => row.map(escapeCsv).join(",")).join("\r\n")}`;
}

function downloadText(content: string, type: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function exportRouteCsv(points: RouteFormPoint[], result: RoutePlanningResult): void {
  downloadText(createRouteCsv(buildRouteExportRows(points, result)), "text/csv;charset=utf-8", "routecraft-route.csv");
}

export async function exportRouteXlsx(points: RouteFormPoint[], result: RoutePlanningResult): Promise<void> {
  const rows = buildRouteExportRows(points, result);
  const header = ["Порядковый номер", "Название / клиент", "Адрес", "Телефон", "Комментарий", "Расчетное прибытие", "Время обслуживания", "Статус временного окна"];
  const data = [
    header.map((value) => ({ value, fontWeight: "bold" as const, backgroundColor: "DCE8FF" })),
    ...rows.map((row) => [row.sequence, row.name, row.address, row.phone, row.comment, row.eta, row.serviceDurationMinutes, row.timeWindowStatus]),
  ];
  const writeXlsxFile = (await import("write-excel-file/browser")).default;
  await writeXlsxFile(data, { columns: [{ width: 12 }, { width: 24 }, { width: 48 }, { width: 20 }, { width: 36 }, { width: 22 }, { width: 20 }, { width: 22 }] }).toFile("routecraft-route.xlsx");
}

export function formatRouteAsText(points: RouteFormPoint[], result: RoutePlanningResult): string {
  return buildRouteExportRows(points, result).map((row) => {
    const name = row.name ? `${row.name} — ` : "";
    const eta = row.eta ? ` — ETA ${row.eta}` : "";
    return `${row.sequence}. ${name}${row.address}${eta}`;
  }).join("\n");
}

export async function copyRouteAsText(points: RouteFormPoint[], result: RoutePlanningResult): Promise<void> {
  const text = formatRouteAsText(points, result);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
}
