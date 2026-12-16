import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
function linksFrom(component) {
  const source = readFileSync(new URL(`../src/components/${component}.tsx`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module, exports: module.exports, process: { env: {} },
    require: (id) => {
      if (id === "next/link") return ({ href, children, ...props }) => React.createElement("a", { ...props, href }, children);
      if (id === "next/navigation") return { usePathname: () => "/" };
      if (id === "lucide-react") return new Proxy({}, { get: () => () => null });
      if (id.endsWith("/fonts")) return { cormorant: { className: "font-test" }, hughIsLife: { className: "font-test" }, whisperingSignature: { className: "font-test" } };
      if (id === "./AdSlot") return () => null;
      if (id === "./CommunityShowcase") return { CommunityShowcase: () => null };
      return require(id);
    },
  });
  const html = renderToStaticMarkup(React.createElement(module.exports.default));
  return [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gs)].map((m) => ({ href: m[1], text: m[2].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim() }));
}
const landing = linksFrom("LandingPage"), header = linksFrom("SiteHeader"), footer = linksFrom("Footer");

test("every primary homepage action opens the new photo/live workspace directly", () => {
  for (const label of ["Start try-on", "Open try-on", "Try it on, free"]) {
    assert.deepEqual(landing.find((link) => link.text === label), { text: label, href: "/tryon?mode=photo" });
  }
  assert.equal(landing.find((link) => link.text === "Live Try-On")?.href, "/tryon?mode=live");
  assert.equal(landing.find((link) => link.text === "Photo Try-On")?.href, "/tryon?mode=photo");
});

test("header and footer expose the new workspace as the try-on entry", () => {
  assert.equal(header.find((link) => link.text === "Try It On")?.href, "/tryon?mode=photo");
  assert.equal(footer.find((link) => link.text === "Try-On")?.href, "/tryon?mode=photo");
});

test("the design editor is a separate explicit link rather than the try-on destination", () => {
  for (const links of [landing, header, footer]) {
    const editor = links.filter((link) => link.href === "/studio");
    assert.ok(editor.length > 0);
    assert.ok(editor.every((link) => /design editor/i.test(link.text)));
  }
});
