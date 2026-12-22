"use client";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import AdSlot from "./AdSlot";
import { CommunityShowcase } from "./CommunityShowcase";
import { cormorant } from "../lib/fonts";
import { ArrowRight, Camera, ChevronDown, Gem, Minimize2, Minus, Play, ScanSearch, Share2, Sparkles, Square, Wand2 } from "lucide-react";

const FAQS = [
  {
    q: "What is DesignIt?",
    a: "A free design studio in your browser for jewellery and clothes. Start from a picture, a template or a blank canvas, design it with the studio's tools, then try it on with your camera or a photo.",
  },
  {
    q: "Do I need design experience?",
    a: "No. Pick a picture, click the piece you want, and start changing it. The studio is made for beginners and professionals alike.",
  },
  {
    q: "Can I try things on with my webcam?",
    a: "Yes. Necklaces, earrings and garments follow you live on your webcam, or fit onto a photo of yourself.",
  },
  {
    q: "What pictures can I use?",
    a: "Any PNG or JPG: a product photo, a photo of someone wearing it, or your own sketch. The studio finds the pieces in it for you.",
  },
  {
    q: "Can I share my designs?",
    a: "Yes. Submit a design and, once it's reviewed, it appears in the community gallery.",
  },
  {
    q: "Is it really free?",
    a: "Yes. Designing and trying on are free, with no sign-up and nothing to install.",
  },
];

// What the studio works with, for the band that scrolls across under the hero
const MARQUEE = ["Necklaces", "Earrings", "Dresses", "Sarees", "Tops", "Fabrics", "Gemstones", "Live try-on"];

const STEPS = [
  {
    num: "01",
    title: "Start from any picture",
    body: "Upload a photo, pick a template or begin on a blank canvas. The studio finds every piece in your picture, so one click lifts a necklace off its display or a top off a model.",
    tags: ["Upload", "Templates", "Finds the pieces"],
  },
  {
    num: "02",
    title: "Make it yours",
    body: "Redraw it, recolour it, set it with emeralds, rubies or diamonds, drape it in a new fabric. Pens, shapes, gems and an eraser: everything an atelier needs.",
    tags: ["Pens & shapes", "Gems & metals", "Fabrics"],
  },
  {
    num: "03",
    title: "See it on you",
    body: "Try it on live with your webcam, or fit it onto a photo of yourself, shaped to your body. Then download it, or share it with the community.",
    tags: ["Webcam", "Your photo", "Share"],
  },
];

// Changing a colour or a metal in the studio, step by step
const COLOR_STEPS = [
  {
    title: "Right-click the colour",
    body: "In the design editor, right-click the piece on the colour you want to change and choose Pick & Replace Color. The colour you clicked is filled in for you; pick another if you like.",
  },
  {
    title: "Choose the new colour or metal",
    body: "Pick any colour, or one click for gold, silver, rose gold, copper, bronze or platinum.",
  },
  {
    title: "Keep every shade",
    body: "Tick Also replace all similar colors: dark green becomes dark red, light green light red, so the shine and shadows stay.",
  },
  {
    title: "Only the part you clicked",
    body: "Leave Only the part I clicked ticked to keep the stones as they are; untick it to change every piece at once, like all the beads of a necklace.",
  },
  {
    title: "Replace",
    body: "Click Replace. Changed your mind? Undo. Right-click a see-through spot inside a piece to fill the gap.",
  },
];

const FEATURES = [
  { icon: ScanSearch, title: "Finds the pieces", body: "Every necklace, earring and garment in a photo, cut out and ready." },
  { icon: Gem, title: "Real-looking gems", body: "Gold, platinum and silver that shine; stones cut and set." },
  { icon: Camera, title: "Live try-on", body: "Jewellery and clothes that follow you on your webcam." },
  { icon: Share2, title: "Share your designs", body: "A community gallery of what others are making." },
];

