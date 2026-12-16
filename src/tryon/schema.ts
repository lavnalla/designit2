import { detectBodyAnchors, type BodyAnchors } from "../cv/bodyAnchors";
import type { Landmark } from "../lib/photoTryOn";
import { measureBodyNeck } from "./neck";
import { waistWithoutArms } from "./bodyMeasurements";

export type Point = { x: number; y: number };
export type BodyLandmark = Landmark & { z?: number };
export type Neckline = { left: Point; right: Point; front: Point; curve?: Point[] };
export type GarmentNeckline = Neckline & { fit?: "neck" | "preserve"; cutOpening?: boolean };
export type BodyNeck = Neckline & { confidence: number };
export type GarmentKind = "top" | "dress" | "skirt" | "pants" | "custom";
export type HemTarget = "hip" | "knee" | "ankle";
export type BodyFrame = {
  schema: "designit.body-frame";
  version: 1;
  sequence: number;
  timestampMs: number;
  image: { width: number; height: number };
  coordinateSpace: "normalized-image-top-left";
  mirrored: false;
  pose: BodyLandmark[];
  anchors: BodyAnchors | null;
  surfaceShoulders: { left: Point; right: Point } | null;
  neck?: BodyNeck | null;
};
export type GarmentProfile = {
  schema: "designit.garment";
  version: 1;
  kind: GarmentKind;
  attachment?: "shoulders" | "hips";
  image: { width: number; height: number };
  bounds: { left: number; top: number; right: number; bottom: number };
  upper: { left: Point; right: Point };
  waist: { left: Point; right: Point };
  hem: { left: Point; right: Point };
  sleeves: { left: { shoulder: Point; cuff: Point } | null; right: { shoulder: Point; cuff: Point } | null };
  crotch: Point | null;
  neckline?: GarmentNeckline | null;
};
export type FitSettings = {
  ease: number;
  scale: number;
  length: number;
  offsetX: number;
  offsetY: number;
  hemTarget: HemTarget;
  collarDepth?: number;
  neckEase?: number;
};
export const DEFAULT_FIT: FitSettings = { ease: 1.08, scale: 1, length: 1, offsetX: 0, offsetY: 0, hemTarget: "hip", collarDepth: 0.65, neckEase: 1.08 };
export const defaultHem = (kind: GarmentKind): HemTarget => (kind === "top" || kind === "custom") ? "hip" : kind === "pants" ? "ankle" : "knee";
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const unit = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const positiveInt = (v: unknown): v is number => finite(v) && Number.isInteger(v) && v > 0 && v <= 16384;
function dimensions(v: unknown) {
  if (!record(v) || !positiveInt(v.width) || !positiveInt(v.height)) throw new Error("JSON needs valid image dimensions.");
  return { width: v.width, height: v.height };
}
function point(v: unknown): Point {
  if (!record(v) || !unit(v.x) || !unit(v.y)) throw new Error("Garment anchors must have x/y between 0 and 1.");
  return { x: v.x, y: v.y };
}
function pair(v: unknown) {
  if (!record(v)) throw new Error("Missing garment anchor pair.");
  const result = { left: point(v.left), right: point(v.right) };
  if (result.right.x - result.left.x < 0.01) throw new Error("Image-left and image-right garment anchors must be distinct and ordered.");
  return result;
}
export function makeBodyFrame(pose: BodyLandmark[], width: number, height: number, sequence: number, timestampMs: number, human?: Uint8Array, confidence?: Uint8Array): BodyFrame {
  const anchors = detectBodyAnchors(pose, width, height, human);
  if (anchors && human) { const waist = waistWithoutArms(anchors, pose, width, height); anchors.waistLeft = waist.left; anchors.waistRight = waist.right; }
  return {
    schema: "designit.body-frame", version: 1, sequence, timestampMs,
    image: { width, height }, coordinateSpace: "normalized-image-top-left", mirrored: false,
    pose, anchors, surfaceShoulders: anchors && human ? shoulderSurface(anchors, human, width, height) : null,
    neck: anchors && human ? measureBodyNeck(pose, anchors, human, width, height, confidence) : null,
  };
}

/** Shoulder joints are inside the body. Trace upward to the visible skin/clothing contour. */
function shoulderSurface(anchors: BodyAnchors, human: Uint8Array, w: number, h: number): BodyFrame["surfaceShoulders"] {
  if (anchors.clamped || human.length !== w * h || !anchors.shoulderEdgeLeft || !anchors.shoulderEdgeRight) return null;
  const left = { x: anchors.shoulderLeft.x * w, y: anchors.shoulderLeft.y * h };
  const right = { x: anchors.shoulderRight.x * w, y: anchors.shoulderRight.y * h };
  const span = Math.hypot(right.x - left.x, right.y - left.y);
  if (span < 4) return null;
  const up = { x: (right.y - left.y) / span, y: -(right.x - left.x) / span };
  const trace = (joint: Point, edge: Point): Point | null => {
    const start = { x: joint.x + (edge.x * w - joint.x) * 0.7, y: joint.y + (edge.y * h - joint.y) * 0.7 };
    let last = start, gap = 0;
    for (let step = 0; step < span * 0.4; step++) {
      const x = Math.round(start.x + up.x * step), y = Math.round(start.y + up.y * step);
      if (x < 0 || x >= w || y < 0 || y >= h) return null;
      const label = human[y * w + x];
      if (label === 2 || label === 4) { last = { x, y }; gap = 0; }
      else if (++gap > 2) return step > 2 ? { x: last.x / w, y: last.y / h } : null;
    }
    return null;
  };
  const a = trace(left, anchors.shoulderEdgeLeft), b = trace(right, anchors.shoulderEdgeRight);
  return a && b && a.x < b.x ? { left: a, right: b } : null;
}

