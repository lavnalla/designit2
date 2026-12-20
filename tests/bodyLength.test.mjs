import assert from "node:assert/strict";
import test from "node:test";
import { bodyPosition, heightOnBody, placeOfLength } from "../src/lib/bodyLength.ts";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("heights become places on the body: 0 shoulders, 1 hips, 2 knees, 3 ankles, in between along each stretch", () => {
  const body = { shoulders: 100, hips: 300, knees: 480, ankles: 660 };
  close(bodyPosition(100, body), 0);
  close(bodyPosition(200, body), 0.5);
  close(bodyPosition(300, body), 1);
  close(bodyPosition(390, body), 1.5);
  close(bodyPosition(660, body), 3);
  close(bodyPosition(50, body), -0.25);
  for (const y of [40, 100, 250, 300, 333, 480, 600, 700]) close(heightOnBody(bodyPosition(y, body), body), y);
});

test("a hem goes to the same place on a differently built wearer", () => {
  // The model: a long torso, short legs; the wearer: the reverse, and photographed larger
  const model = { shoulders: 50, hips: 250, knees: 400, ankles: 550 };
  const wearer = { shoulders: 100, hips: 300, knees: 600, ankles: 900 };
  // A midi dress halfway down the model's shins ends halfway down the wearer's
  close(heightOnBody(bodyPosition(475, model), wearer), 750);
  // A top ending at the model's hips ends at the wearer's
  close(heightOnBody(bodyPosition(250, model), wearer), 300);
});

test("knees and ankles out of the photo are estimated from the torso", () => {
  const cropped = { shoulders: 0, hips: 200, knees: null, ankles: null };
  close(heightOnBody(2, cropped), 380);
  close(heightOnBody(3, cropped), 560);
  // A garment 2.8 torsos long reaches the ankles of a typical build
  close(placeOfLength(2.8), 3);
  close(placeOfLength(0.5), 0.5);
  assert.equal(bodyPosition(10, { shoulders: 200, hips: 200 }), null);
});
