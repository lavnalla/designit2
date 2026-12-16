/**
 * Free-hand reshaping of a picture by its dots: each dot was put on the picture (where it was clicked, `ox`, `oy`)
 * and may have been dragged since (`x`, `y`). The pixels round a dragged dot go with it, most at the dot and less
 * further out, so the picture stretches smoothly and stays joined to what's round it; a dot that hasn't moved
 * holds the pixels round it in place. A dot dragged between two others instead makes a point of the edge through
 * them (L - A - R becomes L - B - R), filling what's between (fillBetween). Coordinates are in the shape's own
 * units (its `dims`), not the picture's pixels.
 */

export type WarpDot = {
  id: string;
  ox: number;
  oy: number;
  x: number;
  y: number;
};

/** How far a dot's pull reaches, as a share of the picture's longer side (where it's about 60% weaker) */
export const WARP_REACH = 0.12;
/**
 * A smooth pull reaches at least this share of how far its dot was dragged: any less and a long drag folds the
 * picture back on itself (the pixels behind the dot come from further ahead, so it seems to go against the drag)
 */
const REACH_PER_DRAG = 0.75;

/** How far a dot pulls: the usual reach, or more for a long drag */
function reachOf(dot: WarpDot, reach: number) {
  return Math.max(reach, Math.hypot(dot.x - dot.ox, dot.y - dot.oy) * REACH_PER_DRAG);
}


/** The convex hull of some points, anticlockwise (monotone chain) */
function convexHull(points: number[][]) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: number[][] = [], upper: number[][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Whether (x, y) is in the convex hull, or within `margin` of it */
function nearHull(hull: number[][], x: number, y: number, margin: number) {
  let inside = hull.length >= 3;
  let nearest = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [x1, y1] = hull[i], [x2, y2] = hull[(i + 1) % hull.length];
    if ((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1) < 0) inside = false;
    const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
    const t = Math.min(1, Math.max(0, ((x - x1) * dx + (y - y1) * dy) / len2));
    nearest = Math.min(nearest, Math.hypot(x - x1 - t * dx, y - y1 - t * dy));
  }
  return inside || nearest <= margin;
}

// Two dots are either side of one between them when they're more than about 25 degrees apart round it
const BESIDE_COS = 0.9;

// Which dots are between two others, worked out once per set of dots (it's asked for every pixel)
const betweenCache = new WeakMap<readonly WarpDot[], Set<string>>();
function isBetween(dot: WarpDot, dots: readonly WarpDot[]) {
  let ids = betweenCache.get(dots);
  if (!ids) {
    ids = new Set(dots.filter((d) => besideDots(d, dots)).map((d) => d.id));
    betweenCache.set(dots, ids);
  }
  return ids.has(dot.id);
}

/**
 * The two dots either side of a dragged one, as they were put down: the nearest other dot, and the nearest one
 * well round from that one (BESIDE_COS). None if it hasn't one each side.
 */
function besideDots(dot: WarpDot, dots: readonly WarpDot[]): [WarpDot, WarpDot] | null {
  const others = dots
    .filter((d) => d.id !== dot.id)
    .sort((a, b) => Math.hypot(a.ox - dot.ox, a.oy - dot.oy) - Math.hypot(b.ox - dot.ox, b.oy - dot.oy));
  const first = others[0];
  if (!first) return null;
  // (The other far enough round from the first: a dot put a little inside an edge, between two just outside it,
  // has them both outward of it, but well apart)
  const fx = first.ox - dot.ox, fy = first.oy - dot.oy, fLen = Math.hypot(fx, fy) || 1;
  const second = others.find((d) => {
    if (d === first) return false;
    const dx = d.ox - dot.ox, dy = d.oy - dot.oy;
    return (dx * fx + dy * fy) / ((Math.hypot(dx, dy) || 1) * fLen) < BESIDE_COS;
  });
  return second ? [first, second] : null;
}

