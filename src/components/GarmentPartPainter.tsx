"use client";

import React, { useEffect, useRef, useState } from "react";
import { detectGarmentParts } from "../lib/garmentSegmenter";
import { analyseBack, BACK_INSIDE_TINT, BACK_NECK_TINT, type BackAnalysis, type BackPoint } from "../lib/garmentBack";
import { findSourceObjects, type SourceObject } from "../lib/sourceObjects";
import { waitForPaint } from "./ProcessingHourglass";

export type GarmentPart = "arm" | "body" | "neck" | "shoulders";

const PART_COLORS: Record<GarmentPart, string> = {
  arm: "#ff0000",
  body: "#00ff00",
  neck: "#0000ff",
  shoulders: "#ffff00",
};

const PART_LABELS: Record<GarmentPart, string> = {
  arm: "Arm",
  body: "Body",
  neck: "Neck",
  shoulders: "Shoulders",
};

const BRUSH_SIZE = 10;

type Point = { x: number; y: number };
type Stroke = { part: GarmentPart; points: Point[] };

interface GarmentPartPainterProps {
  imageSrc: string;
  onSave: (maskDataUrl: string) => void;
  onContinue: () => void;
  onClose: () => void;
  continueLabel?: string;
  /**
   * The Studio's garment screen: extract the garment from the picture (when it shows more than the garment, or a
   * person wearing it), and find the back of the garment (back neck, back part) to hide it in the try-on. Off for
   * the region editors inside the try-ons.
   */
  extractAndBack?: boolean;
  // The garment image to try on, when it was extracted here (called on save, before onSave)
  onImageChange?: (src: string) => void;
  // The parts already found (by the try-on's extraction), shown for correcting instead of detected again
  initialMaskSrc?: string | null;
}

const smallButton: React.CSSProperties = {
  padding: "6px 10px",
  borderRadius: "8px",
  border: "1px solid rgba(148,163,184,0.4)",
  background: "transparent",
  color: "#cbd5e1",
  fontSize: "11px",
  fontWeight: 700,
  cursor: "pointer",
};
const swatch = (rgb: number[]): React.CSSProperties => ({
  width: "12px", height: "12px", borderRadius: "3px", display: "inline-block", background: `rgb(${rgb.join(",")})`,
});

