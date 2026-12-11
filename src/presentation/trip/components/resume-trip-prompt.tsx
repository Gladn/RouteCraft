import { ArrowRight, Clock3, LoaderCircle, Route } from "lucide-react";
import { getCurrentStop, getTripProgress } from "@/domain/trip/trip-state";
import type { ActiveTrip } from "@/domain/trip/types";

export function ResumeTripPrompt({
  trip,
  onResume,
  onDiscard,
  resuming = false,
}: {
  trip: ActiveTrip;
  onResume: () => void;
  onDiscard: () => void;
  resuming?: boolean;
}) {
  const progress = getTripProgress(trip);
  const current = getCurrentStop(trip);
  return (
    <section className="resume-trip-prompt" role="status">
      <span className="resume-trip-icon"><Route size={23} /></span>
      <div className="resume-trip-copy">
        <p><Clock3 size={14} /> У вас есть незавершенная поездка</p>
        <h2>Посещено {progress.completed} из {progress.total}</h2>
        <span>Следующая остановка: {current?.displayName ?? "все точки обработаны"}</span>
      </div>
      <div className="resume-trip-actions">
        <button type="button" onClick={onResume} disabled={resuming}>
          {resuming ? <><LoaderCircle className="spin" size={17} /> Продолжаем…</> : <>Продолжить поездку <ArrowRight size={17} /></>}
        </button>
        <button type="button" onClick={onDiscard}>Завершить и начать заново</button>
      </div>
    </section>
  );
}
