"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";
import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import type { RouteMode } from "@/domain/route/route.types";
import { shareRoute } from "../services/route-sharing";
import type { RouteFormPoint } from "../route-planner.types";

export function ShareRouteButton({ points, result, routeMode }: { points: RouteFormPoint[]; result: RoutePlanningResult; routeMode: RouteMode }) {
  const [status, setStatus] = useState<"idle" | "loading" | "copied" | "error">("idle");
  const share = async () => {
    setStatus("loading");
    try {
      const url = await shareRoute(points, result, routeMode);
      await navigator.clipboard.writeText(url);
      setStatus("copied");
      window.setTimeout(() => setStatus("idle"), 2_000);
    } catch {
      setStatus("error");
    }
  };
  return (
    <button className="share-route-button" type="button" disabled={status === "loading"} onClick={() => void share()}>
      {status === "copied" ? <Check size={16} /> : <Share2 size={16} />}
      {status === "loading" ? "Создаем ссылку…" : status === "copied" ? "Ссылка скопирована" : status === "error" ? "Не удалось поделиться — повторить" : "Поделиться маршрутом"}
    </button>
  );
}
