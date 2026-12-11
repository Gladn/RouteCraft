import type { SavedRoute } from "@/application/models/saved-route.models";

export interface RouteHistoryRepository {
  getAll(): Promise<SavedRoute[]>;
  save(route: SavedRoute): Promise<SavedRoute[]>;
  delete(id: string): Promise<SavedRoute[]>;
}
