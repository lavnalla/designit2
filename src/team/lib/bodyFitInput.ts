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
  return { json, landmarks: parsePersonLandmarkJson(json) };
}
