import { getVisibleArmLayer, HUMAN_FACE_SKIN, HUMAN_HAIR, type PhotoParse } from "../lib/photoTryOn";
import { necklineY } from "./neck";
import type { BodyFrame, GarmentProfile, FitSettings } from "./schema";

export const OCCLUSION = { NONE: 0, FACE: 1, HAIR: 2, NECK: 3, FOREARM: 4, HAND: 5 } as const;
export type OcclusionMode = "hands" | "arms";

/** Return semantic coverage only. Never send low-resolution captured RGB back as the visible person. */
export function occlusionLabels(person: Pick<PhotoParse, "image" | "human" | "pose">, body: BodyFrame, confidence: Uint8Array): Uint8Array {
  const { width: w, height: h } = person.image, labels = new Uint8Array(w * h);
  const arm = getVisibleArmLayer(person, { torsoOnly: false });
  const span = (body.anchors?.shoulderWidth ?? 0) * w;
  const headX = (body.pose[0]?.visibility ?? 0) >= 0.6 ? body.pose[0].x * w : (body.anchors?.chestCenter.x ?? 0.5) * w;
  const headFloor = body.neck ? body.neck.front.y * h : (body.anchors?.chestCenter.y ?? 0) * h - span * 0.08;
  const torsoZ = [body.pose[11]?.z, body.pose[12]?.z].filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const z = torsoZ.length ? torsoZ.reduce((a, b) => a + b, 0) / torsoZ.length : null;
  const wrists = [15, 16].flatMap((i) => {
    const p = body.pose[i];
    if (!p || (p.visibility ?? 0) < 0.6) return [];
    return [{ x: p.x * w, y: p.y * h, z: p.z, elbow: body.pose[i - 2] }];
  });
  for (let i = 0; i < labels.length; i++) {
    if (confidence[i] < 192) continue;
    const human = person.human[i], x = i % w, y = Math.floor(i / w);
    if (human === HUMAN_FACE_SKIN || human === HUMAN_HAIR) {
      // A coarse semantic error on fabric must not become a face/hair-shaped hole in the shirt.
      if (Math.abs(x - headX) <= span * 0.5 && y <= headFloor) labels[i] = human === HUMAN_HAIR ? OCCLUSION.HAIR : OCCLUSION.FACE;
      continue;
    }
    const neck = body.neck;
    if (human === 2 && neck && x / w >= neck.left.x - 0.015 && x / w <= neck.right.x + 0.015 &&
        y / h <= neck.front.y + 0.01 && y / h >= neck.left.y - (neck.right.x - neck.left.x) * w / h * 1.8) {
      labels[i] = OCCLUSION.NECK; continue;
    }
    if (!arm?.data[i * 4 + 3]) continue;
    const distance = (p: (typeof wrists)[number]) => {
      const elbow = p.elbow;
      if (!elbow) return Math.hypot(x - p.x, y - p.y);
      const ex = elbow.x * w, ey = elbow.y * h, dx = p.x - ex, dy = p.y - ey;
      const t = Math.min(1, Math.max(0, ((x - ex) * dx + (y - ey) * dy) / Math.max(1, dx * dx + dy * dy)));
      return Math.hypot(x - ex - t * dx, y - ey - t * dy);
    };
    const nearest = wrists.reduce<(typeof wrists)[number] | null>((best, p) => !best || distance(p) < distance(best) ? p : best, null);
    const hand = nearest && Math.hypot(x - nearest.x, y - nearest.y) <= span * 0.08;
    if (!hand && confidence[i] < 224) continue;
    // MediaPipe z is relative to the camera: smaller is closer. Unknown depth keeps the conservative
    // visible-skin/forearm test; known limbs behind the torso cannot punch through the new garment.
    if (nearest && z !== null && typeof nearest.z === "number") {
      const elbowZ = nearest.elbow?.z;
      const ex = (nearest.elbow?.x ?? nearest.x / w) * w, ey = (nearest.elbow?.y ?? nearest.y / h) * h;
      const dx = nearest.x - ex, dy = nearest.y - ey;
      const t = Math.min(1, Math.max(0, ((x - ex) * dx + (y - ey) * dy) / Math.max(1, dx * dx + dy * dy)));
      const limbZ = hand || typeof elbowZ !== "number" ? nearest.z : elbowZ + (nearest.z - elbowZ) * t;
      if (limbZ > z + 0.025) continue;
    }
    labels[i] = hand ? OCCLUSION.HAND : OCCLUSION.FOREARM;
  }
  return labels;
}

/** Build a crisp foreground matte using new-garment regions, not the original person's shirt. */
export function foregroundAlpha(labels: Uint8Array, maskWidth: number, maskHeight: number, regions: Uint8ClampedArray,
  width: number, height: number, body: BodyFrame, profile: GarmentProfile, settings: FitSettings, mode: OcclusionMode = "arms"): Uint8ClampedArray {
  if (labels.length !== maskWidth * maskHeight || regions.length !== width * height * 4) throw new Error("Occlusion layers have mismatched dimensions.");
  const output = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const k = (y * width + x) * 4;
    const label = labels[Math.min(maskHeight - 1, Math.floor((y + 0.5) * maskHeight / height)) * maskWidth + Math.min(maskWidth - 1, Math.floor((x + 0.5) * maskWidth / width))];
    if (!label) continue;
    if (label === OCCLUSION.NECK) continue;
    // Forearm segmentation is less reliable than head/hand coverage. The stable default never lets
    // those approximate capsules erase torso fabric. Users can opt into bare-forearm restoration.
    if (mode === "hands" && label === OCCLUSION.FOREARM) continue;
    const covered = regions[k + 3] > 96;
    const sleeve = covered && regions[k] > regions[k + 1] * 1.4 && regions[k] > regions[k + 2] * 1.4;
    const collar = covered && regions[k + 2] > regions[k] + 32 && regions[k + 2] > regions[k + 1] + 32;
    if (label === OCCLUSION.FOREARM && sleeve) continue;
    if (label === OCCLUSION.FACE && collar && body.neck && profile.neckline) {
      const neck = body.neck;
      const nx = (x + 0.5) / width - settings.offsetX;
      if (nx >= neck.left.x && nx <= neck.right.x && (y + 0.5) / height - settings.offsetY >= necklineY(neck, nx) - Math.min(0.002, 1 / height)) continue;
    }
    output[k] = output[k + 1] = output[k + 2] = output[k + 3] = 255;
  }
  return output;
}
