"use client";

import { Check, Download, HardDrive, Map, Trash2, TriangleAlert, X } from "lucide-react";
import { useOfflineShell } from "@/presentation/pwa/pwa-runtime";
import { ConfirmationDialog, useConfirmationDialog } from "@/presentation/shared/confirmation-dialog";
import { useRouteOfflineMap } from "./use-route-offline-map";

function formatBytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`;
}

export function OfflineReadiness({ routeId, routeRevision, geometry, stops, stopCount, instructionsSaved, compact = false }: {
  routeId: string;
  routeRevision: string;
  geometry: [number, number][];
  stops: Array<{ id: string; coordinates: { lat: number; lon: number } }>;
  stopCount: number;
  instructionsSaved: boolean;
  compact?: boolean;
}) {
  const shell = useOfflineShell();
  const confirmation = useConfirmationDialog();
  const routeMap = useRouteOfflineMap({ routeId, routeRevision, geometry, stops });
  const installedCount = routeMap.installed.length;
  const expectedCount = routeMap.expectedCount || installedCount;
  const partial = routeMap.state === "partial" || (installedCount > 0 && expectedCount > installedCount);
  const installed = routeMap.state === "installed" && !partial;
  const fullyReady = Boolean(installed && instructionsSaved && shell.status === "ready" && shell.assetsReady);
  const preparationStage = routeMap.job?.stage === "validating-map"
    ? "Проверяем карту"
    : routeMap.job?.status === "queued"
      ? "Ожидает подготовки"
      : "Подготавливаем маршрут";

  const deleteMap = async () => {
    if (!await confirmation.request({
      title: "Удалить офлайн-карту маршрута?",
      description: "Пакеты карты будут удалены с этого устройства. Поездка, остановки и инструкции сохранятся.",
      confirmLabel: "Удалить карту",
      cancelLabel: "Оставить карту",
    })) return;
    await routeMap.deleteMap();
  };

  return (
    <section className={`offline-readiness${compact ? " compact" : ""}`}>
      <header><span><HardDrive size={18} /></span><div><strong>Офлайн-готовность</strong><small>{fullyReady ? "Поездка полностью готова к работе без интернета" : "Карта сохраняется только по вашему действию"}</small></div></header>
      <ul>
        <li className="ready"><Check size={15} /> Поездка сохранена</li>
        <li className={shell.status === "ready" ? "ready" : "warning"}>{shell.status === "ready" ? <Check size={15} /> : <TriangleAlert size={15} />} {shell.status === "ready" ? "Приложение подготовлено" : shell.status === "unsupported" ? "Офлайн-запуск не поддерживается браузером" : shell.status === "checking" ? "Проверяем application shell…" : "Повторный запуск без интернета не гарантирован"}</li>
        <li className="ready"><Check size={15} /> {stopCount} остановок сохранено</li>
        <li className={instructionsSaved ? "ready" : "warning"}>{instructionsSaved ? <Check size={15} /> : <TriangleAlert size={15} />} {instructionsSaved ? "Инструкции сохранены" : "Пошаговые инструкции не получены"}</li>
        <li className={shell.assetsReady ? "ready" : "warning"}>{shell.assetsReady ? <Check size={15} /> : <TriangleAlert size={15} />} {shell.assetsReady ? "Локальные шрифты и обозначения сохранены" : "Ресурсы подписей карты не подтверждены"}</li>
      </ul>

      {routeMap.state === "preparing" || routeMap.state === "requesting" ? (
        <div className="offline-route-map-state preparing" role="status">
          <Map size={18} />
          <span><strong>Подготавливаем офлайн-карту</strong><small>{routeMap.state === "requesting" ? "Ставим маршрут в очередь" : preparationStage}. Сохраняем дорогу и территории возле остановок.</small></span>
          <button type="button" onClick={() => void routeMap.cancel()}><X size={15} /> Отменить</button>
        </div>
      ) : routeMap.state === "downloading" ? (
        <div className="offline-map-progress" role="status">
          <div><strong>Скачивание карты маршрута</strong></div>
          <progress max={Math.max(1, routeMap.totalBytes)} value={routeMap.downloadedBytes} />
          <small>{formatBytes(routeMap.downloadedBytes)} из {formatBytes(routeMap.totalBytes)}</small>
          <button type="button" onClick={() => void routeMap.cancel()}><X size={15} /> Отменить</button>
        </div>
      ) : routeMap.state === "cancelled" ? (
        <div className="offline-route-map-state missing" role="status">
          <X size={18} />
          <span><strong>Подготовка карты отменена</strong><small>Серверная задача остановлена, временные файлы удаляются.</small></span>
          <button type="button" className="offline-map-action" onClick={() => void routeMap.requestDownload()}><Download size={17} /> Подготовить заново</button>
        </div>
      ) : installed ? (
        <div className="offline-route-map-state installed">
          <Check size={18} />
          <span><strong>Офлайн-карта установлена</strong><small>Маршрут, остановки, дороги и подписи доступны без интернета.</small></span>
          <button type="button" className="offline-map-delete" onClick={() => void deleteMap()}><Trash2 size={15} /> Удалить карту</button>
        </div>
      ) : partial ? (
        <div className="offline-route-map-state partial">
          <Map size={18} />
          <span><strong>Ближайшие участки доступны офлайн</strong><small>Следующие участки маршрута ещё не скачаны.</small></span>
          <button type="button" className="offline-map-action" onClick={() => void routeMap.requestDownload()}><Download size={16} /> Скачать оставшиеся участки</button>
        </div>
      ) : (
        <div className="offline-route-map-state missing">
          <Map size={18} />
          <span><strong>Карта маршрута не скачана</strong><small>Маршрут, остановки и инструкции уже сохранены. Без интернета географическая подложка будет недоступна.</small></span>
          <button type="button" className="offline-map-action" onClick={() => void routeMap.requestDownload()}><Download size={17} /> Скачать карту маршрута</button>
        </div>
      )}
      {routeMap.error && <p className="offline-map-error" role="alert">{routeMap.error}</p>}
      <ConfirmationDialog controller={confirmation} />
    </section>
  );
}
