import assert from "node:assert/strict";
import test from "node:test";
import { displacementAt, photoBackground, warpPixels } from "../src/lib/freeformWarp.ts";

test("a dragged dot carries the pixels at it all the way, less further out, and none far away", () => {
  const dots = [{ id: "a", ox: 50, oy: 50, x: 60, y: 50 }];
  // (The pixel that was under the dot is where it was dragged)
  const at = displacementAt(dots, 60, 50, 10);
  assert.ok(Math.abs(at.dx - 10) < 0.01 && Math.abs(at.dy) < 0.01);
  const near = displacementAt(dots, 70, 50, 10).dx;
  assert.ok(near > 0.5 && near < 10);
  assert.ok(displacementAt(dots, 120, 50, 10).dx < 0.01);
});

test("a dot that wasn't moved holds the pixels round it, damping a dragged dot's pull there", () => {
  const dragged = { id: "a", ox: 50, oy: 50, x: 60, y: 50 };
  const held = { id: "b", ox: 75, oy: 50, x: 75, y: 50 };
  const alone = displacementAt([dragged], 75, 50, 10).dx;
  assert.ok(displacementAt([dragged, held], 75, 50, 10).dx < alone);
});

test("the picture is reshaped by sampling where each pixel came from; with no dot moved it's unchanged", () => {
  // 20 x 1: opaque red on the left half, clear on the right
  const base = { width: 20, height: 1, data: new Uint8ClampedArray(80) };
  for (let x = 0; x < 10; x++) base.data.set([255, 0, 0, 255], x * 4);
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  assert.deepEqual(warpPixels(base, [{ id: "a", ox: 9, oy: 0, x: 9, y: 0 }], 1, 20).data, base.data);
  // The edge dragged 4 to the right: red now reaches further
  const out = warpPixels(base, [{ id: "a", ox: 9, oy: 0, x: 13, y: 0 }], 1, 20);
  assert.equal(out.data[12 * 4 + 3] > 200, true);
  assert.equal(base.data[12 * 4 + 3], 0);
});

test("a long smooth drag doesn't fold the picture back: along the drag, pixels come from further on in order", () => {
  const dot = { id: "a", ox: 0, oy: 0, x: 100, y: 0 };
  let last = -Infinity;
  for (let p = -50; p <= 200; p++) {
    const from = p - displacementAt([dot], p, 0, 10).dx;
    assert.ok(from > last, `pixel ${p} comes from ${from}, not after ${last}`);
    last = from;
  }
  assert.ok(Math.abs(displacementAt([dot], 100, 0, 10).dx - 100) < 0.01);
});

test("a smooth drag takes the pixel under the dot to where it's let go, and those beside it part of the way", () => {
  const dot = { id: "a", ox: 50, oy: 50, x: 80, y: 50 };
  const fromAt = (px, py) => { const d = displacementAt([dot], px, py, 10); return [px - d.dx, py - d.dy]; };
  const [ax, ay] = fromAt(80, 50);
  assert.ok(Math.abs(ax - 50) < 0.01 && Math.abs(ay - 50) < 0.01);
  // A pixel 8 above A went the same way, less far: it's found above B and behind it, still beside it
  const d = displacementAt([dot], 50, 42, 10);
  const moved = { x: 50 + 0, y: 42 };
  let best = null;
  for (let px = 40; px <= 90; px += 0.25) {
    const [fx, fy] = fromAt(px, 42);
    if (Math.abs(fx - moved.x) < 0.2 && Math.abs(fy - moved.y) < 0.2) best = px;
  }
  assert.ok(best !== null && best > 50 && best < 80, `went to ${best}`);
  void d;
});

test("a dot left where it was holds the pixel under it exactly, however far another is dragged", () => {
  const dragged = { id: "a", ox: 0, oy: 0, x: -150, y: 20 };
  const held = { id: "b", ox: 80, oy: 10, x: 80, y: 10 };
  const d = displacementAt([dragged, held], 80, 10, 25);
  assert.ok(Math.abs(d.dx) < 0.01 && Math.abs(d.dy) < 0.01);
});

