import maplibregl, { type GeoJSONSource, type Map as MapLibreMap, type PaddingOptions } from "maplibre-gl";
import type { FeatureCollection, GeoJsonProperties, Geometry } from "geojson";

export const emptyFeatureCollection = (): FeatureCollection => ({ type: "FeatureCollection", features: [] });

export function setGeoJsonData(
  map: MapLibreMap,
  sourceId: string,
  data: FeatureCollection<Geometry, GeoJsonProperties>,
): void {
  (map.getSource(sourceId) as GeoJSONSource | undefined)?.setData(data);
}

export function fitMapToCoordinates(
  map: MapLibreMap,
  coordinates: readonly [number, number][],
  padding: number | PaddingOptions = 44,
  maxZoom = 15,
  orientation: { pitch?: number; bearing?: number } = {},
): void {
  if (!coordinates.length) return;
  if (coordinates.length === 1) {
    map.easeTo({ center: coordinates[0], zoom: Math.min(maxZoom, 14), duration: 350, ...orientation });
    return;
  }
  const bounds = coordinates.reduce(
    (value, coordinate) => value.extend(coordinate),
    new maplibregl.LngLatBounds(coordinates[0], coordinates[0]),
  );
  if ((orientation.pitch ?? 0) > 0) {
    const camera = map.cameraForBounds(bounds, {
      padding,
      maxZoom,
      bearing: orientation.bearing ?? 0,
    });
    if (camera) {
      map.easeTo({
        ...camera,
        zoom: Math.max(0, (camera.zoom ?? map.getZoom()) - .75),
        duration: 450,
        ...orientation,
      });
      return;
    }
  }
  map.fitBounds(bounds, { padding, maxZoom, duration: 450, ...orientation });
}
