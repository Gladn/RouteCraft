"use client";

import { ArrowRight, Car, LoaderCircle, Sparkles } from "lucide-react";
import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import type { RouteSchedule } from "@/domain/route/schedule";
import type { RouteMode } from "@/domain/route/route.types";
import { formatDistance, formatDuration } from "@/shared/formatters/route-formatters";
import type { RouteFormPoint } from "../route-planner.types";
import type { PreTripSettingsController } from "../hooks/use-pre-trip-settings";
import { PreTripSettings } from "./pre-trip-settings";
import { RouteExportMenu } from "./route-export-menu";
import { ShareRouteButton } from "./share-route-button";

function Order({ indexes, points, schedule, selectedPointIndex, onPreviewStop }: { indexes: number[]; points: RouteFormPoint[]; schedule?: RouteSchedule | null; selectedPointIndex?: number | null; onPreviewStop?: (pointIndex: number) => void }) {
  const scheduleByPoint = new Map(schedule?.items.map((item) => [item.pointIndex, item]) ?? []);
  return (
    <div className="order-flow">
      {indexes.map((pointIndex, index) => (
        <div className="order-item" key={`${pointIndex}-${index}`}>
          <span className={pointIndex === 0 ? "start" : ""}>{pointIndex === 0 ? "S" : index}</span>
          <button
            type="button"
            className={`order-point-button${selectedPointIndex === pointIndex ? " selected" : ""}`}
            title={points[pointIndex]?.displayName}
            disabled={pointIndex === 0 || !onPreviewStop}
            onClick={() => onPreviewStop?.(pointIndex)}
          >
            {points[pointIndex]?.metadata?.name && <strong>{points[pointIndex]?.metadata?.name}</strong>}
            <span>{points[pointIndex]?.displayName}</span>
            {points[pointIndex]?.originalAddress && points[pointIndex]?.originalAddress !== points[pointIndex]?.displayName && (
              <small>{points[pointIndex]?.originalAddress}</small>
            )}
            {scheduleByPoint.get(pointIndex) && (
              <small className={scheduleByPoint.get(pointIndex)?.timeWindowViolation ? "violated" : ""}>
                ETA {new Date(scheduleByPoint.get(pointIndex)!.arrivalAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
                {scheduleByPoint.get(pointIndex)?.timeWindowViolation ? " · окно нарушено" : ""}
              </small>
            )}
            {selectedPointIndex === pointIndex && pointIndex !== indexes[1] && <small className="future-stop-preview-label">Предпросмотр будущей точки</small>}
          </button>
          {index < indexes.length - 1 && <ArrowRight size={15} />}
        </div>
      ))}
    </div>
  );
}

export function RouteResult({
  result,
  points,
  startingTrip = false,
  onStartTrip,
  onSelectVariant,
  routeMode,
  startTripError,
  preTripSettings,
  selectedPointIndex,
  onPreviewStop,
}: {
  result: RoutePlanningResult;
  points: RouteFormPoint[];
  startingTrip?: boolean;
  onStartTrip?: () => void;
  onSelectVariant?: (variantId: string) => void;
  routeMode: RouteMode;
  startTripError?: string | null;
  preTripSettings: PreTripSettingsController;
  selectedPointIndex?: number | null;
  onPreviewStop?: (pointIndex: number) => void;
}) {
  const savedTime = result.current ? Math.max(0, result.current.durationSeconds - result.optimized.durationSeconds) : 0;
  const savedDistance = result.current ? Math.max(0, result.current.distanceMeters - result.optimized.distanceMeters) : 0;
  const modeLabels = { fast: "Быстрый", balanced: "Оптимальный", max: "Точный" } as const;
  const statusMessage = result.optimized.optimizationMode === "fast"
    ? "Приблизительная оптимизация по расположению точек."
    : result.optimized.optimizationMode === "balanced"
      ? "Маршрут оптимизирован по расчетному времени движения по дорогам."
      : result.optimized.optimalityStatus === "proven"
        ? "Найден гарантированно оптимальный маршрут."
        : "Показан лучший маршрут, найденный за доступное время расчета.";
  const calculationTime = result.optimized.calculationTimeMs < 1000
    ? `${Math.round(result.optimized.calculationTimeMs)} мс`
    : `${(result.optimized.calculationTimeMs / 1000).toFixed(1)} с`;
  const activeVariant = result.variants?.find((variant) => variant.id === result.activeVariantId)
    ?? result.variants?.find((variant) => variant.objective === result.objective)
    ?? result.variants?.[0];
  const objectiveLabels = {
    fastest: "Самый быстрый",
    shortest: "Минимум километров",
    balanced: "Компромиссный",
  } as const;
  return (
    <section className="result-card" aria-live="polite">
      <div className="result-title">
        <span><Sparkles size={19} /></span>
        <div><p>Маршрут готов</p><h2>Результат оптимизации</h2></div>
      </div>
      <p className={`optimality-message ${result.optimized.optimalityStatus}`}>{statusMessage}</p>
      {result.variants && result.variants.length > 1 && (
        <div className="route-variants" aria-label="Варианты маршрута">
          {result.variants.map((variant, index) => (
            <button className={variant.id === activeVariant?.id ? "active" : ""} type="button" key={variant.id} onClick={() => onSelectVariant?.(variant.id)}>
              <small>Вариант {index + 1}</small>
              <strong>{objectiveLabels[variant.objective]}</strong>
              <span>{formatDuration(variant.optimized.durationSeconds)} · {formatDistance(variant.optimized.distanceMeters)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="result-meta">
        <span className="result-meta-item"><small>Качество</small><strong>{modeLabels[result.optimized.optimizationMode]}</strong></span>
        <span className="result-meta-item"><small>Расчет</small><strong>{calculationTime}</strong></span>
        <span className="result-meta-item"><small>Адресов</small><strong>{result.pointCount}</strong></span>
      </div>
      {result.current && (
        <section className="comparison" aria-label="Сравнение маршрутов">
          <div className="comparison-columns">
            <div><span>Было</span><strong>{formatDuration(result.current.durationSeconds)}</strong><small>{formatDistance(result.current.distanceMeters)}</small></div>
            <ArrowRight size={18} aria-hidden="true" />
            <div><span>Стало</span><strong>{formatDuration(result.optimized.durationSeconds)}</strong><small>{formatDistance(result.optimized.distanceMeters)}</small></div>
            <div className={savedTime > 0 || savedDistance > 0 ? "saving" : "saving neutral"}>
              <span>Экономия</span>
              <strong>{savedTime > 0 ? `− ${formatDuration(savedTime)}` : "Без изменений"}</strong>
              <small>{savedDistance > 0 ? `− ${formatDistance(savedDistance)}` : "Оптимальный порядок совпал"}</small>
            </div>
          </div>
        </section>
      )}
      {!result.current && (
        <div className="optimized-summary">
          <span><small>Время</small><strong>{formatDuration(result.optimized.durationSeconds)}</strong></span>
          <span><small>Расстояние</small><strong>{formatDistance(result.optimized.distanceMeters)}</strong></span>
        </div>
      )}
      <p className="traffic-note">Расчетное время без учета пробок в реальном времени.</p>
      <div className="order-heading">
        <h3>Оптимальный порядок</h3>
        <span>{result.optimized.orderedPointIndexes.length - 1} этапа</span>
      </div>
      {activeVariant?.schedule && (
        <div className={`schedule-summary ${activeVariant.schedule.timeWindowViolations ? "has-violations" : ""}`}>
          <span><small>Расчетное завершение</small><strong>{new Date(activeVariant.schedule.expectedFinishAt).toLocaleString("ru-RU", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</strong></span>
          <span><small>Ожидание / обслуживание</small><strong>{formatDuration(activeVariant.schedule.totalWaitingSeconds)} / {formatDuration(activeVariant.schedule.totalServiceSeconds)}</strong></span>
          <span><small>Нарушения окон</small><strong>{activeVariant.schedule.timeWindowViolations || "Нет"}</strong></span>
        </div>
      )}
      <Order indexes={result.optimized.orderedPointIndexes} points={points} schedule={activeVariant?.schedule} selectedPointIndex={selectedPointIndex} onPreviewStop={onPreviewStop} />
      <RouteExportMenu points={points} result={result} />
      <ShareRouteButton points={points} result={result} routeMode={routeMode} />
      {startTripError && <div className="start-trip-error" role="alert">{startTripError}</div>}
      {onStartTrip && (
        <>
          <PreTripSettings control={preTripSettings} />
          <button className="start-trip-button" type="button" onClick={onStartTrip} disabled={startingTrip}>
            {startingTrip ? <LoaderCircle className="spin" size={21} /> : <Car size={21} />}
            {startingTrip ? "Готовим поездку…" : "Начать поездку"}
          </button>
        </>
      )}
      {process.env.NODE_ENV === "development" && (
        <details className="dev-diagnostics">
          <summary>Диагностика разработки</summary>
          <code>{result.optimized.algorithm}</code>
          {result.optimized.diagnostics?.statesExplored !== undefined && (
            <span>DP states: {result.optimized.diagnostics.statesExplored.toLocaleString("ru-RU")}</span>
          )}
        </details>
      )}
    </section>
  );
}
