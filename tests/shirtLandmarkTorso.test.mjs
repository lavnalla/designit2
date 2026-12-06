import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { getShoulderAlignment, warpGridVertex } from "../src/lib/overlayWarp.ts";

// Node's tests load TypeScript directly. Next resolves extensionless imports in the app.
const torsoModule = new URL("../src/lib/shirtLandmarkTorso.ts", import.meta.url);
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const path = specifier === "./overlayWarp" && context.parentURL === torsoModule.href ? `${specifier}.ts` : specifier;
    return nextResolve(path, context);
  },
});
const { getLandmarkTorsoFit, getLandmarkWaistWeight, photoPointToGarment } = await import(torsoModule.href);
hook.deregister();

const preview = { width: 600, height: 800 };
const garment = {
  width: 400,
  height: 400,
  shoulders: { left: { x: 100, y: 65 }, right: { x: 300, y: 65 } },
  rows: Array.from({ length: 271 }, (_, i) => ({ y: i + 90, leftX: 100, rightX: 300, centerX: 200, width: 201 })),
};
const emptyPair = { left: null, right: null };
const landmarks = {
  ...preview,
  shoulders: { left: { x: 0.34, y: 0.25 }, right: { x: 0.66, y: 0.25 } },
  shoulderEdges: { left: { x: 0.30, y: 0.25 }, right: { x: 0.70, y: 0.25 } },
  hips: { left: { x: 0.40, y: 0.68 }, right: { x: 0.6, y: 0.68 } },
  // Older producers may omit the center even when both hips are usable.
  hipCenter: null,
  waist: { left: { x: 0.35, y: 0.55 }, right: { x: 0.65, y: 0.55 } },
  clamped: false,
};

function assertClose(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `Expected ${actual} to be close to ${expected}`);
}

function warpAndPlace(point, fit, shirt = garment) {
  const aspect = shirt.height / shirt.width;
  const x = (point.x - shirt.width / 2) / shirt.width;
  const y = (shirt.height / 2 - point.y) / shirt.width;
  const warped = warpGridVertex(x, y, aspect, fit.waistNarrowing, 0, 0, {
    waistPosition: fit.waistPosition,
    lengthScale: fit.lengthWarp.scale,
    lengthAnchor: fit.lengthWarp.anchor?.y,
    lengthAnchorSlope: fit.lengthWarp.anchor?.shoulderLineSlope,
    waistFalloff: fit.waistWidthBand ? "torso" : "gaussian",
    waistWeight: getLandmarkWaistWeight(x, y, aspect, fit.waistPosition, fit.waistWidthBand),
  });
  const { scale, rotation } = fit.placement;
  const angle = rotation * Math.PI / 180;
  return {
    x: fit.placement.x * preview.width + scale * preview.width * (warped.x * Math.cos(angle) + warped.y * Math.sin(angle)),
    y: fit.placement.y * preview.height + scale * preview.width * (warped.x * Math.sin(angle) - warped.y * Math.cos(angle)),
  };
}

test("the shirt follows measured shoulder edges, reaches the hips, and uses the detected waist width", () => {
  const fit = getLandmarkTorsoFit(landmarks, preview, garment);
  assert.equal(fit.usesShoulderEdges, true);
  assert.equal(fit.usesHips, true);
  assert.equal(fit.usesWaist, true);
  assert.equal(fit.lengthLimited, false);
  assertClose(fit.waistNarrowing, 0.25);

  for (const side of ["left", "right"]) {
    const shoulder = warpAndPlace(garment.shoulders[side], fit);
    assertClose(shoulder.x, landmarks.shoulderEdges[side].x * preview.width);
    assertClose(shoulder.y, landmarks.shoulderEdges[side].y * preview.height);
  }
  assertClose(warpAndPlace({ x: 200, y: 360 }, fit).y, landmarks.hips.left.y * preview.height);

  const waistY = fit.waistPosition * garment.height;
  const waistLeft = warpAndPlace({ x: 100, y: waistY }, fit);
  const waistRight = warpAndPlace({ x: 300, y: waistY }, fit);
  assertClose(waistLeft.x, landmarks.waist.left.x * preview.width);
  assertClose(waistRight.x, landmarks.waist.right.x * preview.width);
  assertClose(waistLeft.y, landmarks.waist.left.y * preview.height);
});

