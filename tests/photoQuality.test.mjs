import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assessPhotoQuality } from '../src/cv/photoQuality.ts';
import { detectBodyAnchors } from '../src/cv/bodyAnchors.ts';

// The real anchors buildAnchorsJson produced for the sample photo: a good, front-facing photo
const sample = JSON.parse(readFileSync(new URL('../src/cv/bodyAnchors.example.json', import.meta.url), 'utf8'));
const { width: W, height: H } = sample.image;
const good = (changes = {}) => ({ ...structuredClone(sample.anchors), ...changes });
const codes = (result) => result.issues.map((issue) => issue.code);

test('the sample photo passes with no issues', () => {
  assert.deepEqual(assessPhotoQuality(good(), W, H), { ok: true, issues: [] });
});

test('no detected person is an error', () => {
  const result = assessPhotoQuality(null, W, H);
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['no-person']);
});

test('a shoulder outside the photo is an error, and edges are not also reported missing', () => {
  const result = assessPhotoQuality(good({ clamped: true, outerShoulderWidth: null }), W, H);
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['shoulder-out-of-frame']);
});

test('narrow shoulders over a full-length torso read as turned sideways', () => {
  // Joints 0.06 of the width apart (46 px) over a 281 px torso: ratio ~0.16
  const result = assessPhotoQuality(good({ shoulderLeft: { x: 0.455, y: 0.281 }, shoulderRight: { x: 0.515, y: 0.281 } }), W, H);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('turned-sideways'));
  assert.ok(result.issues.find((i) => i.code === 'turned-sideways').value < 0.45);
});

test('a small person is a warning, not an error', () => {
  // Shrink the whole body about the chest so the sideways ratio stays normal
  const a = good();
  const shrink = (p) => p && { x: a.chestCenter.x + (p.x - a.chestCenter.x) * 0.4, y: a.chestCenter.y + (p.y - a.chestCenter.y) * 0.4 };
  for (const key of ['shoulderLeft', 'shoulderRight', 'hipLeft', 'hipRight', 'hipCenter', 'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight']) {
    a[key] = shrink(a[key]);
  }
  const result = assessPhotoQuality(a, W, H);
  assert.equal(result.ok, true);
  assert.deepEqual(codes(result), ['too-far-away']);
});

test('missing hips is a warning and skips the sideways check', () => {
  const result = assessPhotoQuality(good({ hipLeft: null, hipRight: null, hipCenter: null }), W, H);
  assert.equal(result.ok, true);
  assert.deepEqual(codes(result), ['hips-not-visible']);
});

test('low confidence, a strong lean and missing edges are each warnings', () => {
  assert.deepEqual(codes(assessPhotoQuality(good({ confidence: 0.4 }), W, H)), ['low-confidence']);
  assert.deepEqual(codes(assessPhotoQuality(good({ rollAngle: (-20 * Math.PI) / 180 }), W, H)), ['strong-lean']);
  assert.deepEqual(codes(assessPhotoQuality(good({ outerShoulderWidth: null }), W, H)), ['shoulder-edges-not-found']);
  // The sample's own 6 degree lean is natural and not flagged
  assert.equal(assessPhotoQuality(good({ rollAngle: (14 * Math.PI) / 180 }), W, H).issues.length, 0);
});

test('an elbow or wrist above its shoulder reads as arms raised', () => {
  assert.deepEqual(codes(assessPhotoQuality(good({ wristRight: { x: 0.7, y: 0.15 } }), W, H)), ['arms-raised']);
  assert.deepEqual(codes(assessPhotoQuality(good({ elbowLeft: { x: 0.25, y: 0.2 } }), W, H)), ['arms-raised']);
  // Hidden arms are not "raised"
  assert.equal(assessPhotoQuality(good({ elbowLeft: null, wristLeft: null }), W, H).issues.length, 0);
});

test('errors are listed before warnings', () => {
  const result = assessPhotoQuality(good({ clamped: true, confidence: 0.3, rollAngle: 0.5 }), W, H);
  assert.deepEqual(result.issues.map((i) => i.severity), ['error', 'warning', 'warning']);
});

test('a bad image size is rejected', () => {
  assert.throws(() => assessPhotoQuality(good(), 0, H), RangeError);
});

test('works on anchors straight from detectBodyAnchors', () => {
  const width = 200, height = 400;
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  for (const [i, x, y] of [[12,.3,.25],[11,.7,.27],[24,.35,.65],[23,.65,.65],[14,.2,.45],[13,.8,.45],[16,.25,.6],[15,.75,.6]]) {
    pose[i] = { x, y, visibility: .95 };
  }
  const human = new Uint8Array(width * height);
  for (let y = 60; y < 300; y++) for (let x = 50; x <= 150; x++) human[y * width + x] = 4;
  const anchors = detectBodyAnchors(pose, width, height, human);
  assert.deepEqual(assessPhotoQuality(anchors, width, height), { ok: true, issues: [] });
});
