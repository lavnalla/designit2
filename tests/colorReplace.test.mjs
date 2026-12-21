import test from "node:test";
import assert from "node:assert/strict";
import { hexToRgb, replaceColor, rgbToHex } from "../src/lib/colorReplace.ts";

const pixels = (...colours) => new Uint8ClampedArray(colours.flatMap((hex) => [...Object.values(hexToRgb(hex)), 255]));
const at = (data, k) => ({ r: data[k * 4], g: data[k * 4 + 1], b: data[k * 4 + 2] });
const lightness = ({ r, g, b }) => (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
const blueish = ({ r, g, b }) => b > r && b > g;

test("without shades only the picked colour and those near it change, to the new colour", () => {
  const data = pixels("#2e7d32", "#2f7e33", "#a5d6a7", "#ff0000");
  const changed = replaceColor(data, hexToRgb("#2e7d32"), hexToRgb("#1565c0"), 5, false);
  assert.equal(changed, 2);
  assert.equal(rgbToHex(at(data, 0)), "#1565c0");
  assert.equal(rgbToHex(at(data, 2)), "#a5d6a7");
  assert.equal(rgbToHex(at(data, 3)), "#ff0000");
});

test("with shades every green becomes blue, dark staying dark and light staying light", () => {
  // (dark, medium (picked), light green; and red, left alone)
  const data = pixels("#1b5e20", "#43a047", "#c8e6c9", "#e53935");
  replaceColor(data, hexToRgb("#43a047"), hexToRgb("#1e88e5"), 50, true);
  const [dark, medium, light, red] = [0, 1, 2, 3].map((k) => at(data, k));
  for (const shade of [dark, medium, light]) assert.ok(blueish(shade), `blue: ${rgbToHex(shade)}`);
  assert.ok(lightness(dark) < lightness(medium) && lightness(medium) < lightness(light));
  // (The middle shade becomes about the new colour itself)
  assert.ok(Math.abs(medium.r - 0x1e) <= 40 && Math.abs(medium.g - 0x88) <= 40 && Math.abs(medium.b - 0xe5) <= 40, rgbToHex(medium));
  assert.equal(rgbToHex(red), "#e53935");
});

test("a white highlight becomes the new colour's palest shade, not white", () => {
  const data = pixels("#ffffff", "#c0c0c0");
  replaceColor(data, hexToRgb("#c0c0c0"), hexToRgb("#d4af37"), 50, true);
  const white = at(data, 0);
  assert.ok(white.b < 235 && white.r > white.b, `pale gold: ${rgbToHex(white)}`);
});

test("only the part clicked: the matching pixels joined to it change, not another part across an edge", () => {
  // (A row: grey, grey, a dark edge, grey; clicked at the first)
  const data = pixels("#c0c0c0", "#c4c4c4", "#202020", "#c0c0c0");
  const changed = replaceColor(data, hexToRgb("#c0c0c0"), hexToRgb("#d4af37"), 12, true, { width: 4, x: 0, y: 0 });
  assert.equal(changed, 2);
  assert.equal(rgbToHex(at(data, 3)), "#c0c0c0");
  assert.equal(rgbToHex(at(data, 2)), "#202020");
});

test("gold to silver: every shade of the gold becomes a grey, none of them red", () => {
  const data = pixels("#7a5410", "#b8860b", "#d4af37", "#f5d77a", "#e6a817");
  replaceColor(data, hexToRgb("#d4af37"), hexToRgb("#c0c0c0"), 50, true);
  for (let k = 0; k < 5; k++) {
    const { r, g, b } = at(data, k);
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 3, `grey: ${rgbToHex({ r, g, b })}`);
  }
  assert.ok(lightness(at(data, 0)) < lightness(at(data, 2)) && lightness(at(data, 2)) < lightness(at(data, 3)));
});

test("with shades of a grey, the greys change and colours don't; see-through pixels are left alone", () => {
  const data = pixels("#333333", "#999999", "#eeeeee", "#43a047");
  data[2 * 4 + 3] = 0;
  replaceColor(data, hexToRgb("#999999"), hexToRgb("#d4af37"), 50, true);
  const [dark, middle, clear, green] = [0, 1, 2, 3].map((k) => at(data, k));
  assert.ok(dark.r > dark.b && middle.r > middle.b, "gold-toned");
  assert.ok(lightness(dark) < lightness(middle));
  assert.equal(rgbToHex(clear), "#eeeeee");
  assert.equal(rgbToHex(green), "#43a047");
});

test("a see-through gap inside a shape is found and filled from the shape's colour; the space round it isn't", async () => {
  const { findGaps, fillGaps } = await import("../src/lib/colorReplace.ts");
  // (A 100 by 100 picture: a gold square from 10 to 89 with a 4 by 4 hole in its middle, see-through round it)
  const w = 100, h = 100, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 10; y < 90; y++) for (let x = 10; x < 90; x++) {
    if (x >= 48 && x < 52 && y >= 48 && y < 52) continue;
    data.set([212, 175, 55, 255], (y * w + x) * 4);
  }
  const gaps = findGaps(data, w, h);
  assert.equal(gaps.reduce((a, b) => a + b, 0), 16);
  assert.equal(gaps[2 * w + 2], 0);
  assert.equal(findGaps(data, w, h, { x: 2, y: 2 }), null);
  const one = findGaps(data, w, h, { x: 49, y: 49 });
  assert.equal(fillGaps(data, w, h, one, null), 16);
  const o = (49 * w + 49) * 4;
  assert.deepEqual([...data.slice(o, o + 4)].map((v, k) => (k < 3 ? Math.round(v / 4) * 4 : v)), [212, 176, 56, 255]);
});

test("a big see-through opening (a ring's) is not a gap, and a gap is never filled with black", async () => {
  const { findGaps, fillGaps } = await import("../src/lib/colorReplace.ts");
  // (A 100 by 100 gold ring: a square band 10 wide round a 60 by 60 opening, and a 3 by 3 speck in the band)
  const w = 100, h = 100, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 10; y < 90; y++) for (let x = 10; x < 90; x++) {
    if (x >= 20 && x < 80 && y >= 20 && y < 80) continue;
    if (x >= 13 && x < 16 && y >= 50 && y < 53) continue;
    data.set([212, 175, 55, 255], (y * w + x) * 4);
  }
  const gaps = findGaps(data, w, h);
  assert.equal(gaps.reduce((a, b) => a + b, 0), 9);
  assert.equal(findGaps(data, w, h, { x: 50, y: 50 }), null);
  fillGaps(data, w, h, gaps, null);
  const o = (51 * w + 14) * 4;
  assert.ok(data[o] > 200 && data[o + 1] > 165 && data[o + 3] === 255, [...data.slice(o, o + 4)].join());
});
