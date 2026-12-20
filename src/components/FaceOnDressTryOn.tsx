"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { hasBody, hasPerson, headOnGarment, headOnHeadlessModel, replaceModelHead, type Img, type Parse } from "../lib/faceOnDress";
import { getPersonPhotoSource } from "../lib/personPhotoAnalysis";

const imageTypes = "image/png,image/jpeg,image/webp";
/** The garment's cut-out is worked on at most this size (its longer side) */
const GARMENT_MAX_SIDE = 1024;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The image couldn't be loaded."));
    image.src = src;
  });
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
export default function FaceOnDressTryOn({ garmentSrc, maskSrc, photoSrc, onGarmentFile, extraction }: {
  garmentSrc?: string | null; maskSrc?: string | null; photoSrc?: string | null; onGarmentFile?: (file: File) => void;
  /** The garment's extraction, shown under its photo's picker */
  extraction?: ReactNode;
}) {
  const [personSrc, setPersonSrc] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => () => { if (personSrc) URL.revokeObjectURL(personSrc); }, [personSrc]);

  useEffect(() => {
    if (!personSrc || !garmentSrc) return;
    let cancelled = false;
    setDone(false);
    setError(null);
    setStatus("Finding your face…");
    void (async () => {
      try {
        const user = await parseOf(await loadImage(personSrc));
        if (cancelled) return;
        if (!hasPerson(user.parse)) throw new Error("Your face couldn't be found in your photo. Try a clear, front-facing photo.");
        let result: Img | null = null;
        // A model in the garment's photo: their head replaced
        if (photoSrc) {
          setStatus("Looking for a model in the garment's photo…");
          const shop = await parseOf(await loadImage(photoSrc));
          if (cancelled) return;
          if (hasPerson(shop.parse)) {
            setStatus("Putting your face on the model…");
            result = replaceModelHead(shop.image, shop.parse, user.image, user.parse);
          } else if (hasBody(shop.parse)) {
            // (A model with their face cropped off: the head on their shoulders)
            setStatus("Putting your head on the model…");
            result = headOnHeadlessModel(shop.image, shop.parse, user.image, user.parse);
          }
        }
        // No one wearing it: the head above the garment
        if (!result) {
          setStatus("Putting your face above the garment…");
          const mask = maskSrc ? await loadImage(maskSrc).catch(() => null) : null;
          const garment = pixelsOf(await loadImage(garmentSrc), mask);
          if (cancelled) return;
          result = garment && headOnGarment(garment, user.image, user.parse);
        }
        if (cancelled) return;
        if (!result) throw new Error("The garment's neckline couldn't be found.");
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
  }, [personSrc, garmentSrc, maskSrc, photoSrc]);

  const choosePerson = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!imageTypes.split(",").includes(file.type)) {
      setError("Choose a PNG, JPEG or WebP photo.");
      return;
    }
    setPersonSrc(URL.createObjectURL(file));
  };

  const download = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = "my-try-on.png";
    link.click();
  };

  return (
    // (The controls on the left, the preview beside them, on wide screens)
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
    <div className="grid gap-4">
      {onGarmentFile && <label className="block">
        <span className="font-semibold">Garment photo</span>{" "}
        <span className="text-sm text-slate-600">(a model wearing it, or the garment on its own)</span>
        <input type="file" accept={imageTypes} className="mt-2 block" onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onGarmentFile(file);
        }} />
      </label>}
      <label className="block">
        <span className="font-semibold">Your photo</span>{" "}
        <span className="text-sm text-slate-600">(your face and neck are used; it stays on this device)</span>
        <input type="file" accept={imageTypes} onChange={choosePerson} className="mt-2 block" />
      </label>
      {extraction}
      {!garmentSrc && <p className="text-sm text-slate-600">Load a garment photo and pick the garment.</p>}
    </div>
    <section aria-label="Image preview" className="grid gap-3 lg:sticky lg:top-4">
      {status && <p role="status">{status}</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!done && !status && <div className="grid min-h-64 place-items-center rounded-lg border border-dashed border-[#c9973b]/50 p-6 text-center text-sm text-slate-600">Your try-on shows here.</div>}
      <canvas ref={canvasRef} aria-label="You wearing the garment" hidden={!done}
        style={{ maxWidth: "100%", maxHeight: "80vh", borderRadius: 8, background: "#fff" }} />
      {done && <button type="button" onClick={download} className="w-fit rounded-xl bg-[#0f1a3a] px-4 py-2 text-sm font-semibold text-[#f3d98b]">Download</button>}
    </section>
    </div>
  );
}
