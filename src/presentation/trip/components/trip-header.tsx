import Link from "next/link";
import { ArrowLeft, Route } from "lucide-react";
import type { TripProgress } from "@/domain/trip/types";

export function TripHeader({ progress }: { progress: TripProgress }) {
  const percentage = progress.total ? Math.round(progress.completed / progress.total * 100) : 0;
  return (
    <header className="trip-header">
      <Link href="/" aria-label="Вернуться к планированию"><ArrowLeft size={22} /></Link>
      <div className="trip-header-title">
        <span><Route size={17} /> Активная поездка</span>
        <div className="trip-progress-bar" aria-label={`Посещено ${progress.completed} из ${progress.total}`}>
          <i style={{ width: `${percentage}%` }} />
        </div>
      </div>
      <strong>{progress.completed} / {progress.total}</strong>
    </header>
  );
}