/** Validate external JSON; mask-derived anchors are accepted only with matching, reliable shoulders. */
export function readBodyFrame(value: unknown): BodyFrame {
  if (!record(value) || value.schema !== "designit.body-frame" || value.version !== 1 ||
      value.coordinateSpace !== "normalized-image-top-left" || value.mirrored !== false ||
      !finite(value.sequence) || !Number.isSafeInteger(value.sequence) || value.sequence < 0 ||
      !finite(value.timestampMs) || value.timestampMs < 0 || !Array.isArray(value.pose) || value.pose.length > 33) {
    throw new Error("Expected version 1 body-frame JSON in unmirrored, normalized image coordinates.");
  }
  const image = dimensions(value.image);
  const pose = value.pose.map((p): BodyLandmark => {
    if (!record(p) || !finite(p.x) || !finite(p.y) || !unit(p.visibility)) throw new Error("Invalid body landmark or confidence.");
    if (p.z !== undefined && (!finite(p.z) || Math.abs(p.z) > 10)) throw new Error("Invalid relative landmark depth.");
    return { x: p.x, y: p.y, visibility: p.visibility, ...(p.z !== undefined ? { z: p.z } : {}) };
  });
  const frame = makeBodyFrame(pose, image.width, image.height, value.sequence, value.timestampMs);
  if (frame.anchors && record(value.neck)) {
    const sides = pair(value.neck), front = point(value.neck.front);
    if (!unit(value.neck.confidence) || front.x < sides.left.x || front.x > sides.right.x) throw new Error("Invalid neck confidence or front anchor.");
    const neckWidth = Math.hypot((sides.right.x - sides.left.x) * image.width, (sides.right.y - sides.left.y) * image.height);
    const ratio = neckWidth / (frame.anchors.shoulderWidth * image.width);
    if (ratio >= 0.08 && ratio <= 0.65) frame.neck = { ...sides, front, confidence: value.neck.confidence };
  }
  if (frame.anchors && value.surfaceShoulders !== null && value.surfaceShoulders !== undefined) {
    const surface = pair(value.surfaceShoulders);
    const width = Math.hypot((surface.right.x - surface.left.x) * image.width, (surface.right.y - surface.left.y) * image.height);
    const ratio = width / (frame.anchors.shoulderWidth * image.width);
    const centerY = (surface.left.y + surface.right.y) / 2;
    if (ratio >= 0.8 && ratio <= 1.7 && Math.abs(centerY - frame.anchors.chestCenter.y) * image.height < width * 0.5) frame.surfaceShoulders = surface;
  }
  if (frame.anchors && record(value.anchors)) {
    // Recompute joints/confidence from pose. Only the measured silhouette edges are optional inputs.
    for (const key of ["shoulderEdgeLeft", "shoulderEdgeRight", "waistLeft", "waistRight"] as const) {
      const v = value.anchors[key];
      frame.anchors[key] = v === null || v === undefined ? null : point(v);
    }
    const a = frame.anchors;
    if (a.shoulderEdgeLeft && a.shoulderEdgeRight) {
      const dx = (a.shoulderEdgeRight.x - a.shoulderEdgeLeft.x) * image.width;
      const dy = (a.shoulderEdgeRight.y - a.shoulderEdgeLeft.y) * image.height;
      const ratio = Math.hypot(dx, dy) / (a.shoulderWidth * image.width);
      if (dx <= 0 || ratio < 1 || ratio > 1.7) { a.shoulderEdgeLeft = null; a.shoulderEdgeRight = null; }
    }
    if (a.waistLeft && a.waistRight && a.waistLeft.x >= a.waistRight.x) { a.waistLeft = null; a.waistRight = null; }
    a.outerShoulderWidth = a.shoulderEdgeLeft && a.shoulderEdgeRight
      ? Math.hypot((a.shoulderEdgeRight.x - a.shoulderEdgeLeft.x) * image.width, (a.shoulderEdgeRight.y - a.shoulderEdgeLeft.y) * image.height) / image.width : null;
  }
  return frame;
}

