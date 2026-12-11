import { describe, expect, it, vi } from "vitest";
import { WakeLockLifecycle, type VisibilityDocumentLike } from "./wake-lock-lifecycle";

class FakeVisibilityDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";
}

describe("WakeLockLifecycle", () => {
  it("requests again after visibilitychange to visible", () => {
    const documentTarget = new FakeVisibilityDocument();
    const request = vi.fn();
    const lifecycle = new WakeLockLifecycle(documentTarget as VisibilityDocumentLike, new EventTarget(), request);
    lifecycle.start();
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("requests again after pageshow", () => {
    const documentTarget = new FakeVisibilityDocument();
    const windowTarget = new EventTarget();
    const request = vi.fn();
    const lifecycle = new WakeLockLifecycle(documentTarget as VisibilityDocumentLike, windowTarget, request);
    lifecycle.start();
    windowTarget.dispatchEvent(new Event("pageshow"));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("requests again after focus", () => {
    const documentTarget = new FakeVisibilityDocument();
    const windowTarget = new EventTarget();
    const request = vi.fn();
    const lifecycle = new WakeLockLifecycle(documentTarget as VisibilityDocumentLike, windowTarget, request);
    lifecycle.start();
    windowTarget.dispatchEvent(new Event("focus"));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("does not request while the document is hidden", () => {
    const documentTarget = new FakeVisibilityDocument();
    documentTarget.visibilityState = "hidden";
    const windowTarget = new EventTarget();
    const request = vi.fn();
    const lifecycle = new WakeLockLifecycle(documentTarget as VisibilityDocumentLike, windowTarget, request);
    lifecycle.start();
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    windowTarget.dispatchEvent(new Event("pageshow"));
    expect(request).not.toHaveBeenCalled();
  });

  it("installs listeners only once", () => {
    const documentTarget = new FakeVisibilityDocument();
    const request = vi.fn();
    const lifecycle = new WakeLockLifecycle(documentTarget as VisibilityDocumentLike, new EventTarget(), request);
    lifecycle.start();
    lifecycle.start();
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("removes all listeners after stop/unmount", () => {
    const documentTarget = new FakeVisibilityDocument();
    const windowTarget = new EventTarget();
    const request = vi.fn();
    const lifecycle = new WakeLockLifecycle(documentTarget as VisibilityDocumentLike, windowTarget, request);
    lifecycle.start();
    lifecycle.stop();
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    windowTarget.dispatchEvent(new Event("pageshow"));
    windowTarget.dispatchEvent(new Event("focus"));
    expect(request).not.toHaveBeenCalled();
  });
});
