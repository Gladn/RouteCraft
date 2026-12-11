import { layers, namedFlavor, type Flavor } from "@protomaps/basemaps";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { HOUSE_NUMBER_MIN_ZOOM } from "./map-detail-levels";
import type { MapTileSchema } from "./map-tile-schema";

export type RouteCraftMapTheme = "light" | "dark";
export type RouteCraftMapMode = "default" | "driver";

export interface RouteCraftMapStyleOptions {
  sourceUrl: string | null;
  sourceId: string;
  schema: MapTileSchema;
  theme: RouteCraftMapTheme;
  mode: RouteCraftMapMode;
  glyphsUrl?: string;
  spriteUrl?: string;
}

const attribution = '<a href="https://protomaps.com">Protomaps</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';

function routeCraftFlavor(theme: RouteCraftMapTheme): Flavor {
  const base = namedFlavor(theme);
  return theme === "light" ? {
    ...base,
    background: "#dfe8e3",
    earth: "#f2efe8",
    water: "#9bd3e8",
    park_a: "#d2e7c9",
    park_b: "#b9ddae",
    wood_a: "#ccdfc5",
    wood_b: "#add39f",
    scrub_a: "#dbe5c9",
    scrub_b: "#c4d8ad",
    industrial: "#e2ded7",
    hospital: "#f0dedc",
    school: "#eee5d4",
    pedestrian: "#eee9dd",
    aerodrome: "#dedee2",
    runway: "#c8c9cf",
    buildings: "#d4cec3",
    minor_service_casing: "#c7c2b9",
    minor_casing: "#bdb8af",
    link_casing: "#ad9c87",
    major_casing_early: "#b89869",
    major_casing_late: "#b89869",
    highway_casing_early: "#ac7448",
    highway_casing_late: "#ac7448",
    other: "#dedbd4",
    minor_service: "#f8f7f3",
    minor_a: "#faf9f5",
    minor_b: "#ffffff",
    link: "#f6dca7",
    major: "#f2c978",
    highway: "#efaa63",
    railway: "#777f82",
    boundaries: "#8c9392",
    bridges_other: "#f8f7f3",
    bridges_minor: "#ffffff",
    bridges_link: "#f6dca7",
    bridges_major: "#f2c978",
    bridges_highway: "#efaa63",
    roads_label_minor: "#343a37",
    roads_label_minor_halo: "#faf8f1",
    roads_label_major: "#242a27",
    roads_label_major_halo: "#fffdf7",
    address_label: "#4a514d",
    address_label_halo: "#fffdf7",
    city_label: "#202622",
    city_label_halo: "#fffdf7",
    subplace_label: "#4c5650",
    subplace_label_halo: "#fffdf7",
    state_label: "#5e6862",
    state_label_halo: "#fffdf7",
    country_label: "#3d4741",
    ocean_label: "#276b8c",
    landcover: {
      grassland: "#dcebd2",
      barren: "#eee4cb",
      urban_area: "#e7e3dc",
      farmland: "#e2ecd2",
      glacier: "#f5fafb",
      scrub: "#dce6c9",
      forest: "#c6dfc2",
    },
  } : {
    ...base,
    background: "#111718",
    earth: "#202728",
    water: "#173b4c",
    park_a: "#25392c",
    park_b: "#2b4934",
    wood_a: "#23362a",
    wood_b: "#294330",
    scrub_a: "#2b3729",
    scrub_b: "#31402d",
    industrial: "#303437",
    hospital: "#3b3032",
    school: "#39352d",
    pedestrian: "#303333",
    aerodrome: "#2e3236",
    runway: "#4b5055",
    buildings: "#3b4142",
    minor_service_casing: "#171c1d",
    minor_casing: "#14191a",
    link_casing: "#181c1d",
    major_casing_early: "#171b1c",
    major_casing_late: "#171b1c",
    highway_casing_early: "#171a1b",
    highway_casing_late: "#171a1b",
    other: "#4a5051",
    minor_service: "#555c5d",
    minor_a: "#61696a",
    minor_b: "#697173",
    link: "#9d8255",
    major: "#c0a363",
    highway: "#d38952",
    railway: "#8b9294",
    boundaries: "#657277",
    bridges_other: "#5b6263",
    bridges_minor: "#6b7374",
    bridges_link: "#9d8255",
    bridges_major: "#c0a363",
    bridges_highway: "#d38952",
    roads_label_minor: "#d7dcda",
    roads_label_minor_halo: "#151b1c",
    roads_label_major: "#f0f2f1",
    roads_label_major_halo: "#111718",
    address_label: "#c7cfcb",
    address_label_halo: "#111718",
    city_label: "#f1f4f2",
    city_label_halo: "#111718",
    subplace_label: "#cbd3cf",
    subplace_label_halo: "#111718",
    state_label: "#aeb9b4",
    state_label_halo: "#111718",
    country_label: "#c4ceca",
    ocean_label: "#79b9d7",
    landcover: {
      grassland: "#29392b",
      barren: "#3a3529",
      urban_area: "#292f30",
      farmland: "#303a2c",
      glacier: "#526267",
      scrub: "#303a2b",
      forest: "#25382b",
    },
  };
}

