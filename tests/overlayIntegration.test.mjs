import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require=createRequire(import.meta.url);

function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
const payload={image:{width:400,height:800},anchors:{shoulderLeft:{x:.3,y:.25},shoulderRight:{x:.7,y:.25},confidence:.95,clamped:false}};

function harness(measurements){
  const slots=[];let cursor=0,sequence=0;const calls=[];
  const Painter=()=>null;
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
      if(id.endsWith('/GarmentPartPainter'))return Painter;
      if(['/PhotoTryOnLayer','/BodyLandmarkOverlay'].some(s=>id.endsWith(s)))return()=>null;
      if(id.endsWith('/personPhotoAnalysis'))return{detectPersonForFit:photo=>{const task=deferred();calls.push({photo,...task});return task.promise;}};
      if(measurements && id.endsWith('/garmentBounds'))return{
        ...require('../src/lib/garmentBounds.ts'),measureGarmentMask:async()=>measurements,
      };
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
  const control=(type,label)=>{
    const elements=nodes(render());
    const wrapper=elements.find(node=>node.type==='label'&&text(node).trim().startsWith(label));
    return nodes(wrapper).find(node=>node.type===type) ?? elements.find(node=>node.type===type &&
      (node.props['aria-label']===label || node.props.id && node.props.id===wrapper?.props.htmlFor));
  };
  const upload=(kind,name)=>nodes(render()).find(n=>n.props?.label===`Choose ${kind} ${kind==='person'?'photo':'image'}`).props.onSelect({name,type:'image/png',size:10});
  const saveMask=async()=>{
    const painter=nodes(render()).find(node=>node.type===Painter);
    await painter.props.onSave('test-mask');
    painter.props.onContinue();
  };
  const result=(extraAnchors={})=>{
    const json={...payload,anchors:{...payload.anchors,...extraAnchors}};
    return{json,landmarks:require('../src/lib/overlayWarp.ts').parsePersonLandmarkJson(json)};
  };
  return{render,nodes,text,button,control,upload,saveMask,calls,result};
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

async function shirtLengthHarness() {
  const { width, height } = payload.image;
  const h = harness({
    mask: { width, height, data: new Uint8ClampedArray(width * height * 4) },
    bounds: [],
    rows: [200, 650].map(y => ({
      y, leftX: 100, rightX: 300, width: 200, centerX: 200,
      yPercent: y / height * 100, leftPercent: 25, rightPercent: 75,
    })),
    anchors: { neckline: null, shoulders: { left: { x: 100, y: 200 }, right: { x: 300, y: 200 } } },
    profiles: { neckline: [], shoulders: { left: [], right: [] } },
  });
  h.upload('person','p.png');
  h.upload('garment','g.png');
  await h.saveMask();
  return h;
}

const lengthSelect = h => h.control('select', 'Shirt length');
const lengthValue = h => h.control('input', 'length (1.00 = original)').props.value;
const chooseLength = (h, value) => lengthSelect(h).props.onChange({ target: { value }, currentTarget: { value } });

async function detectShirtFit(h) {
  h.button('Detect and fit shirt').props.onClick();
  h.calls[0].resolve(h.result({ hipCenter: { x: 0.5, y: 0.6 } }));
  await new Promise(setImmediate);
}

test('shirt length defaults to original and changes an applied fit without detecting again', async () => {
  const h = await shirtLengthHarness();
  assert.equal(lengthSelect(h).props.value, 'original');
  assert.deepEqual(h.nodes(lengthSelect(h)).filter(node => node.type === 'option').map(option =>
    [option.props.value, h.text(option)]), [['original', 'Original length'], ['hips', 'Fit to hips']]);

  await detectShirtFit(h);
  assert.equal(lengthValue(h), 1);
  assert.doesNotMatch(h.text(h.render()), /Hem fitted/);
  const fittedY = h.control('input', 'y:');
  // The 160px shoulder line gets a 6.4px lift in the 800px-high preview.
  assert.ok(Math.abs(fittedY.props.value - (0.45 - 6.4 / 800)) < 1e-8);
  fittedY.props.onChange({ target: { value: '0.41' } });

  chooseLength(h, 'hips');
  assert.notEqual(lengthValue(h), 1);
  assert.equal(h.control('input', 'y:').props.value, 0.41);
  assert.match(h.text(h.render()), /Hem fitted/);
  chooseLength(h, 'original');
  assert.equal(lengthValue(h), 1);
  assert.doesNotMatch(h.text(h.render()), /Hem fitted/);
  assert.equal(h.calls.length, 1);
});

test('detect and fit uses the hip-length preference selected before detection', async () => {
  const h = await shirtLengthHarness();
  chooseLength(h, 'hips');
  assert.equal(lengthSelect(h).props.value, 'hips');
  assert.equal(h.calls.length, 0);
  assert.equal(lengthValue(h), 1);

  await detectShirtFit(h);
  assert.equal(h.calls.length, 1);
  assert.match(h.text(h.render()), /Hem fitted/);
  assert.notEqual(lengthValue(h), 1);

  h.upload('garment','replacement.png');
  assert.equal(lengthSelect(h).props.value, 'original');
  assert.equal(lengthValue(h), 1);
  assert.equal(h.calls.length, 1);
});
