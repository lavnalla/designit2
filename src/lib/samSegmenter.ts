// SlimSAM (a small Segment Anything model, Apache-2.0, from Xenova/slimsam-77-uniform) on the processor: the
// shapes of the things at some points of a picture. The picture is looked at once (the encoder, a few seconds),
// then each point's shapes are quick (the decoder, many points at a time). Model files are served from
// /models/slimsam.

import { createOrtSession, getOrt } from "./garmentSegmenter";

const ENCODER_URL = "/models/slimsam/onnx/vision_encoder_quantized.onnx";
const DECODER_URL = "/models/slimsam/onnx/prompt_encoder_mask_decoder_quantized.onnx";
// The model looks at the picture this big (px, its longer side), and gives its shapes a quarter of that
const SAM_SIDE = 1024;
const MASK_SIDE = 256;
// Points asked about together
const POINT_BATCH = 64;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

export type SamShape = {
  // How good a shape the model thinks it is (0-1), and how little it changes with how sure each pixel must be
  // (0-1)
  score: number;
  stability: number;
  // 1 where the thing is, cw x ch (the picture at a quarter of the model's size)
  mask: Uint8Array;
};

let sessionsPromise: Promise<{
  ort: typeof import("onnxruntime-web");
  encoder: import("onnxruntime-web").InferenceSession;
  decoder: import("onnxruntime-web").InferenceSession;
}> | null = null;

function getSessions() {
  if (!sessionsPromise) {
    sessionsPromise = (async () => {
      const ort = await getOrt();
      // (On the processor, quantized: on the graphics card it was no quicker, and found less)
      const options = { executionProviders: ["wasm"], logSeverityLevel: 3 as const };
      const encoder = await createOrtSession(() => ort.InferenceSession.create(ENCODER_URL, options));
      const decoder = await createOrtSession(() => ort.InferenceSession.create(DECODER_URL, options));
      return { ort, encoder, decoder };
    })();
    sessionsPromise.catch(() => {
      sessionsPromise = null;
    });
  }
  return sessionsPromise;
}

/** Frees the model's memory (it's loaded again when next needed). */
export async function releaseSam() {
  const loaded = sessionsPromise;
  sessionsPromise = null;
  if (!loaded) return;
  await loaded
    .then(({ encoder, decoder }) => Promise.all([encoder.release(), decoder.release()]))
    .catch(() => undefined);
}

/** Starts loading the model in the background. */
export function preloadSam() {
  void getSessions().catch(() => {});
}

/** The model's three shapes (part, piece, whole) at each point (fractions of the picture's width and height),
 * at cw x ch: the picture at a quarter of the model's size. */
export async function samShapes(
  image: CanvasImageSource & { width: number; height: number },
  width: number,
  height: number,
  points: Array<{ x: number; y: number }>,
): Promise<{ shapes: SamShape[]; cw: number; ch: number }> {
  const { ort, encoder, decoder } = await getSessions();
  const scale = SAM_SIDE / Math.max(width, height);
  const rw = Math.round(width * scale);
  const rh = Math.round(height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = rw;
  canvas.height = rh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { shapes: [], cw: 0, ch: 0 };
  ctx.drawImage(image, 0, 0, rw, rh);
  const { data } = ctx.getImageData(0, 0, rw, rh);
  // Normalised, channels first, on a SAM_SIDE square (the rest 0)
  const plane = SAM_SIDE * SAM_SIDE;
  const pixels = new Float32Array(3 * plane);
  for (let y = 0; y < rh; y += 1) {
    for (let x = 0; x < rw; x += 1) {
      const i = (y * rw + x) * 4;
      const o = y * SAM_SIDE + x;
      for (let c = 0; c < 3; c += 1) pixels[c * plane + o] = (data[i + c] / 255 - MEAN[c]) / STD[c];
    }
  }
  const encoded = await encoder.run({ pixel_values: new ort.Tensor("float32", pixels, [1, 3, SAM_SIDE, SAM_SIDE]) });
  const embeddings = encoded.image_embeddings;
  const positions = encoded.image_positional_embeddings;

  const cw = Math.ceil(rw / 4);
  const ch = Math.ceil(rh / 4);
  const shapes: SamShape[] = [];
  for (let start = 0; start < points.length; start += POINT_BATCH) {
    const batch = points.slice(start, start + POINT_BATCH);
    const coords = new Float32Array(batch.length * 2);
    batch.forEach((p, k) => {
      coords[k * 2] = p.x * rw;
      coords[k * 2 + 1] = p.y * rh;
    });
    const decoded = await decoder.run({
      input_points: new ort.Tensor("float32", coords, [1, batch.length, 1, 2]),
      input_labels: new ort.Tensor("int64", new BigInt64Array(batch.length).fill(BigInt(1)), [1, batch.length, 1]),
      image_embeddings: embeddings,
      image_positional_embeddings: positions,
    });
    const scores = decoded.iou_scores.data as Float32Array;
    const logits = decoded.pred_masks.data as Float32Array;
    const maskPlane = MASK_SIDE * MASK_SIDE;
    for (let q = 0; q < batch.length; q += 1) {
      for (let m = 0; m < 3; m += 1) {
        const base = (q * 3 + m) * maskPlane;
        const mask = new Uint8Array(cw * ch);
        let sure = 0;
        let loose = 0;
        for (let y = 0; y < ch; y += 1) {
          for (let x = 0; x < cw; x += 1) {
            const v = logits[base + y * MASK_SIDE + x];
            if (v > 0) mask[y * cw + x] = 1;
            if (v > 1) sure += 1;
            if (v > -1) loose += 1;
          }
        }
        shapes.push({ score: scores[q * 3 + m], stability: sure / Math.max(1, loose), mask });
      }
    }
    // (Let the page breathe between batches)
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return { shapes, cw, ch };
}
