import { keepWarpTrianglesOpen, warpLandmarkSleevePoint } from "../lib/shirtLandmarkFit";
import { DEFAULT_FIT, visibleJoint, type BodyFrame, type FitSettings, type GarmentProfile, type Point } from "./schema";
import { necklineY } from "./neck";
import { keepFabricArea3D } from "./fabricWarp";

type Pair = { left: Point; right: Point };
export type FabricRegion = "body" | "sleeveLeft" | "sleeveRight" | "collar";
export function fabricRegion(profile: GarmentProfile, parts: Uint8ClampedArray | undefined, x: number, y: number): FabricRegion {
  if (!parts || profile.kind === "pants" || profile.kind === "skirt") return "body";
  const px = Math.min(profile.image.width - 1, Math.max(0, Math.floor(x * profile.image.width)));
  const py = Math.min(profile.image.height - 1, Math.max(0, Math.floor(y * profile.image.height)));
  const k = (py * profile.image.width + px) * 4;
  if (parts[k] > 180 && parts[k + 1] < 100 && parts[k + 2] < 100 && parts[k + 3] >= 64) {
    const left = x < (profile.upper.left.x + profile.upper.right.x) / 2;
    if (left && profile.sleeves.left) return "sleeveLeft";
    if (!left && profile.sleeves.right) return "sleeveRight";
  }
  const neck = profile.neckline;
  if (neck) {
    const span = neck.right.x - neck.left.x;
    const u = (x - neck.left.x) / span;
    const at = Math.min(neck.right.x, Math.max(neck.left.x, x));
    const v = (y - necklineY(neck, at)) * profile.image.height / (span * profile.image.width);
    if (u >= -0.35 && u <= 1.35 && v >= -0.25 && v <= 0.45) return "collar";
  }
  return "body";
}
const seamCache = new WeakMap<Uint8ClampedArray, { signature: string; distance: Float32Array }>();
function seamDistances(profile: GarmentProfile, parts: Uint8ClampedArray): Float32Array {
  const { width: w, height: h } = profile.image;
  const signature = `${w}/${h}/${profile.upper.left.x + profile.upper.right.x}/${Boolean(profile.sleeves.left)}/${Boolean(profile.sleeves.right)}`;
  const cached = seamCache.get(parts);
  if (cached?.signature === signature) return cached.distance;
  const d = new Float32Array(w * h).fill(w + h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const region = fabricRegion(profile, parts, (x + 0.5) / w, (y + 0.5) / h);
    if (parts[(y * w + x) * 4 + 3] >= 64 && (region === "body" || region === "collar")) d[y * w + x] = 0;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x) d[i] = Math.min(d[i], d[i - 1] + 1);
    if (y) { d[i] = Math.min(d[i], d[i - w] + 1); if (x) d[i] = Math.min(d[i], d[i - w - 1] + 1.414); if (x + 1 < w) d[i] = Math.min(d[i], d[i - w + 1] + 1.414); }
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x + 1 < w) d[i] = Math.min(d[i], d[i + 1] + 1);
    if (y + 1 < h) { d[i] = Math.min(d[i], d[i + w] + 1); if (x) d[i] = Math.min(d[i], d[i + w - 1] + 1.414); if (x + 1 < w) d[i] = Math.min(d[i], d[i + w + 1] + 1.414); }
  }
  seamCache.set(parts, { signature, distance: d }); return d;
}

/** Extend a panel's deformation through neighboring transparent texels too. A grid cell straddles
 * the silhouette; assigning its outside vertices to the torso creates sawtooth sleeve edges. */
