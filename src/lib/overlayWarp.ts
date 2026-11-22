/** Pure geometry shared by the standalone lab and its regression tests.
 * Pixel coordinates point downwards; Three.js plane coordinates point upwards.
 * These demo pose points are deliberately fixed, not a body detector's output.
 */
export const DEMO_POSE = {
  leftShoulder: { x: 0.38, y: 0.24, visibility: 0.97 },
  rightShoulder: { x: 0.62, y: 0.25, visibility: 0.96 },
};

export function getDemoAlignment(
  personWidth: number,
  personHeight: number,
  garmentWidth: number,
  garmentHeight: number,
) {
  if (![personWidth, personHeight, garmentWidth, garmentHeight].every((n) => Number.isFinite(n) && n > 0)) {
    throw new Error("Image dimensions must be finite positive numbers.");
  }
  const left = { x: DEMO_POSE.leftShoulder.x * personWidth, y: DEMO_POSE.leftShoulder.y * personHeight };
  const right = { x: DEMO_POSE.rightShoulder.x * personWidth, y: DEMO_POSE.rightShoulder.y * personHeight };
  const width = Math.hypot(right.x - left.x, right.y - left.y) * 1.8;
  return {
    x: (left.x + right.x) / (2 * personWidth),
    y: ((left.y + right.y) / 2 + width * (garmentHeight / garmentWidth) * 0.35) / personHeight,
    scale: width / personWidth,
    rotation: Math.atan2(right.y - left.y, right.x - left.x) * 180 / Math.PI,
  };
}

/** Evaluate from the ORIGINAL vertex every time: slider changes never accumulate. */
export function warpGridVertex(
  originalX: number,
  originalY: number,
  aspect: number,
  waist: number,
  hem: number,
  slope: number,
) {
  const v = (aspect / 2 - originalY) / aspect;
  const x = originalX
    * (1 - waist * Math.exp(-Math.pow((v - 0.65) / 0.18, 2)))
    * (1 + hem * Math.max(0, (v - 0.7) / 0.3));
  const y = originalY - slope * aspect * Math.abs(originalX) * 2 * Math.max(0, 1 - v / 0.25);
  return { x, y };
}
