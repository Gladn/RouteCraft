export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours > 0 ? `${hours} ч ${rest > 0 ? `${rest} мин` : ""}`.trim() : `${minutes} мин`;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} м`;
  return `${(meters / 1000).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} км`;
}
