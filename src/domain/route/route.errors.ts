export class RouteUnavailableError extends Error {
  constructor(message = "Не удалось построить полный маршрут между выбранными точками.") {
    super(message);
    this.name = "RouteUnavailableError";
  }
}
