"use client";

import { Ban, Check, Info, List, Navigation, WifiOff } from "lucide-react";
import type { RouteTrackingState } from "@/domain/trip/navigation/route-tracker";
import type { TripStop } from "@/domain/trip/types";
import { formatDistance, formatDuration } from "@/shared/formatters/route-formatters";
import { ArrivalSwipe } from "./arrival-swipe";

export function DriverStopPanel({
  stop,
  stopCount,
  tracking,
  locationIsLive,
  arrivalSuggested,
  busy,
  onComplete,
  onSkip,
  onShowControls,
  onShowDetails,
}: {
  stop: TripStop | null;
  stopCount: number;
  tracking: RouteTrackingState | null;
  locationIsLive: boolean;
  arrivalSuggested: boolean;
  busy: boolean;
  onComplete: () => void;
  onSkip: () => void;
  onShowControls: () => void;
  onShowDetails: () => void;
}) {
  if (!stop) return null;

  const distance = tracking?.distanceToNextStopMeters ?? tracking?.remainingDistanceMeters;
  const duration = tracking?.durationToNextStopSeconds ?? tracking?.remainingDurationSeconds;

  return (
    <section className={`driver-stop-panel${arrivalSuggested ? " is-near" : ""}`} aria-label="Следующая остановка">
      <div className="driver-stop-copy">
        <span><Navigation size={15} /> Следующая точка · {stop.currentSequence} из {stopCount}</span>
        <h2>{stop.displayName}</h2>
        {stop.originalAddress && stop.originalAddress !== stop.displayName && <p className="stop-original-address">{stop.originalAddress}</p>}
        {locationIsLive && tracking && distance !== undefined && duration !== undefined ? (
          <p>{formatDistance(distance)} · около {formatDuration(duration)}</p>
        ) : (
          <p className="manual"><WifiOff size={14} /> Без GPS: карта и ручные отметки работают</p>
        )}
      </div>

      {arrivalSuggested ? (
        <ArrivalSwipe key={stop.id} disabled={busy} onComplete={onComplete} />
      ) : (
        <div className="driver-stop-actions">
          <button type="button" className="driver-complete-button" onClick={onComplete} disabled={busy}>
            <Check size={19} /> {locationIsLive ? "Я уже на месте" : "Посещено вручную"}
          </button>
          <button type="button" className="driver-skip-button" onClick={onSkip} disabled={busy}>
            <Ban size={18} /> Пропустить
          </button>
        </div>
      )}

      <button type="button" className="driver-controls-button" onClick={onShowControls}>
        <List size={16} /> Все остановки и действия
      </button>
      <button type="button" className="driver-stop-details-button" onClick={onShowDetails}>
        <Info size={15} /> Подробнее о точке
      </button>
    </section>
  );
}
