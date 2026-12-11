"use client";

import { Clock, X } from "lucide-react";
import { fromLocalDateTimeInput, toLocalDateTimeInput, toOffsetIso } from "@/shared/dates/local-date-time";

export function PlannedStartSelector({ value, onChange }: { value?: string; onChange: (value?: string) => void }) {
  return (
    <section className="planned-start-section">
      <div><Clock size={18} /><span><strong>Начало маршрута</strong><small>Для расчета ETA и временных окон</small></span></div>
      <div className="planned-start-controls">
        <button type="button" className={!value ? "active" : ""} onClick={() => onChange(undefined)}>Без расписания</button>
        <button type="button" onClick={() => onChange(toOffsetIso(new Date()))}>Сейчас</button>
        <label>
          <span className="sr-only">Выбрать дату и время начала</span>
          <input type="datetime-local" value={toLocalDateTimeInput(value)} onChange={(event) => onChange(fromLocalDateTimeInput(event.target.value))} />
        </label>
        {value && <button className="clear-time-button" type="button" onClick={() => onChange(undefined)} aria-label="Убрать время начала"><X size={15} /></button>}
      </div>
    </section>
  );
}
