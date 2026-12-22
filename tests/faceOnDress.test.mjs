import test from "node:test";
import assert from "node:assert/strict";
import { bodyMeasurements, fitModelToWearer, hasBody, hasPerson, headMask, headOnGarment, headOnHeadlessModel, replaceModelHead } from "../src/lib/faceOnDress.ts";

// A 100 x 100 photo of a person: hair rows 5-14, face rows 15-34 (x 40-59), neck skin rows 35-44 (x 45-54),
// shoulders at row 45, clothes from row 45 down (x 20-79), skin of the arms beside them; the rest background
function person({ face = [200, 150, 120], hair = [20, 20, 20], clothes = [0, 0, 200], skin = face, background = [240, 240, 240] } = {}) {
  const width = 100, height = 100;
  const human = new Uint8Array(width * height);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let kind = 0, colour = background;
      if (y >= 5 && y < 15 && x >= 38 && x < 62) { kind = 1; colour = hair; }
      else if (y >= 15 && y < 35 && x >= 40 && x < 60) { kind = 3; colour = face; }
      else if (y >= 35 && y < 45 && x >= 45 && x < 55) { kind = 2; colour = skin; }
      else if (y >= 45 && x >= 20 && x < 80) { kind = 4; colour = clothes; }
      else if (y >= 45 && ((x >= 12 && x < 20) || (x >= 80 && x < 88))) { kind = 2; colour = skin; }
      human[y * width + x] = kind;
      data.set([...colour, 255], (y * width + x) * 4);
    }
  }
  const pose = [];
  pose[2] = { x: 0.45, y: 0.22 }; pose[5] = { x: 0.55, y: 0.22 };
  pose[11] = { x: 0.3, y: 0.45 }; pose[12] = { x: 0.7, y: 0.45 };
  return { image: { width, height, data }, parse: { width, height, human, pose } };
}
// (The wearer's skin tone, within a few levels: the face's 140,90,60, a little darker on the body)
const assertSkin = (image, x, y) => {
  const [r, g, b] = colour(image, x, y);
  assert.ok(Math.abs(r - 140) <= 10 && Math.abs(g - 90) <= 10 && Math.abs(b - 60) <= 10, `${r},${g},${b}`);
};
const colour = (image, x, y) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];

test("the head is the hair, the face and the neck down to the shoulders, not the body or the arms", () => {
  const { parse } = person();
  const head = headMask(parse);
  assert.equal(head[10 * 100 + 50], 1);
  assert.equal(head[25 * 100 + 50], 1);
  assert.equal(head[40 * 100 + 50], 1);
  assert.equal(head[60 * 100 + 15], 0);
  assert.equal(head[60 * 100 + 50], 0);
  assert.ok(hasPerson(parse));
});

test("a model's head is replaced by the wearer's, the model's skin given the wearer's tone, the garment kept", () => {
  const model = person({ face: [180, 130, 100], hair: [150, 100, 40], clothes: [200, 0, 0] });
  const user = person({ face: [150, 100, 75], hair: [10, 10, 10], clothes: [0, 120, 0] });
  const out = replaceModelHead(model.image, model.parse, user.image, user.parse);
  // The wearer's face and hair where the model's were (the same place: the same eyes)
  assert.deepEqual(colour(out, 50, 25), [150, 100, 75]);
  assert.deepEqual(colour(out, 50, 10), [10, 10, 10]);
  // The model's garment as it was; their arms in the wearer's tone
  assert.deepEqual(colour(out, 50, 70), [200, 0, 0]);
  assert.deepEqual(colour(out, 15, 70), [150, 100, 75]);
});

test("with no one in the garment's photo, the wearer's head goes above its neckline, its neck into it", () => {
  const user = person({ face: [140, 90, 60] });
  // A garment cut-out, 60 wide at its top (x 20-79), rows 10-89, blue; transparent around it
  const garment = { width: 100, height: 100, data: new Uint8ClampedArray(100 * 100 * 4) };
  for (let y = 10; y < 90; y++) for (let x = 20; x < 80; x++) garment.data.set([0, 0, 255, 255], (y * 100 + x) * 4);
  const out = headOnGarment(garment, user.image, user.parse);
  assert.ok(out.height >= 100);
  const above = out.height - 100;
  // The garment as it was, moved down to make room; the face above it
  assert.deepEqual(colour(out, 50, above + 50), [0, 0, 255]);
  let faces = 0;
  for (let y = 0; y < above + 10; y++) for (let x = 0; x < 100; x++) if (colour(out, x, y).join() === "140,90,60") faces++;
  assert.ok(faces > 50, `${faces}`);
});

