/**
 * Widening a fitted garment's body so it covers the wearer's own clothes in the photo, edge to edge: each row of
 * the garment's body is stretched out (never narrowed) to the edges of the clothes under it, so none of them
 * shows beside it. Only as far as the wearer's torso goes (their arms, in sleeves of their own, aren't covered by
 * the body), and not at the shoulders, which stay where they were fitted.
 */

/** Where the mesh is placed: the shapes of the photo-try-on page (x, y in 0-1 of the photo; scale of its
 * width; rotation in degrees) */
export type Placement = { x: number; y: number; scale: number; rotation: number };
/** The wearer's own clothes in the photo, 1 where they are (2 where their skin is), at any size */
export type ClothesMask = { width: number; height: number; mask: Uint8Array };
/** The wearer's torso, in photo pixels: its middle and how far either side of it the body can be widened to */
export type TorsoReach = { centerX: number; halfWidth: number };
/** How far out (photo pixels) the hidden side reaches, when further than its usual reach: the wearer's arm under
 * a drape hanging over it, to its elbow */
export type SideReach = { left?: number; right?: number };

/** The most a row's body is widened by, either side of its middle */
const MOST_WIDENING = 1.25;
/** Rows from the top of the body, as a share of its rows, blended in from no widening (the shoulders and bust,
 * keeping the garment's own shape there) to all */
const SHOULDER_ROWS = 0.35;
/** Rows either side a row's widening is averaged over (no ripples from one row to the next) */
const SMOOTHING_ROWS = 3;
/** A side whose shoulder the garment's photo hid (a saree's pallu side): widened this much at most, over the
 * wearer's skin too (their bare shoulder and arm), all the way up, and this much further out than the torso */
const MOST_HIDDEN_SIDE_WIDENING = 2.5;
const HIDDEN_SIDE_REACH = 1.3;
/** A gap in the clothes this wide (a share of the mask's width) is bridged on the way out to their edge */
const BRIDGED_GAP = 0.01;

/**
 * The body's vertices (and the sleeves', moved with its edges) widened to cover the clothes. vertices: x, y, z
 * of each vertex of the mesh in its own units (a row-major grid, columns vertices a row); isBody(i): whether
 * vertex i is the garment's body. view: the photo's size in pixels.
 */
