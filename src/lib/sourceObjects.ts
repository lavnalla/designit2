// The separate objects in a Source picture, each cut out on its own (see-through round it), to be put on the
// workspace one at a time. Runs in the browser.
//
// - A picture of things on a plain background (a template, a product photo: a T-shirt, a necklace, a pair of
//   earrings): each separate thing on the background is an object (each earring of a pair its own). The
//   background is the colour round the picture's edges, and what's like it reaching in from there.
// - A photo of things on a surface that isn't plain (jewelry on a display bust): what stands out from the
//   surface by its texture (sparkling stones, metalwork, patterns against smooth suede or a wall).
// - A photo of a person (a face or skin found by the body parser the photo try-on uses): the clothing model
//   (garmentSegmenter) finds each garment and accessory (a dress, a top, pants, shoes, a bag ...), its parts
//   (sleeves, collar, pockets ...) kept with it.
//
// Clothing a person wears is named by the clothing model (Dress, Shoe, Bag ...); anything else is Item 1, 2 ...
// Things on a plain background are found at once, with no model; in a photo the texture's answer comes at once
// too, while the models (loaded the first time they're needed) check for a person and their clothing.

import { fillFromAround } from "./fillFromAround";
import { lowMemoryDevice, parseFashionClasses, preloadFashionModel } from "./garmentSegmenter";
import { parsePersonPhoto, releasePersonParser, skinSharesOf } from "./photoTryOnParsing";
import { samShapes } from "./samSegmenter";

export type SourceObject = {
  id: string;
  label: string;
  // The clothing model's class for it (0 when it couldn't tell)
  classId: number;
  // Found by the jewellery pass: jewellery (worn as a necklace or earrings, not a garment)
  jewellery?: boolean;
  // The object cut out, a PNG data URL
  imageDataUrl: string;
  // Where it is in the picture (its own pixels)
  bounds: { x: number; y: number; width: number; height: number };
  pixelCount: number;
};

// The picture is looked at no bigger than this (px, its longer side); cut-outs are taken from it full size
const WORK_SIDE = 768;
// ... and a cut-out is no bigger than this (px, its longer side)
const CUTOUT_SIDE = 1200;
// A pixel is the background if its colour is within this (0-255, each channel's difference added) of the
// background's colour
const BACKGROUND_TOLERANCE = 60;
// A picture is of things on a plain background if this much of its edge is close to one colour (within
// EDGE_TOLERANCE: the edge of a white backdrop, not a photo's wall and table; a garment reaching the edge is
// fine) and at least PLAIN_SHARE of the picture is that background
const PLAIN_EDGE = 0.6;
const EDGE_TOLERANCE = 36;
const PLAIN_SHARE = 0.15;
// Background enclosed by an object (the space inside a ring or a hoop) is background too if it's this big
// (fraction of the picture)
const ENCLOSED_BACKGROUND = 0.0008;
// Parts of one thing this close (fraction of the picture's longer side) are one object (a chain and its
// pendant, beads on a string)
const JOIN_GAP = 0.012;
// Found by texture in this many pieces or more, it's more likely a patterned garment broken up than that
// many things
const TEXTURE_PIECES = 3;
// A photo has a person in it if at least this much of it is face, or this much other skin (hands, arms, a neck:
// a photo of a top cropped below the face; a display bust's suede is taken for a little skin, about 2%) (looked
// for in a copy this big, px on its longer side)
const PERSON_FACE = 0.002;
const PERSON_SKIN = 0.04;
const PERSON_SIDE = 384;
// ... but with no face, skin that's under PERSON_HAND of the picture, nearly all (PERSON_HAND_ONE of it) one
// piece reaching in from its edge, is a hand holding something up (earrings held up beside a necklace on a
// bust), not a person
const PERSON_HAND = 0.12;
const PERSON_HAND_ONE = 0.8;
const BODY_SKIN = 2;
// A face is one if the pose finds its nose and eyes (its landmarks), each at least this sure
const POSE_NOSE = 0;
const POSE_LEFT_EYE = 2;
const POSE_RIGHT_EYE = 5;
const FACE_SEEN = 0.5;
// A garment less than this fraction of the size of a garment it touches is part of that one (the model unsure
// what it was)
const GARMENT_MERGE = 0.4;
// The smallest object kept (fraction of the picture)
const MIN_OBJECT = 0.002;
// A thing on a plain background that's a photo of its own (a screenshot of a shop's page: the product photo on
// the white page, with the status bar and address bar): at least INSET_MIN of the picture, filling at least
// INSET_FILL of the box round it (a garment on white about two thirds of it). It's looked at as a photo on its
// own, unless what's found in it is about all of it (INSET_WHOLE: a square scarf, a framed print)
const INSET_MIN = 0.15;
const INSET_FILL = 0.92;
const INSET_WHOLE = 0.85;
// Where something crossed in front of a dress or skirt in the photo (the wearer's arm, a hand), the garment has a
// narrow gap across it: one no wider than this (a share of the picture's longer side), and not in the middle of
// the garment (more than GAP_OFF_MIDDLE of its width from its middle: a halter's or a V neck's opening is in the
// middle), is filled in, with the fabric's colour from either side of it
const GAP_FILL = 0.05;
const GAP_OFF_MIDDLE = 0.2;
// Dresses and skirts (the clothing model's classes)
const GAP_FILL_CLASSES = new Set([9, 11]);
// A photo with no person whose texture's answer has an object at least this big (fraction of the picture) is
// checked with the clothing model: a garment on its own (a blouse on a hanger). The object is that garment if
// at least GARMENT_MATCH of each is the other (not a necklace on a display bust the model calls a top) ...
const GARMENT_ALONE = 0.15;
// ... and it's a garment, not jewellery on a display, if less than this of it is detail (a printed blouse about
// half; necklaces on a bust nearly all)
const GARMENT_DETAIL = 0.75;
const GARMENT_MATCH = 0.6;
// ... and then is only what's within this far of the garment (fraction of the picture's longer side; the
// model's outline is soft), with anything thinner than twice GARMENT_THIN still on it (a hanger's bar and
// hooks, loose strings) taken off
const GARMENT_REACH = 0.01;
const GARMENT_THIN = 0.015;
// With no plain background and no clothing: how busy the picture is, measured over this far (fraction of the
// picture's longer side); the busy parts filled in and rounded off over this far
const TEXTURE_WINDOW = 0.006;
const TEXTURE_CLOSE = 0.01;
// ... an object there is at least this much of the picture, and runs along no more than this much of its edge
const TEXTURE_MIN_OBJECT = 0.02;
const TEXTURE_EDGE_TOUCH = 0.05;
// ... and fills at least this much of the box round it
const TEXTURE_SOLID = 0.08;
// ... the surface it's on is this many colours, and a pixel inside it is the surface showing through if it's
// within this distance (0-255 RGB) of one of them and smooth (its brightness varying less than this)
const SURFACE_COLOURS = 6;
const SURFACE_COLOUR_DISTANCE = 24;
const SURFACE_SMOOTH = 10;
// ... and what's left of it smaller than this (fraction of the picture) is dropped
const TEXTURE_SPECK = 0.0005;

// The clothing model's classes (sayeed99/segformer-b3-fashion)
const CLASS_NAMES = [
  "",
  "Shirt",
  "Top",
  "Sweater",
  "Cardigan",
  "Jacket",
  "Vest",
  "Pants",
  "Shorts",
  "Skirt",
  "Coat",
  "Dress",
  "Jumpsuit",
  "Cape",
  "Glasses",
  "Hat",
  "Headband",
  "Tie",
  "Glove",
  "Watch",
  "Belt",
  "Leg warmer",
  "Tights",
  "Sock",
  "Shoe",
  "Bag",
  "Scarf",
  "Umbrella",
  "Hood",
  "Collar",
  "Lapel",
  "Epaulette",
  "Sleeve",
  "Pocket",
  "Neckline",
  "Buckle",
  "Zipper",
  "Applique",
  "Bead",
  "Bow",
  "Flower",
  "Fringe",
  "Ribbon",
  "Rivet",
  "Ruffle",
  "Sequin",
  "Tassel",
];
// Whole things (1-27); the rest (28-46) are parts of a garment, kept with the garment they're on
const LAST_WHOLE_CLASS = 27;
// Garments (1-13): all of one in a photo is one object, even where an arm or a bag splits it
const LAST_GARMENT_CLASS = 13;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the picture"));
    img.src = src;
  });
}

// The connected parts of a mask (touching across corners too): a label for each pixel (0 none, 1, 2 ...) and
// how many there are
function labelParts(mask: Uint8Array, w: number, h: number): { labels: Int32Array; count: number } {
  const labels = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  let count = 0;
  for (let start = 0; start < w * h; start += 1) {
    if (!mask[start] || labels[start]) continue;
    count += 1;
    labels[start] = count;
    let end = 0;
    queue[end++] = start;
    for (let at = 0; at < end; at += 1) {
      const p = queue[at];
      const x = p % w;
      const y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const q = ny * w + nx;
          if (mask[q] && !labels[q]) {
            labels[q] = count;
            queue[end++] = q;
          }
        }
      }
    }
  }
  return { labels, count };
}

