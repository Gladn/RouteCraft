"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AddressSuggestion } from "@/application/models/geocoding.models";
import {
  addTripStop,
  cancelTrip,
  completeCurrentStop,
  finishTrip,
  removePendingTripStop,
  skipCurrentStop,
  skipPendingStop,
  undoLastStopAction,
  updatePendingTripStop,
  updateTripLocation,
  updateTripCameraState,
} from "@/domain/trip/trip-state";
import type { RouteCameraMode } from "@/domain/trip/types";
import type { RouteTrackingState } from "@/domain/trip/navigation/route-tracker";
import type { ActiveTrip, DriverPosition } from "@/domain/trip/types";
import {
  activeTripRepository,
  CriticalPersistenceError,
  TripRevisionConflictError,
} from "@/infrastructure/persistence/indexed-db-trip.repository";
import { createActiveTripTabCoordinator } from "@/infrastructure/persistence/active-trip-tab-coordinator";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import { createClientId } from "@/shared/ids/client-id";
import { formatDuration } from "@/shared/formatters/route-formatters";
import { toRoutePlannerErrorMessage } from "@/presentation/route-planner/services/route-planner-api";
import {
  refreshRemainingTripGeometry,
  rerouteRemainingTrip,
} from "../services/trip-rerouting";
import { useConnectionStatus } from "@/presentation/connectivity/connection-provider";
import { applyNavigationTrackingState } from "../services/trip-navigation-persistence";

export type TripUiState = "loading" | "active" | "rerouting" | "adding-stop" | "completing" | "completed" | "error";

