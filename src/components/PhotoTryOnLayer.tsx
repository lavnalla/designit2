"use client";

import { useEffect, useRef, useState } from "react";
import type { RGBAImage } from "../lib/photoTryOn";

type LayerKind = "arms" | "shirtCleanup";
type PersonAnalysis = ReturnType<typeof import("../lib/photoTryOnParsing").parsePersonPhoto>;

const layerDetails = {
  arms: {
    loading: "Checking for forearms and hands across the shirt…",
    empty: null,
    failed: "Arm detection failed. Turn the combined option off and on to retry.",
    zIndex: 3,
    messageTop: 48,
  },
  shirtCleanup: {
    loading: "Finding and cleaning up the original shirt…",
    empty: "No original shirt could be cleaned up in this photo.",
    failed: "Shirt cleanup failed. Turn the combined option off and on to retry.",
    zIndex: 1,
    messageTop: 8,
  },
};

// Both layers use the same person pixels and pose. Only shirt cleanup needs clothing labels.
const photoSources = new WeakMap<HTMLImageElement, { canvas: HTMLCanvasElement; person: PersonAnalysis }>();

// Keep successful layers available when the same photo is shown again.
const photoLayers = {
  arms: new WeakMap<HTMLImageElement, Promise<RGBAImage | null>>(),
  shirtCleanup: new WeakMap<HTMLImageElement, Promise<RGBAImage | null>>(),
};

async function loadPhotoLayer(photo: HTMLImageElement, kind: LayerKind) {
  const cache = photoLayers[kind];
  const cached = cache.get(photo);
  if (cached) return cached;

  const request = (async () => {
    const [parser, photoTryOn] = await Promise.all([
      import("../lib/photoTryOnParsing"),
      import("../lib/photoTryOn"),
    ]);
    let source = photoSources.get(photo);
    if (!source) {
      const canvas = parser.toParseCanvas(photo);
      const person = parser.parsePersonPhoto(canvas).catch((error) => {
        photoSources.delete(photo);
        throw error;
      });
      source = { canvas, person };
      photoSources.set(photo, source);
    }
    if (kind === "shirtCleanup") {
      const person = await parser.parsePhoto(source.canvas, source.person);
      return photoTryOn.cleanOriginalShirt(person);
    }
    const person = await source.person;
    return photoTryOn.getVisibleArmLayer(person, { torsoOnly: true });
  })();
  cache.set(photo, request);

  try {
    return await request;
  } catch (error) {
    cache.delete(photo);
    throw error;
  }
}

export default function PhotoTryOnLayer({ photo, kind }: { photo: HTMLImageElement; kind: LayerKind }) {
  const details = layerDetails[kind];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [layer, setLayer] = useState<RGBAImage | null>(null);
  const [message, setMessage] = useState<string | null>(details.loading);

  useEffect(() => {
    let cancelled = false;
    void loadPhotoLayer(photo, kind).then((result) => {
      if (cancelled) return;
      setLayer(result);
      if (!result) setMessage(details.empty);
    }).catch(() => {
      if (!cancelled) setMessage(details.failed);
    });
    return () => { cancelled = true; };
  }, [photo, kind, details]);

  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context || !layer) return;
    const pixels = context.createImageData(layer.width, layer.height);
    pixels.data.set(layer.data);
    context.putImageData(pixels, 0, 0);
  }, [layer]);

  return layer ? (
    <canvas
      ref={canvasRef}
      width={layer.width}
      height={layer.height}
      aria-hidden="true"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: details.zIndex }}
    />
  ) : message ? (
    <p role="status" style={{ position: "absolute", top: details.messageTop, left: 8, right: 8, zIndex: 5, width: "fit-content", margin: 0, padding: "5px 8px", borderRadius: 4, background: "#fff" }}>
      {message}
    </p>
  ) : null;
}
