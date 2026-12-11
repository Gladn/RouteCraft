import { buildCoordinateMatrix } from "@/domain/route/optimization/fast/build-coordinate-matrix";
import { optimizeForObjective } from "@/domain/route/optimization/objective-optimizer";
import { calculateRouteTotals, getCurrentOrder } from "@/domain/route/optimization/route-paths";
import { resolveOptimizationAlgorithm } from "@/domain/route/optimization/strategy-resolver";
import type { RouteObjective } from "@/domain/route/optimization/types";
import { calculateRouteSchedule } from "@/domain/route/schedule";
import type { RoutePlanningConstraints, RouteStopOptions } from "@/domain/route/stop.types";
import type { GeoPoint } from "@/domain/route/route.types";
import type { OptimizeRouteRequest, RoutePlanningResult } from "../models/route-planning.models";
import type { RouteGeometryPort, RouteMatrixPort } from "../ports/routing.port";
import { InvalidRouteConfigurationError } from "../errors/invalid-route-configuration.error";

export class OptimizeRouteUseCase {
  constructor(
    private readonly routeMatrix: RouteMatrixPort,
    private readonly routeGeometry: RouteGeometryPort,
    private readonly deepSearchTimeMs: number,
  ) {}

  async execute(request: OptimizeRouteRequest): Promise<RoutePlanningResult> {
    const points = this.buildPoints(request);
    const destinationCount = points.length - 1;
    const constraints = this.buildConstraints(request, destinationCount);
    const requestedObjective = request.objective ?? "balanced";
    const hasScheduleRules = Boolean(request.plannedStartAt)
      || constraints.stops.some((stop) => stop.timeWindow || (stop.serviceDurationMinutes ?? 0) > 0);
    if (request.optimizationMode === "fast" && hasScheduleRules && destinationCount > 30) {
      throw new InvalidRouteConfigurationError("Расписание и временные окна в быстром режиме поддерживаются максимум для 30 адресов.");
    }
    const useRoadMatrix = request.optimizationMode !== "fast" || hasScheduleRules;
    const algorithm = request.optimizationMode === "fast" && useRoadMatrix
      ? "road-matrix-multistart-2opt" as const
      : resolveOptimizationAlgorithm(request.optimizationMode, destinationCount);
    const matrix = useRoadMatrix ? await this.routeMatrix.getMatrix(points) : buildCoordinateMatrix(points);
    const currentOrder = getCurrentOrder(points.length, request.routeMode);
    const currentMatrixTotals = calculateRouteTotals(matrix, currentOrder);
    const objectives: RouteObjective[] = [requestedObjective, "fastest", "shortest", "balanced"];
    const optimizations = objectives.map((objective) => ({
      objective,
      optimized: optimizeForObjective(
        matrix,
        request.routeMode,
        request.optimizationMode,
        algorithm,
        this.deepSearchTimeMs,
        { objective, constraints, plannedStartAt: request.plannedStartAt },
      ),
    }));
    const seenOrders = new Set<string>();
    const uniqueOptimizations = optimizations.filter((variant) => {
      const key = variant.optimized.orderedPointIndexes.join(",");
      if (seenOrders.has(key)) return false;
      seenOrders.add(key);
      return true;
    });
    const primary = uniqueOptimizations[0];
    if (!primary) throw new Error("Не удалось построить основной вариант маршрута.");
    // The requested objective is mandatory. Optional comparison routes must never
    // turn a successfully calculated primary route into a 500 response.
    const primaryGeometry = await this.routeGeometry.getRoute(
      primary.optimized.orderedPointIndexes.map((index) => points[index]),
    );
    const currentPoints = currentOrder.map((index) => points[index]);
    const optionalRequests = [
      ...(currentMatrixTotals ? [{ kind: "current" as const, objective: undefined, promise: this.routeGeometry.getRoute(currentPoints) }] : []),
      ...uniqueOptimizations.slice(1).map((variant) => ({
        kind: "variant" as const,
        objective: variant.objective,
        promise: this.routeGeometry.getRoute(
          variant.optimized.orderedPointIndexes.map((index) => points[index]),
        ),
      })),
    ];
    const optionalResults = await Promise.allSettled(optionalRequests.map((request) => request.promise));
    const variantGeometries = new Map<RouteObjective, Awaited<ReturnType<RouteGeometryPort["getRoute"]>>>([
      [primary.objective, primaryGeometry],
    ]);
    optionalResults.forEach((result, index) => {
      const request = optionalRequests[index];
      if (result.status === "fulfilled") {
        if (request.kind === "variant" && request.objective) {
          variantGeometries.set(request.objective, result.value);
        }
        return;
      }
      console.warn({
        event: "optional_route_variant_failed",
        variant: request.kind === "current" ? "current" : request.objective,
        errorName: result.reason instanceof Error ? result.reason.name : "UnknownError",
      });
    });
    const currentResultIndex = optionalRequests.findIndex((request) => request.kind === "current");
    const currentResult = currentResultIndex >= 0 ? optionalResults[currentResultIndex] : undefined;
    const currentGeometry = currentResult?.status === "fulfilled" ? currentResult.value : null;
    const current = currentGeometry
      ? { durationSeconds: currentGeometry.durationSeconds, distanceMeters: currentGeometry.distanceMeters }
      : null;
    const variants = uniqueOptimizations.flatMap((variant) => {
      const geometry = variantGeometries.get(variant.objective);
      if (!geometry) return [];
      const optimized = {
        ...variant.optimized,
        durationSeconds: geometry.durationSeconds,
        distanceMeters: geometry.distanceMeters,
      };
      return [{
        id: `${variant.objective}-${optimized.orderedPointIndexes.join("-")}`,
        objective: variant.objective,
        optimized,
        geometry,
        schedule: request.plannedStartAt
          ? calculateRouteSchedule(matrix, optimized.orderedPointIndexes, constraints.stops, request.plannedStartAt)
          : null,
      }];
    });
    const active = variants.find((variant) => variant.objective === requestedObjective) ?? variants[0];
    if (!active) throw new Error("Не удалось построить ни одного варианта маршрута.");
    return {
      currentOrder,
      current,
      optimized: active.optimized,
      currentGeometry,
      optimizedGeometry: active.geometry,
      pointCount: destinationCount,
      objective: active.objective,
      activeVariantId: active.id,
      variants,
      plannedStartAt: request.plannedStartAt,
    };
  }

  private buildConstraints(request: OptimizeRouteRequest, destinationCount: number): RoutePlanningConstraints {
    const providedByIndex = new Map(request.stops?.map((stop) => [stop.pointIndex, stop]) ?? []);
    const stops: RouteStopOptions[] = Array.from({ length: destinationCount }, (_, index) => {
      const pointIndex = index + 1;
      return providedByIndex.get(pointIndex) ?? {
        id: `stop-${pointIndex}`,
        pointIndex,
        priority: "normal",
        orderConstraint: "none",
        serviceDurationMinutes: 0,
      };
    });
    return { stops, precedence: request.precedence ?? [] };
  }

  private buildPoints({ start, destinations, fixedFinish, routeMode }: OptimizeRouteRequest): GeoPoint[] {
    if (routeMode === "fixed-finish" && fixedFinish) return [start, ...destinations, fixedFinish];
    return [start, ...destinations];
  }
}
