import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  cutOutMarkedNeckOpening,
  cutOutNeckOpening,
  extractGarmentBounds, extractTorsoRowBoundaries,
  extractGarmentAnchorPoints, extractGarmentShapeProfiles,
  extractGarmentVertexParts, getVisibleGarmentTriangles, measureGarmentCutout, measureGarmentMask, splitSleeveTextures,
} from "../src/lib/garmentBounds.ts";

// Pixel fixtures exercise the measurement algorithms without a browser dependency.
// Real image decoding and WebGL rendering still need the documented browser smoke test.
let fixtures;
let canvasCreations;
let canvasReads;
let canvasWrites;
let oldImage;
let oldDocument;
beforeEach(() => {
  fixtures = new Map();
  canvasCreations = 0;
  canvasReads = 0;
  canvasWrites = [];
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
      canvasCreations += 1;
      let image;
      const canvas = { getContext: () => ({
        drawImage: (loaded) => { image = loaded; },
        getImageData: () => {
          canvasReads += 1;
          return { data: (canvas.data ?? image.data).slice() };
        },
        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: ({ data }) => {
          canvas.data = data.slice();
          canvasWrites.push(canvas.data);
        },
      }) };
      return canvas;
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
  assert.equal(result.sleeves, undefined);
});

test("measures both painted sleeve cuffs without following a stray red pixel", async () => {
  const key = fixture(82, 60, ({ rect, pixel }) => {
    rect(32, 8, 55, 53, [0, 255, 0, 255]);
    rect(15, 10, 31, 21, [255, 0, 0, 255]);
    rect(56, 10, 72, 21, [255, 0, 0, 255]);
    pixel(7, 11, [255, 0, 0, 255]);
  });
  const { sleeves, anchors } = await measureGarmentMask(key);
  assert.deepEqual(sleeves.left.shoulder, anchors.shoulders.left);
  assert.deepEqual(sleeves.right.shoulder, anchors.shoulders.right);
  assert.ok(sleeves.left.cuff.x >= 15 && sleeves.left.cuff.x <= 17);
  assert.ok(sleeves.right.cuff.x >= 70 && sleeves.right.cuff.x <= 72);
  assert.ok(Math.abs(sleeves.left.cuff.y - 15.5) < 2);
  assert.equal(sleeves.right.cuff.y, 15.5);
});

test("keeps an available cuff when the opposite sleeve is missing or detached", async () => {
  const key = fixture(82, 66, ({ rect }) => {
    rect(32, 8, 55, 53, [0, 255, 0, 255]);
    rect(26, 10, 31, 49, [255, 0, 0, 255]);
    rect(74, 50, 80, 62, [255, 0, 0, 255]);
  });
  const { sleeves } = await measureGarmentMask(key);
  assert.ok(sleeves.left.cuff.y >= 46);
  assert.equal(sleeves.left.cuff.x, 28.5);
  assert.equal(sleeves.right, null);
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

test("keeps triangles near visible fabric and skips transparent texture regions", () => {
  const key = fixture(20, 20, ({ pixel }) => {
    pixel(4, 2, [0, 0, 0, 255]); // One pixel outside the upper triangle.
    pixel(5, 16, [0, 0, 0, 7]); // Too faint to affect fold protection.
    pixel(14, 14, [0, 0, 0, 8]); // Inside the third triangle's bounding rectangle.
  });
  const uv = [
    [5, 2], [7, 2], [5, 4],
    [5, 16], [7, 16], [5, 18],
    [12, 12], [15, 12], [12, 15],
  ].flatMap(([x, y]) => [x / 20, 1 - y / 20]);
  const triangles = Uint16Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8]);

  assert.deepEqual(getVisibleGarmentTriangles(fixtures.get(key), uv, triangles), [0, 1, 2, 6, 7, 8]);
  assert.equal(canvasReads, 1);
});

test("keeps every guard triangle if the garment pixels cannot be read", () => {
  const key = fixture(20, 20, () => {});
  globalThis.document.createElement = () => ({ getContext: () => null });
  const triangles = Uint16Array.from([0, 1, 2]);

  assert.deepEqual(getVisibleGarmentTriangles(fixtures.get(key), [0, 1, 1, 1, 0, 0], triangles), [0, 1, 2]);
});

