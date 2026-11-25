import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  extractGarmentBounds, extractTorsoRowBoundaries,
  extractGarmentAnchorPoints, extractGarmentShapeProfiles,
  extractGarmentVertexParts, measureGarmentCutout, measureGarmentMask,
} from "../src/lib/garmentBounds.ts";

// Pixel fixtures exercise the measurement algorithms without a browser dependency.
// Real image decoding and WebGL rendering still need the documented browser smoke test.
let fixtures;
let canvasReads;
let oldImage;
let oldDocument;
beforeEach(() => {
  fixtures = new Map();
  canvasReads = 0;
  oldImage = globalThis.Image;
  oldDocument = globalThis.document;
  globalThis.Image = class {
    set src(value) {
      const fixture = fixtures.get(value);
      queueMicrotask(() => {
        if (!fixture) { this.onerror?.(); return; }
        Object.assign(this, fixture);
        this.onload?.();
      });
    }
  };
  globalThis.document = {
    createElement() {
      let image;
      return { getContext: () => ({
        drawImage: (loaded) => { image = loaded; },
        getImageData: () => {
          canvasReads += 1;
          return { data: image.data.slice() };
        },
      }) };
    },
  };
});
afterEach(() => {
  if (oldImage === undefined) delete globalThis.Image;
  else globalThis.Image = oldImage;
  if (oldDocument === undefined) delete globalThis.document;
  else globalThis.document = oldDocument;
});

function fixture(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  const pixel = (x, y, rgba) => data.set(rgba, (y * width + x) * 4);
  const rect = (x1, y1, x2, y2, rgba) => {
    for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) pixel(x, y, rgba);
  };
  paint({ pixel, rect });
  const key = `fixture:${fixtures.size}`;
  fixtures.set(key, { naturalWidth: width, naturalHeight: height, data });
  return key;
}

test("separates the painter's four regions and ignores transparent or unknown colours", async () => {
  const key = fixture(20, 20, ({ rect, pixel }) => {
    rect(5, 4, 14, 17, [0, 255, 0, 255]);
    rect(1, 6, 3, 10, [255, 0, 0, 255]);
    rect(8, 2, 11, 3, [0, 0, 255, 255]);
    rect(5, 2, 6, 3, [255, 255, 0, 255]);
    pixel(0, 0, [0, 255, 0, 0]);
    pixel(19, 19, [120, 120, 120, 255]);
  });
  const parts = await extractGarmentBounds(key);
  assert.equal(parts.length, 4);
  const body = parts.find((p) => p.part === "body");
  assert.deepEqual([body.minX, body.minY, body.width, body.height, body.pixelCount], [5, 4, 10, 14, 140]);
  assert.equal(body.leftPercent, 25);
});

test("one-pixel-high masks produce finite percentages", async () => {
  const key = fixture(5, 1, ({ rect }) => rect(1, 0, 3, 0, [0, 255, 0, 255]));
  const rows = await extractTorsoRowBoundaries(key);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].width, 3);
  assert.equal(rows[0].yPercent, 0);
});

