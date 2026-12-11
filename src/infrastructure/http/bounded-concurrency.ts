export class BoundedQueueError extends Error {
  constructor(message: string, readonly reason: "queue-full" | "queue-timeout") {
    super(message);
    this.name = "BoundedQueueError";
  }
}

type Waiter = {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class BoundedConcurrencyGate {
  private active = 0;
  private readonly queue: Waiter[] = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueue: number,
    private readonly queueTimeoutMs: number,
  ) {
    if (maxConcurrent < 1 || maxQueue < 0 || queueTimeoutMs < 1) {
      throw new Error("Invalid bounded concurrency configuration");
    }
  }

  get state() {
    return { active: this.active, queued: this.queue.length };
  }

  async run<T>(operation: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await operation();
    } finally {
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return;
    }
    if (this.queue.length >= this.maxQueue) {
      throw new BoundedQueueError("Upstream request queue is full", "queue-full");
    }
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const index = this.queue.indexOf(waiter);
          if (index >= 0) this.queue.splice(index, 1);
          reject(new BoundedQueueError("Upstream request queue timed out", "queue-timeout"));
        }, this.queueTimeoutMs),
      };
      this.queue.push(waiter);
    });
  }

  private release(): void {
    const waiter = this.queue.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve();
      return;
    }
    this.active = Math.max(0, this.active - 1);
  }
}
