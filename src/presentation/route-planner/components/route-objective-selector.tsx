"use client";

import { Gauge, Route, Scale } from "lucide-react";
import type { RouteObjective } from "@/domain/route/optimization/types";

const OPTIONS = [
  { value: "fastest", title: "Самый быстрый", description: "Минимум расчетного времени", icon: Gauge },
  { value: "shortest", title: "Самый короткий", description: "Минимум километров", icon: Route },
  { value: "balanced", title: "Компромисс", description: "Баланс времени и пути", icon: Scale },
] satisfies Array<{ value: RouteObjective; title: string; description: string; icon: typeof Gauge }>;

export function RouteObjectiveSelector({ value, onChange }: { value: RouteObjective; onChange: (value: RouteObjective) => void }) {
  return (
    <fieldset className="objective-section">
      <legend>Цель маршрута</legend>
      <p>Отдельно от глубины поиска</p>
      <div className="objective-grid">
        {OPTIONS.map((option) => {
          const Icon = option.icon;
          return (
            <label className={`objective-card ${value === option.value ? "active" : ""}`} key={option.value}>
              <input type="radio" name="route-objective" value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
              <Icon size={18} />
              <span><strong>{option.title}</strong><small>{option.description}</small></span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
