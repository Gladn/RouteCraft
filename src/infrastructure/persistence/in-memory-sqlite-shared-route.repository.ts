export {
  sharedRouteRepository,
  SqliteSharedRouteRepository,
} from "./sqlite-shared-route.repository";

import { SqliteSharedRouteRepository } from "./sqlite-shared-route.repository";

/** @deprecated Use SqliteSharedRouteRepository. Kept for backward-compatible imports. */
export class InMemorySqliteSharedRouteRepository extends SqliteSharedRouteRepository {
  constructor() {
    super(":memory:");
  }
}
