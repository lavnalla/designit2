/**
 * The garment's arm part (a sleeve, a drape) moved onto the wearer's arm in the photo, as it is: its own shape,
 * colours and size (at the fitted garment's scale), its top at the wearer's shoulder, laid along their arm and
 * bending with it at the elbow. A short sleeve stays short, a long drape stays long.
 */

type Point = { x: number; y: number };
/** RGBA pixels */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray };
/** One arm, in photo pixels: its shoulder, elbow and wrist (an elbow or a wrist may be unseen) */
export type ArmPath = { shoulder: Point; elbow: Point | null; wrist: Point | null };
/** A sleeve cut out of the garment, its shape kept (transparent around it), and its line from its shoulder (its
 * seam) to its end, in its own pixels; seam: that shoulder in the garment's pixels (null for a mirrored copy,
 * from the other side) */
export type SleevePiece = Pixels & { start: Point; end: Point; seam: Point | null };

/** A sleeve's pixels in the part mask: red */
const isArmMark = (data: Uint8ClampedArray, i: number) => data[i + 3] > 0 && data[i] >= 128 && data[i + 1] < 128 && data[i + 2] < 128;
/** A garment pixel this opaque or more is fabric (a sheer drape's included); its own opacity is kept */
const LEAST_ALPHA = 24;
/** Fewer of the garment's arm pixels than this on a side: no sleeve there to use */
const LEAST_SLEEVE_PIXELS = 40;

/**
 * The garment's arm part on one side of its middle (centerX, garment pixels), cut out to its bounding box, as it
 * is. mask: the part mask, at any size; line: the sleeve's shoulder and end (cuff) in the garment, if measured,
 * else it's taken as running from its top's middle to its bottom's. Null with no sleeve there.
 */
export function sleevePiece(
  garment: Pixels, mask: Pixels, side: "left" | "right", centerX: number, line?: { shoulder: Point; cuff: Point } | null,
): SleevePiece | null {
  const sx = mask.width / garment.width, sy = mask.height / garment.height;
  const isArm = (x: number, y: number) => {
    const g = (y * garment.width + x) * 4;
    if (garment.data[g + 3] < LEAST_ALPHA) return false;
    const mx = Math.min(mask.width - 1, Math.floor(x * sx)), my = Math.min(mask.height - 1, Math.floor(y * sy));
    return isArmMark(mask.data, (my * mask.width + mx) * 4);
  };
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, count = 0;
  const from = side === "left" ? 0 : Math.ceil(centerX), to = side === "left" ? Math.floor(centerX) : garment.width;
  for (let y = 0; y < garment.height; y++) {
    for (let x = from; x < to; x++) {
      if (!isArm(x, y)) continue;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      count++;
    }
  }
  if (count < LEAST_SLEEVE_PIXELS) return null;
  const width = right - left + 1, height = bottom - top + 1;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isArm(left + x, top + y)) continue;
      const g = ((top + y) * garment.width + left + x) * 4, o = (y * width + x) * 4;
      data[o] = garment.data[g]; data[o + 1] = garment.data[g + 1]; data[o + 2] = garment.data[g + 2]; data[o + 3] = garment.data[g + 3];
    }
  }
  const local = (p: Point) => ({ x: p.x - left, y: p.y - top });
  const start = line ? local(line.shoulder) : { x: width / 2, y: 0 };
  const end = line ? local(line.cuff) : { x: width / 2, y: height - 1 };
  if (Math.hypot(end.x - start.x, end.y - start.y) < 1) return null;
  return { width, height, data, start, end, seam: { x: start.x + left, y: start.y + top } };
}

/** A sleeve flipped left to right: one side's sleeve used for the other arm */
export function mirrored(piece: SleevePiece): SleevePiece {
  const { width, height } = piece;
  const data = new Uint8ClampedArray(piece.data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4, to = (y * width + width - 1 - x) * 4;
      data[to] = piece.data[from]; data[to + 1] = piece.data[from + 1]; data[to + 2] = piece.data[from + 2]; data[to + 3] = piece.data[from + 3];
    }
  }
  const flip = (p: Point) => ({ x: width - 1 - p.x, y: p.y });
  return { width, height, data, start: flip(piece.start), end: flip(piece.end), seam: null };
}

/** Where p is along the path (shoulder, elbow, wrist; carried on past both ends), in pixels from its start, and
 * how far to the side of it (signed) */
function alongPath(p: Point, path: Point[]) {
  let best = { along: 0, across: 0, distance: Infinity };
  let walked = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (length < 1) continue;
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length);
    if (i > 0) t = Math.max(0, t);
    if (i < path.length - 2) t = Math.min(1, t);
    const distance = Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
    if (distance < best.distance) {
      best = { along: walked + t * length, across: ((p.x - a.x) * dy - (p.y - a.y) * dx) / length, distance };
    }
    walked += length;
  }
  return best;
}

/**
 * The sleeve drawn along the arm, as it is: out gets its pixels (as opaque as they are) where it falls, and stays as it is
 * elsewhere. scale: photo pixels for each of the garment's (the fitted garment's size). Returns how many pixels
 * were drawn.
 */
export function paintSleeveAlongArm(out: Pixels, arm: ArmPath, piece: SleevePiece, scale: number): number {
  const path = [arm.shoulder, arm.elbow, arm.wrist].filter((p): p is Point => Boolean(p));
  if (path.length < 2 || !(scale > 0)) return 0;
  const sx = piece.end.x - piece.start.x, sy = piece.end.y - piece.start.y, length = Math.hypot(sx, sy);
  const dir = { x: sx / length, y: sy / length }, side = { x: dir.y, y: -dir.x };
  // (The sleeve's furthest pixel from its shoulder, in photo pixels: how far around the arm to look)
  const corners = [[0, 0], [piece.width, 0], [0, piece.height], [piece.width, piece.height]];
  const reach = Math.max(...corners.map(([x, y]) => Math.hypot(x - piece.start.x, y - piece.start.y))) * scale;
  const xs = path.map((p) => p.x), ys = path.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(arm.shoulder.x - reach, ...xs))), x1 = Math.min(out.width - 1, Math.ceil(Math.max(arm.shoulder.x + reach, ...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(arm.shoulder.y - reach, ...ys))), y1 = Math.min(out.height - 1, Math.ceil(Math.max(arm.shoulder.y + reach, ...ys)));
  let painted = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const at = alongPath({ x, y }, path);
      // (The arm's place to the sleeve's: as far along its line and to its side, at the garment's scale)
      const u = Math.round(piece.start.x + (dir.x * at.along + side.x * at.across) / scale);
      const v = Math.round(piece.start.y + (dir.y * at.along + side.y * at.across) / scale);
      if (u < 0 || v < 0 || u >= piece.width || v >= piece.height) continue;
      const s = (v * piece.width + u) * 4;
      if (piece.data[s + 3] < LEAST_ALPHA) continue;
      const o = (y * out.width + x) * 4;
      out.data[o] = piece.data[s]; out.data[o + 1] = piece.data[s + 1]; out.data[o + 2] = piece.data[s + 2]; out.data[o + 3] = piece.data[s + 3];
      painted++;
    }
  }
  return painted;
}