/**
 * Where a smooth drag sends the pixel at (qx, qy) of the picture as it was, less where it was: the pixel under a
 * dot when it was put down (A) goes all the way to where it's dragged (B), those round it part of the way, less the
 * further out, and two dragged together don't add up to more than either. A dot left where it was holds what's
 * round it. (A dot between two others is filled in instead: fillBetween.)
 */
function smoothMoveFrom(dots: readonly WarpDot[], qx: number, qy: number, reach: number) {
  let dx = 0, dy = 0, total = 0, longest = 0;
  for (const dot of dots) {
    const mx = dot.x - dot.ox, my = dot.y - dot.oy;
    if (!mx && !my) continue;
    // (One between two others doesn't stretch the picture: what's between its old and new edge is filled in)
    if (isBetween(dot, dots)) continue;
    const r = reachOf(dot, reach);
    const k = Math.exp(-((qx - dot.ox) ** 2 + (qy - dot.oy) ** 2) / (2 * r * r));
    dx += k * mx;
    dy += k * my;
    total += k;
    longest = Math.max(longest, Math.hypot(mx, my));
  }
  if (!total) return { dx: 0, dy: 0 };
  // (A held dot's hold reaches as far as the longest round pull, so it doesn't fold the picture round it)
  const holdReach = Math.max(reach, longest * REACH_PER_DRAG);
  let hold = 1;
  for (const dot of dots) {
    if (dot.x === dot.ox && dot.y === dot.oy) {
      hold *= 1 - Math.exp(-((qx - dot.ox) ** 2 + (qy - dot.oy) ** 2) / (2 * holdReach * holdReach));
    }
  }
  const norm = Math.max(1, total);
  return { dx: (hold * dx) / norm, dy: (hold * dy) / norm };
}

/**
 * How far the pixel now at (px, py) has come: it's at where it came from plus how far that was moved, so where it
 * came from is solved for (Newton's method, as a short fade can stretch steeply; it settles since no pull folds the
 * picture)
 */
export function displacementAt(dots: readonly WarpDot[], px: number, py: number, reach: number) {
  const tx = px, ty = py;
  // (Where (qx, qy) ends up, less where it should)
  const miss = (qx: number, qy: number) => {
    const move = smoothMoveFrom(dots, qx, qy, reach);
    return { x: qx + move.dx - tx, y: qy + move.dy - ty };
  };
  const start = smoothMoveFrom(dots, tx, ty, reach);
  let qx = tx - start.dx, qy = ty - start.dy;
  const h = 0.25;
  for (let i = 0; i < 30; i++) {
    const f = miss(qx, qy);
    if (Math.abs(f.x) < 1e-3 && Math.abs(f.y) < 1e-3) break;
    const fx = miss(qx + h, qy), fy = miss(qx, qy + h);
    const a = (fx.x - f.x) / h, b = (fy.x - f.x) / h, c = (fx.y - f.y) / h, d = (fy.y - f.y) / h;
    const det = a * d - b * c;
    let sx: number, sy: number;
    if (Math.abs(det) > 1e-6) {
      sx = (d * f.x - b * f.y) / det;
      sy = (a * f.y - c * f.x) / det;
    } else {
      sx = f.x * 0.5;
      sy = f.y * 0.5;
    }
    // (No step longer than the picture could need, in case it's flat where it is)
    const len = Math.hypot(sx, sy), cap = 50 * reach;
    if (len > cap) { sx *= cap / len; sy *= cap / len; }
    qx -= sx;
    qy -= sy;
  }
  return { dx: px - qx, dy: py - qy };
}

// How near (summed over red, green and blue) a pixel's colour must be to a photo's background to count as it
const BACKGROUND_MATCH = 60;

// Whether a picture is a whole photo: solid all over within any clear room round it (worked out once a picture)
const wholePhotos = new WeakMap<ImageData, boolean>();
export function isWholePhoto(base: ImageData) {
  let whole = wholePhotos.get(base);
  if (whole === undefined) {
    const { width, height, data } = base;
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] >= 128) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    let clear = 0, all = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      all++;
      if (data[(y * width + x) * 4 + 3] < 128) clear++;
    }
    whole = all > 0 && clear < 0.005 * all;
    wholePhotos.set(base, whole);
  }
  return whole;
}

