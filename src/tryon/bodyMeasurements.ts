import type { BodyAnchors } from "../cv/bodyAnchors";
import type { BodyLandmark, Point } from "./schema";

/** A silhouette at waist height often includes resting arms. Remove those capsule intersections from
 * the width estimate, not from the visible person image. Crossed/occluded waist measurements are dropped. */
export function waistWithoutArms(anchors: BodyAnchors, pose: BodyLandmark[], width: number, height: number) {
  if (!anchors.waistLeft || !anchors.waistRight || !anchors.hipCenter || !anchors.hipLeft || !anchors.hipRight) return { left: anchors.waistLeft, right: anchors.waistRight };
  const px = (p: Point) => ({ x: p.x * width, y: p.y * height });
  const chest = px(anchors.chestCenter), hip = px(anchors.hipCenter);
  const length = Math.hypot(hip.x - chest.x, hip.y - chest.y);
  if (length < 1) return { left: anchors.waistLeft, right: anchors.waistRight };
  const down = { x: (hip.x - chest.x) / length, y: (hip.y - chest.y) / length }, across = { x: down.y, y: -down.x };
  const local = (p: Point) => { const q = px(p); return { x: (q.x - chest.x) * across.x + (q.y - chest.y) * across.y, y: (q.x - chest.x) * down.x + (q.y - chest.y) * down.y }; };
  const a = local(anchors.waistLeft), b = local(anchors.waistRight), line = (a.y + b.y) / 2;
  const hipWidth = Math.hypot((anchors.hipRight.x - anchors.hipLeft.x) * width, (anchors.hipRight.y - anchors.hipLeft.y) * height);
  const radius = anchors.shoulderWidth * width * 0.08;
  let left = a.x, right = b.x;
  const valid = (p?: BodyLandmark) => p && (p.visibility ?? 0) >= 0.6 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  for (const [i, j] of [[11, 13], [13, 15], [12, 14], [14, 16]]) {
    if (!valid(pose[i]) || !valid(pose[j])) continue;
    const p = local(pose[i]), q = local(pose[j]);
    if (Math.abs(q.y - p.y) < 0.001) continue;
    const t = (line - p.y) / (q.y - p.y);
    if (t < 0 || t > 1) continue;
    const x = p.x + (q.x - p.x) * t;
    if (Math.abs(x) < hipWidth * 0.4) return { left: null, right: null };
    if (x < 0 && x >= left - radius) left = Math.max(left, x + radius);
    if (x > 0 && x <= right + radius) right = Math.min(right, x - radius);
  }
  if (right - left < hipWidth * 0.8) return { left: null, right: null };
  const point = (x: number) => ({ x: (chest.x + down.x * line + across.x * x) / width, y: (chest.y + down.y * line + across.y * x) / height });
  return { left: point(left), right: point(right) };
}