// The hero's backdrop: deep sapphire (midnight blue), with a glow of gold and of emerald behind the picture
const HERO_BACKDROP =
  "radial-gradient(60rem 40rem at 85% 30%, rgba(16,185,129,0.18), transparent 60%)," +
  "radial-gradient(50rem 30rem at 15% 10%, rgba(212,166,74,0.20), transparent 60%)," +
  "radial-gradient(40rem 40rem at 50% 120%, rgba(126,34,206,0.30), transparent 60%)," +
  "linear-gradient(180deg, #0c1633 0%, #14244f 55%, #0a1229 100%)";

// Whether the window is wide enough for the dots screen in the margin left of the hero's words (false while the
// page is first drawn on the server). There the hero is moved 96 px right, so its words start 40 + 96 px into the
// margin beside its 1280 px; the screen is as wide as fits there, 12 px clear of the window's edge and the words,
// at most 220 px
const WIDE_MARGIN = "(min-width: 1480px)";
const MARGIN_SCREEN_WIDTH = "min(220px, calc((100vw - 1280px) / 2 + 112px))";
function useWideMargin() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(WIDE_MARGIN);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(WIDE_MARGIN).matches,
    () => false,
  );
}

// (The dots demo opens big, in the middle of the page, when the home page is first shown: till it's made small,
// once a visit)
let dotsIntroSeen = false;

