import type { GarmentRowBoundary } from "./garmentBounds";
import { heightOnBody, placeOfLength } from "./bodyLength";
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
// (hemOnBody: where the garment's hem was on the person it was photographed on, as a place on the body (see
// bodyLength): it goes to the same place on the wearer)
// (sleeves: whether it has any, measured: a garment with one has a shoulder to fit, even if its top is narrow)
type Garment = ImageSize & {
  shoulders?: PointPair | null; bust?: PointPair | null; rows: readonly GarmentRowBoundary[]; hemOnBody?: number | null;
  sleeves?: { left: unknown; right: unknown };
};
type LengthWarp = { scale: number; scaleAbove?: number; anchor?: { y: number; shoulderLineSlope: number } };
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
  if (!inside(pair.left) || !inside(pair.right)) return null;
  return withHiddenShoulder(garment, levelled(pair));
}

/** One shoulder out from the garment's middle less than this share of the other's: hidden (hair over it, a
 * saree's pallu over it), not narrow */
const ONE_SHOULDER_HIDDEN = 0.6;

/** A shoulder much nearer the garment's middle (its lower half's, where a skirt or hem hangs centred) than the
 * other taken as far out as the other, mirrored, so the garment isn't fitted too small and to one side */
function withHiddenShoulder(garment: Garment, pair: PointPair): PointPair {
  if (!garment.rows.length) return pair;
  const lower = garment.rows.slice(Math.floor(garment.rows.length / 2)).map((row) => row.centerX).sort((a, b) => a - b);
  const middle = lower[Math.floor(lower.length / 2)];
  const outLeft = middle - pair.left.x, outRight = pair.right.x - middle;
  if (outLeft <= 0 || outRight <= 0 || Math.min(outLeft, outRight) >= Math.max(outLeft, outRight) * ONE_SHOULDER_HIDDEN) {
    return pair;
  }
  const out = Math.max(outLeft, outRight);
  return { left: { x: middle - out, y: pair.left.y }, right: { x: middle + out, y: pair.right.y } };
}

/** Share of the garment's rows, from the top, whose reach either side of the middle is compared */
const TOP_ROWS = 0.15;
/** One side of the garment's top reaching out less than this share of the other's: its shoulder hidden */
const NARROW_TOP_SIDE = 0.6;

/** The side of the garment's top that reaches out much less from its middle (its lower half's) than the other:
 * a shoulder hidden in its photo (hair over it, a saree's pallu tip there); null for one about even */
function narrowTopSide(garment: Garment): "left" | "right" | null {
  const rows = garment.rows;
  if (rows.length < 10) return null;
  const lower = rows.slice(Math.floor(rows.length / 2)).map((row) => row.centerX).sort((a, b) => a - b);
  const middle = lower[Math.floor(lower.length / 2)];
  const top = rows.slice(0, Math.max(1, Math.round(rows.length * TOP_ROWS)));
  const left = top.reduce((sum, row) => sum + Math.max(0, middle - row.leftX), 0) / top.length;
  const right = top.reduce((sum, row) => sum + Math.max(0, row.rightX - middle), 0) / top.length;
  if (left < right * NARROW_TOP_SIDE) return "left";
  if (right < left * NARROW_TOP_SIDE) return "right";
  return null;
}

function levelled(pair: PointPair): PointPair {
  // (A garment's shoulders out of level: a skewed photo, or one shoulder missed lower down (sheer lace, a
  // shadow); both put at the higher one's level, so the garment follows the wearer's own shoulder line)
  const tilt = Math.abs(Math.atan2(pair.right.y - pair.left.y, pair.right.x - pair.left.x)) * 180 / Math.PI;
  if (tilt <= MOST_SHOULDER_TILT) return pair;
  const y = Math.min(pair.left.y, pair.right.y);
  return { left: { x: pair.left.x, y }, right: { x: pair.right.x, y } };
}
/** The most a garment's measured shoulders are taken as tilted (degrees) */
const MOST_SHOULDER_TILT = 4;
/** A garment whose hem is this many times its shoulders' width below them is a dress: its own length is kept,
 * not fitted to the wearer's hips as a top's hem is */
