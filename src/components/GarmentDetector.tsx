"use client";

// Garment extraction for the standalone try-on workspace, a step of its own above the try-on tabs. Upload any
// picture (a product shot, an outfit photo, a photo of someone wearing it) and the garments in it are found and
// cut out in the browser (sourceObjects.ts, garments only). The chosen garment's parts are then detected on the
// cut-out (garmentSegmenter.ts), including the back of the garment where the photo shows it through the neck
// opening: the back neck, and the back part (everything between the back neck and the front neck)
// (garmentBounds.ts findBackOfNeck). The cut-out and its part mask go to the try-on; with "hide" on, the back
// pieces are marked as neck opening (magenta) in that mask, which the Photo try-on cuts away when fitting.

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { findSourceObjects, type SourceObject } from "../lib/sourceObjects";
import { detectGarmentParts, fashionModelError, preloadFashionModel } from "../lib/garmentSegmenter";
import { analyseBack, BACK_INSIDE_TINT, BACK_NECK_TINT, type BackAnalysis as Analysis, type BackPoint as Point } from "../lib/garmentBack";
import { findHemOnModel } from "../lib/modelHem";

// (hemOnBody: where its hem was on the person wearing it in the photo, as a place on the body; see bodyLength)
// (photoSrc: the photo it was extracted from, a model wearing it or not)
export type DetectedGarment = { src: string; label: string; maskSrc: string | null; hemOnBody?: number | null; photoSrc?: string | null };

const imageTypes = "image/png,image/jpeg,image/webp";
const MAX_BYTES = 20 * 1024 * 1024;
const swatch = (rgb: number[]) => ({ backgroundColor: `rgb(${rgb.join(",")})` });

