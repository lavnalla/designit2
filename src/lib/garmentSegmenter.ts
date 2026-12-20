// Runs the garment part segmentation model (sayeed99/segformer-b3-fashion,
// exported to ONNX by tools/export_garment_model.py) directly in the
// browser via onnxruntime-web. No server/Python process involved, so this
// works the same on Vercel as it does locally.
//
// Model input:  "pixel_values", float32 [1, 3, 512, 512], ImageNet-normalized
// Model output: "logits", float32 [1, 47, 128, 128] (47 fashion classes)

import { withHangingSleeves } from "./hangingSleeves";
import type { GarmentPart } from "../components/GarmentPartPainter";

const MODEL_URL = "/models/garment-segformer/model.onnx";
const ONNXRUNTIME_WEB_VERSION = "1.17.3";
const INPUT_SIZE = 512;
// ... on a phone, smaller: at 512 the model takes most of a phone's memory for a page (over 800 MB); at 384 about
// half that, its garments within a few percent of the same
const PHONE_INPUT_SIZE = 384;
const inputSize = () => (lowMemoryDevice() ? PHONE_INPUT_SIZE : INPUT_SIZE);

const IMAGE_MEAN = [0.485, 0.456, 0.406];
const IMAGE_STD = [0.229, 0.224, 0.225];

// Same class-id mapping as the original Python script.
const ARM_CLASS_IDS = new Set([32]); // sleeve
const BODY_CLASS_IDS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]); // upper garments, trousers, shorts, skirts, dresses and jumpsuits
const NECK_CLASS_IDS = new Set([29, 34]); // collar, neckline
const SHOULDER_CLASS_IDS = new Set([31]); // epaulette (only shoulder-ish class this model has)

const PART_COLORS: Record<GarmentPart, [number, number, number]> = {
  arm: [255, 0, 0],
  body: [0, 255, 0],
  neck: [0, 0, 255],
  shoulders: [255, 255, 0],
};

function classifyLabelId(id: number): GarmentPart | null {
  if (ARM_CLASS_IDS.has(id)) return "arm";
  if (BODY_CLASS_IDS.has(id)) return "body";
  if (NECK_CLASS_IDS.has(id)) return "neck";
  if (SHOULDER_CLASS_IDS.has(id)) return "shoulders";
  return null;
}

const PART_ORDER: Array<GarmentPart | null> = [null, "arm", "body", "neck", "shoulders"];
const PART_INDEX: Record<GarmentPart | "none", number> = { none: 0, arm: 1, body: 2, neck: 3, shoulders: 4 };

/** A cut-out garment's sleeves with what the model left unmarked next to them (the lower part of a sheer lace
 * sleeve, the skin under it taken for an arm, not a garment) taken into them. Only a cut-out
 * (a see-through background): in a photo, what's unmarked is mostly the background. */
function withUnmarkedFilled(parts: Int32Array, img: HTMLImageElement, w: number, h: number): Int32Array {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return parts;
  ctx.drawImage(img, 0, 0, w, h);
  const alpha = ctx.getImageData(0, 0, w, h).data;
  let clear = 0;
  for (let p = 0; p < w * h; p++) if (alpha[p * 4 + 3] < 128) clear += 1;
  if (clear < w * h * 0.05) return parts;
  const out = Int32Array.from(parts);
  let frontier: number[] = [];
  // (Only the sleeves spread: what's unmarked by the skirt is the wearer's legs, not the garment)
  for (let p = 0; p < w * h; p++) if (out[p] === PART_INDEX.arm) frontier.push(p);
  while (frontier.length) {
    const next: number[] = [];
    for (const p of frontier) {
      const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q < 0 || q >= w * h || out[q] || alpha[q * 4 + 3] < 128) continue;
        out[q] = out[p];
        next.push(q);
      }
    }
    frontier = next;
  }
  return out;
}

export type GarmentSegmentResult = {
  maskDataUrl: string;
  width: number;
  height: number;
  detectedParts: GarmentPart[];
};

// The model runs on the graphics card (WebGPU) where the browser has one for it: many times quicker than on
// the processor (WebAssembly), which it falls back to otherwise
const hasWebGpu = () => typeof navigator !== "undefined" && "gpu" in navigator;

/** A phone (a touch screen): little memory for a page (iPhone Safari reloads one that takes too much), so its
 * models are loaded one at a time and freed when done with. */
export function lowMemoryDevice() {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches === true;
}
// (On a phone the clothing model runs on the processor: it's 8-bit, and the graphics card can't run those
// steps, so they'd be copied back to the processor, the model held twice)
const useGpu = () => hasWebGpu() && !lowMemoryDevice();

let ortModulePromise: Promise<typeof import("onnxruntime-web")> | null = null;
let sessionPromise: Promise<import("onnxruntime-web").InferenceSession> | null = null;