const DRESS_LENGTH = 2.2;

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
  if (!onEdge(left, person.shoulders.left, -1) || !onEdge(right, person.shoulders.right, 1)) return null;
  // (An edge further out than a shoulder reaches past its joint (a saree's pallu or a scarf over it, a hand on
  // it, a loose sleeve) brought in to where a shoulder ends, so the garment isn't made too wide)
  const within = (edge: Point, joint: Point, side: number): Point => {
    const fromJoint = offset(edge, joint);
    const along = side * (fromJoint.x * line.x + fromJoint.y * line.y) / length;
    if (along <= length * SHOULDER_EDGE_MOST_REACH) return edge;
    // (Out along the shoulder line from the joint, as far as a shoulder goes)
    const k = SHOULDER_EDGE_MOST_REACH * side;
    return { x: joint.x + (line.x * k) / preview.width, y: joint.y + (line.y * k) / preview.height };
  };
  return { left: within(left, person.shoulders.left, -1), right: within(right, person.shoulders.right, 1) };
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
function onShoulderTops(person: PersonLandmarks, preview: ImageSize, targets: PointPair): PointPair | null {
  const tops = person.shoulderTops;
  if (person.clamped || !tops?.left || !tops.right) return null;
  const left = tops.left.y < person.shoulders.left.y ? tops.left : null;
  const right = tops.right.y < person.shoulders.right.y ? tops.right : null;
  if (!left || !right) return null;
  // (A shoulder's top no higher above its joint than a shoulder is: something on it (a hand, a pallu, hair
  // piled up) isn't taken for the shoulder, lifting the garment)
  const span = Math.hypot((person.shoulders.right.x - person.shoulders.left.x) * preview.width,
    (person.shoulders.right.y - person.shoulders.left.y) * preview.height);
  const most = (span * SHOULDER_TOP_MOST_RISE) / preview.height;
  const rise = (joint: Point, top: Point) => Math.min(most, joint.y - top.y);
  return {
    left: { x: targets.left.x, y: targets.left.y - rise(person.shoulders.left, left) },
    right: { x: targets.right.x, y: targets.right.y - rise(person.shoulders.right, right) },
  };
}
/** A shoulder's top is at most this share of the shoulder joints' span above its joint */
const SHOULDER_TOP_MOST_RISE = 0.12;
/** A shoulder's outer edge is at most this share of the shoulder joints' span outside its joint */
const SHOULDER_EDGE_MOST_REACH = 0.2;

/** The wearer's chest, at bust height, as fractions of the photo: this far down from the shoulder line toward the
 * hips, and this share of the shoulder joints' width across (the joints sit out on the shoulders, wider than the
 * chest) */
const CHEST_BELOW_SHOULDERS = 0.25;
const CHEST_SHARE_OF_JOINTS = 1;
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

// A halter's straps go up the neck, their tips this far above the shoulder joints' line (a share of the span
// between the joints): partway up the neck, not to the chin (a shop photo's straps, on a long neck, can be longer)
const HALTER_STRAP_RISE = 0.18;
// A long dress's hem reaches this far past the ankles (a share of their height in the photo), and is lengthened
// at most this much (below its bust)
const LONG_DRESS_BELOW_ANKLES = 0.01;
const LONG_DRESS_MOST_LENGTHENING = 1.6;
// The most a halter's straps are shortened to (a share of their length)
const HALTER_STRAPS_SHORTEST = 0.4;

/** A halter's straps shortened, the dress kept as it is below its bust, so the straps' tips end partway up the
 * wearer's neck (only shortened, never lengthened). */
