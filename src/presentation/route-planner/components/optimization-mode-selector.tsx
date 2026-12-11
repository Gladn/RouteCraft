"use client";

import { Car, Crosshair, Zap } from "lucide-react";
import type { OptimizationMode } from "@/domain/route/optimization/types";

const options = [
  {
    value: "fast",
    title: "Быстрый",
    description: "Моментальный приблизительный расчет по расположению точек.",
    details: "Очень быстро · Приблизительно · До 100 точек",
    Icon: Zap,
  },
  {
    value: "balanced",
    title: "Оптимальный",
    description: "Учитывает реальные автомобильные маршруты и быстро находит эффективный порядок объезда.",
    details: "Высокая точность · До 30 точек",
    badge: "Рекомендуется",
    Icon: Car,
  },
  {
    value: "max",
    title: "Точный",
    description: "Гарантирует математически лучший порядок посещения с учетом реальных дорог.",
    details: "Доказанный оптимум · До 15 точек",
    Icon: Crosshair,
  },
] satisfies Array<{
  value: OptimizationMode;
  title: string;
  description: string;
  details: string;
  badge?: string;
  Icon: typeof Zap;
}>;

export function OptimizationModeSelector({
  value,
  onChange,
}: {
  value: OptimizationMode;
  onChange: (mode: OptimizationMode) => void;
}) {
  return (
    <fieldset className="quality-section">
      <legend>Качество оптимизации</legend>
      <div className="quality-grid">
        {options.map(({ value: option, title, description, details, badge, Icon }) => (
          <label className={`quality-card ${value === option ? "active" : ""}`} key={option}>
            <input
              type="radio"
              name="optimization-mode"
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
            />
            <span className="quality-icon"><Icon size={19} /></span>
            <span className="quality-copy">
              <span className="quality-title"><strong>{title}</strong>{badge && <em>{badge}</em>}</span>
              <small>{description}</small>
              <b>{details}</b>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
