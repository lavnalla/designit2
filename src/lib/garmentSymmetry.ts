/**
 * Filling in a garment cut out of an outfit photo where something in front of it hid part of it: long hair over a
 * shoulder, an arm across a sleeve. Garments are close to mirror images left to right, so a part missing on one
 * side of the top half is taken from the other side, mirrored. Only the top half: hems are often tucked or tied
 * unevenly on purpose, and the upper body is where hair falls.
 */

/** Pixels with this alpha or more count as garment */
const MIN_ALPHA = 128;
/** Below this share of the top half missing on one side, the garment is taken as whole (edge noise, a small
 * asymmetry, a skirt swirling more to one side) */
const MIN_MISSING_SHARE = 0.08;
/** ...and the hidden side must be missing this many times what the other side is (not just a lopsided garment) */
const MIN_ONE_SIDED = 3;
/** The mirror line is searched for this far either side of the garment's middle, as a share of its width */
const AXIS_SEARCH = 0.15;
/** Share of the garment's height, from the top, that's filled in */
const FILLED_HEIGHT = 0.5;

export type GarmentPixels = { width: number; height: number; data: Uint8ClampedArray };

/** The garment's mirror line: the column it overlaps its own mirror image most about. Null without a garment. */
export function findMirrorAxis({ width, height, data }: GarmentPixels): number | null {
  let minX = width, maxX = -1;
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3] < MIN_ALPHA) continue;
    const x = i % width;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }
  if (maxX - minX < 4) return null;
  const middle = (minX + maxX) / 2;
  const reach = Math.round((maxX - minX) * AXIS_SEARCH);
  let best = middle, bestScore = -1;
  // (Every pixel on small images; a sample on big ones)
  const stride = Math.max(1, Math.round(Math.max(width, height) / 300));
  // (Half-pixel steps: the line can fall between two columns)
  for (let twice = Math.round((middle - reach) * 2); twice <= Math.round((middle + reach) * 2); twice++) {
    const axis = twice / 2;
    let both = 0, either = 0;
    for (let y = 0; y < height; y += stride) {
      for (let x = minX; x <= maxX; x += stride) {
        const mirror = Math.round(2 * axis - x);
        const here = data[(y * width + x) * 4 + 3] >= MIN_ALPHA;
        const there = mirror >= 0 && mirror < width && data[(y * width + mirror) * 4 + 3] >= MIN_ALPHA;
        if (here && there) both++;
        if (here || there) either++;
      }
    }
    const score = either ? both / either : 0;
    // (On a tie, the line nearer the middle)
    if (score > bestScore + 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && Math.abs(axis - middle) < Math.abs(best - middle))) {
      bestScore = score;
      best = axis;
    }
  }
  return best;
}

/**
 * The garment with the parts missing from one side of its top half taken from the other side, mirrored, in place.
 * On the hidden side, every row down to the last one with something missing is taken from the mirror, not only
 * the gaps: what's left there between strands of hair, and the cut edge along them, would otherwise show as
 * slivers and seams beside the filled part. Returns how many pixels were missing and filled (0 when the garment
 * looked whole, and nothing was changed).
 */
export function fillFromMirror(pixels: GarmentPixels): number {
  const { width, height, data } = pixels;
  const axis = findMirrorAxis(pixels);
  if (axis === null) return 0;
  let top = height, bottom = -1;
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3] < MIN_ALPHA) continue;
    const y = Math.floor(i / width);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const lastRow = Math.round(top + (bottom - top) * FILLED_HEIGHT);
  const mirrorOf = (x: number) => Math.round(2 * axis - x);
  const opaque = (x: number, y: number) => x >= 0 && x < width && data[(y * width + x) * 4 + 3] >= MIN_ALPHA;

  // What's missing on each side (garment on the other side, none here), row by row
  const missingLeft = new Int32Array(height);
  const missingRight = new Int32Array(height);
  let garment = 0;
  for (let y = top; y <= lastRow; y++) {
    for (let x = 0; x < width; x++) {
      if (opaque(x, y)) { garment++; continue; }
      const mirror = mirrorOf(x);
      if (mirror === x || !opaque(mirror, y)) continue;
      if (x < axis) missingLeft[y]++;
      else missingRight[y]++;
    }
  }
  const total = (rows: Int32Array) => rows.reduce((sum, n) => sum + n, 0);
  const left = total(missingLeft), right = total(missingRight);
  const hiddenIsLeft = left >= right;
  const missing = hiddenIsLeft ? missingLeft : missingRight;
  const filled = hiddenIsLeft ? left : right;
  const other = hiddenIsLeft ? right : left;
  if (!garment || filled / garment < MIN_MISSING_SHARE || filled < other * MIN_ONE_SIDED) {
    return fillBitesFromMirror(pixels, axis, top, bottom);
  }

  // Down to the last row missing more than a stray pixel or two, and a little past it
  let last = top;
  for (let y = top; y <= lastRow; y++) if (missing[y] > 2) last = y;
  last = Math.min(lastRow, last + Math.max(2, Math.round((bottom - top) * 0.02)));
  for (let y = top; y <= last; y++) {
    for (let x = 0; x < width; x++) {
      if ((x < axis) !== hiddenIsLeft) continue;
      const mirror = mirrorOf(x);
      if (mirror === x || !opaque(mirror, y)) continue;
      const k = (y * width + x) * 4, m = (y * width + mirror) * 4;
      data[k] = data[m];
      data[k + 1] = data[m + 1];
      data[k + 2] = data[m + 2];
      data[k + 3] = data[m + 3];
    }
  }
  return filled + fillBitesFromMirror(pixels, axis, top, bottom);
}