function halterStraps(person: PersonLandmarks, preview: ImageSize, garment: Garment, chest: PointPair, bust: PointPair): LengthWarp {
  const px = (p: Point) => ({ x: p.x * preview.width, y: p.y * preview.height });
  const left = px(person.shoulders.left), right = px(person.shoulders.right);
  const jointSpan = Math.hypot(right.x - left.x, right.y - left.y);
  const chestLeft = px(chest.left), chestRight = px(chest.right);
  const chestSpan = Math.hypot(chestRight.x - chestLeft.x, chestRight.y - chestLeft.y);
  const bustSpan = Math.hypot(bust.right.x - bust.left.x, bust.right.y - bust.left.y);
  const bustY = (bust.left.y + bust.right.y) / 2;
  const topY = garment.rows[0]?.y ?? 0;
  if (!jointSpan || !bustSpan || bustY - topY < 1) return { scale: 1 };
  // Garment pixels to photo pixels, as the placement sizes it (bust onto chest)
  const size = chestSpan / bustSpan;
  const chestY = (chestLeft.y + chestRight.y) / 2;
  const tipTarget = (left.y + right.y) / 2 - jointSpan * HALTER_STRAP_RISE;
  const above = Math.min(1, Math.max(HALTER_STRAPS_SHORTEST, (chestY - tipTarget) / ((bustY - topY) * size)));
  // A long dress (its hem below the knees as placed) lengthened to reach the ankles: a full-length gown on a
  // taller wearer, or one photographed shorter, stays full length
  const hemY = garment.rows.at(-1)?.y ?? garment.height;
  const hemOnPerson = chestY + (hemY - bustY) * size;
  let below = 1;
  const wanted = hemY > bustY ? wantedHemY(person, preview, garment.hemOnBody) : null;
  if (wanted !== null) {
    below = Math.max(MOST_SHORTENING, Math.min(MOST_LENGTHENING, (wanted - chestY) / ((hemY - bustY) * size)));
  } else if (person.kneeY && person.ankleY && hemOnPerson > person.kneeY * preview.height && hemY > bustY) {
    const ankle = person.ankleY * preview.height * (1 + LONG_DRESS_BELOW_ANKLES);
    below = Math.min(LONG_DRESS_MOST_LENGTHENING, Math.max(1, (ankle - chestY) / ((hemY - bustY) * size)));
  }
  if (above >= 1 && Math.abs(below - 1) < 1e-6) return { scale: 1 };
  return { scale: below, scaleAbove: above, anchor: { y: bustY / garment.height, shoulderLineSlope: 0 } };
}

// A dress's skirt hangs straight down from the waist on the wearer, its hem this wide (a share of the span
// between the hip joints): a shop photo's twirl or spread-out skirt is drawn in to it (never widened)
const HALTER_HEM_PER_HIPS = 1.3;
// The most a skirt's hem is drawn in (a share of its width)
const HALTER_HEM_MOST_NARROWING = 0.85;
// (The overlay's hem width warp starts this far below its waist position)
const HEM_START_BELOW_WAIST = 0.05;
// (and runs to the garment's bottom over this share of it, at the default waist position)
const HEM_RANGE_AT_DEFAULT_WAIST = 0.3;

/** A halter dress's skirt drawn in to hang from the wearer's waist: the overlay's hem width (negative: narrower)
 * and the waist position the narrowing starts below (the dress's narrowest row under its bust). Null when it
 * isn't a dress or its skirt is no wider than it hangs. */
function halterSkirt(person: PersonLandmarks, preview: ImageSize, garment: Garment, chest: PointPair, bust: PointPair) {
  const hips = person.hips.left && person.hips.right ? person.hips : null;
  const rows = garment.rows;
  if (!hips || rows.length < 3) return null;
  const px = (p: Point) => ({ x: p.x * preview.width, y: p.y * preview.height });
  const hipLeft = px(hips.left!), hipRight = px(hips.right!);
  const hipSpan = Math.hypot(hipRight.x - hipLeft.x, hipRight.y - hipLeft.y);
  const chestLeft = px(chest.left), chestRight = px(chest.right);
  const size = Math.hypot(chestRight.x - chestLeft.x, chestRight.y - chestLeft.y) /
    Math.max(1, Math.hypot(bust.right.x - bust.left.x, bust.right.y - bust.left.y));
  // The waist: the narrowest row between the bust and halfway down the garment
  const bustY = (bust.left.y + bust.right.y) / 2;
  const top = rows[0].y, bottom = rows[rows.length - 1].y;
  let waist: GarmentRowBoundary | null = null;
  for (const row of rows) {
    if (row.y <= bustY || row.y > top + (bottom - top) * 0.5) continue;
    if (!waist || row.width < waist.width) waist = row;
  }
  const widest = rows.reduce((most, row) => (row.width > most.width ? row : most), rows[0]);
  if (!waist || widest.y <= waist.y) return null;
  // (The overlay's hem warp narrows evenly from its start, below the waist, to the garment's bottom: the
  // narrowing set so the widest row comes out as wide as the skirt hangs)
  const waistPosition = waist.y / garment.height - HEM_START_BELOW_WAIST;
  const hemStart = waistPosition + HEM_START_BELOW_WAIST;
  const hemRange = HEM_RANGE_AT_DEFAULT_WAIST - (waistPosition - DEFAULT_WAIST_POSITION);
  const atWidest = Math.max(0.2, Math.min(1, (widest.y / garment.height - hemStart) / hemRange));
  const wanted = (hipSpan * HALTER_HEM_PER_HIPS) / (widest.width * size) - 1;
  if (wanted >= 0) return null;
  return { hem: Math.max(-HALTER_HEM_MOST_NARROWING, wanted / atWidest), waistPosition };
}

