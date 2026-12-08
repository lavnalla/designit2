import type { BodyAnchors } from "../cv/bodyAnchors";
import type { BodyLandmark, BodyNeck, Neckline, Point } from "./schema";

export function necklineY(neck: Neckline, x: number) {
  if (neck.curve && neck.curve.length >= 3) {
    const curve = neck.curve;
    if (x <= curve[0].x) return curve[0].y;
    if (x >= curve.at(-1)!.x) return curve.at(-1)!.y;
    let a = 0, b = curve.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (x < curve[m].x) b = m; else a = m; }
    const t = (x - curve[a].x) / (curve[b].x - curve[a].x);
    return curve[a].y + (curve[b].y - curve[a].y) * t;
  }
  const t = (x - neck.left.x) / (neck.right.x - neck.left.x);
  const base = neck.left.y + (neck.right.y - neck.left.y) * t;
  const f = (neck.front.x - neck.left.x) / (neck.right.x - neck.left.x);
  const frontBase = neck.left.y + (neck.right.y - neck.left.y) * f;
  return base + t * (1 - t) / Math.max(0.01, f * (1 - f)) * (neck.front.y - frontBase);
}

export function necklineSlope(neck: Neckline, x: number, width: number, height: number) {
  const epsilon = Math.max(1 / width, (neck.right.x - neck.left.x) / 128);
  const a = Math.max(neck.left.x, x - epsilon), b = Math.min(neck.right.x, x + epsilon);
  return b > a ? (necklineY(neck, b) - necklineY(neck, a)) * height / ((b - a) * width) : 0;
}

/** A measured skin contour, not an invented fixed neck target. Fail closed when covered/uncertain. */
export function measureBodyNeck(pose: BodyLandmark[], anchors: BodyAnchors, human: Uint8Array, w: number, h: number, confidence?: Uint8Array): BodyNeck | null {
  if (anchors.clamped || human.length !== w * h) return null;
  const a = anchors.shoulderLeft, b = anchors.shoulderRight;
  const span = Math.hypot((b.x - a.x) * w, (b.y - a.y) * h);
  if (span < 10) return null;
  const visible = (p?: BodyLandmark) => p && (p.visibility ?? 0) >= 0.65 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  const mouth = [pose[9], pose[10]].filter(visible);
  if (!mouth.length) return null;
  const centerX = Math.round(mouth.reduce((n, p) => n + p.x * w, 0) / mouth.length);
  const mouthY = mouth.reduce((n, p) => n + p.y * h, 0) / mouth.length;
  const shoulderY = (a.y + b.y) / 2 * h;
  if (shoulderY <= mouthY) return null;
  const startY = Math.max(0, Math.ceil(mouthY + (shoulderY - mouthY) * 0.25));
  const endY = Math.min(h - 1, Math.round(shoulderY - span * 0.08));
  const rows: { left: number; right: number; y: number; confidence: number }[] = [];
  for (let y = startY; y <= endY; y++) {
    const skin = (x: number) => x >= 0 && x < w && human[y * w + x] === 2 && (!confidence || confidence[y * w + x] >= 180);
    if (!skin(centerX)) continue;
    let left = centerX, right = centerX;
    const limit = Math.ceil(span * 0.3);
    while (left > centerX - limit && skin(left - 1)) left--;
    while (right < centerX + limit && skin(right + 1)) right++;
    if (left <= 0 || right >= w - 1 || right - left < span * 0.1 || right - left > span * 0.55) continue;
    let score = 0;
    for (let x = left; x <= right; x++) score += confidence ? confidence[y * w + x] / 255 : 1;
    rows.push({ left, right, y, confidence: score / (right - left + 1) });
  }
  if (rows.length < 2) return null;
  // Median of the lowest reliable rows rejects single-pixel skin-mask spikes near the existing collar.
  const last = rows.slice(-Math.max(2, Math.round(span * 0.035)));
  const median = (values: number[]) => values.sort((x, y) => x - y)[Math.floor(values.length / 2)];
  const left = median(last.map((r) => r.left)), right = median(last.map((r) => r.right)), y = median(last.map((r) => r.y));
  // The old width*0.18 offset extended the opening BELOW observed neck skin, exposing the person's
  // original shirt inside the replacement collar. Use the lowest observed centre-skin row instead.
  const frontY = Math.min(h - 1, Math.max(...rows.map((r) => r.y)) + 1);
  return { left: { x: left / w, y: y / h }, right: { x: right / w, y: y / h },
    front: { x: (left + right) / (2 * w), y: frontY / h }, confidence: last.reduce((n, r) => n + r.confidence, 0) / last.length };
}

/** Reveal the opening defined by an explicitly calibrated/detected source neckline, preserving the rim. */
export function applyNeckOpening(rgba: Uint8ClampedArray, width: number, height: number, neck?: Neckline | null) {
  if (!neck) return rgba;
  const output = rgba.slice();
  const left = Math.max(0, Math.floor(neck.left.x * width)), right = Math.min(width - 1, Math.ceil(neck.right.x * width));
  for (let x = left; x <= right; x++) {
    const edge = necklineY(neck, (x + 0.5) / width) * height;
    for (let y = 0; y < Math.min(height, Math.ceil(edge)); y++) {
      const coverage = Math.min(1, Math.max(0, y + 1 - edge));
      output[(y * width + x) * 4 + 3] *= coverage;
    }
  }
  return output;
}

export function defaultNeckline(upper: { left: Point; right: Point }, image: { width: number; height: number }): Neckline {
  const width = upper.right.x - upper.left.x, center = (upper.left.x + upper.right.x) / 2, y = (upper.left.y + upper.right.y) / 2;
  return { left: { x: center - width * 0.22, y }, right: { x: center + width * 0.22, y },
    front: { x: center, y: Math.min(0.95, y + width * 0.22 * image.width / image.height) } };
}
