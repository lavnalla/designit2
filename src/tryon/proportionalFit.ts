import { visibleJoint, type BodyFrame, type FitSettings, type GarmentProfile } from "./schema";

/** A category-independent PHOTO preview. No collar, sleeves, leg split or hidden cloth is invented. */
export function fitProportional(profile: GarmentProfile, body: BodyFrame, uv: ArrayLike<number>, settings: FitSettings): { vertices: Float32Array; strength: number; status: string } | { reason: string } {
  if (![settings.scale, settings.length, settings.ease, settings.offsetX, settings.offsetY].every(Number.isFinite) || settings.scale < .25 || settings.scale > 3 || settings.length < .25 || settings.length > 3 || settings.ease < .7 || settings.ease > 2 || Math.abs(settings.offsetX) > 1 || Math.abs(settings.offsetY) > 1) return { reason: "Invalid fit adjustments." };
  const hips = profile.attachment === "hips", a = visibleJoint(body, hips ? 23 : 11), b = visibleJoint(body, hips ? 24 : 12);
  if (!a || !b || (!hips && body.anchors?.clamped)) return { reason: `Show both ${hips ? "hips" : "shoulders"} clearly for this placement.` };
  const source = profile.upper, { width: sw, height: sh } = profile.image, { width: w, height: h } = body.image;
  const ordered = a.x < b.x ? { left: a, right: b } : { left: b, right: a };
  const target = !hips && body.surfaceShoulders ? body.surfaceShoulders : hips && body.anchors?.waistLeft && body.anchors.waistRight ? { left: body.anchors.waistLeft, right: body.anchors.waistRight } : ordered;
  const sx = (source.right.x - source.left.x) * sw, sy = (source.right.y - source.left.y) * sh, sourceWidth = Math.hypot(sx, sy);
  const tx = (target.right.x - target.left.x) * w, ty = (target.right.y - target.left.y) * h, targetWidth = Math.hypot(tx, ty);
  if (sourceWidth < 2 || targetWidth < 4) return { reason: "Placement anchors are too close together." };
  const cx = (source.left.x + source.right.x) * sw / 2, cy = (source.left.y + source.right.y) * sh / 2;
  const dx = (target.left.x + target.right.x) * w / 2, dy = (target.left.y + target.right.y) * h / 2;
  const ratio = targetWidth / sourceWidth * settings.scale, vertices = new Float32Array(uv.length / 2 * 3);
  for (let i = 0; i < uv.length / 2; i++) {
    const x = uv[i * 2] * sw - cx, y = (1 - uv[i * 2 + 1]) * sh - cy;
    const across = (x * sx + y * sy) / sourceWidth * ratio * settings.ease;
    const down = (-x * sy + y * sx) / sourceWidth * ratio * settings.length;
    vertices[i * 3] = (dx + across * tx / targetWidth - down * ty / targetWidth) / w + settings.offsetX;
    vertices[i * 3 + 1] = (dy + across * ty / targetWidth + down * tx / targetWidth) / h + settings.offsetY;
    vertices[i * 3 + 2] = .005;
  }
  return { vertices, strength: 1, status: `Custom photo placed at the ${hips ? "waist/hips" : "shoulders"}. ${settings.ease === 1 && settings.length === 1 ? "Photo proportions retained" : "Manual width/length adjustments active"}; folds and wraparound are not inferred.` };
}