// The mask grown by r pixels each way (a square)
function grow(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const across = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    let last = -Infinity;
    for (let x = 0; x < w; x += 1) {
      if (mask[y * w + x]) last = x;
      if (x - last <= r) across[y * w + x] = 1;
    }
    last = Infinity;
    for (let x = w - 1; x >= 0; x -= 1) {
      if (mask[y * w + x]) last = x;
      if (last - x <= r) across[y * w + x] = 1;
    }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x += 1) {
    let last = -Infinity;
    for (let y = 0; y < h; y += 1) {
      if (across[y * w + x]) last = y;
      if (y - last <= r) out[y * w + x] = 1;
    }
    last = Infinity;
    for (let y = h - 1; y >= 0; y -= 1) {
      if (across[y * w + x]) last = y;
      if (last - y <= r) out[y * w + x] = 1;
    }
  }
  return out;
}

// Where the background is, if the picture is of things on a plain background (null if it isn't)
function plainBackground(data: Uint8ClampedArray, w: number, h: number): Uint8Array | null {
  const n = w * h;
  const edge: number[] = [];
  for (let x = 0; x < w; x += 1) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y += 1) edge.push(y * w, y * w + w - 1);
  // The background's colour: the middle of the edge's (see-through edge pixels count as background anyway)
  const opaque = edge.filter((p) => data[p * 4 + 3] >= 16);
  const middle = (c: number) => {
    const values = opaque.map((p) => data[p * 4 + c]).sort((a, b) => a - b);
    return values.length ? values[values.length >> 1] : 255;
  };
  const bg = [middle(0), middle(1), middle(2)];
  const like = (p: number) =>
    data[p * 4 + 3] < 16 ||
    Math.abs(data[p * 4] - bg[0]) + Math.abs(data[p * 4 + 1] - bg[1]) + Math.abs(data[p * 4 + 2] - bg[2]) <=
      BACKGROUND_TOLERANCE;
  let edgeLike = 0;
  for (const p of edge) {
    const near =
      data[p * 4 + 3] < 16 ||
      Math.abs(data[p * 4] - bg[0]) + Math.abs(data[p * 4 + 1] - bg[1]) + Math.abs(data[p * 4 + 2] - bg[2]) <=
        EDGE_TOLERANCE;
    if (near) edgeLike += 1;
  }
  if (edgeLike < edge.length * PLAIN_EDGE) return null;

  // What's like it, reaching in from the edge
  const background = new Uint8Array(n);
  const queue = new Int32Array(n);
  let end = 0;
  for (const p of edge) {
    if (!background[p] && like(p)) {
      background[p] = 1;
      queue[end++] = p;
    }
  }
  for (let at = 0; at < end; at += 1) {
    const p = queue[at];
    const x = p % w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1]) {
      if (q >= 0 && !background[q] && like(q)) {
        background[q] = 1;
        queue[end++] = q;
      }
    }
  }
  // ... and big enough patches of it inside things (the space inside a hoop)
  const inside = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) if (!background[p] && like(p)) inside[p] = 1;
  const { labels, count } = labelParts(inside, w, h);
  const sizes = new Int32Array(count + 1);
  for (let p = 0; p < n; p += 1) sizes[labels[p]] += 1;
  for (let p = 0; p < n; p += 1) if (labels[p] && sizes[labels[p]] >= n * ENCLOSED_BACKGROUND) background[p] = 1;

  let share = 0;
  for (let p = 0; p < n; p += 1) share += background[p];
  return share >= n * PLAIN_SHARE ? background : null;
}

// The objects on a plain background: each separate thing, its parts that nearly touch joined
function objectsOnPlainBackground(background: Uint8Array, w: number, h: number): Uint8Array[] {
  const n = w * h;
  const thing = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) thing[p] = background[p] ? 0 : 1;
  const joined = grow(thing, w, h, Math.max(1, Math.round(Math.max(w, h) * JOIN_GAP)));
  const { labels, count } = labelParts(joined, w, h);
  const masks: Uint8Array[] = [];
  for (let k = 1; k <= count; k += 1) masks.push(new Uint8Array(n));
  for (let p = 0; p < n; p += 1) if (thing[p] && labels[p]) masks[labels[p] - 1][p] = 1;
  return masks;
}

// The box of the largest thing on a plain background, if it's a photo of its own (see INSET_...), else null
function photoInset(masks: Uint8Array[], w: number, h: number): { x: number; y: number; width: number; height: number } | null {
  let best: { x: number; y: number; width: number; height: number } | null = null;
  let bestSize = 0;
  for (const mask of masks) {
    const box = { minX: w, minY: h, maxX: -1, maxY: -1 };
    let size = 0;
    for (let p = 0; p < w * h; p += 1) {
      if (!mask[p]) continue;
      size += 1;
      const x = p % w;
      const y = (p - x) / w;
      if (x < box.minX) box.minX = x;
      if (x > box.maxX) box.maxX = x;
      if (y < box.minY) box.minY = y;
      if (y > box.maxY) box.maxY = y;
    }
    if (size <= bestSize) continue;
    bestSize = size;
    const width = box.maxX - box.minX + 1;
    const height = box.maxY - box.minY + 1;
    best = size >= w * h * INSET_MIN && size >= width * height * INSET_FILL ? { x: box.minX, y: box.minY, width, height } : null;
  }
  return best;
}

// The mask shrunk by r pixels each way (a square)
function shrink(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const inverse = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p += 1) inverse[p] = mask[p] ? 0 : 1;
  const grown = grow(inverse, w, h, r);
  for (let p = 0; p < w * h; p += 1) inverse[p] = grown[p] ? 0 : 1;
  return inverse;
}

// How much the brightness varies within r pixels each way (its standard deviation), for every pixel
function localSpread(lum: Float32Array, w: number, h: number, r: number): Float32Array {
  const sum = new Float64Array((w + 1) * (h + 1));
  const sumSq = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let row = 0;
    let rowSq = 0;
    for (let x = 0; x < w; x += 1) {
      const v = lum[y * w + x];
      row += v;
      rowSq += v * v;
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
      sumSq[(y + 1) * (w + 1) + x + 1] = sumSq[y * (w + 1) + x + 1] + rowSq;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const count = (y1 - y0) * (x1 - x0);
      const at = (yy: number, xx: number) => yy * (w + 1) + xx;
      const s = sum[at(y1, x1)] - sum[at(y0, x1)] - sum[at(y1, x0)] + sum[at(y0, x0)];
      const sq = sumSq[at(y1, x1)] - sumSq[at(y0, x1)] - sumSq[at(y1, x0)] + sumSq[at(y0, x0)];
      const mean = s / count;
      out[y * w + x] = Math.sqrt(Math.max(0, sq / count - mean * mean));
    }
  }
  return out;
}

// The value splitting a set of values best into a low and a high group (Otsu's method)
function splitPoint(values: Float32Array): number {
  let top = 0;
  for (const v of values) if (v > top) top = v;
  const bins = 128;
  const hist = new Float64Array(bins);
  for (const v of values) hist[Math.min(bins - 1, Math.floor((v / (top || 1)) * bins))] += 1;
  let total = 0;
  let totalSum = 0;
  for (let i = 0; i < bins; i += 1) {
    total += hist[i];
    totalSum += i * hist[i];
  }
  let below = 0;
  let belowSum = 0;
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < bins; i += 1) {
    below += hist[i];
    belowSum += i * hist[i];
    const above = total - below;
    if (!below || !above) continue;
    const diff = belowSum / below - (totalSum - belowSum) / above;
    const score = below * above * diff * diff;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return ((best + 1) / bins) * (top || 1);
}