test("a model's long hair, taken for the garment over it, is taken away too", () => {
  const model = person({ face: [180, 130, 100], hair: [30, 20, 15], clothes: [200, 0, 0] });
  const user = person({ face: [150, 100, 75], hair: [10, 10, 10] });
  // Hair hanging down from the head over the garment, x 58-63, rows 10-70, its colour, but parsed as clothes
  for (let y = 10; y < 70; y++) for (let x = 60; x < 66; x++) {
    model.parse.human[y * 100 + x] = 4;
    model.image.data.set([30, 20, 15, 255], (y * 100 + x) * 4);
  }
  const out = replaceModelHead(model.image, model.parse, user.image, user.parse);
  // Over the garment it's the garment's colour again
  assert.deepEqual(colour(out, 64, 60), [200, 0, 0]);
});

test("on a garment with a neck opening, the wearer's shoulders go down into it and their skin fills it", () => {
  const user = person({ face: [140, 90, 60] });
  // A 100 x 100 garment, blue, with a see-through neck opening x 40-59 down to row 20
  const garment = { width: 100, height: 100, data: new Uint8ClampedArray(100 * 100 * 4) };
  for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) {
    if (y < 20 && x >= 40 && x < 60) continue;
    garment.data.set([0, 0, 255, 255], (y * 100 + x) * 4);
  }
  const out = headOnGarment(garment, user.image, user.parse);
  const above = out.height - 100;
  // Down near the opening's bottom it's the wearer's skin, not white
  assertSkin(out, 50, above + 16);
  assert.deepEqual(colour(out, 20, above + 10), [0, 0, 255]);
});

test("a cut-out in the garment's torso shows the wearer's skin; the air beside its sleeves doesn't", () => {
  const user = person({ face: [140, 90, 60] });
  // A 100 x 100 garment, blue, with a see-through cut-out x 45-54, rows 50-59; nothing beside it below row 70
  const garment = { width: 100, height: 100, data: new Uint8ClampedArray(100 * 100 * 4) };
  for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) {
    if (y >= 50 && y < 60 && x >= 45 && x < 55) continue;
    if (y >= 70 && (x < 15 || x >= 85)) continue;
    garment.data.set([0, 0, 255, 255], (y * 100 + x) * 4);
  }
  const out = headOnGarment(garment, user.image, user.parse);
  const above = out.height - 100;
  assertSkin(out, 50, above + 55);
  assert.deepEqual(colour(out, 5, above + 80), [255, 255, 255]);
});

test("a model with their face cropped off gets the wearer's head on their shoulders, the photo made taller for it", () => {
  const model = person({ clothes: [200, 0, 0] }), user = person({ face: [150, 100, 75], hair: [10, 10, 10] });
  // The model's head cropped off: their photo starts at their neck (rows 0-24 of it gone)
  const crop = 25, height = 100 - crop;
  const cut = { width: 100, height, data: model.image.data.slice(crop * 400) };
  const parse = { width: 100, height, human: model.parse.human.slice(crop * 100), pose: [] };
  parse.pose[11] = { x: 0.3, y: (45 - crop) / height }; parse.pose[12] = { x: 0.7, y: (45 - crop) / height };
  for (let i = 0; i < parse.human.length; i++) if (parse.human[i] === 3 || parse.human[i] === 1) parse.human[i] = 0;
  assert.ok(!hasPerson(parse) && hasBody(parse));
  const out = headOnHeadlessModel(cut, parse, user.image, user.parse);
  const pad = out.height - height;
  assert.ok(pad > 0);
  // The garment where it was, moved down by the room added; the wearer's face above it
  assert.deepEqual(colour(out, 50, pad + 40), [200, 0, 0]);
  assert.deepEqual(colour(out, 50, pad + (25 - crop)), [150, 100, 75]);
});