export function coverClothes(
  vertices: Float32Array,
  isBody: (i: number) => boolean,
  columns: number,
  placement: Placement,
  view: { width: number; height: number },
  clothes: ClothesMask,
  torso: TorsoReach,
  hiddenSide: "left" | "right" | null = null,
  sideReach: SideReach = {},
): Float32Array {
  const count = vertices.length / 3;
  const rows = Math.floor(count / columns);
  const angle = (placement.rotation * Math.PI) / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const size = placement.scale * view.width;
  if (!(size > 0) || rows < 2) return vertices;
  // (The mesh's own units to the photo's pixels and back)
  const toPhoto = (x: number, y: number) => ({
    x: placement.x * view.width + size * (x * cos + y * sin),
    y: placement.y * view.height + size * (x * sin - y * cos),
  });
  const toMeshX = (px: number, py: number) => {
    const dx = (px - placement.x * view.width) / size, dy = (py - placement.y * view.height) / size;
    return cos * dx + sin * dy;
  };
  // (Clothes; on a hidden side, skin too)
  const isClothes = (px: number, py: number, skinToo = false) => {
    const mx = Math.floor((px / view.width) * clothes.width), my = Math.floor((py / view.height) * clothes.height);
    if (mx < 0 || my < 0 || mx >= clothes.width || my >= clothes.height) return false;
    const value = clothes.mask[my * clothes.width + mx];
    return value === 1 || (skinToo && value === 2);
  };
  const hidden = (direction: number) => (direction < 0 ? hiddenSide === "left" : hiddenSide === "right");
  const step = view.width / clothes.width;
  const bridge = Math.max(1, Math.round(clothes.width * BRIDGED_GAP));
  // How far the clothes reach from a point, along a row of the photo, one way (bridging small gaps); limited to
  // the torso
  const clothesEdge = (px: number, py: number, direction: number) => {
    const usual = torso.centerX + direction * torso.halfWidth * (hidden(direction) ? HIDDEN_SIDE_REACH : 1);
    const further = hidden(direction) ? (direction < 0 ? sideReach.left : sideReach.right) : undefined;
    const limit = further === undefined ? usual : direction < 0 ? Math.min(usual, further) : Math.max(usual, further);
    let edge = px, gap = 0;
    for (let x = px; direction < 0 ? x >= limit : x <= limit; x += direction * step) {
      if (isClothes(x, py, hidden(direction))) {
        edge = x;
        gap = 0;
      } else if (++gap > bridge) break;
    }
    return direction < 0 ? Math.max(edge, limit) : Math.min(edge, limit);
  };

  // Each row's body: its extent and how much each side is widened
  type Row = { left: number; right: number; middle: number; kLeft: number; kRight: number };
  const found: (Row | null)[] = [];
  for (let r = 0; r < rows; r++) {
    let left = Infinity, right = -Infinity, ySum = 0, n = 0;
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      if (!isBody(i)) continue;
      const x = vertices[i * 3];
      left = Math.min(left, x);
      right = Math.max(right, x);
      ySum += vertices[i * 3 + 1];
      n++;
    }
    if (!n || right - left <= 0) {
      found.push(null);
      continue;
    }
    const middle = (left + right) / 2, y = ySum / n;
    let kLeft = 1, kRight = 1;
    const centre = toPhoto(middle, y);
    // (A row out of the photo: unknown, taken from the rows near it)
    if (centre.y < 0 || centre.y >= view.height || centre.x < 0 || centre.x >= view.width) {
      kLeft = kRight = NaN;
    } else if (isClothes(centre.x, centre.y, hiddenSide !== null)) {
      const leftEdge = toMeshX(clothesEdge(centre.x, centre.y, -1), centre.y);
      const rightEdge = toMeshX(clothesEdge(centre.x, centre.y, 1), centre.y);
      kLeft = Math.min(hidden(-1) ? MOST_HIDDEN_SIDE_WIDENING : MOST_WIDENING, Math.max(1, (middle - leftEdge) / (middle - left)));
      kRight = Math.min(hidden(1) ? MOST_HIDDEN_SIDE_WIDENING : MOST_WIDENING, Math.max(1, (rightEdge - middle) / (right - middle)));
    }
    found.push({ left, right, middle, kLeft, kRight });
  }
  const bodyRows = found.map((row, r) => (row ? r : -1)).filter((r) => r >= 0);
  if (!bodyRows.length) return vertices;
  const first = bodyRows[0], last = bodyRows[bodyRows.length - 1];
  const out = vertices.slice();
  for (let r = first; r <= last; r++) {
    const row = found[r];
    if (!row) continue;
    // (Averaged over nearby rows; blended in below the shoulders)
    let sumLeft = 0, sumRight = 0, n = 0;
    for (let k = Math.max(first, r - SMOOTHING_ROWS); k <= Math.min(last, r + SMOOTHING_ROWS); k++) {
      const near = found[k];
      if (!near || Number.isNaN(near.kLeft)) continue;
      sumLeft += near.kLeft;
      sumRight += near.kRight;
      n++;
    }
    const blend = Math.min(1, (r - first) / Math.max(1, (last - first) * SHOULDER_ROWS));
    // (A hidden side widened all the way up: its shoulder is what's to be covered)
    const kLeft = n ? 1 + (sumLeft / n - 1) * (hidden(-1) ? 1 : blend) : 1;
    const kRight = n ? 1 + (sumRight / n - 1) * (hidden(1) ? 1 : blend) : 1;
    if (kLeft === 1 && kRight === 1) continue;
    const newLeft = row.middle + (row.left - row.middle) * kLeft;
    const newRight = row.middle + (row.right - row.middle) * kRight;
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      const x = vertices[i * 3];
      // Inside the body: stretched from its middle; beyond it (a sleeve): moved out with its edge
      if (x < row.left) out[i * 3] = x + newLeft - row.left;
      else if (x > row.right) out[i * 3] = x + newRight - row.right;
      else out[i * 3] = row.middle + (x - row.middle) * (x < row.middle ? kLeft : kRight);
    }
  }
  return out;
}
