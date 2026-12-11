"use client";

import { useEffect, useMemo, useState } from "react";
import type { AddressSuggestion } from "@/application/models/geocoding.models";
import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import type { SavedRoute, SavedRoutePoint } from "@/application/models/saved-route.models";
import type { GeocodedImportRow } from "../import.types";
import {
  MIN_DESTINATION_COUNT,
  OPTIMIZATION_DESTINATION_LIMITS,
} from "@/domain/route/route.constants";
import { validateRouteConstraints } from "@/domain/route/constraints";
import type { OptimizationMode, RouteObjective } from "@/domain/route/optimization/types";
import { isValidTimeWindow } from "@/domain/route/schedule";
import type { PrecedenceConstraint, RouteStopOptions } from "@/domain/route/stop.types";
import type { GeoPoint, RouteMode } from "@/domain/route/route.types";
import { createClientId } from "@/shared/ids/client-id";
import type { RouteFormPoint } from "../route-planner.types";
import {
  requestOptimizedRoute,
  reverseGeocode,
  toRoutePlannerErrorMessage,
} from "../services/route-planner-api";
import {
  plannerSnapshotRepository,
} from "@/infrastructure/persistence/indexed-db-planner.repository";
import {
  cloneSavedRoute,
  prepareSavedRouteForRepeat,
} from "../services/route-history-storage";
import { routeHistoryRepository } from "@/infrastructure/persistence/indexed-db-route-history.repository";

function createEmptyPoint(id: string): RouteFormPoint {
  return {
    id,
    inputValue: "",
    displayName: "",
    coordinates: null,
    metadata: {},
    priority: "normal",
    orderConstraint: "none",
    serviceDurationMinutes: 0,
  };
}

function selectAddress(point: RouteFormPoint, address: AddressSuggestion): RouteFormPoint {
  return {
    ...point,
    inputValue: address.displayName,
    displayName: address.displayName,
    originalAddress: address.originalAddress ?? address.displayName,
    coordinates: { lat: address.lat, lon: address.lon },
  };
}

