"use client";

import dynamic from "next/dynamic";
import { Expand, LoaderCircle, Map as MapIcon, MapPinned, MapPinPlus, Minimize2, Navigation } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GeoPoint } from "@/domain/route/route.types";
import { MapModeSelector } from "@/presentation/maps/map-mode-selector";
import { useMapPreferences } from "@/presentation/maps/use-map-preferences";
import type { RouteFormPoint } from "../route-planner.types";
import type { RouteCameraMode } from "@/domain/trip/types";

const ClientMap = dynamic(() => import("./route-map-client"), {
  ssr: false,
  loading: () => <div className="map-loading">Загружаем карту…</div>,
});

export function RouteMap({
  points,
  order,
  currentGeometry,
  optimizedGeometry,
  fixedFinish = false,
  canAddPoint = true,
  addingMapPoint = false,
  onAddPoint,
  cameraMode = "overview",
  selectedPointIndex = null,
  preferredArchiveId,
  onCameraModeChange = () => undefined,
  onSelectPoint,
}: {
  points: RouteFormPoint[];
  order?: number[];
  currentGeometry?: [number, number][];
  optimizedGeometry?: [number, number][];
  fixedFinish?: boolean;
  canAddPoint?: boolean;
  addingMapPoint?: boolean;
  onAddPoint?: (point: GeoPoint) => Promise<boolean>;
  cameraMode?: Exclude<RouteCameraMode, "follow-gps">;
  selectedPointIndex?: number | null;
  preferredArchiveId?: string;
  onCameraModeChange?: (mode: Exclude<RouteCameraMode, "follow-gps">) => void;
  onSelectPoint?: (pointIndex: number) => void;
}) {
  const hasComparison = Boolean(currentGeometry?.length && optimizedGeometry?.length);
  const [showCurrent, setShowCurrent] = useState(true);
  const [showOptimized, setShowOptimized] = useState(true);
  const [addMode, setAddMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [manualBaseMode, setManualBaseMode] = useState<"overview" | "next-leg" | "stop-detail">(
    cameraMode === "manual" ? "overview" : cameraMode,
  );
  const mapPreferences = useMapPreferences("default");
  const rootRef = useRef<HTMLDivElement>(null);
  const selectedPoint = selectedPointIndex === null ? null : points[selectedPointIndex] ?? null;
  const selectedPointAddress = selectedPoint
    ? selectedPoint.originalAddress?.trim() || selectedPoint.inputValue.trim() || selectedPoint.displayName.trim()
    : "";
  const selectedOrderPosition = selectedPointIndex === null ? -1 : order?.indexOf(selectedPointIndex) ?? -1;

  useEffect(() => {
    const handleFullscreenChange = () => {
      const mapCard = rootRef.current?.closest(".map-card");
      setIsFullscreen(document.fullscreenElement === mapCard);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const toggleFullscreen = async () => {
    const mapCard = rootRef.current?.closest(".map-card") as HTMLElement | null;
    if (!mapCard) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (mapCard.requestFullscreen) {
        await mapCard.requestFullscreen();
      }
    } catch {
      // The browser may deny fullscreen mode; the map remains usable inline.
    }
  };

  const handleMapPoint = (point: GeoPoint) => {
    if (!addMode || addingMapPoint || !onAddPoint) return;
    void onAddPoint(point)
      .then((added) => {
        if (added) setAddMode(false);
      })
      .catch(() => {
        // The planner displays its own user-facing error.
      });
  };

  return (
    <div className={`map-canvas${addMode ? " is-adding" : ""}`} ref={rootRef}>
      <ClientMap
        points={points}
        order={order}
        currentGeometry={currentGeometry}
        optimizedGeometry={optimizedGeometry}
        fixedFinish={fixedFinish}
        showCurrent={showCurrent}
        showOptimized={showOptimized}
        addMode={addMode}
        onAddPoint={handleMapPoint}
        mapMode={mapPreferences.mode}
        mapTheme={mapPreferences.theme}
        cameraMode={cameraMode}
        manualBaseMode={manualBaseMode}
        selectedPointIndex={selectedPointIndex}
        preferredArchiveId={preferredArchiveId}
        onManual={() => {
          if (cameraMode !== "manual") setManualBaseMode(cameraMode);
          onCameraModeChange("manual");
        }}
        onSelectPoint={(pointIndex) => {
          setManualBaseMode("stop-detail");
          onSelectPoint?.(pointIndex);
        }}
      />
      <MapModeSelector mode={mapPreferences.mode} onChange={mapPreferences.setMode} />
      <div className="map-tools" aria-label="Инструменты карты">
        <button
          type="button"
          className={`map-tool-button${cameraMode === "overview" ? " active" : ""}`}
          onClick={() => { setManualBaseMode("overview"); onCameraModeChange("overview"); }}
          aria-label="На весь маршрут"
        >
          <MapIcon size={17} /><span>На весь маршрут</span>
        </button>
        <button
          type="button"
          className={`map-tool-button${cameraMode === "next-leg" ? " active" : ""}`}
          onClick={() => { setManualBaseMode("next-leg"); onCameraModeChange("next-leg"); }}
          disabled={!order?.length}
          aria-label="Следующая точка"
        >
          <Navigation size={17} /><span>Следующая точка</span>
        </button>
        <button
          type="button"
          className="map-tool-button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? "Выйти из полноэкранного режима" : "Открыть карту на весь экран"}
        >
          {isFullscreen ? <Minimize2 size={17} /> : <Expand size={17} />}
          <span>{isFullscreen ? "Свернуть" : "На весь экран"}</span>
        </button>
        <button
          type="button"
          className={`map-tool-button${addMode ? " active" : ""}`}
          onClick={() => setAddMode((current) => !current)}
          disabled={!canAddPoint || addingMapPoint}
          aria-pressed={addMode}
        >
          {addingMapPoint ? <LoaderCircle className="spin" size={17} /> : <MapPinPlus size={17} />}
          <span>{addingMapPoint ? "Определяем адрес..." : "Точка с карты"}</span>
        </button>
      </div>
      {addMode && !addingMapPoint && (
        <p className="map-click-hint" role="status">Нажмите на нужное место на карте</p>
      )}
      {cameraMode === "stop-detail" && selectedPoint && selectedPointAddress && (
        <section className="route-point-preview-card" aria-label="Подробности точки маршрута">
          <span><MapPinned size={15} /> {selectedOrderPosition > 0 ? `Точка ${selectedOrderPosition}` : "Выбранная точка"}</span>
          {selectedPoint.metadata?.name && <h3>{selectedPoint.metadata.name}</h3>}
          <p><small>Адрес</small><strong>{selectedPointAddress}</strong></p>
        </section>
      )}
      {hasComparison && (
        <fieldset className="route-legend" aria-label="Отображение маршрутов">
          <legend>Маршруты</legend>
          <label>
            <input
              type="checkbox"
              checked={showCurrent}
              onChange={(event) => setShowCurrent(event.target.checked)}
            />
            <i className="legend-line current" aria-hidden="true" />
            <span>Исходный</span>
          </label>
          <label>
            <input
              type="checkbox"
              checked={showOptimized}
              onChange={(event) => setShowOptimized(event.target.checked)}
            />
            <i className="legend-line optimized" aria-hidden="true" />
            <span>Оптимизированный</span>
          </label>
        </fieldset>
      )}
    </div>
  );
}