test("moves only the selected sleeve and saves original colors and soft edges", () => {
  const source = fixtures.get(fixture(8, 1, ({ pixel }) => {
    const colors = [[1, 2, 3, 255], [20, 30, 40, 255], [50, 60, 70, 30], [90, 80, 70, 200],
      [80, 90, 120, 255], [42, 20, 5, 255], [7, 8, 9, 255], [20, 30, 40, 0]];
    colors.forEach((color, x) => pixel(x, 0, color));
  }));
  const { data } = fixtures.get(fixture(8, 1, ({ pixel }) => {
    const labels = [[110, 0, 145, 255], [255, 0, 0, 255], [150, 105, 0, 30], [0, 255, 0, 255],
      [255, 0, 255, 255], [255, 255, 0, 255], [255, 0, 0, 255], [255, 0, 0, 255]];
    labels.forEach((label, x) => pixel(x, 0, label));
  }));
  const original = source.data.slice();
  const split = splitSleeveTextures(source, { data, width: 8, height: 1 }, 4, { left: true, right: false });
  assert.equal(canvasReads, 1);
  assert.deepEqual([split.body.width, split.body.height, split.left.width, split.left.height], [8, 1, 8, 1]);
  assert.equal(split.right, undefined);
  const alpha = (canvas) => [...canvas.data.filter((_, index) => index % 4 === 3)];
  assert.deepEqual(alpha(split.body), [255, 0, 0, 200, 255, 255, 255, 0]);
  assert.deepEqual(alpha(split.left), [0, 255, 30, 100, 0, 0, 0, 0]);
  assert.deepEqual(split.left.data.slice(4, 12), original.slice(4, 12));
  assert.deepEqual(source.data, original);
});

test("reads cleaned canvas textures and checks visible triangles per sleeve", () => {
  const source = fixtures.get(fixture(20, 20, ({ pixel }) => {
    pixel(4, 3, [10, 20, 30, 255]);
    pixel(4, 4, [40, 50, 60, 255]);
    // (Fabric either side of the opening: the shoulders)
    pixel(1, 4, [40, 50, 60, 255]);
    pixel(8, 4, [40, 50, 60, 255]);
    pixel(15, 14, [70, 80, 90, 220]);
  }));
  const opening = fixtures.get(fixture(20, 20, ({ pixel }) => pixel(4, 4, [255, 0, 255, 255])));
  const cleaned = cutOutMarkedNeckOpening(source, { data: opening.data, width: 20, height: 20 });
  const mask = fixtures.get(fixture(20, 20, ({ pixel }) => {
    pixel(4, 3, [255, 0, 0, 255]);
    pixel(4, 4, [255, 0, 0, 255]);
    pixel(15, 14, [150, 0, 105, 255]);
  }));
  const split = splitSleeveTextures(cleaned, { data: mask.data, width: 20, height: 20 }, 10, { left: true, right: true });
  assert.equal(cleaned.data[(4 * 20 + 4) * 4 + 3], 0);
  assert.equal(split.left.data[(4 * 20 + 4) * 4 + 3], 0);
  const uv = [[3, 2], [6, 2], [3, 5], [14, 13], [17, 13], [14, 16]].flatMap(([x, y]) => [x / 20, 1 - y / 20]);
  const triangles = [0, 1, 2, 3, 4, 5];
  assert.deepEqual(getVisibleGarmentTriangles(split.left, uv, triangles), [0, 1, 2]);
  assert.deepEqual(getVisibleGarmentTriangles(split.right, uv, triangles), [3, 4, 5]);
  assert.deepEqual(getVisibleGarmentTriangles(split.body, uv, triangles), []);
});

test("keeps the original garment if the sleeve split cannot read its canvas", () => {
  const source = fixtures.get(fixture(10, 10, ({ rect }) => rect(0, 0, 3, 9, [255, 0, 0, 255])));
  const original = source.data.slice();
  globalThis.document.createElement = () => ({ getContext: () => null });
  assert.equal(splitSleeveTextures(source, { data: source.data, width: 10, height: 10 }, 5, { left: true, right: false }), null);
  assert.deepEqual(source.data, original);
});

