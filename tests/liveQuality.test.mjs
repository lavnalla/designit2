import test from 'node:test';
import assert from 'node:assert/strict';
import {makeBodyFrame,readBodyFrame,readGarmentProfile,DEFAULT_FIT} from '../src/tryon/schema.ts';
import {applyNeckOpening,necklineY,measureBodyNeck} from '../src/tryon/neck.ts';
import {foregroundAlpha,OCCLUSION,occlusionLabels} from '../src/tryon/occlusion.ts';
import {fitMesh,fabricVertexWeights} from '../src/tryon/meshFit.ts';
import {waistWithoutArms} from '../src/tryon/bodyMeasurements.ts';
import {fitGarmentSurface,visibleFabricTriangles} from '../src/tryon/surface.ts';
import * as THREE from 'three';
import {copyPaintedOpenings} from '../src/tryon/garmentAsset.ts';

function person(){
 const width=200,height=300,pose=Array.from({length:33},()=>({x:0,y:0,visibility:0,z:0}));
 for(const[i,x,y,z]of[[11,.7,.3,0],[12,.3,.3,0],[9,.48,.15,0],[10,.52,.15,0],[13,.8,.5,-.1],[14,.2,.5,-.1],[15,.6,.6,-.2],[16,.4,.6,-.2],[23,.65,.7,0],[24,.35,.7,0]])pose[i]={x,y,z,visibility:.99};
 const image={width,height,data:new Uint8ClampedArray(width*height*4)},human=new Uint8Array(width*height),confidence=new Uint8Array(width*height).fill(255);
 for(let y=54;y<80;y++)for(let x=88;x<=112;x++)human[y*width+x]=2;
 for(let y=80;y<230;y++)for(let x=45;x<=155;x++)human[y*width+x]=4;
 const body=makeBodyFrame(pose,width,height,1,10,human,confidence);
 return{image,human,pose,confidence,body};
}
function garment(){return readGarmentProfile({schema:'designit.garment',version:1,kind:'top',image:{width:200,height:300},bounds:{left:.1,top:.1,right:.9,bottom:.95},upper:{left:{x:.2,y:.2},right:{x:.8,y:.2}},waist:{left:{x:.25,y:.6},right:{x:.75,y:.6}},hem:{left:{x:.2,y:.9},right:{x:.8,y:.9}},sleeves:{left:null,right:null},crotch:null,neckline:{left:{x:.4,y:.2},right:{x:.6,y:.2},front:{x:.5,y:.28}}});}

test('neck targets come from visible high-confidence skin, and disappear when covered',()=>{
 const p=person();assert.ok(p.body.neck);assert.ok(p.body.neck.left.x<.5&&p.body.neck.right.x>.5);
 assert.ok(p.body.neck.front.y>p.body.neck.left.y);
 assert.ok(p.body.neck.front.y<=80/300,'The front collar target must stop at visible neck skin, not a guessed dip onto the original shirt');
 const hidden=p.human.slice();for(let i=0;i<hidden.length;i++)if(hidden[i]===2)hidden[i]=4;
 assert.equal(measureBodyNeck(p.pose,p.body.anchors,hidden,200,300,p.confidence),null);
 assert.equal(measureBodyNeck(p.pose,p.body.anchors,p.human,200,300,new Uint8Array(200*300)),null);
});

test('neck and relative depth survive the JSON contract without becoming metric measurements',()=>{
 const p=person(),frame=readBodyFrame(JSON.parse(JSON.stringify(p.body)));
 assert.deepEqual(frame.neck,p.body.neck);assert.equal(frame.pose[16].z,-.2);
 const bad=structuredClone(frame);bad.pose[16].z=NaN;assert.throws(()=>readBodyFrame(bad),/depth/);
});

test('source neck opening is cleared while the front rim and original pixels remain intact',()=>{
 const p=garment(),rgba=new Uint8ClampedArray(200*300*4).fill(255);
 const out=applyNeckOpening(rgba,200,300,p.neckline);
 assert.equal(out[(20*200+100)*4+3],0);
 assert.equal(out[(90*200+100)*4+3],255);
 assert.equal(out[(20*200+20)*4+3],255);
 assert.equal(rgba[(20*200+100)*4+3],255);
 assert.ok(Math.abs(necklineY(p.neckline,.5)-.28)<1e-9);
});

