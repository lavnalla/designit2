"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState, type KeyboardEvent } from "react";
import type { DetectedGarment } from "./GarmentDetector";

const LiveTryOn = dynamic(() => import("./LiveGarmentTryOn"), { ssr: false, loading: () => <p role="status">Loading live try-on…</p> });
const PhotoTryOn = dynamic(() => import("./PhotoGarmentTryOn"), { ssr: false, loading: () => <p role="status">Loading photo try-on…</p> });
const Detector = dynamic(() => import("./GarmentDetector"), { ssr: false, loading: () => <p role="status">Loading garment extraction…</p> });
const FaceTryOn = dynamic(() => import("./FaceOnDressTryOn"), { ssr: false, loading: () => <p role="status">Loading face try-on…</p> });
/** Photo try-on's two ways: the person's face put on the garment's photo, or the garment fitted onto their photo */
type PhotoWay = "face" | "fit";
export type TryOnMode = "live" | "photo";

export default function TryOnWorkspace({ initialMode = "live", embedded = false, selectedImageSrc, partMaskSrc = null }: {
  initialMode?: TryOnMode; embedded?: boolean; selectedImageSrc?: string; partMaskSrc?: string | null;
}) {
  const [embeddedMode, setMode] = useState<TryOnMode>(initialMode);
  // A garment extracted from an uploaded photo. On the standalone page it's the garment; in the Studio, one
  // chosen in a try-on tab takes the place of the Studio design
  const [extracted, setExtracted] = useState<DetectedGarment | null>(null);
  // A garment image chosen in a try-on tab: it goes through the same extraction and back detection
  const [garmentFile, setGarmentFile] = useState<File | null>(null);
  // (The face way first; in the Studio, its design fitted onto the photo as before)
  const [photoWay, setPhotoWay] = useState<PhotoWay>("face");
  // The extraction panel: always on the standalone page; in the Studio once a garment image is chosen in a tab
  const showDetector = (!embedded && !selectedImageSrc) || garmentFile !== null;
  const garmentSrc = extracted?.src ?? selectedImageSrc;
  // (The extracted garment's detected parts, back neck and inside back included, for fitting)
  const garmentMaskSrc = extracted ? extracted.maskSrc : selectedImageSrc ? partMaskSrc : null;
  // In the Studio its design is the garment: no picking one again
  const studioGarment = embedded && !!selectedImageSrc;
  const searchParams = useSearchParams();
  // Standalone navigation and the global header must agree with the URL, even when a
  // Next.js navigation reuses this component. The Studio's tabs remain local to its modal.
  const requestedMode = searchParams.get("mode");
  const mode: TryOnMode = embedded ? embeddedMode : requestedMode === null ? initialMode : requestedMode === "photo" ? "photo" : "live";
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const modes: TryOnMode[] = ["live", "photo"];
  function choose(next: TryOnMode) {
    setMode(next);
    if (!embedded) {
      const url = new URL(window.location.href); url.searchParams.set("mode", next); window.history.replaceState(null, "", url);
    }
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : event.key === "ArrowRight" || event.key === "ArrowLeft" ? 1 - index : null;
    if (next === null) return;
    event.preventDefault(); tabs.current[next]?.focus(); choose(modes[next]);
  }
  // Shown under the garment picker in each tab
  const extraction = showDetector ? <Detector selectedSrc={extracted?.src ?? null} onSelect={setExtracted} file={garmentFile} compact /> : null;
  const Container = embedded ? "div" : "main";
  return <Container data-testid="tryon-workspace" className={`${embedded ? "p-2 sm:p-4" : "min-h-screen px-4 pb-14 pt-8 sm:px-8"} bg-[#faf8f4] text-[#0f1a3a]`}>
    <div className="mx-auto max-w-6xl">
      {!embedded && <div className="mb-6 flex flex-wrap items-center justify-between gap-3 text-sm"><Link href="/" className="rounded underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4">← Home</Link><Link href="/studio" className="underline underline-offset-4">Open design editor</Link></div>}
      <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#8a641f]">Your virtual fitting room</p>
      <h1 className="mt-3 font-serif text-4xl sm:text-5xl">See it on you.</h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">Choose a camera or video preview, or use the original photo fitting workspace with garment regions, body detection and JSON controls.</p>
      <div role="tablist" aria-label="Try-on mode" className="my-7 flex w-fit max-w-full flex-wrap gap-2 rounded-2xl border border-[#c9973b]/40 bg-white p-2 shadow-sm">
        {modes.map((value, index) => <button key={value} ref={(element) => { tabs.current[index] = element; }} id={`tryon-tab-${value}`} role="tab" type="button" aria-selected={mode === value} aria-controls={`tryon-panel-${value}`} tabIndex={mode === value ? 0 : -1} onClick={() => choose(value)} onKeyDown={(event) => navigate(event, index)} className={`min-h-12 rounded-xl px-5 py-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8a641f] ${mode === value ? "bg-[#0f1a3a] text-[#f3d98b]" : "text-[#0f1a3a] hover:bg-[#faf6ec]"}`}>{value === "live" ? "Live Try-On" : "Photo Try-On"}</button>)}
      </div>
      {modes.map((value) => <section key={value} hidden={mode !== value} id={`tryon-panel-${value}`} role="tabpanel" aria-labelledby={`tryon-tab-${value}`} tabIndex={0} className="rounded-2xl border border-[#c9973b]/25 bg-white p-3 shadow-sm sm:p-6">
        {mode === value && <div role="radiogroup" aria-label={value === "live" ? "Live try-on way" : "Photo try-on way"} className="mb-5 flex w-fit flex-wrap gap-2 rounded-xl border border-[#c9973b]/40 p-1">
          {(value === "live"
            ? [["face", "My face on the garment's photo"], ["fit", "The garment on my camera"]] as const
            : [["face", "My face on the garment's photo"], ["fit", "The garment fitted on my photo"]] as const).map(([way, label]) => <button key={way} type="button" role="radio" aria-checked={photoWay === way} onClick={() => setPhotoWay(way)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${photoWay === way ? "bg-[#0f1a3a] text-[#f3d98b]" : "text-[#0f1a3a] hover:bg-[#faf6ec]"}`}>{label}</button>)}
        </div>}
        {mode === value && (value === "live" && photoWay === "face" ? <FaceTryOn camera garmentSrc={garmentSrc} maskSrc={garmentMaskSrc} photoSrc={extracted?.photoSrc ?? null} onGarmentFile={studioGarment ? undefined : setGarmentFile} extraction={extraction} />
          : value === "live" ? <LiveTryOn selectedImageSrc={garmentSrc} partMaskSrc={garmentMaskSrc} onGarmentFile={setGarmentFile} studioGarment={studioGarment} extraction={extraction} />
          : photoWay === "face" ? <FaceTryOn garmentSrc={garmentSrc} maskSrc={garmentMaskSrc} photoSrc={extracted?.photoSrc ?? null} onGarmentFile={studioGarment ? undefined : setGarmentFile} extraction={extraction} />
          : <PhotoTryOn embedded selectedImageSrc={garmentSrc} partMaskSrc={garmentMaskSrc} hemOnBody={extracted?.hemOnBody ?? null} onGarmentFile={setGarmentFile} studioGarment={studioGarment} extraction={extraction} />)}
      </section>)}
      <p className="mt-4 text-xs text-slate-600">Switching modes releases the camera and clears that mode’s unsaved preview. Save your image or JSON first.</p>
    </div>
  </Container>;
}