/** A halter (no shoulders): its bust line on the wearer's chest, sized to the chest, not the dress's; its own
 * length kept. Null when the garment isn't one or the hips aren't found (the chest's height needs them). */
function getHalterFit(person: PersonLandmarks, preview: ImageSize, garment: Garment) {
  // (A sleeve on it: a shoulder to fit by, not a halter or one-shoulder dress's bust; a saree, its pallu's narrow
  // tip at the top, has its blouse's)
  if (garment.sleeves?.left || garment.sleeves?.right) return null;
  const bust = garment.bust;
  if (!bust || bust.right.x - bust.left.x < 1 || person.clamped) return null;
  const chest = personChest(person, preview);
  if (!chest) return null;
  const placement = getShoulderAlignment(preview.width, preview.height, garment.width, garment.height, chest, bust);
  const skirt = halterSkirt(person, preview, garment, chest, bust);
  return {
    placement,
    hem: skirt?.hem,
    waistNarrowing: 0,
    slope: 0,
    hiddenShoulder: null,
    waistPosition: skirt?.waistPosition ?? DEFAULT_WAIST_POSITION,
    waistWidthBand: undefined,
    lengthWarp: halterStraps(person, preview, garment, chest, bust),
    lengthLimited: false,
    usesShoulderEdges: false,
    usesHips: false,
    usesWaist: false,
  };
}

/** Where on the wearer a hem at this place on the body (see bodyLength) goes, in photo pixels; null when it isn't
 * known or the wearer's hips aren't found */
function wantedHemY(person: PersonLandmarks, preview: ImageSize, hemOnBody: number | null | undefined) {
  if (hemOnBody == null || !Number.isFinite(hemOnBody)) return null;
  const hips = person.hips.left && person.hips.right ? (person.hips.left.y + person.hips.right.y) / 2 : person.hipCenter?.y;
  if (hips == null) return null;
  const seen = (level: number | null | undefined) => (level != null && level < 1 ? level * preview.height : null);
  const y = heightOnBody(hemOnBody, {
    shoulders: (person.shoulders.left.y + person.shoulders.right.y) / 2 * preview.height,
    hips: hips * preview.height,
    knees: seen(person.kneeY),
    ankles: seen(person.ankleY),
  });
  return y;
}

/** The most a garment is lengthened or shortened to put its hem at its place on the wearer's body */
const MOST_LENGTHENING = 2;
const MOST_SHORTENING = 0.5;
/** A typical build's shoulders to hips (joints), as a share of the shoulders' width edge to edge: where a dress
 * laid flat, its length measured against its shoulders, reaches on a body */
const TORSO_PER_SHOULDERS = 1.25;
/** A body's bust width (a garment's, across its front) as a share of its shoulders' width edge to edge */
const BUST_PER_SHOULDERS = 0.85;
/** The ankles' place on the body (see bodyLength): the furthest a dress laid flat is taken to reach */
const ANKLES = 3;

/** The garment's length below its shoulders (see Garment's hemOnBody), so its hem goes to its place on the
 * wearer's body; a dress laid flat placed by its length against its shoulders. Null for a top laid flat (it's
 * fitted to the hips) or when the wearer's hips aren't found. */
