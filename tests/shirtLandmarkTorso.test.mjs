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
const { getLandmarkTorsoFit, getLandmarkWaistWeight, liftShirtShoulders, photoPointToGarment } = await import(torsoModule.href);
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

function shoulderLiftPixels({ left, right }, size = preview) {
  return 0.04 * Math.hypot((right.x - left.x) * size.width, (right.y - left.y) * size.height);
}

function warpAndPlace(point, fit, shirt = garment) {
  const aspect = shirt.height / shirt.width;
  const x = (point.x - shirt.width / 2) / shirt.width;
  const y = (shirt.height / 2 - point.y) / shirt.width;
  const warped = warpGridVertex(x, y, aspect, fit.waistNarrowing, 0, fit.slope ?? 0, {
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

test("the shirt reaches the hips while fitting the lifted shoulder edges and waist", () => {
  const fit = getLandmarkTorsoFit(landmarks, preview, garment);
  assert.equal(fit.usesShoulderEdges, true);
  assert.equal(fit.usesHips, true);
  assert.equal(fit.usesWaist, true);
  assert.equal(fit.lengthLimited, false);
  assertClose(fit.waistNarrowing, 0.25);

  for (const side of ["left", "right"]) {
    const shoulder = warpAndPlace(garment.shoulders[side], fit);
    assertClose(shoulder.x, landmarks.shoulderEdges[side].x * preview.width);
    assertClose(shoulder.y, landmarks.shoulderEdges[side].y * preview.height - shoulderLiftPixels(landmarks.shoulderEdges));
  }
  assertClose(warpAndPlace({ x: 200, y: 360 }, fit).y, landmarks.hips.left.y * preview.height);

  const waistY = fit.waistPosition * garment.height;
  const waistLeft = warpAndPlace({ x: 100, y: waistY }, fit);
  const waistRight = warpAndPlace({ x: 300, y: waistY }, fit);
  assertClose(waistLeft.x, landmarks.waist.left.x * preview.width);
  assertClose(waistRight.x, landmarks.waist.right.x * preview.width);
  assertClose(waistLeft.y, landmarks.waist.left.y * preview.height);
});

test("a flat-laid top's shoulders droop like a body's: they stay on the shoulders, its neckline comes up", () => {
  const flat = {
    ...garment,
    shoulders: { left: { x: 100, y: 10 }, right: { x: 300, y: 10 } },
    rows: Array.from({ length: 361 }, (_, i) => ({ y: i, leftX: 100, rightX: 300, centerX: 200, width: 201 })),
  };
  const fit = getLandmarkTorsoFit(landmarks, preview, flat);
  assert.ok(fit.slope > 0);
  const lift = shoulderLiftPixels(landmarks.shoulderEdges);
  for (const side of ["left", "right"]) {
    const shoulder = warpAndPlace(flat.shoulders[side], fit, flat);
    assertClose(shoulder.x, landmarks.shoulderEdges[side].x * preview.width);
    assertClose(shoulder.y, landmarks.shoulderEdges[side].y * preview.height - lift);
  }
  // The neckline's middle, at the top, now well above the shoulders: about as much as a body's neck is (0.12 of
  // the span between them; a little less as the length fit to the hips stretches the top too), not just the
  // garment's own 10 pixels (12 here)
  const span = (landmarks.shoulderEdges.right.x - landmarks.shoulderEdges.left.x) * preview.width;
  const neck = warpAndPlace({ x: 200, y: 0 }, fit, flat);
  const rise = landmarks.shoulderEdges.left.y * preview.height - lift - neck.y;
  assert.ok(rise > span * 0.11 && rise <= span * 0.12 + 1e-6, `neck ${rise} above the shoulders`);
  // A top photographed on a person, already sloped as much, isn't changed
  assert.equal(getLandmarkTorsoFit(landmarks, preview, garment).slope, 0);
});

test("the hem goes where it was on the model's body, whatever the garment's own length", () => {
  const wearer = { ...landmarks, kneeY: 0.9, ankleY: null };
  for (const [hemOnBody, wanted] of [[1, 0.68], [1.5, 0.79], [2, 0.9]]) {
    const fit = getLandmarkTorsoFit(wearer, preview, { ...garment, hemOnBody });
    assert.equal(fit.usesHips, true);
    // (The hem's middle row; the shoulders as they were)
    assertClose(warpAndPlace({ x: 200, y: 360 }, fit).y, wanted * preview.height);
    for (const side of ["left", "right"]) {
      assertClose(warpAndPlace(garment.shoulders[side], fit).y, 0.25 * preview.height - shoulderLiftPixels(landmarks.shoulderEdges));
    }
  }
});

test("a long dress laid flat, its shoulders measuring wide for its bust (a drape), still reaches the ankles", () => {
  const wearer = { ...landmarks, kneeY: 0.8, ankleY: 0.95 };
  const dress = {
    width: 400, height: 1000,
    shoulders: { left: { x: 50, y: 65 }, right: { x: 350, y: 65 } },
    bust: { left: { x: 125, y: 200 }, right: { x: 275, y: 200 } },
    rows: Array.from({ length: 861 }, (_, i) => ({ y: i + 90, leftX: 50, rightX: 350, centerX: 200, width: 301 })),
    // (Its drape marked as a sleeve: fitted by its shoulders)
    sleeves: { left: {}, right: null },
  };
  const fit = getLandmarkTorsoFit(wearer, preview, dress);
  // (By its shoulders alone it would end between the knees and ankles)
  assert.ok(Math.abs(warpAndPlace({ x: 200, y: 950 }, fit, dress).y - 0.95 * preview.height) < 1);
});

test("a shoulder hidden near the garment's middle (a saree's pallu over it) is taken as wide as the other", () => {
  // The rows' middle is 200; the left shoulder 100 out, the right only 40 (hidden): fitted as if it were at 300
  const hidden = { ...garment, shoulders: { left: { x: 100, y: 65 }, right: { x: 240, y: 65 } } };
  const whole = { ...garment, shoulders: { left: { x: 100, y: 65 }, right: { x: 300, y: 65 } } };
  assert.deepEqual(getLandmarkTorsoFit(landmarks, preview, hidden).placement, getLandmarkTorsoFit(landmarks, preview, whole).placement);
  // A garment only a little narrower on one side is left as measured
  const slightly = { ...garment, shoulders: { left: { x: 100, y: 65 }, right: { x: 280, y: 65 } } };
  assert.notDeepEqual(getLandmarkTorsoFit(landmarks, preview, slightly).placement, getLandmarkTorsoFit(landmarks, preview, whole).placement);
});

test("waist, hem and manual length changes leave both tilted shoulders pinned", () => {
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
  const manual = { ...fit, lengthWarp: { ...fit.lengthWarp, scale: 1.15 } };
  const lift = shoulderLiftPixels(person.shoulders);
  assert.ok(fit.usesWaist && fit.usesHips);
  for (const side of ["left", "right"]) {
    const placed = warpAndPlace(shirt.shoulders[side], fit, shirt);
    const manuallyPlaced = warpAndPlace(shirt.shoulders[side], manual, shirt);
    assertClose(placed.x, person.shoulders[side].x * preview.width);
    assertClose(placed.y, person.shoulders[side].y * preview.height - lift);
    assertClose(manuallyPlaced.x, placed.x);
    assertClose(manuallyPlaced.y, placed.y);
    const target = { x: person.shoulders[side].x, y: person.shoulders[side].y - lift / preview.height };
    const inverse = photoPointToGarment(target, preview, shirt, fit.placement);
    assertClose(inverse.x, shirt.shoulders[side].x);
    assertClose(inverse.y, shirt.shoulders[side].y);
  }
  assertClose(warpAndPlace({ x: 200, y: 360 }, fit, shirt).y, 0.52 * preview.height);
});

test("the shoulder lift follows the preview scale and preserves both width and tilt", () => {
  const shoulders = { left: { x: 0.33, y: 0.24 }, right: { x: 0.65, y: 0.29 } };
  const lifted = liftShirtShoulders(shoulders, preview);
  assert.deepEqual(liftShirtShoulders(shoulders, { width: 300, height: 400 }), lifted);
  for (const side of ["left", "right"]) {
    assertClose(lifted[side].x, shoulders[side].x);
    assertClose((shoulders[side].y - lifted[side].y) * preview.height, shoulderLiftPixels(shoulders));
  }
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
  const unlifted = getShoulderAlignment(600, 800, 400, 400, landmarks.shoulders);
  assertClose(missingMask.placement.y, unlifted.y - shoulderLiftPixels(landmarks.shoulders) / preview.height);
  assertClose(missingMask.placement.scale, unlifted.scale);
  assert.equal(missingMask.lengthWarp.scale, 1);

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
  assert.deepEqual(partial.placement, getShoulderAlignment(600, 800, 400, 400, liftShirtShoulders(landmarks.shoulders, preview), garment.shoulders));
});

test("a halter's bust line goes on the wearer's chest, sized to the chest, and keeps its own length", () => {
  const halter = { ...garment, height: 900, bust: { left: { x: 150, y: 120 }, right: { x: 250, y: 120 } } };
  const fit = getLandmarkTorsoFit(landmarks, preview, halter);
  // Chest: a quarter of the way from the shoulder line (y 0.25) to the hips (y 0.68), as wide as the joints
  const chest = { left: { x: 0.5 - 0.32 / 2, y: 0.25 + 0.43 * 0.25 }, right: { x: 0.5 + 0.32 / 2, y: 0.25 + 0.43 * 0.25 } };
  const expected = getShoulderAlignment(600, 800, 400, 900, chest, halter.bust);
  for (const key of ["x", "y", "scale", "rotation"]) assertClose(fit.placement[key], expected[key]);
  assert.deepEqual(fit.lengthWarp, { scale: 1 });
  assert.equal(fit.usesShoulderEdges, false);
  // Without a bust line it's fitted by its shoulders as before
  assert.notDeepEqual(getLandmarkTorsoFit(landmarks, preview, { ...halter, bust: null }).placement, fit.placement);
});
