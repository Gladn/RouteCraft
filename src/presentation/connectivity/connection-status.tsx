"use client";

import { CloudOff, Wifi, WifiOff } from "lucide-react";
import { useConnectionStatus } from "./connection-provider";

export function ConnectionStatus() {
  const { state } = useConnectionStatus();
  return (
    <div className={`connection-status ${state}`} role="status" aria-live="polite">
      {state === "online" ? <Wifi size={14} /> : state === "offline" ? <WifiOff size={14} /> : <CloudOff size={14} />}
      <span>
        {state === "online"
          ? "Онлайн"
          : state === "offline"
            ? "Нет соединения · поездка работает офлайн"
            : "Сеть нестабильна · часть сервисов недоступна"}
      </span>
    </div>
  );
}
