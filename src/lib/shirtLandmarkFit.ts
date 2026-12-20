import type { GarmentSleeve } from "./garmentBounds";
import type { PersonLandmarks } from "./overlayWarp";
import { getLandmarkTorsoFit, photoPointToGarment } from "./shirtLandmarkTorso";

type Point = { x: number; y: number };
type ImageSize = { width: number; height: number };
type Shirt = Parameters<typeof getLandmarkTorsoFit>[2] & {
  sleeves?: { left: GarmentSleeve | null; right: GarmentSleeve | null };
};

type SleevePath = {
  shoulder: Point;
  originalAngle: number;
  originalLength: number;
  upperAngle: number;
  upperLength: number;
  forearmAngle: number;
  length: number;
};

type SleeveFit = SleevePath & {
  followsWrist: boolean;
  /** Laid along the arm, the sleeve reaches at least halfway down the forearm: the wearer's forearm is under it,
   * never drawn over it */
  coversForearm: boolean;
  /** Much longer than the arm and hanging down (a saree's pallu, a cape's drape, marked as an arm part): it hangs
   * over the arm as it is, the garment's side stretched out over the arm, not bent along it */
  hangs: boolean;
  overlapsTorso: boolean;
  crossesTorso: boolean;
};

const MAX_LONG_SLEEVE_STRETCH = 1.4;
/** A sleeve this many times as long as the arm (shoulder to wrist), or more, hangs */
const HANGING_PER_ARM = 1.4;
/** and points down, at most this far (radians) off straight down */
const HANGING_MOST_SLANT = Math.PI / 5;
/** A long sleeve's average width is at most this share of its length */
const LONG_SLEEVE_MOST_WIDTH = 0.45;
const MIN_TRIANGLE_AREA_RATIO = 0.15;

function sleeveLength({ shoulder, cuff }: GarmentSleeve) {
  return Math.hypot(cuff.x - shoulder.x, cuff.y - shoulder.y);
}

function getSleeveFit(
  sleeve: GarmentSleeve | null | undefined,
  elbow: Point | null,
  wrist: Point | null,
  shoulderSpan: number,
  side: "left" | "right",
): SleeveFit | null {
  // If the elbow is hidden, a visible wrist can still give the sleeve a direction.
  const firstJoint = elbow ?? wrist;
  if (!sleeve || !firstJoint) return null;
  const { shoulder, cuff } = sleeve;
  const originalLength = sleeveLength(sleeve);
  const upperLength = Math.hypot(firstJoint.x - shoulder.x, firstJoint.y - shoulder.y);
  if (originalLength < 1 || upperLength < 1) return null;

  const upperAngle = Math.atan2(firstJoint.y - shoulder.y, firstJoint.x - shoulder.x);
  const forearmLength = elbow && wrist ? Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) : 0;
  const forearmAngle = elbow && wrist && forearmLength >= 1
    ? Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x)
    : upperAngle;

  // Measure the sleeve against the garment's shoulders so a short sleeve on a bent arm stays short.
  // (Not a cape or flutter sleeve, long only from its shoulder to its lowest corner: much wider than a long
  // sleeve's tube, it keeps its own shape)
  const tube = sleeve.width === undefined || sleeve.width < originalLength * LONG_SLEEVE_MOST_WIDTH;
  const originalAngle = Math.atan2(cuff.y - shoulder.y, cuff.x - shoulder.x);
  // (The arm's length, its forearm taken as long as its upper arm when it isn't seen)
  const armLength = upperLength + (forearmLength || upperLength);
  const hangs = originalLength >= armLength * HANGING_PER_ARM && Math.abs(originalAngle - Math.PI / 2) <= HANGING_MOST_SLANT;
  const followsWrist = !hangs && wrist !== null && shoulderSpan >= 1 && originalLength >= shoulderSpan && tube;
  const inward = side === "left" ? 1 : -1;
  const towardTorso = wrist && (wrist.x - shoulder.x) * inward;
  const overlapsTorso = followsWrist && towardTorso !== null && towardTorso >= -shoulderSpan * 0.1;
  const crossesTorso = followsWrist && elbow !== null && wrist !== null && towardTorso !== null &&
    towardTorso > shoulderSpan * 0.25 && (wrist.x - elbow.x) * inward > shoulderSpan * 0.2;
  const maxLength = followsWrist ? originalLength * MAX_LONG_SLEEVE_STRETCH : originalLength;
  const length = wrist ? Math.min(maxLength, upperLength + forearmLength) : originalLength;
  const coversForearm = elbow !== null && wrist !== null && maxLength >= upperLength + forearmLength * 0.5;
  return {
    shoulder,
    originalAngle,
    originalLength,
    upperAngle,
    upperLength,
    forearmAngle,
    length,
    followsWrist,
    coversForearm: coversForearm || hangs,
    hangs,
    overlapsTorso,
    crossesTorso,
  };
}

