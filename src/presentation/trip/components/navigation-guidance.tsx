"use client";

import {
  ArrowUp,
  CircleDot,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  Flag,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import type { RouteTrackingState } from "@/domain/trip/navigation/route-tracker";
import type { TripStop } from "@/domain/trip/types";
import { formatDistance, formatDuration } from "@/shared/formatters/route-formatters";
import type { TripGeolocationStatus } from "../services/geolocation-state";
import {
  getNavigationInstruction,
  type NavigationDirection,
} from "../services/navigation-instructions";
import { useConnectionStatus } from "@/presentation/connectivity/connection-provider";
import type { LaneGuidanceState } from "@/domain/trip/navigation/lane-guidance";
import { LaneGuidance } from "./lane-guidance";

function DirectionIcon({ direction }: { direction: NavigationDirection }) {
  switch (direction) {
    case "left": return <CornerUpLeft />;
    case "right": return <CornerUpRight />;
    case "uturn": return <RotateCcw />;
    case "arrive": return <Flag />;
    case "roundabout": return <CircleDot />;
    default: return <ArrowUp />;
  }
}

function formatManeuverDistance(meters: number): string {
  return meters <= 15 ? "Сейчас" : formatDistance(meters);
}

export function NavigationGuidance({
  tracking,
  stop,
  geolocationStatus,
  busy,
  onReroute,
  laneGuidance,
}: {
  tracking: RouteTrackingState | null;
  stop: TripStop | null;
  geolocationStatus: TripGeolocationStatus;
  busy: boolean;
  onReroute: () => void;
  laneGuidance: LaneGuidanceState | null;
}) {
  const connection = useConnectionStatus();
  if (!tracking) {
    const waitingForGps = geolocationStatus === "requesting";
    return (
      <section className="navigation-guidance awaiting" aria-live="polite">
        <span className="navigation-guidance-icon"><Crosshair /></span>
        <div>
          <strong>{waitingForGps ? "Подключаем GPS" : "Режим без GPS"}</strong>
          <p>{stop ? `Следуйте к точке ${stop.currentSequence}: ${stop.displayName}` : "Маршрут остаётся доступен на карте."}</p>
          <small>
            {waitingForGps
              ? "Можно ехать уже сейчас — после получения позиции камера начнёт следовать автоматически."
              : "Используйте кнопку «К следующей» и отмечайте прибытие вручную."}
          </small>
        </div>
      </section>
    );
  }

  if (tracking.isOffRoute) {
    if (connection.state !== "online") {
      return (
        <section className="navigation-guidance off-route" role="alert">
          <span className="navigation-guidance-icon"><Crosshair /></span>
          <div>
            <strong>Вы отклонились от маршрута</strong>
            <p>Маршрут изменён без точного дорожного перестроения. Подсказки по полосам обновятся после восстановления соединения.</p>
            <small>{stop ? `${stop.metadata?.name ?? stop.displayName} · ${formatDistance(tracking.distanceToNextStopMeters ?? tracking.remainingDistanceMeters)}` : "Сохранённый маршрут остаётся на карте."}</small>
          </div>
        </section>
      );
    }
    return (
      <section className="navigation-guidance off-route" role="alert">
        <span className="navigation-guidance-icon"><Crosshair /></span>
        <div>
          <strong>Вы отклонились от маршрута</strong>
          <p>До линии маршрута примерно {formatDistance(tracking.distanceFromRouteMeters)}.</p>
        </div>
        <button type="button" onClick={onReroute} disabled={busy}>
          <RefreshCw className={busy ? "spin" : ""} /> Перестроить
        </button>
      </section>
    );
  }

  const instruction = tracking.nextManeuver
    ? getNavigationInstruction(tracking.nextManeuver.step)
    : { direction: "straight" as const, title: "Продолжайте по маршруту", roadName: null };
  const stopDistance = tracking.distanceToNextStopMeters ?? tracking.remainingDistanceMeters;
  const stopDuration = tracking.durationToNextStopSeconds ?? tracking.remainingDurationSeconds;

  return (
    <section className="navigation-guidance active" aria-live="polite">
      <span className={`navigation-guidance-icon ${instruction.direction}`}>
        <DirectionIcon direction={instruction.direction} />
      </span>
      <div className="navigation-guidance-copy">
        <div className="navigation-guidance-distance">
          {tracking.nextManeuver
            ? formatManeuverDistance(tracking.nextManeuver.distanceMeters)
            : formatDistance(stopDistance)}
        </div>
        <strong>{instruction.title}</strong>
        {instruction.roadName && <p>{instruction.roadName}</p>}
        <small>
          До {stop?.kind === "return-to-start" ? "старта" : "остановки"}: {formatDistance(stopDistance)} · около {formatDuration(stopDuration)}
        </small>
      </div>
      {laneGuidance && <LaneGuidance guidance={laneGuidance} />}
    </section>
  );
}