test('neckline pins move independently of outer shoulders and collar has nonzero depth',()=>{
 const p=person(),g=garment();assert.ok(p.body.neck);
 const uv=new Float32Array([.2,.8,.8,.8,.4,.8,.6,.8,.5,.72]);
 const fit=fitMesh(g,p.body,uv,[],undefined,{...DEFAULT_FIT,neckEase:1});
 assert.ok(!('reason'in fit));assert.ok([...fit.vertices].every(Number.isFinite));
 const center=(p.body.neck.left.x+p.body.neck.right.x)/2;
 assert.ok(Math.abs(fit.vertices[12]-center)<1e-6);
 assert.ok(fit.vertices[14]>fit.vertices[2]);
 const shallow=fitMesh(g,p.body,uv,[],undefined,{...DEFAULT_FIT,collarDepth:0,neckEase:1});
 assert.ok(fit.vertices[14]>shallow.vertices[14]);
});

test('missing neck measurements preserve a usable fit and explicitly pause collar wrapping',()=>{
 const p=person();p.body.neck=null;
 const fit=fitMesh(garment(),p.body,new Float32Array([.2,.8,.8,.8,.5,.72]),[]);
 assert.ok(!('reason'in fit));assert.match(fit.status,/collar wrap is paused/);
});

test('new garment sleeves occlude forearms, while visible hands and hair stay in front',()=>{
 const body=person().body,p=garment(),labels=new Uint8Array([OCCLUSION.FOREARM,OCCLUSION.HAND,OCCLUSION.HAIR,OCCLUSION.NONE]);
 const regions=new Uint8ClampedArray([255,0,0,255,255,0,0,255,0,255,0,255,0,255,0,255]);
 const out=foregroundAlpha(labels,4,1,regions,4,1,body,p,DEFAULT_FIT);
 assert.deepEqual([out[3],out[7],out[11],out[15]],[0,255,255,0]);
});

test('front collar fabric wins over neck pixels below the measured opening',()=>{
 const p=person(),g=garment(),labels=new Uint8Array(4).fill(OCCLUSION.NECK),regions=new Uint8ClampedArray(16);
 for(let i=0;i<4;i++)regions.set([0,0,255,255],i*4);
 // At x=.5, bottom row is below the neck opening.
 const out=foregroundAlpha(labels,1,4,regions,1,4,p.body,g,DEFAULT_FIT);
 assert.equal(out[15],0);assert.equal(out[3],0);
});

test('semantic masks reject uncertain pixels and limbs known to be behind the torso',()=>{
 const p=person(),i=40*200+100;
 p.human[i]=3;p.image.data.set([100,80,60,255],i*4);
 assert.equal(occlusionLabels(p,p.body,p.confidence)[i],OCCLUSION.FACE);
 p.confidence[i]=10;
 assert.equal(occlusionLabels(p,p.body,p.confidence)[i],OCCLUSION.NONE);
 const arm=165*200+60;p.human[arm]=2;p.image.data.set([100,80,60,255],arm*4);
 assert.equal(occlusionLabels(p,p.body,p.confidence)[arm],OCCLUSION.FOREARM);
 p.pose[14].z=.3;p.pose[16].z=.3;
 assert.equal(occlusionLabels(p,p.body,p.confidence)[arm],OCCLUSION.NONE);
 assert.throws(()=>foregroundAlpha(new Uint8Array(2),3,3,new Uint8ClampedArray(4),1,1,p.body,garment(),DEFAULT_FIT),/dimensions/);
});

