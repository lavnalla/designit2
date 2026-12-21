import type { GarmentKind } from "./schema";
import type { PreparedGarment } from "./garmentCv";
import { refineProductMatte } from "./productMatte";
import { addWatermark } from "../lib/watermark";

export function copyPaintedOpenings(parts: Uint8ClampedArray): Uint8Array | null {
  const mask = new Uint8Array(parts.length / 4); let count = 0;
  for (let i = 0; i < mask.length; i++) {
    const j = i * 4;
    if (parts[j] > 220 && parts[j + 1] < 40 && parts[j + 2] > 220 && parts[j + 3] >= 64) { mask[i] = 1; count++; }
  }
  return count ? mask : null;
}

export function loadImage(src: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    const cleanup = () => { image.onload = null; image.onerror = null; signal?.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); image.removeAttribute("src"); reject(new Error("Image loading cancelled.")); };
    image.onload = () => {
      cleanup();
      if (image.naturalWidth < 16 || image.naturalHeight < 16 || image.naturalWidth * image.naturalHeight > 30_000_000) reject(new Error("Use an image between 16 pixels and 30 megapixels."));
      else resolve(image);
    };
    image.onerror = () => { cleanup(); reject(new Error("Image could not be loaded. Use a local PNG, JPEG or WebP, or a URL with CORS permission.")); };
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener("abort", abort, { once: true });
    image.src = src;
  });
}

