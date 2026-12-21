/**
 * Replacing a colour in an image's pixels: the colour picked (and those near it), or every shade of it, each
 * shade becoming the same shade of the new colour (dark green to dark blue, light green to light blue).
 */

export type Rgb = { r: number; g: number; b: number };
type Hsl = { h: number; s: number; l: number };

/** Colours with metal's look, offered beside the colour picker */
export const METALLIC_COLORS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: "Gold", hex: "#d4af37" },
  { name: "Silver", hex: "#c0c0c0" },
  { name: "Rose gold", hex: "#b76e79" },
  { name: "Copper", hex: "#b87333" },
  { name: "Bronze", hex: "#cd7f32" },
  { name: "Platinum", hex: "#e5e4e2" },
];

/** A colour with less saturation than this has no hue to speak of: a grey, white or black */
const GREY_MOST = 0.12;
/** A pale shade of a colour, though (its hue near the colour's, with at least this much saturation), is still one of
 * its shades: the pale rim where a colour meets white motifs */
const PALE_LEAST = 0.05;
/** Shades of a colour: hues within this many degrees of its own at least (more with a threshold over 50): a
 * colour's darker and lighter shades drift in hue (a maroon's shadows browner) */
const HUE_REACH = 30;

export function hexToRgb(hex: string): Rgb | null {
  let h = hex.trim().replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

function toHsl(r: number, g: number, b: number): Hsl {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: Math.min(1, s), l };
}

function fromHsl({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/** A share moved the way from is moved to to: 0 and 1 stay put, from goes to to, between them in proportion */
function remap(value: number, from: number, to: number) {
  if (value <= from) return from <= 0 ? to : (value / from) * to;
  return from >= 1 ? to : to + ((value - from) / (1 - from)) * (1 - to);
}

/** The lightest a new shade goes (unless the new colour is lighter): a white highlight becomes the new colour's
 * palest shade (pale gold on gold), not white */
const LIGHT_MOST = 0.92;
/** With only the part clicked: the change spreads to a neighbouring pixel only if it is no further than this (RGB
 * distance) from the pixel it spreads from, so it stops at an edge (the line round a stone) */
const EDGE_STEP = 40;

/**
 * The picked colour replaced in pixels (RGBA, changed in place); returns how many changed. threshold: 0 to 100,
 * how far from the picked colour counts. With shades, every shade of the picked colour (its hue, any lightness)
 * is replaced, each by the same shade of the new colour: its lightness and saturation moved as the picked
 * colour's are; see-through pixels are left alone. With part (the picture's width, and where it was clicked),
 * only the part clicked changes: the matching pixels joined to it, not across an edge.
 */
export function replaceColor(
  data: Uint8ClampedArray, picked: Rgb, target: Rgb, threshold: number, shades: boolean,
  part?: { width: number; x: number; y: number },
): number {
  const clicked = toHsl(picked.r, picked.g, picked.b), to = toHsl(target.r, target.g, target.b);
  // (The shades are measured from the colour changing's middle shade, once its pixels are found: that becomes the
  // new colour, darker and lighter ones darker and lighter of it, whichever shade was clicked)
  const from = { ...clicked };
  const grey = clicked.s < GREY_MOST, hueReach = HUE_REACH * Math.max(1, threshold / 50);
  const near = (threshold / 100) * Math.sqrt(255 * 255 * 3), nearSq = near * near;
  const top = Math.max(LIGHT_MOST, to.l);
  const matches = (i: number) => {
    if (data[i + 3] === 0) return false;
    if (!shades) {
      const dr = data[i] - picked.r, dg = data[i + 1] - picked.g, db = data[i + 2] - picked.b;
      return dr * dr + dg * dg + db * db <= nearSq;
    }
    // (A shade of it: a grey for a grey; else its hue near enough, with some colour to it)
    const pixel = toHsl(data[i], data[i + 1], data[i + 2]);
    if (grey) return pixel.s < GREY_MOST;
    return pixel.s >= PALE_LEAST && Math.abs(((pixel.h - clicked.h + 540) % 360) - 180) <= hueReach;
  };
  const change = (i: number) => {
    if (!shades) { data[i] = target.r; data[i + 1] = target.g; data[i + 2] = target.b; return; }
    const pixel = toHsl(data[i], data[i + 1], data[i + 2]);
    const l = pixel.l <= from.l ? remap(pixel.l, from.l, to.l) : from.l >= 1 ? to.l : to.l + ((pixel.l - from.l) / (1 - from.l)) * (top - to.l);
    const shade = fromHsl({
      h: to.h,
      // (To a grey (silver, platinum): its own little colour, never more; a grey's hue is red's, so any more
      // would come out red)
      s: grey || to.s < GREY_MOST ? to.s : Math.max(0, Math.min(1, remap(pixel.s, from.s, to.s))),
      l: Math.max(0, Math.min(1, l)),
    });
    data[i] = shade.r; data[i + 1] = shade.g; data[i + 2] = shade.b;
  };
  const count = data.length / 4;
  let found: number[] = [];
  if (!part) {
    for (let k = 0; k < count; k++) if (matches(k * 4)) found.push(k);
  } else found = joined(part);
  if (shades && found.length) {
    let l = 0, sat = 0;
    for (const k of found) { const pixel = toHsl(data[k * 4], data[k * 4 + 1], data[k * 4 + 2]); l += pixel.l; sat += pixel.s; }
    from.l = l / found.length;
    from.s = grey ? clicked.s : sat / found.length;
  }
  for (const k of found) change(k * 4);
  return found.length;

  // (Only the part clicked: the matching pixels joined to it)
  function joined(part: { width: number; x: number; y: number }) {
  const w = part.width, start = Math.round(part.y) * w + Math.round(part.x);
  if (start < 0 || start >= count || !matches(start * 4)) return [];
  const seen = new Uint8Array(count), queue = [start];
  seen[start] = 1;
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q], x = k % w;
    for (const n of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) {
      if (n < 0 || n >= count || seen[n]) continue;
      const dr = data[n * 4] - data[k * 4], dg = data[n * 4 + 1] - data[k * 4 + 1], db = data[n * 4 + 2] - data[k * 4 + 2];
      if (dr * dr + dg * dg + db * db > EDGE_STEP * EDGE_STEP || !matches(n * 4)) continue;
      seen[n] = 1;
      queue.push(n);
    }
  }
  return queue;
  }
}

