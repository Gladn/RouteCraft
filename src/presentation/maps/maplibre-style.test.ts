import { describe, expect, it } from "vitest";
import {
  createRouteCraftMapStyle,
  isBasemapSourceError,
  isOfflineStyleAssetError,
} from "./maplibre-style";
import {
  PROTOMAPS_V4_VECTOR_LAYERS,
  resolveMapTileSchema,
  type MapTileSchema,
} from "./map-tile-schema";
import { HOUSE_NUMBER_MIN_ZOOM } from "./map-detail-levels";

const sourceUrl = "pmtiles://https://maps.test/world.pmtiles";
const fullSchema = resolveMapTileSchema(PROTOMAPS_V4_VECTOR_LAYERS);

function style(theme: "light" | "dark" = "dark", mode: "default" | "driver" = "default", schema: MapTileSchema = fullSchema, url: string | null = sourceUrl) {
  return createRouteCraftMapStyle({ sourceUrl: url, sourceId: "routecraft-basemap", schema, theme, mode });
}

function referencedSourceLayers(schema: MapTileSchema) {
  return style("dark", "default", schema).layers.flatMap((layer) => "source-layer" in layer && layer["source-layer"] ? [layer["source-layer"]] : []);
}

describe("RouteCraft MapLibre style", () => {
  it("never references a source layer missing from the resolved schema", () => {
    const schema = resolveMapTileSchema(["earth", "water", "roads", "places"]);
    const available = new Set(Object.values(schema));
    expect(referencedSourceLayers(schema).every((layer) => available.has(layer))).toBe(true);
  });

  it("keeps base roads", () => {
    expect(style().layers.some((layer) => layer.id === "roads_major" && layer.type === "line")).toBe(true);
  });

  it("keeps labels and local glyphs", () => {
    const value = style();
    expect(value.glyphs).toBe("http://localhost/map-assets/fonts/{fontstack}/{range}.pbf");
    expect(value.layers.some((layer) => layer.type === "symbol")).toBe(true);
  });

  it("shows house numbers once the map reaches the detailed point scale", () => {
    const addressLayer = style().layers.find((layer) => layer.id === "address_label");
    expect(addressLayer).toMatchObject({ type: "symbol", minzoom: HOUSE_NUMBER_MIN_ZOOM, "source-layer": "buildings" });
  });

  it("keeps symbol layers in an OPFS offline style", () => {
    const value = style("dark", "default", fullSchema, "pmtiles://opfs://routecraft/maps/almaty.pmtiles");
    expect(value.layers.some((layer) => layer.type === "symbol")).toBe(true);
  });

  it("creates a contrasting valid light style", () => {
    const value = style("light");
    const background = value.layers.find((layer) => layer.id === "background");
    const water = value.layers.find((layer) => layer.id === "water");
    expect(value.version).toBe(8);
    expect(background?.type === "background" && background.paint?.["background-color"]).toBe("#dfe8e3");
    expect(water?.type === "fill" && water.paint?.["fill-color"]).toBe("#9bd3e8");
  });

  it("creates a real dark style and dark local sprite", () => {
    const value = style("dark");
    expect(value.sprite).toBe("http://localhost/map-assets/sprites/v4/dark");
    expect((value.metadata as Record<string, unknown> | undefined)?.["routecraft:theme"]).toBe("dark");
    expect(value.layers.some((layer) => layer.id === "roads_highway")).toBe(true);
  });

  it("creates a driver style with roads and labels but without distracting POIs", () => {
    const value = style("dark", "driver");
    expect((value.metadata as Record<string, unknown> | undefined)?.["routecraft:mode"]).toBe("driver");
    expect(value.layers.some((layer) => layer.id === "roads_major")).toBe(true);
    expect(value.layers.some((layer) => layer.id === "roads_labels_major" && layer.type === "symbol")).toBe(true);
    expect(value.layers.some((layer) => layer.id === "pois")).toBe(false);
  });

  it("omits building style layers when buildings are absent", () => {
    const schema = resolveMapTileSchema(PROTOMAPS_V4_VECTOR_LAYERS.filter((layer) => layer !== "buildings"));
    expect(style("dark", "default", schema).layers.some((layer) => "source-layer" in layer && layer["source-layer"] === "buildings")).toBe(false);
  });

  it("omits POI style layers when POIs are absent", () => {
    const schema = resolveMapTileSchema(PROTOMAPS_V4_VECTOR_LAYERS.filter((layer) => layer !== "pois"));
    expect(style("dark", "default", schema).layers.some((layer) => layer.id === "pois")).toBe(false);
  });

  it("remaps road geometry and labels to alternative source layers", () => {
    const schema = resolveMapTileSchema(["earth", "transportation", "transportation_name"]);
    const value = style("light", "default", schema);
    const road = value.layers.find((layer) => layer.id === "roads_major");
    const roadLabel = value.layers.find((layer) => layer.id === "roads_labels_major");
    expect(road && "source-layer" in road ? road["source-layer"] : undefined).toBe("transportation");
    expect(roadLabel && "source-layer" in roadLabel ? roadLabel["source-layer"] : undefined).toBe("transportation_name");
  });

  it("creates a minimal non-crashing background when there is no compatible schema", () => {
    const value = style("dark", "default", {});
    expect(value.layers).toEqual([expect.objectContaining({ id: "background", type: "background" })]);
  });

  it("recognizes controlled local style asset failures", () => {
    expect(isOfflineStyleAssetError(new Error("Failed to load glyph range"))).toBe(true);
    expect(isOfflineStyleAssetError(new Error("PMTiles header unavailable"))).toBe(false);
  });

  it("distinguishes a basemap source failure from a glyph failure", () => {
    expect(isBasemapSourceError(new Error("PMTiles Range request failed"))).toBe(true);
    expect(isBasemapSourceError(new Error("unknown"), "routecraft-basemap")).toBe(true);
    expect(isBasemapSourceError(new Error("unknown"), "route-overlay")).toBe(false);
    expect(isBasemapSourceError(new Error("Failed to load glyph range"))).toBe(false);
  });
});