export function useRoutePlanner() {
  const [start, setStart] = useState<RouteFormPoint>(() => createEmptyPoint("start"));
  const [stops, setStops] = useState<RouteFormPoint[]>(() => [
    createEmptyPoint("initial-stop-1"),
    createEmptyPoint("initial-stop-2"),
  ]);
  const [routeMode, setRouteMode] = useState<RouteMode>("free-finish");
  const [optimizationMode, setOptimizationMode] = useState<OptimizationMode>("balanced");
  const [objective, setObjective] = useState<RouteObjective>("balanced");
  const [plannedStartAt, setPlannedStartAt] = useState<string | undefined>();
  const [precedence, setPrecedence] = useState<PrecedenceConstraint[]>([]);
  const [locating, setLocating] = useState(false);
  const [addingMapPoint, setAddingMapPoint] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [persistenceReady, setPersistenceReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RoutePlanningResult | null>(null);
  const [sessionVersion, setSessionVersion] = useState(0);

  const allPoints = useMemo(() => [start, ...stops], [start, stops]);
  const isComplete = allPoints.every((point) => point.coordinates !== null);
  const maximumDestinations = OPTIMIZATION_DESTINATION_LIMITS[optimizationMode];

  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(() => {
      void plannerSnapshotRepository.get().then((snapshot) => {
        if (!active) return;
      if (snapshot) {
        setStart(snapshot.start);
        setStops(snapshot.stops);
        setRouteMode(snapshot.routeMode);
        setOptimizationMode(snapshot.optimizationMode);
        setObjective(snapshot.objective ?? "balanced");
        setPlannedStartAt(snapshot.plannedStartAt);
        setPrecedence(snapshot.precedence ?? []);
        setResult(snapshot.result);
      }
      setPersistenceReady(true);
      }).catch(() => setPersistenceReady(true));
    }, 0);
    return () => { active = false; window.clearTimeout(timeout); };
  }, []);

  useEffect(() => {
    if (!persistenceReady) return;
    const timeout = window.setTimeout(() => {
      void plannerSnapshotRepository.save({
        version: 1,
        savedAt: Date.now(),
        start,
        stops,
        routeMode,
        optimizationMode,
        objective,
        plannedStartAt,
        precedence,
        result,
      }).catch((storageError: unknown) => {
        console.warn(JSON.stringify({ event: "planner_snapshot_save_failed", message: String(storageError) }));
      });
    }, 200);
    return () => window.clearTimeout(timeout);
  }, [objective, optimizationMode, persistenceReady, plannedStartAt, precedence, result, routeMode, start, stops]);

  useEffect(() => {
    if (!persistenceReady || !result || !start.coordinates || stops.some((point) => !point.coordinates)) return;
    const now = new Date().toISOString();
    const toSavedPoint = (point: RouteFormPoint): SavedRoutePoint => ({
      id: point.id,
      inputValue: point.inputValue,
      displayName: point.displayName,
      originalAddress: point.originalAddress,
      coordinates: point.coordinates!,
      metadata: point.metadata,
      priority: point.priority,
      orderConstraint: point.orderConstraint,
      fixedPosition: point.fixedPosition,
      timeWindow: point.timeWindow,
      serviceDurationMinutes: point.serviceDurationMinutes,
    });
    void routeHistoryRepository.save({
      id: createClientId("route"),
      createdAt: now,
      updatedAt: now,
      routeMode,
      optimizationMode,
      objective,
      start: toSavedPoint(start),
      points: stops.map(toSavedPoint),
      precedence,
      plannedStartAt,
      selectedOrder: result.optimized.orderedPointIndexes.map((pointIndex) => pointIndex === 0 ? start.id : stops[pointIndex - 1]?.id).filter(Boolean) as string[],
      result,
    }).catch((storageError: unknown) => {
      console.warn(JSON.stringify({ event: "route_history_save_failed", message: String(storageError) }));
    });
  }, [objective, optimizationMode, persistenceReady, plannedStartAt, precedence, result, routeMode, start, stops]);

  const clearOutput = () => {
    setResult(null);
    setError(null);
  };

  const updateStop = (id: string, update: (point: RouteFormPoint) => RouteFormPoint) => {
    setStops((current) => current.map((point) => point.id === id ? update(point) : point));
    clearOutput();
  };

  const setStartQuery = (value: string) => {
    setStart((point) => ({ ...point, inputValue: value, displayName: value, originalAddress: undefined, coordinates: null }));
    clearOutput();
  };

  const chooseStart = (address: AddressSuggestion) => {
    setStart((point) => selectAddress(point, address));
    clearOutput();
  };

  const setStopQuery = (id: string, value: string) => {
    updateStop(id, (point) => ({ ...point, inputValue: value, displayName: value, originalAddress: undefined, coordinates: null }));
  };

  const chooseStop = (id: string, address: AddressSuggestion) => {
    updateStop(id, (point) => selectAddress(point, address));
  };

  const updateStopOptions = (id: string, values: Partial<RouteFormPoint>) => {
    updateStop(id, (point) => ({ ...point, ...values, id: point.id }));
  };

  const addStop = () => {
    if (stops.length >= maximumDestinations) return;
    setStops((current) => [...current, createEmptyPoint(createClientId("stop"))]);
    clearOutput();
  };

  const addStopFromMap = async (coordinates: GeoPoint): Promise<boolean> => {
    if (stops.length >= maximumDestinations) {
      setError(`Для этого качества можно добавить не более ${maximumDestinations} адресов.`);
      return false;
    }

    setAddingMapPoint(true);
    clearOutput();
    let displayName = `Точка на карте (${coordinates.lat.toFixed(5)}, ${coordinates.lon.toFixed(5)})`;
    try {
      const address = await reverseGeocode(coordinates);
      if (address?.displayName) displayName = address.displayName;
    } catch {
      // Coordinates are sufficient when an address cannot be resolved.
    } finally {
      setAddingMapPoint(false);
    }

    const point: RouteFormPoint = {
      id: createClientId("map-stop"),
      inputValue: displayName,
      displayName,
      originalAddress: displayName,
      coordinates,
    };
    setStops((current) => current.length < maximumDestinations ? [...current, point] : current);
    return true;
  };

  const removeStop = (id: string) => {
    if (stops.length <= MIN_DESTINATION_COUNT) return;
    setStops((current) => current.filter((point) => point.id !== id));
    clearOutput();
  };

  const changeMode = (nextMode: RouteMode) => {
    setRouteMode(nextMode);
    clearOutput();
  };

  const changeOptimizationMode = (nextMode: OptimizationMode) => {
    const nextMaximum = OPTIMIZATION_DESTINATION_LIMITS[nextMode];
    if (stops.length > nextMaximum) {
      setError(`Для этого качества оставьте не более ${nextMaximum} адресов.`);
      return;
    }
    setOptimizationMode(nextMode);
    clearOutput();
  };

  const changeObjective = (nextObjective: RouteObjective) => {
    setObjective(nextObjective);
    clearOutput();
  };

  const changePlannedStartAt = (value?: string) => {
    setPlannedStartAt(value);
    clearOutput();
  };

  const changePrecedence = (rules: PrecedenceConstraint[]) => {
    setPrecedence(rules);
    clearOutput();
  };

  const appendImportedStops = (rows: readonly GeocodedImportRow[]): boolean => {
    const selected = rows.filter((row) => row.included && row.selectedSuggestion);
    const existing = stops.filter((point) => point.coordinates || point.inputValue.trim());
    if (existing.length + selected.length > maximumDestinations) {
      setError(`Загружено ${selected.length} адресов. В текущий маршрут можно добавить максимум ${maximumDestinations}. Выберите нужные строки.`);
      return false;
    }
    const imported = selected.map((row) => {
      const suggestion = row.selectedSuggestion!;
      return {
        id: createClientId("import-stop"),
        inputValue: suggestion.displayName,
        displayName: suggestion.displayName,
        originalAddress: suggestion.originalAddress ?? suggestion.displayName,
        coordinates: { lat: suggestion.lat, lon: suggestion.lon },
        metadata: row.metadata,
        priority: row.priority,
        orderConstraint: "none" as const,
        timeWindow: row.timeWindow,
        serviceDurationMinutes: row.serviceDurationMinutes,
      } satisfies RouteFormPoint;
    });
    const next = [...existing, ...imported];
    while (next.length < MIN_DESTINATION_COUNT) next.push(createEmptyPoint(createClientId("stop")));
    setStops(next);
    clearOutput();
    return true;
  };

  const locateUser = () => {
    if (!navigator.geolocation) {
      setError("Ваш браузер не поддерживает определение местоположения.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const coordinates = { lat: coords.latitude, lon: coords.longitude };
      let displayName = "Мое местоположение";
      try {
        const address = await reverseGeocode(coordinates);
        if (address?.displayName) displayName = address.displayName;
      } catch {
        // Coordinates remain valid when reverse geocoding is unavailable.
      }
      setStart((point) => ({ ...point, inputValue: displayName, displayName, originalAddress: displayName, coordinates }));
      clearOutput();
      setLocating(false);
    }, () => {
      setError("Не удалось получить ваше местоположение. Проверьте разрешение браузера.");
      setLocating(false);
    }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
  };

  const optimize = async () => {
    if (!isComplete) {
      setError("Выберите старт и все адреса из выпадающих подсказок.");
      return;
    }
    const routeStopOptions: RouteStopOptions[] = stops.map((point, index) => ({
      id: point.id,
      pointIndex: index + 1,
      metadata: point.metadata,
      priority: point.priority ?? "normal",
      orderConstraint: point.orderConstraint ?? "none",
      fixedPosition: point.fixedPosition,
      timeWindow: point.timeWindow,
      serviceDurationMinutes: point.serviceDurationMinutes ?? 0,
    }));
    const validation = validateRouteConstraints(
      { stops: routeStopOptions, precedence },
      stops.length,
      routeMode,
    );
    if (!validation.valid) {
      setError(validation.errors[0]);
      return;
    }
    const invalidWindow = routeStopOptions.find((stop) => stop.timeWindow && !isValidTimeWindow(stop.timeWindow));
    if (invalidWindow) {
      setError("Проверьте временное окно: начало должно быть раньше окончания, оба значения обязательны.");
      return;
    }
    if (routeStopOptions.some((stop) => stop.timeWindow) && !plannedStartAt) {
      setError("Для временных окон укажите планируемое время начала маршрута.");
      return;
    }
    setOptimizing(true);
    setError(null);
    try {
      const startCoordinates = start.coordinates;
      const destinationCoordinates = stops.flatMap((point) => point.coordinates ? [point.coordinates] : []);
      if (!startCoordinates || destinationCoordinates.length !== stops.length) {
        throw new Error("Выберите все адреса из выпадающих подсказок.");
      }
      const finalResult = await requestOptimizedRoute(
        startCoordinates,
        destinationCoordinates,
        routeMode,
        optimizationMode,
        objective,
        routeStopOptions,
        precedence,
        plannedStartAt,
      );
      setResult(finalResult);
    } catch (requestError) {
      setResult(null);
      setError(toRoutePlannerErrorMessage(requestError));
    } finally {
      setOptimizing(false);
    }
  };

  const selectVariant = (variantId: string) => {
    setResult((current) => {
      const variant = current?.variants?.find((item) => item.id === variantId);
      if (!current || !variant) return current;
      setObjective(variant.objective);
      return {
        ...current,
        objective: variant.objective,
        activeVariantId: variant.id,
        optimized: variant.optimized,
        optimizedGeometry: variant.geometry,
      };
    });
  };

  const restoreSavedRoute = (saved: SavedRoute, options: { keepResult?: boolean; duplicate?: boolean } = {}) => {
    const route = options.duplicate
      ? cloneSavedRoute(saved, createClientId)
      : options.keepResult
        ? structuredClone(saved)
        : prepareSavedRouteForRepeat(saved);
    const toFormPoint = (point: SavedRoutePoint): RouteFormPoint => ({
      ...point,
      coordinates: point.coordinates,
    });
    setStart(toFormPoint(route.start));
    setStops(route.points.map(toFormPoint));
    setRouteMode(route.routeMode);
    setOptimizationMode(route.optimizationMode);
    setObjective(route.objective);
    setPlannedStartAt(route.plannedStartAt);
    setPrecedence(route.precedence);
    setResult(options.keepResult ? route.result ?? null : null);
    setError(null);
    setSessionVersion((current) => current + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const resetPlanner = () => {
    void plannerSnapshotRepository.clear();
    setStart(createEmptyPoint("start"));
    setStops([
      createEmptyPoint("initial-stop-1"),
      createEmptyPoint("initial-stop-2"),
    ]);
    setRouteMode("free-finish");
    setOptimizationMode("balanced");
    setObjective("balanced");
    setPlannedStartAt(undefined);
    setPrecedence([]);
    setLocating(false);
    setAddingMapPoint(false);
    setOptimizing(false);
    setError(null);
    setResult(null);
    setSessionVersion((current) => current + 1);
  };

  return {
    start,
    stops,
    allPoints,
    routeMode,
    optimizationMode,
    objective,
    plannedStartAt,
    precedence,
    maximumDestinations,
    locating,
    addingMapPoint,
    optimizing,
    error,
    result,
    sessionVersion,
    isComplete,
    setStartQuery,
    chooseStart,
    setStopQuery,
    chooseStop,
    updateStopOptions,
    addStop,
    addStopFromMap,
    removeStop,
    changeMode,
    changeOptimizationMode,
    changeObjective,
    changePlannedStartAt,
    changePrecedence,
    appendImportedStops,
    locateUser,
    optimize,
    selectVariant,
    restoreSavedRoute,
    resetPlanner,
  };
}
