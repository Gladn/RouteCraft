import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const template = await readFile(join(root, "e2e", "fixtures", "test-routecraft.pmtiles"));
const output = join(root, "e2e", "fixtures", "routecraft-map-v4.pmtiles");
const tripOutput = join(root, "e2e", "fixtures", "routecraft-trip-map-v4.pmtiles");
const detailOutput = join(root, "e2e", "fixtures", "routecraft-detail-map-v4.pmtiles");

function varint(value) {
  let current = BigInt(value);
  const bytes = [];
  while (current >= 0x80n) {
    bytes.push(Number(current & 0x7fn) | 0x80);
    current >>= 7n;
  }
  bytes.push(Number(current));
  return Buffer.from(bytes);
}

function tag(field, wire) { return varint((field << 3) | wire); }
function uintField(field, value) { return Buffer.concat([tag(field, 0), varint(value)]); }
function bytesField(field, value) { return Buffer.concat([tag(field, 2), varint(value.length), value]); }
function stringField(field, value) { return bytesField(field, Buffer.from(value, "utf8")); }
function doubleField(field, value) { const buffer = Buffer.alloc(8); buffer.writeDoubleLE(value); return Buffer.concat([tag(field, 1), buffer]); }
function zigzag(value) { return value < 0 ? -value * 2 - 1 : value * 2; }

function pointGeometry(x, y) { return [9, zigzag(x), zigzag(y)]; }
function lineGeometry(points) {
  const values = [9, zigzag(points[0][0]), zigzag(points[0][1]), ((points.length - 1) << 3) | 2];
  let [x, y] = points[0];
  for (const [nextX, nextY] of points.slice(1)) {
    values.push(zigzag(nextX - x), zigzag(nextY - y));
    x = nextX; y = nextY;
  }
  return values;
}
function polygonGeometry([left, top, right, bottom]) {
  return [...lineGeometry([[left, top], [right, top], [right, bottom], [left, bottom]]), 15];
}

function encodeValue(value) {
  if (typeof value === "string") return stringField(1, value);
  if (typeof value === "boolean") return uintField(7, value ? 1 : 0);
  return doubleField(3, value);
}

function encodeLayer(name, definitions) {
  const keys = [];
  const values = [];
  const keyIndex = new Map();
  const valueIndex = new Map();
  const features = definitions.map((definition, featureIndex) => {
    const tags = [];
    for (const [key, value] of Object.entries(definition.properties ?? {})) {
      if (!keyIndex.has(key)) { keyIndex.set(key, keys.length); keys.push(key); }
      const valueKey = `${typeof value}:${String(value)}`;
      if (!valueIndex.has(valueKey)) { valueIndex.set(valueKey, values.length); values.push(value); }
      tags.push(keyIndex.get(key), valueIndex.get(valueKey));
    }
    return Buffer.concat([
      uintField(1, featureIndex + 1),
      tags.length ? bytesField(2, Buffer.concat(tags.map(varint))) : Buffer.alloc(0),
      uintField(3, definition.type),
      bytesField(4, Buffer.concat(definition.geometry.map(varint))),
    ]);
  });
  return Buffer.concat([
    stringField(1, name),
    ...features.map((feature) => bytesField(2, feature)),
    ...keys.map((key) => stringField(3, key)),
    ...values.map((value) => bytesField(4, encodeValue(value))),
    uintField(5, 4096),
    uintField(15, 2),
  ]);
}

