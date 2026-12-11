"use client";

import dynamic from "next/dynamic";
import {
  Crosshair,
  Expand,
  LoaderCircle,
  Map as MapIcon,
  Minimize2,
  Navigation,
  PanelRightOpen,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { RouteTrackingState } from "@/domain/trip/navigation/route-tracker";
import type { DriverPosition, RouteCameraMode, TripStop } from "@/domain/trip/types";
import { MapModeSelector } from "@/presentation/maps/map-mode-selector";
import { useMapPreferences } from "@/presentation/maps/use-map-preferences";

const ClientMap = dynamic(() => import("./trip-map-client"), {
  ssr: false,
  loading: () => <div className="trip-map-loading"><LoaderCircle className="spin" /> Загружаем карту…</div>,
});

export function TripMap({
  stops,
  geometry,
  overviewGeometry,
  activeLegGeometry,
  futureLegGeometry,
  currentLocation,
  tracking,
  targetStop,
  selectedStop,
  locationIsLive,
  cameraMode,
  onCameraModeChange,
  onSelectStop,
  preferredArchiveId,
  driverView,
  onToggleDriverView,
  guidance,
  children,
}: {
  stops: TripStop[];
  geometry: [number, number][];
  overviewGeometry: [number, number][];
  activeLegGeometry: [number, number][];
  futureLegGeometry: [number, number][];
  currentLocation?: DriverPosition;
  tracking: RouteTrackingState | null;
  targetStop: TripStop | null;
  selectedStop: TripStop | null;
  locationIsLive: boolean;
  cameraMode: RouteCameraMode;
  onCameraModeChange: (mode: RouteCameraMode, selectedStopId?: string | null) => void;
  onSelectStop: (stopId: string) => void;
  preferredArchiveId?: string;
  driverView: boolean;
  onToggleDriverView: () => void;
  guidance: ReactNode;
  children?: ReactNode;
}) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [manualBaseMode, setManualBaseMode] = useState<Exclude<RouteCameraMode, "manual">>(
    cameraMode === "manual" ? "overview" : cameraMode,
  );
  const { mode: mapMode, setMode: setMapMode, theme: mapTheme } = useMapPreferences("driver");
  const rootRef = useRef<HTMLDivElement>(null);
  const initialDriverModeAppliedRef = useRef(false);

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (initialDriverModeAppliedRef.current) return;
    initialDriverModeAppliedRef.current = true;
    if (mapMode !== "driver") setMapMode("driver");
  }, [mapMode, setMapMode]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen?.();
    } catch {
      // Fullscreen is optional; the application-height map remains available.
    }
  };

  const changeMapMode = (mode: Parameters<typeof setMapMode>[0]) => {
    setMapMode(mode);
    if (cameraMode === "manual") onCameraModeChange(manualBaseMode);
  };

  return (
    <div className="trip-map-shell" ref={rootRef}>
      <ClientMap
        stops={stops}
        geometry={geometry}
        overviewGeometry={overviewGeometry}
        activeLegGeometry={activeLegGeometry}
        futureLegGeometry={futureLegGeometry}
        currentLocation={currentLocation}
        tracking={tracking}
        targetStop={targetStop}
        selectedStop={selectedStop}
        locationIsLive={locationIsLive}
        cameraMode={cameraMode}
        manualBaseMode={manualBaseMode}
        preferredArchiveId={preferredArchiveId}
        onManualPan={() => {
          if (cameraMode !== "manual") setManualBaseMode(cameraMode);
          onCameraModeChange("manual");
        }}
        onSelectStop={(stopId) => {
          setManualBaseMode("stop-detail");
          onSelectStop(stopId);
        }}
        mapMode={mapMode}
        mapTheme={mapTheme}
        driverView={driverView}
      />
      <div className="trip-map-overlays">
        {guidance}
        <div className="trip-map-tools" aria-label="Управление картой поездки">
          <MapModeSelector mode={mapMode} onChange={changeMapMode} compact />
          <button
            type="button"
            className={cameraMode === "follow-gps" && locationIsLive ? "active" : ""}
            disabled={!locationIsLive || !currentLocation}
            aria-label="Следовать за моим местоположением"
            title="Следовать за моим местоположением"
            onClick={() => { setManualBaseMode("follow-gps"); onCameraModeChange("follow-gps"); }}
          >
            <Crosshair size={18} /> <span>Следовать за мной</span>
          </button>
          <button
            type="button"
            className={cameraMode === "next-leg" ? "active" : ""}
            aria-label="Следующая точка"
            title="Показать дорогу до следующей точки"
            disabled={!targetStop}
            onClick={() => { setManualBaseMode("next-leg"); onCameraModeChange("next-leg"); }}
          >
            <Navigation size={18} /> <span>Следующая точка</span>
          </button>
          <button
            type="button"
            className={cameraMode === "overview" ? "active" : ""}
            aria-label="На весь маршрут"
            title="Показать весь маршрут"
            onClick={() => { setManualBaseMode("overview"); onCameraModeChange("overview"); }}
          >
            <MapIcon size={18} /> <span>На весь маршрут</span>
          </button>
          <button
            type="button"
            className={driverView ? "active" : ""}
            onClick={onToggleDriverView}
            aria-label={driverView ? "Открыть панель управления поездкой" : "Вернуться в режим водителя"}
            title={driverView ? "Открыть панель управления поездкой" : "Вернуться в режим водителя"}
          >
            <PanelRightOpen size={18} /> <span>{driverView ? "Управление" : "Режим водителя"}</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Переключить полноэкранную карту"
            title="Переключить полноэкранную карту"
          >
            {isFullscreen ? <Minimize2 size={18} /> : <Expand size={18} />}
          </button>
        </div>
      </div>
      {children}
    </div>
  );
}
