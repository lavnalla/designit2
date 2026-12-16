import assert from "node:assert/strict";
import test from "node:test";
import { fillFromMirror, findMirrorAxis } from "../src/lib/garmentSymmetry.ts";

// A w x h garment from rows of "#" (garment) and "." (background)
function garment(rows) {
  const height = rows.length, width = rows[0].length;
  const data = new Uint8ClampedArray(width * height * 4);
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== "#") return;
    data.set([x * 10, y * 10, 7, 255], (y * width + x) * 4);
  }));
  return { width, height, data };
}
const rowsOf = ({ width, height, data }) =>
  Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => (data[(y * width + x) * 4 + 3] >= 128 ? "#" : ".")).join(""));

test("a shoulder and sleeve hidden on one side are filled in from the other, mirrored", () => {
  const g = garment([
    "....######..",
    "....########",
    "..#########.",
    "..########..",
    "..########..",
    "..########..",
    "..########..",
    "..########..",
  ]);
  assert.equal(findMirrorAxis(g), 5.5);
  assert.ok(fillFromMirror(g) > 0);
  assert.deepEqual(rowsOf(g).slice(0, 4), ["..########..", "############", "..########..", "..########.."].map((r, i) => (i === 2 ? ".##########." : r)));
  // The copied pixel is the mirror image's colour
  assert.equal(g.data[(1 * 12 + 0) * 4], 110);
});

test("a garment that looks whole, or a lopsided hem, is left as it is", () => {
  const whole = garment([
    "..########..",
    "############",
    "..########..",
    "..########..",
    "..########..",
    "..########..",
    "..########..",
    "..########..",
    "..########..",
    "..##########",
  ]);
  const before = Uint8ClampedArray.from(whole.data);
  assert.equal(fillFromMirror(whole), 0);
  assert.deepEqual(whole.data, before);
});

test("a bite out of a skirt's side, lower down, is filled from the other side; a neckline open on both sides stays", () => {
  const rows = [];
  for (let y = 0; y < 80; y++) {
    const body = y < 10 ? "#".repeat(12) + ".".repeat(12) + "#".repeat(12) : "#".repeat(36);
    // (rows 44-47: a bite 3 deep out of the left side)
    rows.push("...." + (y >= 44 && y < 48 ? "..." + body.slice(3) : body) + "....");
  }
  const g = garment(rows);
  assert.ok(fillFromMirror(g) > 0);
  const after = rowsOf(g);
  // (All but the outermost column, which the closing's distance steps leave as the edge)
  for (let y = 44; y < 48; y++) assert.equal(after[y].slice(5), rows[60].slice(5));
  for (let y = 0; y < 10; y++) assert.equal(after[y], rows[y]);
});
