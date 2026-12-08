import type { GarmentSleeve } from "./garmentBounds";
import type { PersonLandmarks } from "./overlayWarp";
import { getLandmarkTorsoFit, photoPointToGarment } from "./shirtLandmarkTorso";

type Point = { x: number; y: number };
type ImageSize = { width: number; height: number };
type Shirt = Parameters<typeof getLandmarkTorsoFit>[2] & {
  sleeves?: { left: GarmentSleeve | null; right: GarmentSleeve | null };
};

type SleeveFit = {
  shoulder: Point;
  originalAngle: number;
  originalLength: number;
  upperAngle: number;
  upperLength: number;
  forearmAngle: number;
  length: number;
};

function getSleeveFit(sleeve: GarmentSleeve | null | undefined, elbow: Point | null, wrist: Point | null): SleeveFit | null {
  // If the elbow is hidden, a visible wrist can still give the sleeve a direction.
  const firstJoint = elbow ?? wrist;
  if (!sleeve || !firstJoint) return null;
  const { shoulder, cuff } = sleeve;
  const originalLength = Math.hypot(cuff.x - shoulder.x, cuff.y - shoulder.y);
  const upperLength = Math.hypot(firstJoint.x - shoulder.x, firstJoint.y - shoulder.y);
  if (originalLength < 1 || upperLength < 1) return null;

  const upperAngle = Math.atan2(firstJoint.y - shoulder.y, firstJoint.x - shoulder.x);
  const forearmLength = elbow && wrist ? Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) : 0;
  const forearmAngle = elbow && wrist && forearmLength >= 1
    ? Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x)
    : upperAngle;

  // Keep a short sleeve short. A long sleeve follows the elbow bend and stops at the wrist when visible.
  const length = wrist ? Math.min(originalLength, upperLength + forearmLength) : originalLength;
  return {
    shoulder,
    originalAngle: Math.atan2(cuff.y - shoulder.y, cuff.x - shoulder.x),
    originalLength,
    upperAngle,
    upperLength,
    forearmAngle,
    length,
  };
}

/** The parsed person photo and the measured shirt are all the renderer needs to calculate a fit. */
export function getLandmarkShirtFit(person: PersonLandmarks, preview: ImageSize, shirt: Shirt) {
  const torso = getLandmarkTorsoFit(person, preview, shirt);
  const garmentPoint = (point: Point | null) => point && photoPointToGarment(point, preview, shirt, torso.placement);

  return {
    ...torso,
    leftSleeve: getSleeveFit(shirt.sleeves?.left, garmentPoint(person.elbows.left), garmentPoint(person.wrists.left)),
    rightSleeve: getSleeveFit(shirt.sleeves?.right, garmentPoint(person.elbows.right), garmentPoint(person.wrists.right)),
  };
}

/** Blend only the vertices touching a painted sleeve, including across rows at its seam. */
export function makeSleeveWeights(parts: readonly (string | null)[], columns: number) {
  return parts.map((_, index) => {
    const column = index % columns;
    let weight = 0;
    for (let row = -1; row <= 1; row++) {
      for (let offset = -1; offset <= 1; offset++) {
        if (column + offset < 0 || column + offset >= columns) continue;
        if (parts[index + row * columns + offset] === "arm") {
          weight += (2 - Math.abs(row)) * (2 - Math.abs(offset));
        }
      }
    }
    return weight / 16;
  });
}

/** Fade beyond the measured sleeve so an incorrect sleeve label cannot pull on the hem. */
export function getSleeveRegionWeight(point: Point, fit: SleeveFit): number {
  const x = point.x - fit.shoulder.x;
  const y = point.y - fit.shoulder.y;
  const cos = Math.cos(fit.originalAngle);
  const sin = Math.sin(fit.originalAngle);
  const along = (x * cos + y * sin) / fit.originalLength;
  if (along <= 0) return 0;
  const across = Math.abs(-x * sin + y * cos) / fit.originalLength;
  const cuffFade = (1.25 - along) / 0.25;
  const sideFade = (0.85 - across) / 0.25;
  return Math.max(0, Math.min(1, cuffFade, sideFade));
}