// Models are set up one at a time: onnxruntime-web starts its runtime with the first, and two starting it at
// once fail ("multiple calls to 'initWasm()'")
let creating: Promise<unknown> = Promise.resolve();
export function createOrtSession<T>(create: () => Promise<T>): Promise<T> {
  const next = creating.then(create, create);
  creating = next.catch(() => undefined);
  return next;
}

export async function getOrt() {
  if (!ortModulePromise) {
    // (This version of onnxruntime-web asks the graphics card for its details with requestAdapterInfo(), which
    // newer browsers have replaced with an info property: without it, it quietly gives up on the graphics card)
    if (hasWebGpu()) {
      const adapter = (globalThis as { GPUAdapter?: { prototype: Record<string, unknown> } }).GPUAdapter?.prototype;
      if (adapter && typeof adapter.requestAdapterInfo !== "function") {
        adapter.requestAdapterInfo = function (this: { info?: unknown }) {
          return Promise.resolve(this.info ?? {});
        };
      }
    }
    ortModulePromise = (hasWebGpu() ? import("onnxruntime-web/webgpu") : import("onnxruntime-web")).then((ort) => {
      // onnxruntime-web needs its .wasm runtime files; load them from the
      // same CDN pattern already used elsewhere in this app for MediaPipe's
      // WASM assets, rather than wiring up bundler asset copying.
      ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ONNXRUNTIME_WEB_VERSION}/dist/`;
      // Only real errors reported (its warnings, like "some nodes were not assigned to the preferred execution
      // providers" when a few shape steps stay on the processor by design, come out as console errors, which
      // Next.js's development overlay shows as if something had gone wrong)
      ort.env.logLevel = "error";
      return ort;
    });
  }
  return ortModulePromise;
}

/** Starts loading the model (download and set-up, a few seconds the first time), so it's ready when it's
 * first needed. */
export function preloadFashionModel() {
  // (Not on a phone: loaded when it's needed, not alongside whatever else is loaded)
  if (lowMemoryDevice()) return;
  void getSession().catch(() => {
    sessionPromise = null;
  });
}

// The clothing model's last failure (to show, as a phone has no console to look in), and whether its session
// is on the processor already
let lastFashionError: string | null = null;
let onProcessor = false;
export function fashionModelError() {
  return lastFashionError;
}

function processorSession() {
  onProcessor = true;
  return getOrt().then((ort) =>
    createOrtSession(() => ort.InferenceSession.create(MODEL_URL, { executionProviders: ["wasm"], logSeverityLevel: 3 })),
  );
}

// The model run on these inputs: if it fails on the graphics card (a phone's may set it up and then run out of
// memory running it), again on the processor, from then on
async function runFashionModel(feeds: Record<string, import("onnxruntime-web").Tensor>) {
  try {
    const outputs = await (await getSession()).run(feeds);
    lastFashionError = null;
    return outputs;
  } catch (error) {
    if (onProcessor) {
      lastFashionError = error instanceof Error ? error.message : String(error);
      throw error;
    }
    console.warn("[Clothing model] failed on the graphics card, trying the processor:", error);
    // (The failed one freed first, not held alongside)
    await releaseFashionModel();
    sessionPromise = processorSession();
    try {
      const outputs = await (await sessionPromise).run(feeds);
      lastFashionError = null;
      return outputs;
    } catch (again) {
      lastFashionError = again instanceof Error ? again.message : String(again);
      throw again;
    }
  }
}

/** Frees the clothing model's memory (it's loaded again when next needed). */
export async function releaseFashionModel() {
  const loaded = sessionPromise;
  sessionPromise = null;
  onProcessor = false;
  if (!loaded) return;
  await loaded.then((session) => session.release()).catch(() => undefined);
}

async function getSession() {
  if (!sessionPromise) {
    sessionPromise = getOrt().then((ort) =>
      createOrtSession(() =>
        ort.InferenceSession.create(MODEL_URL, {
          executionProviders: useGpu() ? ["webgpu", "wasm"] : ["wasm"],
          // (3: errors only)
          logSeverityLevel: 3,
        }),
      )
        .then((session) => {
          onProcessor = !useGpu();
          console.info(`[Clothing model] running on the ${useGpu() ? "graphics card (WebGPU)" : "processor"}`);
          return session;
        })
        .catch(() => {
          // (No adapter after all, or the model won't run on it: on the processor)
          console.info("[Clothing model] running on the processor (no WebGPU)");
          return processorSession();
        }),
    );
  }
  return sessionPromise;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load image for garment segmentation"));
    img.src = src;
  });
}

/** Resize the image to the model's expected input size and build a
 * normalized, channel-planar [1,3,size,size] float32 tensor (inputSize()). */
function buildInputTensor(img: CanvasImageSource, ort: typeof import("onnxruntime-web")) {
  const size = inputSize();
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not create canvas context");
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  const floatData = new Float32Array(3 * size * size);
  const plane = size * size;
  for (let i = 0; i < plane; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;
    floatData[i] = (r - IMAGE_MEAN[0]) / IMAGE_STD[0];
    floatData[plane + i] = (g - IMAGE_MEAN[1]) / IMAGE_STD[1];
    floatData[2 * plane + i] = (b - IMAGE_MEAN[2]) / IMAGE_STD[2];
  }

  return new ort.Tensor("float32", floatData, [1, 3, size, size]);
}

/** The model's fashion class (0-46, 0 = none) for every pixel of the canvas: the low-resolution logits are
 * upsampled bilinearly before picking each pixel's best class, so class edges are smooth. */
export async function parseFashionClasses(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const ort = await getOrt();
  const outputs = await runFashionModel({ pixel_values: buildInputTensor(canvas, ort) });
  const [, numClasses, outH, outW] = outputs.logits.dims as number[];
  const logits = outputs.logits.data as Float32Array;
  const plane = outH * outW;
  const { width: w, height: h } = canvas;
  const classes = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(outH - 1, Math.max(0, ((y + 0.5) * outH) / h - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(outH - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(outW - 1, Math.max(0, ((x + 0.5) * outW) / w - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(outW - 1, x0 + 1);
      const fx = sx - x0;
      const i00 = y0 * outW + x0;
      const i01 = y0 * outW + x1;
      const i10 = y1 * outW + x0;
      const i11 = y1 * outW + x1;
      let best = 0;
      let bestVal = -Infinity;
      for (let c = 0; c < numClasses; c++) {
        const o = c * plane;
        const v =
          (logits[o + i00] * (1 - fx) + logits[o + i01] * fx) * (1 - fy) +
          (logits[o + i10] * (1 - fx) + logits[o + i11] * fx) * fy;
        if (v > bestVal) {
          bestVal = v;
          best = c;
        }
      }
      classes[y * w + x] = best;
    }
  }
  return classes;
}

export async function detectGarmentParts(imageDataUrl: string): Promise<GarmentSegmentResult> {
  const [ort, img] = await Promise.all([getOrt(), loadImage(imageDataUrl)]);

  const inputTensor = buildInputTensor(img, ort);
  const outputs = await runFashionModel({ pixel_values: inputTensor });
  const logits = outputs.logits;
  const [, numClasses, outH, outW] = logits.dims as number[];
  const logitsData = logits.data as Float32Array;
  const plane = outH * outW;

  // Argmax across the class dimension for every low-res pixel.
  const classMap = new Int32Array(plane);
  for (let p = 0; p < plane; p++) {
    let bestClass = 0;
    let bestVal = -Infinity;
    for (let c = 0; c < numClasses; c++) {
      const v = logitsData[c * plane + p];
      if (v > bestVal) {
        bestVal = v;
        bestClass = c;
      }
    }
    classMap[p] = bestClass;
  }

  // Paint the low-res class map onto a small canvas, then let the browser's
  // own image scaling upsample it to the original image size (approximates
  // the bilinear upsampling the Python version did explicitly).
  const smallCanvas = document.createElement("canvas");
  smallCanvas.width = outW;
  smallCanvas.height = outH;
  const smallCtx = smallCanvas.getContext("2d");
  if (!smallCtx) throw new Error("Could not create canvas context");
  const smallImageData = smallCtx.createImageData(outW, outH);
  const detectedParts = new Set<GarmentPart>();
  // (A drape or cape sleeve the model marked as body, hanging beside it, marked as a sleeve)
  const parts = withHangingSleeves(
    withUnmarkedFilled(classMap.map((id) => PART_INDEX[classifyLabelId(id) ?? "none"]), img, outW, outH), outW, outH,
  );

  for (let p = 0; p < plane; p++) {
    const part = PART_ORDER[parts[p]];
    const idx = p * 4;
    if (part) {
      detectedParts.add(part);
      const [r, g, b] = PART_COLORS[part];
      smallImageData.data[idx] = r;
      smallImageData.data[idx + 1] = g;
      smallImageData.data[idx + 2] = b;
      smallImageData.data[idx + 3] = 255;
    } else {
      smallImageData.data[idx + 3] = 0;
    }
  }
  smallCtx.putImageData(smallImageData, 0, 0);

  const width = img.naturalWidth;
  const height = img.naturalHeight;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) throw new Error("Could not create canvas context");
  outCtx.imageSmoothingEnabled = true;
  outCtx.drawImage(smallCanvas, 0, 0, width, height);

  return {
    maskDataUrl: outCanvas.toDataURL("image/png"),
    width,
    height,
    detectedParts: Array.from(detectedParts),
  };
}