export function useActiveTrip() {
  const connection = useConnectionStatus();
  const [trip, setTrip] = useState<ActiveTrip | null>(null);
  const [uiState, setUiState] = useState<TripUiState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [undoMessage, setUndoMessage] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [tabConflict, setTabConflict] = useState(false);
  const tripRef = useRef<ActiveTrip | null>(null);
  const navigationRefreshAttempted = useRef(new Set<string>());
  const rerouteController = useRef<AbortController | null>(null);
  const lastGpsPersistedAt = useRef(0);
  const completionPending = useRef(false);
  const readOnlyRef = useRef(false);
  const coordinatorRef = useRef<ReturnType<typeof createActiveTripTabCoordinator>>(null);
  const persistenceQueue = useRef<Promise<void>>(Promise.resolve());

  const handlePersistenceFailure = useCallback((storageError: unknown) => {
    const message = storageError instanceof CriticalPersistenceError
      ? storageError.message
      : "Не удалось безопасно сохранить прогресс поездки. Не закрывайте страницу.";
    setStorageWarning(message);
  }, []);

  const persistTrip = useCallback((value: ActiveTrip): Promise<boolean> => {
    const operation = persistenceQueue.current.then(async () => {
      await activeTripRepository.saveTrip(value);
      coordinatorRef.current?.announce("trip-updated", value.id, value.revision);
      setStorageWarning(null);
      return true;
    }).catch((persistenceError: unknown) => {
      if (persistenceError instanceof TripRevisionConflictError) {
        readOnlyRef.current = true;
        setTabConflict(true);
        setStorageWarning("Эта поездка уже изменена в другой вкладке. Текущая вкладка переведена в режим просмотра.");
        return false;
      }
      handlePersistenceFailure(persistenceError);
      return false;
    });
    persistenceQueue.current = operation.then(() => undefined);
    return operation;
  }, [handlePersistenceFailure]);

  useEffect(() => {
    const coordinator = createActiveTripTabCoordinator();
    coordinatorRef.current = coordinator;
    const unsubscribe = coordinator?.subscribe((message) => {
      const current = tripRef.current;
      if (!current || message.tripId !== current.id) return;
      if (message.type === "primary-claimed" || message.revision >= current.revision) {
        readOnlyRef.current = true;
        setTabConflict(true);
      }
    });
    return () => {
      unsubscribe?.();
      coordinator?.close();
      coordinatorRef.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void activeTripRepository.getActiveTrip().then((storedTrip) => {
      if (!active) return;
      tripRef.current = storedTrip;
      setTrip(storedTrip);
      setUiState(storedTrip ? "active" : "error");
      if (storedTrip) trackClientEvent("trip_restored", { tripId: storedTrip.id, stopCount: storedTrip.stops.length });
      if (storedTrip) coordinatorRef.current?.announce("trip-opened", storedTrip.id, storedTrip.revision);
      if (!storedTrip) setError("Активная поездка не найдена. Постройте маршрут и начните поездку заново.");
    }).catch((storageError: unknown) => {
      if (!active) return;
      setUiState("error");
      setStorageWarning(storageError instanceof Error ? storageError.message : "Не удалось восстановить сохранённую поездку.");
      setError("Не удалось восстановить активную поездку из локального хранилища.");
    });
    return () => { active = false; rerouteController.current?.abort(); };
  }, []);

  useEffect(() => {
    if (!undoMessage) return;
    const timeout = window.setTimeout(() => setUndoMessage(null), 5_000);
    return () => window.clearTimeout(timeout);
  }, [undoMessage]);

  const commit = useCallback((nextTrip: ActiveTrip) => {
    if (readOnlyRef.current) {
      setNotice("Поездка открыта только для просмотра. Сделайте эту вкладку основной, чтобы изменить прогресс.");
      return;
    }
    const latestLocation = tripRef.current?.currentLocation;
    const latestNavigationState = tripRef.current?.navigationState;
    const committedTrip = {
      ...nextTrip,
      revision: Math.max(nextTrip.revision, tripRef.current?.revision ?? 0) + 1,
      currentLocation: latestLocation ?? nextTrip.currentLocation,
      navigationState: latestNavigationState ?? nextTrip.navigationState,
    };
    tripRef.current = committedTrip;
    setTrip(committedTrip);
    persistTrip(committedTrip);
  }, [persistTrip]);

  const setRuntimePosition = useCallback((position: DriverPosition) => {
    if (completionPending.current) return;
    setTrip((current) => {
      const next = current ? updateTripLocation(current, position) : current;
      tripRef.current = next;
      if (next && !readOnlyRef.current && Date.now() - lastGpsPersistedAt.current >= 5_000) {
        lastGpsPersistedAt.current = Date.now();
        const persisted = { ...next, revision: next.revision + 1 };
        tripRef.current = persisted;
        persistTrip(persisted);
        return persisted;
      }
      return next;
    });
  }, [persistTrip]);

  const setNavigationState = useCallback((tracking: RouteTrackingState | null) => {
    if (!tracking || completionPending.current) return;
    const current = tripRef.current;
    if (!current) return;
    const transition = applyNavigationTrackingState(current, tracking);
    let next = transition.trip;
    if (transition.shouldPersist && !readOnlyRef.current) {
      next = { ...next, revision: current.revision + 1 };
      if (transition.transition === "off-route") {
        trackClientEvent("off_route_detected", { tripId: current.id });
      } else {
        trackClientEvent("route_rejoined", { tripId: current.id });
      }
      persistTrip(next);
    }
    tripRef.current = next;
    setTrip(next);
  }, [persistTrip]);

  const takeControl = useCallback(async () => {
    const latest = await activeTripRepository.getActiveTrip();
    if (!latest) return;
    tripRef.current = latest;
    setTrip(latest);
    readOnlyRef.current = false;
    setTabConflict(false);
    setStorageWarning(null);
    coordinatorRef.current?.announce("primary-claimed", latest.id, latest.revision);
  }, []);

  const refreshGeometry = useCallback((baseTrip: ActiveTrip) => {
    void refreshRemainingTripGeometry(baseTrip).then((refreshed) => {
      const latest = tripRef.current;
      if (
        latest?.updatedAt === baseTrip.updatedAt
        && latest.currentStopId === baseTrip.currentStopId
      ) {
        commit(refreshed);
      }
    }).catch(() => {
      // Stop state is more important than a temporary geometry refresh failure.
    });
  }, [commit]);

  const mutationAllowed = () => {
    if (!readOnlyRef.current) return true;
    setNotice("Эта вкладка работает только для просмотра. Сделайте её основной, чтобы изменить поездку.");
    return false;
  };

  useEffect(() => {
    if (
      !trip
      || !trip.remainingGeometry.length
      || trip.remainingNavigationSteps?.length
      || navigationRefreshAttempted.current.has(trip.id)
    ) return;
    navigationRefreshAttempted.current.add(trip.id);
    refreshGeometry(trip);
  }, [refreshGeometry, trip]);

  const completeCurrent = () => {
    if (!trip || !mutationAllowed()) return;
    const next = completeCurrentStop(trip);
    if (next === trip) return;
    commit(next);
    trackClientEvent("stop_completed", { tripId: trip.id, stopId: trip.currentStopId });
    if (next.currentStopId !== trip.currentStopId) trackClientEvent("route_next_stop_changed", { tripId: trip.id });
    setUndoMessage("Остановка отмечена посещенной.");
    setError(null);
  };

  const skipCurrent = () => {
    if (!trip || !mutationAllowed()) return;
    const next = skipCurrentStop(trip);
    if (next === trip) return;
    commit(next);
    trackClientEvent("stop_skipped", { tripId: trip.id, stopId: trip.currentStopId });
    if (next.currentStopId !== trip.currentStopId) trackClientEvent("route_next_stop_changed", { tripId: trip.id });
    setUndoMessage("Остановка пропущена.");
    setError(null);
  };

  const skipPending = (stopId: string) => {
    if (!trip || !mutationAllowed()) return;
    const next = skipPendingStop(trip, stopId);
    if (next === trip) return;
    commit(next);
    trackClientEvent("stop_skipped", { tripId: trip.id, stopId });
    refreshGeometry(next);
    setUndoMessage("Остановка пропущена.");
  };

  const undo = () => {
    if (!trip || !mutationAllowed()) return;
    const next = undoLastStopAction(trip);
    if (next === trip) return;
    commit(next);
    refreshGeometry(next);
    setUndoMessage(null);
    setNotice("Последнее действие отменено.");
  };

  const reroute = async (baseTrip = trip) => {
    if (!baseTrip || !mutationAllowed()) return;
    if (connection.state !== "online") {
      setUiState("active");
      setError(null);
      setNotice("Сейчас нет стабильного подключения. Продолжайте к следующей точке — точное перестроение станет доступно после восстановления сети.");
      trackClientEvent("trip_reroute_deferred_offline", { tripId: baseTrip.id, connection: connection.state });
      return;
    }
    rerouteController.current?.abort();
    const controller = new AbortController();
    rerouteController.current = controller;
    setUiState("rerouting");
    setError(null);
    setNotice(null);
    trackClientEvent("trip_reroute_requested", { tripId: baseTrip.id, remainingStops: baseTrip.stops.filter((stop) => stop.status === "current" || stop.status === "pending").length });
    try {
      const result = await rerouteRemainingTrip(baseTrip, controller.signal);
      const latest = tripRef.current;
      if (
        controller.signal.aborted
        || !latest
        || latest.id !== baseTrip.id
        || latest.updatedAt !== baseTrip.updatedAt
        || latest.currentStopId !== baseTrip.currentStopId
      ) return;
      if (!result.changed) {
        setNotice("Все остановки уже обработаны — перестраивать нечего.");
      } else {
        commit(result.trip);
        trackClientEvent("trip_reroute_completed", { tripId: baseTrip.id, savedSeconds: Math.round(result.savedSeconds) });
        setNotice(result.savedSeconds >= 60
          ? `Оставшийся маршрут перестроен. Новый порядок экономит примерно ${formatDuration(result.savedSeconds)}.`
          : "Оставшийся маршрут перестроен. Текущий порядок уже достаточно эффективен.");
      }
      setUiState("active");
    } catch (requestError) {
      if (controller.signal.aborted) return;
      setError(toRoutePlannerErrorMessage(requestError));
      setUiState("error");
    } finally {
      if (rerouteController.current === controller) rerouteController.current = null;
    }
  };

  const addStop = async (address: AddressSuggestion, shouldReroute: boolean) => {
    if (!trip || !mutationAllowed()) return;
    setUiState("adding-stop");
    const next = addTripStop(trip, {
      id: createClientId("trip-stop"),
      routePointId: address.id,
      displayName: address.displayName,
      originalAddress: address.originalAddress ?? address.displayName,
      coordinates: { lat: address.lat, lon: address.lon },
    });
    if (!shouldReroute) {
      try {
        commit(await refreshRemainingTripGeometry(next));
        setNotice("Остановка добавлена в конец оставшегося маршрута.");
      } catch {
        commit(next);
        setNotice("Остановка добавлена. Линию дороги можно обновить кнопкой перестроения.");
      }
      setUiState("active");
      return;
    }
    commit(next);
    await reroute(next);
  };

  const updateStop = async (stopId: string, address: AddressSuggestion, shouldReroute: boolean) => {
    if (!trip || !mutationAllowed()) return;
    setUiState("adding-stop");
    const next = updatePendingTripStop(trip, stopId, {
      displayName: address.displayName,
      originalAddress: address.originalAddress ?? address.displayName,
      coordinates: { lat: address.lat, lon: address.lon },
    });
    if (!shouldReroute) {
      try {
        commit(await refreshRemainingTripGeometry(next));
        setNotice("Остановка изменена.");
      } catch {
        commit(next);
        setNotice("Остановка изменена. Линию дороги можно обновить кнопкой перестроения.");
      }
      setUiState("active");
      return;
    }
    commit(next);
    await reroute(next);
  };

  const removeStop = (stopId: string) => {
    if (!trip || !mutationAllowed()) return;
    const next = removePendingTripStop(trip, stopId);
    if (next === trip) return;
    commit(next);
    refreshGeometry(next);
    setNotice("Остановка удалена из оставшегося маршрута.");
  };

  const completeTrip = async () => {
    if (!trip || !mutationAllowed()) return;
    completionPending.current = true;
    setUiState("completing");
    setStorageWarning(null);

    const current = tripRef.current ?? trip;
    const next = {
      ...finishTrip(current),
      revision: current.revision + 1,
    };
    const saved = await persistTrip(next);
    completionPending.current = false;

    if (!saved) {
      setUiState("active");
      return;
    }

    tripRef.current = next;
    setTrip(next);
    trackClientEvent("trip_completed", { tripId: next.id });
    setUiState("completed");
    setUndoMessage(null);
  };

  const cancelActiveTrip = async () => {
    if (!trip || !mutationAllowed()) return;
    const next = cancelTrip(trip);
    const revised = { ...next, revision: trip.revision + 1 };
    setTrip(revised);
    await activeTripRepository.saveTrip(revised);
    await activeTripRepository.deleteActiveTrip();
    trackClientEvent("trip_cancelled", { tripId: trip.id });
  };

  const setCameraMode = useCallback((cameraMode: RouteCameraMode, selectedStopId: string | null = null) => {
    const current = tripRef.current;
    if (!current || readOnlyRef.current) return;
    const next = updateTripCameraState(current, cameraMode, selectedStopId);
    if (next === current) return;
    commit(next);
    const event = cameraMode === "overview"
      ? "route_camera_overview_selected"
      : cameraMode === "next-leg"
        ? "route_camera_next_leg_selected"
        : cameraMode === "stop-detail"
          ? "route_camera_stop_detail_selected"
          : cameraMode === "manual"
            ? "route_camera_manual_selected"
            : null;
    if (event) trackClientEvent(event, { tripId: current.id });
    if (cameraMode === "stop-detail") trackClientEvent("route_stop_preview_opened", {
      tripId: current.id,
      future: selectedStopId !== current.currentStopId,
    });
  }, [commit]);

  return {
    trip,
    uiState,
    error,
    notice,
    undoMessage,
    storageWarning,
    tabConflict,
    readOnly: tabConflict,
    takeControl,
    setRuntimePosition,
    setNavigationState,
    setCameraMode,
    completeCurrent,
    skipCurrent,
    skipPending,
    undo,
    reroute,
    addStop,
    updateStop,
    removeStop,
    completeTrip,
    cancelActiveTrip,
    clearNotice: () => setNotice(null),
  };
}
