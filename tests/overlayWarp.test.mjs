import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_POSE,
  MAX_GARMENT_LENGTH,
  MIN_GARMENT_LENGTH,
  getDemoAlignment,
  getPantsAlignment,
  getShirtHemFit,
  getShoulderAlignment,
  makeWarpWeights,
  parsePersonShoulderJson,
  warpGridVertex,
} from "../src/lib/overlayWarp.ts";

function assertClose(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `Expected ${actual} to be close to ${expected}`);
}

function placePoint(point, fit, photo, garment) {
  const pixelScale = fit.scale * photo.width / garment.width;
  const angle = fit.rotation * Math.PI / 180;
  const x = (point.x - garment.width / 2) * pixelScale;
  const y = (point.y - garment.height / 2) * pixelScale;
  return {
    x: fit.x * photo.width + x * Math.cos(angle) - y * Math.sin(angle),
    y: fit.y * photo.height + x * Math.sin(angle) + y * Math.cos(angle),
  };
}

test("neutral warp leaves vertices unchanged, including image corners", () => {
  for (const aspect of [0.5, 1, 2]) {
    for (const x of [-0.5, 0, 0.5]) {
      for (const y of [-aspect / 2, 0, aspect / 2]) {
        assert.deepEqual(warpGridVertex(x, y, aspect, 0, 0, 0), { x, y });
      }
    }
  }
});

test("waist narrowing acts at the intended height and keeps the centre fixed", () => {
  const aspect = 1.5;
  const y = aspect / 2 - 0.65 * aspect;
  assert.ok(Math.abs(warpGridVertex(0.5, y, aspect, 0.5, 0, 0).x - 0.25) < 1e-12);
  assert.equal(warpGridVertex(0, y, aspect, 0.5, 0, 0).x, 0);
});

test("hem expansion affects the bottom while shoulder slope affects the top", () => {
  assert.equal(warpGridVertex(0.5, -0.5, 1, 0, 0.5, 0).x, 0.75);
  assert.equal(warpGridVertex(0.5, 0.5, 1, 0, 0.5, 0).x, 0.5);
  assert.equal(warpGridVertex(0.5, 0.5, 1, 0, 0, 0.2).y, 0.3);
  assert.equal(warpGridVertex(0.5, -0.5, 1, 0, 0, 0.2).y, -0.5);
});

test("normalized demo alignment is unchanged by proportional viewport resizing", () => {
  assert.deepEqual(getDemoAlignment(600, 900, 400, 500), getDemoAlignment(300, 450, 400, 500));
  const placement = getDemoAlignment(600, 900, 400, 500);
  assert.equal(placement.x, 0.5);
  assert.ok(placement.rotation > 0);
  assert.ok(Object.values(placement).every(Number.isFinite));
});

test("invalid image dimensions fail explicitly rather than producing NaN transforms", () => {
  for (const invalid of [0, -1, NaN, Infinity]) {
    assert.throws(() => getDemoAlignment(invalid, 900, 400, 500), /dimensions/);
  }
});

test("measured PNG shoulders land on both demo shoulders in the photo", () => {
  const photo = { width: 600, height: 900 };
  const garment = { width: 400, height: 500 };
  const shoulders = { left: { x: 70, y: 90 }, right: { x: 330, y: 105 } };
  const fit = getDemoAlignment(photo.width, photo.height, garment.width, garment.height, shoulders);
  const left = placePoint(shoulders.left, fit, photo, garment);
  const right = placePoint(shoulders.right, fit, photo, garment);
  assertClose(left.x, DEMO_POSE.leftShoulder.x * photo.width);
  assertClose(left.y, DEMO_POSE.leftShoulder.y * photo.height);
  assertClose(right.x, DEMO_POSE.rightShoulder.x * photo.width);
  assertClose(right.y, DEMO_POSE.rightShoulder.y * photo.height);
});

test("the JSON sample's shoulder points guide the fit at both photo and preview size", () => {
  const personShoulders = { left: { x: 0.345, y: 0.292 }, right: { x: 0.625, y: 0.27 } };
  const garment = { width: 400, height: 500 };
  const garmentShoulders = { left: { x: 70, y: 90 }, right: { x: 330, y: 105 } };

  for (const photo of [{ width: 768, height: 1024 }, { width: 600, height: 800 }]) {
    const fit = getShoulderAlignment(photo.width, photo.height, garment.width, garment.height, personShoulders, garmentShoulders);

    for (const side of ["left", "right"]) {
      const placed = placePoint(garmentShoulders[side], fit, photo, garment);
      assertClose(placed.x, personShoulders[side].x * photo.width);
      assertClose(placed.y, personShoulders[side].y * photo.height);
    }
  }
});