test("with the wearer's body in their photo, all of them goes under a garment on its own: arms bare, their bottoms kept", () => {
  const user = person({ face: [140, 90, 60], clothes: [0, 0, 120] });
  user.parse.pose[23] = { x: 0.4, y: 0.75 }; user.parse.pose[24] = { x: 0.6, y: 0.75 };
  // A sleeveless blue top, 100 x 50, its shoulders the full width
  const garment = { width: 100, height: 50, data: new Uint8ClampedArray(100 * 50 * 4) };
  for (let y = 0; y < 50; y++) for (let x = 0; x < 100; x++) garment.data.set([0, 0, 255, 255], (y * 100 + x) * 4);
  const out = headOnGarment(garment, user.image, user.parse);
  const find = (rgb) => { for (let i = 0; i < out.width * out.height; i++) if (colour(out, i % out.width, Math.floor(i / out.width)).join() === rgb.join()) return Math.floor(i / out.width); return -1; };
  // Taller than the garment and its head: their legs below it, in their own trousers; their face above
  assert.ok(find([0, 0, 120]) > 0, "their own bottoms");
  assert.ok(find([140, 90, 60]) >= 0, "their skin");
});

test("the wearer's bust, waist and hips are measured across their body in their photo", () => {
  // An hourglass, 200 x 200: shoulders at row 40, hips at row 140; half as wide as 40 at the bust (row 70), 25 at the
  // waist (row 105), 45 at the hips (row 140), blending between
  const width = 200, height = 200, human = new Uint8Array(width * height);
  const half = (y) => y < 70 ? 40 : y < 105 ? 40 - (15 * (y - 70)) / 35 : y < 140 ? 25 + (20 * (y - 105)) / 35 : 45;
  for (let y = 40; y < 190; y++) for (let x = Math.round(100 - half(y)); x <= Math.round(100 + half(y)); x++) human[y * width + x] = 4;
  const pose = [];
  pose[11] = { x: 0.3, y: 0.2 }; pose[12] = { x: 0.7, y: 0.2 }; pose[23] = { x: 0.375, y: 0.7 }; pose[24] = { x: 0.625, y: 0.7 };
  const sizes = bodyMeasurements({ width, height, human, pose });
  assert.ok(Math.abs(sizes.bust.width - 81) <= 2, `bust ${sizes.bust.width}`);
  assert.ok(Math.abs(sizes.waist.width - 51) <= 2 && Math.abs(sizes.waist.y - 105) <= 2, `waist ${sizes.waist.width} at ${sizes.waist.y}`);
  assert.ok(Math.abs(sizes.hips.width - 91) <= 2, `hips ${sizes.hips.width}`);
});

test("a garment is made the wearer's size: narrower at a narrow waist, its shoulders as they were", () => {
  const user = person({ face: [140, 90, 60], clothes: [0, 0, 120] });
  user.parse.pose[23] = { x: 0.4, y: 0.75 }; user.parse.pose[24] = { x: 0.6, y: 0.75 };
  // (A narrow waist: rows 58-64 only 40 wide, nothing beside it)
  for (let y = 58; y <= 64; y++) for (let x = 0; x < 100; x++) if (x < 30 || x > 69) { user.parse.human[y * 100 + x] = 0; user.image.data.set([240, 240, 240, 255], (y * 100 + x) * 4); }
  // A straight blue top, 100 x 50: as wide all the way down
  const garment = { width: 100, height: 50, data: new Uint8ClampedArray(100 * 50 * 4) };
  for (let y = 0; y < 50; y++) for (let x = 0; x < 100; x++) garment.data.set([0, 0, 255, 255], (y * 100 + x) * 4);
  const out = headOnGarment(garment, user.image, user.parse);
  // (Its rows' widths, in its own blue)
  const widths = [];
  for (let y = 0; y < out.height; y++) {
    let n = 0;
    for (let x = 0; x < out.width; x++) { const [r, g, b] = colour(out, x, y); if (b > 230 && r < 40 && g < 40) n++; }
    if (n) widths.push(n);
  }
  assert.ok(widths.length > 10, "the garment is there");
  // (Its top as wide as the garment, 100; at the waist well narrower; at their wider hips, wider)
  const narrowest = Math.min(...widths.slice(1, -1));
  assert.ok(Math.abs(widths[1] - 100) <= 2, `its top ${widths[1]}, as wide as it was`);
  assert.ok(narrowest < Math.max(...widths) * 0.9, `narrowest ${narrowest}: taken in at the waist`);
  assert.ok(Math.max(...widths) > 100, "let out where they're wider");
});

