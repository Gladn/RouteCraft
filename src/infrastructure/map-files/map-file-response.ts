import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { Readable } from "node:stream";
import regionsConfig from "../../../config/offline-regions.json";
import { parseSingleByteRange } from "./http-byte-range";
import { resolveMapRequestPath } from "./secure-map-path";

type MapResponseOptions = {
  mapsPath?: string;
  manifestPath?: string;
};

const FALLBACK_MANIFEST = JSON.stringify({
  version: 1,
  regions: regionsConfig.regions.map((region) => ({
    id: region.id,
    country: region.country,
    name: region.name,
    version: "not-installed",
    url: `/maps/${region.country.toLowerCase()}/${region.id}.pmtiles`,
    fileName: `${region.id}.pmtiles`,
    sizeBytes: 0,
    bounds: region.bounds,
    minZoom: region.minZoom,
    maxZoom: region.maxZoom,
    available: false,
  })),
});

function matchesCacheValidator(request: Request, etag: string, lastModified: string): boolean {
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch) return ifNoneMatch.split(",").map((part) => part.trim()).includes(etag);
  const ifModifiedSince = request.headers.get("if-modified-since");
  if (!ifModifiedSince) return false;
  const parsed = Date.parse(ifModifiedSince);
  return Number.isFinite(parsed) && Date.parse(lastModified) <= parsed;
}

function baseHeaders(kind: "manifest" | "pmtiles", etag: string, lastModified?: string): Headers {
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": kind === "pmtiles"
      ? "public, max-age=31536000, immutable"
      : "no-cache, must-revalidate",
    "Content-Type": kind === "pmtiles" ? "application/octet-stream" : "application/json; charset=utf-8",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
  });
  if (lastModified) headers.set("Last-Modified", lastModified);
  return headers;
}

function fallbackManifestResponse(request: Request): Response {
  const etag = `"fallback-${createHash("sha256").update(FALLBACK_MANIFEST).digest("hex").slice(0, 16)}"`;
  const headers = baseHeaders("manifest", etag);
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  headers.set("Content-Length", String(Buffer.byteLength(FALLBACK_MANIFEST)));
  return new Response(request.method === "HEAD" ? null : FALLBACK_MANIFEST, { status: 200, headers });
}

export async function createMapFileResponse(
  request: Request,
  rawParts: readonly string[],
  options: MapResponseOptions = {},
): Promise<Response> {
  const mapsPath = resolve(/* turbopackIgnore: true */
    options.mapsPath
    ?? process.env.ROUTECRAFT_MAPS_PATH
    ?? join(/* turbopackIgnore: true */ process.cwd(), "public", "maps"),
  );
  let filePath: string;
  try {
    filePath = resolveMapRequestPath(mapsPath, rawParts);
  } catch {
    return Response.json({ error: "Недопустимый путь карты." }, { status: 400 });
  }

  const isManifest = rawParts.length === 1 && rawParts[0] === "manifest.json";
  if (isManifest) {
    const configuredManifest = resolve(/* turbopackIgnore: true */
      options.manifestPath
      ?? process.env.ROUTECRAFT_MAPS_MANIFEST_PATH
      ?? join(/* turbopackIgnore: true */ mapsPath, "manifest.json"),
    );
    const manifestRelativePath = relative(mapsPath, configuredManifest);
    if (!manifestRelativePath || manifestRelativePath.startsWith("..") || isAbsolute(manifestRelativePath)) {
      return Response.json({ error: "Некорректный путь manifest." }, { status: 500 });
    }
    filePath = configuredManifest;
  }

  let fileStats;
  try {
    fileStats = await stat(/* turbopackIgnore: true */ filePath);
    if (!fileStats.isFile()) throw new Error("not a file");
  } catch {
    return isManifest
      ? fallbackManifestResponse(request)
      : Response.json({ error: "Файл карты не найден." }, { status: 404 });
  }

  const kind = isManifest ? "manifest" : "pmtiles";
  const etag = `"${fileStats.size.toString(16)}-${Math.trunc(fileStats.mtimeMs).toString(16)}"`;
  const lastModified = fileStats.mtime.toUTCString();
  const headers = baseHeaders(kind, etag, lastModified);
  if (matchesCacheValidator(request, etag, lastModified)) return new Response(null, { status: 304, headers });

  const range = parseSingleByteRange(request.headers.get("range"), fileStats.size);
  if (range === "invalid") {
    headers.set("Content-Range", `bytes */${fileStats.size}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? fileStats.size - 1;
  const length = end - start + 1;
  headers.set("Content-Length", String(length));
  if (range) headers.set("Content-Range", `bytes ${start}-${end}/${fileStats.size}`);
  if (request.method === "HEAD") return new Response(null, { status: range ? 206 : 200, headers });

  const stream = createReadStream(/* turbopackIgnore: true */ filePath, { start, end });
  const abort = () => stream.destroy(new Error("Запрос карты отменён клиентом."));
  if (request.signal.aborted) abort();
  request.signal.addEventListener("abort", abort, { once: true });
  stream.once("close", () => request.signal.removeEventListener("abort", abort));
  return new Response(Readable.toWeb(stream) as ReadableStream, { status: range ? 206 : 200, headers });
}
