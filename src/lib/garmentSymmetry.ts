import { fillFromAround } from "./fillFromAround";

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
/** A hidden side's outer edge is taken over this share of the garment's height either way (a shoulder's top) */
const HIDDEN_EDGE_ROWS = 0.015;
/** A row's hidden side reaching out less than this share of the other side's: hidden whole there */
const WHOLE_HIDDEN_REACH = 0.6;
/** What's hidden is widened by this share of the garment's width (over the cut edges along strands of hair) */
const HIDDEN_EDGE_GROWTH = 0.015;
/** Where both sides are seen, their colours differing by more than this on average (0-255): the garment isn't
 * a mirror image (a saree's pallu across one side, a print on one side only), so nothing is taken from the
 * mirror. Garments that are measure 8-20 (lace, seen through, the most) */
const MOST_MIRROR_DIFFERENCE = 30;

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
  // (Not a mirror image: only its shoulders' shape is taken from the other side, coloured from its own fabric
  // around, and small holes, a hand resting on it, are filled)
  if (mirrorDifference(pixels, axis, top, lastRow) > MOST_MIRROR_DIFFERENCE) {
    // (Bits of skin left in it, fingers resting on it or a neck at its edge, aren't fabric: filled over too, and
    // not coloured from)
    const skin = clearSkin(pixels);
    return skin + fillShouldersByShape(pixels, axis, top, bottom) + fillEnclosedHoles(pixels, top, bottom);
  }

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
  const filled = hiddenIsLeft ? left : right;
  const other = hiddenIsLeft ? right : left;
  if (!garment || filled / garment < MIN_MISSING_SHARE || filled < other * MIN_ONE_SIDED) {
    return fillBitesFromMirror(pixels, axis, top, bottom);
  }

  // What's hidden: the missing pixels on the hidden side inside its own outline (between its outer edge, over a
  // few rows either way so a shoulder's top is reached, and the middle), not where the other side just reaches
  // further (a sleeve hanging lower there); widened a little over the cut edges along the strands of hair. Only
  // that is taken from the mirror: the rest of the side stays as photographed, with no seam across it
  const outerEdge = new Float64Array(height).fill(hiddenIsLeft ? width : -1);
  // (How far each side reaches out from the middle, row by row)
  const hiddenReach = new Float64Array(height);
  const otherReach = new Float64Array(height);
  for (let y = top; y <= lastRow; y++) {
    for (let x = 0; x < width; x++) {
      if (!opaque(x, y)) continue;
      if ((x < axis) === hiddenIsLeft) {
        outerEdge[y] = hiddenIsLeft ? Math.min(outerEdge[y], x) : Math.max(outerEdge[y], x);
        hiddenReach[y] = Math.max(hiddenReach[y], Math.abs(x - axis));
      } else {
        otherReach[y] = Math.max(otherReach[y], Math.abs(x - axis));
      }
    }
  }
  // Where what's missing is: mostly outside the hidden side's outline (a shoulder or sleeve hidden whole, or
  // photographed lower or turned away): every row down to the last one missing anything taken from the mirror as
  // a whole, the side's shape the mirror's, as no half of the two would line up. Mostly inside it (a strip of
  // hair falling between a sleeve and the body): only that's filled, the rest of the side kept as photographed
  const missingRows = hiddenIsLeft ? missingLeft : missingRight;
  let inside = 0, outside = 0, lastHidden = top;
  for (let y = top; y <= lastRow; y++) {
    if (missingRows[y] > 2) lastHidden = y;
    for (let x = 0; x < width; x++) {
      if ((x < axis) !== hiddenIsLeft || opaque(x, y)) continue;
      const mirror = mirrorOf(x);
      if (mirror === x || !opaque(mirror, y)) continue;
      if (hiddenIsLeft ? x > outerEdge[y] : x < outerEdge[y]) inside += 1;
      else outside += 1;
    }
  }
  const wholeSide = outside >= inside;
  const wholeTo = Math.min(lastRow, lastHidden + Math.max(2, Math.round((bottom - top) * 0.02)));
  const reach = Math.max(2, Math.round((bottom - top) * HIDDEN_EDGE_ROWS));
  const hidden = new Uint8Array(width * height);
  let any = false;
  for (let y = top; y <= lastRow; y++) {
    let edge = hiddenIsLeft ? width : -1;
    for (let r = Math.max(top, y - reach); r <= Math.min(lastRow, y + reach); r++) {
      edge = hiddenIsLeft ? Math.min(edge, outerEdge[r]) : Math.max(edge, outerEdge[r]);
    }
    // (A row whose hidden side reaches out much less than the other: its sleeve or shoulder hidden whole, the
    // row's side taken from the mirror as a whole)
    const wholeHidden = wholeSide ? y <= wholeTo : hiddenReach[y] < otherReach[y] * WHOLE_HIDDEN_REACH;
    for (let x = 0; x < width; x++) {
      if ((x < axis) !== hiddenIsLeft) continue;
      // (A row hidden whole is all taken from the mirror, what's left there between strands too: no slivers)
      if (!wholeHidden && (opaque(x, y) || (hiddenIsLeft ? x < edge : x > edge))) continue;
      const mirror = mirrorOf(x);
      if (mirror === x || !opaque(mirror, y)) continue;
      hidden[y * width + x] = 1;
      any = true;
    }
  }
  if (!any) return fillBitesFromMirror(pixels, axis, top, bottom);
  const grown = withinDistance(hidden, width, height, Math.max(1, Math.round(width * HIDDEN_EDGE_GROWTH)));
  for (let y = top; y <= lastRow; y++) {
    for (let x = 0; x < width; x++) {
      if (!grown[y * width + x] || (x < axis) !== hiddenIsLeft) continue;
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

/** The average colour difference (0-255) between the pixels seen on both sides of the mirror line, top to
 * lastRow; 0 with none */
export function mirrorDifference({ width, data }: GarmentPixels, axis: number, top: number, lastRow: number) {
  let sum = 0, count = 0;
  for (let y = top; y <= lastRow; y++) {
    for (let x = 0; x < axis; x++) {
      const mirror = Math.round(2 * axis - x);
      if (mirror === x || mirror >= width) continue;
      const k = (y * width + x) * 4, m = (y * width + mirror) * 4;
      if (data[k + 3] < MIN_ALPHA || data[m + 3] < MIN_ALPHA) continue;
      sum += (Math.abs(data[k] - data[m]) + Math.abs(data[k + 1] - data[m + 1]) + Math.abs(data[k + 2] - data[m + 2])) / 3;
      count++;
    }
  }
  return count ? sum / count : 0;
}

/** Skin-coloured (YCbCr's usual range for skin, any shade) */
function skinLike(r: number, g: number, b: number) {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cr = 128 + 0.713 * (r - y), cb = 128 + 0.564 * (b - y);
  return y > 60 && cr >= 135 && cr <= 175 && cb >= 95 && cb <= 130;
}
/** Below this share of the garment skin-coloured, its skin-coloured pixels are skin left in it, not its fabric
 * (a beige or nude garment is mostly skin-coloured) */
const MOST_SKIN_SHARE = 0.1;

/** Skin left in a garment (fingers resting on it, a neck at its edge) made transparent, so it's filled in from
 * the fabric round it. Nothing for a garment that's itself skin-coloured. Returns how many pixels. */
function clearSkin({ width, height, data }: GarmentPixels): number {
  let garment = 0;
  const skin: number[] = [];
  for (let i = 0; i < width * height; i++) {
    const k = i * 4;
    if (data[k + 3] < MIN_ALPHA) continue;
    garment++;
    if (skinLike(data[k], data[k + 1], data[k + 2])) skin.push(i);
  }
  if (!skin.length || skin.length > garment * MOST_SKIN_SHARE) return 0;
  const hole = new Uint8Array(width * height);
  for (const i of skin) hole[i] = 1;
  // (Coloured from the fabric round it; where there's none near, a bit of skin at the garment's edge, cleared)
  const filled = fillFromAround(data, width, height, hole, (i) => data[i * 4 + 3] >= MIN_ALPHA);
  return filled;
}

/** Share of the garment's height, from the top, whose shape a lopsided garment takes from its other side */
const SHOULDER_BAND = 0.2;

/** A lopsided garment (its sides' colours unlike: a print on one side, a saree's pallu) with a shoulder hidden, by
 * a hand on it or hair over it: the shoulders' rows filled out to the other side's shape where it's missing, not
 * over what's there, coloured from its own fabric around (not the other side's print). Only rows where that side
 * has some garment (a one-shoulder neckline's bare side stays bare). Returns how many pixels. */
function fillShouldersByShape({ width, height, data }: GarmentPixels, axis: number, top: number, bottom: number): number {
  const last = Math.round(top + (bottom - top) * SHOULDER_BAND);
  const opaque = (x: number, y: number) => x >= 0 && x < width && data[(y * width + x) * 4 + 3] >= MIN_ALPHA;
  // (How far out from the middle each side reaches in a row)
  const reachIn = (y: number, side: number) => {
    let most = -1;
    for (let x = 0; x < width; x++) if (opaque(x, y) && (x < axis ? -1 : 1) === side) most = Math.max(most, Math.abs(x - axis));
    return most;
  };
  // A side filled out no further than a slope from where it starts at its top to how far it reaches just below
  // the band: a shoulder's slope (a saree's shoulder under hair, not jutting out square to the blouse sleeve's
  // width on its other side)
  const slopeCap = (side: number) => {
    let first = -1, firstReach = 0;
    for (let y = top; y <= last && first < 0; y++) {
      const reach = reachIn(y, side);
      if (reach >= 0) { first = y; firstReach = reach; }
    }
    let below = -1;
    for (let y = last + 1; y <= Math.min(bottom, last + 3); y++) below = Math.max(below, reachIn(y, side));
    return (y: number) => {
      if (first < 0 || below < 0) return Infinity;
      const t = Math.max(0, Math.min(1, (y - first) / Math.max(1, last + 1 - first)));
      return firstReach + (below - firstReach) * t;
    };
  };
  const capLeft = slopeCap(-1), capRight = slopeCap(1);
  const hole = new Uint8Array(width * height);
  let count = 0;
  for (let y = top; y <= last; y++) {
    let leftHas = false, rightHas = false;
    for (let x = 0; x < width; x++) {
      if (!opaque(x, y)) continue;
      if (x < axis) leftHas = true;
      else rightHas = true;
    }
    for (let x = 0; x < width; x++) {
      const mirror = Math.round(2 * axis - x);
      if (mirror === x || opaque(x, y) || !opaque(mirror, y)) continue;
      if (!(x < axis ? leftHas : rightHas) || Math.abs(x - axis) > (x < axis ? capLeft : capRight)(y)) continue;
      hole[y * width + x] = 1;
      count++;
    }
  }
  if (!count) return 0;
  return fillFromAround(data, width, height, hole, (i) => data[i * 4 + 3] >= MIN_ALPHA);
}

/** A hole filled from its surroundings reaches at most this share of the garment's width and height from the
 * garment around it, on both sides across and both up and down (a gap under an arm runs further) */
const MOST_HOLE_REACH = 0.25;

/** Fills small holes in a garment (a hand that was resting on it): pixels with garment close on both sides across
 * and both up and down, coloured in from the garment around them, the outermost first. Returns how many. */
export function fillEnclosedHoles({ width, height, data }: GarmentPixels, top: number, bottom: number): number {
  let left = width, right = -1;
  for (let y = top; y <= bottom; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < MIN_ALPHA) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  if (right < left) return 0;
  const across = Math.max(2, Math.round((right - left + 1) * MOST_HOLE_REACH));
  const down = Math.max(2, Math.round((bottom - top + 1) * MOST_HOLE_REACH));
  const opaque = (x: number, y: number) => data[(y * width + x) * 4 + 3] >= MIN_ALPHA;
  const seen = (x: number, y: number, dx: number, dy: number, most: number) => {
    for (let step = 1; step <= most; step++) {
      const nx = x + dx * step, ny = y + dy * step;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) return false;
      if (opaque(nx, ny)) return true;
    }
    return false;
  };
  const hole = new Uint8Array(width * height);
  let count = 0;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (opaque(x, y)) continue;
      if (seen(x, y, -1, 0, across) && seen(x, y, 1, 0, across) && seen(x, y, 0, -1, down) && seen(x, y, 0, 1, down)) {
        hole[y * width + x] = 1;
        count++;
      }
    }
  }
  if (!count) return 0;
  // Coloured in from the garment around it, from the edge inward
  return fillFromAround(data, width, height, hole, (i) => data[i * 4 + 3] >= MIN_ALPHA);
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
