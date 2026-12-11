export class InvalidRouteConfigurationError extends Error {
  readonly code = "INVALID_INPUT";

  constructor(message: string) {
    super(message);
    this.name = "InvalidRouteConfigurationError";
  }
}
