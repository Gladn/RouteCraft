import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Check,
  CornerUpLeft,
  CornerUpRight,
  Undo2,
} from "lucide-react";
import type { LaneIndication, RouteNavigationLane } from "@/domain/route/route.types";
import type { LaneGuidanceState } from "@/domain/trip/navigation/lane-guidance";

const indicationLabels: Record<LaneIndication, string> = {
  left: "налево",
  "slight-left": "плавно налево",
  "sharp-left": "резко налево",
  straight: "прямо",
  "slight-right": "плавно направо",
  right: "направо",
  "sharp-right": "резко направо",
  uturn: "разворот",
};

function IndicationIcon({ indication }: { indication: LaneIndication }) {
  switch (indication) {
    case "left": return <ArrowLeft />;
    case "slight-left": return <ArrowUpLeft />;
    case "sharp-left": return <CornerUpLeft />;
    case "straight": return <ArrowUp />;
    case "slight-right": return <ArrowUpRight />;
    case "right": return <ArrowRight />;
    case "sharp-right": return <CornerUpRight />;
    case "uturn": return <Undo2 />;
  }
}

function laneLabel(lane: RouteNavigationLane, index: number): string {
  const directions = lane.indications.length
    ? lane.indications.map((item) => indicationLabels[item]).join(" или ")
    : "направление не указано";
  const suitability = lane.validity === "valid"
    ? "подходит для маршрута"
    : lane.validity === "invalid"
      ? "не подходит для маршрута"
      : "применимость не подтверждена";
  return `Полоса ${index + 1}: ${directions}, ${suitability}.`;
}

export function LaneGuidance({ guidance }: { guidance: LaneGuidanceState }) {
  return (
    <div className="lane-guidance" data-testid="lane-guidance" aria-label="Подсказка по полосам движения">
      <span className="lane-guidance-title">Выберите полосу</span>
      <div className="lane-guidance-list" role="list">
        {guidance.lanes.map((lane, index) => (
          <div
            key={`${guidance.key}-${index}`}
            role="listitem"
            aria-label={laneLabel(lane, index)}
            className={`lane-guidance-lane ${lane.validity}${lane.isActive ? " active" : ""}`}
          >
            <span className="lane-guidance-arrows">
              {lane.indications.map((indication, indicationIndex) => (
                <IndicationIcon key={`${indication}-${indicationIndex}`} indication={indication} />
              ))}
            </span>
            {lane.isValid && <Check className="lane-guidance-valid" aria-hidden="true" />}
            {lane.validity === "unknown" && <span className="lane-guidance-unknown" aria-hidden="true">?</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
