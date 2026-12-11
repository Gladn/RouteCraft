#!/usr/bin/env node

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  unlink,
  writeFile,
} from "node:fs/promises";
import { freemem } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";

const DEFAULT_CONFIG_PATH = "/app/config/offline-regions.json";
const DEFAULT_MAPS_PATH = "/data/routecraft/maps";
const DEFAULT_SOURCE_LOOKBACK_DAYS = 21;
const DEFAULT_NETWORK_TIMEOUT_MS = 15_000;
const DEFAULT_PROCESS_TIMEOUT_MS = 90 * 60_000;
const DEFAULT_PARTIAL_TTL_MS = 6 * 60 * 60_000;
const DEFAULT_MIN_MEMORY_BYTES = 384 * 1024 * 1024;
const DEFAULT_DISK_SAFETY_BYTES = 512 * 1024 * 1024;
const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export function logEvent(level, event, details = {}) {
  const method = level === "error" ? "error" : "log";
  console[method](JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details }));
}

export function parseRegionConfig(value) {
  if (!value || typeof value !== "object" || !Array.isArray(value.regions) || value.regions.length === 0) {
    throw new Error("Конфигурация регионов должна содержать непустой массив regions.");
  }
  const ids = new Set();
  const regions = value.regions.map((candidate) => {
    if (!candidate || typeof candidate !== "object") throw new Error("Некорректная запись региона.");
    const { id, country, name, bounds, minZoom, maxZoom, enabled, expectedSizeBytes } = candidate;
    if (typeof id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || ids.has(id)) {
      throw new Error(`Некорректный или повторяющийся id региона: ${String(id)}`);
    }
    ids.add(id);
    if (typeof country !== "string" || !/^[A-Z]{2}$/.test(country)) throw new Error(`Некорректная страна региона ${id}.`);
    if (typeof name !== "string" || name.trim().length === 0) throw new Error(`Не указано название региона ${id}.`);
    if (
      !Array.isArray(bounds)
      || bounds.length !== 4
      || bounds.some((coordinate) => typeof coordinate !== "number" || !Number.isFinite(coordinate))
      || bounds[0] < -180 || bounds[2] > 180 || bounds[1] < -90 || bounds[3] > 90
      || bounds[0] >= bounds[2] || bounds[1] >= bounds[3]
    ) throw new Error(`Некорректные bounds региона ${id}.`);
    if (!Number.isInteger(minZoom) || !Number.isInteger(maxZoom) || minZoom < 0 || maxZoom > 24 || minZoom > maxZoom) {
      throw new Error(`Некорректный диапазон zoom региона ${id}.`);
    }
    if (typeof enabled !== "boolean") throw new Error(`Для региона ${id} не задан enabled.`);
    if (!Number.isSafeInteger(expectedSizeBytes) || expectedSizeBytes <= 0) {
      throw new Error(`Для региона ${id} не задан положительный expectedSizeBytes.`);
    }
    return { id, country, name, bounds, minZoom, maxZoom, enabled, expectedSizeBytes };
  });
  return { regions };
}

export async function loadRegionConfig(configPath) {
  return parseRegionConfig(JSON.parse(await readFile(configPath, "utf8")));
}

export async function runSequentially(items, worker) {
  const results = [];
  for (const item of items) results.push(await worker(item));
  return results;
}

function sleep(milliseconds) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));
}

function sourceVersion(url) {
  const match = /(?:^|\/)(\d{4})(\d{2})(\d{2})\.pmtiles(?:$|[?#])/.exec(url);
  if (match) return `${match[1]}.${match[2]}.${match[3]}`;
  return createHash("sha256").update(url).digest("hex").slice(0, 12);
}

async function probeRangeSource(url, { fetchImpl, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Range: "bytes=0-126", "User-Agent": "RouteCraft-map-updater/1.0" },
      redirect: "follow",
      signal: controller.signal,
    });
    await response.body?.cancel();
    if (response.status === 206 && /^bytes 0-126\//i.test(response.headers.get("content-range") ?? "")) return true;
    if (TRANSIENT_STATUS.has(response.status)) {
      const error = new Error(`Временная ошибка источника: HTTP ${response.status}`);
      error.transient = true;
      throw error;
    }
    return false;
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error(`Timeout проверки source ${url}`);
      timeoutError.transient = true;
      throw timeoutError;
    }
    if (error && typeof error === "object" && "transient" in error) throw error;
    const networkError = new Error(`Сетевая ошибка source ${url}: ${error instanceof Error ? error.message : String(error)}`);
    networkError.transient = true;
    throw networkError;
  } finally {
    clearTimeout(timer);
  }
}

