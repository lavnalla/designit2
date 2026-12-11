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
  parsePersonLandmarkJson,
  parsePersonShoulderJson,
  warpGridVertex,
} from "../src/lib/overlayWarp.ts";
import {
  cleanOriginalShirt,
  getVisibleArmLayer,
  HUMAN_BACKGROUND,
  HUMAN_BODY_SKIN,
  HUMAN_CLOTHES,
  HUMAN_FACE_SKIN,
  HUMAN_HAIR,
} from "../src/lib/photoTryOn.ts";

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

test("arm layer keeps the original forearm and hand pixels over a crossed-arm photo", () => {
  const width = 100;
  const height = 100;
  const image = { data: new Uint8ClampedArray(width * height * 4), width, height };
  const human = new Uint8Array(width * height);
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  // Image-left elbow and hand extend across the chest.
  pose[11] = { x: 0.72, y: 0.25, visibility: 0.99 };
  pose[12] = { x: 0.28, y: 0.25, visibility: 0.99 };
  pose[14] = { x: 0.22, y: 0.58, visibility: 0.99 };
  pose[16] = { x: 0.65, y: 0.48, visibility: 0.99 };
  pose[20] = { x: 0.69, y: 0.47, visibility: 0.99 };

  const skin = [160, 110, 80, 255];
  const hand = [155, 105, 75, 200];
  const setPixel = (x, y, label, rgba) => {
    const index = y * width + x;
    human[index] = label;
    image.data.set(rgba, index * 4);
    return index * 4;
  };
  for (let y = 50; y <= 56; y += 1) {
    for (let x = 40; x <= 48; x += 1) setPixel(x, y, HUMAN_BODY_SKIN, skin);
  }
  const forearmPixel = setPixel(44, 53, HUMAN_BODY_SKIN, skin);
  const forearmEdge = (50 * width + 44) * 4;
  const handPixel = setPixel(69, 47, HUMAN_BODY_SKIN, hand);
  const outsideTorso = setPixel(23, 58, HUMAN_BODY_SKIN, skin);
  const upperArm = setPixel(26, 39, HUMAN_BODY_SKIN, skin);
  const torso = setPixel(52, 70, HUMAN_BODY_SKIN, skin);
  const oldShirt = setPixel(50, 51, HUMAN_CLOTHES, skin);
  const cheek = setPixel(67, 46, HUMAN_FACE_SKIN, skin);
  const background = setPixel(44, 49, HUMAN_BACKGROUND, [255, 255, 255, 255]);

  const layer = getVisibleArmLayer({ image, human, pose });
  assert.ok(layer);
  assert.equal(layer.width, width);
  assert.equal(layer.height, height);
  const readPixel = (offset) => [...layer.data.slice(offset, offset + 4)];
  assert.deepEqual(readPixel(forearmPixel), skin);
  assert.deepEqual(readPixel(handPixel), hand);
  assert.deepEqual(readPixel(outsideTorso), skin);
  for (const offset of [upperArm, torso, oldShirt, cheek]) {
    assert.deepEqual(readPixel(offset), [0, 0, 0, 0]);
  }

  const torsoLayer = getVisibleArmLayer({ image, human, pose }, { torsoOnly: true });
  assert.ok(torsoLayer);
  assert.deepEqual([...torsoLayer.data.slice(forearmPixel, forearmPixel + 4)], skin);
  assert.deepEqual([...torsoLayer.data.slice(handPixel, handPixel + 4)], hand);
  assert.deepEqual([...torsoLayer.data.slice(outsideTorso, outsideTorso + 4)], [0, 0, 0, 0]);

  const softerLayer = getVisibleArmLayer({ image, human, pose }, { torsoOnly: true, preserveCrossedArmEdges: true });
  assert.ok(softerLayer);
  const readSofterPixel = (offset) => [...softerLayer.data.slice(offset, offset + 4)];
  assert.deepEqual(readSofterPixel(forearmPixel), skin);
  assert.deepEqual(readSofterPixel(forearmEdge).slice(0, 3), skin.slice(0, 3));
  assert.ok(softerLayer.data[forearmEdge + 3] > 0 && softerLayer.data[forearmEdge + 3] < 255);
  assert.ok(softerLayer.data[outsideTorso + 3] > 0);
  for (const offset of [upperArm, torso, oldShirt, cheek, background]) {
    assert.deepEqual(readSofterPixel(offset), [0, 0, 0, 0]);
  }

  assert.equal(getVisibleArmLayer({ image, human, pose: null }), null);
  pose[16].visibility = 0.1;
  pose[20].visibility = 0.1;
  assert.equal(getVisibleArmLayer({ image, human, pose }), null);
});

