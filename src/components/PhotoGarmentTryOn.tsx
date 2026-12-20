"use client";

/* eslint-disable @next/next/no-img-element -- Local object URLs and measurement previews must retain their original pixels. */

//useState used to store info that can change
//React updates the state and re-renders
//useRef used to store info that doesn't change
//useEffect used to run code after the component renders
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as THREE from "three";
import Link from "next/link";
import {
  DEFAULT_WAIST_POSITION,
  makeWarpWeights,
  MAX_GARMENT_LENGTH,
  MIN_GARMENT_LENGTH,
  parsePersonLandmarkJson,
  warpGridVertex,
} from "../lib/overlayWarp";
import {
  getLandmarkShirtFit,
  keepWarpTrianglesOpen,
  makeSleeveWeights,
  warpSeparateSleeveMesh,
  warpSleeveMesh,
} from "../lib/shirtLandmarkFit";
import { getLandmarkWaistWeight } from "../lib/shirtLandmarkTorso";
import { coverClothes, type ClothesMask, type TorsoReach } from "../lib/bodyCover";
import { withSilhouette, type BodyMask } from "../lib/silhouetteArms";
import { mirrored, paintSleeveAlongArm, sleevePiece, type Pixels } from "../lib/sleeveOnArm";
import GarmentPartPainter from "./GarmentPartPainter";
import PhotoTryOnLayer from "./PhotoTryOnLayer";
import BodyLandmarkOverlay from "./BodyLandmarkOverlay";
import { detectPersonForFit, getPersonPhotoSource } from "../lib/personPhotoAnalysis";
import { measureBody, withKnownWaist, type BodyMeasurements } from "../lib/bodyMeasurements";
import {
  cutOutNeckOpening,
  extractGarmentVertexParts,
  getVisibleGarmentTriangles,
  measureGarmentMask,
  splitSleeveTextures,
  type GarmentMeasurements,
} from "../lib/garmentBounds";

const buttonStyle: CSSProperties = {
  background: "#292524", color: "#fff", border: "1px solid #292524",
  borderRadius: 6, padding: "10px 14px", cursor: "pointer", margin: "6px 0",
};
// (The garment's arm parts, sleeves and drapes, laid all along the wearer's arms, its body on their body; the
// wearer's arm under a sleeve isn't drawn over it)
const DEFAULT_SLEEVE_STRENGTH = 1;
/** The wearer's silhouette from the person parse: 1 their clothes, 2 their skin */
function bodyMaskOf(parse: { human: ArrayLike<number>; image: { width: number; height: number } }): BodyMask {
  const mask = new Uint8Array(parse.human.length);
  for (let i = 0; i < mask.length; i++) mask[i] = parse.human[i] === HUMAN_CLOTHES ? 1 : parse.human[i] === HUMAN_SKIN ? 2 : 0;
  return { width: parse.image.width, height: parse.image.height, mask };
}
/** A sleeve this many times as long as the arm, or more, hangs (a drape) */
const HANGING_SLEEVE = 1.4;
/** The person parse's classes for clothes and for skin */
const HUMAN_CLOTHES = 4;
const HUMAN_SKIN = 2;
const DEFAULT_SLEEVE_SPREAD = 0.75;
const SLEEVE_SIDES = ["left", "right"] as const;

type Placement = ReturnType<typeof getLandmarkShirtFit>["placement"];
type SleeveSide = (typeof SLEEVE_SIDES)[number];
type GarmentMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
type SeparateSleeve = { mesh: GarmentMesh; triangles: number[] };
type LoadedImage = { image: HTMLImageElement; name: string };
type LoadedGarment = LoadedImage & { request: number };
type LengthWarp = {
  scale: number;
  scaleAbove?: number;
  anchor?: { y: number; shoulderLineSlope?: number };
};
const imageTypes = "image/png,image/jpeg,image/webp";

function FilePicker({ label, accept, loadedName, disabled, onSelect }: {
  label: string;
  accept: string;
  loadedName?: string;
  disabled?: boolean;
  onSelect: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const statusId = useId();

  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, margin: "8px 0" }}>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // Clear the picker so choosing the same file again triggers a change.
          event.currentTarget.value = "";
          if (file) onSelect(file);
        }}
      />
      <button
        type="button"
        className="rounded border border-stone-400 bg-white px-2 py-1 disabled:opacity-50"
        disabled={disabled}
        aria-describedby={statusId}
        onClick={() => inputRef.current?.click()}
      >
        {label}
      </button>
      <span id={statusId} aria-live="polite" style={{ overflowWrap: "anywhere" }}>
        {loadedName ?? "No file loaded"}
      </span>
    </div>
  );
}