test("shoulder JSON reads normalized anchors and orders them by position in the photo", () => {
  const image = { width: 768, height: 1024 };
  const left = { x: 0.345, y: 0.292 };
  const right = { x: 0.625, y: 0.27 };
  const expected = { ...image, shoulders: { left, right } };

  assert.deepEqual(parsePersonShoulderJson({
    image,
    anchors: { shoulderLeft: left, shoulderRight: right, confidence: 0.98, clamped: false },
    pixels: { shoulderWidth: 216.2 },
    placement: { width: 216.2, rotation: -0.1044 },
  }), expected);
  assert.deepEqual(parsePersonShoulderJson({
    image,
    anchors: { shoulderLeft: right, shoulderRight: left },
  }), expected);
});

test("shoulder JSON explains malformed or missing image dimensions", () => {
  assert.throws(() => parsePersonShoulderJson(null), /JSON object/);
  for (const image of [undefined, { width: "768", height: 1024 }, { width: 768, height: 0 }, { width: Infinity, height: 1024 }]) {
    assert.throws(() => parsePersonShoulderJson({ image }), /image\.width and image\.height/);
  }
});

test("shoulder JSON rejects missing, out-of-range, and identical shoulder points", () => {
  const image = { width: 768, height: 1024 };
  const left = { x: 0.345, y: 0.292 };
  assert.throws(() => parsePersonShoulderJson({ image }), /anchors object/);
  assert.throws(() => parsePersonShoulderJson({ image, anchors: {} }), /anchors\.shoulderLeft/);
  for (const shoulderRight of [undefined, { x: 1.2, y: 0.27 }, { x: 0.625, y: NaN }]) {
    assert.throws(() => parsePersonShoulderJson({ image, anchors: { shoulderLeft: left, shoulderRight } }), /anchors\.shoulderRight/);
  }
  assert.throws(() => parsePersonShoulderJson({ image, anchors: { shoulderLeft: left, shoulderRight: left } }), /distinct/);
});

test("invalid person shoulders fail before a fit can distort the mesh", () => {
  const left = { x: 0.345, y: 0.292 };
  for (const right of [left, { x: NaN, y: 0.27 }]) {
    assert.throws(() => getShoulderAlignment(768, 1024, 400, 500, { left, right }), /shoulder points/);
  }
});

test("missing or degenerate garment shoulders keep the original demo placement", () => {
  const identical = { left: { x: 70, y: 90 }, right: { x: 70, y: 90 } };
  const fallback = getDemoAlignment(600, 900, 400, 500);
  assert.deepEqual(getDemoAlignment(600, 900, 400, 500, null), fallback);
  assert.deepEqual(getDemoAlignment(600, 900, 400, 500, identical), fallback);
});

test("shirt length brings the hem to the hips and keeps both fitted shoulders fixed", () => {
  const wearer = { left: DEMO_POSE.leftShoulder, right: DEMO_POSE.rightShoulder };
  const shirt = {
    width: 400,
    height: 400,
    shoulders: { left: { x: 100, y: 75 }, right: { x: 300, y: 62 } },
    hem: { x: 207, y: 355 },
  };
  for (const size of [{ width: 600, height: 800 }, { width: 300, height: 400 }]) {
    const photo = { ...size, shoulders: wearer };
    const fit = getShirtHemFit(photo, shirt, 0.53);
    assert.ok(fit);
    assert.ok(fit.lengthScale > 1);
    assert.equal(fit.lengthLimited, false);

    function warpAndPlace(point) {
      const x = (point.x - shirt.width / 2) / shirt.width;
      const y = (shirt.height / 2 - point.y) / shirt.width;
      const warped = warpGridVertex(x, y, shirt.height / shirt.width, 0, 0, 0, fit);
      return placePoint({
        x: shirt.width / 2 + warped.x * shirt.width,
        y: shirt.height / 2 - warped.y * shirt.width,
      }, fit, photo, shirt);
    }

    for (const side of ["left", "right"]) {
      const shoulder = warpAndPlace(shirt.shoulders[side]);
      assertClose(shoulder.x, wearer[side].x * photo.width);
      assertClose(shoulder.y, wearer[side].y * photo.height);
    }
    assertClose(warpAndPlace(shirt.hem).y, 0.53 * photo.height);
  }
});

