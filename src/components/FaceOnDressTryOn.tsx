"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { isTopLabel, teamShirtOnPhoto } from "../team/teamShirtFit";
import { fitModelToWearer, hasBody, hasPerson, headOnGarment, headOnHeadlessModel, replaceModelHead, type Img, type Parse } from "../lib/faceOnDress";
import { getPersonPhotoSource } from "../lib/personPhotoAnalysis";
import { watermarkedCopy } from "../lib/watermark";

const imageTypes = "image/png,image/jpeg,image/webp";
/** Where you're moved to at first, across (toward the picture's right) and down (less than 0: up), as shares of
 * your shoulders' span: chosen by eye as sitting best */
const DEFAULT_NUDGE = { x: 0, y: -0.09 };
/** The garment's cut-out is worked on at most this size (its longer side) */
const GARMENT_MAX_SIDE = 1024;
/** With the camera kept updating, a new photo this often (if the last one's done) */
const CAMERA_EVERY_MS = 2500;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The image couldn't be loaded."));
    image.src = src;
  });
}

/** Photos' parses, by their address: worked out once (the garment's size changed, they're used again) */
const parses = new Map<string, Promise<{ image: Img; parse: Parse }>>();
function parsedPhoto(src: string) {
  let parsed = parses.get(src);
  if (!parsed) {
    parsed = loadImage(src).then(parseOf);
    parses.set(src, parsed);
    parsed.catch(() => parses.delete(src));
  }
  return parsed;
}

/** A photo's person parse, at its parse's size: its pixels and the parse */
async function parseOf(image: HTMLImageElement): Promise<{ image: Img; parse: Parse }> {
  const parsed = await (await getPersonPhotoSource(image)).person;
  return {
    image: parsed.image,
    parse: { width: parsed.image.width, height: parsed.image.height, human: parsed.human, pose: parsed.pose },
  };
}

/** The neck opening's colour in a garment's part mask (its back, seen through the neck, marked the same) */
const NECK_OPENING = [255, 0, 255];

/** The garment's pixels, at most GARMENT_MAX_SIDE, with its neck opening (and its back seen through it, the part
 * mask marking that as opening) see-through: the wearer's neck goes in front of the back of the collar */
function pixelsOf(image: HTMLImageElement, mask: HTMLImageElement | null): Img | null {
  const fit = Math.min(1, GARMENT_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * fit));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * fit));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  if (mask) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(mask, 0, 0, canvas.width, canvas.height);
    const parts = context.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let o = 0; o < parts.length; o += 4) {
      const near = Math.abs(parts[o] - NECK_OPENING[0]) + Math.abs(parts[o + 1] - NECK_OPENING[1]) + Math.abs(parts[o + 2] - NECK_OPENING[2]) < 60;
      if (near && parts[o + 3] > 128) pixels.data[o + 3] = 0;
    }
  }
  return pixels;
}

/**
 * Try-on by the person's face: their face and neck put on the garment's photo, in place of the model's, or above
 * the garment when no one is wearing it. Everything runs in the browser.
 */
