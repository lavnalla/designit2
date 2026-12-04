import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as THREE from "three";

// Render the real page's initial state. The painter is not open in this state;
// substituting its module keeps this test independent of model/browser downloads.
const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../app/overlay-warp/page.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
});
const module = { exports: {} };
vm.runInNewContext(outputText, {
  module, exports: module.exports,
  require: (id) => {
    if (id === "three") return THREE;
    if (id.endsWith("/GarmentPartPainter")) return () => null;
    if (id.endsWith("/PhotoTryOnLayer")) return () => null;
    if (id.endsWith("/overlayWarp")) return require("../src/lib/overlayWarp.ts");
    if (id.endsWith("/garmentBounds")) return require("../src/lib/garmentBounds.ts");
    return require(id);
  },
}, { filename: "overlay-warp-page.cjs" });
const html = renderToStaticMarkup(React.createElement(module.exports.default));

test("unloaded images show setup instructions rather than failed measurements", () => {
  assert.match(html, /Person: not loaded/);
  assert.match(html, /Garment: not loaded/);
  assert.match(html, /Load a garment first/);
  assert.doesNotMatch(html, /profile points:|opening not detected|shoulder points not detected/);
});

test("placement and warp controls remain disabled until images are loaded", () => {
  assert.match(html, /<fieldset[^>]*disabled=""/);
  assert.match(html, /Load both images to enable these controls/);
  assert.match(html, /Your preview will appear here/);
});

test("one disabled control covers shirt cleanup and arm layering until images are loaded", () => {
  assert.equal([...html.matchAll(/<input type="checkbox" disabled="" aria-describedby="photo-layers-help"/g)].length, 1);
  assert.match(html, /Clean up original shirt and show forearms and hands/);
  assert.match(html, /Upload a real person photo and load a garment to enable shirt cleanup and arm layering/);
});