test("small gaps in detected torso rows are filled", async () => {
  const key = fixture(12, 12, ({ rect }) => {
    rect(2, 1, 8, 3, [0, 255, 0, 255]);
    rect(2, 6, 8, 9, [0, 255, 0, 255]);
  });
  const rows = await extractTorsoRowBoundaries(key);
  assert.deepEqual(rows.map((r) => r.y), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("finds neckline and shoulder anchors on a garment with a central opening", async () => {
  const key = fixture(30, 32, ({ rect }) => {
    rect(4, 3, 9, 10, [0, 255, 0, 255]);
    rect(20, 3, 25, 10, [0, 255, 0, 255]);
    rect(4, 11, 25, 29, [0, 255, 0, 255]);
  });
  const anchors = await extractGarmentAnchorPoints(key);
  assert.deepEqual(anchors.shoulders, { left: { x: 4, y: 3 }, right: { x: 25, y: 3 } });
  assert.deepEqual(anchors.neckline, { left: { x: 9, y: 3 }, right: { x: 20, y: 3 } });
  const curves = await extractGarmentShapeProfiles(key);
  assert.ok(curves.neckline.length >= 2);
  assert.ok(curves.shoulders.left.length >= 2);
  assert.ok(curves.shoulders.right.length >= 2);
});

test("empty masks return empty measurements and absent anchors", async () => {
  const key = fixture(10, 10, () => {});
  assert.deepEqual(await extractGarmentBounds(key), []);
  assert.deepEqual(await extractTorsoRowBoundaries(key), []);
  assert.deepEqual(await extractGarmentAnchorPoints(key), { neckline: null, shoulders: null });
  assert.deepEqual(await extractGarmentShapeProfiles(key), { neckline: [], shoulders: { left: [], right: [] } });
});

test("image load failures are reported to the caller", async () => {
  await assert.rejects(extractGarmentBounds("missing"), /Could not load garment mask/);
});

test("measures a saved mask with one canvas read and preserves the legacy results", async () => {
  const key = fixture(30, 32, ({ rect }) => {
    rect(4, 3, 9, 10, [0, 255, 0, 255]);
    rect(20, 3, 25, 10, [0, 255, 0, 255]);
    rect(4, 11, 25, 29, [0, 255, 0, 255]);
  });
  const result = await measureGarmentMask(key);
  assert.equal(canvasReads, 1);
  assert.deepEqual(result.mask, { data: fixtures.get(key).data, width: 30, height: 32 });
  assert.deepEqual(result.bounds, await extractGarmentBounds(key));
  assert.deepEqual(result.rows, await extractTorsoRowBoundaries(key));
  assert.deepEqual(result.anchors, await extractGarmentAnchorPoints(key));
  assert.deepEqual(result.profiles, await extractGarmentShapeProfiles(key));
});

test("measures a cutout's alpha without padding or upper-body landmarks", () => {
  const key = fixture(12, 14, ({ rect, pixel }) => {
    rect(3, 2, 8, 11, [20, 58, 95, 255]);
    pixel(0, 0, [0, 255, 0, 63]);
  });
  const image = fixtures.get(key);
  const originalPixels = image.data.slice();
  const result = measureGarmentCutout(image);
  assert.equal(result.bounds.length, 1);
  const [body] = result.bounds;
  assert.deepEqual([body.part, body.minX, body.maxX, body.minY, body.maxY], ["body", 3, 8, 2, 11]);
  assert.deepEqual([result.rows[0].y, result.rows.at(-1).y], [2, 11]);
  assert.deepEqual(result.anchors, { neckline: null, shoulders: null });
  assert.deepEqual(result.profiles, { neckline: [], shoulders: { left: [], right: [] } });
  assert.deepEqual(image.data, originalPixels);
});

test("rejects opaque, empty, or too sparse cutouts", () => {
  const opaque = fixture(6, 6, ({ rect }) => rect(0, 0, 5, 5, [0, 255, 0, 255]));
  const empty = fixture(6, 6, () => {});
  const sparse = fixture(6, 6, ({ pixel }) => pixel(3, 3, [0, 255, 0, 255]));
  for (const key of [opaque, empty, sparse]) {
    assert.equal(measureGarmentCutout(fixtures.get(key)), null);
  }
});

test("maps mesh UVs to mask regions with the vertical axis flipped", async () => {
  const key = fixture(3, 2, ({ pixel }) => {
    pixel(0, 0, [15, 220, 10, 255]); // Blended Body pixel.
    pixel(1, 0, [120, 120, 120, 255]); // Unknown colour.
    pixel(2, 0, [255, 0, 0, 255]);
    pixel(0, 1, [0, 0, 255, 255]);
    pixel(2, 1, [255, 255, 0, 63]); // Below the alpha threshold.
  });
  const { mask } = await measureGarmentMask(key);
  const uv = new Float32Array([-0.1, 1.1, 0.5, 1, 1, 1, 0, 0, 1, 0]);
  assert.deepEqual(extractGarmentVertexParts(mask, uv), ["body", null, "arm", "neck", null]);
});
