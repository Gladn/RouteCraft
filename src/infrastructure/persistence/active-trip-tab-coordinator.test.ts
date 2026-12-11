import { describe, expect, it } from "vitest";
import { ActiveTripTabCoordinator, type ActiveTripTabMessage } from "./active-trip-tab-coordinator";

class TestChannel {
  listeners = new Set<(event: MessageEvent<ActiveTripTabMessage>) => void>();
  peers: TestChannel[] = [];
  postMessage(message: ActiveTripTabMessage) {
    this.peers.forEach((peer) => peer.listeners.forEach((listener) => listener({ data: message } as MessageEvent<ActiveTripTabMessage>)));
  }
  addEventListener(_: "message", listener: (event: MessageEvent<ActiveTripTabMessage>) => void) { this.listeners.add(listener); }
  removeEventListener(_: "message", listener: (event: MessageEvent<ActiveTripTabMessage>) => void) { this.listeners.delete(listener); }
  close() { this.listeners.clear(); }
}

describe("ActiveTripTabCoordinator", () => {
  it("notifies another tab about a newer trip revision without echoing to itself", () => {
    const leftChannel = new TestChannel();
    const rightChannel = new TestChannel();
    leftChannel.peers = [leftChannel, rightChannel];
    rightChannel.peers = [leftChannel, rightChannel];
    const left = new ActiveTripTabCoordinator(leftChannel);
    const right = new ActiveTripTabCoordinator(rightChannel);
    const leftMessages: ActiveTripTabMessage[] = [];
    const rightMessages: ActiveTripTabMessage[] = [];
    left.subscribe((message) => leftMessages.push(message));
    right.subscribe((message) => rightMessages.push(message));
    left.announce("trip-updated", "trip", 2);
    expect(leftMessages).toEqual([]);
    expect(rightMessages).toEqual([expect.objectContaining({ type: "trip-updated", tripId: "trip", revision: 2 })]);
  });
});