// The objects in a photo with no plain background and no clothing (jewelry on a display bust, things on a
// textured surface): where the picture is busy (sparkling stones, metalwork, patterns) against the smooth
// surface round it, filled in and rounded off; then, inside that, what's the colour of the surface and smooth
// taken out again (the suede showing between a necklace's drops). What runs along the picture's edges (hair, a
// wall, the display itself) isn't an object.
function objectsByTexture(data: Uint8ClampedArray, w: number, h: number): Uint8Array[] {
  const n = w * h;
  const lum = new Float32Array(n);
  for (let p = 0; p < n; p += 1) {
    lum[p] = 0.2126 * data[p * 4] + 0.7152 * data[p * 4 + 1] + 0.0722 * data[p * 4 + 2];
  }
  const side = Math.max(w, h);
  const spread = localSpread(lum, w, h, Math.max(1, Math.round(side * TEXTURE_WINDOW)));
  const cut = splitPoint(spread);
  let busy: Uint8Array = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) if (spread[p] > cut) busy[p] = 1;
  // Filled in and rounded off
  const r = Math.max(2, Math.round(side * TEXTURE_CLOSE));
  busy = shrink(grow(busy, w, h, r), w, h, r);
  const outside = new Uint8Array(n);
  {
    const queue = new Int32Array(n);
    let end = 0;
    const visit = (p: number) => {
      if (!busy[p] && !outside[p]) {
        outside[p] = 1;
        queue[end++] = p;
      }
    };
    for (let x = 0; x < w; x += 1) {
      visit(x);
      visit((h - 1) * w + x);
    }
    for (let y = 0; y < h; y += 1) {
      visit(y * w);
      visit(y * w + w - 1);
    }
    for (let at = 0; at < end; at += 1) {
      const p = queue[at];
      const x = p % w;
      if (x > 0) visit(p - 1);
      if (x < w - 1) visit(p + 1);
      if (p >= w) visit(p - w);
      if (p < n - w) visit(p + w);
    }
  }
  let region: Uint8Array = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) region[p] = outside[p] ? 0 : 1;
  const half = Math.max(1, r >> 1);
  region = grow(shrink(region, w, h, half), w, h, half);

  // Big enough parts, not running along the picture's edges, and solid (not just the outline of something
  // smooth)
  const { labels, count } = labelParts(region, w, h);
  const size = new Int32Array(count + 1);
  const onEdge = new Int32Array(count + 1);
  const left = new Int32Array(count + 1).fill(w);
  const right = new Int32Array(count + 1).fill(-1);
  const top = new Int32Array(count + 1).fill(h);
  const bottom = new Int32Array(count + 1).fill(-1);
  for (let p = 0; p < n; p += 1) {
    const k = labels[p];
    if (!k) continue;
    size[k] += 1;
    const x = p % w;
    const y = (p - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) onEdge[k] += 1;
    if (x < left[k]) left[k] = x;
    if (x > right[k]) right[k] = x;
    if (y < top[k]) top[k] = y;
    if (y > bottom[k]) bottom[k] = y;
  }
  const perimeter = 2 * (w + h);
  const kept = new Uint8Array(count + 1);
  for (let k = 1; k <= count; k += 1) {
    const boxArea = (right[k] - left[k] + 1) * (bottom[k] - top[k] + 1);
    kept[k] =
      size[k] >= n * TEXTURE_MIN_OBJECT &&
      onEdge[k] <= perimeter * TEXTURE_EDGE_TOUCH &&
      size[k] >= boxArea * TEXTURE_SOLID
        ? 1
        : 0;
  }
  const keep = new Uint8Array(n);
  let any = false;
  for (let p = 0; p < n; p += 1) {
    if (kept[labels[p]]) {
      keep[p] = 1;
      any = true;
    }
  }
  if (!any) return [];

  // The surface's colours (a few, from what's outside the objects), and inside them, what's those colours and
  // smooth is the surface showing through
  const samples: number[] = [];
  const step = Math.max(1, Math.floor((n - 1) / 20000));
  for (let p = 0; p < n; p += step) if (!keep[p]) samples.push(p);
  const centres: number[][] = [];
  for (let k = 0; k < SURFACE_COLOURS && samples.length; k += 1) {
    const p = samples[Math.floor(((k + 0.5) * samples.length) / SURFACE_COLOURS)];
    centres.push([data[p * 4], data[p * 4 + 1], data[p * 4 + 2]]);
  }
  for (let round = 0; round < 12; round += 1) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of samples) {
      let best = 0;
      let bestDist = Infinity;
      centres.forEach((c, k) => {
        const d = (data[p * 4] - c[0]) ** 2 + (data[p * 4 + 1] - c[1]) ** 2 + (data[p * 4 + 2] - c[2]) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = k;
        }
      });
      sums[best][0] += data[p * 4];
      sums[best][1] += data[p * 4 + 1];
      sums[best][2] += data[p * 4 + 2];
      sums[best][3] += 1;
    }
    sums.forEach((s, k) => {
      if (s[3]) centres[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
    });
  }
  const fine = localSpread(lum, w, h, 1);
  const limit = SURFACE_COLOUR_DISTANCE * SURFACE_COLOUR_DISTANCE;
  for (let p = 0; p < n; p += 1) {
    if (!keep[p] || fine[p] >= SURFACE_SMOOTH) continue;
    for (const c of centres) {
      const d = (data[p * 4] - c[0]) ** 2 + (data[p * 4 + 1] - c[1]) ** 2 + (data[p * 4 + 2] - c[2]) ** 2;
      if (d < limit) {
        keep[p] = 0;
        break;
      }
    }
  }
  // Specks left over dropped; parts that nearly touch are one object
  const pieces = labelParts(keep, w, h);
  const pieceSize = new Int32Array(pieces.count + 1);
  for (let p = 0; p < n; p += 1) pieceSize[pieces.labels[p]] += 1;
  for (let p = 0; p < n; p += 1) {
    if (keep[p] && pieceSize[pieces.labels[p]] < n * TEXTURE_SPECK) keep[p] = 0;
  }
  const surface = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) surface[p] = keep[p] ? 0 : 1;
  return objectsOnPlainBackground(surface, w, h);
}

// The objects in a photo, from the clothing model: each garment whole, each accessory (a shoe, a bag) on its
// own, a garment's parts (sleeves, collar ...) with the garment they're on
function objectsFromClothing(classes: Uint8Array, w: number, h: number): Array<{ mask: Uint8Array; classId: number }> {
  const n = w * h;
  const owner = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) if (classes[p] >= 1 && classes[p] <= LAST_WHOLE_CLASS) owner[p] = classes[p];
  // Each patch of parts goes with the whole thing most round it (dropped if it's on nothing)
  const parts = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) if (classes[p] > LAST_WHOLE_CLASS) parts[p] = 1;
  const { labels, count } = labelParts(parts, w, h);
  const ring = grow(parts, w, h, 2);
  const votes = new Map<number, Map<number, number>>();
  for (let p = 0; p < n; p += 1) {
    if (!ring[p] || !owner[p]) continue;
    // (Whose patch this ring pixel is round: a part pixel within 2 px)
    const x = p % w;
    const y = (p - x) / w;
    let patch = 0;
    for (let dy = -2; dy <= 2 && !patch; dy += 1) {
      for (let dx = -2; dx <= 2 && !patch; dx += 1) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) patch = labels[ny * w + nx];
      }
    }
    if (!patch) continue;
    const tally = votes.get(patch) ?? new Map<number, number>();
    tally.set(owner[p], (tally.get(owner[p]) ?? 0) + 1);
    votes.set(patch, tally);
  }
  const patchOwner = new Uint8Array(count + 1);
  for (const [patch, tally] of votes) {
    let best = 0;
    let most = 0;
    for (const [cls, v] of tally) {
      if (v > most) {
        most = v;
        best = cls;
      }
    }
    patchOwner[patch] = best;
  }
  for (let p = 0; p < n; p += 1) if (labels[p] && patchOwner[labels[p]]) owner[p] = patchOwner[labels[p]];

  // The garments; one the model wasn't sure of (patches of a long top called Top among the Dress) merged into
  // the bigger garment it touches most, if it's much smaller than it and worn on the same part of the body
  // (pants never into a dress)
  const isLegGarment = (cls: number) => cls >= 7 && cls <= 9;
  const garments: Array<{ mask: Uint8Array; classId: number; size: number }> = [];
  for (let cls = 1; cls <= LAST_GARMENT_CLASS; cls += 1) {
    const mask = new Uint8Array(n);
    let size = 0;
    for (let p = 0; p < n; p += 1) {
      if (owner[p] === cls) {
        mask[p] = 1;
        size += 1;
      }
    }
    if (size) garments.push({ mask, classId: cls, size });
  }
  garments.sort((a, b) => a.size - b.size);
  for (let i = 0; i < garments.length; i += 1) {
    const small = garments[i];
    const reach = grow(small.mask, w, h, 2);
    let into = -1;
    let mostContact = 0;
    for (let j = i + 1; j < garments.length; j += 1) {
      const big = garments[j];
      if (small.size >= big.size * GARMENT_MERGE || isLegGarment(small.classId) !== isLegGarment(big.classId)) continue;
      let contact = 0;
      for (let p = 0; p < n; p += 1) if (reach[p] && big.mask[p]) contact += 1;
      if (contact > mostContact) {
        mostContact = contact;
        into = j;
      }
    }
    if (into < 0) continue;
    const big = garments[into];
    for (let p = 0; p < n; p += 1) if (small.mask[p]) big.mask[p] = 1;
    big.size += small.size;
    small.size = 0;
  }
  const found: Array<{ mask: Uint8Array; classId: number }> = garments
    .filter((g) => g.size >= n * MIN_OBJECT)
    .map((g) => ({ mask: g.mask, classId: g.classId }));
  for (let cls = LAST_GARMENT_CLASS + 1; cls <= LAST_WHOLE_CLASS; cls += 1) {
    const mask = new Uint8Array(n);
    let any = 0;
    for (let p = 0; p < n; p += 1) {
      if (owner[p] === cls) {
        mask[p] = 1;
        any += 1;
      }
    }
    if (any < n * MIN_OBJECT) continue;
    // (An accessory: each one on its own, a pair of shoes as two)
    const pieces = labelParts(mask, w, h);
    for (let k = 1; k <= pieces.count; k += 1) {
      const piece = new Uint8Array(n);
      for (let p = 0; p < n; p += 1) if (pieces.labels[p] === k) piece[p] = 1;
      found.push({ mask: piece, classId: cls });
    }
  }
  return found;
}