export function fabricVertexWeights(profile: GarmentProfile, parts: Uint8ClampedArray | undefined, uvs: ArrayLike<number>) {
  const names: FabricRegion[] = ["body", "sleeveLeft", "sleeveRight", "collar"];
  const regions = new Uint8Array(uvs.length / 2), weights = new Float32Array(regions.length).fill(1);
  if (!parts) return { regions, weights };
  const { width: w, height: h } = profile.image;
  const labels = new Uint8Array(w * h).fill(255), queue = new Int32Array(w * h); let tail = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (parts[i * 4 + 3] >= 64) { labels[i] = names.indexOf(fabricRegion(profile, parts, (x + 0.5) / w, (y + 0.5) / h)); queue[tail++] = i; }
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], x = i % w;
    for (const j of [x ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w]) {
      if (j >= 0 && j < labels.length && labels[j] === 255) { labels[j] = labels[i]; queue[tail++] = j; }
    }
  }
  const distances = seamDistances(profile, parts);
  const sourceWidth = Math.hypot((profile.upper.right.x - profile.upper.left.x) * w, (profile.upper.right.y - profile.upper.left.y) * h);
  const margin = Math.max(w / 80, h / 96) * 2;
  for (let i = 0; i < regions.length; i++) {
    const x = Math.min(w - 1, Math.max(0, Math.floor(uvs[i * 2] * w))), y = Math.min(h - 1, Math.max(0, Math.floor((1 - uvs[i * 2 + 1]) * h)));
    const index = y * w + x; regions[i] = labels[index] === 255 ? 0 : labels[index];
    if (regions[i] === 1 || regions[i] === 2) weights[i] = smooth((distances[index] - margin) / Math.max(2, sourceWidth * 0.12));
  }
  return { regions, weights };
}
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: Point, s: number): Point => ({ x: a.x * s, y: a.y * s });
const len = (p: Point) => Math.hypot(p.x, p.y);
const mid = (p: Pair) => mul(add(p.left, p.right), 0.5);
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const mix = (a: Point, b: Point, t: number) => add(a, mul(sub(b, a), t));
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const pixelPair = (p: Pair, w: number, h: number): Pair => ({ left: { x: p.left.x * w, y: p.left.y * h }, right: { x: p.right.x * w, y: p.right.y * h } });
const centered = (center: Point, across: Point, width: number): Pair => ({ left: sub(center, mul(across, width / 2)), right: add(center, mul(across, width / 2)) });

export type MeshFit = { vertices: Float32Array; base: Float32Array; status: string; partial: boolean; warpStrength: number };

