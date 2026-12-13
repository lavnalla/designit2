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
vm.runInNewContext(outputText, {
  module, exports: module.exports,
  require: (id) => {
    if (id === "next/dynamic") return (loader) => {
      const kind = String(loader).includes("LiveGarmentTryOn") ? "live" : "photo";
      return (props) => React.createElement("div", { "data-preview": kind, "data-garment": props.selectedImageSrc, "data-mask": props.partMaskSrc });
    };
    if (id === "next/link") return ({ href, children, ...props }) => React.createElement("a", { ...props, href }, children);
    return require(id);
  },
});
const render = (props) => renderToStaticMarkup(React.createElement(module.exports.default, props));

test("Studio photo entry selects the real photo workflow and transfers the rendered design and mask", () => {
  const html = render({ embedded: true, initialMode: "photo", selectedImageSrc: "studio-render.png", partMaskSrc: "studio-regions.png" });
  assert.match(html, /id="tryon-tab-photo"[^>]*aria-selected="true"/);
  assert.match(html, /data-preview="photo" data-garment="studio-render.png" data-mask="studio-regions.png"/);
  assert.doesNotMatch(html, /data-preview="live"|<main|Open design studio/);
});

test("Studio webcam entry selects Live and keeps the same asset contract", () => {
  const html = render({ embedded: true, initialMode: "live", selectedImageSrc: "studio-render.png", partMaskSrc: "studio-regions.png" });
  assert.match(html, /id="tryon-tab-live"[^>]*aria-selected="true"/);
  assert.match(html, /data-preview="live" data-garment="studio-render.png" data-mask="studio-regions.png"/);
  assert.doesNotMatch(html, /data-preview="photo"/);
});

test("standalone photo page remains available without a Studio garment", () => {
  const html = render({ initialMode: "photo" });
  assert.match(html, /<main/);
  assert.match(html, /Open design studio/);
  assert.match(html, /data-preview="photo"/);
  assert.doesNotMatch(html, /data-garment|data-mask/);
});
