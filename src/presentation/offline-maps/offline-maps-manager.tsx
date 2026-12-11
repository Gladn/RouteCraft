"use client";

import { HardDrive, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { OfflineMapMetadata, OfflineMapRegion } from "@/domain/offline-map/types";
import { ConfirmationDialog, useConfirmationDialog } from "@/presentation/shared/confirmation-dialog";
import { useOfflineMaps } from "./offline-maps-provider";

const formatBytes = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`;

function metadataRegion(metadata: OfflineMapMetadata): OfflineMapRegion {
  return {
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
  };
}

export function OfflineMapsManager() {
  const maps = useOfflineMaps();
  const confirmation = useConfirmationDialog();
  const [error, setError] = useState<string | null>(null);
  const groups = useMemo(() => {
    const grouped = new Map<string, OfflineMapMetadata[]>();
    maps.metadata.filter((entry) => entry.routeId && entry.status === "installed").forEach((entry) => {
      const key = `${entry.routeId}:${entry.routeRevision ?? entry.version}`;
      grouped.set(key, [...(grouped.get(key) ?? []), entry]);
    });
    return [...grouped.values()].sort((left, right) => Date.parse(right[0].lastUsedAt ?? right[0].updatedAt) - Date.parse(left[0].lastUsedAt ?? left[0].updatedAt));
  }, [maps.metadata]);
  if (!groups.length) return null;

  const remove = async (group: OfflineMapMetadata[]) => {
    if (!await confirmation.request({
      title: "Удалить офлайн-карту?",
      description: `Будет удалено ${group.length} участков. Сохранённые маршруты и поездки останутся на устройстве.`,
      confirmLabel: "Удалить карту",
      cancelLabel: "Оставить карту",
    })) return;
    setError(null);
    try {
      for (const entry of group) await maps.deleteMap(metadataRegion(entry));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось удалить офлайн-карту.");
    }
  };

  return (
    <section className="offline-maps-manager" aria-label="Офлайн-карты">
      <header><span><HardDrive size={19} /></span><div><h2>Офлайн-карты</h2><p>Хранятся только на этом устройстве</p></div></header>
      <div>
        {groups.map((group, index) => {
          const size = group.reduce((total, entry) => total + entry.sizeBytes, 0);
          const lastUsed = group.map((entry) => entry.lastUsedAt ?? entry.updatedAt).sort().at(-1)!;
          return (
            <article key={`${group[0].routeId}:${group[0].routeRevision}`}>
              <span><strong>Маршрут · {group.length} участков</strong><small>{formatBytes(size)} · использовалась {new Date(lastUsed).toLocaleDateString("ru-RU")}</small></span>
              <button type="button" onClick={() => void remove(group)} aria-label={`Удалить офлайн-карту ${index + 1}`}><Trash2 size={16} /> Удалить</button>
            </article>
          );
        })}
      </div>
      {error && <p className="offline-map-error" role="alert">{error}</p>}
      <ConfirmationDialog controller={confirmation} />
    </section>
  );
}
