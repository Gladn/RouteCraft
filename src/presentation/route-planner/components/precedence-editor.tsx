"use client";

import { Plus, Trash2 } from "lucide-react";
import type { PrecedenceConstraint } from "@/domain/route/stop.types";
import type { RouteFormPoint } from "../route-planner.types";

export function PrecedenceEditor({ points, value, onChange }: { points: RouteFormPoint[]; value: PrecedenceConstraint[]; onChange: (value: PrecedenceConstraint[]) => void }) {
  const addRule = () => {
    const before = points[0]?.id;
    const after = points.find((point) => point.id !== before)?.id;
    if (before && after) onChange([...value, { beforeStopId: before, afterStopId: after }]);
  };
  return (
    <details className="precedence-editor">
      <summary>Зависимости «сначала A, затем B» <span>{value.length}</span></summary>
      <p>Жесткое ограничение: результат всегда должен соблюдать выбранный порядок.</p>
      <div className="precedence-list">
        {value.map((rule, index) => (
          <div key={`${rule.beforeStopId}-${rule.afterStopId}-${index}`}>
            <select value={rule.beforeStopId} onChange={(event) => onChange(value.map((item, itemIndex) => itemIndex === index ? { ...item, beforeStopId: event.target.value } : item))}>{points.map((point, pointIndex) => <option value={point.id} key={point.id}>{pointIndex + 1}. {point.displayName || `Адрес ${pointIndex + 1}`}</option>)}</select>
            <span>перед</span>
            <select value={rule.afterStopId} onChange={(event) => onChange(value.map((item, itemIndex) => itemIndex === index ? { ...item, afterStopId: event.target.value } : item))}>{points.map((point, pointIndex) => <option value={point.id} key={point.id}>{pointIndex + 1}. {point.displayName || `Адрес ${pointIndex + 1}`}</option>)}</select>
            <button type="button" onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))} aria-label="Удалить зависимость"><Trash2 size={15} /></button>
          </div>
        ))}
      </div>
      <button type="button" onClick={addRule} disabled={points.length < 2}><Plus size={15} /> Добавить зависимость</button>
    </details>
  );
}