test('sleeve fabric receives arm-relative depth rather than always sitting behind the torso',()=>{
 const p=person(),g=garment();g.neckline=null;
 g.sleeves.left={shoulder:g.upper.left,cuff:{x:.05,y:.4}};
 const parts=new Uint8ClampedArray(200*300*4);
 for(let i=0;i<200*300;i++)parts.set([255,0,0,255],i*4);
 const uv=new Float32Array([.05,.6]);
 const front=fitMesh(g,p.body,uv,[],parts);
 p.pose[14].z=.2;p.pose[16].z=.3;
 const back=fitMesh(g,p.body,uv,[],parts);
 assert.ok(!('reason'in front)&&!('reason'in back));
 assert.ok(front.vertices[2]>back.vertices[2]);
 assert.ok(front.vertices[2]>0&&back.vertices[2]<0);
});

test('a traced source neckline follows its actual opening rather than a guessed three-point parabola',()=>{
 const n={left:{x:.3,y:.1},right:{x:.7,y:.1},front:{x:.5,y:.3},curve:[{x:.3,y:.1},{x:.4,y:.27},{x:.5,y:.3},{x:.6,y:.27},{x:.7,y:.1}]};
 assert.equal(necklineY(n,.4),.27);
 const p=garment();p.neckline=n;assert.deepEqual(readGarmentProfile(p).neckline.curve,n.curve);
 const bad=structuredClone(p);bad.neckline.curve[2].x=.35;assert.throws(()=>readGarmentProfile(bad),/curve/);
});

test('3D sleeve validation accepts a real turn away from the camera but rejects a collapsed surface',async()=>{
 const{keepFabricArea3D}=await import('../src/tryon/fabricWarp.ts');
 const base=new Float32Array([0,0,0,1,0,0,0,1,0]);
 const bent=new Float32Array([0,0,0,1,0,0,0,-1,1]);
 assert.equal(keepFabricArea3D(base,bent,[0,1,2],1),1);
 const collapsed=new Float32Array(9).fill(.5);
 assert.ok(keepFabricArea3D(base,collapsed,[0,1,2],1)<1);
});

test('resting arms are excluded from the waist measurement and crossed arms invalidate it',()=>{
 const p=person(),a={...p.body.anchors,chestCenter:{x:.5,y:.3},hipCenter:{x:.5,y:.7},hipLeft:{x:.35,y:.7},hipRight:{x:.65,y:.7},waistLeft:{x:.2,y:.6},waistRight:{x:.8,y:.6},shoulderWidth:.4};
 for(const[i,x,y]of[[14,.25,.5],[16,.25,.7],[13,.75,.5],[15,.75,.7]])p.pose[i]={x,y,visibility:.99};
 const trim=waistWithoutArms(a,p.pose,200,300);
 assert.ok(trim.left.x>.25&&trim.right.x<.75);
 p.pose[14].x=.5;p.pose[16].x=.5;
 assert.deepEqual(waistWithoutArms(a,p.pose,200,300),{left:null,right:null});
});

test('the upper collar map joins the unchanged waist at a steep traced neckline sidewall',()=>{
 const p=person(),g=garment();g.neckline={...g.neckline,curve:[{x:.4,y:.2},{x:.42,y:.27},{x:.5,y:.28},{x:.58,y:.27},{x:.6,y:.2}]};
 const uv=new Float32Array([.42,.4]);
 const withNeck=fitMesh(g,p.body,uv,[],undefined,DEFAULT_FIT,'body');
 const flat=fitMesh({...g,neckline:null},p.body,uv,[],undefined,DEFAULT_FIT,'body');
 assert.ok(!('reason'in withNeck)&&!('reason'in flat));
 assert.deepEqual(withNeck.vertices.slice(0,2),flat.vertices.slice(0,2));
});

test('transparent vertices just outside a sleeve inherit its panel instead of tearing the silhouette',()=>{
 const g=garment();g.neckline=null;g.sleeves.left={shoulder:g.upper.left,cuff:{x:.05,y:.4}};
 const parts=new Uint8ClampedArray(200*300*4);
 for(let y=60;y<120;y++)for(let x=20;x<90;x++)parts.set([255,0,0,255],(y*200+x)*4);
 for(let y=60;y<250;y++)for(let x=90;x<160;x++)parts.set([0,255,0,255],(y*200+x)*4);
 const fit=fabricVertexWeights(g,parts,new Float32Array([.08,.7,.12,.7,.46,.7]));
 assert.deepEqual([...fit.regions],[1,1,0]);
 assert.ok(fit.weights[0]>.8&&fit.weights[1]>.8);
});

