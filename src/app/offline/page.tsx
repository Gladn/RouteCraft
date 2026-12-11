import Link from "next/link";

export default function OfflinePage() {
  return (
    <main className="offline-fallback-page">
      <section>
        <span aria-hidden="true">↯</span>
        <h1>Нет соединения</h1>
        <p>
          RouteCraft продолжит активную поездку из сохранённых данных. Для построения нового
          маршрута и поиска неизвестных адресов дождитесь восстановления интернета.
        </p>
        <div>
          <Link href="/trip">Продолжить поездку</Link>
          <Link href="/">Открыть RouteCraft</Link>
        </div>
      </section>
    </main>
  );
}