test("torso-only arm layer leaves a hanging forearm and hand under the new sleeve", () => {
  const width = 100;
  const height = 100;
  const image = { data: new Uint8ClampedArray(width * height * 4), width, height };
  const human = new Uint8Array(width * height);
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  pose[11] = { x: 0.72, y: 0.25, visibility: 1 };
  pose[12] = { x: 0.28, y: 0.25, visibility: 1 };
  pose[14] = { x: 0.3, y: 0.54, visibility: 1 };
  pose[16] = { x: 0.3, y: 0.78, visibility: 1 };
  pose[20] = { x: 0.3, y: 0.81, visibility: 1 };

  // The inner edge of a hanging arm can project into the torso outline.
  for (const y of [65, 81]) {
    const pixel = y * width + 30;
    human[pixel] = HUMAN_BODY_SKIN;
    image.data.set([160, 110, 80, 255], pixel * 4);
  }

  const person = { image, human, pose };
  assert.ok(getVisibleArmLayer(person));
  assert.equal(getVisibleArmLayer(person, { torsoOnly: true }), null);
  assert.equal(getVisibleArmLayer(person, { torsoOnly: true, preserveCrossedArmEdges: true }), null);
});

test("a fitted long sleeve covers its crossed forearm up to the wrist and leaves both hands visible", () => {
  const width = 100;
  const height = 100;
  const image = { data: new Uint8ClampedArray(width * height * 4), width, height };
  const human = new Uint8Array(width * height);
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  // Image-left is determined at the shoulder. Each hand is on the opposite side.
  pose[11] = { x: 0.72, y: 0.26, visibility: 1 };
  pose[13] = { x: 0.81, y: 0.66, visibility: 1 };
  pose[15] = { x: 0.31, y: 0.61, visibility: 1 };
  pose[19] = { x: 0.25, y: 0.61, visibility: 1 };
  pose[12] = { x: 0.28, y: 0.26, visibility: 1 };
  pose[14] = { x: 0.20, y: 0.54, visibility: 1 };
  pose[16] = { x: 0.68, y: 0.51, visibility: 1 };
  pose[20] = { x: 0.74, y: 0.51, visibility: 1 };

  const skinAt = (x, y) => {
    const pixel = y * width + x;
    human[pixel] = HUMAN_BODY_SKIN;
    image.data.set([160, 110, 80, 255], pixel * 4);
    return pixel * 4 + 3;
  };
  const leftForearm = skinAt(42, 53);
  const leftBeforeWrist = skinAt(65, 51);
  const leftHand = skinAt(74, 51);
  const rightForearm = skinAt(57, 64);
  const rightBeforeWrist = skinAt(34, 61);
  const rightHand = skinAt(25, 61);
  const person = { image, human, pose };
  const options = { torsoOnly: true, preserveCrossedArmEdges: true };

  const bare = getVisibleArmLayer(person, options);
  assert.ok([leftForearm, leftBeforeWrist, leftHand, rightForearm, rightBeforeWrist, rightHand]
    .every((pixel) => bare?.data[pixel] > 0));

  const leftCovered = getVisibleArmLayer(person, { ...options, coveredSleeves: { left: true } });
  assert.ok(leftCovered);
  assert.equal(leftCovered.data[leftForearm], 0);
  assert.equal(leftCovered.data[leftBeforeWrist], 0);
  assert.ok(leftCovered.data[leftHand] > 0);
  for (const pixel of [rightForearm, rightBeforeWrist, rightHand]) {
    assert.equal(leftCovered.data[pixel], bare.data[pixel]);
  }

  const bothCovered = getVisibleArmLayer(person, { ...options, coveredSleeves: { left: true, right: true } });
  assert.ok(bothCovered);
  assert.ok([leftHand, rightHand].every((pixel) => bothCovered.data[pixel] > 0));
  assert.ok([leftForearm, leftBeforeWrist, rightForearm, rightBeforeWrist]
    .every((pixel) => bothCovered.data[pixel] === 0));
});

