#!/usr/bin/env node

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, readdir, rename, rm, stat, statfs, unlink, writeFile } from "node:fs/promises";
import { freemem } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_CONFIG_PATH = "/app/config/offline-route-maps.json";
const DEFAULT_MAPS_PATH = "/data/routecraft/maps";
const DEFAULT_DATABASE_PATH = "/data/routecraft/db/routecraft.db";
const DEFAULT_SOURCE_URL = "https://data.source.coop/protomaps/openstreetmap/v4.pmtiles";
const METERS_PER_DEGREE_LATITUDE = 111_320;

export class CancelledJobError extends Error {
  constructor() {
    super("Подготовка офлайн-карты отменена.");
    this.name = "CancelledJobError";
  }
}

export function logWorkerEvent(level, event, details = {}) {
  const output = JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details });
  (level === "error" ? console.error : console.log)(output);
}

function squaredDistanceMeters(point, start, end = start) {
  const latitude = point[1] * Math.PI / 180;
  const lonScale = METERS_PER_DEGREE_LATITUDE * Math.cos(latitude);
  const segmentX = (end[0] - start[0]) * lonScale;
  const segmentY = (end[1] - start[1]) * METERS_PER_DEGREE_LATITUDE;
  const pointX = (point[0] - start[0]) * lonScale;
  const pointY = (point[1] - start[1]) * METERS_PER_DEGREE_LATITUDE;
  const length = segmentX * segmentX + segmentY * segmentY;
  const ratio = length ? Math.max(0, Math.min(1, (pointX * segmentX + pointY * segmentY) / length)) : 0;
  return (pointX - segmentX * ratio) ** 2 + (pointY - segmentY * ratio) ** 2;
}

export function simplifyGeometry(coordinates, toleranceMeters) {
  if (coordinates.length <= 2 || toleranceMeters <= 0) return coordinates;
  const keep = new Uint8Array(coordinates.length);
  keep[0] = 1;
  keep[coordinates.length - 1] = 1;
  const stack = [[0, coordinates.length - 1]];
  const squaredTolerance = toleranceMeters ** 2;
  while (stack.length) {
    const [startIndex, endIndex] = stack.pop();
    let furthestIndex = -1;
    let furthestDistance = squaredTolerance;
    for (let index = startIndex + 1; index < endIndex; index += 1) {
      const distance = squaredDistanceMeters(coordinates[index], coordinates[startIndex], coordinates[endIndex]);
      if (distance > furthestDistance) {
        furthestDistance = distance;
        furthestIndex = index;
      }
    }
    if (furthestIndex >= 0) {
      keep[furthestIndex] = 1;
      stack.push([startIndex, furthestIndex], [furthestIndex, endIndex]);
    }
  }
  return coordinates.filter((_, index) => keep[index]);
}

function nearestForwardIndex(route, waypoint, fromIndex, toIndex) {
  let nearest = fromIndex;
  let distance = Number.POSITIVE_INFINITY;
  for (let index = fromIndex; index <= toIndex; index += 1) {
    const candidate = squaredDistanceMeters(waypoint, route[index]);
    if (candidate < distance) { distance = candidate; nearest = index; }
  }
  return nearest;
}

export function splitRouteByStops(route, stops) {
  if (route.length < 2 || !stops.length) return [];
  const indexes = [0];
  let previous = 0;
  for (let stopIndex = 0; stopIndex < stops.length - 1; stopIndex += 1) {
    const remaining = stops.length - stopIndex - 1;
    const lastCandidate = Math.max(previous, route.length - 1 - remaining);
    const stop = stops[stopIndex].coordinates;
    const index = nearestForwardIndex(route, [stop.lon, stop.lat], previous, lastCandidate);
    indexes.push(index);
    previous = index;
  }
  indexes.push(route.length - 1);
  return indexes.slice(0, -1).map((startIndex, index) => {
    const endIndex = indexes[index + 1];
    return endIndex === startIndex ? [route[startIndex], route[startIndex]] : route.slice(startIndex, endIndex + 1);
  });
}

function segmentPolygon(start, end, radiusMeters) {
  const latitude = (start[1] + end[1]) / 2 * Math.PI / 180;
  const lonScale = METERS_PER_DEGREE_LATITUDE * Math.max(.1, Math.cos(latitude));
  const dx = (end[0] - start[0]) * lonScale;
  const dy = (end[1] - start[1]) * METERS_PER_DEGREE_LATITUDE;
  const length = Math.max(1, Math.hypot(dx, dy));
  const offsetLon = (-dy / length * radiusMeters) / lonScale;
  const offsetLat = (dx / length * radiusMeters) / METERS_PER_DEGREE_LATITUDE;
  const extendLon = (dx / length * radiusMeters) / lonScale;
  const extendLat = (dy / length * radiusMeters) / METERS_PER_DEGREE_LATITUDE;
  const a = [start[0] - extendLon, start[1] - extendLat];
  const b = [end[0] + extendLon, end[1] + extendLat];
  return [[
    [a[0] + offsetLon, a[1] + offsetLat],
    [b[0] + offsetLon, b[1] + offsetLat],
    [b[0] - offsetLon, b[1] - offsetLat],
    [a[0] - offsetLon, a[1] - offsetLat],
    [a[0] + offsetLon, a[1] + offsetLat],
  ]];
}

