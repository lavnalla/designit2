import test from "node:test";
import assert from "node:assert/strict";
import { withSilhouette } from "../src/lib/silhouetteArms.ts";

// A 100 x 100 photo: a body from x 30 to 70, its top at row 20 on the left and `rightTop` on the right, and arms
// hanging beside it, x 22 to 30 and 70 to 78, from the shoulders down
function body(rightTop = 20) {
  const mask = new Uint8Array(100 * 100);
  for (let y = 0; y < 100; y++) {
    for (let x = 22; x < 78; x++) {
      const top = x < 50 ? 20 : rightTop;
      if (y >= top) mask[y * 100 + x] = x < 30 || x >= 70 ? 2 : 1;
    }
  }
  return { width: 100, height: 100, mask };
}
const pose = {
  shoulders: { left: { x: 0.3, y: 0.24 }, right: { x: 0.7, y: 0.24 } },
  shoulderEdges: { left: { x: 0.26, y: 0.24 }, right: { x: 0.74, y: 0.24 } },
  elbows: { left: { x: 0.26, y: 0.5 }, right: { x: 0.74, y: 0.5 } },
};

test("a pose that matches the silhouette is kept as it is", () => {
  assert.deepEqual(withSilhouette(pose, body()), pose);
});

test("a shoulder the pose put too low is lifted to the silhouette's shoulder line", () => {
  const off = { ...pose, shoulders: { left: { x: 0.3, y: 0.30 }, right: { x: 0.7, y: 0.24 } } };
  const fixed = withSilhouette(off, body());
  assert.ok(Math.abs(fixed.shoulders.left.y - fixed.shoulders.right.y) < 1e-9);
  // (The right one, nearer its top, kept; the left lifted to it)
  assert.ok(Math.abs(fixed.shoulders.right.y - 0.24) < 1e-9);
  assert.ok(Math.abs(fixed.shoulderEdges.left.y - 0.18) < 1e-9);
});

test("an elbow the pose put inside the body (hands clasped in front) is moved out onto the arm", () => {
  const clasped = { ...pose, elbows: { left: { x: 0.4, y: 0.5 }, right: { x: 0.74, y: 0.5 } } };
  const fixed = withSilhouette(clasped, body());
  // The left arm's outer edge is x 22: its middle about an arm's half width in from it
  assert.ok(fixed.elbows.left.x > 0.22 && fixed.elbows.left.x < 0.28, `${fixed.elbows.left.x}`);
  assert.deepEqual(fixed.elbows.right, clasped.elbows.right);
});