export async function probeSourceWithRetry(url, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_NETWORK_TIMEOUT_MS;
  const maxAttempts = options.maxAttempts ?? 3;
  const sleepImpl = options.sleepImpl ?? sleep;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await probeRangeSource(url, { fetchImpl, timeoutMs });
    } catch (error) {
      if (!error?.transient || attempt === maxAttempts) throw error;
      await sleepImpl(250 * (2 ** (attempt - 1)));
    }
  }
  return false;
}

export async function discoverProtomapsSource(options = {}) {
  const override = options.override ?? process.env.PROTOMAPS_SOURCE_URL;
  const probeOptions = {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    maxAttempts: options.maxAttempts,
    sleepImpl: options.sleepImpl,
  };
  if (override) {
    if (!/^https?:\/\//i.test(override)) throw new Error("PROTOMAPS_SOURCE_URL должен быть HTTP(S) URL.");
    if (!await probeSourceWithRetry(override, probeOptions)) throw new Error("Source override не поддерживает HTTP Range Requests.");
    return { url: override, version: sourceVersion(override) };
  }

  const now = options.now ?? new Date();
  const lookbackDays = options.lookbackDays ?? DEFAULT_SOURCE_LOOKBACK_DAYS;
  for (let daysAgo = 0; daysAgo < lookbackDays; daysAgo += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo));
    const stamp = `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}`;
    const url = `https://build.protomaps.com/${stamp}.pmtiles`;
    if (await probeSourceWithRetry(url, probeOptions)) return { url, version: sourceVersion(url) };
  }
  throw new Error(`Не найдена официальная сборка Protomaps за последние ${lookbackDays} дней.`);
}

export function requiredDiskBytes(expectedNewBytes, currentBytes, safetyBytes = DEFAULT_DISK_SAFETY_BYTES) {
  return (expectedNewBytes * 2) + currentBytes + safetyBytes;
}

export function assertSufficientDisk(freeBytes, requiredBytes) {
  if (freeBytes < requiredBytes) {
    throw new Error(`Недостаточно места: доступно ${freeBytes} байт, требуется не менее ${requiredBytes} байт.`);
  }
}

export function assertSufficientMemory(availableBytes, minimumBytes = DEFAULT_MIN_MEMORY_BYTES) {
  if (availableBytes < minimumBytes) {
    throw new Error(`Недостаточно доступной памяти: ${availableBytes} байт; минимум ${minimumBytes} байт.`);
  }
}

export async function getAvailableMemoryBytes() {
  try {
    const meminfo = await readFile("/proc/meminfo", "utf8");
    const match = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(meminfo);
    if (match) return Number(match[1]) * 1024;
  } catch {
    // Non-Linux development environment.
  }
  return freemem();
}

export async function getFreeDiskBytes(path) {
  const result = await statfs(path, { bigint: true });
  return Number(result.bavail * result.bsize);
}

export async function acquireUpdaterLock(mapsPath, options = {}) {
  const lockPath = join(mapsPath, ".map-updater.lock");
  const staleAfterMs = options.staleAfterMs ?? DEFAULT_PROCESS_TIMEOUT_MS + (15 * 60_000);
  try {
    const handle = await open(lockPath, "wx", 0o600);
    await handle.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    await handle.close();
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const lockStats = await stat(lockPath).catch(() => null);
    if (lockStats && Date.now() - lockStats.mtimeMs > staleAfterMs) {
      await unlink(lockPath).catch(() => undefined);
      return acquireUpdaterLock(mapsPath, options);
    }
    throw new Error("Map updater уже запущен: обнаружен активный lock.");
  }
  return async () => unlink(lockPath).catch(() => undefined);
}

