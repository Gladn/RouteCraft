"use client";

import type { FeatureCollection, LineString, Point } from "geojson";
import maplibregl, { type LayerSpecification, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoPoint } from "@/domain/route/route.types";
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
import type { RouteFormPoint } from "../route-planner.types";
import { splitRouteGeometry } from "../services/split-route-geometry";
import type { RouteCameraMode } from "@/domain/trip/types";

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

function routeWidth(mode: RouteCraftMapMode, kind: "outline" | "main" | "secondary"): unknown {
  const driver = mode === "driver" ? 1.22 : 1;
  const values = kind === "outline" ? [4.5, 8, 12] : kind === "main" ? [2.5, 5.5, 8] : [1.5, 3.5, 5];
  return ["interpolate", ["linear"], ["zoom"], 4, values[0] * driver, 11, values[1] * driver, 17, values[2] * driver];
}

function addPlannerOverlay(map: MapLibreMap, mode: RouteCraftMapMode): void {
  for (const id of ["route-original", "route-remaining", "route-first", "route-points"]) {
    if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: emptyFeatureCollection() });
  }
  addLayerBelowLabels(map, { id: "route-original-line", type: "line", source: "route-original", paint: { "line-color": "#c9823b", "line-width": routeWidth(mode, "secondary") as number, "line-opacity": .56, "line-dasharray": [1.3, 1.4] } });
  addLayerBelowLabels(map, { id: "route-remaining-outline", type: "line", source: "route-remaining", paint: { "line-color": "#101519", "line-width": routeWidth(mode, "outline") as number, "line-opacity": .72 } });
  addLayerBelowLabels(map, { id: "route-remaining-line", type: "line", source: "route-remaining", paint: { "line-color": "#4f8cff", "line-width": routeWidth(mode, "secondary") as number, "line-opacity": .72 } });
  addLayerBelowLabels(map, { id: "route-first-outline", type: "line", source: "route-first", paint: { "line-color": "#0b1115", "line-width": routeWidth(mode, "outline") as number, "line-opacity": .94 } });
  addLayerBelowLabels(map, { id: "route-first-line", type: "line", source: "route-first", paint: { "line-color": "#2f7fff", "line-width": routeWidth(mode, "main") as number, "line-opacity": 1 } });
  addLayerBelowLabels(map, { id: "route-start-layer", type: "circle", source: "route-points", filter: ["==", ["get", "kind"], "start"], paint: { "circle-radius": 19, "circle-color": "#111311", "circle-opacity": .3 } });
  addLayerBelowLabels(map, { id: "route-finish-layer", type: "circle", source: "route-points", filter: ["==", ["get", "kind"], "finish"], paint: { "circle-radius": 19, "circle-color": "#c78a48", "circle-opacity": .3 } });
  addLayerBelowLabels(map, { id: "route-stops-layer", type: "circle", source: "route-points", filter: ["==", ["get", "kind"], "stop"], paint: { "circle-radius": 19, "circle-color": "#4f8cff", "circle-opacity": .27 } });
}

function hidePoiIconLayers(map: MapLibreMap): void {
  for (const layer of map.getStyle().layers) {
    if (layer.id === "pois" && map.getLayer(layer.id)) map.setLayoutProperty(layer.id, "visibility", "none");
  }
}

function mapViewportGeometry(map: MapLibreMap): [number, number][] {
  const bounds = map.getBounds();
  return [[bounds.getWest(), bounds.getSouth()], [bounds.getEast(), bounds.getNorth()]];
}

