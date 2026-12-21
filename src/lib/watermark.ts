/** The mark put on every image downloaded from DesignIt */
export const WATERMARK_TEXT = "DesignIt";
/** Its size (a share of the image's shorter side), its margin from the corner (a share of its size), and how
 * see-through it is (0 none of it, 1 solid) */
const WATERMARK_SIZE = 0.045;
const WATERMARK_MARGIN = 0.6;
const WATERMARK_OPACITY = 0.55;

/**
 * Draws the watermark on a canvas, in its bottom-right corner: white with a soft dark shadow, so it shows on light
 * and dark pictures alike, sized to the picture.
 */
export function addWatermark(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width || !canvas.height) return;
  const size = Math.max(10, Math.round(Math.min(canvas.width, canvas.height) * WATERMARK_SIZE));
  const margin = size * WATERMARK_MARGIN;
  ctx.save();
  ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.globalAlpha = WATERMARK_OPACITY;
  ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
  ctx.shadowBlur = size * 0.25;
  ctx.shadowOffsetY = size * 0.05;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(WATERMARK_TEXT, canvas.width - margin, canvas.height - margin);
  ctx.restore();
}

/** A copy of a canvas with the watermark on it (the one shown on screen stays as it is) */
export function watermarkedCopy(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = source.width;
  copy.height = source.height;
  copy.getContext("2d")?.drawImage(source, 0, 0);
  addWatermark(copy);
  return copy;
}
