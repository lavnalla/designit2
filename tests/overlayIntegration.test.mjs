import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require=createRequire(import.meta.url);

function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
const payload={image:{width:400,height:800},anchors:{shoulderLeft:{x:.3,y:.25},shoulderRight:{x:.7,y:.25},confidence:.95,clamped:false}};

function harness(){
  const slots=[];let cursor=0,sequence=0;const calls=[];
  const hooks={
    useState(initial){const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return[slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value;}];},
    useRef(initial){const index=cursor++;if(!(index in slots))slots[index]={current:initial};return slots[index];},
    useEffect(){cursor++;},useId(){return 'id-'+cursor++;},
  };
  const module={exports:{}};
  const code=ts.transpileModule(readFileSync(new URL('../app/overlay-warp/page.tsx',import.meta.url),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},
  }).outputText;
  vm.runInNewContext(code,{
    module,exports:module.exports,console,Blob,setTimeout,Error,
    URL:{createObjectURL:()=>`blob:${++sequence}`,revokeObjectURL(){}},
    Image:class{naturalWidth=400;naturalHeight=800;set src(value){this._src=value;this.onload?.();}get src(){return this._src;}},
    require(id){
      if(id==='react')return hooks;
      if(['/GarmentPartPainter','/PhotoTryOnLayer','/BodyLandmarkOverlay'].some(s=>id.endsWith(s)))return()=>null;
      if(id.endsWith('/personPhotoAnalysis'))return{detectPersonForFit:photo=>{const task=deferred();calls.push({photo,...task});return task.promise;}};
      for(const name of ['overlayWarp','garmentBounds','shirtLandmarkFit','shirtLandmarkTorso'])if(id.endsWith('/'+name))return require('../src/lib/'+name+'.ts');
      return require(id);
    },
  });
  const render=()=>{cursor=0;return module.exports.default();};
  const nodes=(tree)=>{
    if(!tree||typeof tree!=='object')return[];
    if(Array.isArray(tree))return tree.flatMap(nodes);
    return[tree,...nodes(tree.props?.children)];
  };
  const text=node=>{if(node==null||typeof node==='boolean')return'';if(typeof node!=='object')return String(node);if(Array.isArray(node))return node.map(text).join('');return text(node.props?.children);};
  const button=label=>nodes(render()).find(n=>n.type==='button'&&text(n)===label);
  const upload=(kind,name)=>nodes(render()).find(n=>n.props?.label===`Choose ${kind} ${kind==='person'?'photo':'image'}`).props.onSelect({name,type:'image/png',size:10});
  const result=()=>({json:payload,landmarks:require('../src/lib/overlayWarp.ts').parsePersonLandmarkJson(payload)});
  return{render,nodes,text,button,upload,calls,result};
}

test('the real page connects detection to fitting without a JSON upload',async()=>{
  const h=harness();h.upload('person','p.png');h.upload('garment','g.png');
  h.button('Detect and fit shirt').props.onClick();
  assert.equal(h.calls.length,1);
  assert.equal(h.button('Detecting…').props.disabled,true);
  h.calls[0].resolve(h.result());await new Promise(setImmediate);
  assert.match(h.text(h.render()),/Body points ready/);
  assert.match(h.text(h.render()),/Shoulder joints fitted/);
  assert.equal(h.button('Download landmark JSON').props.disabled,false);
});

test('a result from an old person cannot attach to a replacement photo',async()=>{
  const h=harness();h.upload('person','old.png');
  const detecting=h.button('Detect body landmarks').props.onClick();
  h.upload('person','new.png');h.calls[0].resolve(h.result());await detecting;
  assert.doesNotMatch(h.text(h.render()),/Body points ready/);
  assert.equal(h.button('Download landmark JSON').props.disabled,true);
});

test('replacing the garment during detection retains body points and skips the stale fit',async()=>{
  const h=harness();h.upload('person','p.png');h.upload('garment','first.png');
  h.button('Detect and fit shirt').props.onClick();
  h.upload('garment','second.png');h.calls[0].resolve(h.result());await new Promise(setImmediate);
  assert.match(h.text(h.render()),/Body points ready/);
  assert.doesNotMatch(h.text(h.render()),/Shoulder joints fitted/);
});

test('detection failures stay visible and a real photo can retry without demo coordinates',async()=>{
  const h=harness();h.upload('person','p.png');h.upload('garment','g.png');
  h.button('Detect and fit shirt').props.onClick();h.calls[0].reject(new Error('No pose found'));await new Promise(setImmediate);
  assert.match(h.text(h.render()),/No pose found/);
  assert.ok(h.button('Detect and fit shirt'));
  assert.equal(h.button('Align to demo shoulders'),undefined);
  assert.equal(h.button('Fit Pants (illustrated demo only)'),undefined);
});
