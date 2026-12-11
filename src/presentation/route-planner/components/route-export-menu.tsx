"use client";

import { Check, Clipboard, FileDown, FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import { copyRouteAsText, exportRouteCsv, exportRouteXlsx } from "../services/route-export";
import type { RouteFormPoint } from "../route-planner.types";

export function RouteExportMenu({ points, result }: { points: RouteFormPoint[]; result: RoutePlanningResult }) {
  const [copied, setCopied] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const copy = async () => {
    await copyRouteAsText(points, result);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_800);
  };
  return (
    <div className="route-export-menu">
      <button type="button" onClick={() => void copy()}>{copied ? <Check size={16} /> : <Clipboard size={16} />}{copied ? "Скопировано" : "Скопировать порядок"}</button>
      <button type="button" onClick={() => exportRouteCsv(points, result)}><FileDown size={16} /> CSV</button>
      <button type="button" disabled={exportingXlsx} onClick={async () => { setExportingXlsx(true); try { await exportRouteXlsx(points, result); } finally { setExportingXlsx(false); } }}><FileSpreadsheet size={16} /> {exportingXlsx ? "Готовим…" : "XLSX"}</button>
    </div>
  );
}