function schemaLayerFor(styleLayer: LayerSpecification, schema: MapTileSchema): string | undefined {
  const sourceLayer = "source-layer" in styleLayer ? styleLayer["source-layer"] : undefined;
  if (!sourceLayer) return undefined;
  if (styleLayer.id === "landuse_park" || styleLayer.id === "landuse_urban_green") return schema.parks;
  if (styleLayer.id === "water_stream" || styleLayer.id === "water_river" || styleLayer.id === "water_waterway_label") return schema.waterway;
  if (styleLayer.id === "roads_rail") return schema.railways;
  if (styleLayer.id.includes("runway") || styleLayer.id.includes("taxiway")) return schema.aeroway;
  if (styleLayer.id.startsWith("roads_label") || styleLayer.id === "roads_shields" || styleLayer.id === "roads_oneway") return schema.roadLabels;
  switch (sourceLayer) {
    case "earth": return schema.earth;
    case "water": return schema.water;
    case "landuse": return schema.landuse;
    case "landcover": return schema.landcover;
    case "buildings": return schema.buildings;
    case "roads": return schema.roads;
    case "places": return schema.places;
    case "pois": return schema.pointsOfInterest;
    case "boundaries": return schema.boundaries;
    default: return undefined;
  }
}

function roadWidth(id: string, mode: RouteCraftMapMode): unknown {
  const factor = mode === "driver" ? 1.28 : 1;
  const casing = id.includes("casing") ? 1.7 : 0;
  const values = id.includes("highway")
    ? [0.8, 2.4, 7]
    : id.includes("major") || id.includes("link")
      ? [0.45, 1.8, 5.5]
      : id.includes("minor")
        ? [0.15, 0.8, 3.8]
        : [0.1, 0.55, 2.8];
  return ["interpolate", ["linear"], ["zoom"], 5, values[0] * factor + casing, 11, values[1] * factor + casing, 17, values[2] * factor + casing];
}

function styleLayer(layer: LayerSpecification, schema: MapTileSchema, mode: RouteCraftMapMode): LayerSpecification | null {
  if (layer.type === "background") return layer;
  const mappedSourceLayer = schemaLayerFor(layer, schema);
  if (!mappedSourceLayer) return null;
  if (mode === "driver" && layer.id === "pois") return null;

  let result = { ...layer, "source-layer": mappedSourceLayer } as LayerSpecification;
  if (result.id === "address_label") {
    result = { ...result, minzoom: HOUSE_NUMBER_MIN_ZOOM } as LayerSpecification;
  }
  if (result.type === "line" && result.id.startsWith("roads_") && result.id !== "roads_rail" && !result.id.includes("runway") && !result.id.includes("taxiway")) {
    const paint = { ...(result.paint ?? {}) } as Record<string, unknown>;
    paint["line-width"] = roadWidth(result.id, mode);
    if (result.id.includes("tunnel")) paint["line-opacity"] = mode === "driver" ? 0.55 : 0.42;
    result = { ...result, paint } as LayerSpecification;
  }
  if (result.type === "symbol") {
    const paint = { ...(result.paint ?? {}) } as Record<string, unknown>;
    if (paint["text-color"] !== undefined) paint["text-halo-width"] = mode === "driver" ? 2.2 : 1.5;
    const layout = { ...(result.layout ?? {}) } as Record<string, unknown>;
    if (mode === "driver" && (result.id.startsWith("roads_labels") || result.id === "roads_shields")) {
      layout["text-size"] = result.id.includes("major")
        ? ["interpolate", ["linear"], ["zoom"], 10, 12, 16, 19]
        : ["interpolate", ["linear"], ["zoom"], 13, 11, 18, 17];
      layout["symbol-spacing"] = 320;
    }
    result = { ...result, paint, layout } as LayerSpecification;
  }
  return result;
}

export function createRouteCraftMapStyle(options: RouteCraftMapStyleOptions): StyleSpecification {
  const origin = typeof window === "undefined" ? "http://localhost" : window.location.origin;
  const glyphs = options.glyphsUrl ?? `${origin}/map-assets/fonts/{fontstack}/{range}.pbf`;
  const sprite = options.spriteUrl ?? `${origin}/map-assets/sprites/v4/${options.theme}`;
  const flavor = routeCraftFlavor(options.theme);
  const fallbackBackground = options.theme === "dark" ? "#111718" : "#dfe8e3";
  if (!options.sourceUrl) {
    return {
      version: 8,
      metadata: { "routecraft:theme": options.theme, "routecraft:mode": options.mode },
      sources: {},
      layers: [{ id: "offline-background", type: "background", paint: { "background-color": fallbackBackground } }],
    };
  }

  const baseLayers = layers(options.sourceId, flavor, { lang: "ru" })
    .map((layer) => styleLayer(layer, options.schema, options.mode))
    .filter((layer): layer is LayerSpecification => Boolean(layer));
  return {
    version: 8,
    metadata: {
      "routecraft:theme": options.theme,
      "routecraft:mode": options.mode,
      "routecraft:schema": options.schema,
    },
    glyphs,
    sprite,
    sources: {
      [options.sourceId]: {
        type: "vector",
        url: options.sourceUrl,
        attribution,
      },
    },
    layers: baseLayers,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : typeof error === "string" ? error : "";
}

export function isGlyphStyleAssetError(error: unknown): boolean {
  return /(?:glyph|fontstack|\.pbf)/i.test(errorMessage(error));
}

export function isSpriteStyleAssetError(error: unknown): boolean {
  return /(?:sprite|map-assets\/sprites)/i.test(errorMessage(error));
}

export function isOfflineStyleAssetError(error: unknown): boolean {
  return isGlyphStyleAssetError(error) || isSpriteStyleAssetError(error) || /map-assets/i.test(errorMessage(error));
}

export function isBasemapSourceError(error: unknown, sourceId?: string): boolean {
  if (sourceId && sourceId !== "routecraft-basemap") return false;
  if (sourceId === "routecraft-basemap") return true;
  return !isOfflineStyleAssetError(error)
    && /(?:pmtiles|tile source|source.*load|failed to fetch|networkerror|range request)/i.test(errorMessage(error));
}
