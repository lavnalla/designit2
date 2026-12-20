/** Pure geometry shared by the standalone lab and its regression tests.
 * Pixel coordinates point downwards; Three.js plane coordinates point upwards.
 * These demo pose points are deliberately fixed, not a body detector's output.
 */
export const DEMO_POSE = {
  leftShoulder: { x: 0.38, y: 0.24, visibility: 0.97 },
  rightShoulder: { x: 0.62, y: 0.25, visibility: 0.96 },
};

export const DEMO_LEG_POINTS = {
  leftHip: { x: 0.40, y: 0.53 },
  rightHip: { x: 0.60, y: 0.53 },
  leftAnkle: { x: 0.42, y: 0.92 },
  rightAnkle: { x: 0.58, y: 0.92 },
};

export const DEFAULT_WAIST_POSITION = 0.65;
export const MIN_GARMENT_LENGTH = 0.65;
export const MAX_GARMENT_LENGTH = 1.35;

type Point = { x: number; y: number };
type PointPair = { left: Point; right: Point };
type OptionalPointPair = { left: Point | null; right: Point | null };
type ShoulderImage = { width: number; height: number; shoulders: PointPair };
type GarmentRow = { y: number; leftX: number; rightX: number; width: number };

export type PersonLandmarks = ShoulderImage & {
  chestCenter: Point | null;
  shoulderEdges: OptionalPointPair;
  // Tops of the shoulders (where a shirt's shoulder seam sits); absent from older landmark JSON
  shoulderTops?: OptionalPointPair;
  hips: OptionalPointPair;
  hipCenter: Point | null;
  waist: OptionalPointPair;
  elbows: OptionalPointPair;
  wrists: OptionalPointPair;
  // How far down the photo (0 to 1) the knees and ankles are, when both of each show (from the pose; absent
  // from landmark JSON)
  kneeY?: number | null;
  ankleY?: number | null;
  confidence: number | null;
  clamped: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnitNumber(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

function readNormalizedPoint(value: unknown): Point | null {
  if (!isRecord(value)) return null;
  const { x, y } = value;
  return isUnitNumber(x) && isUnitNumber(y) ? { x, y } : null;
}

function readShoulderPoint(value: unknown, field: string): Point {
  const point = readNormalizedPoint(value);
  if (point) return point;
  throw new Error(`Shoulder JSON needs ${field} with x and y between 0 and 1.`);
}

function readLandmarkInputs(value: unknown) {
  if (!isRecord(value)) {
    throw new Error("Expected a shoulder JSON object with image and anchors.");
  }

  const { image, anchors } = value;
  if (!isRecord(image) ||
      typeof image.width !== "number" || !Number.isFinite(image.width) || image.width <= 0 ||
      typeof image.height !== "number" || !Number.isFinite(image.height) || image.height <= 0) {
    throw new Error("Shoulder JSON needs positive numbers for image.width and image.height.");
  }
  if (!isRecord(anchors)) {
    throw new Error("Shoulder JSON needs an anchors object with shoulderLeft and shoulderRight.");
  }

  // Use the points measured as fractions of the photo. The fitting math
  // will calculate distances and angles from them for the current preview.
  const first = readShoulderPoint(anchors.shoulderLeft, "anchors.shoulderLeft");
  const second = readShoulderPoint(anchors.shoulderRight, "anchors.shoulderRight");
  if (first.x === second.x && first.y === second.y) {
    throw new Error("Shoulder JSON needs two distinct shoulder points.");
  }

  // The garment fit expects the left and right sides as seen in the photo.
  const swapped = first.x > second.x;
  const shoulders = swapped ? { left: second, right: first } : { left: first, right: second };
  return { width: image.width, height: image.height, shoulders, anchors, swapped };
}

export function parsePersonShoulderJson(value: unknown): { width: number; height: number; shoulders: PointPair } {
  const { width, height, shoulders } = readLandmarkInputs(value);
  return { width, height, shoulders };
}

export function parsePersonLandmarkJson(value: unknown): PersonLandmarks {
  const { width, height, shoulders, anchors, swapped } = readLandmarkInputs(value);
  // Keep side labels tied to the shoulders even when a wrist crosses the other arm.
  const shoulderSidedPair = (leftValue: unknown, rightValue: unknown): OptionalPointPair => {
    const left = readNormalizedPoint(leftValue);
    const right = readNormalizedPoint(rightValue);
    return swapped ? { left: right, right: left } : { left, right };
  };

  return {
    width,
    height,
    shoulders,
    chestCenter: readNormalizedPoint(anchors.chestCenter),
    shoulderEdges: shoulderSidedPair(anchors.shoulderEdgeLeft, anchors.shoulderEdgeRight),
    // (Only when the JSON has them, so older landmark JSON reads exactly as before)
    ...(anchors.shoulderTopLeft || anchors.shoulderTopRight
      ? { shoulderTops: shoulderSidedPair(anchors.shoulderTopLeft, anchors.shoulderTopRight) }
      : {}),
    hips: shoulderSidedPair(anchors.hipLeft, anchors.hipRight),
    hipCenter: readNormalizedPoint(anchors.hipCenter),
    // Waist edges are measured independently by image side.
    waist: {
      left: readNormalizedPoint(anchors.waistLeft),
      right: readNormalizedPoint(anchors.waistRight),
    },
    elbows: shoulderSidedPair(anchors.elbowLeft, anchors.elbowRight),
    wrists: shoulderSidedPair(anchors.wristLeft, anchors.wristRight),
    confidence: isUnitNumber(anchors.confidence) ? anchors.confidence : null,
    clamped: anchors.clamped === true,
  };
}

function checkImageDimensions(...dimensions: number[]) {
  if (!dimensions.every((n) => Number.isFinite(n) && n > 0)) {
    throw new Error("Image dimensions must be finite positive numbers.");
  }
}

// Both pairs use pixels in their own images, with Y pointing down. Scale
// and rotate the garment pair, then move its midpoint to the photo midpoint.
function alignPointPairs(
  target: PointPair,
  garment: PointPair,
  personWidth: number,
  personHeight: number,
  garmentWidth: number,
  garmentHeight: number,
) {
  const targetDX = target.right.x - target.left.x;
  const targetDY = target.right.y - target.left.y;
  const garmentDX = garment.right.x - garment.left.x;
  const garmentDY = garment.right.y - garment.left.y;
  const pixelScale = Math.hypot(targetDX, targetDY) / Math.hypot(garmentDX, garmentDY);
  const angle = Math.atan2(targetDY, targetDX) - Math.atan2(garmentDY, garmentDX);
  const offsetX = ((garment.left.x + garment.right.x - garmentWidth) / 2) * pixelScale;
  const offsetY = ((garment.left.y + garment.right.y - garmentHeight) / 2) * pixelScale;
  const rotatedX = offsetX * Math.cos(angle) - offsetY * Math.sin(angle);
  const rotatedY = offsetX * Math.sin(angle) + offsetY * Math.cos(angle);

  // Placement sliders use fractions of the photo and rotation in degrees.
  return {
    x: ((target.left.x + target.right.x) / 2 - rotatedX) / personWidth,
    y: ((target.left.y + target.right.y) / 2 - rotatedY) / personHeight,
    scale: pixelScale * garmentWidth / personWidth,
    rotation: angle * 180 / Math.PI,
  };
}

export function getShoulderAlignment(
  personWidth: number,
  personHeight: number,
  garmentWidth: number,
  garmentHeight: number,
  personShoulders: PointPair,
  garmentShoulders?: PointPair | null,
) {
  checkImageDimensions(personWidth, personHeight, garmentWidth, garmentHeight);

  // Person points are fractions of the photo. Convert each axis to pixels
  // before measuring the angle so tall and wide photos both fit correctly.
  const left = { x: personShoulders.left.x * personWidth, y: personShoulders.left.y * personHeight };
  const right = { x: personShoulders.right.x * personWidth, y: personShoulders.right.y * personHeight };
  const personSpan = Math.hypot(right.x - left.x, right.y - left.y);
  if (!Number.isFinite(personSpan) || personSpan === 0) {
    throw new Error("Person shoulder points must be finite and distinct.");
  }

  // Garment shoulder points from the saved mask are already in pixels.
  if (garmentShoulders) {
    const span = Math.hypot(
      garmentShoulders.right.x - garmentShoulders.left.x,
      garmentShoulders.right.y - garmentShoulders.left.y,
    );
    if (Number.isFinite(span) && span >= 1) {
      return alignPointPairs({ left, right }, garmentShoulders, personWidth, personHeight, garmentWidth, garmentHeight);
    }
  }

  // Estimate the full garment width when the mask has no usable shoulder points.
  const width = personSpan * 1.8;
  return {
    x: (left.x + right.x) / (2 * personWidth),
    y: ((left.y + right.y) / 2 + width * (garmentHeight / garmentWidth) * 0.35) / personHeight,
    scale: width / personWidth,
    rotation: Math.atan2(right.y - left.y, right.x - left.x) * 180 / Math.PI,
  };
}

export function getDemoAlignment(
  personWidth: number,
  personHeight: number,
  garmentWidth: number,
  garmentHeight: number,
  garmentShoulders?: PointPair | null,
) {
  return getShoulderAlignment(
    personWidth,
    personHeight,
    garmentWidth,
    garmentHeight,
    { left: DEMO_POSE.leftShoulder, right: DEMO_POSE.rightShoulder },
    garmentShoulders,
  );
}

export function getShirtHemFit(
  photo: ShoulderImage,
  shirt: ShoulderImage & { hem: Point },
  targetHemY: number,
) {
  const { left, right } = shirt.shoulders;
  const shoulderWidth = right.x - left.x;
  if (!Number.isFinite(shoulderWidth) || shoulderWidth < 1) return null;

  // Use the line through both shirt shoulders as the fixed edge of the warp.
  const lengthAnchorSlope = (right.y - left.y) / shoulderWidth;
  const shoulderYAtHemX = left.y + (shirt.hem.x - left.x) * lengthAnchorSlope;
  const shoulderYAtCenter = left.y + (shirt.width / 2 - left.x) * lengthAnchorSlope;
  const lengthInShirt = shirt.hem.y - shoulderYAtHemX;
  if (!Number.isFinite(lengthInShirt) || lengthInShirt <= 0) return null;

  const placement = getShoulderAlignment(
    photo.width, photo.height, shirt.width, shirt.height, photo.shoulders, shirt.shoulders,
  );
  const radians = placement.rotation * Math.PI / 180;
  const pixelScale = placement.scale * photo.width / shirt.width;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);

  // Measure both distances in the preview. Rotation can affect where the hem lands.
  const shoulderYInPhoto = placement.y * photo.height + pixelScale * (
    (shirt.hem.x - shirt.width / 2) * sin + (shoulderYAtHemX - shirt.height / 2) * cos
  );
  const currentLength = lengthInShirt * pixelScale * cos;
  const targetLength = targetHemY * photo.height - shoulderYInPhoto;
  if (!Number.isFinite(currentLength) || currentLength <= 0 ||
      !Number.isFinite(targetLength) || targetLength <= 0) return null;

  const requiredScale = targetLength / currentLength;
  const lengthScale = Math.min(MAX_GARMENT_LENGTH, Math.max(MIN_GARMENT_LENGTH, requiredScale));
  return {
    ...placement,
    lengthScale,
    lengthAnchor: shoulderYAtCenter / shirt.height,
    lengthAnchorSlope,
    lengthLimited: lengthScale !== requiredScale,
  };
}

export function getPantsAlignment(
  personWidth: number,
  personHeight: number,
  garmentWidth: number,
  garmentHeight: number,
  rows: readonly GarmentRow[],
) {
  checkImageDimensions(personWidth, personHeight, garmentWidth, garmentHeight);
  const { leftHip, rightHip, leftAnkle, rightAnkle } = DEMO_LEG_POINTS;
  const hipX = (leftHip.x + rightHip.x) / 2;
  const hipY = (leftHip.y + rightHip.y) / 2;
  const shoulderX = (DEMO_POSE.leftShoulder.x + DEMO_POSE.rightShoulder.x) / 2;
  const shoulderY = (DEMO_POSE.leftShoulder.y + DEMO_POSE.rightShoulder.y) / 2;

  // Use the existing fit rules: the waist sits 22% of the way from hips to
  // shoulders, and its width is 1.45 times the distance between hips.
  const waistX = hipX + (shoulderX - hipX) * 0.22;
  const waistY = hipY + (shoulderY - hipY) * 0.22;
  const halfWaistX = (rightHip.x - leftHip.x) * 1.45 / 2;
  const halfWaistY = (rightHip.y - leftHip.y) * 1.45 / 2;

  // The measured rows run from top to bottom in PNG pixels. Use the widest
  // row within the top 8% for the waistband, anchored at the first row's Y.
  const waistbandRow = rows[0]?.y ?? 0;
  const lastRow = rows.at(-1)?.y ?? 0;
  const cuffRow = lastRow > waistbandRow ? lastRow : garmentHeight;
  const waistbandEnd = waistbandRow + (cuffRow - waistbandRow) * 0.08;
  let widestRow: GarmentRow | undefined;
  for (const row of rows) {
    if (row.y > waistbandEnd) break;
    if (row.rightX - row.leftX >= 1 && (!widestRow || row.width > widestRow.width)) {
      widestRow = row;
    }
  }

  // With no usable mask, fit the whole image as a tightly cropped cutout.
  const placement = alignPointPairs(
    {
      left: { x: (waistX - halfWaistX) * personWidth, y: (waistY - halfWaistY) * personHeight },
      right: { x: (waistX + halfWaistX) * personWidth, y: (waistY + halfWaistY) * personHeight },
    },
    {
      left: { x: widestRow?.leftX ?? 0, y: waistbandRow },
      right: { x: widestRow?.rightX ?? garmentWidth, y: waistbandRow },
    },
    personWidth,
    personHeight,
    garmentWidth,
    garmentHeight,
  );

  // Compare fitted cuff distance to the mock ankle target in photo pixels.
  // One length multiplier moves both cuffs while the waistband stays anchored.
  const fittedPixelsPerPngPixel = placement.scale * personWidth / garmentWidth;
  const fittedLength = (cuffRow - waistbandRow) * fittedPixelsPerPngPixel;
  const targetLength = (Math.max(leftAnkle.y, rightAnkle.y) - waistY) * personHeight;
  const lengthScale = fittedLength > 0
    ? Math.min(MAX_GARMENT_LENGTH, Math.max(MIN_GARMENT_LENGTH, targetLength / fittedLength))
    : 1;
  return { ...placement, lengthScale, lengthAnchor: waistbandRow / garmentHeight };
}

type WarpOptions = {
  waistPosition?: number;
  torsoCenter?: number;
  lengthScale?: number;
  lengthAnchor?: number;
  lengthAnchorSlope?: number;
  // The length change above the anchor line, when it's not lengthScale (a halter's straps shortened, the
  // dress below its bust left as it is)
  lengthScaleAbove?: number;
  bodyWeight?: number;
  waistWeight?: number;
  waistFalloff?: "gaussian" | "torso";
  shoulderWeight?: number;
};

/** Evaluate from the ORIGINAL vertex every time: slider changes never accumulate. */
export function warpGridVertex(
  originalX: number,
  originalY: number,
  aspect: number,
  waist: number,
  hem: number,
  slope: number,
  {
    waistPosition = DEFAULT_WAIST_POSITION,
    torsoCenter = 0,
    lengthScale = 1,
    lengthAnchor = 0,
    lengthAnchorSlope = 0,
    lengthScaleAbove,
    bodyWeight = 1,
    waistWeight = 1,
    waistFalloff = "gaussian",
    shoulderWeight = 1,
  }: WarpOptions = {},
) {
  // Three.js Y points up; v and lengthAnchor are fractions down the PNG.
  const v = (aspect / 2 - originalY) / aspect;
  const waistShift = waistPosition - DEFAULT_WAIST_POSITION;
  const hemStart = 0.7 + waistShift;
  const hemRange = Math.max(Number.EPSILON, 0.3 - waistShift);
  // An automatic torso profile already blends from the shoulders through the hem.
  const localWaist = waistFalloff === "torso" ? 1 : Math.exp(-Math.pow((v - waistPosition) / 0.18, 2));
  const warpedX = (originalX - torsoCenter)
    * (1 - waist * waistWeight * localWaist)
    * (1 + hem * Math.max(0, (v - hemStart) / hemRange))
    + torsoCenter;
  const shoulderOffset = slope * aspect * Math.abs(originalX - torsoCenter) * 2 * Math.max(0, 1 - v / 0.25);

  // Length changes leave the anchor line fixed. It can follow tilted shoulders.
  const anchorY = (0.5 - lengthAnchor) * aspect - originalX * lengthAnchorSlope;
  const scaleHere = lengthScaleAbove !== undefined && originalY > anchorY ? lengthScaleAbove : lengthScale;
  const lengthOffset = (originalY - anchorY) * (scaleHere - 1);
  const x = (1 - bodyWeight) * originalX + bodyWeight * warpedX;
  const y = originalY + lengthOffset - shoulderOffset * shoulderWeight;
  return { x, y };
}

export function makeWarpWeights<Part>(
  parts: readonly (Part | null)[],
  columns: number,
  moves: (part: Part) => boolean,
) {
  if (!Number.isInteger(columns) || columns < 1) {
    throw new Error("Grid columns must be a positive integer.");
  }
  const known = parts.map((part) => part === null ? null : Number(moves(part)));
  const filled = known.map((weight, index) => {
    if (weight !== null) return weight;
    const rowStart = index - (index % columns);
    const rowEnd = Math.min(rowStart + columns, known.length);

    // Empty vertices copy the nearest known weight in their own grid row.
    for (let distance = 1; distance < columns; distance += 1) {
      const left = index - distance >= rowStart ? known[index - distance] : null;
      if (left !== null) return left;
      const right = index + distance < rowEnd ? known[index + distance] : null;
      if (right !== null) return right;
    }
    return 1;
  });

  // Smooth neighbors within each row so different garment regions blend.
  return filled.map((weight, index) => {
    const left = index % columns > 0 ? filled[index - 1] : weight;
    const right = (index + 1) % columns > 0 && index + 1 < filled.length ? filled[index + 1] : weight;
    return (left + weight + right) / 3;
  });
}
