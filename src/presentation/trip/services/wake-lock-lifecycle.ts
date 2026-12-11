export type VisibilityDocumentLike = EventTarget & { visibilityState: DocumentVisibilityState };
export type WindowEventTargetLike = Pick<EventTarget, "addEventListener" | "removeEventListener">;

export class WakeLockLifecycle {
  private started = false;

  constructor(
    private readonly documentTarget: VisibilityDocumentLike,
    private readonly windowTarget: WindowEventTargetLike,
    private readonly onVisible: () => void,
  ) {}

  private readonly handleLifecycle = () => {
    if (this.documentTarget.visibilityState === "visible") this.onVisible();
  };

  start(): void {
    if (this.started) return;
    this.started = true;
    this.documentTarget.addEventListener("visibilitychange", this.handleLifecycle);
    this.windowTarget.addEventListener("pageshow", this.handleLifecycle);
    this.windowTarget.addEventListener("focus", this.handleLifecycle);
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.documentTarget.removeEventListener("visibilitychange", this.handleLifecycle);
    this.windowTarget.removeEventListener("pageshow", this.handleLifecycle);
    this.windowTarget.removeEventListener("focus", this.handleLifecycle);
  }
}
