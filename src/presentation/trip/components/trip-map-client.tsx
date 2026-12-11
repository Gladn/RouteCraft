"use client";

import type { FeatureCollection, LineString, Point } from "geojson";
import maplibregl, { type LayerSpecification, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RouteTrackingState } from "@/domain/trip/navigation/route-tracker";
import { nextLegFocusCoordinates } from "@/domain/trip/navigation/active-leg";
import type { DriverPosition, RouteCameraMode, TripStop } from "@/domain/trip/types";
import { ensurePmTilesProtocol } from "@/infrastructure/offline-maps/pmtiles-archive-source";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import { emptyFeatureCollection, fitMapToCoordinates, setGeoJsonData } from "@/presentation/maps/maplibre-geojson";
import { resolveMapRenderingStatus } from "@/presentation/maps/map-rendering-status";
import {
  createRouteCraftMapStyle,
  isBasemapSourceError,
  isGlyphStyleAssetError,
  isOfflineStyleAssetError,
  isSpriteStyleAssetError,
  type RouteCraftMapMode,
  type RouteCraftMapTheme,
} from "@/presentation/maps/maplibre-style";
import { MapSourceStatus } from "@/presentation/maps/map-source-status";
import { STOP_DETAIL_ZOOM } from "@/presentation/maps/map-detail-levels";
import { missingCoreMapLayers, resolveMapTileSchema } from "@/presentation/maps/map-tile-schema";
import { plannerCameraOrientation } from "@/presentation/maps/planner-map-camera";
import { useOfflineMaps, type ResolvedMapArchive } from "@/presentation/offline-maps/offline-maps-provider";

const BASEMAP_SOURCE_ID = "routecraft-basemap";
const REMOTE_GLYPHS_URL = "https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf";

function lineCollection(coordinates: [number, number][]): FeatureCollection<LineString> {
  return coordinates.length > 1 ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } }] } : emptyFeatureCollection() as FeatureCollection<LineString>;
}

function addLayerBelowLabels(map: MapLibreMap, layer: LayerSpecification): void {
  if (map.getLayer(layer.id)) return;
  const firstLabel = map.getStyle().layers.find((candidate) => candidate.type === "symbol")?.id;
  map.addLayer(layer, firstLabel);
}

function tripRouteWidth(mode: RouteCraftMapMode, outline: boolean, scale = 1): unknown {
  const factor = mode === "driver" ? 1.3 : 1;
  const values = outline ? [4.5, 9, 13] : [2.5, 6, 9];
  return ["interpolate", ["linear"], ["zoom"], 4, values[0] * factor * scale, 11, values[1] * factor * scale, 17, values[2] * factor * scale];
}