test("shirt length ignores a hem above the shoulders and respects the slider range", () => {
  const photo = {
    width: 600,
    height: 800,
    shoulders: { left: DEMO_POSE.leftShoulder, right: DEMO_POSE.rightShoulder },
  };
  const shirt = {
    width: 400,
    height: 400,
    shoulders: { left: { x: 100, y: 75 }, right: { x: 300, y: 75 } },
    hem: { x: 200, y: 100 },
  };
  const limited = getShirtHemFit(photo, shirt, 0.53);
  assert.equal(limited?.lengthScale, MAX_GARMENT_LENGTH);
  assert.equal(limited?.lengthLimited, true);
  assert.equal(getShirtHemFit(photo, { ...shirt, hem: { x: 200, y: 70 } }, 0.53), null);
});

test("pants fit uses the widest row in the top band and moves cuffs to the mock ankles", () => {
  const photo = { width: 1000, height: 1250 };
  const garment = { width: 700, height: 900 };
  const rows = [
    { y: 80, leftX: 175, rightX: 525, width: 350 },
    { y: 100, leftX: 120, rightX: 520, width: 400 },
    { y: 150, leftX: 20, rightX: 680, width: 660 },
    { y: 750, leftX: 30, rightX: 670, width: 640 },
  ];
  const fit = getPantsAlignment(photo.width, photo.height, garment.width, garment.height, rows);
  const left = placePoint({ x: 120, y: 80 }, fit, photo, garment);
  const right = placePoint({ x: 520, y: 80 }, fit, photo, garment);
  const waistY = (0.53 + (0.245 - 0.53) * 0.22) * photo.height;
  assertClose(left.x, 355);
  assertClose(right.x, 645);
  assertClose(left.y, waistY);
  assertClose(right.y, waistY);

  const aspect = garment.height / garment.width;
  const originalCuffY = (garment.height / 2 - 750) / garment.width;
  const cuff = warpGridVertex(0, originalCuffY, aspect, 0, 0, 0, {
    lengthScale: fit.lengthScale,
    lengthAnchor: fit.lengthAnchor,
  });
  const cuffY = placePoint({ x: 350, y: garment.height / 2 - cuff.y * garment.width }, fit, photo, garment).y;
  assertClose(cuffY, 0.92 * photo.height);
});

test("pants fit falls back to a cropped PNG and keeps length within its slider range", () => {
  assert.equal(getPantsAlignment(1000, 1250, 1000, 100, []).lengthScale, MAX_GARMENT_LENGTH);
  assert.equal(getPantsAlignment(1000, 1250, 1000, 10000, []).lengthScale, MIN_GARMENT_LENGTH);
});

test("length warp leaves the measured anchor row where it is", () => {
  const options = { lengthAnchor: 0.2, lengthScale: 1.25 };
  assertClose(warpGridVertex(0.4, 0.6, 2, 0, 0, 0, options).y, 0.6);
  assertClose(warpGridVertex(0.4, -1, 2, 0, 0, 0, options).y, -1.4);
});

test("user waist position shifts the hem flare and region weights protect adjacent vertices", () => {
  const waistOptions = { waistPosition: 0.4, torsoCenter: 0.1, bodyWeight: 0.5 };
  assertClose(warpGridVertex(0.5, 0.1, 1, 0.5, 0, 0, waistOptions).x, 0.4);
  assert.ok(warpGridVertex(0.5, 0, 1, 0, 0.5, 0, waistOptions).x > 0.5);
  assert.equal(warpGridVertex(0.5, 0.5, 1, 0, 0, 0.2, { shoulderWeight: 0 }).y, 0.5);
});

test("region weights follow the real 21-column grid without crossing rows or reading past the end", () => {
  const parts = [...Array(20).fill(null), "body", ...Array(21).fill("neck"), "body", null, "neck"];
  const weights = makeWarpWeights(parts, 21, (part) => part === "body");
  assert.deepEqual(weights.slice(0, 21), Array(21).fill(1));
  assert.deepEqual(weights.slice(21, 42), Array(21).fill(0));
  assert.deepEqual(weights.slice(42), [1, 2 / 3, 1 / 3]);
});
