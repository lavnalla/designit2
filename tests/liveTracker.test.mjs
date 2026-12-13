import test from 'node:test';
import assert from 'node:assert/strict';
import {BodyTracker} from '../src/tryon/tracker.ts';
import {makeBodyFrame} from '../src/tryon/schema.ts';
const workers=[];
globalThis.Worker=class{
 constructor(){workers.push(this);}
 postMessage(message){this.sent=message;}
 terminate(){this.stopped=true;}
 reply(error){const m=this.sent;this.onmessage({data:error?{id:m.id,error}:{id:m.id,json:JSON.stringify(makeBodyFrame([],m.width,m.height,m.id,m.timestampMs)),occlusion:new Uint8Array(m.width*m.height)}});}
};
const image=()=>({width:20,height:30,data:new Uint8ClampedArray(20*30*4)});

test('tracker sends only one frame and validates JSON/mask dimensions',async()=>{
 const tracker=new BodyTracker(),a=tracker.analyze(image(),100);assert.equal(tracker.analyze(image(),101),null);
 workers.at(-1).reply();const result=await a;assert.equal(result.frame.timestampMs,100);assert.equal(tracker.busy,false);tracker.dispose();
});

test('disposing an active source rejects its work and ignores a late reply',async()=>{
 const tracker=new BodyTracker(),a=tracker.analyze(image(),100),worker=workers.at(-1);
 const rejected=assert.rejects(a,/source changed/);tracker.dispose();worker.reply();await rejected;
 assert.equal(worker.stopped,true);assert.equal(tracker.busy,false);
});

test('worker failures surface and no further work is posted to a dead worker',async()=>{
 const tracker=new BodyTracker(),a=tracker.analyze(image(),100),worker=workers.at(-1);
 worker.onerror({message:'model load failed'});await assert.rejects(a,/model load failed/);
 await assert.rejects(tracker.analyze(image(),200),/Retry tracking/);tracker.dispose();
});
