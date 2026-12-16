/**
 * The back of a garment seen in a front photo (its back neck, and the back part between the back and front neck),
 * found from the garment and its part mask (garmentBounds.ts findBackOfNeck), and what's shown and handed to the
 * try-on for it: a preview with the back pieces tinted, a see-through overlay of just the tints, and the part mask
 * with the back pieces marked as neck opening (magenta), which the Photo try-on cuts away when fitting. Shared by
 * the standalone garment extraction (GarmentDetector) and the Studio's garment part screen (GarmentPartPainter).
 */

import { findBackOfNeck, NECK_OPENING_COLOR } from "./garmentBounds";

export type BackPoint = { x: number; y: number };
export type BackAnalysis = {
  src: string;
  label: string;
  // Points the user set that the front neck passes through (0-1 of the garment image)
  frontNeckThrough: BackPoint[];
  // Whether the back part comes from an open neckline's traced front neck (which the points correct)
  open: boolean;
  previewSrc: string;
  // Just the tints and points, on a see-through image the garment's size (null without back pieces)
  overlaySrc?: string | null;
  // The part mask, and the same with the back pieces marked as neck opening (null without back pieces)
  maskSrc: string | null;
  hiddenBackMaskSrc: string | null;
  backNeck: boolean;
  backInside: boolean;
  error?: string;
};

type Back = Awaited<ReturnType<typeof findBackOfNeck>>;

// Tints shown over the back pieces (RGB) and how strongly (0-1)
export const BACK_NECK_TINT = [245, 158, 11];
export const BACK_INSIDE_TINT = [139, 92, 246];
const TINT_STRENGTH = 0.6;

export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the garment image."));
    img.src = src;
  });
}

// The user's front neck points, as dots
function drawPoints(ctx: CanvasRenderingContext2D, width: number, height: number, points: readonly BackPoint[]) {
  const dot = Math.max(3, Math.round(Math.max(width, height) * 0.012));
  for (const p of points) {
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, dot, 0, Math.PI * 2);
    ctx.fillStyle = "#0f1a3a";
    ctx.fill();
    ctx.lineWidth = Math.max(1, dot / 2.5);
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }
}

// The garment with its back neck and back part tinted (over the garment, or alone on a see-through image), and
// the user's front neck points marked, as a PNG data URL
async function tintedBack(src: string | null, back: NonNullable<Back>, points: readonly BackPoint[]) {
  const canvas = document.createElement("canvas");
  canvas.width = back.width;
  canvas.height = back.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  if (src) ctx.drawImage(await loadImage(src), 0, 0, back.width, back.height);
  const pixels = ctx.getImageData(0, 0, back.width, back.height);
  const tint = (offsets: number[], [r, g, b]: number[]) => {
    for (const i of offsets) {
      if (src) {
        pixels.data[i] += (r - pixels.data[i]) * TINT_STRENGTH;
        pixels.data[i + 1] += (g - pixels.data[i + 1]) * TINT_STRENGTH;
        pixels.data[i + 2] += (b - pixels.data[i + 2]) * TINT_STRENGTH;
        pixels.data[i + 3] = Math.max(pixels.data[i + 3], 200);
      } else {
        pixels.data.set([r, g, b, Math.round(255 * TINT_STRENGTH)], i);
      }
    }
  };
  tint(back.backInside, BACK_INSIDE_TINT);
  tint(back.backNeck, BACK_NECK_TINT);
  ctx.putImageData(pixels, 0, 0);
  drawPoints(ctx, back.width, back.height, points);
  return canvas.toDataURL("image/png");
}

// The part mask with the back pieces painted as neck opening, as a PNG data URL
async function maskWithBackHidden(maskSrc: string, back: Back) {
  const pieces = back ? [...back.backNeck, ...back.backInside] : [];
  if (!back || !pieces.length) return null;
  const img = await loadImage(maskSrc);
  const canvas = document.createElement("canvas");
  canvas.width = back.width;
  canvas.height = back.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, back.width, back.height);
  const pixels = ctx.getImageData(0, 0, back.width, back.height);
  const hex = NECK_OPENING_COLOR.slice(1);
  const opening = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (const i of pieces) pixels.data.set([...opening, 255], i);
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

/** The back pieces of a garment image (given its part mask), with the front neck held through the given points */
export async function analyseBack(src: string, label: string, maskSrc: string, frontNeckThrough: BackPoint[]): Promise<BackAnalysis> {
  const back = await findBackOfNeck(maskSrc, src, frontNeckThrough).catch(() => null);
  const points = back && !back.closed ? frontNeckThrough : [];
  const previewSrc = back ? (await tintedBack(src, back, points).catch(() => null)) ?? src : src;
  const overlaySrc = back && (back.backNeck.length || back.backInside.length || points.length)
    ? await tintedBack(null, back, points).catch(() => null)
    : null;
  const hiddenBackMaskSrc = await maskWithBackHidden(maskSrc, back).catch(() => null);
  return {
    src, label, previewSrc, overlaySrc, maskSrc, hiddenBackMaskSrc, frontNeckThrough,
    open: Boolean(back && !back.closed && back.backNeck.length),
    backNeck: Boolean(back?.backNeck.length), backInside: Boolean(back?.backInside.length),
  };
}