/** The parsed person photo and the measured shirt are all the renderer needs to calculate a fit. */
export function getLandmarkShirtFit(person: PersonLandmarks, preview: ImageSize, shirt: Shirt) {
  const torso = getLandmarkTorsoFit(person, preview, shirt);
  const garmentPoint = (point: Point | null) => point && photoPointToGarment(point, preview, shirt, torso.placement);
  const shoulderSpan = shirt.shoulders
    ? Math.hypot(shirt.shoulders.right.x - shirt.shoulders.left.x, shirt.shoulders.right.y - shirt.shoulders.left.y)
    : 0;
  const leftSleeve = getSleeveFit(shirt.sleeves?.left, garmentPoint(person.elbows.left), garmentPoint(person.wrists.left), shoulderSpan, "left");
  const rightSleeve = getSleeveFit(shirt.sleeves?.right, garmentPoint(person.elbows.right), garmentPoint(person.wrists.right), shoulderSpan, "right");
  // An untracked arm behind a visible crossed arm has no safe path for a long sleeve.
  const isHidden = (side: "left" | "right", otherSleeve: SleeveFit | null) => {
    const sleeve = shirt.sleeves?.[side];
    return Boolean(otherSleeve?.crossesTorso && !person.elbows[side] && !person.wrists[side] &&
      sleeve && sleeveLength(sleeve) >= shoulderSpan);
  };

  return {
    ...torso,
    leftSleeve,
    rightSleeve,
    hiddenSleeves: { left: isHidden("left", rightSleeve), right: isHidden("right", leftSleeve) },
  };
}