// A small screen playing the dots demo over and over (reshaping a picture in the studio), like a little window:
// its title bar minimizes it (just the bar left), maximizes it (the video large in the middle of the page, with
// its controls); it's never closed, so the demo is always there to watch. The video itself opens the design editor. Where it
// goes and how big it is come from className and style
function DotsScreen({ className, style }: { className: string; style?: React.CSSProperties }) {
  const [state, setState] = useState<"open" | "minimized" | "maximized">(() => (dotsIntroSeen ? "open" : "maximized"));
  // (The big one goes on the page's body, over the whole window: inside the hero, a moved box around it would hold
  // it in; so only once the page is in the browser)
  const inBrowser = useSyncExternalStore(() => () => {}, () => true, () => false);
  // (While it's big, the page behind it doesn't scroll)
  useEffect(() => {
    if (state !== "maximized") {
      dotsIntroSeen = true;
      return;
    }
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = before; };
  }, [state]);
  // (Esc shrinks the big one back)
  useEffect(() => {
    if (state !== "maximized") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setState("open");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state]);

  // (A sleek frame: a fine gold edge, softly lit, with a deep shadow under it)
  const frame = "rounded-2xl bg-gradient-to-br from-[#f3d98b] via-[#c9973b]/35 to-[#f3d98b]/80 p-px shadow-[0_24px_60px_-18px_rgba(8,14,36,0.75)]";
  // (Its title bars light: white, frosted, with the title in navy)
  const bar = "border-b border-[#c9973b]/25 bg-white/95 backdrop-blur";
  const button =
    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#0f1a3a]/60 transition-colors hover:bg-[#f3d98b]/40 hover:text-[#0f1a3a] focus-visible:outline-2 focus-visible:outline-[#c9973b]";
  const live = <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)]" aria-hidden />;

  return (
    <>
      <div style={style} className={`absolute z-20 ${frame} ${className}`}>
        <div className="overflow-hidden rounded-[15px] bg-white">
          <div className={`flex items-center justify-between gap-1 py-1 pl-3 pr-1 ${bar}`}>
            <span className="flex min-w-0 items-center gap-2 text-[10px] font-bold tracking-[0.08em] text-[#0f1a3a]">
              {live}
              <span className="truncate">Reshape with dots</span>
            </span>
            <span className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                className={button}
                aria-label={state === "minimized" ? "Show the dots video" : "Minimize the dots video"}
                title={state === "minimized" ? "Show" : "Minimize"}
                onClick={() => setState(state === "minimized" ? "open" : "minimized")}
              >
                <Minus size={13} aria-hidden />
              </button>
              <button
                type="button"
                className={button}
                aria-label="Maximize the dots video"
                title="Maximize"
                onClick={() => setState("maximized")}
              >
                <Square size={10} aria-hidden />
              </button>
            </span>
          </div>
          {state === "open" && (
            <Link
              href="/studio"
              aria-label="Open the design editor: reshape a picture with dots"
              className="block bg-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f3d98b]"
            >
              <video
                className="aspect-[8/5] w-full object-cover transition-opacity hover:opacity-90"
                autoPlay
                muted
                loop
                playsInline
                preload="auto"
                poster="/demo_video_dots_poster.jpg"
                aria-hidden
              >
                <source src="/demo_video_dots.mp4" type="video/mp4" />
              </video>
            </Link>
          )}
        </div>
      </div>
      {state === "maximized" && inBrowser && createPortal(
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#050a1c]/80 p-3 backdrop-blur-md md:p-8"
          onClick={() => setState("open")}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Reshape with dots: demo video"
            className={`w-full max-w-6xl ${frame} rounded-3xl`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="overflow-hidden rounded-[23px] bg-white">
              {/* (Its title, and a big Minimize: the video is never closed, only made small again) */}
              <div className={`flex items-center justify-between gap-3 py-2.5 pl-5 pr-2.5 ${bar}`}>
                <span className="flex min-w-0 items-center gap-2.5 text-sm font-bold tracking-[0.08em] text-[#0f1a3a]">
                  {live}
                  <span className="truncate">Reshape with dots</span>
                </span>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setState("open")}
                  aria-label="Minimize the video and explore the website"
                  title="Minimize"
                  className="flex shrink-0 items-center gap-2 rounded-full bg-[#0f1a3a] px-4 py-2 text-xs font-black uppercase tracking-[0.14em] text-[#f3d98b] shadow-lg transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3d98b] md:px-5 md:py-2.5 md:text-sm"
                >
                  <Minimize2 size={18} strokeWidth={2.75} aria-hidden /> Minimize
                </button>
              </div>
              {/* (No taller than the window leaves room for, with the bars above and below) */}
              <video
                className="aspect-[8/5] max-h-[calc(100svh-12rem)] w-full bg-black object-contain"
                autoPlay
                muted
                loop
                playsInline
                controls
                poster="/demo_video_dots_poster.jpg"
              >
                <source src="/demo_video_dots.mp4" type="video/mp4" />
              </video>
              {/* (What to do next, said plainly: make it small to see the site, or try it) */}
              <div className="flex flex-col items-center gap-3 border-t border-[#c9973b]/25 bg-white px-5 py-3 sm:flex-row sm:justify-between">
                <p className="text-center text-sm text-slate-600 sm:text-left">
                  Watch how it&apos;s done, or <strong className="text-[#0f1a3a]">minimize this video to explore the website</strong>.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setState("open")}
                    className="inline-flex items-center gap-2 rounded-full border border-[#0f1a3a]/25 px-4 py-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#0f1a3a] transition-colors hover:border-[#0f1a3a] hover:bg-[#0f1a3a] hover:text-[#f3d98b]"
                  >
                    <Minimize2 size={13} aria-hidden /> Minimize &amp; explore the site
                  </button>
                  <Link
                    href="/studio"
                    className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#c9973b] via-[#f3d98b] to-[#c9973b] px-4 py-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#0f1a3a]"
                  >
                    Try it in the design editor <ArrowRight size={13} aria-hidden />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

export default function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [isDemoPopupOpen, setIsDemoPopupOpen] = useState(false);
  // (One dots screen only, in one place or the other: two copies of the video, one hidden, keep it from playing)
  const wideMargin = useWideMargin();
  const homepageAdSlot = process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_HOME_SLOT;
  const demoVideoRef = useRef<HTMLVideoElement | null>(null);

  const goldButton =
    "inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#c9973b] via-[#f3d98b] to-[#c9973b] px-7 py-3.5 text-[11px] font-black uppercase tracking-[0.18em] text-[#0f1a3a] shadow-[0_10px_40px_rgba(212,166,74,0.35)] transition-transform hover:scale-[1.03]";
  const eyebrow = "text-[11px] font-black uppercase tracking-[0.32em] text-[#c9973b]";

  // The hero's highlighted badge: the diamond necklace turned to gold
  const diamondsBadge = (
    <div className="flex items-center gap-3 rounded-2xl border-2 border-[#d4a64a] bg-white p-2.5 pr-4 shadow-[0_0_0_5px_rgba(243,217,139,0.35),0_18px_44px_rgba(212,166,74,0.4)]">
      <img src="/home-necklace-diamond.png" alt="" className="h-11 w-11 rounded-xl bg-slate-50 object-contain p-1" />
      <ArrowRight size={14} className="text-[#a37625]" aria-hidden />
      <img src="/home-necklace-gold.png" alt="" className="h-11 w-11 rounded-xl bg-amber-50 object-contain p-1" />
      <span className="flex items-center gap-1.5 text-[10px] font-black uppercase leading-tight tracking-[0.14em] text-[#0f1a3a]">
        <Sparkles size={14} className="shrink-0 text-[#c9973b]" aria-hidden />
        <span>
          Diamonds
          <br />
          <span className="text-[#a37625]">to gold</span>
        </span>
      </span>
    </div>
  );

  return (
    <div className="font-sans text-slate-900">
      {isDemoPopupOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm">
          <div className="relative w-full max-w-5xl rounded-2xl border border-[#c9973b]/40 bg-[#0c1633] p-4 shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className={eyebrow}>Studio demo</p>
              <button
                type="button"
                onClick={() => setIsDemoPopupOpen(false)}
                className="rounded-full border border-white/20 px-4 py-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-white/80 hover:text-white"
              >
                Close
              </button>
            </div>
            <video className="w-full rounded-lg" controls autoPlay muted playsInline preload="metadata" poster="/demo_video_studio_poster.jpg">
              <source src="/demo_video_studio.mp4" type="video/mp4" />
            </video>
          </div>
        </div>
      )}

      {/* ——— Hero: white, with a ribbon of jewel colours sweeping down behind the picture ——— */}
      {/* (On a wide screen it's exactly the window under the header: the picture fills what the band of words
          at the bottom leaves, so nothing is cut off and nothing needs scrolling) */}
      <section className="relative overflow-hidden bg-white text-[#0f1a3a] lg:flex lg:h-[calc(100svh-95px)] lg:min-h-[34rem] lg:flex-col">
        <div className="pointer-events-none absolute inset-0 min-[1480px]:translate-x-24" aria-hidden>
          {/* (Filling the space beside the picture, from its edge to the window's, top to bottom) */}
          <div className="hero-ribbon-glow absolute -right-16 top-0 h-full w-[24rem] rotate-[-18deg]" />
          <div className="hero-ribbon absolute -right-48 -top-[14rem] h-[calc(100%+28rem)] w-[30rem] rotate-[-18deg] opacity-40 lg:-right-32 lg:opacity-90 xl:-right-24" />
        </div>
        {/* (On a very wide screen, the dots screen in the empty margin left of the words, at the hero's top) */}
        {wideMargin && <DotsScreen className="left-3 top-4" style={{ width: MARGIN_SCREEN_WIDTH }} />}
        {/* The picture is the star: it takes most of the width; the words sit small at its side. On a wide screen
            it's in the middle of the page: the words to its left, the ribbon to its right */}
        {/* (With the dots screen in the margin, the words, the photo and the ribbon all a little to the right, to
            leave it room) */}
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-10 px-5 py-12 md:px-10 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(23rem,0.8fr)_1.2fr] lg:py-5 xl:max-w-7xl xl:grid-cols-[1fr_auto_1fr] min-[1480px]:left-24">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[#a37625]">✦ Your atelier, in the browser</p>
            <h1 className={`${cormorant.className} mt-4 text-[2.8rem] font-semibold leading-[0.95] tracking-tight sm:text-6xl lg:text-[3.6rem]`}>
              Design it.
              <br />
              <span className="text-jewel-shimmer italic">Wear it.</span>
              <br />
              Own the look.
            </h1>
            <p className="mt-5 max-w-sm text-sm leading-6 text-slate-600 md:text-[15px] md:leading-7">
              Turn any picture into your own jewellery or outfit. Redraw it, recolour it, set it with gems, then see it
              on you: live on camera, or on your photo.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              {/* (The design editor is the one highlighted; the try-ons are the pair below) */}
              <Link
                href="/studio"
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#c9973b] via-[#f3d98b] to-[#c9973b] px-5 py-3 text-[10px] font-black uppercase tracking-[0.16em] text-[#0f1a3a] shadow-[0_10px_40px_rgba(212,166,74,0.35)] transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#a37625]"
              >
                Open design editor <ArrowRight size={14} />
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex items-center gap-2 rounded-full border border-[#0f1a3a]/20 bg-white/70 px-5 py-3 text-[10px] font-black uppercase tracking-[0.16em] text-[#0f1a3a] backdrop-blur transition-colors hover:border-[#a37625] hover:text-[#a37625]"
              >
                See how it works
              </a>
            </div>
            <div className="mt-4 flex flex-wrap gap-3" aria-label="Try on a garment">
              <Link href="/tryon?mode=live" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#0f1a3a] px-5 py-3 text-[10px] font-black uppercase tracking-[0.16em] text-[#f3d98b] transition-colors hover:bg-[#24365b] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#a37625]"><Camera size={14} aria-hidden />Live Try-On</Link>
              <Link href="/tryon?mode=photo" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#a37625]/60 bg-white px-5 py-3 text-[10px] font-black uppercase tracking-[0.16em] text-[#0f1a3a] transition-colors hover:bg-[#faf6ec] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#a37625]"><ScanSearch size={14} aria-hidden />Photo Try-On</Link>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
              {["Free", "No sign-up", "Nothing to install"].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <span className="h-1 w-1 rounded-full bg-[#c9973b]" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          {/* The finished look: the model's photo in an arch, the gold necklace floating in front */}
          {/* (On a wide screen it's as tall as the space the hero leaves it, and as wide as keeps its shape) */}
          {/* (On a wide screen it's just the arch, centred; the necklace floats out to its right, over the ribbon) */}
          <div className="relative mx-auto h-[32rem] w-full max-w-[44rem] sm:h-[40rem] lg:aspect-[22/23] lg:h-full lg:max-h-[46rem] lg:w-auto lg:max-w-full lg:-translate-x-16 xl:aspect-[71/100] xl:translate-x-0">
            <div className="absolute left-1/2 top-0 h-full w-[74%] -translate-x-1/2 overflow-hidden rounded-t-[999px] border-4 border-white shadow-[0_30px_80px_rgba(15,26,58,0.25)] xl:w-full">
              <img
                src="/home-model-gold-necklace.jpg"
                alt="A model in a long black gown wearing the gold collar necklace with a sapphire drop"
                className="h-full w-full object-cover object-top"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent" aria-hidden />
            </div>
            <img
              src="/home-necklace-gold.png"
              alt="The gold collar necklace with a sapphire drop, redesigned from a diamond necklace"
              className="animate-float-soft absolute -left-2 bottom-8 w-[64%] drop-shadow-[0_18px_40px_rgba(212,166,74,0.6)] lg:left-[5%] xl:-right-[30%] xl:left-auto xl:w-[86%]"
            />
            {/* The badge on the photo's top right corner, half out over the ribbon, clear of the model's face (on a
                phone, at the bottom right over the runway) */}
            <div className="absolute bottom-4 right-0 z-10 lg:bottom-auto lg:top-0 lg:translate-x-[30%] xl:top-4 xl:translate-x-1/2">
              {diamondsBadge}
            </div>
            {/* The dots screen half out over the space beside the photo: at its top left corner, or on a wide screen at
                its bottom left, clear of the headline (a very wide one has room for it in the margin, below) */}
            {!wideMargin && (
              <DotsScreen className="left-0 top-4 w-44 sm:w-56 lg:top-0 lg:w-60 lg:-translate-x-[30%] xl:top-auto xl:bottom-10 xl:w-72 xl:-translate-x-1/3" />
            )}
          </div>

          {/* (On a wide screen: the empty third column that keeps the picture in the middle of the page) */}
          <div className="hidden xl:block" aria-hidden />
        </div>

        {/* Everything it works with, scrolling by */}
        <div className="relative shrink-0 overflow-hidden border-y border-slate-200 bg-white/80 py-4 backdrop-blur" aria-hidden>
          <div className="animate-marquee flex w-max gap-10 whitespace-nowrap">
            {[...MARQUEE, ...MARQUEE, ...MARQUEE, ...MARQUEE].map((word, i) => (
              <span
                key={i}
                className={`${cormorant.className} flex items-center gap-10 text-2xl italic text-[#0f1a3a]/70`}
              >
                {word}
                <Sparkles size={14} className="text-[#c9973b]" />
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ——— How it works: three steps, one necklace from a photo to the runway ——— */}
      <section id="how-it-works" className="scroll-mt-20 bg-white px-5 py-20 md:px-10 md:py-28">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className={eyebrow}>How it works</p>
            <h2 className={`${cormorant.className} mt-4 text-4xl font-semibold leading-tight text-[#0f1a3a] md:text-6xl`}>
              From a picture to the runway, <span className="italic text-[#8a5a14]">in three steps</span>
            </h2>
          </div>

          <div className="mt-16 flex flex-col gap-20 md:gap-28">
            {STEPS.map((step, index) => (
              // Each step down the middle: its number, title and words centred, the picture centred below
              <div key={step.num} className="mx-auto flex w-full max-w-3xl flex-col items-center gap-10 text-center">
                <div className="flex flex-col items-center">
                  <span
                    className={`${cormorant.className} block text-[6.5rem] font-bold leading-none text-transparent md:text-[9rem]`}
                    style={{ WebkitTextStroke: "1.5px #c9973b" }}
                    aria-hidden
                  >
                    {step.num}
                  </span>
                  <h3 className={`${cormorant.className} mt-1 text-4xl font-semibold text-[#0f1a3a] md:text-5xl`}>
                    {step.title}
                  </h3>
                  <p className="mt-5 max-w-xl text-base leading-8 text-slate-600">{step.body}</p>
                  <div className="mt-6 flex flex-wrap justify-center gap-2">
                    {step.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-[#c9973b]/40 bg-white px-3.5 py-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-[#8a5a14]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="relative w-full text-left">
                  <div className="absolute -inset-3 rounded-[2rem] bg-gradient-to-br from-[#f3d98b]/40 via-transparent to-[#10b981]/20 blur-xl" aria-hidden />
                  <div className="relative overflow-hidden rounded-[1.75rem] border border-[#c9973b]/30 bg-white shadow-[0_30px_70px_rgba(12,22,51,0.15)]">
                    {index === 0 && (
                      <div className="flex justify-center bg-gradient-to-b from-slate-50 to-white py-6">
                        <img
                          src="/home-step1-source-collar.png"
                          alt="The studio's Source window: a photo of a diamond collar necklace, the necklace found and outlined"
                          className="max-h-[32rem] w-auto max-w-full rounded-xl shadow-lg"
                        />
                      </div>
                    )}
                    {index === 1 && (
                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 p-6 md:p-8">
                        <figure className="flex flex-col items-center gap-3">
                          <img src="/home-necklace-diamond.png" alt="A diamond collar necklace, lifted out of its photo" className="max-h-60 w-full object-contain" />
                          <figcaption className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Before</figcaption>
                        </figure>
                        <Wand2 className="text-[#c9973b]" size={26} aria-hidden />
                        <figure className="flex flex-col items-center gap-3">
                          <img src="/home-necklace-gold.png" alt="The same necklace redesigned in gold with a sapphire drop" className="max-h-60 w-full object-contain" />
                          <figcaption className="text-[10px] font-black uppercase tracking-[0.18em] text-[#a37625]">After</figcaption>
                        </figure>
                      </div>
                    )}
                    {index === 2 && (
                      <div className="relative h-[30rem]">
                        <img
                          src="/home-tryon-gold.jpg"
                          alt="A model on a runway wearing the redesigned gold necklace"
                          className="absolute inset-0 h-full w-full object-cover object-top"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-20 flex justify-center">
            <Link href="/tryon?mode=photo" className={goldButton}>
              Open try-on <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </section>

      {/* ——— Changing a colour or a metal, step by step ——— */}
      <section id="change-colors" className="scroll-mt-20 bg-[#fbf8f1] px-5 py-20 md:px-10 md:py-28">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className={eyebrow}>Colours &amp; metals</p>
            <h2 className={`${cormorant.className} mt-4 text-4xl font-semibold leading-tight text-[#0f1a3a] md:text-6xl`}>
              Change any colour, <span className="italic text-[#8a5a14]">every shade with it</span>
            </h2>
            <p className="mt-5 text-base leading-8 text-slate-600">
              An emerald to a sapphire, platinum to gold, diamonds to emeralds: each shade becomes the same shade of the new colour, so the sparkle stays.
            </p>
          </div>

          <div className="mt-14 grid items-center gap-12 lg:grid-cols-[1fr_1.1fr]">
            <ol className="flex flex-col gap-6">
              {COLOR_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-4">
                  <span
                    className={`${cormorant.className} flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#c9973b]/50 bg-white text-xl font-bold text-[#8a5a14]`}
                    aria-hidden
                  >
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-[0.14em] text-[#0f1a3a]">{step.title}</h3>
                    <p className="mt-1.5 text-sm leading-7 text-slate-600">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="relative">
              <div className="absolute -inset-3 rounded-[2rem] bg-gradient-to-br from-[#c9973b]/20 via-transparent to-[#10b981]/25 blur-xl" aria-hidden />
              <div className="relative overflow-hidden rounded-[1.75rem] border border-[#c9973b]/40 bg-white p-6 shadow-[0_30px_70px_rgba(12,22,51,0.15)] md:p-8">
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <figure className="group flex flex-col items-center gap-3">
                    <img src="/home-ring-emerald.jpg" alt="A ring: an emerald with diamonds on a platinum band" className="max-h-64 w-full object-contain transition-transform duration-500 group-hover:scale-105" />
                    <figcaption className="text-center text-[10px] font-black uppercase tracking-[0.18em] text-[#047857]">Emerald &amp; platinum</figcaption>
                  </figure>
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#f3d98b] to-[#c9973b] text-[#0f1a3a] shadow-[0_8px_24px_rgba(212,166,74,0.45)]" aria-hidden>
                    <Wand2 size={20} />
                  </span>
                  <figure className="group flex flex-col items-center gap-3">
                    <img src="/home-ring-sapphire.jpg" alt="The same ring recoloured: a sapphire on a gold band, the diamonds kept" className="max-h-64 w-full object-contain transition-transform duration-500 group-hover:scale-105" />
                    <figcaption className="text-center text-[10px] font-black uppercase tracking-[0.18em] text-[#1d4ed8]">Sapphire &amp; gold</figcaption>
                  </figure>
                </div>
                <p className="mt-5 border-t border-[#c9973b]/20 pt-4 text-center text-xs leading-6 text-slate-500">
                  Two right-clicks: the emerald to a sapphire, the platinum to gold. The diamonds stay diamonds.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-14 flex justify-center">
            <Link href="/studio" className={goldButton}>
              Try it in the design editor <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </section>

      {/* ——— What's in the studio, and the demo ——— */}
      <section className="relative overflow-hidden px-5 py-20 text-white md:px-10 md:py-28" style={{ background: HERO_BACKDROP }}>
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className={eyebrow}>Inside the studio</p>
            <h2 className={`${cormorant.className} mt-4 text-4xl font-semibold leading-tight md:text-6xl`}>
              Everything an atelier has. <span className="italic text-[#f3d98b]">None of the cost.</span>
            </h2>
            <div className="mt-10 grid gap-6 sm:grid-cols-2">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <div key={title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                  <Icon className="text-[#f3d98b]" size={22} aria-hidden />
                  <h3 className="mt-3 text-sm font-black uppercase tracking-[0.14em]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-white/65">{body}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="relative">
            <div className="absolute -inset-4 rounded-[2rem] bg-[#c9973b]/20 blur-2xl" aria-hidden />
            <div className="relative overflow-hidden rounded-[1.5rem] border border-[#c9973b]/40 bg-black shadow-[0_30px_80px_rgba(0,0,0,0.5)]">
              <video
                ref={demoVideoRef}
                className="aspect-video w-full object-contain"
                autoPlay
                muted
                playsInline
                loop
                preload="metadata"
                poster="/demo_video_studio_poster.jpg"
              >
                <source src="/demo_video_studio.mp4" type="video/mp4" />
              </video>
              <button
                type="button"
                onClick={() => setIsDemoPopupOpen(true)}
                className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#f3d98b] backdrop-blur hover:bg-black/90"
              >
                <Play size={12} /> Watch full screen
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ——— The community ——— */}
      <section className="bg-white px-5 pt-20 md:px-10 md:pt-28">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className={eyebrow}>The community</p>
              <h2 className={`${cormorant.className} mt-4 text-4xl font-semibold text-[#0f1a3a] md:text-6xl`}>
                Made in <span className="italic text-[#8a5a14]">DesignIt</span>
              </h2>
            </div>
            <Link
              href="/community"
              className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.18em] text-[#8a5a14] hover:text-[#0f1a3a]"
            >
              See the gallery <ArrowRight size={14} />
            </Link>
          </div>
        </div>
        <CommunityShowcase hideHeading className="mx-auto mt-10 w-full max-w-6xl" />
      </section>

      {homepageAdSlot && (
        <section className="bg-white px-5 pt-14 md:px-10" aria-label="Advertisement">
          <div className="mx-auto max-w-5xl rounded-2xl border border-[#e8dccb] bg-white p-4">
            <p className="mb-3 text-center text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">Sponsored</p>
            <AdSlot slot={homepageAdSlot} className="mx-auto min-h-[90px]" style={{ minHeight: 90 }} />
          </div>
        </section>
      )}

      {/* ——— Questions ——— */}
      <section className="bg-white px-5 py-20 md:px-10 md:py-28">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <p className={eyebrow}>Questions</p>
            <h2 className={`${cormorant.className} mt-4 text-4xl font-semibold text-[#0f1a3a] md:text-5xl`}>
              Everything you&apos;d like to know
            </h2>
          </div>
          <div className="mt-12 divide-y divide-[#e8dccb] border-y border-[#e8dccb]">
            {FAQS.map((faq, index) => (
              <div key={faq.q}>
                <button
                  onClick={() => setOpenFaq(openFaq === index ? null : index)}
                  className="flex w-full items-center justify-between gap-4 py-5 text-left"
                  aria-expanded={openFaq === index}
                >
                  <span className={`${cormorant.className} text-2xl font-semibold text-[#0f1a3a]`}>{faq.q}</span>
                  <ChevronDown
                    size={18}
                    className={`shrink-0 text-[#c9973b] transition-transform ${openFaq === index ? "rotate-180" : ""}`}
                  />
                </button>
                {openFaq === index && <p className="pb-6 pr-8 text-base leading-7 text-slate-600">{faq.a}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ——— The last word ——— */}
      <section className="relative overflow-hidden px-5 py-24 text-center text-white md:px-10" style={{ background: HERO_BACKDROP }}>
        <img
          src="/home-necklace-gold.png"
          alt=""
          className="pointer-events-none absolute left-1/2 top-1/2 w-[38rem] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-[0.12]"
          aria-hidden
        />
        <div className="relative mx-auto max-w-2xl">
          <h2 className={`${cormorant.className} text-5xl font-semibold leading-tight md:text-7xl`}>
            Your next look starts <span className="text-gold-shimmer italic">with a picture.</span>
          </h2>
          <div className="mt-10 flex justify-center">
            <Link href="/tryon?mode=photo" className={goldButton}>
              Try it on, free <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
