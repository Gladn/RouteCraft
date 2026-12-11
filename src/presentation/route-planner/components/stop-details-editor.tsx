"use client";

import { ChevronDown, UserRound } from "lucide-react";
import type { RouteFormPoint } from "../route-planner.types";

export function StopDetailsEditor({
  point,
  index,
  maximumPosition,
  disabledLast,
  onChange,
}: {
  point: RouteFormPoint;
  index: number;
  maximumPosition: number;
  disabledLast: boolean;
  onChange: (values: Partial<RouteFormPoint>) => void;
}) {
  const metadata = point.metadata ?? {};
  const timeWindow = point.timeWindow ?? { start: "", end: "" };
  return (
    <details className="stop-details-editor">
      <summary><UserRound size={15} /> Данные, время и ограничения <ChevronDown size={15} /></summary>
      <div className="stop-details-grid">
        <label><span>Название / клиент</span><input value={metadata.name ?? ""} onChange={(event) => onChange({ metadata: { ...metadata, name: event.target.value || undefined } })} /></label>
        <label><span>Телефон</span><input type="tel" value={metadata.phone ?? ""} onChange={(event) => onChange({ metadata: { ...metadata, phone: event.target.value || undefined } })} /></label>
        <label className="full"><span>Комментарий</span><textarea rows={2} value={metadata.comment ?? ""} onChange={(event) => onChange({ metadata: { ...metadata, comment: event.target.value || undefined } })} /></label>
        <label><span>Приоритет</span><select value={point.priority ?? "normal"} onChange={(event) => onChange({ priority: event.target.value as RouteFormPoint["priority"] })}><option value="normal">Обычный</option><option value="high">Высокий (мягкое предпочтение)</option></select><small>Предпочтение среди близких допустимых маршрутов, без гарантии позиции.</small></label>
        <label><span>Позиция в порядке</span><select value={point.orderConstraint ?? "none"} disabled={disabledLast} onChange={(event) => onChange({ orderConstraint: event.target.value as RouteFormPoint["orderConstraint"], fixedPosition: undefined })}><option value="none">Не фиксировать</option><option value="first">Обязательно первой</option><option value="last">Обязательно последней</option><option value="fixed-position">Фиксированная позиция</option></select></label>
        {point.orderConstraint === "fixed-position" && <label><span>Номер позиции</span><input type="number" min={1} max={maximumPosition} value={point.fixedPosition ?? index + 1} onChange={(event) => onChange({ fixedPosition: Number(event.target.value) })} /></label>}
        <label><span>Окно: начало</span><input type="time" value={timeWindow.start} onChange={(event) => onChange({ timeWindow: { ...timeWindow, start: event.target.value } })} /></label>
        <label><span>Окно: конец</span><input type="time" value={timeWindow.end} onChange={(event) => onChange({ timeWindow: { ...timeWindow, end: event.target.value } })} /></label>
        <label><span>Обслуживание, минут</span><input type="number" min={0} max={1440} step={5} value={point.serviceDurationMinutes ?? 0} onChange={(event) => onChange({ serviceDurationMinutes: Math.max(0, Number(event.target.value) || 0) })} /></label>
      </div>
    </details>
  );
}
