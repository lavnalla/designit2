import { foregroundAlpha, type OcclusionMode } from "./occlusion";
import type { GarmentMeshRenderer } from "./meshRenderer";
import type { BodyFrame, GarmentProfile, FitSettings } from "./schema";

export type DisplayFrame = { source: HTMLCanvasElement; body: BodyFrame; labels: Uint8Array | null };
const mattes = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

/** Synchronous capture. The worker's small image must be derived from this very same HD snapshot. */
export function captureDisplayFrame(media: HTMLVideoElement | HTMLImageElement, maxSide = 3840): HTMLCanvasElement {
  const width = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const height = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not capture the full-resolution source frame.");
  context.drawImage(media, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Restore source-resolution body pixels through a semantic mask, aligned to the current cloth mesh. */
export function composeForeground(frame: DisplayFrame, renderer: GarmentMeshRenderer, output: HTMLCanvasElement,
  profile: GarmentProfile, settings: FitSettings, mode: OcclusionMode = "hands") {
  const width = frame.source.width, height = frame.source.height;
  const context = output.getContext("2d");
  if (!context) throw new Error("Could not compose the person foreground.");
  if (output.width !== width || output.height !== height) { output.width = width; output.height = height; }
  context.clearRect(0, 0, width, height);
  if (!renderer.hasFit || !frame.labels) return;
  const regions = renderer.regionImage(width, height);
  const alpha = foregroundAlpha(frame.labels, frame.body.image.width, frame.body.image.height, regions.data, width, height, frame.body, profile, settings, mode);
  let matte = mattes.get(output);
  if (!matte) { matte = document.createElement("canvas"); mattes.set(output, matte); }
  matte.width = width; matte.height = height;
  const mc = matte.getContext("2d");
  if (!mc) throw new Error("Could not prepare the foreground matte.");
  const pixels = mc.createImageData(width, height); pixels.data.set(alpha); mc.putImageData(pixels, 0, 0);
  context.globalCompositeOperation = "source-over"; context.drawImage(frame.source, 0, 0);
  context.globalCompositeOperation = "destination-in";
  // Only soften a subpixel boundary; never blend the old person's RGB with the new source image.
  context.filter = "blur(0.4px)"; context.drawImage(matte, 0, 0);
  context.filter = "none"; context.globalCompositeOperation = "source-over";
}
