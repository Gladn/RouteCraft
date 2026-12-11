"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OFFLINE_ROUTE_DETAIL_MAX_ZOOM, readyOfflineRouteSegments, type OfflineMapPackageJob, type OfflineRouteSegmentPackage } from "@/domain/offline-map/route-package";
import type { OfflineMapRegion } from "@/domain/offline-map/types";
import { offlineMapJobRepository } from "@/infrastructure/persistence/indexed-db-offline-map-job.repository";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import { cancelOfflineRouteMapJob, createOfflineRouteMapJob, getOfflineRouteMapJob, OfflineMapRateLimitError } from "./route-map-package-api";
import { useOfflineMaps } from "./offline-maps-provider";

const POLL_INTERVAL_MS = 2_500;

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", onAbort);
      reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
    };
    const timeout = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
}

async function getJobWithRateLimitRetry(packageId: string, signal: AbortSignal): Promise<OfflineMapPackageJob> {
  while (true) {
    try {
      return await getOfflineRouteMapJob(packageId, signal);
    } catch (reason) {
      if (!(reason instanceof OfflineMapRateLimitError)) throw reason;
      await delay(reason.retryAfterMs, signal);
    }
  }
}

function isCurrentRoutePackage(segment: Pick<OfflineRouteSegmentPackage, "coverage" | "legId" | "maxZoom">): boolean {
  return segment.maxZoom >= OFFLINE_ROUTE_DETAIL_MAX_ZOOM && Boolean(segment.coverage && segment.legId);
}

function segmentToRegion(segment: OfflineRouteSegmentPackage): OfflineMapRegion {
  return {
    id: segment.packageId,
    country: "",
    name: `Участок ${segment.segmentIndex + 1}`,
    version: segment.routeRevision,
    url: segment.url ?? `/maps/routes/${segment.fileName}`,
    fileName: segment.fileName,
    sizeBytes: segment.sizeBytes,
    sha256: segment.checksum,
    bounds: segment.bounds,
    minZoom: segment.minZoom,
    maxZoom: segment.maxZoom,
    available: segment.status === "ready",
    routeId: segment.routeId,
    routeRevision: segment.routeRevision,
    segmentIndex: segment.segmentIndex,
    legId: segment.legId,
    fromStopId: segment.fromStopId,
    toStopId: segment.toStopId,
    coverage: segment.coverage,
    expiresAt: segment.expiresAt,
  };
}

export type RouteOfflineMapState = "idle" | "requesting" | "preparing" | "downloading" | "installed" | "partial" | "failed" | "cancelled";