function addTripOverlay(map: MapLibreMap, mode: RouteCraftMapMode): void {
  for (const id of ["trip-traveled", "trip-future", "trip-active", "trip-stops", "trip-user"]) {
    if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: emptyFeatureCollection() });
  }
  addLayerBelowLabels(map, { id: "trip-traveled-outline", type: "line", source: "trip-traveled", paint: { "line-color": "#111719", "line-width": tripRouteWidth(mode, true) as number, "line-opacity": .38 } });
  addLayerBelowLabels(map, { id: "trip-traveled-line", type: "line", source: "trip-traveled", paint: { "line-color": "#7e8984", "line-width": tripRouteWidth(mode, false) as number, "line-opacity": .66, "line-dasharray": [1.4, 1.2] } });
  addLayerBelowLabels(map, { id: "trip-future-outline", type: "line", source: "trip-future", paint: { "line-color": "#101923", "line-width": tripRouteWidth(mode, true, .78) as number, "line-opacity": .34 } });
  addLayerBelowLabels(map, { id: "trip-future-line", type: "line", source: "trip-future", paint: { "line-color": "#6f9fdf", "line-width": tripRouteWidth(mode, false, .78) as number, "line-opacity": .42 } });
  addLayerBelowLabels(map, { id: "trip-active-outline", type: "line", source: "trip-active", paint: { "line-color": "#071117", "line-width": tripRouteWidth(mode, true) as number, "line-opacity": .96 } });
  addLayerBelowLabels(map, { id: "trip-active-line", type: "line", source: "trip-active", paint: { "line-color": "#237bff", "line-width": tripRouteWidth(mode, false) as number, "line-opacity": 1 } });
  addLayerBelowLabels(map, { id: "trip-pending-stops", type: "circle", source: "trip-stops", filter: ["==", ["get", "status"], "pending"], paint: { "circle-radius": 19, "circle-color": "#4f8cff", "circle-opacity": .25 } });
  addLayerBelowLabels(map, { id: "trip-current-stop", type: "circle", source: "trip-stops", filter: ["==", ["get", "status"], "current"], paint: { "circle-radius": 22, "circle-color": "#f59e0b", "circle-opacity": .31 } });
  addLayerBelowLabels(map, { id: "trip-completed-stops", type: "circle", source: "trip-stops", filter: ["==", ["get", "status"], "completed"], paint: { "circle-radius": 18, "circle-color": "#22c55e", "circle-opacity": .28 } });
  addLayerBelowLabels(map, { id: "trip-skipped-stops", type: "circle", source: "trip-stops", filter: ["==", ["get", "status"], "skipped"], paint: { "circle-radius": 18, "circle-color": "#778079", "circle-opacity": .3 } });
  addLayerBelowLabels(map, { id: "trip-user-accuracy", type: "circle", source: "trip-user", paint: { "circle-radius": 20, "circle-color": "#3b82f6", "circle-opacity": .13, "circle-stroke-color": "#60a5fa", "circle-stroke-width": 1.5 } });
  addLayerBelowLabels(map, { id: "trip-user-position", type: "circle", source: "trip-user", paint: { "circle-radius": 9, "circle-color": "#3b82f6", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
}

function hidePoiIconLayers(map: MapLibreMap): void {
  if (map.getLayer("pois")) map.setLayoutProperty("pois", "visibility", "none");
}

function mapViewportGeometry(map: MapLibreMap): [number, number][] {
  const bounds = map.getBounds();
  return [[bounds.getWest(), bounds.getSouth()], [bounds.getEast(), bounds.getNorth()]];
}

function accuracyRadiusPixels(map: MapLibreMap, position: DriverPosition): number {
  const metersPerPixel = 156543.03392 * Math.cos(position.lat * Math.PI / 180) / 2 ** map.getZoom();
  return Math.max(8, Math.min(120, (position.accuracyMeters ?? 15) / Math.max(metersPerPixel, .01)));
}

function tripViewportPadding(map: MapLibreMap, driverView: boolean) {
  const mobile = map.getContainer().clientWidth < 780;
  return mobile
    ? { top: driverView ? 150 : 92, right: 28, bottom: driverView ? 230 : 118, left: 28 }
    : { top: driverView ? 112 : 64, right: driverView ? 470 : 84, bottom: 76, left: 72 };
}

export default function TripMapClient({ stops, geometry, overviewGeometry, activeLegGeometry, futureLegGeometry, currentLocation, tracking, targetStop, selectedStop, locationIsLive, cameraMode, manualBaseMode, preferredArchiveId, onManualPan, onSelectStop, mapMode, mapTheme, driverView }: {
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
  manualBaseMode: Exclude<RouteCameraMode, "manual">;
  preferredArchiveId?: string;
  onManualPan: () => void;
  onSelectStop: (stopId: string) => void;
  mapMode: RouteCraftMapMode;
  mapTheme: RouteCraftMapTheme;
  driverView: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const stopMarkersRef = useRef<maplibregl.Marker[]>([]);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const currentLocationRef = useRef(currentLocation);
  const onManualPanRef = useRef(onManualPan);
  const onSelectStopRef = useRef(onSelectStop);
  const stylePreferencesRef = useRef({ mode: mapMode, theme: mapTheme });
  const coverageKeyRef = useRef("");
  const archiveIdentityRef = useRef("");
  const styleRequestRef = useRef(0);
  const lastFollowCameraAtRef = useRef(0);
  const [loaded, setLoaded] = useState(false);
  const [basemapStyleInstalled, setBasemapStyleInstalled] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);
  const [basemapSourceReady, setBasemapSourceReady] = useState(false);
  const [routeLayerReady, setRouteLayerReady] = useState(false);
  const [roadLayerReady, setRoadLayerReady] = useState(false);
  const [renderedRoadFeatureCount, setRenderedRoadFeatureCount] = useState(0);
  const [labelLayerReady, setLabelLayerReady] = useState(false);
  const [currentPitch, setCurrentPitch] = useState(0);
  const [currentBearing, setCurrentBearing] = useState(0);
  const [appliedStyle, setAppliedStyle] = useState("");
  const [renderingFailure, setRenderingFailure] = useState<"source-unavailable" | "style-error" | null>(null);
  const [statusDetails, setStatusDetails] = useState<string | null>(null);
  const [archive, setArchive] = useState<ResolvedMapArchive | null>(null);
  const [viewportCoverage, setViewportCoverage] = useState<{ coverageKey: string; geometry: [number, number][] } | null>(null);
  const { resolveArchive, identityKey } = useOfflineMaps();
  const archiveIdentity = archive ? identityKey(archive) : "";
  const effectiveCameraMode = cameraMode === "manual" ? manualBaseMode : cameraMode;
  const requestedArchiveId = cameraMode !== "manual" && cameraMode !== "overview" ? preferredArchiveId : undefined;
  const requestedArchiveZoom = cameraMode === "stop-detail"
    ? STOP_DETAIL_ZOOM
    : cameraMode === "next-leg"
      ? 16
      : cameraMode === "follow-gps"
        ? 17
        : cameraMode === "overview"
          ? 8
          : undefined;
  const displayedView = useMemo(() => {
    if (effectiveCameraMode === "stop-detail" && selectedStop) {
      return { activeGeometry: activeLegGeometry, futureGeometry: [], stops: [selectedStop] };
    }
    if (effectiveCameraMode === "next-leg" || effectiveCameraMode === "follow-gps") {
      return { activeGeometry: activeLegGeometry, futureGeometry: [], stops: targetStop ? [targetStop] : [] };
    }
    return {
      activeGeometry: activeLegGeometry.length ? activeLegGeometry : geometry,
      futureGeometry: futureLegGeometry,
      stops,
    };
  }, [activeLegGeometry, effectiveCameraMode, futureLegGeometry, geometry, selectedStop, stops, targetStop]);
  const visibleRouteGeometry = useMemo(() => [
    ...displayedView.activeGeometry,
    ...displayedView.futureGeometry.slice(displayedView.activeGeometry.length ? 1 : 0),
  ], [displayedView]);
  const coverageGeometry = useMemo(() => visibleRouteGeometry.length
    ? visibleRouteGeometry
    : displayedView.stops.map((stop) => [stop.coordinates.lon, stop.coordinates.lat] as [number, number]), [displayedView.stops, visibleRouteGeometry]);
  const coverageKey = useMemo(() => JSON.stringify(coverageGeometry), [coverageGeometry]);
  const requestedCoverage = viewportCoverage?.coverageKey === coverageKey ? viewportCoverage.geometry : coverageGeometry;
  const renderingStatus = resolveMapRenderingStatus(archive, basemapSourceReady, renderingFailure);

  useEffect(() => { currentLocationRef.current = currentLocation; }, [currentLocation]);
  useEffect(() => { onManualPanRef.current = onManualPan; }, [onManualPan]);
  useEffect(() => { onSelectStopRef.current = onSelectStop; }, [onSelectStop]);
  useEffect(() => { stylePreferencesRef.current = { mode: mapMode, theme: mapTheme }; }, [mapMode, mapTheme]);
  useEffect(() => { coverageKeyRef.current = coverageKey; }, [coverageKey]);
  useEffect(() => { archiveIdentityRef.current = archiveIdentity; }, [archiveIdentity]);

  useEffect(() => {
    let active = true;
    void resolveArchive(requestedCoverage, requestedArchiveId, requestedArchiveZoom).then((value) => {
      if (!active) return;
      setRenderingFailure(value.availability === "remote-unavailable" ? "source-unavailable" : null);
      setStatusDetails(value.availability === "remote-unavailable" ? "Карта временно недоступна. Маршрут и остановки сохранены." : null);
      setArchive((current) => current && identityKey(current) === identityKey(value) ? current : value);
    });
    return () => { active = false; };
  }, [identityKey, requestedArchiveId, requestedArchiveZoom, requestedCoverage, resolveArchive]);

  useEffect(() => {
    if (!containerRef.current) return;
    ensurePmTilesProtocol((name, handler) => maplibregl.addProtocol(name, handler));
    const preferences = stylePreferencesRef.current;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: createRouteCraftMapStyle({ sourceUrl: null, sourceId: BASEMAP_SOURCE_ID, schema: {}, theme: preferences.theme, mode: preferences.mode }),
      center: [66.5, 48.5],
      zoom: 3,
      attributionControl: { compact: true },
      canvasContextAttributes: { preserveDrawingBuffer: new URLSearchParams(window.location.search).has("visual-test") },
    });
    mapRef.current = map;
    let styleAssetErrorReported = false;
    map.on("error", (event) => {
      if (isOfflineStyleAssetError(event.error)) {
        if (!styleAssetErrorReported) {
          styleAssetErrorReported = true;
          trackClientEvent("offline_map_style_assets_unavailable");
        }
        if (isSpriteStyleAssetError(event.error)) hidePoiIconLayers(map);
        if (isGlyphStyleAssetError(event.error)) {
          setRenderingFailure("style-error");
          setStatusDetails("Часть подписей карты недоступна. Дороги и маршрут продолжают отображаться.");
        }
      }
      const sourceId = (event as unknown as { sourceId?: string }).sourceId;
      if (isBasemapSourceError(event.error, sourceId)) {
        setBasemapSourceReady(false);
        setRenderingFailure("source-unavailable");
        setStatusDetails("Карта временно недоступна. Маршрут, GPS и остановки продолжают отображаться.");
        trackClientEvent("offline_map_source_unavailable", { mode: "maplibre", phase: "tile_load" });
      }
    });
    map.on("sourcedata", (event) => {
      if (event.sourceId === BASEMAP_SOURCE_ID && event.isSourceLoaded) {
        setBasemapSourceReady(true);
        setRenderingFailure((current) => current === "source-unavailable" ? null : current);
      }
    });
    map.on("idle", () => {
      if (map.getSource(BASEMAP_SOURCE_ID) && map.isSourceLoaded(BASEMAP_SOURCE_ID)) {
        setBasemapSourceReady(true);
        setRenderingFailure((current) => current === "source-unavailable" ? null : current);
        setRenderedRoadFeatureCount(map.queryRenderedFeatures().filter((feature) => feature.layer.id.startsWith("roads_")).length);
      }
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-left");
    map.on("dragstart", () => onManualPanRef.current());
    map.on("zoomstart", (event) => {
      if ((event as unknown as { originalEvent?: unknown }).originalEvent) onManualPanRef.current();
    });
    map.on("dragend", () => setViewportCoverage({ coverageKey: coverageKeyRef.current, geometry: mapViewportGeometry(map) }));
    map.on("zoomend", (event) => {
      if ((event as unknown as { originalEvent?: unknown }).originalEvent) setViewportCoverage({ coverageKey: coverageKeyRef.current, geometry: mapViewportGeometry(map) });
      const position = currentLocationRef.current;
      if (position && map.getLayer("trip-user-accuracy")) map.setPaintProperty("trip-user-accuracy", "circle-radius", accuracyRadiusPixels(map, position));
    });
    map.on("style.load", () => {
      const metadata = (map.getStyle().metadata ?? {}) as Record<string, unknown>;
      const actualMode = metadata["routecraft:mode"];
      const actualTheme = metadata["routecraft:theme"];
      const desired = stylePreferencesRef.current;
      if (actualMode !== desired.mode || actualTheme !== desired.theme) return;
      addTripOverlay(map, desired.mode);
      setBasemapStyleInstalled(Boolean(map.getSource(BASEMAP_SOURCE_ID)));
      const styleLayers = map.getStyle().layers;
      setRoadLayerReady(styleLayers.some((layer) => layer.id.startsWith("roads_") && layer.type === "line"));
      setLabelLayerReady(styleLayers.some((layer) => layer.type === "symbol"));
      setAppliedStyle(`${desired.theme}:${desired.mode}`);
      setRouteLayerReady(true);
      setLoaded(true);
      setStyleRevision((current) => current + 1);
    });
    map.on("moveend", () => {
      setCurrentPitch(map.getPitch());
      setCurrentBearing(map.getBearing());
    });
    return () => {
      setLoaded(false);
      setBasemapStyleInstalled(false);
      setBasemapSourceReady(false);
      setRouteLayerReady(false);
      stopMarkersRef.current.forEach((marker) => marker.remove());
      stopMarkersRef.current = [];
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !archive) return;
    let active = true;
    const requestId = ++styleRequestRef.current;
    const requestedArchiveIdentity = identityKey(archive);
    void (async () => {
      let url: string | null = null;
      let schema = {};
      try {
        if (archive.source) {
          [url, schema] = await Promise.all([
            archive.source.getProtocolUrl(),
            archive.source.getVectorLayerIds?.().then(resolveMapTileSchema) ?? Promise.resolve({}),
          ]);
          const missing = missingCoreMapLayers(schema);
          missing.forEach((layer) => trackClientEvent("offline_map_schema_layer_missing", { layer, mode: archive.mode }));
          if (!Object.keys(schema).length) {
            setRenderingFailure("style-error");
            setStatusDetails("Источник не содержит совместимых слоёв карты.");
          } else {
            setRenderingFailure(null);
            setStatusDetails(null);
          }
        }
      } catch {
        setRenderingFailure("source-unavailable");
        setStatusDetails("Не удалось открыть карту. Маршрут и остановки доступны без подложки.");
        trackClientEvent("offline_map_source_unavailable", { mode: archive.mode, phase: "maplibre_protocol" });
      }
      // Metadata updates may recreate an equivalent archive object while OPFS
      // metadata is being persisted. Accept the prepared style when the actual
      // source identity is still current, and reject only genuinely stale work.
      if (!active || requestId !== styleRequestRef.current || archiveIdentityRef.current !== requestedArchiveIdentity || mapRef.current !== map) return;
      setLoaded(false);
      setBasemapStyleInstalled(false);
      setBasemapSourceReady(false);
      setRouteLayerReady(false);
      setRoadLayerReady(false);
      setRenderedRoadFeatureCount(0);
      setLabelLayerReady(false);
      map.setStyle(createRouteCraftMapStyle({
        sourceUrl: url,
        sourceId: BASEMAP_SOURCE_ID,
        schema,
        theme: mapTheme,
        mode: mapMode,
        glyphsUrl: archive.mode === "remote" ? REMOTE_GLYPHS_URL : undefined,
      }));
    })();
    return () => { active = false; };
  }, [archive, identityKey, mapMode, mapTheme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || !map.getSource("trip-active")) return;
    setGeoJsonData(map, "trip-traveled", lineCollection(tracking?.traveledGeometry ?? []));
    setGeoJsonData(map, "trip-future", lineCollection(displayedView.futureGeometry));
    setGeoJsonData(map, "trip-active", lineCollection(displayedView.activeGeometry));
    const stopData: FeatureCollection<Point> = { type: "FeatureCollection", features: displayedView.stops.map((stop) => ({ type: "Feature", properties: { stopId: stop.id, label: stop.kind === "return-to-start" ? "S" : String(stop.currentSequence), status: stop.status, title: stop.originalAddress && stop.originalAddress !== stop.displayName ? `${stop.displayName} — ${stop.originalAddress}` : stop.displayName }, geometry: { type: "Point", coordinates: [stop.coordinates.lon, stop.coordinates.lat] } })) };
    setGeoJsonData(map, "trip-stops", stopData);
    stopMarkersRef.current.forEach((marker) => marker.remove());
    stopMarkersRef.current = stopData.features.map((feature) => {
      const element = document.createElement("span");
      const status = String(feature.properties?.status ?? "pending");
      element.className = `trip-stop-marker ${status}`;
      element.textContent = status === "completed" ? "✓" : status === "skipped" ? "×" : status === "current" ? `→${String(feature.properties?.label ?? "")}` : String(feature.properties?.label ?? "");
      element.title = String(feature.properties?.title ?? "");
      element.tabIndex = 0;
      element.setAttribute("role", "button");
      element.setAttribute("aria-label", `Подробнее о точке ${String(feature.properties?.title ?? "")}`);
      const select = () => onSelectStopRef.current(String(feature.properties?.stopId ?? ""));
      element.addEventListener("click", select);
      element.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(); }
      });
      return new maplibregl.Marker({ element, anchor: "center" }).setLngLat(feature.geometry.coordinates as [number, number]).addTo(map);
    });
    const userData: FeatureCollection<Point> = currentLocation ? { type: "FeatureCollection", features: [{ type: "Feature", properties: { live: locationIsLive, accuracy: currentLocation.accuracyMeters ?? 15 }, geometry: { type: "Point", coordinates: [currentLocation.lon, currentLocation.lat] } }] } : emptyFeatureCollection() as FeatureCollection<Point>;
    setGeoJsonData(map, "trip-user", userData);
    if (currentLocation && map.getLayer("trip-user-accuracy")) map.setPaintProperty("trip-user-accuracy", "circle-radius", accuracyRadiusPixels(map, currentLocation));
    map.setPaintProperty("trip-user-position", "circle-color", locationIsLive ? "#3b82f6" : "#778079");
    userMarkerRef.current?.remove();
    userMarkerRef.current = null;
    if (currentLocation) {
      const element = document.createElement("span");
      element.className = `trip-user-marker${locationIsLive ? "" : " stale"}`;
      element.style.transform = `rotate(${Math.round(currentLocation.headingDegrees ?? tracking?.routeBearingDegrees ?? 0)}deg)`;
      element.innerHTML = "<i></i>";
      element.title = locationIsLive ? "Ваше местоположение и направление движения" : "Последняя известная позиция";
      userMarkerRef.current = new maplibregl.Marker({ element, anchor: "center" }).setLngLat([currentLocation.lon, currentLocation.lat]).addTo(map);
    }
  }, [currentLocation, displayedView, loaded, locationIsLive, styleRevision, tracking]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || !basemapStyleInstalled || cameraMode !== "follow-gps") return;
    if (!locationIsLive || !currentLocation) {
      map.easeTo({
        pitch: mapMode === "driver" ? 42 : 0,
        bearing: mapMode === "driver" ? map.getBearing() : 0,
        duration: 350,
      });
      return;
    }
    const speed = currentLocation.speedMetersPerSecond ?? 0;
    const zoom = (currentLocation.accuracyMeters ?? 0) > 100 ? 14.5 : speed >= 22 ? 15.5 : speed >= 10 ? 16.5 : 17.5;
    const lookAhead = tracking?.remainingGeometry[Math.min(12, tracking.remainingGeometry.length - 1)];
    const center: [number, number] = lookAhead ? [currentLocation.lon * .72 + lookAhead[0] * .28, currentLocation.lat * .72 + lookAhead[1] * .28] : [currentLocation.lon, currentLocation.lat];
    const bearing = mapMode === "driver" ? currentLocation.headingDegrees ?? tracking?.routeBearingDegrees ?? map.getBearing() : 0;
    const targetPoint = map.project(center);
    const currentPoint = map.project(map.getCenter());
    const pixelDistance = Math.hypot(targetPoint.x - currentPoint.x, targetPoint.y - currentPoint.y);
    const bearingDistance = Math.abs((((bearing - map.getBearing()) % 360) + 540) % 360 - 180);
    const zoomDistance = Math.abs(zoom - map.getZoom());
    const pitchDistance = Math.abs((mapMode === "driver" ? 42 : 0) - map.getPitch());
    const now = Date.now();
    const minimumMovement = speed < 3 ? 18 : 10;
    if (pixelDistance < minimumMovement && bearingDistance < 6 && zoomDistance < .2 && pitchDistance < 3) return;
    if (now - lastFollowCameraAtRef.current < 750 && zoomDistance < .5 && pitchDistance < 8) return;
    lastFollowCameraAtRef.current = now;
    map.easeTo({
      center,
      zoom,
      bearing,
      pitch: mapMode === "driver" ? 42 : 0,
      duration: 500,
    });
  }, [basemapStyleInstalled, cameraMode, currentLocation, loaded, locationIsLive, mapMode, styleRevision, tracking]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || !basemapStyleInstalled || cameraMode === "manual" || cameraMode === "follow-gps") return;
    if (cameraMode === "stop-detail" && selectedStop) {
      map.easeTo({ center: [selectedStop.coordinates.lon, selectedStop.coordinates.lat], zoom: STOP_DETAIL_ZOOM, pitch: 0, bearing: 0, duration: 450 });
      return;
    }
    const focusCoordinates = cameraMode === "next-leg"
      ? nextLegFocusCoordinates({
          geometry: activeLegGeometry,
          nextStop: targetStop?.coordinates,
          gps: locationIsLive ? currentLocation : null,
        })
      : overviewGeometry.length ? overviewGeometry : geometry;
    fitMapToCoordinates(
      map,
      focusCoordinates,
      tripViewportPadding(map, driverView),
      cameraMode === "next-leg" ? 16 : 15,
      plannerCameraOrientation(mapMode, cameraMode, focusCoordinates),
    );
  }, [activeLegGeometry, basemapStyleInstalled, cameraMode, currentLocation, driverView, geometry, loaded, locationIsLive, mapMode, overviewGeometry, selectedStop, styleRevision, targetStop]);

  return <>
    <div
      ref={containerRef}
      className="trip-map maplibre-map"
      data-map-mode={archive?.mode ?? "loading"}
      data-map-version={archive?.identity.version ?? ""}
      data-map-source-key={archive?.identity.sourceKey ?? ""}
      data-preferred-archive-id={requestedArchiveId ?? ""}
      data-map-loaded={loaded ? "true" : "false"}
      data-basemap-source-ready={basemapSourceReady ? "true" : "false"}
      data-road-layer-ready={roadLayerReady ? "true" : "false"}
      data-rendered-road-features={renderedRoadFeatureCount}
      data-label-layer-ready={labelLayerReady ? "true" : "false"}
      data-route-layer-ready={loaded && routeLayerReady && visibleRouteGeometry.length > 1 ? "true" : "false"}
      data-map-rendering-status={renderingStatus}
      data-map-theme={mapTheme}
      data-map-style-mode={mapMode}
      data-map-style-applied={appliedStyle}
      data-camera-mode={cameraMode}
      data-map-pitch={currentPitch.toFixed(1)}
      data-map-bearing={currentBearing.toFixed(1)}
      data-visible-route-coordinates={visibleRouteGeometry.length}
      data-active-route-coordinates={displayedView.activeGeometry.length}
      data-future-route-coordinates={displayedView.futureGeometry.length}
      data-visible-stop-count={displayedView.stops.length}
    />
    <MapSourceStatus status={renderingStatus} archive={archive} details={statusDetails} trip />
  </>;
}