test("a dot dragged out between two others fills from its old edge to B with the picture mirrored across it", () => {
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  // 40 x 40: the bottom half solid blue, the top half clear; dots on its top edge
  const base = new ImageData(40, 40);
  for (let i = 20 * 40; i < 40 * 40; i++) base.data.set([0, 0, 255, 255], i * 4);
  // (A cut-out, not a whole photo: a notch out of its bottom corner)
  for (let y = 34; y < 40; y++) for (let x = 0; x < 3; x++) base.data[(y * 40 + x) * 4 + 3] = 0;
  const l = { id: "l", ox: 5, oy: 20, x: 5, y: 20 };
  const r = { id: "r", ox: 35, oy: 20, x: 35, y: 20 };
  const a = { id: "a", ox: 20, oy: 20, x: 20, y: 6 };
  const out = warpPixels(base, [l, a, r], 1, 40);
  const px = (x, y) => [...out.data.slice((y * 40 + x) * 4, (y * 40 + x) * 4 + 4)];
  assert.deepEqual(px(20, 8), [0, 0, 255, 255]);
  assert.deepEqual(px(15, 16), [0, 0, 255, 255]);
  // Outside the new edge, and beyond the side dots, still clear; the rest as it was
  assert.equal(px(8, 8)[3], 0);
  assert.equal(px(2, 18)[3], 0);
  assert.deepEqual(px(20, 30), [0, 0, 255, 255]);
  // A pattern carries on: a red row 3 below the edge shows 3 above it
  const striped = new ImageData(40, 40);
  striped.data.set(base.data);
  for (let x = 0; x < 40; x++) striped.data.set([255, 0, 0, 255], (23 * 40 + x) * 4);
  const mirrored = warpPixels(striped, [l, a, r], 1, 40);
  assert.deepEqual([...mirrored.data.slice((16 * 40 + 20) * 4, (16 * 40 + 20) * 4 + 4)], [255, 0, 0, 255]);
  assert.deepEqual([...mirrored.data.slice((14 * 40 + 20) * 4, (14 * 40 + 20) * 4 + 4)], [0, 0, 255, 255]);
  // Dragged into it instead: what's between is painted white
  const cut = warpPixels(base, [l, { ...a, y: 32 }, r], 1, 40);
  assert.deepEqual([...cut.data.slice((28 * 40 + 20) * 4, (28 * 40 + 20) * 4 + 4)], [255, 255, 255, 255]);
  assert.equal(cut.data[(36 * 40 + 20) * 4 + 3], 255);
  // The same with the dots put a little inside the edge (a neckline): pulled down, it's a V
  const lIn = { ...l, oy: 23, y: 23 }, rIn = { ...r, oy: 23, y: 23 };
  const v = warpPixels(base, [lIn, { ...a, oy: 23, y: 36 }, rIn], 1, 40);
  assert.deepEqual([...v.data.slice((30 * 40 + 20) * 4, (30 * 40 + 20) * 4 + 4)], [255, 255, 255, 255]);
  assert.equal(v.data[(30 * 40 + 8) * 4 + 3], 255);
  // (and no strip is left between the dots and the edge, while it's still there beyond them)
  assert.deepEqual([...v.data.slice((21 * 40 + 20) * 4, (21 * 40 + 20) * 4 + 4)], [255, 255, 255, 255]);
  assert.deepEqual([...v.data.slice((21 * 40 + 2) * 4, (21 * 40 + 2) * 4 + 4)], [0, 0, 255, 255]);
});

test("an uncut photo's background counts as outside: pulling a neckline's middle down on one paints a white V", () => {
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  // 40 x 40 photo: light grey background all round, a dark garment from row 12 down between columns 6 and 34
  const photo = new ImageData(40, 40);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    photo.data.set(y >= 12 && x >= 6 && x < 34 ? [20, 20, 20, 255] : [240, 240, 240, 255], (y * 40 + x) * 4);
  }
  assert.deepEqual(photoBackground(photo), [240, 240, 240]);
  const l = { id: "l", ox: 12, oy: 14, x: 12, y: 14 };
  const r = { id: "r", ox: 28, oy: 14, x: 28, y: 14 };
  const a = { id: "a", ox: 20, oy: 14, x: 20, y: 30 };
  const out = warpPixels(photo, [l, a, r], 1, 40);
  const px = (x, y) => [...out.data.slice((y * 40 + x) * 4, (y * 40 + x) * 4 + 4)];
  assert.deepEqual(px(20, 24), [255, 255, 255, 255]);
  assert.deepEqual(px(20, 13), [255, 255, 255, 255]);
  assert.deepEqual(px(8, 24), [20, 20, 20, 255]);
  // A cut-out (clear all round, uneven edges) has no photo background
  const cut = new ImageData(40, 40);
  for (let y = 10; y < 40; y++) for (let x = 20 - (y >> 1); x < 20 + (y >> 1); x++) cut.data.set([240, 240, 240, 255], (y * 40 + x) * 4);
  assert.equal(photoBackground(cut), null);
});

