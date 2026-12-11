"use client";

import { AlertCircle, Ban, CheckCircle2, LoaderCircle, MapPinPlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  getActiveRouteLeg,
  getCurrentStop,
  getRouteLegToStop,
  getTripRouteLegs,
  getTripProgress,
  shouldSuggestArrival,
} from "@/domain/trip/trip-state";
import { remainingActiveLegGeometry, routeGeometryAfterLeg } from "@/domain/trip/navigation/active-leg";
import type { TripStop } from "@/domain/trip/types";
import { OPTIMIZATION_DESTINATION_LIMITS } from "@/domain/route/route.constants";
import { getGeolocationMessage, isLiveTripPosition } from "../services/geolocation-state";
import { useActiveTrip } from "../hooks/use-active-trip";
import { useTripGeolocation } from "../hooks/use-trip-geolocation";
import { useRouteTracking } from "../hooks/use-route-tracking";
import { AddTripStopPanel } from "./add-trip-stop-panel";
import { CurrentStopCard } from "./current-stop-card";
import { TripHeader } from "./trip-header";
import { TripMap } from "./trip-map";
import { TripStopsList } from "./trip-stops-list";
import { TripSummary } from "./trip-summary";
import { NavigationGuidance } from "./navigation-guidance";
import { DriverStopPanel } from "./driver-stop-panel";
import { TripStopPreviewCard } from "./trip-stop-preview-card";
import { OfflineReadiness } from "@/presentation/offline-maps/offline-readiness";
import { useOfflineMaps } from "@/presentation/offline-maps/offline-maps-provider";
import { useLaneGuidance } from "../hooks/use-lane-guidance";
import { useTripWakeLock } from "../hooks/use-trip-wake-lock";
import {
  ConfirmationDialog,
  useConfirmationDialog,
} from "@/presentation/shared/confirmation-dialog";

