"use client";

import { useEffect, useRef, useState } from "react";
import type { CoveredSleeves, RGBAImage } from "../lib/photoTryOn";
import { getPersonPhotoSource } from "../lib/personPhotoAnalysis";

type LayerKind = "arms" | "shirtCleanup";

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

type LayerResult = {
  photo: HTMLImageElement;
  key: string;
  layer: RGBAImage | null;
  message: string | null;
};

// Keep successful layers for the same photo and sleeve coverage.
const photoLayers = new WeakMap<HTMLImageElement, Map<string, Promise<RGBAImage | null>>>();

async function loadPhotoLayer(photo: HTMLImageElement, kind: LayerKind, key: string, coveredSleeves: CoveredSleeves) {
  let cache = photoLayers.get(photo);
  if (!cache) {
    cache = new Map();
    photoLayers.set(photo, cache);
  }
  const cached = cache.get(key);
  if (cached) return cached;

  const request = (async () => {
    const [parser, photoTryOn] = await Promise.all([
      import("../lib/photoTryOnParsing"),
      import("../lib/photoTryOn"),
    ]);
    const source = await getPersonPhotoSource(photo);
    if (kind === "shirtCleanup") {
      const person = await parser.parsePhoto(source.canvas, source.person);
      return photoTryOn.cleanOriginalShirt(person);
    }
    const person = await source.person;
    return photoTryOn.getVisibleArmLayer(person, { torsoOnly: true, preserveCrossedArmEdges: true, coveredSleeves });
  })();
  cache.set(key, request);

  try {
    return await request;
  } catch (error) {
    cache.delete(key);
    throw error;
  }
}

export default function PhotoTryOnLayer({ photo, kind, coveredSleeves }: {
  photo: HTMLImageElement;
  kind: LayerKind;
  coveredSleeves?: CoveredSleeves;
}) {
  const details = layerDetails[kind];
  const coverLeft = kind === "arms" && Boolean(coveredSleeves?.left);
  const coverRight = kind === "arms" && Boolean(coveredSleeves?.right);
  const key = kind === "arms" ? `arms-${coverLeft}-${coverRight}` : kind;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [result, setResult] = useState<LayerResult | null>(null);
  const current = result?.photo === photo && result.key === key ? result : null;
  const layer = current?.layer ?? null;
  const message = current ? current.message : details.loading;

  useEffect(() => {
    let cancelled = false;
    void loadPhotoLayer(photo, kind, key, { left: coverLeft, right: coverRight }).then((layer) => {
      if (cancelled) return;
      setResult({ photo, key, layer, message: layer ? null : details.empty });
    }).catch(() => {
      if (!cancelled) setResult({ photo, key, layer: null, message: details.failed });
    });
    return () => { cancelled = true; };
  }, [photo, kind, key, coverLeft, coverRight, details]);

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