test("on sheer fabric with clear gaps, dragging out still fills: the emptier side over a stretch is outside", () => {
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  // 100 x 100: blue fabric on the right from column 50, with a clear one-pixel gap every 4 columns; clear on the left
  const sheer = new ImageData(100, 100);
  for (let y = 0; y < 100; y++) for (let x = 50; x < 100; x++) {
    if ((x - 51) % 4 !== 0) sheer.data.set([20, 40, 200, 255], (y * 100 + x) * 4);
  }
  // Dots just inside the fabric's left edge, the next pixel in a gap; the middle one dragged out to the left
  const l = { id: "l", ox: 54, oy: 35, x: 54, y: 35 };
  const r = { id: "r", ox: 54, oy: 65, x: 54, y: 65 };
  const a = { id: "a", ox: 54, oy: 50, x: 34, y: 50 };
  const out = warpPixels(sheer, [l, a, r], 1, 100);
  const px = (x, y) => [...out.data.slice((y * 100 + x) * 4, (y * 100 + x) * 4 + 4)];
  assert.notDeepEqual(px(42, 50), [255, 255, 255, 255]);
  assert.equal(px(42, 50)[2], 200);
});

test("a dot put a little inside an edge, between two just outside it, dragged out fills with the fabric", () => {
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  // 60 x 60: blue from column 30 rightward, clear on the left
  const pic = new ImageData(60, 60);
  for (let y = 0; y < 60; y++) for (let x = 30; x < 60; x++) pic.data.set([20, 40, 200, 255], (y * 60 + x) * 4);
  // (A cut-out, not a whole photo: a notch out of its bottom corner)
  for (let y = 54; y < 60; y++) for (let x = 54; x < 60; x++) pic.data[(y * 60 + x) * 4 + 3] = 0;
  const l = { id: "l", ox: 26, oy: 20, x: 26, y: 20 };
  const r = { id: "r", ox: 26, oy: 40, x: 26, y: 40 };
  const a = { id: "a", ox: 36, oy: 30, x: 20, y: 30 };
  const out = warpPixels(pic, [l, a, r], 1, 60);
  const px = (x, y) => [...out.data.slice((y * 60 + x) * 4, (y * 60 + x) * 4 + 4)];
  // The gap between the edge and the dots, and out to B, is blue now; outside the new edge it's still clear
  assert.equal(px(28, 30)[2], 200);
  assert.equal(px(23, 30)[2], 200);
  assert.equal(px(20, 22)[3], 0);
});

test("dragged out, a bite out of the edge where the dots are is filled up to the fabric too", () => {
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  // 60 x 60: blue from column 30 rightward, with a clear bite at rows 31-38, columns 30-41
  const pic = new ImageData(60, 60);
  for (let y = 0; y < 60; y++) for (let x = 30; x < 60; x++) {
    if (!(y >= 31 && y <= 38 && x <= 41)) pic.data.set([20, 40, 200, 255], (y * 60 + x) * 4);
  }
  const l = { id: "l", ox: 26, oy: 20, x: 26, y: 20 };
  const r = { id: "r", ox: 26, oy: 40, x: 26, y: 40 };
  const a = { id: "a", ox: 34, oy: 28, x: 20, y: 30 };
  const out = warpPixels(pic, [l, a, r], 1, 60);
  // (The bite where the dots are; beyond what they enclose, it stays as it was)
  assert.equal(out.data[(35 * 60 + 30) * 4 + 2], 200);
  assert.equal(out.data[(35 * 60 + 30) * 4 + 3], 255);
  assert.equal(out.data[(35 * 60 + 40) * 4 + 3], 0);
});

