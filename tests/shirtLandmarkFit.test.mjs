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
const {
  getLandmarkShirtFit, getSleeveRegionWeight, getSleeveSpreadX, keepWarpTrianglesOpen,
  makeSleeveWeights, warpLandmarkSleevePoint, warpSeparateSleeveMesh, warpSleeveMesh,
} = await import("../src/lib/shirtLandmarkFit.ts");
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
const longSleeveShirt = {
  ...shirt,
  sleeves: {
    ...shirt.sleeves,
    left: { shoulder: shoulders.left, cuff: { x: 10, y: 75 } },
  },
};
const bentArms = readLandmarks({
  elbowLeft: { x: 0.23, y: 0.56 }, wristLeft: { x: 0.22, y: 0.88 },
  elbowRight: { x: 0.74, y: 0.6 }, wristRight: { x: 0.78, y: 0.9 },
});

function assertPoint(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.hypot(actual.x - expected.x, actual.y - expected.y) < tolerance, `Expected ${JSON.stringify(actual)} near ${JSON.stringify(expected)}`);
}

function signedArea(vertices, a, b, c) {
  return (vertices[b * 3] - vertices[a * 3]) * (vertices[c * 3 + 1] - vertices[a * 3 + 1]) -
    (vertices[b * 3 + 1] - vertices[a * 3 + 1]) * (vertices[c * 3] - vertices[a * 3]);
}