test("neck opening paint clears only the marked texture alpha", () => {
  // (A row of collar fabric above the opening, and fabric either side of it: the shoulders)
  const key = fixture(6, 2, ({ pixel }) => {
    for (let x = 0; x < 6; x++) pixel(x, 0, [1, 2, 3, 255]);
    pixel(0, 1, [9, 9, 9, 255]);
    pixel(1, 1, [5, 10, 15, 255]);
    pixel(2, 1, [25, 30, 35, 200]);
    pixel(3, 1, [45, 50, 55, 180]);
    pixel(4, 1, [65, 70, 75, 220]);
    pixel(5, 1, [9, 9, 9, 255]);
  });
  const image = fixtures.get(key);
  const blue = [0, 0, 255, 255];
  const mask = {
    width: 6, height: 2,
    data: new Uint8ClampedArray([
      ...blue, ...blue, ...blue, ...blue, ...blue, ...blue, // The collar
      ...blue, // A shoulder
      255, 0, 255, 255, // Fully painted opening.
      247, 12, 250, 128, // Soft edge of the paint.
      0, 0, 255, 255, // Blue marks the fabric around the opening.
      255, 0, 255, 0,
      ...blue, // The other shoulder
    ]),
  };
  const texture = cutOutMarkedNeckOpening(image, mask);
  assert.deepEqual([texture.width, texture.height], [6, 2]);
  assert.equal(canvasCreations, 1);
  assert.equal(canvasReads, 1);
  assert.deepEqual([...canvasWrites[0]].slice(24), [
    9, 9, 9, 255,
    5, 10, 15, 0,
    25, 30, 35, 100,
    45, 50, 55, 180,
    65, 70, 75, 220,
    9, 9, 9, 255,
  ]);
  assert.equal(image.data[31], 255);
});

test("neck marks along a garment's top edge, with no fabric above them (a one-shoulder neckline), stay", () => {
  const key = fixture(2, 2, ({ pixel }) => {
    pixel(0, 0, [5, 10, 15, 255]);
    pixel(1, 0, [5, 10, 15, 255]);
    pixel(0, 1, [5, 10, 15, 255]);
    pixel(1, 1, [5, 10, 15, 255]);
  });
  const image = fixtures.get(key);
  const mask = { width: 2, height: 2, data: new Uint8ClampedArray([
    255, 0, 255, 255, 0, 255, 0, 255,
    0, 255, 0, 255, 0, 255, 0, 255,
  ]) };
  const texture = cutOutMarkedNeckOpening(image, mask);
  assert.ok(texture);
  assert.equal(canvasWrites[0][3], 255);
});

test("neck opening skips unmarked and mismatched masks before creating a canvas", () => {
  const image = fixtures.get(fixture(1, 1, ({ pixel }) => pixel(0, 0, [5, 10, 15, 255])));
  const data = new Uint8ClampedArray([0, 0, 255, 255]);
  assert.equal(cutOutMarkedNeckOpening(image, { width: 1, height: 1, data }), null);
  const mark = new Uint8ClampedArray([255, 0, 255, 255]);
  assert.equal(cutOutMarkedNeckOpening(image, { width: 2, height: 1, data: mark }), null);
  assert.equal(canvasCreations, 0);
});

test("neck opening clears the island and back collar while keeping the front rim and sides", () => {
  const image = fixtures.get(fixture(20, 24, ({ rect }) => rect(0, 0, 19, 23, [5, 10, 15, 255])));
  const key = fixture(20, 24, ({ rect }) => {
    rect(7, 2, 12, 8, [0, 0, 255, 255]);
    rect(8, 4, 11, 7, [0, 255, 0, 255]);
    rect(3, 9, 16, 21, [0, 255, 0, 255]);
  });
  const { data } = fixtures.get(key);
  const texture = cutOutNeckOpening(image, { width: 20, height: 24, data });
  assert.deepEqual([texture.width, texture.height], [20, 24]);
  assert.equal(canvasCreations, 1);
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 20; x++) {
      const openingOrBackCollar = x >= 8 && x <= 11 && y >= 2 && y <= 7;
      assert.equal(canvasWrites[0][(y * 20 + x) * 4 + 3], openingOrBackCollar ? 0 : 255);
    }
  }
});

