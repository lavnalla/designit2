// Parses a photo for photoTryOn.ts, in the browser: fashion classes per pixel (the SegFormer model in
// garmentSegmenter.ts, on this thread), and human classes per pixel and the pose (MediaPipe, in
// photoParse.worker.ts: in a worker of its own so it can't collide with the page's older MediaPipe
// solutions).

import { parseFashionClasses } from "./garmentSegmenter";
import type { Landmark, PhotoParse } from "./photoTryOn";

// Photos are parsed (and tried on) at most this many pixels on the long side
export const PARSE_MAX_SIDE = 1024;

type HumanReply = {
  id: number;
  human?: Uint8Array;
  pose?: Landmark[] | null;
  faceShare?: number;
  skinShare?: number;
  error?: string;
};

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, { resolve: (r: HumanReply) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
const PARSE_TIMEOUT_MS = 120_000;

function stopWorker(error: Error) {
  worker?.terminate();
  worker = null;
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(error);
  }
  pending.clear();
}

function requestHuman(image: ImageData, faceOnly = false): Promise<HumanReply> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => stopWorker(new Error("Body detection timed out. Try a smaller photo, reload the page, or import landmark JSON.")), PARSE_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    try {
      const data = new Uint8ClampedArray(image.data);
      getWorker().postMessage({ id, data, width: image.width, height: image.height, faceOnly }, [data.buffer]);
    } catch (error) {
      stopWorker(error instanceof Error ? error : new Error("Could not start body detection."));
    }
  });
}

/** Closes the parsing worker, freeing its models, if it's not busy (it's started again when next needed). */
export function releasePersonParser() {
  if (pending.size) return;
  worker?.terminate();
  worker = null;
}

// The parsing worker, started once and kept (it keeps its models loaded between photos)
function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./photoParse.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<HumanReply>) => {
      const request = pending.get(e.data.id);
      if (!request) return;
      clearTimeout(request.timer);
      pending.delete(e.data.id);
      if (e.data.error) request.reject(new Error(e.data.error));
      else request.resolve(e.data);
    };
    worker.onerror = (e) => {
      // A worker that failed to start can't answer: fail everything waiting, and start afresh next time
      stopWorker(new Error(e.message || "Photo parsing failed"));
    };
    worker.onmessageerror = () => stopWorker(new Error("Could not read the body detection result. Try again."));
  }
  return worker;
}

/** How much of a picture is face and how much other skin (0-1 each), from one quick look by the body parser:
 * whether there's a person in it. */
export async function skinSharesOf(image: ImageData): Promise<{ face: number; skin: number }> {
  const reply = await requestHuman(image, true);
  return { face: reply.faceShare ?? 0, skin: reply.skinShare ?? 0 };
}

function parseHumanAndPose(image: ImageData): Promise<{ human: Uint8Array; pose: Landmark[] | null }> {
  return requestHuman(image).then((reply) => {
    if (!reply.human || reply.human.length !== image.width * image.height) throw new Error("Body detection returned an invalid mask.");
    return { human: reply.human, pose: reply.pose ?? null };
  });
}

// The image on a white canvas (transparent cut-outs become white), scaled down to fit maxSide
export function toParseCanvas(img: CanvasImageSource & { width: number; height: number }, maxSide = PARSE_MAX_SIDE) {
  const source = img as HTMLImageElement;
  const iw = source.naturalWidth || img.width;
  const ih = source.naturalHeight || img.height;
  const fit = Math.min(1, maxSide / Math.max(iw, ih));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(iw * fit));
  canvas.height = Math.max(1, Math.round(ih * fit));
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

function readPhotoPixels(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No 2D canvas context");
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

// Arm layering only needs the person model and pose, along with the same photo pixels.
export async function parsePersonPhoto(canvas: HTMLCanvasElement): Promise<Pick<PhotoParse, "image" | "human" | "pose">> {
  const imageData = readPhotoPixels(canvas);
  const { human, pose } = await parseHumanAndPose(imageData);
  return {
    image: { data: imageData.data, width: imageData.width, height: imageData.height },
    human,
    pose,
  };
}

// Add clothing labels to the person analysis. The arm layer can reuse that same person analysis.
export async function parsePhoto(
  canvas: HTMLCanvasElement,
  person = parsePersonPhoto(canvas),
): Promise<PhotoParse> {
  const [fashion, parsedPerson] = await Promise.all([parseFashionClasses(canvas), person]);
  return { ...parsedPerson, fashion };
}
