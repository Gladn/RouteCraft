import type { RoutePlannerSnapshot } from "@/presentation/route-planner/services/route-planner-storage";
import {
  clearRoutePlannerSnapshot,
  loadRoutePlannerSnapshot,
  parseRoutePlannerSnapshot,
} from "@/presentation/route-planner/services/route-planner-storage";
import {
  RouteCraftDatabase,
  routeCraftDatabase,
  routeCraftStores,
} from "./indexed-db/routecraft-database";

const PLANNER_KEY = "plannerSnapshot";

type PlannerRecord = RoutePlannerSnapshot & { key: typeof PLANNER_KEY };

export class IndexedDbPlannerRepository {
  constructor(private readonly database: RouteCraftDatabase) {}

  async get(): Promise<RoutePlannerSnapshot | null> {
    const stored = await this.database.get<PlannerRecord>(routeCraftStores.appMetadata, PLANNER_KEY);
    if (stored) return parseRoutePlannerSnapshot(stored);
    if (typeof window === "undefined") return null;
    const legacy = loadRoutePlannerSnapshot();
    if (!legacy) return null;
    await this.save(legacy);
    clearRoutePlannerSnapshot();
    return legacy;
  }

  async save(snapshot: RoutePlannerSnapshot): Promise<void> {
    await this.database.put(routeCraftStores.appMetadata, { ...snapshot, key: PLANNER_KEY });
  }

  async clear(): Promise<void> {
    await this.database.delete(routeCraftStores.appMetadata, PLANNER_KEY);
    if (typeof window !== "undefined") clearRoutePlannerSnapshot();
  }
}

export const plannerSnapshotRepository = new IndexedDbPlannerRepository(routeCraftDatabase);
