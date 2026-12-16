// Body anchors: the few points a garment is placed by, measured from MediaPipe's pose landmarks (and, for
// the waist edges, the person mask).
//
// Pure maths only: no canvas, no drawing, no Three.js. Detection (src/lib/photoParse.worker.ts) feeds it;
// the try-on, the debug overlay and any 3D rendering read its output.
//
// Coordinate space: x and y normalized to [0, 1] relative to the parsed image (the canvas made by
// toParseCanvas, not the 640x480 letterboxed preview). Origin top-left, y increasing DOWNWARD: the same
// space MediaPipe's landmarks come in. Lengths and angles are measured in pixels first, so a non-square
// photo doesn't stretch them.
//
// Left/right always mean the IMAGE's left/right, for every point (a front-facing person's right side is on
// the image's left).

import type { Landmark } from "../lib/photoTryOn";

export type Point = { x: number; y: number };

export interface BodyAnchors {
  /** Midpoint of the two shoulder joints (top of the chest), normalized [0, 1] */
  chestCenter: Point;
  /** The shoulder on the IMAGE's left (the person's right shoulder in a front-facing photo), normalized */
  shoulderLeft: Point;
  /** The shoulder on the IMAGE's right, normalized */
  shoulderRight: Point;
  /** Distance between the shoulder joints, as a fraction of the image WIDTH */
  shoulderWidth: number;
  /**
   * Tilt of the shoulder line in radians, measured in pixels: 0 = level. Positive = the image-right shoulder
   * is lower (a clockwise tilt on screen, since y points down). Always within [-PI/2, PI/2].
   */
  rollAngle: number;
  /** The lower of the two shoulders' visibility scores (0-1) */
  confidence: number;
  /** True when a shoulder landmark fell outside the image and was clamped onto its edge */
  clamped: boolean;
  /**
   * Outside edges of the shoulders, from the person mask: where the body's outline ends going outward along
   * the shoulder line from each joint (the joints sit inside the body, so a garment sized from them comes
   * out narrow). Null without a mask, when the outline runs off the image, or when the edge is implausibly
   * far out (an arm raised to the side, a bag): fall back to the joints then.
   */
  shoulderEdgeLeft: Point | null;
  shoulderEdgeRight: Point | null;
  /** Distance between the two shoulder edges, as a fraction of the image WIDTH; null unless both are found */
  outerShoulderWidth: number | null;
  /**
   * Tops of the shoulders, from the person mask: straight up from between each joint and its outside edge to
   * where the body ends (hair and face don't count). A garment's shoulder seam sits here, on top of the
   * shoulder, rather than at the joint inside it. Null without a mask, or when the top is implausibly far up
   * (a raised arm, the neck): fall back to the joints then.
   */
  shoulderTopLeft?: Point | null;
  shoulderTopRight?: Point | null;

  // The points below are null when that joint is hidden, low-confidence, or outside the image (cropped out
  // of the photo), so check each one before using it.

  /** Hip joints (MediaPipe's hip landmark: the joint, which sits inside the body below the waist) */
  hipLeft: Point | null;
  hipRight: Point | null;
  /** Midpoint of the two hips; null unless both are found */
  hipCenter: Point | null;
  elbowLeft: Point | null;
  elbowRight: Point | null;
  wristLeft: Point | null;
  wristRight: Point | null;
  /**
   * Edges of the body's outline at waist height (a little above the hips, across the body), from the person
   * mask. Null without both hips, without a mask, or when the outline runs off the image. Arms resting
   * against the body count as body, so the edge can land on the outside of the arm.
   */
  waistLeft: Point | null;
  waistRight: Point | null;
}

/** MediaPipe Pose landmark indices (person's left/right, not the image's) */
export const LANDMARK = {
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
} as const;

/** Same threshold as MIN_VISIBILITY in photoTryOn.ts, so both agree on when a joint is missing */
export const MIN_SHOULDER_VISIBILITY = 0.3;

/** HUMAN_BACKGROUND in photoTryOn.ts: the person mask's value for "not the person" */
const MASK_BACKGROUND = 0;
/** HUMAN_HAIR and HUMAN_FACE_SKIN in photoTryOn.ts: not shoulder, for the shoulder-top scan */
const MASK_HAIR = 1;
const MASK_FACE = 3;

