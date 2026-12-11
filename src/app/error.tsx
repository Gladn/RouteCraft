"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";

export default function ApplicationError({ reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="fatal-error">
      <section>
        <span><AlertTriangle size={28} /></span>
        <h1>Не удалось открыть RouteCraft</h1>
        <p>
          Введенные адреса сохранены на этом устройстве. Проверьте интернет-соединение
          и попробуйте восстановить страницу.
        </p>
        <button type="button" onClick={reset}>
          <RotateCcw size={17} /> Попробовать снова
        </button>
      </section>
    </main>
  );
}
