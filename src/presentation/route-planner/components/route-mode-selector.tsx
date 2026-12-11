"use client";

import { Flag, MapPinned, RotateCcw } from "lucide-react";
import type { RouteMode } from "@/domain/route/route.types";

const modes = [
  { value: "free-finish", title: "Свободный финиш", description: "Завершить в лучшей точке", Icon: MapPinned },
  { value: "fixed-finish", title: "Фиксированный финиш", description: "Последний адрес не меняется", Icon: Flag },
  { value: "round-trip", title: "Вернуться в начало", description: "Кольцевой маршрут", Icon: RotateCcw },
] satisfies Array<{ value: RouteMode; title: string; description: string; Icon: typeof Flag }>;

export function RouteModeSelector({ value, onChange }: { value: RouteMode; onChange: (mode: RouteMode) => void }) {
  return (
    <fieldset className="mode-section">
      <legend>Режим маршрута</legend>
      <div className="mode-grid">
        {modes.map(({ value: mode, title, description, Icon }) => (
          <label className={`mode-card ${value === mode ? "active" : ""}`} key={mode}>
            <input type="radio" name="route-mode" value={mode} checked={value === mode} onChange={() => onChange(mode)} />
            <Icon size={20} />
            <span><strong>{title}</strong><small>{description}</small></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
