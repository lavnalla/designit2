import { buildAnchorsJson, detectBodyAnchors } from "../cv/bodyAnchors";
import { parsePersonLandmarkJson } from "./overlayWarp";
import type { PhotoParse } from "./photoTryOn";

/** The CV exporter and the mesh importer deliberately use the same image coordinate space. */
export function bodyFitInput(person: Pick<PhotoParse, "image" | "human" | "pose">) {
  const { width, height } = person.image;
  const anchors = detectBodyAnchors(person.pose, width, height, person.human);
  if (!anchors) {
    throw new Error("No reliable shoulders found. Try a front-facing photo with both shoulders visible, or import matching landmark JSON.");
  }
  if (anchors.clamped) {
    throw new Error("A shoulder is outside the photo. Use a photo with both shoulders fully in frame.");
  }
  const json = buildAnchorsJson(anchors, width, height);
  // (Knees and ankles, for how far down a long dress reaches)
  const levelOf = (a: number, b: number) => {
    const pose = person.pose;
    if (!pose || pose.length <= Math.max(a, b)) return null;
    const seen = (i: number) => (pose[i].visibility ?? 1) >= 0.5;
    return seen(a) && seen(b) ? (pose[a].y + pose[b].y) / 2 : null;
  };
  return { json, landmarks: { ...parsePersonLandmarkJson(json), kneeY: levelOf(25, 26), ankleY: levelOf(27, 28) } };
}
