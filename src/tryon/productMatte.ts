/** Remove connected light-neutral product-background remnants in a narrow mask boundary band.
 * Bright neutral garments are deliberately excluded: their boundary needs manual segmentation. */
export function refineProductMatte(rgba: Uint8ClampedArray, w: number, h: number) {
  const n = w * h, distance = new Uint16Array(n), band = Math.max(3, Math.round(Math.max(w, h) * 0.022));
  const neutral = (i: number) => {
    const k = i * 4, lo = Math.min(rgba[k], rgba[k + 1], rgba[k + 2]), hi = Math.max(rgba[k], rgba[k + 1], rgba[k + 2]);
    return lo >= 180 && hi - lo <= 24;
  };
  for (let i = 0; i < n; i++) distance[i] = rgba[i * 4 + 3] < 16 ? 0 : band + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x) distance[i] = Math.min(distance[i], distance[i - 1] + 1);
    if (y) distance[i] = Math.min(distance[i], distance[i - w] + 1);
    if (!x || !y || x === w - 1 || y === h - 1) distance[i] = Math.min(distance[i], 1);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x + 1 < w) distance[i] = Math.min(distance[i], distance[i + 1] + 1);
    if (y + 1 < h) distance[i] = Math.min(distance[i], distance[i + w] + 1);
  }
  let core = 0, distinct = 0;
  for (let i = 0; i < n; i += 3) if (distance[i] > band && rgba[i * 4 + 3] >= 128) { core++; if (!neutral(i)) distinct++; }
  if (!core || distinct / core < 0.7) return { removed: 0 };
  const seen = new Uint8Array(n), queue = new Int32Array(n); let tail = 0, removed = 0;
  const seed = (i: number) => { if (!seen[i] && (rgba[i * 4 + 3] < 16 || (distance[i] <= band && neutral(i)))) { seen[i] = 1; queue[tail++] = i; } };
  for (let i = 0; i < n; i++) if (!distance[i]) seed(i);
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], x = i % w;
    if (rgba[i * 4 + 3]) { rgba[i * 4 + 3] = 0; removed++; }
    for (const j of [x ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n) seed(j);
  }
  // Coarse semantic masks can surround isolated checkerboard islands with a thin fabric bridge.
  // This pass is used only for opaque product sources; true-alpha artwork bypasses neutral cleanup.
  for (let i = 0; i < n; i++) if (distance[i] <= band && rgba[i * 4 + 3] && neutral(i)) { rgba[i * 4 + 3] = 0; removed++; }
  // Subpixel feather only on retained fabric's outermost native pixels, never on RGB/body layers.
  const alpha = new Uint8Array(n); for (let i = 0; i < n; i++) alpha[i] = rgba[i * 4 + 3];
  for (let y = 1; y + 1 < h; y++) for (let x = 1; x + 1 < w; x++) {
    const i = y * w + x;
    if (alpha[i] && (!alpha[i - 1] || !alpha[i + 1] || !alpha[i - w] || !alpha[i + w])) {
      const coverage = (alpha[i - 1] + alpha[i + 1] + alpha[i - w] + alpha[i + w]) / (4 * 255);
      rgba[i * 4 + 3] = Math.round(alpha[i] * (0.5 + 0.5 * coverage));
    }
  }
  return { removed };
}

/** Straight-alpha filtering must sample fabric RGB outside the silhouette, never baked white squares.
 * Alpha is unchanged: padding is invisible until texture interpolation/mipmapping samples an edge. */
export function padTransparentColors(rgba: Uint8ClampedArray, w: number, h: number, radius = 8) {
  const n = w * h, distance = new Uint8Array(n).fill(255), queue = new Int32Array(n); let tail = 0;
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3] >= 128) { distance[i] = 0; queue[tail++] = i; }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], x = i % w;
    if (distance[i] >= radius) continue;
    for (const j of [x ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= n || distance[j] !== 255) continue;
      distance[j] = distance[i] + 1; queue[tail++] = j;
      if (!rgba[j * 4 + 3]) { rgba[j * 4] = rgba[i * 4]; rgba[j * 4 + 1] = rgba[i * 4 + 1]; rgba[j * 4 + 2] = rgba[i * 4 + 2]; }
    }
  }
}
