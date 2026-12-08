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
type Garment = ImageSize & { shoulders?: PointPair | null; rows: readonly GarmentRowBoundary[] };
type LengthAnchor = { y: number; shoulderLineSlope: number };
type LengthWarp = { scale: number; anchor?: LengthAnchor };
type WaistWidthBand = { shoulderLineAtCenter: number; shoulderLineSlope: number; hemPosition: number };

export type ShirtLengthMode = "original" | "hips";
export type ShirtLengthOptions = { lengthMode?: ShirtLengthMode };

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

function getLengthAnchor(garment: ImageSize, shoulders: PointPair): LengthAnchor {
  const { left, right } = shoulders;
  const shoulderLineSlope = (right.y - left.y) / (right.x - left.x);
  const yAtCenter = left.y + (garment.width / 2 - left.x) * shoulderLineSlope;
  return { y: yAtCenter / garment.height, shoulderLineSlope };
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
  lengthScale: number,
  anchor: LengthAnchor,
  hem: GarmentRowBoundary,
) {
  const left = photoPointToGarment(waist.left, preview, garment, placement);
  const right = photoPointToGarment(waist.right, preview, garment, placement);
  const center = midpoint(left, right);
  const shoulderY = anchor.y * garment.height + (center.x - garment.width / 2) * anchor.shoulderLineSlope;
  const originalY = shoulderY + (center.y - shoulderY) / lengthScale;
  if (!(right.x - left.x >= 1 && originalY > shoulderY && originalY < hem.y)) return null;

  // Measure the actual green Body row nearest the detected waist.
  let row = hem;
  for (const candidate of garment.rows) {
    if (Math.abs(candidate.y - originalY) < Math.abs(row.y - originalY)) row = candidate;
  }
  const width = row.rightX - row.leftX;
  if (width < 1 || Math.abs(row.y - originalY) > Math.max(2, garment.height * 0.04)) return null;

  const requestedNarrowing = 1 - (right.x - left.x) / width;
  return {
    // Positive narrows and negative widens. Allow more tailoring of a wide
    // shirt, and limit widening so a loose body mask cannot balloon it.
    narrowing: Math.min(MAX_AUTOMATIC_WAIST_NARROWING, Math.max(-MAX_AUTOMATIC_WAIST_WIDENING, requestedNarrowing)),
    position: originalY / garment.height,
    band: { shoulderLineAtCenter: anchor.y, shoulderLineSlope: anchor.shoulderLineSlope, hemPosition: hem.y / garment.height },
  };
}

/** Shoulders set placement. Hips and waist add local changes when the matching shirt regions exist. */
export function getLandmarkTorsoFit(
  person: PersonLandmarks,
  preview: ImageSize,
  garment: Garment,
  { lengthMode = "original" }: ShirtLengthOptions = {},
) {
  const shirtShoulders = measuredShoulders(garment);
  const shoulderEdges = shirtShoulders && usableShoulderEdges(person, preview);
  const targetShoulders = liftShirtShoulders(shoulderEdges || person.shoulders, preview);
  const placement = getShoulderAlignment(preview.width, preview.height, garment.width, garment.height, targetShoulders, shirtShoulders);
  const hipCenter = person.hips.left && person.hips.right
    ? midpoint(person.hips.left, person.hips.right)
    : person.hipCenter;
  const { left, right } = person.waist;
  const waist = left && right ? { left, right } : null;
  const hem = garment.rows.at(-1);
  const lengthFit = lengthMode === "hips" && hipCenter && hem && shirtShoulders
    ? getShirtHemFit(
      { ...preview, shoulders: targetShoulders },
      { ...garment, shoulders: shirtShoulders, hem: { x: hem.centerX, y: hem.y } },
      hipCenter.y,
    )
    : null;
  // A neutral length still keeps its shoulder anchor for the manual slider.
  const anchor = shirtShoulders ? getLengthAnchor(garment, shirtShoulders) : undefined;
  const lengthWarp: LengthWarp = anchor ? { scale: lengthFit?.lengthScale ?? 1, anchor } : { scale: 1 };
  const waistFit = waist && anchor && hem
    ? getWaistFit(waist, preview, garment, placement, lengthWarp.scale, anchor, hem)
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