export default function FaceOnDressTryOn({ garmentSrc, maskSrc, photoSrc, garmentLabel = null, onGarmentFile, extraction, camera = false }: {
  garmentSrc?: string | null; maskSrc?: string | null; photoSrc?: string | null; onGarmentFile?: (file: File) => void;
  /** What the garment is (the clothing model's class, e.g. "Shirt"): a top with no one wearing it is fitted by the
   * team's shirt fitting */
  garmentLabel?: string | null;
  /** Your photo from your camera, taken when asked or every few seconds, in place of a photo file */
  camera?: boolean;
  /** The garment's extraction, shown under its photo's picker */
  extraction?: ReactNode;
}) {
  const [personSrc, setPersonSrc] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // (The photos' names, shown on their buttons; and a garment photo chosen, its garment not found yet)
  const [personName, setPersonName] = useState<string | null>(null);
  const [garmentName, setGarmentName] = useState<string | null>(null);
  const [garmentPending, setGarmentPending] = useState(false);
  const busy = Boolean(status) || garmentPending;
  // (Its garment found: no longer waiting for it)
  useEffect(() => { setGarmentPending(false); }, [garmentSrc]);
  // (The garment's size on them, with no model in its photo: 1 as measured from its shoulders)
  const [garmentSize, setGarmentSize] = useState(1);
  // (You moved from where you're put, across and down: shares of your shoulders' span)
  const [nudge, setNudge] = useState(DEFAULT_NUDGE);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => () => {
    if (!personSrc) return;
    URL.revokeObjectURL(personSrc);
    parses.delete(personSrc);
  }, [personSrc]);
  // (Once a try-on's shown, it stays while the next is worked out: a camera's photos don't make it flicker)
  const [shown, setShown] = useState(false);
  useEffect(() => { if (done) setShown(true); }, [done]);
  // (Each new try-on starts afresh, from the original photos: the sliders back where they start, the last one's
  // picture gone. Not for the camera's own retakes: those are the same try-on)
  const fresh = () => {
    setNudge(DEFAULT_NUDGE);
    setGarmentSize(1);
    setShown(false);
    setDone(false);
  };
  useEffect(() => { fresh(); }, [garmentSrc, photoSrc]);

  useEffect(() => {
    if (!personSrc || !garmentSrc) return;
    let cancelled = false;
    setDone(false);
    setError(null);
    setStatus("Looking at your photo…");
    void (async () => {
      try {
        const user = await parsedPhoto(personSrc);
        if (cancelled) return;
        if (!hasPerson(user.parse)) throw new Error("You couldn't be found in your photo. Try a clear photo of you facing the camera.");
        let result: Img | null = null;
        // A model in the garment's photo: their head replaced
        if (photoSrc) {
          setStatus("Looking at the garment…");
          const shop = await parsedPhoto(photoSrc);
          if (cancelled) return;
          // (The model given the wearer's figure first: bust, waist, hips and arms, the garment with them)
          const fitted = hasPerson(shop.parse) || hasBody(shop.parse) ? fitModelToWearer(shop.image, shop.parse, user.parse) : null;
          const model = fitted ?? shop;
          if (hasPerson(shop.parse)) {
            setStatus("Fitting the garment to you…");
            result = replaceModelHead(model.image, model.parse, user.image, user.parse, nudge, garmentSize);
          } else if (hasBody(shop.parse)) {
            // (A model with their face cropped off: the head on their shoulders)
            setStatus("Fitting the garment to you…");
            result = headOnHeadlessModel(model.image, model.parse, user.image, user.parse, nudge, garmentSize);
          }
        }
        // No one wearing it, a top or shirt: fitted onto your photo by the team's shirt fitting
        if (!result && isTopLabel(garmentLabel) && maskSrc) {
          setStatus("Fitting the garment to you…");
          result = await teamShirtOnPhoto(personSrc, garmentSrc, maskSrc).catch(() => null);
          if (cancelled) return;
        }
        // No one wearing it: the head above the garment
        if (!result) {
          setStatus("Fitting the garment to you…");
          const mask = maskSrc ? await loadImage(maskSrc).catch(() => null) : null;
          const garment = pixelsOf(await loadImage(garmentSrc), mask);
          if (cancelled) return;
          result = garment && headOnGarment(garment, user.image, user.parse, garmentSize, nudge);
        }
        if (cancelled) return;
        if (!result) throw new Error("The garment couldn't be fitted. Try another photo of it.");
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) return;
        canvas.width = result.width;
        canvas.height = result.height;
        context.putImageData(new ImageData(new Uint8ClampedArray(result.data), result.width, result.height), 0, 0);
        setDone(true);
        setStatus(null);
      } catch (reason) {
        if (cancelled) return;
        setStatus(null);
        setError(reason instanceof Error ? reason.message : "Something went wrong.");
      }
    })();
    return () => { cancelled = true; };
  }, [personSrc, garmentSrc, maskSrc, photoSrc, garmentLabel, garmentSize, nudge]);

  const choosePerson = (file: File) => {
    if (!imageTypes.split(",").includes(file.type)) {
      setError("Choose a PNG, JPEG or WebP photo.");
      return;
    }
    setPersonName(file.name);
    fresh();
    setPersonSrc(URL.createObjectURL(file));
  };

  const download = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = watermarkedCopy(canvas).toDataURL("image/png");
    link.download = "my-try-on.png";
    link.click();
  };

  return (
    // (The controls on the left, the preview beside them, on wide screens)
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start" style={busy ? { cursor: "wait" } : undefined} aria-busy={busy}>
    <div className="grid gap-4">
      {camera
        ? <CameraPhoto busy={busy} onPhoto={(src) => { setPersonName("From your camera"); setPersonSrc(src); }} />
        : <PhotoButton title="Your photo" hint="it stays on this device" chosen={personName} onFile={(file) => choosePerson(file)} />}
      {onGarmentFile && <PhotoButton title="Garment photo" hint="a model wearing it, or the garment on its own" chosen={garmentName} onFile={(file) => {
        setGarmentName(file.name);
        setGarmentPending(true);
        onGarmentFile(file);
      }} />}
      {extraction}
      {!garmentSrc && <p className="text-sm text-slate-600">Load a garment photo and pick the garment.</p>}
    </div>
    <section aria-label="Image preview" className="grid gap-3 lg:sticky lg:top-4">
      {busy && <p role="status" className="flex items-center gap-2 font-semibold">
        <span aria-hidden className="inline-block animate-spin text-2xl" style={{ animationDuration: "2s" }}>⌛</span>
        {status ?? "Finding the garment in its photo…"}
      </p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!shown && !busy && <div className="grid min-h-64 place-items-center rounded-lg border border-dashed border-[#c9973b]/50 p-6 text-center text-sm text-slate-600">Your try-on shows here.</div>}
      {/* (The picture, its sliders beside it, to see both at once) */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <canvas ref={canvasRef} aria-label="You wearing the garment" hidden={!shown}
        style={{ maxWidth: "100%", maxHeight: "80vh", borderRadius: 8, background: "#fff", minWidth: 0 }} />
      {personSrc && garmentSrc && <div className="grid w-full shrink-0 gap-3 text-sm sm:w-48">
        <label className="grid gap-1">
          <span>Move me: picture&rsquo;s left ← → right</span>
          <input type="range" min={-0.3} max={0.3} step={0.01} value={nudge.x} onChange={(event) => setNudge({ ...nudge, x: Number(event.target.value) })} />
        </label>
        <label className="grid gap-1">
          <span>Move me: up ← → down</span>
          <input type="range" min={-0.3} max={0.3} step={0.01} value={nudge.y} onChange={(event) => setNudge({ ...nudge, y: Number(event.target.value) })} />
        </label>
        <label className="grid gap-1">
          <span>Garment size: {Math.round(garmentSize * 100)}% <span className="text-slate-600">(smaller makes you bigger)</span></span>
          <input type="range" min={0.7} max={1.3} step={0.05} value={garmentSize} onChange={(event) => setGarmentSize(Number(event.target.value))} />
        </label>
      </div>}
      </div>
      {done && <button type="button" onClick={download} className="w-fit rounded-xl bg-[#0f1a3a] px-4 py-2 text-sm font-semibold text-[#f3d98b]">Download</button>}
    </section>
    </div>
  );
}