export function useRouteOfflineMap(options: {
  routeId: string;
  routeRevision: string;
  geometry: [number, number][];
  stops: Array<{ id: string; coordinates: { lat: number; lon: number } }>;
}) {
  const maps = useOfflineMaps();
  const [job, setJob] = useState<OfflineMapPackageJob | null>(null);
  const [state, setState] = useState<RouteOfflineMapState>("idle");
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const activePackageIdRef = useRef<string | null>(null);
  const cancelRequestedRef = useRef(false);
  const followJobRef = useRef<(job: OfflineMapPackageJob, signal: AbortSignal) => Promise<void>>(async () => undefined);
  const installed = useMemo(() => maps.metadata.filter((item) => (
    item.routeId === options.routeId
    && item.routeRevision === options.routeRevision
    && item.status === "installed"
    && (item.maxZoom ?? 0) >= OFFLINE_ROUTE_DETAIL_MAX_ZOOM
    && Boolean(item.coverage && item.legId)
  )), [maps.metadata, options.routeId, options.routeRevision]);
  const expectedCount = job?.packages.length ?? 0;

  const installReadyPackages = useCallback(async (readyJob: OfflineMapPackageJob, signal: AbortSignal, complete = true) => {
    const available = readyOfflineRouteSegments(readyJob.packages);
    const targetState = complete ? "installed" : "partial";
    const missing = available.filter((segment) => !maps.metadata.some((item) => (
      item.regionId === segment.packageId
      && item.status === "installed"
      && (item.maxZoom ?? 0) >= segment.maxZoom
      && (!segment.checksum || item.sha256 === segment.checksum)
    )));
    if (!missing.length) { setState(targetState); return; }
    setState("downloading");
    trackClientEvent("offline_route_map_download_started", { routeId: options.routeId, segmentCount: missing.length });
    try {
      for (const segment of missing) {
        signal.throwIfAborted();
        await maps.download(segmentToRegion(segment));
      }
      setState(targetState);
      trackClientEvent("offline_route_map_download_completed", { routeId: options.routeId, segmentCount: available.length });
    } catch (reason) {
      if (signal.aborted) return;
      setState(!complete || installed.length ? "partial" : "failed");
      trackClientEvent("offline_route_map_download_failed", { routeId: options.routeId });
      throw reason;
    }
  }, [installed.length, maps, options.routeId]);

  const followJob = useCallback(async (initial: OfflineMapPackageJob, signal: AbortSignal) => {
    signal.throwIfAborted();
    let current = initial;
    activePackageIdRef.current = current.packageId;
    setJob(current);
    while (["queued", "preparing", "validating"].includes(current.status)) {
      setState("preparing");
      await delay(POLL_INTERVAL_MS, signal);
      current = await getJobWithRateLimitRetry(current.packageId, signal);
      setJob(current);
    }
    if (current.status === "ready") {
      if (current.packages.some((segment) => !isCurrentRoutePackage(segment))) {
        setJob(null);
        setState("idle");
        return;
      }
      trackClientEvent("offline_route_map_preparation_completed", { routeId: options.routeId, segmentCount: current.packages.length });
      await installReadyPackages(current, signal);
      return;
    }
    if (["partial", "failed"].includes(current.status)) {
      const readyPackages = readyOfflineRouteSegments(current.packages).filter(isCurrentRoutePackage);
      if (readyPackages.length) {
        await installReadyPackages({ ...current, packages: readyPackages }, signal, false);
        setError(current.error || "Часть маршрута подготовлена. Можно использовать готовые участки и повторить оставшиеся.");
        return;
      }
    }
    if (current.status === "cancelled") {
      activePackageIdRef.current = null;
      setState("cancelled");
      setError(null);
      return;
    }
    setState(installed.length ? "partial" : "failed");
    setError(current.error || "Не удалось подготовить офлайн-карту маршрута.");
    trackClientEvent("offline_route_map_preparation_failed", { routeId: options.routeId });
  }, [installReadyPackages, installed.length, options.routeId]);

  useEffect(() => { followJobRef.current = followJob; }, [followJob]);

  useEffect(() => {
    let active = true;
    void offlineMapJobRepository.get(options.routeId, options.routeRevision).then(async (packageId) => {
      if (!active || !packageId || controllerRef.current) return;
      const controller = new AbortController();
      controllerRef.current = controller;
      activePackageIdRef.current = packageId;
      try {
        const restored = await getJobWithRateLimitRetry(packageId, controller.signal);
        if (restored.status === "ready" && restored.packages.some((segment) => !isCurrentRoutePackage(segment))) {
          await offlineMapJobRepository.delete(options.routeId, options.routeRevision);
          if (active) setState("idle");
        } else if (active) {
          await followJobRef.current(restored, controller.signal);
        }
      } catch {
        if (active) setState("idle");
      } finally {
        if (controllerRef.current === controller) controllerRef.current = null;
      }
    });
    return () => { active = false; controllerRef.current?.abort(); };
  }, [options.routeId, options.routeRevision]);

  const requestDownload = useCallback(async () => {
    if (controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    cancelRequestedRef.current = false;
    activePackageIdRef.current = null;
    setError(null);
    setState("requesting");
    trackClientEvent("offline_route_map_requested", { routeId: options.routeId, stopCount: options.stops.length });
    try {
      const created = await createOfflineRouteMapJob({
        routeId: options.routeId,
        routeRevision: options.routeRevision,
        geometry: { type: "LineString", coordinates: options.geometry },
        stops: options.stops,
      }, controller.signal);
      activePackageIdRef.current = created.packageId;
      if (cancelRequestedRef.current) {
        const cancelled = await cancelOfflineRouteMapJob(created.packageId);
        activePackageIdRef.current = null;
        setJob(cancelled);
        setState("cancelled");
        return;
      }
      await offlineMapJobRepository.save(options.routeId, options.routeRevision, created.packageId);
      if (controller.signal.aborted) return;
      trackClientEvent("offline_route_map_preparation_started", { routeId: options.routeId });
      await followJob(created, controller.signal);
    } catch (reason) {
      if (controller.signal.aborted) return;
      setState(installed.length ? "partial" : "failed");
      setError(reason instanceof Error ? reason.message : "Не удалось подготовить карту маршрута.");
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [followJob, installed.length, options.geometry, options.routeId, options.routeRevision, options.stops]);

  const cancel = useCallback(async () => {
    cancelRequestedRef.current = true;
    const packageId = activePackageIdRef.current;
    if (packageId) controllerRef.current?.abort();
    job?.packages.forEach((segment) => maps.cancelDownload(segment.packageId));
    setError(null);
    setState(installed.length ? "partial" : "cancelled");
    if (!packageId) return;
    try {
      const cancelled = await cancelOfflineRouteMapJob(packageId);
      await offlineMapJobRepository.delete(options.routeId, options.routeRevision);
      activePackageIdRef.current = null;
      setJob(cancelled);
      setState(installed.length ? "partial" : "cancelled");
    } catch (reason) {
      setState("preparing");
      setError(reason instanceof Error ? reason.message : "Не удалось отменить подготовку карты на сервере.");
    }
  }, [installed.length, job?.packages, maps, options.routeId, options.routeRevision]);

  const deleteMap = useCallback(async () => {
    const routePackages = maps.metadata.filter((item) => item.routeId === options.routeId && item.routeRevision === options.routeRevision);
    for (const metadata of routePackages) {
      await maps.deleteMap({
        id: metadata.regionId,
        country: metadata.country ?? "",
        name: metadata.regionName ?? "Карта маршрута",
        version: metadata.version,
        url: metadata.url ?? "",
        fileName: metadata.fileName,
        sizeBytes: metadata.sizeBytes,
        sha256: metadata.sha256,
        bounds: metadata.bounds,
        minZoom: metadata.minZoom ?? 0,
        maxZoom: metadata.maxZoom ?? 16,
        available: true,
        routeId: metadata.routeId,
        routeRevision: metadata.routeRevision,
        segmentIndex: metadata.segmentIndex,
        legId: metadata.legId,
        fromStopId: metadata.fromStopId,
        toStopId: metadata.toStopId,
        coverage: metadata.coverage,
        expiresAt: metadata.expiresAt,
      });
    }
    await offlineMapJobRepository.delete(options.routeId, options.routeRevision);
    setJob(null);
    setState("idle");
    trackClientEvent("offline_route_map_deleted", { routeId: options.routeId, segmentCount: routePackages.length });
  }, [maps, options.routeId, options.routeRevision]);

  const totalBytes = job?.packages.reduce((total, segment) => total + segment.sizeBytes, 0) ?? installed.reduce((total, item) => total + item.sizeBytes, 0);
  const downloadedBytes = job?.packages.reduce((total, segment) => {
    const progress = maps.progress[segment.packageId];
    if (progress) return total + progress.downloadedBytes;
    return total + (maps.metadata.some((item) => item.regionId === segment.packageId && item.status === "installed") ? segment.sizeBytes : 0);
  }, 0) ?? installed.reduce((total, item) => total + item.sizeBytes, 0);

  const effectiveState = installed.length && state === "idle" ? "installed" : state;
  return { state: effectiveState, job, error, installed, expectedCount, totalBytes, downloadedBytes, requestDownload, cancel, deleteMap };
}