function circlePolygon(point, radiusMeters, vertices = 16) {
  const latitude = point.lat * Math.PI / 180;
  const lonScale = METERS_PER_DEGREE_LATITUDE * Math.max(.1, Math.cos(latitude));
  const ring = Array.from({ length: vertices }, (_, index) => {
    const angle = index / vertices * Math.PI * 2;
    return [
      point.lon + Math.cos(angle) * radiusMeters / lonScale,
      point.lat + Math.sin(angle) * radiusMeters / METERS_PER_DEGREE_LATITUDE,
    ];
  });
  ring.push(ring[0]);
  return [ring];
}

export function corridorFeatureCollection(coordinates, radiusMeters, pointZones = []) {
  const features = coordinates.slice(0, -1).map((coordinate, index) => ({
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: segmentPolygon(coordinate, coordinates[index + 1], radiusMeters) },
  }));
  pointZones.forEach((point) => features.push({
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: circlePolygon(point, point.radiusMeters ?? radiusMeters) },
  }));
  return { type: "FeatureCollection", features };
}

export function stopZonesFeatureCollection(points, radiusMeters) {
  return {
    type: "FeatureCollection",
    features: points.map((point) => ({
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: circlePolygon(point, radiusMeters) },
    })),
  };
}

export function geometryBounds(featureCollection) {
  const values = featureCollection.features.flatMap((feature) => feature.geometry.coordinates[0]);
  return values.reduce((bounds, coordinate) => [
    Math.min(bounds[0], coordinate[0]), Math.min(bounds[1], coordinate[1]),
    Math.max(bounds[2], coordinate[0]), Math.max(bounds[3], coordinate[1]),
  ], [180, 90, -180, -90]);
}

function featureBounds(featureCollection) {
  return featureCollection.features.map((feature) => geometryBounds({ type: "FeatureCollection", features: [feature] }));
}

function haversineMeters(left, right) {
  const radians = (value) => value * Math.PI / 180;
  const lat = radians(right[1] - left[1]);
  const lon = radians(right[0] - left[0]);
  const a = Math.sin(lat / 2) ** 2 + Math.cos(radians(left[1])) * Math.cos(radians(right[1])) * Math.sin(lon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateSegmentPackageBytes(leg, options, overviewRoute = leg, includeOverview = true) {
  const length = leg.slice(0, -1).reduce((sum, point, index) => sum + haversineMeters(point, leg[index + 1]), 0);
  const overviewLength = includeOverview
    ? overviewRoute.slice(0, -1).reduce((sum, point, index) => sum + haversineMeters(point, overviewRoute[index + 1]), 0)
    : 0;
  const corridorArea = length * options.corridorMeters * 2;
  const stopArea = Math.PI * options.stopRadiusMeters ** 2 * 2;
  const stopDetailArea = Math.PI * options.stopDetailRadiusMeters ** 2 * 2;
  const overviewArea = overviewLength * options.overviewCorridorMeters * 2;
  const estimatedTiles = (area, minZoom, maxZoom) => {
    let tiles = 0;
    for (let zoom = minZoom; zoom <= maxZoom; zoom += 1) {
      const tileWidth = 40_075_016 / 2 ** zoom;
      tiles += area / (tileWidth * tileWidth) * 1.35;
    }
    return tiles;
  };
  const tiles = (includeOverview ? estimatedTiles(overviewArea, options.overviewMinZoom, options.overviewMaxZoom) : 0)
    + estimatedTiles(corridorArea, options.overviewMaxZoom + 1, options.corridorMaxZoom)
    + estimatedTiles(stopArea, options.corridorMaxZoom + 1, options.stopDetailMinZoom - 1)
    + estimatedTiles(stopDetailArea, options.stopDetailMinZoom, options.stopMaxZoom);
  return Math.max(256 * 1024, Math.ceil(tiles * 18_000));
}

export function buildTieredExtractionPlan(options, overview, corridor, stops, stopDetails, includeOverview = true) {
  return [
    ...(includeOverview ? [{ name: "overview", region: overview, min: options.overviewMinZoom, max: options.overviewMaxZoom }] : []),
    { name: "corridor", region: corridor, min: options.overviewMaxZoom + 1, max: options.corridorMaxZoom },
    { name: "stops", region: stops, min: options.corridorMaxZoom + 1, max: options.stopDetailMinZoom - 1 },
    { name: "stop-details", region: stopDetails, min: options.stopDetailMinZoom, max: options.stopMaxZoom },
  ];
}

export function buildSegmentCoverage(options, overview, corridor, stops, stopDetails, includeOverview = true) {
  return {
    ...(includeOverview ? { overview: { bounds: geometryBounds(overview), minZoom: options.overviewMinZoom, maxZoom: options.overviewMaxZoom } } : {}),
    corridor: { bounds: geometryBounds(corridor), minZoom: options.overviewMaxZoom + 1, maxZoom: options.corridorMaxZoom },
    stops: { bounds: geometryBounds(stops), zones: featureBounds(stops), minZoom: options.corridorMaxZoom + 1, maxZoom: options.stopDetailMinZoom - 1 },
    stopDetail: { bounds: geometryBounds(stopDetails), zones: featureBounds(stopDetails), minZoom: options.stopDetailMinZoom, maxZoom: options.stopMaxZoom },
  };
}

export function runProcess(command, args, timeoutMs, shouldCancel) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let cancellationRequested = false;
    let forceKillTimer;
    const append = (value, chunk) => `${value}${chunk}`.slice(-1024 * 1024);
    child.stdout.on("data", (chunk) => { stdout = append(stdout, chunk.toString()); });
    child.stderr.on("data", (chunk) => { stderr = append(stderr, chunk.toString()); });
    const terminate = () => {
      if (cancellationRequested) return;
      cancellationRequested = true;
      child.kill("SIGTERM");
      forceKillTimer = setTimeout(() => child.kill("SIGKILL"), 2_000);
      forceKillTimer.unref();
    };
    const cancellationPoll = shouldCancel ? setInterval(() => {
      try { if (shouldCancel()) terminate(); } catch { /* cancellation polling must not hide process output */ }
    }, 200) : null;
    cancellationPoll?.unref();
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5_000).unref();
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timeout);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      if (cancellationPoll) clearInterval(cancellationPoll);
    };
    child.once("error", (error) => { cleanup(); reject(error); });
    child.once("close", (code) => {
      cleanup();
      if (cancellationRequested) reject(new CancelledJobError());
      else if (code === 0) resolvePromise({ stdout, stderr });
      else reject(new Error(`${basename(command)} завершился с кодом ${String(code)}: ${stderr || stdout}`));
    });
  });
}

