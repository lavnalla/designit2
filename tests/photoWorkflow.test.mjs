import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {prepareGarment} from '../src/tryon/garmentCv.ts';
import {readGarmentProfile,makeBodyFrame,DEFAULT_FIT} from '../src/tryon/schema.ts';
import {fitGarmentSurface} from '../src/tryon/surface.ts';
const {cv}=await new Promise(resolve=>createRequire(import.meta.url)('@techstark/opencv-js').then(cv=>resolve({cv})));
function input(color=[250,250,250]){
 const width=64,height=96,rgba=new Uint8ClampedArray(width*height*4),silhouette=new Uint8Array(width*height),parts=new Uint8ClampedArray(rgba.length);
 for(let i=0;i<width*height;i++)rgba.set([...color,255],i*4);
 for(let y=8;y<88;y++)for(let x=12;x<52;x++){silhouette[y*width+x]=255;parts.set([0,255,0,255],(y*width+x)*4);}
 for(let y=25;y<65;y++)for(let x=28;x<36;x++)silhouette[y*width+x]=0; // open front
 silhouette[3*width+3]=255; // intentionally detached detail, too small for contour-area filtering
 silhouette[40*width+12]=96;silhouette[41*width+12]=4; // translucent edge
 parts.set([255,0,255,255],(30*width+20)*4); // conflicting legacy semantic opening
 return{width,height,rgba,parts,silhouette,kind:'custom',removeBackground:true,cleanupNeutralEdges:true};
}
test('authoritative cutouts preserve whites, darks, prints, holes, detached pieces and soft alpha without semantic erasure',()=>{
 for(const color of [[250,250,250],[10,10,10],[200,40,180],[50,110,40]]){
  const data=input(color),out=prepareGarment(cv,data);
  for(let i=0;i<data.silhouette.length;i++)assert.equal(out.rgba[i*4+3],data.silhouette[i],`alpha ${color} pixel ${i}`);
  assert.deepEqual([...out.rgba.slice((30*64+20)*4,(30*64+20)*4+3)],color);
  assert.deepEqual(out.profile.sleeves,{left:null,right:null});assert.equal(out.profile.neckline,null);assert.equal(out.profile.crotch,null);
  assert.deepEqual(readGarmentProfile(JSON.parse(JSON.stringify(out.profile))),out.profile);
 }
});
test('a cutout cannot restore pixels missing in the original alpha; input buffers remain unchanged',()=>{
 const data=input(),i=35*64+20;data.rgba[i*4+3]=0;data.rgba[(36*64+20)*4+3]=96;data.silhouette[36*64+20]=96;const before=data.rgba.slice();
 const out=prepareGarment(cv,data);assert.equal(out.rgba[i*4+3],0);assert.equal(out.rgba[(36*64+20)*4+3],96);assert.deepEqual(data.rgba,before);
 assert.throws(()=>prepareGarment(cv,{...data,silhouette:new Uint8Array(2)}),/Invalid/);
 assert.throws(()=>prepareGarment(cv,{...data,silhouette:new Uint8Array(64*96)}),/No usable/);
});
test('custom profiles round-trip attachment without topology constraints on the placement pair',()=>{
 const p=prepareGarment(cv,{...input(),attachment:'hips'}).profile;
 p.upper={left:{x:.2,y:.8},right:{x:.8,y:.81}};
 assert.equal(readGarmentProfile(p).attachment,'hips');
 assert.throws(()=>readGarmentProfile({...p,attachment:'head'}),/attachment/);
 assert.equal(readGarmentProfile({...p,attachment:undefined}).attachment,'shoulders');
});
function body(width=1280,height=720){
 const pose=Array.from({length:33},()=>({x:0,y:0,visibility:0}));
 pose[11]={x:.7,y:.3,visibility:.99};pose[12]={x:.3,y:.25,visibility:.99};
 pose[23]={x:.65,y:.7,visibility:.99};pose[24]={x:.35,y:.68,visibility:.99};
 const out=makeBodyFrame(pose,width,height,1,0);out.surfaceShoulders=null;out.anchors=null;return out;
}
test('custom fitting maps two source anchors exactly across source/target aspect ratios and preserves pixel-space proportions',()=>{
 for(const[w,h]of[[1280,720],[720,1280]]){
  const p=prepareGarment(cv,input()).profile,b=body(w,h),a=p.upper;
  const uv=[a.left.x,1-a.left.y,a.right.x,1-a.right.y,a.left.x,1-a.left.y-.2];
  const result=fitGarmentSurface(p,b,uv,[0,1,2],undefined,{...DEFAULT_FIT,ease:1});assert.ok(!('reason'in result));
  const v=result.vertices;
  assert.ok(Math.abs(v[0]-.3)<1e-6&&Math.abs(v[1]-.25)<1e-6);assert.ok(Math.abs(v[3]-.7)<1e-6&&Math.abs(v[4]-.3)<1e-6);
  const dx=(v[3]-v[0])*w,dy=(v[4]-v[1])*h,ex=(v[6]-v[0])*w,ey=(v[7]-v[1])*h;
  assert.ok(Math.abs((dx*ex+dy*ey)/(Math.hypot(dx,dy)*Math.hypot(ex,ey)))<1e-5);
  const expected=.2*p.image.height/((a.right.x-a.left.x)*p.image.width);
  assert.ok(Math.abs(Math.hypot(ex,ey)/Math.hypot(dx,dy)-expected)<1e-5);
 }
});
test('shoulder and hip attachments require only their real joints and reject unsafe adjustments',()=>{
 const p=prepareGarment(cv,input()).profile,b=body();b.pose[23].visibility=b.pose[24].visibility=0;
 assert.ok('vertices'in fitGarmentSurface(p,b,[.5,.5],[],undefined,DEFAULT_FIT));
 assert.match(fitGarmentSurface({...p,attachment:'hips'},b,[.5,.5],[],undefined,DEFAULT_FIT).reason,/hips/);
 const hips=body();hips.pose[11].visibility=hips.pose[12].visibility=0;
 assert.ok('vertices'in fitGarmentSurface({...p,attachment:'hips'},hips,[.5,.5],[],undefined,DEFAULT_FIT));
 assert.match(fitGarmentSurface(p,b,[.5,.5],[],undefined,{...DEFAULT_FIT,scale:NaN}).reason,/Invalid/);
});