test("shirt cleanup fills the old shirt and sleeves while preserving the rest of the photo", () => {
  const width = 100;
  const height = 120;
  const image = { data: new Uint8ClampedArray(width * height * 4), width, height };
  const human = new Uint8Array(width * height);
  const fashion = new Uint8Array(width * height);
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));

  // Label a small photo so the expected shirt, body and background are known.
  const paint = ([left, top, right, bottom], fashionClass, humanClass, color) => {
    for (let y = top; y <= bottom; y += 1) {
      for (let x = left; x <= right; x += 1) {
        const pixel = y * width + x;
        fashion[pixel] = fashionClass;
        human[pixel] = humanClass;
        image.data.set(color, pixel * 4);
      }
    }
  };
  const shirt = [224, 11, 46, 221];
  const skin = [143, 105, 84, 239];
  paint([0, 0, 99, 119], 0, HUMAN_BACKGROUND, [41, 87, 126, 255]);
  paint([31, 30, 69, 76], 2, HUMAN_CLOTHES, shirt);
  // The visible shirt rises above the pose torso's flat top at the shoulders.
  paint([31, 23, 38, 30], 2, HUMAN_CLOTHES, shirt);
  paint([62, 23, 69, 30], 32, HUMAN_CLOTHES, shirt);
  paint([12, 33, 32, 54], 32, HUMAN_CLOTHES, shirt);
  paint([68, 33, 89, 54], 32, HUMAN_CLOTHES, shirt);
  paint([9, 51, 22, 70], 0, HUMAN_BODY_SKIN, skin);
  paint([78, 54, 91, 73], 0, HUMAN_BODY_SKIN, skin);
  paint([38, 77, 63, 115], 7, HUMAN_CLOTHES, [13, 24, 44, 255]);
  paint([35, 7, 65, 13], 2, HUMAN_HAIR, [38, 27, 19, 255]);
  paint([39, 14, 60, 25], 2, HUMAN_FACE_SKIN, skin);
  paint([35, 27, 59, 36], 2, HUMAN_BODY_SKIN, skin);
  paint([71, 74, 83, 84], 26, HUMAN_CLOTHES, [88, 34, 90, 255]);
  paint([65, 70, 73, 76], 11, HUMAN_CLOTHES, [31, 80, 52, 255]);

  for (const [index, x, y] of [
    [11, 34, 30], [12, 66, 31], [13, 21, 50], [14, 79, 49], [15, 15, 64], [16, 85, 65],
    [23, 38, 78], [24, 62, 78], [25, 40, 100], [26, 60, 100], [27, 40, 117], [28, 62, 117],
  ]) {
    pose[index] = { x: x / width, y: y / height, visibility: 1 };
  }

  const person = { image, human, fashion, pose };
  const result = cleanOriginalShirt(person);
  assert.ok(result);
  assert.equal(result.width, width);
  assert.equal(result.height, height);
  const cleanedPixel = (x, y) => {
    const offset = (y * width + x) * 4;
    return [...result.data.slice(offset, offset + 4)];
  };
  assert.notDeepEqual(cleanedPixel(50, 50), shirt);
  assert.notDeepEqual(cleanedPixel(26, 43), shirt);
  assert.notDeepEqual(cleanedPixel(74, 44), shirt);
  for (const x of [36, 64]) {
    const filled = cleanedPixel(x, 24);
    assert.notDeepEqual(filled, shirt);
    assert.ok(filled[0] > filled[1] && filled[1] > filled[2], "shoulder fill should use the visible skin color");
  }
  assert.deepEqual(cleanedPixel(12, 33), [41, 87, 126, 221]);

  for (let pixel = 0; pixel < human.length; pixel += 1) {
    const offset = pixel * 4;
    assert.equal(result.data[offset + 3], image.data[offset + 3]);
    if (human[pixel] === HUMAN_CLOTHES && (fashion[pixel] === 2 || fashion[pixel] === 32)) continue;
    assert.deepEqual(result.data.slice(offset, offset + 3), image.data.slice(offset, offset + 3));
  }
  assert.equal(cleanOriginalShirt({ ...person, pose: null }), null);
  assert.equal(cleanOriginalShirt({ ...person, fashion: new Uint8Array(width * height).fill(7) }), null);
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

