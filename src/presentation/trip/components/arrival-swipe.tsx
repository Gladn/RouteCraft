"use client";

import { Check, ChevronsRight } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export const ARRIVAL_SWIPE_THRESHOLD = 0.72;

export function calculateArrivalSwipeProgress(distance: number, availableDistance: number): number {
  if (availableDistance <= 0) return 0;
  return Math.max(0, Math.min(1, distance / availableDistance));
}

export function isArrivalSwipeComplete(progress: number): boolean {
  return progress >= ARRIVAL_SWIPE_THRESHOLD;
}

export function ArrivalSwipe({
  disabled,
  onComplete,
}: {
  disabled: boolean;
  onComplete: () => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const startX = useRef<number | null>(null);
  const completed = useRef(false);
  const distanceRef = useRef(0);
  const [distance, setDistance] = useState(0);
  const [maximumDistance, setMaximumDistance] = useState(1);
  const [confirmed, setConfirmed] = useState(false);

  const availableDistance = () => Math.max(1, (trackRef.current?.clientWidth ?? 0) - 62);

  const reset = () => {
    startX.current = null;
    distanceRef.current = 0;
    setDistance(0);
  };

  const complete = () => {
    if (disabled || completed.current) return;
    completed.current = true;
    setConfirmed(true);
    distanceRef.current = maximumDistance;
    setDistance(maximumDistance);
    onComplete();
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setMaximumDistance(availableDistance());
    startX.current = event.clientX - distance;
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (startX.current === null || disabled) return;
    const nextDistance = Math.max(0, Math.min(event.clientX - startX.current, availableDistance()));
    distanceRef.current = nextDistance;
    setDistance(nextDistance);
  };

  const handlePointerUp = () => {
    if (startX.current === null) return;
    const progress = calculateArrivalSwipeProgress(distanceRef.current, availableDistance());
    if (isArrivalSwipeComplete(progress)) complete();
    else reset();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    complete();
  };

  const progress = calculateArrivalSwipeProgress(distance, maximumDistance);

  return (
    <div
      ref={trackRef}
      className={`arrival-swipe${disabled ? " disabled" : ""}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-label="Проведите вправо, чтобы отметить остановку посещённой"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={reset}
      onKeyDown={handleKeyDown}
    >
      <i className="arrival-swipe-fill" style={{ width: `${Math.max(12, progress * 100)}%` }} />
      <span className="arrival-swipe-thumb" style={{ transform: `translateX(${distance}px)` }}>
        {confirmed ? <Check /> : <ChevronsRight />}
      </span>
      <strong>{confirmed ? "Готово" : "Проведите — точка посещена"}</strong>
    </div>
  );
}
