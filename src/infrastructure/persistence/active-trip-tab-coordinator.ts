import { createClientId } from "@/shared/ids/client-id";

export type ActiveTripTabMessage = {
  type: "trip-opened" | "trip-updated" | "primary-claimed";
  tabId: string;
  tripId: string;
  revision: number;
  occurredAt: string;
};

type ChannelLike = {
  postMessage(message: ActiveTripTabMessage): void;
  addEventListener(type: "message", listener: (event: MessageEvent<ActiveTripTabMessage>) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<ActiveTripTabMessage>) => void): void;
  close(): void;
};

export class ActiveTripTabCoordinator {
  readonly tabId = createClientId("trip-tab");

  constructor(private readonly channel: ChannelLike) {}

  subscribe(listener: (message: ActiveTripTabMessage) => void): () => void {
    const onMessage = (event: MessageEvent<ActiveTripTabMessage>) => {
      if (event.data?.tabId !== this.tabId) listener(event.data);
    };
    this.channel.addEventListener("message", onMessage);
    return () => this.channel.removeEventListener("message", onMessage);
  }

  announce(type: ActiveTripTabMessage["type"], tripId: string, revision: number): void {
    this.channel.postMessage({
      type,
      tabId: this.tabId,
      tripId,
      revision,
      occurredAt: new Date().toISOString(),
    });
  }

  close(): void { this.channel.close(); }
}

export function createActiveTripTabCoordinator(): ActiveTripTabCoordinator | null {
  if (typeof BroadcastChannel === "undefined") return null;
  return new ActiveTripTabCoordinator(new BroadcastChannel("routecraft:active-trip"));
}
