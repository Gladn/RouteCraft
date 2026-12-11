export const SERVICE_STATUS_EVENT = "routecraft:service-status";

export type ServiceStatusDetail = {
  available: boolean;
  service: "api" | "routing" | "geocoding" | "map";
};

export function reportServiceStatus(detail: ServiceStatusDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ServiceStatusDetail>(SERVICE_STATUS_EVENT, { detail }));
}
