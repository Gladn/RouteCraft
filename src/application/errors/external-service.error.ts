export type ExternalServiceErrorCode = "TIMEOUT" | "UNAVAILABLE" | "NO_ROUTE";

export class ExternalServiceError extends Error {
  constructor(
    message: string,
    public readonly code: ExternalServiceErrorCode = "UNAVAILABLE",
  ) {
    super(message);
    this.name = "ExternalServiceError";
  }
}