test("blended collar pixels close the neckline loop and preserve the front rim", () => {
  const image = fixtures.get(fixture(20, 24, ({ rect }) => rect(0, 0, 19, 23, [5, 10, 15, 255])));
  const key = fixture(20, 24, ({ rect, pixel }) => {
    rect(7, 2, 12, 8, [0, 0, 255, 255]);
    rect(8, 4, 11, 7, [0, 255, 0, 255]);
    rect(3, 9, 16, 21, [0, 255, 0, 255]);
    // The auto mask can blend blue collar with green enough to lose its general garment label.
    const blendedCollar = [0, 110, 145, 255];
    pixel(10, 2, blendedCollar);
    pixel(10, 3, blendedCollar);
    pixel(9, 8, blendedCollar);
    pixel(10, 4, [0, 143, 112, 255]); // Mixed color just inside the back rim.
  });
  const { data } = fixtures.get(key);
  assert.ok(cutOutNeckOpening(image, { width: 20, height: 24, data }));
  assert.equal(canvasWrites.length, 1);
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 20; x++) {
      const openingOrBackCollar = x >= 8 && x <= 11 && y >= 2 && y <= 7;
      assert.equal(canvasWrites[0][(y * 20 + x) * 4 + 3], openingOrBackCollar ? 0 : 255, `opacity at ${x}, ${y}`);
    }
  }
});

test("an open collar or an absent collar does not create an automatic opening", () => {
  const image = fixtures.get(fixture(20, 24, ({ rect }) => rect(0, 0, 19, 23, [5, 10, 15, 255])));
  const open = fixture(20, 24, ({ rect, pixel }) => {
    rect(7, 2, 12, 8, [0, 0, 255, 255]);
    rect(8, 3, 11, 7, [0, 255, 0, 255]);
    pixel(7, 2, [0, 0, 0, 0]); // A diagonal connection to the exterior.
    rect(3, 9, 16, 21, [0, 255, 0, 255]);
  });
  const absent = fixture(20, 24, ({ rect }) => rect(3, 4, 16, 21, [0, 255, 0, 255]));
  for (const key of [open, absent]) {
    const { data } = fixtures.get(key);
    assert.equal(cutOutNeckOpening(image, { width: 20, height: 24, data }), null);
  }
  assert.equal(canvasCreations, 0);
});

test("two enclosed candidates leave the neckline for manual paint", () => {
  const image = fixtures.get(fixture(28, 30, ({ rect }) => rect(0, 0, 27, 29, [5, 10, 15, 255])));
  const key = fixture(28, 30, ({ rect }) => {
    rect(8, 2, 19, 8, [0, 0, 255, 255]);
    rect(9, 3, 12, 7, [0, 255, 0, 255]);
    rect(15, 3, 18, 7, [0, 255, 0, 255]);
    rect(3, 9, 24, 28, [0, 255, 0, 255]);
  });
  const { data } = fixtures.get(key);
  assert.equal(cutOutNeckOpening(image, { width: 28, height: 30, data }), null);
  assert.equal(canvasCreations, 0);
});

test("legacy magenta paint controls the interior and still clears a confident back collar", () => {
  const image = fixtures.get(fixture(20, 24, ({ rect }) => rect(0, 0, 19, 23, [5, 10, 15, 255])));
  const key = fixture(20, 24, ({ rect, pixel }) => {
    rect(7, 2, 12, 8, [0, 0, 255, 255]);
    rect(8, 3, 11, 7, [0, 255, 0, 255]);
    rect(3, 9, 16, 21, [0, 255, 0, 255]);
    pixel(10, 4, [255, 0, 255, 255]);
  });
  const { data } = fixtures.get(key);
  assert.ok(cutOutNeckOpening(image, { width: 20, height: 24, data }));
  assert.equal(canvasWrites[0][(4 * 20 + 10) * 4 + 3], 0);
  assert.equal(canvasWrites[0][(4 * 20 + 9) * 4 + 3], 255);
  assert.equal(canvasWrites[0][(2 * 20 + 10) * 4 + 3], 0);
  assert.equal(canvasWrites[0][(8 * 20 + 10) * 4 + 3], 255);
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