export default function RouteMapClient({ points, order, currentGeometry, optimizedGeometry, fixedFinish = false, showCurrent = true, showOptimized = true, addMode = false, onAddPoint, mapMode, mapTheme, cameraMode, manualBaseMode, selectedPointIndex, preferredArchiveId, onManual, onSelectPoint }: {
  points: RouteFormPoint[];
  order?: number[];
  currentGeometry?: [number, number][];
  optimizedGeometry?: [number, number][];
  fixedFinish?: boolean;
  showCurrent?: boolean;
  showOptimized?: boolean;
  addMode?: boolean;
  onAddPoint?: (point: GeoPoint) => void;
  mapMode: RouteCraftMapMode;
  mapTheme: RouteCraftMapTheme;
  cameraMode: Exclude<RouteCameraMode, "follow-gps">;
  manualBaseMode: "overview" | "next-leg" | "stop-detail";
  selectedPointIndex: number | null;
  preferredArchiveId?: string;
  onManual: () => void;
  onSelectPoint: (pointIndex: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const stylePreferencesRef = useRef({ mode: mapMode, theme: mapTheme });
  const coverageKeyRef = useRef("");
  const onManualRef = useRef(onManual);
  const [loaded, setLoaded] = useState(false);
  const [basemapStyleInstalled, setBasemapStyleInstalled] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);
  const [basemapSourceReady, setBasemapSourceReady] = useState(false);
  const [routeLayerReady, setRouteLayerReady] = useState(false);
  const [roadLayerReady, setRoadLayerReady] = useState(false);
  const [renderedRoadFeatureCount, setRenderedRoadFeatureCount] = useState(0);
  const [renderedRouteFeatureCount, setRenderedRouteFeatureCount] = useState(0);
  const [renderedAddressFeatureCount, setRenderedAddressFeatureCount] = useState(0);
  const [labelLayerReady, setLabelLayerReady] = useState(false);
  const [currentZoom, setCurrentZoom] = useState(3);
  const [currentPitch, setCurrentPitch] = useState(0);
  const [currentBearing, setCurrentBearing] = useState(0);
  const [cameraRevision, setCameraRevision] = useState(0);
  const [appliedStyle, setAppliedStyle] = useState("");
  const [renderingFailure, setRenderingFailure] = useState<"source-unavailable" | "style-error" | null>(null);
  const [statusDetails, setStatusDetails] = useState<string | null>(null);
  const [archive, setArchive] = useState<ResolvedMapArchive | null>(null);
  const [viewportCoverage, setViewportCoverage] = useState<{ coverageKey: string; geometry: [number, number][] } | null>(null);
  const { resolveArchive, identityKey } = useOfflineMaps();
  const selected = useMemo(() => points.flatMap((point, pointIndex) => point.coordinates ? [{ point, pointIndex }] : []), [points]);
  const coverageGeometry = useMemo(() => optimizedGeometry?.length ? optimizedGeometry : currentGeometry?.length ? currentGeometry : selected.map(({ point }) => [point.coordinates!.lon, point.coordinates!.lat] as [number, number]), [currentGeometry, optimizedGeometry, selected]);
  const coverageKey = useMemo(() => JSON.stringify(coverageGeometry), [coverageGeometry]);
  const requestedCoverage = viewportCoverage?.coverageKey === coverageKey ? viewportCoverage.geometry : coverageGeometry;
  const renderingStatus = resolveMapRenderingStatus(archive, basemapSourceReady, renderingFailure);
  const effectiveCameraMode = cameraMode === "manual" ? manualBaseMode : cameraMode;
  const requestedArchiveId = cameraMode === "stop-detail" ? preferredArchiveId : undefined;
  const requestedArchiveZoom = cameraMode === "stop-detail" ? STOP_DETAIL_ZOOM : cameraMode === "next-leg" ? 16 : cameraMode === "overview" ? 8 : currentZoom;

  useEffect(() => { stylePreferencesRef.current = { mode: mapMode, theme: mapTheme }; }, [mapMode, mapTheme]);
  useEffect(() => { coverageKeyRef.current = coverageKey; }, [coverageKey]);
  useEffect(() => { onManualRef.current = onManual; }, [onManual]);

  useEffect(() => {
    let active = true;
    void resolveArchive(requestedCoverage, requestedArchiveId, requestedArchiveZoom).then((value) => {
      if (!active) return;
      setRenderingFailure(value.availability === "remote-unavailable" ? "source-unavailable" : null);
      setStatusDetails(value.availability === "remote-unavailable" ? "Карта временно недоступна. Маршрут и точки сохранены." : null);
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
        setStatusDetails("Карта временно недоступна. Маршрут и точки продолжают отображаться.");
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
        setRenderedRouteFeatureCount(map.queryRenderedFeatures().filter((feature) => feature.layer.id === "route-first-line" || feature.layer.id === "route-remaining-line").length);
        setRenderedAddressFeatureCount(map.getLayer("address_label") ? map.queryRenderedFeatures({ layers: ["address_label"] }).length : 0);
      }
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
    map.on("dragstart", () => onManualRef.current());
    map.on("zoomstart", (event) => {
      if ((event as unknown as { originalEvent?: unknown }).originalEvent) onManualRef.current();
    });
    map.on("style.load", () => {
      addPlannerOverlay(map, stylePreferencesRef.current.mode);
      setBasemapStyleInstalled(Boolean(map.getSource(BASEMAP_SOURCE_ID)));
      const styleLayers = map.getStyle().layers;
      setRoadLayerReady(styleLayers.some((layer) => layer.id.startsWith("roads_") && layer.type === "line"));
      setLabelLayerReady(styleLayers.some((layer) => layer.type === "symbol"));
      setAppliedStyle(`${stylePreferencesRef.current.theme}:${stylePreferencesRef.current.mode}`);
      setRouteLayerReady(true);
      setLoaded(true);
      setStyleRevision((current) => current + 1);
    });
    map.on("dragend", () => setViewportCoverage({ coverageKey: coverageKeyRef.current, geometry: mapViewportGeometry(map) }));
    map.on("moveend", () => {
      setCurrentZoom(map.getZoom());
      setCurrentPitch(map.getPitch());
      setCurrentBearing(map.getBearing());
      setCameraRevision((current) => current + 1);
    });
    map.on("zoomend", (event) => {
      if ((event as unknown as { originalEvent?: unknown }).originalEvent) setViewportCoverage({ coverageKey: coverageKeyRef.current, geometry: mapViewportGeometry(map) });
    });
    return () => {
      setLoaded(false);
      setBasemapStyleInstalled(false);
      setBasemapSourceReady(false);
      setRouteLayerReady(false);
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !archive) return;
    let active = true;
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
        setStatusDetails("Не удалось открыть карту. Маршрут и точки продолжают отображаться.");
        trackClientEvent("offline_map_source_unavailable", { mode: archive.mode, phase: "maplibre_protocol" });
      }
      if (!active || mapRef.current !== map) return;
      setLoaded(false);
      setBasemapStyleInstalled(false);
      setBasemapSourceReady(false);
      setRouteLayerReady(false);
      setRoadLayerReady(false);
      setRenderedRoadFeatureCount(0);
      setRenderedRouteFeatureCount(0);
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
  }, [archive, mapMode, mapTheme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || !map.getSource("route-original")) return;
    const optimized = optimizedGeometry ?? [];
    const waypoints = order?.flatMap((pointIndex) => points[pointIndex]?.coordinates ? [[points[pointIndex].coordinates!.lon, points[pointIndex].coordinates!.lat] as [number, number]] : []) ?? [];
    const legs = splitRouteGeometry(optimized.map(([lon, lat]) => [lat, lon] as [number, number]), waypoints.map(([lon, lat]) => [lat, lon] as [number, number]));
    const toLonLat = (line: [number, number][]) => line.map(([lat, lon]) => [lon, lat] as [number, number]);
    const selectedOrderPosition = selectedPointIndex === null ? -1 : order?.indexOf(selectedPointIndex) ?? -1;
    const focusedLegIndex = selectedOrderPosition > 0 ? selectedOrderPosition - 1 : 0;
    const focusedLeg = legs[focusedLegIndex] ?? legs[0] ?? [];
    const [first = [], ...remaining] = effectiveCameraMode === "overview" ? legs : [focusedLeg];
    const remainingLine = remaining.flatMap((line, index) => index ? line.slice(1) : line);
    setGeoJsonData(map, "route-original", effectiveCameraMode === "overview" && showCurrent ? lineCollection(currentGeometry ?? []) : emptyFeatureCollection());
    setGeoJsonData(map, "route-first", showOptimized ? lineCollection(toLonLat(first)) : emptyFeatureCollection());
    setGeoJsonData(map, "route-remaining", effectiveCameraMode === "overview" && showOptimized ? lineCollection(toLonLat(remainingLine)) : emptyFeatureCollection());
    const stopPosition = new Map<number, number>();
    order?.forEach((pointIndex) => { if (pointIndex !== 0 && !stopPosition.has(pointIndex)) stopPosition.set(pointIndex, stopPosition.size + 1); });
    const visiblePointIndexes = effectiveCameraMode === "overview"
      ? null
      : effectiveCameraMode === "stop-detail" && selectedPointIndex !== null
        ? new Set([selectedPointIndex])
        : new Set([order?.[focusedLegIndex], order?.[focusedLegIndex + 1]]);
    const pointData: FeatureCollection<Point> = { type: "FeatureCollection", features: selected.filter(({ pointIndex }) => !visiblePointIndexes || visiblePointIndexes.has(pointIndex)).map(({ point, pointIndex }) => ({ type: "Feature", properties: { pointIndex, label: pointIndex === 0 ? "S" : fixedFinish && pointIndex === points.length - 1 ? "F" : String(stopPosition.get(pointIndex) ?? pointIndex), kind: pointIndex === 0 ? "start" : fixedFinish && pointIndex === points.length - 1 ? "finish" : "stop", title: point.originalAddress && point.originalAddress !== point.displayName ? `${point.displayName} — ${point.originalAddress}` : point.displayName }, geometry: { type: "Point", coordinates: [point.coordinates!.lon, point.coordinates!.lat] } })) };
    setGeoJsonData(map, "route-points", pointData);
    markersRef.current.forEach((marker) => marker.remove());
    const firstStopIndex = order?.find((pointIndex) => pointIndex !== 0);
    markersRef.current = pointData.features.map((feature) => {
      const element = document.createElement("span");
      const kind = String(feature.properties?.kind ?? "stop");
      const pointIndex = Number(feature.properties?.pointIndex);
      element.className = `route-marker ${kind}${pointIndex === firstStopIndex ? " next" : ""}${pointIndex === selectedPointIndex ? " selected" : ""}`;
      element.textContent = String(feature.properties?.label ?? "");
      element.title = String(feature.properties?.title ?? "");
      if (pointIndex !== 0) {
        element.tabIndex = 0;
        element.setAttribute("role", "button");
        element.setAttribute("aria-label", `Подробнее о точке ${element.title}`);
        const preview = () => onSelectPoint(pointIndex);
        element.addEventListener("click", preview);
        element.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") { event.preventDefault(); preview(); }
        });
      }
      return new maplibregl.Marker({ element, anchor: "center" }).setLngLat(feature.geometry.coordinates as [number, number]).addTo(map);
    });
    if (basemapStyleInstalled && cameraMode !== "manual") {
      if (effectiveCameraMode === "stop-detail" && selectedPointIndex !== null) {
        const point = points[selectedPointIndex]?.coordinates;
        if (point) map.easeTo({ center: [point.lon, point.lat], zoom: STOP_DETAIL_ZOOM, pitch: 0, bearing: 0, duration: 450 });
      } else {
        const bounds = effectiveCameraMode === "overview"
          ? optimized.length ? optimized : currentGeometry?.length ? currentGeometry : selected.map(({ point }) => [point.coordinates!.lon, point.coordinates!.lat] as [number, number])
          : toLonLat(focusedLeg);
        const direction = toLonLat(first).length > 1 ? toLonLat(first) : bounds;
        const orientation = plannerCameraOrientation(mapMode, effectiveCameraMode, direction);
        const padding = mapMode === "driver"
          ? map.getContainer().clientWidth < 640
            ? { top: 100, right: 120, bottom: 168, left: 72 }
            : { top: 92, right: 96, bottom: 126, left: 96 }
          : effectiveCameraMode === "next-leg" ? 72 : 44;
        const maxZoom = mapMode === "driver"
          ? effectiveCameraMode === "next-leg" ? 15 : 13
          : effectiveCameraMode === "next-leg" ? 16 : 15;
        fitMapToCoordinates(map, bounds, padding, maxZoom, orientation);
      }
    }
  }, [basemapStyleInstalled, cameraMode, currentGeometry, effectiveCameraMode, fixedFinish, loaded, mapMode, onSelectPoint, optimizedGeometry, order, points, selected, selectedPointIndex, showCurrent, showOptimized, styleRevision]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = addMode ? "crosshair" : "";
    const handler = (event: maplibregl.MapMouseEvent) => { if (addMode) onAddPoint?.({ lat: event.lngLat.lat, lon: event.lngLat.lng }); };
    map.on("click", handler);
    return () => { map.off("click", handler); };
  }, [addMode, onAddPoint]);

  useEffect(() => {
    const resize = () => window.setTimeout(() => mapRef.current?.resize(), 100);
    document.addEventListener("fullscreenchange", resize);
    return () => document.removeEventListener("fullscreenchange", resize);
  }, []);

  return <>
    <div
      ref={containerRef}
      className="route-map maplibre-map"
      data-map-mode={archive?.mode ?? "loading"}
      data-map-version={archive?.identity.version ?? ""}
      data-map-source-key={archive?.identity.sourceKey ?? ""}
      data-preferred-archive-id={requestedArchiveId ?? ""}
      data-map-loaded={loaded ? "true" : "false"}
      data-basemap-source-ready={basemapSourceReady ? "true" : "false"}
      data-road-layer-ready={roadLayerReady ? "true" : "false"}
      data-rendered-road-features={renderedRoadFeatureCount}
      data-rendered-route-features={renderedRouteFeatureCount}
      data-rendered-address-features={renderedAddressFeatureCount}
      data-label-layer-ready={labelLayerReady ? "true" : "false"}
      data-route-layer-ready={loaded && routeLayerReady ? "true" : "false"}
      data-map-rendering-status={renderingStatus}
      data-map-theme={mapTheme}
      data-map-style-mode={mapMode}
      data-map-style-applied={appliedStyle}
      data-camera-mode={cameraMode}
      data-map-zoom={currentZoom.toFixed(2)}
      data-map-pitch={currentPitch.toFixed(1)}
      data-map-bearing={currentBearing.toFixed(1)}
      data-camera-revision={cameraRevision}
      data-visible-route-coordinates={effectiveCameraMode === "overview" ? optimizedGeometry?.length ?? 0 : "leg"}
      data-selected-point-index={selectedPointIndex ?? ""}
    />
    <MapSourceStatus status={renderingStatus} archive={archive} details={statusDetails} />
  </>;
}