function hemToBody(
  person: PersonLandmarks, preview: ImageSize, garment: Garment, placement: Placement,
  targetShoulders: PointPair, garmentShoulders: PointPair, hemY: number, dress: boolean,
): LengthWarp | null {
  const shoulderY = (garmentShoulders.left.y + garmentShoulders.right.y) / 2;
  const span = Math.hypot(garmentShoulders.right.x - garmentShoulders.left.x, garmentShoulders.right.y - garmentShoulders.left.y);
  if (hemY - shoulderY < 1 || span < 1) return null;
  // (Laid flat or on a dress form: its shoulders' width from its bust when they measure wider than a body's are
  // for it, a drape or a mirrored-out shoulder (one-shoulder, hidden by hair) widening them; no further than the
  // ankles)
  const bust = garment.bust ? Math.hypot(garment.bust.right.x - garment.bust.left.x, garment.bust.right.y - garment.bust.left.y) : 0;
  const bodySpan = bust > 1 ? Math.min(span, bust / BUST_PER_SHOULDERS) : span;
  const laidFlat = dress ? placeOfLength((hemY - shoulderY) / bodySpan / TORSO_PER_SHOULDERS) : null;
  const onBody = garment.hemOnBody ?? (laidFlat === null ? null : Math.min(ANKLES, laidFlat));
  const wanted = wantedHemY(person, preview, onBody);
  if (wanted === null) return null;
  const size = placement.scale * preview.width / garment.width;
  const onPerson = (targetShoulders.left.y + targetShoulders.right.y) / 2 * preview.height;
  const scale = Math.max(MOST_SHORTENING, Math.min(MOST_LENGTHENING, (wanted - onPerson) / ((hemY - shoulderY) * size)));
  return { scale, anchor: { y: shoulderY / garment.height, shoulderLineSlope: 0 } };
}

/** A long dress or a saree (its hem below the wearer's knees as placed) lengthened below its shoulders to
 * reach the wearer's ankles: full length on a taller wearer too. With the ankles out of the photo, down to the
 * photo's bottom edge. */
function longDressLength(
  person: PersonLandmarks, preview: ImageSize, garment: Garment, placement: Placement,
  targetShoulders: PointPair, garmentShoulders: PointPair, hemY: number,
): LengthWarp {
  const size = placement.scale * preview.width / garment.width;
  const shoulderY = (garmentShoulders.left.y + garmentShoulders.right.y) / 2;
  const onPerson = (targetShoulders.left.y + targetShoulders.right.y) / 2 * preview.height;
  const length = (hemY - shoulderY) * size;
  if (length < 1 || !person.kneeY || onPerson + length < person.kneeY * preview.height) return { scale: 1 };
  const ankle = person.ankleY && person.ankleY < 1
    ? person.ankleY * preview.height * (1 + LONG_DRESS_BELOW_ANKLES)
    : preview.height;
  const scale = Math.min(LONG_DRESS_MOST_LENGTHENING, Math.max(1, (ankle - onPerson) / length));
  return scale > 1 ? { scale, anchor: { y: shoulderY / garment.height, shoulderLineSlope: 0 } } : { scale: 1 };
}

/** How much a body's shoulders fall from the neck to their outer ends, as a share of the span between them */
const BODY_SHOULDER_SLOPE = 0.12;
/** The most the warp's shoulder slope goes to (its slider's top) */
const MOST_SHOULDER_SLOPE = 0.25;

/** The shoulder slope that droops a garment's shoulders (measured, from its neckline's top) as much as a body's,
 * and how much higher (a share of the photo's height) it's placed so they still land on the wearer's shoulders.
 * Null for a garment already sloped as much (photographed on a person). */
function shoulderDroop(targets: PointPair, preview: ImageSize, garment: Garment, shoulders: PointPair) {
  const garmentSpan = Math.hypot(shoulders.right.x - shoulders.left.x, shoulders.right.y - shoulders.left.y);
  const personSpan = Math.hypot((targets.right.x - targets.left.x) * preview.width, (targets.right.y - targets.left.y) * preview.height);
  const shoulderY = (shoulders.left.y + shoulders.right.y) / 2;
  const topY = garment.rows[0]?.y ?? 0;
  const atShoulders = 1 - shoulderY / garment.height / 0.25;
  // (Its top no higher than its shoulders: its neckline's height unknown, nothing to measure the slope from)
  if (garmentSpan < 1 || personSpan < 1 || atShoulders <= 0.2 || topY >= shoulderY) return null;
  const missing = BODY_SHOULDER_SLOPE - (shoulderY - topY) / garmentSpan;
  if (missing <= 0.01) return null;
  // (The warp's droop at the shoulders, in photo pixels, per unit of slope)
  const size = personSpan / garmentSpan;
  const perSlope = (garment.height / garment.width) * garmentSpan * size * atShoulders;
  const slope = Math.min(MOST_SHOULDER_SLOPE, (missing * personSpan) / perSlope);
  return { slope, lift: (slope * perSlope) / preview.height };
}

