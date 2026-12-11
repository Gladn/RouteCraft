import { access, open, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PMTiles } from "pmtiles";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultSource = process.env.NEXT_PUBLIC_BASEMAP_PMTILES_URL
  ?? "https://data.source.coop/protomaps/openstreetmap/v4.pmtiles";
const fonts = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"];
const glyphRanges = ["0-255", "1024-1279", "8192-8447"];

class NodeFileRangeSource {
  constructor(path) { this.path = path; }
  getKey() { return this.path; }
  async getBytes(offset, length, signal) {
    signal?.throwIfAborted();
    const handle = await open(this.path, "r");
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      signal?.throwIfAborted();
      const view = buffer.subarray(0, bytesRead);
      const file = await handle.stat();
      return {
        data: view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength),
        etag: `${file.size}:${file.mtimeMs}`,
      };
    } finally {
      await handle.close();
    }
  }
}

async function localAsset(path) {
  try {
    await access(path);
    const value = await stat(path);
    return { available: true, bytes: value.size };
  } catch {
    return { available: false, bytes: 0 };
  }
}

async function remoteAsset(url) {
  try {
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
    return { available: response.ok, status: response.status, bytes: Number(response.headers.get("content-length") ?? 0) };
  } catch (error) {
    return { available: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function inspectAssets(options = {}) {
  const glyphs = [];
  for (const font of fonts) {
    for (const range of glyphRanges) {
      const target = options.glyphsUrl
        ? options.glyphsUrl.replace("{fontstack}", encodeURIComponent(font)).replace("{range}", range)
        : join(projectRoot, "public", "map-assets", "fonts", font, `${range}.pbf`);
      glyphs.push({ font, range, target, ...(options.glyphsUrl ? await remoteAsset(target) : await localAsset(target)) });
    }
  }
  const sprites = [];
  for (const theme of ["light", "dark"]) {
    for (const suffix of [".json", ".png", "@2x.json", "@2x.png"]) {
      const target = options.spriteUrl
        ? `${options.spriteUrl.replace("{theme}", theme)}${suffix}`
        : join(projectRoot, "public", "map-assets", "sprites", "v4", `${theme}${suffix}`);
      sprites.push({ theme, target, ...(options.spriteUrl ? await remoteAsset(target) : await localAsset(target)) });
    }
  }
  return { glyphs, sprites };
}

function tileTypeName(tileType) {
  return ({ 0: "unknown", 1: "MVT", 2: "PNG", 3: "JPEG", 4: "WEBP", 5: "AVIF" })[tileType] ?? `unknown (${tileType})`;
}

export async function inspectMapSource(source = defaultSource, options = {}) {
  const remote = /^https?:\/\//i.test(source);
  const target = remote ? source : resolve(projectRoot, isAbsolute(source) ? source : source);
  const archive = new PMTiles(remote ? target : new NodeFileRangeSource(target));
  const [header, metadata, assets] = await Promise.all([
    archive.getHeader(),
    archive.getMetadata(),
    inspectAssets(options),
  ]);
  const vectorLayers = Array.isArray(metadata?.vector_layers) ? metadata.vector_layers : [];
  return {
    source: target,
    sourceKind: remote ? "remote" : "local",
    pmtiles: {
      specificationVersion: header.specVersion,
      archiveVersion: typeof metadata?.version === "string" ? metadata.version : null,
      name: typeof metadata?.name === "string" ? metadata.name : null,
      bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
      center: [header.centerLon, header.centerLat, header.centerZoom],
      minZoom: header.minZoom,
      maxZoom: header.maxZoom,
      tileType: tileTypeName(header.tileType),
      tileCompression: header.tileCompression,
      addressedTiles: header.numAddressedTiles,
    },
    vectorLayers: vectorLayers.map((layer) => ({
      id: layer.id,
      minZoom: layer.minzoom ?? null,
      maxZoom: layer.maxzoom ?? null,
      fields: layer.fields ?? {},
    })),
    assets: {
      glyphsAvailable: assets.glyphs.every((asset) => asset.available),
      spritesAvailable: assets.sprites.every((asset) => asset.available),
      glyphs: assets.glyphs,
      sprites: assets.sprites,
    },
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const source = args.find((arg) => !arg.startsWith("--")) ?? defaultSource;
  const glyphsUrl = args.find((arg) => arg.startsWith("--glyphs="))?.slice("--glyphs=".length);
  const spriteUrl = args.find((arg) => arg.startsWith("--sprites="))?.slice("--sprites=".length);
  try {
    console.log(JSON.stringify(await inspectMapSource(source, { glyphsUrl, spriteUrl }), null, 2));
  } catch (error) {
    console.error(`Не удалось проверить источник карты: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
