export type WakeLockStatus =
  | "unsupported"
  | "idle"
  | "requesting"
  | "active"
  | "released"
  | "denied"
  | "error";

export type WakeLockListener = (status: WakeLockStatus) => void;

export interface ScreenWakeLockPort {
  isSupported(): boolean;
  request(): Promise<WakeLockStatus>;
  release(): Promise<void>;
  getStatus(): WakeLockStatus;
  subscribe(listener: WakeLockListener): () => void;
}
