import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeBodyFrame,readBodyFrame,readBodyJson,readGarmentProfile,DEFAULT_FIT} from '../src/tryon/schema.ts';
import {fitMesh} from '../src/tryon/meshFit.ts';
import {FrameGate} from '../src/tryon/frameGate.ts';

const geometry=new THREE.PlaneGeometry(1,1,20,24);
const uv=geometry.attributes.uv.array,triangles=geometry.index.array;
function body(){
 const pose=Array.from({length:33},()=>({x:0,y:0,visibility:0}));
 for(const [i,x,y]of[[12,.3,.2],[11,.7,.2],[24,.35,.5],[23,.65,.5],[26,.36,.7],[25,.64,.7],[28,.37,.9],[27,.63,.9],[14,.2,.4],[13,.8,.4],[16,.35,.5],[15,.65,.5]])pose[i]={x,y,visibility:.98};
 return makeBodyFrame(pose,600,900,1,100);
}
function garment(kind='top'){
 return readGarmentProfile({schema:'designit.garment',version:1,kind,image:{width:200,height:300},bounds:{left:.1,top:.1,right:.9,bottom:.95},upper:{left:{x:.25,y:.15},right:{x:.75,y:.15}},waist:{left:{x:.25,y:.6},right:{x:.75,y:.6}},hem:{left:{x:.2,y:.9},right:{x:.8,y:.9}},sleeves:{left:null,right:null},crotch:kind==='pants'?{x:.5,y:.4}:null});
}
function assertSafe(fit){assert.ok(!('reason'in fit),fit.reason);assert.ok([...fit.vertices].every(Number.isFinite));assert.ok(fit.warpStrength>=0&&fit.warpStrength<=1);}

test('versioned body JSON roundtrips without mirroring or changing pixel aspect',()=>{
 const b=body(),r=readBodyFrame(JSON.parse(JSON.stringify(b)));
 assert.deepEqual(r,b);
 assert.throws(()=>readBodyFrame({...b,mirrored:true}),/unmirrored/);
 assert.throws(()=>readBodyFrame({...b,version:2}),/version 1/);
 for(const invalid of [NaN,-1,1.1]){const b=body();b.pose[11].visibility=invalid;assert.throws(()=>readBodyFrame(b),/confidence/);}
});

test('invalid source anchors cannot enter the mesh through garment JSON',()=>{
 const p=garment();p.upper.left.x=1.2;assert.throws(()=>readGarmentProfile(p),/between 0 and 1/);
 const q=garment();q.hem.left.y=.1;assert.throws(()=>readGarmentProfile(q),/below|between/);
});

test('a top follows real shoulders and the hip hem target at arbitrary photo aspect ratios',()=>{
 for(const [w,h]of[[600,900],[900,600],[400,400]]){
  const b=body();b.image={width:w,height:h};
  const fit=fitMesh(garment(),b,uv,triangles,undefined,{...DEFAULT_FIT,ease:1});assertSafe(fit);
  const pins=new Float32Array([.25,.85,.75,.85,.5,.1]);
  const result=fitMesh(garment(),b,pins,[],undefined,{...DEFAULT_FIT,ease:1});assertSafe(result);
  assert.ok(Math.abs(result.vertices[1]-.2)<1e-6);
  assert.ok(Math.abs(result.vertices[4]-.2)<1e-6);
  assert.ok(Math.abs(result.vertices[7]-.5)<1e-6);
 }
});

test('dress and skirt lengths use detected knees; missing targets are explicitly partial',()=>{
 for(const kind of ['dress','skirt']){
  const b=body(),profile=garment(kind),fit=fitMesh(profile,b,uv,triangles,undefined,{...DEFAULT_FIT,hemTarget:'knee'});assertSafe(fit);
  b.pose[25].visibility=0;
  const partial=fitMesh(profile,b,uv,triangles,undefined,{...DEFAULT_FIT,hemTarget:'knee'});assertSafe(partial);
  assert.ok(partial.partial);assert.match(partial.status,/original garment length retained/);
 }
});

test('trousers require actual hips, knees, ankles and a calibrated garment split',()=>{
 const p=garment('pants'),b=body();assertSafe(fitMesh(p,b,uv,triangles,undefined,{...DEFAULT_FIT,hemTarget:'ankle'}));
 b.pose[28].visibility=.1;
 assert.match(fitMesh(p,b,uv,triangles,undefined,{...DEFAULT_FIT,hemTarget:'ankle'}).reason,/ankles/);
 const empty=body();empty.pose=[];
 assert.match(fitMesh(p,empty,uv,triangles).reason,/hips/);
 const noSplit=garment('pants');noSplit.crotch=null;
 assert.match(fitMesh(noSplit,body(),uv,triangles,undefined,{...DEFAULT_FIT,hemTarget:'ankle'}).reason,/crotch/);
});

test('missing or cropped shoulders hide tops instead of substituting demo points',()=>{
 const b=body();b.pose[11].visibility=.1;assert.match(fitMesh(garment(),b,uv,triangles).reason,/shoulders/);
 const cropped=body();cropped.pose[12].x=-.1;assert.match(fitMesh(garment(),cropped,uv,triangles).reason,/shoulders/);
});

test('shorts use knee endpoints without requiring invisible ankles',()=>{
 const b=body();b.pose[27].visibility=0;b.pose[28].visibility=0;
 assertSafe(fitMesh(garment('pants'),b,uv,triangles,undefined,{...DEFAULT_FIT,hemTarget:'knee'}));
});

test('changing just one leg changes its trouser vertices while leaving the other foot stable',()=>{
 const p=garment('pants'),a=body(),b=body();b.pose[25].x=.9;b.pose[27].x=.95;
 const pins=new Float32Array([.35,.1,.65,.1]);
 const first=fitMesh(p,a,pins,[],undefined,{...DEFAULT_FIT,hemTarget:'ankle'}),second=fitMesh(p,b,pins,[],undefined,{...DEFAULT_FIT,hemTarget:'ankle'});
 assertSafe(first);assertSafe(second);
 assert.ok(Math.abs(first.vertices[0]-second.vertices[0])<1e-5);
 assert.ok(Math.abs(first.vertices[3]-second.vertices[3])>.05);
});

test('width/size/length/offset controls remain finite and invalid settings fail clearly',()=>{
 const fit=fitMesh(garment(),body(),uv,triangles,undefined,{...DEFAULT_FIT,scale:1.4,length:1.2,offsetX:.1,offsetY:-.05});assertSafe(fit);
 assert.match(fitMesh(garment(),body(),uv,triangles,undefined,{...DEFAULT_FIT,scale:Infinity}).reason,/Invalid/);
});

test('frame gate drops busy frames and rejects old completions after a media reset',()=>{
 const gate=new FrameGate(),old=gate.begin();assert.ok(old);assert.equal(gate.begin(),null);
 gate.reset();const current=gate.begin();assert.ok(current);assert.equal(gate.finish(old),false);assert.equal(gate.busy,true);
 assert.equal(gate.finish(current),true);assert.equal(gate.busy,false);assert.equal(gate.finish(current),false);
});


test('legacy Niya exports remain usable for photos without fabricated knee/ankle points',()=>{
 const b=body(),legacy={image:b.image,anchors:b.anchors};
 const frame=readBodyJson(legacy);
 assert.equal(frame.pose[12].x,b.anchors.shoulderLeft.x);
 assert.equal(frame.pose[28].visibility,0);
 assertSafe(fitMesh(garment(),frame,uv,triangles));
});