export async function cleanupStalePartials(mapsPath, ttlMs = DEFAULT_PARTIAL_TTL_MS, now = Date.now()) {
  let removed = 0;
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.name.endsWith(".partial")) {
        const fileStats = await stat(path);
        if (now - fileStats.mtimeMs >= ttlMs) {
          await unlink(path);
          removed += 1;
        }
      }
    }
  }
  await visit(mapsPath);
  return removed;
}

export async function sha256File(path) {
  const hash = createHash("sha256");
  await new Promise((resolvePromise, reject) => {
    const stream = createReadStream(path, { highWaterMark: 1024 * 1024 });
    stream.on("data", (chunk) => hash.update(chunk));
    stream.once("error", reject);
    stream.once("end", resolvePromise);
  });
  return hash.digest("hex");
}

export function parsePmtilesHeaderBytes(bytes) {
  if (bytes.length < 127 || bytes.subarray(0, 7).toString("ascii") !== "PMTiles") throw new Error("Некорректный PMTiles header.");
  const specVersion = bytes[7];
  const rootOffset = Number(bytes.readBigUInt64LE(8));
  const rootLength = Number(bytes.readBigUInt64LE(16));
  if (specVersion !== 3) throw new Error(`Ожидался PMTiles v3, получена версия ${specVersion}.`);
  if (!Number.isSafeInteger(rootOffset) || !Number.isSafeInteger(rootLength) || rootOffset < 127 || rootLength <= 0) {
    throw new Error("PMTiles не содержит корректный root directory.");
  }
  return { specVersion, rootOffset, rootLength };
}

export function validateHeaderJson(header, region) {
  if (!header || typeof header !== "object" || !Array.isArray(header.bounds) || header.bounds.length !== 4) {
    throw new Error("PMTiles CLI вернул некорректный header JSON.");
  }
  const tolerance = 0.05;
  const [west, south, east, north] = header.bounds;
  const [expectedWest, expectedSouth, expectedEast, expectedNorth] = region.bounds;
  if (
    !header.bounds.every((value) => typeof value === "number" && Number.isFinite(value))
    || west > expectedWest + tolerance
    || south > expectedSouth + tolerance
    || east < expectedEast - tolerance
    || north < expectedNorth - tolerance
  ) throw new Error(`PMTiles bounds не покрывают configured bounds региона ${region.id}.`);
  if (header.minzoom !== region.minZoom || header.maxzoom !== region.maxZoom) {
    throw new Error(`PMTiles zoom ${header.minzoom}-${header.maxzoom} не соответствует ${region.minZoom}-${region.maxZoom}.`);
  }
  return header;
}

export async function runProcess(command, args, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROCESS_TIMEOUT_MS;
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], env: options.env ?? process.env });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const append = (current, chunk) => `${current}${chunk}`.slice(-1024 * 1024);
    child.stdout.on("data", (chunk) => { stdout = append(stdout, chunk.toString()); });
    child.stderr.on("data", (chunk) => { stderr = append(stderr, chunk.toString()); });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5_000).unref();
    }, timeoutMs);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolvePromise({ stdout, stderr });
      else {
        const reason = timedOut
          ? `timeout после ${timeoutMs} мс`
          : `код ${String(code)}${signal ? ` (${signal})` : ""}`;
        const error = new Error(`${basename(command)} завершился: ${reason}: ${stderr || stdout}`);
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
      }
    });
  });
}

function isTransientExtractError(error) {
  return /timeout|timed out|temporary|connection reset|unexpected eof|network|http (?:408|425|429|5\d\d)/i.test(
    `${error?.message ?? ""}\n${error?.stderr ?? ""}`,
  );
}

export async function extractRegion(source, region, partialPath, options = {}) {
  const runProcessImpl = options.runProcessImpl ?? runProcess;
  const sleepImpl = options.sleepImpl ?? sleep;
  const attempts = options.maxAttempts ?? 3;
  const args = [
    "extract",
    source.url,
    partialPath,
    `--bbox=${region.bounds.join(",")}`,
    `--minzoom=${region.minZoom}`,
    `--maxzoom=${region.maxZoom}`,
    "--download-threads=1",
    "--overfetch=0.05",
  ];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await rm(partialPath, { force: true });
    try {
      return await runProcessImpl(options.pmtilesBin ?? "pmtiles", args, { timeoutMs: options.timeoutMs });
    } catch (error) {
      if (attempt === attempts || !isTransientExtractError(error)) throw error;
      await sleepImpl(1_000 * (2 ** (attempt - 1)));
    }
  }
  throw new Error("Не удалось извлечь PMTiles.");
}