/**
 * fillBetween in a whole photo: the garment the dots are on is the side of the line between the side dots facing
 * the middle of the picture (a photo's colours on either side tell too little: the dots may be on a pale edge). Dragged out of it, what's between the old edge (L - A - R) and the new one
 * (L - B - R) is the garment, mirrored across the old edge (over whatever was there); dragged into it, white.
 */
function fillBetweenInPhoto(base: ImageData, out: ImageData, dot: WarpDot, [l, r]: [WarpDot, WarpDot], units: number) {
  const { width, height, data } = base;
  const ax = dot.ox * units, ay = dot.oy * units, bx = dot.x * units, by = dot.y * units;
  const lx = l.ox * units, ly = l.oy * units, rx = r.ox * units, ry = r.oy * units;
  const pixelAt = (x: number, y: number) => {
    const ix = Math.round(x), iy = Math.round(y);
    return ix < 0 || iy < 0 || ix >= width || iy >= height ? -1 : (iy * width + ix) * 4;
  };
  const sLen = Math.hypot(lx - rx, ly - ry) || 1;
  const nx = -(ly - ry) / sLen, ny = (lx - rx) / sLen;
  // (The garment's in the middle of a garment photo: the side of the line facing the picture's middle)
  const inward = (width / 2 - ax) * nx + (height / 2 - ay) * ny >= 0 ? 1 : -1;
  const out_ = (bx - ax) * nx * inward + (by - ay) * ny * inward < 0;
  const mirror = (x: number, y: number, x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
    const t = ((x - x1) * dx + (y - y1) * dy) / len2;
    return [2 * (x1 + t * dx) - x, 2 * (y1 + t * dy) - y];
  };
  const side = (x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const lSide = side(lx, ly);
  const poly = [[lx, ly], [bx, by], [rx, ry], [ax, ay]];
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(width - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(height - 1, Math.ceil(Math.max(...ys)));
  const centre = pixelAt(ax, ay);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5, cy = y + 0.5;
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (!inside) continue;
      const k = (y * width + x) * 4;
      if (!out_) {
        out.data.set([255, 255, 255, 255], k);
        continue;
      }
      const [mx, my] =
        side(cx, cy) * lSide >= 0 ? mirror(cx, cy, lx, ly, ax, ay) : mirror(cx, cy, ax, ay, rx, ry);
      const m = pixelAt(mx - 0.5, my - 0.5);
      const from = m >= 0 ? m : centre;
      if (from >= 0) for (let ch = 0; ch < 4; ch++) out.data[k + ch] = data[from + ch];
    }
  }
}

/**
 * The background colour of a picture that's an uncut photo (a solid rectangle, within any clear room round it,
 * whose left and right edges are all near one colour); null for a cut-out
 */
const backgrounds = new WeakMap<ImageData, [number, number, number] | null>();
export function photoBackground(base: ImageData): [number, number, number] | null {
  if (!backgrounds.has(base)) backgrounds.set(base, findPhotoBackground(base));
  return backgrounds.get(base) ?? null;
}

function findPhotoBackground({ width, height, data }: ImageData): [number, number, number] | null {
  const lefts: number[] = [], rights: number[] = [], colours: number[][] = [];
  const rowStep = Math.max(1, Math.floor(height / 40));
  for (let y = 0; y < height; y += rowStep) {
    let left = -1, right = -1;
    for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] >= 128) { left = x; break; }
    if (left < 0) continue;
    for (let x = width - 1; x >= 0; x--) if (data[(y * width + x) * 4 + 3] >= 128) { right = x; break; }
    lefts.push(left);
    rights.push(right);
    for (const x of [left, right]) colours.push([...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)]);
  }
  if (lefts.length < 5) return null;
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const straight = (v: number[]) => {
    const m = median(v);
    return v.filter((x) => Math.abs(x - m) <= 2).length >= 0.9 * v.length;
  };
  if (!straight(lefts) || !straight(rights)) return null;
  const bg = [0, 1, 2].map((ch) => median(colours.map((c) => c[ch]))) as [number, number, number];
  const near = colours.filter(
    (c) => Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]) < BACKGROUND_MATCH,
  );
  if (near.length < 0.8 * colours.length) return null;
  // (And something else is in it: a picture all of the one colour is the thing itself)
  let solid = 0, matching = 0;
  for (let k = 0; k < data.length; k += 16) {
    if (data[k + 3] < 128) continue;
    solid++;
    if (Math.abs(data[k] - bg[0]) + Math.abs(data[k + 1] - bg[1]) + Math.abs(data[k + 2] - bg[2]) < BACKGROUND_MATCH) matching++;
  }
  return matching < 0.85 * solid ? bg : null;
}

