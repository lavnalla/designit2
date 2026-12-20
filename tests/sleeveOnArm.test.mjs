import test from "node:test";
import assert from "node:assert/strict";
import { mirrored, paintSleeveAlongArm, sleevePiece } from "../src/lib/sleeveOnArm.ts";

const pixels = (width, height, fill = [0, 0, 0, 0]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(fill, i);
  return { width, height, data };
};
const at = (image, x, y) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];

test("a garment's arm part on one side is cut out as it is, its shape kept", () => {
  // A 20 x 20 garment: blue fabric; its left sleeve, x 2 to 5, rows 2 to 15, marked red, with a hole at (3, 8)
  const garment = pixels(20, 20, [0, 0, 255, 255]);
  const mask = pixels(20, 20, [0, 255, 0, 255]);
  for (let y = 2; y < 16; y++) for (let x = 2; x < 6; x++) mask.data.set([255, 0, 0, 255], (y * 20 + x) * 4);
  garment.data.set([0, 0, 0, 0], (8 * 20 + 3) * 4);
  const piece = sleevePiece(garment, mask, "left", 10);
  assert.equal(piece.width, 4);
  assert.equal(piece.height, 14);
  assert.deepEqual(at(piece, 0, 0), [0, 0, 255, 255]);
  // (Its seam, its top's middle, where it is in the garment)
  assert.deepEqual(piece.seam, { x: 4, y: 2 });
  // (The hole kept)
  assert.equal(at(piece, 1, 6)[3], 0);
  assert.equal(sleevePiece(garment, mask, "right", 10), null);
});

test("the sleeve is laid along the arm at the garment's size: a short sleeve stays short", () => {
  // A sleeve 6 wide and 10 long, red, hanging from its top's middle
  const piece = { ...pixels(6, 10, [255, 0, 0, 255]), start: { x: 3, y: 0 }, end: { x: 3, y: 9 } };
  const out = pixels(100, 100);
  // An arm hanging straight down from (50, 20), its wrist at (50, 80); the garment drawn at twice its size
  const painted = paintSleeveAlongArm(out, { shoulder: { x: 50, y: 20 }, elbow: { x: 50, y: 50 }, wrist: { x: 50, y: 80 } }, piece, 2);
  assert.ok(painted > 0);
  assert.deepEqual(at(out, 50, 30), [255, 0, 0, 255]);
  assert.deepEqual(at(out, 45, 30), [255, 0, 0, 255]);
  // 10 long at twice the size: down to about row 38, not to the wrist; 6 wide: not past 6 either side
  assert.equal(at(out, 50, 45)[3], 0);
  assert.equal(at(out, 58, 30)[3], 0);
});

test("the sleeve follows the arm's bend at the elbow", () => {
  const piece = { ...pixels(4, 30, [0, 0, 255, 255]), start: { x: 2, y: 0 }, end: { x: 2, y: 29 } };
  const out = pixels(100, 100);
  // Down to the elbow at (30, 50), then across to the wrist at (60, 50)
  paintSleeveAlongArm(out, { shoulder: { x: 30, y: 20 }, elbow: { x: 30, y: 50 }, wrist: { x: 60, y: 50 } }, piece, 2);
  assert.deepEqual(at(out, 30, 35), [0, 0, 255, 255]);
  assert.deepEqual(at(out, 50, 50), [0, 0, 255, 255]);
});

test("one side's sleeve flipped left to right for the other arm", () => {
  const piece = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]), start: { x: 0, y: 0 }, end: { x: 0, y: 1 } };
  const flipped = mirrored(piece);
  assert.deepEqual([...flipped.data], [0, 0, 255, 255, 255, 0, 0, 255]);
  assert.deepEqual(flipped.start, { x: 1, y: 0 });
  assert.equal(flipped.seam, null);
});