export async function prepareGarmentAsset(src: string, maskSrc: string | null, kind: GarmentKind, removeBackground: boolean, signal: AbortSignal, options: { alphaMaskSrc?: string | null; cleanupNeutralEdges?: boolean; attachment?: "shoulders" | "hips" } = {}): Promise<PreparedGarment> {
  const image = await loadImage(src, signal);
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.round(image.naturalWidth * scale), height = Math.round(image.naturalHeight * scale);
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("A 2D canvas is required for garment preparation.");
  context.drawImage(image, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  const sourceHasAlpha = rgba.some((value, index) => index % 4 === 3 && value < 64);
  let parts: Uint8ClampedArray | undefined;
  if (maskSrc) {
    const mask = await loadImage(maskSrc, signal);
    if (Math.abs(mask.naturalWidth / mask.naturalHeight - image.naturalWidth / image.naturalHeight) > 0.01) throw new Error("The saved garment mask has different proportions. Repaint the regions for this garment.");
    context.clearRect(0, 0, width, height); context.drawImage(mask, 0, 0, width, height);
    parts = context.getImageData(0, 0, width, height).data;
  }
  let silhouette: Uint8Array | undefined;
  let alphaImage: HTMLImageElement | undefined;
  if (options.alphaMaskSrc) {
    alphaImage = await loadImage(options.alphaMaskSrc, signal);
    if (Math.abs(alphaImage.naturalWidth / alphaImage.naturalHeight - image.naturalWidth / image.naturalHeight) > 0.01) throw new Error("The cutout mask has different proportions from this garment.");
    context.clearRect(0, 0, width, height); context.drawImage(alphaImage, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    silhouette = new Uint8Array(width * height);
    for (let i = 0; i < silhouette.length; i++) silhouette[i] = pixels[i * 4 + 3];
  }
  if (signal.aborted) throw new Error("Garment preparation cancelled.");
  // The worker takes ownership of parts.buffer. Keep intentional openings in an independent buffer
  // BEFORE transfer; consulting the detached source mask in onmessage breaks every saved-mask import.
  const openings = !alphaImage && sourceHasAlpha && parts ? copyPaintedOpenings(parts) : null;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./garment.worker.ts", import.meta.url), { type: "module" });
    const finish = () => { clearTimeout(timeout); signal.removeEventListener("abort", abort); worker.terminate(); };
    const abort = () => { finish(); reject(new Error("Garment preparation cancelled.")); };
    const timeout = setTimeout(() => { finish(); reject(new Error("Garment preparation timed out. Use a transparent PNG or painted regions.")); }, 90000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = (event: MessageEvent<{ result?: PreparedGarment; error?: string }>) => {
      finish();
      if (event.data.error || !event.data.result) reject(new Error(event.data.error || "No garment result."));
      else {
        try {
          const result = event.data.result;
          // Keep color detail separate from the 1024px mask/geometry analysis. Do not upscale a low-res
          // worker image and call it HD: resample the original source image itself up to 4096px.
          const textureScale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
          const tw = Math.round(image.naturalWidth * textureScale), th = Math.round(image.naturalHeight * textureScale);
          const texture = document.createElement("canvas"); texture.width = tw; texture.height = th;
          const tc = texture.getContext("2d", { willReadFrequently: true });
          if (!tc) throw new Error("Could not preserve the full-resolution garment texture.");
          tc.drawImage(image, 0, 0, tw, th);
          if (!alphaImage && !sourceHasAlpha) {
            // Refine only an opaque source's cutout. Transparent PNGs keep their original fine alpha
            // and detached details instead of inheriting the analysis mask's 1024px component filter.
            const maskPixels = context.createImageData(width, height); maskPixels.data.set(result.rgba);
            context.putImageData(maskPixels, 0, 0);
            tc.globalCompositeOperation = "destination-in"; tc.imageSmoothingEnabled = true;
            tc.drawImage(canvas, 0, 0, tw, th); tc.globalCompositeOperation = "source-over";
          }
          const pixels = tc.getImageData(0, 0, tw, th);
          if (alphaImage) {
            // Alpha is the desired final coverage, capped by source transparency. Multiplication
            // would progressively fade translucent fabric every time the editor is reopened.
            const alphaCanvas = document.createElement("canvas"); alphaCanvas.width = tw; alphaCanvas.height = th;
            const ac = alphaCanvas.getContext("2d", { willReadFrequently: true });
            if (!ac) throw new Error("Could not apply the cutout alpha.");
            ac.drawImage(alphaImage, 0, 0, tw, th);
            const alpha = ac.getImageData(0, 0, tw, th).data;
            for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = Math.min(pixels.data[i], alpha[i]);
          }
          if (!alphaImage && options.cleanupNeutralEdges !== false && removeBackground && !sourceHasAlpha) refineProductMatte(pixels.data, tw, th);
          if (openings) {
            // An explicitly painted opening is intentional, unlike an automatically guessed curve.
            for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
              const j = Math.min(height - 1, Math.floor(y * height / th)) * width + Math.min(width - 1, Math.floor(x * width / tw));
              if (openings[j]) pixels.data[(y * tw + x) * 4 + 3] = 0;
            }
          }
          result.texture = { width: tw, height: th, rgba: pixels.data };
          resolve(result);
        } catch (error) { reject(error instanceof Error ? error : new Error("Texture preparation failed.")); }
      }
    };
    worker.onerror = (event) => { finish(); reject(new Error(event.message || "OpenCV worker failed. Run npm run sync:opencv, restart the server and retry.")); };
    worker.onmessageerror = () => { finish(); reject(new Error("Could not read the prepared garment.")); };
    try {
      worker.postMessage({ id: 1, width, height, rgba, parts, kind, removeBackground, silhouette, cleanupNeutralEdges: options.cleanupNeutralEdges, attachment: options.attachment }, [rgba.buffer, ...(parts ? [parts.buffer] : []), ...(silhouette ? [silhouette.buffer] : [])]);
    } catch (error) { finish(); reject(error instanceof Error ? error : new Error("Could not send garment pixels.")); }
  });
}

export function downloadJson(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadPixels(data: Uint8ClampedArray, width: number, height: number, filename: string) {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create the export canvas.");
  const pixels = context.createImageData(width, height); pixels.data.set(data); context.putImageData(pixels, 0, 0);
  addWatermark(canvas);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}
