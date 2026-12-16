import type { GarmentRowBoundary } from "./garmentBounds";
import {
  DEFAULT_WAIST_POSITION,
  getShirtHemFit,
  getShoulderAlignment,
  type PersonLandmarks,
} from "./overlayWarp";

type Point = { x: number; y: number };
type PointPair = { left: Point; right: Point };
type ImageSize = { width: number; height: number };
type Placement = ReturnType<typeof getShoulderAlignment>;
// (bust: a halter's bust line, fitted to the wearer's chest instead of shoulders to shoulders)
type Garment = ImageSize & { shoulders?: PointPair | null; bust?: PointPair | null; rows: readonly GarmentRowBoundary[] };
type LengthWarp = { scale: number; anchor?: { y: number; shoulderLineSlope: number } };
type WaistWidthBand = { shoulderLineAtCenter: number; shoulderLineSlope: number; hemPosition: number };

const SHOULDER_LIFT = 0.04;
const MAX_AUTOMATIC_WAIST_NARROWING = 0.27;
const MAX_AUTOMATIC_WAIST_WIDENING = 0.18;
const HEM_WAIST_WEIGHT = 0.8;
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Undo the mesh's shoulder placement to locate a photo point in garment pixels. */
export function photoPointToGarment(point: Point, preview: ImageSize, garment: ImageSize, placement: Placement): Point {
  const scale = placement.scale * preview.width / garment.width;
  const angle = placement.rotation * Math.PI / 180;
  const x = (point.x - placement.x) * preview.width / scale;
  const y = (point.y - placement.y) * preview.height / scale;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: garment.width / 2 + x * cos + y * sin, y: garment.height / 2 - x * sin + y * cos };
}

function measuredShoulders(garment: Garment) {
  const pair = garment.shoulders;
  if (!pair || pair.right.x - pair.left.x < 1) return null;
  const inside = (p: Point) => p.x >= 0 && p.x <= garment.width && p.y >= 0 && p.y <= garment.height;
  return inside(pair.left) && inside(pair.right) ? pair : null;
}

/** Place the shirt seam slightly above the detected shoulders without changing its tilt. */
export function liftShirtShoulders(shoulders: PointPair, preview: ImageSize): PointPair {
  const { left, right } = shoulders;
  const span = Math.hypot((right.x - left.x) * preview.width, (right.y - left.y) * preview.height);
  const lift = SHOULDER_LIFT * span / preview.height;
  return { left: { x: left.x, y: left.y - lift }, right: { x: right.x, y: right.y - lift } };
}

function usableShoulderEdges(person: PersonLandmarks, preview: ImageSize): PointPair | null {
  const { left, right } = person.shoulderEdges;
  if (person.clamped || !left || !right) return null;

  // The edges should be just outside their joints along the shoulder line.
  const offset = (a: Point, b: Point) => ({ x: (a.x - b.x) * preview.width, y: (a.y - b.y) * preview.height });
  const line = offset(person.shoulders.right, person.shoulders.left);
  const length = Math.hypot(line.x, line.y);
  const onEdge = (edge: Point, joint: Point, side: number) => {
    const fromJoint = offset(edge, joint);
    const reach = side * (fromJoint.x * line.x + fromJoint.y * line.y) / length;
    const offLine = Math.abs(fromJoint.x * line.y - fromJoint.y * line.x) / length;
    return reach >= 0 && reach <= length * 0.37 && offLine <= Math.max(1, length * 0.08);
  };
  return onEdge(left, person.shoulders.left, -1) && onEdge(right, person.shoulders.right, 1) ? { left, right } : null;
}