/**
 * A dot dragged between two others (L and R): the outline through them is now L - B - R. What's clear inside it
 * (near it: out to past where A was) is filled from the picture on the other side of the old edge: a pixel on L's
 * side of A - B takes the colour of its mirror across L - A, one on R's side its mirror across A - R (so the
 * picture's own pattern carries on into it), or where that's off the picture the colour just behind A. The picture
 * that's outside it, between the side dots, is painted white: a neckline's middle pulled down makes a V.
 */
function fillBetween(base: ImageData, out: ImageData, dot: WarpDot, [l, r]: [WarpDot, WarpDot], units: number) {
  const { width, height, data } = base;
  const ax = dot.ox * units, ay = dot.oy * units, bx = dot.x * units, by = dot.y * units;
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 0.5) return;
  const ux = (bx - ax) / len, uy = (by - ay) / len;
  const pixelAt = (x: number, y: number) => {
    const ix = Math.round(x), iy = Math.round(y);
    return ix < 0 || iy < 0 || ix >= width || iy >= height ? -1 : (iy * width + ix) * 4;
  };
  // (The picture itself: not clear, and not its photo's background, if it's an uncut photo)
  const background = photoBackground(base);
  // A whole photo (solid all over, on a busy background) has nothing clear to go by
  if (!background && isWholePhoto(base)) return fillBetweenInPhoto(base, out, dot, [l, r], units);
  const opaque = (k: number) =>
    k >= 0 &&
    data[k + 3] >= 128 &&
    !(background &&
      Math.abs(data[k] - background[0]) + Math.abs(data[k + 1] - background[1]) + Math.abs(data[k + 2] - background[2]) <
        BACKGROUND_MATCH);
  // The colour: the first solid pixel just behind A, looking back from B
  let colour = -1;
  for (let step = 1; step <= Math.max(3, 0.03 * Math.max(width, height)); step++) {
    const k = pixelAt(ax - ux * step, ay - uy * step);
    if (opaque(k)) { colour = k; break; }
  }
  // Which side of the line between the side dots is outside the picture: the side that's clearly emptier over a
  // stretch out from A (sheer fabric has clear gaps in it, so not just the first clear pixel's), else the
  // emptier one at all
  const sx = l.ox * units - r.ox * units, sy = l.oy * units - r.oy * units;
  const sLen = Math.hypot(sx, sy) || 1;
  const nx = -sy / sLen, ny = sx / sLen;
  // (Out past where A is from that line, however far in it was put)
  const aOff = Math.abs((ax - l.ox * units) * nx + (ay - l.oy * units) * ny);
  const span = Math.max(6, Math.round(0.08 * Math.max(width, height)), Math.round(2 * aOff + 4));
  const solidity = (dir: number) => {
    let sum = 0;
    for (let step = 1; step <= span; step++) {
      const k = pixelAt(ax + nx * dir * step, ay + ny * dir * step);
      if (opaque(k)) sum += data[k + 3] / 255;
    }
    return sum / span;
  };
  const plus = solidity(1), minus = solidity(-1);
  // (Neither emptier: taken as dragged out)
  const outside = plus < minus ? 1 : plus > minus ? -1 : Math.sign((bx - ax) * nx + (by - ay) * ny) || 1;
  // (How far the edge is beyond A on the outside: the first clear pixel that way)
  let edgeDepth = 0;
  for (let step = 1; step <= span; step++) {
    edgeDepth = step + 1;
    if (!opaque(pixelAt(ax + nx * outside * step, ay + ny * outside * step))) break;
  }
  // (The mirror of (x, y) across the line through (x1, y1) and (x2, y2))
  const mirror = (x: number, y: number, x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
    const t = ((x - x1) * dx + (y - y1) * dy) / len2;
    const fx = x1 + t * dx, fy = y1 + t * dy;
    return [2 * fx - x, 2 * fy - y];
  };
  const lx = l.ox * units, ly = l.oy * units, rx = r.ox * units, ry = r.oy * units;
  const side = (x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const lSide = side(lx, ly);
  const off = (x: number, y: number) => Math.abs((x - lx) * nx + (y - ly) * ny);
  // The new outline through the three dots, L - B - R, closed off inward: what's in it is the picture now
  const deep = Math.max(span, 2 * off(ax, ay), 2 * off(bx, by)) + 2;
  const inX = -nx * outside, inY = -ny * outside;
  const shape = [[lx, ly], [bx, by], [rx, ry], [rx + inX * deep, ry + inY * deep], [lx + inX * deep, ly + inY * deep]];
  // Fill only near it (out to past A), so the picture's own holes further in stay
  const near = Math.max(span, 2 * off(ax, ay)) + 2;
  const fillable = [[lx, ly], [bx, by], [rx, ry], [rx + inX * near, ry + inY * near], [lx + inX * near, ly + inY * near]];
  // And what was the picture between the side dots, out to its edge (so no strip is left between the dots and it)
  const outX = nx * outside * edgeDepth, outY = ny * outside * edgeDepth;
  const band = [[lx + outX, ly + outY], [rx + outX, ry + outY], [rx + inX * deep, ry + inY * deep], [lx + inX * deep, ly + inY * deep]];
  const within = (poly: number[][], cx: number, cy: number) => {
    // (Inside: an odd number of edges crossed going right from the point)
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  // Nothing changes outside what the dots enclose (the side dots, where the dragged one was and is, and the edge
  // between the side dots), and a little round it: a gap in the picture further off stays as it is
  const hull = convexHull([[lx, ly], [rx, ry], [ax, ay], [bx, by], [lx + outX, ly + outY], [rx + outX, ry + outY]]);
  const margin = Math.max(2, 0.03 * Math.max(width, height));
  const all = hull.map(([x, y]) => [x, y]).flatMap(([x, y]) => [[x - margin, y - margin], [x + margin, y + margin]]);
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(width - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(height - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5, cy = y + 0.5;
      const k = (y * width + x) * 4;
      if (!nearHull(hull, cx, cy, margin)) continue;
      if (within(shape, cx, cy)) {
        // Inside the new outline and clear: filled from the fabric
        if (opaque(k) || colour < 0 || !within(fillable, cx, cy)) continue;
        const [mx, my] =
          side(cx, cy) * lSide >= 0 ? mirror(cx, cy, lx, ly, ax, ay) : mirror(cx, cy, ax, ay, rx, ry);
        const m = pixelAt(mx - 0.5, my - 0.5);
        const from = opaque(m) ? m : colour;
        for (let ch = 0; ch < 4; ch++) out.data[k + ch] = data[from + ch];
      } else if (within(band, cx, cy) && opaque(k)) {
        // The picture outside the new outline, between the side dots: painted white
        out.data.set([255, 255, 255, 255], k);
      }
    }
  }
}

/**
 * The picture reshaped by its dots. `base` is the picture as it was before any dragging; `units` is how many of
 * its pixels make one shape unit (its width over the shape's `dims.width`). Each pixel of the result is taken from
 * where it came from (its position less the displacement there), smoothly between pixels.
 */
export function warpPixels(base: ImageData, dots: readonly WarpDot[], units: number, longSide: number): ImageData {
  const { width, height, data } = base;
  const out = new ImageData(width, height);
  const moved = dots.filter((d) => d.x !== d.ox || d.y !== d.oy);
  if (!moved.length) {
    out.data.set(data);
    return out;
  }
  const reach = WARP_REACH * longSide;
  // (Only pixels within a few reaches of a moved dot can move; the rest are copied as they are)
  const margin = Math.max(reach, ...moved.map((d) => reachOf(d, reach))) * 3.5;
  out.data.set(data);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  // (All the dots: a dragged one between two others reshapes as far as them)
  for (const d of dots) {
    minX = Math.min(minX, d.x, d.ox); maxX = Math.max(maxX, d.x, d.ox);
    minY = Math.min(minY, d.y, d.oy); maxY = Math.max(maxY, d.y, d.oy);
  }
  const x0 = Math.max(0, Math.floor((minX - margin) * units)), x1 = Math.min(width - 1, Math.ceil((maxX + margin) * units));
  const y0 = Math.max(0, Math.floor((minY - margin) * units)), y1 = Math.min(height - 1, Math.ceil((maxY + margin) * units));
  const sample = (sx: number, sy: number, k: number) => {
    if (sx < 0 || sy < 0 || sx > width - 1 || sy > height - 1) {
      out.data[k] = out.data[k + 1] = out.data[k + 2] = out.data[k + 3] = 0;
      return;
    }
    const ix = Math.floor(sx), iy = Math.floor(sy);
    const fx = sx - ix, fy = sy - iy;
    const ix1 = Math.min(width - 1, ix + 1), iy1 = Math.min(height - 1, iy + 1);
    const a = (iy * width + ix) * 4, b = (iy * width + ix1) * 4, c = (iy1 * width + ix) * 4, d = (iy1 * width + ix1) * 4;
    // (Colour weighted by alpha, so see-through pixels' colour doesn't bleed into the edge)
    const wa = (1 - fx) * (1 - fy) * data[a + 3], wb = fx * (1 - fy) * data[b + 3];
    const wc = (1 - fx) * fy * data[c + 3], wd = fx * fy * data[d + 3];
    const alpha = wa + wb + wc + wd;
    out.data[k + 3] = alpha;
    if (alpha > 0) {
      for (let ch = 0; ch < 3; ch++) {
        out.data[k + ch] = (wa * data[a + ch] + wb * data[b + ch] + wc * data[c + ch] + wd * data[d + ch]) / alpha;
      }
    }
  };
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const { dx, dy } = displacementAt(dots, x / units, y / units, reach);
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
      sample(x - dx * units, y - dy * units, (y * width + x) * 4);
    }
  }
  for (const dot of moved) {
    const beside = besideDots(dot, dots);
    if (beside) fillBetween(base, out, dot, beside, units);
  }
  return out;
}