export async function validatePmtilesFile(path, region, options = {}) {
  const fileStats = await stat(path);
  if (!fileStats.isFile() || fileStats.size <= 127) throw new Error("Извлечённый PMTiles пуст или слишком мал.");
  const handle = await open(path, "r");
  const bytes = Buffer.alloc(127);
  try {
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== bytes.length) throw new Error("Не удалось прочитать полный PMTiles header.");
  } finally {
    await handle.close();
  }
  const binaryHeader = parsePmtilesHeaderBytes(bytes);
  if (binaryHeader.rootOffset + binaryHeader.rootLength > fileStats.size) throw new Error("Root directory находится вне PMTiles-файла.");
  const runProcessImpl = options.runProcessImpl ?? runProcess;
  await runProcessImpl(options.pmtilesBin ?? "pmtiles", ["verify", path], { timeoutMs: options.timeoutMs });
  const shown = await runProcessImpl(options.pmtilesBin ?? "pmtiles", ["show", path, "--header-json"], { timeoutMs: options.timeoutMs });
  let header;
  try {
    header = JSON.parse(shown.stdout);
  } catch {
    throw new Error("Не удалось разобрать PMTiles header JSON.");
  }
  validateHeaderJson(header, region);
  return { sizeBytes: fileStats.size, header, ...binaryHeader };
}

export function validateManifest(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.regions)) throw new Error("Некорректный manifest.");
  for (const region of value.regions) {
    if (
      typeof region.id !== "string"
      || typeof region.available !== "boolean"
      || !Array.isArray(region.bounds)
      || (region.available && (
        typeof region.url !== "string"
        || !region.url.startsWith("/maps/")
        || typeof region.sha256 !== "string"
        || !/^[a-f0-9]{64}$/.test(region.sha256)
        || !Number.isSafeInteger(region.sizeBytes)
        || region.sizeBytes <= 0
      ))
    ) throw new Error(`Некорректная запись manifest: ${String(region?.id)}`);
  }
  return value;
}

export async function atomicWriteManifest(manifestPath, manifest) {
  validateManifest(manifest);
  const partialPath = `${manifestPath}.partial`;
  await writeFile(partialPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: "utf8", mode: 0o644 });
  validateManifest(JSON.parse(await readFile(partialPath, "utf8")));
  await rename(partialPath, manifestPath);
}