/**
 * Furthest a shoulder's top may sit above its joint, as a fraction of the joint-to-joint width (a typical top
 * is about 0.1 up); further means the scan ran up a raised arm or the neck.
 */
const MAX_SHOULDER_TOP_REACH = 0.3;
/** The top is measured this far from the joint toward the shoulder's outside edge (0 = at the joint) */
const SHOULDER_TOP_OUTWARD = 0.6;

/** The natural waist sits this far from the hips toward the shoulders (same as waistLine in photoTryOn.ts) */
const WAIST_ABOVE_HIPS = 0.15;

/** Background pixels an edge scan steps over before calling it the edge (masks are noisy at the edges) */
const EDGE_GAP_PX = 3;

/**
 * Furthest a shoulder edge may sit outside its joint, as a fraction of the joint-to-joint width. A typical
 * edge is ~0.1 out (photoTryOn.ts assumes the outer width is 1.2x the joints'); much further means the scan
 * ran along a raised arm or into something held.
 */
const MAX_SHOULDER_EDGE_REACH = 0.35;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Anchors for one person, or null when they can't be trusted (no pose, a shoulder hidden or low-confidence,
 * bad image size, or both shoulders at the same spot). `personMask` is optional: the per-pixel human classes
 * (PhotoParse.human, imageWidth x imageHeight); without it the waist edges are null.
 */