/** Inputs are the versioned JSON contracts, never DOM/video-specific coordinates. */
export function fitMesh(profile: GarmentProfile, body: BodyFrame, uvs: ArrayLike<number>, triangles: ArrayLike<number>, parts?: Uint8ClampedArray, settings: FitSettings = DEFAULT_FIT, region?: FabricRegion): MeshFit | { reason: string } {
  if (!Object.values(settings).every((v) => typeof v === "string" || Number.isFinite(v)) ||
      !["hip", "knee", "ankle"].includes(settings.hemTarget) ||
      (settings.collarDepth !== undefined && (settings.collarDepth < 0 || settings.collarDepth > 1.5)) ||
      (settings.neckEase !== undefined && (settings.neckEase < 0.7 || settings.neckEase > 2)) ||
      settings.scale < 0.25 || settings.scale > 3 || settings.length < 0.25 || settings.length > 3 || settings.ease < 0.7 || settings.ease > 2 ||
      Math.abs(settings.offsetX) > 1 || Math.abs(settings.offsetY) > 1) return { reason: "Invalid fit adjustments." };
  const { width: pw, height: ph } = body.image, { width: gw, height: gh } = profile.image;
  const px = (p: Point) => ({ x: p.x * pw, y: p.y * ph });
  const gpx = (p: Point) => ({ x: p.x * gw, y: p.y * gh });
  const lower = profile.kind === "skirt" || profile.kind === "pants";
  const leftShoulder = visibleJoint(body, 11), rightShoulder = visibleJoint(body, 12);
  const leftHip = visibleJoint(body, 23), rightHip = visibleJoint(body, 24);
  const swap = leftShoulder && rightShoulder ? leftShoulder.x > rightShoulder.x : leftHip && rightHip ? leftHip.x > rightHip.x : true;
  const sided = (personLeft: number, personRight: number) => ({ left: visibleJoint(body, swap ? personRight : personLeft), right: visibleJoint(body, swap ? personLeft : personRight) });
  const hips = sided(23, 24), knees = sided(25, 26), ankles = sided(27, 28), elbows = sided(13, 14), wrists = sided(15, 16);
  const shoulder = sided(11, 12);
  if (!lower && (!shoulder.left || !shoulder.right || body.anchors?.clamped)) return { reason: "Show both shoulders clearly to fit this garment." };
  if (lower && (!hips.left || !hips.right)) return { reason: "Show both hips clearly to fit skirts or trousers." };
  if (profile.kind === "pants" && settings.hemTarget === "hip") return { reason: "Choose a knee hem for shorts or an ankle hem for trousers." };
  if (profile.kind === "pants" && (!knees.left || !knees.right || (settings.hemTarget === "ankle" && (!ankles.left || !ankles.right)) || !profile.crotch)) {
    return { reason: !profile.crotch ? "Calibrate the garment crotch before fitting trousers." : "Show both hips, knees and ankles for articulated trouser fitting." };
  }
  const hipPair = hips.left && hips.right ? { left: px(hips.left), right: px(hips.right) } : null;
  let root: Pair;
  if (lower) {
    const hip = hipPair!;
    const across = mul(sub(hip.right, hip.left), 1 / Math.max(1, len(sub(hip.right, hip.left))));
    const waist = body.anchors?.waistLeft && body.anchors.waistRight
      ? pixelPair({ left: body.anchors.waistLeft, right: body.anchors.waistRight }, pw, ph) : null;
    const center = shoulder.left && shoulder.right
      ? mix(mid(hip), mid(pixelPair({ left: shoulder.left, right: shoulder.right }, pw, ph)), 0.15)
      : sub(mid(hip), mul({ x: -across.y, y: across.x }, len(sub(hip.right, hip.left)) * 0.2));
    const hipWidth = len(sub(hip.right, hip.left));
    // A person mask can join resting arms to the waist. Bound that measurement by hip-joint geometry.
    const width = waist ? clamp(len(sub(waist.right, waist.left)), hipWidth * 1.05, hipWidth * 1.6) : hipWidth * 1.45;
    root = centered(waist ? mid(waist) : center, across, width * settings.ease);
  } else {
    const jointPair = { left: shoulder.left!, right: shoulder.right! };
    const edges = body.anchors?.shoulderEdgeLeft && body.anchors.shoulderEdgeRight
      ? { left: body.anchors.shoulderEdgeLeft, right: body.anchors.shoulderEdgeRight } : null;
    root = pixelPair(body.surfaceShoulders ?? edges ?? jointPair, pw, ph);
    if (!edges && !body.surfaceShoulders) {
      const width = len(sub(root.right, root.left));
      root = centered(mid(root), mul(sub(root.right, root.left), 1 / Math.max(1, width)), width * 1.15);
    }
  }
  const rootCenter = mid(root), rootWidth = len(sub(root.right, root.left));
  if (rootWidth < 4) return { reason: "Body landmarks are too close together. Face the camera and move closer." };
  const across = mul(sub(root.right, root.left), 1 / rootWidth);
  let down: Point = { x: -across.y, y: across.x };
  if (down.y < 0) down = mul(down, -1);
  const sourceUpper = pixelPair(profile.upper, gw, gh), sourceCenter = mid(sourceUpper);
  const sourceWidth = len(sub(sourceUpper.right, sourceUpper.left));
  if (sourceWidth < 2) return { reason: "Calibrate the garment's upper anchors." };
  const sourceAcross = mul(sub(sourceUpper.right, sourceUpper.left), 1 / sourceWidth);
  const sourceDown = { x: -sourceAcross.y, y: sourceAcross.x };
  const local = (p: Point) => ({ x: dot(sub(p, sourceCenter), sourceAcross), y: dot(sub(p, sourceCenter), sourceDown) });
  const sourceWaist = pixelPair(profile.waist, gw, gh), sourceHem = pixelPair(profile.hem, gw, gh);
  const waistY = dot(sub(mid(sourceWaist), sourceCenter), sourceDown);
  const hemY = dot(sub(mid(sourceHem), sourceCenter), sourceDown);
  if (!(waistY > 0 && hemY > waistY)) return { reason: "Garment waist and hem anchors need to lie below the shoulders/waistband." };
  const scale = rootWidth / sourceWidth;
  const seamDistance = parts && (region === "sleeveLeft" || region === "sleeveRight") ? seamDistances(profile, parts) : null;
  const basePoint = (p: Point) => { const l = local(p); return add(rootCenter, add(mul(across, l.x * scale), mul(down, l.y * scale))); };
  let partial = false;
  const notes: string[] = [];
  const targetJointPair = settings.hemTarget === "ankle" ? ankles : settings.hemTarget === "knee" ? knees : hips;
  let targetHemCenter: Point;
  if (targetJointPair.left && targetJointPair.right) targetHemCenter = mid(pixelPair({ left: targetJointPair.left, right: targetJointPair.right }, pw, ph));
  else {
    targetHemCenter = add(rootCenter, mul(down, hemY * scale));
    partial = true; notes.push(`No reliable ${settings.hemTarget} target; original garment length retained`);
  }
  if (dot(sub(targetHemCenter, rootCenter), down) < rootWidth * 0.1) return { reason: "The garment length target is above its attachment point. Choose a lower hem target." };
  targetHemCenter = add(rootCenter, mul(sub(targetHemCenter, rootCenter), settings.length));
  const sourceHemWidth = len(sub(sourceHem.right, sourceHem.left));
  const targetHem = centered(targetHemCenter, across, sourceHemWidth * scale * (lower ? 1 : settings.ease));
  let targetWaist: Pair;
  if (!lower && body.anchors?.waistLeft && body.anchors.waistRight) {
    const measured = pixelPair({ left: body.anchors.waistLeft, right: body.anchors.waistRight }, pw, ph);
    targetWaist = centered(mid(measured), across, len(sub(measured.right, measured.left)) * settings.ease);
    const t = dot(sub(mid(targetWaist), rootCenter), down) / dot(sub(targetHemCenter, rootCenter), down);
    if (t <= 0 || t >= 0.95) targetWaist = centered(mix(rootCenter, targetHemCenter, waistY / hemY), across, len(sub(sourceWaist.right, sourceWaist.left)) * scale * settings.ease);
  } else {
    targetWaist = centered(mix(rootCenter, targetHemCenter, waistY / hemY), across, len(sub(sourceWaist.right, sourceWaist.left)) * scale * (lower ? 1 : settings.ease));
    if (!lower) { partial = true; notes.push("Waist width follows the garment; body waist not visible"); }
  }
  const rowMap = (p: Point) => {
    const l = local(p), bottom = l.y > waistY;
    const firstSource = bottom ? sourceWaist : sourceUpper, secondSource = bottom ? sourceHem : sourceWaist;
    const firstTarget = bottom ? targetWaist : root, secondTarget = bottom ? targetHem : targetWaist;
    const t = bottom ? (l.y - waistY) / (hemY - waistY) : l.y / waistY;
    const sa = mix(firstSource.left, secondSource.left, t), sb = mix(firstSource.right, secondSource.right, t);
    const ta = mix(firstTarget.left, secondTarget.left, t), tb = mix(firstTarget.right, secondTarget.right, t);
    const sourceLeft = dot(sub(sa, sourceCenter), sourceAcross), sourceRight = dot(sub(sb, sourceCenter), sourceAcross);
    return mix(ta, tb, (l.x - sourceLeft) / Math.max(1, sourceRight - sourceLeft));
  };
  const limbMap = (p: Point, sourceStart: Point, sourceEnd: Point, targetStart: Point, bend: Point | null, end: Point | null) => {
    if (!bend && !end) return null;
    const start = basePoint(sourceStart), finish = basePoint(sourceEnd), first = bend ?? end!;
    const originalLength = len(sub(finish, start)), upperLength = len(sub(first, targetStart));
    if (originalLength < 1 || upperLength < 1) return null;
    const origin = add(basePoint(p), sub(targetStart, start));
    const forearmLength = bend && end ? len(sub(end, bend)) : 0;
    return warpLandmarkSleevePoint(origin, {
      shoulder: targetStart,
      originalAngle: Math.atan2(finish.y - start.y, finish.x - start.x), originalLength,
      upperAngle: Math.atan2(first.y - targetStart.y, first.x - targetStart.x), upperLength,
      forearmAngle: bend && end ? Math.atan2(end.y - bend.y, end.x - bend.x) : Math.atan2(first.y - targetStart.y, first.x - targetStart.x),
      length: profile.kind === "pants" ? (upperLength + forearmLength) * settings.length : end ? Math.min(originalLength, upperLength + forearmLength) : originalLength,
    });
  };
  const base = new Float32Array(uvs.length / 2 * 3), vertices = new Float32Array(base.length);
  const sourceNeck = !lower && (!region || region === "body" || region === "collar") && profile.neckline;
  const targetNeck = !lower && body.neck && body.neck.confidence >= 0.75 ? body.neck : null;
  if (sourceNeck && !targetNeck) { partial = true; notes.push("Neck skin not reliably visible; collar wrap is paused"); }
  const warpNeck = (p: Point, mapped: Point) => {
    if (!sourceNeck || !targetNeck) return { point: mapped, depth: 0 };
    const sx = p.x / gw, span = sourceNeck.right.x - sourceNeck.left.x;
    if (p.x <= sourceUpper.left.x || p.x >= sourceUpper.right.x) return { point: mapped, depth: 0 };
    const center = (targetNeck.left.x + targetNeck.right.x) / 2;
    const targetSpan = (targetNeck.right.x - targetNeck.left.x) * (settings.neckEase ?? 1.08);
    const sourceDip = (sourceNeck.front.y - (sourceNeck.left.y + sourceNeck.right.y) / 2) * gh / (span * gw);
    const target = {
      left: { x: center - targetSpan / 2, y: targetNeck.left.y }, right: { x: center + targetSpan / 2, y: targetNeck.right.y },
      front: { x: center, y: sourceNeck.fit === "preserve" ? Math.max(targetNeck.front.y, (targetNeck.left.y + targetNeck.right.y) / 2 + sourceDip * targetSpan * pw / ph) : targetNeck.front.y },
    };
    let sourceTop: number, top: Point;
    if (sx < sourceNeck.left.x) {
      const t = (p.x - sourceUpper.left.x) / (sourceNeck.left.x * gw - sourceUpper.left.x);
      sourceTop = sourceUpper.left.y + t * (sourceNeck.left.y * gh - sourceUpper.left.y); top = mix(root.left, px(target.left), t);
    } else if (sx > sourceNeck.right.x) {
      const t = (p.x - sourceNeck.right.x * gw) / (sourceUpper.right.x - sourceNeck.right.x * gw);
      sourceTop = sourceNeck.right.y * gh + t * (sourceUpper.right.y - sourceNeck.right.y * gh); top = mix(px(target.right), root.right, t);
    } else {
      const t = (sx - sourceNeck.left.x) / span, x = target.left.x + t * targetSpan;
      sourceTop = necklineY(sourceNeck, sx) * gh; top = { x: x * pw, y: necklineY(target, x) * ph };
    }
    const waistX = (p.x - sourceWaist.left.x) / Math.max(1, sourceWaist.right.x - sourceWaist.left.x);
    const bottomY = sourceWaist.left.y + (sourceWaist.right.y - sourceWaist.left.y) * waistX;
    if (bottomY <= sourceTop + 1) return { point: mapped, depth: 0 };
    const v = (p.y - sourceTop) / (bottomY - sourceTop);
    if (v >= 1) return { point: mapped, depth: 0 };
    // Reparameterize the WHOLE upper fabric strip from the source boundary to the waist. A local
    // displacement bump compresses/inverts the next row when the front rim moves toward the chin.
    const bottom = rowMap({ x: p.x, y: bottomY }), fitted = mix(top, bottom, v);
    const sideFade = smooth(Math.min(p.x - sourceUpper.left.x, sourceUpper.right.x - p.x) / (sourceWidth * 0.06));
    const u = clamp((sx - sourceNeck.left.x) / span);
    const depth = Math.sin(u * Math.PI) ** 2 * Math.exp(-Math.pow(v / 0.08, 2)) * targetSpan * 0.1 * (settings.collarDepth ?? 0.65);
    return { point: mix(mapped, fitted, sideFade), depth };
  };
  const finish = (p: Point) => {
    const relative = sub(p, rootCenter);
    return { x: (rootCenter.x + relative.x * settings.scale) / pw + settings.offsetX,
      y: (rootCenter.y + relative.y * settings.scale) / ph + settings.offsetY };
  };
  for (let i = 0; i < uvs.length / 2; i++) {
    const p = { x: uvs[i * 2] * gw, y: (1 - uvs[i * 2 + 1]) * gh };
    const q = { x: p.x / gw, y: p.y / gh };
    let target = rowMap(p);
    let armDepth: number | null = null;
    if (profile.kind === "pants" && profile.crotch && hipPair) {
      const side = q.x < profile.crotch.x ? "left" : "right";
      const crotchY = profile.crotch.y * gh;
      const sourceHip = gpx(profile.upper[side]);
      // Leg centers lie inside the outer waistband/hem edges.
      const sourceFoot = { x: side === "left" ? (profile.hem.left.x + profile.crotch.x) / 2 * gw : (profile.hem.right.x + profile.crotch.x) / 2 * gw, y: profile.hem[side].y * gh };
      const sourceJoint = { x: (sourceHip.x + profile.crotch.x * gw) / 2, y: sourceHip.y };
      const limb = settings.hemTarget === "knee"
        ? limbMap(p, sourceJoint, sourceFoot, hipPair[side], null, px(knees[side]!))
        : limbMap(p, sourceJoint, sourceFoot, hipPair[side], px(knees[side]!), px(ankles[side]!));
      if (limb) target = mix(target, limb, smooth((p.y - crotchY + gh * 0.02) / (gh * 0.08)));
    } else if (!lower && parts && (!region || region === "sleeveLeft" || region === "sleeveRight")) {
      const x = clamp(Math.floor(p.x), 0, gw - 1), y = clamp(Math.floor(p.y), 0, gh - 1), k = (y * gw + x) * 4;
      if (region === "sleeveLeft" || region === "sleeveRight" || (parts[k] > 180 && parts[k + 1] < 100 && parts[k + 2] < 100 && parts[k + 3] > 64)) {
        const side = region === "sleeveLeft" ? "left" : region === "sleeveRight" ? "right" : q.x < (profile.upper.left.x + profile.upper.right.x) / 2 ? "left" : "right";
        const sleeve = profile.sleeves[side];
        if (sleeve) {
          const start = gpx(sleeve.shoulder), end = gpx(sleeve.cuff);
          const elbow = elbows[side] && px(elbows[side]), wrist = wrists[side] && px(wrists[side]);
          const limb = limbMap(p, start, end, root[side], elbow, wrist);
          if (limb) {
            const progress = dot(sub(p, start), sub(end, start)) / Math.max(1, len(sub(end, start)) ** 2);
            // Both panels interpolate a triangle around the painted seam. Pin a full two-cell
            // neighborhood to the torso before allowing articulation, avoiding subtriangle cracks.
            const seamMargin = Math.max(gw / 80, gh / 96) * 2;
            const seamWeight = seamDistance ? smooth((seamDistance[y * gw + x] - seamMargin) / Math.max(2, sourceWidth * 0.12)) : smooth(progress * 4);
            target = mix(target, limb, seamWeight);
            const index = swap ? side === "left" ? 12 : 11 : side === "left" ? 11 : 12;
            const shoulderZ = body.pose[index]?.z, elbowZ = body.pose[index + 2]?.z, wristZ = body.pose[index + 4]?.z;
            const referenceZ = typeof body.pose[11]?.z === "number" && typeof body.pose[12]?.z === "number" ? (body.pose[11].z! + body.pose[12].z!) / 2 : null;
            const upperLength = elbow ? len(sub(elbow, root[side])) : 0;
            const forearmLength = elbow && wrist ? len(sub(wrist, elbow)) : 0;
            const distance = clamp(progress) * Math.min(len(sub(end, start)) * scale, upperLength + forearmLength || Infinity);
            let z: number | null = null;
            if (typeof shoulderZ === "number" && typeof elbowZ === "number" && upperLength > 0) {
              z = distance <= upperLength || typeof wristZ !== "number" || !forearmLength
                ? shoulderZ + (elbowZ - shoulderZ) * clamp(distance / upperLength)
                : elbowZ + (wristZ - elbowZ) * clamp((distance - upperLength) / forearmLength);
            }
            const depth = rootWidth / pw * 0.05 + (referenceZ !== null && z !== null ? (referenceZ - z) * 0.25 : 0.002);
            const bodyDepth = rootWidth / pw * 0.045 * (1 - clamp(local(p).x / sourceWidth * 2, -1, 1) ** 2);
            armDepth = bodyDepth + (depth - bodyDepth) * seamWeight;
          } else partial = true;
        }
      }
    }
    const neck = warpNeck(p, target);
    const b = finish(basePoint(p)), t = finish(neck.point);
    if (![b.x, b.y, t.x, t.y].every(Number.isFinite)) return { reason: "This pose cannot produce a stable garment mesh." };
    base[i * 3] = b.x; base[i * 3 + 1] = b.y;
    vertices[i * 3] = t.x; vertices[i * 3 + 1] = t.y;
    // A shallow curved front surface and raised collar, rather than a zero-depth image plane.
    const acrossBody = clamp((local(p).x / sourceWidth) * 2, -1, 1);
    vertices[i * 3 + 2] = (armDepth ?? (lower ? 0.006 : rootWidth / pw * 0.045 * (1 - acrossBody ** 2))) + neck.depth;
  }
  // Transparent gaps between trouser legs or around sleeves are not fabric. They must not veto a valid
  // deformation of the visible panels merely because the rectangular grid spans those empty regions.
  const activeTriangles: number[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
    if (parts) {
      const x = clamp(Math.floor((uvs[a * 2] + uvs[b * 2] + uvs[c * 2]) / 3 * gw), 0, gw - 1);
      const y = clamp(Math.floor((1 - (uvs[a * 2 + 1] + uvs[b * 2 + 1] + uvs[c * 2 + 1]) / 3) * gh), 0, gh - 1);
      if (parts[(y * gw + x) * 4 + 3] < 64) continue;
      if (region && fabricRegion(profile, parts, (x + 0.5) / gw, (y + 0.5) / gh) !== region) continue;
    }
    activeTriangles.push(a, b, c);
  }
  const sleeveSide = region === "sleeveLeft" ? "left" : region === "sleeveRight" ? "right" : null;
  const armIndex = sleeveSide ? swap ? sleeveSide === "left" ? 12 : 11 : sleeveSide === "left" ? 11 : 12 : 0;
  const zs = [body.pose[armIndex]?.z, body.pose[armIndex + 2]?.z, body.pose[armIndex + 4]?.z].filter((v): v is number => typeof v === "number");
  const measuredDepth = sleeveSide && zs.length >= 2 && Math.max(...zs) - Math.min(...zs) > 0.005;
  const warpStrength = measuredDepth || (region === "collar" && sourceNeck && targetNeck)
    ? keepFabricArea3D(base, vertices, activeTriangles, ph / pw) : keepWarpTrianglesOpen(base, vertices, activeTriangles);
  if (warpStrength < 0.85) { partial = true; notes.push("Warp reduced to prevent folded triangles; adjust garment anchors or pose"); }
  return { vertices, base, warpStrength, partial, status: (notes.length ? notes.join(". ") : `${profile.kind} fitted to visible body landmarks`) + (sourceNeck && targetNeck ? ". Neckline fitted with curved collar geometry" : "") };
}
