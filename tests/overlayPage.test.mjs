import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as THREE from "three";

// Render the real page's initial state. The painter is not open in this state;
// substituting its module keeps this test independent of model/browser downloads.
const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/components/PhotoGarmentTryOn.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
});
const module = { exports: {} };
const geometryHook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/\/shirtLandmark(?:Fit|Torso)\.ts$/.test(context.parentURL ?? "") &&
        ["./overlayWarp", "./shirtLandmarkTorso"].includes(specifier)) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});
vm.runInNewContext(outputText, {
  module, exports: module.exports,
  require: (id) => {
    if (id === "three") return THREE;
    if (id.endsWith("/GarmentPartPainter")) return () => null;
    if (id.endsWith("/PhotoTryOnLayer")) return () => null;
    if (id.endsWith("/BodyLandmarkOverlay")) return () => null;
    if (id.endsWith("/personPhotoAnalysis")) return { detectPersonForFit: () => { throw new Error("Detection must be triggered by the user"); } };
    if (id.endsWith("/overlayWarp")) return require("../src/lib/overlayWarp.ts");
    if (id.endsWith("/garmentBounds")) return require("../src/lib/garmentBounds.ts");
    if (id.endsWith("/shirtLandmarkFit")) return require("../src/lib/shirtLandmarkFit.ts");
    if (id.endsWith("/shirtLandmarkTorso")) return require("../src/lib/shirtLandmarkTorso.ts");
    return require(id);
  },
}, { filename: "overlay-warp-page.cjs" });
geometryHook.deregister();
const html = renderToStaticMarkup(React.createElement(module.exports.default));

test("photo setup offers uploads and fitting without sample or analysis controls", () => {
  assert.match(html, /Person: not loaded/);
  assert.match(html, /Garment: not loaded/);
  assert.match(html, /Choose person photo/);
  assert.match(html, /Choose garment image/);
  assert.match(html, /Choose landmark JSON for this photo/);
  assert.match(html, /Detect and fit shirt/);
  assert.doesNotMatch(html, /Load illustrated demo pair|Try demo images|Detect body landmarks|Download landmark JSON|Garment analysis/);
});

test("placement and warp controls remain disabled until images are loaded", () => {
  assert.match(html, /<fieldset[^>]*disabled=""/);
  assert.match(html, /Load both images to enable these controls/);
  assert.match(html, /Your preview will appear here/);
});

test("one disabled control covers shirt cleanup and arm layering until images are loaded", () => {
  assert.equal([...html.matchAll(/<input type="checkbox" disabled="" aria-describedby="photo-layers-help"/g)].length, 1);
  assert.match(html, /Clean up original shirt and keep crossed arms in front/);
  assert.match(html, /to enable shirt cleanup and arm layering/);
});