/** Widest bay filled, as a share of the garment's height (its opening, across) */
const MAX_BAY = 0.12;

/**
 * Bays bitten out of the garment's edge anywhere down it (a bag or a hand held against a skirt), taken from the
 * other side, mirrored: the garment's outline closed over bays up to MAX_BAY across (a dilation, then an erosion
 * by half that), filled where the mirror side has garment. Openings that are meant to be there (a neckline, under
 * the sleeves) are on both sides, so their mirror is open too and they stay.
 */
function fillBitesFromMirror({ width, data }: GarmentPixels, axis: number, top: number, bottom: number): number {
  const height = data.length / 4 / width;
  const radius = Math.max(2, Math.round(((bottom - top) * MAX_BAY) / 2));
  const garment = new Uint8Array(width * height);
  for (let i = 0; i < garment.length; i++) garment[i] = data[i * 4 + 3] >= MIN_ALPHA ? 1 : 0;
  // (On a margin round the image, so what's beyond its edge counts as outside the garment)
  const pad = radius + 1;
  const pw = width + pad * 2, ph = height + pad * 2;
  const padded = new Uint8Array(pw * ph);
  for (let y = 0; y < height; y++) padded.set(garment.subarray(y * width, (y + 1) * width), (y + pad) * pw + pad);
  const near = withinDistance(padded, pw, ph, radius);
  const outside = new Uint8Array(pw * ph);
  for (let i = 0; i < outside.length; i++) outside[i] = near[i] ? 0 : 1;
  const closedOut = withinDistance(outside, pw, ph, radius);
  const fill: Array<[number, number]> = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (garment[i] || closedOut[(y + pad) * pw + x + pad]) continue;
      const mirror = Math.round(2 * axis - x);
      if (mirror < 0 || mirror >= width || mirror === x || !garment[y * width + mirror]) continue;
      fill.push([i * 4, (y * width + mirror) * 4]);
    }
  }
  for (const [k, m] of fill) {
    data[k] = data[m];
    data[k + 1] = data[m + 1];
    data[k + 2] = data[m + 2];
    data[k + 3] = data[m + 3];
  }
  return fill.length;
}

/** Pixels within `radius` of a set pixel (chamfer distance, 3-4 weights, two passes) */
function withinDistance(set: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const far = 1e9;
  const d = new Float64Array(width * height);
  for (let i = 0; i < d.length; i++) d[i] = set[i] ? 0 : far;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 3);
      if (y > 0) {
        v = Math.min(v, d[i - width] + 3);
        if (x > 0) v = Math.min(v, d[i - width - 1] + 4);
        if (x < width - 1) v = Math.min(v, d[i - width + 1] + 4);
      }
      d[i] = v;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      let v = d[i];
      if (x < width - 1) v = Math.min(v, d[i + 1] + 3);
      if (y < height - 1) {
        v = Math.min(v, d[i + width] + 3);
        if (x < width - 1) v = Math.min(v, d[i + width + 1] + 4);
        if (x > 0) v = Math.min(v, d[i + width - 1] + 4);
      }
      d[i] = v;
    }
  }
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = d[i] <= radius * 3 ? 1 : 0;
  return out;
}

/** A garment cut-out (an image URL) with hidden parts filled in from its other side; the same URL when it looked
 * whole or couldn't be read. */
export async function completeGarmentBySymmetry(src: string): Promise<string> {
  const image = new Image();
  image.decoding = "async";
  image.src = src;
  try {
    await image.decode();
  } catch {
    return src;
  }
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || !canvas.width || !canvas.height) return src;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  if (!fillFromMirror(pixels)) return src;
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}