const layers = [
  ["earth", [{ type: 3, geometry: polygonGeometry([0, 0, 4095, 4095]), properties: { kind: "land" } }]],
  ["landcover", [{ type: 3, geometry: polygonGeometry([2032, 2031, 2045, 2043]), properties: { kind: "forest" } }]],
  ["landuse", [
    { type: 3, geometry: polygonGeometry([2034, 2033, 2043, 2042]), properties: { kind: "park", sort_rank: 1 } },
    { type: 3, geometry: polygonGeometry([2055, 2033, 2064, 2041]), properties: { kind: "industrial", sort_rank: 2 } },
  ]],
  ["water", [{ type: 3, geometry: polygonGeometry([2028, 2045, 2068, 2050]), properties: { kind: "lake", min_zoom: 0, name: "Синяя река", "name:ru": "Синяя река" } }]],
  ["buildings", [
    { type: 3, geometry: polygonGeometry([2045, 2037, 2048, 2040]), properties: { kind: "building", sort_rank: 1 } },
    { type: 3, geometry: polygonGeometry([2050, 2038, 2053, 2042]), properties: { kind: "building", sort_rank: 1 } },
    { type: 3, geometry: polygonGeometry([2057, 2042, 2061, 2045]), properties: { kind: "building", sort_rank: 1 } },
    { type: 1, geometry: pointGeometry(2053, 2043), properties: { kind: "address", addr_housenumber: "42" } },
  ]],
  ["roads", [
    { type: 2, geometry: lineGeometry([[2028, 2044], [2068, 2044]]), properties: { kind: "highway", kind_detail: "motorway", min_zoom: 3, name: "Route M-5", "name:ru": "Трасса М-5", ref: "M-5", shield_text: "M-5" } },
    { type: 2, geometry: lineGeometry([[2054, 2028], [2054, 2068]]), properties: { kind: "major_road", kind_detail: "primary", min_zoom: 5, name: "Main street", "name:ru": "Главная улица" } },
    { type: 2, geometry: lineGeometry([[2030, 2038], [2066, 2042]]), properties: { kind: "minor_road", kind_detail: "residential", min_zoom: 10, name: "Park street", "name:ru": "Парковая улица" } },
    { type: 2, geometry: lineGeometry([[2032, 2064], [2065, 2031]]), properties: { kind: "rail", kind_detail: "rail", min_zoom: 8 } },
  ]],
  ["boundaries", [{ type: 2, geometry: lineGeometry([[2030, 2030], [2066, 2066]]), properties: { kind: "country", kind_detail: 2, disputed: false, sort_rank: 1 } }]],
  ["places", [{ type: 1, geometry: pointGeometry(2052, 2040), properties: { kind: "locality", kind_detail: "city", min_zoom: 1, name: "Тестоград", "name:ru": "Тестоград", population_rank: 5 } }]],
  ["pois", [{ type: 1, geometry: pointGeometry(2040, 2038), properties: { kind: "park", kind_detail: "park", min_zoom: 5, name: "Центральный парк", "name:ru": "Центральный парк" } }]],
];

const tile = Buffer.concat(layers.map(([name, features]) => bytesField(3, encodeLayer(name, features))));
const compressedTile = gzipSync(tile, { level: 9 });
function zoomStartTileId(zoom) {
  return zoom === 0 ? 0 : (4 ** zoom - 1) / 3;
}

function serializeRootDirectory(maxZoom) {
  const entries = Array.from({ length: maxZoom + 1 }, (_, zoom) => ({
    tileId: zoomStartTileId(zoom),
    runLength: 4 ** zoom,
  }));
  return Buffer.concat([
    varint(entries.length),
    ...entries.map((entry, index) => varint(entry.tileId - (entries[index - 1]?.tileId ?? 0))),
    ...entries.map((entry) => varint(entry.runLength)),
    ...entries.map(() => varint(compressedTile.length)),
    // Every zoom level reuses the same deterministic tile payload at offset zero.
    ...entries.map(() => varint(1)),
  ]);
}

function buildArchive(maxZoom, name) {
  const metadata = {
    name,
    description: "Synthetic Protomaps v4-compatible layers for browser screenshots",
    version: "4.14.3-test",
    type: "baselayer",
    vector_layers: layers.map(([id, features]) => ({
      id,
      minzoom: 0,
      maxzoom: maxZoom,
      fields: Object.fromEntries([...new Set(features.flatMap((feature) => Object.keys(feature.properties ?? {})))].map((field) => [field, "String"])),
    })),
    attribution: "© OpenStreetMap contributors",
  };
  const compressedMetadata = gzipSync(Buffer.from(JSON.stringify(metadata)), { level: 9 });
  const compressedRoot = gzipSync(serializeRootDirectory(maxZoom), { level: 9 });
  const header = Buffer.from(template.subarray(0, 127));
  const metadataOffset = 127 + compressedRoot.length;
  const tileOffset = metadataOffset + compressedMetadata.length;
  header.writeBigUInt64LE(127n, 8);
  header.writeBigUInt64LE(BigInt(compressedRoot.length), 16);
  header.writeBigUInt64LE(BigInt(metadataOffset), 24);
  header.writeBigUInt64LE(BigInt(compressedMetadata.length), 32);
  header.writeBigUInt64LE(0n, 40);
  header.writeBigUInt64LE(0n, 48);
  header.writeBigUInt64LE(BigInt(tileOffset), 56);
  header.writeBigUInt64LE(BigInt(compressedTile.length), 64);
  header.writeBigUInt64LE(BigInt((4 ** (maxZoom + 1) - 1) / 3), 72);
  header.writeBigUInt64LE(BigInt(maxZoom + 1), 80);
  header.writeBigUInt64LE(1n, 88);
  header.writeUInt8(0, 100);
  header.writeUInt8(maxZoom, 101);
  return Buffer.concat([header, compressedRoot, compressedMetadata, compressedTile]);
}

await Promise.all([
  writeFile(output, buildArchive(0, "RouteCraft deterministic visual fixture")),
  writeFile(tripOutput, buildArchive(14, "RouteCraft detailed trip fixture")),
  writeFile(detailOutput, buildArchive(18, "RouteCraft stop detail fixture")),
]);
console.log(`Visual PMTiles fixtures written: ${output}, ${tripOutput}, ${detailOutput}`);