export default function GarmentPartPainter({
  imageSrc,
  onSave,
  onContinue,
  onClose,
  continueLabel = "Continue to Webcam →",
  extractAndBack = false,
  onImageChange,
  initialMaskSrc = null,
}: GarmentPartPainterProps) {
  // The picture as it came, and the garment extracted from it (when one was): the parts are marked on the latter
  const [originalSrc] = useState(imageSrc);
  const [extractedSrc, setExtractedSrc] = useState<string | null>(null);
  const workingSrc = extractedSrc ?? imageSrc;
  const [garments, setGarments] = useState<SourceObject[] | null>(null);
  const [chosenGarment, setChosenGarment] = useState<string | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  // The back of the garment, from the marked parts; the front neck points the user set; whether to hide the back
  const [back, setBack] = useState<BackAnalysis | null>(null);
  const [frontNeckPoints, setFrontNeckPoints] = useState<BackPoint[]>([]);
  const [isMarkingFrontNeck, setIsMarkingFrontNeck] = useState(false);
  const [hideBack, setHideBack] = useState(true);
  const backRequestRef = useRef(0);
  const imageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<Point | null>(null);
  const currentStrokeRef = useRef<Stroke | null>(null);
  const autoMaskImageRef = useRef<HTMLImageElement | null>(null);

  const [activePart, setActivePart] = useState<GarmentPart>("arm");
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const [hasSaved, setHasSaved] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [isAutoDetecting, setIsAutoDetecting] = useState(false);
  const [autoDetectError, setAutoDetectError] = useState<string | null>(null);
  const [hasAutoRun, setHasAutoRun] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    setHasAutoRun(false);

    img.onload = () => {
      if (cancelled) return;
      setImageSize({ width: img.naturalWidth, height: img.naturalHeight });
      // (A new picture: what was marked on the last one no longer fits)
      autoMaskImageRef.current = null;
      setStrokes([]);
      setFrontNeckPoints([]);
      setBack(null);
      setHasSaved(false);

      const imageCanvas = imageCanvasRef.current;
      if (imageCanvas) {
        imageCanvas.width = img.naturalWidth;
        imageCanvas.height = img.naturalHeight;
        const ctx = imageCanvas.getContext("2d");
        ctx?.drawImage(img, 0, 0);
      }

      const maskCanvas = maskCanvasRef.current;
      if (maskCanvas) {
        maskCanvas.width = img.naturalWidth;
        maskCanvas.height = img.naturalHeight;
      }
    };

    img.src = workingSrc;
    return () => {
      cancelled = true;
    };
  }, [workingSrc]);

  const getCanvasPoint = (
    e: React.PointerEvent<HTMLCanvasElement>
  ): { x: number; y: number } | null => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const paintSegment = (
    part: GarmentPart,
    from: Point,
    to: Point
  ) => {
    const ctx = maskCanvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.strokeStyle = PART_COLORS[part];
    ctx.lineWidth = BRUSH_SIZE;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  };

  const redrawStrokes = (strokeList: Stroke[]) => {
    const canvas = maskCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (autoMaskImageRef.current) {
      ctx.drawImage(autoMaskImageRef.current, 0, 0, canvas.width, canvas.height);
    }
    strokeList.forEach((stroke) => {
      if (stroke.points.length === 0) return;
      ctx.strokeStyle = PART_COLORS[stroke.part];
      ctx.lineWidth = BRUSH_SIZE;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      const [first, ...rest] = stroke.points;
      ctx.moveTo(first.x, first.y);
      if (rest.length === 0) {
        ctx.lineTo(first.x, first.y);
      } else {
        rest.forEach((p) => ctx.lineTo(p.x, p.y));
      }
      ctx.stroke();
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(e);
    if (!point) return;
    if (isMarkingFrontNeck) {
      const canvas = maskCanvasRef.current;
      if (canvas?.width && canvas.height) {
        setFrontNeckPoints((prev) => [...prev, { x: point.x / canvas.width, y: point.y / canvas.height }]);
        setHasSaved(false);
      }
      return;
    }
    isDrawingRef.current = true;
    lastPointRef.current = point;
    currentStrokeRef.current = { part: activePart, points: [point] };
    paintSegment(activePart, point, point);
    setHasSaved(false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const point = getCanvasPoint(e);
    if (!point || !lastPointRef.current || !currentStrokeRef.current) return;
    paintSegment(currentStrokeRef.current.part, lastPointRef.current, point);
    currentStrokeRef.current.points.push(point);
    lastPointRef.current = point;
  };

  const stopDrawing = () => {
    if (currentStrokeRef.current && currentStrokeRef.current.points.length > 0) {
      setStrokes((prev) => [...prev, currentStrokeRef.current as Stroke]);
    }
    currentStrokeRef.current = null;
    isDrawingRef.current = false;
    lastPointRef.current = null;
  };

  const handleUndo = () => {
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.slice(0, -1);
      redrawStrokes(next);
      return next;
    });
    setHasSaved(false);
  };

  const handleClear = () => {
    const canvas = maskCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    autoMaskImageRef.current = null;
    setStrokes([]);
    setFrontNeckPoints([]);
    setHasSaved(false);
  };

  // The back of the garment, from the parts as marked now (the back neck is found on the neck part)
  const refreshBack = async (points: BackPoint[]) => {
    if (!extractAndBack) return;
    const request = ++backRequestRef.current;
    const canvas = maskCanvasRef.current;
    await Promise.resolve();
    if (!canvas?.width || !canvas.height || request !== backRequestRef.current) return;
    const result = await analyseBack(workingSrc, "", canvas.toDataURL("image/png"), points).catch(() => null);
    if (request !== backRequestRef.current) return;
    setBack(result);
  };
  const refreshBackRef = useRef(refreshBack);
  useEffect(() => { refreshBackRef.current = refreshBack; });
  // (Again whenever the marking or the points change)
  useEffect(() => {
    if (!imageSize) return;
    void refreshBackRef.current(frontNeckPoints);
  }, [strokes, frontNeckPoints, imageSize]);

  // Extraction: the garments in the picture, cut out; one found is used straight away
  const chooseGarment = async (garment: SourceObject | null) => {
    setChosenGarment(garment?.id ?? null);
    setIsMarkingFrontNeck(false);
    // (The garment as extracted: its shape isn't changed and nothing is filled in)
    setExtractedSrc(garment?.imageDataUrl ?? null);
  };
  const handleExtract = async () => {
    setIsExtracting(true);
    setExtractError(null);
    try {
      await waitForPaint();
      const found = await findSourceObjects(originalSrc, undefined, { garmentsOnly: true });
      setGarments(found);
      if (!found.length) setExtractError("No garment found in this picture; its parts are marked on it as it is.");
      else if (found.length === 1) await chooseGarment(found[0]);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExtracting(false);
    }
  };

  const handleAutoDetect = async () => {
    setIsAutoDetecting(true);
    setAutoDetectError(null);
    try {
      await waitForPaint();
      // (The parts the try-on found, on the first look at its garment; detected afresh when asked again)
      const given = !autoMaskImageRef.current && !extractedSrc ? initialMaskSrc : null;
      const maskSrc = given ?? (await detectGarmentParts(workingSrc)).maskDataUrl;

      const maskImg = new Image();
      await new Promise<void>((resolve, reject) => {
        maskImg.onload = () => resolve();
        maskImg.onerror = () => reject(new Error("Could not load detected mask image"));
        maskImg.src = maskSrc;
      });

      autoMaskImageRef.current = maskImg;
      redrawStrokes(strokes);
      setHasSaved(false);
      void refreshBack(frontNeckPoints);
    } catch (err) {
      setAutoDetectError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsAutoDetecting(false);
    }
  };

  useEffect(() => {
    if (imageSize && !hasAutoRun) {
      setHasAutoRun(true);
      void handleAutoDetect();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageSize, hasAutoRun]);

  const handleSave = async (): Promise<string | null> => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return null;
    let maskDataUrl = canvas.toDataURL("image/png");
    // (The back pieces marked as neck opening, so the photo try-on hides them)
    if (extractAndBack && hideBack) {
      const result = await analyseBack(workingSrc, "", maskDataUrl, frontNeckPoints).catch(() => null);
      maskDataUrl = result?.hiddenBackMaskSrc ?? maskDataUrl;
    }
    if (extractedSrc) onImageChange?.(extractedSrc);
    try {
      window.localStorage.setItem(
        `garmentPartMask:${workingSrc.slice(-64)}`,
        maskDataUrl
      );
    } catch (storageError) {
      console.warn("Could not save garment part mask to localStorage.", storageError);
    }
    onSave(maskDataUrl);
    setHasSaved(true);
    return maskDataUrl;
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1300,
        background: "rgba(15, 23, 42, 0.92)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          background: "#0f172a",
          borderRadius: "16px",
          padding: "16px",
          width: "min(94vw, 720px)",
          maxHeight: "94vh",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          overflowY: "auto",
        }}
      >
        <div>
          <h3
            style={{
              color: "#e2e8f0",
              fontSize: "13px",
              fontWeight: 800,
              textTransform: "uppercase",
              margin: 0,
            }}
          >
            {extractAndBack ? "Garment Detector" : "Mark Garment Parts"}
          </h3>
          <p style={{ color: "#94a3b8", fontSize: "11px", margin: "4px 0 0" }}>
            {isAutoDetecting
              ? "Detecting garment parts automatically…"
              : "Auto-detected below — pick a part and draw over anything that's wrong or missing."}
          </p>
        </div>

        {extractAndBack && (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                onClick={() => void handleExtract()}
                disabled={isExtracting || isAutoDetecting}
                style={{ ...smallButton, background: "#334155", border: "2px solid transparent", textTransform: "uppercase", opacity: isExtracting || isAutoDetecting ? 0.6 : 1, cursor: isExtracting ? "wait" : "pointer" }}
              >
                {isExtracting ? "Extracting…" : "✂️ Extract garment"}
              </button>
              <span style={{ color: "#94a3b8", fontSize: "11px" }}>
                {extractedSrc ? "Marking the extracted garment." : "Cut the garment out of the picture first (a photo of someone wearing it, or more than one item)."}
              </span>
            </div>
            {garments && garments.length > 0 && (
              <div role="group" aria-label="Extracted garments" style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {[null, ...garments].map((garment) => {
                  const chosen = (garment?.id ?? null) === chosenGarment;
                  return (
                    <button
                      key={garment?.id ?? "original"}
                      type="button"
                      aria-pressed={chosen}
                      disabled={isAutoDetecting}
                      onClick={() => void chooseGarment(garment)}
                      style={{ ...smallButton, display: "flex", flexDirection: "column", alignItems: "center", gap: "4px", width: "84px", border: chosen ? "2px solid #f8fafc" : smallButton.border, background: "#1e293b" }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- in-memory data URL cut-out */}
                      <img src={garment?.imageDataUrl ?? originalSrc} alt="" style={{ height: "56px", width: "100%", objectFit: "contain", background: "#f1f5f9", borderRadius: "6px" }} />
                      {garment ? garment.label || "Item" : "Whole picture"}
                    </button>
                  );
                })}
              </div>
            )}
            {extractError && <p style={{ color: "#fca5a5", fontSize: "11px", margin: 0 }}>{extractError}</p>}
          </div>
        )}

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {(Object.keys(PART_COLORS) as GarmentPart[]).map((part) => (
            <button
              key={part}
              onClick={() => { setActivePart(part); setIsMarkingFrontNeck(false); }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 12px",
                borderRadius: "8px",
                border:
                  activePart === part && !isMarkingFrontNeck
                    ? "2px solid #f8fafc"
                    : "2px solid transparent",
                background: "#1e293b",
                color: "#e2e8f0",
                fontSize: "11px",
                fontWeight: 700,
                textTransform: "uppercase",
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  width: "12px",
                  height: "12px",
                  borderRadius: "3px",
                  background: PART_COLORS[part],
                  display: "inline-block",
                }}
              />
              {PART_LABELS[part]}
            </button>
          ))}
          <button
            onClick={handleAutoDetect}
            disabled={isAutoDetecting}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 12px",
              borderRadius: "8px",
              border: "2px solid transparent",
              background: "#334155",
              color: "#e2e8f0",
              fontSize: "11px",
              fontWeight: 700,
              textTransform: "uppercase",
              cursor: isAutoDetecting ? "wait" : "pointer",
              opacity: isAutoDetecting ? 0.6 : 1,
            }}
          >
            {isAutoDetecting ? "Detecting…" : hasAutoRun ? "🔄 Re-detect" : "✨ Auto-Detect"}
          </button>
        </div>

        {autoDetectError && (
          <p style={{ color: "#fca5a5", fontSize: "11px", margin: 0 }}>
            Auto-detect failed: {autoDetectError}
          </p>
        )}

        {extractAndBack && back && (back.backNeck || back.backInside || back.open) && (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px", color: "#cbd5e1", fontSize: "11px" }}>
            <span style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
              {back.backNeck && <span style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}><span aria-hidden style={swatch(BACK_NECK_TINT)} />Back neck</span>}
              {back.backInside && <span style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}><span aria-hidden style={swatch(BACK_INSIDE_TINT)} />Back part</span>}
              <label style={{ display: "inline-flex", gap: "6px", alignItems: "center" }}>
                <input type="checkbox" checked={hideBack} onChange={(e) => { setHideBack(e.target.checked); setHasSaved(false); }} />
                Hide the back neck and back part in the photo try-on
              </label>
            </span>
            {back.open && (
              <span style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  aria-pressed={isMarkingFrontNeck}
                  onClick={() => setIsMarkingFrontNeck((on) => !on)}
                  style={{ ...smallButton, border: isMarkingFrontNeck ? "2px solid #f8fafc" : smallButton.border, background: "#1e293b" }}
                >
                  📍 Front neck points
                </button>
                {frontNeckPoints.length > 0 && (
                  <>
                    <button type="button" style={smallButton} onClick={() => { setFrontNeckPoints((prev) => prev.slice(0, -1)); setHasSaved(false); }}>Undo point</button>
                    <button type="button" style={smallButton} onClick={() => { setFrontNeckPoints([]); setHasSaved(false); }}>Reset points</button>
                  </>
                )}
                <span style={{ color: "#94a3b8" }}>
                  {isMarkingFrontNeck
                    ? "Click along the front edge of the neckline (where the front fabric meets the back part), a few points from left to right."
                    : "Back part wrong? Turn on front neck points and click along the front edge of the neckline."}
                </span>
              </span>
            )}
          </div>
        )}

        <div
          style={{
            position: "relative",
            width: "100%",
            aspectRatio: imageSize
              ? `${imageSize.width} / ${imageSize.height}`
              : "3 / 4",
            background: "#f1f5f9",
            borderRadius: "10px",
            overflow: "hidden",
          }}
        >
          <canvas
            ref={imageCanvasRef}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          />
          <canvas
            ref={maskCanvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={stopDrawing}
            onPointerLeave={stopDrawing}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              opacity: 0.55,
              cursor: "crosshair",
              touchAction: "none",
            }}
          />
          {extractAndBack && back?.overlaySrc && (
            // eslint-disable-next-line @next/next/no-img-element -- in-memory data URL overlay
            <img
              src={back.overlaySrc}
              alt=""
              aria-hidden
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
            />
          )}
          {isAutoDetecting && (
            // Hourglass over the picture while auto-detect runs; also blocks painting until it's done
            <div
              role="status"
              aria-live="polite"
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                background: "rgba(15, 23, 42, 0.45)",
                color: "#f8fafc",
                fontSize: "13px",
                fontWeight: 700,
                cursor: "wait",
              }}
            >
              <span className="animate-spin" style={{ display: "inline-block", fontSize: "32px" }}>
                ⏳
              </span>
              Detecting garment parts…
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button
            onClick={handleClear}
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              border: "1px solid rgba(148,163,184,0.4)",
              background: "transparent",
              color: "#cbd5e1",
              fontSize: "11px",
              fontWeight: 700,
              textTransform: "uppercase",
              cursor: "pointer",
            }}
          >
            Clear
          </button>
          <button
            onClick={handleUndo}
            disabled={strokes.length === 0}
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              border: "1px solid rgba(148,163,184,0.4)",
              background: "transparent",
              color: strokes.length === 0 ? "#475569" : "#cbd5e1",
              fontSize: "11px",
              fontWeight: 700,
              textTransform: "uppercase",
              cursor: strokes.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            ← Back
          </button>
          <button
            onClick={onClose}
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              border: "1px solid rgba(148,163,184,0.4)",
              background: "transparent",
              color: "#cbd5e1",
              fontSize: "11px",
              fontWeight: 700,
              textTransform: "uppercase",
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            onClick={() => void handleSave()}
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              border: "none",
              background: "#0ea5e9",
              color: "#0f172a",
              fontSize: "11px",
              fontWeight: 800,
              textTransform: "uppercase",
              cursor: "pointer",
            }}
          >
            Save Outline
          </button>
          <button
            onClick={async () => {
              if (isAutoDetecting || isExtracting) return;
              if (!hasSaved) await handleSave();
              onContinue();
            }}
            disabled={isAutoDetecting}
            title={isAutoDetecting ? "Wait for auto-detect to finish" : undefined}
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              border: "none",
              background: "#facc15",
              color: "#1c1917",
              fontSize: "11px",
              fontWeight: 800,
              textTransform: "uppercase",
              cursor: isAutoDetecting ? "not-allowed" : "pointer",
              opacity: isAutoDetecting ? 0.5 : 1,
            }}
          >
            {continueLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
