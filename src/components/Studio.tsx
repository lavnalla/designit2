// Trigger build: 2026-02-24

"use client";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import NecklaceTryOn from "./NecklaceTryOn";
import TryOnWorkspace from "./TryOnWorkspace";
import GarmentPartPainter from "./GarmentPartPainter";
import ProcessingHourglass, { waitForPaint } from "./ProcessingHourglass";
import AdSlot from "./AdSlot";
import { hughIsLife, whisperingSignature } from "../lib/fonts";

import type { NextConfig } from "next";

import { SubmissionModal } from "./SubmissionModal";
import { pickFabricSwatch, synthesizeFabricImage } from "../lib/fabricSynthesis";
import { renderSketch } from "../lib/sketchRender";
import { addWatermark } from "../lib/watermark";
import { renderJewelry } from "../lib/jewelryRender";
import { adminHeaders } from "../lib/adminAuth";
import { fashionModelError, parseFashionClasses } from "../lib/garmentSegmenter";
import { findSourceObjects, guessWearable, preloadSourceObjectModels } from "../lib/sourceObjects";
import { toParseCanvas } from "../lib/photoTryOnParsing";
import { warpImage, type WarpDot } from "../lib/freeformWarp";
import { fabricRegionAt } from "../lib/fabricRegion";
import { isGarmentClass } from "../lib/photoTryOn";
import BodySilhouetteView from "./BodySilhouetteView";
import MobileScrollbars, { SCROLLBAR_SCREENS } from "./MobileScrollbars";
import { METALLIC_COLORS, fillGaps, findGaps, hexToRgb as colorHexToRgb, replaceColor, rgbToHex, type Rgb } from "../lib/colorReplace";

// How far apart (in workspace pixels) the dots around an object added to the workspace are
// The four corners of a picture: its outline (clip) dots, which aren't shown; the dots shown are the ones the user
// puts on it with a click, to reshape it by dragging (warpDots)
const cornerDotsOf = (width: number, height: number) => [
  { id: "tl", x: 0, y: 0 },
  { id: "tr", x: width, y: 0 },
  { id: "br", x: width, y: height },
  { id: "bl", x: 0, y: height },
];
// A click moving less than this (workspace units) puts a dot on the picture; more is a drag of the picture
const DOT_CLICK_SLOP = 4;
// The clothing model's garment classes (1, shirt, to 13, cape): a Source object of one is worn as a garment
const LAST_CLOTHING_CLASS = 13;

const MOBILE_BREAKPOINT = 1024;
// The design handed to the try-on is rendered this big (px, its longer side; the try-on parses pictures at this
// size), at most this many times its size on screen
const TRY_ON_RENDER_SIDE = 1024;
const TRY_ON_RENDER_MAX_SCALE = 4;

// Header controls scale with the browser window's width (height, padding and text, each between a
// minimum and a maximum), so the header fits small windows and isn't cramped on large ones
const toolbarControlClass = `relative flex h-[clamp(1.75rem,2.6vw,2.25rem)] min-w-0 items-center justify-center overflow-hidden rounded-2xl border px-[clamp(0.35rem,0.8vw,0.75rem)] text-[length:clamp(0.6rem,0.85vw,0.8rem)] font-medium tracking-[0.01em] transition-all whitespace-nowrap`;
const toolbarSelectClass = `h-[clamp(1.75rem,2.6vw,2.25rem)] min-w-0 w-full rounded-2xl border border-cyan-900/25 bg-gradient-to-b from-cyan-200 via-cyan-300 to-cyan-400 px-[clamp(0.35rem,0.8vw,0.75rem)] text-[length:clamp(0.6rem,0.8vw,0.7rem)] font-medium text-cyan-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_5px_12px_rgba(8,145,178,0.16),0_2px_0_rgba(14,116,144,0.4)] transition-all focus:outline-none focus:ring-2 focus:ring-cyan-900 cursor-pointer`;
const toolbarCanvasWrapperClass = `${toolbarControlClass} w-[clamp(6.5rem,10vw,9rem)] gap-1.5 bg-gradient-to-b from-white via-slate-50 to-slate-100 border-slate-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),inset_0_-1px_0_rgba(148,163,184,0.22),0_10px_22px_rgba(15,23,42,0.1),0_3px_8px_rgba(15,23,42,0.06)] backdrop-blur-md`;
const toolbarButtonBaseClass = `${toolbarControlClass} bg-white border-slate-300 text-black [text-shadow:0_1px_0_rgba(255,255,255,0.55),0_0_1px_rgba(0,0,0,0.9)] shadow-[inset_0_2px_0_rgba(255,255,255,0.82),inset_0_-1px_0_rgba(148,163,184,0.18),0_10px_22px_rgba(15,23,42,0.14),0_3px_0_rgba(71,85,105,0.24)]`;
const toolbarButtonInteractiveClass = `${toolbarButtonBaseClass} active:scale-95 active:translate-y-[1px] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_10px_rgba(15,23,42,0.12),0_1px_0_rgba(51,65,85,0.18)]`;
const leftToolButtonBaseClass = `group relative flex h-9 items-center justify-center rounded-lg border px-2 text-sm font-medium text-black transition-all shadow-[inset_0_1px_0_rgba(255,255,255,0.78),0_6px_14px_rgba(15,23,42,0.12),0_2px_0_rgba(51,65,85,0.16)] hover:-translate-y-0.5 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_10px_18px_rgba(15,23,42,0.16),0_3px_0_rgba(51,65,85,0.2)] active:translate-y-[1px] active:shadow-[inset_0_2px_4px_rgba(15,23,42,0.14),0_4px_8px_rgba(15,23,42,0.12)]`;
const ghostCursorHotspot = { x: 16, y: 16 };
const leftToolColorMap = {
  source: {
    idle: {
      backgroundColor: "#fef08a",
      borderColor: "#eab308",
      color: "#000000",
    },
    active: {
      backgroundColor: "#fde68a",
      borderColor: "#f59e0b",
      color: "#000000",
    },
  },
  cursor: {
    idle: {
      backgroundColor: "#f9a8d4",
      borderColor: "#ec4899",
      color: "#000000",
    },
    active: {
      backgroundColor: "#f472b6",
      borderColor: "#db2777",
      color: "#000000",
    },
  },
  scissor: {
    idle: {
      backgroundColor: "#93c5fd",
      borderColor: "#3b82f6",
      color: "#000000",
    },
    active: {
      backgroundColor: "#60a5fa",
      borderColor: "#2563eb",
      color: "#000000",
    },
  },
  pen: {
    idle: {
      backgroundColor: "#86efac",
      borderColor: "#22c55e",
      color: "#000000",
    },
    active: {
      backgroundColor: "#4ade80",
      borderColor: "#16a34a",
      color: "#000000",
    },
  },
  ghost: {
    idle: {
      backgroundColor: "#c4b5fd",
      borderColor: "#8b5cf6",
      color: "#000000",
    },
    active: {
      backgroundColor: "#a78bfa",
      borderColor: "#7c3aed",
      color: "#000000",
    },
  },
  shapes: {
    idle: {
      backgroundColor: "#fecaca",
      borderColor: "#f87171",
      color: "#000000",
    },
    active: {
      backgroundColor: "#fca5a5",
      borderColor: "#ef4444",
      color: "#000000",
    },
  },
  fill: {
    idle: {
      backgroundColor: "#fed7aa",
      borderColor: "#fb923c",
      color: "#000000",
    },
    active: {
      backgroundColor: "#fdba74",
      borderColor: "#f97316",
      color: "#000000",
    },
  },
  erase: {
    idle: {
      backgroundColor: "#bfdbfe",
      borderColor: "#60a5fa",
      color: "#000000",
    },
    active: {
      backgroundColor: "#93c5fd",
      borderColor: "#3b82f6",
      color: "#000000",
    },
  },
} as const;

const AdBanner = () => {
  if (!process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_CLIENT) {
    return null;
  }

  return (
    <div className="w-full bg-slate-100 border-t border-slate-200 flex justify-center items-center py-2 shrink-0 min-h-[60px] md:min-h-[100px] overflow-hidden z-50 relative">
      <AdSlot
        slot="auto"
        format="auto"
        style={{ width: "100%", maxWidth: "728px", height: "90px" }}
      />
    </div>
  );
};

interface Dot {
  id: string;
  x: number;
  y: number;
}
interface DotClusterMember {
  kind: "shape" | "stroke";
  itemId: string;
  dotId: string;
}
interface DotCluster {
  id: string;
  members: DotClusterMember[];
}
interface ClipboardShape extends DistortableShape {
  clipboardSource?: "vector" | "selection-crop";
}
interface RecordedTutorialStep {
  type:
    | "click"
    | "contextmenu"
    | "tool-select"
    | "drag_dot"
    | "draw"
    | "erase_action"
    | "drag_shape"
    | "drag_stroke"
    | "resize_item";
  targetId: string;
  label: string;
  timestamp: number;
  text?: string;
  clientX?: number;
  clientY?: number;
  canvasX?: number;
  canvasY?: number;
  endClientX?: number;
  endClientY?: number;
  endCanvasX?: number;
  endCanvasY?: number;
  targetDotId?: string;
  targetDotIndex?: number;
  targetShapePositionX?: number;
  targetShapePositionY?: number;
  targetShapeScale?: number;
  targetShapeDots?: Dot[];
  targetShapeImg?: string;
  targetShapeDims?: { width: number; height: number };
  targetShapeRotation?: number;
  targetShapeIsMannequin?: boolean;
  finalShapePositionX?: number;
  finalShapePositionY?: number;
  startDotX?: number;
  startDotY?: number;
  endDotX?: number;
  endDotY?: number;
  dragOffsetX?: number;
  dragOffsetY?: number;
  fillTargetKind?: "shape" | "stroke";
  finalShapeScale?: number;
  finalStrokeScaleFactor?: number;
}
interface FabricLayer {
  src: string;
  area: { x: number; y: number; width: number; height: number };
  // The fabric's own size (drawn at it, centred on the area); absent: stretched over the whole item
  naturalWidth?: number;
  naturalHeight?: number;
  // The piece of fabric it replaces (white where it goes, over the whole item; from fabricRegionAt), when it
  // was pasted onto the fabric under the cursor: only there, not the whole area
  maskSrc?: string;
}
// Where pasted fabric is drawn over an area: filling it, with its own proportions kept (scaled evenly until it
// covers the area, centred, the overflow cropped off by the area's clip: never stretched or tiled); without a
// known size (fabric pasted before), stretched over it
const fabricImageRect = (
  area: { x: number; y: number; width: number; height: number },
  naturalWidth?: number,
  naturalHeight?: number,
) => {
  if (!naturalWidth || !naturalHeight) return area;
  const cover = Math.max(area.width / naturalWidth, area.height / naturalHeight);
  const width = naturalWidth * cover;
  const height = naturalHeight * cover;
  return {
    x: area.x + (area.width - width) / 2,
    y: area.y + (area.height - height) / 2,
    width,
    height,
  };
};

interface DistortableShape {
  id: string;
  img: string;
  // What the Source window found it to be (for the try-on to know what it's worn as)
  wearable?: "garment" | "jewellery";
  fabricFillSrc?: string;
  fabricFillWidth?: number;
  fabricFillHeight?: number;
  fabricPasteArea?: { x: number; y: number; width: number; height: number };
  fabricPasteAreas?: { x: number; y: number; width: number; height: number }[];
  fabricLayers?: FabricLayer[];
  dots: Dot[];
  // Dots the user put on the picture (a click) to reshape it free-hand by dragging them, and the picture as it
  // was before any of that (img is the reshaped one)
  warpDots?: WarpDot[];
  warpBaseImg?: string;
  dims: { width: number; height: number };
  position: { x: number; y: number };
  scale: number;
  rotation?: number;
  showDots: boolean;
  fillColor?: string;
  clothType?: string;
  baseFill?: string;
  fillOpacity?: number;
  erasedPaths: string[];
  isMannequin?: boolean;
  isGarment?: boolean;
  groupId?: string;
  zIndex?: number;
  stretchFactor?: number;
  isDrapingAnimated?: boolean;
}
interface Stroke {
  id: string;
  points: { id: string; x: number; y: number }[];
  centerPath?: { id: string; x: number; y: number }[];
  color: string;
  width: number;
  strokeStyle?: "solid" | "mesh";
  strokeRole?: "default" | "mesh-horizontal" | "mesh-vertical";
  meshOffset?: number;
  meshPattern?: {
    horizontalLines: number;
    verticalLines: number;
  };
  fabricFillSrc?: string;
  fabricFillWidth?: number;
  fabricFillHeight?: number;
  fabricPasteArea?: { x: number; y: number; width: number; height: number };
  fabricPasteAreas?: { x: number; y: number; width: number; height: number }[];
  fabricLayers?: FabricLayer[];
  rotation?: number;
  fillColor?: string;
  clothType?: string;
  baseFill?: string;
  fillOpacity?: number;
  groupId?: string;
  closed?: boolean;
  zIndex?: number;
  visible?: boolean;
  // Spots rubbed out with the eraser (in the stroke's own, unrotated coordinates): hidden, the rest of the
  // stroke left exactly as it is (nothing joined up across them)
  erasedSpots?: Array<{ x: number; y: number; r: number }>;
}
type HistoryItem = { shapes: DistortableShape[]; strokes: Stroke[] };
type DetectedSourceArticle = {
  id: string;
  label: string;
  classId: number;
  jewellery?: boolean;
  imageDataUrl: string;
  bounds: { x: number; y: number; width: number; height: number };
  pixelCount: number;
  rawLabel?: string;
  color?: { r: number; g: number; b: number; a: number };
};

const toArticlePreviewColor = (color?: {
  r: number;
  g: number;
  b: number;
  a: number;
}) => {
  if (!color) return "rgba(241, 245, 249, 1)";
  const red = Math.round(color.r * 255);
  const green = Math.round(color.g * 255);
  const blue = Math.round(color.b * 255);
  const alpha = Math.max(0.18, Math.min(color.a, 0.35));
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
};

interface MannequinMeasurements {
  bust: number;
  underBust: number;
  waist: number;
  hips: number;
  torsoLength: number;
  shoulderWidth: number;
  neckCircumference: number;
}

const DEFAULT_MESH_PATTERN = {
  horizontalLines: 3,
  verticalLines: 4,
} as const;

// designToOpen: a submitted design being opened (its id), which the Studio places on its workspace
export function Studio({ onBack, designToOpen }: { onBack: () => void; designToOpen?: string | null }) {
  // Open from the start, so choosing a source image is the first thing the studio offers
  const [showSourceWindow, setShowSourceWindow] = useState(true);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [showTopPanelMenu, setShowTopPanelMenu] = useState(false);
  const isProcessingRef = useRef(false);
  // ...existing state hooks...
  // All shape state hooks...
  const [workspaceShapes, setWorkspaceShapes] = useState<DistortableShape[]>(
    [],
  );
  // ...other state hooks...
  // Place after workspaceShapes is defined:
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  // The item last clicked on the workspace, an image or a drawn stroke (null after clicking empty canvas)
  const [lastClickedItem, setLastClickedItem] = useState<{
    type: "shape" | "stroke";
    id: string;
  } | null>(null);
  const selectedShape = selectedShapeId
    ? workspaceShapes?.find((s) => s.id === selectedShapeId)
    : null;

  // Helper: convert dataURL to File

  const closeActiveLoops = useCallback(() => {
    setStrokes((prevStrokes) =>
      prevStrokes.map((stroke) => {
        if (!stroke.closed && stroke.points.length > 2) {
          return { ...stroke, closed: true };
        }
        return stroke;
      }),
    );
  }, []);

  const syncWorkspaceToTryOn = (): Promise<string | null> => {
    return new Promise((resolve) => {
      const svgEl = document.getElementById("workspace-svg");
      if (!svgEl) {
        console.warn(
          "Workspace canvas element not found for Try-On synchronization.",
        );
        return resolve(null);
      }

      const targetShapeId =
        selectedShapeId ||
        [...workspaceShapes].reverse().find((s) => !s.isMannequin && !!s.img)
          ?.id ||
        null;

      // (The design being tried on: the one selected, else the newest picture; with its group, if it's in one)
      const selectedShapeForTryOn = targetShapeId
        ? workspaceShapes.find((s) => s.id === targetShapeId) || null
        : null;

      const selectedGroupIds = new Set<string>();
      if (selectedShapeForTryOn?.groupId) {
        selectedGroupIds.add(selectedShapeForTryOn.groupId);
      }

      if (selectionRect) {
        workspaceShapes.forEach((shape) => {
          const bbox = getBoundingBox(shape);
          if (isItemInRect(bbox, selectionRect) && shape.groupId) {
            selectedGroupIds.add(shape.groupId);
          }
        });
        strokes.forEach((stroke) => {
          const bbox = getBoundingBox(stroke);
          if (isItemInRect(bbox, selectionRect) && stroke.groupId) {
            selectedGroupIds.add(stroke.groupId);
          }
        });
      }

      const targetShapeIds =
        selectedGroupIds.size > 0
          ? new Set(
              workspaceShapes
                .filter(
                  (shape) =>
                    !!shape.groupId && selectedGroupIds.has(shape.groupId),
                )
                .map((shape) => shape.id),
            )
          : new Set(targetShapeId ? [targetShapeId] : []);

      try {
        console.log(
          "💾 [TRY-ON PIPELINE] Initializing comprehensive design texture parsing environment...",
        );

        // 1. Capture exact live metrics
        const rect = svgEl.getBoundingClientRect();
        const width = rect.width || svgEl.clientWidth || 800;
        const height = rect.height || svgEl.clientHeight || 600;
        let exportX = 0;
        let exportY = 0;
        let exportWidth = width;
        let exportHeight = height;

        // Crop export to selected/active image bounds instead of full canvas.
        if (targetShapeIds.size > 0) {
          const targetRects = Array.from(targetShapeIds)
            .map(
              (id) =>
                svgEl.querySelector(
                  `[data-shape-id="${id}"]`,
                ) as SVGGraphicsElement | null,
            )
            // (And everything else in the groups, drawn strokes too: a sleeve drawn beside a picture isn't cut off)
            .concat(
              Array.from(selectedGroupIds).flatMap((groupId) =>
                Array.from(
                  svgEl.querySelectorAll<SVGGraphicsElement>(
                    `g[data-group-id="${CSS.escape(groupId)}"]`,
                  ),
                ),
              ),
            )
            .filter((el): el is SVGGraphicsElement => !!el)
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.width > 0 && r.height > 0);

          if (targetRects.length > 0) {
            const left = Math.min(...targetRects.map((r) => r.left));
            const top = Math.min(...targetRects.map((r) => r.top));
            const right = Math.max(...targetRects.map((r) => r.right));
            const bottom = Math.max(...targetRects.map((r) => r.bottom));

            const padding = 8;
            const x = left - rect.left;
            const y = top - rect.top;
            const w = right - left;
            const h = bottom - top;

            exportX = Math.max(0, x - padding);
            exportY = Math.max(0, y - padding);
            exportWidth = Math.max(
              1,
              Math.min(width - exportX, w + padding * 2),
            );
            exportHeight = Math.max(
              1,
              Math.min(height - exportY, h + padding * 2),
            );
          }
        }

        const viewBox = `${exportX} ${exportY} ${exportWidth} ${exportHeight}`;

        // 2. Clone the active workspace layout tree
        const clonedSvg = svgEl.cloneNode(true) as SVGElement;

        // 3. FORCE DEEP DEFS INJECTION (Bypass component cross-tree encapsulation for patterns)
        let targetDefs = clonedSvg.querySelector("defs");
        if (!targetDefs) {
          targetDefs = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "defs",
          );
          clonedSvg.insertBefore(targetDefs, clonedSvg.firstChild);
        }

        const sourceDefs = svgEl.querySelectorAll(
          "defs pattern, defs linearGradient, defs filter, pattern",
        );
        sourceDefs.forEach((defElement) => {
          if (
            defElement.id &&
            !targetDefs!.querySelector(`#${defElement.id}`)
          ) {
            targetDefs!.appendChild(defElement.cloneNode(true));
          }
        });

        // 4. STRIP INTERACTIVE EDITOR HUD CLUTTER ONLY (Handles, nodes, control lines)
        const workspaceClutter = clonedSvg.querySelectorAll(
          [
            "circle", // Vector node drag anchors
            "rect[stroke-dasharray]", // Selection transform wireframes
            'rect[fill="#f97316"]', // Resize handle
            "line", // Connectivity lines
            '[id^="dot-"]', // Custom layout tracking nodes
            '[class*="handle"]', // Handle interface nodes
            '[class*="grid"]', // Workspace graph background mesh
            "#grid-pattern", // Master coordinate grid pattern
          ].join(","),
        );

        workspaceClutter.forEach((el) => el.remove());

        // 5. Remove only mannequin/template helper layers; keep user design images.
        const templateElements = clonedSvg.querySelectorAll(
          ["image", "path", "g"].join(","),
        );

        templateElements.forEach((el) => {
          // Rule A: Never touch texture components or patterns nesting fabrics
          if (
            el.closest("pattern") ||
            el.closest("defs") ||
            el.tagName.toLowerCase() === "pattern"
          ) {
            return;
          }

          const id = el.getAttribute("id") || "";
          const className = el.getAttribute("class") || "";
          const dataShapeId = el.getAttribute("data-shape-id") || "";

          // Keep all user artwork. Strip only mannequin/template helper layers.
          const isTemplateAsset =
            id.includes("mannequin") ||
            className.includes("mannequin") ||
            dataShapeId.includes("mannequin");

          if (isTemplateAsset) {
            // Remove the elements cleanly so the graphics framework bypasses drawing them entirely
            el.remove();
          }
        });

        // 5b. Keep only selected target branch(es) for Try-On export.
        if (targetShapeIds.size > 0 || selectedGroupIds.size > 0) {
          Array.from(clonedSvg.children).forEach((child) => {
            const tag = child.tagName.toLowerCase();
            if (tag === "defs") return;

            if (tag !== "g") {
              child.remove();
              return;
            }

            const childShapeId = child.getAttribute("data-shape-id") || "";
            const childGroupId = child.getAttribute("data-group-id") || "";
            const keepByShape = childShapeId
              ? targetShapeIds.has(childShapeId)
              : false;
            const keepByGroup = childGroupId
              ? selectedGroupIds.has(childGroupId)
              : false;

            if (!keepByShape && !keepByGroup) {
              child.remove();
            }
          });
        }

        // 6. ASYNCHRONOUS INLINE ASSET CONVERSION PIPELINE FOR MODIFIED TEXTURES
        const imageElements = clonedSvg.querySelectorAll("image, img");
        const promises: Promise<void>[] = [];

        imageElements.forEach((img) => {
          // Keep only selected target shape images in Try-On payload.
          const imageShapeId = img.getAttribute("data-shape-id") || "";
          if (
            targetShapeIds.size > 0 &&
            imageShapeId &&
            !targetShapeIds.has(imageShapeId)
          ) {
            img.remove();
            return;
          }

          const href =
            img.getAttribute("href") || (img as HTMLImageElement).src;
          if (href && !href.startsWith("data:")) {
            const p = new Promise<void>((resolveImg) => {
              const tempCanvas = document.createElement("canvas");
              const tempCtx = tempCanvas.getContext("2d");
              const testImg = new Image();
              testImg.crossOrigin = "anonymous";

              testImg.onload = () => {
                tempCanvas.width = testImg.naturalWidth;
                tempCanvas.height = testImg.naturalHeight;
                tempCtx?.drawImage(testImg, 0, 0);
                try {
                  const base64Data = tempCanvas.toDataURL("image/png");
                  img.setAttribute("href", base64Data);
                  img.removeAttribute("xlink:href");
                } catch (e) {
                  console.warn(
                    "Fabric asset cross-origin generation bypassed.",
                  );
                }
                resolveImg();
              };
              testImg.onerror = () => resolveImg();
              testImg.src = href;
            });
            promises.push(p);
          }
        });

        // 7. COMPILING FLATTENED RENDER snapshot
        Promise.all(promises).then(() => {
          // (Rendered larger than it shows on screen, up to TRY_ON_RENDER_SIDE on its longer side: the
          // try-on stretches the garment onto a full-size photo, and a screen-size render comes out blurred)
          const renderScale = Math.min(
            TRY_ON_RENDER_MAX_SCALE,
            Math.max(1, TRY_ON_RENDER_SIDE / Math.max(exportWidth, exportHeight, 1)),
          );
          const renderWidth = Math.round(exportWidth * renderScale);
          const renderHeight = Math.round(exportHeight * renderScale);
          clonedSvg.setAttribute("width", renderWidth.toString());
          clonedSvg.setAttribute("height", renderHeight.toString());
          clonedSvg.setAttribute("viewBox", viewBox);

          clonedSvg.removeAttribute("class");
          clonedSvg.style.width = `${renderWidth}px`;
          clonedSvg.style.height = `${renderHeight}px`;
          clonedSvg.style.transform = "none";

          const serializer = new XMLSerializer();
          let svgString = serializer.serializeToString(clonedSvg);
          if (!svgString.includes("http://www.w3.org/2000/svg")) {
            svgString = svgString.replace(
              "<svg",
              '<svg xmlns="http://www.w3.org/2000/svg"',
            );
          }

          const canvas = document.createElement("canvas");
          canvas.width = renderWidth;
          canvas.height = renderHeight;
          const ctx = canvas.getContext("2d");

          if (!ctx) {
            console.error("Hardware rendering sub-context missing.");
            return resolve(null);
          }

          const finalImg = new Image();
          finalImg.crossOrigin = "anonymous";
          finalImg.decoding = "async";

          const svgBlob = new Blob([svgString], {
            type: "image/svg+xml;charset=utf-8",
          });
          const svgUrl = URL.createObjectURL(svgBlob);

          finalImg.onload = () => {
            URL.revokeObjectURL(svgUrl);
            ctx.clearRect(0, 0, renderWidth, renderHeight);
            ctx.drawImage(finalImg, 0, 0, renderWidth, renderHeight);

            const dataUrlOutput = canvas.toDataURL("image/png");
            setRenderedWorkspaceImg(dataUrlOutput);

            console.log(
              "💾 [TRY-ON PIPELINE] ✅ Filtered custom modifications compiled successfully!",
            );
            resolve(dataUrlOutput);
          };

          finalImg.onerror = () => {
            URL.revokeObjectURL(svgUrl);
            console.error(
              "💾 [TRY-ON PIPELINE] ❌ Final framework payload render aborted.",
            );
            resolve(null);
          };

          finalImg.src = svgUrl;
        });
      } catch (error) {
        console.error("💾 [TRY-ON PIPELINE] ❌ Frame compiler crash:", error);
        resolve(null);
      }
    });
  };

  // helper: convert hex color + alpha (0..1) to rgba() string
  const hexToRgba = (hex: string, alpha = 1) => {
    if (!hex) return `rgba(0,0,0,${alpha})`;
    const h = hex.replace("#", "");
    const normalized =
      h.length === 3
        ? h
            .split("")
            .map((c) => c + c)
            .join("")
        : h;
    const bigint = parseInt(normalized, 16);
    const r = (bigint >> 16) & 255;
    const g = (bigint >> 8) & 255;
    const b = bigint & 255;
    return `rgba(${r},${g},${b},${alpha})`;
  };
  // Generate a texture data URL for cloth types (higher variety + distinct styles)
  const generateTextureDataUrl = (color: string, type: string, size = 128) => {
    try {
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const ctx = c.getContext("2d");
      if (!ctx) return "";
      // base
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, size, size);

      // helper: apply subtle noise
      const applyNoise = (amount = 0.03, dots = 1000) => {
        for (let i = 0; i < dots; i++) {
          ctx.fillStyle = `rgba(255,255,255,${Math.random() * amount})`;
          ctx.fillRect(Math.random() * size, Math.random() * size, 1, 1);
        }
      };

      if (type === "cotton") {
        // fine matte grain
        applyNoise(0.035, 1200);
      } else if (type === "linen") {
        // visible cross-thread weave with slight irregularity
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.lineWidth = Math.max(1, size / 64);
        for (let i = 0; i < size; i += Math.max(8, Math.round(size / 12))) {
          ctx.beginPath();
          const xJitter = (Math.random() - 0.5) * 2;
          ctx.moveTo(i + xJitter, 0);
          ctx.lineTo(i + xJitter, size);
          ctx.stroke();
        }
        for (let j = 0; j < size; j += Math.max(8, Math.round(size / 12))) {
          ctx.beginPath();
          const yJitter = (Math.random() - 0.5) * 2;
          ctx.moveTo(0, j + yJitter);
          ctx.lineTo(size, j + yJitter);
          ctx.stroke();
        }
        applyNoise(0.02, 500);
      } else if (type === "denim") {
        // diagonal twill with brighter weft lines
        const twill = Math.max(6, Math.round(size / 20));
        ctx.lineWidth = Math.max(1, size / 96);
        ctx.strokeStyle = "rgba(255,255,255,0.10)";
        for (let i = -size; i < size * 2; i += twill) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + size, size);
          ctx.stroke();
        }
        // subtle shadow overlay for depth
        ctx.globalAlpha = 0.06;
        ctx.fillStyle = "rgba(0,0,0,0.06)";
        ctx.fillRect(0, 0, size, size);
        ctx.globalAlpha = 1;
        applyNoise(0.02, 500);
      } else if (type === "silk") {
        // smooth directional sheen
        const g = ctx.createLinearGradient(-size * 0.2, 0, size * 0.8, 0);
        g.addColorStop(0, "rgba(255,255,255,0.24)");
        g.addColorStop(0.5, "rgba(255,255,255,0.02)");
        g.addColorStop(1, "rgba(255,255,255,0.18)");
        ctx.globalCompositeOperation = "soft-light";
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        ctx.globalCompositeOperation = "source-over";
        // soft curved highlight
        ctx.globalAlpha = 0.14;
        ctx.beginPath();
        ctx.ellipse(
          size * 0.5,
          size * 0.35,
          size * 0.7,
          size * 0.2,
          -0.25,
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = "white";
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (type === "velvet") {
        // dense pile with vertical sheen
        applyNoise(0.02, 500);
        ctx.strokeStyle = "rgba(255,255,255,0.08)";
        ctx.lineWidth = Math.max(1, size / 160);
        for (let x = 0; x < size; x += 2) {
          const h = (Math.random() * 2 - 1) * 2;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x + h, size);
          ctx.stroke();
        }
        // vertical subtle streaks
        ctx.globalAlpha = 0.06;
        const gradV = ctx.createLinearGradient(0, 0, 0, size);
        gradV.addColorStop(0, "white");
        gradV.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = gradV;
        ctx.fillRect(0, 0, size, size);
        ctx.globalAlpha = 1;
      } else if (type === "spun") {
        // short directional fiber strokes
        ctx.strokeStyle = "rgba(255,255,255,0.08)";
        ctx.lineWidth = Math.max(1, size / 160);
        for (let i = 0; i < 3000; i++) {
          const x = Math.random() * size;
          const y = Math.random() * size;
          const len = Math.random() * 8 + 2;
          const ang = (Math.random() - 0.5) * Math.PI;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
          ctx.stroke();
        }
        applyNoise(0.01, 300);
      } else if (type === "chiffon") {
        // chiffon: produce an inline SVG data-URL (layered translucent folds)
        try {
          const w = size,
            h = size;
          const base = color;
          const svg = `<?xml version="1.0" encoding="utf-8"?>\n<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>\n  <defs>\n    <linearGradient id='gSoft' x1='0' y1='0' x2='1' y2='0'>\n      <stop offset='0' stop-color='rgba(255,255,255,0.20)'/>\n      <stop offset='0.5' stop-color='rgba(255,255,255,0.03)'/>\n      <stop offset='1' stop-color='rgba(255,255,255,0.14)'/>\n    </linearGradient>\n    <filter id='blurLarge' x='-60%' y='-60%' width='220%' height='220%'><feGaussianBlur stdDeviation='8' result='b'/></filter>\n    <filter id='blurSmall' x='-30%' y='-30%' width='160%' height='160%'><feGaussianBlur stdDeviation='3' result='s'/></filter>\n    <radialGradient id='grain' cx='50%' cy='50%' r='50%'><stop offset='0' stop-color='rgba(255,255,255,0.02)'/><stop offset='1' stop-color='rgba(255,255,255,0)'/></radialGradient>\n  </defs>\n  <rect width='100%' height='100%' fill='${base}'/>\n  <!-- layered translucent folds -->\n  <g opacity='0.9' filter='url(#blurLarge)'>\n    <path d='M0 ${Math.round(h * 0.08)} C ${Math.round(w * 0.18)} ${Math.round(h * 0.02)} ${Math.round(w * 0.42)} ${Math.round(h * 0.22)} ${Math.round(w * 0.6)} ${Math.round(h * 0.08)} C ${Math.round(w * 0.76)} ${Math.round(h * 0.0)} ${Math.round(w * 0.9)} ${Math.round(h * 0.14)} ${w} ${Math.round(h * 0.08)} L ${w} ${h} L 0 ${h} Z' fill='white' opacity='0.07'/>\n    <path d='M0 ${Math.round(h * 0.38)} C ${Math.round(w * 0.14)} ${Math.round(h * 0.26)} ${Math.round(w * 0.36)} ${Math.round(h * 0.6)} ${Math.round(w * 0.62)} ${Math.round(h * 0.36)} C ${Math.round(w * 0.78)} ${Math.round(h * 0.24)} ${Math.round(w * 0.9)} ${Math.round(h * 0.46)} ${w} ${Math.round(h * 0.38)} L ${w} ${h} L 0 ${h} Z' fill='white' opacity='0.06'/>\n    <path d='M0 ${Math.round(h * 0.68)} C ${Math.round(w * 0.12)} ${Math.round(h * 0.54)} ${Math.round(w * 0.34)} ${Math.round(h * 0.9)} ${Math.round(w * 0.58)} ${Math.round(h * 0.66)} C ${Math.round(w * 0.76)} ${Math.round(h * 0.5)} ${Math.round(w * 0.9)} ${Math.round(h * 0.76)} ${w} ${Math.round(h * 0.68)} L ${w} ${h} L 0 ${h} Z' fill='white' opacity='0.05'/>\n  </g>\n  <!-- finer folds and highlights -->\n  <g opacity='0.8' filter='url(#blurSmall)'>\n    <path d='M0 ${Math.round(h * 0.18)} C ${Math.round(w * 0.22)} ${Math.round(h * 0.08)} ${Math.round(w * 0.44)} ${Math.round(h * 0.28)} ${Math.round(w * 0.64)} ${Math.round(h * 0.14)} C ${Math.round(w * 0.8)} ${Math.round(h * 0.06)} ${Math.round(w * 0.92)} ${Math.round(h * 0.2)} ${w} ${Math.round(h * 0.18)} L ${w} ${h} L 0 ${h} Z' fill='white' opacity='0.04'/>\n    <path d='M0 ${Math.round(h * 0.5)} C ${Math.round(w * 0.16)} ${Math.round(h * 0.36)} ${Math.round(w * 0.38)} ${Math.round(h * 0.66)} ${Math.round(w * 0.62)} ${Math.round(h * 0.44)} C ${Math.round(w * 0.78)} ${Math.round(h * 0.32)} ${Math.round(w * 0.9)} ${Math.round(h * 0.52)} ${w} ${Math.round(h * 0.5)} L ${w} ${h} L 0 ${h} Z' fill='white' opacity='0.035'/>\n  </g>\n  <!-- soft sheen overlay -->\n  <rect width='100%' height='100%' fill='url(#gSoft)' opacity='0.06'/>\n  <!-- subtle grain to simulate fibres -->\n  <rect width='100%' height='100%' fill='url(#grain)' opacity='0.02'/>\n</svg>`;
          return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
        } catch (err) {
          // fallback to canvas-based subtle noise
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, size, size);
          ctx.globalAlpha = 1;
          const g2 = ctx.createLinearGradient(0, 0, 0, size);
          g2.addColorStop(0, "rgba(255,255,255,0.16)");
          g2.addColorStop(0.5, "rgba(255,255,255,0.02)");
          g2.addColorStop(1, "rgba(255,255,255,0.08)");
          ctx.fillStyle = g2;
          ctx.fillRect(0, 0, size, size);
          applyNoise(0.008, 250);
        }
      } else if (type === "polyester") {
        // micro-grid with subtle sheen
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.lineWidth = Math.max(0.6, size / 256);
        const step = Math.max(3, Math.round(size / 20));
        for (let i = 0; i < size; i += step) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i, size);
          ctx.stroke();
        }
        for (let j = 0; j < size; j += step) {
          ctx.beginPath();
          ctx.moveTo(0, j);
          ctx.lineTo(size, j);
          ctx.stroke();
        }
        applyNoise(0.01, 350);
      }

      return c.toDataURL("image/png");
    } catch (e) {
      return "";
    }
  };

  // Map specific fabric names to the texture generator types used above.
  // This allows selecting a human-friendly fabric name (e.g. "satin") and
  // reusing an appropriate generator (e.g. `silk`) without duplicating code.
  const FABRIC_NAME_MAP: Record<string, string> = {
    // Base types
    gem: "gem",
    solid: "solid",
    cotton: "cotton",
    linen: "linen",
    denim: "denim",
    silk: "silk",
    velvet: "velvet",
    spun: "spun",
    chiffon: "chiffon",
    polyester: "polyester",
    jersey: "jersey",
    "double jersey": "double_jersey",
    interlock: "interlock",
    "french terry": "french_terry",
    "sweater knit": "sweater",
    ponte: "ponte",
    scuba: "scuba",
    "rib knit": "rib",
    rib: "rib",
    mesh: "mesh",
    ity: "ity",

    // Mapped from glossary
    acetate: "acetate",
    bamboo: "bamboo",
    batik: "batik",
    boucle: "boucle",
    broadcloth: "broadcloth",
    brocade: "brocade",
    buckram: "buckram",
    calico: "calico",
    cambric: "cambric",
    canvas: "canvas",
    cashmere: "cashmere",
    challis: "challis",
    cheesecloth: "cheesecloth",
    chenille: "chenille",
    chintz: "chintz",
    coir: "coir",
    corduroy: "corduroy",
    crepe: "crepe",
    "crepe de chine": "crepe_de_chine",
    damask: "damask",
    dobby: "dobby",
    duck: "duck",
    elastane: "elastane",
    "faux fur": "faux_fur",
    felt: "felt",
    flannel: "flannel",
    flannelette: "flannelette",
    fleece: "fleece",
    gabardine: "gabardine",
    georgette: "georgette",
    gingham: "gingham",
    goretex: "goretex",
    grosgrain: "grosgrain",
    hemp: "hemp",
    hessian: "hessian",
    jacquard: "jacquard",
    "jersey knit": "jersey_knit",
    jute: "jute",
    lace: "lace",
    lame: "lame",
    leather: "leather",
    lyocell: "lyocell",
    lycra: "lycra",
    microfiber: "microfiber",
    modal: "modal",
    moleskin: "moleskin",
    muslin: "muslin",
    neoprene: "neoprene",
    nylon: "nylon",
    oilcloth: "oilcloth",
    organdy: "organdy",
    organza: "organza",
    poplin: "poplin",
    rayon: "rayon",
    sateen: "sateen",
    satin: "satin",
    scrim: "scrim",
    seersucker: "seersucker",
    sheer: "sheer",
    slub: "slub",
    spandex: "spandex",
    stretch: "stretch",
    suede: "suede",
    taffeta: "taffeta",
    tencel: "tencel",
    terrycloth: "terrycloth",
    thick: "thick",
    ticking: "ticking",
    toile: "toile",
    tulle: "tulle",
    tweed: "tweed",
    twill: "twill",
    velveteen: "velveteen",
    velour: "velour",
    viscose: "viscose",
    voile: "voile",
    wool: "wool",

    default: "solid",
  };

  const normalizeFabric = (name?: string) => {
    if (!name) return "solid";
    const key = name.trim().toLowerCase();
    return (
      FABRIC_NAME_MAP[key] ||
      FABRIC_NAME_MAP[key.replace(/s$/, "")] ||
      FABRIC_NAME_MAP["default"]
    );
  };

  // Helper to get the correct image path for a fabric
  const getFabricImagePath = (fabricName: string) => {
    const normalized = normalizeFabric(fabricName);

    if (normalized === "voile") return "/swatches/voile.avif";

    // Check if we have a specific JPG for this fabric
    const jpgFabrics = [
      "acetate",
      "batik",
      "boucle",
      "brocade",
      "buckram",
      "calico",
      "cambric",
      "canvas",
      "cashmere",
      "cheesecloth",
      "chenille",
      "chiffon",
      "chintz",
      "coir",
      "corduroy",
      "cotton",
      "crepe",
      "crepe_de_chine",
      "denim",
      "dobby",
      "elastane",
      "faux_fur",
      "felt",
      "flannel",
      "flannelette",
      "fleece",
      "french_terry",
      "gabardine",
      "georgette",
      "gingham",
      "goretex",
      "grosgrain",
      "hemp",
      "hessian",
      "jacquard",
      "jersey_knit",
      "jute",
      "lace",
      "lame",
      "leather",
      "linen",
      "lycra",
      "lyocell",
      "microfiber",
      "moleskin",
      "muslin",
      "neoprene",
      "organza",
      "rib_knit",
      "satin",
      "spandex",
      "suede",
      "taffeta",
      "terrycloth",
      "ticking",
      "toile",
      "tulle",
      "velvet",
      "wool",
    ];

    if (jpgFabrics.includes(normalized)) {
      return `/swatches/${normalized}.jpg`;
    }

    // Fallback to generated texture
    return null;
  };

  const fabricOptions = [
    { value: "solid", label: "Solid" },
    { value: "gem", label: "Gem/Crystal" },
    { value: "metallic", label: "Metallic" },
    { value: "acetate", label: "Acetate" },
    { value: "bamboo", label: "Bamboo Fabric" },
    { value: "batik", label: "Batik" },
    { value: "boucle", label: "Boucle" },
    { value: "broadcloth", label: "Broadcloth" },
    { value: "brocade", label: "Brocade" },
    { value: "buckram", label: "Buckram" },
    { value: "calico", label: "Calico" },
    { value: "cambric", label: "Cambric" },
    { value: "canvas", label: "Canvas" },
    { value: "cashmere", label: "Cashmere" },
    { value: "challis", label: "Challis" },
    { value: "cheesecloth", label: "Cheesecloth" },
    { value: "chenille", label: "Chenille" },
    { value: "chiffon", label: "Chiffon" },
    { value: "chintz", label: "Chintz" },
    { value: "coir", label: "Coir" },
    { value: "corduroy", label: "Corduroy" },
    { value: "cotton", label: "Cotton" },
    { value: "crepe", label: "Crepe" },
    { value: "crepe de chine", label: "Crepe de Chine" },
    { value: "damask", label: "Damask" },
    { value: "denim", label: "Denim" },
    { value: "dobby", label: "Dobby" },
    { value: "duck", label: "Duck" },
    { value: "elastane", label: "Elastane" },
    { value: "faux fur", label: "Faux Fur" },
    { value: "felt", label: "Felt" },
    { value: "flannel", label: "Flannel" },
    { value: "flannelette", label: "Flannelette" },
    { value: "fleece", label: "Fleece" },
    { value: "gabardine", label: "Gabardine" },
    { value: "georgette", label: "Georgette" },
    { value: "gingham", label: "Gingham" },
    { value: "goretex", label: "Goretex" },
    { value: "grosgrain", label: "Grosgrain" },
    { value: "hemp", label: "Hemp" },
    { value: "hessian", label: "Hessian" },
    { value: "jacquard", label: "Jacquard" },
    { value: "jersey knit", label: "Jersey Knit" },
    { value: "jute", label: "Jute" },
    { value: "lace", label: "Lace" },
    { value: "lame", label: "Lame" },
    { value: "leather", label: "Leather" },
    { value: "linen", label: "Linen" },
    { value: "lyocell", label: "Lyocell" },
    { value: "lycra", label: "Lycra" },
    { value: "microfiber", label: "Microfiber" },
    { value: "modal", label: "Modal" },
    { value: "moleskin", label: "Moleskin" },
    { value: "muslin", label: "Muslin" },
    { value: "neoprene", label: "Neoprene" },
    { value: "nylon", label: "Nylon" },
    { value: "oilcloth", label: "Oilcloth" },
    { value: "organdy", label: "Organdy" },
    { value: "organza", label: "Organza" },
    { value: "polyester", label: "Polyester" },
    { value: "poplin", label: "Poplin" },
    { value: "rayon", label: "Rayon" },
    { value: "sateen", label: "Sateen" },
    { value: "satin", label: "Satin" },
    { value: "scrim", label: "Scrim" },
    { value: "seersucker", label: "Seersucker" },
    { value: "sheer", label: "Sheer" },
    { value: "silk", label: "Silk" },
    { value: "slub", label: "Slub" },
    { value: "spandex", label: "Spandex" },
    { value: "stretch", label: "Stretch" },
    { value: "suede", label: "Suede" },
    { value: "taffeta", label: "Taffeta" },
    { value: "tencel", label: "Tencel" },
    { value: "terrycloth", label: "Terrycloth" },
    { value: "thick", label: "Thick" },
    { value: "ticking", label: "Ticking" },
    { value: "toile", label: "Toile" },
    { value: "tulle", label: "Tulle" },
    { value: "tweed", label: "Tweed" },
    { value: "twill", label: "Twill" },
    { value: "velvet", label: "Velvet" },
    { value: "velveteen", label: "Velveteen" },
    { value: "velour", label: "Velour" },
    { value: "viscose", label: "Viscose" },
    { value: "voile", label: "Voile" },
    { value: "wool", label: "Wool" },
  ];

  const [showTryOn, setShowTryOn] = useState(false);
  const [showPartPainter, setShowPartPainter] = useState(false);
  const [showSourcePanel, setShowSourcePanel] = useState(false);
  const [renderedWorkspaceImg, setRenderedWorkspaceImg] = useState<
    string | null
  >(null);
  const [tryOnMode, setTryOnMode] = useState<
    "garment" | "necklace" | "earrings"
  >("garment");
  const [tryOnSource, setTryOnSource] = useState<"webcam" | "photo">(
    "webcam",
  );
  // Whether the try-on type was picked by hand; if not, the try-on works it out from the design (so a necklace
  // isn't put through the garment steps)
  const tryOnModePickedRef = useRef(false);
  // Arm/body/neck/shoulders outline saved from GarmentPartPainter
  const [garmentPartMask, setGarmentPartMask] = useState<string | null>(null);

  const [mounted, setMounted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  useEffect(() => {
    function syncSidebarForViewport() {
      if (typeof window === "undefined") return;
      if (window.innerWidth < MOBILE_BREAKPOINT && showSourceWindow) {
        setIsSidebarOpen(true);
      }
    }
    syncSidebarForViewport();
    window.addEventListener("resize", syncSidebarForViewport);
    return () => window.removeEventListener("resize", syncSidebarForViewport);
  }, [showSourceWindow]);
  const [tutorialStep, setTutorialStep] = useState<number | null>(null);
  const [tutorialDisabled, setTutorialDisabled] = useState(false);
  const [tutorialRecording, setTutorialRecording] = useState(false);
  const [recordedTutorialSteps, setRecordedTutorialSteps] = useState<
    RecordedTutorialStep[]
  >([]);
  const [tutorialAdminUnlocked, setTutorialAdminUnlocked] = useState(false);
  const [tutorialAdminPassword, setTutorialAdminPassword] = useState("");
  const [isHelpVideoOpen, setIsHelpVideoOpen] = useState(false);
  const [activeHelpVideoIndex, setActiveHelpVideoIndex] = useState(0);
  const [ghostCursor, setGhostCursor] = useState({
    x: 0,
    y: 0,
    active: false,
    clicking: false,
  });
  const [isTutorialPlaying, setIsTutorialPlaying] = useState(false);
  const isTutorialPlayingRef = useRef(false);
  const [showMannequinModal, setShowMannequinModal] = useState(false);
  const [showShapesModal, setShowShapesModal] = useState(false);
  const [showDrapeModal, setShowDrapeModal] = useState(false);
  const [aiDraping, setAiDraping] = useState<{ active: boolean; text: string }>(
    { active: false, text: "" },
  );
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(
    null,
  );
  const [armpitMeasurement, setArmpitMeasurement] = useState(20);
  const [garmentLength, setGarmentLength] = useState(25);
  const [measurements, setMeasurements] = useState<MannequinMeasurements>({
    bust: 111,
    underBust: 98,
    waist: 97,
    hips: 134,
    torsoLength: 51,
    shoulderWidth: 42,
    neckCircumference: 39,
  });

  // STATE FOR 4 NECK CLICKS
  const [manualShoulderMode, setManualShoulderMode] = useState<{
    garmentId: string;
    garmentLeftShoulder?: { x: number; y: number };
    garmentRightShoulder?: { x: number; y: number };
    mannequinLeftShoulder?: { x: number; y: number };
    mannequinRightShoulder?: { x: number; y: number };
  } | null>(null);

  const [templates, setTemplates] = useState<string[]>([]);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [originalSourceImage, setOriginalSourceImage] = useState<string | null>(
    null,
  );
  const [detectedSourceArticles, setDetectedSourceArticles] = useState<
    DetectedSourceArticle[]
  >([]);
  const [isDetectingSourceArticles, setIsDetectingSourceArticles] =
    useState(false);
  const [detectedSourceFor, setDetectedSourceFor] = useState<string | null>(
    null,
  );
  // Bumped by each search for objects, so a slower earlier one doesn't overwrite a newer one's
  const sourceDetectRequestRef = useRef(0);
  const [imgDims, setImgDims] = useState({ width: 0, height: 0 });
  const [sourceDots, setSourceDots] = useState<Dot[]>([]);
  const [activeTool, setActiveTool] = useState<
    "cursor" | "scissor" | "pen" | "ghost" | "fill" | "erase"
  >("cursor");
  const [workspaceBgColor, setWorkspaceBgColor] = useState<string>("white");
  const [activeColor, setActiveColor] = useState("#27EEF5");
  const [scissorDots, setScissorDots] = useState<{ x: number; y: number }[]>(
    [],
  );
  const scissorTargetRef = useRef<string | null>(null);
  const [activePenSize, setActivePenSize] = useState<number>(4);
  const [activePenStrokeType, setActivePenStrokeType] = useState<
    "solid" | "mesh"
  >("solid");
  const [activePenLineCount, setActivePenLineCount] = useState<number>(1);
  const [activePenLineSpacing, setActivePenLineSpacing] = useState<number>(14);
  const [meshLineSpacing, setMeshLineSpacing] = useState<number>(14);
  // How thick the mesh pen's lines are (its own: a mesh is many fine lines, not the pen's full width each)
  const [meshLineWidth, setMeshLineWidth] = useState<number>(1.5);
  const [activeFillOpacity, setActiveFillOpacity] = useState<number>(1);
  const [meshHorizontalLines, setMeshHorizontalLines] = useState<number>(
    DEFAULT_MESH_PATTERN.horizontalLines,
  );
  const [meshVerticalLines, setMeshVerticalLines] = useState<number>(
    DEFAULT_MESH_PATTERN.verticalLines,
  );
  const [keepOriginalColor, setKeepOriginalColor] = useState<boolean>(false);
  const [selectedClothType, setSelectedClothType] = useState<string>("solid");
  const [pickColorMode, setPickColorMode] = useState<boolean>(false);
  const [pickThreshold, setPickThreshold] = useState<number>(12);
  // The colour replacement being chosen: the shape, where it was clicked, the colour there, the new colour, and
  // whether its other shades change too (each to the same shade of the new colour). gap: a see-through spot was
  // clicked, to be filled (all: every gap in the shape, not just that one; blend: from the colours round it)
  const [colorSwap, setColorSwap] = useState<{
    shapeId: string; x?: number; y?: number; picked: string; target: string; shades: boolean; onlyPart: boolean;
    gap?: { all: boolean; blend: boolean };
  } | null>(null);
  const [showColorPanel, setShowColorPanel] = useState(false);
  const [showFabricDropdown, setShowFabricDropdown] = useState(false);
  const [showPenStrokeDropdown, setShowPenStrokeDropdown] = useState(false);
  const [isFabricLoading, setIsFabricLoading] = useState(false);
  // While the piece of fabric under the cursor is being found, for Replace Fabric Here (hourglass)
  const [isFindingFabric, setIsFindingFabric] = useState(false);
  const [globalShowDots, setGlobalShowDots] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    id: string;
    type: "shape" | "stroke" | "selection";
    clickX?: number;
    clickY?: number;
  } | null>(null);
  const [draggingDot, setDraggingDot] = useState<{
    shapeId: string;
    dotId: string;
  } | null>(null);
  // A reshaping dot being dragged, and a press on a picture that becomes a new dot if it isn't dragged
  const [draggingWarpDot, setDraggingWarpDot] = useState<{ shapeId: string; dotId: string } | null>(null);
  const pressOnShapeRef = useRef<{ shapeId: string; x: number; y: number } | null>(null);
  // The latest reshape asked for, per picture, done one frame at a time (the newest wins)
  const warpQueueRef = useRef(new Map<string, { base: string; dots: WarpDot[]; dims: { width: number; height: number } }>());
  const warpFrameRef = useRef<number | null>(null);
  const [draggingStrokeDot, setDraggingStrokeDot] = useState<{
    strokeId: string;
    dotId: string;
  } | null>(null);
  const [draggingShapeId, setDraggingShapeId] = useState<string | null>(null);
  const [draggingStrokeId, setDraggingStrokeId] = useState<string | null>(null);
  const [resizingId, setResizingId] = useState<string | null>(null);
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [selectionRect, setSelectionRect] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [dotClusters, setDotClusters] = useState<DotCluster[]>([]);
  const [draggingDotClusterId, setDraggingDotClusterId] = useState<
    string | null
  >(null);
  const [clipboard, setClipboard] = useState<{
    shapes: ClipboardShape[];
    strokes: Stroke[];
  } | null>(null);
  // How big the copied fabric's pixels were on screen (screen pixels per fabric pixel), so it's pasted at the
  // size it was seen at
  const [fabricClipboardScale, setFabricClipboardScale] = useState(1);
  const [fabricClipboardSrc, setFabricClipboardSrc] = useState<string | null>(
    null,
  );
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [customAssets, setCustomAssets] = useState<
    { name: string; path: string }[]
  >([]);
  const workspaceRef = useRef<SVGSVGElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const colorSwatchRef = useRef<HTMLButtonElement | null>(null);
  const colorPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("/api/assets")
      .then((res) => res.json())
      .then((data) => {
        if (data.assets) {
          setCustomAssets(data.assets);
        }
      })
      .catch((err) => console.error("Failed to load assets", err));
  }, []);
  const workspaceShapesRef = useRef<DistortableShape[]>([]);
  const isPointerDownRef = useRef(false);
  // A touch screen or a narrow window (the workspace gets room to scroll round, and scroll bars)
  const [touchWorkspace, setTouchWorkspace] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(SCROLLBAR_SCREENS);
    const update = () => setTouchWorkspace(query.matches);
    const first = requestAnimationFrame(update);
    query.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(first);
      query.removeEventListener("change", update);
    };
  }, []);
  // Whether this press is drawing a selection box (a cursor drag)
  const selectingRef = useRef(false);
  // Touch screens have no right click: holding a finger still on an image or stroke opens its menu instead.
  // The hold being timed (cancelled if the finger moves or lifts), and the tap that lifting it makes, which
  // mustn't close the menu it just opened.
  const longPressRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const penRef = useRef<{
    pointerId: number;
    lastX: number;
    lastY: number;
    strokeIds: string[];
    meshGroupId?: string;
    pendingMesh?: boolean;
    color?: string;
    width?: number;
  } | null>(null);
  // The mesh pen adds a step (and its cross lines) every PEN_SPACING pixels; the plain pen records a point every
  // FREEHAND_SPACING, so its curves stay smooth (a petal, a scroll), not a few straight segments
  const PEN_SPACING = 30;
  // Holding a finger this long (ms) on an image or stroke, moving it no more than this (px), opens its menu
  const LONG_PRESS_MS = 500;
  // Room left past the workspace's furthest item (px), to scroll to
  const WORKSPACE_MARGIN = 80;
  // ... and on a touch screen or narrow window the workspace is at least this big (px each way), to scroll round
  const WORKSPACE_MIN_TOUCH = 1200;
  const LONG_PRESS_SLOP = 10;
  const FREEHAND_SPACING = 3;
  // The eraser's radius (px): chosen in the eraser's panel
  const [eraseRadius, setEraseRadius] = useState(15);
  const ERASE_RADIUS = eraseRadius;

  // The separate objects in a Source picture (sourceObjects.ts), found as soon as a picture is uploaded or a
  // template picked; each can then be put on the workspace on its own
  // The models a photo's objects are found with, loaded in the background the first time the Source window
  // opens (a few seconds' download and set-up), so a photo picked there is ready sooner
  const sourceModelsPreloadedRef = useRef(false);
  useEffect(() => {
    if (!showSourceWindow || sourceModelsPreloadedRef.current) return;
    sourceModelsPreloadedRef.current = true;
    const start = () => preloadSourceObjectModels();
    if ("requestIdleCallback" in window) window.requestIdleCallback(start, { timeout: 3000 });
    else setTimeout(start, 1500);
  }, [showSourceWindow]);

  // (Why the clothing model couldn't look at the Source picture, if it couldn't: shown, as a phone has no
  // console to look in)
  const [sourceModelError, setSourceModelError] = useState<string | null>(null);
  const detectSourceObjects = async (src: string | null) => {
    if (!src) return;
    const request = ++sourceDetectRequestRef.current;
    setDetectedSourceArticles([]);
    setDetectedSourceFor(null);
    setSourceModelError(null);
    setIsDetectingSourceArticles(true);
    try {
      await waitForPaint();
      if (request !== sourceDetectRequestRef.current) return;
      const objects = await findSourceObjects(src, (early) => {
        // (A photo's quick first answer, shown while it's checked for a person and their clothing)
        if (request !== sourceDetectRequestRef.current) return;
        setDetectedSourceArticles(early);
        setDetectedSourceFor(src);
      });
      if (request !== sourceDetectRequestRef.current) return;
      setDetectedSourceArticles(objects);
      setDetectedSourceFor(src);
      setSourceModelError(fashionModelError());
    } catch (error) {
      console.warn("Finding the objects in the Source picture failed", error);
      if (request === sourceDetectRequestRef.current) {
        setSourceModelError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (request === sourceDetectRequestRef.current) {
        setIsDetectingSourceArticles(false);
      }
    }
  };

  // A workspace point in a shape's own units (its dims), undoing its position, scale and rotation
  const toShapeLocal = (shape: DistortableShape, point: { x: number; y: number }) => {
    const sx = (point.x - shape.position.x) / shape.scale;
    const sy = (point.y - shape.position.y) / shape.scale;
    const cx = shape.dims.width / 2;
    const cy = shape.dims.height / 2;
    const rad = -(shape.rotation || 0) * (Math.PI / 180);
    return {
      x: (sx - cx) * Math.cos(rad) - (sy - cy) * Math.sin(rad) + cx,
      y: (sx - cx) * Math.sin(rad) + (sy - cy) * Math.cos(rad) + cy,
    };
  };

  // Reshape a picture by its dots: the newest request per picture, one frame at a time
  const scheduleWarp = (shapeId: string, base: string, dots: WarpDot[], dims: { width: number; height: number }) => {
    warpQueueRef.current.set(shapeId, { base, dots, dims });
    if (warpFrameRef.current !== null) return;
    warpFrameRef.current = requestAnimationFrame(() => {
      warpFrameRef.current = null;
      const jobs = [...warpQueueRef.current.entries()];
      warpQueueRef.current.clear();
      for (const [id, job] of jobs) {
        void warpImage(job.base, job.dots, job.dims)
          .then((img) => {
            setWorkspaceShapes((prev) =>
              prev.map((shape) =>
                // (Only if the picture is still the one reshaped, and nothing newer is waiting)
                shape.id === id && shape.warpBaseImg === job.base && !warpQueueRef.current.has(id)
                  ? { ...shape, img }
                  : shape,
              ),
            );
          })
          .catch((error) => console.warn("Reshaping the picture failed", error));
      }
    });
  };

  // Room round a picture for reshaping to stretch it outward: a see-through margin on every side (the same each
  // side, so its middle, and with it its rotation, stays where it was). Not for a picture with erased parts or
  // pasted fabric, whose places on it would shift.
  const WARP_ROOM = 0.25;
  const isCornerOutline = (shape: DistortableShape) =>
    shape.dots.length === 4 &&
    cornerDotsOf(shape.dims.width, shape.dims.height).every((c, i) =>
      Math.abs(shape.dots[i].x - c.x) < 0.5 && Math.abs(shape.dots[i].y - c.y) < 0.5);
  const withWarpRoom = async (shape: DistortableShape) => {
    if (shape.erasedPaths?.length || shape.fabricPasteArea || shape.fabricPasteAreas?.length || shape.fabricLayers?.length) {
      return null;
    }
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read the picture"));
      el.src = shape.img;
    });
    const padX = Math.round(shape.dims.width * WARP_ROOM);
    const padY = Math.round(shape.dims.height * WARP_ROOM);
    const units = img.naturalWidth / Math.max(1, shape.dims.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth + padX * 2 * units);
    canvas.height = Math.round(img.naturalHeight + padY * 2 * units);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, padX * units, padY * units);
    return {
      img: canvas.toDataURL("image/png"),
      dims: { width: shape.dims.width + padX * 2, height: shape.dims.height + padY * 2 },
      position: { x: shape.position.x - padX * shape.scale, y: shape.position.y - padY * shape.scale },
      // (A picture outlined by just its corners gets the new corners, so the room isn't cut off; a cut-out
      // outline stays round the same part of the picture)
      dots: isCornerOutline(shape)
        ? cornerDotsOf(shape.dims.width + padX * 2, shape.dims.height + padY * 2)
        : shape.dots.map((d) => ({ ...d, x: d.x + padX, y: d.y + padY })),
      offset: { x: padX, y: padY },
    };
  };

  // A click on a picture: a dot there, to drag it by (the first one keeps the picture as it is now as the original,
  // with room round it to stretch into)
  const addWarpDot = async (shapeId: string, point: { x: number; y: number }) => {
    const shape = workspaceShapes.find((s) => s.id === shapeId);
    if (!shape || shape.isMannequin) return;
    const local = toShapeLocal(shape, point);
    if (local.x < 0 || local.y < 0 || local.x > shape.dims.width || local.y > shape.dims.height) return;
    saveForUndo();
    const room = shape.warpBaseImg ? null : await withWarpRoom(shape).catch(() => null);
    const at = room ? { x: local.x + room.offset.x, y: local.y + room.offset.y } : local;
    const dot: WarpDot = { id: `wd-${Date.now()}`, ox: at.x, oy: at.y, x: at.x, y: at.y };
    setWorkspaceShapes((prev) =>
      prev.map((s) => {
        if (s.id !== shapeId) return s;
        if (room) {
          const { offset, ...grown } = room;
          void offset;
          return { ...s, ...grown, warpBaseImg: grown.img, warpDots: [dot], clipUpdate: Date.now() };
        }
        return { ...s, warpBaseImg: s.warpBaseImg ?? s.img, warpDots: [...(s.warpDots ?? []), dot] };
      }),
    );
  };

  // A dot taken off (right-click or double-click): the picture stays as it is now. It's kept as the new original,
  // and the other dots, where they are, start again from there (so they hold it, and reshape it from there).
  const removeWarpDot = async (shapeId: string, dotId: string) => {
    const shape = workspaceShapes.find((s) => s.id === shapeId);
    if (!shape?.warpBaseImg) return;
    saveForUndo();
    const dots = shape.warpDots ?? [];
    const rest = dots.filter((d) => d.id !== dotId).map((d) => ({ ...d, ox: d.x, oy: d.y }));
    // (Taken off at once; the picture as all the dots make it, which it may still be catching up to, comes after)
    setWorkspaceShapes((prev) => prev.map((s) => (s.id === shapeId ? { ...s, warpDots: rest } : s)));
    const base = shape.warpBaseImg;
    const img = await warpImage(base, dots, shape.dims).catch(() => shape.img);
    setWorkspaceShapes((prev) =>
      prev.map((s) =>
        s.id === shapeId && s.warpBaseImg === base ? { ...s, img, warpBaseImg: img, warpDots: rest } : s,
      ),
    );
  };

  // A found object on the workspace, as an image of its own: about as big as it is in the picture (shown 300 px
  // wide), but never smaller than half that, so a small one (an earring) can still be worked on
  const addSourceObjectToWorkspace = (article: DetectedSourceArticle) => {
    const img = new Image();
    img.onload = () => {
      const dims = { width: img.width, height: img.height };
      const shownWidth = Math.min(
        300,
        Math.max(
          150,
          imgDims.width ? (300 * article.bounds.width) / imgDims.width : 300,
        ),
      );
      const scale = dims.width ? shownWidth / dims.width : 1;
      // (No dots shown on it: the user puts them where they want with a click)
      const dots = cornerDotsOf(dims.width, dims.height);
      saveForUndo();
      setWorkspaceShapes((prev) => [
        ...prev,
        {
          id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          img: article.imageDataUrl,
          ...(article.jewellery
            ? { wearable: "jewellery" as const }
            : article.classId >= 1 && article.classId <= LAST_CLOTHING_CLASS
              ? { wearable: "garment" as const }
              : {}),
          dots,
          dims,
          // (Each one added a little apart from the last, not all on top of each other)
          position: { x: 100 + (prev.length % 6) * 30, y: 100 + (prev.length % 6) * 30 },
          scale,
          showDots: true,
          erasedPaths: [],
          clipUpdate: Date.now(),
          opacity: 1,
        },
      ]);
      setSourceDots([]);
      setShowSourceWindow(false);
      setIsSidebarOpen(false);
    };
    img.src = article.imageDataUrl;
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || typeof window === "undefined") return;
    const pendingSourceImage = window.sessionStorage.getItem(
      "designit-studio-source-image",
    );
    if (!pendingSourceImage) return;

    setSelectedImage(pendingSourceImage);
    setOriginalSourceImage(pendingSourceImage);
    setShowSourceWindow(true);
    setIsSidebarOpen(true);
    window.sessionStorage.removeItem("designit-studio-source-image");
    void detectSourceObjects(pendingSourceImage);
  }, [mounted]);

  // A submitted design opened from the community gallery or My Designs: placed on the workspace as an image,
  // fitted to a comfortable size, on top of anything already there
  useEffect(() => {
    if (!mounted || typeof window === "undefined") return;
    let pending: { id: string; email?: string } | null = null;
    try {
      const saved = window.sessionStorage.getItem("designit-studio-design");
      pending = saved ? JSON.parse(saved) : null;
      window.sessionStorage.removeItem("designit-studio-design");
    } catch {
      pending = null;
    }
    if (!pending?.id) return;
    // (Not cancelled when this runs again: taking the design off the address re-runs it with nothing to open,
    // while this one is still loading)
    (async () => {
      try {
        const query = pending.email ? `?email=${encodeURIComponent(pending.email)}` : "";
        const res = await fetch(`/api/submissions/${encodeURIComponent(pending.id)}${query}`);
        const design = await res.json();
        if (!res.ok || !design.imageData) throw new Error(design.error || "Could not load the design");
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new window.Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Could not read the design image"));
          el.src = design.imageData;
        });
        const fit = Math.min(1, 520 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const width = Math.max(1, Math.round((img.naturalWidth || 400) * fit));
        const height = Math.max(1, Math.round((img.naturalHeight || 400) * fit));
        setWorkspaceShapes((prev) => {
          const topZ = Math.max(0, ...prev.map((shape) => shape.zIndex || 0));
          const opened: DistortableShape = {
            id: `opened-design-${design.id}-${Date.now()}`,
            img: design.imageData,
            dots: cornerDotsOf(width, height),
            dims: { width, height },
            position: { x: 40, y: 40 },
            scale: 1,
            showDots: true,
            fillColor: undefined,
            erasedPaths: [],
            zIndex: topZ + 1,
          };
          return [...prev, opened];
        });
      } catch (err) {
        console.error("Opening the design failed:", err);
        alert("Sorry, that design couldn't be opened.");
      }
    })();
    // (designToOpen: a new design opened while the Studio is already showing)
  }, [mounted, designToOpen]);

  useEffect(() => {
    workspaceShapesRef.current = workspaceShapes;
  }, [workspaceShapes]);

  useEffect(() => {
    if (!showTryOn) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showTryOn]);

  // Distance from point (px, py) to line segment (x1, y1)-(x2, y2)
  // Helper to check line segment intersection: (p0->p1) with (p2->p3)

  const getIntersection = (
    p0: { x: number; y: number },
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    p3: { x: number; y: number },
  ) => {
    const s1_x = p1.x - p0.x;
    const s1_y = p1.y - p0.y;
    const s2_x = p3.x - p2.x;
    const s2_y = p3.y - p2.y;

    const denom = -s2_x * s1_y + s1_x * s2_y;
    if (Math.abs(denom) < 1e-6) return null;

    const s = (-s1_y * (p0.x - p2.x) + s1_x * (p0.y - p2.y)) / denom;
    const t = (s2_x * (p0.y - p2.y) - s2_y * (p0.x - p2.x)) / denom;

    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) {
      return { x: p0.x + t * s1_x, y: p0.y + t * s1_y };
    }
    return null;
  };

  const findClosestEdge = (
    pt: { x: number; y: number },
    targetPoints: Stroke["points"],
  ) => {
    let bestIdx = 0;
    let minDistance = Infinity;
    let projectedPt = { ...pt };

    for (let i = 0; i < targetPoints.length; i++) {
      const p1 = targetPoints[i];
      const p2 = targetPoints[(i + 1) % targetPoints.length];

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const lenSq = dx * dx + dy * dy;

      let t =
        lenSq === 0 ? 0 : ((pt.x - p1.x) * dx + (pt.y - p1.y) * dy) / lenSq;
      t = Math.max(0, Math.min(1, t));

      const projX = p1.x + t * dx;
      const projY = p1.y + t * dy;
      const dist = Math.hypot(pt.x - projX, pt.y - projY);

      if (dist < minDistance) {
        minDistance = dist;
        bestIdx = i;
        projectedPt = {
          id: `proj-${Date.now()}-${Math.random()}`,
          x: projX,
          y: projY,
        };
      }
    }

    return { edgeIndex: bestIdx, point: projectedPt };
  };

  const splitLoopWithLine = (
    currentStrokes: Stroke[] = [],
    targetStrokeId: string,
    dividingStrokeId: string,
  ): Stroke[] => {
    alert(
      "This feature is experimental and may not work perfectly. Please save your work before using it.",
    );
    if (!Array.isArray(currentStrokes)) return currentStrokes;

    const target = currentStrokes.find((s) => s?.id === targetStrokeId);
    const divider = currentStrokes.find((s) => s?.id === dividingStrokeId);

    if (
      !target ||
      !divider ||
      target.points.length < 3 ||
      divider.points.length < 2
    ) {
      return currentStrokes;
    }

    // 1. Check direct segment intersections
    type IntersectionHit = {
      edgeIndex: number;
      point: { id: string; x: number; y: number };
    };
    const hits: IntersectionHit[] = [];

    for (let i = 0; i < target.points.length; i++) {
      const tp1 = target.points[i];
      const tp2 = target.points[(i + 1) % target.points.length];

      for (let j = 0; j < divider.points.length - 1; j++) {
        const dp1 = divider.points[j];
        const dp2 = divider.points[j + 1];

        const inter = getIntersection(tp1, tp2, dp1, dp2);
        if (inter) {
          hits.push({
            edgeIndex: i,
            point: {
              id: `split-pt-${Date.now()}-${hits.length}`,
              x: inter.x,
              y: inter.y,
            },
          });
        }
      }
    }

    let hitA: IntersectionHit;
    let hitB: IntersectionHit;

    // 2. If true crossings weren't found at both ends, fall back to endpoint projection
    if (hits.length >= 2) {
      hitA = hits[0];
      hitB = hits[hits.length - 1];
    } else {
      const startPt = divider.points[0];
      const endPt = divider.points[divider.points.length - 1];

      hitA = findClosestEdge(startPt, target.points);
      hitB = findClosestEdge(endPt, target.points);
    }

    let idx1 = hitA.edgeIndex;
    let idx2 = hitB.edgeIndex;
    let pt1 = hitA.point;
    let pt2 = hitB.point;

    // Prevent invalid identical edge index cut
    if (idx1 === idx2) {
      idx2 = (idx2 + 1) % target.points.length;
    }

    const isAFirst = idx1 < idx2;
    const startIdx = isAFirst ? idx1 : idx2;
    const endIdx = isAFirst ? idx2 : idx1;
    const startPt = isAFirst ? pt1 : pt2;
    const endPt = isAFirst ? pt2 : pt1;

    // Build new loop boundary segments
    const segment1 = [
      startPt,
      ...target.points.slice(startIdx + 1, endIdx + 1),
      endPt,
    ];
    const segment2 = [
      endPt,
      ...target.points.slice(endIdx + 1),
      ...target.points.slice(0, startIdx + 1),
      startPt,
    ];

    const dividerPts = [...divider.points];
    const reversedDividerPts = [...dividerPts].reverse();

    const topLoop: Stroke = {
      ...target,
      id: `st-top-${Date.now()}`,
      points: [...segment1, ...reversedDividerPts],
      closed: true,
    };

    const bottomLoop: Stroke = {
      ...target,
      id: `st-bottom-${Date.now()}`,
      points: [...segment2, ...dividerPts],
      closed: true,
    };
    alert(
      "Split complete. Two new loops have been created. You may want to delete the dividing stroke.",
    );

    return currentStrokes
      .filter((s) => s && s.id !== targetStrokeId && s.id !== dividingStrokeId)
      .concat([topLoop, bottomLoop]);
  };

  const saveForUndo = useCallback(() => {
    setHistory((h) =>
      [
        ...h,
        {
          shapes: JSON.parse(JSON.stringify(workspaceShapes)),
          strokes: JSON.parse(JSON.stringify(strokes)),
        },
      ].slice(-50),
    );
  }, [workspaceShapes, strokes]);

  // Remove sampled color from a shape's image (chroma key)
  const handlePickRemove = useCallback(
    async (shape: DistortableShape, clientX: number, clientY: number) => {
      try {
        saveForUndo();
        const img = new Image();
        img.crossOrigin = "anonymous";
        const src = shape.img;
        const loaded = await new Promise<HTMLImageElement>(
          (resolve, reject) => {
            img.onload = () => resolve(img);
            img.onerror = (err) => reject(err);
            img.src = src;
          },
        );

        const canvas = document.createElement("canvas");
        const w = shape.dims.width;
        const h = shape.dims.height;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas context unavailable");
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(loaded, 0, 0, w, h);

        // Map client coordinates to image-local pixel coordinates
        const localX = clientX - shape.position.x;
        const localY = clientY - shape.position.y;
        const imgX = Math.round(localX / shape.scale);
        const imgY = Math.round(localY / shape.scale);
        if (imgX < 0 || imgY < 0 || imgX >= w || imgY >= h) {
          alert("Click was outside the image bounds");
          return;
        }

        const pickData = ctx.getImageData(imgX, imgY, 1, 1).data;
        const tr = pickData[0],
          tg = pickData[1],
          tb = pickData[2];

        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;
        const maxDist = Math.sqrt(255 * 255 * 3);
        const thresh = (pickThreshold / 100) * maxDist;
        const threshSq = thresh * thresh;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i],
            g = data[i + 1],
            b = data[i + 2];
          const dr = r - tr,
            dg = g - tg,
            db = b - tb;
          const distSq = dr * dr + dg * dg + db * db;
          if (distSq <= threshSq) {
            data[i + 3] = 0; // make transparent
          }
        }

        ctx.putImageData(imageData, 0, 0);
        const newUrl = canvas.toDataURL("image/png");
        setWorkspaceShapes((prev) =>
          prev.map((s) => (s.id === shape.id ? { ...s, img: newUrl } : s)),
        );
        setPickColorMode(false);
      } catch (err) {
        console.error("Pick-remove failed", err);
        alert(
          "Could not edit image. This is usually a CORS issue — try uploading the image from your computer.",
        );
      }
    },
    [pickThreshold, saveForUndo],
  );

  const undo = useCallback(() => {
    if (history.length === 0) return;
    const next = [...history];
    const last = next.pop()!;
    setWorkspaceShapes(last.shapes);
    setStrokes(last.strokes);
    setHistory(next);
  }, [history]);

  const openDrapeModal = async (garmentId: string) => {
    const garment = workspaceShapes.find((s) => s.id === garmentId);
    const mannequin = workspaceShapes.find((s) => s.isMannequin);

    if (garment && mannequin && !garment.isMannequin) {
      setContextMenu(null);
      setAiDraping({ active: true, text: "Draping Fabric to Form..." });

      try {
        const loadImg = (src: string) =>
          new Promise<HTMLImageElement>((res, rej) => {
            const img = new Image();
            if (!src.startsWith("data:")) img.crossOrigin = "anonymous";
            img.onload = () => res(img);
            img.onerror = (e) => {
              console.error("Failed to load image", src.substring(0, 50));
              rej(e);
            };
            img.src = src;
          });

        // Custom rasterizer to ensure vectors, points, and fills map to ImageData
        const rasterizeShape = async (shape: DistortableShape) => {
          const c = document.createElement("canvas");
          c.width = shape.dims.width || 800;
          c.height = shape.dims.height || 800;
          const cx = c.getContext("2d", { willReadFrequently: true });
          if (!cx) throw new Error("No Context");

          cx.save();
          // Clip path before drawing the image so it doesn't render background bounds
          if (shape.dots && shape.dots.length > 0) {
            cx.beginPath();
            cx.moveTo(shape.dots[0].x, shape.dots[0].y);
            for (let i = 1; i < shape.dots.length; i++) {
              cx.lineTo(shape.dots[i].x, shape.dots[i].y);
            }
            cx.closePath();
            cx.clip();
          }

          if (shape.img && shape.img.trim() !== "") {
            try {
              const img = await loadImg(shape.img);
              cx.drawImage(img, 0, 0, shape.dims.width, shape.dims.height);
            } catch (e) {
              console.error("Rasterize img error:", e);
            }
          }

          if (shape.dots && shape.dots.length > 0) {
            if (shape.fillColor || shape.baseFill) {
              cx.fillStyle = shape.fillColor || shape.baseFill!;
              cx.fill();
            } else if (!shape.img) {
              // Only fill default blue if no image AND no fill exists
              cx.fillStyle = "blue";
              cx.fill();
            }
          }
          cx.restore();

          // Mask out any erased regions from the raster
          if (shape.erasedPaths && shape.erasedPaths.length > 0) {
            cx.save();
            cx.globalCompositeOperation = "destination-out";
            shape.erasedPaths.forEach((p) => {
              const path2d = new Path2D(p);
              cx.fill(path2d);
            });
            cx.restore();
          }

          return {
            canvas: c,
            ctx: cx,
            data: cx.getImageData(0, 0, c.width, c.height),
          };
        };

        const [mRender, gRender] = await Promise.all([
          rasterizeShape(mannequin),
          rasterizeShape(garment),
        ]);

        const canvas = document.createElement("canvas");
        canvas.width = mannequin.dims.width;
        canvas.height = mannequin.dims.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("No Context");

        const mData = mRender.data;
        const gData = gRender.data;
        const outData = new ImageData(canvas.width, canvas.height);

        // Measure at armpit level like the old version (22% for mannequin, 40-60% for garment)
        const getMeasurement = (
          data: ImageData,
          width: number,
          height: number,
          label: string,
          measurePercent: number,
        ) => {
          let topY = -1;
          let bottomY = -1;
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (data.data[(y * width + x) * 4 + 3] > 10) {
                if (topY === -1) topY = y;
                bottomY = y;
                break;
              }
            }
          }
          if (topY === -1) {
            console.log(`[${label}] No pixels found!`);
            return { y: 0, topY: 0, left: 0, right: 0, w: 0 };
          }

          const shapeHeight = bottomY - topY;
          const measureY = Math.min(
            height - 1,
            topY + Math.floor(shapeHeight * measurePercent),
          );
          let sLeft = -1,
            sRight = -1;
          for (let x = 0; x < width; x++) {
            if (data.data[(measureY * width + x) * 4 + 3] > 10) {
              if (sLeft === -1) sLeft = x;
              sRight = x;
            }
          }
          const w = sRight - sLeft + 1;
          console.log(
            `[${label}] topY=${topY}, bottomY=${bottomY}, shapeHeight=${shapeHeight}, measureY=${measureY}, left=${sLeft}, right=${sRight}, w=${w}`,
          );
          return { y: measureY, topY, left: sLeft, right: sRight, w };
        };

        // For garment, find the widest point between 20-50% to get armpit/bust area
        const getWidestMeasurement = (
          data: ImageData,
          width: number,
          height: number,
          label: string,
        ) => {
          let topY = -1;
          let bottomY = -1;
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (data.data[(y * width + x) * 4 + 3] > 10) {
                if (topY === -1) topY = y;
                bottomY = y;
                break;
              }
            }
          }
          if (topY === -1) {
            console.log(`[${label}] No pixels found!`);
            return { y: 0, topY: 0, left: 0, right: 0, w: 0 };
          }

          const shapeHeight = bottomY - topY;
          let maxW = 0;
          let bestY = topY;
          let bestLeft = 0,
            bestRight = 0;

          // Scan from 20% to 50% of shape height to find widest point (armpit/bust area)
          const startY = topY + Math.floor(shapeHeight * 0.2);
          const endY = topY + Math.floor(shapeHeight * 0.5);

          for (let y = startY; y <= endY && y < height; y++) {
            let rowLeft = -1,
              rowRight = -1;
            for (let x = 0; x < width; x++) {
              if (data.data[(y * width + x) * 4 + 3] > 10) {
                if (rowLeft === -1) rowLeft = x;
                rowRight = x;
              }
            }
            if (rowLeft !== -1) {
              const rowW = rowRight - rowLeft + 1;
              if (rowW > maxW) {
                maxW = rowW;
                bestY = y;
                bestLeft = rowLeft;
                bestRight = rowRight;
              }
            }
          }

          console.log(
            `[${label}] topY=${topY}, widestY=${bestY}, left=${bestLeft}, right=${bestRight}, w=${maxW}`,
          );
          return { y: bestY, topY, left: bestLeft, right: bestRight, w: maxW };
        };

        // Get shoulder Y position as 15% down from top (for both mannequin and garment)
        const getShoulderYFixed = (
          data: ImageData,
          width: number,
          height: number,
          label: string,
        ) => {
          let topY = -1;
          let bottomY = -1;
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (data.data[(y * width + x) * 4 + 3] > 10) {
                if (topY === -1) topY = y;
                bottomY = y;
                break;
              }
            }
          }
          if (topY === -1) return { y: 0, topY: 0 };
          const shapeHeight = bottomY - topY;
          const shoulderY = topY + Math.floor(shapeHeight * 0.15);
          console.log(`[${label}] ShoulderY (15%): ${shoulderY}, topY=${topY}`);
          return { y: shoulderY, topY };
        };

        // Mannequin: measure at widest point (20-50%) for SIZING
        const mSh = getWidestMeasurement(
          mData,
          canvas.width,
          canvas.height,
          "Mannequin",
        );
        // Garment: find widest point between 20-50% for SIZING
        const gSh = getWidestMeasurement(
          gData,
          gRender.canvas.width,
          gRender.canvas.height,
          "Garment",
        );

        // For mannequin, shoulder is 7% down from top.
        const getShoulderY7 = (
          data: ImageData,
          width: number,
          height: number,
          label: string,
        ) => {
          let topY = -1;
          let bottomY = -1;
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (data.data[(y * width + x) * 4 + 3] > 10) {
                if (topY === -1) topY = y;
                bottomY = y;
                break;
              }
            }
          }
          if (topY === -1) return { y: 0, topY: 0 };
          const shapeHeight = bottomY - topY;
          const shoulderY = topY + Math.floor(shapeHeight * 0.07);
          return { y: shoulderY, topY };
        };
        // Universal garment shoulder detection: scan for first row where width increases by 1.5x over top row
        // Also, always reset garment top to 0 before each drape to prevent cumulative drift
        const getGarmentShoulderY = (
          data: ImageData,
          width: number,
          height: number,
          label: string,
        ) => {
          let topY = -1;
          let bottomY = -1;
          let topRowWidth = 0;
          // Find the first non-transparent row (reset top to 0 for draping)
          let foundFirst = false;
          for (let y = 0; y < height; y++) {
            let rowLeft = -1,
              rowRight = -1;
            for (let x = 0; x < width; x++) {
              if (data.data[(y * width + x) * 4 + 3] > 10) {
                if (rowLeft === -1) rowLeft = x;
                rowRight = x;
              }
            }
            if (rowLeft !== -1 && !foundFirst) {
              foundFirst = true;
              // If the first non-transparent row is not at y=0, shift all rows up so topY=0
              if (y > 0) {
                // Shift all rows up by y
                const newData = new Uint8ClampedArray(data.data.length);
                for (let sy = y; sy < height; sy++) {
                  for (let sx = 0; sx < width; sx++) {
                    for (let c = 0; c < 4; c++) {
                      newData[((sy - y) * width + sx) * 4 + c] =
                        data.data[(sy * width + sx) * 4 + c];
                    }
                  }
                }
                data.data.set(newData);
                topY = 0;
              } else {
                topY = y;
              }
              topRowWidth = rowRight - rowLeft + 1;
            }
            if (rowLeft !== -1) {
              bottomY = y;
            }
          }
          if (topY === -1 || topRowWidth === 0) return { y: 0, topY: 0 };
          // Scan for first row where width increases by 1.5x over top row
          for (let y = topY + 1; y < height; y++) {
            let rowLeft = -1,
              rowRight = -1;
            for (let x = 0; x < width; x++) {
              if (data.data[(y * width + x) * 4 + 3] > 10) {
                if (rowLeft === -1) rowLeft = x;
                rowRight = x;
              }
            }
            if (rowLeft !== -1) {
              const rowW = rowRight - rowLeft + 1;
              if (rowW > 1.5 * topRowWidth) {
                return { y: y - topY, topY: 0 };
              }
            }
          }
          // If not found, just use top
          return { y: 0, topY: 0 };
        };
        const mShoulder = getShoulderY7(
          mData,
          canvas.width,
          canvas.height,
          "Mannequin",
        );
        const gShoulder = getGarmentShoulderY(
          gData,
          gRender.canvas.width,
          gRender.canvas.height,
          "Garment",
        );

        // 1) resize dress by bust/armpit width globally first (proper sizing)
        const baseScale = mSh.w > 0 && gSh.w > 0 ? (mSh.w / gSh.w) * 1.5 : 1;
        // Center calculated from actual left/right positions
        const mCenter = (mSh.left + mSh.right) / 2;
        const gCenter = (gSh.left + gSh.right) / 2;
        console.log(
          `baseScale: ${baseScale}, mShoulderY: ${mShoulder.y}, gShoulderY: ${gShoulder.y}`,
        );

        let mappedPixels = 0;

        // Process row by row: position scaled garment, replace mannequin pixels where they overlap
        // Align garment TOP to mannequin TOP (since resize is based on bust/armpit width)
        for (let y = mSh.topY; y < canvas.height; y++) {
          // Find mannequin bounds for this row
          let mLeft = -1,
            mRight = -1;
          for (let x = 0; x < canvas.width; x++) {
            if (mData.data[(y * canvas.width + x) * 4 + 3] > 10) {
              if (mLeft === -1) mLeft = x;
              mRight = x;
            }
          }

          // Calculate corresponding row in the garment - align garment top (shoulder) to mannequin shoulder, then shift up by 15% of garment height
          // Align garment shoulder (y=0) to mannequin shoulder (mShoulder.y)
          const gy = Math.floor(
            (y - mShoulder.y + mShoulder.y * 0.15) / baseScale,
          );

          if (gy >= 0 && gy < gRender.canvas.height) {
            // Find garment bounds for this row
            let gLeft = -1,
              gRight = -1;
            for (let gx = 0; gx < gRender.canvas.width; gx++) {
              if (gData.data[(gy * gRender.canvas.width + gx) * 4 + 3] > 10) {
                if (gLeft === -1) gLeft = gx;
                gRight = gx;
              }
            }

            if (gLeft !== -1 && gRight !== -1) {
              const garmentRowWidth = gRight - gLeft + 1;

              // Calculate where this garment row maps to in output (using baseScale)
              const scaledDrawLeft = mCenter + (gLeft - gCenter) * baseScale;
              const scaledDrawRight = mCenter + (gRight - gCenter) * baseScale;
              const scaledGarmentWidth = scaledDrawRight - scaledDrawLeft;

              // Loop through scaled garment positions (not mannequin positions)
              // This maintains the garment's natural pixel ratio without stretching
              for (
                let x = Math.floor(scaledDrawLeft);
                x <= Math.floor(scaledDrawRight);
                x++
              ) {
                if (x >= 0 && x < canvas.width) {
                  // Map output x back to original garment x (1:1 with scale)
                  const ratio = (x - scaledDrawLeft) / scaledGarmentWidth;
                  const gx = Math.floor(gLeft + ratio * garmentRowWidth);

                  if (gx >= 0 && gx < gRender.canvas.width) {
                    const gIdx = (gy * gRender.canvas.width + gx) * 4;

                    if (gData.data[gIdx + 3] > 0) {
                      // Check if this position is on the mannequin OR is overflow
                      const isOnMannequin =
                        mLeft !== -1 &&
                        mRight !== -1 &&
                        x >= mLeft &&
                        x <= mRight;
                      const isOverflow =
                        mLeft === -1 || x < mLeft || x > mRight;

                      if (isOnMannequin || isOverflow) {
                        mappedPixels++;
                        const outIdx = (y * canvas.width + x) * 4;
                        outData.data[outIdx] = gData.data[gIdx]; // R
                        outData.data[outIdx + 1] = gData.data[gIdx + 1]; // G
                        outData.data[outIdx + 2] = gData.data[gIdx + 2]; // B
                        outData.data[outIdx + 3] = gData.data[gIdx + 3]; // A
                      }
                    }
                  }
                }
              }
            }
          }
        }

        console.log(`Mapped Pixels: ${mappedPixels}`);
        if (mappedPixels === 0) {
          console.error("NO PIXELS WERE MAPPED!");
        }
        ctx.putImageData(outData, 0, 0);

        await new Promise((r) => setTimeout(r, 400));
        const bodyProfile = {
          shoulderY: mShoulder.y,
          topY: mSh.topY,
          centerX: mCenter,
          shoulderWidth: Math.max(1, mSh.w),
          bustWidth: Math.max(1, mSh.w * 1.18),
          waistWidth: Math.max(1, mSh.w * 0.84),
          hipWidth: Math.max(1, mSh.w * 0.96),
          garmentWidth: Math.max(1, gSh.w),
        };

        const resultUrl = await applyDrapeEffect(
          canvas,
          bodyProfile,
          (frameUrl, progress) => {
            setWorkspaceShapes((prev) => {
              const others = prev.filter((s) => s.id !== garmentId);
              const garmentShape = prev.find((s) => s.id === garmentId);
              if (!garmentShape) return prev;

              return [
                ...others,
                {
                  ...garmentShape,
                  img: frameUrl,
                  position: { ...mannequin.position },
                  scale: mannequin.scale,
                  dims: { ...mannequin.dims },
                  isDrapingAnimated: progress < 0.995,
                  zIndex: Math.max(...prev.map((s) => s.zIndex || 0), 100) + 1,
                  dots: [],
                },
              ];
            });
          },
        );

        saveForUndo();

        setWorkspaceShapes((prev) => {
          const others = prev.filter((s) => s.id !== garmentId);
          const garmentShape = prev.find((s) => s.id === garmentId);
          if (!garmentShape) return prev;

          return [
            ...others,
            {
              ...garmentShape,
              img: resultUrl,
              position: { ...mannequin.position },
              scale: mannequin.scale,
              dims: { ...mannequin.dims },
              isDrapingAnimated: true,
              zIndex: Math.max(...prev.map((s) => s.zIndex || 0), 100) + 1,
              dots: [], // Vector points consumed entirely by raster outcome
            },
          ];
        });
      } catch (err) {
        console.error(err);
        alert("Failed to drape! Check console.");
      } finally {
        setAiDraping({ active: false, text: "" });
      }
    } else {
      alert("Garment or Mannequin missing!");
    }
  };

  // START MANUAL NECK-TO-NECK DRAPING
  const startManualShoulderSelection = useCallback(
    (garmentId?: string) => {
      const targetGarmentId = garmentId || selectedGarmentId;
      if (!targetGarmentId) return;

      const garment = workspaceShapes.find((s) => s.id === targetGarmentId);
      const mannequin = workspaceShapes.find((s) => s.isMannequin);

      if (!garment) {
        alert("Garment not found!");
        return;
      }

      if (!mannequin) {
        alert("Mannequin not found! Please add a dress form first.");
        return;
      }

      // Use user-provided measurements instead of auto-detection
      saveForUndo();

      // Calculate mannequin armpit points (between shoulder and bust, around 22% down)
      // Sort mannequin dots by Y to find the vertical range
      const mannequinDotsLocal = [...mannequin.dots].sort((a, b) => a.y - b.y);
      const mannequinTopY = mannequinDotsLocal[0].y;
      const mannequinBottomY =
        mannequinDotsLocal[mannequinDotsLocal.length - 1].y;
      const mannequinHeight = mannequinBottomY - mannequinTopY;

      // Armpit is typically around 22% down from top (between shoulder at 15% and bust at 30%)
      const mannequinArmpitY = mannequinTopY + mannequinHeight * 0.22;

      // Find leftmost and rightmost dots near the armpit level (within 3% range)
      const armpitRange = mannequinHeight * 0.03;
      const armpitLevelDots = mannequinDotsLocal.filter(
        (d) => Math.abs(d.y - mannequinArmpitY) < armpitRange,
      );

      if (armpitLevelDots.length < 2) {
        alert("Could not find mannequin armpit points!");
        return;
      }

      const mannequinArmpitLeft = armpitLevelDots.reduce(
        (left, dot) => (dot.x < left.x ? dot : left),
        armpitLevelDots[0],
      );
      const mannequinArmpitRight = armpitLevelDots.reduce(
        (right, dot) => (dot.x > right.x ? dot : right),
        armpitLevelDots[0],
      );

      const mannequinArmpitLeftScreen = {
        x: mannequin.position.x + mannequinArmpitLeft.x * mannequin.scale,
        y: mannequin.position.y + mannequinArmpitLeft.y * mannequin.scale,
      };
      const mannequinArmpitRightScreen = {
        x: mannequin.position.x + mannequinArmpitRight.x * mannequin.scale,
        y: mannequin.position.y + mannequinArmpitRight.y * mannequin.scale,
      };

      const mannequinBustPixels = Math.hypot(
        mannequinArmpitRightScreen.x - mannequinArmpitLeftScreen.x,
        mannequinArmpitRightScreen.y - mannequinArmpitLeftScreen.y,
      );

      // Measure garment's width in LOCAL coordinates
      const garmentDots = garment.dots;
      const garmentDotsLocal = garmentDots
        .map((d) => ({ ...d }))
        .sort((a, b) => a.y - b.y);

      // Get middle range (40-60%) for armpit/armhole measurement
      const topY = garmentDotsLocal[0].y;
      const bottomY = garmentDotsLocal[garmentDotsLocal.length - 1].y;
      const garmentHeightLocal = bottomY - topY;
      const armpitStartY = topY + garmentHeightLocal * 0.4;
      const armpitEndY = topY + garmentHeightLocal * 0.6;
      const armpitRangeDots = garmentDotsLocal.filter(
        (d) => d.y >= armpitStartY && d.y <= armpitEndY,
      );

      const leftmostDot = armpitRangeDots.reduce((left, dot) =>
        dot.x < left.x ? dot : left,
      );
      const rightmostDot = armpitRangeDots.reduce((right, dot) =>
        dot.x > right.x ? dot : right,
      );

      // Calculate actual armpit-to-armpit distance of garment
      const garmentArmpitDistance = Math.hypot(
        rightmostDot.x - leftmostDot.x,
        rightmostDot.y - leftmostDot.y,
      );

      // Scale based on actual distances
      const newScale = mannequinBustPixels / garmentArmpitDistance;
      const scaleRatio = newScale / garment.scale;

      // Position LEFT armpit to LEFT armpit point, with slight downward adjustment
      const leftOffsetX = leftmostDot.x;
      const leftOffsetY = leftmostDot.y;

      const newLeftOffsetX = leftOffsetX * newScale;
      const newLeftOffsetY = leftOffsetY * newScale;

      // Add small downward adjustment (about 5% of mannequin height)
      const downwardAdjustment = mannequinHeight * mannequin.scale * 0.05;

      const newPosition = {
        x: mannequinArmpitLeftScreen.x - newLeftOffsetX,
        y: mannequinArmpitLeftScreen.y - newLeftOffsetY + downwardAdjustment,
      };

      console.log("✅ Draping complete - armpit to armpit alignment");

      setWorkspaceShapes((prev) =>
        prev.map((s) =>
          s.id === targetGarmentId
            ? {
                ...s,
                position: newPosition,
                scale: newScale,
                showDots: true,
                isGarment: true,
              }
            : s,
        ),
      );

      setShowDrapeModal(false);
      setSelectedGarmentId(null);
    },
    [
      selectedGarmentId,
      workspaceShapes,
      saveForUndo,
      armpitMeasurement,
      garmentLength,
    ],
  );

  const calculateMannequinDots = (
    baseWidth: number,
    baseHeight: number,
    measures: MannequinMeasurements,
  ) => {
    const centerX = baseWidth / 2;
    const bustScale = measures.bust / 92;
    const underBustScale = measures.underBust / 78;
    const waistScale = measures.waist / 68;
    const hipScale = measures.hips / 98;
    const shoulderScale = measures.shoulderWidth / 38;
    const neckY = baseHeight * 0.08;
    const shoulderY = baseHeight * 0.15;
    const bustY = baseHeight * 0.3;
    const underBustY = baseHeight * 0.4;
    const waistY = baseHeight * 0.52;
    const hipY = baseHeight * 0.72;
    const bottomY = baseHeight * 0.88;
    const neckWidth = baseWidth * 0.2;
    const shoulderWidth = baseWidth * 0.45 * shoulderScale;
    const bustWidth = baseWidth * 0.42 * bustScale;
    const underBustWidth = baseWidth * 0.38 * underBustScale;
    const waistWidth = baseWidth * 0.28 * waistScale;
    const hipWidth = baseWidth * 0.44 * hipScale;
    const bottomWidth = baseWidth * 0.4 * hipScale;
    return [
      { id: "neck-left", x: centerX - neckWidth / 2, y: neckY },
      { id: "neck-right", x: centerX + neckWidth / 2, y: neckY },
      { id: "shoulder-right", x: centerX + shoulderWidth / 2, y: shoulderY },
      { id: "bust-right-top", x: centerX + bustWidth / 2, y: bustY - 20 },
      { id: "bust-right", x: centerX + bustWidth / 2, y: bustY },
      { id: "bust-right-bottom", x: centerX + bustWidth / 2, y: bustY + 20 },
      { id: "underbust-right", x: centerX + underBustWidth / 2, y: underBustY },
      { id: "waist-right", x: centerX + waistWidth / 2, y: waistY },
      { id: "hip-right-top", x: centerX + hipWidth / 2, y: hipY - 20 },
      { id: "hip-right", x: centerX + hipWidth / 2, y: hipY },
      { id: "hip-right-bottom", x: centerX + hipWidth / 2, y: hipY + 20 },
      { id: "bottom-right", x: centerX + bottomWidth / 2, y: bottomY },
      { id: "bottom-center", x: centerX, y: bottomY + 10 },
      { id: "bottom-left", x: centerX - bottomWidth / 2, y: bottomY },
      { id: "hip-left-bottom", x: centerX - hipWidth / 2, y: hipY + 20 },
      { id: "hip-left", x: centerX - hipWidth / 2, y: hipY },
      { id: "hip-left-top", x: centerX - hipWidth / 2, y: hipY - 20 },
      { id: "waist-left", x: centerX - waistWidth / 2, y: waistY },
      { id: "underbust-left", x: centerX - underBustWidth / 2, y: underBustY },
      { id: "bust-left-bottom", x: centerX - bustWidth / 2, y: bustY + 20 },
      { id: "bust-left", x: centerX - bustWidth / 2, y: bustY },
      { id: "bust-left-top", x: centerX - bustWidth / 2, y: bustY - 20 },
      { id: "shoulder-left", x: centerX - shoulderWidth / 2, y: shoulderY },
    ];
  };

  const addShapeToCanvas = useCallback(
    (
      type:
        | "square"
        | "circle"
        | "triangle"
        | "star"
        | "heart"
        | "line"
        | "curve"
        | "oval"
        | "emerald"
        | "pear"
        | "marquise"
        | "bead"
        | "button"
        | "real-emerald"
        | "real-bead"
        | string,
    ) => {
      saveForUndo();
      const cx = 200;
      const cy = 200;
      const size = 150;
      const pts: { id: string; x: number; y: number }[] = [];

      // Check if asset shape (from /api/assets)
      if (type.startsWith("asset:")) {
        const filename = type.split(":")[1];
        const assetPath = `/assets/${filename}`;

        const img = new Image();
        img.onload = () => {
          let w = img.naturalWidth;
          let h = img.naturalHeight;

          // Use natural dimensions if available, otherwise fallback
          if (!w || !h) {
            w = 200;
            h = 200;
          }

          const pts2: { id: string; x: number; y: number }[] = [];
          pts2.push({ id: `pt-${Date.now()}-1`, x: cx - w / 2, y: cy - h / 2 });
          pts2.push({ id: `pt-${Date.now()}-2`, x: cx + w / 2, y: cy - h / 2 });
          pts2.push({ id: `pt-${Date.now()}-3`, x: cx + w / 2, y: cy + h / 2 });
          pts2.push({ id: `pt-${Date.now()}-4`, x: cx - w / 2, y: cy + h / 2 });

          const newStroke: Stroke = {
            id: `st-${Date.now()}`,
            points: pts2,
            color: "transparent",
            width: 0,
            fillColor: "transparent",
            baseFill: undefined,
            closed: true,
            clothType: type, // Stores 'asset:filename.png'
            zIndex: strokes.length + workspaceShapes.length + 1,
          };
          setStrokes((prev) => [...prev, newStroke]);
        };

        img.onerror = () => {
          // Fallback if load fails
          const w = 200;
          const h = 200;
          const pts2: { id: string; x: number; y: number }[] = [];
          pts2.push({ id: `pt-${Date.now()}-1`, x: cx - w / 2, y: cy - h / 2 });
          pts2.push({ id: `pt-${Date.now()}-2`, x: cx + w / 2, y: cy - h / 2 });
          pts2.push({ id: `pt-${Date.now()}-3`, x: cx + w / 2, y: cy + h / 2 });
          pts2.push({ id: `pt-${Date.now()}-4`, x: cx - w / 2, y: cy + h / 2 });

          const newStroke: Stroke = {
            id: `st-${Date.now()}`,
            points: pts2,
            color: "transparent",
            width: 0,
            fillColor: "transparent",
            baseFill: undefined,
            closed: true,
            clothType: type,
            zIndex: strokes.length + workspaceShapes.length + 1,
          };
          setStrokes((prev) => [...prev, newStroke]);
        };

        img.src = assetPath;

        setShowShapesModal(false);
        return;
      }

      // Check if real image shapes
      if (type === "real-bead" || type === "real-emerald") {
        // Adjusted dimensions to match specific aspect ratios of assets
        const w = type === "real-bead" ? 60 : 40;
        const h = type === "real-bead" ? 60 : 55; // Emerald isn't perfectly 2:3, slight adjust
        pts.push({ id: `pt-${Date.now()}-1`, x: cx - w / 2, y: cy - h / 2 });
        pts.push({ id: `pt-${Date.now()}-2`, x: cx + w / 2, y: cy - h / 2 });
        pts.push({ id: `pt-${Date.now()}-3`, x: cx + w / 2, y: cy + h / 2 });
        pts.push({ id: `pt-${Date.now()}-4`, x: cx - w / 2, y: cy + h / 2 });

        const newStroke: Stroke = {
          id: `st-${Date.now()}`,
          points: pts,
          color: "transparent",
          width: 0,
          fillColor: "transparent", // Ensure fill is transparent
          baseFill: undefined, // Ensure no base fill
          closed: true,
          clothType: type,
          zIndex: strokes.length + workspaceShapes.length + 1,
        };
        setStrokes((prev) => [...prev, newStroke]);
        setShowShapesModal(false);
        return;
      }

      // For Button, we create a group of shapes
      if (type === "button") {
        const buttonId = `grp-${Date.now()}`;
        const newStrokes: Stroke[] = [];

        // Main body
        const bodyPts: { id: string; x: number; y: number }[] = [];
        for (let i = 0; i < 36; i++) {
          const angle = (i / 36) * Math.PI * 2;
          bodyPts.push({
            id: `btn-b-${i}`,
            x: cx + Math.cos(angle) * (size / 2),
            y: cy + Math.sin(angle) * (size / 2),
          });
        }
        newStrokes.push({
          id: `st-${Date.now()}-body`,
          points: bodyPts,
          color: activeColor,
          width: 4,
          closed: true,
          baseFill: "#ffffff",
          fillColor: activeColor,
          groupId: buttonId,
          zIndex: 1,
        });

        // 4 Holes
        const holeOffset = size * 0.15;
        const holeSize = size * 0.05;
        const holes = [
          { x: cx - holeOffset, y: cy - holeOffset },
          { x: cx + holeOffset, y: cy - holeOffset },
          { x: cx - holeOffset, y: cy + holeOffset },
          { x: cx + holeOffset, y: cy + holeOffset },
        ];

        holes.forEach((h, idx) => {
          const hPts = [];
          for (let i = 0; i < 12; i++) {
            const angle = (i / 12) * Math.PI * 2;
            hPts.push({
              id: `btn-h-${idx}-${i}`,
              x: h.x + Math.cos(angle) * holeSize,
              y: h.y + Math.sin(angle) * holeSize,
            });
          }
          newStrokes.push({
            id: `st-${Date.now()}-h-${idx}`,
            points: hPts,
            color: "#rgba(0,0,0,0.5)",
            width: 2,
            closed: true,
            baseFill: "#333333", // Dark hole
            groupId: buttonId,
            zIndex: 2,
          });
        });

        setStrokes((prev) => [...prev, ...newStrokes]);
        setShowShapesModal(false);
        return;
      }

      if (type === "square") {
        pts.push({
          id: `pt-${Date.now()}-1`,
          x: cx - size / 2,
          y: cy - size / 2,
        });
        pts.push({
          id: `pt-${Date.now()}-2`,
          x: cx + size / 2,
          y: cy - size / 2,
        });
        pts.push({
          id: `pt-${Date.now()}-3`,
          x: cx + size / 2,
          y: cy + size / 2,
        });
        pts.push({
          id: `pt-${Date.now()}-4`,
          x: cx - size / 2,
          y: cy + size / 2,
        });
      } else if (type === "circle" || type === "bead") {
        const numPoints = 36;
        for (let i = 0; i < numPoints; i++) {
          const angle = (i / numPoints) * Math.PI * 2;
          pts.push({
            id: `pt-${Date.now()}-${i}`,
            x: cx + Math.cos(angle) * (size / 2),
            y: cy + Math.sin(angle) * (size / 2),
          });
        }
      } else if (type === "oval") {
        const numPoints = 36;
        for (let i = 0; i < numPoints; i++) {
          const angle = (i / numPoints) * Math.PI * 2;
          pts.push({
            id: `pt-${Date.now()}-${i}`,
            x: cx + Math.cos(angle) * (size / 2) * 0.7, // Slimmer width
            y: cy + Math.sin(angle) * (size / 2),
          });
        }
      } else if (type === "emerald") {
        // Octagon (Emerald cut)
        const w = size * 0.4;
        const h = size * 0.6;
        const c = size * 0.1; // corner cut size
        pts.push({ id: `pt-em-1`, x: cx - w + c, y: cy - h });
        pts.push({ id: `pt-em-2`, x: cx + w - c, y: cy - h });
        pts.push({ id: `pt-em-3`, x: cx + w, y: cy - h + c });
        pts.push({ id: `pt-em-4`, x: cx + w, y: cy + h - c });
        pts.push({ id: `pt-em-5`, x: cx + w - c, y: cy + h });
        pts.push({ id: `pt-em-6`, x: cx - w + c, y: cy + h });
        pts.push({ id: `pt-em-7`, x: cx - w, y: cy + h - c });
        pts.push({ id: `pt-em-8`, x: cx - w, y: cy - h + c });
      } else if (type === "pear") {
        // Teardrop / Pear shape (Pointed top, rounded bottom)
        const numPoints = 40;
        for (let i = 0; i < numPoints; i++) {
          const t = (i / numPoints) * Math.PI * 2;
          // Standard teardrop parametric: x = cos(t), y = sin(t) * sin(t/2)^m
          // Rotated -90deg to point up? Or just swap x/y.
          // Let's use a simple bezier approximation or specific point distribution for better shape
          // A simple "egg" with a pointed top:
          // Top point (0, -h), Bottom (0, h), Width (+w, 0)
          // Let's manually define a path or use a modified ellipse.

          // Using parametric:
          // x = a * sin(t)
          // y = -b * cos(t)  -- this is ellipse.
          // Pack bottom heavier?
          // y = -b * cos(t) (1 - 0.5*sin(t)) ? No.

          // Better Teardrop:
          // x = s * 0.5 * (1 - Math.cos(t)) * Math.sin(t)
          // y = s * 0.5 * (1 - Math.cos(t)) * Math.cos(t) -- Rotated

          // Actually simpler:
          const angle = t - Math.PI / 2; // Start from top
          const stretch = Math.sin(t / 2); // 0 at top? No.

          // Let's just use top point and interpolate to a circle at bottom.
          const px = cx + size * 0.4 * Math.sin(t);
          const py =
            cy -
            size * 0.5 * Math.cos(t) +
            size * 0.2 * Math.max(0, Math.cos(t)); // Flatten top? No.

          // Let's use this known parametric for teardrop (point up):
          // x = cos(t) * sin(t)^m ...

          // Let's stick to the user request "as is". The user provided an image.
          // I will use a path that mimics that specific pear cut geometry.
          // Top point, rounded bottom.
          let x, y;
          // Top half (pointy)
          // Bottom half (round)

          // Let's use a custom set of points for a perfect pear cut look
          // t goes 0 to 2PI. 0 is top (0, -1)

          // Modified circle:
          // x = R * sin(t)
          // y = -R * cos(t) (but stretched at top)

          // If y < 0 (top half), pinch x.
          const sinT = Math.sin(t);
          const cosT = Math.cos(t);

          x = cx + size * 0.35 * sinT;
          y = cy - size * 0.5 * cosT;

          // Sharpen the top (where cosT is close to 1, i.e., t near 0 or 2PI)
          if (y < cy) {
            x = x * (1 - 0.4 * Math.abs(cosT)); // Pinch x as we go up
          }

          pts.push({ id: `pt-pr-${i}`, x, y });
        }
      } else if (type === "marquise") {
        const numPoints = 30;
        for (let i = 0; i <= numPoints; i++) {
          const t = (i / numPoints) * Math.PI;
          // Top curve
          pts.push({
            id: `pt-mq-t${i}`,
            x: cx + size * 0.3 * Math.sin(t),
            y: cy - (size / 2) * Math.cos(t),
          });
        }
        for (let i = 0; i <= numPoints; i++) {
          const t = (i / numPoints) * Math.PI;
          // Bottom curve (mirrored x) - wait, marquise is two arcs
          // Let's us simple math: x = a * sin(t), y = b * cos(t) is ellipse.
          // Marquise is intersection of two circles.
          // Simpler: Just scale a sine wave?
          // Actually, let's just use a squashed ellipse rotated 45 deg or pointed ends?
          // Pointed ends:
          // x = w * sin(t), y = h * cos(t) but clip?
          // Let's use 2 Quadratic curves manually if I could, but here points...
          // Let's stick to a thin oval with pointed tips
          const angle = (i / numPoints) * Math.PI * 2;
          const x = cx + size * 0.3 * Math.sin(angle); // width
          const y = cy + size * 0.6 * Math.cos(angle); // height
          // Determine if close to tip to sharpen?
          // Nah, standard marquise is lens shape.
          // Lens: Intersection of 2 circles.
          // Let's do a simple lens approximation
        }
        // Overwrite for marquise proper
        pts.length = 0;
        for (let i = 0; i < 20; i++) {
          const t = i / 20;
          pts.push({
            id: `mq1-${i}`,
            x: cx + size * 0.35 * Math.sin(t * Math.PI),
            y: cy - size / 2 + size * t,
          });
        }
        for (let i = 0; i < 20; i++) {
          const t = i / 20;
          pts.push({
            id: `mq2-${i}`,
            x: cx + size * 0.35 * Math.sin((1 - t) * Math.PI),
            y: cy + size / 2 - size * t,
          });
        }
        // Better math: x = 0.5 * w * (1 - t^2), y = h * t ... ?
        // Let's go with a simple Diamond (Rhombus) for now, or the user can distort a Circle/Oval.
        // Actually, Rhombus is easier and looks like Marquise if curved.
        // Let's do Rhombus but with slight curve.
        pts.length = 0;
        const steps = 10;
        for (let i = 0; i <= steps; i++) {
          // Right side
          const y = cy - size / 2 + (size / steps) * i;
          const x = cx + size * 0.3 * Math.sin((i / steps) * Math.PI);
          pts.push({ id: `mq-${i}`, x, y });
        }
        for (let i = 0; i <= steps; i++) {
          // Left side
          const y = cy + size / 2 - (size / steps) * i;
          const x = cx - size * 0.3 * Math.sin((i / steps) * Math.PI);
          pts.push({ id: `mq-b-${i}`, x, y });
        }
      } else if (type === "triangle") {
        pts.push({ id: `pt-${Date.now()}-1`, x: cx, y: cy - size / 2 });
        pts.push({
          id: `pt-${Date.now()}-2`,
          x: cx + size / 2,
          y: cy + size / 2,
        });
        pts.push({
          id: `pt-${Date.now()}-3`,
          x: cx - size / 2,
          y: cy + size / 2,
        });
      } else if (type === "star") {
        const numPoints = 10;
        for (let i = 0; i < numPoints; i++) {
          const angle = (i / numPoints) * Math.PI * 2 - Math.PI / 2;
          const radius = i % 2 === 0 ? size / 2 : size / 4;
          pts.push({
            id: `pt-${Date.now()}-${i}`,
            x: cx + Math.cos(angle) * radius,
            y: cy + Math.sin(angle) * radius,
          });
        }
      } else if (type === "heart") {
        const numPoints = 30;
        for (let i = 0; i < numPoints; i++) {
          const t = (i / numPoints) * Math.PI * 2;
          // Heart curve equations
          const x = 16 * Math.pow(Math.sin(t), 3);
          const y = -(
            13 * Math.cos(t) -
            5 * Math.cos(2 * t) -
            2 * Math.cos(3 * t) -
            Math.cos(4 * t)
          );
          pts.push({
            id: `pt-${Date.now()}-${i}`,
            x: cx + x * (size / 35),
            y: cy + y * (size / 35),
          });
        }
      } else if (type === "line") {
        pts.push({ id: `pt-${Date.now()}-1`, x: cx - size / 2, y: cy });
        pts.push({ id: `pt-${Date.now()}-2`, x: cx + size / 2, y: cy });
      } else if (type === "curve") {
        const numPoints = 20;
        for (let i = 0; i < numPoints; i++) {
          const t = i / (numPoints - 1);
          const x =
            (1 - t) * (1 - t) * (cx - size / 2) +
            2 * (1 - t) * t * cx +
            t * t * (cx + size / 2);
          const y =
            (1 - t) * (1 - t) * cy + 2 * (1 - t) * t * (cy - size) + t * t * cy;
          pts.push({
            id: `pt-${Date.now()}-${i}`,
            x,
            y,
          });
        }
      }

      const isGem = ["emerald", "pear", "marquise"].includes(type);
      const isOpenShape = type === "line" || type === "curve";
      const usePenStrokeMode = !isGem && activePenStrokeType;
      const useMeshStroke = usePenStrokeMode === "mesh";
      const normalizedClothType = isGem
        ? "gem"
        : useMeshStroke
          ? "mesh"
          : selectedClothType || undefined;
      const newStroke: Stroke = {
        id: `st-${Date.now()}`,
        points: pts,
        centerPath: pts.map((point) => ({ ...point })),
        color: activeColor,
        width: isGem ? 2 : activePenSize,
        closed: !isOpenShape,
        baseFill:
          !isOpenShape && !isGem && activePenStrokeType !== "solid"
            ? "#ffffff"
            : undefined,
        fillColor: isGem ? activeColor : undefined,
        clothType: normalizedClothType,
        strokeStyle: useMeshStroke ? "mesh" : "solid",
        meshPattern: useMeshStroke
          ? {
              horizontalLines: meshHorizontalLines,
              verticalLines: meshVerticalLines,
            }
          : undefined,
      };

      const strokesToAdd = useMeshStroke
        ? createMeshStrokeVariants(newStroke)
        : createParallelStrokeVariants(newStroke);
      setStrokes((prev) => [...prev, ...strokesToAdd]);
      setShowShapesModal(false);
    },
    [
      activeColor,
      activePenSize,
      saveForUndo,
      selectedClothType,
      meshHorizontalLines,
      meshVerticalLines,
      activePenStrokeType,
    ],
  );

  const createMannequinWithMeasurements = useCallback(
    (measures: MannequinMeasurements) => {
      saveForUndo();
      const mannequinImagePath = "/mannequin.png";
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const baseWidth = img.width;
        const baseHeight = img.height;
        const mannequinDots = calculateMannequinDots(
          baseWidth,
          baseHeight,
          measures,
        );

        // Adjust position and scale for mobile
        const isMobile = window.innerWidth < 768;
        const posX = isMobile ? 50 : 150;
        const posY = isMobile ? 20 : 30;
        const scaleValue = isMobile ? 0.25 : 0.45;

        const mannequinShape: DistortableShape = {
          id: `mannequin-${Date.now()}`,
          img: mannequinImagePath,
          dots: mannequinDots,
          dims: { width: baseWidth, height: baseHeight },
          position: { x: posX, y: posY },
          scale: scaleValue,
          showDots: false,
          fillColor: undefined,
          erasedPaths: [],
          isMannequin: true,
        };
        setWorkspaceShapes((prev) => [...prev, mannequinShape]);
        setShowMannequinModal(false);
      };
      img.onerror = () => {
        alert(
          "Could not load mannequin image. Make sure /public/mannequin.png exists!",
        );
      };
      img.src = mannequinImagePath;
    },
    [saveForUndo],
  );

  const tutorialSteps = [
    { text: "Select a template...", target: "template-0" },
    { text: "Open Tracing...", target: "trace-btn" },
    {
      text: "Choose paths...",
      target: "trace-svg-container",
      action: "choose",
    },
    { text: "Add to Canvas!", target: "add-btn" },
    {
      text: "Click the picture to put a dot, then drag it to reshape!",
      target: "workspace-dot-0",
      action: "drag_dot",
    },
    { text: "Select Pen Tool", target: "pen-tool" },
    { text: "Draw something!", target: "workspace-svg", action: "draw" },
    { text: "Change color", target: "color-picker" },
    { text: "Select Fill Tool", target: "fill-tool" },
    { text: "Fill the shape", target: "workspace-svg", action: "fill_shape" },
    { text: "Select Erase Tool", target: "erase-tool" },
    {
      text: "Erase part of it",
      target: "workspace-svg",
      action: "erase_action",
    },
    {
      text: "Right-click for Menu",
      target: "workspace-svg",
      action: "context_menu",
    },
    {
      text: "Add a Dress Form!",
      target: "dress-form-btn",
      action: "open_mannequin_modal",
    },
    {
      text: "Adjust measurements",
      target: "bust-slider",
      action: "adjust_slider",
    },
    { text: "Add Mannequin!", target: "add-mannequin-btn" },
    {
      text: "Right-click garment!",
      target: "workspace-svg",
      action: "context_menu_garment",
    },
    {
      text: "Click Drape option!",
      target: "drape-menu-btn",
      action: "click_drape",
    },
    {
      text: "Bringing garment forward...",
      target: "workspace-svg",
      action: "bring_garment_front",
    },
    { text: "Hide the dots", target: "dots-btn" },
    { text: "Lock movement", target: "lock-btn" },
    { text: "Reset Canvas", target: "reset-btn" },
    { text: "Lastly, Undo everything!", target: "undo-btn" },
  ];

  const recordTutorialStep = useCallback(
    (step: Omit<RecordedTutorialStep, "timestamp">) => {
      const timestamp = Date.now();
      setRecordedTutorialSteps((prev) => [...prev, { ...step, timestamp }]);
      return timestamp;
    },
    [],
  );

  const lastRecordedTutorialStepRef = useRef<{
    type: RecordedTutorialStep["type"];
    targetId: string;
    timestamp: number;
  } | null>(null);
  const pendingResizeRecordingRef = useRef<{
    targetId: string;
    timestamp: number;
  } | null>(null);
  const pendingDotDragRecordingRef = useRef<{
    targetId: string;
    targetDotId: string;
    timestamp: number;
  } | null>(null);
  const pendingShapeDragRecordingRef = useRef<{
    targetId: string;
    timestamp: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadSharedTutorialHelp = async () => {
      try {
        const response = await fetch("/api/tutorial-help", {
          cache: "no-store",
        });
        if (!response.ok) {
          return;
        }

        const data = await response.json();
        if (!cancelled && Array.isArray(data?.steps) && data.steps.length > 0) {
          setRecordedTutorialSteps(data.steps);
        }
      } catch {
        // Fall back to built-in tutorial steps when shared help is unavailable.
      }
    };

    loadSharedTutorialHelp();
    return () => {
      cancelled = true;
    };
  }, []);

  const recordTutorialStepOnce = useCallback(
    (step: Omit<RecordedTutorialStep, "timestamp">, minInterval = 250) => {
      const lastStep = lastRecordedTutorialStepRef.current;
      const now = Date.now();
      if (
        lastStep &&
        lastStep.type === step.type &&
        lastStep.targetId === step.targetId &&
        now - lastStep.timestamp < minInterval
      ) {
        return;
      }

      lastRecordedTutorialStepRef.current = {
        type: step.type,
        targetId: step.targetId,
        timestamp: now,
      };
      recordTutorialStep(step);
    },
    [recordTutorialStep],
  );

  const stopTutorialRecording = useCallback(async () => {
    setTutorialRecording(false);
    if (recordedTutorialSteps.length === 0) {
      alert("No tutorial steps were recorded.");
      return;
    }

    try {
      const response = await fetch("/api/tutorial-help", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ steps: recordedTutorialSteps }),
      });

      if (!response.ok) {
        throw new Error("Failed to save tutorial help");
      }

      await navigator.clipboard.writeText(
        JSON.stringify(recordedTutorialSteps, null, 2),
      );
      alert(
        "Recorded tutorial steps saved for all users and copied to clipboard as JSON.",
      );
    } catch {
      alert("Could not save or copy recorded tutorial steps.");
    }
  }, [recordedTutorialSteps]);

  const startTutorialRecording = useCallback(() => {
    setRecordedTutorialSteps([]);
    lastRecordedTutorialStepRef.current = null;
    setTutorialRecording(true);
  }, []);

  const stopHelpPlayback = useCallback(() => {
    isTutorialPlayingRef.current = false;
    setIsTutorialPlaying(false);
    setTutorialStep(null);
    setGhostCursor((prev) => ({ ...prev, active: false, clicking: false }));
    setContextMenu(null);
    setTutorialDisabled(false);
  }, []);

  // (Played one after the other; the last shows how the free-hand dots reshape a picture)
  const helpVideoSources = ["/demo_video_studio.mp4", "/demo_video2.mp4", "/demo_video_dots.mp4"];

  const playNextHelpVideo = useCallback(() => {
    setActiveHelpVideoIndex((currentIndex) => {
      if (currentIndex >= helpVideoSources.length - 1) {
        return currentIndex;
      }

      return currentIndex + 1;
    });
  }, []);

  const openHelpVideos = useCallback(() => {
    stopHelpPlayback();
    setActiveHelpVideoIndex(0);
    setIsHelpVideoOpen(true);
  }, [stopHelpPlayback]);

  const closeHelpVideos = useCallback(() => {
    setIsHelpVideoOpen(false);
    setActiveHelpVideoIndex(0);
  }, []);

  const unlockTutorialRecording = useCallback(async () => {
    const password =
      window.prompt("Enter admin password to enable help recording:") || "";
    if (!password) return;

    try {
      const response = await fetch("/api/submissions?admin=true", {
        headers: adminHeaders(password),
      });

      if (!response.ok) {
        alert("Admin authentication failed.");
        return;
      }

      setTutorialAdminPassword(password);
      setTutorialAdminUnlocked(true);
      alert("Help recording unlocked for this session.");
    } catch {
      alert("Could not verify admin access.");
    }
  }, []);

  const playbackTutorialSteps =
    recordedTutorialSteps.length > 0
      ? recordedTutorialSteps.map((step) => ({
          text: step.text || step.label,
          target: step.targetId,
          action: step.type,
          clientX: step.clientX,
          clientY: step.clientY,
          canvasX: step.canvasX,
          canvasY: step.canvasY,
          endClientX: step.endClientX,
          endClientY: step.endClientY,
          endCanvasX: step.endCanvasX,
          endCanvasY: step.endCanvasY,
          targetDotId: step.targetDotId,
          targetDotIndex: step.targetDotIndex,
          targetShapePositionX: step.targetShapePositionX,
          targetShapePositionY: step.targetShapePositionY,
          targetShapeScale: step.targetShapeScale,
          targetShapeDots: step.targetShapeDots,
          targetShapeImg: step.targetShapeImg,
          targetShapeDims: step.targetShapeDims,
          targetShapeRotation: step.targetShapeRotation,
          targetShapeIsMannequin: step.targetShapeIsMannequin,
          finalShapePositionX: step.finalShapePositionX,
          finalShapePositionY: step.finalShapePositionY,
          startDotX: step.startDotX,
          startDotY: step.startDotY,
          endDotX: step.endDotX,
          endDotY: step.endDotY,
          dragOffsetX: step.dragOffsetX,
          dragOffsetY: step.dragOffsetY,
          fillTargetKind: step.fillTargetKind,
          finalShapeScale: step.finalShapeScale,
          finalStrokeScaleFactor: step.finalStrokeScaleFactor,
        }))
      : tutorialSteps;

  const triggerElementAction = useCallback(
    (element: Element, clientX?: number, clientY?: number) => {
      if (
        "click" in element &&
        typeof (element as HTMLElement).click === "function"
      ) {
        (element as HTMLElement).click();
        return;
      }

      element.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
        }),
      );
    },
    [],
  );

  useEffect(() => {
    if (!tutorialRecording) return;

    const handleDocumentClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const elementWithId = target.closest("[id]") as HTMLElement | null;
      if (!elementWithId?.id) return;
      recordTutorialStepOnce({
        type: "click",
        targetId: elementWithId.id,
        label:
          elementWithId.getAttribute("aria-label") ||
          elementWithId.getAttribute("title") ||
          elementWithId.id,
        clientX: event.clientX,
        clientY: event.clientY,
      });
    };

    document.addEventListener("click", handleDocumentClick, true);
    return () =>
      document.removeEventListener("click", handleDocumentClick, true);
  }, [tutorialRecording, recordTutorialStepOnce]);

  const runTutorial = async () => {
    console.log("runTutorial called");

    // Ask user for confirmation
    const userConfirmed = confirm(
      "I am starting a tutorial and need to reset the canvas. Do you want to continue?",
    );
    console.log("User confirmed:", userConfirmed);

    if (!userConfirmed) {
      return;
    }

    // Reset canvas
    console.log("Resetting canvas...");
    setWorkspaceShapes([]);
    setStrokes([]);
    setContextMenu(null);

    // Show dots
    console.log("Showing dots...");
    setGlobalShowDots(true);

    // Unlock screen
    console.log("Unlocking screen...");
    setIsLocked(false);

    // Select second template (template-1)
    console.log("Selecting template...");
    const template1 = document.getElementById("template-1");
    console.log("Template element:", template1);
    if (template1) {
      template1.click();
    }
    await new Promise((r) => setTimeout(r, 300));

    // Disable tutorial button
    console.log("Disabling tutorial button...");
    setTutorialDisabled(true);
    isTutorialPlayingRef.current = true;
    setIsTutorialPlaying(true);

    console.log("Starting tutorial animation...");
    setGhostCursor({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
      active: true,
      clicking: false,
    });

    for (let i = 0; i < playbackTutorialSteps.length; i++) {
      if (!isTutorialPlayingRef.current) {
        break;
      }
      const step = playbackTutorialSteps[i];
      setTutorialStep(i);
      const isCanvasPlaybackStep =
        step.action === "drag_dot" ||
        step.action === "resize_item" ||
        step.action === "draw" ||
        step.action === "erase_action" ||
        step.action === "drag_shape" ||
        step.action === "drag_stroke";
      const el = document.getElementById(step.target);
      if (!el && !isCanvasPlaybackStep) continue;

      if (!isCanvasPlaybackStep && !el) {
        continue;
      }

      let startX = step.clientX ?? window.innerWidth / 2;
      let startY = step.clientY ?? window.innerHeight / 2;

      if (el && step.clientX === undefined && step.clientY === undefined) {
        const rect = el.getBoundingClientRect();
        startX = rect.left + rect.width / 2;
        startY = rect.top + rect.height / 2;
      }

      setGhostCursor({ x: startX, y: startY, active: true, clicking: false });
      await new Promise((r) => setTimeout(r, 800));
      setGhostCursor((prev) => ({ ...prev, clicking: true }));

      if (step.action === "click") {
        triggerElementAction(el, startX, startY);
        await new Promise((r) => setTimeout(r, 500));
      } else if (step.action === "tool-select") {
        triggerElementAction(el, startX, startY);
        await new Promise((r) => setTimeout(r, 500));
      } else if (step.action === "contextmenu") {
        el.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            clientX: startX,
            clientY: startY,
          }),
        );
        await new Promise((r) => setTimeout(r, 800));
      } else if (step.action === "drag_dot") {
        saveForUndo();
        const svgRect = workspaceRef.current?.getBoundingClientRect();
        if (!svgRect) continue;

        if (
          step.targetShapeDots &&
          step.targetShapeDots.length > 0 &&
          step.targetShapeDims &&
          step.targetShapeImg
        ) {
          const restoredShape: DistortableShape = {
            id: step.target,
            img: step.targetShapeImg,
            dots: step.targetShapeDots.map((dot) => ({ ...dot })),
            dims: { ...step.targetShapeDims },
            position: {
              x: step.targetShapePositionX ?? 100,
              y: step.targetShapePositionY ?? 100,
            },
            scale: step.targetShapeScale ?? 1,
            showDots: true,
            erasedPaths: [],
            opacity: 1,
            rotation: step.targetShapeRotation,
            isMannequin: step.targetShapeIsMannequin,
            clipUpdate: Date.now(),
          };

          setWorkspaceShapes((prev) => {
            const existingIndex = prev.findIndex(
              (shape) => shape.id === step.target,
            );
            if (existingIndex < 0) {
              return prev;
            }

            const updated = [...prev];
            const existingShape = updated[existingIndex];
            const restoredDots = step.targetShapeDots!.map((dot, dotIndex) => ({
              ...(existingShape.dots[dotIndex] ?? dot),
              x: dot.x,
              y: dot.y,
            }));
            updated[existingIndex] = {
              ...existingShape,
              ...restoredShape,
              dots: restoredDots,
            };
            return updated;
          });
        }

        await new Promise((r) => setTimeout(r, 16));

        const targetShape =
          workspaceShapesRef.current.find((shape) => {
            if (shape.id !== step.target) {
              return false;
            }

            if (step.startDotX == null || step.startDotY == null) {
              return true;
            }

            return shape.dots.some(
              (dot) =>
                Math.abs(dot.x - step.startDotX!) < 0.01 &&
                Math.abs(dot.y - step.startDotY!) < 0.01,
            );
          }) ||
          workspaceShapesRef.current.find((shape) => {
            if (step.startDotX == null || step.startDotY == null) {
              return false;
            }

            return (
              shape.dots.some(
                (dot) =>
                  Math.abs(dot.x - step.startDotX!) < 0.01 &&
                  Math.abs(dot.y - step.startDotY!) < 0.01,
              ) &&
              (step.targetShapePositionX == null ||
                Math.abs(shape.position.x - step.targetShapePositionX) <
                  0.01) &&
              (step.targetShapePositionY == null ||
                Math.abs(shape.position.y - step.targetShapePositionY) <
                  0.01) &&
              (step.targetShapeScale == null ||
                Math.abs(shape.scale - step.targetShapeScale) < 0.0001)
            );
          }) ||
          workspaceShapesRef.current.find(
            (shape) => shape.id === step.target,
          ) ||
          workspaceShapesRef.current[workspaceShapesRef.current.length - 1];
        if (!targetShape) {
          continue;
        }

        const locationMatchedDotIndex =
          step.startDotX == null || step.startDotY == null
            ? -1
            : targetShape.dots.findIndex(
                (dot) =>
                  Math.abs(dot.x - step.startDotX!) < 0.01 &&
                  Math.abs(dot.y - step.startDotY!) < 0.01,
              );
        const indexedDot =
          typeof step.targetDotIndex === "number" &&
          step.targetDotIndex >= 0 &&
          step.targetDotIndex < targetShape.dots.length
            ? step.targetDotIndex
            : -1;
        const idMatchedDotIndex = step.targetDotId
          ? targetShape.dots.findIndex((dot) => dot.id === step.targetDotId)
          : -1;
        const resolvedDotIndex =
          locationMatchedDotIndex >= 0
            ? locationMatchedDotIndex
            : indexedDot >= 0
              ? indexedDot
              : idMatchedDotIndex;
        const targetDot =
          resolvedDotIndex >= 0
            ? targetShape.dots[resolvedDotIndex]
            : undefined;
        if (!targetDot) {
          continue;
        }

        const startCanvasX =
          step.canvasX ??
          targetShape.position.x + targetDot.x * targetShape.scale;
        const startCanvasY =
          step.canvasY ??
          targetShape.position.y + targetDot.y * targetShape.scale;
        const endCanvasX = step.endCanvasX ?? startCanvasX;
        const endCanvasY = step.endCanvasY ?? startCanvasY;
        const startDotX = step.startDotX ?? targetDot.x;
        const startDotY = step.startDotY ?? targetDot.y;
        const endDotX =
          step.endDotX ??
          (endCanvasX - targetShape.position.x) / targetShape.scale;
        const endDotY =
          step.endDotY ??
          (endCanvasY - targetShape.position.y) / targetShape.scale;

        for (let j = 0; j < 10; j++) {
          const progress = (j + 1) / 10;
          const nextCanvasX =
            startCanvasX + (endCanvasX - startCanvasX) * progress;
          const nextCanvasY =
            startCanvasY + (endCanvasY - startCanvasY) * progress;
          const nextDotX = startDotX + (endDotX - startDotX) * progress;
          const nextDotY = startDotY + (endDotY - startDotY) * progress;

          setGhostCursor({
            x: svgRect.left + nextCanvasX,
            y: svgRect.top + nextCanvasY,
            active: true,
            clicking: true,
          });

          setWorkspaceShapes((prev) =>
            prev.map((shape) => {
              if (shape.id !== targetShape.id) {
                return shape;
              }

              return {
                ...shape,
                dots: shape.dots.map((dot, dotIndex) =>
                  dotIndex !== resolvedDotIndex
                    ? dot
                    : {
                        ...dot,
                        x: nextDotX,
                        y: nextDotY,
                      },
                ),
                clipUpdate: Date.now(),
              };
            }),
          );

          await new Promise((r) => setTimeout(r, 120));
        }
      } else if (step.action === "draw") {
        saveForUndo();
        const sid = `tuto-stroke`;
        const svgRect = workspaceRef.current?.getBoundingClientRect();
        if (!svgRect) continue;
        const startDrawX = 200;
        const startDrawY = 200;
        setStrokes((prev) => [
          ...prev,
          {
            id: sid,
            points: [{ id: "p1", x: startDrawX, y: startDrawY }],
            color: activeColor,
            width: 6,
          },
        ]);
        for (let j = 0; j < 10; j++) {
          await new Promise((r) => setTimeout(r, 50));
          const newX = startDrawX + j * 15;
          const newY = startDrawY + Math.sin(j) * 20;
          setGhostCursor({
            x: svgRect.left + newX,
            y: svgRect.top + newY,
            active: true,
            clicking: true,
          });
          setStrokes((p) =>
            p.map((s) =>
              s.id === sid
                ? {
                    ...s,
                    points: [...s.points, { id: `pt-${j}`, x: newX, y: newY }],
                  }
                : s,
            ),
          );
        }
      } else if (step.action === "drag_shape") {
        saveForUndo();
        const svgRect = workspaceRef.current?.getBoundingClientRect();
        if (!svgRect) continue;

        if (
          step.targetShapeDots &&
          step.targetShapeDots.length > 0 &&
          step.targetShapeDims &&
          step.targetShapeImg
        ) {
          const restoredShape: DistortableShape = {
            id: step.target,
            img: step.targetShapeImg,
            dots: step.targetShapeDots.map((dot) => ({ ...dot })),
            dims: { ...step.targetShapeDims },
            position: {
              x: step.targetShapePositionX ?? 100,
              y: step.targetShapePositionY ?? 100,
            },
            scale: step.targetShapeScale ?? 1,
            showDots: true,
            erasedPaths: [],
            opacity: 1,
            rotation: step.targetShapeRotation,
            isMannequin: step.targetShapeIsMannequin,
            clipUpdate: Date.now(),
          };

          setWorkspaceShapes((prev) => {
            const existingIndex = prev.findIndex(
              (shape) => shape.id === step.target,
            );
            if (existingIndex < 0) {
              return [...prev, restoredShape];
            }

            const updated = [...prev];
            const existingShape = updated[existingIndex];
            const restoredDots = step.targetShapeDots!.map((dot, dotIndex) => ({
              ...(existingShape.dots[dotIndex] ?? dot),
              x: dot.x,
              y: dot.y,
            }));
            updated[existingIndex] = {
              ...existingShape,
              ...restoredShape,
              dots: restoredDots,
            };
            return updated;
          });

          await new Promise((r) => setTimeout(r, 16));
        }

        const targetShape =
          workspaceShapesRef.current.find(
            (shape) => shape.id === step.target,
          ) ||
          (step.targetShapePositionX != null &&
          step.targetShapePositionY != null &&
          step.targetShapeDims
            ? workspaceShapesRef.current.find(
                (shape) =>
                  shape.img === step.targetShapeImg &&
                  Math.abs(shape.position.x - step.targetShapePositionX!) <
                    0.01 &&
                  Math.abs(shape.position.y - step.targetShapePositionY!) <
                    0.01 &&
                  Math.abs(shape.dims.width - step.targetShapeDims.width) <
                    0.01 &&
                  Math.abs(shape.dims.height - step.targetShapeDims.height) <
                    0.01,
              )
            : undefined);
        if (!targetShape) {
          continue;
        }
        const playbackTargetId = targetShape.id;

        const startCanvasX =
          step.canvasX ?? targetShape.position.x + (step.dragOffsetX ?? 0);
        const startCanvasY =
          step.canvasY ?? targetShape.position.y + (step.dragOffsetY ?? 0);
        const endCanvasX = step.endCanvasX ?? startCanvasX;
        const endCanvasY = step.endCanvasY ?? startCanvasY;
        const dragOffsetX =
          step.dragOffsetX ??
          (step.canvasX ?? targetShape.position.x) - targetShape.position.x;
        const dragOffsetY =
          step.dragOffsetY ??
          (step.canvasY ?? targetShape.position.y) - targetShape.position.y;

        for (let j = 0; j < 8; j++) {
          const progress = (j + 1) / 8;
          const nextCanvasX =
            startCanvasX + (endCanvasX - startCanvasX) * progress;
          const nextCanvasY =
            startCanvasY + (endCanvasY - startCanvasY) * progress;
          setGhostCursor({
            x: svgRect.left + nextCanvasX,
            y: svgRect.top + nextCanvasY,
            active: true,
            clicking: true,
          });

          setWorkspaceShapes((prev) =>
            prev.map((shape) => {
              if (shape.id !== playbackTargetId) {
                return shape;
              }

              return {
                ...shape,
                position: {
                  x: nextCanvasX - dragOffsetX,
                  y: nextCanvasY - dragOffsetY,
                },
              };
            }),
          );

          await new Promise((r) => setTimeout(r, 90));
        }
        if (
          step.finalShapePositionX != null &&
          step.finalShapePositionY != null
        ) {
          setWorkspaceShapes((prev) =>
            prev.map((shape) => {
              if (shape.id !== playbackTargetId) {
                return shape;
              }

              return {
                ...shape,
                position: {
                  x: step.finalShapePositionX,
                  y: step.finalShapePositionY,
                },
              };
            }),
          );
        }
      } else if (step.action === "drag_stroke") {
        saveForUndo();
        const svgRect = workspaceRef.current?.getBoundingClientRect();
        if (!svgRect) continue;

        for (let j = 0; j < 8; j++) {
          setStrokes((prev) =>
            prev.map((stroke) => {
              if (stroke.id !== step.target) {
                return stroke;
              }

              const ghostX =
                (step.clientX ?? svgRect.left + stroke.points[0].x) + j * 10;
              const ghostY =
                (step.clientY ?? svgRect.top + stroke.points[0].y) + j * 6;
              setGhostCursor({
                x: ghostX,
                y: ghostY,
                active: true,
                clicking: true,
              });

              return {
                ...stroke,
                points: stroke.points.map((point) => ({
                  ...point,
                  x: point.x + 10,
                  y: point.y + 6,
                })),
                centerPath: stroke.centerPath?.map((point) => ({
                  ...point,
                  x: point.x + 10,
                  y: point.y + 6,
                })),
              };
            }),
          );

          await new Promise((r) => setTimeout(r, 90));
        }
      } else if (step.action === "fill_shape") {
        saveForUndo();
        const targetShape =
          (step.fillTargetKind === "stroke"
            ? undefined
            : workspaceShapesRef.current.find(
                (shape) => shape.id === step.target,
              )) ||
          (selectedShapeId
            ? workspaceShapesRef.current.find(
                (shape) => shape.id === selectedShapeId,
              )
            : undefined) ||
          [...workspaceShapesRef.current]
            .reverse()
            .find((shape) => !shape.isMannequin) ||
          workspaceShapesRef.current[workspaceShapesRef.current.length - 1];

        if (targetShape) {
          setWorkspaceShapes((prev) =>
            prev.map((shape) =>
              shape.id === targetShape.id
                ? {
                    ...shape,
                    fabricFillSrc: undefined,
                    ...(keepOriginalColor ? {} : { baseFill: "#ffffff" }),
                    fillColor: hexToRgba(activeColor, activeFillOpacity),
                    clothType: normalizeFabric(selectedClothType),
                  }
                : shape,
            ),
          );
          continue;
        }

        const targetStroke =
          (step.fillTargetKind === "shape"
            ? undefined
            : strokes.find((stroke) => stroke.id === step.target)) ||
          strokes[strokes.length - 1];
        if (targetStroke) {
          setStrokes((prev) =>
            prev.map((stroke) =>
              stroke.id === targetStroke.id
                ? {
                    ...stroke,
                    ...(keepOriginalColor ? {} : { baseFill: "#ffffff" }),
                    fillColor: hexToRgba(activeColor, activeFillOpacity),
                    clothType: normalizeFabric(selectedClothType),
                  }
                : stroke,
            ),
          );
          continue;
        }
      } else if (step.action === "erase_action") {
        saveForUndo();
        const svgRect = workspaceRef.current?.getBoundingClientRect();
        if (!svgRect) continue;
        for (let j = 0; j < 8; j++) {
          const ex = 220 + j * 12;
          const ey = 210;
          sweepErase(ex, ey);
          setGhostCursor({
            x: svgRect.left + ex,
            y: svgRect.top + ey,
            active: true,
            clicking: true,
          });
          await new Promise((r) => setTimeout(r, 80));
        }
      } else if (step.action === "resize_item") {
        saveForUndo();
        const svgRect = workspaceRef.current?.getBoundingClientRect();
        if (!svgRect) continue;

        const targetShape =
          workspaceShapesRef.current.find(
            (shape) => shape.id === step.target,
          ) ||
          (selectedShapeId
            ? workspaceShapesRef.current.find(
                (shape) => shape.id === selectedShapeId,
              )
            : undefined) ||
          workspaceShapesRef.current[workspaceShapesRef.current.length - 1];
        if (targetShape) {
          const playbackTargetId = targetShape.id;
          const initialScale = targetShape.scale;
          const startCanvasX =
            step.canvasX ??
            targetShape.position.x +
              targetShape.dims.width * targetShape.scale +
              10;
          const startCanvasY =
            step.canvasY ??
            targetShape.position.y +
              targetShape.dims.height * targetShape.scale +
              10;
          const endCanvasX = step.endCanvasX ?? startCanvasX + 144;
          const endCanvasY = step.endCanvasY ?? startCanvasY;
          const finalScale = Math.max(
            0.1,
            step.finalShapeScale ??
              initialScale + (endCanvasX - startCanvasX) / 400,
          );
          setResizingId(playbackTargetId);
          setDragOffset({ x: startCanvasX, y: startCanvasY });
          let currentCanvasX = startCanvasX;
          let currentCanvasY = startCanvasY;

          for (let j = 0; j < 8; j++) {
            const progress = (j + 1) / 8;
            const nextCanvasX =
              startCanvasX + (endCanvasX - startCanvasX) * progress;
            const nextCanvasY =
              startCanvasY + (endCanvasY - startCanvasY) * progress;
            const scaleChange = (nextCanvasX - currentCanvasX) / 400;
            setGhostCursor({
              x: svgRect.left + nextCanvasX,
              y: svgRect.top + nextCanvasY,
              active: true,
              clicking: true,
            });

            setWorkspaceShapes((prev) =>
              prev.map((shape) =>
                shape.id === playbackTargetId
                  ? {
                      ...shape,
                      scale: Math.max(0.1, shape.scale + scaleChange),
                      clipUpdate: Date.now(),
                    }
                  : shape,
              ),
            );
            setDragOffset({ x: nextCanvasX, y: nextCanvasY });
            currentCanvasX = nextCanvasX;
            currentCanvasY = nextCanvasY;
            await new Promise((r) => setTimeout(r, 90));
          }
          setWorkspaceShapes((prev) =>
            prev.map((shape) =>
              shape.id === playbackTargetId
                ? { ...shape, scale: finalScale, clipUpdate: Date.now() }
                : shape,
            ),
          );
          setResizingId(null);
          continue;
        }

        const targetStroke = strokes.find(
          (stroke) => stroke.id === step.target,
        );
        if (targetStroke) {
          const originalBoundsX = targetStroke.points.map((point) => point.x);
          const originalBoundsY = targetStroke.points.map((point) => point.y);
          const originalCenterX =
            (Math.min(...originalBoundsX) + Math.max(...originalBoundsX)) / 2;
          const originalCenterY =
            (Math.min(...originalBoundsY) + Math.max(...originalBoundsY)) / 2;
          const originalStartCanvasX =
            step.canvasX ?? Math.max(...originalBoundsX) + 10;
          const originalStartCanvasY =
            step.canvasY ?? Math.max(...originalBoundsY) + 10;
          const startCanvasX = originalStartCanvasX;
          const startCanvasY = originalStartCanvasY;
          const endCanvasX = step.endCanvasX ?? startCanvasX + 144;
          const endCanvasY = step.endCanvasY ?? startCanvasY + 144;
          const finalStrokeScaleFactor =
            step.finalStrokeScaleFactor ??
            (() => {
              const prevDist = Math.hypot(
                originalStartCanvasX - originalCenterX,
                originalStartCanvasY - originalCenterY,
              );
              const finalDist = Math.hypot(
                endCanvasX - originalCenterX,
                endCanvasY - originalCenterY,
              );
              return prevDist === 0 ? 1 : finalDist / prevDist;
            })();
          setResizingId(step.target);
          setDragOffset({ x: startCanvasX, y: startCanvasY });
          let currentCanvasX = startCanvasX;
          let currentCanvasY = startCanvasY;

          for (let j = 0; j < 8; j++) {
            const progress = (j + 1) / 8;
            const nextCanvasX =
              startCanvasX + (endCanvasX - startCanvasX) * progress;
            const nextCanvasY =
              startCanvasY + (endCanvasY - startCanvasY) * progress;
            setGhostCursor({
              x: svgRect.left + nextCanvasX,
              y: svgRect.top + nextCanvasY,
              active: true,
              clicking: true,
            });

            setStrokes((prev) =>
              prev.map((stroke) => {
                if (stroke.id !== step.target) {
                  return stroke;
                }

                const centerX =
                  (Math.min(...stroke.points.map((point) => point.x)) +
                    Math.max(...stroke.points.map((point) => point.x))) /
                  2;
                const centerY =
                  (Math.min(...stroke.points.map((point) => point.y)) +
                    Math.max(...stroke.points.map((point) => point.y))) /
                  2;
                const prevDist = Math.hypot(
                  startCanvasX - centerX,
                  startCanvasY - centerY,
                );
                const currentDist = Math.hypot(
                  nextCanvasX - centerX,
                  nextCanvasY - centerY,
                );
                const scaleFactor = prevDist === 0 ? 1 : currentDist / prevDist;

                return {
                  ...stroke,
                  points: stroke.points.map((point) => ({
                    ...point,
                    x: centerX + (point.x - centerX) * scaleFactor,
                    y: centerY + (point.y - centerY) * scaleFactor,
                  })),
                  centerPath: stroke.centerPath?.map((point) => ({
                    ...point,
                    x: centerX + (point.x - centerX) * scaleFactor,
                    y: centerY + (point.y - centerY) * scaleFactor,
                  })),
                };
              }),
            );
            setDragOffset({ x: nextCanvasX, y: nextCanvasY });
            currentCanvasX = nextCanvasX;
            currentCanvasY = nextCanvasY;
            await new Promise((r) => setTimeout(r, 90));
          }
          setStrokes((prev) =>
            prev.map((stroke) => {
              if (stroke.id !== step.target) {
                return stroke;
              }

              const currentBoundsX = stroke.points.map((point) => point.x);
              const currentBoundsY = stroke.points.map((point) => point.y);
              const currentCenterX =
                (Math.min(...currentBoundsX) + Math.max(...currentBoundsX)) / 2;
              const currentCenterY =
                (Math.min(...currentBoundsY) + Math.max(...currentBoundsY)) / 2;

              return {
                ...stroke,
                points: stroke.points.map((point) => ({
                  ...point,
                  x:
                    currentCenterX +
                    (point.x - currentCenterX) * finalStrokeScaleFactor,
                  y:
                    currentCenterY +
                    (point.y - currentCenterY) * finalStrokeScaleFactor,
                })),
                centerPath: stroke.centerPath?.map((point) => ({
                  ...point,
                  x:
                    currentCenterX +
                    (point.x - currentCenterX) * finalStrokeScaleFactor,
                  y:
                    currentCenterY +
                    (point.y - currentCenterY) * finalStrokeScaleFactor,
                })),
              };
            }),
          );
          setResizingId(null);
          continue;
        }
      } else if (step.action === "context_menu") {
        // Find the drawn stroke element to right-click on
        const strokePath = workspaceRef.current?.querySelector("path[stroke]");
        if (strokePath) {
          const strokeRect = strokePath.getBoundingClientRect();
          const strokeCenterX = strokeRect.left + strokeRect.width / 2;
          const strokeCenterY = strokeRect.top + strokeRect.height / 2;
          setGhostCursor({
            x: strokeCenterX,
            y: strokeCenterY,
            active: true,
            clicking: false,
          });
          await new Promise((r) => setTimeout(r, 500));
          setGhostCursor((prev) => ({ ...prev, clicking: true }));
          strokePath.dispatchEvent(
            new MouseEvent("contextmenu", {
              bubbles: true,
              clientX: strokeCenterX,
              clientY: strokeCenterY,
            }),
          );
          await new Promise((r) => setTimeout(r, 1000));
        }
      } else if (step.action === "open_mannequin_modal") {
        el.click();
        await new Promise((r) => setTimeout(r, 1500));
      } else if (step.action === "adjust_slider") {
        const slider = document.getElementById(
          "bust-slider",
        ) as HTMLInputElement;
        if (slider) {
          const startValue = parseInt(slider.value);
          const endValue = 105;
          for (let j = 0; j <= 10; j++) {
            await new Promise((r) => setTimeout(r, 80));
            const newValue = Math.round(
              startValue + (endValue - startValue) * (j / 10),
            );
            slider.value = newValue.toString();
            slider.dispatchEvent(new Event("input", { bubbles: true }));
            slider.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }
      } else if (step.action === "context_menu_garment") {
        // Right-click on the FIRST image (the template that was added, not the mannequin)
        setContextMenu(null);
        await new Promise((r) => setTimeout(r, 300));

        // Get the very first shape in the workspace (the traced template)
        const currentShapes = workspaceShapesRef.current;
        if (currentShapes.length > 0 && !currentShapes[0].isMannequin) {
          const garment = currentShapes[0];
          // Calculate center of garment
          const garmentCenterX =
            garment.position.x + (garment.dims.width * garment.scale) / 2;
          const garmentCenterY =
            garment.position.y + (garment.dims.height * garment.scale) / 2;

          const svgRect = workspaceRef.current?.getBoundingClientRect();
          if (svgRect) {
            const screenX = svgRect.left + garmentCenterX;
            const screenY = svgRect.top + garmentCenterY;

            setGhostCursor({
              x: screenX,
              y: screenY,
              active: true,
              clicking: false,
            });
            await new Promise((r) => setTimeout(r, 500));
            setGhostCursor((prev) => ({ ...prev, clicking: true }));

            // Trigger context menu
            openContextMenu({
              x: screenX,
              y: screenY,
              id: garment.id,
              type: "shape",
            });
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
      } else if (step.action === "click_drape") {
        // Click the drape button - get the first garment shape
        await new Promise((r) => setTimeout(r, 800));
        const currentShapes = workspaceShapesRef.current;
        const garment = currentShapes.find((s) => !s.isMannequin);

        if (garment) {
          // Set the selected garment ID first
          setSelectedGarmentId(garment.id);
          await new Promise((r) => setTimeout(r, 100));

          const drapeBtn = document.getElementById("drape-menu-btn");
          if (drapeBtn) {
            drapeBtn.click();
          }
        }
        setContextMenu(null);
        await new Promise((r) => setTimeout(r, 1500));
      } else if (step.action === "bring_garment_front") {
        // Bring the garment to front so it appears over the mannequin
        await new Promise((r) => setTimeout(r, 500));
        const currentShapes = workspaceShapesRef.current;
        const garment = currentShapes.find((s) => !s.isMannequin);

        if (garment) {
          bringToFront(garment.id, "shape");
        }
        await new Promise((r) => setTimeout(r, 1000));
      } else {
        if (step.action === "choose") {
          const targetPath = document.elementFromPoint(startX, startY);
          if (targetPath?.tagName === "path")
            targetPath.dispatchEvent(
              new MouseEvent("click", { bubbles: true }),
            );
        } else {
          el.click();
        }
      }

      await new Promise((r) => setTimeout(r, 700));
      setGhostCursor((prev) => ({ ...prev, clicking: false }));
      await new Promise((r) => setTimeout(r, 400));
    }

    setTutorialStep(null);
    setGhostCursor((p) => ({ ...p, active: false }));
    isTutorialPlayingRef.current = false;
    setIsTutorialPlaying(false);
    setTutorialDisabled(false);

    // Prompt user to reset after tutorial
    setTimeout(() => {
      if (
        confirm(
          "Tutorial complete! Click OK to reset the canvas and start fresh.",
        )
      ) {
        // Reset to initial state
        saveForUndo();
        setWorkspaceShapes([]);
        setStrokes([]);
        setActiveTool("cursor");
        setGlobalShowDots(true);
        setIsLocked(false);
      }
    }, 500);
  };

  const getBoundingBox = useCallback((item: DistortableShape | Stroke) => {
    if ("dots" in item) {
      const shape = item as DistortableShape;
      const xs = shape.dots.map((d) => shape.position.x + d.x * shape.scale);
      const ys = shape.dots.map((d) => shape.position.y + d.y * shape.scale);
      return {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    } else {
      const stroke = item as Stroke;
      const xs = stroke.points.map((p) => p.x);
      const ys = stroke.points.map((p) => p.y);
      return {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    }
  }, []);

  // How far the workspace's contents reach (right and down, with a margin): the drawing is at least this big, so
  // the area scrolls to anything placed beyond the screen (a phone's, especially)
  const workspaceExtent = useMemo(() => {
    // (On a touch screen or a narrow window, always room to move round in)
    let right = touchWorkspace ? WORKSPACE_MIN_TOUCH - WORKSPACE_MARGIN : 0;
    let bottom = touchWorkspace ? WORKSPACE_MIN_TOUCH - WORKSPACE_MARGIN : 0;
    for (const item of [...workspaceShapes, ...strokes]) {
      if ("dots" in item ? !item.dots.length : !item.points.length) continue;
      const box = getBoundingBox(item);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
    }
    return { width: Math.ceil(right + WORKSPACE_MARGIN), height: Math.ceil(bottom + WORKSPACE_MARGIN) };
  }, [workspaceShapes, strokes, getBoundingBox, touchWorkspace]);

  const isItemInRect = useCallback(
    (
      bbox: { x: number; y: number; width: number; height: number },
      rect: { x1: number; y1: number; x2: number; y2: number },
    ) => {
      const rectX = Math.min(rect.x1, rect.x2);
      const rectY = Math.min(rect.y1, rect.y2);
      const rectW = Math.abs(rect.x2 - rect.x1);
      const rectH = Math.abs(rect.y2 - rect.y1);
      return (
        bbox.x < rectX + rectW &&
        bbox.x + bbox.width > rectX &&
        bbox.y < rectY + rectH &&
        bbox.y + bbox.height > rectY
      );
    },
    [],
  );

  const createGroupFromSelection = useCallback(() => {
    if (!selectionRect) return;
    saveForUndo();
    const groupId = `grp-${Date.now()}`;

    // Mark all shapes in rectangle with groupId
    setWorkspaceShapes((prev) =>
      prev.map((shape) => {
        const bbox = getBoundingBox(shape);
        if (isItemInRect(bbox, selectionRect)) {
          return { ...shape, groupId };
        }
        return shape;
      }),
    );

    // Mark all strokes in rectangle with groupId
    setStrokes((prev) =>
      prev.map((stroke) => {
        const bbox = getBoundingBox(stroke);
        if (isItemInRect(bbox, selectionRect)) {
          return { ...stroke, groupId };
        }
        return stroke;
      }),
    );

    setSelectionRect(null);
    setContextMenu(null);
  }, [
    selectionRect,
    workspaceShapes,
    strokes,
    getBoundingBox,
    isItemInRect,
    saveForUndo,
  ]);

  const ungroupItemsFromSelection = useCallback(() => {
    if (!selectionRect) return;
    saveForUndo();

    // Find all unique groupIds in the selection
    const groupIds = new Set<string>();
    workspaceShapes.forEach((shape) => {
      const bbox = getBoundingBox(shape);
      if (isItemInRect(bbox, selectionRect) && shape.groupId) {
        groupIds.add(shape.groupId);
      }
    });
    strokes.forEach((stroke) => {
      const bbox = getBoundingBox(stroke);
      if (isItemInRect(bbox, selectionRect) && stroke.groupId) {
        groupIds.add(stroke.groupId);
      }
    });

    // Remove groupId from all items that have these groupIds
    groupIds.forEach((groupId) => {
      setWorkspaceShapes((prev) =>
        prev.map((s) =>
          s.groupId === groupId ? { ...s, groupId: undefined } : s,
        ),
      );
      setStrokes((prev) =>
        prev.map((st) =>
          st.groupId === groupId ? { ...st, groupId: undefined } : st,
        ),
      );
    });

    setSelectionRect(null);
    setContextMenu(null);
  }, [
    selectionRect,
    workspaceShapes,
    strokes,
    getBoundingBox,
    isItemInRect,
    saveForUndo,
  ]);

  const groupDotsFromSelection = useCallback(() => {
    if (!selectionRect) return;
    saveForUndo();

    const rectX = Math.min(selectionRect.x1, selectionRect.x2);
    const rectY = Math.min(selectionRect.y1, selectionRect.y2);
    const rectW = Math.abs(selectionRect.x2 - selectionRect.x1);
    const rectH = Math.abs(selectionRect.y2 - selectionRect.y1);
    const isPointInRect = (x: number, y: number) =>
      x >= rectX && x <= rectX + rectW && y >= rectY && y <= rectY + rectH;

    const members: DotClusterMember[] = [];

    workspaceShapes.forEach((shape) => {
      shape.dots.forEach((dot) => {
        const worldX = shape.position.x + dot.x * shape.scale;
        const worldY = shape.position.y + dot.y * shape.scale;
        if (isPointInRect(worldX, worldY)) {
          members.push({ kind: "shape", itemId: shape.id, dotId: dot.id });
        }
      });
    });

    strokes.forEach((stroke) => {
      stroke.points.forEach((point) => {
        if (isPointInRect(point.x, point.y)) {
          members.push({ kind: "stroke", itemId: stroke.id, dotId: point.id });
        }
      });
    });

    if (members.length < 2) return;

    setDotClusters((prev) => [
      ...prev,
      { id: `dot-cluster-${Date.now()}`, members },
    ]);
    setSelectionRect(null);
    setContextMenu(null);
  }, [selectionRect, saveForUndo, workspaceShapes, strokes]);

  const ungroupDotsFromSelection = useCallback(() => {
    if (!selectionRect) return;
    saveForUndo();

    const rectX = Math.min(selectionRect.x1, selectionRect.x2);
    const rectY = Math.min(selectionRect.y1, selectionRect.y2);
    const rectW = Math.abs(selectionRect.x2 - selectionRect.x1);
    const rectH = Math.abs(selectionRect.y2 - selectionRect.y1);
    const isPointInRect = (x: number, y: number) =>
      x >= rectX && x <= rectX + rectW && y >= rectY && y <= rectY + rectH;

    setDotClusters((prev) =>
      prev.filter((cluster) => {
        const memberPositions = cluster.members
          .map((member) => {
            if (member.kind === "shape") {
              const shape = workspaceShapes.find(
                (item) => item.id === member.itemId,
              );
              const dot = shape?.dots.find((item) => item.id === member.dotId);
              return dot && shape
                ? {
                    x: shape.position.x + dot.x * shape.scale,
                    y: shape.position.y + dot.y * shape.scale,
                  }
                : null;
            }

            const stroke = strokes.find((item) => item.id === member.itemId);
            const point = stroke?.points.find(
              (item) => item.id === member.dotId,
            );
            return point ? { x: point.x, y: point.y } : null;
          })
          .filter((point): point is { x: number; y: number } => !!point);

        return !memberPositions.some((point) =>
          isPointInRect(point.x, point.y),
        );
      }),
    );

    setSelectionRect(null);
    setContextMenu(null);
  }, [selectionRect, saveForUndo, workspaceShapes, strokes]);

  // (only: just these items, instead of everything inside the rectangle)
  const buildSelectionClone = useCallback(
    (
      svgEl: SVGSVGElement,
      rect: { x: number; y: number; width: number; height: number },
      only?: { shapes: Set<string>; strokes: Set<string> },
    ) => {
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      const selectionBounds = {
        x1: rect.x,
        y1: rect.y,
        x2: rect.x + rect.width,
        y2: rect.y + rect.height,
      };
      const selectedShapeIds =
        only?.shapes ??
        new Set(
          workspaceShapes
            .filter((shape) =>
              isItemInRect(getBoundingBox(shape), selectionBounds),
            )
            .map((shape) => shape.id),
        );
      const selectedStrokeIds =
        only?.strokes ??
        new Set(
          strokes
            .filter((stroke) =>
              isItemInRect(getBoundingBox(stroke), selectionBounds),
            )
            .map((stroke) => stroke.id),
        );

      clone
        .querySelectorAll("circle[data-control-dot]")
        .forEach((node) => node.remove());
      clone
        .querySelectorAll('rect[stroke="#3b82f6"]')
        .forEach((node) => node.remove());

      clone.querySelectorAll("[data-shape-id]").forEach((node) => {
        const shapeId = node.getAttribute("data-shape-id");
        if (!shapeId || !selectedShapeIds.has(shapeId)) {
          node.remove();
        }
      });

      clone.querySelectorAll("[data-stroke-id]").forEach((node) => {
        const strokeId = node.getAttribute("data-stroke-id");
        if (!strokeId || !selectedStrokeIds.has(strokeId)) {
          node.remove();
        }
      });

      clone
        .querySelectorAll("g[data-shape-id], g[data-stroke-id]")
        .forEach((node) => {
          if (!node.hasChildNodes()) {
            node.remove();
          }
        });

      clone.setAttribute(
        "viewBox",
        `${rect.x} ${rect.y} ${rect.width} ${rect.height}`,
      );
      clone.setAttribute("width", `${rect.width}`);
      clone.setAttribute("height", `${rect.height}`);

      return clone;
    },
    [workspaceShapes, strokes, getBoundingBox, isItemInRect],
  );

  const copyFabricDebugFromSelection = useCallback(
    async (target?: { type: "shape" | "stroke" | "selection"; id: string }) => {
      if (!isLocked) {
        alert("Lock to enable fabric copy.");
        return;
      }

      try {
        let normalizedFabric = "selection-crop";
        let fabricSrc: string | null = null;
        const targetShape =
          target?.type === "shape"
            ? workspaceShapes.find((shape) => shape.id === target.id)
            : selectedShapeId
              ? workspaceShapes.find((shape) => shape.id === selectedShapeId)
              : null;
        const targetStroke =
          target?.type === "stroke"
            ? strokes.find((stroke) => stroke.id === target.id)
            : null;

        if (selectionRect && workspaceRef.current) {
          const rectX = Math.min(selectionRect.x1, selectionRect.x2);
          const rectY = Math.min(selectionRect.y1, selectionRect.y2);
          const rectW = Math.abs(selectionRect.x2 - selectionRect.x1);
          const rectH = Math.abs(selectionRect.y2 - selectionRect.y1);

          if (rectW > 2 && rectH > 2) {
            const clone = buildSelectionClone(workspaceRef.current, {
              x: rectX,
              y: rectY,
              width: rectW,
              height: rectH,
            });

            const images = Array.from(
              clone.querySelectorAll("image"),
            ) as SVGImageElement[];
            for (const imgEl of images) {
              const href =
                imgEl.getAttribute("href") ||
                imgEl.getAttributeNS("http://www.w3.org/1999/xlink", "href") ||
                "";
              if (!href || href.startsWith("data:")) continue;
              try {
                const res = await fetch(href, { mode: "cors" });
                const blob = await res.blob();
                const reader = new FileReader();
                const dataUrl: string = await new Promise((resolve, reject) => {
                  reader.onload = () => resolve(reader.result as string);
                  reader.onerror = reject;
                  reader.readAsDataURL(blob);
                });
                imgEl.setAttribute("href", dataUrl);
              } catch (e) {
                console.warn(
                  "[copyFabricDebugFromSelection] image inline failed",
                  href,
                  e,
                );
              }
            }

            try {
              clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
              clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
            } catch (e) {}

            const serializer = new XMLSerializer();
            let source = serializer.serializeToString(clone);
            if (!source.match(/^<\?xml/))
              source = '<?xml version="1.0" standalone="no"?>\n' + source;

            const svgBlob = new Blob([source], {
              type: "image/svg+xml;charset=utf-8",
            });
            const url = URL.createObjectURL(svgBlob);
            const img = new window.Image();
            img.crossOrigin = "anonymous";
            const croppedDataUrl: string = await new Promise(
              (resolve, reject) => {
                img.onload = () => {
                  try {
                    const canvas = document.createElement("canvas");
                    canvas.width = rectW;
                    canvas.height = rectH;
                    const ctx = canvas.getContext("2d");
                    if (!ctx) {
                      reject(new Error("Canvas context unavailable"));
                      URL.revokeObjectURL(url);
                      return;
                    }
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    URL.revokeObjectURL(url);
                    resolve(canvas.toDataURL("image/png"));
                  } catch (drawErr) {
                    URL.revokeObjectURL(url);
                    reject(drawErr);
                  }
                };
                img.onerror = (err) => {
                  URL.revokeObjectURL(url);
                  reject(err);
                };
                img.src = url;
              },
            );

            fabricSrc = croppedDataUrl;
          }
        }

        if (!fabricSrc && !targetShape && !targetStroke) {
          alert("Select an image/shape first for fabric debug.");
          return;
        }

        if (!fabricSrc) {
          if (targetShape?.fabricFillSrc) {
            normalizedFabric = targetShape.clothType
              ? normalizeFabric(targetShape.clothType)
              : "shape-fabric";
            fabricSrc = targetShape.fabricFillSrc;
          } else if (targetShape?.img) {
            normalizedFabric = targetShape.clothType
              ? normalizeFabric(targetShape.clothType)
              : "shape-image";
            fabricSrc = targetShape.img;
          }
        }

        // From a garment's image, only its cleanest piece of fabric: inside its outline and where the garment
        // is (a photo may have the person and the room in it too), away from seams, folds and edges. Kept at
        // the image's own pixels, so its scale on screen below still holds.
        let fabricImageWidth = 0;
        if (fabricSrc && targetShape && fabricSrc === targetShape.img) {
          try {
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
              const el = new window.Image();
              el.crossOrigin = "anonymous";
              el.onload = () => resolve(el);
              el.onerror = () => reject(new Error("Failed to load the garment image"));
              el.src = targetShape.img as string;
            });
            fabricImageWidth = img.naturalWidth || img.width;
            let garment: { mask: Uint8Array; width: number; height: number } | undefined;
            try {
              const parseCanvas = toParseCanvas(img);
              const fashion = await parseFashionClasses(parseCanvas);
              const mask = new Uint8Array(fashion.length);
              let count = 0;
              for (let p = 0; p < fashion.length; p += 1) {
                if (isGarmentClass(fashion[p])) {
                  mask[p] = 1;
                  count += 1;
                }
              }
              // (Too little garment found: the parse missed it, so the whole image counts)
              if (count > fashion.length * 0.05) {
                garment = { mask, width: parseCanvas.width, height: parseCanvas.height };
              }
            } catch (parseError) {
              console.warn("Garment parse for copying fabric failed; using the whole image.", parseError);
            }
            const swatch = pickFabricSwatch(img, {
              outline:
                targetShape.dots && targetShape.dots.length > 2
                  ? {
                      path: generatePathData(targetShape.dots, true),
                      width: targetShape.dims.width,
                    }
                  : undefined,
              garment,
            });
            if (swatch) fabricSrc = swatch;
          } catch (swatchError) {
            console.warn("Picking the fabric failed; copying the whole image.", swatchError);
          }
        }

        // A shape's own image (or fabric) is shown scaled: its width on screen per image pixel
        let fabricScale = 1;
        if (fabricImageWidth > 0 && targetShape) {
          fabricScale =
            (targetShape.dims.width * Math.max(0.1, targetShape.scale)) /
            fabricImageWidth;
        } else if (
          fabricSrc &&
          targetShape &&
          fabricSrc === targetShape.fabricFillSrc
        ) {
          const naturalWidth = await new Promise<number>((resolve) => {
            const img = new window.Image();
            img.onload = () => resolve(img.naturalWidth || img.width || 0);
            img.onerror = () => resolve(0);
            img.src = fabricSrc as string;
          });
          if (naturalWidth > 0) {
            fabricScale =
              (targetShape.dims.width * Math.max(0.1, targetShape.scale)) /
              naturalWidth;
          }
        }

        if (!fabricSrc) {
          const sourceClothType =
            targetShape?.clothType ||
            targetStroke?.clothType ||
            selectedClothType ||
            "solid";

          normalizedFabric = normalizeFabric(sourceClothType);
          fabricSrc =
            getFabricImagePath(sourceClothType) ||
            generateTextureDataUrl(activeColor, normalizedFabric, 64);
        }

        setFabricClipboardSrc(fabricSrc);
        setFabricClipboardScale(fabricScale > 0 ? fabricScale : 1);

        try {
          await navigator.clipboard.writeText(fabricSrc);
        } catch (clipboardError) {
          console.warn("Fabric debug clipboard copy failed", clipboardError);
        }
      } catch (error) {
        console.error("Fabric debug copy failed:", error);
        alert("Could not copy fabric debug payload. Check console.");
      }

      setSelectionRect(null);
      setContextMenu(null);
    },
    [
      isLocked,
      selectionRect,
      workspaceShapes,
      strokes,
      selectedShapeId,
      selectedClothType,
      activeColor,
      buildSelectionClone,
    ],
  );

  const copyFromSelection = useCallback(async () => {
    if (!selectionRect || !workspaceRef.current) return;
    try {
      const rectX = Math.min(selectionRect.x1, selectionRect.x2);
      const rectY = Math.min(selectionRect.y1, selectionRect.y2);
      const rectW = Math.abs(selectionRect.x2 - selectionRect.x1);
      const rectH = Math.abs(selectionRect.y2 - selectionRect.y1);
      if (rectW < 5 || rectH < 5) return;

      const clone = buildSelectionClone(workspaceRef.current, {
        x: rectX,
        y: rectY,
        width: rectW,
        height: rectH,
      });
      const images = Array.from(
        clone.querySelectorAll("image"),
      ) as SVGImageElement[];
      for (const imgEl of images) {
        const href =
          imgEl.getAttribute("href") ||
          imgEl.getAttributeNS("http://www.w3.org/1999/xlink", "href") ||
          "";
        if (!href || href.startsWith("data:")) continue;
        try {
          const res = await fetch(href, { mode: "cors" });
          const blob = await res.blob();
          const reader = new FileReader();
          const dataUrl: string = await new Promise((resolve, reject) => {
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          imgEl.setAttribute("href", dataUrl);
        } catch (error) {
          console.warn("[copyFromSelection] image inline failed", href, error);
        }
      }

      try {
        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
      } catch {}

      const serializer = new XMLSerializer();
      let source = serializer.serializeToString(clone);
      if (!source.match(/^<\?xml/))
        source = '<?xml version="1.0" standalone="no"?>\n' + source;

      const svgBlob = new Blob([source], {
        type: "image/svg+xml;charset=utf-8",
      });
      const url = URL.createObjectURL(svgBlob);
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      const dataUrl: string = await new Promise((resolve, reject) => {
        img.onload = () => {
          try {
            const canvas = document.createElement("canvas");
            canvas.width = rectW;
            canvas.height = rectH;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              reject(new Error("Canvas context unavailable"));
              return;
            }
            ctx.clearRect(0, 0, rectW, rectH);
            ctx.drawImage(img, 0, 0, rectW, rectH);
            resolve(canvas.toDataURL("image/png"));
          } catch (error) {
            reject(error);
          } finally {
            URL.revokeObjectURL(url);
          }
        };
        img.onerror = reject;
        img.src = url;
      });

      const croppedShape: ClipboardShape = {
        id: `clipboard-selection-${Date.now()}`,
        img: dataUrl,
        dots: [
          { id: "tl", x: 0, y: 0 },
          { id: "tr", x: rectW, y: 0 },
          { id: "br", x: rectW, y: rectH },
          { id: "bl", x: 0, y: rectH },
        ],
        dims: { width: rectW, height: rectH },
        position: { x: rectX, y: rectY },
        scale: 1,
        showDots: true,
        erasedPaths: [],
        clipboardSource: "selection-crop",
      };

      setClipboard({ shapes: [croppedShape], strokes: [] });
      console.log("Copied cropped selection to clipboard");
    } catch (error) {
      console.error("Copy failed:", error);
    }
    setSelectionRect(null);
    setContextMenu(null);
  }, [selectionRect, buildSelectionClone]);

  // (With a point on a picture, in workspace coordinates: just the piece of fabric found there is replaced)
  const pasteFabricToSelection = useCallback(
    async (target?: { type: "shape" | "stroke"; id: string; point?: { x: number; y: number } }) => {
      if (!fabricClipboardSrc) {
        return;
      }

      const hasSelectionArea = !!selectionRect;
      const selectionBounds = hasSelectionArea
        ? {
            x: Math.min(selectionRect!.x1, selectionRect!.x2),
            y: Math.min(selectionRect!.y1, selectionRect!.y2),
            width: Math.abs(selectionRect!.x2 - selectionRect!.x1),
            height: Math.abs(selectionRect!.y2 - selectionRect!.y1),
          }
        : null;

      const targetShapes = target
        ? target.type === "shape"
          ? workspaceShapes.filter((shape) => shape.id === target.id)
          : []
        : hasSelectionArea
          ? workspaceShapes.filter((shape) =>
              isItemInRect(getBoundingBox(shape), selectionRect),
            )
          : selectedShapeId
            ? workspaceShapes.filter((shape) => shape.id === selectedShapeId)
            : [];

      const targetStrokes = target
        ? target.type === "stroke"
          ? strokes.filter((stroke) => stroke.id === target.id)
          : []
        : hasSelectionArea
          ? strokes.filter((stroke) =>
              isItemInRect(getBoundingBox(stroke), selectionRect),
            )
          : [];

      const loadImage = (src: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new window.Image();
          img.crossOrigin = "anonymous";
          img.onload = () => resolve(img);
          img.onerror = () =>
            reject(new Error("Failed to load fabric source image"));
          img.src = src;
        });

      try {
        const copiedFabricDims = await new Promise<{
          width: number;
          height: number;
        } | null>((resolve) => {
          const img = new window.Image();
          img.onload = () =>
            resolve({
              width: img.naturalWidth || img.width,
              height: img.naturalHeight || img.height,
            });
          img.onerror = () => resolve(null);
          img.src = fabricClipboardSrc;
        });

        if (!targetShapes.length && !targetStrokes.length) {
          setSelectionRect(null);
          setContextMenu(null);
          return;
        }

        let sourceImage: HTMLImageElement | null = null;
        try {
          sourceImage = await loadImage(fabricClipboardSrc);
        } catch (loadError) {
          console.warn(
            "Fabric source image load failed; using its reported size.",
            loadError,
          );
        }

        const swatchWidth = Math.max(
          1,
          Math.round(
            copiedFabricDims?.width ||
              sourceImage?.naturalWidth ||
              sourceImage?.width ||
              1,
          ),
        );
        const swatchHeight = Math.max(
          1,
          Math.round(
            copiedFabricDims?.height ||
              sourceImage?.naturalHeight ||
              sourceImage?.height ||
              1,
          ),
        );

        saveForUndo();
        const targetIds = new Set(targetShapes.map((shape) => shape.id));
        const targetStrokeIds = new Set(
          targetStrokes.map((stroke) => stroke.id),
        );

        const isAreaPaste = !!selectionBounds;

        // Where on each item the fabric goes (in its own units): the selected area's part of it, else all of it
        const shapePasteAreaOf = (shape: DistortableShape) => {
          let fabricPasteArea:
            | { x: number; y: number; width: number; height: number }
            | undefined;
          if (selectionBounds) {
            const renderW = Math.max(
              1,
              shape.dims.width * Math.max(0.1, shape.scale),
            );
            const renderH = Math.max(
              1,
              shape.dims.height * Math.max(0.1, shape.scale),
            );
            const shapeX = shape.position.x;
            const shapeY = shape.position.y;
            const ix = Math.max(shapeX, selectionBounds.x);
            const iy = Math.max(shapeY, selectionBounds.y);
            const ix2 = Math.min(
              shapeX + renderW,
              selectionBounds.x + selectionBounds.width,
            );
            const iy2 = Math.min(
              shapeY + renderH,
              selectionBounds.y + selectionBounds.height,
            );

            if (ix2 - ix > 1 && iy2 - iy > 1) {
              const invScale = 1 / Math.max(0.1, shape.scale);
              fabricPasteArea = {
                x: Math.max(0, (ix - shapeX) * invScale),
                y: Math.max(0, (iy - shapeY) * invScale),
                width: Math.min(shape.dims.width, (ix2 - ix) * invScale),
                height: Math.min(shape.dims.height, (iy2 - iy) * invScale),
              };
            }
          }

          return fabricPasteArea;
        };
        const strokePasteAreaOf = (st: Stroke) => {
          const xs = st.points.map((p) => p.x);
          const ys = st.points.map((p) => p.y);
          const minX = xs.length > 0 ? Math.min(...xs) : 0;
          const maxX = xs.length > 0 ? Math.max(...xs) : 0;
          const minY = ys.length > 0 ? Math.min(...ys) : 0;
          const maxY = ys.length > 0 ? Math.max(...ys) : 0;
          let fabricPasteArea:
            | { x: number; y: number; width: number; height: number }
            | undefined;
          if (selectionBounds && st.points.length > 0) {
            const ix = Math.max(minX, selectionBounds.x);
            const iy = Math.max(minY, selectionBounds.y);
            const ix2 = Math.min(
              maxX,
              selectionBounds.x + selectionBounds.width,
            );
            const iy2 = Math.min(
              maxY,
              selectionBounds.y + selectionBounds.height,
            );
            if (ix2 - ix > 1 && iy2 - iy > 1) {
              fabricPasteArea = {
                x: ix,
                y: iy,
                width: ix2 - ix,
                height: iy2 - iy,
              };
            }
          }

          return fabricPasteArea;
        };
        const shapePasteAreas = new Map(
          targetShapes.map((shape) => [shape.id, shapePasteAreaOf(shape)]),
        );
        const strokePasteAreas = new Map(
          targetStrokes.map((st) => [st.id, strokePasteAreaOf(st)]),
        );

        // Pasted at a point on a picture: the piece of fabric there (a dress's body, a skirt ...) is found and
        // only it is replaced; if nothing's found there, the whole picture is, as before
        const regionMasks = new Map<string, string>();
        if (target?.type === "shape" && target.point && targetShapes.length === 1) {
          const shape = targetShapes[0];
          setIsFindingFabric(true);
          try {
            await waitForPaint();
            const shapeImage = await loadImage(shape.img);
            // (The point in the picture's own pixels: off its position and scale, and turned back by its rotation)
            const scale = Math.max(0.1, shape.scale);
            const lx = (target.point.x - shape.position.x) / scale;
            const ly = (target.point.y - shape.position.y) / scale;
            const turn = (-(shape.rotation || 0) * Math.PI) / 180;
            const cx = shape.dims.width / 2;
            const cy = shape.dims.height / 2;
            const region = await fabricRegionAt(
              shapeImage,
              shape.dims.width,
              shape.dims.height,
              cx + (lx - cx) * Math.cos(turn) - (ly - cy) * Math.sin(turn),
              cy + (lx - cx) * Math.sin(turn) + (ly - cy) * Math.cos(turn),
            );
            if (region) {
              shapePasteAreas.set(shape.id, region.area);
              regionMasks.set(shape.id, region.maskSrc);
            }
          } catch (regionError) {
            console.warn("Finding the fabric under the cursor failed; pasting over the whole picture.", regionError);
          } finally {
            setIsFindingFabric(false);
          }
        }

        // The fabric grown to each item's size on screen, from the copied swatch at its own scale (same
        // weave, print and colours: not stretched, not tiled)
        const MAX_FABRIC_SIDE = 2400;
        const fallbackFabric = {
          src: fabricClipboardSrc,
          width: swatchWidth,
          height: swatchHeight,
        };
        const grownFabric = new Map<
          string,
          { src: string; width: number; height: number }
        >();
        const growFabric = (id: string, screenW: number, screenH: number) => {
          if (!sourceImage) return;
          // (In the copied fabric's own pixels: each is shown as big as it was where it was copied)
          const fabricW = screenW / fabricClipboardScale;
          const fabricH = screenH / fabricClipboardScale;
          const fit = Math.min(1, MAX_FABRIC_SIDE / Math.max(fabricW, fabricH));
          const width = Math.max(1, Math.round(fabricW * fit));
          const height = Math.max(1, Math.round(fabricH * fit));
          try {
            const src = synthesizeFabricImage(sourceImage, width, height, grownFabric.size + 1);
            if (src) grownFabric.set(id, { src, width, height });
          } catch (growError) {
            console.warn("Growing the fabric failed; pasting the swatch as it is.", growError);
          }
        };
        for (const shape of targetShapes) {
          const area = shapePasteAreas.get(shape.id);
          if (isAreaPaste && !area) continue;
          const scale = Math.max(0.1, shape.scale);
          growFabric(
            shape.id,
            (area?.width ?? shape.dims.width) * scale,
            (area?.height ?? shape.dims.height) * scale,
          );
        }
        for (const st of targetStrokes) {
          const area = strokePasteAreas.get(st.id);
          if (isAreaPaste && !area) continue;
          const xs = st.points.map((p) => p.x);
          const ys = st.points.map((p) => p.y);
          if (!xs.length) continue;
          growFabric(
            st.id,
            area?.width ?? Math.max(1, Math.max(...xs) - Math.min(...xs)),
            area?.height ?? Math.max(1, Math.max(...ys) - Math.min(...ys)),
          );
        }

        setWorkspaceShapes((prev) =>
          prev.map((shape) => {
            if (!targetIds.has(shape.id)) return shape;

            const fabricPasteArea = shapePasteAreas.get(shape.id);
            const fabric = grownFabric.get(shape.id) ?? fallbackFabric;
            // (Pasted onto the piece of fabric under the cursor: a layer of its own, like an area paste)
            const regionMask = regionMasks.get(shape.id);
            const asLayer = !!selectionBounds || !!regionMask;

            if (isAreaPaste && !fabricPasteArea) {
              return shape;
            }

            const existingAreas =
              shape.fabricPasteAreas && shape.fabricPasteAreas.length > 0
                ? shape.fabricPasteAreas
                : shape.fabricPasteArea
                  ? [shape.fabricPasteArea]
                  : [];
            const hasLegacyFullFabric =
              !!shape.fabricFillSrc &&
              existingAreas.length === 0 &&
              (!shape.fabricLayers || shape.fabricLayers.length === 0);
            const nextAreas = fabricPasteArea
              ? [...existingAreas, fabricPasteArea]
              : undefined;
            const existingLayers =
              shape.fabricLayers && shape.fabricLayers.length > 0
                ? shape.fabricLayers
                : hasLegacyFullFabric
                  ? [
                      {
                        src: shape.fabricFillSrc as string,
                        area: {
                          x: 0,
                          y: 0,
                          width: shape.dims.width,
                          height: shape.dims.height,
                        },
                        naturalWidth: shape.fabricFillWidth,
                        naturalHeight: shape.fabricFillHeight,
                      },
                    ]
                  : [];
            const nextLayers =
              asLayer && fabricPasteArea
                ? [
                    ...existingLayers,
                    {
                      src: fabric.src,
                      area: fabricPasteArea,
                      naturalWidth: fabric.width,
                      naturalHeight: fabric.height,
                      maskSrc: regionMask,
                    },
                  ]
                : undefined;

            return {
              ...shape,
              fabricFillSrc: fabric.src,
              fabricFillWidth: fabric.width,
              fabricFillHeight: fabric.height,
              fabricPasteArea,
              fabricPasteAreas: asLayer ? nextAreas : undefined,
              fabricLayers: asLayer ? nextLayers : undefined,
              baseFill: undefined,
              fillColor: undefined,
              clothType: undefined,
              clipUpdate: Date.now(),
            };
          }),
        );

        setStrokes((prev) =>
          prev.map((st) => {
            if (!targetStrokeIds.has(st.id)) return st;

            const xs = st.points.map((p) => p.x);
            const ys = st.points.map((p) => p.y);
            const minX = xs.length > 0 ? Math.min(...xs) : 0;
            const maxX = xs.length > 0 ? Math.max(...xs) : 0;
            const minY = ys.length > 0 ? Math.min(...ys) : 0;
            const maxY = ys.length > 0 ? Math.max(...ys) : 0;

            const fabricPasteArea = strokePasteAreas.get(st.id);
            const fabric = grownFabric.get(st.id) ?? fallbackFabric;

            if (isAreaPaste && !fabricPasteArea) {
              return st;
            }
            const existingAreas =
              st.fabricPasteAreas && st.fabricPasteAreas.length > 0
                ? st.fabricPasteAreas
                : st.fabricPasteArea
                  ? [st.fabricPasteArea]
                  : [];
            const hasLegacyFullFabric =
              !!st.fabricFillSrc &&
              existingAreas.length === 0 &&
              (!st.fabricLayers || st.fabricLayers.length === 0);
            const nextAreas = fabricPasteArea
              ? [...existingAreas, fabricPasteArea]
              : undefined;
            const existingLayers =
              st.fabricLayers && st.fabricLayers.length > 0
                ? st.fabricLayers
                : hasLegacyFullFabric
                  ? [
                      {
                        src: st.fabricFillSrc as string,
                        area: {
                          x: minX,
                          y: minY,
                          width: Math.max(1, maxX - minX),
                          height: Math.max(1, maxY - minY),
                        },
                        naturalWidth: st.fabricFillWidth,
                        naturalHeight: st.fabricFillHeight,
                      },
                    ]
                  : [];
            const nextLayers =
              selectionBounds && fabricPasteArea
                ? [
                    ...existingLayers,
                    {
                      src: fabric.src,
                      area: fabricPasteArea,
                      naturalWidth: fabric.width,
                      naturalHeight: fabric.height,
                    },
                  ]
                : undefined;

            return {
              ...st,
              fabricFillSrc: fabric.src,
              fabricFillWidth: fabric.width,
              fabricFillHeight: fabric.height,
              fabricPasteArea,
              fabricPasteAreas: selectionBounds ? nextAreas : undefined,
              fabricLayers: selectionBounds ? nextLayers : undefined,
              baseFill: undefined,
              fillColor: undefined,
              clothType: undefined,
            };
          }),
        );

      } catch (error) {
        console.error("Paste fabric failed:", error);
      }

      setSelectionRect(null);
      setContextMenu(null);
    },
    [
      fabricClipboardSrc,
      fabricClipboardScale,
      workspaceShapes,
      strokes,
      selectedShapeId,
      selectionRect,
      getBoundingBox,
      isItemInRect,
      saveForUndo,
    ],
  );

  // The workspace inside a rectangle as pixels (one per workspace unit), on white
  const rasterizeWorkspaceRect = useCallback(
    async (
      rect: { x: number; y: number; width: number; height: number },
      only?: { shapes: Set<string>; strokes: Set<string> },
      withoutOutlines = false,
    ) => {
      const svgEl = workspaceRef.current;
      if (!svgEl) return null;
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const clone = buildSelectionClone(svgEl, rect, only);
      if (withoutOutlines) {
        clone.querySelectorAll("[data-stroke-id]").forEach((node) => {
          const stroke = strokes.find((st) => st.id === node.getAttribute("data-stroke-id"));
          if (!stroke || !(stroke.fabricFillSrc || stroke.baseFill || stroke.fillColor)) return;
          node.querySelectorAll("[stroke]").forEach((el) => el.setAttribute("stroke", "none"));
        });
      }
      // Images inlined, so the SVG can be drawn on a canvas
      const images = Array.from(clone.querySelectorAll("image")) as SVGImageElement[];
      for (const imgEl of images) {
        const href =
          imgEl.getAttribute("href") ||
          imgEl.getAttributeNS("http://www.w3.org/1999/xlink", "href") ||
          "";
        if (!href || href.startsWith("data:")) continue;
        try {
          const blob = await (await fetch(href, { mode: "cors" })).blob();
          const dataUrl: string = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          imgEl.setAttribute("href", dataUrl);
        } catch (e) {
          console.warn("[rasterizeWorkspaceRect] failed to inline", href, e);
        }
      }
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
      const source = new XMLSerializer().serializeToString(clone);
      const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new window.Image();
          el.crossOrigin = "anonymous";
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Failed to draw the workspace"));
          el.src = url;
        });
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return null;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        return ctx.getImageData(0, 0, width, height);
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    [buildSelectionClone, strokes],
  );

  // The design to submit: the clicked image or stroke (and anything grouped with it) alone, as a PNG data URL;
  // null when nothing's clicked (the whole workspace is submitted then)
  const getClickedDesignImage = useCallback(async (): Promise<string | null> => {
    const clicked = lastClickedItem
      ? lastClickedItem.type === "shape"
        ? workspaceShapes.find((shape) => shape.id === lastClickedItem.id)
        : strokes.find((stroke) => stroke.id === lastClickedItem.id)
      : selectedShapeId
        ? workspaceShapes.find((shape) => shape.id === selectedShapeId)
        : null;
    if (!clicked) return null;
    const groups = new Set([clicked.groupId].filter(Boolean));
    const members = [...workspaceShapes, ...strokes].filter(
      (item) => item === clicked || (item.groupId && groups.has(item.groupId)),
    );
    const boxes = members.map((item) => getBoundingBox(item));
    const pad = 8;
    const x = Math.min(...boxes.map((b) => b.x)) - pad;
    const y = Math.min(...boxes.map((b) => b.y)) - pad;
    const rect = {
      x,
      y,
      width: Math.max(...boxes.map((b) => b.x + b.width)) + pad - x,
      height: Math.max(...boxes.map((b) => b.y + b.height)) + pad - y,
    };
    const pixels = await rasterizeWorkspaceRect(rect, {
      shapes: new Set(members.filter((item) => "dots" in item).map((item) => item.id)),
      strokes: new Set(members.filter((item) => !("dots" in item)).map((item) => item.id)),
    });
    if (!pixels) return null;
    const canvas = document.createElement("canvas");
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    canvas.getContext("2d")?.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png");
  }, [lastClickedItem, selectedShapeId, workspaceShapes, strokes, getBoundingBox, rasterizeWorkspaceRect]);

  // Turns a rough garment sketch (the selected area, or an image or stroke) into a finished-looking garment
  // (sketchRender.ts), or a rough jewellery sketch into polished gold, silver and gems (jewelryRender.ts),
  // added over the sketch as a new image.
  // "selected": the clicked image or stroke (and anything grouped with it) alone, else the selected area,
  // else everything on the workspace. The sketch's own colours and fabrics are kept.
  const renderSketchFromWorkspace = useCallback(
    async (
      target?: { type: "shape" | "stroke"; id: string } | "selected",
      kind: "garment" | "jewelry" = "garment",
    ) => {
      const selectionBox = selectionRect
        ? {
            x: Math.min(selectionRect.x1, selectionRect.x2),
            y: Math.min(selectionRect.y1, selectionRect.y2),
            width: Math.abs(selectionRect.x2 - selectionRect.x1),
            height: Math.abs(selectionRect.y2 - selectionRect.y1),
          }
        : null;
      let box: { x: number; y: number; width: number; height: number } | null = null;
      let only: { shapes: Set<string>; strokes: Set<string> } | undefined;
      // Just these items (and those grouped with them), over their combined bounds
      const onlyItems = (items: Array<DistortableShape | Stroke>) => {
        const groups = new Set(items.map((item) => item.groupId).filter(Boolean));
        const members = [...workspaceShapes, ...strokes].filter(
          (item) => items.includes(item) || (item.groupId && groups.has(item.groupId)),
        );
        only = {
          shapes: new Set(members.filter((item) => "dots" in item).map((item) => item.id)),
          strokes: new Set(members.filter((item) => !("dots" in item)).map((item) => item.id)),
        };
        const boxes = members.map((item) => getBoundingBox(item));
        const x = Math.min(...boxes.map((b) => b.x));
        const y = Math.min(...boxes.map((b) => b.y));
        box = {
          x,
          y,
          width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
          height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
        };
      };
      if (target === "selected") {
        const clicked = lastClickedItem
          ? lastClickedItem.type === "shape"
            ? workspaceShapes.find((shape) => shape.id === lastClickedItem.id)
            : strokes.find((stroke) => stroke.id === lastClickedItem.id)
          : null;
        const selected =
          clicked ??
          (selectedShapeId
            ? workspaceShapes.find((shape) => shape.id === selectedShapeId)
            : null);
        if (selected) onlyItems([selected]);
        else if (selectionBox && selectionBox.width > 10 && selectionBox.height > 10) box = selectionBox;
        else {
          const boxes = [...workspaceShapes, ...strokes]
            .filter((item) => ("dots" in item ? item.dots.length : item.points.length) > 0)
            .map((item) => getBoundingBox(item));
          if (boxes.length) {
            const x = Math.min(...boxes.map((b) => b.x));
            const y = Math.min(...boxes.map((b) => b.y));
            box = {
              x,
              y,
              width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
              height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
            };
          }
        }
      } else if (target) {
        const item =
          target.type === "shape"
            ? workspaceShapes.find((shape) => shape.id === target.id)
            : strokes.find((stroke) => stroke.id === target.id);
        if (item) onlyItems([item]);
      } else {
        box = selectionBox;
      }
      setContextMenu(null);
      if (!box || box.width < 10 || box.height < 10) {
        alert("Select the sketch first (draw a box around it, or right-click it).");
        return;
      }
      // (A little paper around the sketch, so its outline doesn't touch the edge)
      const pad = Math.round(Math.max(box.width, box.height) * 0.06) + 4;
      const rect = {
        x: box.x - pad,
        y: box.y - pad,
        width: box.width + pad * 2,
        height: box.height + pad * 2,
      };
      try {
        // (A garment's filled strokes lose their outlines; jewellery's lines are the metal itself)
        const sketch = await rasterizeWorkspaceRect(rect, only, kind === "garment");
        if (!sketch) return;
        const result = kind === "jewelry" ? renderJewelry(sketch) : renderSketch(sketch);
        if ("error" in result) {
          alert(result.error);
          return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = result.width;
        canvas.height = result.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const imageData = ctx.createImageData(result.width, result.height);
        imageData.data.set(result.data);
        ctx.putImageData(imageData, 0, 0);
        saveForUndo();
        const topZ = Math.max(
          0,
          ...workspaceShapes.map((shape) => shape.zIndex || 0),
          ...strokes.map((stroke) => stroke.zIndex || 0),
        );
        const newShape: DistortableShape = {
          id: `rendered-sketch-${Date.now()}`,
          img: canvas.toDataURL("image/png"),
          dots: [
            { id: "tl", x: 0, y: 0 },
            { id: "tr", x: rect.width, y: 0 },
            { id: "br", x: rect.width, y: rect.height },
            { id: "bl", x: 0, y: rect.height },
          ],
          dims: { width: rect.width, height: rect.height },
          position: { x: rect.x, y: rect.y },
          scale: 1,
          showDots: true,
          fillColor: undefined,
          erasedPaths: [],
          zIndex: topZ + 1,
        };
        setWorkspaceShapes((prev) => [...prev, newShape]);
        setSelectionRect(null);
      } catch (error) {
        console.error("Render sketch failed:", error);
        alert("Rendering the sketch failed. See the console for details.");
      }
    },
    [
      workspaceShapes,
      strokes,
      selectionRect,
      selectedShapeId,
      getBoundingBox,
      rasterizeWorkspaceRect,
      lastClickedItem,
      saveForUndo,
    ],
  );

  const extractSelection = useCallback(
    async (asJpeg = false) => {
      if (!selectionRect) return;
      try {
        const rectX = Math.min(selectionRect.x1, selectionRect.x2);
        const rectY = Math.min(selectionRect.y1, selectionRect.y2);
        const rectW = Math.abs(selectionRect.x2 - selectionRect.x1);
        const rectH = Math.abs(selectionRect.y2 - selectionRect.y1);
        if (rectW < 5 || rectH < 5) return;

        const svgEl = workspaceRef.current;
        if (!svgEl) return;

        const clone = buildSelectionClone(svgEl, {
          x: rectX,
          y: rectY,
          width: rectW,
          height: rectH,
        });

        const images = Array.from(
          clone.querySelectorAll("image"),
        ) as SVGImageElement[];
        for (const imgEl of images) {
          const href =
            imgEl.getAttribute("href") ||
            imgEl.getAttributeNS("http://www.w3.org/1999/xlink", "href") ||
            "";
          if (!href) continue;
          try {
            if (href.startsWith("data:")) continue;
            const res = await fetch(href, { mode: "cors" });
            const blob = await res.blob();
            const reader = new FileReader();
            const dataUrl: string = await new Promise((resolve, reject) => {
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });
            imgEl.setAttribute("href", dataUrl);
          } catch (e) {
            console.warn("[extractSelection] failed to inline", href, e);
          }
        }

        try {
          clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
          clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
        } catch (e: any) {}
        const serializer = new XMLSerializer();
        let source = serializer.serializeToString(clone);
        if (!source.match(/^<\?xml/))
          source = '<?xml version="1.0" standalone="no"?>\n' + source;

        const svgBlob = new Blob([source], {
          type: "image/svg+xml;charset=utf-8",
        });
        const url = URL.createObjectURL(svgBlob);
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = rectW;
          canvas.height = rectH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            URL.revokeObjectURL(url);
            return;
          }
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          const mime = asJpeg ? "image/jpeg" : "image/png";
          const dataUrl = canvas.toDataURL(mime);

          // Add extracted image to workspace instead of downloading
          saveForUndo();
          const newShape: DistortableShape = {
            id: `extracted-${Date.now()}`,
            img: dataUrl,
            dots: [
              { id: "tl", x: 0, y: 0 },
              { id: "tr", x: rectW, y: 0 },
              { id: "br", x: rectW, y: rectH },
              { id: "bl", x: 0, y: rectH },
            ],
            dims: { width: rectW, height: rectH },
            position: { x: rectX + 20, y: rectY + 20 },
            scale: 1,
            showDots: true,
            fillColor: undefined,
            erasedPaths: [],
          };

          setWorkspaceShapes((prev) => [...prev, newShape]);
          alert("Extracted image added to workspace!");
        };
        img.src = url;
      } catch (err) {
        console.error("extractSelection failed", err);
        alert(
          "Extraction failed. Try uploading images (CORS) or check console.",
        );
      }
      setSelectionRect(null);
      setContextMenu(null);
    },
    [selectionRect, buildSelectionClone, saveForUndo],
  );

  const pasteFromSelection = useCallback(() => {
    if (!clipboard || (!clipboard.shapes.length && !clipboard.strokes.length))
      return;
    saveForUndo();
    const PASTE_OFFSET = 30;
    const pasteX = selectionRect
      ? Math.min(selectionRect.x1, selectionRect.x2)
      : null;
    const pasteY = selectionRect
      ? Math.min(selectionRect.y1, selectionRect.y2)
      : null;
    // Paste shapes and strokes with new IDs and offset position
    const newShapes = clipboard.shapes.map((shape) => ({
      ...shape,
      id: `s-${Date.now()}-${Math.random()}`,
      position: {
        x:
          pasteX !== null
            ? pasteX + PASTE_OFFSET
            : (shape.position?.x ?? 0) + PASTE_OFFSET,
        y:
          pasteY !== null
            ? pasteY + PASTE_OFFSET
            : (shape.position?.y ?? 0) + PASTE_OFFSET,
      },
      groupId: undefined, // Remove group when pasting
    }));
    const newStrokes = clipboard.strokes.map((stroke) => ({
      ...stroke,
      id: `st-${Date.now()}-${Math.random()}`,
      points: stroke.points.map((p) => ({
        ...p,
        x: p.x + PASTE_OFFSET,
        y: p.y + PASTE_OFFSET,
      })),
      groupId: undefined,
    }));
    setWorkspaceShapes((prev) => [...prev, ...newShapes]);
    setStrokes((prev) => [...prev, ...newStrokes]);
    setSelectionRect(null);
    setContextMenu(null);
  }, [clipboard, saveForUndo, selectionRect]);

  const bringToFront = (id: string, type: "shape" | "stroke") => {
    saveForUndo();
    const maxZ = Math.max(
      ...workspaceShapes.map((s) => s.zIndex || 0),
      ...strokes.map((s) => s.zIndex || 0),
      0,
    );

    if (type === "shape") {
      setWorkspaceShapes((prev) => {
        const item = prev.find((s) => s.id === id);
        if (!item) return prev;
        return [
          ...prev.filter((s) => s.id !== id),
          { ...item, zIndex: maxZ + 1 },
        ];
      });
    } else {
      setStrokes((prev) => {
        const item = prev.find((s) => s.id === id);
        if (!item) return prev;
        return [
          ...prev.filter((s) => s.id !== id),
          { ...item, zIndex: maxZ + 1 },
        ];
      });
    }
    setContextMenu(null);
  };

  const sendToBack = (id: string, type: "shape" | "stroke") => {
    saveForUndo();
    const minZ = Math.min(
      ...workspaceShapes.map((s) => s.zIndex || 0),
      ...strokes.map((s) => s.zIndex || 0),
      0,
    );

    if (type === "shape") {
      setWorkspaceShapes((prev) => {
        const item = prev.find((s) => s.id === id);
        if (!item) return prev;
        return [
          { ...item, zIndex: minZ - 1 },
          ...prev.filter((s) => s.id !== id),
        ];
      });
    } else {
      setStrokes((prev) => {
        const item = prev.find((s) => s.id === id);
        if (!item) return prev;
        return [
          { ...item, zIndex: minZ - 1 },
          ...prev.filter((s) => s.id !== id),
        ];
      });
    }
    setContextMenu(null);
  };

  const toggleGroupStrokes = (shapeId: string) => {
    saveForUndo();
    const shape = workspaceShapes.find((s) => s.id === shapeId);

    if (shape && shape.groupId) {
      const groupStrokes = strokes.filter((s) => s.groupId === shape.groupId);
      const areAnyVisible = groupStrokes.some((s) => s.visible !== false);
      const newVisibleState = !areAnyVisible;

      setStrokes((prev) =>
        prev.map((s) => {
          if (s.groupId === shape.groupId) {
            return { ...s, visible: newVisibleState };
          }
          return s;
        }),
      );
    }
    setContextMenu(null);
  };

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/templates");
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          setTemplates(data);
          setSelectedImage((prev) => prev ?? data[0]);
          return;
        }

        setTemplates(["/template1.png"]);
        setSelectedImage((prev) => prev ?? "/template1.png");
      } catch (e) {
        setTemplates(["/template1.png"]);
        setSelectedImage((prev) => prev ?? "/template1.png");
      }
    }
    load();
  }, []);

  // The Source picture's size (its preview is drawn at it)
  useEffect(() => {
    if (!selectedImage) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => setImgDims({ width: img.width, height: img.height });
    img.src = selectedImage;
    setSourceDots([]);
  }, [selectedImage]);

  const getCoords = (e: any) => {
    const rect = workspaceRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0, rx: 0, ry: 0 };
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: cx - rect.left, y: cy - rect.top, rx: cx, ry: cy };
  };

  const openContextMenu = useCallback(
    (menu: {
      x: number;
      y: number;
      id: string;
      type: "shape" | "stroke" | "selection";
      clickX?: number;
      clickY?: number;
    }) => {
      if (tutorialRecording) {
        recordTutorialStep({
          type: "contextmenu",
          targetId: menu.id,
          label: `${menu.type} context menu`,
        });
      }

      const rect = workspaceRef.current?.getBoundingClientRect();
      const menuWidth = 220;
      const menuHeight = menu.type === "selection" ? 320 : 360;
      const padding = 12;

      if (!rect) {
        setContextMenu(menu);
        return;
      }

      const maxX = rect.right - menuWidth - padding;
      const maxY = rect.bottom - menuHeight - padding;
      const minX = rect.left + padding;
      const minY = rect.top + padding;

      setContextMenu({
        ...menu,
        x: Math.min(Math.max(menu.x, minX), Math.max(minX, maxX)),
        y: Math.min(Math.max(menu.y, minY), Math.max(minY, maxY)),
      });
    },
    [tutorialRecording, recordTutorialStep],
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const url = event.target?.result as string;
        setOriginalSourceImage(url);
        setSelectedImage(url);
        void detectSourceObjects(url);
      };
      reader.readAsDataURL(file);
    }
  };

  const getWorkspaceBgClasses = () => {
    const bgMap: Record<string, string> = {
      white: "bg-white border-slate-300",
      amber: "bg-gradient-to-br from-amber-100 to-orange-100 border-amber-200",
      slate: "bg-gradient-to-br from-slate-200 to-slate-300 border-slate-400",
      gray: "bg-gradient-to-br from-gray-100 to-gray-200 border-gray-300",
      blue: "bg-gradient-to-br from-blue-100 to-cyan-100 border-blue-200",
    };
    return bgMap[workspaceBgColor] || bgMap["white"];
  };

  // The eraser rubs out whatever is under it: on a stroke, a spot hidden there (its line, fill and fabric), the
  // rest left as it is; a stroke rubbed out everywhere is removed. On an image, the same (its erasedPaths).
  const sweepErase = (x: number, y: number) => {
    setStrokes((prev) =>
      prev.flatMap((st) => {
        if (!st.points.length) return [];
        const xs = st.points.map((p) => p.x);
        const ys = st.points.map((p) => p.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const reach = ERASE_RADIUS + (st.width || 0);
        if (x < minX - reach || x > maxX + reach || y < minY - reach || y > maxY + reach) return [st];
        // (Into the stroke's own coordinates: it's drawn rotated about its middle)
        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;
        const angle = (-(st.rotation || 0) * Math.PI) / 180;
        const dx = x - centerX;
        const dy = y - centerY;
        const spot = {
          x: centerX + dx * Math.cos(angle) - dy * Math.sin(angle),
          y: centerY + dx * Math.sin(angle) + dy * Math.cos(angle),
          r: ERASE_RADIUS,
        };
        const erasedSpots = [...(st.erasedSpots || []), spot];
        // Rubbed out everywhere (every point under a spot, with the line's width): gone
        const gone = st.points.every((p) =>
          erasedSpots.some((e) => Math.hypot(p.x - e.x, p.y - e.y) <= e.r - (st.width || 0) / 2),
        );
        return gone ? [] : [{ ...st, erasedSpots }];
      }),
    );
    setWorkspaceShapes((prev) =>
      prev.map((s) => {
        const localX = (x - s.position.x) / s.scale;
        const localY = (y - s.position.y) / s.scale;
        if (
          localX > -50 &&
          localX < s.dims.width + 50 &&
          localY > -50 &&
          localY < s.dims.height + 50
        ) {
          const r = ERASE_RADIUS / Math.max(0.001, s.scale);
          const d = `M ${localX - r} ${localY} A ${r} ${r} 0 1 0 ${localX + r} ${localY} A ${r} ${r} 0 1 0 ${localX - r} ${localY}`;
          return {
            ...s,
            erasedPaths: [...(s.erasedPaths || []), d],
            clipUpdate: Date.now(),
          };
        }
        return s;
      }),
    );
  };

  const generatePathData = (pts: { x: number; y: number }[], close = true) => {
    if (!pts || pts.length === 0) return "";
    const d =
      `M ${pts[0].x} ${pts[0].y}` +
      pts
        .slice(1)
        .map((p) => ` L ${p.x} ${p.y}`)
        .join("");
    return close ? d + " Z" : d;
  };

  const getMeshPattern = (stroke?: Stroke) => ({
    horizontalLines: Math.max(
      0,
      stroke?.meshPattern?.horizontalLines ??
        DEFAULT_MESH_PATTERN.horizontalLines,
    ),
    verticalLines: Math.max(
      0,
      stroke?.meshPattern?.verticalLines ?? DEFAULT_MESH_PATTERN.verticalLines,
    ),
  });

  const isMeshStroke = (stroke?: Stroke) =>
    normalizeFabric(stroke?.clothType || "") === "mesh" &&
    stroke?.strokeStyle === "mesh";

  const applyMeshPatternToSelection = useCallback(
    (nextPattern: { horizontalLines: number; verticalLines: number }) => {
      if (selectedShapeId) {
        setWorkspaceShapes((prev) =>
          prev.map((shape) =>
            shape.id === selectedShapeId
              ? { ...shape, clothType: "mesh" }
              : shape,
          ),
        );
      }

      setStrokes((prev) =>
        prev.map((stroke) => {
          const isSelectedStroke = stroke.id === selectedShapeId;
          const alreadyMesh =
            normalizeFabric(stroke.clothType || "") === "mesh";
          if (!isSelectedStroke && !alreadyMesh) return stroke;
          return {
            ...stroke,
            clothType: "mesh",
            strokeStyle: "mesh",
            meshPattern: {
              horizontalLines: nextPattern.horizontalLines,
              verticalLines: nextPattern.verticalLines,
            },
          };
        }),
      );
    },
    [selectedShapeId],
  );

  const getPerpendicularUnitVector = (dx: number, dy: number) => {
    const length = Math.hypot(dx, dy);
    if (length <= 0.0001) {
      return { x: 0, y: 1 };
    }

    return {
      x: -dy / length,
      y: dx / length,
    };
  };

  const createSolidStrokeSet = useCallback(
    (
      x: number,
      y: number,
      color: string,
      width: number,
      zIndex: number,
      direction: { x: number; y: number } = { x: 1, y: 0 },
    ) => {
      const lineCount = Math.max(1, activePenLineCount);
      const spacing = Math.max(activePenLineSpacing, 4);
      const centerOffset = (lineCount - 1) / 2;
      const groupId =
        lineCount > 1
          ? `solid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          : undefined;
      const strokesForLineSet: Stroke[] = [];
      const normal = getPerpendicularUnitVector(direction.x, direction.y);

      for (let index = 0; index < lineCount; index += 1) {
        const offset = (index - centerOffset) * spacing;
        const startX = x + normal.x * offset;
        const startY = y + normal.y * offset;

        strokesForLineSet.push({
          id: `st-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
          points: [{ id: `pt-${Date.now()}-${index}`, x: startX, y: startY }],
          centerPath: [{ id: `cp-${Date.now()}-${index}`, x, y }],
          color,
          width,
          zIndex,
          visible: true,
          clothType: undefined,
          strokeStyle: "solid",
          strokeRole: "default",
          meshOffset: offset,
          groupId,
        });
      }

      return {
        spacing,
        strokes: strokesForLineSet,
      };
    },
    [activePenLineCount, activePenLineSpacing],
  );

  const createMeshStrokeSet = useCallback(
    (x: number, y: number, color: string, width: number, zIndex: number) => {
      // (No lines along the stroke: two see-through rails along it still, the cross lines hung between them)
      const showHorizontal = meshHorizontalLines > 0;
      const horizontalLines = showHorizontal ? meshHorizontalLines : 2;
      const spacing = Math.max(meshLineSpacing, 4);
      const centerOffset = (horizontalLines - 1) / 2;
      const groupId = `mesh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const strokesForMesh: Stroke[] = [];

      for (let index = 0; index < horizontalLines; index += 1) {
        const offset = (index - centerOffset) * spacing;
        const startX = x;
        const startY = y + offset;

        strokesForMesh.push({
          id: `st-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
          points: [{ id: `pt-${Date.now()}-${index}`, x: startX, y: startY }],
          color: showHorizontal ? color : "transparent",
          width,
          zIndex,
          visible: true,
          clothType: undefined,
          strokeStyle: "solid",
          strokeRole: "mesh-horizontal",
          meshOffset: offset,
          meshPattern: {
            horizontalLines: meshHorizontalLines,
            verticalLines: meshVerticalLines,
          },
          groupId,
        });
      }

      return {
        groupId,
        spacing,
        strokes: strokesForMesh,
      };
    },
    [meshHorizontalLines, meshVerticalLines, meshLineSpacing],
  );

  const createMeshVerticalConnectors = useCallback(
    (
      color: string,
      width: number,
      zIndex: number,
      groupId: string,
      sourceStrokes: Stroke[],
      start: { x: number; y: number },
      end: { x: number; y: number },
    ) => {
      const horizontalStrokes = sourceStrokes
        .filter(
          (stroke) =>
            stroke.groupId === groupId &&
            stroke.strokeRole === "mesh-horizontal",
        )
        .sort((a, b) => (a.meshOffset || 0) - (b.meshOffset || 0));

      if (horizontalStrokes.length <= 1 || meshVerticalLines <= 0) return [] as Stroke[];

      const verticalLines = meshVerticalLines;
      const connectors: Stroke[] = [];

      for (let index = 0; index < verticalLines; index += 1) {
        const t = verticalLines === 1 ? 0.5 : index / (verticalLines - 1);
        const points = horizontalStrokes.map((stroke, row) => {
          const offset = stroke.meshOffset || 0;
          const x = start.x + (end.x - start.x) * t;
          const y = start.y + (end.y - start.y) * t;
          const normal = getPerpendicularUnitVector(
            end.x - start.x,
            end.y - start.y,
          );
          return {
            id: `pt-${Date.now()}-v-${index}-${row}-${Math.random().toString(36).slice(2, 5)}`,
            x: x + normal.x * offset,
            y: y + normal.y * offset,
          };
        });

        connectors.push({
          id: `st-${Date.now()}-v-${index}-${Math.random().toString(36).slice(2, 6)}`,
          points,
          color,
          width: Math.max(1, width * 0.7),
          visible: true,
          clothType: undefined,
          strokeStyle: "solid",
          strokeRole: "mesh-vertical",
          groupId,
          zIndex: zIndex + index,
          closed: false,
        });
      }

      return connectors;
    },
    [meshVerticalLines],
  );

  function createParallelStrokeVariants(baseStroke: Stroke) {
    const isSolidStroke = baseStroke.strokeStyle !== "mesh";
    const lineCount = Math.max(1, activePenLineCount);

    if (!isSolidStroke || lineCount === 1 || baseStroke.points.length < 2) {
      return [baseStroke];
    }

    const spacing = Math.max(activePenLineSpacing, 4);
    const centerOffset = (lineCount - 1) / 2;
    const groupId = `solid-shape-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const centerPath = baseStroke.points.map((point) => ({ ...point }));

    return Array.from({ length: lineCount }, (_, index) => {
      const signedOffset = (index - centerOffset) * spacing;
      const points = centerPath.map((point, pointIndex, centerPoints) => {
        const previousPoint =
          pointIndex === 0
            ? baseStroke.closed === false
              ? centerPoints[0]
              : centerPoints[centerPoints.length - 1]
            : centerPoints[pointIndex - 1];
        const nextPoint =
          pointIndex === centerPoints.length - 1
            ? baseStroke.closed === false
              ? centerPoints[centerPoints.length - 1]
              : centerPoints[0]
            : centerPoints[pointIndex + 1];
        const tangentX = nextPoint.x - previousPoint.x;
        const tangentY = nextPoint.y - previousPoint.y;
        const normal = getPerpendicularUnitVector(tangentX, tangentY);

        return {
          id: `pt-${Date.now()}-${index}-${pointIndex}`,
          x: point.x + normal.x * signedOffset,
          y: point.y + normal.y * signedOffset,
        };
      });

      return {
        ...baseStroke,
        id: `st-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
        groupId,
        meshOffset: signedOffset,
        centerPath: centerPath.map((point) => ({ ...point })),
        baseFill: undefined,
        fillColor: undefined,
        points,
      };
    });
  }

  function createMeshStrokeVariants(baseStroke: Stroke) {
    // (No lines along it: two see-through rails, the cross lines hung between them)
    const showHorizontal = meshHorizontalLines > 0;
    const horizontalLines = showHorizontal ? meshHorizontalLines : 2;
    const verticalLines = Math.max(0, meshVerticalLines);

    if (baseStroke.points.length < 2) {
      return [baseStroke];
    }

    const spacing = Math.max(meshLineSpacing, 4);
    const centerOffset = (horizontalLines - 1) / 2;
    const groupId = `mesh-shape-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const centerPath = baseStroke.points.map((point) => ({ ...point }));

    const horizontalStrokes = Array.from(
      { length: horizontalLines },
      (_, index) => {
        const signedOffset = (index - centerOffset) * spacing;
        const points = centerPath.map((point, pointIndex, centerPoints) => {
          const previousPoint =
            pointIndex === 0
              ? baseStroke.closed === false
                ? centerPoints[0]
                : centerPoints[centerPoints.length - 1]
              : centerPoints[pointIndex - 1];
          const nextPoint =
            pointIndex === centerPoints.length - 1
              ? baseStroke.closed === false
                ? centerPoints[centerPoints.length - 1]
                : centerPoints[0]
              : centerPoints[pointIndex + 1];
          const tangentX = nextPoint.x - previousPoint.x;
          const tangentY = nextPoint.y - previousPoint.y;
          const normal = getPerpendicularUnitVector(tangentX, tangentY);

          return {
            id: `pt-${Date.now()}-mh-${index}-${pointIndex}`,
            x: point.x + normal.x * signedOffset,
            y: point.y + normal.y * signedOffset,
          };
        });

        return {
          ...baseStroke,
          id: `st-${Date.now()}-mh-${index}-${Math.random().toString(36).slice(2, 6)}`,
          groupId,
          meshOffset: signedOffset,
          centerPath: centerPath.map((point) => ({ ...point })),
          baseFill: undefined,
          fillColor: undefined,
          clothType: undefined,
          strokeStyle: "solid" as const,
          strokeRole: "mesh-horizontal" as const,
          ...(showHorizontal ? {} : { color: "transparent" }),
          points,
        };
      },
    );

    if (horizontalStrokes.length <= 1 || verticalLines <= 1) {
      return horizontalStrokes;
    }

    const connectors: Stroke[] = [];
    const edgeCount =
      baseStroke.closed === false ? centerPath.length - 1 : centerPath.length;

    for (let edgeIndex = 0; edgeIndex < edgeCount; edgeIndex += 1) {
      const start = centerPath[edgeIndex];
      const end = centerPath[(edgeIndex + 1) % centerPath.length];

      for (let index = 1; index < verticalLines - 1; index += 1) {
        const t = index / (verticalLines - 1);
        const points = horizontalStrokes.map((stroke, row) => {
          const rowStart = stroke.points[edgeIndex];
          const rowEnd = stroke.points[(edgeIndex + 1) % stroke.points.length];
          return {
            id: `pt-${Date.now()}-mv-${edgeIndex}-${index}-${row}`,
            x: rowStart.x + (rowEnd.x - rowStart.x) * t,
            y: rowStart.y + (rowEnd.y - rowStart.y) * t,
          };
        });

        connectors.push({
          ...baseStroke,
          id: `st-${Date.now()}-mv-${edgeIndex}-${index}-${Math.random().toString(36).slice(2, 6)}`,
          groupId,
          centerPath: undefined,
          baseFill: undefined,
          fillColor: undefined,
          clothType: undefined,
          strokeStyle: "solid",
          strokeRole: "mesh-vertical",
          closed: false,
          width: Math.max(1, baseStroke.width * 0.7),
          points,
        });
      }
    }

    return [...horizontalStrokes, ...connectors];
  }

  // Export current workspace as PNG/JPG by serializing the SVG, inlining images, and drawing to a canvas
  const downloadImage = async (type: "png" | "jpg" = "png") => {
    if (typeof window === "undefined" || typeof document === "undefined")
      return;
    const svgEl = workspaceRef.current;
    if (!svgEl) return;

    console.log("[downloadImage] start", type);

    // 1. Determine download bounds & visibility
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    let hasContent = false;
    const svgRect = svgEl.getBoundingClientRect();

    // If a shape is selected, we only want to download THAT shape
    let targetElements: Element[] = [];

    if (selectedShapeId) {
      // Find the specific element
      const el =
        svgEl.querySelector(`[data-shape-id="${selectedShapeId}"]`) ||
        svgEl.querySelector(`#${selectedShapeId}`); // Fallback
      if (el) {
        targetElements = [el];
        // Also include any associated strokes/defs if possible, but mainly the shape
      } else {
        // Fallback to all content if selection not found in DOM
        targetElements = Array.from(
          svgEl.querySelectorAll("g, path, image, circle, rect"),
        );
      }
    } else {
      // No selection: Download all visible content (auto-crop)
      targetElements = Array.from(
        svgEl.querySelectorAll("g, path, image, circle, rect"),
      );
    }

    targetElements.forEach((child) => {
      if (child instanceof SVGGraphicsElement) {
        // Filter out UI elements
        if (
          child.getAttribute("data-control-dot") ||
          child.classList.contains("control-dot")
        )
          return;
        if (child.tagName === "defs") return;

        // Check visibility
        const style = window.getComputedStyle(child);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.opacity === "0"
        )
          return;

        // Skip background
        if (child.id === "workspace-bg" || child.closest("#workspace-bg"))
          return;

        // Skip if we are in single-selection mode and this isn't the selected item
        if (
          selectedShapeId &&
          child.getAttribute("data-shape-id") !== selectedShapeId &&
          child.id !== selectedShapeId &&
          !child.closest(`[data-shape-id="${selectedShapeId}"]`)
        ) {
          return;
        }

        const r = child.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;

        const x = r.left - svgRect.left;
        const y = r.top - svgRect.top;

        // Filter really large bounds (likely full workspace overlays) unless it IS the selected shape
        if (
          !selectedShapeId &&
          r.width >= svgRect.width - 2 &&
          r.height >= svgRect.height - 2
        )
          return;

        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x + r.width > maxX) maxX = x + r.width;
        if (y + r.height > maxY) maxY = y + r.height;
        hasContent = true;
      }
    });

    let viewBox = null;
    let viewWidth = svgRect.width;
    let viewHeight = svgRect.height;

    if (hasContent && minX !== Infinity) {
      const padding = 20;
      minX -= padding;
      minY -= padding;
      maxX += padding;
      maxY += padding;

      viewWidth = maxX - minX;
      viewHeight = maxY - minY;
      viewBox = `${minX} ${minY} ${viewWidth} ${viewHeight}`;
    }

    // Clone and inline external images to avoid CORS/blob issues
    const clone = svgEl.cloneNode(true) as SVGSVGElement;

    // If selecting a single shape, remove everything else from the clone to be safe
    if (selectedShapeId) {
      const kept = clone.querySelectorAll(
        `[data-shape-id="${selectedShapeId}"]`,
      );
      // We can't easily remove "everything else" without breaking defs, patterns, etc.
      // Instead, let's just rely on the viewBox cropping.
      // But to be super clean, we could set opacity=0 on non-selected items?
      // Let's stick to viewBox cropping first, it's safer for preserving context (shadows, etc).
      // Actually, if we want transparent background, we MUST ensure no background rects are present.

      // Remove background explicitly in clone
      const bg = clone.querySelector("#workspace-bg");
      if (bg) bg.remove();

      // Hide UI controls
      clone
        .querySelectorAll("[data-control-dot], .control-dot")
        .forEach((d) => d.remove());
    } else {
      clone
        .querySelectorAll("[data-control-dot], .control-dot")
        .forEach((d) => d.remove());
    }

    if (viewBox) {
      clone.setAttribute("viewBox", viewBox);
      clone.setAttribute("width", `${viewWidth}`);
      clone.setAttribute("height", `${viewHeight}`);
    }

    console.log("[downloadImage] cloned svg, bounds:", viewBox);

    const images = Array.from(
      clone.querySelectorAll("image"),
    ) as SVGImageElement[];
    let inlined = 0;
    for (const imgEl of images) {
      const href =
        imgEl.getAttribute("href") ||
        imgEl.getAttributeNS("http://www.w3.org/1999/xlink", "href") ||
        "";
      if (!href) continue;
      try {
        // If the image is already a data URL, no need to fetch or convert
        if (href.startsWith("data:")) {
          console.log("[downloadImage] image already data URL; skipping fetch");
          inlined++;
          continue;
        }
        // Fetch remote/blob URLs and convert to data URL for inlining
        const res = await fetch(href, { mode: "cors" });
        const blob = await res.blob();
        const reader = new FileReader();
        const dataUrl: string = await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        imgEl.setAttribute("href", dataUrl);
        inlined++;
      } catch (e) {
        console.warn("[downloadImage] failed to inline", href, e);
      }
    }
    console.log("[downloadImage] inlined images", inlined);

    // Ensure SVG namespaces are present so hrefs/xlink are serialized correctly
    try {
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    } catch (e) {}
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(clone);
    if (!source.match(/^<\?xml/))
      source = '<?xml version="1.0" standalone="no"?>\n' + source;

    const svgBlob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      console.log("[downloadImage] image loaded for canvas draw");
      const canvas = document.createElement("canvas");

      // Use the VIEW DIMENSIONS from our calculation, not the full SVG or image natural size
      // This ensures we get the cropped version at high quality
      // We can scale it up for better quality download
      const contentScale = 1; // Increase to 2 or 3 for higher res
      canvas.width = viewWidth * contentScale;
      canvas.height = viewHeight * contentScale;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        console.error("[downloadImage] no canvas context");
        return;
      }

      // DO NOT FILL WHITE BACKGROUND - keep it transparent
      // ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      addWatermark(canvas);
      const mime = type === "jpg" ? "image/jpeg" : "image/png";
      const dataUrl = canvas.toDataURL(mime);
      console.log("[downloadImage] created dataUrl", dataUrl.substring(0, 40));
      const link = document.createElement("a");
      link.download = `design-${Date.now()}.${type}`;
      link.href = dataUrl;
      link.click();
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      console.error("[downloadImage] image load error", e);

      alert("Failed to render SVG for export. Check console for details.");
    };
    img.src = url;
  };

  const [showSubmissionModal, setShowSubmissionModal] = useState(false);

  // Helper for generating shareable image
  const getDesignImage = useCallback(async (): Promise<string | null> => {
    if (typeof window === "undefined" || typeof document === "undefined")
      return null;
    const svgEl = workspaceRef.current;
    if (!svgEl) return null;

    try {
      // 1. Calculate Content Bounding Box
      // We need to find the extent of actual content to crop the view
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      let hasContent = false;
      const svgRect = svgEl.getBoundingClientRect();
      // Only select graphic elements we care about: paths, images, circles, rects (excluding UI helpers)
      const children = Array.from(
        svgEl.querySelectorAll("g, path, image, circle, rect"),
      );

      children.forEach((child) => {
        if (child instanceof SVGGraphicsElement) {
          // Filter out UI elements like control dots if they aren't marked
          if (
            child.getAttribute("data-control-dot") ||
            child.classList.contains("control-dot")
          )
            return;
          if (child.tagName === "defs") return;

          // Check if element is visible
          const style = window.getComputedStyle(child);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.opacity === "0"
          )
            return;

          // Check if it's a filler or background helper
          // If it's the main workspace background, skip it
          if (child.id === "workspace-bg" || child.closest("#workspace-bg"))
            return;

          const r = child.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;

          // Relative to SVG
          // Careful: getBoundingClientRect includes transforms.
          // We want the visual bounds relative to the SVG container.
          const x = r.left - svgRect.left;
          const y = r.top - svgRect.top;

          // Filter really large bounds (likely full workspace overlays)
          if (r.width >= svgRect.width - 2 && r.height >= svgRect.height - 2)
            return;

          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x + r.width > maxX) maxX = x + r.width;
          if (y + r.height > maxY) maxY = y + r.height;
          hasContent = true;
        }
      });

      // Default to full view if no content found
      if (!hasContent) {
        minX = 0;
        minY = 0;
        maxX = svgRect.width;
        maxY = svgRect.height;
      }

      // Add padding (20px)
      const padding = 20;
      let viewBox = null;
      let viewWidth = 0;
      let viewHeight = 0;

      if (hasContent && minX !== Infinity) {
        minX -= padding;
        minY -= padding;
        maxX += padding;
        maxY += padding;

        viewWidth = maxX - minX;
        viewHeight = maxY - minY;

        viewBox = `${minX} ${minY} ${viewWidth} ${viewHeight}`;

        console.log(
          "[getDesignImage] Calculated bounds:",
          viewBox,
          "Dimensions:",
          viewWidth,
          viewHeight,
        );
      } else {
        console.warn(
          "[getDesignImage] No content bounds found, defaulting to full view",
        );
      }

      // 2. Clone SVG and prepare for rasterization
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");

      if (viewBox) {
        clone.setAttribute("viewBox", viewBox);
        // Explicitly set width/height attributes to match aspect ratio
        clone.setAttribute("width", `${viewWidth}`);
        clone.setAttribute("height", `${viewHeight}`);
      } else {
        // Fallback dimensions if no content detected
        clone.setAttribute("width", "800");
        clone.setAttribute("height", "800");
      }

      clone.querySelectorAll("[data-control-dot]").forEach((d) => d.remove());
      // Also remove elements with class 'control-dot' which might not have the data attribute
      clone.querySelectorAll(".control-dot").forEach((d) => d.remove());

      // 2. Inline images
      const images = Array.from(
        clone.querySelectorAll("image"),
      ) as SVGImageElement[];
      await Promise.all(
        images.map(async (imgEl) => {
          const href =
            imgEl.getAttribute("href") ||
            imgEl.getAttributeNS("http://www.w3.org/1999/xlink", "href") ||
            "";
          if (!href || href.startsWith("data:")) return;
          try {
            const res = await fetch(href, { mode: "cors" });
            const blob = await res.blob();
            const reader = new FileReader();
            const dataUrl = await new Promise<string>((resolve) => {
              reader.onload = () => resolve(reader.result as string);
              reader.readAsDataURL(blob);
            });
            imgEl.setAttribute("href", dataUrl);
          } catch (e) {
            console.warn("Inline err", e);
          }
        }),
      );

      // 3. Serialize and render to canvas
      const serializer = new XMLSerializer();
      let source = serializer.serializeToString(clone);
      if (!source.match(/^<\?xml/))
        source = '<?xml version="1.0" standalone="no"?>\n' + source;

      const svgBlob = new Blob([source], {
        type: "image/svg+xml;charset=utf-8",
      });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.crossOrigin = "anonymous";

      return new Promise((resolve) => {
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = 800;
          canvas.height = 800;
          // Calculate scale to "COVER" the canvas if we want to fill the box completely (zoom in)
          // or "CONTAIN" if we want to see the whole design.
          // User asked "stretch and fit into the whole display box", which usually means
          // "FILL" (ignore aspect ratio) or "COVER" (crop sides/top to fill)
          // Let's use CONTAIN but with minimal padding first, as distortion is usually bad for designs.
          // BUT - the user specifically said "stretch and fit".
          // If they want it to fill the box in the gallery, we might just want to save the
          // image cropped TIGHTLY without any whitespace, and let CSS handle the "stretch/cover".

          // Re-drawing logic:
          // 1. We cropped the SVG ViewBox to the content exactly.
          // 2. We want the resulting output image to match the Aspect Ratio of the content.
          // 3. Instead of a fixed 800x800 canvas, let's size the canvas to the content's aspect ratio.

          let targetW = 800;
          let targetH = 800;

          // If we successfully calculated content bounds, use that aspect ratio
          if (viewWidth > 0 && viewHeight > 0) {
            const aspect = viewWidth / viewHeight;
            if (aspect > 1) {
              targetH = 800 / aspect;
            } else {
              targetW = 800 * aspect;
            }
          }

          canvas.width = targetW;
          canvas.height = targetH;

          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }

          // REMOVED: ctx.fillStyle = '#ffffff'; ctx.fillRect(...)
          // Keeping transparency so "just the images" are saved.

          // Draw image to fill the canvas exactly (since canvas matches aspect ratio)
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          // Use PNG to preserve transparency
          resolve(canvas.toDataURL("image/png"));
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(null);
        };
        img.src = url;
      });
    } catch (err) {
      console.error("getDesignImage error", err);
      return null;
    }
  }, []);

  const hexToRgb = (hex: string) => {
    if (!hex) return null;
    let h = hex.replace("#", "");
    if (h.length === 3)
      h = h
        .split("")
        .map((c) => c + c)
        .join("");
    if (h.length !== 6) return null;
    const bigint = parseInt(h, 16);
    return { r: (bigint >> 16) & 255, g: (bigint >> 8) & 255, b: bigint & 255 };
  };

  // Replace sampled color in a shape's image with a new color (within pickThreshold). Without a new colour: the
  // colour clicked is found and the colour window opened, to choose one
  const replaceColorInShape = useCallback(
    async (
      shapeId: string, pickX?: number, pickY?: number, target?: Rgb, shades = false, from?: Rgb,
      gapFill?: { all: boolean; colour: Rgb | null }, onlyPart = false,
    ) => {
      const shape = workspaceShapes.find((s) => s.id === shapeId);
      if (!shape) {
        alert("Shape not found");
        return;
      }
      try {
        const img = new Image();
        img.crossOrigin = "anonymous";
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = shape.img;
        });

        const canvas = document.createElement("canvas");
        const w = shape.dims.width;
        const h = shape.dims.height;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas context unavailable");
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        // Determine pick coordinates in image space
        let imgX = Math.round(
          ((pickX ?? shape.position.x + (w * shape.scale) / 2) -
            shape.position.x) /
            shape.scale,
        );
        let imgY = Math.round(
          ((pickY ?? shape.position.y + (h * shape.scale) / 2) -
            shape.position.y) /
            shape.scale,
        );
        imgX = Math.max(0, Math.min(w - 1, imgX));
        imgY = Math.max(0, Math.min(h - 1, imgY));

        const pickData = ctx.getImageData(imgX, imgY, 1, 1).data;
        const picked = { r: pickData[0], g: pickData[1], b: pickData[2] };

        // (No new colour yet: the window to choose one, the clicked colour shown; or, a see-through spot clicked,
        // to fill the gaps)
        if (!target && !gapFill) {
          const seeThrough = pickData[3] < 128;
          setColorSwap({
            shapeId, x: pickX, y: pickY, picked: rgbToHex(picked), target: seeThrough ? METALLIC_COLORS[0].hex : rgbToHex(picked),
            shades: false, onlyPart: true, gap: seeThrough ? { all: false, blend: true } : undefined,
          });
          return;
        }

        const imageData = ctx.getImageData(0, 0, w, h);
        if (gapFill) {
          const gaps = findGaps(imageData.data, w, h, gapFill.all ? undefined : { x: imgX, y: imgY });
          if (!gaps || !gaps.some(Boolean)) {
            alert("No gap found there. Right-click a see-through spot inside the shape.");
            return;
          }
          saveForUndo();
          fillGaps(imageData.data, w, h, gaps, gapFill.colour);
          ctx.putImageData(imageData, 0, 0);
          const filledUrl = canvas.toDataURL("image/png");
          setWorkspaceShapes((prev) => prev.map((s) => (s.id === shape.id ? { ...s, img: filledUrl } : s)));
          return;
        }
        if (!target) return;
        saveForUndo();
        // (The colour chosen to replace; the clicked one unless another was chosen)
        replaceColor(imageData.data, from ?? picked, target, pickThreshold, shades, onlyPart ? { width: w, x: imgX, y: imgY } : undefined);
        ctx.putImageData(imageData, 0, 0);
        const newUrl = canvas.toDataURL("image/png");
        setWorkspaceShapes((prev) =>
          prev.map((s) => (s.id === shape.id ? { ...s, img: newUrl } : s)),
        );
      } catch (err) {
        console.error("replaceColorInShape failed", err);
        alert(
          "Could not replace color. This is often a CORS issue — upload the image locally and try again.",
        );
      }
    },
    [workspaceShapes, pickThreshold, saveForUndo],
  );

  const handleDownload = (type: "png" | "jpg" = "png") => {
    // If the source/sidebar is open on small screens it can overlap the workspace
    // and cause the browser to save the source image instead. Close it first
    // so the workspace SVG is rendered when we serialize it.
    if (isSidebarOpen) {
      setIsSidebarOpen(false);
      // wait for the sidebar close animation/paint
      setTimeout(() => {
        downloadImage(type);
      }, 220);
      return;
    }
    downloadImage(type);
  };

  if (!mounted) return null;

  return (
    // Pinned to the viewport: the toolbars must stay reachable on touch devices, where a
    // stray page scroll would otherwise push them off-screen with no way to swipe back.
    <div
      className="fixed inset-0 flex h-[100dvh] w-full flex-col overflow-hidden overscroll-none bg-[#fffdfa] text-slate-900 select-none"
      onClick={() => {
        // (The tap from lifting a finger held to open a menu leaves that menu open)
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        setContextMenu(null);
        setShowTopPanelMenu(false);
        setShowHeaderMenu(false);
      }}
    >
      {aiDraping.active && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 backdrop-blur-md">
          <div className="bg-white p-6 rounded-2xl shadow-2xl flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-4 border-yellow-500 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-sm font-black uppercase text-yellow-600 animate-pulse">
              {aiDraping.text}
            </p>
          </div>
        </div>
      )}
      {showMannequinModal && (
        <div
          className="fixed inset-0 z-[500] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setShowMannequinModal(false)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl p-6 sm:p-8 max-w-lg w-full max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-base sm:text-lg font-black uppercase text-slate-900">
                  Dress Form Measurements
                </h2>
                <p className="text-[10px] text-slate-500 mt-1">
                  Adjust to customize the dress form shape
                </p>
              </div>
              <button
                onClick={() => setShowMannequinModal(false)}
                className="text-slate-400 hover:text-slate-600 text-3xl leading-none"
              >
                &times;
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-2">
                  Bust / Chest
                  <span className="ml-2 text-pink-500 font-bold">
                    {measurements.bust} cm
                  </span>
                </label>
                <input
                  id="bust-slider"
                  type="range"
                  min="70"
                  max="130"
                  value={measurements.bust}
                  onChange={(e) =>
                    setMeasurements((prev) => ({
                      ...prev,
                      bust: parseInt(e.target.value),
                    }))
                  }
                  className="w-full h-2 bg-pink-100 rounded-lg appearance-none cursor-pointer accent-pink-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-2">
                  Under-Bust
                  <span className="ml-2 text-purple-500 font-bold">
                    {measurements.underBust} cm
                  </span>
                </label>
                <input
                  type="range"
                  min="60"
                  max="110"
                  value={measurements.underBust}
                  onChange={(e) =>
                    setMeasurements((prev) => ({
                      ...prev,
                      underBust: parseInt(e.target.value),
                    }))
                  }
                  className="w-full h-2 bg-purple-100 rounded-lg appearance-none cursor-pointer accent-purple-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-2">
                  Waist
                  <span className="ml-2 text-yellow-600 font-bold">
                    {measurements.waist} cm
                  </span>
                </label>
                <input
                  type="range"
                  min="55"
                  max="110"
                  value={measurements.waist}
                  onChange={(e) =>
                    setMeasurements((prev) => ({
                      ...prev,
                      waist: parseInt(e.target.value),
                    }))
                  }
                  className="w-full h-2 bg-yellow-100 rounded-lg appearance-none cursor-pointer accent-yellow-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-2">
                  Hips
                  <span className="ml-2 text-blue-500 font-bold">
                    {measurements.hips} cm
                  </span>
                </label>
                <input
                  type="range"
                  min="75"
                  max="140"
                  value={measurements.hips}
                  onChange={(e) =>
                    setMeasurements((prev) => ({
                      ...prev,
                      hips: parseInt(e.target.value),
                    }))
                  }
                  className="w-full h-2 bg-blue-100 rounded-lg appearance-none cursor-pointer accent-blue-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-2">
                  Torso Length
                  <span className="ml-2 text-green-500 font-bold">
                    {measurements.torsoLength} cm
                  </span>
                </label>
                <input
                  type="range"
                  min="35"
                  max="55"
                  value={measurements.torsoLength}
                  onChange={(e) =>
                    setMeasurements((prev) => ({
                      ...prev,
                      torsoLength: parseInt(e.target.value),
                    }))
                  }
                  className="w-full h-2 bg-green-100 rounded-lg appearance-none cursor-pointer accent-green-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-2">
                  Shoulder Width
                  <span className="ml-2 text-indigo-500 font-bold">
                    {measurements.shoulderWidth} cm
                  </span>
                </label>
                <input
                  type="range"
                  min="30"
                  max="50"
                  value={measurements.shoulderWidth}
                  onChange={(e) =>
                    setMeasurements((prev) => ({
                      ...prev,
                      shoulderWidth: parseInt(e.target.value),
                    }))
                  }
                  className="w-full h-2 bg-indigo-100 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-2">
                  Neck Circumference
                  <span className="ml-2 text-teal-500 font-bold">
                    {measurements.neckCircumference} cm
                  </span>
                </label>
                <input
                  type="range"
                  min="28"
                  max="45"
                  value={measurements.neckCircumference}
                  onChange={(e) =>
                    setMeasurements((prev) => ({
                      ...prev,
                      neckCircumference: parseInt(e.target.value),
                    }))
                  }
                  className="w-full h-2 bg-teal-100 rounded-lg appearance-none cursor-pointer accent-teal-500"
                />
              </div>
            </div>
            <div className="mt-8 flex gap-3">
              <button
                onClick={() => setShowMannequinModal(false)}
                className="flex-1 bg-slate-100 text-slate-600 py-3 rounded-xl text-[10px] font-black uppercase hover:bg-slate-200 transition-colors"
              >
                Cancel
              </button>
              <button
                id="add-mannequin-btn"
                onClick={() => createMannequinWithMeasurements(measurements)}
                className="flex-1 bg-gradient-to-r from-yellow-500 to-amber-600 text-white py-3 rounded-xl text-[10px] font-black uppercase hover:shadow-lg transition-all"
              >
                Add to Canvas
              </button>
            </div>
          </div>
        </div>
      )}
      {showShapesModal && (
        <div
          className="fixed inset-0 z-[500] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setShowShapesModal(false)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl p-6 sm:p-8 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-base sm:text-lg font-black uppercase text-slate-900">
                  Add Shape
                </h2>
                <p className="text-[10px] text-slate-500 mt-1">
                  Select a shape to add to your canvas
                </p>
              </div>
              <button
                onClick={() => setShowShapesModal(false)}
                className="text-slate-400 hover:text-slate-600 text-3xl leading-none"
              >
                &times;
              </button>
            </div>
            <div className="grid grid-cols-3 gap-4 max-h-[60vh] overflow-y-auto pr-2">
              <button
                onClick={() => addShapeToCanvas("square")}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
              >
                <div className="w-12 h-12 bg-slate-200 group-hover:bg-yellow-400 transition-colors mb-2"></div>
                <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600">
                  Square
                </span>
              </button>
              <button
                onClick={() => addShapeToCanvas("circle")}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
              >
                <div className="w-12 h-12 bg-slate-200 group-hover:bg-yellow-400 transition-colors rounded-full mb-2"></div>
                <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600">
                  Circle
                </span>
              </button>
              <button
                onClick={() => addShapeToCanvas("oval")}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
              >
                <div className="w-12 h-8 bg-slate-200 group-hover:bg-yellow-400 transition-colors rounded-[50%] mb-2 mt-2"></div>
                <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600">
                  Oval
                </span>
              </button>
              <button
                onClick={() => addShapeToCanvas("triangle")}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
              >
                <div className="w-0 h-0 border-l-[24px] border-l-transparent border-r-[24px] border-r-transparent border-b-[41.6px] border-b-slate-200 group-hover:border-b-yellow-400 transition-colors mb-2"></div>
                <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600">
                  Triangle
                </span>
              </button>
              <button
                onClick={() => addShapeToCanvas("star")}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
              >
                <svg
                  className="w-12 h-12 text-slate-200 group-hover:text-yellow-400 transition-colors mb-2"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
                </svg>
                <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600">
                  Star
                </span>
              </button>
              <button
                onClick={() => addShapeToCanvas("heart")}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
              >
                <svg
                  className="w-12 h-12 text-slate-200 group-hover:text-yellow-400 transition-colors mb-2"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                </svg>
                <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600">
                  Heart
                </span>
              </button>
              <button
                onClick={() => addShapeToCanvas("line")}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
              >
                <svg
                  className="w-12 h-12 text-slate-200 group-hover:text-yellow-400 transition-colors mb-2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path d="M4 20L20 4" />
                </svg>
                <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600">
                  Line
                </span>
              </button>
              <button
                onClick={() => addShapeToCanvas("curve")}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
              >
                <svg
                  className="w-12 h-12 text-slate-200 group-hover:text-yellow-400 transition-colors mb-2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path d="M4 20 Q 12 4 20 20" />
                </svg>
                <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600">
                  Curve
                </span>
              </button>
              {customAssets.map((asset) => (
                <button
                  key={asset.name}
                  onClick={() => addShapeToCanvas(`asset:${asset.name}`)}
                  className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-yellow-50 rounded-xl border-2 border-transparent hover:border-yellow-200 transition-all group"
                >
                  <img
                    src={asset.path}
                    alt={asset.name}
                    className="w-10 h-10 object-contain mb-2 drop-shadow-md"
                  />
                  <span className="text-[10px] font-black uppercase text-slate-600 group-hover:text-yellow-600 truncate w-full text-center">
                    {asset.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ")}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-8">
              <button
                onClick={() => setShowShapesModal(false)}
                className="w-full bg-slate-100 text-slate-600 py-3 rounded-xl text-[10px] font-black uppercase hover:bg-slate-200 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      <header className="relative z-[100] shrink-0 border-b border-[#6f5168] bg-[#8f6a88] px-3 py-3 text-white shadow-[0_14px_30px_rgba(79,38,79,0.22)] transition-all duration-300 lg:px-6">
        <div className="flex items-center gap-3 overflow-x-auto whitespace-nowrap">
          <div className="flex shrink-0 items-center gap-3 sm:gap-5">
            <div
              onClick={onBack}
              className="flex cursor-pointer flex-col px-1 active:scale-95"
            >
              <span
                className={`${hughIsLife.className} text-2xl leading-none tracking-tight text-black sm:text-3xl`}
              >
                Design<span className="text-black">It</span>
              </span>
              <span className="hidden text-[10px] uppercase tracking-[0.18em] text-[#f6e3e8] xs:block">
                Browser Design Studio
              </span>
            </div>
            <div className="relative hidden md:block">
              <button
                type="button"
                onClick={() => setShowHeaderMenu((prev) => !prev)}
                className="flex h-7 items-center justify-center rounded-sm border border-white/30 bg-[#7c5b77] px-3 text-[11px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-colors hover:bg-[#6f5168]"
                aria-expanded={showHeaderMenu}
                aria-controls="studio-header-page-menu"
              >
                Menu
              </button>
              {showHeaderMenu && (
                <div
                  id="studio-header-page-menu"
                  className="absolute left-0 top-[calc(100%+0.5rem)] z-[260] flex w-[11rem] flex-col rounded-xl border border-[#6f5168] bg-[#8f6a88] p-2 shadow-2xl"
                >
                  <Link
                    href="/"
                    onClick={() => setShowHeaderMenu(false)}
                    className="rounded-lg px-3 py-2 text-[11px] font-medium text-[#f6e3e8] transition-colors hover:bg-[#7c5b77] hover:text-white"
                  >
                    Home
                  </Link>
                  <Link
                    href="/blog"
                    onClick={() => setShowHeaderMenu(false)}
                    className="rounded-lg px-3 py-2 text-[11px] font-medium text-[#f6e3e8] transition-colors hover:bg-[#7c5b77] hover:text-white"
                  >
                    Blog
                  </Link>
                  <Link
                    href="/community"
                    onClick={() => setShowHeaderMenu(false)}
                    className="rounded-lg px-3 py-2 text-[11px] font-medium text-[#f6e3e8] transition-colors hover:bg-[#7c5b77] hover:text-white"
                  >
                    Community
                  </Link>
                  <Link
                    href="/about"
                    onClick={() => setShowHeaderMenu(false)}
                    className="rounded-lg px-3 py-2 text-[11px] font-medium text-[#f6e3e8] transition-colors hover:bg-[#7c5b77] hover:text-white"
                  >
                    About
                  </Link>
                  <Link
                    href="/contact"
                    onClick={() => setShowHeaderMenu(false)}
                    className="rounded-lg px-3 py-2 text-[11px] font-medium text-[#f6e3e8] transition-colors hover:bg-[#7c5b77] hover:text-white"
                  >
                    Contact
                  </Link>
                  <Link
                    href="/privacy-policy"
                    onClick={() => setShowHeaderMenu(false)}
                    className="rounded-lg px-3 py-2 text-[11px] font-medium text-[#f6e3e8] transition-colors hover:bg-[#7c5b77] hover:text-white"
                  >
                    Privacy
                  </Link>
                  <Link
                    href="/terms-of-service"
                    onClick={() => setShowHeaderMenu(false)}
                    className="rounded-lg px-3 py-2 text-[11px] font-medium text-[#f6e3e8] transition-colors hover:bg-[#7c5b77] hover:text-white"
                  >
                    Terms
                  </Link>
                </div>
              )}
            </div>
          </div>
          <a
            href="/extension-download"
            className="hidden h-7 items-center justify-center rounded-sm border border-sky-400 bg-sky-50 px-3 text-[11px] font-semibold text-sky-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] transition-colors hover:bg-sky-100 md:flex"
          >
            Add Extension
          </a>
          <div className="flex shrink-0 items-center gap-1 transition-all duration-300">
            <button
              id="tutorial-btn-header"
              type="button"
              onClick={openHelpVideos}
              aria-label="Open studio demo videos"
              title="Open studio demo videos"
              className="flex h-8 w-8 shrink-0 items-center justify-center border border-slate-300 bg-white text-xs font-black text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              ?
            </button>

            <div
              className={`${toolbarCanvasWrapperClass} hidden shrink-0 md:flex`}
            >
              <span className="text-[9px] font-black uppercase text-black">
                Canvas BG:
              </span>
              <select
                value={workspaceBgColor}
                onChange={(e) => setWorkspaceBgColor(e.target.value)}
                className={toolbarSelectClass}
                style={{
                  color: "#083344",
                  fontWeight: "bold",
                  backgroundColor: "#67e8f9",
                  minWidth: "0",
                  width: "100%",
                }}
              >
                <option
                  value="white"
                  className="font-bold text-cyan-950 bg-cyan-200"
                >
                  White
                </option>
                <option
                  value="amber"
                  className="font-bold text-cyan-950 bg-cyan-200"
                >
                  Amber
                </option>
                <option
                  value="slate"
                  className="font-bold text-cyan-950 bg-cyan-200"
                >
                  Slate
                </option>
                <option
                  value="gray"
                  className="font-bold text-cyan-950 bg-cyan-200"
                >
                  Gray
                </option>
                <option
                  value="blue"
                  className="font-bold text-cyan-950 bg-cyan-200"
                >
                  Blue
                </option>
              </select>
            </div>

            <div className="relative flex shrink-0 items-center justify-end gap-1">
              <div className="flex items-center overflow-hidden rounded-xl border-2 border-slate-300 bg-white shadow-sm md:flex">
                <select
                  value={tryOnMode}
                  onChange={(e) => {
                    tryOnModePickedRef.current = true;
                    setTryOnMode(
                      e.target.value as "garment" | "necklace" | "earrings",
                    );
                  }}
                  className="rounded-xl bg-white px-[clamp(0.3rem,0.6vw,0.5rem)] py-[clamp(0.2rem,0.4vw,0.375rem)] text-[length:clamp(0.5rem,0.75vw,0.6rem)] font-black uppercase text-slate-700 outline-none"
                >
                  <option value="garment">Garment</option>
                  <option value="necklace">Necklace</option>
                  <option value="earrings">Earrings</option>
                </select>
              </div>

              {showTryOn || showPartPainter ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowTryOn(false);
                    setShowPartPainter(false);
                    setRenderedWorkspaceImg(null);
                  }}
                  className={`${toolbarButtonInteractiveClass} inline-flex min-w-0 max-w-[7.25rem] gap-1 sm:max-w-none sm:gap-1.5`}
                  style={{
                    backgroundColor: "#fde68a",
                    borderColor: "#f59e0b",
                    color: "#000000",
                  }}
                >
                  <span className="truncate sm:hidden">Close</span>
                  <span className="hidden sm:inline">✕ Close Try-On View</span>
                </button>
              ) : (
                // Native select so the option list is the OS dropdown and can't be
                // clipped by the toolbar's overflow. Its value stays "" (the
                // placeholder), so picking the same option again still fires onChange.
                <select
                  value=""
                  aria-label="Test try-on"
                  onChange={async (e) => {
                    const source = e.target.value as "webcam" | "photo" | "";
                    if (!source) return;
                    setTryOnSource(source);
                    setGarmentPartMask(null);
                    let readyAsset: string | null = null;
                    for (
                      let attempt = 0;
                      attempt < 3 && !readyAsset;
                      attempt++
                    ) {
                      readyAsset = await syncWorkspaceToTryOn();
                      if (!readyAsset) {
                        await new Promise<void>((r) =>
                          requestAnimationFrame(() => r()),
                        );
                      }
                    }
                    if (
                      !readyAsset &&
                      selectedShape?.img &&
                      (!selectedImage || selectedShape.img !== selectedImage)
                    ) {
                      readyAsset = selectedShape.img;
                    }
                    if (!readyAsset) {
                      alert(
                        "No modified image available for try-on. Edit/select an image first.",
                      );
                      return;
                    }
                    // (Not picked by hand: garment, necklace or earrings, from what the design is)
                    let mode = tryOnMode;
                    if (!tryOnModePickedRef.current) {
                      // (What the Source window found the pictures on the workspace to be, if all the same)
                      const known = new Set(workspaceShapes.map((shape) => shape.wearable));
                      const knownAs = known.size === 1 ? [...known][0] : undefined;
                      mode = await guessWearable(readyAsset, knownAs).catch(() => tryOnMode);
                      setTryOnMode(mode);
                    }
                    setRenderedWorkspaceImg(readyAsset);
                    // Jewellery needs no garment parts marked: straight to the try-on
                    if (mode === "garment") setShowPartPainter(true);
                    else setShowTryOn(true);
                  }}
                  className={`${toolbarButtonInteractiveClass} min-w-0 max-w-[7.25rem] cursor-pointer font-black outline-none sm:max-w-none`}
                  style={{
                    backgroundColor: "#fef08a",
                    borderColor: "#eab308",
                    color: "#000000",
                  }}
                >
                  <option value="" disabled hidden>
                    ✨ Test Try-On
                  </option>
                  <option value="webcam">🎥 Test on Live Webcam</option>
                  <option value="photo">🖼️ Test on Photo</option>
                </select>
              )}

              <div
                className="relative z-[270] md:hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowTopPanelMenu((prev) => !prev);
                  }}
                  className="flex h-8 min-w-[4.75rem] items-center justify-center rounded-md border border-[#c46a92] bg-[#ffe4ef] px-2 text-[10px] font-semibold text-[#6f2d4f] shadow-[inset_0_1px_0_rgba(255,255,255,0.88),0_4px_10px_rgba(236,72,153,0.18)] transition-colors hover:bg-[#ffd8e8] active:bg-[#ffcddd]"
                  aria-expanded={showTopPanelMenu}
                  aria-controls="studio-top-panel-menu"
                  aria-label="Open more actions"
                >
                  More
                </button>
                {showTopPanelMenu && (
                  <div
                    id="studio-top-panel-menu"
                    className="fixed right-3 top-[4.6rem] z-[500] w-[12.5rem] rounded-2xl border border-slate-300 bg-[#fffdfa] p-2.5 shadow-[0_20px_40px_rgba(15,23,42,0.22)]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="mb-2 border-b border-slate-200 px-1 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                      More Actions
                    </div>
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          undo();
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonBaseClass} min-w-0 w-full`}
                        style={{
                          backgroundColor: "#93c5fd",
                          borderColor: "#3b82f6",
                          color: "#000000",
                        }}
                      >
                        Undo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm("Reset?")) {
                            saveForUndo();
                            setWorkspaceShapes([]);
                            setStrokes([]);
                          }
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonBaseClass} min-w-0 w-full`}
                        style={{
                          backgroundColor: "#86efac",
                          borderColor: "#22c55e",
                          color: "#000000",
                        }}
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setGlobalShowDots(!globalShowDots);
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonInteractiveClass} min-w-0 w-full`}
                        style={
                          globalShowDots
                            ? {
                                backgroundColor: "#fca5a5",
                                borderColor: "#ef4444",
                                color: "#000000",
                              }
                            : {
                                backgroundColor: "#fecaca",
                                borderColor: "#f87171",
                                color: "#000000",
                              }
                        }
                      >
                        Dots
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsLocked(!isLocked);
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonInteractiveClass} min-w-0 w-full`}
                        style={
                          isLocked
                            ? {
                                backgroundColor: "#fdba74",
                                borderColor: "#f97316",
                                color: "#000000",
                              }
                            : {
                                backgroundColor: "#fed7aa",
                                borderColor: "#fb923c",
                                color: "#000000",
                              }
                        }
                      >
                        Lock
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMannequinModal(true);
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonBaseClass} min-w-0 w-full gap-1`}
                        style={{
                          backgroundColor: "#f9a8d4",
                          borderColor: "#ec4899",
                          color: "#000000",
                        }}
                      >
                        Dress Form
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          renderSketchFromWorkspace("selected");
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonBaseClass} min-w-0 w-full`}
                        style={{
                          backgroundColor: "#fcd34d",
                          borderColor: "#fbbf24",
                          color: "#000000",
                        }}
                      >
                        Refine Image
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          renderSketchFromWorkspace("selected", "jewelry");
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonBaseClass} min-w-0 w-full`}
                        style={{
                          backgroundColor: "#fde68a",
                          borderColor: "#d97706",
                          color: "#000000",
                        }}
                      >
                        Refine Jewellery
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleDownload("png");
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonBaseClass} min-w-0 w-full`}
                        style={{
                          backgroundColor: "#c4b5fd",
                          borderColor: "#8b5cf6",
                          color: "#000000",
                        }}
                      >
                        Download
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSubmissionModal(true);
                          setShowTopPanelMenu(false);
                        }}
                        className={`${toolbarButtonBaseClass} min-w-0 w-full`}
                        style={{
                          backgroundColor: "#bbf7d0",
                          borderColor: "#16a34a",
                          color: "#000000",
                        }}
                      >
                        Submit Design
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                id="undo-btn"
                onClick={undo}
                className={`${toolbarButtonBaseClass} hidden md:flex`}
                style={{
                  backgroundColor: "#93c5fd",
                  borderColor: "#3b82f6",
                  color: "#000000",
                }}
              >
                Undo
              </button>

              <button
                id="reset-btn"
                onClick={() => {
                  if (confirm("Reset?")) {
                    saveForUndo();
                    setWorkspaceShapes([]);
                    setStrokes([]);
                  }
                }}
                className={`${toolbarButtonBaseClass} hidden md:flex`}
                style={{
                  backgroundColor: "#86efac",
                  borderColor: "#22c55e",
                  color: "#000000",
                }}
              >
                Reset
              </button>

              <button
                id="dots-btn"
                onClick={() => setGlobalShowDots(!globalShowDots)}
                className={`${toolbarButtonInteractiveClass} gap-2 hidden md:flex`}
                style={
                  globalShowDots
                    ? {
                        backgroundColor: "#fca5a5",
                        borderColor: "#ef4444",
                        color: "#000000",
                      }
                    : {
                        backgroundColor: "#fecaca",
                        borderColor: "#f87171",
                        color: "#000000",
                      }
                }
              >
                Dots
              </button>

              <button
                id="lock-btn"
                onClick={() => setIsLocked(!isLocked)}
                className={`${toolbarButtonInteractiveClass} gap-2 hidden md:flex`}
                style={
                  isLocked
                    ? {
                        backgroundColor: "#fdba74",
                        borderColor: "#f97316",
                        color: "#000000",
                      }
                    : {
                        backgroundColor: "#fed7aa",
                        borderColor: "#fb923c",
                        color: "#000000",
                      }
                }
              >
                Lock
              </button>

              <button
                id="dress-form-btn"
                onClick={() => setShowMannequinModal(true)}
                className={`${toolbarButtonBaseClass} hover:shadow-lg gap-1 hidden md:flex`}
                style={{
                  backgroundColor: "#f9a8d4",
                  borderColor: "#ec4899",
                  color: "#000000",
                }}
              >
                <svg
                  className="w-3 h-3 text-black"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M12 2C10.9 2 10 2.9 10 4s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 18h-3v-6h-2v6H9v-6H7v6H4v-8c0-1.1.9-2 2-2h12c1.1 0 2 .9 2 2v8z" />
                </svg>
                <span className="hidden sm:inline">Dress Form</span>
              </button>

              {/* Refine: a sketch into a finished garment, or into polished jewellery */}
              <select
                id="refine-menu"
                value=""
                aria-label="Refine"
                onChange={(e) => {
                  const choice = e.target.value;
                  if (choice === "image") renderSketchFromWorkspace("selected");
                  else if (choice === "jewelry") renderSketchFromWorkspace("selected", "jewelry");
                }}
                className={`${toolbarButtonInteractiveClass} hidden md:block cursor-pointer font-black outline-none`}
                style={{
                  backgroundColor: "#fcd34d",
                  borderColor: "#fbbf24",
                  color: "#000000",
                }}
              >
                <option value="" disabled hidden>
                  Refine
                </option>
                <option value="image">Refine Image</option>
                <option value="jewelry">Refine Jewellery</option>
              </select>

              {/* Save: download the design, or submit it for the community gallery */}
              <select
                id="save-menu"
                value=""
                aria-label="Save"
                onChange={(e) => {
                  const choice = e.target.value;
                  if (choice === "download") handleDownload("png");
                  else if (choice === "submit") setShowSubmissionModal(true);
                }}
                className={`${toolbarButtonInteractiveClass} hidden md:block cursor-pointer font-black outline-none`}
                style={{
                  backgroundColor: "#c4b5fd",
                  borderColor: "#8b5cf6",
                  color: "#000000",
                }}
                title="Download the design, or submit it for review: approved designs are shown in the community gallery"
              >
                <option value="" disabled hidden>
                  Save
                </option>
                <option value="download">Download</option>
                <option value="submit">Submit Design</option>
              </select>
            </div>
          </div>
        </div>

        {isHelpVideoOpen && (
          <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-950/80 p-6 backdrop-blur-sm">
            <div className="relative w-full max-w-5xl rounded-[2rem] border border-slate-200 bg-white p-4 shadow-[0_30px_80px_rgba(15,23,42,0.35)]">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="text-sm font-black uppercase tracking-[0.2em] text-yellow-600">
                  Studio Demo
                </p>
                <button
                  type="button"
                  onClick={closeHelpVideos}
                  className="rounded-full border border-slate-300 bg-slate-100 px-3 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-slate-700 transition-colors hover:bg-slate-200"
                >
                  Close
                </button>
              </div>
              <video
                className="w-full rounded-[1.25rem]"
                controls
                autoPlay
                muted
                playsInline
                preload="metadata"
                onEnded={playNextHelpVideo}
                key={`studio-help-${helpVideoSources[activeHelpVideoIndex]}`}
              >
                <source
                  src={helpVideoSources[activeHelpVideoIndex]}
                  type="video/mp4"
                />
              </video>
            </div>
          </div>
        )}
      </header>
      <div className="flex-1 flex overflow-hidden relative">
        {/* (min-w-0: as wide as the space it's given, not its contents, so a workspace wider than the screen
            scrolls across inside it instead of being cut off) */}
        <main className="flex-1 min-w-0 bg-[#F9F9FB] relative overflow-visible">
          {ghostCursor.active && (
            <div
              className="fixed z-[1000] transition-all duration-700 ease-in-out flex flex-col items-center"
              style={{
                left: ghostCursor.x - ghostCursorHotspot.x,
                top: ghostCursor.y - ghostCursorHotspot.y,
              }}
            >
              <div
                className={`w-8 h-8 rounded-full border-4 border-yellow-400 bg-yellow-400/30 transition-transform ${ghostCursor.clicking ? "scale-75" : "scale-100"}`}
              />
              {tutorialStep !== null && (
                <div className="mt-2 bg-slate-900 text-white text-[10px] font-bold px-3 py-1 rounded-lg shadow-xl">
                  {playbackTutorialSteps[tutorialStep]?.text}
                </div>
              )}
              {isTutorialPlaying && (
                <button
                  type="button"
                  onClick={stopHelpPlayback}
                  className="mt-2 pointer-events-auto rounded-full border border-red-300 bg-red-100 px-3 py-1 text-[10px] font-black uppercase text-red-800 shadow-lg hover:bg-red-200"
                >
                  Stop Help
                </button>
              )}
            </div>
          )}
          {/* Hourglass while the fabric under the cursor is found (Replace Fabric Here) */}
          {isFindingFabric && (
            <div className="pointer-events-none fixed inset-0 z-[300]">
              <ProcessingHourglass message="Finding the fabric where you clicked…" dim={false} />
            </div>
          )}
          {colorSwap && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onClick={() => setColorSwap(null)}>
              <div role="dialog" aria-modal="true" aria-label="Replace color" className="w-full max-w-sm rounded-2xl bg-white p-5 text-sm text-slate-800 shadow-2xl" onClick={(event) => event.stopPropagation()}>
                <h3 className="mb-3 text-base font-bold">{colorSwap.gap ? "Fill gaps" : "Replace color"}</h3>
                {colorSwap.gap && (
                  <div className="mb-4 space-y-2">
                    <p className="text-xs text-slate-600">You clicked a see-through spot. Gaps in the shape are filled; nothing else changes.</p>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="gap-which" checked={!colorSwap.gap.all} onChange={() => setColorSwap({ ...colorSwap, gap: { ...colorSwap.gap!, all: false } })} />
                      <span>Just the gap I clicked</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="gap-which" checked={colorSwap.gap.all} onChange={() => setColorSwap({ ...colorSwap, gap: { ...colorSwap.gap!, all: true } })} />
                      <span>Every gap in this shape</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={colorSwap.gap.blend} onChange={(event) => setColorSwap({ ...colorSwap, gap: { ...colorSwap.gap!, blend: event.target.checked } })} />
                      <span>Blend in the colors around it</span>
                    </label>
                  </div>
                )}
                {(!colorSwap.gap || !colorSwap.gap.blend) && (<>
                <div className="mb-4 flex items-center gap-3">
                  {!colorSwap.gap && (<>
                  <label className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-600">From</span>
                      <input type="color" value={colorSwap.picked} onChange={(event) => setColorSwap({ ...colorSwap, picked: event.target.value })}
                        className="h-8 w-12 cursor-pointer rounded border border-slate-300" aria-label="Color to replace" />
                  </label>
                  <span aria-hidden>→</span>
                  </>)}
                  <label className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-600">To</span>
                    <input type="color" value={colorSwap.target} onChange={(event) => setColorSwap({ ...colorSwap, target: event.target.value })}
                      className="h-8 w-12 cursor-pointer rounded border border-slate-300" aria-label="New color" />
                  </label>
                </div>
                <p className="mb-2 text-xs font-semibold text-slate-600">{colorSwap.gap ? "Metallics" : "Change metal to (click on the metal; its shine and shadows carry over)"}</p>
                <div className="mb-4 flex flex-wrap gap-2">
                  {METALLIC_COLORS.map(({ name, hex }) => (
                    <button key={name} type="button" title={name} aria-label={name} onClick={() => setColorSwap(colorSwap.gap ? { ...colorSwap, target: hex } : { ...colorSwap, target: hex, shades: true })}
                      className={`flex items-center gap-1 rounded-full border px-2 py-1 text-xs ${colorSwap.target.toLowerCase() === hex ? "border-slate-900 ring-2 ring-amber-400" : "border-slate-300"}`}>
                      <span aria-hidden className="inline-block h-4 w-4 rounded-full" style={{ background: `linear-gradient(135deg, ${hex}, #ffffff 45%, ${hex} 70%, #555555)` }} />
                      {name}
                    </button>
                  ))}
                </div>
                </>)}
                {!colorSwap.gap && (
                <label className="mb-2 flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={colorSwap.onlyPart} onChange={(event) => setColorSwap({ ...colorSwap, onlyPart: event.target.checked })} />
                  <span>Only the part I clicked (stops at edges, so stones and other parts keep their color)</span>
                </label>
                )}
                {!colorSwap.gap && (
                <label className="mb-4 flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={colorSwap.shades} onChange={(event) => setColorSwap({ ...colorSwap, shades: event.target.checked })} />
                  <span>Also replace all similar colors, each shade to the same shade of the new color (dark green to dark blue, light green to light blue)</span>
                </label>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setColorSwap(null)} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold">Cancel</button>
                  <button type="button" onClick={() => {
                    const target = colorHexToRgb(colorSwap.target), from = colorHexToRgb(colorSwap.picked);
                    if (colorSwap.gap) {
                      void replaceColorInShape(colorSwap.shapeId, colorSwap.x, colorSwap.y, undefined, false, undefined,
                        { all: colorSwap.gap.all, colour: colorSwap.gap.blend ? null : target });
                    } else if (target && from) void replaceColorInShape(colorSwap.shapeId, colorSwap.x, colorSwap.y, target, colorSwap.shades, from, undefined, colorSwap.onlyPart);
                    setColorSwap(null);
                  }} className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-amber-200">{colorSwap.gap ? "Fill" : "Replace"}</button>
                </div>
              </div>
            </div>
          )}
          {contextMenu && (
            <div
              className="fixed z-[300] bg-white border border-slate-200 shadow-2xl rounded-2xl overflow-hidden py-1 min-w-[140px]"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onClick={(e) => e.stopPropagation()}
            >
              <>
                {contextMenu.type === "selection" && (
                  <>
                    <button
                      onClick={() => {
                        if (tutorialRecording)
                          recordTutorialStep({
                            type: "click",
                            targetId: "group-dots",
                            label: "Group Dots",
                          });
                        groupDotsFromSelection();
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-emerald-50 text-[9px] font-black uppercase border-b border-slate-100 text-emerald-700"
                    >
                      Group Dots
                    </button>
                    <button
                      onClick={() => {
                        if (tutorialRecording)
                          recordTutorialStep({
                            type: "click",
                            targetId: "ungroup-dots",
                            label: "Ungroup Dots",
                          });
                        ungroupDotsFromSelection();
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-slate-50 text-[9px] font-black uppercase border-b border-slate-100 text-slate-700"
                    >
                      Ungroup Dots
                    </button>
                    <button
                      onClick={() => {
                        if (tutorialRecording)
                          recordTutorialStep({
                            type: "click",
                            targetId: "group-items",
                            label: "Group Items",
                          });
                        createGroupFromSelection();
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-amber-50 text-[9px] font-black uppercase border-b border-slate-100 text-amber-600"
                    >
                      🔗 Group Items
                    </button>
                    <button
                      onClick={() => {
                        if (tutorialRecording)
                          recordTutorialStep({
                            type: "click",
                            targetId: "ungroup-items",
                            label: "Ungroup Items",
                          });
                        ungroupItemsFromSelection();
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-orange-50 text-[9px] font-black uppercase border-b border-slate-100 text-orange-600"
                    >
                      🔓 Ungroup Items
                    </button>
                    <button
                      onClick={() => {
                        if (tutorialRecording)
                          recordTutorialStep({
                            type: "click",
                            targetId: "copy-area",
                            label: "Copy Area",
                          });
                        copyFromSelection();
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-blue-50 text-[9px] font-black uppercase border-b border-slate-100 text-blue-600"
                    >
                      📋 Copy Area
                    </button>
                    <button
                      onClick={() => {
                        if (tutorialRecording)
                          recordTutorialStep({
                            type: "click",
                            targetId: "extract-image",
                            label: "Extract Image",
                          });
                        extractSelection(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-green-50 text-[9px] font-black uppercase border-b border-slate-100 text-green-600"
                    >
                      ✂️ Extract Image
                    </button>
                    {clipboard &&
                      (clipboard.shapes.length > 0 ||
                        clipboard.strokes.length > 0) && (
                        <button
                          onClick={pasteFromSelection}
                          className="w-full text-left px-4 py-2 hover:bg-green-50 text-[9px] font-black uppercase border-b border-slate-100 text-green-600"
                        >
                          📌 Paste
                        </button>
                      )}
                  </>
                )}

                {(contextMenu.type === "shape" ||
                  contextMenu.type === "stroke") && (
                  <>
                    <button
                      onClick={() => {
                        const targetId = contextMenu.id;
                        const targetType: "shape" | "stroke" =
                          contextMenu.type === "stroke" ? "stroke" : "shape";
                        bringToFront(targetId, targetType);
                      }}
                      className="w-full text-left px-4 py-2 text-[9px] font-black uppercase border-b border-slate-100 hover:bg-slate-50"
                    >
                      Bring to Front
                    </button>
                    <button
                      onClick={() => {
                        const targetId = contextMenu.id;
                        const targetType: "shape" | "stroke" =
                          contextMenu.type === "stroke" ? "stroke" : "shape";
                        sendToBack(targetId, targetType);
                      }}
                      className="w-full text-left px-4 py-2 text-[9px] font-black uppercase border-b border-slate-100 hover:bg-slate-50"
                    >
                      Send to Back
                    </button>
                    {contextMenu.type === "shape" &&
                      !workspaceShapes.find((s) => s.id === contextMenu.id)
                        ?.isMannequin && (
                        <button
                          id="drape-menu-btn"
                          onClick={() => openDrapeModal(contextMenu.id)}
                          className="w-full text-left px-4 py-2 hover:bg-yellow-50 text-[9px] font-black uppercase border-b border-slate-100 text-yellow-600"
                        >
                          🎀 Drape to Mannequin
                        </button>
                      )}
                    {contextMenu.type === "shape" && (
                      <button
                        id="pick-replace-btn"
                        onClick={() => {
                          replaceColorInShape(
                            contextMenu.id,
                            contextMenu.clickX,
                            contextMenu.clickY,
                          );
                          setContextMenu(null);
                        }}
                        className="w-full text-left px-4 py-2 hover:bg-yellow-50 text-[9px] font-black uppercase border-b border-slate-100 text-yellow-600"
                      >
                        🎨 Pick & Replace Color
                      </button>
                    )}
                    {contextMenu.type === "shape" &&
                      workspaceShapes.find((s) => s.id === contextMenu.id)
                        ?.groupId && (
                        <button
                          onClick={() => toggleGroupStrokes(contextMenu.id)}
                          className="w-full text-left px-4 py-2 hover:bg-slate-50 text-[9px] font-black uppercase border-b border-slate-100 text-slate-600"
                        >
                          👁️ Toggle Strokes
                        </button>
                      )}
                  </>
                )}

                {(contextMenu.type === "selection" ||
                  contextMenu.type === "shape" ||
                  contextMenu.type === "stroke") && (
                  <button
                    onClick={() => {
                      if (contextMenu.type === "selection") {
                        copyFabricDebugFromSelection();
                      } else if (contextMenu.type === "shape") {
                        copyFabricDebugFromSelection({
                          type: "shape",
                          id: contextMenu.id,
                        });
                      } else if (contextMenu.type === "stroke") {
                        copyFabricDebugFromSelection({
                          type: "stroke",
                          id: contextMenu.id,
                        });
                      }
                    }}
                    disabled={!isLocked}
                    className="w-full text-left px-4 py-2 hover:bg-indigo-50 text-[9px] font-black uppercase border-b border-slate-100 text-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white"
                    title={!isLocked ? "Lock to enable" : "Copy fabric"}
                  >
                    🧪 Copy Fabric
                  </button>
                )}

                {(contextMenu.type === "selection" ||
                  contextMenu.type === "shape" ||
                  contextMenu.type === "stroke") &&
                  !isLocked && (
                    <div className="px-4 py-2 border-b border-slate-100 bg-amber-50/80">
                      <p className="text-[9px] font-black uppercase text-amber-700">
                        Lock to enable fabric copy
                      </p>
                      <button
                        onClick={() => setIsLocked(true)}
                        className="mt-1 text-[9px] font-black uppercase text-amber-800 underline"
                      >
                        Lock now
                      </button>
                    </div>
                  )}

                {(contextMenu.type === "selection" ||
                  contextMenu.type === "shape" ||
                  contextMenu.type === "stroke") && (
                  <button
                    onClick={() => {
                      if (contextMenu.type === "selection") {
                        pasteFabricToSelection();
                      } else if (contextMenu.type === "shape") {
                        // (On a picture: just the piece of fabric where it was right-clicked)
                        pasteFabricToSelection({
                          type: "shape",
                          id: contextMenu.id,
                          point:
                            contextMenu.clickX !== undefined && contextMenu.clickY !== undefined
                              ? { x: contextMenu.clickX, y: contextMenu.clickY }
                              : undefined,
                        });
                      } else {
                        pasteFabricToSelection({
                          type: "stroke",
                          id: contextMenu.id,
                        });
                      }
                    }}
                    title={
                      contextMenu.type === "shape"
                        ? "Replace the fabric where you right-clicked with the copied fabric"
                        : undefined
                    }
                    className="w-full text-left px-4 py-2 hover:bg-cyan-50 text-[9px] font-black uppercase border-b border-slate-100 text-cyan-700"
                  >
                    {contextMenu.type === "shape" ? "🧵 Replace Fabric Here" : "🧵 Paste Fabric"}
                  </button>
                )}

                {(contextMenu.type === "shape" ||
                  contextMenu.type === "stroke") && (
                  <button
                    onClick={() => {
                      saveForUndo();
                      if (contextMenu.type === "shape")
                        setWorkspaceShapes((prev) =>
                          prev.filter((s) => s.id !== contextMenu.id),
                        );
                      else
                        setStrokes((prev) =>
                          prev.filter((s) => s.id !== contextMenu.id),
                        );
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-4 py-2 text-red-500 hover:bg-red-50 text-[9px] font-black uppercase"
                  >
                    Delete Item
                  </button>
                )}
              </>
            </div>
          )}
          <div className="absolute left-2 top-1/2 z-50 flex -translate-y-1/2 touch-auto flex-col gap-2 rounded-[2rem] border border-slate-300/80 bg-[radial-gradient(circle_at_top,rgba(255,247,214,0.76),transparent_28%),linear-gradient(180deg,rgba(255,255,255,0.97)_0%,rgba(241,245,249,0.98)_50%,rgba(203,213,225,0.97)_100%)] p-2 font-bold text-black shadow-[inset_0_1px_0_rgba(255,255,255,0.98),inset_0_-1px_0_rgba(148,163,184,0.2),0_18px_36px_rgba(15,23,42,0.18),0_6px_12px_rgba(15,23,42,0.08)] backdrop-blur-md">
            {(
              [
                "source",
                "cursor",
                "scissor",
                "pen",
                "ghost",
                "shapes",
                "fill",
                "erase",
              ] as const
            ).map((t) => (
              <button
                key={t}
                id={t === "shapes" ? "shapes-btn" : `${t}-tool`}
                onClick={() => {
                  if (t === "source") {
                    const isMobileViewport =
                      typeof window !== "undefined" &&
                      window.innerWidth < MOBILE_BREAKPOINT;
                    setShowSourceWindow((prev) => {
                      const next = !prev;
                      if (isMobileViewport) {
                        setIsSidebarOpen(next);
                      }
                      return next;
                    });
                  } else if (t === "shapes") {
                    setShowShapesModal(true);
                  } else {
                    setActiveTool(t as any);
                    // (The eraser's sizes are in the settings panel: shown with it)
                    if (t === "erase") setShowColorPanel(true);
                    if (tutorialRecording) {
                      recordTutorialStepOnce({
                        type: "tool-select",
                        targetId: `${t}-tool`,
                        label: `Select ${t} tool`,
                      });
                    }
                  }
                }}
                className={`${leftToolButtonBaseClass} touch-manipulation`}
                style={
                  t === "source"
                    ? showSourceWindow
                      ? leftToolColorMap.source.active
                      : leftToolColorMap.source.idle
                    : activeTool === t
                      ? leftToolColorMap[t].active
                      : leftToolColorMap[t].idle
                }
              >
                <span className="text-xs font-black uppercase text-black">
                  {t === "ghost"
                    ? "👻"
                    : t === "scissor"
                      ? "✂️"
                      : t.charAt(0).toUpperCase()}
                </span>
                <span
                  className="absolute left-full ml-2 px-2 py-1 text-black text-xs font-black uppercase rounded shadow-md whitespace-nowrap hidden group-hover:inline-block z-50 pointer-events-none"
                  style={
                    t === "source"
                      ? leftToolColorMap.source.idle
                      : leftToolColorMap[t].idle
                  }
                >
                  {t}
                </span>
              </button>
            ))}
            <div className="relative mt-2">
              <button
                ref={colorSwatchRef}
                id="color-swatch"
                onClick={() => setShowColorPanel((v) => !v)}
                title="Choose color and transparency"
                style={{ backgroundColor: activeColor }}
                className="w-8 h-8 rounded-lg border border-slate-200 shadow-sm"
              />
              {showColorPanel && (
                <div
                  ref={colorPanelRef}
                  className="fixed left-14 top-1/2 z-50 w-[calc(100vw-4.5rem)] max-w-[16rem] -translate-y-1/2 overflow-y-auto rounded-[1.35rem] border border-slate-300/80 bg-[radial-gradient(circle_at_top,rgba(255,247,214,0.86),transparent_28%),linear-gradient(180deg,rgba(255,255,255,0.98)_0%,rgba(241,245,249,0.97)_52%,rgba(226,232,240,0.98)_100%)] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_22px_42px_rgba(15,23,42,0.2),0_8px_18px_rgba(15,23,42,0.08)] backdrop-blur-md sm:w-56 max-h-[75vh] sm:max-h-[85vh]"
                >
                  <div className="flex flex-col gap-3">
                    <div>
                      <label className="text-[10px] font-black uppercase text-slate-600 mb-1 block">
                        Color Picker
                      </label>
                      <input
                        id="color-picker"
                        type="color"
                        value={activeColor}
                        onChange={(e) => setActiveColor(e.target.value)}
                        className="w-full h-10 p-0 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] font-black uppercase text-slate-600 block mb-1">
                        Metallic
                      </label>
                      <div className="flex gap-2 flex-wrap">
                        <button
                          onClick={() => setActiveColor("#FFC125")}
                          className="w-6 h-6 rounded-full border border-yellow-300 ring-1 ring-yellow-500/50 shadow-sm hover:scale-125 transition-all duration-300"
                          style={{
                            background:
                              "conic-gradient(from 45deg, #FFDF00, #FFC125, #DAA520, #FFD700, #FFDF00)",
                          }}
                          title="22K Gold"
                        />
                        <button
                          onClick={() => setActiveColor("#E5E4E2")}
                          className="w-6 h-6 rounded-full border border-slate-200 ring-1 ring-slate-400/50 shadow-sm hover:scale-125 transition-all duration-300"
                          style={{
                            background:
                              "conic-gradient(from 225deg, #E5E4E2, #FFFFFF, #E5E4E2, #C0C0C0, #E5E4E2)",
                          }}
                          title="Platinum"
                        />
                        <button
                          onClick={() => setActiveColor("#C0C0C0")}
                          className="w-6 h-6 rounded-full border border-slate-300 shadow-sm hover:scale-125 transition-all duration-300"
                          style={{
                            background:
                              "linear-gradient(135deg, #E0E0E0, #C0C0C0)",
                          }}
                          title="Silver"
                        />
                        <button
                          onClick={() => setActiveColor("#B87333")}
                          className="w-6 h-6 rounded-full border border-orange-200 ring-1 ring-orange-400/50 shadow-sm hover:scale-125 transition-all duration-300"
                          style={{
                            background:
                              "conic-gradient(from 90deg, #D2691E, #B87333, #CD7F32, #B87333)",
                          }}
                          title="Copper"
                        />
                        <button
                          onClick={() => setActiveColor("#B76E79")}
                          className="w-6 h-6 rounded-full border border-rose-200 ring-1 ring-rose-400/50 shadow-sm hover:scale-125 transition-all duration-300"
                          style={{
                            background:
                              "conic-gradient(from 135deg, #FFC0CB, #B76E79, #E6C4C8, #B76E79)",
                          }}
                          title="Rose Gold"
                        />
                      </div>
                    </div>

                    <div className="relative">
                      <label className="text-[10px] font-black uppercase text-slate-700">
                        Cloth Type
                      </label>
                      <div
                        className="w-full mt-1 p-2 border rounded text-sm cursor-pointer flex items-center justify-between bg-white"
                        onClick={() => {
                          if (!showFabricDropdown) {
                            setIsFabricLoading(true);
                            setTimeout(() => {
                              setShowFabricDropdown(true);
                              setIsFabricLoading(false);
                            }, 50);
                          } else {
                            setShowFabricDropdown(false);
                          }
                        }}
                      >
                        <div className="flex items-center gap-2">
                          {selectedClothType !== "solid" &&
                          getFabricImagePath(selectedClothType) ? (
                            <img
                              src={getFabricImagePath(selectedClothType)!}
                              alt={selectedClothType}
                              className="w-6 h-6 rounded object-cover"
                            />
                          ) : selectedClothType !== "solid" ? (
                            <div
                              className="w-6 h-6 rounded"
                              style={{
                                backgroundImage: `url(${generateTextureDataUrl(activeColor, normalizeFabric(selectedClothType), 64)})`,
                              }}
                            />
                          ) : (
                            <div
                              className="w-6 h-6 rounded"
                              style={{ backgroundColor: activeColor }}
                            />
                          )}
                          <span>
                            {fabricOptions.find(
                              (o) => o.value === selectedClothType,
                            )?.label || "Solid"}
                          </span>
                        </div>
                        {isFabricLoading ? (
                          <span className="text-xs animate-spin">⏳</span>
                        ) : (
                          <span className="text-xs">▼</span>
                        )}
                      </div>

                      {showFabricDropdown && (
                        <div className="relative z-50 w-full mt-1 bg-white border rounded shadow-inner max-h-48 overflow-y-auto">
                          {fabricOptions.map((option) => (
                            <div
                              key={option.value}
                              className={`p-2 flex items-center gap-2 cursor-pointer hover:bg-slate-100 ${selectedClothType === option.value ? "bg-slate-50" : ""}`}
                              onClick={() => {
                                setSelectedClothType(option.value);
                                setShowFabricDropdown(false);
                              }}
                            >
                              {option.value !== "solid" &&
                              getFabricImagePath(option.value) ? (
                                <img
                                  src={getFabricImagePath(option.value)!}
                                  alt={option.label}
                                  className="w-6 h-6 rounded object-cover"
                                />
                              ) : option.value !== "solid" ? (
                                <div
                                  className="w-6 h-6 rounded"
                                  style={{
                                    backgroundImage: `url(${generateTextureDataUrl(activeColor, normalizeFabric(option.value), 64)})`,
                                  }}
                                />
                              ) : (
                                <div
                                  className="w-6 h-6 rounded"
                                  style={{ backgroundColor: activeColor }}
                                />
                              )}
                              <span className="text-sm">{option.label}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="text-[10px] text-slate-400 mt-1">
                        Choose a fabric look to preview when filling shapes.
                      </div>
                    </div>

                    <hr className="border-slate-100" />

                    {activeTool === "erase" && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <label className="text-[10px] font-black uppercase text-slate-700">
                          Eraser Size
                        </label>
                        <div className="mt-2 flex gap-1.5">
                          {[
                            { label: "S", radius: 6 },
                            { label: "M", radius: 15 },
                            { label: "L", radius: 30 },
                            { label: "XL", radius: 55 },
                          ].map((size) => (
                            <button
                              key={size.label}
                              type="button"
                              onClick={() => setEraseRadius(size.radius)}
                              className={`flex-1 rounded-lg border py-1 text-[10px] font-black ${eraseRadius === size.radius ? "border-slate-700 bg-slate-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}
                            >
                              {size.label}
                            </button>
                          ))}
                        </div>
                        <div className="mt-3 flex items-center gap-2">
                          <input
                            type="range"
                            min={2}
                            max={80}
                            value={eraseRadius}
                            onChange={(e) => setEraseRadius(parseInt(e.target.value, 10))}
                            className="flex-1"
                            aria-label="Eraser size"
                          />
                          {/* The eraser as big as it is */}
                          <span
                            className="shrink-0 rounded-full border border-slate-500 bg-white"
                            style={{ width: Math.min(40, eraseRadius), height: Math.min(40, eraseRadius) }}
                          />
                          <span className="text-[10px] font-bold w-6 text-right">{eraseRadius}</span>
                        </div>
                      </div>
                    )}

                    {(activeTool === "pen" || activeTool === "ghost") && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <label className="text-[10px] font-black uppercase text-slate-700">
                          Pen Stroke Type
                        </label>
                        <div className="relative mt-2">
                          <div
                            className="w-full p-2 border rounded text-sm cursor-pointer flex items-center justify-between bg-white"
                            onClick={() =>
                              setShowPenStrokeDropdown((prev) => !prev)
                            }
                          >
                            <span>
                              {activePenStrokeType === "mesh"
                                ? "Mesh"
                                : "Solid"}
                            </span>
                            <span className="text-xs">▼</span>
                          </div>

                          {showPenStrokeDropdown && (
                            <div className="relative z-50 w-full mt-1 bg-white border rounded shadow-inner overflow-hidden">
                              {[
                                { value: "solid", label: "Solid" },
                                { value: "mesh", label: "Mesh" },
                              ].map((option) => (
                                <div
                                  key={option.value}
                                  className={`p-2 cursor-pointer hover:bg-slate-100 ${activePenStrokeType === option.value ? "bg-slate-50" : ""}`}
                                  onClick={() => {
                                    setActivePenStrokeType(
                                      option.value as "solid" | "mesh",
                                    );
                                    setShowPenStrokeDropdown(false);
                                  }}
                                >
                                  <span className="text-sm">
                                    {option.label}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {activePenStrokeType === "solid" ? (
                          <div>
                            <div className="mt-3 flex items-center gap-2">
                              <label className="text-[10px] font-black uppercase text-slate-600 w-20">
                                Lines
                              </label>
                              <input
                                type="range"
                                min={1}
                                max={6}
                                value={activePenLineCount}
                                onChange={(e) =>
                                  setActivePenLineCount(
                                    parseInt(e.target.value, 10),
                                  )
                                }
                                className="flex-1"
                              />
                              <span className="text-[10px] font-bold w-6 text-right">
                                {activePenLineCount}
                              </span>
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              <label className="text-[10px] font-black uppercase text-slate-600 w-20">
                                Spacing
                              </label>
                              <input
                                type="range"
                                min={4}
                                max={40}
                                value={activePenLineSpacing}
                                onChange={(e) =>
                                  setActivePenLineSpacing(
                                    parseInt(e.target.value, 10),
                                  )
                                }
                                className="flex-1"
                              />
                              <span className="text-[10px] font-bold w-6 text-right">
                                {activePenLineSpacing}
                              </span>
                            </div>
                          </div>
                        ) : activePenStrokeType === "mesh" ? (
                          <div>
                            <div className="mt-3 flex items-center gap-2">
                              <label className="text-[10px] font-black uppercase text-slate-600 w-20">
                                Horizontal
                              </label>
                              <input
                                type="range"
                                min={0}
                                max={12}
                                value={meshHorizontalLines}
                                onChange={(e) => {
                                  const horizontalLines = parseInt(
                                    e.target.value,
                                    10,
                                  );
                                  setMeshHorizontalLines(horizontalLines);
                                  applyMeshPatternToSelection({
                                    horizontalLines,
                                    verticalLines: meshVerticalLines,
                                  });
                                }}
                                className="flex-1"
                              />
                              <span className="text-[10px] font-bold w-6 text-right">
                                {meshHorizontalLines}
                              </span>
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              <label className="text-[10px] font-black uppercase text-slate-600 w-20">
                                Vertical
                              </label>
                              <input
                                type="range"
                                min={0}
                                max={12}
                                value={meshVerticalLines}
                                onChange={(e) => {
                                  const verticalLines = parseInt(
                                    e.target.value,
                                    10,
                                  );
                                  setMeshVerticalLines(verticalLines);
                                  applyMeshPatternToSelection({
                                    horizontalLines: meshHorizontalLines,
                                    verticalLines,
                                  });
                                }}
                                className="flex-1"
                              />
                              <span className="text-[10px] font-bold w-6 text-right">
                                {meshVerticalLines}
                              </span>
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              <label className="text-[10px] font-black uppercase text-slate-600 w-20">
                                Spacing
                              </label>
                              <input
                                type="range"
                                min={4}
                                max={40}
                                value={meshLineSpacing}
                                onChange={(e) =>
                                  setMeshLineSpacing(
                                    parseInt(e.target.value, 10),
                                  )
                                }
                                className="flex-1"
                              />
                              <span className="text-[10px] font-bold w-6 text-right">
                                {meshLineSpacing}
                              </span>
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              <label className="text-[10px] font-black uppercase text-slate-600 w-20">
                                Thickness
                              </label>
                              <input
                                type="range"
                                min={0.5}
                                max={8}
                                step={0.5}
                                value={meshLineWidth}
                                onChange={(e) => setMeshLineWidth(parseFloat(e.target.value))}
                                className="flex-1"
                              />
                              <span className="text-[10px] font-bold w-6 text-right">
                                {meshLineWidth}
                              </span>
                            </div>
                            <div className="mt-2 text-[10px] text-slate-500">
                              Draw pen strokes as mesh instead of a single line.
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <label className="text-[10px] font-black uppercase text-slate-600">
                        Pen Size
                      </label>
                      <input
                        id="pen-size"
                        type="range"
                        min={1}
                        max={50}
                        value={activePenSize}
                        onChange={(e) =>
                          setActivePenSize(parseInt(e.target.value, 10))
                        }
                        className="flex-1"
                      />
                      <span className="text-[10px] font-bold">
                        {activePenSize}px
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="text-[10px] font-black uppercase text-slate-600">
                        Fill Opacity
                      </label>
                      <input
                        id="fill-opacity"
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(activeFillOpacity * 100)}
                        onChange={(e) =>
                          setActiveFillOpacity(
                            parseInt(e.target.value, 10) / 100,
                          )
                        }
                        className="flex-1"
                      />
                      <span className="text-[10px] font-bold">
                        {Math.round(activeFillOpacity * 100)}%
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-black uppercase text-slate-700">
                          Keep original color
                        </span>
                        <span className="text-[10px] text-slate-400 leading-tight">
                          Preserve underlying image colors
                        </span>
                      </div>
                      <label
                        className={`relative inline-flex items-center cursor-pointer select-none`}
                      >
                        <input
                          id="keep-original-color"
                          type="checkbox"
                          checked={keepOriginalColor}
                          onChange={(e) =>
                            setKeepOriginalColor(e.target.checked)
                          }
                          className="sr-only"
                        />
                        <div
                          className={`${keepOriginalColor ? "bg-gradient-to-r from-yellow-500 to-amber-600" : "bg-slate-200"} w-12 h-6 rounded-full p-1 transition-colors`}
                        >
                          <div
                            className={`${keepOriginalColor ? "translate-x-6" : "translate-x-0"} w-4 h-4 bg-white rounded-full shadow transform transition-transform`}
                          />
                        </div>
                      </label>
                    </div>

                    <div>
                      <div className="flex justify-between items-center">
                        <label className="text-[10px] font-black uppercase text-slate-700">
                          Magic Erase Color
                        </label>
                        <span className="text-[10px] font-bold bg-slate-100 px-1.5 py-0.5 rounded">
                          {pickThreshold}%
                        </span>
                      </div>
                      <input
                        id="pick-threshold"
                        type="range"
                        min={0}
                        max={100}
                        value={pickThreshold}
                        onChange={(e) =>
                          setPickThreshold(parseInt(e.target.value, 10))
                        }
                        className="w-full mt-1.5"
                      />
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                          onClick={() => {
                            setPickColorMode(true);
                            setShowColorPanel(false);
                          }}
                          className="px-3 py-2 bg-gradient-to-r from-yellow-500 to-amber-600 text-white rounded-xl text-[10px] font-black uppercase shadow-md hover:shadow-lg"
                        >
                          Pick & Remove
                        </button>
                        <button
                          onClick={() => {
                            setPickColorMode(false);
                          }}
                          className="px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-[10px] font-black uppercase"
                        >
                          Cancel
                        </button>
                      </div>
                      {pickColorMode && (
                        <div className="text-[11px] mt-2 text-slate-500 leading-tight">
                          Click image on canvas to erase matching color.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          {showSourceWindow && (
            /* Sized to the browser window so everything fits without scrolling: it fills the space under
               the header, its width follows the window's, its buttons, text and thumbnails scale with the
               window's height, and the preview image takes whatever height is left. Only in very small
               windows, when even the smallest sizes don't fit, does a scroll bar appear. */
            <aside className="border-r border-slate-200 bg-white transition-all duration-300 shrink-0 flex min-h-0 h-full max-h-full flex-col overflow-y-auto overscroll-contain ml-20 w-[clamp(170px,22vw,320px)] max-w-[calc(100vw-6rem)]">
              <div className="p-[clamp(0.35rem,1.2vh,0.75rem)] shrink-0 bg-white border-b border-slate-200">
                <div className="flex justify-between items-center mb-[clamp(0.25rem,1vh,0.75rem)]">
                  <h3
                    className={`${whisperingSignature.className} text-[length:clamp(1rem,2.6vh,1.25rem)] text-slate-800`}
                  >
                    Source <span className="text-yellow-500">✨</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setShowSourceWindow(false);
                        setIsSidebarOpen(false);
                      }}
                      className="text-slate-500 hover:text-slate-800 text-xs font-bold transition-colors"
                    >
                      CLOSE ✕
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-[clamp(0.25rem,0.8vh,0.5rem)] mb-[clamp(0.25rem,0.8vh,0.5rem)]">
                  <button
                    onClick={() => {
                      saveForUndo();
                      const pts: { id: string; x: number; y: number }[] = [];
                      const fs = imgDims.width ? 300 / imgDims.width : 1;
                      setWorkspaceShapes((prev) => [
                        ...prev,
                        {
                          id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                          img: selectedImage!,
                          dots: [
                            { id: `p1`, x: 0, y: 0 },
                            { id: `p2`, x: imgDims.width, y: 0 },
                            { id: `p3`, x: imgDims.width, y: imgDims.height },
                            { id: `p4`, x: 0, y: imgDims.height },
                          ],
                          dims: { ...imgDims },
                          position: { x: 100, y: 100 },
                          scale: fs,
                          showDots: true,
                          erasedPaths: [],
                          clipUpdate: Date.now(),
                          opacity: 1,
                        },
                      ]);
                      setSourceDots([]);
                      setShowSourceWindow(false);
                      setIsSidebarOpen(false);
                    }}
                    className={`${whisperingSignature.className} col-span-2 bg-gradient-to-r from-yellow-500 to-amber-600 py-[clamp(0.1rem,0.7vh,0.375rem)] text-[length:clamp(0.7rem,1.7vh,0.875rem)] text-white shadow-sm transition-all hover:shadow-md`}
                  >
                    Add Original Image As-Is
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className={`${whisperingSignature.className} col-span-2 bg-gradient-to-br from-slate-500 to-slate-600 px-2 py-[clamp(0.1rem,0.6vh,0.25rem)] text-[length:clamp(0.7rem,1.7vh,0.875rem)] text-white shadow-sm transition-all hover:shadow-md`}
                  >
                    Upload
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileUpload}
                      accept="image/*"
                      className="hidden"
                    />
                  </button>
                </div>
              </div>
              {/* Grows to fill the panel, but won't shrink below its content (the preview at its smallest
                  plus the templates) — past that the panel scrolls instead of hiding the templates */}
              <div className="flex-1 p-[clamp(0.35rem,1.2vh,0.75rem)] flex flex-col gap-[clamp(0.35rem,1.2vh,0.75rem)]">
                {/* The preview takes whatever height is left, so the panel fits the window */}
                <div className="flex-1 min-h-[4rem] bg-slate-100 rounded-3xl overflow-hidden flex items-center justify-center relative border-2 border-slate-200 shadow-inner">
                  <svg
                    id="trace-svg-container"
                    viewBox={`0 0 ${imgDims.width} ${imgDims.height}`}
                    className="w-full h-full p-[clamp(0.25rem,1.5vh,1rem)]"
                  >
                    {selectedImage && (
                      <image
                        href={selectedImage}
                        width={imgDims.width}
                        height={imgDims.height}
                      />
                    )}
                    {/* The objects found: outlined, named, each put on the workspace with a click */}
                    {detectedSourceFor === selectedImage &&
                      detectedSourceArticles.map((article) => {
                        const line = Math.max(2, imgDims.width / 160);
                        return (
                          <g
                            key={`outline-${article.id}`}
                            className="cursor-pointer [&:hover>rect]:fill-sky-400/25"
                            onClick={() => addSourceObjectToWorkspace(article)}
                          >
                            <title>{`Put the ${article.label.toLowerCase()} on the workspace`}</title>
                            <rect
                              x={article.bounds.x}
                              y={article.bounds.y}
                              width={article.bounds.width}
                              height={article.bounds.height}
                              rx={line * 2}
                              fill="rgba(14, 165, 233, 0.08)"
                              stroke="#0ea5e9"
                              strokeWidth={line}
                              strokeDasharray={`${line * 4} ${line * 2}`}
                            />
                            <text
                              x={article.bounds.x + line * 2}
                              y={article.bounds.y + line * 9}
                              fontSize={line * 7}
                              fontWeight={800}
                              fill="#0369a1"
                              stroke="#ffffff"
                              strokeWidth={line * 1.5}
                              paintOrder="stroke"
                            >
                              {article.label}
                            </text>
                          </g>
                        );
                      })}
                    {sourceDots.map((dot) => (
                      <circle
                        key={dot.id}
                        cx={dot.x}
                        cy={dot.y}
                        r={8}
                        fill="#f59e0b"
                        stroke="#ffffff"
                        strokeWidth={3}
                        opacity={0.9}
                      />
                    ))}
                  </svg>
                  {/* Hourglass over the picture while its objects and garments are found */}
                  {isDetectingSourceArticles && (
                    <ProcessingHourglass
                      message={
                        detectedSourceArticles.length > 0
                          ? "Checking for objects and clothes..."
                          : "Finding the objects in this picture..."
                      }
                      dim={detectedSourceArticles.length === 0}
                    />
                  )}
                </div>

                <div className="shrink-0">
                  {isDetectingSourceArticles && (
                    <p className="mb-[clamp(0.35rem,1.2vh,1rem)] flex items-center gap-2 text-[11px] font-bold text-sky-700">
                      <span className="animate-spin">⏳</span>
                      {detectedSourceArticles.length > 0
                        ? "Checking for objects and clothes..."
                        : "Finding the objects in this picture..."}
                    </p>
                  )}
                  {!isDetectingSourceArticles && sourceModelError && (
                    <p className="mb-[clamp(0.35rem,1.2vh,1rem)] break-words text-[11px] text-rose-600">
                      The clothing model couldn&apos;t run on this device: {sourceModelError}
                    </p>
                  )}
                  {!isDetectingSourceArticles &&
                    detectedSourceFor === selectedImage &&
                    detectedSourceArticles.length === 0 && (
                      <p className="mb-[clamp(0.35rem,1.2vh,1rem)] text-[11px] text-slate-500">
                        No separate objects found in this picture: add it as
                        it is with Add Original Image As-Is.
                      </p>
                    )}
                  {detectedSourceArticles.length > 0 && (
                    <div className="mb-[clamp(0.35rem,1.2vh,1rem)]">
                      <h4 className="mb-[clamp(0.2rem,0.8vh,0.5rem)] text-[10px] font-black uppercase text-slate-500">
                        Objects ({detectedSourceArticles.length})
                      </h4>
                      <div className="flex flex-wrap items-center gap-2 pb-1">
                        {detectedSourceArticles.map((article) => (
                          <button
                            key={article.id}
                            type="button"
                            onClick={() => addSourceObjectToWorkspace(article)}
                            title={`Put the ${article.label.toLowerCase()} on the workspace`}
                            className="flex w-[clamp(3.5rem,9vh,7rem)] shrink-0 flex-col items-center gap-1 rounded-2xl border border-slate-200 bg-white p-1 text-left shadow-sm transition hover:border-sky-300 hover:shadow-md"
                          >
                            <div
                              className="flex h-[clamp(2rem,7vh,5rem)] w-full items-center justify-center rounded-xl border border-white/70"
                              style={{
                                backgroundColor: toArticlePreviewColor(
                                  article.color,
                                ),
                              }}
                            >
                              <img
                                src={article.imageDataUrl}
                                alt={article.label}
                                className="h-full w-full rounded-xl object-contain"
                              />
                            </div>
                            <span className="text-[11px] font-black uppercase text-slate-700">
                              {article.label}
                            </span>
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] text-slate-500">
                        Click an object (here or in the picture) to put it on
                        the workspace.
                      </p>
                    </div>
                  )}
                  <h4 className="text-[10px] font-black uppercase text-slate-500 mb-[clamp(0.2rem,0.8vh,0.5rem)]">
                    Templates
                  </h4>
                  {/* Wrapped onto rows; the thumbnails scale with the window height */}
                  <div className="flex flex-wrap items-center gap-[clamp(0.25rem,0.8vh,0.5rem)]">
                    {templates.map((u, i) => (
                      <img
                        key={i}
                        id={`template-${i}`}
                        src={u}
                        onClick={() => {
                          setSelectedImage(u);
                          void detectSourceObjects(u);
                        }}
                        className={`h-[clamp(1.5rem,4.5vh,2.5rem)] w-[clamp(1.5rem,4.5vh,2.5rem)] shrink-0 rounded-lg object-contain cursor-pointer border-2 transition-all ${selectedImage === u ? "border-yellow-500 scale-105 bg-white" : "border-transparent opacity-70 hover:opacity-100 bg-white/50"}`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </aside>
          )}

          <MobileScrollbars target={canvasRef} />
          {/* A closed hand while a dot is dragged, over everything the pointer passes */}
          {(draggingWarpDot || draggingDot) && (
            <style>{"[data-dragging-dot], [data-dragging-dot] * { cursor: grabbing !important; }"}</style>
          )}
          <div
            ref={canvasRef}
            className="w-full h-[calc(100vh)] pb md:pb p-2 lg:p-8 overflow-auto touch-none"
            // (A closed hand while a dot is dragged, over whatever the pointer passes)
            data-dragging-dot={draggingWarpDot || draggingDot ? "" : undefined}
            onPointerDown={(e) => {
              isPointerDownRef.current = true;
              const c = getCoords(e);
              const pointerButton = (e.nativeEvent as PointerEvent).button;
              const isPrimaryPointer = pointerButton === 0;

              if (pointerButton === 2) {
                e.preventDefault();
                e.stopPropagation();
              }

              // A selection box is drawn by dragging with the cursor; any other tool drops one left over
              selectingRef.current = activeTool === "cursor" && isPrimaryPointer;
              if (selectingRef.current) {
                setSelectionRect({ x1: c.x, y1: c.y, x2: c.x, y2: c.y });
              } else if (isPrimaryPointer && selectionRect) {
                setSelectionRect(null);
              }

              if (activeTool === "scissor") {
                e.preventDefault();
                let shapeId = (e.target as SVGElement).getAttribute(
                  "data-shape-id",
                );
                if (!shapeId) {
                  for (
                    let i = workspaceShapesRef.current.length - 1;
                    i >= 0;
                    i--
                  ) {
                    const s = workspaceShapesRef.current[i];
                    if (s.isMannequin) continue;
                    const sW = s.dims.width * s.scale;
                    const sH = s.dims.height * s.scale;
                    const cx = s.position.x + sW / 2;
                    const cy = s.position.y + sH / 2;
                    let dx = c.x - cx;
                    let dy = c.y - cy;
                    const angle = -(s.rotation || 0) * (Math.PI / 180);
                    let x1 = dx * Math.cos(angle) - dy * Math.sin(angle);
                    let y1 = dx * Math.sin(angle) + dy * Math.cos(angle);
                    if (
                      x1 >= -sW / 2 &&
                      x1 <= sW / 2 &&
                      y1 >= -sH / 2 &&
                      y1 <= sH / 2
                    ) {
                      shapeId = s.id;
                      break;
                    }
                  }
                }
                const finalShapeId =
                  shapeId ||
                  selectedShapeId ||
                  [...workspaceShapesRef.current]
                    .reverse()
                    .find((s) => !s.isMannequin)?.id;
                if (finalShapeId) {
                  setSelectedShapeId(finalShapeId);
                  scissorTargetRef.current = finalShapeId;
                } else {
                  scissorTargetRef.current = null;
                }
                setScissorDots([{ x: c.x, y: c.y }]);
                e.currentTarget.setPointerCapture(e.pointerId);
                return;
              }

              if (activeTool === "erase") {
                e.preventDefault();
                saveForUndo();
                if (tutorialRecording) {
                  recordTutorialStepOnce({
                    type: "erase_action",
                    targetId: "workspace-svg",
                    label: "Erase on canvas",
                  });
                }
                sweepErase(c.x, c.y);
              }
              if (activeTool === "pen" || activeTool === "ghost") {
                e.preventDefault();
                saveForUndo();
                if (tutorialRecording) {
                  recordTutorialStepOnce({
                    type: "draw",
                    targetId: "workspace-svg",
                    label:
                      activeTool === "ghost"
                        ? "Draw ghost stroke"
                        : "Draw pen stroke",
                  });
                }
                const maxZ = Math.max(
                  ...workspaceShapes.map((s) => s.zIndex || 0),
                  ...strokes.map((s) => s.zIndex || 0),
                  0,
                );
                const meshEnabled = activePenStrokeType === "mesh";
                if (meshEnabled) {
                  const meshStrokeSet = createMeshStrokeSet(
                    c.x,
                    c.y,
                    activeColor,
                    meshLineWidth,
                    maxZ + 1,
                  );
                  setStrokes((prev) => [...prev, ...meshStrokeSet.strokes]);
                  penRef.current = {
                    pointerId: e.pointerId,
                    lastX: c.x,
                    lastY: c.y,
                    strokeIds: meshStrokeSet.strokes.map((stroke) => stroke.id),
                    meshGroupId: meshStrokeSet.groupId,
                    pendingMesh: false,
                    color: activeColor,
                    width: meshLineWidth,
                  };
                } else {
                  const solidStrokeSet = createSolidStrokeSet(
                    c.x,
                    c.y,
                    activeColor,
                    activePenSize,
                    maxZ + 1,
                  );
                  setStrokes((prev) => [
                    ...prev,
                    ...solidStrokeSet.strokes.map((stroke) => ({
                      ...stroke,
                      visible: activeTool === "pen",
                      meshPattern: undefined,
                    })),
                  ]);
                  penRef.current = {
                    pointerId: e.pointerId,
                    lastX: c.x,
                    lastY: c.y,
                    strokeIds: solidStrokeSet.strokes.map(
                      (stroke) => stroke.id,
                    ),
                  };
                }
                e.currentTarget.setPointerCapture(e.pointerId);
                return;
              }
            }}
            onPointerMove={(e) => {
              const c = getCoords(e);
              if (
                (activeTool === "pen" ||
                  activeTool === "ghost" ||
                  activeTool === "erase" ||
                  activeTool === "scissor") &&
                isPointerDownRef.current
              ) {
                e.preventDefault();
              }

              if (selectionRect && isPointerDownRef.current && selectingRef.current) {
                setSelectionRect((prev) =>
                  prev ? { ...prev, x2: c.x, y2: c.y } : null,
                );
              }

              if (activeTool === "scissor" && isPointerDownRef.current) {
                setScissorDots((prev) => {
                  if (prev.length === 0) return [{ x: c.x, y: c.y }];
                  const last = prev[prev.length - 1];
                  if (Math.hypot(last.x - c.x, last.y - c.y) > 10) {
                    return [...prev, { x: c.x, y: c.y }];
                  }
                  return prev;
                });
              }

              if (activeTool === "erase" && isPointerDownRef.current)
                sweepErase(c.x, c.y);
              if (
                (activeTool === "pen" || activeTool === "ghost") &&
                penRef.current &&
                e.pointerId === penRef.current.pointerId
              ) {
                if (
                  Math.hypot(
                    c.x - penRef.current!.lastX,
                    c.y - penRef.current!.lastY,
                  ) >= (penRef.current.meshGroupId ? PEN_SPACING : FREEHAND_SPACING)
                ) {
                  setStrokes((prev) => {
                    const deltaX = c.x - penRef.current!.lastX;
                    const deltaY = c.y - penRef.current!.lastY;
                    const normal = getPerpendicularUnitVector(deltaX, deltaY);
                    const updated = prev.map((stroke) => {
                      if (!penRef.current!.strokeIds.includes(stroke.id))
                        return stroke;
                      const signedOffset = stroke.meshOffset || 0;
                      const nextX = c.x + normal.x * signedOffset;
                      const nextY = c.y + normal.y * signedOffset;
                      const previousCenterPath =
                        stroke.centerPath && stroke.centerPath.length > 0
                          ? stroke.centerPath
                          : stroke.points;
                      const nextCenterPath = [
                        ...previousCenterPath,
                        {
                          id: `cp-${Date.now()}-${stroke.id}`,
                          x: c.x,
                          y: c.y,
                        },
                      ];
                      const offsetPoints = nextCenterPath.map(
                        (point, pointIndex, centerPoints) => {
                          const previousPoint =
                            pointIndex === 0
                              ? centerPoints[0]
                              : centerPoints[pointIndex - 1];
                          const nextPoint =
                            pointIndex === centerPoints.length - 1
                              ? centerPoints[centerPoints.length - 1]
                              : centerPoints[pointIndex + 1];
                          const tangentX = nextPoint.x - previousPoint.x;
                          const tangentY = nextPoint.y - previousPoint.y;
                          const pointNormal = getPerpendicularUnitVector(
                            tangentX,
                            tangentY,
                          );

                          return {
                            id:
                              pointIndex < stroke.points.length
                                ? stroke.points[pointIndex].id
                                : `pt-${Date.now()}-${stroke.id}-${pointIndex}`,
                            x: point.x + pointNormal.x * signedOffset,
                            y: point.y + pointNormal.y * signedOffset,
                          };
                        },
                      );

                      return {
                        ...stroke,
                        centerPath: nextCenterPath,
                        points: offsetPoints,
                      };
                    });

                    if (penRef.current?.meshGroupId) {
                      const currentMaxZ = Math.max(
                        ...updated.map((item) => item.zIndex || 0),
                        0,
                      );
                      const verticalConnectors = createMeshVerticalConnectors(
                        activeColor,
                        meshLineWidth,
                        currentMaxZ + 1,
                        penRef.current.meshGroupId,
                        updated,
                        { x: penRef.current.lastX, y: penRef.current.lastY },
                        { x: c.x, y: c.y },
                      );
                      if (verticalConnectors.length > 0) {
                        return [...updated, ...verticalConnectors];
                      }
                    }

                    return updated;
                  });
                  penRef.current!.lastX = c.x;
                  penRef.current!.lastY = c.y;
                }
              } else if (draggingDotClusterId) {
                const cluster = dotClusters.find(
                  (item) => item.id === draggingDotClusterId,
                );
                if (cluster) {
                  const points = cluster.members
                    .map((member) => {
                      if (member.kind === "shape") {
                        const shape = workspaceShapes.find(
                          (item) => item.id === member.itemId,
                        );
                        const dot = shape?.dots.find(
                          (item) => item.id === member.dotId,
                        );
                        return shape && dot
                          ? {
                              x: shape.position.x + dot.x * shape.scale,
                              y: shape.position.y + dot.y * shape.scale,
                            }
                          : null;
                      }
                      const stroke = strokes.find(
                        (item) => item.id === member.itemId,
                      );
                      const point = stroke?.points.find(
                        (item) => item.id === member.dotId,
                      );
                      return point ? { x: point.x, y: point.y } : null;
                    })
                    .filter(
                      (point): point is { x: number; y: number } => !!point,
                    );

                  if (points.length > 0) {
                    const centerX =
                      points.reduce((sum, point) => sum + point.x, 0) /
                      points.length;
                    const centerY =
                      points.reduce((sum, point) => sum + point.y, 0) /
                      points.length;
                    const deltaX = c.x - dragOffset.x;
                    const deltaY = c.y - dragOffset.y;

                    setWorkspaceShapes((prev) =>
                      prev.map((shape) => ({
                        ...shape,
                        dots: shape.dots.map((dot) =>
                          cluster.members.some(
                            (member) =>
                              member.kind === "shape" &&
                              member.itemId === shape.id &&
                              member.dotId === dot.id,
                          )
                            ? {
                                ...dot,
                                x: dot.x + deltaX / shape.scale,
                                y: dot.y + deltaY / shape.scale,
                              }
                            : dot,
                        ),
                      })),
                    );

                    setStrokes((prev) =>
                      prev.map((stroke) => ({
                        ...stroke,
                        points: stroke.points.map((point) =>
                          cluster.members.some(
                            (member) =>
                              member.kind === "stroke" &&
                              member.itemId === stroke.id &&
                              member.dotId === point.id,
                          )
                            ? {
                                ...point,
                                x: point.x + deltaX,
                                y: point.y + deltaY,
                              }
                            : point,
                        ),
                        centerPath: stroke.centerPath?.map((point) =>
                          cluster.members.some(
                            (member) =>
                              member.kind === "stroke" &&
                              member.itemId === stroke.id &&
                              member.dotId === point.id,
                          )
                            ? {
                                ...point,
                                x: point.x + deltaX,
                                y: point.y + deltaY,
                              }
                            : point,
                        ),
                      })),
                    );

                    setDragOffset({ x: c.x, y: c.y });
                  }
                }
              } else if (draggingStrokeDot) {
                setStrokes((prev) =>
                  prev.map((s) =>
                    s.id === draggingStrokeDot.strokeId
                      ? {
                          ...s,
                          points: s.points.map((p) =>
                            p.id === draggingStrokeDot.dotId
                              ? { ...p, x: c.x, y: c.y }
                              : p,
                          ),
                        }
                      : s,
                  ),
                );
              } else if (draggingWarpDot) {
                const shape = workspaceShapes.find((s) => s.id === draggingWarpDot.shapeId);
                if (shape?.warpBaseImg) {
                  const local = toShapeLocal(shape, c);
                  const dots = (shape.warpDots ?? []).map((d) =>
                    d.id === draggingWarpDot.dotId ? { ...d, x: local.x, y: local.y } : d,
                  );
                  setWorkspaceShapes((prev) =>
                    prev.map((s) => (s.id === shape.id ? { ...s, warpDots: dots } : s)),
                  );
                  scheduleWarp(shape.id, shape.warpBaseImg, dots, shape.dims);
                }
              } else if (draggingDot) {
                setWorkspaceShapes((prev) =>
                  prev.map((s) =>
                    s.id !== draggingDot.shapeId
                      ? s
                      : {
                          ...s,
                          dots: s.dots.map((d) =>
                            d.id === draggingDot.dotId
                              ? {
                                  ...d,
                                  x: (c.x - s.position.x) / s.scale,
                                  y: (c.y - s.position.y) / s.scale,
                                }
                              : d,
                          ),
                        },
                  ),
                );
              } else if (draggingShapeId && !isLocked) {
                const shape = workspaceShapes.find(
                  (s) => s.id === draggingShapeId,
                );
                if (shape?.groupId) {
                  const deltaX = c.x - dragOffset.x - shape.position.x;
                  const deltaY = c.y - dragOffset.y - shape.position.y;
                  setWorkspaceShapes((prev) =>
                    prev.map((s) =>
                      s.groupId === shape.groupId
                        ? {
                            ...s,
                            position: {
                              x: s.position.x + deltaX,
                              y: s.position.y + deltaY,
                            },
                          }
                        : s,
                    ),
                  );
                  setStrokes((prev) =>
                    prev.map((st) =>
                      st.groupId === shape.groupId
                        ? {
                            ...st,
                            points: st.points.map((p) => ({
                              ...p,
                              x: p.x + deltaX,
                              y: p.y + deltaY,
                            })),
                          }
                        : st,
                    ),
                  );
                } else {
                  setWorkspaceShapes((prev) =>
                    prev.map((s) =>
                      s.id === draggingShapeId
                        ? {
                            ...s,
                            position: {
                              x: c.x - dragOffset.x,
                              y: c.y - dragOffset.y,
                            },
                          }
                        : s,
                    ),
                  );
                }
              } else if (draggingStrokeId && !isLocked) {
                const stroke = strokes.find((st) => st.id === draggingStrokeId);
                if (stroke?.groupId) {
                  const deltaX = c.x - dragOffset.x;
                  const deltaY = c.y - dragOffset.y;
                  setWorkspaceShapes((prev) =>
                    prev.map((s) =>
                      s.groupId === stroke.groupId
                        ? {
                            ...s,
                            position: {
                              x: s.position.x + deltaX,
                              y: s.position.y + deltaY,
                            },
                          }
                        : s,
                    ),
                  );
                  setStrokes((prev) =>
                    prev.map((st) =>
                      st.groupId === stroke.groupId
                        ? {
                            ...st,
                            points: st.points.map((p) => ({
                              ...p,
                              x: p.x + deltaX,
                              y: p.y + deltaY,
                            })),
                          }
                        : st,
                    ),
                  );
                } else {
                  const deltaX = c.x - dragOffset.x;
                  const deltaY = c.y - dragOffset.y;
                  setStrokes((prev) =>
                    prev.map((st) =>
                      st.id === draggingStrokeId
                        ? {
                            ...st,
                            points: st.points.map((p) => ({
                              ...p,
                              x: p.x + deltaX,
                              y: p.y + deltaY,
                            })),
                          }
                        : st,
                    ),
                  );
                }
                setDragOffset({ x: c.x, y: c.y });
              } else if (resizingId) {
                const shape = workspaceShapes.find((s) => s.id === resizingId);
                const stroke = strokes.find((st) => st.id === resizingId);

                if (shape) {
                  if (shape.groupId) {
                    const groupShapes = workspaceShapes.filter(
                      (s) => s.groupId === shape.groupId,
                    );
                    const groupStrokes = strokes.filter(
                      (st) => st.groupId === shape.groupId,
                    );

                    const currentDist = Math.hypot(
                      c.x - shape.position.x,
                      c.y - shape.position.y,
                    );
                    const prevDist = Math.hypot(
                      dragOffset.x - shape.position.x,
                      dragOffset.y - shape.position.y,
                    );
                    const scaleFactor =
                      prevDist === 0 ? 1 : currentDist / prevDist;

                    const allX = groupShapes.flatMap((s) =>
                      s.dots.map((d) => s.position.x + d.x * s.scale),
                    );
                    const allY = groupShapes.flatMap((s) =>
                      s.dots.map((d) => s.position.y + d.y * s.scale),
                    );
                    groupStrokes.forEach((st) =>
                      st.points.forEach((p) => {
                        allX.push(p.x);
                        allY.push(p.y);
                      }),
                    );
                    const centerX = (Math.min(...allX) + Math.max(...allX)) / 2;
                    const centerY = (Math.min(...allY) + Math.max(...allY)) / 2;

                    setWorkspaceShapes((prev) =>
                      prev.map((s) => {
                        if (s.groupId === shape.groupId) {
                          const dx = s.position.x - centerX;
                          const dy = s.position.y - centerY;
                          return {
                            ...s,
                            scale: Math.max(0.1, s.scale * scaleFactor),
                            position: {
                              x: centerX + dx * scaleFactor,
                              y: centerY + dy * scaleFactor,
                            },
                          };
                        }
                        return s;
                      }),
                    );

                    setStrokes((prev) =>
                      prev.map((st) => {
                        if (st.groupId === shape.groupId) {
                          return {
                            ...st,
                            points: st.points.map((p) => ({
                              ...p,
                              x: centerX + (p.x - centerX) * scaleFactor,
                              y: centerY + (p.y - centerY) * scaleFactor,
                            })),
                          };
                        }
                        return st;
                      }),
                    );
                  } else {
                    const scaleChange = (c.x - dragOffset.x) / 400;
                    setWorkspaceShapes((prev) =>
                      prev.map((s) =>
                        s.id === resizingId
                          ? {
                              ...s,
                              scale: Math.max(0.1, s.scale + scaleChange),
                            }
                          : s,
                      ),
                    );
                  }
                } else if (stroke) {
                  if (stroke.groupId) {
                    const groupShapes = workspaceShapes.filter(
                      (s) => s.groupId === stroke.groupId,
                    );
                    const groupStrokes = strokes.filter(
                      (st) => st.groupId === stroke.groupId,
                    );

                    const allX = groupShapes.flatMap((s) =>
                      s.dots.map((d) => s.position.x + d.x * s.scale),
                    );
                    const allY = groupShapes.flatMap((s) =>
                      s.dots.map((d) => s.position.y + d.y * s.scale),
                    );
                    groupStrokes.forEach((st) =>
                      st.points.forEach((p) => {
                        allX.push(p.x);
                        allY.push(p.y);
                      }),
                    );
                    const centerX = (Math.min(...allX) + Math.max(...allX)) / 2;
                    const centerY = (Math.min(...allY) + Math.max(...allY)) / 2;

                    const currentDist = Math.hypot(
                      c.x - centerX,
                      c.y - centerY,
                    );
                    const prevDist = Math.hypot(
                      dragOffset.x - centerX,
                      dragOffset.y - centerY,
                    );
                    const scaleFactor =
                      prevDist === 0 ? 1 : currentDist / prevDist;

                    setWorkspaceShapes((prev) =>
                      prev.map((s) => {
                        if (s.groupId === stroke.groupId) {
                          const dx = s.position.x - centerX;
                          const dy = s.position.y - centerY;
                          return {
                            ...s,
                            scale: Math.max(0.1, s.scale * scaleFactor),
                            position: {
                              x: centerX + dx * scaleFactor,
                              y: centerY + dy * scaleFactor,
                            },
                          };
                        }
                        return s;
                      }),
                    );

                    setStrokes((prev) =>
                      prev.map((st) => {
                        if (st.groupId === stroke.groupId) {
                          return {
                            ...st,
                            points: st.points.map((p) => ({
                              ...p,
                              x: centerX + (p.x - centerX) * scaleFactor,
                              y: centerY + (p.y - centerY) * scaleFactor,
                            })),
                          };
                        }
                        return st;
                      }),
                    );
                  } else {
                    const allX = stroke.points.map((p) => p.x);
                    const allY = stroke.points.map((p) => p.y);
                    const centerX = (Math.min(...allX) + Math.max(...allX)) / 2;
                    const centerY = (Math.min(...allY) + Math.max(...allY)) / 2;

                    const currentDist = Math.hypot(
                      c.x - centerX,
                      c.y - centerY,
                    );
                    const prevDist = Math.hypot(
                      dragOffset.x - centerX,
                      dragOffset.y - centerY,
                    );
                    const scaleFactor =
                      prevDist === 0 ? 1 : currentDist / prevDist;

                    setStrokes((prev) =>
                      prev.map((st) => {
                        if (st.id === resizingId) {
                          return {
                            ...st,
                            points: st.points.map((p) => ({
                              ...p,
                              x: centerX + (p.x - centerX) * scaleFactor,
                              y: centerY + (p.y - centerY) * scaleFactor,
                            })),
                          };
                        }
                        return st;
                      }),
                    );
                  }
                }
                setDragOffset({ x: c.x, y: c.y });
              } else if (rotatingId) {
                const shape = workspaceShapes.find((s) => s.id === rotatingId);
                const stroke = strokes.find((st) => st.id === rotatingId);

                if (shape) {
                  const centerX =
                    shape.position.x + (shape.dims.width / 2) * shape.scale;
                  const centerY =
                    shape.position.y + (shape.dims.height / 2) * shape.scale;
                  const angle =
                    Math.atan2(c.y - centerY, c.x - centerX) * (180 / Math.PI);
                  setWorkspaceShapes((prev) =>
                    prev.map((s) =>
                      s.id === rotatingId ? { ...s, rotation: angle + 90 } : s,
                    ),
                  );
                } else if (stroke) {
                  const allX = stroke.points.map((p) => p.x);
                  const allY = stroke.points.map((p) => p.y);
                  const centerX = (Math.min(...allX) + Math.max(...allX)) / 2;
                  const centerY = (Math.min(...allY) + Math.max(...allY)) / 2;
                  const angle =
                    Math.atan2(c.y - centerY, c.x - centerX) * (180 / Math.PI);
                  setStrokes((prev) =>
                    prev.map((st) =>
                      st.id === rotatingId
                        ? { ...st, rotation: angle + 90 }
                        : st,
                    ),
                  );
                }
              }
            }}
            onPointerUp={(e) => {
              // A press on a picture that wasn't dragged: a dot there. A dragged dot let go.
              const press = pressOnShapeRef.current;
              pressOnShapeRef.current = null;
              if (press) {
                const c = getCoords(e);
                if (Math.hypot(c.x - press.x, c.y - press.y) < DOT_CLICK_SLOP) void addWarpDot(press.shapeId, c);
              }
              setDraggingWarpDot(null);
              // Place this inside your existing mouse/pointer release handler:
              // Inside your mouseUp / pointerUp handler:
              // Prevent duplicate execution if already processing
              if (isProcessingRef.current) return;

              const activePen = penRef.current;

              // Find an unclosed stroke that is strictly NOT part of an already closed loop
              const strokeToProcess = activePen?.strokeIds?.length
                ? strokes.find(
                    (s) =>
                      s.id ===
                        activePen.strokeIds[activePen.strokeIds.length - 1] &&
                      !s.closed,
                  )
                : strokes.find((s) => !s.closed && s.points.length >= 2);

              if (
                strokeToProcess &&
                !strokeToProcess.closed &&
                ["cursor", "ghost", "pen"].includes(activeTool)
              ) {
                const rawPoints = strokeToProcess.points;
                // (Only into an image that's selected, its dots shown: a stroke drawn freely near another image is
                // left as drawn)
                const shape = workspaceShapes.find((s) => s.showDots);

                if (rawPoints && rawPoints.length >= 2 && shape) {
                  const startPoint = rawPoints[0];
                  const endPoint = rawPoints[rawPoints.length - 1];
                  const SNAP_THRESHOLD = 30;
                  const totalDots = shape.dots.length;

                  const shapeDots = shape.dots.map((dot, index) => ({
                    index,
                    id: dot.id,
                    x: shape.position.x + dot.x * shape.scale,
                    y: shape.position.y + dot.y * shape.scale,
                  }));

                  let nearestStartDot = null;
                  let minStartDist = Infinity;
                  let nearestEndDot = null;
                  let minEndDist = Infinity;

                  shapeDots.forEach((dot) => {
                    const dStart = Math.hypot(
                      startPoint.x - dot.x,
                      startPoint.y - dot.y,
                    );
                    if (dStart < minStartDist) {
                      minStartDist = dStart;
                      nearestStartDot = dot;
                    }

                    const dEnd = Math.hypot(
                      endPoint.x - dot.x,
                      endPoint.y - dot.y,
                    );
                    if (dEnd < minEndDist) {
                      minEndDist = dEnd;
                      nearestEndDot = dot;
                    }
                  });

                  // (Between two different dots: a loop, like a petal, starting and ending by the same dot is
                  // drawn freely)
                  if (
                    nearestStartDot &&
                    nearestEndDot &&
                    minStartDist <= SNAP_THRESHOLD &&
                    minEndDist <= SNAP_THRESHOLD &&
                    (nearestStartDot as any).index !== (nearestEndDot as any).index
                  ) {
                    // Lock execution immediately
                    isProcessingRef.current = true;

                    const startIndex = (nearestStartDot as any).index;
                    const endIndex = (nearestEndDot as any).index;

                    const snappedStart = {
                      ...startPoint,
                      x: (nearestStartDot as any).x,
                      y: (nearestStartDot as any).y,
                    };
                    const snappedEnd = {
                      ...endPoint,
                      x: (nearestEndDot as any).x,
                      y: (nearestEndDot as any).y,
                    };
                    const cleanPenPath = [
                      snappedStart,
                      ...rawPoints.slice(1, -1),
                      snappedEnd,
                    ];

                    const buildInclusiveBoundary = (
                      fromIdx: number,
                      toIdx: number,
                      step: number,
                    ) => {
                      const path: { x: number; y: number }[] = [];
                      let curr = fromIdx;
                      while (curr !== toIdx) {
                        const dot = shape.dots[curr];
                        path.push({
                          x: shape.position.x + dot.x * shape.scale,
                          y: shape.position.y + dot.y * shape.scale,
                        });
                        curr = (curr + step + totalDots) % totalDots;
                      }
                      const finalDot = shape.dots[toIdx];
                      path.push({
                        x: shape.position.x + finalDot.x * shape.scale,
                        y: shape.position.y + finalDot.y * shape.scale,
                      });
                      return path;
                    };

                    const pathClockwise = buildInclusiveBoundary(
                      endIndex,
                      startIndex,
                      1,
                    );
                    const pathCounterClockwise = buildInclusiveBoundary(
                      endIndex,
                      startIndex,
                      -1,
                    );

                    const avgYClockwise =
                      pathClockwise.reduce((s, p) => s + p.y, 0) /
                      (pathClockwise.length || 1);
                    const avgYCounter =
                      pathCounterClockwise.reduce((s, p) => s + p.y, 0) /
                      (pathCounterClockwise.length || 1);

                    const upperPerimeter =
                      avgYClockwise < avgYCounter
                        ? pathClockwise
                        : pathCounterClockwise;
                    const lowerPerimeter =
                      avgYClockwise < avgYCounter
                        ? pathCounterClockwise
                        : pathClockwise;

                    // Ensure absolute uniqueness by mapping every single point through a generator with unique prefixes
                    const formatPoints = (
                      pts: { x: number; y: number }[],
                      prefix: string,
                    ) =>
                      pts.map((p, idx) => ({
                        id: `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`,
                        x: p.x,
                        y: p.y,
                      }));

                    // Clean the raw pen path points while stripping old conflicting IDs
                    const cleanPoints = rawPoints.map((p) => ({
                      x: p.x,
                      y: p.y,
                    }));
                    const formattedCleanPath = formatPoints(
                      cleanPoints,
                      "shared",
                    );
                    const upperPerim = formatPoints(upperPerimeter, "upper");
                    const lowerPerim = formatPoints(lowerPerimeter, "lower");

                    setStrokes((prev) => [
                      ...prev.filter((s) => s.id !== strokeToProcess.id),
                      {
                        ...strokeToProcess,
                        id: `upper-${Date.now()}`,
                        points: [...formattedCleanPath, ...upperPerim],
                        closed: true,
                      },
                      {
                        ...strokeToProcess,
                        id: `lower-${Date.now()}`,
                        points: [...formattedCleanPath, ...lowerPerim],
                        closed: true,
                      },
                    ]);

                    // Successfully processed, clean up references
                    penRef.current = null;
                    isProcessingRef.current = false;
                    return;
                  } else if (activePen) {
                    // Only alert if it was an active pen/ghost stroke attempt that failed to snap
                  }
                }
              }

              // Always guarantee references are reset at the end of pointerUp
              penRef.current = null;
              isProcessingRef.current = false;

              if (activeTool === "scissor") {
                const currTarget = scissorTargetRef.current;
                if (currTarget && scissorDots.length >= 3) {
                  saveForUndo();
                  const targetShape = workspaceShapes.find(
                    (s) => s.id === currTarget,
                  );
                  if (targetShape) {
                    const newLocalDots = scissorDots.map((d, i) => {
                      let dx = d.x - targetShape.position.x;
                      let dy = d.y - targetShape.position.y;
                      let sx = dx / targetShape.scale;
                      let sy = dy / targetShape.scale;
                      const cx = targetShape.dims.width / 2;
                      const cy = targetShape.dims.height / 2;
                      const rad =
                        -(targetShape.rotation || 0) * (Math.PI / 180);
                      const localX =
                        (sx - cx) * Math.cos(rad) -
                        (sy - cy) * Math.sin(rad) +
                        cx;
                      const localY =
                        (sx - cx) * Math.sin(rad) +
                        (sy - cy) * Math.cos(rad) +
                        cy;
                      return {
                        id: `pt-sc-${Date.now()}-${i}`,
                        x: localX,
                        y: localY,
                      };
                    });
                    setWorkspaceShapes((prev) =>
                      prev.map((s) =>
                        s.id === currTarget
                          ? { ...s, dots: newLocalDots, clipUpdate: Date.now() }
                          : s,
                      ),
                    );
                    setActiveTool("cursor");
                  }
                }
                setScissorDots([]);
                scissorTargetRef.current = null;
                isPointerDownRef.current = false;
                selectingRef.current = false;
                return;
              }

              if (
                selectionRect &&
                Math.abs(selectionRect.x2 - selectionRect.x1) > 10 &&
                Math.abs(selectionRect.y2 - selectionRect.y1) > 10
              ) {
                if (e.pointerType === "touch") {
                  openContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    id: "selection",
                    type: "selection",
                  });
                }
              } else {
                setSelectionRect(null);
              }
              if (
                tutorialRecording &&
                draggingDot &&
                pendingDotDragRecordingRef.current
              ) {
                const c = getCoords(e);
                const draggedShape = workspaceShapes.find(
                  (shape) => shape.id === draggingDot.shapeId,
                );
                const draggedDot = draggedShape?.dots.find(
                  (dot) => dot.id === draggingDot.dotId,
                );
                const pendingDotDrag = pendingDotDragRecordingRef.current;
                setRecordedTutorialSteps((prev) => {
                  for (let idx = prev.length - 1; idx >= 0; idx--) {
                    const step = prev[idx];
                    if (
                      step.type === "drag_dot" &&
                      step.targetId === pendingDotDrag.targetId &&
                      step.targetDotId === pendingDotDrag.targetDotId &&
                      step.timestamp === pendingDotDrag.timestamp
                    ) {
                      const updated = [...prev];
                      updated[idx] = {
                        ...step,
                        endClientX: c.rx,
                        endClientY: c.ry,
                        endCanvasX: c.x,
                        endCanvasY: c.y,
                        endDotX: draggedDot?.x,
                        endDotY: draggedDot?.y,
                      };
                      return updated;
                    }
                  }
                  return prev;
                });
                pendingDotDragRecordingRef.current = null;
              }
              if (
                tutorialRecording &&
                draggingShapeId &&
                pendingShapeDragRecordingRef.current
              ) {
                const c = getCoords(e);
                const pendingShapeDrag = pendingShapeDragRecordingRef.current;
                const draggedShape = workspaceShapes.find(
                  (shape) => shape.id === draggingShapeId,
                );
                setRecordedTutorialSteps((prev) => {
                  for (let idx = prev.length - 1; idx >= 0; idx--) {
                    const step = prev[idx];
                    if (
                      step.type === "drag_shape" &&
                      step.targetId === pendingShapeDrag.targetId &&
                      step.timestamp === pendingShapeDrag.timestamp
                    ) {
                      const updated = [...prev];
                      updated[idx] = {
                        ...step,
                        endClientX: c.rx,
                        endClientY: c.ry,
                        endCanvasX: c.x,
                        endCanvasY: c.y,
                        finalShapePositionX: draggedShape?.position.x,
                        finalShapePositionY: draggedShape?.position.y,
                      };
                      return updated;
                    }
                  }
                  return prev;
                });
                pendingShapeDragRecordingRef.current = null;
              }
              if (
                tutorialRecording &&
                pendingResizeRecordingRef.current &&
                resizingId
              ) {
                const c = getCoords(e);
                const pendingResize = pendingResizeRecordingRef.current;
                const resizedShape = workspaceShapes.find(
                  (shape) => shape.id === resizingId,
                );
                const resizedStroke = strokes.find(
                  (stroke) => stroke.id === resizingId,
                );
                const finalStrokeScaleFactor = resizedStroke
                  ? (() => {
                      const startCanvasX = pendingResize
                        ? recordedTutorialSteps.findLast?.(
                            (step) =>
                              step.type === "resize_item" &&
                              step.targetId === pendingResize.targetId &&
                              step.timestamp >= pendingResize.timestamp,
                          )?.canvasX
                        : undefined;
                      const startCanvasY = pendingResize
                        ? recordedTutorialSteps.findLast?.(
                            (step) =>
                              step.type === "resize_item" &&
                              step.targetId === pendingResize.targetId &&
                              step.timestamp >= pendingResize.timestamp,
                          )?.canvasY
                        : undefined;
                      const allX = resizedStroke.points.map((point) => point.x);
                      const allY = resizedStroke.points.map((point) => point.y);
                      const centerX =
                        (Math.min(...allX) + Math.max(...allX)) / 2;
                      const centerY =
                        (Math.min(...allY) + Math.max(...allY)) / 2;
                      const prevDist =
                        startCanvasX == null || startCanvasY == null
                          ? 0
                          : Math.hypot(
                              startCanvasX - centerX,
                              startCanvasY - centerY,
                            );
                      const currentDist = Math.hypot(
                        c.x - centerX,
                        c.y - centerY,
                      );
                      return prevDist === 0
                        ? undefined
                        : currentDist / prevDist;
                    })()
                  : undefined;
                setRecordedTutorialSteps((prev) => {
                  for (let idx = prev.length - 1; idx >= 0; idx--) {
                    const step = prev[idx];
                    if (
                      step.type === "resize_item" &&
                      step.targetId === pendingResize.targetId &&
                      step.timestamp >= pendingResize.timestamp
                    ) {
                      const updated = [...prev];
                      updated[idx] = {
                        ...step,
                        endClientX: c.rx,
                        endClientY: c.ry,
                        endCanvasX: c.x,
                        endCanvasY: c.y,
                        finalShapeScale: resizedShape?.scale,
                        finalStrokeScaleFactor,
                      };
                      return updated;
                    }
                  }
                  return prev;
                });
                pendingResizeRecordingRef.current = null;
              }
              isPointerDownRef.current = false;
              selectingRef.current = false;
              penRef.current = null;
              setDraggingShapeId(null);
              setDraggingStrokeId(null);
              setDraggingDot(null);
              setDraggingStrokeDot(null);
              setDraggingDotClusterId(null);
              setResizingId(null);
              setRotatingId(null);
            }}
          >
            <svg
              id="workspace-svg"
              ref={workspaceRef}
              onPointerDownCapture={(e) => {
                const item = (e.target as Element).closest?.(
                  "[data-shape-id], [data-stroke-id]",
                );
                const shapeId = item?.getAttribute("data-shape-id");
                const strokeId = item?.getAttribute("data-stroke-id");
                setLastClickedItem(
                  shapeId
                    ? { type: "shape", id: shapeId }
                    : strokeId
                      ? { type: "stroke", id: strokeId }
                      : null,
                );
                // A finger held still on an image or stroke: its menu, as a right click gives
                if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
                longPressRef.current = null;
                if (e.pointerType !== "mouse" && (shapeId || strokeId)) {
                  const c = getCoords(e);
                  const { clientX, clientY } = e;
                  longPressRef.current = {
                    x: clientX,
                    y: clientY,
                    timer: window.setTimeout(() => {
                      longPressRef.current = null;
                      suppressNextClickRef.current = true;
                      // (Not every phone taps on lifting a held finger: the next real tap closes it as usual)
                      window.setTimeout(() => {
                        suppressNextClickRef.current = false;
                      }, 1500);
                      openContextMenu(
                        shapeId
                          ? { x: clientX, y: clientY, id: shapeId, type: "shape", clickX: c.x, clickY: c.y }
                          : { x: clientX, y: clientY, id: strokeId!, type: "stroke" },
                      );
                    }, LONG_PRESS_MS),
                  };
                }
              }}
              onPointerMoveCapture={(e) => {
                const press = longPressRef.current;
                if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > LONG_PRESS_SLOP) {
                  window.clearTimeout(press.timer);
                  longPressRef.current = null;
                }
              }}
              onPointerUpCapture={() => {
                if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
                longPressRef.current = null;
              }}
              onPointerCancelCapture={() => {
                if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
                longPressRef.current = null;
              }}
              // (The phone's own press-and-hold callout would cover the menu.) At least as big as what's on it.
              style={{
                WebkitTouchCallout: "none",
                minWidth: workspaceExtent.width,
                minHeight: workspaceExtent.height,
              }}
              className={`w-full h-full shadow-2xl rounded-[3rem] lg:rounded-[3rem] rounded-2xl ${getWorkspaceBgClasses()}`}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!selectionRect) {
                  setContextMenu(null);
                  return;
                }
                const rect = {
                  x: Math.min(selectionRect.x1, selectionRect.x2),
                  y: Math.min(selectionRect.y1, selectionRect.y2),
                  width: Math.abs(selectionRect.x2 - selectionRect.x1),
                  height: Math.abs(selectionRect.y2 - selectionRect.y1),
                };
                const c = getCoords(e);
                const isInsideSelection =
                  c.x >= rect.x &&
                  c.x <= rect.x + rect.width &&
                  c.y >= rect.y &&
                  c.y <= rect.y + rect.height;
                if (
                  !isInsideSelection ||
                  rect.width <= 10 ||
                  rect.height <= 10
                ) {
                  setContextMenu(null);
                  return;
                }
                openContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  id: "selection",
                  type: "selection",
                });
              }}
            >
              {[
                ...workspaceShapes.map((s) => ({
                  ...s,
                  type: "shape" as const,
                })),
                ...strokes.map((s) => ({ ...s, type: "stroke" as const })),
              ]
                .sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0))
                .map((item, idx) => {
                  if (item.type === "shape") {
                    const shape = item as DistortableShape;
                    const shapeFabricLayers =
                      shape.fabricLayers && shape.fabricLayers.length > 0
                        ? shape.fabricLayers
                        : [];
                    const shapeFabricAreas =
                      shape.fabricPasteAreas &&
                      shape.fabricPasteAreas.length > 0
                        ? shape.fabricPasteAreas
                        : shape.fabricPasteArea
                          ? [shape.fabricPasteArea]
                          : [];
                    const fabricRect = fabricImageRect(
                      {
                        x: 0,
                        y: 0,
                        width: Math.max(1, shape.dims.width),
                        height: Math.max(1, shape.dims.height),
                      },
                      shape.fabricFillWidth,
                      shape.fabricFillHeight,
                    );
                    const transform = `translate(${shape.position.x} ${shape.position.y}) scale(${shape.scale}) rotate(${shape.rotation || 0} ${shape.dims.width / 2} ${shape.dims.height / 2})`;
                    return (
                      <g
                        key={shape.id}
                        data-shape-id={shape.id}
                        data-group-id={shape.groupId || ""}
                        transform={transform}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const c = getCoords(e);
                          openContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            id: shape.id,
                            type: "shape",
                            clickX: c.x,
                            clickY: c.y,
                          });
                        }}
                      >
                        {shape.isMannequin ? (
                          <>
                            <defs>
                              <clipPath
                                id={`cl-${shape.id}-${(shape as any).clipUpdate || shape.dots.length}`}
                              >
                                <path d={generatePathData(shape.dots, true)} />
                              </clipPath>
                              {/* What the eraser rubbed out */}
                              {shape.erasedPaths && shape.erasedPaths.length > 0 && (
                                <mask
                                  id={`ms-${shape.id}`}
                                  maskUnits="userSpaceOnUse"
                                  x="0"
                                  y="0"
                                  width={shape.dims.width}
                                  height={shape.dims.height}
                                >
                                  <rect x={0} y={0} width={shape.dims.width} height={shape.dims.height} fill="white" />
                                  {shape.erasedPaths.map((p, i) => (
                                    <path key={`er-${i}`} d={p} fill="black" />
                                  ))}
                                </mask>
                              )}
                            </defs>
                            <image
                              key={`img-${shape.id}-${(shape as any).clipUpdate || shape.dots.length}`}
                              data-shape-id={shape.id}
                              href={shape.img}
                              width={shape.dims.width}
                              height={shape.dims.height}
                              mask={
                                shape.erasedPaths && shape.erasedPaths.length > 0
                                  ? `url(#ms-${shape.id})`
                                  : undefined
                              }
                              clipPath={
                                shape.dots && shape.dots.length > 0
                                  ? `url(#cl-${shape.id}-${(shape as any).clipUpdate || shape.dots.length})`
                                  : undefined
                              }
                              onPointerDown={(e) => {
                                if (pickColorMode) {
                                  e.stopPropagation();
                                  const c = getCoords(e);
                                  handlePickRemove(shape, c.x, c.y);
                                  return;
                                }
                                if (activeTool === "cursor" && !isLocked) {
                                  e.stopPropagation();
                                  const c = getCoords(e);
                                  if (tutorialRecording) {
                                    const timestamp = recordTutorialStep({
                                      type: "drag_shape",
                                      targetId: shape.id,
                                      label: "Drag shape",
                                      clientX: c.rx,
                                      clientY: c.ry,
                                      canvasX: c.x,
                                      canvasY: c.y,
                                      dragOffsetX: c.x - shape.position.x,
                                      dragOffsetY: c.y - shape.position.y,
                                      targetShapePositionX: shape.position.x,
                                      targetShapePositionY: shape.position.y,
                                      targetShapeScale: shape.scale,
                                      targetShapeDots: shape.dots.map(
                                        (shapeDot) => ({ ...shapeDot }),
                                      ),
                                      targetShapeImg: shape.img,
                                      targetShapeDims: { ...shape.dims },
                                      targetShapeRotation: shape.rotation,
                                      targetShapeIsMannequin: shape.isMannequin,
                                    });
                                    pendingShapeDragRecordingRef.current = {
                                      targetId: shape.id,
                                      timestamp,
                                    };
                                  }
                                  setDraggingShapeId(shape.id);
                                  setDragOffset({
                                    x: c.x - shape.position.x,
                                    y: c.y - shape.position.y,
                                  });
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                const c = getCoords(e);
                                openContextMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  id: shape.id,
                                  type: "shape",
                                  clickX: c.x,
                                  clickY: c.y,
                                });
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedShapeId(shape.id);
                              }}
                            />
                            {globalShowDots &&
                              shape.dots.map((dot, dotIndex) => (
                                <circle
                                  key={dot.id}
                                  cx={dot.x}
                                  cy={dot.y}
                                  r={14 / shape.scale}
                                  fill="#8b5cf6"
                                  stroke="#ffffff"
                                  strokeWidth={2 / shape.scale}
                                  opacity={0.8}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      const c = getCoords(e);
                                      const timestamp = recordTutorialStep({
                                        type: "drag_dot",
                                        targetId: shape.id,
                                        targetDotId: dot.id,
                                        targetDotIndex: dotIndex,
                                        targetShapePositionX: shape.position.x,
                                        targetShapePositionY: shape.position.y,
                                        targetShapeScale: shape.scale,
                                        targetShapeDots: shape.dots.map(
                                          (shapeDot) => ({ ...shapeDot }),
                                        ),
                                        targetShapeImg: shape.img,
                                        targetShapeDims: { ...shape.dims },
                                        targetShapeRotation: shape.rotation,
                                        targetShapeIsMannequin:
                                          shape.isMannequin,
                                        label: "Drag shape dot",
                                        clientX: c.rx,
                                        clientY: c.ry,
                                        canvasX: c.x,
                                        canvasY: c.y,
                                        startDotX: dot.x,
                                        startDotY: dot.y,
                                      });
                                      pendingDotDragRecordingRef.current = {
                                        targetId: shape.id,
                                        targetDotId: dot.id,
                                        timestamp,
                                      };
                                    }
                                    setDraggingDot({
                                      shapeId: shape.id,
                                      dotId: dot.id,
                                    });
                                  }}
                                />
                              ))}
                            {globalShowDots && (
                              <rect
                                x={shape.dims.width - 20}
                                y={shape.dims.height - 20}
                                width={45 / shape.scale}
                                height={45 / shape.scale}
                                fill="#f97316"
                                rx={4}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  const c = getCoords(e);
                                  if (tutorialRecording) {
                                    recordTutorialStep({
                                      type: "resize_item",
                                      targetId: shape.id,
                                      label: "Resize shape",
                                      clientX: c.rx,
                                      clientY: c.ry,
                                      canvasX: c.x,
                                      canvasY: c.y,
                                    });
                                    pendingResizeRecordingRef.current = {
                                      targetId: shape.id,
                                      timestamp: Date.now(),
                                    };
                                  }
                                  setResizingId(shape.id);
                                  setDragOffset({ x: c.x, y: c.y });
                                }}
                              />
                            )}
                            {globalShowDots && (
                              <circle
                                cx={shape.dims.width / 2}
                                cy={-30}
                                r={20 / shape.scale}
                                fill="#10b981"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  const c = getCoords(e);
                                  setRotatingId(shape.id);
                                  setDragOffset({ x: c.x, y: c.y });
                                }}
                              />
                            )}
                          </>
                        ) : (
                          <>
                            <defs>
                              <clipPath
                                id={`cl-${shape.id}-${(shape as any).clipUpdate || shape.dots.length}`}
                              >
                                <path d={generatePathData(shape.dots, true)} />
                              </clipPath>
                              {shape.erasedPaths &&
                                shape.erasedPaths.length > 0 && (
                                  <mask
                                    id={`ms-${shape.id}`}
                                    maskUnits="userSpaceOnUse"
                                    x="0"
                                    y="0"
                                    width={shape.dims.width}
                                    height={shape.dims.height}
                                  >
                                    <rect
                                      x={0}
                                      y={0}
                                      width={shape.dims.width}
                                      height={shape.dims.height}
                                      fill="white"
                                    />
                                    {shape.erasedPaths.map((p, i) => (
                                      <path
                                        key={`er-${i}`}
                                        d={p}
                                        fill="black"
                                      />
                                    ))}
                                  </mask>
                                )}
                              {(shapeFabricAreas.length > 0 ||
                                (shape.erasedPaths &&
                                  shape.erasedPaths.length > 0)) && (
                                <mask
                                  id={`ms-fabric-${shape.id}`}
                                  maskUnits="userSpaceOnUse"
                                  x="0"
                                  y="0"
                                  width={shape.dims.width}
                                  height={shape.dims.height}
                                >
                                  {shapeFabricAreas.length > 0 ? (
                                    <>
                                      <rect
                                        x={0}
                                        y={0}
                                        width={shape.dims.width}
                                        height={shape.dims.height}
                                        fill="black"
                                      />
                                      {shapeFabricAreas.map((area, i) => (
                                        <rect
                                          key={`fpa-${shape.id}-${i}`}
                                          x={area.x}
                                          y={area.y}
                                          width={area.width}
                                          height={area.height}
                                          fill="white"
                                        />
                                      ))}
                                    </>
                                  ) : (
                                    <rect
                                      x={0}
                                      y={0}
                                      width={shape.dims.width}
                                      height={shape.dims.height}
                                      fill="white"
                                    />
                                  )}
                                  {shape.erasedPaths &&
                                    shape.erasedPaths.map((p, i) => (
                                      <path
                                        key={`fer-${i}`}
                                        d={p}
                                        fill="black"
                                      />
                                    ))}
                                </mask>
                              )}
                            </defs>
                            <image
                              key={`img-${shape.id}-${(shape as any).clipUpdate || shape.dots.length}`}
                              data-shape-id={shape.id}
                              href={shape.img}
                              width={shape.dims.width}
                              height={shape.dims.height}
                              clipPath={
                                shape.dots && shape.dots.length > 0
                                  ? `url(#cl-${shape.id}-${(shape as any).clipUpdate || shape.dots.length})`
                                  : undefined
                              }
                              mask={
                                shape.erasedPaths &&
                                shape.erasedPaths.length > 0
                                  ? `url(#ms-${shape.id})`
                                  : undefined
                              }
                              onPointerDown={(e) => {
                                if (pickColorMode) {
                                  e.stopPropagation();
                                  const c = getCoords(e);
                                  handlePickRemove(shape, c.x, c.y);
                                  return;
                                }
                                if (activeTool === "fill") {
                                  e.stopPropagation();
                                  if (tutorialRecording) {
                                    recordTutorialStep({
                                      type: "fill_shape",
                                      targetId: shape.id,
                                      label: "Fill shape",
                                      fillTargetKind: "shape",
                                      clientX: e.clientX,
                                      clientY: e.clientY,
                                    });
                                  }
                                  saveForUndo();
                                  setWorkspaceShapes((prev) =>
                                    prev.map((s) =>
                                      s.id === shape.id
                                        ? {
                                            ...s,
                                            fabricFillSrc: undefined,
                                            ...(keepOriginalColor
                                              ? {}
                                              : { baseFill: "#ffffff" }),
                                            fillColor: hexToRgba(
                                              activeColor,
                                              activeFillOpacity,
                                            ),
                                            clothType:
                                              normalizeFabric(
                                                selectedClothType,
                                              ),
                                          }
                                        : s,
                                    ),
                                  );
                                  return;
                                }
                                if (activeTool === "cursor" && !isLocked) {
                                  e.stopPropagation();
                                  const c = getCoords(e);
                                  if (tutorialRecording) {
                                    const timestamp = recordTutorialStep({
                                      type: "drag_shape",
                                      targetId: shape.id,
                                      label: "Drag shape",
                                      clientX: c.rx,
                                      clientY: c.ry,
                                      canvasX: c.x,
                                      canvasY: c.y,
                                      dragOffsetX: c.x - shape.position.x,
                                      dragOffsetY: c.y - shape.position.y,
                                      targetShapePositionX: shape.position.x,
                                      targetShapePositionY: shape.position.y,
                                      targetShapeScale: shape.scale,
                                      targetShapeDots: shape.dots.map(
                                        (shapeDot) => ({ ...shapeDot }),
                                      ),
                                      targetShapeImg: shape.img,
                                      targetShapeDims: { ...shape.dims },
                                      targetShapeRotation: shape.rotation,
                                      targetShapeIsMannequin: shape.isMannequin,
                                    });
                                    pendingShapeDragRecordingRef.current = {
                                      targetId: shape.id,
                                      timestamp,
                                    };
                                  }
                                  // (A dot only for the main button: a right click is for the menu)
                                  if (e.button === 0) pressOnShapeRef.current = { shapeId: shape.id, x: c.x, y: c.y };
                                  setDraggingShapeId(shape.id);
                                  setDragOffset({
                                    x: c.x - shape.position.x,
                                    y: c.y - shape.position.y,
                                  });
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                const c = getCoords(e);
                                openContextMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  id: shape.id,
                                  type: "shape",
                                  clickX: c.x,
                                  clickY: c.y,
                                });
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedShapeId(shape.id);
                              }}
                            />
                            {/* Pasted fabric takes the object's own shape (its visible pixels), replacing its
                                material, not the rectangle of its picture */}
                            {(shape.fabricFillSrc || shapeFabricLayers.length > 0) && (
                              <defs>
                                <mask
                                  id={`ms-shape-${shape.id}`}
                                  maskUnits="userSpaceOnUse"
                                  x="0"
                                  y="0"
                                  width={shape.dims.width}
                                  height={shape.dims.height}
                                  style={{ maskType: "alpha" }}
                                >
                                  <image href={shape.img} width={shape.dims.width} height={shape.dims.height} />
                                </mask>
                              </defs>
                            )}
                            <g mask={shape.fabricFillSrc || shapeFabricLayers.length > 0 ? `url(#ms-shape-${shape.id})` : undefined}>
                            {shape.fabricFillSrc &&
                              shapeFabricLayers.length === 0 && (
                                <>
                                  <image
                                    key={`fabric-${shape.id}-${(shape as any).clipUpdate || shape.dots.length}`}
                                    href={shape.fabricFillSrc}
                                    x={fabricRect.x}
                                    y={fabricRect.y}
                                    width={fabricRect.width}
                                    height={fabricRect.height}
                                    preserveAspectRatio="none"
                                    imageRendering="optimizeQuality"
                                    clipPath={
                                      shape.dots && shape.dots.length > 0
                                        ? `url(#cl-${shape.id}-${(shape as any).clipUpdate || shape.dots.length})`
                                        : undefined
                                    }
                                    mask={
                                      shapeFabricAreas.length > 0 ||
                                      (shape.erasedPaths &&
                                        shape.erasedPaths.length > 0)
                                        ? `url(#ms-fabric-${shape.id})`
                                        : undefined
                                    }
                                    pointerEvents="none"
                                  />
                                </>
                              )}
                            {shapeFabricLayers.length > 0 && (
                              <>
                                <defs>
                                  {shapeFabricLayers.map((layer, i) => (
                                    <mask
                                      key={`ms-fabric-layer-${shape.id}-${i}`}
                                      id={`ms-fabric-layer-${shape.id}-${i}`}
                                      maskUnits="userSpaceOnUse"
                                      x="0"
                                      y="0"
                                      width={shape.dims.width}
                                      height={shape.dims.height}
                                    >
                                      <rect
                                        x={0}
                                        y={0}
                                        width={shape.dims.width}
                                        height={shape.dims.height}
                                        fill="black"
                                      />
                                      {/* (Just the piece of fabric it replaces, or its whole area) */}
                                      {layer.maskSrc ? (
                                        <image
                                          href={layer.maskSrc}
                                          width={shape.dims.width}
                                          height={shape.dims.height}
                                          preserveAspectRatio="none"
                                        />
                                      ) : (
                                        <rect
                                          x={layer.area.x}
                                          y={layer.area.y}
                                          width={layer.area.width}
                                          height={layer.area.height}
                                          fill="white"
                                        />
                                      )}
                                      {shape.erasedPaths &&
                                        shape.erasedPaths.map((p, j) => (
                                          <path
                                            key={`ferl-${i}-${j}`}
                                            d={p}
                                            fill="black"
                                          />
                                        ))}
                                    </mask>
                                  ))}
                                </defs>
                                {shapeFabricLayers.map((layer, i) => {
                                  const layerRect = layer.naturalWidth
                                    ? fabricImageRect(
                                        layer.area,
                                        layer.naturalWidth,
                                        layer.naturalHeight,
                                      )
                                    : {
                                        x: 0,
                                        y: 0,
                                        width: Math.max(1, shape.dims.width),
                                        height: Math.max(1, shape.dims.height),
                                      };
                                  return (
                                  <image
                                    key={`fabric-layer-${shape.id}-${i}-${(shape as any).clipUpdate || shape.dots.length}`}
                                    href={layer.src}
                                    x={layerRect.x}
                                    y={layerRect.y}
                                    width={layerRect.width}
                                    height={layerRect.height}
                                    preserveAspectRatio="none"
                                    imageRendering="optimizeQuality"
                                    clipPath={
                                      shape.dots && shape.dots.length > 0
                                        ? `url(#cl-${shape.id}-${(shape as any).clipUpdate || shape.dots.length})`
                                        : undefined
                                    }
                                    mask={`url(#ms-fabric-layer-${shape.id}-${i})`}
                                    pointerEvents="none"
                                  />
                                  );
                                })}
                              </>
                            )}
                            </g>
                            {shape.baseFill && (
                              <path
                                d={generatePathData(shape.dots, true)}
                                fill={shape.baseFill}
                                pointerEvents="none"
                              />
                            )}
                            {shape.fillColor &&
                            shape.clothType &&
                            shape.clothType !== "solid" ? (
                              <>
                                <defs>
                                  {getFabricImagePath(shape.clothType) ? (
                                    <filter id={`colorize-${shape.id}`}>
                                      <feColorMatrix
                                        type="matrix"
                                        values="
                                        0.33 0.33 0.33 0 0
                                        0.33 0.33 0.33 0 0
                                        0.33 0.33 0.33 0 0
                                        0    0    0    1 0"
                                        result="gray"
                                      />
                                      <feFlood
                                        floodColor={shape.fillColor}
                                        result="color"
                                      />
                                      <feBlend
                                        mode="hard-light"
                                        in="color"
                                        in2="gray"
                                      />
                                    </filter>
                                  ) : null}
                                  <pattern
                                    id={`pt-${shape.id}`}
                                    patternUnits="userSpaceOnUse"
                                    width={
                                      getFabricImagePath(shape.clothType)
                                        ? 150
                                        : 40
                                    }
                                    height={
                                      getFabricImagePath(shape.clothType)
                                        ? 150
                                        : 40
                                    }
                                  >
                                    {getFabricImagePath(shape.clothType) ? (
                                      <image
                                        href={
                                          getFabricImagePath(shape.clothType)!
                                        }
                                        x="0"
                                        y="0"
                                        width={150}
                                        height={150}
                                        preserveAspectRatio="xMidYMid slice"
                                        filter={`url(#colorize-${shape.id})`}
                                      />
                                    ) : (
                                      <image
                                        href={generateTextureDataUrl(
                                          shape.fillColor,
                                          normalizeFabric(shape.clothType),
                                          64,
                                        )}
                                        x="0"
                                        y="0"
                                        width={40}
                                        height={40}
                                        preserveAspectRatio="none"
                                      />
                                    )}
                                  </pattern>
                                </defs>
                                <path
                                  d={generatePathData(shape.dots, true)}
                                  fill={`url(#pt-${shape.id})`}
                                  pointerEvents="none"
                                />
                              </>
                            ) : (
                              shape.fillColor && (
                                <path
                                  d={generatePathData(shape.dots, true)}
                                  fill={shape.fillColor}
                                  pointerEvents="none"
                                />
                              )
                            )}
                            {/* The dots the user put on the picture: drag one to reshape the picture round it,
                                right-click or double-click to take it off */}
                            {globalShowDots &&
                              (shape.warpDots ?? []).map((dot, dotIdx) => (
                                <circle
                                  key={dot.id}
                                  id={
                                    idx === 0 && dotIdx === 0
                                      ? "workspace-dot-0"
                                      : undefined
                                  }
                                  cx={dot.x}
                                  cy={dot.y}
                                  r={10 / shape.scale}
                                  fill="#3b82f6"
                                  stroke="#ffffff"
                                  strokeWidth={2 / shape.scale}
                                  style={{ cursor: "grab" }}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    // (A right click takes it off instead: onContextMenu)
                                    if (isLocked || e.button === 2) return;
                                    saveForUndo();
                                    setDraggingWarpDot({ shapeId: shape.id, dotId: dot.id });
                                  }}
                                  onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    void removeWarpDot(shape.id, dot.id);
                                  }}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (!isLocked) void removeWarpDot(shape.id, dot.id);
                                  }}
                                />
                              ))}
                            {globalShowDots && (
                              <rect
                                x={shape.dims.width - 20}
                                y={shape.dims.height - 20}
                                width={45 / shape.scale}
                                height={45 / shape.scale}
                                fill="#f97316"
                                rx={4}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  const c = getCoords(e);
                                  if (tutorialRecording) {
                                    recordTutorialStep({
                                      type: "resize_item",
                                      targetId: shape.id,
                                      label: "Resize shape",
                                      clientX: c.rx,
                                      clientY: c.ry,
                                      canvasX: c.x,
                                      canvasY: c.y,
                                    });
                                    pendingResizeRecordingRef.current = {
                                      targetId: shape.id,
                                      timestamp: Date.now(),
                                    };
                                  }
                                  setResizingId(shape.id);
                                  setDragOffset({ x: c.x, y: c.y });
                                }}
                              />
                            )}
                            {globalShowDots && (
                              <circle
                                cx={shape.dims.width / 2}
                                cy={-30}
                                r={20 / shape.scale}
                                fill="#10b981"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  const c = getCoords(e);
                                  setRotatingId(shape.id);
                                  setDragOffset({ x: c.x, y: c.y });
                                }}
                              />
                            )}
                          </>
                        )}
                      </g>
                    );
                  } else {
                    const s = item as Stroke;
                    const strokeFabricLayers =
                      s.fabricLayers && s.fabricLayers.length > 0
                        ? s.fabricLayers
                        : [];
                    const strokeFabricAreas =
                      s.fabricPasteAreas && s.fabricPasteAreas.length > 0
                        ? s.fabricPasteAreas
                        : s.fabricPasteArea
                          ? [s.fabricPasteArea]
                          : [];
                    const allX = s.points.map((p) => p.x);
                    const allY = s.points.map((p) => p.y);
                    const minX = Math.min(...allX);
                    const maxX = Math.max(...allX);
                    const minY = Math.min(...allY);
                    const maxY = Math.max(...allY);
                    const centerX = (minX + maxX) / 2;
                    const centerY = (minY + maxY) / 2;
                    const strokePathD = generatePathData(
                      s.points,
                      s.closed ?? false,
                    );
                    const strokeW = Math.max(1, maxX - minX);
                    const strokeH = Math.max(1, maxY - minY);
                    const strokeFabricRect = fabricImageRect(
                      { x: minX, y: minY, width: strokeW, height: strokeH },
                      s.fabricFillWidth,
                      s.fabricFillHeight,
                    );
                    const transform = `rotate(${s.rotation || 0} ${centerX} ${centerY})`;
                    const meshPattern = getMeshPattern(s);
                    const meshStrokeInset = Math.max(6, s.width * 1.5);
                    const meshMinX = minX - meshStrokeInset;
                    const meshMaxX = maxX + meshStrokeInset;
                    const meshMinY = minY - meshStrokeInset;
                    const meshMaxY = maxY + meshStrokeInset;
                    const meshPatternWidth = Math.max(
                      meshMaxX - meshMinX,
                      s.width * (meshPattern.verticalLines + 1),
                      12,
                    );
                    const meshPatternHeight = Math.max(
                      meshMaxY - meshMinY,
                      s.width * (meshPattern.horizontalLines + 1),
                      12,
                    );
                    const meshStroke = isMeshStroke(s);
                    return (
                      <g
                        key={s.id}
                        data-stroke-id={s.id}
                        data-group-id={s.groupId || ""}
                        transform={transform}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            id: s.id,
                            type: "stroke",
                          });
                        }}
                      >
                        {s.erasedSpots && s.erasedSpots.length > 0 && (
                          <defs>
                            <mask
                              id={`ms-st-erase-${s.id}`}
                              maskUnits="userSpaceOnUse"
                              x={-100000}
                              y={-100000}
                              width={200000}
                              height={200000}
                            >
                              <rect x={-100000} y={-100000} width={200000} height={200000} fill="white" />
                              {s.erasedSpots.map((spot, i) => (
                                <circle key={`erase-${s.id}-${i}`} cx={spot.x} cy={spot.y} r={spot.r} fill="black" />
                              ))}
                            </mask>
                          </defs>
                        )}
                        <g mask={s.erasedSpots && s.erasedSpots.length > 0 ? `url(#ms-st-erase-${s.id})` : undefined}>
                        {s.baseFill && (
                          <path
                            d={strokePathD}
                            fill={s.baseFill}
                            pointerEvents="none"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        {s.fabricFillSrc && strokeFabricLayers.length === 0 && (
                          <>
                            <defs>
                              <clipPath id={`cl-st-fabric-${s.id}`}>
                                <path d={strokePathD} />
                              </clipPath>
                              {strokeFabricAreas.length > 0 && (
                                <clipPath id={`cl-st-fabric-area-${s.id}`}>
                                  {strokeFabricAreas.map((area, i) => (
                                    <rect
                                      key={`sfpa-${s.id}-${i}`}
                                      x={area.x}
                                      y={area.y}
                                      width={area.width}
                                      height={area.height}
                                    />
                                  ))}
                                </clipPath>
                              )}
                            </defs>
                            {strokeFabricAreas.length > 0 ? (
                              <g clipPath={`url(#cl-st-fabric-area-${s.id})`}>
                                <image
                                  href={s.fabricFillSrc}
                                  x={strokeFabricRect.x}
                                  y={strokeFabricRect.y}
                                  width={strokeFabricRect.width}
                                  height={strokeFabricRect.height}
                                  preserveAspectRatio="none"
                                  imageRendering="optimizeQuality"
                                  clipPath={`url(#cl-st-fabric-${s.id})`}
                                  pointerEvents="none"
                                />
                              </g>
                            ) : (
                              <image
                                href={s.fabricFillSrc}
                                x={strokeFabricRect.x}
                                y={strokeFabricRect.y}
                                width={strokeFabricRect.width}
                                height={strokeFabricRect.height}
                                preserveAspectRatio="none"
                                imageRendering="optimizeQuality"
                                clipPath={`url(#cl-st-fabric-${s.id})`}
                                pointerEvents="none"
                              />
                            )}
                          </>
                        )}
                        {strokeFabricLayers.length > 0 && (
                          <>
                            <defs>
                              <clipPath id={`cl-st-fabric-${s.id}`}>
                                <path d={strokePathD} />
                              </clipPath>
                              {strokeFabricLayers.map((layer, i) => (
                                <clipPath
                                  key={`cl-st-fabric-layer-${s.id}-${i}`}
                                  id={`cl-st-fabric-layer-${s.id}-${i}`}
                                >
                                  <rect
                                    x={layer.area.x}
                                    y={layer.area.y}
                                    width={layer.area.width}
                                    height={layer.area.height}
                                  />
                                </clipPath>
                              ))}
                            </defs>
                            {strokeFabricLayers.map((layer, i) => (
                              <g
                                key={`stroke-fabric-layer-${s.id}-${i}`}
                                clipPath={`url(#cl-st-fabric-layer-${s.id}-${i})`}
                              >
                                <image
                                  href={layer.src}
                                  {...(layer.naturalWidth
                                    ? fabricImageRect(
                                        layer.area,
                                        layer.naturalWidth,
                                        layer.naturalHeight,
                                      )
                                    : {
                                        x: minX,
                                        y: minY,
                                        width: strokeW,
                                        height: strokeH,
                                      })}
                                  preserveAspectRatio="none"
                                  imageRendering="optimizeQuality"
                                  clipPath={`url(#cl-st-fabric-${s.id})`}
                                  pointerEvents="none"
                                />
                              </g>
                            ))}
                          </>
                        )}
                        {s.fillColor &&
                        s.clothType &&
                        s.clothType !== "solid" ? (
                          <>
                            <defs>
                              {s.clothType === "gem" ? (
                                <>
                                  <linearGradient
                                    id={`gem-grad-${s.id}`}
                                    x1="0%"
                                    y1="0%"
                                    x2="100%"
                                    y2="100%"
                                  >
                                    <stop
                                      offset="0%"
                                      stopColor="#ffffff"
                                      stopOpacity="0.8"
                                    />
                                    <stop
                                      offset="30%"
                                      stopColor={s.fillColor}
                                      stopOpacity="0.4"
                                    />
                                    <stop
                                      offset="50%"
                                      stopColor={s.fillColor}
                                      stopOpacity="0.7"
                                    />
                                    <stop
                                      offset="100%"
                                      stopColor={s.fillColor}
                                      stopOpacity="0.2"
                                    />
                                  </linearGradient>
                                  <filter
                                    id={`gem-shine-${s.id}`}
                                    x="-50%"
                                    y="-50%"
                                    width="200%"
                                    height="200%"
                                  >
                                    <feGaussianBlur
                                      in="SourceAlpha"
                                      stdDeviation="4"
                                      result="blur"
                                    />
                                    <feOffset
                                      in="blur"
                                      dx="2"
                                      dy="2"
                                      result="offsetBlur"
                                    />
                                    <feSpecularLighting
                                      in="blur"
                                      surfaceScale="5"
                                      specularConstant="1.5"
                                      specularExponent="40"
                                      lightingColor="#ffffff"
                                      result="specOut"
                                    >
                                      <fePointLight
                                        x="-5000"
                                        y="-10000"
                                        z="20000"
                                      />
                                    </feSpecularLighting>
                                    <feComposite
                                      in="specOut"
                                      in2="SourceAlpha"
                                      operator="in"
                                      result="specOut"
                                    />
                                    <feMorphology
                                      operator="erode"
                                      radius="2"
                                      in="SourceAlpha"
                                      result="eroded"
                                    />
                                    <feGaussianBlur
                                      in="eroded"
                                      stdDeviation="4"
                                      result="innerBlur"
                                    />
                                    <feComposite
                                      in="innerBlur"
                                      in2="eroded"
                                      operator="arithmetic"
                                      k2="2"
                                      k3="-1"
                                      result="innerGlow"
                                    />
                                    <feFlood
                                      floodColor="white"
                                      floodOpacity="0.5"
                                      result="lightFlood"
                                    />
                                    <feComposite
                                      in="lightFlood"
                                      in2="innerGlow"
                                      operator="in"
                                      result="innerHighlight"
                                    />
                                    <feMerge>
                                      <feMergeNode in="SourceGraphic" />
                                      <feMergeNode in="specOut" />
                                      <feMergeNode in="innerHighlight" />
                                    </feMerge>
                                  </filter>
                                </>
                              ) : s.clothType === "bead" ||
                                workspaceShapes.find((ws) => ws.id === s.id)
                                  ?.clothType === "bead" ? (
                                <>
                                  <radialGradient
                                    id={`bead-grad-${s.id}`}
                                    cx="35%"
                                    cy="35%"
                                    r="60%"
                                    fx="30%"
                                    fy="30%"
                                  >
                                    <stop
                                      offset="0%"
                                      stopColor="#ffffff"
                                      stopOpacity="0.9"
                                    />
                                    <stop
                                      offset="20%"
                                      stopColor={s.fillColor}
                                      stopOpacity="1"
                                    />
                                    <stop
                                      offset="50%"
                                      stopColor={s.fillColor}
                                      stopOpacity="1"
                                    />
                                    <stop
                                      offset="90%"
                                      stopColor="#000000"
                                      stopOpacity="0.6"
                                    />
                                    <stop
                                      offset="100%"
                                      stopColor="#000000"
                                      stopOpacity="0.8"
                                    />
                                  </radialGradient>
                                  <filter
                                    id={`bead-shine-${s.id}`}
                                    x="-50%"
                                    y="-50%"
                                    width="200%"
                                    height="200%"
                                  >
                                    <feGaussianBlur
                                      in="SourceAlpha"
                                      stdDeviation="2"
                                      result="blur"
                                    />
                                    <feSpecularLighting
                                      in="blur"
                                      surfaceScale="5"
                                      specularConstant="1.5"
                                      specularExponent="25"
                                      lightingColor="#ffffff"
                                      result="specOut"
                                    >
                                      <fePointLight
                                        x="-5000"
                                        y="-10000"
                                        z="20000"
                                      />
                                    </feSpecularLighting>
                                    <feComposite
                                      in="specOut"
                                      in2="SourceAlpha"
                                      operator="in"
                                      result="specOut"
                                    />
                                    <feDropShadow
                                      dx="2"
                                      dy="2"
                                      stdDeviation="2"
                                      floodColor="#000000"
                                      floodOpacity="0.5"
                                    />
                                    <feMerge>
                                      <feMergeNode in="SourceGraphic" />
                                      <feMergeNode in="specOut" />
                                    </feMerge>
                                  </filter>
                                </>
                              ) : getFabricImagePath(s.clothType) ? (
                                <filter id={`colorize-stroke-${s.id}`}>
                                  <feColorMatrix
                                    type="matrix"
                                    values="
                                  0.33 0.33 0.33 0 0
                                  0.33 0.33 0.33 0 0
                                  0.33 0.33 0.33 0 0
                                  0    0    0    1 0"
                                    result="gray"
                                  />
                                  <feFlood
                                    floodColor={s.fillColor}
                                    result="color"
                                  />
                                  <feBlend
                                    mode="hard-light"
                                    in="color"
                                    in2="gray"
                                  />
                                </filter>
                              ) : null}
                              {s.clothType !== "gem" && (
                                <pattern
                                  id={`pt-stroke-${s.id}`}
                                  patternUnits="userSpaceOnUse"
                                  width={
                                    getFabricImagePath(s.clothType) ? 150 : 40
                                  }
                                  height={
                                    getFabricImagePath(s.clothType) ? 150 : 40
                                  }
                                >
                                  {getFabricImagePath(s.clothType) ? (
                                    <image
                                      href={getFabricImagePath(s.clothType)!}
                                      x="0"
                                      y="0"
                                      width={150}
                                      height={150}
                                      preserveAspectRatio="xMidYMid slice"
                                      filter={`url(#colorize-stroke-${s.id})`}
                                    />
                                  ) : (
                                    <image
                                      href={generateTextureDataUrl(
                                        s.fillColor,
                                        normalizeFabric(
                                          s.clothType || "cotton",
                                        ),
                                        64,
                                      )}
                                      x="0"
                                      y="0"
                                      width={40}
                                      height={40}
                                      preserveAspectRatio="none"
                                    />
                                  )}
                                </pattern>
                              )}
                              {meshStroke && (
                                <clipPath id={`mesh-stroke-clip-${s.id}`}>
                                  <path
                                    d={generatePathData(
                                      s.points,
                                      s.closed ?? false,
                                    )}
                                    stroke="white"
                                    strokeWidth={Math.max(s.width * 3, 12)}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    fill={s.closed ? "white" : "none"}
                                  />
                                </clipPath>
                              )}
                            </defs>
                            {s.clothType === "gem" ? (
                              <path
                                d={generatePathData(
                                  s.points,
                                  s.closed ?? false,
                                )}
                                stroke={
                                  s.visible === false
                                    ? globalShowDots
                                      ? s.color
                                      : "transparent"
                                    : s.color
                                }
                                strokeWidth={s.width / 2}
                                fill={`url(#gem-grad-${s.id})`}
                                opacity={0.9}
                                onPointerDown={(e) => {
                                  if (activeTool === "fill") {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStep({
                                        type: "fill_shape",
                                        targetId: s.id,
                                        label: "Fill stroke",
                                        fillTargetKind: "stroke",
                                        clientX: e.clientX,
                                        clientY: e.clientY,
                                      });
                                    }
                                    saveForUndo();
                                    setStrokes((prev) =>
                                      prev.map((st) =>
                                        st.id === s.id
                                          ? {
                                              ...st,
                                              ...(keepOriginalColor
                                                ? {}
                                                : { baseFill: "#ffffff" }),
                                              fillColor: hexToRgba(
                                                activeColor,
                                                activeFillOpacity,
                                              ),
                                              clothType:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ),
                                            }
                                          : st,
                                      ),
                                    );
                                  } else if (
                                    activeTool === "cursor" &&
                                    !isLocked
                                  ) {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStepOnce({
                                        type: "drag_stroke",
                                        targetId: s.id,
                                        label: "Drag stroke",
                                      });
                                    }
                                    const c = getCoords(e);
                                    setDraggingStrokeId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    id: s.id,
                                    type: "stroke",
                                  });
                                }}
                                filter={`url(#gem-shine-${s.id})`}
                              />
                            ) : s.clothType &&
                              s.clothType.startsWith("asset:") ? (
                              <image
                                href={`/assets/${s.clothType.split(":")[1]}`}
                                x={Math.min(...s.points.map((p) => p.x))}
                                y={Math.min(...s.points.map((p) => p.y))}
                                width={
                                  Math.max(...s.points.map((p) => p.x)) -
                                  Math.min(...s.points.map((p) => p.x))
                                }
                                height={
                                  Math.max(...s.points.map((p) => p.y)) -
                                  Math.min(...s.points.map((p) => p.y))
                                }
                                onPointerDown={(e) => {
                                  if (activeTool === "fill") {
                                  } else if (
                                    activeTool === "cursor" &&
                                    !isLocked
                                  ) {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStepOnce({
                                        type: "drag_stroke",
                                        targetId: s.id,
                                        label: "Drag stroke",
                                      });
                                    }
                                    const c = getCoords(e);
                                    setDraggingStrokeId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    id: s.id,
                                    type: "stroke",
                                  });
                                }}
                              />
                            ) : s.clothType === "real-bead" ? (
                              <image
                                href="/assets/bead.png"
                                x={Math.min(...s.points.map((p) => p.x))}
                                y={Math.min(...s.points.map((p) => p.y))}
                                width={
                                  Math.max(...s.points.map((p) => p.x)) -
                                  Math.min(...s.points.map((p) => p.x))
                                }
                                height={
                                  Math.max(...s.points.map((p) => p.y)) -
                                  Math.min(...s.points.map((p) => p.y))
                                }
                                onPointerDown={(e) => {
                                  if (activeTool === "fill") {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStep({
                                        type: "fill_shape",
                                        targetId: s.id,
                                        label: "Fill stroke",
                                        fillTargetKind: "stroke",
                                        clientX: e.clientX,
                                        clientY: e.clientY,
                                      });
                                    }
                                    saveForUndo();
                                    setStrokes((prev) =>
                                      prev.map((st) =>
                                        st.id === s.id
                                          ? {
                                              ...st,
                                              ...(keepOriginalColor
                                                ? {}
                                                : { baseFill: "#ffffff" }),
                                              fillColor: hexToRgba(
                                                activeColor,
                                                activeFillOpacity,
                                              ),
                                              clothType:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ),
                                            }
                                          : st,
                                      ),
                                    );
                                  } else if (
                                    activeTool === "cursor" &&
                                    !isLocked
                                  ) {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStepOnce({
                                        type: "drag_stroke",
                                        targetId: s.id,
                                        label: "Drag stroke",
                                      });
                                    }
                                    const c = getCoords(e);
                                    setDraggingStrokeId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    id: s.id,
                                    type: "stroke",
                                  });
                                }}
                                preserveAspectRatio="none"
                              />
                            ) : s.clothType === "real-emerald" ? (
                              <image
                                href="/assets/emerald.png"
                                x={Math.min(...s.points.map((p) => p.x))}
                                y={Math.min(...s.points.map((p) => p.y))}
                                width={
                                  Math.max(...s.points.map((p) => p.x)) -
                                  Math.min(...s.points.map((p) => p.x))
                                }
                                height={
                                  Math.max(...s.points.map((p) => p.y)) -
                                  Math.min(...s.points.map((p) => p.y))
                                }
                                onPointerDown={(e) => {
                                  if (activeTool === "fill") {
                                    e.stopPropagation();
                                    saveForUndo();
                                    setStrokes((prev) =>
                                      prev.map((st) =>
                                        st.id === s.id
                                          ? {
                                              ...st,
                                              ...(keepOriginalColor
                                                ? {}
                                                : { baseFill: "#ffffff" }),
                                              fillColor: hexToRgba(
                                                activeColor,
                                                activeFillOpacity,
                                              ),
                                              clothType:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ),
                                            }
                                          : st,
                                      ),
                                    );
                                  } else if (
                                    activeTool === "cursor" &&
                                    !isLocked
                                  ) {
                                    e.stopPropagation();
                                    const c = getCoords(e);
                                    setDraggingStrokeId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    id: s.id,
                                    type: "stroke",
                                  });
                                }}
                                preserveAspectRatio="none"
                              />
                            ) : s.clothType === "bead" ||
                              workspaceShapes.find((ws) => ws.id === s.id)
                                ?.clothType === "bead" ? (
                              <path
                                d={generatePathData(
                                  s.points,
                                  s.closed ?? false,
                                )}
                                stroke="none"
                                fill={`url(#bead-grad-${s.id})`}
                                onPointerDown={(e) => {
                                  if (activeTool === "fill") {
                                    e.stopPropagation();
                                    saveForUndo();
                                    setStrokes((prev) =>
                                      prev.map((st) =>
                                        st.id === s.id
                                          ? {
                                              ...st,
                                              ...(keepOriginalColor
                                                ? {}
                                                : { baseFill: "#ffffff" }),
                                              fillColor: hexToRgba(
                                                activeColor,
                                                activeFillOpacity,
                                              ),
                                              clothType:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ),
                                            }
                                          : st,
                                      ),
                                    );
                                  } else if (
                                    activeTool === "cursor" &&
                                    !isLocked
                                  ) {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStepOnce({
                                        type: "drag_stroke",
                                        targetId: s.id,
                                        label: "Drag stroke",
                                      });
                                    }
                                    const c = getCoords(e);
                                    setDraggingStrokeId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    id: s.id,
                                    type: "stroke",
                                  });
                                }}
                                filter={`url(#bead-shine-${s.id})`}
                              />
                            ) : s.clothType === "button" ? (
                              <g
                                onPointerDown={(e) => {
                                  if (activeTool === "fill") {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStep({
                                        type: "fill_shape",
                                        targetId: s.id,
                                        label: "Fill stroke",
                                        fillTargetKind: "stroke",
                                        clientX: e.clientX,
                                        clientY: e.clientY,
                                      });
                                    }
                                    saveForUndo();
                                    setStrokes((prev) =>
                                      prev.map((st) =>
                                        st.id === s.id
                                          ? {
                                              ...st,
                                              ...(keepOriginalColor
                                                ? {}
                                                : { baseFill: "#ffffff" }),
                                              fillColor: hexToRgba(
                                                activeColor,
                                                activeFillOpacity,
                                              ),
                                              clothType:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ),
                                            }
                                          : st,
                                      ),
                                    );
                                  } else if (
                                    activeTool === "cursor" &&
                                    !isLocked
                                  ) {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStepOnce({
                                        type: "drag_stroke",
                                        targetId: s.id,
                                        label: "Drag stroke",
                                      });
                                    }
                                    const c = getCoords(e);
                                    setDraggingStrokeId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    id: s.id,
                                    type: "stroke",
                                  });
                                }}
                                opacity={s.visible === false ? 0.3 : 1}
                              >
                                <defs>
                                  <radialGradient
                                    id={`btn-grad-${s.id}`}
                                    cx="50%"
                                    cy="50%"
                                    r="50%"
                                    fx="50%"
                                    fy="50%"
                                  >
                                    <stop
                                      offset="70%"
                                      stopColor={s.fillColor}
                                    />
                                    <stop
                                      offset="95%"
                                      stopColor="#000000"
                                      stopOpacity="0.2"
                                    />
                                    <stop
                                      offset="100%"
                                      stopColor="#000000"
                                      stopOpacity="0.5"
                                    />
                                  </radialGradient>
                                  <filter id={`btn-shadow-${s.id}`}>
                                    <feDropShadow
                                      dx="1"
                                      dy="2"
                                      stdDeviation="1"
                                      floodOpacity="0.3"
                                    />
                                  </filter>
                                </defs>
                                <path
                                  d={generatePathData(s.points, true)}
                                  fill={`url(#btn-grad-${s.id})`}
                                  stroke={s.color}
                                  strokeWidth={1}
                                  filter={`url(#btn-shadow-${s.id})`}
                                />
                                <path
                                  d={generatePathData(s.points, true)}
                                  fill="none"
                                  stroke="white"
                                  strokeWidth={2}
                                  strokeOpacity="0.3"
                                  transform="scale(0.95)"
                                  transform-origin="center"
                                />
                              </g>
                            ) : (
                              <>
                                {meshStroke ? (
                                  <g
                                    clipPath={`url(#mesh-stroke-clip-${s.id})`}
                                    opacity={s.visible === false ? 0.3 : 1}
                                  >
                                    <rect
                                      x={meshMinX}
                                      y={meshMinY}
                                      width={meshPatternWidth}
                                      height={meshPatternHeight}
                                      fill="transparent"
                                    />
                                    {Array.from(
                                      { length: meshPattern.horizontalLines },
                                      (_, idx) => {
                                        const y =
                                          meshMinY +
                                          ((idx + 1) * meshPatternHeight) /
                                            (meshPattern.horizontalLines + 1);
                                        return (
                                          <line
                                            key={`mesh-grid-h-${s.id}-${idx}`}
                                            x1={meshMinX}
                                            y1={y}
                                            x2={meshMaxX}
                                            y2={y}
                                            stroke={s.color}
                                            strokeWidth={Math.max(
                                              1.5,
                                              s.width * 0.45,
                                            )}
                                            strokeDasharray={
                                              s.visible === false
                                                ? "5,5"
                                                : undefined
                                            }
                                            strokeLinecap="round"
                                          />
                                        );
                                      },
                                    )}
                                    {Array.from(
                                      { length: meshPattern.verticalLines },
                                      (_, idx) => {
                                        const x =
                                          meshMinX +
                                          ((idx + 1) * meshPatternWidth) /
                                            (meshPattern.verticalLines + 1);
                                        return (
                                          <line
                                            key={`mesh-grid-v-${s.id}-${idx}`}
                                            x1={x}
                                            y1={meshMinY}
                                            x2={x}
                                            y2={meshMaxY}
                                            stroke={s.color}
                                            strokeWidth={Math.max(
                                              1.5,
                                              s.width * 0.45,
                                            )}
                                            strokeDasharray={
                                              s.visible === false
                                                ? "5,5"
                                                : undefined
                                            }
                                            strokeLinecap="round"
                                          />
                                        );
                                      },
                                    )}
                                  </g>
                                ) : (
                                  <path
                                    d={generatePathData(
                                      s.points,
                                      s.closed ?? false,
                                    )}
                                    stroke={
                                      s.visible === false
                                        ? globalShowDots
                                          ? s.color
                                          : "transparent"
                                        : s.color
                                    }
                                    strokeWidth={s.width}
                                    fill={`url(#pt-stroke-${s.id})`}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeDasharray={
                                      s.visible === false ? "5,5" : undefined
                                    }
                                    opacity={s.visible === false ? 0.3 : 1}
                                  />
                                )}
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            {meshStroke && (
                              <defs>
                                <clipPath id={`mesh-stroke-clip-${s.id}`}>
                                  <path
                                    d={generatePathData(
                                      s.points,
                                      s.closed ?? false,
                                    )}
                                    stroke="white"
                                    strokeWidth={Math.max(s.width * 3, 12)}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    fill={s.closed ? "white" : "none"}
                                  />
                                </clipPath>
                              </defs>
                            )}
                            {meshStroke ? (
                              <g
                                onPointerDown={(e) => {
                                  if (activeTool === "fill") {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStep({
                                        type: "fill_shape",
                                        targetId: s.id,
                                        label: "Fill stroke",
                                        fillTargetKind: "stroke",
                                        clientX: e.clientX,
                                        clientY: e.clientY,
                                      });
                                    }
                                    saveForUndo();
                                    setStrokes((prev) =>
                                      prev.map((st) =>
                                        st.id === s.id
                                          ? {
                                              ...st,
                                              ...(keepOriginalColor
                                                ? {}
                                                : { baseFill: "#ffffff" }),
                                              fillColor: hexToRgba(
                                                activeColor,
                                                activeFillOpacity,
                                              ),
                                              clothType:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ),
                                              strokeStyle:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ) === "mesh"
                                                  ? "mesh"
                                                  : st.strokeStyle,
                                              meshPattern:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ) === "mesh"
                                                  ? {
                                                      horizontalLines:
                                                        meshHorizontalLines,
                                                      verticalLines:
                                                        meshVerticalLines,
                                                    }
                                                  : st.meshPattern,
                                            }
                                          : st,
                                      ),
                                    );
                                    setShowColorPanel(false);
                                  } else if (
                                    activeTool === "cursor" &&
                                    !isLocked
                                  ) {
                                    e.stopPropagation();
                                    const c = getCoords(e);
                                    setDraggingStrokeId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    id: s.id,
                                    type: "stroke",
                                  });
                                }}
                              >
                                <g
                                  clipPath={`url(#mesh-stroke-clip-${s.id})`}
                                  opacity={s.visible === false ? 0.3 : 1}
                                >
                                  <rect
                                    x={meshMinX}
                                    y={meshMinY}
                                    width={meshPatternWidth}
                                    height={meshPatternHeight}
                                    fill="transparent"
                                  />
                                  {Array.from(
                                    { length: meshPattern.horizontalLines },
                                    (_, idx) => {
                                      const y =
                                        meshMinY +
                                        ((idx + 1) * meshPatternHeight) /
                                          (meshPattern.horizontalLines + 1);
                                      return (
                                        <line
                                          key={`mesh-basic-h-${s.id}-${idx}`}
                                          x1={meshMinX}
                                          y1={y}
                                          x2={meshMaxX}
                                          y2={y}
                                          stroke={s.color}
                                          strokeWidth={Math.max(
                                            1.5,
                                            s.width * 0.45,
                                          )}
                                          strokeDasharray={
                                            s.visible === false
                                              ? "5,5"
                                              : undefined
                                          }
                                          strokeLinecap="round"
                                        />
                                      );
                                    },
                                  )}
                                  {Array.from(
                                    { length: meshPattern.verticalLines },
                                    (_, idx) => {
                                      const x =
                                        meshMinX +
                                        ((idx + 1) * meshPatternWidth) /
                                          (meshPattern.verticalLines + 1);
                                      return (
                                        <line
                                          key={`mesh-basic-v-${s.id}-${idx}`}
                                          x1={x}
                                          y1={meshMinY}
                                          x2={x}
                                          y2={meshMaxY}
                                          stroke={s.color}
                                          strokeWidth={Math.max(
                                            1.5,
                                            s.width * 0.45,
                                          )}
                                          strokeDasharray={
                                            s.visible === false
                                              ? "5,5"
                                              : undefined
                                          }
                                          strokeLinecap="round"
                                        />
                                      );
                                    },
                                  )}
                                </g>
                              </g>
                            ) : (
                              <path
                                d={generatePathData(
                                  s.points,
                                  s.closed ?? false,
                                )}
                                stroke={
                                  s.visible === false
                                    ? globalShowDots
                                      ? s.color
                                      : "transparent"
                                    : s.color
                                }
                                strokeWidth={s.width}
                                fill={s.fillColor || "transparent"}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeDasharray={
                                  s.visible === false ? "5,5" : undefined
                                }
                                opacity={s.visible === false ? 0.3 : 1}
                                onPointerDown={(e) => {
                                  if (activeTool === "fill") {
                                    e.stopPropagation();
                                    if (tutorialRecording) {
                                      recordTutorialStep({
                                        type: "fill_shape",
                                        targetId: s.id,
                                        label: "Fill stroke",
                                        fillTargetKind: "stroke",
                                        clientX: e.clientX,
                                        clientY: e.clientY,
                                      });
                                    }
                                    saveForUndo();
                                    setStrokes((prev) =>
                                      prev.map((st) =>
                                        st.id === s.id
                                          ? {
                                              ...st,
                                              ...(keepOriginalColor
                                                ? {}
                                                : { baseFill: "#ffffff" }),
                                              fillColor: hexToRgba(
                                                activeColor,
                                                activeFillOpacity,
                                              ),
                                              clothType:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ),
                                              strokeStyle:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ) === "mesh"
                                                  ? "mesh"
                                                  : st.strokeStyle,
                                              meshPattern:
                                                normalizeFabric(
                                                  selectedClothType,
                                                ) === "mesh"
                                                  ? {
                                                      horizontalLines:
                                                        meshHorizontalLines,
                                                      verticalLines:
                                                        meshVerticalLines,
                                                    }
                                                  : st.meshPattern,
                                            }
                                          : st,
                                      ),
                                    );
                                    setShowColorPanel(false);
                                  } else if (
                                    activeTool === "cursor" &&
                                    !isLocked
                                  ) {
                                    e.stopPropagation();
                                    const c = getCoords(e);
                                    setDraggingStrokeId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    id: s.id,
                                    type: "stroke",
                                  });
                                }}
                              />
                            )}
                          </>
                        )}
                        {globalShowDots &&
                          s.points.map((p) => (
                            <circle
                              key={p.id}
                              cx={p.x}
                              cy={p.y}
                              r={8}
                              fill={s.color}
                              onPointerDown={(e) => {
                                if (activeTool === "cursor") {
                                  e.stopPropagation();
                                  setDraggingStrokeDot({
                                    strokeId: s.id,
                                    dotId: p.id,
                                  });
                                }
                              }}
                            />
                          ))}
                        {globalShowDots &&
                          (() => {
                            const allX = s.points.map((p) => p.x);
                            const allY = s.points.map((p) => p.y);
                            const maxX = Math.max(...allX);
                            const maxY = Math.max(...allY);
                            const minX = Math.min(...allX);
                            const minY = Math.min(...allY);
                            const centerX = (minX + maxX) / 2;
                            return (
                              <>
                                <rect
                                  x={maxX + 10}
                                  y={maxY + 10}
                                  width={45}
                                  height={45}
                                  fill="#f97316"
                                  rx={4}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    const c = getCoords(e);
                                    if (tutorialRecording) {
                                      recordTutorialStep({
                                        type: "resize_item",
                                        targetId: s.id,
                                        label: "Resize stroke",
                                        clientX: c.rx,
                                        clientY: c.ry,
                                        canvasX: c.x,
                                        canvasY: c.y,
                                      });
                                      pendingResizeRecordingRef.current = {
                                        targetId: s.id,
                                        timestamp: Date.now(),
                                      };
                                    }
                                    setResizingId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }}
                                />
                                <circle
                                  cx={centerX}
                                  cy={minY - 30}
                                  r={20}
                                  fill="#10b981"
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    const c = getCoords(e);
                                    setRotatingId(s.id);
                                    setDragOffset({ x: c.x, y: c.y });
                                  }}
                                />
                              </>
                            );
                          })()}
                        </g>
                      </g>
                    );
                  }
                })}

              {globalShowDots &&
                dotClusters.map((cluster) => {
                  const points = cluster.members
                    .map((member) => {
                      if (member.kind === "shape") {
                        const shape = workspaceShapes.find(
                          (item) => item.id === member.itemId,
                        );
                        const dot = shape?.dots.find(
                          (item) => item.id === member.dotId,
                        );
                        return shape && dot
                          ? {
                              x: shape.position.x + dot.x * shape.scale,
                              y: shape.position.y + dot.y * shape.scale,
                            }
                          : null;
                      }
                      const stroke = strokes.find(
                        (item) => item.id === member.itemId,
                      );
                      const point = stroke?.points.find(
                        (item) => item.id === member.dotId,
                      );
                      return point ? { x: point.x, y: point.y } : null;
                    })
                    .filter(
                      (point): point is { x: number; y: number } => !!point,
                    );

                  if (points.length === 0) return null;

                  const centerX =
                    points.reduce((sum, point) => sum + point.x, 0) /
                    points.length;
                  const centerY =
                    points.reduce((sum, point) => sum + point.y, 0) /
                    points.length;

                  return (
                    <circle
                      key={cluster.id}
                      cx={centerX}
                      cy={centerY}
                      r={12}
                      fill="#f59e0b"
                      stroke="#ffffff"
                      strokeWidth={2}
                      opacity={0.95}
                      onPointerDown={(e) => {
                        if (activeTool !== "cursor" || isLocked) return;
                        e.stopPropagation();
                        setDraggingDotClusterId(cluster.id);
                        setDragOffset({ x: centerX, y: centerY });
                      }}
                    />
                  );
                })}

              {activeTool === "scissor" && scissorDots.length > 0 && (
                <g pointerEvents="none">
                  {scissorDots.length > 2 && (
                    <polygon
                      points={scissorDots.map((d) => `${d.x},${d.y}`).join(" ")}
                      fill="rgba(168, 85, 247, 0.4)"
                      stroke="#c084fc"
                      strokeWidth="2"
                      strokeDasharray="4 4"
                    />
                  )}
                  {scissorDots.length <= 2 && scissorDots.length > 1 && (
                    <polyline
                      points={scissorDots.map((d) => `${d.x},${d.y}`).join(" ")}
                      fill="none"
                      stroke="#c084fc"
                      strokeWidth="2"
                      strokeDasharray="4 4"
                    />
                  )}
                  {scissorDots.map((dot, i) => (
                    <circle
                      key={`sc-${i}`}
                      cx={dot.x}
                      cy={dot.y}
                      r={4}
                      fill="#a855f7"
                      stroke="white"
                      strokeWidth="1.5"
                    />
                  ))}
                </g>
              )}

              {selectionRect && (
                <rect
                  x={Math.min(selectionRect.x1, selectionRect.x2)}
                  y={Math.min(selectionRect.y1, selectionRect.y2)}
                  width={Math.abs(selectionRect.x2 - selectionRect.x1)}
                  height={Math.abs(selectionRect.y2 - selectionRect.y1)}
                  fill="rgba(59, 130, 246, 0.12)"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  strokeDasharray="8 6"
                />
              )}
            </svg>
          </div>
        </main>
      </div>

      <SubmissionModal
        isOpen={showSubmissionModal}
        onClose={() => setShowSubmissionModal(false)}
        getDesignImage={async () => (await getClickedDesignImage()) ?? getDesignImage()}
      />

      {showPartPainter && renderedWorkspaceImg && (
        <GarmentPartPainter
          imageSrc={renderedWorkspaceImg}
          // Garments only (jewellery goes straight to its try-on): extract the garment, find and hide its back
          extractAndBack
          onImageChange={(src) => setRenderedWorkspaceImg(src)}
          onSave={(maskDataUrl) => {
            setGarmentPartMask(maskDataUrl);
          }}
          continueLabel={
            tryOnSource === "webcam"
              ? "Continue to Webcam →"
              : "Continue to Photo →"
          }
          onContinue={() => {
            setShowPartPainter(false);
            setShowTryOn(true);
          }}
          onClose={() => {
            setShowPartPainter(false);
            setRenderedWorkspaceImg(null);
          }}
        />
      )}

      {showTryOn && (
        <div className="fixed inset-0 z-[1200] bg-slate-900/70 backdrop-blur-sm">
          <div
            className="h-full w-full overflow-y-scroll overscroll-contain"
            style={{
              scrollbarGutter: "stable both-edges",
              WebkitOverflowScrolling: "touch",
            }}
          >
            <div className="min-h-full w-full flex flex-col p-2 sm:p-4 lg:p-6">
              <div className="w-full max-w-6xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col min-h-[calc(100dvh-1rem)] sm:min-h-[calc(100dvh-2rem)] lg:min-h-[calc(100dvh-3rem)]">
                <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-3 sm:px-5 py-3 border-b border-slate-200 bg-white/95 backdrop-blur rounded-t-2xl">
                  <div>
                    <h3 className="text-xs sm:text-sm font-black uppercase tracking-wide text-slate-800">
                      {tryOnMode === "garment" ? "Garment Try-On" : tryOnSource === "webcam"
                        ? "Live Device Try-On"
                        : "Photo Try-On"}
                    </h3>
                    <p className="text-[10px] sm:text-xs text-slate-500">
                      {tryOnMode === "garment" ? "Live and photo fitting with your Studio design" : tryOnSource === "webcam"
                        ? "Full-screen webcam preview with mobile scrolling support"
                        : "Upload a photo of yourself to preview the design"}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setShowTryOn(false);
                      setRenderedWorkspaceImg(null);
                    }}
                    className="shrink-0 px-3 sm:px-4 py-2 rounded-xl text-[10px] sm:text-xs font-black uppercase text-white bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-600 hover:to-red-700"
                  >
                    Close
                  </button>
                </div>

                <div
                  className="flex-1 overflow-y-scroll p-2 sm:p-4 lg:p-6"
                  style={{
                    scrollbarGutter: "stable both-edges",
                    WebkitOverflowScrolling: "touch",
                  }}
                >
                  {renderedWorkspaceImg ? (
                    <div className="w-full max-w-5xl mx-auto">
                      {tryOnMode === "garment" ? <TryOnWorkspace
                        key={`mesh-${renderedWorkspaceImg.length}-${renderedWorkspaceImg.slice(-64)}`}
                        embedded
                        selectedImageSrc={renderedWorkspaceImg}
                        initialMode={tryOnSource === "photo" ? "photo" : "live"}
                        partMaskSrc={garmentPartMask}
                      /> : <NecklaceTryOn
                        key={`${renderedWorkspaceImg.length}-${renderedWorkspaceImg.slice(-64)}`}
                        selectedImageSrc={renderedWorkspaceImg}
                        mode={tryOnMode}
                        inputSource={tryOnSource}
                        partMaskSrc={garmentPartMask}
                        onClose={() => {
                          setShowTryOn(false);
                          setRenderedWorkspaceImg(null);
                        }}
                      />}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500 py-8 text-center">
                      Preparing modified PNG for try-on...
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
type DrapeProfile = {
  shoulderY: number;
  topY: number;
  centerX: number;
  shoulderWidth: number;
  bustWidth: number;
  waistWidth: number;
  hipWidth: number;
  garmentWidth: number;
};

type DrapeFrameCallback = (frameUrl: string, progress: number) => void;

const applyDrapeEffect = (
  sourceCanvas: HTMLCanvasElement,
  profile?: DrapeProfile,
  onFrame?: DrapeFrameCallback,
): Promise<string> => {
  return new Promise((resolve) => {
    const dW = sourceCanvas.width;
    const dH = sourceCanvas.height;
    const sourceCtx = sourceCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    const sourceData = sourceCtx?.getImageData(0, 0, dW, dH);
    const out = document.createElement("canvas");
    out.width = dW;
    out.height = dH;
    const ctx = out.getContext("2d");

    if (!ctx || !sourceData) {
      resolve(sourceCanvas.toDataURL("image/png"));
      return;
    }

    const outData = ctx.createImageData(dW, dH);
    const clamp = (value: number, min: number, max: number) =>
      Math.max(min, Math.min(max, value));
    const alphaThreshold = 8;
    const centerX = profile?.centerX ?? dW / 2;
    const shoulderY = profile?.shoulderY ?? dH * 0.12;
    const topY = profile?.topY ?? 0;
    const shoulderWidth = Math.max(1, profile?.shoulderWidth ?? dW * 0.42);
    const bustWidth = Math.max(1, profile?.bustWidth ?? shoulderWidth * 1.12);
    const waistWidth = Math.max(1, profile?.waistWidth ?? shoulderWidth * 0.86);
    const hipWidth = Math.max(1, profile?.hipWidth ?? shoulderWidth * 0.98);
    const garmentWidth = Math.max(1, profile?.garmentWidth ?? sourceData.width);
    const garmentWidthRatio = clamp(
      garmentWidth / Math.max(1, sourceData.width),
      0.6,
      1.6,
    );

    const bodyWidthAt = (y: number) => {
      const t = clamp((y - topY) / Math.max(1, dH - topY), 0, 1);
      if (t < 0.25) {
        return shoulderWidth + (bustWidth - shoulderWidth) * (t / 0.25);
      }
      if (t < 0.6) {
        return bustWidth + (waistWidth - bustWidth) * ((t - 0.25) / 0.35);
      }
      return waistWidth + (hipWidth - waistWidth) * ((t - 0.6) / 0.4);
    };

    const getSourceAlphaRow = (row: number) => {
      let left = -1;
      let right = -1;
      for (let x = 0; x < sourceData.width; x++) {
        const alpha = sourceData.data[(row * sourceData.width + x) * 4 + 3];
        if (alpha > alphaThreshold) {
          if (left === -1) left = x;
          right = x;
        }
      }
      return { left, right };
    };

    const heightBias = clamp((shoulderY - topY) / Math.max(1, dH), 0.05, 0.22);
    const totalFrames = onFrame ? 14 : 1;
    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const waitForFrame = () =>
      new Promise<void>((resolveFrame) =>
        requestAnimationFrame(() => resolveFrame()),
      );

    const renderFrame = (progress: number) => {
      outData.data.fill(0);

      for (let y = 0; y < dH; y++) {
        const rowAlpha = getSourceAlphaRow(y);
        if (rowAlpha.left === -1 || rowAlpha.right === -1) continue;

        const bodyWidth = bodyWidthAt(y);
        const garmentRowWidth = rowAlpha.right - rowAlpha.left + 1;
        const widthRatio = bodyWidth / garmentRowWidth;
        const mismatch = Math.abs(garmentRowWidth - bodyWidth) / bodyWidth;
        const tearLimit =
          (y < shoulderY ? 1.8 : 2.3) +
          Math.max(0, garmentWidthRatio - 1) * 0.25;

        if (mismatch > tearLimit) {
          continue;
        }

        const normalizedY = clamp((y - topY) / Math.max(1, dH - topY), 0, 1);
        const rowProgress = clamp((progress - normalizedY * 0.9) / 0.22, 0, 1);
        const pullDown =
          (1 - Math.cos(normalizedY * Math.PI)) * dH * heightBias;
        const settleY = clamp(Math.round(y + pullDown), 0, dH - 1);
        const startY = clamp(Math.round(y - dH * 0.18), 0, dH - 1);
        const rowY = clamp(
          Math.round(startY + (settleY - startY) * rowProgress),
          0,
          dH - 1,
        );
        const settleWidth = Math.max(
          1,
          bodyWidth * (0.92 + normalizedY * 0.14),
        );
        const halfWidth = settleWidth / 2;

        for (let x = 0; x < dW; x++) {
          const targetOffset = x - centerX;
          const sourceXFloat =
            centerX + targetOffset / (widthRatio <= 0 ? 1 : widthRatio);
          const sourceX = Math.round(sourceXFloat);
          const sourceY = clamp(
            Math.round(y - normalizedY * (shoulderY - topY) * 0.15),
            0,
            dH - 1,
          );

          if (sourceX < 0 || sourceX >= sourceData.width) continue;

          const srcAlpha =
            sourceData.data[(sourceY * sourceData.width + sourceX) * 4 + 3];
          if (srcAlpha <= alphaThreshold) continue;

          const withinBody = Math.abs(targetOffset) <= halfWidth;
          const bunchFactor =
            widthRatio < 1
              ? 1 + (1 - widthRatio) * (0.5 * garmentWidthRatio)
              : 1 -
                Math.min(0.18, ((widthRatio - 1) * 0.12) / garmentWidthRatio);
          const drawX = clamp(
            Math.round(centerX + targetOffset * bunchFactor),
            0,
            dW - 1,
          );
          const drawY = clamp(
            rowY +
              Math.round(
                (Math.abs(targetOffset) / Math.max(1, dW)) *
                  (y > shoulderY ? 4 : 2) *
                  rowProgress,
              ),
            0,
            dH - 1,
          );

          if (!withinBody && normalizedY < 0.12) {
            continue;
          }

          const outIdx = (drawY * dW + drawX) * 4;
          const srcIdx = (sourceY * sourceData.width + sourceX) * 4;
          outData.data[outIdx] = sourceData.data[srcIdx];
          outData.data[outIdx + 1] = sourceData.data[srcIdx + 1];
          outData.data[outIdx + 2] = sourceData.data[srcIdx + 2];
          outData.data[outIdx + 3] = sourceData.data[srcIdx + 3];
        }
      }
    };

    const run = async () => {
      let finalUrl = sourceCanvas.toDataURL("image/png");

      for (let frame = 0; frame < totalFrames; frame++) {
        const rawProgress = totalFrames === 1 ? 1 : frame / (totalFrames - 1);
        const progress = easeInOutCubic(rawProgress);
        renderFrame(progress);
        ctx.putImageData(outData, 0, 0);
        finalUrl = out.toDataURL("image/png");
        onFrame?.(finalUrl, progress);

        if (frame < totalFrames - 1) {
          await waitForFrame();
        }
      }

      resolve(finalUrl);
    };

    void run();
  });
};
