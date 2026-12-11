// CV debug overlay: draws the body anchors over an image so detection can be checked by eye.
//
// Green dots = shoulders (L/R by image position), green line = shoulder line, red dot = chest center.
// A label in the top-left corner gives the tilt, shoulder width and confidence. Drawing only: the anchors
// themselves come from bodyAnchors.ts.
//
// Turned on by adding ?debug=1 to the page URL once (remembered in this browser, since the app can drop the
// URL's query when it navigates), or from the console: localStorage.setItem("cvDebug", "1").
// Turned off with ?debug=0, or localStorage.removeItem("cvDebug").

import { toPixels, type BodyAnchors } from "./bodyAnchors";

const DEBUG_STORAGE_KEY = "cvDebug";

/** True when CV debug is on: ?debug=1 in the URL now, or turned on earlier in this browser */
export function isCvDebugEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("debug");
    if (fromUrl === "1") window.localStorage.setItem(DEBUG_STORAGE_KEY, "1");
    if (fromUrl === "0") window.localStorage.removeItem(DEBUG_STORAGE_KEY);
    return fromUrl === "1" || (fromUrl !== "0" && window.localStorage.getItem(DEBUG_STORAGE_KEY) === "1");
  } catch {
    // Storage blocked (private window): fall back to the URL alone
    try {
      return new URLSearchParams(window.location.search).get("debug") === "1";
    } catch {
      return false;
    }
  }
}

const SHOULDER_COLOR = "#00e000";
const CHEST_COLOR = "#ff2020";

/**
 * Draws the anchors onto ctx. width x height must be the size of the image the pose was detected on (or the
 * same image at another scale), since anchors are normalized to it. With null anchors, says so instead.
 */
export function drawAnchors(
  ctx: CanvasRenderingContext2D,
  anchors: BodyAnchors | null,
  width: number,
  height: number,
): void {
  // Sizes scale with the image so the dots stay visible on both small and large photos
  const radius = Math.max(4, Math.round(Math.min(width, height) * 0.01));
  const fontSize = Math.max(12, Math.round(Math.min(width, height) * 0.03));

  ctx.save();
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textBaseline = "top";

  if (!anchors) {
    drawLabel(ctx, "CV: no shoulders detected", fontSize, "#ff2020");
    ctx.restore();
    return;
  }

  const left = toPixels(anchors.shoulderLeft, width, height);
  const right = toPixels(anchors.shoulderRight, width, height);
  const chest = toPixels(anchors.chestCenter, width, height);

  // Shoulder line
  ctx.strokeStyle = SHOULDER_COLOR;
  ctx.lineWidth = Math.max(2, radius / 2);
  ctx.beginPath();
  ctx.moveTo(left.x, left.y);
  ctx.lineTo(right.x, right.y);
  ctx.stroke();

  drawDot(ctx, left, radius, SHOULDER_COLOR);
  drawDot(ctx, right, radius, SHOULDER_COLOR);
  drawDot(ctx, chest, radius, CHEST_COLOR);

  // L / R tags above the shoulder dots (image left / image right)
  ctx.fillStyle = SHOULDER_COLOR;
  ctx.textBaseline = "bottom";
  ctx.fillText("L", left.x - fontSize / 3, left.y - radius * 1.5);
  ctx.fillText("R", right.x - fontSize / 3, right.y - radius * 1.5);
  ctx.textBaseline = "top";

  const degrees = (anchors.rollAngle * 180) / Math.PI;
  const text =
    `roll ${degrees.toFixed(1)}°  width ${(anchors.shoulderWidth * 100).toFixed(1)}%  ` +
    `conf ${anchors.confidence.toFixed(2)}${anchors.clamped ? "  CLAMPED" : ""}`;
  drawLabel(ctx, text, fontSize, anchors.clamped ? "#ffb020" : "#ffffff");

  ctx.restore();
}

function drawDot(ctx: CanvasRenderingContext2D, p: { x: number; y: number }, radius: number, color: string) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  // White ring so the dot shows on dark and light clothes alike
  ctx.lineWidth = Math.max(1.5, radius / 3);
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, fontSize: number, color: string) {
  const pad = Math.round(fontSize / 3);
  const w = ctx.measureText(text).width;
  ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
  ctx.fillRect(0, 0, w + pad * 2, fontSize + pad * 2);
  ctx.fillStyle = color;
  ctx.fillText(text, pad, pad);
}
