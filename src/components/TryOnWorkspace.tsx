"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState, type KeyboardEvent } from "react";

const LiveTryOn = dynamic(() => import("./LiveGarmentTryOn"), { ssr: false, loading: () => <p role="status">Loading live try-on…</p> });
const PhotoTryOn = dynamic(() => import("./PhotoGarmentTryOn"), { ssr: false, loading: () => <p role="status">Loading photo try-on…</p> });
export type TryOnMode = "live" | "photo";

export default function TryOnWorkspace({ initialMode = "live", embedded = false, selectedImageSrc, partMaskSrc = null }: {
  initialMode?: TryOnMode; embedded?: boolean; selectedImageSrc?: string; partMaskSrc?: string | null;
}) {
  const [embeddedMode, setMode] = useState<TryOnMode>(initialMode);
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
        {mode === value && (value === "live" ? <LiveTryOn selectedImageSrc={selectedImageSrc} partMaskSrc={partMaskSrc} /> : <PhotoTryOn embedded selectedImageSrc={selectedImageSrc} partMaskSrc={partMaskSrc} />)}
      </section>)}
      <p className="mt-4 text-xs text-slate-600">Switching modes releases the camera and clears that mode’s unsaved preview. Save your image or JSON first.</p>
    </div>
  </Container>;
}