export function readGarmentProfile(value: unknown): GarmentProfile {
  if (!record(value) || value.schema !== "designit.garment" || value.version !== 1 ||
      !["top", "dress", "skirt", "pants", "custom"].includes(String(value.kind)) || !record(value.bounds) || !record(value.sleeves)) {
    throw new Error("Expected version 1 garment JSON with a supported garment category.");
  }
  const image = dimensions(value.image);
  if (value.attachment !== undefined && !["shoulders", "hips"].includes(String(value.attachment))) throw new Error("Invalid custom attachment.");
  const { left, top, right, bottom } = value.bounds;
  if (![left, top, right, bottom].every(unit) || (right as number) <= (left as number) || (bottom as number) <= (top as number)) throw new Error("Invalid garment bounds.");
  const upper = pair(value.upper), waist = pair(value.waist), hem = pair(value.hem);
  let neckline: GarmentNeckline | null = null;
  if (value.neckline !== undefined && value.neckline !== null) {
    if (!record(value.neckline)) throw new Error("Invalid neckline JSON.");
    const sides = pair(value.neckline), front = point(value.neckline.front);
    if (front.x <= sides.left.x || front.x >= sides.right.x || front.y < Math.min(sides.left.y, sides.right.y) || front.y > (hem.left.y + hem.right.y) / 2) throw new Error("Neckline front must lie between and below its sides, above the hem.");
    if (value.neckline.fit !== undefined && value.neckline.fit !== "neck" && value.neckline.fit !== "preserve") throw new Error("Invalid neckline fit mode.");
    neckline = { ...sides, front, ...(value.neckline.fit !== undefined ? { fit: value.neckline.fit } : {}) };
    if (value.neckline.cutOpening !== undefined) {
      if (typeof value.neckline.cutOpening !== "boolean") throw new Error("Invalid neck opening flag.");
      neckline.cutOpening = value.neckline.cutOpening;
    }
    if (value.neckline.curve !== undefined) {
      if (!Array.isArray(value.neckline.curve) || value.neckline.curve.length < 3 || value.neckline.curve.length > 128) throw new Error("Invalid source neckline curve.");
      const curve = value.neckline.curve.map(point);
      if (curve.some((p, i) => i > 0 && p.x <= curve[i - 1].x) || Math.abs(curve[0].x - sides.left.x) > 0.01 || Math.abs(curve.at(-1)!.x - sides.right.x) > 0.01) throw new Error("Neckline curve must run from its image-left to image-right anchor.");
      neckline.curve = curve;
    }
  }
  if (value.kind !== "custom" && (hem.left.y + hem.right.y) / 2 <= (upper.left.y + upper.right.y) / 2 + 0.02) throw new Error("Garment hem must be below its upper anchors.");
  if (value.kind !== "custom" && (waist.left.y <= upper.left.y || waist.right.y <= upper.right.y || waist.left.y >= hem.left.y || waist.right.y >= hem.right.y)) {
    throw new Error("Garment waist anchors must be between upper anchors and hem.");
  }
  const sleeve = (v: unknown) => {
    if (v === null) return null;
    if (!record(v)) throw new Error("Invalid sleeve JSON.");
    const shoulder = point(v.shoulder), cuff = point(v.cuff);
    if (Math.hypot(shoulder.x - cuff.x, shoulder.y - cuff.y) < 0.02) throw new Error("Sleeve cuff is too close to its shoulder.");
    return { shoulder, cuff };
  };
  return {
    schema: "designit.garment", version: 1, kind: value.kind as GarmentKind, image, ...(value.kind === "custom" ? { attachment: (value.attachment ?? "shoulders") as "shoulders" | "hips" } : {}),
    bounds: { left: left as number, top: top as number, right: right as number, bottom: bottom as number },
    upper, waist, hem, sleeves: { left: sleeve(value.sleeves.left), right: sleeve(value.sleeves.right) },
    crotch: value.crotch === null ? null : point(value.crotch),
    neckline,
  };
}

/** Accept the earlier Niya anchors export for photo calibration without inventing missing joints. */
export function readBodyJson(value: unknown): BodyFrame {
  if (record(value) && value.schema === undefined && record(value.anchors)) {
    const image = dimensions(value.image), a = value.anchors;
    if (a.clamped === true) throw new Error("Legacy shoulders were cropped. Use a photo with both shoulders in frame.");
    if (a.confidence !== null && a.confidence !== undefined && !unit(a.confidence)) throw new Error("Invalid legacy shoulder confidence.");
    const pose: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
    const confidence = unit(a.confidence) ? a.confidence : 0.5;
    for (const [name, index] of [["shoulderLeft",12],["shoulderRight",11],["hipLeft",24],["hipRight",23],["elbowLeft",14],["elbowRight",13],["wristLeft",16],["wristRight",15]] as const) {
      if (a[name] !== null && a[name] !== undefined) pose[index] = { ...point(a[name]), visibility: confidence };
    }
    if (!pose[11].visibility || !pose[12].visibility) throw new Error("Legacy anchor JSON needs both shoulders.");
    return readBodyFrame({ ...makeBodyFrame(pose, image.width, image.height, 0, 0), anchors: a });
  }
  return readBodyFrame(value);
}

export function visibleJoint(frame: BodyFrame, index: number, minimum = 0.5): Point | null {
  const p = frame.pose[index];
  return p && (p.visibility ?? 0) >= minimum && unit(p.x) && unit(p.y) ? { x: p.x, y: p.y } : null;
}