/** A photo picker: a plain button saying what to choose, and the name of the photo chosen */
function PhotoButton({ title, hint, chosen, onFile }: { title: string; hint: string; chosen: string | null; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="grid gap-2">
      <div><span className="font-semibold">{title}</span> <span className="text-sm text-slate-600">({hint})</span></div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => input.current?.click()}
          className="rounded-xl bg-[#0f1a3a] px-4 py-2 text-sm font-semibold text-[#f3d98b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8a641f]">
          {chosen ? `Change ${title.toLowerCase()}` : `Choose ${title.toLowerCase()}`}
        </button>
        <span className="text-sm text-slate-700">{chosen ?? "None chosen yet"}</span>
      </div>
      <input ref={input} type="file" accept={imageTypes} hidden aria-label={title} onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) onFile(file);
      }} />
    </div>
  );
}

/** Your photo from your camera: its picture shown, a photo taken when asked, or every few seconds while kept
 * updating (not while the last one's still being worked on) */
function CameraPhoto({ busy, onPhoto }: { busy: boolean; onPhoto: (src: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const busyRef = useRef(busy);
  useEffect(() => { busyRef.current = busy; }, [busy]);

  const start = async () => {
    setProblem(null);
    if (!navigator.mediaDevices?.getUserMedia) { setProblem("Camera access needs HTTPS or localhost and a browser that supports it."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (video.current) { video.current.srcObject = stream; await video.current.play(); }
      setOn(true);
    } catch {
      setProblem("The camera couldn't be started. Allow camera access and try again.");
    }
  };
  // (The camera stopped when this goes)
  useEffect(() => {
    const element = video.current;
    return () => { (element?.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop()); };
  }, []);

  const take = () => {
    const element = video.current;
    if (!element || !element.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext("2d")?.drawImage(element, 0, 0);
    canvas.toBlob((blob) => { if (blob) onPhoto(URL.createObjectURL(blob)); }, "image/jpeg", 0.92);
  };
  const takeRef = useRef(take);
  useEffect(() => { takeRef.current = take; });
  useEffect(() => {
    if (!updating || !on) return;
    const timer = window.setInterval(() => { if (!busyRef.current) takeRef.current(); }, CAMERA_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [updating, on]);

  const button = "rounded-xl bg-[#0f1a3a] px-4 py-2 text-sm font-semibold text-[#f3d98b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8a641f] disabled:opacity-50";
  return (
    <div className="grid gap-2">
      <div><span className="font-semibold">Your camera</span> <span className="text-sm text-slate-600">(stand facing it, shoulders in view; it stays on this device)</span></div>
      <video ref={video} muted playsInline aria-label="Your camera" hidden={!on} className="w-full max-w-xs rounded-lg" style={{ transform: "scaleX(-1)" }} />
      <div className="flex flex-wrap items-center gap-3">
        {!on && <button type="button" onClick={() => void start()} className={button}>Start camera</button>}
        {on && <button type="button" onClick={take} disabled={busy} className={button}>Take my photo</button>}
        {on && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={updating} onChange={(event) => setUpdating(event.target.checked)} />
          Keep updating (every few seconds)
        </label>}
      </div>
      {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
    </div>
  );
}
