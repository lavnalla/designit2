import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/components/TryOnWorkspace.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
});
const module = { exports: {} };
let requestedMode = null;
vm.runInNewContext(outputText, {
  module, exports: module.exports,
  require: (id) => {
    if (id === "next/dynamic") return (loader) => {
      if (String(loader).includes("GarmentDetector")) return () => React.createElement("div", { "data-detector": "garment" });
      const kind = String(loader).includes("LiveGarmentTryOn") ? "live" : String(loader).includes("FaceOnDressTryOn") ? "face" : "photo";
      return (props) => React.createElement("div", {
        "data-preview": kind, "data-camera": props.camera ? "yes" : undefined,
        "data-garment": props.selectedImageSrc ?? props.garmentSrc ?? undefined, "data-mask": props.partMaskSrc ?? props.maskSrc ?? undefined,
      });
    };
    if (id === "next/link") return ({ href, children, ...props }) => React.createElement("a", { ...props, href }, children);
    if (id === "next/navigation") return { useSearchParams: () => ({ get: () => requestedMode }) };
    return require(id);
  },
});
const render = (props, queryMode = null) => {
  requestedMode = queryMode;
  return renderToStaticMarkup(React.createElement(module.exports.default, props));
};

test("Studio photo entry opens the face try-on on the rendered design and its mask, the fitted one offered too", () => {
  const html = render({ embedded: true, initialMode: "photo", selectedImageSrc: "studio-render.png", partMaskSrc: "studio-regions.png" });
  assert.match(html, /id="tryon-tab-photo"[^>]*aria-selected="true"/);
  assert.match(html, /data-preview="face" data-garment="studio-render.png" data-mask="studio-regions.png"/);
  assert.doesNotMatch(html, /data-camera/);
  assert.match(html, /aria-label="Photo try-on way"[\s\S]*The garment fitted on my photo/);
  assert.doesNotMatch(html, /data-preview="live"|<main|Open design editor/);
});

test("Studio webcam entry selects Live: the face try-on by camera, on the same design and mask", () => {
  const html = render({ embedded: true, initialMode: "live", selectedImageSrc: "studio-render.png", partMaskSrc: "studio-regions.png" });
  assert.match(html, /id="tryon-tab-live"[^>]*aria-selected="true"/);
  assert.match(html, /data-preview="face" data-camera="yes" data-garment="studio-render.png" data-mask="studio-regions.png"/);
  assert.match(html, /aria-label="Live try-on way"[\s\S]*The garment on my camera/);
  assert.doesNotMatch(html, /data-preview="photo"/);
});

test("standalone photo page remains available without a Studio garment", () => {
  const html = render({ initialMode: "photo" });
  assert.match(html, /<main/);
  assert.match(html, /Open design editor/);
  assert.match(html, /data-preview="face"/);
  assert.doesNotMatch(html, /data-garment|data-mask/);
});

test("standalone navigation follows the URL when the component's initial mode is stale", () => {
  assert.match(render({ initialMode: "live" }, "photo"), /id="tryon-tab-photo"[^>]*aria-selected="true"[\s\S]*data-preview="face"/);
  assert.match(render({ initialMode: "photo" }, "live"), /id="tryon-tab-live"[^>]*aria-selected="true"[\s\S]*data-preview="face" data-camera="yes"/);
});

test("embedded Studio mode stays independent of the surrounding page query", () => {
  assert.match(render({ embedded: true, initialMode: "photo" }, "live"), /id="tryon-tab-photo"[^>]*aria-selected="true"/);
});

test("standalone page offers garment extraction as its own step above the try-on; Studio entry does not", () => {
  assert.match(render({ initialMode: "photo" }), /data-detector="garment"[\s\S]*data-preview="photo"/);
  assert.match(render({ initialMode: "live" }, "live"), /data-detector="garment"/);
  assert.doesNotMatch(render({ embedded: true, initialMode: "photo", selectedImageSrc: "studio-render.png" }), /data-detector/);
});