// The picture's pixels as it was before any dragging, read once per picture
const bases = new Map<string, Promise<ImageData>>();
function basePixels(src: string): Promise<ImageData> {
  let cached = bases.get(src);
  if (!cached) {
    cached = new Promise<ImageData>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return reject(new Error("No 2D canvas"));
        ctx.drawImage(img, 0, 0);
        resolve(ctx.getImageData(0, 0, canvas.width, canvas.height));
      };
      img.onerror = () => reject(new Error("Could not read the picture to reshape"));
      img.src = src;
    });
    bases.set(src, cached);
    // (A handful of pictures at most: the ones being reshaped now)
    if (bases.size > 8) bases.delete(bases.keys().next().value as string);
  }
  return cached;
}

/** The picture (`baseSrc`, as it was before any dragging) reshaped by its dots, as a PNG data URL */
export async function warpImage(baseSrc: string, dots: readonly WarpDot[], dims: { width: number; height: number }) {
  const base = await basePixels(baseSrc);
  const units = base.width / Math.max(1, dims.width);
  const warped = warpPixels(base, dots, units, Math.max(dims.width, dims.height));
  const canvas = document.createElement("canvas");
  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return baseSrc;
  ctx.putImageData(warped, 0, 0);
  return canvas.toDataURL("image/png");
}
