import assert from "node:assert/strict";
import test from "node:test";
import { fillEnclosedHoles, fillFromMirror, findMirrorAxis } from "../src/lib/garmentSymmetry.ts";

// A w x h garment from rows of "#" (garment) and "." (background); coloured by place, or by distance from the
// middle (mirrored, as a real garment is)
function garment(rows, mirrored = false) {
  const height = rows.length, width = rows[0].length;
  const data = new Uint8ClampedArray(width * height * 4);
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== "#") return;
    data.set([mirrored ? Math.abs(x - (width - 1) / 2) * 10 : x * 10, y * 10, 7, 255], (y * width + x) * 4);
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
  const g = garment(rows, true);
  assert.ok(fillFromMirror(g) > 0);
  const after = rowsOf(g);
  // (All but the outermost column, which the closing's distance steps leave as the edge)
  for (let y = 44; y < 48; y++) assert.equal(after[y].slice(5), rows[60].slice(5));
  for (let y = 0; y < 10; y++) assert.equal(after[y], rows[y]);
});

test("a lopsided garment (a saree's pallu) isn't mirrored; a hole a hand left in it is filled from around it", () => {
  const rows = [
    "..######....",
    "..########..",
    "..##..######",
    "..##..######",
    "..##########",
    "..##########",
    "..##########",
    "..##########",
  ];
  // Plain on its left, a bright border on its right
  const g = garment(rows);
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === "#") g.data.set(x < 6 ? [200, 0, 0, 255] : [240, 220, 120, 255], (y * 12 + x) * 4);
  }));
  assert.equal(fillFromMirror(g), 4);
  // The hole's filled; the short top right (a pallu's tip, starting narrow) isn't squared out to the other
  // side's shape
  assert.deepEqual(rowsOf(g), rows.map((r) => r.replace("..##..", "..####")));
  for (const [x, y] of [[4, 2], [5, 3]]) assert.ok(g.data[(y * 12 + x) * 4 + 1] < 150, "the hole is filled mostly from the red");
  // (A gap open below, under an arm, isn't a hole)
  const open = garment(["####", "#..#", "#..#", "#..#"]);
  assert.equal(fillEnclosedHoles(open, 0, 3), 0);
});
