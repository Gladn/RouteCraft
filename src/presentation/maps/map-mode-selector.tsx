"use client";

import { CarFront, Map } from "lucide-react";
import type { RouteCraftMapMode } from "./maplibre-style";

export function MapModeSelector({ mode, onChange, compact = false }: {
  mode: RouteCraftMapMode;
  onChange: (mode: RouteCraftMapMode) => void;
  compact?: boolean;
}) {
  return (
    <fieldset className={`map-mode-selector${compact ? " compact" : ""}`} aria-label="Вид карты">
      {!compact && <legend>Вид карты</legend>}
      <button type="button" className={mode === "default" ? "active" : ""} aria-pressed={mode === "default"} onClick={() => onChange("default")}>
        <Map /> <span>Обычный</span>
      </button>
      <button type="button" className={mode === "driver" ? "active" : ""} aria-pressed={mode === "driver"} onClick={() => onChange("driver")}>
        <CarFront /> <span>Для водителя</span>
      </button>
    </fieldset>
  );
}
