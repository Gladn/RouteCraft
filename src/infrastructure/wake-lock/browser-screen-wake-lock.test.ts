import { describe, expect, it, vi } from "vitest";
import {
  BrowserScreenWakeLock,
  type WakeLockSentinelLike,
} from "./browser-screen-wake-lock";

class FakeSentinel extends EventTarget implements WakeLockSentinelLike {
  released = false;
  releaseCalls = 0;

  async release(): Promise<void> {
    this.releaseCalls += 1;
    this.systemRelease();
  }

  systemRelease(): void {
    this.released = true;
    this.dispatchEvent(new Event("release"));
  }
}

describe("BrowserScreenWakeLock", () => {
  it("reports supported API", () => {
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request: async () => new FakeSentinel() } }));
    expect(lock.isSupported()).toBe(true);
    expect(lock.getStatus()).toBe("idle");
  });

  it("reports unsupported API without throwing", async () => {
    const lock = new BrowserScreenWakeLock(() => ({}));
    expect(lock.isSupported()).toBe(false);
    await expect(lock.request()).resolves.toBe("unsupported");
  });

  it("acquires a screen lock", async () => {
    const request = vi.fn(async () => new FakeSentinel());
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request } }));
    await expect(lock.request()).resolves.toBe("active");
    expect(request).toHaveBeenCalledWith("screen");
  });

  it("distinguishes permission denial", async () => {
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request: async () => { throw new DOMException("No", "NotAllowedError"); } } }));
    await expect(lock.request()).resolves.toBe("denied");
  });

  it("distinguishes an API error", async () => {
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request: async () => { throw new Error("broken"); } } }));
    await expect(lock.request()).resolves.toBe("error");
  });

  it("observes a system release event", async () => {
    const sentinel = new FakeSentinel();
    const listener = vi.fn();
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request: async () => sentinel } }));
    lock.subscribe(listener);
    await lock.request();
    sentinel.systemRelease();
    expect(lock.getStatus()).toBe("released");
    expect(listener).toHaveBeenLastCalledWith("released");
  });

  it("does not create two active locks", async () => {
    const request = vi.fn(async () => new FakeSentinel());
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request } }));
    await Promise.all([lock.request(), lock.request(), lock.request()]);
    await lock.request();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("releases the sentinel explicitly", async () => {
    const sentinel = new FakeSentinel();
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request: async () => sentinel } }));
    await lock.request();
    await lock.release();
    expect(sentinel.releaseCalls).toBe(1);
    expect(lock.getStatus()).toBe("idle");
  });

  it("can acquire a new sentinel after the old one was released", async () => {
    const sentinels = [new FakeSentinel(), new FakeSentinel()];
    const request = vi.fn(async () => sentinels[request.mock.calls.length - 1]);
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request } }));
    await lock.request();
    sentinels[0].systemRelease();
    await expect(lock.request()).resolves.toBe("active");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("releases a sentinel that resolves after controller cleanup", async () => {
    const sentinel = new FakeSentinel();
    let resolveRequest!: (value: FakeSentinel) => void;
    const requestPromise = new Promise<FakeSentinel>((resolve) => { resolveRequest = resolve; });
    const lock = new BrowserScreenWakeLock(() => ({ wakeLock: { request: () => requestPromise } }));
    const acquiring = lock.request();
    await lock.release();
    resolveRequest(sentinel);
    await acquiring;
    expect(sentinel.releaseCalls).toBe(1);
    expect(lock.getStatus()).toBe("idle");
  });
});
