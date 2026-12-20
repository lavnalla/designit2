/**
 * Sleeves the clothing model marked as the garment's body: a draped or cape sleeve hanging beside the body (a
 * one-shoulder dress's drape) with a gap between them where the arm was. Each row's body pixels apart from the
 * torso's, outside it, are a sleeve, and so is what's joined to them above, out beyond the torso's edge there,
 * up to the shoulder. Only in the garment's upper part: lower down, a gap is a slit skirt's.
 *
 * parts: one part number a pixel (0 none, 1 arm, 2 body, 3 neck, 4 shoulders), w x h. Returns them with the
 * sleeves found marked as arm; the same array when there are none.
 */

const NONE = 0, ARM = 1, BODY = 2;
/** Share of the garment's height, from its top, where sleeves are looked for */
const SLEEVE_ROWS = 0.45;
/** A gap in a row at least this wide (a share of the garment's width) separates a sleeve from the torso */
const LEAST_GAP = 0.02;
/** A sleeve at least this many rows tall (a share of the garment's height): not edge noise */
const LEAST_SLEEVE_ROWS = 0.08;

export function withHangingSleeves(parts: Int32Array, w: number, h: number): Int32Array {
  let top = h, bottom = -1, left = w, right = -1;
  for (let p = 0; p < w * h; p++) {
    if (parts[p] === NONE) continue;
    const x = p % w, y = (p - x) / w;
    top = Math.min(top, y); bottom = Math.max(bottom, y);
    left = Math.min(left, x); right = Math.max(right, x);
  }
  if (bottom < 0) return parts;
  const middle = Math.round((left + right) / 2);
  const lastRow = Math.round(top + (bottom - top) * SLEEVE_ROWS);
  const gap = Math.max(2, Math.round((right - left + 1) * LEAST_GAP));
  const out = new Int32Array(parts);
  let any = false;
  for (const side of [-1, 1]) {
    // Each row's torso edge (where the run of garment holding the middle ends this way) and whether body pixels
    // beyond a gap past it are found
    const edge = new Int32Array(h).fill(-1);
    const seedRows: number[] = [];
    for (let y = top; y <= lastRow; y++) {
      const row = y * w;
      if (parts[row + middle] === NONE) continue;
      let x = middle;
      while (x + side >= 0 && x + side < w) {
        if (parts[row + x + side] !== NONE) { x += side; continue; }
        // (Small gaps within the torso bridged)
        let k = 1;
        while (k <= gap && x + side * k >= 0 && x + side * k < w && parts[row + x + side * k] === NONE) k++;
        if (k > gap) break;
        x += side * k;
      }
      edge[y] = x;
      for (let beyond = x + side * (gap + 1); beyond >= 0 && beyond < w; beyond += side) {
        if (parts[row + beyond] === BODY) { seedRows.push(y); break; }
      }
    }
    if (seedRows.length < Math.max(2, (bottom - top) * LEAST_SLEEVE_ROWS)) continue;
    if (seedRows.some((y) => {
      // (A side already with a sleeve marked: left as it is)
      for (let x = 0; x < w; x++) if ((x - middle) * side > 0 && parts[y * w + x] === ARM) return true;
      return false;
    })) continue;
    // The torso's edge in rows the sleeve's joined to it (above the gap): the nearest gap row's
    const firstSeed = seedRows[0];
    const torsoEdge = (y: number) => {
      if (y >= firstSeed && edge[y] >= 0) return edge[y];
      return edge[firstSeed];
    };
    // The sleeve: body pixels beyond the torso's edge, from the gap rows up to the garment's top
    const lowest = seedRows[seedRows.length - 1];
    for (let y = top; y <= lowest; y++) {
      const limit = torsoEdge(y);
      if (limit < 0) continue;
      for (let x = limit + side; x >= 0 && x < w; x += side) {
        const p = y * w + x;
        if (out[p] !== BODY) continue;
        out[p] = ARM;
        any = true;
      }
    }
  }
  return any ? out : parts;
}