export function TripPage() {
  const router = useRouter();
  const active = useActiveTrip();
  const confirmation = useConfirmationDialog();
  const offlineMaps = useOfflineMaps();
  const [showAddStop, setShowAddStop] = useState(false);
  const [editingStop, setEditingStop] = useState<TripStop | null>(null);
  const [driverView, setDriverView] = useState(true);
  const geolocationStatus = useTripGeolocation(
    active.trip?.status === "in-progress",
    active.setRuntimePosition,
  );
  const locationIsLive = isLiveTripPosition(geolocationStatus, active.trip?.currentLocation);
  const tracking = useRouteTracking(active.trip, locationIsLive);
  const laneGuidance = useLaneGuidance(active.trip, tracking);
  useTripWakeLock(active.trip?.status === "in-progress");
  const setNavigationState = active.setNavigationState;

  useEffect(() => {
    setNavigationState(tracking);
  }, [setNavigationState, tracking]);

  if (active.uiState === "loading") {
    return <main className="trip-loading-page"><LoaderCircle className="spin" /> Восстанавливаем поездку…</main>;
  }
  if (!active.trip) {
    return (
      <main className="trip-loading-page trip-missing-page">
        <AlertCircle />
        <h1>Активная поездка не найдена</h1>
        <p>{active.error}</p>
        <button type="button" onClick={() => router.replace("/")}>Вернуться к планированию</button>
      </main>
    );
  }
  if (active.trip.status === "completed") return <TripSummary trip={active.trip} />;

  const trip = active.trip;
  const progress = getTripProgress(trip);
  const currentStop = getCurrentStop(trip);
  const cameraMode = trip.cameraMode ?? "follow-gps";
  const selectedStop = trip.stops.find((stop) => stop.id === trip.selectedStopId) ?? currentStop;
  const activeLeg = getActiveRouteLeg(trip);
  const futureLegGeometry = routeGeometryAfterLeg(getTripRouteLegs(trip), activeLeg?.id);
  const focusedLeg = selectedStop && trip.selectedStopId
    ? getRouteLegToStop(trip, selectedStop.id) ?? activeLeg
    : activeLeg;
  const activeLegGeometry = remainingActiveLegGeometry(
    focusedLeg,
    trip.currentLocation,
    locationIsLive,
  );
  const preferredArchiveId = offlineMaps.metadata.find((entry) => (
    entry.routeId === trip.id
    && entry.routeRevision === (trip.routeMapRevision ?? "route-0")
    && entry.toStopId === focusedLeg?.toStopId
    && entry.status === "installed"
  ))?.regionId;
  const livePosition = locationIsLive ? trip.currentLocation : undefined;
  const arrivalSuggested = shouldSuggestArrival(trip, undefined, livePosition ?? null);
  const gpsMessage = getGeolocationMessage(geolocationStatus, Boolean(trip.currentLocation));
  const busy = active.uiState === "rerouting"
    || active.uiState === "adding-stop"
    || active.uiState === "completing"
    || active.readOnly;
  const maximumStops = OPTIMIZATION_DESTINATION_LIMITS[trip.optimizationMode];
  const finish = async () => {
    if (progress.remaining > 0 && !await confirmation.request({
      title: "Завершить поездку раньше?",
      description: `Останется ${progress.remaining} необработанных остановок. Текущая поездка будет завершена.`,
      confirmLabel: "Завершить поездку",
      cancelLabel: "Продолжить поездку",
    })) return;
    await active.completeTrip();
  };

  const cancel = async () => {
    if (!await confirmation.request({
      title: "Отменить активную поездку?",
      description: "Прогресс будет удалён с этого устройства, и эту поездку нельзя будет продолжить.",
      confirmLabel: "Отменить поездку",
      cancelLabel: "Продолжить поездку",
    })) return;
    await active.cancelActiveTrip();
    router.replace("/");
  };

  return (
    <main className={`trip-page${driverView ? " driver-view" : ""}`}>
      <TripHeader progress={progress} />
      <div className="trip-workspace">
        <section className="trip-map-column">
          <TripMap
            stops={trip.stops}
            geometry={trip.remainingGeometry}
            overviewGeometry={trip.routeGeometry?.length ? trip.routeGeometry : trip.remainingGeometry}
            activeLegGeometry={activeLegGeometry}
            futureLegGeometry={futureLegGeometry}
            currentLocation={trip.currentLocation}
            tracking={tracking}
            targetStop={cameraMode === "next-leg" && trip.selectedStopId ? selectedStop : currentStop}
            selectedStop={selectedStop}
            locationIsLive={locationIsLive}
            cameraMode={cameraMode}
            onCameraModeChange={active.setCameraMode}
            onSelectStop={(stopId) => active.setCameraMode("stop-detail", stopId)}
            preferredArchiveId={preferredArchiveId}
            driverView={driverView}
            onToggleDriverView={() => setDriverView((value) => !value)}
            guidance={
              <NavigationGuidance
                tracking={tracking}
                stop={currentStop}
                geolocationStatus={geolocationStatus}
                busy={busy}
                onReroute={() => void active.reroute()}
                laneGuidance={laneGuidance}
              />
            }
          >
            {!driverView && gpsMessage && <p className={`trip-gps-status ${geolocationStatus}`}><span />{gpsMessage}</p>}
            {driverView && cameraMode !== "stop-detail" && (
              <DriverStopPanel
                stop={currentStop}
                stopCount={trip.stops.length}
                tracking={tracking}
                locationIsLive={locationIsLive}
                arrivalSuggested={arrivalSuggested}
                busy={busy}
                onComplete={active.completeCurrent}
                onSkip={active.skipCurrent}
                onShowControls={() => setDriverView(false)}
                onShowDetails={() => currentStop && active.setCameraMode("stop-detail", currentStop.id)}
              />
            )}
            {driverView && cameraMode === "stop-detail" && selectedStop && (
              <TripStopPreviewCard
                stop={selectedStop}
                leg={focusedLeg}
                current={selectedStop.id === currentStop?.id}
                onShowLeg={() => active.setCameraMode("next-leg", selectedStop.id)}
              />
            )}
          </TripMap>
        </section>
        <aside className="trip-control-column">
          {active.error && (
            <div className="trip-message error" role="alert"><AlertCircle size={18} />{active.error}</div>
          )}
          {active.storageWarning && (
            <div className="trip-message error" role="alert"><AlertCircle size={18} />{active.storageWarning}</div>
          )}
          {active.tabConflict && (
            <div className="trip-message error trip-tab-conflict" role="alert">
              <AlertCircle size={18} />
              <span>Эта поездка уже открыта в другой вкладке. Здесь включён режим просмотра.</span>
              <button type="button" onClick={() => void active.takeControl()}>Сделать эту вкладку основной</button>
            </div>
          )}
          {active.notice && (
            <div className="trip-message success" role="status">
              <CheckCircle2 size={18} />{active.notice}
              <button type="button" onClick={active.clearNotice}><X size={15} /></button>
            </div>
          )}
          <CurrentStopCard
            trip={trip}
            stop={currentStop}
            currentLocation={livePosition}
            busy={busy}
            onComplete={active.completeCurrent}
            onSkip={active.skipCurrent}
            onReroute={() => void active.reroute()}
            onShowDetails={() => currentStop && active.setCameraMode("stop-detail", currentStop.id)}
          />
          <div className="trip-progress-stats" aria-label="Прогресс поездки">
            <span><strong>{progress.completed}</strong><small>Посещено</small></span>
            <span><strong>{progress.remaining}</strong><small>Осталось</small></span>
            <span><strong>{progress.skipped}</strong><small>Пропущено</small></span>
          </div>
          <OfflineReadiness
            compact
            routeId={trip.id}
            routeRevision={trip.routeMapRevision ?? "route-0"}
            geometry={trip.routeGeometry?.length ? trip.routeGeometry : trip.remainingGeometry}
            stops={[...trip.stops]
              .filter((stop) => trip.rebuildCount === 0 || stop.status === "current" || stop.status === "pending")
              .sort((left, right) => left.originalSequence - right.originalSequence)
              .map((stop) => ({ id: stop.id, coordinates: stop.coordinates }))}
            stopCount={trip.stops.length}
            instructionsSaved={Boolean(trip.remainingNavigationSteps?.length)}
          />
          <button
            type="button"
            className="add-trip-stop-button"
            disabled={busy || trip.stops.length >= maximumStops}
            onClick={() => {
              setEditingStop(null);
              setShowAddStop(true);
            }}
          >
            <MapPinPlus size={19} /> Добавить остановку
          </button>
          {showAddStop && (
            <AddTripStopPanel
              open
              editingStop={editingStop}
              busy={busy}
              onClose={() => {
                setShowAddStop(false);
                setEditingStop(null);
              }}
              onAdd={active.addStop}
              onUpdate={active.updateStop}
            />
          )}
          <TripStopsList
            stops={trip.stops}
            onEdit={(stop) => {
              setEditingStop(stop);
              setShowAddStop(true);
            }}
            onSkip={active.skipPending}
            onRemove={active.removeStop}
            onPreview={(stopId) => active.setCameraMode("stop-detail", stopId)}
          />
          <div className="trip-finish-actions">
            <button type="button" className="finish-trip-button" disabled={busy} onClick={() => void finish()}>
              {active.uiState === "completing" ? <LoaderCircle className="spin" size={19} /> : <CheckCircle2 size={19} />}
              {active.uiState === "completing"
                ? "Завершаем поездку…"
                : progress.remaining ? "Завершить поездку раньше" : "Завершить поездку"}
            </button>
            <button type="button" className="cancel-trip-button" onClick={() => void cancel()}>
              <Ban size={17} /> Отменить поездку
            </button>
          </div>
        </aside>
      </div>
      {active.undoMessage && (
        <div className="trip-undo" role="status">
          <span>{active.undoMessage}</span>
          <button type="button" onClick={active.undo}>Отменить</button>
        </div>
      )}
      <ConfirmationDialog controller={confirmation} />
    </main>
  );
}
