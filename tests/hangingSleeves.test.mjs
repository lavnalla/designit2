import assert from "node:assert/strict";
import test from "node:test";
import { withHangingSleeves } from "../src/lib/hangingSleeves.ts";

// Parts from rows of characters: "." none, "a" arm, "b" body
const parse = (rows) => Int32Array.from(rows.join("").split("").map((c) => ({ ".": 0, a: 1, b: 2 })[c]));
const show = (parts, w) => Array.from({ length: parts.length / w }, (_, y) =>
  [...parts.slice(y * w, y * w + w)].map((n) => ".ab"[n]).join(""));

test("a drape hanging beside the body, marked body, becomes a sleeve up to the shoulder", () => {
  const rows = [
    "bbbbbbbbbb..........",
    "bbbbbbbbbbbbbb......",
    "bbb.bbbbbbbbbbb.....",
    "bbb..bbbbbbbbbb.....",
    "bbb..bbbbbbbbbb.....",
    "bbb..bbbbbbbbbb.....",
    "bbb..bbbbbbbbbb.....",
    ".....bbbbbbbbbb.....",
    "....bbbbbbbbbbbb....",
    "....bbbbbbbbbbbb....",
    "...bbbbbbbbbbbbbb...",
    "...bbbbbbbbbbbbbb...",
    "..bbbbbbbbbbbbbbbb..",
    "..bbbbbbbbbbbbbbbb..",
    "..bbbbbbbbbbbbbbbb..",
    "..bbbbbbbbbbbbbbbb..",
  ];
  const out = show(withHangingSleeves(parse(rows), 20, rows.length), 20);
  for (const y of [3, 4, 5, 6]) assert.equal(out[y].slice(0, 3), "aaa", `row ${y}`);
  // Above the gap too, out beyond the torso's edge; the torso itself stays body
  assert.equal(out[0].slice(0, 3), "aaa");
  assert.equal(out[4].slice(5), rows[4].slice(5));
  // Lower down, nothing changes
  assert.deepEqual(out.slice(8), rows.slice(8));
});

test("a garment with no gap, or with its sleeves already marked, is left as it is", () => {
  const whole = ["..bbbbbb..", ".bbbbbbbb.", ".bbbbbbbb.", ".bbbbbbbb.", ".bbbbbbbb.", ".bbbbbbbb."];
  const parts = parse(whole);
  assert.equal(withHangingSleeves(parts, 10, whole.length), parts);
});