async function loadManifest(manifestPath) {
  try {
    return validateManifest(JSON.parse(await readFile(manifestPath, "utf8")));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

function unavailableManifestRegion(region) {
  return {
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
  };
}

export function buildNextManifest(config, previousManifest, installedRegion) {
  const previousById = new Map((previousManifest?.regions ?? []).map((region) => [region.id, region]));
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    regions: config.regions.map((region) => {
      if (installedRegion?.id === region.id) return installedRegion;
      return previousById.get(region.id) ?? unavailableManifestRegion(region);
    }),
  };
}

export async function verifyPublishedMap(baseUrl, mapUrl, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_NETWORK_TIMEOUT_MS;
  async function request(method, headers = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(new URL(mapUrl, baseUrl), { method, headers, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
  const head = await request("HEAD");
  if (!head.ok || head.headers.get("accept-ranges") !== "bytes") throw new Error(`HEAD опубликованной карты вернул ${head.status}.`);
  const ranged = await request("GET", { Range: "bytes=0-126" });
  await ranged.body?.cancel();
  if (ranged.status !== 206 || !/^bytes 0-126\//i.test(ranged.headers.get("content-range") ?? "")) {
    throw new Error(`Range-проверка опубликованной карты вернула ${ranged.status}.`);
  }
}

export async function applyRetention(regionDirectory, regionId, activeFileName, retentionCount = 2) {
  const candidates = [];
  for (const entry of await readdir(regionDirectory, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile() || !entry.name.startsWith(`${regionId}-`) || !entry.name.endsWith(".pmtiles")) continue;
    const path = join(regionDirectory, entry.name);
    candidates.push({ path, name: entry.name, mtimeMs: (await stat(path)).mtimeMs });
  }
  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs);
  const keep = new Set([activeFileName]);
  for (const candidate of candidates) {
    if (keep.size >= Math.max(1, retentionCount)) break;
    keep.add(candidate.name);
  }
  const removed = [];
  for (const candidate of candidates) {
    if (!keep.has(candidate.name)) {
      await unlink(candidate.path);
      removed.push(candidate.name);
    }
  }
  return removed;
}

export async function requiredMapsReady(config, manifestPath, mapsPath) {
  const manifest = await loadManifest(manifestPath);
  if (!manifest) return false;
  const byId = new Map(manifest.regions.map((region) => [region.id, region]));
  for (const configured of config.regions.filter((region) => region.enabled)) {
    const published = byId.get(configured.id);
    if (!published?.available || !published.fileName) return false;
    const filePath = join(mapsPath, configured.country.toLowerCase(), published.fileName);
    const fileStats = await stat(filePath).catch(() => null);
    if (!fileStats?.isFile() || fileStats.size !== published.sizeBytes) return false;
  }
  return true;
}

export async function updateOneRegion(context, region, source) {
  const countryDirectory = join(context.mapsPath, region.country.toLowerCase());
  await mkdir(countryDirectory, { recursive: true });
  const previousManifest = await loadManifest(context.manifestPath);
  const current = previousManifest?.regions.find((item) => item.id === region.id && item.available);
  if (current?.version === source.version) {
    const existingPath = join(countryDirectory, current.fileName);
    const existingStats = await stat(existingPath).catch(() => null);
    if (existingStats?.isFile() && existingStats.size === current.sizeBytes) {
      logEvent("info", "map_current", { regionId: region.id, version: source.version });
      return { status: "current", regionId: region.id, version: source.version };
    }
  }

  const currentBytes = current?.sizeBytes ?? 0;
  const freeDiskBytes = await context.getFreeDiskBytes(countryDirectory);
  assertSufficientDisk(freeDiskBytes, requiredDiskBytes(region.expectedSizeBytes, currentBytes, context.diskSafetyBytes));
  assertSufficientMemory(await context.getAvailableMemoryBytes(), context.minMemoryBytes);

  const fileName = `${region.id}-${source.version}.pmtiles`;
  const finalPath = join(countryDirectory, fileName);
  const partialPath = `${finalPath}.partial`;
  logEvent("info", "map_extract_started", { regionId: region.id, source: source.url, version: source.version });
  try {
    await context.extractRegion(source, region, partialPath);
    const validation = await context.validatePmtilesFile(partialPath, region);
    const sha256 = await context.sha256File(partialPath);
    await rm(finalPath, { force: true });
    await rename(partialPath, finalPath);
    const installed = {
      id: region.id,
      country: region.country,
      name: region.name,
      version: source.version,
      url: `/maps/${region.country.toLowerCase()}/${fileName}`,
      fileName,
      sizeBytes: validation.sizeBytes,
      sha256,
      bounds: region.bounds,
      minZoom: region.minZoom,
      maxZoom: region.maxZoom,
      available: true,
    };
    const nextManifest = buildNextManifest(context.config, previousManifest, installed);
    const previousBytes = await readFile(context.manifestPath).catch((error) => error?.code === "ENOENT" ? null : Promise.reject(error));
    await context.atomicWriteManifest(context.manifestPath, nextManifest);
    try {
      await context.verifyPublishedMap(context.baseUrl, installed.url);
    } catch (error) {
      if (previousBytes) {
        const rollbackPath = `${context.manifestPath}.rollback.partial`;
        await writeFile(rollbackPath, previousBytes);
        await rename(rollbackPath, context.manifestPath);
      } else {
        await unlink(context.manifestPath).catch(() => undefined);
      }
      throw error;
    }
    const removed = await context.applyRetention(countryDirectory, region.id, fileName, context.retentionCount);
    logEvent("info", "map_update_completed", { regionId: region.id, version: source.version, sizeBytes: validation.sizeBytes, sha256, removed });
    return { status: "updated", regionId: region.id, version: source.version, sizeBytes: validation.sizeBytes };
  } catch (error) {
    await rm(partialPath, { force: true });
    logEvent("error", "map_update_failed", { regionId: region.id, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

function parseArguments(args) {
  const options = { updateMaps: false, checkRequired: false, printActiveUrl: false, regionId: null };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--update-maps") options.updateMaps = true;
    else if (arg === "--check-required") options.checkRequired = true;
    else if (arg === "--print-active-url") options.printActiveUrl = true;
    else if (arg === "--region") options.regionId = args[++index] ?? null;
    else throw new Error(`Неизвестный аргумент map updater: ${arg}`);
  }
  return options;
}

export async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArguments(args);
  const mapsPath = resolve(process.env.ROUTECRAFT_MAPS_PATH ?? DEFAULT_MAPS_PATH);
  const configPath = resolve(process.env.ROUTECRAFT_REGIONS_CONFIG ?? DEFAULT_CONFIG_PATH);
  const manifestPath = resolve(process.env.ROUTECRAFT_MAPS_MANIFEST_PATH ?? join(mapsPath, "manifest.json"));
  await mkdir(mapsPath, { recursive: true });
  const config = await loadRegionConfig(configPath);

  if (options.checkRequired) return await requiredMapsReady(config, manifestPath, mapsPath) ? 0 : 2;
  if (options.printActiveUrl) {
    const manifest = await loadManifest(manifestPath);
    const first = manifest?.regions.find((region) => region.available);
    if (!first) return 2;
    process.stdout.write(first.url);
    return 0;
  }

  const selected = config.regions.filter((region) => region.enabled && (!options.regionId || region.id === options.regionId));
  if (selected.length === 0) throw new Error(options.regionId ? `Регион ${options.regionId} не найден или disabled.` : "Нет enabled regions.");
  const releaseLock = await acquireUpdaterLock(mapsPath);
  try {
    const removedPartials = await cleanupStalePartials(mapsPath);
    if (removedPartials) logEvent("info", "stale_partials_removed", { count: removedPartials });
    assertSufficientMemory(await (dependencies.getAvailableMemoryBytes ?? getAvailableMemoryBytes)(), Number(process.env.ROUTECRAFT_MAP_MIN_AVAILABLE_MEMORY_BYTES ?? DEFAULT_MIN_MEMORY_BYTES));
    const source = await (dependencies.discoverSource ?? discoverProtomapsSource)();
    logEvent("info", "source_selected", source);
    const context = {
      mapsPath,
      manifestPath,
      config,
      baseUrl: process.env.ROUTECRAFT_BASE_URL ?? "http://routecraft:3000",
      retentionCount: Number(process.env.ROUTECRAFT_MAP_RETENTION_COUNT ?? 2),
      diskSafetyBytes: Number(process.env.ROUTECRAFT_MAP_DISK_SAFETY_BYTES ?? DEFAULT_DISK_SAFETY_BYTES),
      minMemoryBytes: Number(process.env.ROUTECRAFT_MAP_MIN_AVAILABLE_MEMORY_BYTES ?? DEFAULT_MIN_MEMORY_BYTES),
      getFreeDiskBytes: dependencies.getFreeDiskBytes ?? getFreeDiskBytes,
      getAvailableMemoryBytes: dependencies.getAvailableMemoryBytes ?? getAvailableMemoryBytes,
      extractRegion: dependencies.extractRegion ?? ((...values) => extractRegion(...values, { pmtilesBin: process.env.PMTILES_BIN ?? "pmtiles" })),
      validatePmtilesFile: dependencies.validatePmtilesFile ?? ((...values) => validatePmtilesFile(...values, { pmtilesBin: process.env.PMTILES_BIN ?? "pmtiles" })),
      sha256File: dependencies.sha256File ?? sha256File,
      atomicWriteManifest: dependencies.atomicWriteManifest ?? atomicWriteManifest,
      verifyPublishedMap: dependencies.verifyPublishedMap ?? verifyPublishedMap,
      applyRetention: dependencies.applyRetention ?? applyRetention,
    };
    await runSequentially(selected, (region) => updateOneRegion(context, region, source));
    return 0;
  } finally {
    await releaseLock();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    logEvent("error", "updater_failed", { error: error instanceof Error ? error.message : String(error) });
    process.exitCode = 1;
  });
}