export function detectBodyAnchors(
  pose: Landmark[] | null | undefined,
  imageWidth: number,
  imageHeight: number,
  personMask?: Uint8Array | null,
): BodyAnchors | null {
  if (!pose || pose.length <= LANDMARK.RIGHT_SHOULDER) return null;
  if (!Number.isInteger(imageWidth) || !Number.isInteger(imageHeight) || !(imageWidth > 0) || !(imageHeight > 0)) return null;

  const a = pose[LANDMARK.LEFT_SHOULDER];
  const b = pose[LANDMARK.RIGHT_SHOULDER];
  if (!a || !b) return null;
  if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) return null;

  // A landmark without a visibility score is taken as visible (same as photoTryOn.ts)
  const visibility = [a.visibility ?? 1, b.visibility ?? 1];
  if (!visibility.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) return null;
  const confidence = Math.min(...visibility);
  if (!Number.isFinite(confidence) || confidence < MIN_SHOULDER_VISIBILITY || confidence > 1) return null;

  // MediaPipe guesses landmarks past the image edge (e.g. a shoulder cropped out of frame): keep them in
  // [0, 1] as the contract requires, but flag it, since the width and angle are then less reliable
  const clamped = [a.x, a.y, b.x, b.y].some((v) => v < 0 || v > 1);
  const pa = { x: clamp01(a.x), y: clamp01(a.y) };
  const pb = { x: clamp01(b.x), y: clamp01(b.y) };

  // Name the shoulders by image position: landmark 11 is the person's left shoulder, which is on the
  // image's RIGHT when they face the camera. Ordering left-to-right keeps dx >= 0, so the angle stays near
  // 0 for a level body instead of near +/-PI (which would turn the garment upside down).
  const flip = pa.x > pb.x;
  const [left, right] = flip ? [pb, pa] : [pa, pb];

  // Measure in pixels: in normalized units a 0.1 step across is not the same length as 0.1 down
  const dxPx = (right.x - left.x) * imageWidth;
  const dyPx = (right.y - left.y) * imageHeight;
  const widthPx = Math.hypot(dxPx, dyPx);
  if (widthPx < 1) return null;

  // The other joints, sided the same way as the shoulders (the person's left arm goes with the person's
  // left shoulder). Unlike the shoulders they're optional, so a doubtful one is dropped rather than clamped.
  const joint = (index: number): Point | null => {
    const l = pose[index];
    if (!l || !Number.isFinite(l.x) || !Number.isFinite(l.y)) return null;
    const visibility = l.visibility ?? 1;
    if (!Number.isFinite(visibility) || visibility < MIN_SHOULDER_VISIBILITY || visibility > 1) return null;
    if (l.x < 0 || l.x > 1 || l.y < 0 || l.y > 1) return null;
    return { x: l.x, y: l.y };
  };
  const pair = (personLeft: number, personRight: number) => {
    const [l, r] = [joint(personLeft), joint(personRight)];
    return flip ? { left: r, right: l } : { left: l, right: r };
  };
  const hips = pair(LANDMARK.LEFT_HIP, LANDMARK.RIGHT_HIP);
  const elbows = pair(LANDMARK.LEFT_ELBOW, LANDMARK.RIGHT_ELBOW);
  const wrists = pair(LANDMARK.LEFT_WRIST, LANDMARK.RIGHT_WRIST);

  const chestCenter = midpoint(left, right);
  const hipCenter = hips.left && hips.right ? midpoint(hips.left, hips.right) : null;
  const mask = personMask && personMask.length === imageWidth * imageHeight ? personMask : null;
  const waist = hipCenter && mask ? waistEdges(mask, imageWidth, imageHeight, chestCenter, hipCenter) : null;

  // Shoulder edges (a clamped joint is a guess, so skip)
  const edgesPx =
    mask && !clamped
      ? measureShoulderEdges(
          mask,
          imageWidth,
          imageHeight,
          toPixels(left, imageWidth, imageHeight),
          toPixels(right, imageWidth, imageHeight),
        )
      : null;
  const normalize = (p: Point | null | undefined) => (p ? { x: p.x / imageWidth, y: p.y / imageHeight } : null);
  const shoulderEdgeLeft = normalize(edgesPx?.left);
  const shoulderEdgeRight = normalize(edgesPx?.right);
  const topsPx =
    mask && !clamped
      ? measureShoulderTops(
          mask,
          imageWidth,
          imageHeight,
          toPixels(left, imageWidth, imageHeight),
          toPixels(right, imageWidth, imageHeight),
          edgesPx ?? null,
        )
      : null;
  const shoulderTopLeft = normalize(topsPx?.left);
  const shoulderTopRight = normalize(topsPx?.right);
  const outerShoulderWidth =
    shoulderEdgeLeft && shoulderEdgeRight
      ? Math.hypot(
          (shoulderEdgeRight.x - shoulderEdgeLeft.x) * imageWidth,
          (shoulderEdgeRight.y - shoulderEdgeLeft.y) * imageHeight,
        ) / imageWidth
      : null;

  return {
    chestCenter,
    shoulderLeft: left,
    shoulderRight: right,
    shoulderWidth: widthPx / imageWidth,
    rollAngle: Math.atan2(dyPx, dxPx),
    confidence,
    clamped,
    shoulderEdgeLeft,
    shoulderEdgeRight,
    outerShoulderWidth,
    shoulderTopLeft,
    shoulderTopRight,
    hipLeft: hips.left,
    hipRight: hips.right,
    hipCenter,
    elbowLeft: elbows.left,
    elbowRight: elbows.right,
    wristLeft: wrists.left,
    wristRight: wrists.right,
    waistLeft: waist?.left ?? null,
    waistRight: waist?.right ?? null,
  };
}

/**
 * Walks out from the waist's centre, across the body (square to the shoulders-to-hips line), until the person
 * mask ends on each side. Works in pixels; returns normalized points, or null for a side that runs off the
 * image or when the centre itself isn't on the person.
 */
function waistEdges(
  mask: Uint8Array,
  w: number,
  h: number,
  chestCenter: Point,
  hipCenter: Point,
): { left: Point | null; right: Point | null } | null {
  const chest = toPixels(chestCenter, w, h);
  const hip = toPixels(hipCenter, w, h);
  const down = { x: hip.x - chest.x, y: hip.y - chest.y };
  const length = Math.hypot(down.x, down.y);
  if (length < 1) return null;
  // Square to the body, pointing to the image's right when the body points down the image
  const across = { x: down.y / length, y: -down.x / length };
  const centre = { x: hip.x - down.x * WAIST_ABOVE_HIPS, y: hip.y - down.y * WAIST_ABOVE_HIPS };

  const edge = (sign: 1 | -1): Point | null => {
    const found = scanToEdge(mask, w, h, centre, { x: across.x * sign, y: across.y * sign }, Infinity);
    return found ? { x: found.x / w, y: found.y / h } : null;
  };
  return { left: edge(-1), right: edge(1) };
}

