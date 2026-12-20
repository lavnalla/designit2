// Body measurements estimated from one front-facing, full-length photo and the person's height.
//
// The photo's scale comes from the height: the person's height in centimetres over their height in the photo
// (the top of the head to the soles of the feet). Shoulder width is measured between the shoulders; the bust,
// waist and hips across the body's outline at their heights (kept inside the arms, so arms resting against the
// sides don't count), and turned into the measurement round the body with the typical depth of a body there
// (a front photo shows only its width). Estimates: loose clothes, a turned body or a bent pose make them off.

import { HUMAN_BACKGROUND, HUMAN_BODY_SKIN, HUMAN_CLOTHES, type PhotoParse } from "./photoTryOn";

export type BodyMeasurements = {
  // Centimetres
  shoulder: number;
  bust: number;
  waist: number;
  hips: number;
  // The general women's size the measurements are nearest (the largest of bust, waist and hips decides)
  size: string;
  // The photo's scale estimated from the head to the hips, the feet not showing (less accurate)
  withoutFeet: boolean;
  // The waist hidden by loose clothes, estimated from the hips
  waistHidden: boolean;
};

// Pose landmarks (MediaPipe's 33)
const NOSE = 0;
const SHOULDERS = [11, 12] as const;
const HIPS = [23, 24] as const;
const ELBOWS = [13, 14] as const;
const WRISTS = [15, 16] as const;
const ANKLES = [27, 28] as const;
const FEET = [29, 30, 31, 32] as const;
const MIN_VISIBILITY = 0.5;

// Shoulder width (seam to seam) per the distance between the shoulder joints: the joints sit inside the shoulders
const SHOULDER_PER_JOINTS = 1.15;
// Where the bust, waist and hips are, as shares of the way from the shoulder joints down to the hip joints
const BUST_FROM = 0.22;
const BUST_TO = 0.38;
const WAIST_FROM = 0.45;
const WAIST_TO = 0.8;
const HIPS_FROM = 1.0;
const HIPS_TO = 1.2;
// A row's width is believable between these (shares of the distance between the shoulder joints): narrower or
// wider is a row the outline was misread on (a sliver between clasped hands, a spread skirt), left out
const WIDTH_MIN = 0.6;
const WIDTH_MAX = 2.5;
// An arm's width, a share of the distance between the shoulder joints (the body's edge is inside the arm)
const ARM_WIDTH = 0.22;
// The body's depth (front to back) per its width, at the bust, waist and hips (a fuller waist is nearly as
// deep as it is wide)
const DEPTH = { bust: 0.88, waist: 0.9, hips: 0.65 };
// A waist hidden by loose clothes: the outline at waist height no narrower than this share of the narrower of
// the bust and hips (a body's waist is narrower than both). It's then estimated from the hips, as typical
const WAIST_HIDDEN = 0.95;
const WAIST_PER_HIPS = 0.83;
// The soles of the feet are this far below the heel and toe landmarks (a share of the photo's height)
const SOLE_BELOW_HEEL = 0.005;
// With the feet out of the photo (or hidden by a long dress), the top of the head to the hip joints is this
// share of a person's height
const HEAD_TO_HIPS = 0.475;

// A general women's size chart (centimetres, the top of each size's range): bust, waist, hips
const SIZES: Array<{ size: string; bust: number; waist: number; hips: number }> = [
  { size: "XS (US 0–2)", bust: 84, waist: 66, hips: 91 },
  { size: "S (US 4–6)", bust: 89, waist: 71, hips: 97 },
  { size: "M (US 8–10)", bust: 94, waist: 76, hips: 102 },
  { size: "L (US 12–14)", bust: 104, waist: 86, hips: 112 },
  { size: "XL (US 16–18)", bust: 114, waist: 97, hips: 122 },
  { size: "2XL (US 20–22)", bust: 124, waist: 107, hips: 132 },
  { size: "3XL (US 24–26)", bust: 135, waist: 117, hips: 142 },
];