export async function sha256File(path, shouldCancel) {
  const hash = createHash("sha256");
  await new Promise((resolvePromise, reject) => {
    const stream = createReadStream(path, { highWaterMark: 1024 * 1024 });
    stream.on("data", (chunk) => {
      if (shouldCancel?.()) stream.destroy(new CancelledJobError());
      else hash.update(chunk);
    });
    stream.once("error", reject);
    stream.once("end", resolvePromise);
  });
  return hash.digest("hex");
}

export async function validatePmtiles(path, expectedBounds, options, run = runProcess, shouldCancel) {
  const file = await stat(path);
  if (!file.isFile() || file.size <= 127) throw new Error("Подготовленный PMTiles пуст.");
  const handle = await open(path, "r");
  const bytes = Buffer.alloc(127);
  try { await handle.read(bytes, 0, 127, 0); } finally { await handle.close(); }
  if (bytes.subarray(0, 7).toString("ascii") !== "PMTiles" || bytes[7] !== 3) throw new Error("Некорректный PMTiles v3 header.");
  const rootOffset = Number(bytes.readBigUInt64LE(8));
  const rootLength = Number(bytes.readBigUInt64LE(16));
  if (rootOffset < 127 || rootLength <= 0 || rootOffset + rootLength > file.size) throw new Error("Некорректный root directory PMTiles.");
  await run(options.pmtilesBin, ["verify", path], options.taskTimeoutMs, shouldCancel);
  const shown = await run(options.pmtilesBin, ["show", path, "--header-json"], options.taskTimeoutMs, shouldCancel);
  const header = JSON.parse(shown.stdout);
  const expectedMinZoom = options.expectedMinZoom ?? options.overviewMinZoom;
  const expectedMaxZoom = options.expectedMaxZoom ?? options.stopMaxZoom;
  if (header.minzoom !== expectedMinZoom || header.maxzoom !== expectedMaxZoom) throw new Error("PMTiles содержит неожиданный диапазон zoom.");
  if (!Array.isArray(header.bounds) || header.bounds.length !== 4) throw new Error("PMTiles не содержит bounds.");
  const tolerance = .05;
  if (header.bounds[0] > expectedBounds[0] + tolerance || header.bounds[1] > expectedBounds[1] + tolerance || header.bounds[2] < expectedBounds[2] - tolerance || header.bounds[3] < expectedBounds[3] - tolerance) {
    throw new Error("PMTiles не покрывает коридор этапа.");
  }
  return { sizeBytes: file.size, bounds: header.bounds };
}

