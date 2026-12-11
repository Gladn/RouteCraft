"use client";

import { AlertTriangle, CopyPlus, FolderOpen, History, LoaderCircle, Play, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { SavedRoute } from "@/application/models/saved-route.models";
import { formatDistance, formatDuration } from "@/shared/formatters/route-formatters";
import {
  ROUTE_HISTORY_CHANGED_EVENT,
} from "../services/route-history-storage";
import { routeHistoryRepository } from "@/infrastructure/persistence/indexed-db-route-history.repository";

export function RouteHistory({ onRestore }: { onRestore: (route: SavedRoute, options?: { keepResult?: boolean; duplicate?: boolean }) => void }) {
  const [routes, setRoutes] = useState<SavedRoute[]>([]);
  const [routeToDelete, setRouteToDelete] = useState<SavedRoute | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  useEffect(() => {
    const refresh = () => void routeHistoryRepository.getAll().then(setRoutes);
    void refresh();
    window.addEventListener(ROUTE_HISTORY_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(ROUTE_HISTORY_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  useEffect(() => {
    if (!routeToDelete) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || deleting) return;
      setRouteToDelete(null);
      setDeleteError(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [deleting, routeToDelete]);

  const routeTitle = (route: SavedRoute) => (
    route.name ?? `${route.start.displayName.split(",")[0]} · ${route.points.length} остановок`
  );

  const confirmDelete = async () => {
    if (!routeToDelete || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      setRoutes(await routeHistoryRepository.delete(routeToDelete.id));
      setRouteToDelete(null);
    } catch {
      setDeleteError("Не удалось удалить маршрут. Проверьте доступ к хранилищу и попробуйте ещё раз.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="route-history-card">
      <div className="history-heading"><span><History size={19} /></span><div><h2>Мои маршруты</h2><p>Сохраняются только на этом устройстве</p></div><strong>{routes.length}</strong></div>
      {!routes.length && <div className="history-empty">После успешной оптимизации маршрут появится здесь.</div>}
      <div className="history-list">
        {routes.map((route) => {
          const result = route.result?.optimized;
          return (
            <article key={route.id}>
              <div className="history-route-copy">
                <small>{new Date(route.updatedAt).toLocaleString("ru-RU", { day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" })}</small>
                <strong>{routeTitle(route)}</strong>
                <span>{result ? `${formatDuration(result.durationSeconds)} · ${formatDistance(result.distanceMeters)}` : "Черновик маршрута"}</span>
              </div>
              <div className="history-actions">
                <button type="button" onClick={() => onRestore(route, { keepResult: true })}><FolderOpen size={15} /> Открыть</button>
                <button type="button" onClick={() => onRestore(route)}><Play size={15} /> Повторить</button>
                <button type="button" onClick={() => onRestore(route, { duplicate: true })}><CopyPlus size={15} /> Дублировать</button>
                <button
                  className="danger"
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setRouteToDelete(route);
                  }}
                  aria-label={`Удалить маршрут «${routeTitle(route)}»`}
                ><Trash2 size={15} /></button>
              </div>
            </article>
          );
        })}
      </div>
      {routeToDelete && (
        <div
          className="history-delete-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget || deleting) return;
            setRouteToDelete(null);
            setDeleteError(null);
          }}
        >
          <section
            className="history-delete-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="history-delete-title"
            aria-describedby="history-delete-description"
          >
            <button
              type="button"
              className="history-delete-close"
              aria-label="Закрыть подтверждение удаления"
              disabled={deleting}
              onClick={() => setRouteToDelete(null)}
            ><X /></button>
            <span className="history-delete-icon"><AlertTriangle /></span>
            <div>
              <h2 id="history-delete-title">Удалить маршрут?</h2>
              <p id="history-delete-description">«{routeTitle(routeToDelete)}» будет удалён только с этого устройства. Это действие нельзя отменить.</p>
            </div>
            {deleteError && <p className="history-delete-error" role="alert">{deleteError}</p>}
            <div className="history-delete-actions">
              <button
                type="button"
                autoFocus
                disabled={deleting}
                onClick={() => {
                  setRouteToDelete(null);
                  setDeleteError(null);
                }}
              >Оставить маршрут</button>
              <button type="button" className="danger" disabled={deleting} onClick={() => void confirmDelete()}>
                {deleting ? <LoaderCircle className="spin" /> : <Trash2 />}
                {deleting ? "Удаляем…" : "Удалить маршрут"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
