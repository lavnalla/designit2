// Photo quality: whether a person photo is good enough to fit a garment to, and if not, why.
//
// Reads only the anchors detectBodyAnchors already measured, so it changes nothing about detection or fitting:
// callers decide what to do with the result (show a hint, skip a fit, ask for another photo).
//
// Pure maths only, like bodyAnchors.ts. Lengths are compared in pixels, so a non-square photo doesn't skew them.

import type { BodyAnchors, Point } from "./bodyAnchors";

/**
 * error: the fit will be visibly wrong, so ask for another photo.
 * warning: the fit works, but some part of it is a guess.
 */
export type PhotoIssueSeverity = "error" | "warning";

export type PhotoIssueCode =
  | "no-person"
  | "shoulder-out-of-frame"
  | "turned-sideways"
  | "too-far-away"
  | "low-confidence"
  | "strong-lean"
  | "arms-raised"
  | "hips-not-visible"
  | "shoulder-edges-not-found";

export interface PhotoIssue {
  code: PhotoIssueCode;
  severity: PhotoIssueSeverity;
  /** A short hint a person can act on, e.g. "Face the camera" */
  message: string;
  /** The measured number the check compared against its threshold, when there is one */
  value?: number;
}

export interface PhotoQuality {
  /** True when nothing is an error (warnings may still be present) */
  ok: boolean;
  /** Errors first, then warnings */
  issues: PhotoIssue[];
}

/**
 * Shoulder-joint width divided by chest-to-hip length, in pixels. Facing the camera this is about 0.7-0.9
 * (the sample photo is 0.77); turning sideways narrows the shoulders while the torso length stays the same.
 */
export const MIN_SHOULDER_TO_TORSO = 0.45;

/** Shoulder-joint width as a fraction of the image width; below this the person is too small to measure */
export const MIN_SHOULDER_FRACTION = 0.15;

/** Shoulder confidence (the lower shoulder's visibility) below which the joints may be misplaced */
export const MIN_CONFIDENCE = 0.6;

/** Shoulder tilt, in degrees, beyond which the person is leaning rather than standing naturally */
export const MAX_TILT_DEGREES = 15;

const SEVERITY_ORDER: Record<PhotoIssueSeverity, number> = { error: 0, warning: 1 };

function pixelDistance(a: Point, b: Point, width: number, height: number): number {
  return Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
}

// True when a joint sits higher in the image than its shoulder (y increases downward)
const isAbove = (joint: Point | null, shoulder: Point) => joint !== null && joint.y < shoulder.y;

/**
 * Checks a detected body for problems that make a garment fit badly. Pass detectBodyAnchors' result and the
 * size of the image it was detected on (the parsed image, not the letterboxed preview).
 */
export function assessPhotoQuality(anchors: BodyAnchors | null, imageWidth: number, imageHeight: number): PhotoQuality {
  if (!(imageWidth > 0) || !(imageHeight > 0)) {
    throw new RangeError("assessPhotoQuality needs the image's width and height in pixels.");
  }
  if (!anchors) {
    return {
      ok: false,
      issues: [{ code: "no-person", severity: "error", message: "No person found. Use a photo of one person facing the camera." }],
    };
  }

  const issues: PhotoIssue[] = [];
  const shoulderPx = pixelDistance(anchors.shoulderLeft, anchors.shoulderRight, imageWidth, imageHeight);

  if (anchors.clamped) {
    issues.push({
      code: "shoulder-out-of-frame",
      severity: "error",
      message: "A shoulder is outside the photo. Step back so both shoulders are fully in frame.",
    });
  }

  if (anchors.hipCenter) {
    const torsoPx = pixelDistance(anchors.chestCenter, anchors.hipCenter, imageWidth, imageHeight);
    const ratio = torsoPx > 0 ? shoulderPx / torsoPx : 0;
    if (ratio < MIN_SHOULDER_TO_TORSO) {
      issues.push({
        code: "turned-sideways",
        severity: "error",
        message: "The body looks turned sideways. Face the camera straight on.",
        value: ratio,
      });
    }
  } else {
    issues.push({
      code: "hips-not-visible",
      severity: "warning",
      message: "Hips aren't visible, so the garment's length is estimated. Include the hips in the photo.",
    });
  }

  const shoulderFraction = shoulderPx / imageWidth;
  if (shoulderFraction < MIN_SHOULDER_FRACTION) {
    issues.push({
      code: "too-far-away",
      severity: "warning",
      message: "The person is small in the photo. Move closer or crop to the upper body.",
      value: shoulderFraction,
    });
  }

  if (anchors.confidence < MIN_CONFIDENCE) {
    issues.push({
      code: "low-confidence",
      severity: "warning",
      message: "The shoulders are hard to see. Use a brighter photo with the shoulders uncovered by hair or objects.",
      value: anchors.confidence,
    });
  }

  const tiltDegrees = (anchors.rollAngle * 180) / Math.PI;
  if (Math.abs(tiltDegrees) > MAX_TILT_DEGREES) {
    issues.push({
      code: "strong-lean",
      severity: "warning",
      message: "The shoulders are strongly tilted. Stand upright for the best fit.",
      value: tiltDegrees,
    });
  }

  const armsRaised =
    isAbove(anchors.elbowLeft, anchors.shoulderLeft) || isAbove(anchors.wristLeft, anchors.shoulderLeft) ||
    isAbove(anchors.elbowRight, anchors.shoulderRight) || isAbove(anchors.wristRight, anchors.shoulderRight);
  if (armsRaised) {
    issues.push({
      code: "arms-raised",
      severity: "warning",
      message: "An arm is raised above the shoulder. Let the arms rest at the sides.",
    });
  }

  if (!anchors.clamped && anchors.outerShoulderWidth === null) {
    issues.push({
      code: "shoulder-edges-not-found",
      severity: "warning",
      message: "The outer shoulder edges couldn't be measured, so the garment width is estimated from the joints.",
    });
  }

  issues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return { ok: issues.every((issue) => issue.severity !== "error"), issues };
}
