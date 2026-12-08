import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function parserHarness() {
  const workers=[], timers=new Map(); let tick=0;
  const url=new URL('../src/lib/photoTryOnParsing.ts',import.meta.url);
  const source=readFileSync(url,'utf8').replaceAll('import.meta.url',JSON.stringify(url.href));
  const module={exports:{}};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
    module,exports:module.exports,require:()=>({parseFashionClasses:async()=>new Uint8Array(4)}),
    URL,Uint8Array,Uint8ClampedArray,Map,Promise,Error,
    setTimeout:(fn)=>{timers.set(++tick,fn);return tick;},clearTimeout:(id)=>timers.delete(id),
    Worker:class {constructor(){workers.push(this);}postMessage(message){this.message=message;}terminate(){this.stopped=true;}},
  });
  const image={width:2,height:2,data:new Uint8ClampedArray(16)};
  const canvas={getContext:()=>({getImageData:()=>image})};
  return {...module.exports,workers,timers,canvas};
}

test('person parsing returns the worker result and clears its timeout',async()=>{
  const h=parserHarness(), result=h.parsePersonPhoto(h.canvas), worker=h.workers[0];
  worker.onmessage({data:{id:worker.message.id,human:new Uint8Array(4),pose:null}});
  assert.equal((await result).human.length,4);
  assert.equal(h.timers.size,0);
});

test('a stuck worker times out, rejects queued work, and permits a fresh retry',async()=>{
  const h=parserHarness();
  const a=h.parsePersonPhoto(h.canvas),b=h.parsePersonPhoto(h.canvas);
  const rejected=Promise.all([assert.rejects(a,/timed out/),assert.rejects(b,/timed out/)]);
  [...h.timers.values()][0](); await rejected;
  assert.equal(h.workers[0].stopped,true); assert.equal(h.timers.size,0);
  const retry=h.parsePersonPhoto(h.canvas),worker=h.workers[1];
  worker.onmessage({data:{id:worker.message.id,human:new Uint8Array(4),pose:null}});
  await retry;
});

test('worker errors and invalid masks surface as useful failures',async()=>{
  const h=parserHarness();
  const a=h.parsePersonPhoto(h.canvas);
  h.workers[0].onerror({message:'model could not load'});
  await assert.rejects(a,/model could not load/);
  const b=h.parsePersonPhoto(h.canvas),worker=h.workers[1];
  worker.onmessage({data:{id:worker.message.id,human:new Uint8Array(1)}});
  await assert.rejects(b,/invalid mask/);
  assert.equal(h.timers.size,0);
});
