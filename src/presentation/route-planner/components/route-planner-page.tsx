"use client";

import {
  AlertCircle,
  HardDrive,
  LoaderCircle,
  Navigation,
  RotateCcw,
  Route as RouteIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { startTripFromPlan } from "@/application/use-cases/start-trip.use-case";
import type { ActiveTrip } from "@/domain/trip/types";
import type { RouteCameraMode } from "@/domain/trip/types";
import {
  activeTripRepository,
  CriticalPersistenceError,
} from "@/infrastructure/persistence/indexed-db-trip.repository";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import { createClientId } from "@/shared/ids/client-id";
import { routeRevisionFromGeometry } from "@/domain/offline-map/route-revision";
import { ResumeTripPrompt } from "@/presentation/trip/components/resume-trip-prompt";
import { useRoutePlanner } from "../hooks/use-route-planner";
import { usePreTripSettings } from "../hooks/use-pre-trip-settings";
import { AddressList } from "./address-list";
import { LocationInput } from "./location-input";
import { OptimizationModeSelector } from "./optimization-mode-selector";
import { PlannedStartSelector } from "./planned-start-selector";
import { PrecedenceEditor } from "./precedence-editor";
import { RouteImportDialog } from "./route-import-dialog";
import { RouteHistory } from "./route-history";
import { RouteMap } from "./route-map";
import { RouteModeSelector } from "./route-mode-selector";
import { RouteObjectiveSelector } from "./route-objective-selector";
import { RouteResult } from "./route-result";
import { OfflineReadiness } from "@/presentation/offline-maps/offline-readiness";
import { OfflineMapsManager } from "@/presentation/offline-maps/offline-maps-manager";
import { useOfflineMaps } from "@/presentation/offline-maps/offline-maps-provider";
import { useOfflineShell } from "@/presentation/pwa/pwa-runtime";
import { browserScreenWakeLock } from "@/infrastructure/wake-lock/browser-screen-wake-lock";
import {
  ConfirmationDialog,
  useConfirmationDialog,
} from "@/presentation/shared/confirmation-dialog";

export function RoutePlannerPage() {
  const router = useRouter();
  const offlineShell = useOfflineShell();
  const planner = useRoutePlanner();
  const confirmation = useConfirmationDialog();
  const preTripSettings = usePreTripSettings();
  const offlineMaps = useOfflineMaps();
  const [activeTrip, setActiveTrip] = useState<ActiveTrip | null>(null);
  const [startingTrip, setStartingTrip] = useState(false);
  const [resumingTrip, setResumingTrip] = useState(false);
  const [tripError, setTripError] = useState<string | null>(null);
  const [preparedTripId, setPreparedTripId] = useState(() => createClientId("trip"));
  const [mapCameraMode, setMapCameraMode] = useState<Exclude<RouteCameraMode, "follow-gps">>("overview");
  const [previewPointIndex, setPreviewPointIndex] = useState<number | null>(null);
  const resumeNavigationRef = useRef(false);

  useEffect(() => {
    router.prefetch("/trip");
    void activeTripRepository.getActiveTrip().then(setActiveTrip).catch(() => setActiveTrip(null));
  }, [router]);

  const routeMapRevision = planner.result
    ? routeRevisionFromGeometry(planner.result.optimizedGeometry.coordinates)
    : "route-pending";
  const offlineRouteStops = planner.result?.optimized.orderedPointIndexes.slice(1).flatMap((pointIndex, index) => {
    const point = planner.allPoints[pointIndex];
    return point?.coordinates ? [{
      id: `${preparedTripId}:stop:${index + 1}`,
      coordinates: point.coordinates,
    }] : [];
  }) ?? [];
  const previewOrderPosition = previewPointIndex === null
    ? -1
    : planner.result?.optimized.orderedPointIndexes.indexOf(previewPointIndex) ?? -1;
  const previewStopId = previewOrderPosition > 0 ? offlineRouteStops[previewOrderPosition - 1]?.id : undefined;
  const preferredArchiveId = previewStopId
    ? offlineMaps.metadata.find((entry) => (
        entry.routeId === preparedTripId
        && entry.routeRevision === routeMapRevision
        && entry.toStopId === previewStopId
        && entry.status === "installed"
      ))?.regionId
    : undefined;

  const clearActiveTripAndPlanner = async () => {
    await activeTripRepository.deleteActiveTrip();
    setActiveTrip(null);
    planner.resetPlanner();
    setPreparedTripId(createClientId("trip"));
    setMapCameraMode("overview");
    setPreviewPointIndex(null);
    setTripError(null);
  };

  const startNewRoute = async () => {
    const confirmed = await confirmation.request({
      title: "Создать новый маршрут?",
      description: activeTrip
        ? "Активная поездка будет завершена. Все точки, текущий расчёт и настройки будут очищены с этого устройства."
        : "Все точки, текущий расчёт и настройки будут очищены с этого устройства.",
      confirmLabel: "Очистить и начать заново",
      cancelLabel: "Оставить текущий маршрут",
    });
    if (!confirmed) return;

    await clearActiveTripAndPlanner();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const resumeActiveTrip = () => {
    if (resumeNavigationRef.current) return;
    resumeNavigationRef.current = true;
    setResumingTrip(true);
    router.push("/trip");
    window.setTimeout(() => {
      if (window.location.pathname !== "/trip") window.location.assign("/trip");
    }, 900);
  };

  const beginTrip = async () => {
    if (!planner.result || !planner.isComplete) return;
    if (activeTrip) {
      const replaceCurrentTrip = await confirmation.request({
        title: "Начать новую поездку?",
        description: "Текущая незавершённая поездка будет завершена, а данные планировщика очищены для нового маршрута.",
        confirmLabel: "Завершить поездку и очистить",
        cancelLabel: "Продолжить текущую",
        cancelAction: resumeActiveTrip,
      });
      if (!replaceCurrentTrip) return;
      setStartingTrip(true);
      setTripError(null);
      try {
        await clearActiveTripAndPlanner();
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (error) {
        setTripError(error instanceof Error ? error.message : "Не удалось завершить текущую поездку. Попробуйте ещё раз.");
      } finally {
        setStartingTrip(false);
      }
      return;
    }

    setStartingTrip(true);
    setTripError(null);
    try {
      if (preTripSettings.keepScreenAwakeDuringTrip) {
        trackClientEvent("wake_lock_requested", { reason: "trip-start" });
        void browserScreenWakeLock.request().then((status) => {
          if (status === "active") trackClientEvent("wake_lock_acquired", { reason: "trip-start" });
          else if (status === "unsupported") trackClientEvent("wake_lock_unsupported");
          else if (status === "denied") trackClientEvent("wake_lock_denied", { reason: "trip-start" });
          else if (status === "error") trackClientEvent("wake_lock_error", { reason: "trip-start" });
        });
      }
      const points = planner.allPoints.map((point) => {
        if (!point.coordinates) throw new Error("В маршруте есть точка без координат.");
        return {
          id: point.id,
          displayName: point.displayName,
          originalAddress: point.originalAddress ?? point.inputValue,
          coordinates: point.coordinates,
          metadata: point.metadata,
          priority: point.priority,
          orderConstraint: point.orderConstraint,
          fixedPosition: point.fixedPosition,
          timeWindow: point.timeWindow,
          serviceDurationMinutes: point.serviceDurationMinutes,
        };
      });
      const trip = startTripFromPlan({
        tripId: preparedTripId,
        points,
        routeMode: planner.routeMode,
        optimizationMode: planner.optimizationMode,
        objective: planner.objective,
        plannedStartAt: planner.plannedStartAt,
        precedence: planner.precedence,
        result: planner.result,
        routeMapRevision,
      });
      if (activeTrip) await activeTripRepository.deleteActiveTrip();
      await activeTripRepository.saveTrip(trip);
      trackClientEvent("trip_started", { tripId: trip.id, stopCount: trip.stops.length });
      setActiveTrip(trip);
      await offlineShell.prepareTrip().then((shell) => {
        if (shell.status !== "ready") {
          trackClientEvent("offline_shell_preparation_failed", { phase: "after-trip-start" });
        }
      }).catch((error: unknown) => {
        trackClientEvent("offline_shell_preparation_failed", { phase: "after-trip-start" });
        console.warn(JSON.stringify({ event: "trip_offline_preparation_failed", message: String(error) }));
      });
      router.push("/trip");
    } catch (error) {
      void browserScreenWakeLock.release();
      const message = error instanceof CriticalPersistenceError
        ? error.message
        : "Не удалось начать поездку. Маршрут не потерян — попробуйте ещё раз или обновите страницу.";
      setTripError(message);
      console.error(JSON.stringify({ event: "trip_start_failed", message: String(error) }));
      setStartingTrip(false);
    }
  };

  const discardActiveTrip = async () => {
    if (!await confirmation.request({
      title: "Удалить незавершённую поездку?",
      description: "Прогресс активной поездки и текущий план будут удалены с этого устройства.",
      confirmLabel: "Удалить поездку",
      cancelLabel: "Оставить поездку",
    })) return;
    await clearActiveTripAndPlanner();
  };

  return (
    <main>
      <header className="site-header">
        <a className="brand" href="#top" aria-label="Оптимизатор маршрута — на главную">
          <span><RouteIcon size={21} /></span>
          <strong>Route<span>Craft</span></strong>
        </a>
        <p><i /> Работает на OpenStreetMap</p>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><Navigation size={15} /> Планирование маршрута</div>
        <h1>Оптимизатор <span>маршрута</span></h1>
        <p>Добавьте адреса, а мы найдем лучший порядок их посещения.</p>
      </section>

      {activeTrip && (
        <ResumeTripPrompt
          trip={activeTrip}
          resuming={resumingTrip}
          onResume={resumeActiveTrip}
          onDiscard={() => void discardActiveTrip()}
        />
      )}
      {tripError && <div className="planner-trip-error" role="alert"><AlertCircle size={18} />{tripError}</div>}

      <div className="workspace-grid">
        <div className="left-column">
          <section className="form-card" key={planner.sessionVersion}>
            <LocationInput
              point={planner.start}
              locating={planner.locating}
              onChange={planner.setStartQuery}
              onSelect={planner.chooseStart}
              onLocate={planner.locateUser}
            />
            <div className="card-divider" />
            <AddressList
              points={planner.stops}
              fixedFinish={planner.routeMode === "fixed-finish"}
              maximum={planner.maximumDestinations}
              onChange={planner.setStopQuery}
              onSelect={planner.chooseStop}
              onAdd={planner.addStop}
              onRemove={planner.removeStop}
              onUpdateOptions={planner.updateStopOptions}
            />
            <RouteImportDialog
              maximum={planner.maximumDestinations}
              currentCount={planner.stops.filter((point) => point.coordinates || point.inputValue.trim()).length}
              onImport={planner.appendImportedStops}
            />
            <PrecedenceEditor points={planner.stops} value={planner.precedence} onChange={planner.changePrecedence} />
            <div className="card-divider" />
            <RouteModeSelector value={planner.routeMode} onChange={planner.changeMode} />
            <div className="card-divider" />
            <OptimizationModeSelector
              value={planner.optimizationMode}
              onChange={planner.changeOptimizationMode}
            />
            <div className="card-divider" />
            <RouteObjectiveSelector value={planner.objective} onChange={planner.changeObjective} />
            <div className="card-divider" />
            <PlannedStartSelector value={planner.plannedStartAt} onChange={planner.changePlannedStartAt} />
            {planner.error && (
              <div className="error-banner" role="alert">
                <AlertCircle size={19} />
                <span className="error-copy">
                  <strong>Не удалось выполнить действие</strong>
                  <span>{planner.error}</span>
                </span>
              </div>
            )}
            <button
              className="optimize-button"
              type="button"
              disabled={!planner.isComplete || planner.optimizing}
              onClick={planner.optimize}
            >
              {planner.optimizing ? <LoaderCircle className="spin" size={20} /> : <Navigation size={20} />}
              {planner.optimizing
                ? "Рассчитываем маршрут..."
                : "Найти лучший маршрут"}
            </button>
            {!planner.isComplete && (
              <p className="form-hint">Выберите каждый адрес из подсказок, чтобы начать расчет.</p>
            )}
            <p className="storage-note"><HardDrive size={14} /> План маршрута сохраняется на этом устройстве</p>
            <div className="new-route-row">
              <button
                className="new-route-button"
                type="button"
                disabled={planner.optimizing || planner.locating || planner.addingMapPoint}
                onClick={() => void startNewRoute()}
              >
                <RotateCcw size={16} /> Новый маршрут
              </button>
              <p>Очистить все точки, расчет и настройки</p>
            </div>
          </section>
          {planner.result && (
            <><RouteResult
              result={planner.result}
              points={planner.allPoints}
              startingTrip={startingTrip}
              onStartTrip={() => void beginTrip()}
              onSelectVariant={planner.selectVariant}
              routeMode={planner.routeMode}
              startTripError={tripError}
              preTripSettings={preTripSettings}
              selectedPointIndex={previewPointIndex}
              onPreviewStop={(pointIndex) => {
                setPreviewPointIndex(pointIndex);
                setMapCameraMode("stop-detail");
                trackClientEvent("route_camera_stop_detail_selected");
                trackClientEvent("route_stop_preview_opened", { future: pointIndex !== planner.result?.optimized.orderedPointIndexes[1] });
              }}
            /><OfflineReadiness
              routeId={preparedTripId}
              routeRevision={routeMapRevision}
              geometry={planner.result.optimizedGeometry.coordinates}
              stops={offlineRouteStops}
              stopCount={planner.stops.length}
              instructionsSaved={Boolean(planner.result.optimizedGeometry.navigationSteps?.length)}
            /></>
          )}
        </div>

        <aside className="map-card">
          <div className="map-heading">
            <div>
              <h2>Карта маршрута</h2>
              <p>
                {planner.result
                  ? `${planner.result.optimized.orderedPointIndexes.length - 1} этапа маршрута`
                  : "Выбранные точки появятся здесь"}
              </p>
            </div>
            <span className={planner.result ? "ready" : ""}>
              {planner.result ? "Маршрут готов" : "Ожидание"}
            </span>
          </div>
          <RouteMap
            key={planner.sessionVersion}
            points={planner.allPoints}
            order={planner.result?.optimized.orderedPointIndexes}
            currentGeometry={planner.result?.currentGeometry?.coordinates}
            optimizedGeometry={planner.result?.optimizedGeometry.coordinates}
            fixedFinish={planner.routeMode === "fixed-finish"}
            canAddPoint={planner.stops.length < planner.maximumDestinations}
            addingMapPoint={planner.addingMapPoint}
            onAddPoint={planner.addStopFromMap}
            cameraMode={mapCameraMode}
            selectedPointIndex={previewPointIndex}
            preferredArchiveId={preferredArchiveId}
            onCameraModeChange={(mode) => {
              setMapCameraMode(mode);
              if (mode === "overview" || mode === "next-leg") setPreviewPointIndex(null);
              if (mode === "overview") trackClientEvent("route_camera_overview_selected");
              else if (mode === "next-leg") trackClientEvent("route_camera_next_leg_selected");
              else if (mode === "manual") trackClientEvent("route_camera_manual_selected");
            }}
            onSelectPoint={(pointIndex) => {
              setPreviewPointIndex(pointIndex);
              setMapCameraMode("stop-detail");
              trackClientEvent("route_camera_stop_detail_selected");
              trackClientEvent("route_stop_preview_opened", { future: pointIndex !== planner.result?.optimized.orderedPointIndexes[1] });
            }}
          />
          {!planner.result && planner.allPoints.every((point) => !point.coordinates) && (
            <div className="map-empty">
              <span><RouteIcon size={27} /></span>
              <strong>Маршрут появится здесь</strong>
              <p>Добавьте стартовую точку и адреса для посещения</p>
            </div>
          )}
        </aside>
      </div>
      <RouteHistory onRestore={planner.restoreSavedRoute} />
      <OfflineMapsManager />
      <footer>Маршруты рассчитываются по данным OpenStreetMap и OSRM.</footer>
      <ConfirmationDialog controller={confirmation} />
    </main>
  );
}
