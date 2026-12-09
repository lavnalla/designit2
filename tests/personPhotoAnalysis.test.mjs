import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const harness = globalThis.__personAnalysisHarness = { canvases:0, parses:0, fail:false };
registerHooks({load(url, context, nextLoad) {
  if(url.endsWith('/photoTryOnParsing.ts')) return {format:'module',shortCircuit:true,source:`
    export function toParseCanvas(photo) { globalThis.__personAnalysisHarness.canvases++; return {photo}; }
    export async function parsePersonPhoto(canvas) {
      const h=globalThis.__personAnalysisHarness; h.parses++;
      if(h.fail) throw new Error('model failed');
      return {canvas};
    }
  `};
  return nextLoad(url,context);
}});
const {getPersonPhotoSource}=await import('../src/lib/personPhotoAnalysis.ts');

test('detection, cleanup and arms share one source and inference for a photo',async()=>{
  const photo={};
  const [a,b,c]=await Promise.all([getPersonPhotoSource(photo),getPersonPhotoSource(photo),getPersonPhotoSource(photo)]);
  assert.equal(a,b); assert.equal(b,c);
  await a.person;
  assert.equal(harness.canvases,1); assert.equal(harness.parses,1);
  const replacement=await getPersonPhotoSource({}); await replacement.person;
  assert.notEqual(a,replacement);
  assert.equal(harness.parses,2);
});

test('a failed model request is evicted so the same photo can retry',async()=>{
  const photo={}; harness.fail=true;
  const bad=await getPersonPhotoSource(photo);
  await assert.rejects(bad.person,/model failed/);
  harness.fail=false;
  const retry=await getPersonPhotoSource(photo);
  assert.notEqual(bad,retry); await retry.person;
});