/** Shoulders set placement. Hips and waist add local changes when the matching shirt regions exist. */
export function getLandmarkTorsoFit(person: PersonLandmarks, preview: ImageSize, garment: Garment) {
  const halter = getHalterFit(person, preview, garment);
  if (halter) return halter;
  const shirtShoulders = measuredShoulders(garment);
  // (Which of the garment's shoulders was hidden in its photo and taken from the other side, if one was: that
  // side's fabric is stretched out further to cover the wearer, a saree's pallu over their shoulder and arm)
  const mirroredSide: "left" | "right" | null = shirtShoulders && garment.shoulders
    ? shirtShoulders.left.x < garment.shoulders.left.x - 0.5 ? "left"
      : shirtShoulders.right.x > garment.shoulders.right.x + 0.5 ? "right" : null
    : null;
  const hiddenShoulder = mirroredSide ?? narrowTopSide(garment);
  const shoulderEdges = shirtShoulders && usableShoulderEdges(person, preview);
  // The shirt's shoulder seam goes on top of the shoulders where they were measured; otherwise slightly above
  // the detected shoulders (joints or edges)
  const onShoulders = onShoulderTops(person, preview, shoulderEdges || person.shoulders) ??
    liftShirtShoulders(shoulderEdges || person.shoulders, preview);
  // A garment whose shoulders slope less than a body's (laid flat): placed higher, its shoulders drooped back
  // down onto the wearer's, so its neckline comes up to the neck instead of hanging below it
  const droop = shirtShoulders ? shoulderDroop(onShoulders, preview, garment, shirtShoulders) : null;
  const targetShoulders = droop
    ? {
      left: { x: onShoulders.left.x, y: onShoulders.left.y - droop.lift },
      right: { x: onShoulders.right.x, y: onShoulders.right.y - droop.lift },
    }
    : onShoulders;
  const placement = getShoulderAlignment(preview.width, preview.height, garment.width, garment.height, targetShoulders, shirtShoulders);
  const hipCenter = person.hips.left && person.hips.right
    ? midpoint(person.hips.left, person.hips.right)
    : person.hipCenter;
  const { left, right } = person.waist;
  const waist = left && right ? { left, right } : null;
  const hem = garment.rows.at(-1);
  const dress = Boolean(hem && shirtShoulders &&
    hem.y - (shirtShoulders.left.y + shirtShoulders.right.y) / 2 > (shirtShoulders.right.x - shirtShoulders.left.x) * DRESS_LENGTH);
  const lengthFit = hipCenter && hem && shirtShoulders && !dress
    ? getShirtHemFit(
      { ...preview, shoulders: targetShoulders },
      { ...garment, shoulders: shirtShoulders, hem: { x: hem.centerX, y: hem.y } },
      hipCenter.y,
    )
    : null;
  // The hem where it was on the person the garment was photographed on, at the same place on the wearer's body;
  // a dress laid flat, where its length would reach on a typical build; a top laid flat, at the hips
  const bodyLength = shirtShoulders && hem
    ? hemToBody(person, preview, garment, placement, targetShoulders, shirtShoulders, hem.y, dress)
    : null;
  const lengthWarp: LengthWarp = bodyLength ?? (lengthFit
    ? { scale: lengthFit.lengthScale, anchor: { y: lengthFit.lengthAnchor, shoulderLineSlope: lengthFit.lengthAnchorSlope } }
    : dress && shirtShoulders && hem
      ? longDressLength(person, preview, garment, placement, targetShoulders, shirtShoulders, hem.y)
      : { scale: 1 });
  const waistFit = waist && shirtShoulders && hem
    ? getWaistFit(waist, preview, garment, placement, lengthWarp, shirtShoulders, hem)
    : null;

  return {
    placement,
    hem: undefined as number | undefined,
    slope: droop?.slope ?? 0,
    waistNarrowing: waistFit?.narrowing ?? 0,
    waistPosition: waistFit?.position ?? DEFAULT_WAIST_POSITION,
    waistWidthBand: waistFit?.band,
    lengthWarp,
    lengthLimited: lengthFit?.lengthLimited ?? false,
    usesShoulderEdges: Boolean(shoulderEdges),
    usesHips: Boolean(lengthFit || bodyLength),
    usesWaist: Boolean(waistFit),
    hiddenShoulder,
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