function migrateJobPayloadToNullable(database) {
  const payload = database.prepare("PRAGMA table_info(offline_map_jobs)").all().find((column) => column.name === "payload");
  if (!payload?.notnull) return;
  const foreignKeysEnabled = database.prepare("PRAGMA foreign_keys").get().foreign_keys === 1;
  if (foreignKeysEnabled) database.exec("PRAGMA foreign_keys = OFF");
  try {
    database.exec("BEGIN IMMEDIATE");
    try {
      database.exec(`
      CREATE TABLE offline_map_jobs_nullable (
        id TEXT PRIMARY KEY, route_id TEXT NOT NULL, route_revision TEXT NOT NULL, payload TEXT,
        status TEXT NOT NULL, stage TEXT, error TEXT, created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
      );
      INSERT INTO offline_map_jobs_nullable
        (id, route_id, route_revision, payload, status, stage, error, created_at, updated_at, expires_at)
        SELECT id, route_id, route_revision, payload, status, stage, error, created_at, updated_at, expires_at
        FROM offline_map_jobs;
      DROP TABLE offline_map_jobs;
      ALTER TABLE offline_map_jobs_nullable RENAME TO offline_map_jobs;
      CREATE UNIQUE INDEX offline_map_jobs_route_revision ON offline_map_jobs(route_id, route_revision);
      CREATE INDEX offline_map_jobs_status_created ON offline_map_jobs(status, created_at);
      `);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  } finally {
    if (foreignKeysEnabled) database.exec("PRAGMA foreign_keys = ON");
  }
}

export function initializeDatabase(database) {
  database.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000");
  database.exec(`
    CREATE TABLE IF NOT EXISTS offline_map_jobs (id TEXT PRIMARY KEY, route_id TEXT NOT NULL, route_revision TEXT NOT NULL, payload TEXT, status TEXT NOT NULL, stage TEXT, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS offline_map_jobs_route_revision ON offline_map_jobs(route_id, route_revision);
    CREATE INDEX IF NOT EXISTS offline_map_jobs_status_created ON offline_map_jobs(status, created_at);
    CREATE TABLE IF NOT EXISTS offline_map_packages (id TEXT PRIMARY KEY, job_id TEXT NOT NULL, route_id TEXT NOT NULL, route_revision TEXT NOT NULL, segment_index INTEGER NOT NULL, from_stop_id TEXT NOT NULL, to_stop_id TEXT NOT NULL, file_name TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, checksum TEXT, bounds TEXT NOT NULL DEFAULT '[0,0,0,0]', min_zoom INTEGER NOT NULL DEFAULT 0, max_zoom INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, created_at INTEGER NOT NULL, last_used_at INTEGER);
  `);
  migrateJobPayloadToNullable(database);
  const packageColumns = new Set(database.prepare("PRAGMA table_info(offline_map_packages)").all().map((column) => column.name));
  if (!packageColumns.has("leg_id")) database.exec("ALTER TABLE offline_map_packages ADD COLUMN leg_id TEXT");
  if (!packageColumns.has("coverage")) database.exec("ALTER TABLE offline_map_packages ADD COLUMN coverage TEXT");
}

export function cleanupTerminalJobRows(database, now = Date.now(), retentionMs) {
  if (!Number.isFinite(retentionMs) || retentionMs <= 0) throw new Error("terminal job retention должен быть задан конфигурацией worker.");
  const cutoff = now - retentionMs;
  database.exec("BEGIN IMMEDIATE");
  try {
    database.prepare("UPDATE offline_map_jobs SET payload = NULL WHERE payload IS NOT NULL AND status IN ('ready', 'partial', 'failed', 'cancelled', 'expired')").run();
    database.prepare(`DELETE FROM offline_map_packages WHERE job_id IN (
      SELECT id FROM offline_map_jobs WHERE status IN ('expired', 'cancelled', 'failed') AND updated_at < ?
    )`).run(cutoff);
    const deleted = database.prepare("DELETE FROM offline_map_jobs WHERE status IN ('expired', 'cancelled', 'failed') AND updated_at < ?").run(cutoff).changes;
    database.exec("COMMIT");
    return deleted;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function recoverInterruptedJobs(database, now = Date.now()) {
  return database.prepare(`UPDATE offline_map_jobs
    SET status = 'queued', stage = 'queued', error = NULL, updated_at = ?
    WHERE status IN ('preparing', 'validating') AND expires_at > ?`).run(now, now).changes;
}

export function claimNextJob(database, now = Date.now()) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const row = database.prepare("SELECT * FROM offline_map_jobs WHERE status = 'queued' AND expires_at > ? ORDER BY created_at LIMIT 1").get(now);
    if (!row) { database.exec("COMMIT"); return null; }
    database.prepare("UPDATE offline_map_jobs SET status = 'preparing', stage = 'preparing-route', updated_at = ?, error = NULL WHERE id = ?").run(now, row.id);
    database.exec("COMMIT");
    return { ...row, status: "preparing", stage: "preparing-route" };
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function isJobCancelled(database, jobId) {
  return database.prepare("SELECT status FROM offline_map_jobs WHERE id = ?").get(jobId)?.status === "cancelled";
}

export function throwIfJobCancelled(database, jobId) {
  if (isJobCancelled(database, jobId)) throw new CancelledJobError();
}

export async function cleanupCancelledJobArtifacts(database, routesPath, jobId) {
  const packages = database.prepare("SELECT file_name, status FROM offline_map_packages WHERE job_id = ?").all(jobId);
  for (const entry of packages) {
    const finalPath = join(routesPath, entry.file_name);
    await rm(`${finalPath}.partial`, { force: true }).catch(() => undefined);
    await rm(`${finalPath}.partial.work`, { recursive: true, force: true }).catch(() => undefined);
    if (entry.status === "ready") await rm(finalPath, { force: true }).catch(() => undefined);
  }
  database.prepare("UPDATE offline_map_packages SET status = 'cancelled' WHERE job_id = ?").run(jobId);
}

export async function cleanupExpiredServerPackages(database, routesPath, now = Date.now(), packageTtlMs) {
  if (!Number.isFinite(packageTtlMs) || packageTtlMs <= 0) throw new Error("packageTtlMs должен быть задан конфигурацией worker.");
  const accessCutoff = now - packageTtlMs;
  const jobs = database.prepare(`SELECT j.id FROM offline_map_jobs j
    WHERE (j.status NOT IN ('ready', 'partial', 'preparing', 'validating') AND j.expires_at <= ?)
      OR (j.status IN ('ready', 'partial') AND NOT EXISTS (
        SELECT 1 FROM offline_map_packages p
        WHERE p.job_id = j.id AND COALESCE(p.last_used_at, p.created_at) > ?
      ))`).all(now, accessCutoff).map((entry) => entry.id);
  return expireServerJobs(database, routesPath, jobs, now);
}

async function expireServerJobs(database, routesPath, jobIds, now = Date.now()) {
  let removedFiles = 0;
  for (const jobId of jobIds) {
    const packages = database.prepare("SELECT file_name FROM offline_map_packages WHERE job_id = ?").all(jobId);
    for (const entry of packages) {
      await rm(join(routesPath, entry.file_name), { force: true }).catch(() => undefined);
      removedFiles += 1;
    }
    database.prepare("DELETE FROM offline_map_packages WHERE job_id = ?").run(jobId);
    database.prepare("UPDATE offline_map_jobs SET payload = NULL, status = 'expired', stage = NULL, updated_at = ? WHERE id = ?").run(now, jobId);
  }
  return removedFiles;
}

export async function enforceServerCatalogLimits(database, routesPath, options, now = Date.now()) {
  const maximumBytes = options.maximumCatalogSizeBytes;
  const maximumPackages = options.maximumCatalogPackageCount;
  const reserveBytes = options.reserveBytes ?? 0;
  const reservePackages = options.reservePackages ?? 0;
  const candidates = database.prepare(`SELECT j.id,
      COALESCE(SUM(p.size_bytes), 0) AS size_bytes,
      COUNT(p.id) AS package_count,
      MAX(COALESCE(p.last_used_at, p.created_at)) AS last_accessed_at
    FROM offline_map_jobs j
    JOIN offline_map_packages p ON p.job_id = j.id
    WHERE j.status IN ('ready', 'partial') AND p.status = 'ready'
    GROUP BY j.id
    ORDER BY last_accessed_at ASC`).all();
  let catalogBytes = candidates.reduce((sum, entry) => sum + entry.size_bytes, 0);
  let packageCount = candidates.reduce((sum, entry) => sum + entry.package_count, 0);
  const removedJobIds = [];
  for (const entry of candidates) {
    if (catalogBytes + reserveBytes <= maximumBytes && packageCount + reservePackages <= maximumPackages) break;
    await expireServerJobs(database, routesPath, [entry.id], now);
    catalogBytes -= entry.size_bytes;
    packageCount -= entry.package_count;
    removedJobIds.push(entry.id);
  }
  if (catalogBytes + reserveBytes > maximumBytes || packageCount + reservePackages > maximumPackages) {
    throw new Error("Серверный каталог офлайн-карт достиг установленного лимита.");
  }
  return { catalogBytes, packageCount, removedJobIds };
}

async function cleanupStalePartials(routesPath, now = Date.now(), ttlMs = 6 * 60 * 60_000) {
  let removed = 0;
  for (const entry of await readdir(routesPath, { withFileTypes: true }).catch(() => [])) {
    if (!entry.name.includes(".partial")) continue;
    const path = join(routesPath, entry.name);
    const details = await stat(path).catch(() => null);
    if (details && now - details.mtimeMs >= ttlMs) {
      await rm(path, { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}

async function availableMemoryBytes() {
  try {
    const match = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(await readFile("/proc/meminfo", "utf8"));
    if (match) return Number(match[1]) * 1024;
  } catch { /* development host */ }
  return freemem();
}

export async function reusableSegmentPackageBytes(database, routesPath, jobId, index, fromStopId, toStopId, options, shouldCancel) {
  const packageId = `${jobId}-s${String(index + 1).padStart(3, "0")}`;
  const entry = database.prepare(`SELECT file_name, size_bytes, checksum, min_zoom, max_zoom, coverage, from_stop_id, to_stop_id
    FROM offline_map_packages WHERE id = ? AND job_id = ? AND status = 'ready'`).get(packageId, jobId);
  if (!entry) return null;
  const expectedMinZoom = index === 0 ? options.overviewMinZoom : options.overviewMaxZoom + 1;
  const metadataMatches = entry.from_stop_id === fromStopId
    && entry.to_stop_id === toStopId
    && entry.min_zoom === expectedMinZoom
    && entry.max_zoom === options.stopMaxZoom
    && entry.size_bytes > 0
    && Boolean(entry.checksum && entry.coverage);
  const finalPath = join(routesPath, entry.file_name);
  const file = metadataMatches ? await stat(finalPath).catch(() => null) : null;
  if (file?.isFile() && file.size === entry.size_bytes && basename(entry.file_name) === entry.file_name) {
    const checksum = await sha256File(finalPath, shouldCancel);
    if (checksum === entry.checksum) return entry.size_bytes;
  }
  await rm(finalPath, { force: true }).catch(() => undefined);
  database.prepare("DELETE FROM offline_map_packages WHERE id = ?").run(packageId);
  return null;
}

export function incompleteJobStatus(database, jobId) {
  const ready = database.prepare("SELECT COUNT(*) AS count FROM offline_map_packages WHERE job_id = ? AND status = 'ready'").get(jobId).count;
  return ready > 0 ? "partial" : "failed";
}

async function processSegment(context, job, payload, route, leg, index, from, to) {
  throwIfJobCancelled(context.database, job.id);
  const packageId = `${job.id}-s${String(index + 1).padStart(3, "0")}`;
  const fileName = `${packageId}.pmtiles`;
  const finalPath = join(context.routesPath, fileName);
  const partialPath = `${finalPath}.partial`;
  const working = `${partialPath}.work`;
  await rm(working, { recursive: true, force: true }).catch(() => undefined);
  await rm(partialPath, { force: true }).catch(() => undefined);
  await mkdir(working, { recursive: true });
  const createdAt = Date.now();
  const legId = `leg:${index + 1}:${from.id}:${to.id}`;
  context.database.prepare(`INSERT OR REPLACE INTO offline_map_packages
    (id, job_id, route_id, route_revision, segment_index, leg_id, from_stop_id, to_stop_id, file_name, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'preparing', ?)`)
    .run(packageId, job.id, payload.routeId, payload.routeRevision, index, legId, from.id, to.id, fileName, createdAt);
  const includeOverview = index === 0;
  const simplifiedRoute = includeOverview ? simplifyGeometry(route, context.options.geometrySimplificationMeters) : null;
  const simplifiedLeg = simplifyGeometry(leg, context.options.geometrySimplificationMeters);
  const overview = includeOverview ? corridorFeatureCollection(simplifiedRoute, context.options.overviewCorridorMeters) : null;
  const corridor = corridorFeatureCollection(simplifiedLeg, context.options.corridorMeters);
  const stopPoints = [from.coordinates, to.coordinates];
  const stops = stopZonesFeatureCollection(stopPoints, context.options.stopRadiusMeters);
  const stopDetails = stopZonesFeatureCollection(stopPoints, context.options.stopDetailRadiusMeters);
  const coverage = buildSegmentCoverage(context.options, overview, corridor, stops, stopDetails, includeOverview);
  const expectedBounds = geometryBounds(corridorFeatureCollection(simplifiedLeg, context.options.corridorMeters, [
    { ...from.coordinates, radiusMeters: context.options.stopRadiusMeters },
    { ...to.coordinates, radiusMeters: context.options.stopRadiusMeters },
  ]));
  const layers = buildTieredExtractionPlan(context.options, overview, corridor, stops, stopDetails, includeOverview);
  const parts = [];
  const shouldCancel = () => isJobCancelled(context.database, job.id);
  try {
    for (const layer of layers) {
      throwIfJobCancelled(context.database, job.id);
      const regionPath = join(working, `${layer.name}.geojson`);
      const outputPath = join(working, `${layer.name}.pmtiles`);
      await writeFile(regionPath, JSON.stringify(layer.region));
      await context.run(context.options.pmtilesBin, [
        "extract", context.sourceUrl, outputPath,
        `--region=${regionPath}`,
        `--minzoom=${layer.min}`,
        `--maxzoom=${layer.max}`,
        "--download-threads=1",
        "--overfetch=0.05",
      ], context.options.taskTimeoutMs, shouldCancel);
      parts.push(outputPath);
    }
    throwIfJobCancelled(context.database, job.id);
    await context.run(context.options.pmtilesBin, ["merge", ...parts, partialPath], context.options.taskTimeoutMs, shouldCancel);
    throwIfJobCancelled(context.database, job.id);
    context.database.prepare("UPDATE offline_map_packages SET status = 'validating' WHERE id = ?").run(packageId);
    context.database.prepare("UPDATE offline_map_jobs SET status = 'validating', stage = 'validating-map', updated_at = ? WHERE id = ? AND status != 'cancelled'").run(Date.now(), job.id);
    throwIfJobCancelled(context.database, job.id);
    const minZoom = includeOverview ? context.options.overviewMinZoom : context.options.overviewMaxZoom + 1;
    const validated = await validatePmtiles(partialPath, expectedBounds, {
      ...context.options,
      expectedMinZoom: minZoom,
    }, context.run, shouldCancel);
    throwIfJobCancelled(context.database, job.id);
    if (validated.sizeBytes > context.options.maximumPackageSizeBytes) throw new Error("Пакет этапа превышает допустимый размер.");
    const checksum = await sha256File(partialPath, shouldCancel);
    await rename(partialPath, finalPath);
    context.database.prepare(`UPDATE offline_map_packages SET status = 'ready', size_bytes = ?, checksum = ?, bounds = ?, min_zoom = ?, max_zoom = ?, coverage = ? WHERE id = ?`)
      .run(validated.sizeBytes, checksum, JSON.stringify(validated.bounds), minZoom, context.options.stopMaxZoom, JSON.stringify(coverage), packageId);
    return validated.sizeBytes;
  } catch (error) {
    await rm(partialPath, { force: true }).catch(() => undefined);
    const cancelled = error instanceof CancelledJobError || isJobCancelled(context.database, job.id);
    context.database.prepare("UPDATE offline_map_packages SET status = ? WHERE id = ?").run(cancelled ? "cancelled" : "failed", packageId);
    throw error;
  } finally {
    await rm(working, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function processJob(context, job) {
  throwIfJobCancelled(context.database, job.id);
  if (!job.payload) throw new Error("Задание офлайн-карты не содержит входную геометрию.");
  const payload = JSON.parse(job.payload);
  const route = simplifyGeometry(payload.geometry.coordinates, context.options.geometrySimplificationMeters);
  const legs = splitRouteByStops(route, payload.stops);
  if (legs.length !== payload.stops.length) throw new Error("Не удалось разделить маршрут на этапы.");
  const estimates = legs.map((leg, index) => estimateSegmentPackageBytes(leg, context.options, route, index === 0));
  if (estimates.some((size) => size > context.options.maximumPackageSizeBytes) || estimates.reduce((sum, size) => sum + size, 0) > context.options.maximumJobSizeBytes) {
    throw new Error("Офлайн-карта маршрута превышает безопасный лимит размера.");
  }
  await enforceServerCatalogLimits(context.database, context.routesPath, {
    ...context.options,
    reserveBytes: estimates.reduce((sum, size) => sum + size, 0),
    reservePackages: legs.length,
  });
  const disk = await statfs(context.routesPath, { bigint: true });
  const freeDisk = Number(disk.bavail * disk.bsize);
  if (freeDisk < context.options.minimumFreeDiskBytes + estimates.reduce((sum, size) => sum + size * 2, 0)) throw new Error("Недостаточно места на сервере для подготовки карты.");
  if (await availableMemoryBytes() < context.options.minimumFreeMemoryBytes) throw new Error("Недостаточно свободной памяти для запуска map worker.");
  throwIfJobCancelled(context.database, job.id);
  context.database.prepare("DELETE FROM offline_map_packages WHERE job_id = ? AND status != 'ready'").run(job.id);
  let totalBytes = 0;
  let from = { id: "route-start", coordinates: { lon: route[0][0], lat: route[0][1] } };
  for (let index = 0; index < legs.length; index += 1) {
    throwIfJobCancelled(context.database, job.id);
    const to = payload.stops[index];
    const retainedBytes = await reusableSegmentPackageBytes(
      context.database,
      context.routesPath,
      job.id,
      index,
      from.id,
      to.id,
      context.options,
      () => isJobCancelled(context.database, job.id),
    );
    totalBytes += retainedBytes ?? (await processSegment(context, job, payload, route, legs[index], index, from, to));
    throwIfJobCancelled(context.database, job.id);
    if (totalBytes > context.options.maximumJobSizeBytes) throw new Error("Суммарный размер пакетов маршрута превышает лимит.");
    from = to;
  }
  const now = Date.now();
  const completed = context.database.prepare("UPDATE offline_map_jobs SET payload = NULL, status = 'ready', stage = 'ready', updated_at = ?, error = NULL WHERE id = ? AND status != 'cancelled'").run(now, job.id).changes;
  if (!completed) throw new CancelledJobError();
  logWorkerEvent("info", "offline_route_map_preparation_completed", { packageId: job.id, segmentCount: legs.length, sizeBytes: totalBytes });
}

async function acquireLock(path, retry = true) {
  try {
    const handle = await open(path, "wx", 0o600);
    await handle.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    await handle.close();
    return async () => unlink(path).catch(() => undefined);
  } catch (error) {
    if (error?.code === "EEXIST" && retry) {
      const lock = await readFile(path, "utf8").then(JSON.parse).catch(() => null);
      const pid = Number(lock?.pid);
      let active = false;
      if (Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid) {
        try { process.kill(pid, 0); active = true; } catch { /* stale PID */ }
      }
      if (!active) {
        await unlink(path).catch(() => undefined);
        return acquireLock(path, false);
      }
    }
    if (error?.code === "EEXIST") throw new Error("Map worker уже запущен: обнаружен активный lock.");
    throw error;
  }
}

export async function runWorker(options = {}) {
  const mapsPath = resolve(options.mapsPath ?? process.env.ROUTECRAFT_MAPS_PATH ?? DEFAULT_MAPS_PATH);
  const routesPath = join(mapsPath, "routes");
  await mkdir(routesPath, { recursive: true });
  const config = JSON.parse(await readFile(options.configPath ?? process.env.ROUTECRAFT_ROUTE_MAP_CONFIG ?? DEFAULT_CONFIG_PATH, "utf8"));
  const database = new DatabaseSync(options.databasePath ?? process.env.ROUTECRAFT_DB_PATH ?? DEFAULT_DATABASE_PATH);
  initializeDatabase(database);
  const terminalRetentionMs = (config.terminalJobRetentionDays ?? 7) * 86_400_000;
  cleanupTerminalJobRows(database, Date.now(), terminalRetentionMs);
  const releaseLock = await acquireLock(join(mapsPath, ".route-map-worker.lock"));
  const recoveredJobs = recoverInterruptedJobs(database);
  if (recoveredJobs > 0) logWorkerEvent("warn", "offline_route_map_jobs_recovered", { count: recoveredJobs });
  const context = {
    database,
    routesPath,
    sourceUrl: options.sourceUrl ?? process.env.BASEMAP_PMTILES_UPSTREAM_URL ?? DEFAULT_SOURCE_URL,
    options: { ...config, pmtilesBin: process.env.PMTILES_BIN ?? "pmtiles" },
    run: options.run ?? runProcess,
  };
  let stopped = false;
  const stop = () => { stopped = true; };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    while (!stopped) {
      await cleanupExpiredServerPackages(database, routesPath, Date.now(), config.packageTtlDays * 86_400_000);
      cleanupTerminalJobRows(database, Date.now(), terminalRetentionMs);
      await enforceServerCatalogLimits(database, routesPath, config);
      await cleanupStalePartials(routesPath);
      const job = claimNextJob(database);
      if (!job) {
        await new Promise((resolvePromise) => setTimeout(resolvePromise, config.workerPollIntervalMs));
        continue;
      }
      logWorkerEvent("info", "offline_route_map_preparation_started", { packageId: job.id });
      try {
        await processJob(context, job);
      } catch (error) {
        if (error instanceof CancelledJobError || isJobCancelled(database, job.id)) {
          await cleanupCancelledJobArtifacts(database, routesPath, job.id);
          database.prepare("UPDATE offline_map_jobs SET payload = NULL, status = 'cancelled', stage = 'cancelled', error = NULL, updated_at = ? WHERE id = ?").run(Date.now(), job.id);
          logWorkerEvent("info", "offline_route_map_preparation_cancelled", { packageId: job.id });
        } else {
          const status = incompleteJobStatus(database, job.id);
          database.prepare("UPDATE offline_map_jobs SET payload = NULL, status = ?, stage = ?, error = ?, updated_at = ? WHERE id = ? AND status != 'cancelled'")
            .run(status, status === "partial" ? "partial" : null, error instanceof Error ? error.message.slice(0, 500) : "Неизвестная ошибка worker.", Date.now(), job.id);
          logWorkerEvent("error", status === "partial" ? "offline_route_map_preparation_partial" : "offline_route_map_preparation_failed", { packageId: job.id, message: String(error) });
        }
      }
    }
  } finally {
    process.removeListener("SIGTERM", stop);
    process.removeListener("SIGINT", stop);
    database.close();
    await releaseLock();
  }
}

const executedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === executedPath) {
  runWorker().catch((error) => {
    logWorkerEvent("error", "offline_route_map_worker_crashed", { message: String(error) });
    process.exitCode = 1;
  });
}