export default function GarmentDetector({ selectedSrc, onSelect, file = null, compact = false }: {
  selectedSrc?: string | null;
  onSelect: (garment: DetectedGarment | null) => void;
  // A garment image chosen somewhere else on the page (a try-on tab's own picker), extracted here like one chosen here
  file?: File | null;
  // Shown inside a try-on step, under its garment picker: no heading, description or upload button of its own
  // (the picker uploads), and a smaller preview
  compact?: boolean;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const partsRequestRef = useRef(0);
  const urlRef = useRef<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [objects, setObjects] = useState<SourceObject[]>([]);
  // Which extracted garment is chosen (its cut-out may have been filled in, so it is no longer the thumbnail's image)
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [hideBack, setHideBack] = useState(true);
  const hideBackRef = useRef(hideBack);
  // (Where the chosen garment's hem is on the person wearing it in the photo)
  const hemRef = useRef<number | null>(null);
  const send = (a: Analysis, hide: boolean) =>
    onSelect({ src: a.src, label: a.label, maskSrc: (hide && a.hiddenBackMaskSrc) || a.maskSrc, hemOnBody: hemRef.current, photoSrc: urlRef.current });
  const [error, setError] = useState<string | null>(null);

  // Load the clothing model while the page is idle, so the first extraction is quicker
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(() => preloadFashionModel(), { timeout: 3000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(() => preloadFashionModel(), 1500);
    return () => window.clearTimeout(handle);
  }, []);

  useEffect(() => {
    const requests = requestRef;
    const partsRequests = partsRequestRef;
    const urls = urlRef;
    return () => {
      requests.current += 1;
      partsRequests.current += 1;
      if (urls.current) URL.revokeObjectURL(urls.current);
    };
  }, []);

  // Second step, on the chosen cut-out: its parts, and the back of the garment if the photo shows it
  const choose = async (object: SourceObject) => {
    const { id, imageDataUrl: original, label } = object;
    const request = ++partsRequestRef.current;
    setChosenId(id);
    setAnalysing(true);
    const src = original;
    setAnalysis(null);
    onSelect(null);
    hemRef.current = null;
    // (Found alongside its parts: the person wearing it, if there's one)
    const hem = urlRef.current ? findHemOnModel(urlRef.current, object.bounds).catch(() => null) : Promise.resolve(null);
    try {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (request !== partsRequestRef.current) return;
      // (The garment as extracted: its shape isn't changed and nothing is filled in)
      const maskSrc = (await detectGarmentParts(src)).maskDataUrl;
      if (request !== partsRequestRef.current) return;
      const result = await analyseBack(src, label, maskSrc, []);
      if (request !== partsRequestRef.current) return;
      hemRef.current = await hem;
      if (request !== partsRequestRef.current) return;
      setAnalysis(result);
      send(result, hideBackRef.current);
    } catch (reason) {
      if (request !== partsRequestRef.current) return;
      console.warn("Garment part detection failed", reason);
      setAnalysis({ src, label, previewSrc: src, maskSrc: null, hiddenBackMaskSrc: null, frontNeckThrough: [], open: false, backNeck: false, backInside: false, error: "Its parts couldn't be detected; it's used as it is." });
      hemRef.current = await hem;
      if (request !== partsRequestRef.current) return;
      onSelect({ src, label, maskSrc: null, hemOnBody: hemRef.current, photoSrc: urlRef.current });
    } finally {
      if (request === partsRequestRef.current) setAnalysing(false);
    }
  };

  // The front neck held through new points: the back part worked out again (no new part detection)
  const refine = async (points: Point[]) => {
    const current = analysis;
    if (!current?.maskSrc) return;
    const request = ++partsRequestRef.current;
    setAnalysing(true);
    try {
      const result = await analyseBack(current.src, current.label, current.maskSrc, points);
      if (request !== partsRequestRef.current) return;
      setAnalysis(result);
      send(result, hideBackRef.current);
    } finally {
      if (request === partsRequestRef.current) setAnalysing(false);
    }
  };

  // A click on the preview: a point the front neck passes through, in 0-1 of the cut-out
  const addFrontNeckPoint = (event: MouseEvent<HTMLImageElement>) => {
    if (!analysis?.open || analysing) return;
    const img = event.currentTarget;
    const box = img.getBoundingClientRect();
    const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const shownW = img.naturalWidth * scale, shownH = img.naturalHeight * scale;
    const x = (event.clientX - box.left - (box.width - shownW) / 2) / shownW;
    const y = (event.clientY - box.top - (box.height - shownH) / 2) / shownH;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    void refine([...analysis.frontNeckThrough, { x, y }]);
  };

  const detect = async (file: File) => {
    if (!imageTypes.split(",").includes(file.type) || file.size > MAX_BYTES) {
      setError("Choose a PNG, JPEG or WebP image smaller than 20 MB.");
      return;
    }
    const request = ++requestRef.current;
    partsRequestRef.current += 1;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(file);
    urlRef.current = url;
    setFileName(file.name);
    setObjects([]);
    setAnalysis(null);
    setAnalysing(false);
    setError(null);
    setDetecting(true);
    onSelect(null);
    let found: SourceObject[] = [];
    try {
      // (A moment first, so "Extracting…" is on screen before the work starts)
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (request !== requestRef.current) return;
      found = await findSourceObjects(url, undefined, { garmentsOnly: true });
      if (request !== requestRef.current) return;
      setObjects(found);
      // (The clothing model's own failure said, as a phone has no console to look in)
      const modelError = fashionModelError();
      if (!found.length) {
        setError(
          modelError
            ? `The clothing model couldn't run on this device (${modelError}). Upload the garment directly in the try-on below.`
            : "No garment was found in this picture. Try a clearer photo, or upload the garment directly in the try-on below.",
        );
      }
    } catch (reason) {
      if (request !== requestRef.current) return;
      console.warn("Garment extraction failed", reason);
      setError(
        `Garment extraction failed (${reason instanceof Error ? reason.message : String(reason)}). Try another picture, or upload the garment directly in the try-on below.`,
      );
    } finally {
      if (request === requestRef.current) setDetecting(false);
    }
    // (Extraction first, then the parts of the garment found: of several, the biggest, so the try-on goes on
    // without a click; another can be chosen)
    if (request === requestRef.current && found.length) {
      void choose(found.reduce((biggest, object) => (object.pixelCount > biggest.pixelCount ? object : biggest)));
    }
  };

  // (After this render, not inside the effect itself; the panel scrolled into view so its choices are seen, unless
  // it's inside a try-on step, where the page stays put so the preview stays in view)
  const detectRef = useRef(detect);
  useEffect(() => { detectRef.current = detect; });
  useEffect(() => {
    if (!file) return;
    const timer = window.setTimeout(() => {
      if (!compact) sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      void detectRef.current(file);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [file, compact]);

  const status = detecting ? "Extracting the garment…" : analysing ? "Detecting the garment's parts and back…" : fileName ?? "No photo chosen";
  const backSummary = analysis && !analysis.error && (
    analysis.backNeck || analysis.backInside
      ? `Back of the garment found: ${[analysis.backNeck && "back neck", analysis.backInside && "back part"].filter(Boolean).join(" and ")}.`
      : "No back of the garment is visible in this photo."
  );

  return (
    <section ref={sectionRef} aria-label="Garment extraction" className={compact ? "mt-2" : "mb-6 rounded-2xl border border-[#c9973b]/25 bg-white p-4 shadow-sm sm:p-6"}>
      {!compact && <h2 className="font-serif text-2xl">Extract a garment from a photo</h2>}
      {!compact && <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
        Upload a product shot or an outfit photo. Each garment in it is found and cut out on your device, then its parts are detected, including the back neck and the back part (between the back and front neck) where the photo shows them. Choose one to try it on below.
      </p>}
      <div className={compact ? "flex flex-wrap items-center gap-3" : "mt-4 flex flex-wrap items-center gap-3"}>
        <input
          ref={inputRef}
          type="file"
          accept={imageTypes}
          hidden
          aria-label="Choose a photo to extract a garment from"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void detect(file);
          }}
        />
        {!compact && <button
          type="button"
          disabled={detecting}
          onClick={() => inputRef.current?.click()}
          className="min-h-11 rounded-full bg-[#0f1a3a] px-5 py-2 text-xs font-bold uppercase tracking-[0.14em] text-[#f3d98b] transition-colors hover:bg-[#24365b] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#a37625] disabled:opacity-60"
        >
          Extract garment
        </button>}
        <span className="text-sm text-slate-600" role="status" aria-live="polite">{status}</span>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {objects.length > 0 && (
        <div className={compact ? "mt-2 flex flex-col gap-3" : "mt-4 flex flex-col gap-4"}>
          {compact && objects.length > 1 && <p className="text-sm text-slate-600">Choose the garment to try on:</p>}
          <ul aria-label="Extracted garments" className={compact ? "grid grid-cols-4 gap-2" : "grid grid-cols-3 gap-3 sm:grid-cols-4"}>
            {objects.map((object) => {
              const selected = Boolean(selectedSrc) && chosenId === object.id;
              return (
                <li key={object.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    disabled={analysing}
                    onClick={() => {
                      if (selected) { partsRequestRef.current += 1; setAnalysis(null); onSelect(null); }
                      else void choose(object);
                    }}
                    className={`flex w-full flex-col items-center gap-2 rounded-xl border p-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8a641f] disabled:cursor-wait ${selected ? "border-[#0f1a3a] bg-[#faf6ec] ring-2 ring-[#c9973b]" : "border-slate-200 hover:bg-[#faf6ec]"}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- in-memory data URL cut-out */}
                    <img src={object.imageDataUrl} alt="" className={compact ? "h-16 w-full object-contain" : "h-24 w-full object-contain"} />
                    <span>{object.label || "Item"}{selected ? " · selected" : ""}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {analysis && (
            <figure className="w-full max-w-md rounded-xl border border-slate-200 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- in-memory data URL preview */}
              <img src={analysis.previewSrc} alt="The chosen garment with its back neck and back part highlighted"
                onClick={addFrontNeckPoint}
                className={`mx-auto w-full object-contain ${compact ? "h-56" : "h-80 sm:h-96"} ${analysis.open ? "cursor-crosshair" : ""}`} />
              <figcaption className="mt-2 text-xs leading-5 text-slate-700">
                {(analysis.backNeck || analysis.backInside) && (
                  <span className="mb-1 flex flex-wrap gap-3">
                    {analysis.backNeck && <span className="inline-flex items-center gap-1"><span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={swatch(BACK_NECK_TINT)} />Back neck</span>}
                    {analysis.backInside && <span className="inline-flex items-center gap-1"><span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={swatch(BACK_INSIDE_TINT)} />Back part</span>}
                  </span>
                )}
                {analysis.error ?? backSummary}
                {analysis.open && (
                  <span className="mt-2 block">
                    {analysis.frontNeckThrough.length
                      ? "Front neck set by your points. Add more, or undo, to adjust it."
                      : "Back part wrong? Click along the front edge of the neckline (where the front fabric meets the back part), a few points from left to right. The front neck will pass through each point."}
                    {analysis.frontNeckThrough.length > 0 && (
                      <span className="mt-1 flex gap-2">
                        <button type="button" disabled={analysing} className="rounded border border-slate-300 px-2 py-0.5 hover:bg-[#faf6ec] disabled:opacity-50"
                          onClick={() => void refine(analysis.frontNeckThrough.slice(0, -1))}>Undo point</button>
                        <button type="button" disabled={analysing} className="rounded border border-slate-300 px-2 py-0.5 hover:bg-[#faf6ec] disabled:opacity-50"
                          onClick={() => void refine([])}>Reset</button>
                      </span>
                    )}
                  </span>
                )}
                {analysis.hiddenBackMaskSrc && (
                  <label className="mt-2 flex items-center gap-2">
                    <input type="checkbox" checked={hideBack} onChange={(event) => {
                      const hide = event.target.checked;
                      setHideBack(hide); hideBackRef.current = hide; send(analysis, hide);
                    }} />
                    Hide the back neck and back part when trying on (photo try-on)
                  </label>
                )}
              </figcaption>
            </figure>
          )}
        </div>
      )}
    </section>
  );
}