// The texture's objects, those that are a garment on its own (as the clothing model sees it) trimmed to the
// garment: what's with it in the picture but isn't it, a hanger, taken off. null if none is a garment.
function garmentsAlone(
  byTexture: Array<{ mask: Uint8Array; classId: number }>,
  classes: Uint8Array,
  w: number,
  h: number,
): Array<{ mask: Uint8Array; classId: number }> | null {
  const n = w * h;
  const side = Math.max(w, h);
  const garments = objectsFromClothing(classes, w, h).filter((g) => g.classId <= LAST_GARMENT_CLASS);
  let changed = false;
  const found = byTexture.map(({ mask }) => {
    let size = 0;
    for (let p = 0; p < n; p += 1) size += mask[p];
    if (size < n * GARMENT_ALONE) return { mask, classId: 0 };
    for (const garment of garments) {
      let garmentSize = 0;
      let overlap = 0;
      for (let p = 0; p < n; p += 1) {
        garmentSize += garment.mask[p];
        if (mask[p] && garment.mask[p]) overlap += 1;
      }
      if (overlap < size * GARMENT_MATCH || overlap < garmentSize * GARMENT_MATCH) continue;
      // Near the garment ...
      const near = grow(garment.mask, w, h, Math.max(1, Math.round(side * GARMENT_REACH)));
      const trimmed = new Uint8Array(n);
      for (let p = 0; p < n; p += 1) if (mask[p] && near[p]) trimmed[p] = 1;
      // ... its thin parts off (what's left of it after shrinking, grown back) ...
      const r = Math.max(2, Math.round(side * GARMENT_THIN));
      const body = grow(shrink(trimmed, w, h, r), w, h, r);
      // ... and only its biggest piece
      const { labels, count } = labelParts(body, w, h);
      if (!count) continue;
      const sizes = new Int32Array(count + 1);
      for (let p = 0; p < n; p += 1) sizes[labels[p]] += 1;
      let biggest = 1;
      for (let k = 2; k <= count; k += 1) if (sizes[k] > sizes[biggest]) biggest = k;
      const main = new Uint8Array(n);
      for (let p = 0; p < n; p += 1) if (labels[p] === biggest) main[p] = 1;
      const edge = grow(main, w, h, 1);
      const result = new Uint8Array(n);
      for (let p = 0; p < n; p += 1) if (trimmed[p] && edge[p]) result[p] = 1;
      changed = true;
      return { mask: result, classId: garment.classId };
    }
    return { mask, classId: 0 };
  });
  return changed ? found : null;
}

// The object cut out of the full-size picture: its pixels where the mask is (the mask's edge softened by
// being scaled up), cropped to it
function cutOut(
  img: HTMLImageElement,
  mask: Uint8Array,
  w: number,
  h: number,
  box: { minX: number; minY: number; maxX: number; maxY: number },
  fill?: GapFill,
): { dataUrl: string; bounds: SourceObject["bounds"] } {
  const scale = img.naturalWidth / w;
  const pad = 1;
  const bx = Math.max(0, box.minX - pad);
  const by = Math.max(0, box.minY - pad);
  const bw = Math.min(w, box.maxX + pad + 1) - bx;
  const bh = Math.min(h, box.maxY + pad + 1) - by;
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = bw;
  maskCanvas.height = bh;
  const maskCtx = maskCanvas.getContext("2d");
  const maskImage = maskCtx?.createImageData(bw, bh);
  if (maskImage) {
    for (let y = 0; y < bh; y += 1) {
      for (let x = 0; x < bw; x += 1) {
        if (mask[(by + y) * w + bx + x]) maskImage.data[(y * bw + x) * 4 + 3] = 255;
      }
    }
    maskCtx?.putImageData(maskImage, 0, 0);
  }
  // In the full-size picture
  const sx = bx * scale;
  const sy = by * scale;
  const sw = bw * scale;
  const sh = bh * scale;
  const fit = Math.min(1, CUTOUT_SIDE / Math.max(sw, sh));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(sw * fit));
  out.height = Math.max(1, Math.round(sh * fit));
  const ctx = out.getContext("2d");
  if (ctx) {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, out.width, out.height);
    ctx.globalCompositeOperation = "destination-in";
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(maskCanvas, 0, 0, out.width, out.height);
    // (Gaps filled in: the fabric's colour over what crossed in front of it)
    if (fill) {
      const fillCanvas = document.createElement("canvas");
      fillCanvas.width = bw;
      fillCanvas.height = bh;
      const fillCtx = fillCanvas.getContext("2d");
      const fillImage = fillCtx?.createImageData(bw, bh);
      if (fillCtx && fillImage) {
        for (let y = 0; y < bh; y += 1) {
          for (let x = 0; x < bw; x += 1) {
            const p = (by + y) * w + bx + x;
            if (!fill.mask[p]) continue;
            fillImage.data.set(fill.colour.subarray(p * 4, p * 4 + 4), (y * bw + x) * 4);
          }
        }
        fillCtx.putImageData(fillImage, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.drawImage(fillCanvas, 0, 0, out.width, out.height);
      }
    }
  }
  return {
    dataUrl: out.toDataURL("image/png"),
    bounds: { x: Math.round(sx), y: Math.round(sy), width: Math.round(sw), height: Math.round(sh) },
  };
}

// A gap whose pixels are mostly (this share) as close as this to the background's colour shows the background
const GAP_BACKGROUND_DISTANCE = 40;
const GAP_BACKGROUND_SHARE = 0.5;

// Gaps filled in a garment: where, and the colour painted there (RGBA, the picture looked at's size)
type GapFill = { mask: Uint8Array; colour: Uint8ClampedArray };

