import test from "node:test";
import assert from "node:assert/strict";
import { getDemoAlignment, warpGridVertex } from "../src/lib/overlayWarp.ts";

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
