import type { RouteNavigationStep } from "@/domain/route/route.types";

export type NavigationDirection = "straight" | "left" | "right" | "uturn" | "arrive" | "roundabout";

export type NavigationInstruction = {
  direction: NavigationDirection;
  title: string;
  roadName: string | null;
};

function directionFromModifier(modifier?: string): NavigationDirection {
  if (modifier === "uturn") return "uturn";
  if (modifier?.includes("left")) return "left";
  if (modifier?.includes("right")) return "right";
  return "straight";
}

function turnTitle(modifier?: string): string {
  switch (modifier) {
    case "sharp left": return "Резко поверните налево";
    case "left": return "Поверните налево";
    case "slight left": return "Держитесь левее";
    case "sharp right": return "Резко поверните направо";
    case "right": return "Поверните направо";
    case "slight right": return "Держитесь правее";
    case "uturn": return "Развернитесь";
    default: return "Продолжайте прямо";
  }
}

export function getNavigationInstruction(step: RouteNavigationStep): NavigationInstruction {
  const { type, modifier, exit } = step.maneuver;
  const direction = directionFromModifier(modifier);
  let title: string;

  switch (type) {
    case "arrive":
      return { direction: "arrive", title: "Вы прибыли к остановке", roadName: null };
    case "roundabout":
    case "rotary":
    case "roundabout turn":
      title = exit ? `На круге выберите ${exit}-й съезд` : "Въезжайте на круг";
      return { direction: "roundabout", title, roadName: step.name || null };
    case "exit roundabout":
    case "exit rotary":
      return { direction, title: "Съезжайте с круга", roadName: step.name || null };
    case "fork":
      title = direction === "left" ? "На развилке держитесь левее" : "На развилке держитесь правее";
      break;
    case "merge":
      title = direction === "left" ? "Перестройтесь левее" : direction === "right" ? "Перестройтесь правее" : "Влейтесь в поток";
      break;
    case "on ramp":
      title = direction === "left" ? "Выезжайте на левый съезд" : "Выезжайте на правый съезд";
      break;
    case "off ramp":
      title = direction === "left" ? "Сверните на левый съезд" : "Сверните на правый съезд";
      break;
    case "end of road":
      title = direction === "left" ? "В конце дороги поверните налево" : "В конце дороги поверните направо";
      break;
    case "turn":
      title = turnTitle(modifier);
      break;
    case "new name":
    case "continue":
      title = modifier && modifier !== "straight" ? turnTitle(modifier) : "Продолжайте движение";
      break;
    default:
      title = turnTitle(modifier);
  }

  return { direction, title, roadName: step.name || null };
}