test("a model in the garment's photo is made the wearer's figure: narrower where the wearer is, the background filled", () => {
  // (Two people, 200 x 200, shoulders at row 40 (x 60-140), hips at row 140: the model 80 wide down their body, the
  // wearer 50)
  const make = (half) => {
    const width = 200, height = 200, human = new Uint8Array(width * height), data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      // (Their faces the same size: rows 10-34, 21 wide)
      const on = y >= 40 && y < 190 && Math.abs(x - 100) <= half, face = y >= 10 && y < 35 && Math.abs(x - 100) <= 10;
      human[y * width + x] = on ? 4 : face ? 3 : 0;
      data.set(on ? [0, 0, 200, 255] : face ? [200, 150, 120, 255] : [240, 240, 240, 255], (y * width + x) * 4);
    }
    const pose = [];
    pose[11] = { x: 0.3, y: 0.2 }; pose[12] = { x: 0.7, y: 0.2 }; pose[23] = { x: 0.4, y: 0.7 }; pose[24] = { x: 0.6, y: 0.7 };
    return { image: { width, height, data }, parse: { width, height, human, pose } };
  };
  const model = make(40), wearer = make(25);
  const fitted = fitModelToWearer(model.image, model.parse, wearer.parse);
  assert.ok(fitted, "fitted");
  const across = (y) => { let n = 0; for (let x = 0; x < 200; x++) if (fitted.parse.human[y * 200 + x]) n++; return n; };
  // (The wearer 50 wide to their 80, for the same face: made exactly as wide as the wearer, all down them)
  assert.ok(Math.abs(across(100) - 51) <= 3, `at the waist ${across(100)}`);
  assert.ok(Math.abs(across(160) - 51) <= 3, `below the hips ${across(160)}`);
  // (Their face as it was; where the model was, beside them now, the background)
  assert.equal(across(20), 21, "the face");
  assert.deepEqual(colour(fitted.image, 65, 160), [240, 240, 240]);
});

test("a wearer's photo cut off above their hips still fits the model: what it shows measured, the rest guessed from it", () => {
  // (As above: the model 80 wide, the wearer 50; but the wearer's photo only 110 high, their hips not in it)
  const make = (half, height) => {
    const width = 200, human = new Uint8Array(width * height), data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const on = y >= 40 && y < 190 && Math.abs(x - 100) <= half, face = y >= 10 && y < 35 && Math.abs(x - 100) <= 10;
      human[y * width + x] = on ? 4 : face ? 3 : 0;
      data.set(on ? [0, 0, 200, 255] : face ? [200, 150, 120, 255] : [240, 240, 240, 255], (y * width + x) * 4);
    }
    const pose = [];
    pose[11] = { x: 0.3, y: 40 / height }; pose[12] = { x: 0.7, y: 40 / height };
    if (height > 150) { pose[23] = { x: 0.4, y: 140 / height }; pose[24] = { x: 0.6, y: 140 / height }; }
    return { image: { width, height, data }, parse: { width, height, human, pose } };
  };
  const model = make(40, 200), wearer = make(25, 110);
  const fitted = fitModelToWearer(model.image, model.parse, wearer.parse);
  assert.ok(fitted, "fitted, though their hips aren't in their photo");
  const across = (y) => { let n = 0; for (let x = 0; x < 200; x++) if (fitted.parse.human[y * 200 + x]) n++; return n; };
  // (Narrower where it was measured, and below it, as there)
  assert.ok(across(80) < 70, `at the bust ${across(80)}`);
  assert.ok(across(160) < 70, `below, guessed ${across(160)}`);
});