// An ellipse's perimeter (Ramanujan), from its width and depth
function roundMeasurement(width: number, depthRatio: number) {
  const a = width / 2;
  const b = (width * depthRatio) / 2;
  const h = ((a - b) * (a - b)) / ((a + b) * (a + b));
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

function sizeFor(bust: number, waist: number, hips: number) {
  const index = (value: number, key: "bust" | "waist" | "hips") => {
    const i = SIZES.findIndex((s) => value <= s[key]);
    return i < 0 ? SIZES.length - 1 : i;
  };
  return SIZES[Math.max(index(bust, "bust"), index(waist, "waist"), index(hips, "hips"))].size;
}

/** The measurements scaled so the waist is the one the person knows (centimetres): the photo's scale, guessed
 * from their height and an average body's proportions (legs vary from person to person), set by it instead. */
export function withKnownWaist(measured: BodyMeasurements, waistCm: number): BodyMeasurements {
  if (!(waistCm > 30 && waistCm < 250) || !(measured.waist > 0)) return measured;
  // (A waist hidden by loose clothes says nothing of the scale: only it is replaced)
  if (measured.waistHidden) return { ...measured, waist: waistCm, waistHidden: false, size: sizeFor(measured.bust, waistCm, measured.hips) };
  const k = waistCm / measured.waist;
  const bust = measured.bust * k;
  const hips = measured.hips * k;
  return { ...measured, shoulder: measured.shoulder * k, bust, waist: waistCm, hips, size: sizeFor(bust, waistCm, hips) };
}

/** The person's measurements from their photo (as parsed for the try-on) and their height in centimetres, or an
 * explanation of why they can't be measured. */
export function measureBody(parse: Pick<PhotoParse, "image" | "human" | "pose">, heightCm: number): BodyMeasurements | { error: string } {
  const { width: w, height: h } = parse.image;
  const { human, pose } = parse;
  if (!(heightCm >= 100 && heightCm <= 230)) return { error: "Enter your height in centimetres (100 to 230)." };
  if (!pose || pose.length < 33) return { error: "No person was found in this photo." };
  const at = (i: number) => ((pose[i].visibility ?? 1) >= MIN_VISIBILITY ? { x: pose[i].x * w, y: pose[i].y * h } : null);
  const pair = (ids: readonly [number, number]) => {
    const a = at(ids[0]);
    const b = at(ids[1]);
    return a && b ? (a.x <= b.x ? { left: a, right: b } : { left: b, right: a }) : null;
  };
  const shoulders = pair(SHOULDERS);
  const hips = pair(HIPS);
  if (!shoulders || !hips) return { error: "Both shoulders and hips need to show. Use a front-facing photo." };
  const feet = [...ANKLES, ...FEET].map(at).filter((p): p is { x: number; y: number } => p !== null && p.y < h);

  // The person's height in the photo: the top of their head (the topmost person pixel above the shoulders,
  // near the head) to the soles of their feet
  const shoulderMid = { x: (shoulders.left.x + shoulders.right.x) / 2, y: (shoulders.left.y + shoulders.right.y) / 2 };
  const hipMid = { x: (hips.left.x + hips.right.x) / 2, y: (hips.left.y + hips.right.y) / 2 };
  const joints = Math.hypot(shoulders.right.x - shoulders.left.x, shoulders.right.y - shoulders.left.y);
  const headX = at(NOSE)?.x ?? shoulderMid.x;
  let headTop = -1;
  for (let y = 0; y < shoulderMid.y && headTop < 0; y += 1) {
    for (let x = Math.max(0, Math.round(headX - joints * 0.4)); x <= Math.min(w - 1, Math.round(headX + joints * 0.4)); x += 1) {
      if (human[y * w + x] !== HUMAN_BACKGROUND) {
        headTop = y;
        break;
      }
    }
  }
  // (The head may touch the photo's top edge, a little hair cut off, as long as the face shows)
  if (headTop < 0 || !at(NOSE)) return { error: "Your head needs to show, facing the camera." };
  // The scale: the head to the soles of the feet, or, the feet not showing, the head to the hips
  const soles = feet.length >= 2 ? Math.max(...feet.map((p) => p.y)) + h * SOLE_BELOW_HEEL : Infinity;
  const withoutFeet = soles >= h - 1;
  if (withoutFeet && hipMid.y - headTop < h * 0.15) return { error: "Your hips need to show. Use a photo from your head to at least your knees." };
  const cmPerPx = withoutFeet ? (heightCm * HEAD_TO_HIPS) / (hipMid.y - headTop) : heightCm / (soles - headTop);

  const widths = outlineWidths(w, h, human, pose, at, shoulderMid, hipMid, joints);
  const bustPx = widths.bust, waistPx = widths.waist, hipsPx = widths.hips;
  if (!bustPx || !waistPx || !hipsPx) return { error: "Your body's outline couldn't be measured. Use a photo against a plain background." };

  const bust = roundMeasurement(bustPx * cmPerPx, DEPTH.bust);
  const hipsCm = roundMeasurement(hipsPx * cmPerPx, DEPTH.hips);
  const waistHidden = waistPx >= Math.min(bustPx, hipsPx) * WAIST_HIDDEN;
  const waist = waistHidden ? hipsCm * WAIST_PER_HIPS : roundMeasurement(waistPx * cmPerPx, DEPTH.waist);
  return {
    shoulder: joints * SHOULDER_PER_JOINTS * cmPerPx,
    bust,
    waist,
    hips: hipsCm,
    size: sizeFor(bust, waist, hipsCm),
    withoutFeet,
    waistHidden,
  };
}

type At = (i: number) => { x: number; y: number } | null;

/** The body's widths (pixels) across its outline at the bust, waist and hips, arms resting against it left out */
function outlineWidths(
  w: number, h: number, human: Uint8Array, pose: NonNullable<PhotoParse["pose"]>, at: At,
  shoulderMid: { x: number; y: number }, hipMid: { x: number; y: number }, joints: number,
) {
  // (Which of the pose's sides, 0 or 1, is on the photo's left)
  const leftSide: 0 | 1 = pose[SHOULDERS[0]].x <= pose[SHOULDERS[1]].x ? 0 : 1;
  // The body's width across a row: the person's outline round the body's middle line, kept inside the arms
  const armX = (side: 0 | 1, y: number) => {
    const points = [at(SHOULDERS[side]), at(ELBOWS[side]), at(WRISTS[side])].filter((p) => p !== null);
    for (let i = 0; i + 1 < points.length; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      if ((y - a.y) * (y - b.y) <= 0 && a.y !== b.y) return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
    }
    return null;
  };
  const widthAt = (share: number) => {
    const y = Math.round(shoulderMid.y + (hipMid.y - shoulderMid.y) * share);
    if (y < 0 || y >= h) return null;
    const cx = Math.round(shoulderMid.x + (hipMid.x - shoulderMid.x) * share);
    if (human[y * w + cx] === HUMAN_BACKGROUND) return null;
    let left = cx;
    let right = cx;
    while (left > 0 && human[y * w + left - 1] !== HUMAN_BACKGROUND) left -= 1;
    while (right < w - 1 && human[y * w + right + 1] !== HUMAN_BACKGROUND) right += 1;
    // An arm resting against the body's side (the outline reaches past the arm's middle line, within an arm's
  // width of it, no gap between them)
    // is taken off: a bare arm against clothes up to where its skin ends, else an arm's width from the edge
    const arm = Math.round(joints * ARM_WIDTH);
    const offArm = (edge: number, step: 1 | -1, armMiddle: number | null) => {
      // (Not an arm in front of the body, hands clasped at the waist: its middle line well inside the outline)
      if (armMiddle === null || (step === 1 ? edge > armMiddle : edge < armMiddle) || Math.abs(armMiddle - edge) > arm) return edge;
      let x = edge;
      while (x !== cx && human[y * w + x] === HUMAN_BODY_SKIN && Math.abs(x - edge) < arm * 2.5) x += step;
      const skin = Math.abs(x - edge);
      const isClothes = human[y * w + x] === HUMAN_CLOTHES;
      return skin >= arm * 0.5 && isClothes ? x : edge + step * arm;
    };
    left = offArm(left, 1, armX(leftSide, y));
    right = offArm(right, -1, armX(leftSide === 0 ? 1 : 0, y));
    return right > left ? right - left + 1 : null;
  };
  // The believable widths over a band of rows, sorted; one of them picked (a share of the way through them:
  // the middle one for the bust and hips, a low one for the waist, the narrowest part)
  const across = (from: number, to: number, pick: number) => {
    const widths: number[] = [];
    for (let share = from; share <= to + 1e-9; share += 0.02) {
      const width = widthAt(share);
      if (width !== null && width >= joints * WIDTH_MIN && width <= joints * WIDTH_MAX) widths.push(width);
    }
    if (widths.length < 3) return null;
    widths.sort((a, b) => a - b);
    return widths[Math.round((widths.length - 1) * pick)];
  };
  return {
    bust: across(BUST_FROM, BUST_TO, 0.5),
    waist: across(WAIST_FROM, WAIST_TO, 0.25),
    // (The hips about the hip bones; the middle width, not the widest, which can be hands or a flared hem)
    hips: across(HIPS_FROM, HIPS_TO, 0.5),
  };
}
