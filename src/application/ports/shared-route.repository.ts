import type { SharedRouteDto } from "@/domain/sharing/shared-route.types";

export interface SharedRouteRepository {
  create(route: Omit<SharedRouteDto, "id" | "expiresAt">): Promise<{
    id: string;
    expiresAt: string;
  }>;
  getById(id: string): Promise<SharedRouteDto | null>;
}