test("expanded landmark JSON keeps the normalized anchors and quality flags", () => {
  const image = { width: 768, height: 1024 };
  const anchors = {
    chestCenter: { x: 0.485, y: 0.281 },
    shoulderLeft: { x: 0.345, y: 0.292 },
    shoulderRight: { x: 0.625, y: 0.27 },
    shoulderEdgeLeft: { x: 0.31, y: 0.2947 },
    shoulderEdgeRight: { x: 0.66, y: 0.2673 },
    hipLeft: { x: 0.4, y: 0.56 },
    hipRight: { x: 0.58, y: 0.55 },
    hipCenter: { x: 0.49, y: 0.555 },
    waistLeft: { x: 0.3747, y: 0.5151 },
    waistRight: { x: 0.6025, y: 0.5127 },
    elbowLeft: { x: 0.3, y: 0.43 },
    elbowRight: { x: 0.67, y: 0.42 },
    wristLeft: { x: 0.31, y: 0.57 },
    wristRight: { x: 0.66, y: 0.56 },
    confidence: 0.98,
    clamped: true,
  };
  assert.deepEqual(parsePersonLandmarkJson({ image, anchors, pixels: { shoulderWidth: 216 }, placement: { width: 216 } }), {
    ...image,
    shoulders: { left: anchors.shoulderLeft, right: anchors.shoulderRight },
    chestCenter: anchors.chestCenter,
    shoulderEdges: { left: anchors.shoulderEdgeLeft, right: anchors.shoulderEdgeRight },
    hips: { left: anchors.hipLeft, right: anchors.hipRight },
    hipCenter: anchors.hipCenter,
    waist: { left: anchors.waistLeft, right: anchors.waistRight },
    elbows: { left: anchors.elbowLeft, right: anchors.elbowRight },
    wrists: { left: anchors.wristLeft, right: anchors.wristRight },
    confidence: 0.98,
    clamped: true,
  });
});

test("expanded landmark JSON keeps crossed wrists with their shoulders and waist edges on their image side", () => {
  const anchors = {
    shoulderLeft: { x: 0.7, y: 0.3 },
    shoulderRight: { x: 0.3, y: 0.26 },
    shoulderEdgeLeft: { x: 0.75, y: 0.3 },
    shoulderEdgeRight: { x: 0.25, y: 0.26 },
    hipLeft: { x: 0.65, y: 0.6 },
    hipRight: null,
    waistLeft: { x: 0.34, y: 0.55 },
    waistRight: { x: 0.66, y: 0.55 },
    elbowLeft: { x: 0.8, y: 0.49 },
    elbowRight: { x: 0.2, y: 0.48 },
    wristLeft: { x: 0.35, y: 0.47 },
    wristRight: { x: 0.65, y: 0.5 },
  };
  const pose = parsePersonLandmarkJson({ image: { width: 768, height: 1024 }, anchors });
  assert.deepEqual(pose.shoulders, { left: anchors.shoulderRight, right: anchors.shoulderLeft });
  assert.deepEqual(pose.shoulderEdges, { left: anchors.shoulderEdgeRight, right: anchors.shoulderEdgeLeft });
  assert.deepEqual(pose.hips, { left: null, right: anchors.hipLeft });
  assert.deepEqual(pose.waist, { left: anchors.waistLeft, right: anchors.waistRight });
  assert.deepEqual(pose.elbows, { left: anchors.elbowRight, right: anchors.elbowLeft });
  assert.deepEqual(pose.wrists, { left: anchors.wristRight, right: anchors.wristLeft });
});

test("expanded landmark JSON drops only unusable optional anchors and still requires shoulders", () => {
  const image = { width: 768, height: 1024 };
  const anchors = {
    shoulderLeft: { x: 0.3, y: 0.3 },
    shoulderRight: { x: 0.7, y: 0.25 },
    chestCenter: { x: 0.5, y: NaN },
    hipCenter: { x: 0.5, y: 1.1 },
    elbowLeft: { x: 0, y: 1 },
    elbowRight: { x: "0.7", y: 0.4 },
    confidence: 1.01,
    clamped: "true",
  };
  const pose = parsePersonLandmarkJson({ image, anchors });
  assert.equal(pose.chestCenter, null);
  assert.equal(pose.hipCenter, null);
  assert.deepEqual(pose.hips, { left: null, right: null });
  assert.deepEqual(pose.elbows, { left: anchors.elbowLeft, right: null });
  assert.deepEqual(pose.wrists, { left: null, right: null });
  assert.equal(pose.confidence, null);
  assert.equal(pose.clamped, false);
  assert.throws(() => parsePersonLandmarkJson({ image, anchors: { ...anchors, shoulderLeft: null } }), /anchors\.shoulderLeft/);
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
