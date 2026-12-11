import type {
  ScreenWakeLockPort,
  WakeLockListener,
  WakeLockStatus,
} from "@/application/ports/screen-wake-lock.port";

export type WakeLockSentinelLike = EventTarget & {
  released: boolean;
  release(): Promise<void>;
};

export type WakeLockNavigatorLike = {
  wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> };
};

export class BrowserScreenWakeLock implements ScreenWakeLockPort {
  private sentinel: WakeLockSentinelLike | null = null;
  private pendingRequest: Promise<WakeLockStatus> | null = null;
  private requestGeneration = 0;
  private readonly listeners = new Set<WakeLockListener>();
  private status: WakeLockStatus;

  constructor(private readonly navigatorSource: () => WakeLockNavigatorLike | undefined = () => (
    typeof navigator === "undefined" ? undefined : navigator as WakeLockNavigatorLike
  )) {
    this.status = this.isSupported() ? "idle" : "unsupported";
  }

  isSupported(): boolean {
    return typeof this.navigatorSource()?.wakeLock?.request === "function";
  }

  getStatus(): WakeLockStatus {
    return this.status;
  }

  subscribe(listener: WakeLockListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setStatus(status: WakeLockStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.listeners.forEach((listener) => listener(status));
  }

  private readonly onSentinelReleased = () => {
    this.sentinel?.removeEventListener("release", this.onSentinelReleased);
    this.sentinel = null;
    this.setStatus("released");
  };

  async request(): Promise<WakeLockStatus> {
    if (!this.isSupported()) {
      this.setStatus("unsupported");
      return this.status;
    }
    if (this.sentinel && !this.sentinel.released) {
      this.setStatus("active");
      return this.status;
    }
    if (this.pendingRequest) return this.pendingRequest;
    this.setStatus("requesting");
    const generation = ++this.requestGeneration;
    this.pendingRequest = (async () => {
      try {
        const manager = this.navigatorSource()?.wakeLock;
        if (!manager) {
          this.setStatus("unsupported");
          return this.status;
        }
        const sentinel = await manager.request("screen");
        if (generation !== this.requestGeneration) {
          if (!sentinel.released) await sentinel.release();
          return this.status;
        }
        this.sentinel = sentinel;
        sentinel.addEventListener("release", this.onSentinelReleased, { once: true });
        if (sentinel.released) {
          this.onSentinelReleased();
        } else {
          this.setStatus("active");
        }
      } catch (error) {
        const name = error && typeof error === "object" && "name" in error
          ? String((error as { name: unknown }).name)
          : "";
        this.setStatus(name === "NotAllowedError" ? "denied" : "error");
      } finally {
        this.pendingRequest = null;
      }
      return this.status;
    })();
    return this.pendingRequest;
  }

  async release(): Promise<void> {
    this.requestGeneration += 1;
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel) {
      sentinel.removeEventListener("release", this.onSentinelReleased);
      if (!sentinel.released) await sentinel.release();
    }
    this.setStatus(this.isSupported() ? "idle" : "unsupported");
  }
}

export const browserScreenWakeLock = new BrowserScreenWakeLock();