/** Blend only the vertices touching a painted sleeve, including across rows at its seam. */
export function makeSleeveWeights(parts: readonly (string | null)[], columns: number, extendAcrossTransparency = false) {
  return parts.map((part, index) => {
    const column = index % columns;
    if (extendAcrossTransparency && part === null) {
      // Some triangles carry fabric even when all three corners are outside the cutout.
      // Let those support vertices follow the sleeve, easing out across the empty space.
      let nearestArm = Infinity;
      let nearestBody = Infinity;
      for (let row = -3; row <= 3; row += 1) {
        for (let offset = -3; offset <= 3; offset += 1) {
          if (column + offset < 0 || column + offset >= columns) continue;
          const neighbor = parts[index + row * columns + offset];
          if (neighbor === "arm") nearestArm = Math.min(nearestArm, Math.hypot(row, offset));
          if (neighbor === "body") nearestBody = Math.min(nearestBody, Math.hypot(row, offset));
        }
      }
      if (nearestArm >= 4) return 0;
      // In the gap next to the torso, keep its supporting vertices from following the arm.
      const armInfluence = Math.max(0, Math.min(1, (nearestBody - nearestArm + 1) / 2));
      return (4 - nearestArm) / 3 * armInfluence;
    }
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
  const cuffFade = fit.followsWrist ? (1.35 - along) / 0.25 : (1.25 - along) / 0.25;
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
  const isOpen = (index: number, strength: number) => {
    const a = 3 * triangles[index];
    const b = 3 * triangles[index + 1];
    const c = 3 * triangles[index + 2];
    const originalArea = (areaReference[b] - areaReference[a]) * (areaReference[c + 1] - areaReference[a + 1]) -
      (areaReference[b + 1] - areaReference[a + 1]) * (areaReference[c] - areaReference[a]);
    const ax = lerp(a, strength);
    const ay = lerp(a + 1, strength);
    const newArea = (lerp(b, strength) - ax) * (lerp(c + 1, strength) - ay) -
      (lerp(b + 1, strength) - ay) * (lerp(c, strength) - ax);
    return newArea / originalArea >= MIN_TRIANGLE_AREA_RATIO;
  };
  const hasOpenTriangles = (strength: number) => {
    for (let i = 0; i < triangles.length; i += 3) {
      if (!isOpen(i, strength)) return false;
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

/** Give a tight triangle room locally before reducing the fit of the entire cuff. */
function relaxSleeveTriangles(base: Float32Array, fitted: Float32Array, movable: Float32Array, triangles: ArrayLike<number>) {
  for (let pass = 0; pass < 24; pass += 1) {
    let adjusted = false;
    for (let i = 0; i < triangles.length; i += 3) {
      const corners = [triangles[i], triangles[i + 1], triangles[i + 2]];
      if (!corners.some((corner) => movable[corner] > 0)) continue;
      const [a, b, c] = corners.map((corner) => 3 * corner);
      const originalArea = (base[b] - base[a]) * (base[c + 1] - base[a + 1]) -
        (base[b + 1] - base[a + 1]) * (base[c] - base[a]);
      const area = (fitted[b] - fitted[a]) * (fitted[c + 1] - fitted[a + 1]) -
        (fitted[b + 1] - fitted[a + 1]) * (fitted[c] - fitted[a]);
      const direction = Math.sign(originalArea);
      const needed = Math.abs(originalArea) * (MIN_TRIANGLE_AREA_RATIO + 0.03) - area * direction;
      if (needed <= 0) continue;

      // Move each corner perpendicular to its opposite edge to open the triangle.
      const normals = [
        { x: fitted[b + 1] - fitted[c + 1], y: fitted[c] - fitted[b] },
        { x: fitted[c + 1] - fitted[a + 1], y: fitted[a] - fitted[c] },
        { x: fitted[a + 1] - fitted[b + 1], y: fitted[b] - fitted[a] },
      ];
      const total = normals.reduce((sum, normal, j) =>
        sum + movable[corners[j]] * (normal.x * normal.x + normal.y * normal.y), 0);
      if (total <= Number.EPSILON) continue;
      const correction = Math.min(1, needed / total) * direction;
      for (let j = 0; j < 3; j += 1) {
        const corner = corners[j];
        const step = correction * movable[corner];
        fitted[3 * corner] += step * normals[j].x;
        fitted[3 * corner + 1] += step * normals[j].y;
      }
      adjusted ||= needed > 1e-7;
    }
    if (!adjusted) return;
  }
}

/** Find the destination of a source pixel on the shoulder, elbow and wrist path. */
function getSleeveTarget(point: Point, fit: SleevePath, cuffWidth: number, separate = false) {
  const fromShoulderX = point.x - fit.shoulder.x;
  const fromShoulderY = point.y - fit.shoulder.y;
  const cosOriginal = Math.cos(fit.originalAngle);
  const sinOriginal = Math.sin(fit.originalAngle);
  const sourceDistance = fromShoulderX * cosOriginal + fromShoulderY * sinOriginal;
  if (sourceDistance <= 0) return null;

  const progress = Math.min(1, sourceDistance / fit.originalLength);
  const distance = progress * fit.length;
  // An independent sleeve has more room for a smooth bend across the elbow.
  const bendSize = Math.min(fit.upperLength * (separate ? 0.4 : 0.2), Math.max(0, fit.length - fit.upperLength) * 0.5);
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
  const widthScale = 1 - (1 - cuffWidth) * progress;
  const across = (-fromShoulderX * sinOriginal + fromShoulderY * cosOriginal) * widthScale;
  const beyondCuff = sourceDistance - progress * fit.originalLength;
  const targetX = centerX + beyondCuff * Math.cos(angle) - across * Math.sin(angle);
  const targetY = centerY + beyondCuff * Math.sin(angle) + across * Math.cos(angle);
  return { x: targetX, y: targetY, progress };
}

function sleeveAttachment(progress: number, seamFraction: number) {
  const seam = Math.min(1, progress / seamFraction);
  return seam * seam * (3 - 2 * seam);
}

/** Move one source pixel along the fitted sleeve path, keeping the shoulder seam attached. */
export function warpLandmarkSleevePoint(point: Point, fit: SleevePath, cuffWidth = 1): Point {
  const target = getSleeveTarget(point, fit, cuffWidth);
  if (!target) return point;
  const attachment = sleeveAttachment(target.progress, 0.25);
  return { x: point.x + attachment * (target.x - point.x), y: point.y + attachment * (target.y - point.y) };
}

/** Fit a separate sleeve only over its own textured triangles, leaving the torso mesh untouched. */
export function warpSeparateSleeveMesh(
  original: Float32Array,
  base: Float32Array,
  garment: ImageSize,
  fit: SleeveFit,
  { triangles, strength, spread }: { triangles: ArrayLike<number>; strength: number; spread: number },
) {
  const fitted = base.slice();
  if (strength <= 0) return fitted;

  const aspect = garment.height / garment.width;
  const movable = new Float32Array(base.length / 3);
  const sleeveVertices = new Set(Array.from(triangles));
  for (const index of sleeveVertices) {
    const offset = index * 3;
    const point = {
      x: (original[offset] + 0.5) * garment.width,
      y: (aspect / 2 - original[offset + 1]) * garment.width,
    };
    const target = getSleeveTarget(point, fit, spread, true);
    if (!target) continue;

    // Move the free sleeve at full strength after a small, fixed shoulder seam.
    const attachment = sleeveAttachment(target.progress, 0.125);
    fitted[offset] += strength * attachment * (target.x / garment.width - 0.5 - base[offset]);
    fitted[offset + 1] += strength * attachment * (aspect / 2 - target.y / garment.width - base[offset + 1]);
    // Give the elbow room to turn while keeping the cuff close to its wrist.
    movable[index] = attachment * (1 - target.progress * 0.85);
  }
  relaxSleeveTriangles(base, fitted, movable, triangles);
  keepWarpTrianglesOpen(base, fitted, triangles);
  return fitted;
}

/** Move one sleeve on the mesh. Its shoulder stays attached and its cuff can follow the wrist. */
export function warpSleeveMesh(
  original: Float32Array,
  base: Float32Array,
  garment: ImageSize,
  fit: SleeveFit,
  { side, centerX, parts, weights, strength, spread, triangles }: {
    side: "left" | "right";
    centerX: number;
    parts: readonly (string | null)[];
    weights: readonly number[];
    strength: number;
    spread: number;
    triangles?: ArrayLike<number>;
  },
) {
  const aspect = garment.height / garment.width;
  const fitted = base.slice();
  const movable = fit.followsWrist ? new Float32Array(weights.length) : null;
  const shortSleeveSpread: { vertex: number; weight: number }[] = [];
  for (let i = 0; i < weights.length; i++) {
    const vertex = i * 3;
    const x = (original[vertex] + 0.5) * garment.width;
    if (!weights[i] || (x < centerX ? "left" : "right") !== side) continue;

    const point = { x, y: (aspect / 2 - original[vertex + 1]) * garment.width };
    const region = getSleeveRegionWeight(point, fit);
    if (region === 0) continue;

    // For a long sleeve, give the painted cuff full weight. Nearby transparent vertices
    // follow it too, so the mesh does not pinch against a stationary edge.
    if (strength > 0) {
      const weight = fit.followsWrist && parts[i] === "arm" ? 1 : weights[i];
      const moved = warpLandmarkSleevePoint(point, fit, fit.followsWrist ? spread : 1);
      const influence = strength * weight * region;
      fitted[vertex] += influence * (moved.x / garment.width - 0.5 - base[vertex]);
      fitted[vertex + 1] += influence * (aspect / 2 - moved.y / garment.width - base[vertex + 1]);
      if (movable && parts[i] !== "body" && (fitted[vertex] !== base[vertex] || fitted[vertex + 1] !== base[vertex + 1])) {
        movable[i] = parts[i] === "arm" ? 0.35 : 1;
      }
    }

    if (!fit.followsWrist && spread < 1) {
      const spreadWeight = parts[i] === "arm" ? Math.max(0.75, weights[i]) : weights[i];
      shortSleeveSpread.push({ vertex, weight: region * spreadWeight });
    }
  }
  if (triangles) {
    if (movable) relaxSleeveTriangles(base, fitted, movable, triangles);
    keepWarpTrianglesOpen(base, fitted, triangles);
  }

  if (shortSleeveSpread.length === 0) return fitted;
  const narrower = fitted.slice();
  const shoulderX = fit.shoulder.x / garment.width - 0.5;
  for (const { vertex, weight } of shortSleeveSpread) {
    narrower[vertex] = getSleeveSpreadX(fitted[vertex], shoulderX, side, 1 - (1 - spread) * weight);
  }
  if (triangles) keepWarpTrianglesOpen(fitted, narrower, triangles);
  return narrower;
}