function getWaistFit(
  waist: PointPair,
  preview: ImageSize,
  garment: Garment,
  placement: Placement,
  lengthWarp: LengthWarp,
  shoulders: PointPair,
  hem: GarmentRowBoundary,
) {
  const left = photoPointToGarment(waist.left, preview, garment, placement);
  const right = photoPointToGarment(waist.right, preview, garment, placement);
  const center = midpoint(left, right);
  const shoulderLineSlope = (shoulders.right.y - shoulders.left.y) / (shoulders.right.x - shoulders.left.x);
  const shoulderY = shoulders.left.y + (center.x - shoulders.left.x) * shoulderLineSlope;
  const originalY = shoulderY + (center.y - shoulderY) / lengthWarp.scale;
  if (!(right.x - left.x >= 1 && originalY > shoulderY && originalY < hem.y)) return null;

  // Measure the actual green Body row nearest the detected waist.
  let row = hem;
  for (const candidate of garment.rows) {
    if (Math.abs(candidate.y - originalY) < Math.abs(row.y - originalY)) row = candidate;
  }
  const width = row.rightX - row.leftX;
  if (width < 1 || Math.abs(row.y - originalY) > Math.max(2, garment.height * 0.04)) return null;

  const shoulderYAtCenter = shoulders.left.y + (garment.width / 2 - shoulders.left.x) * shoulderLineSlope;
  const requestedNarrowing = 1 - (right.x - left.x) / width;
  return {
    // Positive narrows and negative widens. Allow more tailoring of a wide
    // shirt, and limit widening so a loose body mask cannot balloon it.
    narrowing: Math.min(MAX_AUTOMATIC_WAIST_NARROWING, Math.max(-MAX_AUTOMATIC_WAIST_WIDENING, requestedNarrowing)),
    position: originalY / garment.height,
    band: { shoulderLineAtCenter: shoulderYAtCenter / garment.height, shoulderLineSlope, hemPosition: hem.y / garment.height },
  };
}

/** On top of the shoulders: each target (an edge or a joint) raised to the measured top of its shoulder. Null
 * unless both tops were measured and are above their joints. */
function onShoulderTops(person: PersonLandmarks, targets: PointPair): PointPair | null {
  const tops = person.shoulderTops;
  if (person.clamped || !tops?.left || !tops.right) return null;
  const left = tops.left.y < person.shoulders.left.y ? tops.left : null;
  const right = tops.right.y < person.shoulders.right.y ? tops.right : null;
  if (!left || !right) return null;
  return {
    left: { x: targets.left.x, y: targets.left.y - (person.shoulders.left.y - left.y) },
    right: { x: targets.right.x, y: targets.right.y - (person.shoulders.right.y - right.y) },
  };
}

/** The wearer's chest, at bust height, as fractions of the photo: this far down from the shoulder line toward the
 * hips, and this share of the shoulder joints' width across (the joints sit out on the shoulders, wider than the
 * chest) */
const CHEST_BELOW_SHOULDERS = 0.25;
const CHEST_SHARE_OF_JOINTS = 0.8;
function personChest(person: PersonLandmarks, preview: ImageSize): PointPair | null {
  const hip = person.hips.left && person.hips.right ? midpoint(person.hips.left, person.hips.right) : person.hipCenter;
  if (!hip) return null;
  const px = (p: Point) => ({ x: p.x * preview.width, y: p.y * preview.height });
  const left = px(person.shoulders.left), right = px(person.shoulders.right);
  const middle = midpoint(left, right), hipPx = px(hip);
  const centre = {
    x: middle.x + (hipPx.x - middle.x) * CHEST_BELOW_SHOULDERS,
    y: middle.y + (hipPx.y - middle.y) * CHEST_BELOW_SHOULDERS,
  };
  const half = { x: (right.x - left.x) * CHEST_SHARE_OF_JOINTS / 2, y: (right.y - left.y) * CHEST_SHARE_OF_JOINTS / 2 };
  const norm = (p: Point) => ({ x: p.x / preview.width, y: p.y / preview.height });
  return { left: norm({ x: centre.x - half.x, y: centre.y - half.y }), right: norm({ x: centre.x + half.x, y: centre.y + half.y }) };
}

/** A halter (no shoulders): its bust line on the wearer's chest, sized to the chest, not the dress's; its own
 * length kept. Null when the garment isn't one or the hips aren't found (the chest's height needs them). */