/** Pull the outside of a sleeve toward its shoulder without raising the cuff. */
export function getSleeveSpreadX(x: number, shoulderX: number, side: "left" | "right", spread: number) {
  const offset = x - shoulderX;
  const outward = side === "left" ? Math.min(0, offset) : Math.max(0, offset);
  return x - outward * (1 - spread);
}

/** Reduce a warp if the proposed mesh folds a triangle or crushes it almost flat. */
export function keepWarpTrianglesOpen(base: Float32Array, proposed: Float32Array, triangles: ArrayLike<number>, areaReference = base) {
  const lerp = (index: number, strength: number) => base[index] + (proposed[index] - base[index]) * strength;
  const hasOpenTriangles = (strength: number) => {
    for (let i = 0; i < triangles.length; i += 3) {
      const a = 3 * triangles[i];
      const b = 3 * triangles[i + 1];
      const c = 3 * triangles[i + 2];
      const originalArea = (areaReference[b] - areaReference[a]) * (areaReference[c + 1] - areaReference[a + 1]) -
        (areaReference[b + 1] - areaReference[a + 1]) * (areaReference[c] - areaReference[a]);
      const ax = lerp(a, strength);
      const ay = lerp(a + 1, strength);
      const newArea = (lerp(b, strength) - ax) * (lerp(c + 1, strength) - ay) -
        (lerp(b + 1, strength) - ay) * (lerp(c, strength) - ax);
      if (!(newArea / originalArea >= 0.15)) return false;
    }
    return true;
  };

  if (hasOpenTriangles(1)) return 1;
  let safe = 0;
  let risky = 1;
  for (let i = 0; i < 8; i++) {
    const strength = (safe + risky) / 2;
    if (hasOpenTriangles(strength)) safe = strength;
    else risky = strength;
  }
  for (let i = 0; i < proposed.length; i++) proposed[i] = safe === 0 ? base[i] : lerp(i, safe);
  return safe;
}

/** Move one source pixel along the fitted sleeve path, keeping the shoulder seam attached. */
export function warpLandmarkSleevePoint(point: Point, fit: SleeveFit): Point {
  const fromShoulderX = point.x - fit.shoulder.x;
  const fromShoulderY = point.y - fit.shoulder.y;
  const cosOriginal = Math.cos(fit.originalAngle);
  const sinOriginal = Math.sin(fit.originalAngle);
  const sourceDistance = fromShoulderX * cosOriginal + fromShoulderY * sinOriginal;
  if (sourceDistance <= 0) return point;

  const progress = Math.min(1, sourceDistance / fit.originalLength);
  const distance = progress * fit.length;
  // Around the elbow, round off the bend so adjacent triangles do not make a sharp crease.
  const bendSize = Math.min(fit.upperLength * 0.2, Math.max(0, fit.length - fit.upperLength) * 0.5);
  const bendProgress = bendSize > 0 ? Math.min(1, Math.max(0, (distance - fit.upperLength + bendSize) / (2 * bendSize))) : 0;
  const pastElbow = bendSize > 0
    ? bendProgress * bendProgress * bendSize + Math.max(0, distance - fit.upperLength - bendSize)
    : Math.max(0, distance - fit.upperLength);
  const beforeElbow = distance - pastElbow;
  const centerX = fit.shoulder.x + beforeElbow * Math.cos(fit.upperAngle) + pastElbow * Math.cos(fit.forearmAngle);
  const centerY = fit.shoulder.y + beforeElbow * Math.sin(fit.upperAngle) + pastElbow * Math.sin(fit.forearmAngle);

  // Carry the fabric's width around the new center line. Fade in at the shoulder seam.
  const turn = fit.forearmAngle - fit.upperAngle;
  const angle = fit.upperAngle + bendProgress * Math.atan2(Math.sin(turn), Math.cos(turn));
  const across = -fromShoulderX * sinOriginal + fromShoulderY * cosOriginal;
  const beyondCuff = sourceDistance - progress * fit.originalLength;
  const targetX = centerX + beyondCuff * Math.cos(angle) - across * Math.sin(angle);
  const targetY = centerY + beyondCuff * Math.sin(angle) + across * Math.cos(angle);
  const seam = Math.min(1, progress * 4);
  const attachment = seam * seam * (3 - 2 * seam);
  return { x: point.x + attachment * (targetX - point.x), y: point.y + attachment * (targetY - point.y) };
}