test("waist and hem changes leave both tilted shoulders pinned", () => {
  const shirt = { ...garment, shoulders: { left: { x: 100, y: 75 }, right: { x: 300, y: 62 } } };
  const person = {
    ...landmarks,
    shoulderEdges: emptyPair,
    shoulders: { left: { x: 0.38, y: 0.24 }, right: { x: 0.62, y: 0.26 } },
    hips: { left: { x: 0.4, y: 0.51 }, right: { x: 0.6, y: 0.53 } },
    hipCenter: { x: 0.52, y: 0.48 },
    waist: { left: { x: 0.42, y: 0.43 }, right: { x: 0.58, y: 0.44 } },
  };
  const fit = getLandmarkTorsoFit(person, preview, shirt);
  assert.ok(fit.usesWaist && fit.usesHips);
  for (const side of ["left", "right"]) {
    const placed = warpAndPlace(shirt.shoulders[side], fit, shirt);
    assertClose(placed.x, person.shoulders[side].x * preview.width);
    assertClose(placed.y, person.shoulders[side].y * preview.height);
    const inverse = photoPointToGarment(person.shoulders[side], preview, shirt, fit.placement);
    assertClose(inverse.x, shirt.shoulders[side].x);
    assertClose(inverse.y, shirt.shoulders[side].y);
  }
  assertClose(warpAndPlace({ x: 200, y: 360 }, fit, shirt).y, 0.52 * preview.height);
});

test("automatic waist shaping is gentle and keeps part of the fitted width at the hem", () => {
  const person = { ...landmarks, waist: { left: { x: 0.49, y: 0.55 }, right: { x: 0.51, y: 0.55 } } };
  const fit = getLandmarkTorsoFit(person, preview, garment);
  assertClose(fit.waistNarrowing, 0.27);

  const widthAt = (y) => warpAndPlace({ x: 300, y }, fit).x - warpAndPlace({ x: 100, y }, fit).x;
  const fittedWaistY = fit.waistPosition * garment.height;
  assertClose(widthAt((65 + fittedWaistY) / 2), 240 * (1 - 0.27 * 0.5));
  assertClose(widthAt(fittedWaistY), 240 * (1 - 0.27));
  assertClose(widthAt(360), 240 * (1 - 0.27 * 0.8));

  const broadWaist = { left: { x: 0.15, y: 0.55 }, right: { x: 0.85, y: 0.55 } };
  assertClose(getLandmarkTorsoFit({ ...person, waist: broadWaist }, preview, garment).waistNarrowing, -0.18);
});

test("a cropped shirt skips waist narrowing when the detected waist falls below its fitted hem", () => {
  const cropped = { ...garment, rows: garment.rows.filter((row) => row.y <= 185) };
  const fit = getLandmarkTorsoFit(landmarks, preview, cropped);
  assert.equal(fit.usesHips, true);
  assert.equal(fit.lengthLimited, true);
  assert.equal(fit.usesWaist, false);
  assertClose(fit.waistNarrowing, 0);
});

test("the shirt can reach the hips when waist data is missing", () => {
  const fit = getLandmarkTorsoFit({ ...landmarks, waist: emptyPair }, preview, garment);
  assert.equal(fit.usesHips, true);
  assert.equal(fit.usesWaist, false);
  assertClose(warpAndPlace({ x: 200, y: 360 }, fit).y, 0.68 * preview.height);
});

test("missing garment regions and partial or clamped points fall back to the shoulder fit", () => {
  const missingMask = getLandmarkTorsoFit(landmarks, preview, { ...garment, shoulders: null, rows: [] });
  assert.equal(missingMask.usesShoulderEdges, false);
  assert.equal(missingMask.usesHips, false);
  assert.equal(missingMask.usesWaist, false);
  assert.deepEqual(missingMask.placement, getShoulderAlignment(600, 800, 400, 400, landmarks.shoulders));

  const partial = getLandmarkTorsoFit({
    ...landmarks,
    clamped: true,
    hips: { left: landmarks.hips.left, right: null },
    waist: { left: null, right: landmarks.waist.right },
  }, preview, garment);
  assert.equal(partial.usesShoulderEdges, false);
  assert.equal(partial.usesHips, false);
  assert.equal(partial.usesWaist, false);
  assert.equal(partial.lengthWarp.scale, 1);
  assert.equal(partial.waistNarrowing, 0);
  assert.deepEqual(partial.placement, getShoulderAlignment(600, 800, 400, 400, landmarks.shoulders, garment.shoulders));
});
