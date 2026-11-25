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
type GarmentRow = { y: number; leftX: number; rightX: number; width: number };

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

export function getDemoAlignment(
  personWidth: number,
  personHeight: number,
  garmentWidth: number,
  garmentHeight: number,
  garmentShoulders?: PointPair | null,
) {
  checkImageDimensions(personWidth, personHeight, garmentWidth, garmentHeight);
  const left = { x: DEMO_POSE.leftShoulder.x * personWidth, y: DEMO_POSE.leftShoulder.y * personHeight };
  const right = { x: DEMO_POSE.rightShoulder.x * personWidth, y: DEMO_POSE.rightShoulder.y * personHeight };
  if (garmentShoulders) {
    const span = Math.hypot(
      garmentShoulders.right.x - garmentShoulders.left.x,
      garmentShoulders.right.y - garmentShoulders.left.y,
    );
    if (Number.isFinite(span) && span >= 1) {
      return alignPointPairs({ left, right }, garmentShoulders, personWidth, personHeight, garmentWidth, garmentHeight);
    }
  }

  // Keep the original demo fit as a fallback when the mask has no usable shoulders.
  const width = Math.hypot(right.x - left.x, right.y - left.y) * 1.8;
  return {
    x: (left.x + right.x) / (2 * personWidth),
    y: ((left.y + right.y) / 2 + width * (garmentHeight / garmentWidth) * 0.35) / personHeight,
    scale: width / personWidth,
    rotation: Math.atan2(right.y - left.y, right.x - left.x) * 180 / Math.PI,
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
  bodyWeight?: number;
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
    bodyWeight = 1,
    shoulderWeight = 1,
  }: WarpOptions = {},
) {
  // Three.js Y points up; v and lengthAnchor are fractions down the PNG.
  const v = (aspect / 2 - originalY) / aspect;
  const waistShift = waistPosition - DEFAULT_WAIST_POSITION;
  const hemStart = 0.7 + waistShift;
  const hemRange = Math.max(Number.EPSILON, 0.3 - waistShift);
  const warpedX = (originalX - torsoCenter)
    * (1 - waist * Math.exp(-Math.pow((v - waistPosition) / 0.18, 2)))
    * (1 + hem * Math.max(0, (v - hemStart) / hemRange))
    + torsoCenter;
  const shoulderOffset = slope * aspect * Math.abs(originalX - torsoCenter) * 2 * Math.max(0, 1 - v / 0.25);

  // A vertex on the waistband has zero distance from the anchor, so
  // the length slider only has an effect on vertices away from that row.
  const anchorY = (0.5 - lengthAnchor) * aspect;
  const lengthOffset = (originalY - anchorY) * (lengthScale - 1);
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
