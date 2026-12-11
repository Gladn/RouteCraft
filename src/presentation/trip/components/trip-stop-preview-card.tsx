"use client";

import { ArrowLeft, Clock3, MapPinned, Navigation } from "lucide-react";
import type { TripStop } from "@/domain/trip/types";
import type { RouteLeg } from "@/domain/trip/route-legs";
import { formatDistance, formatDuration } from "@/shared/formatters/route-formatters";

export function TripStopPreviewCard({ stop, leg, current, onShowLeg }: {
  stop: TripStop;
  leg: RouteLeg | null;
  current: boolean;
  onShowLeg: () => void;
}) {
  const knownAddress = stop.originalAddress?.trim() || stop.displayName.trim();
  return (
    <section className="trip-stop-preview-card" aria-label="Подробности точки">
      <span className="trip-stop-preview-kicker">
        <MapPinned size={15} /> {current ? "Следующая точка" : "Предпросмотр будущей точки"}
      </span>
      <h2>{stop.metadata?.name || stop.displayName}</h2>
      <p className="trip-stop-preview-address"><small>Адрес</small><strong>{knownAddress}</strong></p>
      {leg && <div className="trip-stop-preview-metrics"><Navigation size={15} /> {formatDistance(leg.distanceMeters)} · около {formatDuration(leg.durationSeconds)}</div>}
      {(stop.timeWindow || stop.serviceDurationMinutes) && (
        <div className="trip-stop-preview-plan">
          {stop.timeWindow && <span><Clock3 size={14} /> Окно {stop.timeWindow.start}–{stop.timeWindow.end}</span>}
          {Boolean(stop.serviceDurationMinutes) && <span>Обслуживание: {stop.serviceDurationMinutes} мин</span>}
        </div>
      )}
      {stop.metadata?.comment && <p className="trip-stop-preview-comment">{stop.metadata.comment}</p>}
      <button type="button" onClick={onShowLeg}>
        <ArrowLeft size={17} /> Показать дорогу до точки
      </button>
    </section>
  );
}