test("short sleeves follow their own arms while leaving the shoulder seams fixed", () => {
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

test("a measured long sleeve reaches its wrist with the shoulder fixed at either preview size", () => {
  for (const preview of [image, { width: 250, height: 250 }]) {
    const fit = getLandmarkShirtFit(bentArms, preview, longSleeveShirt);
    assert.equal(fit.leftSleeve.followsWrist, true);
    assert.equal(fit.rightSleeve.followsWrist, false);
    assertPoint(warpLandmarkSleevePoint(shoulders.left, fit.leftSleeve), shoulders.left);

    // The shoulder line is level in this fixture. Convert the fitted garment
    // pixel back to the normalized photo to compare directly with the wrist.
    const cuff = warpLandmarkSleevePoint(longSleeveShirt.sleeves.left.cuff, fit.leftSleeve);
    const scale = fit.placement.scale * preview.width / image.width;
    assertPoint({
      x: fit.placement.x + (cuff.x - image.width / 2) * scale / preview.width,
      y: fit.placement.y + (cuff.y - image.height / 2) * scale / preview.height,
    }, bentArms.wrists.left);
  }
});

test("a long sleeve can taper around its cuff center without pulling it off the wrist", () => {
  const { leftSleeve } = getLandmarkShirtFit(bentArms, image, longSleeveShirt);
  const { cuff } = longSleeveShirt.sleeves.left;
  const across = { x: -Math.sin(leftSleeve.originalAngle) * 6, y: Math.cos(leftSleeve.originalAngle) * 6 };
  const edgePoints = [
    { x: cuff.x + across.x, y: cuff.y + across.y },
    { x: cuff.x - across.x, y: cuff.y - across.y },
  ];
  const center = warpLandmarkSleevePoint(cuff, leftSleeve);
  const [near, far] = edgePoints.map((point) => warpLandmarkSleevePoint(point, leftSleeve, 0.75));
  assertPoint({ x: (near.x + far.x) / 2, y: (near.y + far.y) / 2 }, center);
  assert.ok(Math.abs(Math.hypot(near.x - far.x, near.y - far.y) - 9) < 1e-8);
});

test("the long sleeve mesh fully moves its painted cuff despite the lower edge mask weight", () => {
  const { leftSleeve } = getLandmarkShirtFit(bentArms, image, longSleeveShirt);
  const { shoulder, cuff } = longSleeveShirt.sleeves.left;
  const torso = { x: 50, y: 70 };
  const original = new Float32Array([shoulder, cuff, torso].flatMap(({ x, y }) => [x / 100 - 0.5, 0.5 - y / 100, 0]));
  const fitted = warpSleeveMesh(original, original, image, leftSleeve, {
    side: "left", centerX: 50, parts: ["arm", "arm", "body"], weights: [0.5, 0.5625, 0],
    strength: 1, spread: 0.75,
  });
  const pointAt = (index) => ({ x: (fitted[index * 3] + 0.5) * 100, y: (0.5 - fitted[index * 3 + 1]) * 100 });
  assertPoint(pointAt(0), shoulder, 1e-4);
  assertPoint(pointAt(1), warpLandmarkSleevePoint(cuff, leftSleeve), 1e-4);
  assertPoint(pointAt(2), torso, 1e-4);
});

test("opening a mid-sleeve fold preserves the independently fitted cuff", () => {
  const { leftSleeve } = getLandmarkShirtFit(bentArms, image, longSleeveShirt);
  const { cuff } = longSleeveShirt.sleeves.left;
  const points = [
    // The mid-sleeve vertex would slide past the stationary Body edge.
    { x: 21, y: 60 }, { x: 24, y: 53 }, { x: 24, y: 73 },
    cuff, { x: 12, y: 78 }, { x: 15, y: 72 },
  ];
  const original = new Float32Array(points.flatMap(({ x, y }) => [x / 100 - 0.5, 0.5 - y / 100, 0]));
  const options = {
    side: "left", centerX: 50, parts: ["arm", "body", "body", "arm", "arm", "arm"],
    weights: [1, 0, 0, 0.5625, 0.5, 0.5], strength: 1, spread: 0.75,
  };
  const proposed = warpSleeveMesh(original, original, image, leftSleeve, options);
  const fitted = warpSleeveMesh(original, original, image, leftSleeve, { ...options, triangles: [0, 1, 2, 3, 4, 5] });
  const baseArea = signedArea(original, 0, 1, 2);
  assert.ok(signedArea(proposed, 0, 1, 2) / baseArea < 0);
  assert.ok(signedArea(fitted, 0, 1, 2) / baseArea >= 0.15);
  assert.ok(signedArea(fitted, 3, 4, 5) / signedArea(original, 3, 4, 5) >= 0.15);
  assert.deepEqual(fitted.slice(3, 6), original.slice(3, 6)); // Body edge stays in place.
  assert.deepEqual(fitted.slice(9, 12), proposed.slice(9, 12)); // Cuff stays on the wrist.
});

const bothLong = {
  ...longSleeveShirt,
  sleeves: {
    ...longSleeveShirt.sleeves,
    right: { shoulder: shoulders.right, cuff: { x: 90, y: 75 } },
  },
};

test("independent sleeves are selected for close or crossed wrists on either image side", () => {
  for (const [leftX, rightX, expected] of [[0.25, 0.75, false], [0.27, 0.73, true], [0.6, 0.4, true]]) {
    const person = readLandmarks({ wristLeft: { x: leftX, y: 0.72 }, wristRight: { x: rightX, y: 0.72 } });
    const fit = getLandmarkShirtFit(person, image, bothLong);
    assert.equal(fit.leftSleeve.overlapsTorso, expected);
    assert.equal(fit.rightSleeve.overlapsTorso, expected);
  }
});

test("an untracked sleeve is hidden only when the visible opposite arm crosses the torso", () => {
  const leftElbow = { x: 0.23, y: 0.6 };
  const crossed = { elbowLeft: leftElbow, wristLeft: { x: 0.6, y: 0.62 } };
  const fit = (anchors) => getLandmarkShirtFit(readLandmarks(anchors), image, bothLong).hiddenSleeves;
  assert.deepEqual(fit(crossed), { left: false, right: true });
  assert.deepEqual(fit({ ...crossed, elbowRight: { x: 0.73, y: 0.62 } }), { left: false, right: false });
  assert.deepEqual(fit({ elbowLeft: leftElbow, wristLeft: { x: 0.29, y: 0.75 } }), { left: false, right: false });
});

test("an independent sleeve turns across the torso while holding the seam and reaching the wrist", () => {
  const shoulder = { x: 30, y: 22 };
  const cuff = { x: 6, y: 95 };
  const crossSleeveShirt = {
    ...shirt,
    shoulders: { left: shoulder, right: { x: 70, y: 22 } },
    sleeves: { left: { shoulder, cuff }, right: null },
  };
  const person = readLandmarks({
    // Account for the fitter lifting the detected shoulders by 1.6 pixels.
    shoulderLeft: { x: 0.3, y: 0.236 }, shoulderRight: { x: 0.7, y: 0.236 },
    elbowLeft: { x: 0.2, y: 0.6 }, wristLeft: { x: 0.6, y: 0.62 },
  });
  const { leftSleeve } = getLandmarkShirtFit(person, image, crossSleeveShirt);
  assert.equal(leftSleeve.overlapsTorso, true);

  // Build a strip with three vertices across the fabric at each row.
  const across = { x: -Math.sin(leftSleeve.originalAngle), y: Math.cos(leftSleeve.originalAngle) };
  const rows = [0, 0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 1, 1.07];
  const points = rows.flatMap((progress) => [-12, 0, 12].map((distance) => ({
    x: shoulder.x + (cuff.x - shoulder.x) * progress + across.x * distance,
    y: shoulder.y + (cuff.y - shoulder.y) * progress + across.y * distance,
  })));
  points.push({ x: 50, y: 55 }); // The torso has no triangles in the sleeve rig.
  const original = new Float32Array(points.flatMap(({ x, y }) => [x / 100 - 0.5, 0.5 - y / 100, 0]));
  const triangles = [];
  for (let row = 0; row < rows.length - 1; row++) {
    for (let column = 0; column < 2; column++) {
      const topLeft = row * 3 + column;
      triangles.push(topLeft, topLeft + 1, topLeft + 3, topLeft + 1, topLeft + 4, topLeft + 3);
    }
  }
  const fitted = warpSeparateSleeveMesh(original, original, image, leftSleeve, { triangles, strength: 1, spread: 0.75 });
  const pointAt = (index) => ({ x: (fitted[index * 3] + 0.5) * 100, y: (0.5 - fitted[index * 3 + 1]) * 100 });

  assertPoint(pointAt(1), shoulder, 1e-4);
  assertPoint(pointAt(rows.indexOf(1) * 3 + 1), { x: 60, y: 62 }, 1e-4);
  assert.deepEqual(fitted.slice(-3), original.slice(-3));
  for (let index = 0; index < triangles.length; index += 3) {
    const [a, b, c] = triangles.slice(index, index + 3);
    assert.ok(signedArea(fitted, a, b, c) / signedArea(original, a, b, c) >= 0.15);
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

test("long sleeves support transparent cuff edges without adding weight to Body or wrapping rows", () => {
  const columns = 10;
  const parts = Array(3 * columns).fill(null);
  parts[9] = "arm";
  parts[29] = "body";
  const regular = makeSleeveWeights(parts, columns);
  const expanded = makeSleeveWeights(parts, columns, true);

  // These transparent mesh points are two and three columns from the cuff.
  assert.equal(regular[7], 0);
  assert.ok(expanded[7] > expanded[6] && expanded[6] > 0);
  assert.equal(expanded[29], regular[29]);
  assert.equal(expanded[10], 0); // The next row starts on the opposite edge.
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
