import { Cloud, Database, LoaderCircle, TriangleAlert, WifiOff } from "lucide-react";
import type { ResolvedMapArchive } from "@/presentation/offline-maps/offline-maps-provider";
import type { MapRenderingStatus } from "./map-rendering-status";

export function MapSourceStatus({ status, archive, details, trip = false }: {
  status: MapRenderingStatus;
  archive: ResolvedMapArchive | null;
  details?: string | null;
  trip?: boolean;
}) {
  const className = `map-source-status ${status}${trip ? " trip-map-source-status" : ""}`;
  if (status === "local-ready" || status === "remote-ready") {
    if (archive?.fallbackReason === "local-corrupted") {
      return <div className={`${className} warning`} role="status"><TriangleAlert /><span><strong>Локальная карта повреждена</strong><small>Используется онлайн-карта</small></span></div>;
    }
    if (archive?.fallbackReason === "local-missing") {
      return <div className={`${className} warning`} role="status"><TriangleAlert /><span><strong>Локальная карта не найдена</strong><small>Используется онлайн-карта</small></span></div>;
    }
    return <div className={`${className} ready`} role="status">{status === "local-ready" ? <Database /> : <Cloud />}<strong>{status === "local-ready" ? "Офлайн-карта" : "Онлайн-карта"}</strong></div>;
  }
  if (status === "initializing" || status === "local-loading" || status === "remote-loading") {
    return (
      <div className={`${className} loading`} role="status">
        <LoaderCircle className="spin" />
        <span><strong>Карта загружается</strong><small>{status === "local-loading" ? "Открываем карту на устройстве" : status === "remote-loading" ? "Подключаем онлайн-карту" : "Выбираем доступную карту"}</small></span>
      </div>
    );
  }
  if (status === "no-offline-coverage") {
    return <div className={`${className} offline`} role="status"><WifiOff /><span><strong>Нет загруженной карты этой области</strong><small>Маршрут и остановки продолжают отображаться</small></span></div>;
  }
  if (status === "local-corrupted") {
    return <div className={`${className} error`} role="status"><TriangleAlert /><span><strong>Локальная карта повреждена</strong><small>Удалите её и скачайте заново</small></span></div>;
  }
  return (
    <div className={`${className} error`} role="status">
      <TriangleAlert />
      <span><strong>{status === "style-error" ? "Часть оформления карты недоступна" : "Не удалось загрузить подложку"}</strong><small>{details || "Маршрут и точки продолжают отображаться"}</small></span>
    </div>
  );
}
