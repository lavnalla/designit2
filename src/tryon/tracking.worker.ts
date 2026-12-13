import { FilesetResolver, ImageSegmenter, PoseLandmarker } from "@mediapipe/tasks-vision";
import { makeBodyFrame, type BodyLandmark } from "./schema";
import { occlusionLabels } from "./occlusion";

const scope = self as unknown as {
  import: (url: string) => Promise<unknown>;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};
const moduleWorker = (() => { try { (self as unknown as { importScripts(): void }).importScripts(); return false; } catch { return true; } })();
scope.import = (url) => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url);
let models: Promise<{ pose: PoseLandmarker; segmenter: ImageSegmenter; backend: "CPU" | "GPU" }> | null = null;
let previousTimestamp = -1;

async function loadModels() {
  if (!models) {
    models = (async () => {
      const fileset = await FilesetResolver.forVisionTasks("/static-libs/tasks-vision", moduleWorker);
      const create = async (backend: "CPU" | "GPU") => {
        const pose = await PoseLandmarker.createFromOptions(fileset, {
          ...(backend === "GPU" ? { canvas: new OffscreenCanvas(1, 1) } : {}),
          baseOptions: { modelAssetPath: "/static-libs/pose_landmarker_full.task", delegate: backend },
          runningMode: "VIDEO", numPoses: 1,
          minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
        });
        try {
          const segmenter = await ImageSegmenter.createFromOptions(fileset, {
            ...(backend === "GPU" ? { canvas: new OffscreenCanvas(1, 1) } : {}),
            baseOptions: { modelAssetPath: "/static-libs/selfie_multiclass_256x256.tflite", delegate: backend },
            runningMode: "VIDEO", outputCategoryMask: true, outputConfidenceMasks: true,
          });
          return { pose, segmenter, backend };
        } catch (error) { pose.close(); throw error; }
      };
      let hardwareGpu = false;
      if (typeof OffscreenCanvas !== "undefined") {
        const context = new OffscreenCanvas(1, 1).getContext("webgl2");
        if (context) {
          const debug = context.getExtension("WEBGL_debug_renderer_info");
          const renderer = debug ? String(context.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
          hardwareGpu = !/swiftshader|llvmpipe|software/i.test(renderer);
          context.getExtension("WEBGL_lose_context")?.loseContext();
        }
      }
      if (hardwareGpu) { try { return await create("GPU"); } catch { /* CPU retains support on browsers without usable worker GPU inference. */ } }
      return create("CPU");
    })();
    models.catch(() => { models = null; });
  }
  return models;
}

self.onmessage = async (event: MessageEvent<{ id: number; width: number; height: number; rgba: Uint8ClampedArray; timestampMs: number; reset?: boolean }>) => {
  const { id, width, height, rgba, timestampMs } = event.data;
  try {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 768 || height > 768 || rgba.length !== width * height * 4) throw new Error("Invalid camera frame.");
    const { pose, segmenter, backend } = await loadModels();
    if (event.data.reset) {
      // Reset temporal graphs after a seek/loop while retaining the initialized runtimes and model buffers.
      await pose.setOptions({ runningMode: "IMAGE" });
      await pose.setOptions({ runningMode: "VIDEO" });
      await segmenter.setOptions({ runningMode: "IMAGE" });
      await segmenter.setOptions({ runningMode: "VIDEO" });
    }
    const image = new ImageData(width, height);
    image.data.set(rgba);
    // VIDEO timestamps must be strictly increasing even when an uploaded clip loops or seeks.
    const timestamp = Math.max(previousTimestamp + 1, timestampMs);
    previousTimestamp = timestamp;
    const result = pose.detectForVideo(image, timestamp);
    let landmarks: BodyLandmark[];
    try {
      landmarks = (result.landmarks[0] ?? []).map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility ?? 0 }));
    } finally { result.close(); }
    const human = new Uint8Array(width * height);
    const confidence = new Uint8Array(width * height);
    if (landmarks.length) segmenter.segmentForVideo(image, timestamp, (segmentation) => {
      const mask = segmentation.categoryMask;
      if (!mask) return;
      const data = mask.getAsUint8Array();
      const scores = (segmentation.confidenceMasks ?? []).map((m) => ({ width: m.width, height: m.height, data: m.getAsFloat32Array() }));
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const label = data[Math.min(mask.height - 1, Math.floor(y * mask.height / height)) * mask.width + Math.min(mask.width - 1, Math.floor(x * mask.width / width))];
        human[y * width + x] = label;
        const score = scores[label];
        if (score) confidence[y * width + x] = Math.round(255 * score.data[Math.min(score.height - 1, Math.floor(y * score.height / height)) * score.width + Math.min(score.width - 1, Math.floor(x * score.width / width))]);
      }
    });
    const frame = makeBodyFrame(landmarks, width, height, id, timestampMs, human, confidence);
    const parsed = { image: { width, height, data: rgba }, pose: landmarks, human };
    const occlusion = occlusionLabels(parsed, frame, confidence);
    // JSON is the public geometry contract. Image masks travel separately as transferable bytes.
    scope.postMessage({ id, json: JSON.stringify(frame), occlusion, backend }, [occlusion.buffer]);
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : "Body tracking failed." });
  }
};
