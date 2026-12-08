import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { parsePersonLandmarkJson } from "../src/lib/overlayWarp.ts";

// Next resolves the local TypeScript modules without extensions. Resolve the same imports in Node.
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/\/shirtLandmark(?:Fit|Torso)\.ts$/.test(context.parentURL ?? "") &&
        ["./overlayWarp", "./shirtLandmarkTorso"].includes(specifier)) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});
const { getLandmarkShirtFit, getSleeveRegionWeight, getSleeveSpreadX, keepWarpTrianglesOpen, makeSleeveWeights, warpLandmarkSleevePoint } =
  await import("../src/lib/shirtLandmarkFit.ts");
hook.deregister();

const image = { width: 100, height: 100 };
const shoulders = { left: { x: 30, y: 30 }, right: { x: 70, y: 30 } };
const shirt = {
  ...image, shoulders, rows: [],
  sleeves: {
    left: { shoulder: shoulders.left, cuff: { x: 5, y: 30 } },
    right: { shoulder: shoulders.right, cuff: { x: 95, y: 30 } },
  },
};
const shoulderAnchors = { shoulderLeft: { x: 0.3, y: 0.3 }, shoulderRight: { x: 0.7, y: 0.3 } };
const readLandmarks = (anchors) => parsePersonLandmarkJson({ image, anchors: { ...shoulderAnchors, ...anchors } });

function assertPoint(actual, expected) {
  assert.ok(Math.hypot(actual.x - expected.x, actual.y - expected.y) < 1e-8, `Expected ${JSON.stringify(actual)} near ${JSON.stringify(expected)}`);
}

test("short and long sleeves follow their own arms while leaving the shoulder seams fixed", () => {
  const person = readLandmarks({
    elbowLeft: { x: 0.3, y: 0.5 }, wristLeft: { x: 0.5, y: 0.5 },
    elbowRight: { x: 0.7, y: 0.7 }, wristRight: { x: 0.7, y: 0.9 },
  });
  for (const preview of [image, { width: 250, height: 250 }]) {
    const fit = getLandmarkShirtFit(person, preview, shirt);
    assertPoint(warpLandmarkSleevePoint(shoulders.left, fit.leftSleeve), shoulders.left);
    assertPoint(warpLandmarkSleevePoint(shoulders.right, fit.rightSleeve), shoulders.right);
    // The 1.6 px shoulder lift puts the elbow 21.6 px from the seam in garment space.
    // Left reaches beyond it and bends toward the wrist. Right ends before the elbow.
    assertPoint(warpLandmarkSleevePoint(shirt.sleeves.left.cuff, fit.leftSleeve), { x: 33.4, y: 51.6 });
    assertPoint(warpLandmarkSleevePoint(shirt.sleeves.right.cuff, fit.rightSleeve), { x: 70, y: 55 });
  }
});

test("a visible wrist can guide its sleeve when the other arm is missing", () => {
  const person = readLandmarks({ wristLeft: { x: 0.3, y: 0.45 }, elbowLeft: null, elbowRight: null, wristRight: null });
  const fit = getLandmarkShirtFit(person, image, shirt);
  assertPoint(warpLandmarkSleevePoint(shirt.sleeves.left.cuff, fit.leftSleeve), { x: 30, y: 46.6 });
  assert.equal(fit.rightSleeve, null);
  assert.equal(getLandmarkShirtFit(person, image, { ...shirt, sleeves: undefined }).leftSleeve, null);
});

test("sleeve deformation stays near the painted sleeve and cannot reach the hem", () => {
  const weights = makeSleeveWeights([
    "arm", "arm", "body", null,
    null, null, "body", null,
    null, null, null, null,
    "body", "body", null, null,
  ], 4);
  assert.ok(weights[0] > 0);
  assert.ok(weights[4] > 0);
  assert.equal(weights[3], 0);
  assert.deepEqual(weights.slice(8), Array(8).fill(0));

  const person = readLandmarks({ elbowLeft: { x: 0.3, y: 0.5 } });
  const { leftSleeve } = getLandmarkShirtFit(person, image, shirt);
  assert.equal(getSleeveRegionWeight(shirt.sleeves.left.cuff, leftSleeve), 1);
  assert.equal(getSleeveRegionWeight({ x: -3, y: 30 }, leftSleeve), 0);
  assert.equal(getSleeveRegionWeight({ x: 18, y: 78 }, leftSleeve), 0);
});

test("a sleeve or torso warp is reduced before neighboring triangles fold over", () => {
  const base = new Float32Array([0, 1, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0]);
  const triangles = [0, 2, 1, 2, 3, 1];
  const proposed = base.slice();
  proposed[7] = 2; // The bottom vertex would end up above the top edge.

  const strength = keepWarpTrianglesOpen(base, proposed, triangles);
  assert.ok(strength > 0 && strength < 0.5);
  assert.ok(1 - proposed[7] >= 0.15);
  assert.equal(proposed[1], 1);
  assert.equal(keepWarpTrianglesOpen(base, base.slice(), triangles), 1);
});

test("reducing spread pulls in the outside of both sleeves and leaves their seams fixed", () => {
  assert.equal(getSleeveSpreadX(10, 30, "left", 0.75), 15);
  assert.equal(getSleeveSpreadX(90, 70, "right", 0.75), 85);
  assert.equal(getSleeveSpreadX(30, 30, "left", 0.75), 30);
  assert.equal(getSleeveSpreadX(38, 30, "left", 0.75), 38);
  assert.equal(getSleeveSpreadX(62, 70, "right", 0.75), 62);
  assert.equal(getSleeveSpreadX(90, 70, "right", 1), 90);
});