test("a dot dragged along the edge between two others: the outline goes through the three dots", () => {
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  // 70 x 70: a blue square, columns and rows 20-49; dots down its left edge, the middle one dragged up and out
  const sq = new ImageData(70, 70);
  for (let y = 20; y < 50; y++) for (let x = 20; x < 50; x++) sq.data.set([20, 40, 200, 255], (y * 70 + x) * 4);
  const l = { id: "l", ox: 20, oy: 22, x: 20, y: 22 };
  const r = { id: "r", ox: 20, oy: 48, x: 20, y: 48 };
  const a = { id: "a", ox: 20, oy: 35, x: 10, y: 26 };
  const out = warpPixels(sq, [l, a, r], 1, 70);
  const px = (x, y) => [...out.data.slice((y * 70 + x) * 4, (y * 70 + x) * 4 + 4)];
  // Inside the new outline, by B: filled blue; the rest of the square as it was; nothing beyond the side dots
  assert.equal(px(14, 28)[2], 200);
  assert.deepEqual(px(35, 35), [20, 40, 200, 255]);
  assert.equal(px(10, 52)[3], 0);
  assert.equal(px(10, 18)[3], 0);
  // Dragged in instead: the square outside the new outline goes white, inside it stays
  const v = warpPixels(sq, [l, { ...a, x: 32, y: 35 }, r], 1, 70);
  assert.deepEqual([...v.data.slice((35 * 70 + 24) * 4, (35 * 70 + 24) * 4 + 4)], [255, 255, 255, 255]);
  assert.deepEqual([...v.data.slice((35 * 70 + 40) * 4, (35 * 70 + 40) * 4 + 4)], [20, 40, 200, 255]);
});

test("a dot from further off dragged up between two: a gap in the picture away from the dots isn't filled", () => {
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  // 80 x 80: blue from row 10 down, with a clear gap at rows 50-70, columns 10-25 (beside a waist, say)
  const pic = new ImageData(80, 80);
  for (let y = 10; y < 80; y++) for (let x = 0; x < 80; x++) {
    if (!(y >= 50 && y <= 70 && x >= 10 && x <= 25)) pic.data.set([200, 170, 140, 255], (y * 80 + x) * 4);
  }
  const l = { id: "l", ox: 20, oy: 10, x: 20, y: 10 };
  const r = { id: "r", ox: 40, oy: 10, x: 40, y: 10 };
  const a = { id: "a", ox: 20, oy: 40, x: 30, y: 10 };
  const out = warpPixels(pic, [l, a, r], 1, 80);
  assert.equal(out.data[(60 * 80 + 17) * 4 + 3], 0);
});

test("in a whole photo on a busy background, the garment's side faces the middle: dragged out it covers the street", () => {
  globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
  // 60 x 60 photo: a busy beige-grey street, a blue dress in the middle, columns 20-39
  const photo = new ImageData(60, 60);
  for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) {
    const n = (x * 37 + y * 91) % 150;
    photo.data.set(x >= 20 && x < 40 ? [25, 45, 190, 255] : [100 + n, 90 + n, 60 + (n >> 1), 255], (y * 60 + x) * 4);
  }
  // Dots down the dress's left edge, the middle one dragged out to the left
  const l = { id: "l", ox: 21, oy: 20, x: 21, y: 20 };
  const r = { id: "r", ox: 21, oy: 40, x: 21, y: 40 };
  const a = { id: "a", ox: 21, oy: 30, x: 8, y: 30 };
  const out = warpPixels(photo, [l, a, r], 1, 60);
  const px = (x, y) => [...out.data.slice((y * 60 + x) * 4, (y * 60 + x) * 4 + 4)];
  assert.deepEqual(px(14, 30), [25, 45, 190, 255]);
  // The street beyond the new edge, and the dress, as they were
  assert.deepEqual(px(4, 30), [...photo.data.slice((30 * 60 + 4) * 4, (30 * 60 + 4) * 4 + 4)]);
  assert.deepEqual(px(30, 30), [25, 45, 190, 255]);
  // Dragged in: between the old and new edge goes white
  const v = warpPixels(photo, [l, { ...a, x: 32 }, r], 1, 60);
  assert.deepEqual([...v.data.slice((30 * 60 + 26) * 4, (30 * 60 + 26) * 4 + 4)], [255, 255, 255, 255]);
});