/** A gap is a see-through hole closed in by the shape all round, no bigger than this share of the picture: a speck
 * or hole the cut-out left, not the open space round the shape or a ring's opening */
const HOLE_MOST = 0.01;
/** Rounds of evening out a filled gap: each of its pixels made the mean of its neighbours, over and over */
const GAP_ROUNDS = 60;

/** See-through: less than half covered */
const seeThrough = (data: Uint8ClampedArray, k: number) => data[k * 4 + 3] < 128;

/**
 * The gaps in a cut-out shape (see-through holes closed in by it, not touching the picture's edge, and small):
 * 1 for each pixel of one. With at, only the gap there (null if that isn't one).
 */
export function findGaps(data: Uint8ClampedArray, width: number, height: number, at?: { x: number; y: number }): Uint8Array | null {
  const count = width * height, most = Math.max(1, Math.round(count * HOLE_MOST));
  const seen = new Uint8Array(count), gaps = new Uint8Array(count);
  const hole = (start: number) => {
    // (The see-through pixels joined to start; a hole if it neither reaches the edge nor grows too big)
    const queue = [start];
    seen[start] = 1;
    let open = false;
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q], x = k % width, y = (k - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) open = true;
      for (const n of [k - width, k + width, x > 0 ? k - 1 : -1, x < width - 1 ? k + 1 : -1]) {
        if (n < 0 || n >= count || seen[n] || !seeThrough(data, n)) continue;
        seen[n] = 1;
        queue.push(n);
      }
    }
    return open || queue.length > most ? null : queue;
  };
  if (at) {
    const start = Math.round(at.y) * width + Math.round(at.x);
    if (start < 0 || start >= count || !seeThrough(data, start)) return null;
    const one = hole(start);
    if (!one) return null;
    for (const k of one) gaps[k] = 1;
    return gaps;
  }
  for (let k = 0; k < count; k++) {
    if (seen[k] || !seeThrough(data, k)) continue;
    const one = hole(k);
    if (one) for (const n of one) gaps[n] = 1;
  }
  return gaps;
}

/**
 * Gaps filled (pixels changed in place): in the colour given, or, without one, blended from the shape's own
 * colours round them (never the see-through ones), shading and all. Returns how many pixels were filled.
 */
export function fillGaps(data: Uint8ClampedArray, width: number, height: number, gaps: Uint8Array, colour: Rgb | null): number {
  let filled = 0;
  const solid = (k: number) => !gaps[k] && !seeThrough(data, k);
  const holes: number[] = [];
  for (let k = 0; k < gaps.length; k++) if (gaps[k]) holes.push(k);
  if (colour) {
    for (const k of holes) {
      data.set([colour.r, colour.g, colour.b, 255], k * 4);
      filled++;
    }
    return filled;
  }
  // (A start: the nearest of the shape's own colours along its row, either side, blended)
  for (const k of holes) {
    const y = Math.floor(k / width), x = k % width;
    let l = x - 1, r = x + 1;
    while (l >= 0 && !solid(y * width + l)) l--;
    while (r < width && !solid(y * width + r)) r++;
    const a = l >= 0 ? y * width + l : r < width ? y * width + r : -1;
    const b = r < width ? y * width + r : a;
    const t = l >= 0 && r < width ? (x - l) / (r - l) : 0;
    if (a >= 0) for (let c = 0; c < 3; c++) data[k * 4 + c] = data[a * 4 + c] * (1 - t) + data[b * 4 + c] * t;
  }
  for (const k of holes) { data[k * 4 + 3] = 255; filled++; }
  // (Then evened out from the shape's colours and the gap's own, never see-through ones)
  for (let round = 0; round < GAP_ROUNDS; round++) {
    for (const k of holes) {
      const x = k % width;
      let r = 0, g = 0, b = 0, n = 0;
      for (const m of [k - width, k + width, x > 0 ? k - 1 : -1, x < width - 1 ? k + 1 : -1]) {
        if (m < 0 || m >= gaps.length || (!gaps[m] && seeThrough(data, m))) continue;
        r += data[m * 4]; g += data[m * 4 + 1]; b += data[m * 4 + 2]; n++;
      }
      if (n) { data[k * 4] = r / n; data[k * 4 + 1] = g / n; data[k * 4 + 2] = b / n; }
    }
  }
  return filled;
}