export default function PhotoGarmentTryOn({ embedded = false, selectedImageSrc, partMaskSrc = null, hemOnBody = null, onGarmentFile, studioGarment = false, extraction }: {
  embedded?: boolean; selectedImageSrc?: string; partMaskSrc?: string | null;
  // Where the garment's hem was on the person wearing it in its photo (a place on the body, see bodyLength): it
  // goes to the same place on the wearer
  hemOnBody?: number | null;
  // The garment is the Studio's design, passed on: no garment picker
  studioGarment?: boolean;
  // When given, a garment image chosen here goes to it (the try-on page's garment extraction and back detection)
  // instead of straight onto the photo; the garment comes back through selectedImageSrc
  onGarmentFile?: (file: File) => void;
  // The garment extraction (the try-on page's), shown under the garment picker
  extraction?: ReactNode;
} = {}) {
  //references to HTML elements and Three.js objects
  const mountRef = useRef<HTMLDivElement>(null);
  const meshRef = useRef<GarmentMesh | null>(null);
  const separateSleevesRef = useRef<Partial<Record<SleeveSide, SeparateSleeve>>>({});
  //store the original, unwarped grid points so we can warp them again when the sliders change
  const originalRef = useRef<Float32Array | null>(null); //the grid's original, unwarped points
  const visibleTrianglesRef = useRef(new WeakMap<THREE.PlaneGeometry, number[]>());
  const renderRef = useRef<() => void>(() => {}); //stores function used to redraw the scene
  const objectUrlsRef = useRef(new Set<string>());
  const imageRequestsRef = useRef({ person: 0, garment: 0 });
  const shoulderJsonRequestRef = useRef(0);
  const maskRequestRef = useRef(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [rendererError, setRendererError] = useState<string | null>(null);
  //stores the uploaded person and garment imgs
  const [personAsset, setPerson] = useState<LoadedImage | null>(null);
  const [garmentAsset, setGarment] = useState<LoadedGarment | null>(null);
  const [shoulderJson, setShoulderJson] = useState<{
    data: ReturnType<typeof parsePersonLandmarkJson>;
    name: string;
  } | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [showBodyPoints, setShowBodyPoints] = useState(false);
  const [shoulderJsonError, setShoulderJsonError] = useState<string | null>(null);
  //controls whether the garment editing window is open
  //garment segmentation
  const [showPartPainter, setShowPartPainter] = useState(false);
  const [measurements, setMeasurements] = useState<GarmentMeasurements | null>(null);
  const [isAnalyzingMask, setIsAnalyzingMask] = useState(false);
  const [maskAnalysisError, setMaskAnalysisError] =
    useState<string | null>(null);
  //placement controls
  const [x, setX] = useState(0.5); //horizontal
  const [y, setY] = useState(0.35); //vertical
  const [scale, setScale] = useState(0.5); //garment size
  const [rotation, setRotation] = useState(0); //garment rotation in deg
  const [fittedPlacement, setFittedPlacement] = useState<Placement | null>(null);
  //warp parameters
  const [waistOverride, setWaist] = useState<number | null>(null);
  const [waistPositionOverride, setWaistPosition] = useState<number | null>(null);
  const [lengthWarp, setLengthWarp] = useState<LengthWarp>({ scale: 1 });
  const [hem, setHem] = useState(0);       //how much the bottom edge widens (negative = narrows)
  const [slope, setSlope] = useState(0);   //how much the shoulders droop toward the sleeves
  const [sleeveStrengthOverride, setSleeveStrength] = useState<number | null>(null);
  const [sleeveSpread, setSleeveSpread] = useState(DEFAULT_SLEEVE_SPREAD);
  const [landmarkFit, setLandmarkFit] = useState<ReturnType<typeof getLandmarkShirtFit> | null>(null);
  const followsWrist = landmarkFit?.leftSleeve?.followsWrist || landmarkFit?.rightSleeve?.followsWrist;
  const sleeveStrength = sleeveStrengthOverride ?? (followsWrist ? 1 : DEFAULT_SLEEVE_STRENGTH);
  const separateLeftSleeve = Boolean(landmarkFit?.leftSleeve?.overlapsTorso);
  const separateRightSleeve = Boolean(landmarkFit?.rightSleeve?.overlapsTorso);
  const [coveredSleeves, setCoveredSleeves] = useState({ left: false, right: false });
  // Only stretchy or elastic fabric is drawn in to the wearer's waist; other fabric hangs as it is (widened
  // where the wearer's wider, never narrowed)
  const [stretchy, setStretchy] = useState(false);
  // The garment's body widened to cover the wearer's own clothes, edge to edge (on by default)
  const [coverOwn, setCoverOwn] = useState(true);
  // The garment's arm parts put onto the wearer's arms, in their arms' own shape and size
  const [sleevesOnArms, setSleevesOnArms] = useState(true);
  const sleeveCanvasRef = useRef<HTMLCanvasElement>(null);
  // The wearer's own clothes in the photo, and how far their torso reaches (from the last fit)
  const [clothesMask, setClothesMask] = useState<{ person: HTMLImageElement; mask: ClothesMask } | null>(null);
  const [torsoReach, setTorsoReach] = useState<TorsoReach | null>(null);
  const fittedWaist = landmarkFit?.waistNarrowing ?? 0;
  const waist = waistOverride ?? (stretchy ? fittedWaist : Math.min(0, fittedWaist));
  const waistPosition = waistPositionOverride ?? landmarkFit?.waistPosition ?? DEFAULT_WAIST_POSITION;
  const [showGrid, setShowGrid] = useState(false); //toggle grid visibility
  const [photoLayersOverride, setPhotoLayersOverride] = useState<boolean | null>(null);
  const person = personAsset?.image ?? null;
  const garment = garmentAsset?.image ?? null;
  // Measurements estimated from the person photo and the height entered (remembered on this device)
  const [heightCm, setHeightCm] = useState(() => (typeof window === "undefined" ? "" : window.localStorage.getItem("tryon-height-cm") ?? ""));
  const [measured, setMeasured] = useState<{ person: HTMLImageElement; height: number; result: BodyMeasurements | { error: string } } | null>(null);
  const height = Number(heightCm);
  const currentMeasured = measured && measured.person === person && measured.height === height ? measured.result : null;
  useEffect(() => {
    if (!person || !height) return;
    let cancelled = false;
    void getPersonPhotoSource(person)
      .then((source) => source.person)
      .then((parse) => {
        if (!cancelled) setMeasured({ person, height, result: measureBody(parse, height) });
      })
      .catch(() => {
        if (!cancelled) setMeasured({ person, height, result: { error: "Your body couldn't be found in this photo." } });
      });
    return () => { cancelled = true; };
  }, [person, height]);
  useEffect(() => {
    if (!person) return;
    let cancelled = false;
    void getPersonPhotoSource(person)
      .then((source) => source.person)
      .then((parse) => {
        if (cancelled) return;
        setClothesMask({ person, mask: bodyMaskOf(parse) });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [person]);
  const ownClothes = clothesMask && clothesMask.person === person ? clothesMask.mask : null;
  // The pose the garment was last fitted to, checked against the wearer's silhouette
  const [fittedPose, setFittedPose] = useState<ReturnType<typeof parsePersonLandmarkJson> | null>(null);
  // (An arm painted with the garment's arm fabric (see sleeveOnArm): the garment's own sleeve on that side taken
  // away, its fabric being on the arm now)
  const armPainted = (side: SleeveSide) => Boolean(
    sleevesOnArms && ownClothes && measurements?.mask && fittedPose?.shoulders[side] &&
    (fittedPose.elbows?.[side] || fittedPose.wrists?.[side]),
  );
  const hideLeftSleeve = Boolean(landmarkFit?.hiddenSleeves.left && sleeveStrength > 0) || armPainted("left");
  const hideRightSleeve = Boolean(landmarkFit?.hiddenSleeves.right && sleeveStrength > 0) || armPainted("right");
  // A waist measurement the person knows, if they give one: it sets the scale (and the other measurements)
  const [knownWaist, setKnownWaist] = useState(() => (typeof window === "undefined" ? "" : window.localStorage.getItem("tryon-waist") ?? ""));
  const [waistUnit, setWaistUnit] = useState<"in" | "cm">(() => (typeof window !== "undefined" && window.localStorage.getItem("tryon-waist-unit") === "cm" ? "cm" : "in"));
  const knownWaistCm = Number(knownWaist) * (waistUnit === "in" ? 2.54 : 1);
  const shownMeasured = currentMeasured && !("error" in currentMeasured) && knownWaistCm > 0
    ? withKnownWaist(currentMeasured, knownWaistCm)
    : currentMeasured;
  const changeKnownWaist = (value: string, unit: "in" | "cm") => {
    setKnownWaist(value);
    setWaistUnit(unit);
    window.localStorage.setItem("tryon-waist", value);
    window.localStorage.setItem("tryon-waist-unit", unit);
  };
  const changeHeight = (value: string) => {
    setHeightCm(value);
    window.localStorage.setItem("tryon-height-cm", value);
  };
  const canShowPhotoLayers = person !== null && garment !== null && !rendererError;
  //calculate the dimensions of the displayed person img
  //width is capped at 600 pixels to prevent and oversized canvas
  const W = person ? Math.min(600, person.naturalWidth) : 600;
  //height is calculated to maintain the original aspect ratio of the person img
  const H = person ? Math.round((W * person.naturalHeight) / person.naturalWidth) : 400;

  const landmarks = shoulderJson?.data;
  const hasExtraLandmarks = landmarks && (
    landmarks.shoulderEdges.left || landmarks.shoulderEdges.right || landmarks.hipCenter ||
    landmarks.hips.left || landmarks.hips.right || landmarks.waist.left || landmarks.waist.right ||
    landmarks.elbows.left || landmarks.elbows.right || landmarks.wrists.left || landmarks.wrists.right
  );
  const torsoRows = measurements?.rows ?? [];
  const shirtShoulders = measurements?.anchors.shoulders;
  const shirtCenterX = shirtShoulders
    ? (shirtShoulders.left.x + shirtShoulders.right.x) / 2
    : (garment?.naturalWidth ?? 0) / 2;
  // A full detected fit turns cleanup on. Keep any explicit choice for this photo and shirt.
  const showPhotoLayers = photoLayersOverride ?? Boolean(landmarkFit && hasExtraLandmarks && shirtShoulders);

  const clearShirtLengthFit = () => {
    // The fitted warp depends on the current photo and saved mask.
    setLengthWarp((previous) => previous.anchor?.shoulderLineSlope !== undefined ? { scale: 1 } : previous);
    setLandmarkFit(null);
  };

  const clearShoulderJson = () => {
    shoulderJsonRequestRef.current += 1;
    setShoulderJson(null);
    setIsDetecting(false);
    setShoulderJsonError(null);
    setPhotoLayersOverride(null);
    clearShirtLengthFit();
  };

  const replaceGarment = (asset: LoadedGarment, openEditor = true) => {
    maskRequestRef.current += 1;
    setMeasurements(null);
    clearShirtLengthFit();
    setLengthWarp({ scale: 1 });
    setPhotoLayersOverride(null);
    setMaskAnalysisError(null);
    setIsAnalyzingMask(false);
    setGarment(asset);
    setShowPartPainter(openEditor);
  };

  useEffect(() => {
    const urls = objectUrlsRef.current;
    const requests = imageRequestsRef.current;
    return () => {
      requests.person += 1;
      requests.garment += 1;
      shoulderJsonRequestRef.current += 1;
      maskRequestRef.current += 1;
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const load = (file: File, kind: "person" | "garment") => {
    setUploadError(null);
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setUploadError("Choose a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setUploadError("Choose an image smaller than 20 MB.");
      return;
    }
    const request = ++imageRequestsRef.current[kind];
    if (kind === "person") clearShoulderJson();
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.add(url);
    const img = new Image();
    const release = () => {
      URL.revokeObjectURL(url);
      objectUrlsRef.current.delete(url);
    };
    img.onload = () => {
      if (request !== imageRequestsRef.current[kind]) { release(); return; }
      // Keep the current URL alive: the painter reloads the image through img.src.
      const previous = kind === "person" ? person : garment;
      if (previous && objectUrlsRef.current.has(previous.src)) {
        URL.revokeObjectURL(previous.src);
        objectUrlsRef.current.delete(previous.src);
      }
      if (kind === "person") {
        clearShoulderJson();
        setPerson({ image: img, name: file.name });
      } else {
        replaceGarment({ image: img, name: file.name, request });
      }
    };
    img.onerror = () => {
      release();
      if (request === imageRequestsRef.current[kind]) setUploadError("That image could not be decoded. Try another file.");
    };
    img.src = url;
  };

  const loadShoulderJson = async (file: File) => {
    if (!person) return;
    const request = ++shoulderJsonRequestRef.current;
    setIsDetecting(false);
    setShoulderJsonError(null);

    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("Choose a landmark JSON file smaller than 2 MB.");
      const contents = await file.text();
      if (request !== shoulderJsonRequestRef.current) return;
      const json: unknown = JSON.parse(contents);
      const data = parsePersonLandmarkJson(json);

      // Proportional resizing preserves the points. A different crop can move
      // them, so check the aspect ratio with room for rounding to whole pixels.
      const widthScale = person.naturalWidth / data.width;
      const expectedHeight = data.height * widthScale;
      if (Math.abs(person.naturalHeight - expectedHeight) > Math.max(1, widthScale)) {
        throw new Error("The JSON and photo have different proportions. Load the matching photo or crop.");
      }

      clearShirtLengthFit();
      setShoulderJson({ data, name: file.name });
    } catch (error) {
      if (request !== shoulderJsonRequestRef.current) return;
      if (error instanceof SyntaxError) {
        setShoulderJsonError("That file could not be read as JSON. Choose the original .json file.");
      } else {
        setShoulderJsonError(error instanceof Error ? error.message : "Could not open the landmark JSON file.");
      }
    }
  };

  const detectAndFit = async () => {
    if (!person || isDetecting) return;
    const request = ++shoulderJsonRequestRef.current;
    const photoRequest = imageRequestsRef.current.person;
    const garmentRequest = imageRequestsRef.current.garment;
    const maskRequest = maskRequestRef.current;
    setIsDetecting(true);
    setShoulderJsonError(null);
    try {
      const result = await detectPersonForFit(person);
      // (The wearer's silhouette, to check the pose against: the person parse, made once for the photo)
      const body = await getPersonPhotoSource(person).then((source) => source.person).then(bodyMaskOf).catch(() => null);
      if (request !== shoulderJsonRequestRef.current || photoRequest !== imageRequestsRef.current.person) return;
      clearShirtLengthFit();
      setShoulderJson({ data: result.landmarks, name: "Detected from this person photo" });
      if (garmentRequest === imageRequestsRef.current.garment && maskRequest === maskRequestRef.current) {
        fitLandmarks(result.landmarks, body);
      }
    } catch (error) {
      if (request === shoulderJsonRequestRef.current) {
        setShoulderJsonError(error instanceof Error ? error.message : "Body detection failed. Try again or import matching JSON.");
      }
    } finally {
      if (request === shoulderJsonRequestRef.current) setIsDetecting(false);
    }
  };

  const handleGarmentMaskSaved = async (maskDataUrl: string) => {
    const request = ++maskRequestRef.current;
    clearShirtLengthFit();
    setMeasurements(null);
    setMaskAnalysisError(null);
    setIsAnalyzingMask(true);

    try {
      const saved = await measureGarmentMask(maskDataUrl);
      if (request !== maskRequestRef.current) return;
      setMeasurements(saved);
    } catch (error) {
      if (request !== maskRequestRef.current) return;
      console.error("Garment geometry analysis failed:", error);
      setMaskAnalysisError(error instanceof Error ? error.message : "Could not analyze garment.");
    } finally {
      if (request === maskRequestRef.current) setIsAnalyzingMask(false);
    }
  };

  // Studio supplies its final rendered design and mask, rather than making the user upload
  // the original photo again. Guard both image decoding and mask measurement on replacement/close.
  useEffect(() => {
    if (!selectedImageSrc) return;
    const request = ++imageRequestsRef.current.garment;
    maskRequestRef.current += 1;
    let cancelled = false;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      if (cancelled || request !== imageRequestsRef.current.garment) return;
      // (A garment extracted here, its parts found: the parts window opens for any correcting, while it's fitted)
      replaceGarment({ image, name: "Design from Studio", request }, Boolean(partMaskSrc) && !studioGarment);
      if (partMaskSrc) void handleGarmentMaskSaved(partMaskSrc);
    };
    image.onerror = () => {
      if (!cancelled && request === imageRequestsRef.current.garment) setUploadError("The Studio design could not be loaded. Close try-on and select the design again.");
    };
    image.src = selectedImageSrc;
    return () => {
      cancelled = true; image.onload = null; image.onerror = null;
      if (request === imageRequestsRef.current.garment) {
        imageRequestsRef.current.garment += 1; maskRequestRef.current += 1;
      }
    };
    // Asset identity, rather than transient UI state, controls importing a Studio design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedImageSrc, partMaskSrc]);

  const applyPlacement = (placement: Placement) => {
    setX(placement.x);
    setY(placement.y);
    setScale(placement.scale);
    setRotation(placement.rotation);
    setFittedPlacement(placement);
  };

  const resetWarp = () => {
    setLandmarkFit(null);
    setWaist(null);
    setWaistPosition(null);
    setLengthWarp({ scale: 1 });
    setHem(0);
    setSlope(0);
    setSleeveStrength(null);
    setSleeveSpread(DEFAULT_SLEEVE_SPREAD);
  };

  const fitLandmarks = (detected: ReturnType<typeof parsePersonLandmarkJson>, body: BodyMask | null = ownClothes) => {
    if (!person || !garment || isAnalyzingMask) return;
    // (Shoulders and elbows checked against the wearer's silhouette)
    const targets = body ? withSilhouette(detected, body) : detected;
    setFittedPose(targets);
    // (Body points cropped or uncertain still fit the garment, as well as they can: said, not stopped at)
    if (targets.clamped || (targets.confidence !== null && targets.confidence < 0.3)) {
      setShoulderJsonError("Some body points are cropped or uncertain, so the fit may be rough: a clearer, front-facing photo fits better. You can adjust it under Advanced.");
    }
    // The detector gives us targets on the person. The saved garment regions give us the fabric to move.
    const fit = getLandmarkShirtFit(targets, { width: W, height: H }, {
      width: garment.naturalWidth, height: garment.naturalHeight,
      shoulders: shirtShoulders, bust: measurements?.anchors.bust, rows: torsoRows, sleeves: measurements?.sleeves,
      // (Only for the garment it was found for)
      hemOnBody: selectedImageSrc && garment.src === selectedImageSrc ? hemOnBody : null,
    });
    resetWarp();
    // (A dress's skirt drawn in to hang from the waist, when the fit measured one)
    if (fit.hem !== undefined) setHem(fit.hem);
    // (A flat-laid garment's shoulders drooped like a body's)
    if (fit.slope) setSlope(fit.slope);
    setLengthWarp(fit.lengthWarp);
    setLandmarkFit(fit);
    // How far the wearer's torso reaches either side: their shoulders' edges, or their hips (the joints, inside
    // the hips' width) if wider, a little beyond
    const edges = targets.shoulderEdges?.left && targets.shoulderEdges?.right ? targets.shoulderEdges : targets.shoulders;
    const hipHalf = targets.hips.left && targets.hips.right ? Math.abs(targets.hips.right.x - targets.hips.left.x) * W * 0.8 : 0;
    setTorsoReach({
      centerX: (targets.shoulders.left.x + targets.shoulders.right.x) / 2 * W,
      halfWidth: Math.max(Math.abs(edges.right!.x - edges.left!.x) * W / 2, hipHalf) * 1.05,
    });
    applyPlacement(fit.placement);
  };

  // The garment's arm parts moved onto the wearer's arms, as they are (see sleeveOnArm)
  useEffect(() => {
    const canvas = sleeveCanvasRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const mask = measurements?.mask, pose = fittedPose;
    if (!sleevesOnArms || !person || !garment || !mask || !pose || !ownClothes || !garment.naturalWidth) return;
    const layer = document.createElement("canvas");
    layer.width = garment.naturalWidth;
    layer.height = garment.naturalHeight;
    const garmentContext = layer.getContext("2d", { willReadFrequently: true });
    if (!garmentContext) return;
    garmentContext.drawImage(garment, 0, 0);
    const garmentPixels: Pixels = garmentContext.getImageData(0, 0, layer.width, layer.height);
    const out = context.createImageData(W, H);
    const toPhoto = (p: { x: number; y: number } | null | undefined) => (p ? { x: p.x * W, y: p.y * H } : null);
    // (Photo pixels for each of the garment's: its fitted size)
    const size = scale * W / garment.naturalWidth;
    // (The arm marks painted on each side, measured as a sleeve or not: a drape too; an arm on a side with none,
    // a one-shoulder dress's bare side, gets the other side's, mirrored: all the wearer's arms are covered)
    const garmentMask = { width: mask.width, height: mask.height, data: mask.data };
    // (Its sides split at its lower half's middle: a one-shoulder dress's shoulders can't say where its middle is)
    const lower = measurements.rows.slice(Math.floor(measurements.rows.length / 2)).map((row) => row.centerX).sort((a, b) => a - b);
    const middle = lower.length ? lower[Math.floor(lower.length / 2)] : garment.naturalWidth / 2;
    const own = {
      left: sleevePiece(garmentPixels, garmentMask, "left", middle, measurements.sleeves?.left),
      right: sleevePiece(garmentPixels, garmentMask, "right", middle, measurements.sleeves?.right),
    };
    // (A point of the garment where the fitted garment puts it in the photo)
    const angle = rotation * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const onPhoto = (p: { x: number; y: number }) => {
      const vx = p.x / garment.naturalWidth - 0.5, vy = garment.naturalHeight / garment.naturalWidth / 2 - p.y / garment.naturalWidth;
      return { x: x * W + scale * W * (vx * cos + vy * sin), y: y * H + scale * W * (vx * sin - vy * cos) };
    };
    // (Each sleeve's seam where it is on the fitted garment, so it stays joined to it; a mirrored sleeve's the
    // other's, mirrored about the wearer's shoulders)
    const seams = { left: own.left?.seam ? onPhoto(own.left.seam) : null, right: own.right?.seam ? onPhoto(own.right.seam) : null };
    let painted = 0;
    for (const side of SLEEVE_SIDES) {
      const otherSide = side === "left" ? "right" : "left";
      const other = own[otherSide];
      const piece = own[side] ?? (other && mirrored(other));
      const shoulder = toPhoto(pose.shoulders[side]), otherShoulder = toPhoto(pose.shoulders[otherSide]);
      if (!piece || !shoulder) continue;
      const otherSeam = seams[otherSide];
      const start = seams[side] ?? (otherSeam && otherShoulder
        ? { x: shoulder.x - (otherSeam.x - otherShoulder.x), y: shoulder.y + (otherSeam.y - otherShoulder.y) }
        : shoulder);
      const elbow = toPhoto(pose.elbows?.[side]);
      let wrist = toPhoto(pose.wrists?.[side]);
      // (A drape much longer than the arm hangs from its seam as it does on the garment, unbent, not along a
      // forearm crossed in front)
      const armLength = elbow && wrist ? Math.hypot(elbow.x - shoulder.x, elbow.y - shoulder.y) + Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) : 0;
      const sleeveLength = Math.hypot(piece.end.x - piece.start.x, piece.end.y - piece.start.y) * size;
      const hangs = Boolean(armLength && sleeveLength > armLength * HANGING_SLEEVE);
      if (hangs) {
        // (Its own line, turned as the fitted garment is)
        const dx = (piece.end.x - piece.start.x) * size, dy = (piece.end.y - piece.start.y) * size;
        wrist = { x: start.x + dx * cos - dy * sin, y: start.y + dx * sin + dy * cos };
      }
      painted += paintSleeveAlongArm(out, { shoulder: start, elbow: hangs ? null : elbow, wrist }, piece, size);
    }
    if (painted) context.putImageData(out, 0, 0);
  }, [sleevesOnArms, person, garment, measurements, fittedPose, ownClothes, x, y, scale, rotation, W, H]);

  const autoAlign = () => {
    if (!person || !garment || isAnalyzingMask || isDetecting) return;
    if (landmarks) return fitLandmarks(landmarks);
    void detectAndFit();
  };

  // Detect and fit runs by itself, as if clicked, once a person photo and a garment are loaded (and the
  // garment's regions measured, when it has a mask): once for each photo, garment and measurement, so slider
  // changes made after it stay until one of them changes
  const autoAlignRef = useRef(autoAlign);
  autoAlignRef.current = autoAlign;
  const autoFittedRef = useRef<{ person: HTMLImageElement; garment: HTMLImageElement; measurements: GarmentMeasurements | null } | null>(null);
  const awaitingMeasurements = Boolean(partMaskSrc) && !measurements && !maskAnalysisError;
  useEffect(() => {
    if (!person || !garment || isAnalyzingMask || isDetecting || awaitingMeasurements) return;
    const last = autoFittedRef.current;
    if (last?.person === person && last.garment === garment && last.measurements === measurements) return;
    autoFittedRef.current = { person, garment, measurements };
    autoAlignRef.current();
  }, [person, garment, measurements, isAnalyzingMask, isDetecting, awaitingMeasurements]);

  //build the 3D scene whenever a new photo or garment is loaded
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !person) return; //wait until the person img is loaded before creating the scene

    const scene = new THREE.Scene(); //create Three.js scene
    //create an orthographic camera that matches the size of the person img
    const camera = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, -1000, 1000);
    camera.position.z = 10;

    //create a transparent WebGL renderer
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    } catch {
      setRendererError("WebGL could not start. Try a browser with hardware acceleration enabled.");
      return;
    }
    setRendererError(null);
    const sourceScale = Math.min(1, 3840 / Math.max(person.naturalWidth, person.naturalHeight), renderer.capabilities.maxTextureSize / Math.max(person.naturalWidth, person.naturalHeight));
    renderer.setPixelRatio(1);
    renderer.setSize(Math.round(person.naturalWidth * sourceScale), Math.round(person.naturalHeight * sourceScale), false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement); //add the renderer's canvas to HTML

    //variables used to store the garment mesh and its geometry, material, and texture
    let geometry: THREE.PlaneGeometry | null = null;
    let material: THREE.MeshBasicMaterial | null = null;
    let texture: THREE.Texture | null = null;

    //clear any previous mesh and original grid points
    meshRef.current = null;
    originalRef.current = null;

    if (garment) { //only create mesh if the garment img is loaded
      texture = new THREE.Texture(garment); //create a Three.js texture from the garment img
      //correct colour space
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;

      const aspect = garment.naturalHeight / garment.naturalWidth; //garment's aspect ratio

      //create a plane geometry with the same aspect ratio as the garment img
      geometry = new THREE.PlaneGeometry(1, aspect, 20, 20); // 20x20 grid of squares
      //store the original grid points so we can warp them later
      originalRef.current = (geometry.attributes.position.array as Float32Array).slice();
      //create a basic material that uses the garment texture
      material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });
      //create a mesh from the geometry and material
      const mesh = new THREE.Mesh(geometry, material);
      //prevent Three.js from hiding the mesh when it moves outside its original bounds
      mesh.frustumCulled = false; // the warped shape can move outside its original bounds
      scene.add(mesh); //add the mesh to the scene
      meshRef.current = mesh; //store a reference to the mesh so we can manipulate it later
    }

    //store a function that will redraw the scene whenever the garment is moved, resized, rotated, or warped
    renderRef.current = () => renderer.render(scene, camera);
    renderRef.current(); //draw the scene for the first time

    //cleanup function to dispose of Three.js objects and remove the renderer's canvas from HTML
    return () => {
      renderer.dispose();
      geometry?.dispose();
      material?.dispose();
      texture?.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
      meshRef.current = null;
      originalRef.current = null;
      renderRef.current = () => {};
    };
  }, [person, garment, W, H]);

  const garmentMask = measurements?.mask;
  const partBounds = measurements?.bounds;
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh?.material.map || !garment) return;
    // Keep the collar fabric and reveal the photo through the opening inside it.
    const image = (garmentMask && cutOutNeckOpening(garment, garmentMask, partBounds)) || garment;
    const split = garmentMask && (separateLeftSleeve || separateRightSleeve || hideLeftSleeve || hideRightSleeve)
      ? splitSleeveTextures(image, garmentMask, shirtCenterX, {
        left: separateLeftSleeve || hideLeftSleeve,
        right: separateRightSleeve || hideRightSleeve,
      })
      : null;
    mesh.material.map.image = split?.body ?? image;
    mesh.material.map.needsUpdate = true;

    const separateSleeves: Partial<Record<SleeveSide, SeparateSleeve>> = {};
    for (const side of SLEEVE_SIDES) {
      if (side === "left" ? hideLeftSleeve : hideRightSleeve) continue;
      const sleeveImage = split?.[side];
      if (!sleeveImage) continue;
      const geometry = mesh.geometry.clone();
      const texture = new THREE.CanvasTexture(sleeveImage);
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
      const sleeveMesh = new THREE.Mesh(geometry, material);
      sleeveMesh.frustumCulled = false;
      sleeveMesh.renderOrder = side === "left" ? 1 : 2;
      mesh.add(sleeveMesh);
      const triangles = getVisibleGarmentTriangles(sleeveImage, geometry.attributes.uv.array, geometry.index?.array ?? []);
      separateSleeves[side] = { mesh: sleeveMesh, triangles };
    }
    separateSleevesRef.current = separateSleeves;
    setCoveredSleeves({ left: Boolean(separateSleeves.left), right: Boolean(separateSleeves.right) });
    renderRef.current();

    return () => {
      for (const { mesh: sleeveMesh } of Object.values(separateSleeves)) {
        mesh.remove(sleeveMesh);
        sleeveMesh.material.map?.dispose();
        sleeveMesh.material.dispose();
        sleeveMesh.geometry.dispose();
      }
      separateSleevesRef.current = {};
    };
  }, [person, garment, garmentMask, partBounds, W, H, separateLeftSleeve, separateRightSleeve, hideLeftSleeve, hideRightSleeve, shirtCenterX]);

  //move, resize and rotate the garment
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return; //wait until the mesh is created before moving it
    mesh.scale.set(W * scale, W * scale, 1); //scale the mesh based on the garment size slider
    mesh.position.set((x - 0.5) * W, (0.5 - y) * H, 0); //position the mesh based on the x and y sliders
    mesh.rotation.z = (-rotation * Math.PI) / 180; //rotate the mesh based on the rotation slider
    renderRef.current(); //redraw the scene after moving, resizing, or rotating the garment
  }, [x, y, scale, rotation, person, garment, W, H]);

  //warp the grid by moving each grid point from its original spot
  useEffect(() => {
    const mesh = meshRef.current;
    const original = originalRef.current;
    if (!mesh || !original || !garment) return; //wait until the mesh and original grid points are created before warping
    //garment's aspect ratio
    const aspect = garment.naturalHeight / garment.naturalWidth;
    //position attribute, (x,y,z) of every grid vertex
    const geometry = mesh.geometry;
    const pos = geometry.attributes.position;
    const rows = measurements?.rows;
    const torsoCenter = rows?.length
      ? rows.reduce((sum, row) => sum + row.centerX, 0) / rows.length / garment.naturalWidth - 0.5
      : 0;
    const lengthAnchor = lengthWarp.anchor?.y ?? ((rows?.[0]?.y ?? 0) / garment.naturalHeight);
    const parts = measurements ? extractGarmentVertexParts(measurements.mask, geometry.attributes.uv.array) : null;

    // One more point than squares. Use the team's actual grid width so
    // smoothing follows neighbors on the same row.
    const columns = geometry.parameters.widthSegments + 1;
    const bodyWeights = parts && makeWarpWeights(parts, columns, (part) => part === "body");
    const shoulderWeights = parts && makeWarpWeights(parts, columns, (part) => part !== "neck");
    const sleeveWeights = parts && (sleeveStrength > 0 || sleeveSpread < 1) && (landmarkFit?.leftSleeve || landmarkFit?.rightSleeve)
      ? makeSleeveWeights(parts, columns)
      : null;
    const garmentWidth = garment.naturalWidth;

    const torsoVertices = original.slice();
    for (let i = 0; i < pos.count; i++) {
      const ox = original[i * 3];     //-0.5 (left edge) to 0.5 (right edge)
      const oy = original[i * 3 + 1]; //top of the shirt is +aspect/2, bottom is -aspect/2
      const waistWeight = landmarkFit?.waistWidthBand
        ? getLandmarkWaistWeight(ox, oy, aspect, waistPosition, landmarkFit.waistWidthBand)
        : 1;
      const warped = warpGridVertex(ox, oy, aspect, waist, hem, slope, {
        waistPosition,
        torsoCenter,
        lengthScale: lengthWarp.scale,
        lengthScaleAbove: lengthWarp.scaleAbove,
        lengthAnchor,
        lengthAnchorSlope: lengthWarp.anchor?.shoulderLineSlope,
        bodyWeight: bodyWeights?.[i],
        waistWeight,
        waistFalloff: landmarkFit?.waistWidthBand ? "torso" : "gaussian",
        shoulderWeight: shoulderWeights?.[i],
      });

      torsoVertices[i * 3] = warped.x;
      torsoVertices[i * 3 + 1] = warped.y;
    }
    const triangles = geometry.index?.array;
    if (triangles) keepWarpTrianglesOpen(original, torsoVertices, triangles);
    // The body widened over the wearer's own clothes
    // (A drape hanging over an arm (an arm part much longer than the arm): part of the body here, its side
    // stretched out over the wearer's arm, to their elbow)
    const hangingSide: SleeveSide | null = landmarkFit?.rightSleeve?.hangs ? "right" : landmarkFit?.leftSleeve?.hangs ? "left" : null;
    if (coverOwn && ownClothes && torsoReach && parts && landmarkFit) {
      const sideOf = (i: number) => ((original[i * 3] + 0.5) * garmentWidth < shirtCenterX ? "left" : "right");
      const isBody = (i: number) => parts[i] === "body" || (hangingSide !== null && parts[i] === "arm" && sideOf(i) === hangingSide);
      const hiddenSide = hangingSide ?? landmarkFit.hiddenShoulder ?? null;
      const pose = fittedPose ?? landmarks;
      const elbow = hiddenSide ? pose?.elbows?.[hiddenSide] : null;
      const shoulderEdge = hiddenSide ? (pose?.shoulderEdges?.[hiddenSide] ?? pose?.shoulders?.[hiddenSide]) : null;
      // (Out to the arm's outer side: past its elbow and shoulder by an arm's half width)
      const armHalf = torsoReach.halfWidth * 0.25;
      const outer = [elbow, shoulderEdge].filter((p): p is { x: number; y: number } => Boolean(p)).map((p) => p.x * W);
      const sideReach = !hiddenSide || !outer.length ? {}
        : hiddenSide === "left" ? { left: Math.min(...outer) - armHalf } : { right: Math.max(...outer) + armHalf };
      const covered = coverClothes(torsoVertices, isBody, columns, { x, y, scale, rotation }, { width: W, height: H }, ownClothes, torsoReach, hiddenSide, sideReach);
      torsoVertices.set(covered);
      if (triangles) keepWarpTrianglesOpen(original, torsoVertices, triangles);
    }

    // Fit each sleeve separately. A hard bend on one arm should not pull the other cuff away.
    let finalVertices = torsoVertices;
    if (sleeveWeights && parts && landmarkFit) {
      const longSleeveWeights = followsWrist ? makeSleeveWeights(parts, columns, true) : sleeveWeights;
      let visibleTriangles = visibleTrianglesRef.current.get(geometry);
      if (followsWrist && triangles && !visibleTriangles) {
        visibleTriangles = getVisibleGarmentTriangles(garment, geometry.attributes.uv.array, triangles);
        visibleTrianglesRef.current.set(geometry, visibleTriangles);
      }
      const imageSize = { width: garmentWidth, height: garment.naturalHeight };
      for (const side of SLEEVE_SIDES) {
        const sleeve = side === "left" ? landmarkFit.leftSleeve : landmarkFit.rightSleeve;
        // (A hanging drape isn't bent along the arm)
        if (!sleeve || sleeve.hangs) continue;
        const strength = sleeveStrengthOverride ?? (sleeve.followsWrist ? 1 : DEFAULT_SLEEVE_STRENGTH);
        const separate = separateSleevesRef.current[side];
        if (separate) {
          const sleevePositions = separate.mesh.geometry.attributes.position;
          const fitted = warpSeparateSleeveMesh(original, torsoVertices, imageSize, sleeve, {
            triangles: separate.triangles, strength, spread: sleeveSpread,
          });
          (sleevePositions.array as Float32Array).set(fitted);
          sleevePositions.needsUpdate = true;
          separate.mesh.material.wireframe = showGrid;
          continue;
        }
        finalVertices = warpSleeveMesh(original, finalVertices, imageSize, sleeve, {
          side,
          centerX: shirtCenterX,
          parts,
          weights: sleeve.followsWrist ? longSleeveWeights : sleeveWeights,
          strength,
          spread: sleeveSpread,
          triangles: sleeve.followsWrist ? visibleTriangles ?? triangles : triangles,
        });
      }
    }
    // With the sleeve adjustment disabled, the detached textures still share the torso's shape.
    if (!sleeveWeights) {
      for (const { mesh: sleeveMesh } of Object.values(separateSleevesRef.current)) {
        const sleevePositions = sleeveMesh.geometry.attributes.position;
        (sleevePositions.array as Float32Array).set(torsoVertices);
        sleevePositions.needsUpdate = true;
        sleeveMesh.material.wireframe = showGrid;
      }
    }
    (pos.array as Float32Array).set(finalVertices);
    pos.needsUpdate = true;

    //show grid lines if the checkbox is checked, otherwise hide them
    mesh.material.wireframe = showGrid;
    renderRef.current();
  }, [waist, waistPosition, lengthWarp, hem, slope, sleeveStrength, sleeveStrengthOverride, sleeveSpread, showGrid, person, garment, measurements, landmarkFit, followsWrist, hideLeftSleeve, hideRightSleeve, shirtCenterX, W, H, coverOwn, ownClothes, torsoReach, landmarks, fittedPose, x, y, scale, rotation]);

  //helper function to create a slider input with a label
  // An image with large transparent margins can need a fit outside the
  // default slider range. Include the last fit so the control can show it.
  const slider = (label: string, value: number, set: (v: number) => void, min: number, max: number, step: number, fit = value) => (
    <label style={{ display: "block", margin: "6px 0" }}>
      {label}: {value.toFixed(2)}
      <input type="range" min={Math.min(min, fit)} max={Math.max(max, fit)} step={step} value={value}
        onChange={(e) => set(Number(e.target.value))} style={{ width: "100%" }} />
    </label>
  );

  // Card styles for the steps
  const card: CSSProperties = { margin: "0 0 12px", padding: 14, border: "1px solid #e5ddd0", borderRadius: 10, background: "#fff" };
  const cardTitle: CSSProperties = { fontSize: 16, fontWeight: 700, margin: "0 0 6px" };
  const note: CSSProperties = { margin: "4px 0 0", fontSize: 13, color: "#475569" };
  return (
    <div style={{ padding: embedded ? 0 : 20, maxWidth: 1120, margin: "0 auto" }}>
      {!embedded && <Link href="/studio">← Back to Studio</Link>}
      <h2 style={{ fontSize: 26, fontWeight: 700, margin: "8px 0 4px" }}>Photo try-on</h2>
      <p style={{ margin: "0 0 14px", color: "#475569" }}>Choose your photo and a garment: it&apos;s fitted to your body automatically. Everything runs in your browser; the first load can take a minute.</p>
      {uploadError && <p role="alert" style={{ color: "#b91c1c" }}>{uploadError}</p>}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(320px,440px)_1fr]">
        <div>
          <section aria-label="Your photo" style={card}>
            <h3 style={cardTitle}>1. Your photo</h3>
            <FilePicker label="Choose person photo" accept={imageTypes} loadedName={personAsset?.name} onSelect={(file) => load(file, "person")} />
            <p style={note}>Front-facing, shoulders and hips showing; head to feet is best.</p>
            {isDetecting && <p role="status" style={note}>Finding your shoulders, hips and arms…</p>}
            {landmarks && <p role="status" style={note}>Body found. {landmarks.confidence === null ? "" : `Shoulder confidence: ${Math.round(landmarks.confidence * 100)}%.`}
              {landmarks.clamped && " Warning: a shoulder was outside the image."}</p>}
            {shoulderJsonError && <p role="alert" style={{ ...note, color: "#b91c1c" }}>{shoulderJsonError}</p>}
          </section>
          <section aria-label="The garment" style={card}>
            <h3 style={cardTitle}>2. The garment</h3>
            {studioGarment
              ? <p role="status">Using your garment from the studio.</p>
              : <FilePicker label="Choose garment image" accept={imageTypes} loadedName={garmentAsset?.name} onSelect={(file) => (onGarmentFile ? onGarmentFile(file) : load(file, "garment"))} />}
            {extraction}
            {garment && (
              <label style={{ display: "block", marginTop: 8 }}>
                <input type="checkbox" checked={stretchy} onChange={(event) => { setStretchy(event.target.checked); setWaist(null); }} />
                {" "}Stretchy or elastic fabric <span style={{ color: "#64748b", fontSize: 13 }}>(fits in at your waist)</span>
              </label>
            )}
            {garment && (
              <label style={{ display: "block", marginTop: 4 }}>
                <input type="checkbox" checked={coverOwn} onChange={(event) => setCoverOwn(event.target.checked)} />
                {" "}Cover my own clothes <span style={{ color: "#64748b", fontSize: 13 }}>(widens the garment to hide them)</span>
              </label>
            )}
            {garment && measurements && (
              <label style={{ display: "block", marginTop: 4 }}>
                <input type="checkbox" checked={sleevesOnArms} onChange={(event) => setSleevesOnArms(event.target.checked)} />
                {" "}Sleeves on my arms <span style={{ color: "#64748b", fontSize: 13 }}>(the garment&apos;s sleeves moved onto both my arms, as they are)</span>
              </label>
            )}
            {isAnalyzingMask && <p role="status" style={note}>Measuring the garment…</p>}
            {maskAnalysisError && <p role="alert" style={{ ...note, color: "#b91c1c" }}>{maskAnalysisError}</p>}
            {measurements && torsoRows.length === 0 && !showPartPainter && (
              <p role="alert" style={note}>The garment has no usable Body region. Open Advanced, choose Edit Garment Regions, mark the main garment as Body, and choose Use Garment Mask.</p>
            )}
          </section>
      {person && (
        <section aria-label="Your measurements" style={card}>
          <h3 style={cardTitle}>3. Your measurements <span style={{ fontWeight: 400, color: "#64748b" }}>(optional)</span></h3>
          <label>
            Your height (cm){" "}
            <input type="number" inputMode="numeric" min={100} max={230} value={heightCm} onChange={(event) => changeHeight(event.target.value)}
              style={{ width: 90, padding: "4px 6px", border: "1px solid #c9bfae", borderRadius: 4 }} />
          </label>{" "}
          <label style={{ display: "inline-block", marginTop: 6 }}>
            Your waist, if you know it{" "}
            <input type="number" inputMode="decimal" min={0} value={knownWaist} onChange={(event) => changeKnownWaist(event.target.value, waistUnit)}
              style={{ width: 70, padding: "4px 6px", border: "1px solid #c9bfae", borderRadius: 4 }} />
          </label>{" "}
          <select aria-label="Waist unit" value={waistUnit} onChange={(event) => changeKnownWaist(knownWaist, event.target.value === "cm" ? "cm" : "in")}
            style={{ padding: "4px 6px", border: "1px solid #c9bfae", borderRadius: 4 }}>
            <option value="in">in</option>
            <option value="cm">cm</option>
          </select>
          {!height && <p style={{ margin: "6px 0 0" }}>Enter your height to estimate your shoulder, bust, waist and hip measurements from a front-facing photo (best head to feet; long clothes over the feet are fine).</p>}
          {height > 0 && !currentMeasured && <p role="status" style={{ margin: "6px 0 0" }}>Measuring…</p>}
          {shownMeasured && "error" in shownMeasured && <p role="alert" style={{ margin: "6px 0 0", color: "#b91c1c" }}>{shownMeasured.error}</p>}
          {shownMeasured && !("error" in shownMeasured) && (
            <>
              <table data-testid="body-measurements" style={{ margin: "8px 0", borderCollapse: "collapse" }}>
                <tbody>
                  {([["Shoulder width", shownMeasured.shoulder], ["Bust", shownMeasured.bust], ["Waist", shownMeasured.waist], ["Hips", shownMeasured.hips]] as const).map(([name, cm]) => (
                    <tr key={name}>
                      <td style={{ padding: "2px 16px 2px 0" }}>{name}</td>
                      <td style={{ padding: "2px 0", fontWeight: 600 }}>{Math.round(cm)} cm ({(cm / 2.54).toFixed(1)} in)</td>
                    </tr>
                  ))}
                  <tr>
                    <td style={{ padding: "2px 16px 2px 0" }}>Suggested size</td>
                    <td style={{ padding: "2px 0", fontWeight: 600 }}>{shownMeasured.size}</td>
                  </tr>
                </tbody>
              </table>
              {shownMeasured.waistHidden && <p style={{ margin: "0 0 4px", fontSize: 13, color: "#475569" }}>Your waist is hidden by loose clothes, so it&apos;s estimated from your hips. Enter your waist above if you know it.</p>}
              {knownWaistCm > 0 && <p style={{ margin: "0 0 4px", fontSize: 13, color: "#475569" }}>Scaled to the waist you entered, so your leg length doesn&apos;t matter: the others follow your body&apos;s proportions in the photo.</p>}
              {shownMeasured.withoutFeet && !(knownWaistCm > 0) && <p style={{ margin: "0 0 4px", fontSize: 13, color: "#475569" }}>Your feet aren&apos;t in the photo, so its scale is estimated from your head to your hips: a few centimetres less accurate than a head-to-feet photo.</p>}
              <p style={{ margin: 0, fontSize: 13, color: "#475569" }}>Estimates, usually within 3–5 cm: loose clothes, a turned body or a bent pose make them less accurate. The size is from a general women&apos;s chart; check the brand&apos;s own size guide.</p>
            </>
          )}
        </section>
      )}
          <details style={card}>
            <summary style={{ ...cardTitle, margin: 0, cursor: "pointer" }}>Advanced: adjust the fit</summary>
            <div style={{ marginTop: 10 }}>
              <label style={{ display: "block", margin: "4px 0" }}>
                <input type="checkbox" checked={showBodyPoints} disabled={!landmarks} onChange={(event) => setShowBodyPoints(event.target.checked)} /> Show body points
              </label>
              {garment && (
                <button style={{ ...buttonStyle, margin: "6px 0" }} onClick={() => setShowPartPainter(true)}>
                  Edit Garment Regions
                </button>
              )}
              <FilePicker
                label="Choose landmark JSON for this photo"
                accept=".json,application/json"
                loadedName={shoulderJson?.name}
                disabled={!person}
                onSelect={loadShoulderJson}
              />
              <fieldset disabled={!person || !garment || Boolean(rendererError)} style={{ border: 0, padding: 0, margin: "8px 0 0", opacity: !person || !garment || rendererError ? 0.5 : 1 }}>
                {(!person || !garment) && <p style={note}>Load your photo and a garment to adjust the fit.</p>}
                <h4 style={{ fontWeight: 700, margin: "8px 0 0" }}>Placement</h4>
                {slider("x", x, setX, 0, 1, 0.01, fittedPlacement?.x)}
                {slider("y", y, setY, 0, 1, 0.01, fittedPlacement?.y)}
                {slider("size", scale, setScale, 0.1, 1.5, 0.01, fittedPlacement?.scale)}
                {slider("rotation (deg)", rotation, setRotation, -45, 45, 0.5, fittedPlacement?.rotation)}
                <h4 style={{ fontWeight: 700, margin: "8px 0 0" }}>Shape</h4>

                <h4>Warp</h4>
                {(landmarkFit?.leftSleeve || landmarkFit?.rightSleeve) && (
                  <>
                    {slider("sleeve adjustment", sleeveStrength, setSleeveStrength, 0, 1, 0.05)}
                    {slider("sleeve spread", sleeveSpread, setSleeveSpread, 0.55, 1, 0.05)}
                    <p>Lower sleeve spread to narrow the sleeves. Sleeve adjustment controls how closely they follow the arms.</p>
                  </>
                )}
                {slider(
                  "length (1.00 = original)", lengthWarp.scale,
                  (scale) => setLengthWarp((previous) => ({ ...previous, scale })),
                  MIN_GARMENT_LENGTH, MAX_GARMENT_LENGTH, 0.01,
                )}
                {slider("waist narrowing", waist, setWaist, -0.3, 0.5, 0.01)}
                {slider("waist position", waistPosition, setWaistPosition, 0.25, 0.8, 0.01)}
                {slider("hem width", hem, setHem, -0.85, 0.5, 0.01)}
                {slider("shoulder slope", slope, setSlope, -0.1, 0.25, 0.01)}
                <label style={{ display: "block", margin: "6px 0" }}>
                  <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> Show grid
                </label>
                <button style={buttonStyle} onClick={resetWarp}>Reset warp</button>
              </fieldset>
            </div>
          </details>
        </div>
        <section aria-label="Image preview" className="lg:sticky lg:top-4">
          <h3 style={{ ...cardTitle, fontSize: 18 }}>Preview</h3>
          {rendererError && <p role="alert" style={{ color: "#b91c1c" }}>{rendererError}</p>}
      <div style={{ position: "relative", width: person ? `min(100%, calc((100vh - 160px) * ${W / H}))` : "100%", maxWidth: W, aspectRatio: person ? `${W} / ${H}` : undefined, minHeight: person ? undefined : 320, background: "#eee8e1", borderRadius: 8, overflow: "hidden" }}>
        {person && <img src={person.src} alt="Person used as the fitting background" style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%" }} />}
        {!person && <div data-testid="empty-preview" style={{ padding: 20 }}>
          <strong>Your preview will appear here.</strong>
          <p>Choose your photo and a garment: the garment is fitted to you automatically.</p>
        </div>}
        {/* The cleaned photo sits behind the Three.js shirt. Real arms go above it. */}
        {showPhotoLayers && canShowPhotoLayers && (
          <PhotoTryOnLayer key={`cleanup-${person.src}`} photo={person} kind="shirtCleanup" />
        )}
        <div data-testid="preview-canvas" ref={mountRef} style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 2 }} />
        {showPhotoLayers && canShowPhotoLayers && (
          <PhotoTryOnLayer key={`arms-${person.src}`} photo={person} kind="arms"
            coveredSleeves={sleeveStrength > 0 ? {
              left: coveredSleeves.left || Boolean(landmarkFit?.leftSleeve?.coversForearm),
              right: coveredSleeves.right || Boolean(landmarkFit?.rightSleeve?.coversForearm),
            } : undefined} />
        )}
        {/* The garment's arm parts on the wearer's arms, above the garment and their crossed arms */}
        {person && <canvas ref={sleeveCanvasRef} width={W} height={H} aria-hidden="true"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 4 }} />}
        {showBodyPoints && landmarks && <BodyLandmarkOverlay landmarks={landmarks} width={W} height={H} />}
      </div>
          <label style={{ display: "block", marginTop: 10 }}>
            <input
              type="checkbox"
              checked={canShowPhotoLayers && showPhotoLayers}
              disabled={!canShowPhotoLayers}
              onChange={(event) => setPhotoLayersOverride(event.target.checked)}
            />
            {" "}Take off my own top and keep crossed arms in front
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 10 }}>
            <button
              style={buttonStyle}
              onClick={autoAlign}
              disabled={!person || !garment || isAnalyzingMask || isDetecting}
            >
              {isDetecting ? "Fitting…" : "Fit again"}
            </button>
            {landmarkFit && (
              <span role="status" style={{ fontSize: 13, color: "#475569" }}>{[
                landmarkFit.usesShoulderEdges ? "Outer shoulders fitted" : "Shoulder joints fitted",
                landmarkFit.usesHips ? "Hem fitted" : null,
                landmarkFit.usesWaist ? "Waist fitted" : null,
                landmarkFit.leftSleeve && sleeveStrength > 0 ? "Image-left sleeve fitted" : null,
                landmarkFit.rightSleeve && sleeveStrength > 0 ? "Image-right sleeve fitted" : null,
              ].filter(Boolean).join(". ")}.</span>
            )}
          </div>
      {hasExtraLandmarks && garment && !shirtShoulders && !isAnalyzingMask && (
        <p style={note}>Save the garment regions to enable the torso and sleeve fit. Shoulder alignment is available now.</p>
      )}
       {landmarkFit?.lengthLimited && (
        <p style={note}>The shirt hem fit uses the closest length inside the slider’s range.</p>
      )}
        </section>
      </div>
    {showPartPainter && garmentAsset && (
      <GarmentPartPainter
        key={garmentAsset.request}
        imageSrc={garmentAsset.image.src}
        initialMaskSrc={partMaskSrc}
        onSave={handleGarmentMaskSaved}
        onContinue={() => setShowPartPainter(false)}
        onClose={() => setShowPartPainter(false)}
        continueLabel="Use Garment Mask"
      />
    )}
    </div>
  );
}