/**
 * The outside edges of the shoulders, in pixels: from each shoulder joint (pixels, image-left and
 * image-right), outward along the shoulder line until the person mask ends. A side is null when the outline
 * runs off the image or the edge is further out than MAX_SHOULDER_EDGE_REACH (an arm raised to the side, a
 * bag). Shared by detectBodyAnchors and the try-on (photoTryOn.ts), so both measure shoulders the same way.
 */
export function measureShoulderEdges(
  mask: Uint8Array,
  w: number,
  h: number,
  jointLeft: Point,
  jointRight: Point,
): { left: Point | null; right: Point | null } | null {
  if (mask.length !== w * h) return null;
  const dx = jointRight.x - jointLeft.x;
  const dy = jointRight.y - jointLeft.y;
  const joints = Math.hypot(dx, dy);
  if (joints < 1) return null;
  const out = { x: dx / joints, y: dy / joints };
  const reach = joints * MAX_SHOULDER_EDGE_REACH;
  return {
    left: scanToEdge(mask, w, h, jointLeft, { x: -out.x, y: -out.y }, reach),
    right: scanToEdge(mask, w, h, jointRight, out, reach),
  };
}

/**
 * The tops of the shoulders, in pixels: from a point between each shoulder joint and its outside edge (or the
 * joint itself without an edge), straight up the image until the body ends; hair and face end it too, so long
 * hair over a shoulder isn't taken for it. A side is null when the scan runs off the image or goes further up
 * than MAX_SHOULDER_TOP_REACH of the joint width.
 */
export function measureShoulderTops(
  mask: Uint8Array,
  w: number,
  h: number,
  jointLeft: Point,
  jointRight: Point,
  edges: { left: Point | null; right: Point | null } | null,
): { left: Point | null; right: Point | null } | null {
  if (mask.length !== w * h) return null;
  const joints = Math.hypot(jointRight.x - jointLeft.x, jointRight.y - jointLeft.y);
  if (joints < 1) return null;
  const reach = joints * MAX_SHOULDER_TOP_REACH;
  const isShoulder = (value: number) => value !== MASK_BACKGROUND && value !== MASK_HAIR && value !== MASK_FACE;
  const top = (joint: Point, edge: Point | null) => {
    const start = edge
      ? { x: joint.x + (edge.x - joint.x) * SHOULDER_TOP_OUTWARD, y: joint.y + (edge.y - joint.y) * SHOULDER_TOP_OUTWARD }
      : joint;
    return scanToEdge(mask, w, h, start, { x: 0, y: -1 }, reach, isShoulder);
  };
  return { left: top(jointLeft, edges?.left ?? null), right: top(jointRight, edges?.right ?? null) };
}

/**
 * From `start` (pixels, on the person), steps along the unit vector `dir` until the person mask ends, and
 * returns the last pixel on the person. Null when start isn't on the person, the scan runs off the image
 * while still on the body (the edge isn't in shot), or no edge comes within `maxReach` pixels. `onBody` says
 * which mask values count as the person (all but the background unless given).
 */
function scanToEdge(
  mask: Uint8Array,
  w: number,
  h: number,
  start: Point,
  dir: Point,
  maxReach: number,
  onBody: (value: number) => boolean = (value) => value !== MASK_BACKGROUND,
): Point | null {
  const isPerson = (x: number, y: number) => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || px >= w || py < 0 || py >= h) return null; // off the image
    return onBody(mask[py * w + px]);
  };
  if (!isPerson(start.x, start.y)) return null;

  let lastInside = start;
  let gap = 0;
  for (let t = 1; t <= maxReach + EDGE_GAP_PX; t += 1) {
    const x = start.x + dir.x * t;
    const y = start.y + dir.y * t;
    const inside = isPerson(x, y);
    if (inside === null) return null;
    if (inside) {
      lastInside = { x, y };
      gap = 0;
    } else if (++gap > EDGE_GAP_PX) {
      return lastInside;
    }
  }
  return null; // still on the body at maxReach
}

/** A normalized point in pixels on an image of the given size (e.g. for drawing the debug overlay) */
export function toPixels(p: Point, imageWidth: number, imageHeight: number): Point {
  return { x: p.x * imageWidth, y: p.y * imageHeight };
}

