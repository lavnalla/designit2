// The part-by-part garment swap on a photo (photoTryOn.ts tryOnGarment): both pictures are parsed (the person's
// arms, neck, body, clothes and skin; the garment's torso, sleeves, skirt ...), the person's own clothing is taken
// off part for part and each part of the new garment put on the matching part of the body. The number crunching
// runs in a worker, kept between fits. Shared by the Studio's photo try-on and the older necklace/garment screen.

import { PARSE_MAX_SIDE, parsePhoto } from "./photoTryOnParsing";
import type { PhotoParse, RGBAImage, TryOnReport } from "./photoTryOn";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load image"));
    img.src = src;
  });
}

// The garment picture at the size pictures are parsed at (PARSE_MAX_SIDE on its longer side), enlarged if it's
// smaller: a small cut-out (the try-on page's extraction, 600-odd px) is read badly by the body parser and the
// clothing model, which then take the garment's outline for a person; the Studio's render, that size, is read well
function atParseSize(img: HTMLImageElement): HTMLCanvasElement {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const fit = PARSE_MAX_SIDE / Math.max(1, iw, ih);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(iw * fit));
  canvas.height = Math.max(1, Math.round(ih * fit));
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

// The garment picture's parse, kept for the garment it was made from (the webcam's live fit fits the same garment
// over and over, and parsing it is half the work of each fit)
let garmentParseCache: { src: string; parse: Promise<PhotoParse> } | null = null;
export function parseGarment(garmentSrc: string): Promise<PhotoParse> {
  if (garmentParseCache?.src !== garmentSrc) {
    const parse = loadImage(garmentSrc).then((img) => parsePhoto(atParseSize(img)));
    garmentParseCache = { src: garmentSrc, parse };
    parse.catch(() => {
      if (garmentParseCache?.parse === parse) garmentParseCache = null;
    });
  }
  return garmentParseCache.parse;
}

// The try-on worker, started once and kept between fits (starting one takes a moment, each time)
type TryOnReply = { id: number; image?: RGBAImage; report?: TryOnReport; error?: string };
let tryOnWorker: Worker | null = null;
let nextTryOnId = 0;
const tryOnPending = new Map<number, { resolve: (r: TryOnReply) => void; reject: (e: Error) => void }>();
export function runTryOn(
  person: PhotoParse,
  garment: PhotoParse,
  fit = true,
): Promise<{ image: RGBAImage; report: TryOnReport }> {
  if (!tryOnWorker) {
    tryOnWorker = new Worker(new URL("./photoTryOn.worker.ts", import.meta.url), { type: "module" });
    tryOnWorker.onmessage = (e: MessageEvent<TryOnReply>) => {
      const request = tryOnPending.get(e.data.id);
      if (!request) return;
      tryOnPending.delete(e.data.id);
      request.resolve(e.data);
    };
    tryOnWorker.onerror = (e) => {
      // (A worker that failed can't answer: fail everything waiting, and start afresh next time)
      for (const request of tryOnPending.values()) request.reject(new Error(e.message || "Try-on failed"));
      tryOnPending.clear();
      tryOnWorker?.terminate();
      tryOnWorker = null;
    };
  }
  const worker = tryOnWorker;
  const id = nextTryOnId++;
  return new Promise<TryOnReply>((resolve, reject) => {
    tryOnPending.set(id, { resolve, reject });
    worker.postMessage({ id, person, garment, fit });
  }).then((reply) => {
    if (reply.error || !reply.image || !reply.report) throw new Error(reply.error ?? "Try-on failed");
    return { image: reply.image, report: reply.report };
  });
}

/** The person photo wearing the garment (a garment picture: a cut-out, or a photo of someone wearing it), as a
 * canvas the size the person was parsed at, with the swap's report and the person's parse. Fitted to the body,
 * or (fit false) the garment as it is, only placed and sized. */
export async function swapGarmentOnPhoto(
  person: HTMLCanvasElement,
  garmentSrc: string,
  { fit = true }: { fit?: boolean } = {},
): Promise<{ canvas: HTMLCanvasElement; report: TryOnReport; personParse: PhotoParse }> {
  // (One after the other: both run the same clothing model, which takes one picture at a time)
  const garmentParse = await parseGarment(garmentSrc);
  const personParse = await parsePhoto(person);
  const { image, report } = await runTryOn(personParse, garmentParse, fit);
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const imageData = ctx.createImageData(image.width, image.height);
    imageData.data.set(image.data);
    ctx.putImageData(imageData, 0, 0);
  }
  return { canvas, report, personParse };
}
