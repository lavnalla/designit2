import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyFitInput } from '../src/lib/bodyFitInput.ts';
import { detectBodyAnchors, buildAnchorsJson } from '../src/cv/bodyAnchors.ts';
import { getLandmarkShirtFit } from '../src/lib/shirtLandmarkFit.ts';

function person() {
  const width = 200, height = 400;
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  for (const [i, x, y] of [[12,.3,.25],[11,.7,.27],[24,.35,.65],[23,.65,.65],[14,.2,.45],[13,.8,.45],[16,.25,.6],[15,.75,.6]]) {
    pose[i] = { x, y, visibility: .95 };
  }
  const human = new Uint8Array(width * height);
  for (let y=60;y<300;y++) for(let x=50;x<=150;x++) human[y*width+x]=4;
  return { image: { width,height,data:new Uint8ClampedArray(width*height*4) }, human,pose };
}

test('CV output passes directly through the JSON contract into torso and sleeve fitting', () => {
  const source = person();
  const { json, landmarks } = bodyFitInput(source);
  assert.deepEqual(json.image, {width:200,height:400});
  assert.equal(landmarks.shoulders.left.x, .3);
  assert.equal(landmarks.elbows.left.x, .2);
  assert.ok(landmarks.waist.left && landmarks.shoulderEdges.left);
  const fit = getLandmarkShirtFit(landmarks, {width:300,height:600}, {
    width:200,height:240,
    shoulders:{left:{x:50,y:40},right:{x:150,y:40}},
    rows:Array.from({length:181},(_,i)=>({y:40+i,leftX:50,rightX:150,width:100,centerX:100,yPercent:i/180})),
    sleeves:{left:{shoulder:{x:50,y:40},cuff:{x:5,y:100}},right:{shoulder:{x:150,y:40},cuff:{x:195,y:100}}},
  }, { lengthMode: 'hips' });
  assert.ok(fit.usesShoulderEdges && fit.usesHips && fit.usesWaist);
  assert.ok(fit.leftSleeve && fit.rightSleeve);
  assert.ok(Object.values(fit.placement).every(Number.isFinite));
  assert.ok(Math.abs(json.placement.rotation - Math.atan2(.02*400,.4*200)) < 1e-12);
});

test('body detection rejects missing, unreliable, non-finite and cropped shoulders', () => {
  const source = person();
  assert.throws(()=>bodyFitInput({...source,pose:null}), /reliable shoulders/);
  for(const visibility of [.1,NaN,Infinity,2]) {
    const bad=structuredClone(source); bad.pose[11].visibility=visibility;
    assert.throws(()=>bodyFitInput(bad), /reliable shoulders/);
  }
  const cropped=structuredClone(source); cropped.pose[11].x=1.2;
  assert.throws(()=>bodyFitInput(cropped), /outside the photo/);
});

test('missing optional joints and masks preserve a usable shoulder-only contract', () => {
  const source=person();
  source.pose=source.pose.slice(0,13);
  const anchors=detectBodyAnchors(source.pose,200,400);
  assert.ok(anchors);
  assert.equal(anchors.waistLeft,null);
  assert.equal(anchors.elbowLeft,null);
  assert.equal(anchors.outerShoulderWidth,null);
  assert.equal(buildAnchorsJson(null,200,400).placement,null);
  assert.equal(detectBodyAnchors(source.pose,Infinity,400),null);
});

test('normalized points preserve roll and placement under proportional resizing', () => {
  const source=person();
  const a=detectBodyAnchors(source.pose,200,400);
  const b=detectBodyAnchors(source.pose,400,800);
  assert.equal(a.rollAngle,b.rollAngle);
  assert.equal(a.shoulderWidth,b.shoulderWidth);
  assert.equal(buildAnchorsJson(b,400,800).pixels.shoulderWidth,2*buildAnchorsJson(a,200,400).pixels.shoulderWidth);
});