// Dresses and skirts with what crossed in front of them in the photo (an arm, a hand) filled in (see GAP_FILL): the
// gap in each row, between two parts of the garment, taken into it, its colour going smoothly from the fabric's
// on one side to the fabric's on the other
function withGapsFilled(
  found: Array<{ mask: Uint8Array; classId: number }>,
  data: Uint8ClampedArray,
  w: number,
  h: number,
): Array<{ mask: Uint8Array; classId: number; fill?: GapFill }> {
  const widest = Math.max(2, Math.round(Math.max(w, h) * GAP_FILL));
  // (The background, the colour round the picture's edge: a gap showing it, between a sleeve and the body, is
  // the space there, not something in front of the garment)
  const edge = [0, 0, 0];
  let edgeCount = 0;
  for (let x = 0; x < w; x += 1) {
    for (const y of [0, h - 1]) {
      const q = (y * w + x) * 4;
      for (let c = 0; c < 3; c += 1) edge[c] += data[q + c];
      edgeCount += 1;
    }
  }
  for (let y = 0; y < h; y += 1) {
    for (const x of [0, w - 1]) {
      const q = (y * w + x) * 4;
      for (let c = 0; c < 3; c += 1) edge[c] += data[q + c];
      edgeCount += 1;
    }
  }
  for (let c = 0; c < 3; c += 1) edge[c] /= Math.max(1, edgeCount);
  const isBackground = (q: number) =>
    Math.hypot(data[q * 4] - edge[0], data[q * 4 + 1] - edge[1], data[q * 4 + 2] - edge[2]) < GAP_BACKGROUND_DISTANCE;
  const showsBackground = (row: number, from: number, to: number) => {
    let seen = 0;
    for (let g = from; g < to; g += 1) if (isBackground(row + g)) seen += 1;
    return seen > (to - from) * GAP_BACKGROUND_SHARE;
  };
  return found.map((garment) => {
    if (!GAP_FILL_CLASSES.has(garment.classId)) return garment;
    const { mask } = garment;
    let minX = w;
    let maxX = -1;
    for (let p = 0; p < w * h; p += 1) {
      if (!mask[p]) continue;
      const x = p % w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    if (maxX < 0) return garment;
    const middle = (minX + maxX) / 2;
    const offMiddle = (maxX - minX) * GAP_OFF_MIDDLE;
    const filled = new Uint8Array(w * h);
    let any = false;
    for (let y = 0; y < h; y += 1) {
      const row = y * w;
      let lastOn = -1;
      for (let x = 0; x < w; x += 1) {
        if (!mask[row + x]) continue;
        const gap = x - lastOn - 1;
        if (lastOn >= 0 && gap > 0 && gap <= widest && Math.abs((lastOn + x) / 2 - middle) > offMiddle &&
          !showsBackground(row, lastOn + 1, x)) {
          for (let g = lastOn + 1; g < x; g += 1) filled[row + g] = 1;
          any = true;
        }
        lastOn = x;
      }
    }
    if (!any) return garment;
    const grown = new Uint8Array(mask);
    for (let p = 0; p < w * h; p += 1) if (filled[p]) grown[p] = 1;
    // (Coloured in from the garment all round each gap, not blended along the row between its two ends: no
    // streaks where fingers or strands of hair broke it into short pieces)
    const colour = new Uint8ClampedArray(data);
    fillFromAround(colour, w, h, filled, (p) => mask[p] === 1);
    return { mask: grown, classId: garment.classId, fill: { mask: filled, colour } };
  });
}

/** The separate objects in a picture, largest first, each cut out on its own. */
// The objects found, cut out of the full-size picture, largest first; the unnamed ones numbered (Item 1,
// Item 2 ...), and repeated names too (Shoe 1, Shoe 2)
function toObjects(
  img: HTMLImageElement,
  found: Array<{ mask: Uint8Array; classId: number; jewellery?: boolean; fill?: GapFill }>,
  w: number,
  h: number,
): SourceObject[] {
  const fit = w / img.naturalWidth;
  const objects: Array<SourceObject & { order: number }> = [];
  for (const { mask, classId, jewellery, fill } of found) {
    const box = { minX: w, minY: h, maxX: -1, maxY: -1 };
    let pixels = 0;
    for (let p = 0; p < w * h; p += 1) {
      if (!mask[p]) continue;
      pixels += 1;
      const x = p % w;
      const y = (p - x) / w;
      if (x < box.minX) box.minX = x;
      if (x > box.maxX) box.maxX = x;
      if (y < box.minY) box.minY = y;
      if (y > box.maxY) box.maxY = y;
    }
    if (pixels < w * h * MIN_OBJECT) continue;
    const { dataUrl, bounds } = cutOut(img, mask, w, h, box, fill);
    objects.push({
      id: `object-${objects.length}-${Date.now()}`,
      label: CLASS_NAMES[classId] ?? "",
      classId,
      ...(jewellery ? { jewellery } : {}),
      imageDataUrl: dataUrl,
      bounds,
      pixelCount: Math.round(pixels / (fit * fit)),
      order: pixels,
    });
  }
  objects.sort((a, b) => b.order - a.order);
  const counts = new Map<string, number>();
  for (const o of objects) counts.set(o.label, (counts.get(o.label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return objects.map((o) => {
    const base = o.label || "Item";
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    const label = !o.label || (counts.get(o.label) ?? 0) > 1 ? `${base} ${k}` : base;
    return {
      id: o.id,
      label,
      classId: o.classId,
      ...(o.jewellery ? { jewellery: true } : {}),
      imageDataUrl: o.imageDataUrl,
      bounds: o.bounds,
      pixelCount: o.pixelCount,
    };
  });
}

// Whether there's a person in the picture: a face, or enough other skin (as the body parser sees them), looked
// for in a small copy of it
// (How: by a face, or only by skin, which might be a display bust's suede)
// ... and the skin the body parser sees when it's checked whether it's a hand
type Skin = { mask: Uint8Array; w: number; h: number };
async function hasPerson(canvas: HTMLCanvasElement): Promise<{ by: "face" | "skin" | null; skin: Skin | null }> {
  const fit = Math.min(1, PERSON_SIDE / Math.max(canvas.width, canvas.height));
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(canvas.width * fit));
  small.height = Math.max(1, Math.round(canvas.height * fit));
  const ctx = small.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { by: null, skin: null };
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const { face, skin } = await skinSharesOf(ctx.getImageData(0, 0, small.width, small.height));
  if (face >= PERSON_FACE) {
    // (A face, if the pose finds its nose and eyes: a display bust's neck isn't one)
    const { pose } = await parsePersonPhoto(small);
    const seen = (k: number) => (pose?.[k]?.visibility ?? 0) >= FACE_SEEN;
    return { by: seen(POSE_NOSE) && seen(POSE_LEFT_EYE) && seen(POSE_RIGHT_EYE) ? "face" : "skin", skin: null };
  }
  if (skin < PERSON_SKIN) return { by: null, skin: null };
  if (skin >= PERSON_HAND) return { by: "skin", skin: null };
  const hand = await justAHand(small);
  return { by: hand.isHand ? null : "skin", skin: hand.skin };
}

// Whether a picture's skin (no face) is one piece reaching in from its edge: a hand (and the skin)
async function justAHand(canvas: HTMLCanvasElement): Promise<{ isHand: boolean; skin: Skin | null }> {
  const { human } = await parsePersonPhoto(canvas);
  const { width: w, height: h } = canvas;
  const skin = new Uint8Array(w * h);
  let total = 0;
  for (let p = 0; p < w * h; p += 1) {
    if (human[p] !== BODY_SKIN) continue;
    skin[p] = 1;
    total += 1;
  }
  if (!total) return { isHand: false, skin: null };
  const found = { mask: skin, w, h };
  const { labels, count } = labelParts(skin, w, h);
  const sizes = new Int32Array(count + 1);
  for (let p = 0; p < w * h; p += 1) sizes[labels[p]] += 1;
  let biggest = 1;
  for (let k = 2; k <= count; k += 1) if (sizes[k] > sizes[biggest]) biggest = k;
  if (sizes[biggest] < total * PERSON_HAND_ONE) return { isHand: false, skin: found };
  for (let x = 0; x < w; x += 1) {
    if (labels[x] === biggest || labels[(h - 1) * w + x] === biggest) return { isHand: true, skin: found };
  }
  for (let y = 0; y < h; y += 1) {
    if (labels[y * w] === biggest || labels[y * w + w - 1] === biggest) return { isHand: true, skin: found };
  }
  return { isHand: false, skin: found };
}

// Jewellery in a photo (necklaces on a display bust, earrings held up beside them), by the Segment Anything
// model: asked about the busy parts of the picture (its detail, the top JEWEL_BUSY_TOP of how much its
// brightness varies close round each pixel) on a JEWEL_GRID x JEWEL_GRID grid, the shapes it's fairly sure of
// (JEWEL_SCORE) that are mostly detail (JEWEL_DETAIL), JEWEL_MIN to JEWEL_MAX of the picture and running along
// little of its edge (JEWEL_EDGE) are put together; only the detail in them, and what's next to it, is kept (not
// the smooth display under a necklace), in its separate pieces (parts JEWEL_JOIN apart joined). A shape it's
// very sure of (JEWEL_SURE, and as stable) that's JEWEL_ONE_MIN to JEWEL_ONE_MAX of the picture comes out on its
// own (earrings touching a necklace)
const JEWEL_GRID = 12;
const JEWEL_BUSY_TOP = 0.3;
const JEWEL_SCORE = 0.7;
// ... or, less sure (JEWEL_SCORE_LOW), plainly jewellery: JEWEL_DETAIL_PLAIN detail, or JEWEL_OWN_PLAIN not the
// display
const JEWEL_SCORE_LOW = 0.45;
const JEWEL_DETAIL_PLAIN = 0.65;
const JEWEL_OWN_PLAIN = 0.9;
const JEWEL_DETAIL = 0.6;
const JEWEL_MIN = 0.003;
const JEWEL_MAX = 0.45;
const JEWEL_EDGE = 0.15;
const JEWEL_JOIN = 0.004;
// ... and bits smaller than this (of the picture) on their own are specks
const JEWEL_SPECK = 0.0004;
const JEWEL_SURE = 0.85;
const JEWEL_STABLE = 0.9;
const JEWEL_ONE_MIN = 0.006;
const JEWEL_ONE_MAX = 0.15;
// The display under jewellery (see jewelleryBySam); a shape that's at least JEWEL_OWN not that is jewellery
const JEWEL_COLOUR_STEP = 16;
const JEWEL_COLOUR_SEEN = 20;
const JEWEL_SURFACE_MORE = 2;
const JEWEL_SURFACE_GRAIN = 14;
const JEWEL_OWN = 0.65;
// A shape on its own is at least JEWEL_SOLID left with the display taken out, touches the rest along no more
// than JEWEL_CONTACT of what's round it, and is no more than JEWEL_WITHIN in the box round the rest
const JEWEL_SOLID = 0.6;
const JEWEL_CONTACT = 0.15;
const JEWEL_WITHIN = 0.6;
// A garment the clothing model sees that's this much jewellery found is that jewellery, not a garment
const GARMENT_IS_JEWELLERY = 0.5;

// The detail in a picture: where its brightness varies most close round each pixel (the top JEWEL_BUSY_TOP of it)
function detailOf(data: Uint8ClampedArray, w: number, h: number) {
  const n = w * h;
  const lum = new Float32Array(n);
  for (let p = 0; p < n; p += 1) lum[p] = 0.299 * data[p * 4] + 0.587 * data[p * 4 + 1] + 0.114 * data[p * 4 + 2];
  const spread = localSpread(lum, w, h, Math.max(1, Math.round(Math.max(w, h) / 380)));
  const sorted = Float32Array.from(spread).sort();
  const cut = sorted[Math.floor(n * (1 - JEWEL_BUSY_TOP))];
  const busy = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) if (spread[p] > cut) busy[p] = 1;
  return { lum, busy };
}

async function jewelleryBySam(
  img: HTMLImageElement,
  data: Uint8ClampedArray,
  w: number,
  h: number,
  // Skin the body parser saw (a hand holding things up): not jewellery
  skin: Skin | null = null,
): Promise<Array<{ mask: Uint8Array; classId: number }>> {
  const n = w * h;
  const side = Math.max(w, h);
  // The detail
  const { lum, busy } = detailOf(data, w, h);
  // How much of what's round each grid point is detail (half or more: a point to ask about)
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let row = 0;
    for (let x = 0; x < w; x += 1) {
      row += busy[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(2, Math.round(side / 120));
  const points: Array<{ x: number; y: number }> = [];
  for (let j = 0; j < JEWEL_GRID; j += 1) {
    for (let i = 0; i < JEWEL_GRID; i += 1) {
      const x = Math.floor(((i + 0.5) / JEWEL_GRID) * w);
      const y = Math.floor(((j + 0.5) / JEWEL_GRID) * h);
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      const count = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
      if (count >= (x1 - x0) * (y1 - y0) * 0.5) points.push({ x: (i + 0.5) / JEWEL_GRID, y: (j + 0.5) / JEWEL_GRID });
    }
  }
  if (!points.length) return [];
  const { shapes, cw, ch } = await samShapes(img, img.naturalWidth, img.naturalHeight, points);
  if (!shapes.length) return [];

  // A shape at the work size, and how much of it is detail
  const up = (mask: Uint8Array) => {
    const out = new Uint8Array(n);
    for (let y = 0; y < h; y += 1) {
      const row = Math.min(ch - 1, Math.floor((y * ch) / h)) * cw;
      for (let x = 0; x < w; x += 1) out[y * w + x] = mask[row + Math.min(cw - 1, Math.floor((x * cw) / w))];
    }
    return out;
  };
  const detailIn = (mask: Uint8Array) => {
    let size = 0;
    let detail = 0;
    for (let y = 0; y < ch; y += 1) {
      const by = Math.min(h - 1, Math.floor(((y + 0.5) * h) / ch));
      for (let x = 0; x < cw; x += 1) {
        if (!mask[y * cw + x]) continue;
        size += 1;
        detail += busy[by * w + Math.min(w - 1, Math.floor(((x + 0.5) * w) / cw))];
      }
    }
    return { size, detail: size ? detail / size : 0 };
  };
  const onEdge = (mask: Uint8Array) => {
    let count = 0;
    for (let x = 0; x < cw; x += 1) count += mask[x] + mask[(ch - 1) * cw + x];
    for (let y = 0; y < ch; y += 1) count += mask[y * cw] + mask[y * cw + cw - 1];
    return count / (2 * (cw + ch));
  };

  const area = cw * ch;
  // (The model is less sure of a whole piece of jewellery, so a shape it's less sure of counts if it's plainly
  // jewellery: all detail, or nearly none of it the display)
  const fair = (shape: { score: number; mask: Uint8Array }) => {
    if (shape.score < JEWEL_SCORE_LOW) return false;
    const { size } = detailIn(shape.mask);
    return size >= area * JEWEL_MIN && size <= area * JEWEL_MAX && onEdge(shape.mask) <= JEWEL_EDGE;
  };

  // The core: the shapes that are mostly detail (sparkling stones, metalwork), only their detail
  const coreLow = new Uint8Array(area);
  for (const shape of shapes) {
    if (!fair(shape) || detailIn(shape.mask).detail < (shape.score >= JEWEL_SCORE ? JEWEL_DETAIL : JEWEL_DETAIL_PLAIN)) continue;
    for (let p = 0; p < area; p += 1) if (shape.mask[p]) coreLow[p] = 1;
  }
  if (!coreLow.some((v) => v)) return [];
  const core = up(coreLow);
  const nearDetail = grow(busy, w, h, Math.max(1, Math.round(side / 250)));
  for (let p = 0; p < n; p += 1) if (!nearDetail[p]) core[p] = 0;

  // The display's and background's colours (the bust, a hand holding things up, the wall): each colour (in
  // steps of JEWEL_COLOUR_STEP) much more common (JEWEL_SURFACE_MORE times) round the core than in it; what's one
  // of those and smoother than JEWEL_SURFACE_GRAIN is the display, made see-through (not a smooth polished
  // stone of another colour, an emerald drop)
  const away = grow(core, w, h, Math.max(2, Math.round(side / 120)));
  const bins = 256 / JEWEL_COLOUR_STEP;
  const binOf = (p: number) =>
    (Math.floor(data[p * 4] / JEWEL_COLOUR_STEP) * bins + Math.floor(data[p * 4 + 1] / JEWEL_COLOUR_STEP)) * bins +
    Math.floor(data[p * 4 + 2] / JEWEL_COLOUR_STEP);
  const round = new Float64Array(bins * bins * bins);
  const inside = new Float64Array(bins * bins * bins);
  let roundTotal = 0;
  let insideTotal = 0;
  for (let p = 0; p < n; p += 1) {
    if (core[p]) {
      inside[binOf(p)] += 1;
      insideTotal += 1;
    } else if (!away[p]) {
      round[binOf(p)] += 1;
      roundTotal += 1;
    }
  }
  const displayColour = new Uint8Array(bins * bins * bins);
  for (let b = 0; b < displayColour.length; b += 1) {
    const roundShare = round[b] / Math.max(1, roundTotal);
    const insideShare = inside[b] / Math.max(1, insideTotal);
    if (round[b] >= JEWEL_COLOUR_SEEN && roundShare > insideShare * JEWEL_SURFACE_MORE) displayColour[b] = 1;
  }
  const grain = localSpread(lum, w, h, 1);
  const surface = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) if (grain[p] < JEWEL_SURFACE_GRAIN && displayColour[binOf(p)]) surface[p] = 1;
  if (skin) {
    for (let y = 0; y < h; y += 1) {
      const row = Math.min(skin.h - 1, Math.floor((y * skin.h) / h)) * skin.w;
      for (let x = 0; x < w; x += 1) {
        if (grain[y * w + x] < JEWEL_SURFACE_GRAIN && skin.mask[row + Math.min(skin.w - 1, Math.floor((x * skin.w) / w))]) {
          surface[y * w + x] = 1;
        }
      }
    }
  }
  // (How much of each low-resolution pixel is display)
  const surfaceLow = new Float32Array(area);
  const countLow = new Float32Array(area);
  for (let y = 0; y < h; y += 1) {
    const row = Math.min(ch - 1, Math.floor((y * ch) / h)) * cw;
    for (let x = 0; x < w; x += 1) {
      const q = row + Math.min(cw - 1, Math.floor((x * cw) / w));
      countLow[q] += 1;
      surfaceLow[q] += surface[y * w + x];
    }
  }
  for (let q = 0; q < area; q += 1) if (countLow[q]) surfaceLow[q] /= countLow[q];
  const ownShare = (mask: Uint8Array) => {
    let size = 0;
    let own = 0;
    for (let q = 0; q < area; q += 1) {
      if (!mask[q]) continue;
      size += 1;
      own += 1 - surfaceLow[q];
    }
    return size ? own / size : 0;
  };

  // The jewellery: the shapes that are mostly not the display, put together, without the display in them
  const togetherLow = new Uint8Array(area);
  const jewelShapes = shapes.filter(
    (shape) => fair(shape) && ownShare(shape.mask) >= (shape.score >= JEWEL_SCORE ? JEWEL_OWN : JEWEL_OWN_PLAIN),
  );
  for (const shape of jewelShapes) for (let q = 0; q < area; q += 1) if (shape.mask[q]) togetherLow[q] = 1;
  let jewel: Uint8Array = up(togetherLow);
  for (let p = 0; p < n; p += 1) if (surface[p]) jewel[p] = 0;
  jewel = grow(shrink(jewel, w, h, 1), w, h, 1);

  // Shapes it's very sure of, solid (most of them left with the display taken out), on their own: biggest first,
  // none mostly in one taken already
  const candidates = jewelShapes
    .filter((s) => s.score >= JEWEL_SURE && s.stability >= JEWEL_STABLE)
    .map((s) => {
      const whole = up(s.mask);
      let wholeSize = 0;
      let size = 0;
      const mask = new Uint8Array(n);
      for (let p = 0; p < n; p += 1) {
        if (!whole[p]) continue;
        wholeSize += 1;
        if (jewel[p]) {
          mask[p] = 1;
          size += 1;
        }
      }
      return { mask, size, solid: wholeSize ? size / wholeSize : 0 };
    })
    .filter((c) => c.solid >= JEWEL_SOLID && c.size >= n * JEWEL_ONE_MIN && c.size <= n * JEWEL_ONE_MAX)
    .sort((a, b) => b.size - a.size);
  let sure: Array<{ mask: Uint8Array; size: number }> = [];
  for (const c of candidates) {
    const inside = sure.some((t) => {
      let both = 0;
      for (let p = 0; p < n; p += 1) if (t.mask[p] && c.mask[p]) both += 1;
      return both > c.size * 0.5;
    });
    if (!inside) sure.push(c);
  }
  // ... and only those that barely touch the rest (earrings held up by a necklace: not a necklace's own drop)
  const rest = jewel.slice();
  for (const t of sure) for (let p = 0; p < n; p += 1) if (t.mask[p]) rest[p] = 0;
  // (... and lie mostly outside the box round the rest: a drop hangs within a necklace's)
  let restLeft = w, restRight = -1, restTop = h, restBottom = -1;
  for (let p = 0; p < n; p += 1) {
    if (!rest[p]) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x < restLeft) restLeft = x;
    if (x > restRight) restRight = x;
    if (y < restTop) restTop = y;
    if (y > restBottom) restBottom = y;
  }
  sure = sure.filter((t) => {
    let within = 0;
    for (let p = 0; p < n; p += 1) {
      if (!t.mask[p]) continue;
      const x = p % w;
      const y = (p - x) / w;
      if (x >= restLeft && x <= restRight && y >= restTop && y <= restBottom) within += 1;
    }
    if (within > t.size * JEWEL_WITHIN) return false;
    const ring = grow(t.mask, w, h, 4);
    let ringSize = 0;
    let touching = 0;
    for (let p = 0; p < n; p += 1) {
      if (!ring[p] || t.mask[p]) continue;
      ringSize += 1;
      touching += rest[p];
    }
    return touching <= ringSize * JEWEL_CONTACT;
  });
  for (const t of sure) {
    const off = grow(t.mask, w, h, 2);
    for (let p = 0; p < n; p += 1) if (off[p]) jewel[p] = 0;
  }

  // (Specks of the display's shadow left round it dropped)
  {
    const specks = labelParts(jewel, w, h);
    const speckSize = new Int32Array(specks.count + 1);
    for (let p = 0; p < n; p += 1) speckSize[specks.labels[p]] += 1;
    for (let p = 0; p < n; p += 1) if (jewel[p] && speckSize[specks.labels[p]] < n * JEWEL_SPECK) jewel[p] = 0;
  }

  // The rest in its separate pieces, biggest first
  const join = Math.max(2, Math.round(side * JEWEL_JOIN));
  const { labels, count } = labelParts(shrink(grow(jewel, w, h, join), w, h, join), w, h);
  const sizes = new Int32Array(count + 1);
  for (let p = 0; p < n; p += 1) if (jewel[p]) sizes[labels[p]] += 1;
  const found: Array<{ mask: Uint8Array; size: number }> = [];
  for (let k = 1; k <= count; k += 1) {
    if (sizes[k] < n * JEWEL_ONE_MIN) continue;
    const piece = new Uint8Array(n);
    for (let p = 0; p < n; p += 1) if (labels[p] === k && jewel[p]) piece[p] = 1;
    found.push({ mask: piece, size: sizes[k] });
  }
  found.sort((a, b) => b.size - a.size);
  return [...found, ...sure].map(({ mask }) => ({ mask, classId: 0 }));
}

// Lets the browser paint and handle input between the heavy steps, so the page doesn't freeze for their sum
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The separate objects in a picture, largest first, each cut out on its own. A photo's quick first answer
 * (by texture) is passed to onEarly while the slower checks (is there a person? what are they wearing?) run;
 * the answer returned is the final one. A person on a plain background (a model in a studio shot) isn't taken as
 * one thing: the clothing model finds what they wear. With garmentsOnly (the try-on's garment extraction), a
 * photo goes straight to the clothing model: no texture search (that's for jewelry on a display). */
export async function findSourceObjects(
  src: string,
  onEarly?: (objects: SourceObject[]) => void,
  { garmentsOnly = false, inset = false }: { garmentsOnly?: boolean; inset?: boolean } = {},
): Promise<SourceObject[]> {
  const img = await loadImage(src);
  const fit = Math.min(1, WORK_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * fit));
  const h = Math.max(1, Math.round(img.naturalHeight * fit));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // The models see the picture on white (a see-through background as white, as they were trained on)
  const parseCanvas = document.createElement("canvas");
  parseCanvas.width = w;
  parseCanvas.height = h;
  const parseCtx = parseCanvas.getContext("2d");
  if (parseCtx) {
    parseCtx.fillStyle = "#fff";
    parseCtx.fillRect(0, 0, w, h);
    parseCtx.drawImage(canvas, 0, 0);
  }

  const started = performance.now();
  const report = (how: string, found: Array<{ classId: number }>) =>
    console.info(
      `[Source objects] ${how}, ${Math.round(performance.now() - started)} ms: ` +
        found.map((f) => CLASS_NAMES[f.classId] || "item").join(", "),
    );

  // Things on a plain background: found at once, no model. (Not a person on a plain background, a model in a
  // studio shot: the whole person would be one thing, so the clothing model finds the garments on them, as the
  // try-on's extraction does; the Studio's goes on to look for jewellery on them too)
  let background = plainBackground(data, w, h);
  if (background) {
    const { by } = await hasPerson(parseCanvas).catch(() => ({ by: null }));
    if (by === "face") background = null;
    if (lowMemoryDevice()) releasePersonParser();
  }
  if (background) {
    const masks = objectsOnPlainBackground(background, w, h);
    // (A photo on the plain background, a screenshot of a shop's page: what's in the photo is looked for)
    const box = inset ? null : photoInset(masks, w, h);
    if (box) {
      const inner = await objectsInInset(img, box, w, onEarly, garmentsOnly).catch((error) => {
        console.warn("[Source objects] photo in the picture failed:", error);
        return null;
      });
      if (inner) {
        report("a photo in the picture", inner.map((o) => ({ classId: o.classId })));
        return inner;
      }
    }
    const found = masks.map((mask) => ({ mask, classId: 0 }));
    report("plain background", found);
    return toObjects(img, found, w, h);
  }

  if (garmentsOnly) {
    await breathe();
    const classes = await parseFashionClasses(parseCanvas);
    await breathe();
    const byClothing = withGapsFilled(objectsFromClothing(classes, w, h), data, w, h);
    report("clothing (garments only)", byClothing);
    await breathe();
    return toObjects(img, byClothing, w, h);
  }

  // A photo. What stands out from the surface it's on, by its texture, is the quick answer (jewelry on a
  // display bust), shown while the slower checks run: whether there's a person, and what the clothing model
  // finds. A person's clothing is the answer when there's a person (the texture of hair and arms isn't
  // anything); with no person, the texture's answer stands (the clothing model takes a display bust for a top),
  // and only if it found nothing is the clothing model's (a garment on its own, too plain to stand out).
  const byTexture = objectsByTexture(data, w, h).map((mask) => ({ mask, classId: 0 }));
  const early = toObjects(img, byTexture, w, h);
  // (What the texture found, if it's a few things, might be jewellery)
  const mightBeJewellery = byTexture.length > 0 && byTexture.length < TEXTURE_PIECES;
  if (early.length) onEarly?.(early);
  // (The person check first: the clothing model can hold up the page while it runs, so it's only run when
  // it's needed)
  const { by: personBy, skin } = await hasPerson(parseCanvas).catch(() => ({ by: null, skin: null }));
  const person = personBy !== null;
  // (On a phone, one model at a time: the person check's freed before the next is loaded)
  const lowMemory = lowMemoryDevice();
  if (lowMemory) releasePersonParser();
  // (No person: the texture's answer stands, unless it's many pieces, which is a patterned garment broken up
  // (polka dots): then the clothing model has its say)
  // (A person seen only by skin, no face, might be a display bust the colour of skin: jewellery on it is looked
  // for too)
  // (A big object might be a garment on its own, on a hanger or a stand: the clothing model tells it from what
  // it hangs on, quickly. A garment that's mostly plain fabric is the answer; one that's mostly sparkle is
  // jewellery on a display the clothing model takes for a top: the jewellery model looks at that)
  let classes: Uint8Array | null = null;
  const bigTexture = byTexture.some(({ mask }) => {
    let size = 0;
    for (let p = 0; p < w * h; p += 1) size += mask[p];
    return size >= w * h * GARMENT_ALONE;
  });
  if (!person && mightBeJewellery && bigTexture) {
    classes = await parseFashionClasses(parseCanvas).catch(() => null);
    const alone = classes ? garmentsAlone(byTexture, classes, w, h) : null;
    if (alone) {
      const { busy } = detailOf(data, w, h);
      const plain = alone.some(({ mask, classId }) => {
        if (classId <= 0) return false;
        let size = 0;
        let detail = 0;
        for (let p = 0; p < w * h; p += 1) {
          if (!mask[p]) continue;
          size += 1;
          detail += busy[p];
        }
        return detail < size * GARMENT_DETAIL;
      });
      if (plain) {
        report("texture, a garment on its own", alone);
        return toObjects(img, alone, w, h);
      }
    }
  }
  let jewels: Array<{ mask: Uint8Array; classId: number }> = [];
  // (Not on a phone: the jewellery model needs more memory than a phone gives a page, and it's reloaded; there
  // the quick answer by texture stands)
  if (!lowMemory && (personBy === "skin" || (!person && mightBeJewellery))) {
    // The jewellery, each piece on its own, by the Segment Anything model (after the person check: run
    // together, they slow each other down)
    await breathe();
    jewels = await jewelleryBySam(img, data, w, h, skin).catch((error) => {
      console.warn("[Source objects] jewellery model failed:", error);
      return [];
    });
  }
  // (Skin seen and no jewellery found: someone's clothing, below)
  if ((personBy === "skin" && jewels.length) || (!person && mightBeJewellery)) {
    const n = w * h;
    const isJewel = new Uint8Array(n);
    // (On a phone, with no jewellery model, what the texture found stands for it)
    for (const { mask } of lowMemory ? byTexture : jewels) for (let p = 0; p < n; p += 1) if (mask[p]) isJewel[p] = 1;
    // How much of a mask is jewellery found
    const jewelShare = (mask: Uint8Array) => {
      let size = 0;
      let jewel = 0;
      for (let p = 0; p < n; p += 1) {
        if (!mask[p]) continue;
        size += 1;
        jewel += isJewel[p];
      }
      return size ? jewel / size : 0;
    };
    // (A big object, not jewellery found, might be a garment on its own, on a hanger or a stand: the clothing
    // model tells it from what it hangs on)
    const big = byTexture.some(({ mask }) => {
      let size = 0;
      for (let p = 0; p < n; p += 1) size += mask[p];
      return size >= n * GARMENT_ALONE && jewelShare(mask) < GARMENT_IS_JEWELLERY;
    });
    // (Skin seen: what the clothing model sees in the whole picture, the clothing someone's wearing)
    if (!classes && (big || person)) classes = await parseFashionClasses(parseCanvas).catch(() => null);
    const alone = classes ? (person ? objectsFromClothing(classes, w, h) : garmentsAlone(byTexture, classes, w, h)) : null;
    // (A garment after the jewellery, unless it's mostly jewellery found already: necklaces on a display bust
    // the clothing model calls a top, their pendants trimmed off)
    const garments = (alone ?? []).filter(({ mask, classId }) => classId > 0 && jewelShare(mask) < GARMENT_IS_JEWELLERY);
    const found = [...(jewels.length ? jewels.map((jewel) => ({ ...jewel, jewellery: true })) : byTexture), ...garments];
    report(`${jewels.length ? "jewellery" : "texture"}${garments.length ? ", and a garment on its own" : ""}`, found);
    return toObjects(img, found, w, h);
  }
  if (!classes) classes = await parseFashionClasses(parseCanvas).catch(() => null);
  const byClothing = classes ? withGapsFilled(objectsFromClothing(classes, w, h), data, w, h) : [];
  if (byClothing.length) {
    report(person ? "clothing (a person)" : "clothing (nothing clear by texture)", byClothing);
    return toObjects(img, byClothing, w, h);
  }
  report(person ? "texture (a person, no clothing)" : byTexture.length ? "texture (no clothing)" : "nothing", byTexture);
  return early;
}

// The objects in a photo that's part of a picture (box, in the picture looked at w wide), found as in a photo
// on its own, where they are given in the whole picture; null if what's found is about all of the photo (it's
// the thing itself: a square scarf on white)
async function objectsInInset(
  img: HTMLImageElement,
  box: { x: number; y: number; width: number; height: number },
  w: number,
  onEarly: ((objects: SourceObject[]) => void) | undefined,
  garmentsOnly: boolean,
): Promise<SourceObject[] | null> {
  const scale = img.naturalWidth / w;
  // (A pixel in from the photo's edge each way: its border isn't the photo)
  const x0 = Math.min(img.naturalWidth - 1, Math.round((box.x + 1) * scale));
  const y0 = Math.min(img.naturalHeight - 1, Math.round((box.y + 1) * scale));
  const x1 = Math.max(x0 + 1, Math.round((box.x + box.width - 1) * scale));
  const y1 = Math.max(y0 + 1, Math.round((box.y + box.height - 1) * scale));
  const crop = document.createElement("canvas");
  crop.width = x1 - x0;
  crop.height = y1 - y0;
  const ctx = crop.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, x0, y0, crop.width, crop.height, 0, 0, crop.width, crop.height);
  const place = (objects: SourceObject[]) =>
    objects.map((o) => ({ ...o, bounds: { ...o.bounds, x: o.bounds.x + x0, y: o.bounds.y + y0 } }));
  const found = await findSourceObjects(crop.toDataURL("image/png"), onEarly && ((early) => onEarly(place(early))), {
    garmentsOnly,
    inset: true,
  });
  if (!found.length) return null;
  if (found.length === 1 && found[0].pixelCount >= crop.width * crop.height * INSET_WHOLE) return null;
  return place(found);
}

/** Starts loading the models a photo needs (the body parser that looks for a person, and the clothing model)
 * in the background, so they're ready by the time a photo is picked. */
export function preloadSourceObjectModels() {
  // (Not on a phone: loaded when needed, one at a time)
  if (lowMemoryDevice()) return;
  preloadFashionModel();
  void skinSharesOf(new ImageData(8, 8)).catch(() => undefined);
}

// What a design is worn as, for the try-on: a garment if the clothing model sees clothing (its classes up to
// LAST_GARMENT_CLASS, Cape) in at least WEARABLE_GARMENT of what's in the picture; else jewellery: a pair side by
// side (two pieces, the smaller at least WEARABLE_PAIR of the larger) are earrings, one piece a necklace or
// earrings by its shape (NECKLACE_...). Pieces under WEARABLE_SPECK of what's there don't count; a near-white pixel
// (over WEARABLE_WHITE in each channel) is background
const WEARABLE_GARMENT = 0.4;
// ... unless this much of that is detail (a necklace about all of it, a printed blouse two thirds)
const WEARABLE_JEWEL_DETAIL = 0.85;
// ... or, in a whole photo (this much of it not plain white), this much
const WEARABLE_WHOLE_PHOTO = 0.6;
const WEARABLE_GARMENT_IN_PHOTO = 0.15;
const WEARABLE_PAIR = 0.4;
// A necklace: in the middle of it (this part of its width), less than NECKLACE_ROOM filled in its top
// NECKLACE_TOP, and at least NECKLACE_LOW filled below NECKLACE_BOTTOM (necklaces none and three quarters; a
// touching pair of earrings a sixth)
const NECKLACE_MIDDLE = [0.4, 0.6];
const NECKLACE_TOP = 0.3;
const NECKLACE_ROOM = 0.15;
const NECKLACE_BOTTOM = 0.75;
const NECKLACE_LOW = 0.4;
const WEARABLE_SPECK = 0.05;
const WEARABLE_WHITE = 235;
const WEARABLE_SIDE = 384;

export type Wearable = "garment" | "necklace" | "earrings";

/** Whether a design (a PNG, see-through or on white) is a garment, a necklace or earrings. */
export async function guessWearable(src: string, known?: "garment" | "jewellery"): Promise<Wearable> {
  // (Known from the Source window: a garment, or jewellery to tell a necklace from earrings by its shape)
  if (known === "garment") return "garment";
  const img = await loadImage(src);
  const fit = Math.min(1, WEARABLE_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * fit));
  const h = Math.max(1, Math.round(img.naturalHeight * fit));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "garment";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const n = w * h;
  const content = new Uint8Array(n);
  let total = 0;
  for (let p = 0; p < n; p += 1) {
    const i = p * 4;
    if (data[i] > WEARABLE_WHITE && data[i + 1] > WEARABLE_WHITE && data[i + 2] > WEARABLE_WHITE) continue;
    content[p] = 1;
    total += 1;
  }
  if (!total) return "garment";

  const classes = known === "jewellery" ? null : await parseFashionClasses(canvas).catch(() => null);
  if (classes) {
    let garment = 0;
    let garmentDetail = 0;
    const { busy } = detailOf(data, w, h);
    for (let p = 0; p < n; p += 1) {
      if (!content[p] || classes[p] < 1 || classes[p] > LAST_GARMENT_CLASS) continue;
      garment += 1;
      garmentDetail += busy[p];
    }
    // (What it calls clothing is jewellery if it's nearly all detail: it takes a necklace for a top. A whole
    // photo, no plain background round what's in it, is a garment once it sees some clothing in it)
    const jewellery = garmentDetail >= garment * WEARABLE_JEWEL_DETAIL;
    const wholePhoto = total >= n * WEARABLE_WHOLE_PHOTO;
    if (!jewellery && garment >= total * (wholePhoto ? WEARABLE_GARMENT_IN_PHOTO : WEARABLE_GARMENT)) return "garment";
  }

  // (Pieces a little apart, like a chain's links, are one)
  const { labels, count } = labelParts(grow(content, w, h, 2), w, h);
  const pieces = Array.from({ length: count + 1 }, () => ({ size: 0, minX: w, maxX: -1, minY: h, maxY: -1 }));
  for (let p = 0; p < n; p += 1) {
    if (!content[p]) continue;
    const piece = pieces[labels[p]];
    const x = p % w;
    const y = (p - x) / w;
    piece.size += 1;
    if (x < piece.minX) piece.minX = x;
    if (x > piece.maxX) piece.maxX = x;
    if (y < piece.minY) piece.minY = y;
    if (y > piece.maxY) piece.maxY = y;
  }
  const real = pieces.slice(1).filter((piece) => piece.size >= total * WEARABLE_SPECK).sort((a, b) => b.size - a.size);
  if (real.length >= 2 && real[1].size >= real[0].size * WEARABLE_PAIR) return "earrings";
  const main = real[0];
  if (!main) return "garment";
  // A necklace has room for the neck at the top middle of it and its lowest point (or pendant) at the bottom
  // middle; a pair of earrings touching has nothing below the middle, one earring its top at the top middle
  const fillOf = (x0: number, x1: number, y0: number, y1: number) => {
    const bw = main.maxX - main.minX + 1;
    const bh = main.maxY - main.minY + 1;
    let on = 0;
    let all = 0;
    for (let y = Math.floor(main.minY + bh * y0); y < main.minY + bh * y1; y += 1) {
      for (let x = Math.floor(main.minX + bw * x0); x < main.minX + bw * x1; x += 1) {
        all += 1;
        on += content[y * w + x];
      }
    }
    return on / Math.max(1, all);
  };
  const neckRoom = fillOf(NECKLACE_MIDDLE[0], NECKLACE_MIDDLE[1], 0, NECKLACE_TOP) < NECKLACE_ROOM;
  const lowestPoint = fillOf(NECKLACE_MIDDLE[0], NECKLACE_MIDDLE[1], NECKLACE_BOTTOM, 1) >= NECKLACE_LOW;
  return neckRoom && lowestPoint ? "necklace" : "earrings";
}
