import { describe, expect, it } from "vitest";
import { BoundedConcurrencyGate, BoundedQueueError } from "./bounded-concurrency";

describe("bounded concurrency gate", () => {
  it("bounds parallel work and rejects requests beyond the queue", async () => {
    const gate = new BoundedConcurrencyGate(1, 1, 1_000);
    let release!: () => void;
    const first = gate.run(() => new Promise<void>((resolve) => { release = resolve; }));
    await Promise.resolve();
    const second = gate.run(async () => "queued");
    await expect(gate.run(async () => "overflow"))
      .rejects.toEqual(expect.objectContaining<Partial<BoundedQueueError>>({ reason: "queue-full" }));
    release();
    await expect(first).resolves.toBeUndefined();
    await expect(second).resolves.toBe("queued");
    expect(gate.state).toEqual({ active: 0, queued: 0 });
  });
});
