import { FrameGate } from "./frameGate";
import { readBodyFrame, type BodyFrame } from "./schema";

export type TrackedFrame = { frame: BodyFrame; occlusion: Uint8Array; elapsedMs: number; backend: "CPU" | "GPU" };
export class BodyTracker {
  private worker: Worker;
  private gate = new FrameGate();
  private pending: { token: NonNullable<ReturnType<FrameGate["begin"]>>; started: number; width: number; height: number;
    resolve(result: TrackedFrame): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> } | null = null;
  private disposed = false;
  private initialized = false;
  constructor() {
    this.worker = new Worker(new URL("./tracking.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (event: MessageEvent<{ id: number; json?: string; occlusion?: Uint8Array; error?: string; backend?: "CPU" | "GPU" }>) => {
      const request = this.pending;
      if (!request || request.token.sequence !== event.data.id) return;
      this.pending = null;
      clearTimeout(request.timer);
      if (!this.gate.finish(request.token)) return;
      if (event.data.error) { request.reject(new Error(event.data.error)); return; }
      try {
        const frame = readBodyFrame(JSON.parse(event.data.json!));
        if (frame.sequence !== event.data.id || frame.image.width !== request.width || frame.image.height !== request.height ||
            !(event.data.occlusion instanceof Uint8Array) || event.data.occlusion.length !== request.width * request.height || event.data.occlusion.some((label) => label > 5)) throw new Error("Tracking returned a mismatched frame.");
        this.initialized = true;
        request.resolve({ frame, occlusion: event.data.occlusion, elapsedMs: performance.now() - request.started, backend: event.data.backend === "GPU" ? "GPU" : "CPU" });
      } catch (error) { request.reject(error instanceof Error ? error : new Error("Invalid tracking result.")); }
    };
    this.worker.onerror = (event) => this.fail(new Error(event.message || "Body tracking worker failed to start."));
    this.worker.onmessageerror = () => this.fail(new Error("Could not read the tracking result."));
  }
  private fail(error: Error) {
    const pending = this.pending;
    this.pending = null;
    if (pending) { clearTimeout(pending.timer); this.gate.finish(pending.token); pending.reject(error); }
    this.worker.terminate();
    this.disposed = true;
  }
  get busy() { return this.gate.busy; }
  analyze(image: ImageData, timestampMs: number, reset = false): Promise<TrackedFrame> | null {
    if (this.disposed) return Promise.reject(new Error("Tracker stopped. Select Retry tracking."));
    const token = this.gate.begin();
    if (!token) return null;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error("Body tracking timed out. Retry tracking or reduce analysis resolution.")), this.initialized ? 15000 : 90000);
      this.pending = { token, started: performance.now(), width: image.width, height: image.height, resolve, reject, timer };
      try {
        this.worker.postMessage({ id: token.sequence, width: image.width, height: image.height, rgba: image.data, timestampMs, reset }, [image.data.buffer]);
      } catch (error) { this.fail(error instanceof Error ? error : new Error("Could not send camera frame.")); }
    });
  }
  dispose() { this.gate.reset(); this.fail(new Error("Tracking source changed.")); }
}
