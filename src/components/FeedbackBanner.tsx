"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle, Sparkles } from "lucide-react";

const MESSAGE = "We're always improving DesignIt.";
const ASK = "Tell us what you think";
const FEEDBACK_HREF = "/contact";

// A note across the public site that DesignIt keeps getting better, asking for feedback. The studio is exactly
// one window tall, so there it's a small Feedback button in the bottom-right corner instead (clear of the
// toolbar along the top).
export default function FeedbackBanner() {
  const pathname = usePathname();

  if (pathname.startsWith("/admin")) {
    return null;
  }

  if (pathname.startsWith("/studio")) {
    return (
      <Link
        href={FEEDBACK_HREF}
        title={`${MESSAGE} ${ASK}.`}
        aria-label={`Send feedback: ${MESSAGE} ${ASK}.`}
        // (On a phone, just the icon, so it covers as little of the studio as it can)
        className="fixed bottom-2 right-2 z-[1000] flex items-center gap-2 rounded-full border border-[#c9973b] bg-[#0f1a3a] p-2 text-xs font-bold uppercase tracking-[0.14em] text-[#f3d98b] shadow-lg transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c9973b] sm:bottom-4 sm:right-4 sm:px-4"
      >
        <MessageCircle size={16} aria-hidden />
        <span className="hidden sm:inline">Feedback</span>
      </Link>
    );
  }

  return (
    <div role="note" className="w-full border-b border-[#c9973b]/40 bg-[#0f1a3a] px-4 py-2 text-center text-sm text-white/85">
      <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
        <Sparkles size={14} className="hidden text-[#f3d98b] sm:inline" aria-hidden />
        {/* (On a phone, just the note and the link, on one or two lines) */}
        <span>
          {MESSAGE}
          <span className="hidden sm:inline"> {ASK}:</span>
        </span>
        <Link
          href={FEEDBACK_HREF}
          className="font-bold text-[#f3d98b] underline-offset-4 hover:underline focus-visible:underline"
        >
          Send feedback →
        </Link>
      </span>
    </div>
  );
}
