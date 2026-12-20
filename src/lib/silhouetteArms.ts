/**
 * The wearer's shoulders and arms checked against their silhouette in the photo (where their clothes and skin
 * are), not only the pose points: a pose point that's off (hands clasped in front, an arm against the body) tilts
 * the garment or bends its sleeve the wrong way. The silhouette's shoulder line sets how much the shoulders tilt,
 * and each elbow is kept inside its arm's outline.
 */

type Point = { x: number; y: number };
type Pair = { left: Point; right: Point };
type OptionalPair = { left: Point | null; right: Point | null };
/** The wearer's body in the photo, at any size: 1 where their clothes are, 2 where their skin is, else 0 */
export type BodyMask = { width: number; height: number; mask: Uint8Array };
/** The pose points used (0-1 of the photo's width and height) */
type Landmarks = { shoulders: Pair; shoulderEdges?: OptionalPair | null; elbows?: OptionalPair | null };

/** Columns either side of a shoulder whose silhouette top is taken (a share of the span between the shoulders) */
const SHOULDER_BAND = 0.06;
/** The silhouette's shoulder line and the pose's differing by more than this (degrees): the silhouette's tilt used */
const TILT_TOLERANCE = 3;
/** The most the silhouette tilts the shoulders (degrees): more is taken as hair or a hand over a shoulder */
const MOST_TILT = 10;
/** An arm's half width, as a share of the span between the shoulders */
const ARM_HALF = 0.09;
/** How far out past its shoulder an arm's outline is looked for (a share of the span between the shoulders) */
const ARM_REACH = 0.7;
/** A gap in the silhouette this wide (pixels of the mask) is bridged going out along a row */
const BRIDGED = 2;

export function withSilhouette<T extends Landmarks>(landmarks: T, body: BodyMask): T {
  const { width, height, mask } = body;
  if (!width || !height || mask.length < width * height) return landmarks;
  const inBody = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] !== 0;
  const px = (p: Point) => ({ x: p.x * width, y: p.y * height });
  const left = px(landmarks.shoulders.left), right = px(landmarks.shoulders.right);
  const span = Math.hypot(right.x - left.x, right.y - left.y);
  if (span < 4) return landmarks;
  let result = landmarks;

  // The silhouette's top at each shoulder (the median over a band of columns), searched down to a span below it
  const topAt = (shoulder: Point) => {
    const half = Math.max(1, Math.round(span * SHOULDER_BAND));
    const tops: number[] = [];
    const bottom = Math.min(height - 1, Math.round(shoulder.y + span));
    for (let x = Math.round(shoulder.x) - half; x <= Math.round(shoulder.x) + half; x++) {
      if (x < 0 || x >= width) continue;
      for (let y = 0; y <= bottom; y++) {
        if (inBody(x, y)) {
          tops.push(y);
          break;
        }
      }
    }
    if (tops.length < half) return null;
    tops.sort((a, b) => a - b);
    return tops[Math.floor(tops.length / 2)];
  };
  const topLeft = topAt(left), topRight = topAt(right);
  if (topLeft !== null && topRight !== null) {
    const degrees = (dy: number) => Math.atan2(dy, Math.abs(right.x - left.x)) * 180 / Math.PI;
    const silhouetteTilt = degrees(topRight - topLeft), poseTilt = degrees(right.y - left.y);
    if (Math.abs(silhouetteTilt) <= MOST_TILT && Math.abs(silhouetteTilt - poseTilt) > TILT_TOLERANCE) {
      // (The shoulder nearer its silhouette's top kept, a point put too low being the likelier mistake; the
      // other as far below its own top)
      const below = Math.min(left.y - topLeft, right.y - topRight);
      const moveLeft = (topLeft + below - left.y) / height, moveRight = (topRight + below - right.y) / height;
      const moved = (p: Point | null | undefined, by: number) => (p ? { x: p.x, y: p.y + by } : null);
      result = {
        ...result,
        shoulders: {
          left: moved(landmarks.shoulders.left, moveLeft)!,
          right: moved(landmarks.shoulders.right, moveRight)!,
        },
        ...(landmarks.shoulderEdges ? {
          shoulderEdges: {
            left: moved(landmarks.shoulderEdges.left, moveLeft),
            right: moved(landmarks.shoulderEdges.right, moveRight),
          },
        } : {}),
      };
    }
  }

  // Each elbow inside its arm's outline: an arm's half width in from the silhouette's outer edge at its height
  if (landmarks.elbows) {
    const elbows = { ...landmarks.elbows };
    const armHalf = span * ARM_HALF;
    for (const side of ["left", "right"] as const) {
      const elbow = landmarks.elbows[side];
      if (!elbow) continue;
      const shoulder = side === "left" ? left : right;
      const out = (side === "left") === (left.x < right.x) ? -1 : 1;
      const at = px(elbow);
      const row = Math.round(at.y);
      if (row < 0 || row >= height) continue;
      // (Out from the shoulder's line to the outline's last edge on that side, bridging small gaps)
      const limit = shoulder.x + out * span * ARM_REACH;
      let edge: number | null = null, gap = 0;
      for (let x = Math.round(shoulder.x); out < 0 ? x >= limit : x <= limit; x += out) {
        if (inBody(x, row)) {
          edge = x;
          gap = 0;
        } else if (edge !== null && ++gap > BRIDGED) break;
      }
      if (edge === null) continue;
      const centre = edge - out * armHalf;
      // (Outside the outline, or further in than an arm's width: moved onto the arm)
      const beyond = (at.x - edge) * out;
      if (beyond > 0 || beyond < -armHalf * 3) elbows[side] = { x: centre / width, y: elbow.y };
    }
    result = { ...result, elbows };
  }
  return result;
}