/** The anchors as the JSON handed to the 3D/three.js side (see bodyAnchors.example.json) */
export interface AnchorsJson {
  image: { width: number; height: number };
  /** Normalized [0, 1], exactly as detectBodyAnchors returned them; null when no person was found */
  anchors: BodyAnchors | null;
  /** The same points and lengths in image pixels (y down, origin top-left); each point null as in anchors */
  pixels: {
    chestCenter: Point;
    shoulderLeft: Point;
    shoulderRight: Point;
    shoulderWidth: number;
    shoulderEdgeLeft: Point | null;
    shoulderEdgeRight: Point | null;
    outerShoulderWidth: number | null;
    shoulderTopLeft: Point | null;
    shoulderTopRight: Point | null;
    hipLeft: Point | null;
    hipRight: Point | null;
    hipCenter: Point | null;
    elbowLeft: Point | null;
    elbowRight: Point | null;
    wristLeft: Point | null;
    wristRight: Point | null;
    waistLeft: Point | null;
    waistRight: Point | null;
  } | null;
  /**
   * Where to put the garment: position in pixels, rotation in radians (positive = clockwise), width in
   * pixels (between the shoulder joints). outerWidth (shoulder edge to edge), torsoLength (chest center to
   * hip center) and waistWidth (waist edge to edge) are in pixels, null when the points they need are
   * missing. Size a garment's shoulders from outerWidth when it's there, else from width.
   */
  placement: {
    position: Point;
    rotation: number;
    rotationDegrees: number;
    width: number;
    outerWidth: number | null;
    torsoLength: number | null;
    waistWidth: number | null;
  } | null;
}

/**
 * Builds the JSON for the 3D side from detectBodyAnchors' output. imageWidth x imageHeight must be the size
 * the anchors were detected on. Pass the result to JSON.stringify to get the file format.
 */
export function buildAnchorsJson(anchors: BodyAnchors | null, imageWidth: number, imageHeight: number): AnchorsJson {
  const image = { width: imageWidth, height: imageHeight };
  if (!anchors) return { image, anchors: null, pixels: null, placement: null };

  const px = (p: Point) => toPixels(p, imageWidth, imageHeight);
  const pxOrNull = (p: Point | null) => (p ? px(p) : null);
  const distance = (p: Point | null, q: Point | null) => (p && q ? Math.hypot(p.x - q.x, p.y - q.y) : null);

  const pixels = {
    chestCenter: px(anchors.chestCenter),
    shoulderLeft: px(anchors.shoulderLeft),
    shoulderRight: px(anchors.shoulderRight),
    shoulderWidth: anchors.shoulderWidth * imageWidth,
    shoulderEdgeLeft: pxOrNull(anchors.shoulderEdgeLeft),
    shoulderEdgeRight: pxOrNull(anchors.shoulderEdgeRight),
    outerShoulderWidth: anchors.outerShoulderWidth === null ? null : anchors.outerShoulderWidth * imageWidth,
    shoulderTopLeft: pxOrNull(anchors.shoulderTopLeft ?? null),
    shoulderTopRight: pxOrNull(anchors.shoulderTopRight ?? null),
    hipLeft: pxOrNull(anchors.hipLeft),
    hipRight: pxOrNull(anchors.hipRight),
    hipCenter: pxOrNull(anchors.hipCenter),
    elbowLeft: pxOrNull(anchors.elbowLeft),
    elbowRight: pxOrNull(anchors.elbowRight),
    wristLeft: pxOrNull(anchors.wristLeft),
    wristRight: pxOrNull(anchors.wristRight),
    waistLeft: pxOrNull(anchors.waistLeft),
    waistRight: pxOrNull(anchors.waistRight),
  };
  return {
    image,
    anchors,
    pixels,
    placement: {
      position: pixels.chestCenter,
      rotation: anchors.rollAngle,
      rotationDegrees: (anchors.rollAngle * 180) / Math.PI,
      width: pixels.shoulderWidth,
      outerWidth: pixels.outerShoulderWidth,
      torsoLength: distance(pixels.chestCenter, pixels.hipCenter),
      waistWidth: distance(pixels.waistLeft, pixels.waistRight),
    },
  };
}
