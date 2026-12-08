import type { GarmentNeckline, Point } from "./schema";

/** A blue collar ring can surround green-labelled inside/back fabric. Trace its FRONT inner edge,
 * rather than the first opaque pixel (which traces the product's back collar). */
export function frontCollarFromRegions(parts: Uint8ClampedArray, w: number, h: number, rgba?: Uint8ClampedArray): GarmentNeckline | null {
  const blue = (x: number, y: number) => { const k = (y * w + x) * 4; return parts[k + 3] >= 64 && parts[k + 2] > 180 && parts[k] < 100 && parts[k + 1] < 100; };
  let left = w, right = -1, top = h, bottom = -1;
  for (let y = 0; y < h * 0.4; y++) for (let x = 0; x < w; x++) if (blue(x, y)) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  if (right - left < w * 0.08 || bottom - top < 4) return null;
  const inner: Point[] = [];
  for (let x = left; x <= right; x++) {
    const runs: { a: number; b: number }[] = []; let start = -1;
    for (let y = top; y <= bottom + 1; y++) {
      if (y <= bottom && blue(x, y)) { if (start < 0) start = y; }
      else if (start >= 0) { runs.push({ a: start, b: y - 1 }); start = -1; }
    }
    if (runs.length >= 2) {
      const last = runs.at(-1)!, previous = runs.at(-2)!;
      if (last.a - previous.b >= 4) inner.push({ x, y: last.a });
    }
  }
  const center = (left + right) / 2;
  if (inner.length < (right - left) * 0.25 || !inner.some((p) => Math.abs(p.x - center) < (right - left) * 0.08)) return null;
  const tipRows = Math.max(2, Math.round((bottom - top) * 0.14)), tips: Point[][] = [[], []];
  for (let y = top; y < top + tipRows; y++) for (let x = left; x <= right; x++) if (blue(x, y)) tips[x < center ? 0 : 1].push({ x, y });
  if (!tips[0].length || !tips[1].length) return null;
  const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const quantile = (a: number[], q: number) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)];
  const ax = quantile(tips[0].map((p) => p.x), 0.15), bx = quantile(tips[1].map((p) => p.x), 0.85);
  const a = { x: ax, y: median(tips[0].filter((p) => p.x <= ax + 2).map((p) => p.y)) }, b = { x: bx, y: median(tips[1].filter((p) => p.x >= bx - 2).map((p) => p.y)) };
  const samples = inner.filter((p) => p.x > a.x && p.x < b.x);
  if (b.x - a.x < w * 0.08 || !samples.length) return null;
  const dip = Math.max(...samples.map((p) => p.y)) - (a.y + b.y) / 2;
  const luminance = (x: number, y: number) => { const k = (Math.max(0, Math.min(h - 1, y)) * w + x) * 4; return (rgba![k] + rgba![k + 1] * 2 + rgba![k + 2]) / 4; };
  const curve: Point[] = [];
  const count = Math.min(40, b.x - a.x);
  for (let i = 0; i <= count; i++) {
    const t = i / count, x = Math.round(a.x + (b.x - a.x) * t);
    let y = a.y + (b.y - a.y) * t + dip * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
    if (rgba && i > 0 && i < count) {
      let best = 12, edge = y;
      const radius = Math.max(3, Math.round(dip * 0.2));
      for (let yy = Math.max(top, Math.round(y) - radius); yy <= Math.min(bottom, Math.round(y) + radius); yy++) {
        if (!blue(x, yy) && !blue(x, Math.min(bottom, yy + 3))) continue;
        const score = luminance(x, yy + 2) - luminance(x, yy - 2);
        if (score > best) { best = score; edge = yy; }
      }
      y = edge;
    }
    curve.push({ x, y });
  }
  // Fit one smooth round opening to the colour evidence. Following every mask staircase or stitch
  // contrast peak directly produces the jagged double-collar seen in product-photo overlays.
  const depths = curve.slice(1, -1).flatMap((p) => {
    const t = (p.x - a.x) / (b.x - a.x);
    return t >= 0.2 && t <= 0.8 ? [(p.y - a.y - (b.y - a.y) * t) / Math.sqrt(1 - (2 * t - 1) ** 2)] : [];
  });
  const fittedDip = depths.length ? median(depths) : dip;
  const smoothCurve = curve.map((p) => { const t = (p.x - a.x) / (b.x - a.x); return { x: p.x, y: a.y + (b.y - a.y) * t + fittedDip * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) }; });
  const normalized = smoothCurve.map((p) => ({ x: p.x / w, y: p.y / h }));
  const front = normalized.slice(1, -1).reduce((p, q) => q.y > p.y ? q : p);
  return { left: normalized[0], right: normalized.at(-1)!, front, curve: normalized, fit: "neck", cutOpening: true };
}

/** Sleeve/body contact at the top of each red sleeve is a seam, unlike an arbitrary top torso band. */
export function shoulderSeams(parts: Uint8ClampedArray, w: number, h: number) {
  const red = (k: number) => parts[k + 3] >= 64 && parts[k] > 180 && parts[k + 1] < 100 && parts[k + 2] < 100;
  const body = (k: number) => parts[k + 3] >= 64 && parts[k + 1] > 180 && parts[k] < 100;
  const result: { left: Point | null; right: Point | null } = { left: null, right: null };
  for (const side of ["left", "right"] as const) {
    const points: Point[] = []; let first = h;
    for (let y = 0; y < h * 0.5; y++) {
      if (y > first + Math.max(4, h * 0.015)) break;
      for (let x = 2; x < w - 2; x++) {
        if ((x < w / 2) !== (side === "left") || !red((y * w + x) * 4)) continue;
        const radius = Math.max(2, Math.round(w * 0.007));
        let contact = false;
        for (let dx = -radius; dx <= radius && !contact; dx++) if (x + dx >= 0 && x + dx < w) contact = body((y * w + x + dx) * 4);
        if (contact) { first = Math.min(first, y); points.push({ x, y }); }
      }
    }
    if (points.length >= 3) result[side] = { x: points.reduce((n, p) => n + p.x, 0) / points.length / w, y: points.reduce((n, p) => n + p.y, 0) / points.length / h };
  }
  return result;
}

/** Centre of the lower cuff EDGE of a short, downward product sleeve, rather than its lowest corner.
 * Other sleeve layouts keep their existing calibration instead of guessing a different topology. */
export function shortSleeveCuff(parts: Uint8ClampedArray, w: number, h: number, side: "left" | "right", shoulderSpan: number): Point | null {
  const bottom = new Int32Array(w).fill(-1); let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((x < w / 2) !== (side === "left")) continue;
    const k = (y * w + x) * 4;
    if (parts[k + 3] < 64 || parts[k] < 180 || parts[k + 1] > 100 || parts[k + 2] > 100) continue;
    bottom[x] = y; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  if (maxY <= minY || maxY - minY > shoulderSpan * 0.65 || maxX - minX > (maxY - minY) * 1.1) return null;
  const points: Point[] = [];
  for (let x = minX; x <= maxX; x++) if (bottom[x] >= minY + (maxY - minY) * 0.72) points.push({ x, y: bottom[x] });
  if (points.length < 4) return null;
  return { x: points.reduce((n, p) => n + p.x, 0) / points.length / w, y: points.reduce((n, p) => n + p.y, 0) / points.length / h };
}
