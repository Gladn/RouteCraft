"use client";

import { Ban, Check, ExternalLink, Info, LoaderCircle, Navigation, Phone, RefreshCw } from "lucide-react";
import { useState } from "react";
import { distanceToCurrentStop, shouldSuggestArrival } from "@/domain/trip/trip-state";
import type { ActiveTrip, DriverPosition, TripStop } from "@/domain/trip/types";
import { formatDistance, formatDuration } from "@/shared/formatters/route-formatters";
import { getExternalNavigatorLinks } from "../services/external-navigation";
import { useCurrentStopEstimate } from "../hooks/use-current-stop-estimate";

export function CurrentStopCard({
  trip,
  stop,
  currentLocation,
  busy,
  onComplete,
  onSkip,
  onReroute,
  onShowDetails,
}: {
  trip: ActiveTrip;
  stop: TripStop | null;
  currentLocation?: DriverPosition;
  busy: boolean;
  onComplete: () => void;
  onSkip: () => void;
  onReroute: () => void;
  onShowDetails: () => void;
}) {
  const [showNavigators, setShowNavigators] = useState(false);
  const roadEstimate = useCurrentStopEstimate(currentLocation, stop);
  if (!stop) {
    return (
      <section className="current-stop-card trip-finished-card">
        <span><Check size={25} /></span>
        <div><p>Маршрут обработан</p><h1>Все остановки завершены</h1></div>
      </section>
    );
  }

  const straightDistance = distanceToCurrentStop(trip, currentLocation ?? null);
  const arrivalSuggested = shouldSuggestArrival(trip, undefined, currentLocation ?? null);
  const links = getExternalNavigatorLinks(stop.coordinates);
  const phone = stop.metadata?.phone?.trim();
  const callablePhone = phone && /^\+?[\d\s()-]{5,}$/.test(phone)
    ? phone.replace(/[\s()-]/g, "")
    : null;

  return (
    <section className="current-stop-card">
      <div className="current-stop-kicker">Следующая остановка · {stop.currentSequence} из {trip.stops.length}</div>
      <h1>{stop.displayName}</h1>
      {stop.originalAddress && stop.originalAddress !== stop.displayName && <p className="stop-original-address">{stop.originalAddress}</p>}
      {stop.metadata?.name && <div className="current-stop-client">{stop.metadata.name}</div>}
      {stop.metadata?.comment && <div className="current-stop-comment"><strong>Комментарий</strong><p>{stop.metadata.comment}</p></div>}
      {(stop.timeWindow || stop.serviceDurationMinutes || stop.estimatedArrivalAt) && (
        <div className="current-stop-plan">
          {stop.estimatedArrivalAt && <span>ETA: {new Date(stop.estimatedArrivalAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</span>}
          {stop.timeWindow && <span>Окно: {stop.timeWindow.start}–{stop.timeWindow.end}</span>}
          {Boolean(stop.serviceDurationMinutes) && <span>Обслуживание: {stop.serviceDurationMinutes} мин</span>}
        </div>
      )}
      <div className="current-stop-metrics">
        <span>
          {roadEstimate
            ? `${formatDistance(roadEstimate.distanceMeters)} по дороге · около ${formatDuration(roadEstimate.durationSeconds)}`
            : straightDistance === null
              ? "Расстояние появится после определения GPS"
              : `${formatDistance(straightDistance)} по прямой`}
        </span>
        <span>Остаток: {formatDuration(trip.remainingRouteDurationSeconds)} · {formatDistance(trip.remainingRouteDistanceMeters)}</span>
      </div>
      {arrivalSuggested && (
        <div className="arrival-suggestion" role="status">
          <strong>Вы рядом с остановкой</strong>
          <span>Подтвердите посещение вручную — GPS не завершает точку автоматически.</span>
          <button type="button" onClick={onComplete}><Check size={18} /> Да, посещено</button>
        </div>
      )}
      <button className="navigator-primary" type="button" onClick={() => setShowNavigators((value) => !value)}>
        <Navigation size={21} /> Открыть в навигаторе
      </button>
      <button className="show-stop-details-button" type="button" onClick={onShowDetails}>
        <Info size={17} /> Подробнее о точке
      </button>
      {showNavigators && (
        <div className="navigator-options">
          {links.map((link) => (
            <a key={link.id} href={link.href} target="_blank" rel="noreferrer">
              {link.label} <ExternalLink size={15} />
            </a>
          ))}
        </div>
      )}
      {callablePhone && <a className="call-stop-button" href={`tel:${callablePhone}`}><Phone size={17} /> Позвонить {phone}</a>}
      <div className="trip-primary-actions">
        <button type="button" className="complete-stop-button" onClick={onComplete} disabled={busy}>
          <Check size={22} /> Посещено
        </button>
        <button type="button" className="skip-stop-button" onClick={onSkip} disabled={busy}>
          <Ban size={20} /> Пропустить
        </button>
      </div>
      <button type="button" className="reroute-button" onClick={onReroute} disabled={busy}>
        {busy ? <LoaderCircle className="spin" size={18} /> : <RefreshCw size={18} />}
        {busy ? "Перестраиваем оставшийся маршрут…" : "Перестроить оставшийся маршрут"}
      </button>
    </section>
  );
}
