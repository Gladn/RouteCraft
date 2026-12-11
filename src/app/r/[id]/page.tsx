import { Route as RouteIcon } from "lucide-react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { sharedRouteRepository } from "@/infrastructure/persistence/sqlite-shared-route.repository";
import { sharedRouteIdSchema } from "@/presentation/sharing/shared-route-schema";
import { RouteMap } from "@/presentation/route-planner/components/route-map";
import { formatDistance, formatDuration } from "@/shared/formatters/route-formatters";
import { SHARED_ROUTE_RETENTION_DAYS } from "@/shared/config/shared-route-retention";

export const dynamic = "force-dynamic";

export default async function SharedRoutePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!sharedRouteIdSchema.safeParse(id).success) notFound();
  const route = await sharedRouteRepository.getById(id);
  if (!route) notFound();
  const points = route.stops.map((stop, index) => ({
    id: `shared-${index}`,
    inputValue: stop.address,
    displayName: stop.address,
    coordinates: stop.coordinates,
    metadata: { name: stop.label },
  }));
  return (
    <main className="shared-route-page">
      <header className="site-header">
        <Link className="brand" href="/"><span><RouteIcon size={21} /></span><strong>Route<span>Craft</span></strong></Link>
        <p>Публичный маршрут · временное хранение</p>
      </header>
      <section className="shared-route-hero">
        <p>Маршрут по публичной ссылке</p>
        <h1>{route.stops.length - 1} остановок</h1>
        <div>{route.durationSeconds !== undefined && <strong>{formatDuration(route.durationSeconds)}</strong>}{route.distanceMeters !== undefined && <strong>{formatDistance(route.distanceMeters)}</strong>}</div>
        <small>Телефоны и приватные комментарии не публикуются. Ссылка хранится временно и автоматически удаляется через {SHARED_ROUTE_RETENTION_DAYS} дней.</small>
      </section>
      <div className="shared-route-grid">
        <section className="shared-route-list">
          {route.stops.map((stop, index) => (
            <article key={`${stop.sequence}-${index}`}><span>{index === 0 ? "S" : index}</span><div>{stop.label && <strong>{stop.label}</strong>}<p>{stop.address}</p></div></article>
          ))}
        </section>
        <aside className="map-card shared-map-card">
          <div className="map-heading"><div><h2>Карта маршрута</h2><p>Порядок остановок</p></div></div>
          <RouteMap points={points} order={points.map((_, index) => index)} fixedFinish={route.routeMode === "fixed-finish"} canAddPoint={false} />
        </aside>
      </div>
    </main>
  );
}
