"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";

const MESSAGE = "We're still building DesignIt, so some features may change or not work yet.";
const HAZARD_STRIPES = "bg-[repeating-linear-gradient(-45deg,#ffd23f_0_22px,#1a1a1a_22px_44px)]";

// Shown across the public site and the studio while the product is still being built.
// The studio is exactly one viewport tall, so there the sign opens as a card over the workspace when
// the studio loads, then stays as a badge in the bottom-right corner (clear of the toolbar along the top).
export default function UnderConstructionBanner() {
  const pathname = usePathname();
  const [studioCardOpen, setStudioCardOpen] = useState(true);

  if (pathname.startsWith("/admin")) {
    return null;
  }

  if (pathname.startsWith("/studio")) {
    if (studioCardOpen) {
      return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-4">
          <div
            role="alertdialog"
            aria-labelledby="under-construction-title"
            aria-describedby="under-construction-message"
            className={`w-full max-w-md border-4 border-black p-3 shadow-2xl ${HAZARD_STRIPES}`}
          >
            <div className="bg-[#ffd23f] px-6 py-7 text-center text-black">
              <div aria-hidden="true" className="text-5xl leading-none">🚧</div>
              <h2 id="under-construction-title" className="mt-3 text-3xl font-black uppercase tracking-wide">
                Under Construction
              </h2>
              <p id="under-construction-message" className="mt-3 text-base font-semibold">
                {MESSAGE}
              </p>
              <button
                type="button"
                autoFocus
                onClick={() => setStudioCardOpen(false)}
                className="mt-6 border-2 border-black bg-black px-6 py-2.5 text-sm font-bold uppercase tracking-wider text-[#ffd23f] hover:bg-[#333]"
              >
                Got it, open the studio
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        role="status"
        title={MESSAGE}
        // (On a phone, just a small sign in the corner, so it covers nothing in the studio)
        className={`pointer-events-none fixed bottom-1 right-1 z-[1000] border border-black p-0.5 opacity-80 shadow-md sm:bottom-4 sm:right-4 sm:border-2 sm:p-1.5 sm:opacity-100 sm:shadow-xl ${HAZARD_STRIPES}`}
      >
        <div className="flex items-center gap-2 bg-[#ffd23f] px-1 py-0.5 text-xs font-black uppercase tracking-widest text-black sm:px-4 sm:py-2 sm:text-base">
          <span aria-hidden="true">🚧</span>
          <span className="sr-only sm:not-sr-only">Under Construction</span>
          <span aria-hidden="true" className="hidden sm:inline">🚧</span>
        </div>
      </div>
    );
  }

  return (
    <div role="status" className={`w-full border-b-4 border-black py-3 ${HAZARD_STRIPES}`}>
      <div className="mx-auto flex w-fit max-w-[94vw] flex-col items-center gap-1 border-2 border-black bg-[#ffd23f] px-6 py-2.5 text-center text-black sm:flex-row sm:gap-4">
        <span className="flex items-center gap-2 text-lg font-black uppercase tracking-widest sm:text-xl">
          <span aria-hidden="true">🚧</span>
          Under Construction
          <span aria-hidden="true">🚧</span>
        </span>
        <span className="text-sm font-semibold sm:text-base">{MESSAGE}</span>
      </div>
    </div>
  );
}
