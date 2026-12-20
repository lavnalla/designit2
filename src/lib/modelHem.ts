import { bodyPosition } from "./bodyLength";
import { detectPersonForFit } from "./personPhotoAnalysis";

type Box = { x: number; y: number; width: number; height: number };

/**
 * Where a garment's hem is on the person wearing it in its photo, as a place on the body (see bodyLength): 1 at
 * the hips, 2 at the knees, 3 at the ankles. Null when the photo shows no one wearing it (a garment laid flat),
 * the person's hips aren't seen, or the hem is cut off by the photo's bottom edge.
 */
export async function findHemOnModel(photoSrc: string, box: Box): Promise<number | null> {
  const photo = new Image();
  photo.src = photoSrc;
  try {
    await photo.decode();
  } catch {
    return null;
  }
  const height = photo.naturalHeight;
  const hem = box.y + box.height;
  if (!height || hem >= height - 3) return null;
  let person;
  try {
    person = (await detectPersonForFit(photo)).landmarks;
  } catch {
    return null;
  }
  const { shoulders, hips } = person;
  if (!hips.left || !hips.right) return null;
  const shoulderY = (shoulders.left.y + shoulders.right.y) / 2 * height;
  const hipY = (hips.left.y + hips.right.y) / 2 * height;
  // Worn: its top at the person's shoulders (not far below them), and as wide as their shoulders, about
  const span = Math.abs(shoulders.right.x - shoulders.left.x) * photo.naturalWidth;
  const top = box.y;
  if (top > shoulderY + (hipY - shoulderY) * 0.5 || box.width < span * 0.6 || hem <= shoulderY) return null;
  const seen = (level: number | null | undefined) => (level != null && level < 1 ? level * height : null);
  return bodyPosition(hem, { shoulders: shoulderY, hips: hipY, knees: seen(person.kneeY), ankles: seen(person.ankleY) });
}