function getHalterFit(person: PersonLandmarks, preview: ImageSize, garment: Garment) {
  const bust = garment.bust;
  if (!bust || bust.right.x - bust.left.x < 1 || person.clamped) return null;
  const chest = personChest(person, preview);
  if (!chest) return null;
  const placement = getShoulderAlignment(preview.width, preview.height, garment.width, garment.height, chest, bust);
  return {
    placement,
    waistNarrowing: 0,
    waistPosition: DEFAULT_WAIST_POSITION,
    waistWidthBand: undefined,
    lengthWarp: { scale: 1 } as LengthWarp,
    lengthLimited: false,
    usesShoulderEdges: false,
    usesHips: false,
    usesWaist: false,
  };
}

/** Shoulders set placement. Hips and waist add local changes when the matching shirt regions exist. */
export function getLandmarkTorsoFit(person: PersonLandmarks, preview: ImageSize, garment: Garment) {
  const halter = getHalterFit(person, preview, garment);
  if (halter) return halter;
  const shirtShoulders = measuredShoulders(garment);
  const shoulderEdges = shirtShoulders && usableShoulderEdges(person, preview);
  // The shirt's shoulder seam goes on top of the shoulders where they were measured; otherwise slightly above
  // the detected shoulders (joints or edges)
  const targetShoulders = onShoulderTops(person, shoulderEdges || person.shoulders) ??
    liftShirtShoulders(shoulderEdges || person.shoulders, preview);
  const placement = getShoulderAlignment(preview.width, preview.height, garment.width, garment.height, targetShoulders, shirtShoulders);
  const hipCenter = person.hips.left && person.hips.right
    ? midpoint(person.hips.left, person.hips.right)
    : person.hipCenter;
  const { left, right } = person.waist;
  const waist = left && right ? { left, right } : null;
  const hem = garment.rows.at(-1);
  const lengthFit = hipCenter && hem && shirtShoulders
    ? getShirtHemFit(
      { ...preview, shoulders: targetShoulders },
      { ...garment, shoulders: shirtShoulders, hem: { x: hem.centerX, y: hem.y } },
      hipCenter.y,
    )
    : null;
  const lengthWarp: LengthWarp = lengthFit
    ? { scale: lengthFit.lengthScale, anchor: { y: lengthFit.lengthAnchor, shoulderLineSlope: lengthFit.lengthAnchorSlope } }
    : { scale: 1 };
  const waistFit = waist && shirtShoulders && hem
    ? getWaistFit(waist, preview, garment, placement, lengthWarp, shirtShoulders, hem)
    : null;

  return {
    placement,
    waistNarrowing: waistFit?.narrowing ?? 0,
    waistPosition: waistFit?.position ?? DEFAULT_WAIST_POSITION,
    waistWidthBand: waistFit?.band,
    lengthWarp,
    lengthLimited: lengthFit?.lengthLimited ?? false,
    usesShoulderEdges: Boolean(shoulderEdges),
    usesHips: Boolean(lengthFit),
    usesWaist: Boolean(waistFit),
  };
}

function smoothStep(progress: number) {
  const fraction = Math.max(0, Math.min(1, progress));
  return fraction * fraction * (3 - 2 * fraction);
}

/** Blend width from the fixed shoulder seam to the waist, then ease gently to the hem. */
export function getLandmarkWaistWeight(x: number, y: number, aspect: number, waistPosition: number, band?: WaistWidthBand) {
  if (!band) return 1;
  const row = (aspect / 2 - y) / aspect;
  const shoulderLine = band.shoulderLineAtCenter + x * band.shoulderLineSlope / aspect;
  if (waistPosition <= shoulderLine) return 0;
  if (row <= waistPosition) return smoothStep((row - shoulderLine) / (waistPosition - shoulderLine));

  // Keep some of the fitted width at the hem. Returning to the original
  // width at the bottom made a sharply fitted waist look like a bell.
  const towardHem = (row - waistPosition) / Math.max(Number.EPSILON, band.hemPosition - waistPosition);
  return 1 - (1 - HEM_WAIST_WEIGHT) * smoothStep(towardHem);
}