test('the assembled visible surface cannot invert at part boundaries even with crossing arms and depth',()=>{
 const g=garment();g.sleeves={left:{shoulder:g.upper.left,cuff:{x:.05,y:.45}},right:{shoulder:g.upper.right,cuff:{x:.95,y:.45}}};
 const parts=new Uint8ClampedArray(200*300*4);
 for(let y=30;y<285;y++)for(let x=10;x<190;x++)parts.set(x<60||x>140?[255,0,0,255]:[0,255,0,255],(y*200+x)*4);
 const geometry=new THREE.PlaneGeometry(1,1,80,96),uv=geometry.attributes.uv.array,indices=geometry.index.array;
 const active=visibleFabricTriangles(g,parts,uv,indices);
 const area=(v,a,b,c)=>(v[b*3]-v[a*3])*(v[c*3+1]-v[a*3+1])-(v[b*3+1]-v[a*3+1])*(v[c*3]-v[a*3]);
 for(const[x,y,z]of[[.1,.5,-.3],[.8,.2,-.2],[.5,.4,.3]]){
  const p=person();p.body.pose[14]={x,y,z,visibility:.99};p.body.pose[16]={x:.9,y:.3,z:-.4,visibility:.99};
  const baseline=fitMesh({...g,neckline:null},p.body,uv,indices,parts,DEFAULT_FIT,'body');
  const fit=fitGarmentSurface(g,p.body,uv,indices,parts,DEFAULT_FIT);
  const noSleeves=fitGarmentSurface({...g,sleeves:{left:null,right:null}},p.body,uv,indices,parts,DEFAULT_FIT);
  assert.ok(!('reason'in fit)&&!('reason'in baseline));assert.ok([...fit.vertices].every(Number.isFinite));
  let nearest=0,error=Infinity;for(let j=0;j<uv.length/2;j++){const d=Math.abs(uv[j*2]-.5)+Math.abs(uv[j*2+1]-.72);if(d<error){error=d;nearest=j;}}
  assert.ok(!('reason'in noSleeves));assert.ok(Math.abs(fit.vertices[nearest*3+1]-noSleeves.vertices[nearest*3+1])<1e-5,'A sleeve safety limit must not reset the fitted front neckline');
  for(let i=0;i<active.length;i+=3){const[a,b,c]=active.slice(i,i+3);assert.ok(area(fit.vertices,a,b,c)/area(baseline.vertices,a,b,c)>=.039);}
 }
 geometry.dispose();
});

test('stable foreground layering cannot erase torso fabric with a forearm or neck estimate',()=>{
 const p=person(),g=garment(),labels=new Uint8Array([OCCLUSION.FOREARM,OCCLUSION.NECK,OCCLUSION.HAND,OCCLUSION.HAIR]);
 const regions=new Uint8ClampedArray(16);for(let i=0;i<4;i++)regions.set([0,255,0,255],i*4);
 const matte=foregroundAlpha(labels,4,1,regions,4,1,p.body,g,DEFAULT_FIT,'hands');
 assert.deepEqual([matte[3],matte[7],matte[11],matte[15]],[0,0,255,255]);
 const bad=120*200+100;p.human[bad]=1;
 assert.equal(occlusionLabels(p,p.body,p.confidence)[bad],OCCLUSION.NONE);
});

test('explicit openings remain readable after the saved region mask is transferred to the worker',()=>{
 const parts=new Uint8ClampedArray([255,0,255,255,0,255,0,255]);
 const openings=copyPaintedOpenings(parts);
 structuredClone(parts,{transfer:[parts.buffer]});
 assert.equal(parts.byteLength,0);
 assert.deepEqual([...openings],[1,0]);
 assert.equal(copyPaintedOpenings(new Uint8ClampedArray([0,255,0,255])),null);
});
