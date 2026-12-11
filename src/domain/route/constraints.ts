import type { RouteMode } from "./route.types";
import type {
  PrecedenceConstraint,
  RoutePlanningConstraints,
  RouteStopOptions,
} from "./stop.types";

export type ConstraintValidationResult = {
  valid: boolean;
  errors: string[];
};

function explicitPosition(stop: RouteStopOptions, destinationCount: number): number | null {
  if (stop.orderConstraint === "first") return 1;
  if (stop.orderConstraint === "last") return destinationCount;
  if (stop.orderConstraint === "fixed-position") return stop.fixedPosition ?? null;
  return null;
}

function hasPrecedenceCycle(stops: RouteStopOptions[], precedence: PrecedenceConstraint[]): boolean {
  const known = new Set(stops.map((stop) => stop.id));
  const edges = new Map<string, string[]>();
  for (const stop of stops) edges.set(stop.id, []);
  for (const rule of precedence) {
    if (known.has(rule.beforeStopId) && known.has(rule.afterStopId)) {
      edges.get(rule.beforeStopId)?.push(rule.afterStopId);
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const next of edges.get(id) ?? []) {
      if (visit(next)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };

  return stops.some((stop) => visit(stop.id));
}

export function validateRouteConstraints(
  constraints: RoutePlanningConstraints,
  destinationCount: number,
  routeMode: RouteMode,
): ConstraintValidationResult {
  const errors: string[] = [];
  const ids = new Set<string>();
  const pointIndexes = new Set<number>();
  const positions = new Map<number, string>();
  const firstStops = constraints.stops.filter((stop) => stop.orderConstraint === "first");
  const lastStops = constraints.stops.filter((stop) => stop.orderConstraint === "last");

  if (firstStops.length > 1) errors.push("Только одна остановка может быть обязательной первой.");
  if (lastStops.length > 1) errors.push("Только одна остановка может быть обязательной последней.");

  for (const stop of constraints.stops) {
    if (ids.has(stop.id)) errors.push(`Остановка ${stop.id} указана в ограничениях дважды.`);
    if (pointIndexes.has(stop.pointIndex)) errors.push(`Позиция точки ${stop.pointIndex} указана дважды.`);
    ids.add(stop.id);
    pointIndexes.add(stop.pointIndex);

    if (stop.pointIndex < 1 || stop.pointIndex > destinationCount) {
      errors.push(`Остановка ${stop.id} не относится к текущему маршруту.`);
    }
    const position = explicitPosition(stop, destinationCount);
    if (stop.orderConstraint === "fixed-position" && position === null) {
      errors.push(`Для остановки ${stop.id} не задана фиксированная позиция.`);
    }
    if (position !== null && (position < 1 || position > destinationCount)) {
      errors.push(`Фиксированная позиция остановки ${stop.id} выходит за пределы маршрута.`);
    }
    if (position !== null) {
      const occupied = positions.get(position);
      if (occupied && occupied !== stop.id) {
        errors.push(`Остановки ${occupied} и ${stop.id} претендуют на одну позицию ${position}.`);
      }
      positions.set(position, stop.id);
    }
  }

  if (routeMode === "fixed-finish") {
    const fixedFinish = constraints.stops.find((stop) => stop.pointIndex === destinationCount);
    const explicitLast = constraints.stops.find(
      (stop) => stop.orderConstraint === "last" && stop.pointIndex !== destinationCount,
    );
    if (explicitLast) errors.push("Нельзя назначить другую последнюю остановку при фиксированном финише.");
    const conflictingFixedPosition = constraints.stops.find((stop) => (
      stop.pointIndex !== destinationCount
      && explicitPosition(stop, destinationCount) === destinationCount
    ));
    if (conflictingFixedPosition) {
      errors.push("Последняя позиция уже зарезервирована фиксированным финишем.");
    }
    if (fixedFinish && ["first", "fixed-position"].includes(fixedFinish.orderConstraint ?? "none")) {
      const position = explicitPosition(fixedFinish, destinationCount);
      if (position !== destinationCount) errors.push("Позиция фиксированного финиша не может быть изменена.");
    }
  }

  const seenPrecedence = new Set<string>();
  for (const rule of constraints.precedence) {
    const key = `${rule.beforeStopId}>${rule.afterStopId}`;
    if (seenPrecedence.has(key)) errors.push("Одинаковое ограничение порядка указано несколько раз.");
    seenPrecedence.add(key);
    if (rule.beforeStopId === rule.afterStopId) errors.push("Остановка не может предшествовать самой себе.");
    if (!ids.has(rule.beforeStopId) || !ids.has(rule.afterStopId)) {
      errors.push("Ограничение порядка ссылается на отсутствующую остановку.");
    }
  }
  if (hasPrecedenceCycle(constraints.stops, constraints.precedence)) {
    errors.push("Ограничения порядка образуют противоречивый цикл.");
  }

  for (const rule of constraints.precedence) {
    const before = constraints.stops.find((stop) => stop.id === rule.beforeStopId);
    const after = constraints.stops.find((stop) => stop.id === rule.afterStopId);
    if (!before || !after) continue;
    const beforePosition = explicitPosition(before, destinationCount);
    const afterPosition = explicitPosition(after, destinationCount);
    if (beforePosition !== null && afterPosition !== null && beforePosition >= afterPosition) {
      errors.push(`Ограничение «${before.id} перед ${after.id}» противоречит фиксированным позициям.`);
    }
  }

  return { valid: errors.length === 0, errors: Array.from(new Set(errors)) };
}

function destinationOrder(path: readonly number[]): number[] {
  const withoutStart = path[0] === 0 ? path.slice(1) : path;
  return withoutStart.at(-1) === 0 ? withoutStart.slice(0, -1) : Array.from(withoutStart);
}

export function routeSatisfiesConstraints(
  path: readonly number[],
  constraints: RoutePlanningConstraints,
): boolean {
  const order = destinationOrder(path);
  const positions = new Map(order.map((pointIndex, index) => [pointIndex, index + 1]));
  const idToPoint = new Map(constraints.stops.map((stop) => [stop.id, stop.pointIndex]));

  for (const stop of constraints.stops) {
    const position = positions.get(stop.pointIndex);
    if (!position) return false;
    if (stop.orderConstraint === "first" && position !== 1) return false;
    if (stop.orderConstraint === "last" && position !== order.length) return false;
    if (stop.orderConstraint === "fixed-position" && position !== stop.fixedPosition) return false;
  }
  return constraints.precedence.every((rule) => {
    const before = idToPoint.get(rule.beforeStopId);
    const after = idToPoint.get(rule.afterStopId);
    if (before === undefined || after === undefined) return false;
    return (positions.get(before) ?? Infinity) < (positions.get(after) ?? -Infinity);
  });
}

export function buildConstraintCompliantPath(
  preferredPath: readonly number[],
  constraints: RoutePlanningConstraints,
  routeMode: RouteMode,
): number[] | null {
  const preferred = destinationOrder(preferredPath);
  const destinationCount = preferred.length;
  const stopByPoint = new Map(constraints.stops.map((stop) => [stop.pointIndex, stop]));
  const pointById = new Map(constraints.stops.map((stop) => [stop.id, stop.pointIndex]));
  const predecessors = new Map<number, Set<number>>();
  for (const pointIndex of preferred) predecessors.set(pointIndex, new Set());
  for (const rule of constraints.precedence) {
    const before = pointById.get(rule.beforeStopId);
    const after = pointById.get(rule.afterStopId);
    if (before !== undefined && after !== undefined) predecessors.get(after)?.add(before);
  }

  const forced = new Map<number, number>();
  for (const stop of constraints.stops) {
    const position = explicitPosition(stop, destinationCount);
    if (position !== null) forced.set(position, stop.pointIndex);
  }
  if (routeMode === "fixed-finish") forced.set(destinationCount, destinationCount);

  const used = new Set<number>();
  const failedStates = new Set<string>();
  let exploredStates = 0;
  const search = (position: number, result: number[]): number[] | null => {
    if (position > destinationCount) return result;
    exploredStates += 1;
    if (exploredStates > 100_000) return null;
    const stateKey = `${position}:${Array.from(used).sort((a, b) => a - b).join(",")}`;
    if (failedStates.has(stateKey)) return null;
    const forcedPoint = forced.get(position);
    const candidates = forcedPoint !== undefined ? [forcedPoint] : preferred.filter((pointIndex) => {
      if (used.has(pointIndex)) return false;
      const reservedPosition = Array.from(forced.entries()).find(([, value]) => value === pointIndex)?.[0];
      if (reservedPosition !== undefined && reservedPosition !== position) return false;
      return true;
    });
    for (const selected of candidates) {
      if (used.has(selected) || !stopByPoint.has(selected)) continue;
      if (!Array.from(predecessors.get(selected) ?? []).every((required) => used.has(required))) continue;
      used.add(selected);
      const found = search(position + 1, [...result, selected]);
      if (found) return found;
      used.delete(selected);
    }
    failedStates.add(stateKey);
    return null;
  };

  const result = search(1, []);
  if (!result) return null;

  const path = routeMode === "round-trip" ? [0, ...result, 0] : [0, ...result];
  return routeSatisfiesConstraints(path, constraints) ? path : null;
}
