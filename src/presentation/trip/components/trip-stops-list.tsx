import { ArrowRight, Ban, Check, Circle, Pencil, Trash2 } from "lucide-react";
import type { TripStop } from "@/domain/trip/types";

const statusLabels = {
  completed: "Посещено",
  current: "Следующая",
  pending: "Ожидает",
  skipped: "Пропущено",
} as const;

function StatusIcon({ status }: { status: TripStop["status"] }) {
  if (status === "completed") return <Check size={17} />;
  if (status === "current") return <ArrowRight size={17} />;
  if (status === "skipped") return <Ban size={17} />;
  return <Circle size={14} />;
}

export function TripStopsList({
  stops,
  onEdit,
  onSkip,
  onRemove,
  onPreview,
}: {
  stops: TripStop[];
  onEdit: (stop: TripStop) => void;
  onSkip: (stopId: string) => void;
  onRemove: (stopId: string) => void;
  onPreview: (stopId: string) => void;
}) {
  return (
    <details className="trip-stops-panel">
      <summary>Все остановки <span>{stops.length}</span></summary>
      <div className="trip-stops-list">
        {[...stops].sort((a, b) => a.currentSequence - b.currentSequence).map((stop) => (
          <div className={`trip-stop-row ${stop.status}`} key={stop.id}>
            <span className="trip-stop-status"><StatusIcon status={stop.status} /></span>
            <button type="button" className="trip-stop-preview-button" onClick={() => onPreview(stop.id)}>
              <strong>{stop.currentSequence}. {stop.displayName}</strong>
              {stop.originalAddress && stop.originalAddress !== stop.displayName && <small>{stop.originalAddress}</small>}
              <small>{statusLabels[stop.status]}{stop.kind === "return-to-start" ? " · возврат к старту" : ""}</small>
            </button>
            {stop.status === "pending" && (
              <span className="trip-stop-row-actions">
                <button type="button" onClick={() => onEdit(stop)} aria-label={`Изменить ${stop.displayName}`}><Pencil size={16} /></button>
                <button type="button" onClick={() => onSkip(stop.id)} aria-label={`Пропустить ${stop.displayName}`}><Ban size={16} /></button>
                {!stop.lockedAsFinal && (
                  <button type="button" onClick={() => onRemove(stop.id)} aria-label={`Удалить ${stop.displayName}`}><Trash2 size={16} /></button>
                )}
              </span>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
