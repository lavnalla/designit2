import assert from "node:assert/strict";
import test from "node:test";
import { coverClothes } from "../src/lib/bodyCover.ts";

// A garment mesh 0.4 wide (x -0.2..0.2), rows from y 0.5 (top) to -0.5, all body; placed in the middle of a
// 1000 x 1000 photo at its full width (one mesh unit = 1000 px)
function grid(rows = 21, columns = 11) {
  const v = new Float32Array(rows * columns * 3);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      v[i * 3] = -0.2 + (0.4 * c) / (columns - 1);
      v[i * 3 + 1] = 0.5 - r / (rows - 1);
    }
  }
  return { v, rows, columns };
}
const view = { width: 1000, height: 1000 };
const placement = { x: 0.5, y: 0.5, scale: 1, rotation: 0 };
// Clothes from x 250 to 750 px (wider than the garment's 300 to 700), at every height
function clothes(from = 250, to = 750) {
  const mask = new Uint8Array(100 * 100);
  for (let y = 0; y < 100; y++) for (let x = Math.ceil(from / 10); x < to / 10; x++) mask[y * 100 + x] = 1;
  return { width: 100, height: 100, mask };
}

test("the garment's body is widened out to the clothes under it, below the shoulders", () => {
  const { v, columns, rows } = grid();
  const out = coverClothes(v, () => true, columns, placement, view, clothes(), { centerX: 500, halfWidth: 400 });
  const edge = (r, c) => out[(r * columns + c) * 3];
  // The top row (the shoulders) as it was
  assert.ok(Math.abs(edge(0, 0) + 0.2) < 1e-6 && Math.abs(edge(0, columns - 1) - 0.2) < 1e-6);
  // Lower down, out to the clothes' edges (250 and 750 px: -0.25 and 0.25), within a pixel or so
  for (const r of [10, rows - 4]) {
    assert.ok(Math.abs(edge(r, 0) + 0.25) < 0.012, `row ${r} left ${edge(r, 0)}`);
    assert.ok(Math.abs(edge(r, columns - 1) - 0.25) < 0.012, `row ${r} right ${edge(r, columns - 1)}`);
  }
});

test("never narrowed, and not widened past the torso (the wearer's arms in their own sleeves)", () => {
  const { v, columns } = grid();
  const narrow = coverClothes(v, () => true, columns, placement, view, clothes(400, 600), { centerX: 500, halfWidth: 400 });
  assert.deepEqual([...narrow], [...v]);
  const wide = coverClothes(v, () => true, columns, placement, view, clothes(0, 1000), { centerX: 500, halfWidth: 230 });
  assert.ok(wide[(15 * columns) * 3] >= -0.231 && wide[(15 * columns) * 3] < -0.2);
});

test("a sleeve beyond the body moves out with its edge", () => {
  const { v, columns } = grid(21, 13);
  // The outer column each side is a sleeve, not the body
  const isBody = (i) => i % 13 !== 0 && i % 13 !== 12;
  const out = coverClothes(v, isBody, columns, placement, view, clothes(), { centerX: 500, halfWidth: 400 });
  const r = 15, sleeve = out[(r * 13) * 3], body = out[(r * 13 + 1) * 3];
  assert.ok(Math.abs((body - sleeve) - (v[(r * 13 + 1) * 3] - v[(r * 13) * 3])) < 1e-6);
  assert.ok(body < v[(r * 13 + 1) * 3]);
});

test("a side whose shoulder was hidden (a saree's pallu side) is widened over the wearer's skin too, all the way up", () => {
  const { v, columns } = grid();
  // Clothes 250 to 600 px; the wearer's bare shoulder and arm, skin, on to 780
  const mask = new Uint8Array(100 * 100);
  for (let y = 0; y < 100; y++) for (let x = 25; x < 78; x++) mask[y * 100 + x] = x < 60 ? 1 : 2;
  const skinToo = { width: 100, height: 100, mask };
  const torso = { centerX: 500, halfWidth: 250 };
  const plain = coverClothes(v, () => true, columns, placement, view, skinToo, torso);
  const hidden = coverClothes(v, () => true, columns, placement, view, skinToo, torso, "right");
  const right = (out, r) => out[(r * columns + columns - 1) * 3];
  // Plain: the right side not widened (no clothes beyond it); hidden: out over the skin, even near the top
  assert.ok(Math.abs(right(plain, 10) - 0.2) < 1e-6);
  assert.ok(right(hidden, 10) > 0.26);
  assert.ok(right(hidden, 1) > 0.26);
});
