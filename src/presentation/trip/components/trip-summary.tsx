import Link from "next/link";
import { CheckCircle2, Clock3, MapPin, RotateCcw } from "lucide-react";
import { getTripProgress } from "@/domain/trip/trip-state";
import type { ActiveTrip } from "@/domain/trip/types";
import { formatDistance, formatDuration } from "@/shared/formatters/route-formatters";

export function TripSummary({ trip }: { trip: ActiveTrip }) {
  const progress = getTripProgress(trip);
  const elapsedSeconds = trip.completedAt
    ? Math.max(0, Math.round((Date.parse(trip.completedAt) - Date.parse(trip.startedAt)) / 1000))
    : 0;
  return (
    <main className="trip-summary-page">
      <section className="trip-summary-card">
        <span className="trip-summary-icon"><CheckCircle2 size={32} /></span>
        <p>RouteCraft</p>
        <h1>Поездка завершена</h1>
        <div className="trip-summary-grid">
          <span><MapPin size={20} /><small>Всего остановок</small><strong>{progress.total}</strong></span>
          <span><CheckCircle2 size={20} /><small>Посещено</small><strong>{progress.completed}</strong></span>
          <span><RotateCcw size={20} /><small>Пропущено</small><strong>{progress.skipped}</strong></span>
          <span><Clock3 size={20} /><small>Время поездки</small><strong>{formatDuration(elapsedSeconds)}</strong></span>
        </div>
        <div className="trip-summary-estimate">
          <span>Первоначальный расчет</span>
          <strong>{formatDuration(trip.originalRouteDurationSeconds)} · {formatDistance(trip.originalRouteDistanceMeters)}</strong>
          <small>Перестроений маршрута: {trip.rebuildCount}. Фактический километраж не измерялся.</small>
        </div>
        <Link href="/">Спланировать новый маршрут</Link>
      </section>
    </main>
  );
}

