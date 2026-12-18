"use client";

/* eslint-disable @next/next/no-img-element -- Local object URLs and measurement previews must retain their original pixels. */

//useState used to store info that can change
//React updates the state and re-renders
//useRef used to store info that doesn't change
//useEffect used to run code after the component renders
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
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
import GarmentPartPainter from "./GarmentPartPainter";
import PhotoTryOnLayer from "./PhotoTryOnLayer";
import { swapGarmentOnPhoto } from "../lib/photoGarmentSwap";
import { toParseCanvas } from "../lib/photoTryOnParsing";
import BodyLandmarkOverlay from "./BodyLandmarkOverlay";
import { detectPersonForFit } from "../lib/personPhotoAnalysis";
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
const DEFAULT_SLEEVE_STRENGTH = 0.65;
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

export default function PhotoGarmentTryOn({ embedded = false, selectedImageSrc, partMaskSrc = null, onGarmentFile, studioGarment = false }: {
  embedded?: boolean; selectedImageSrc?: string; partMaskSrc?: string | null;
  // The garment is the Studio's design, passed on: no garment picker
  studioGarment?: boolean;
  // When given, a garment image chosen here goes to it (the try-on page's garment extraction and back detection)
  // instead of straight onto the photo; the garment comes back through selectedImageSrc
  onGarmentFile?: (file: File) => void;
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
  const [showBodyPoints, setShowBodyPoints] = useState(true);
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
  const hideLeftSleeve = Boolean(landmarkFit?.hiddenSleeves.left && sleeveStrength > 0);
  const hideRightSleeve = Boolean(landmarkFit?.hiddenSleeves.right && sleeveStrength > 0);
  const [coveredSleeves, setCoveredSleeves] = useState({ left: false, right: false });
  const waist = waistOverride ?? landmarkFit?.waistNarrowing ?? 0;
  const waistPosition = waistPositionOverride ?? landmarkFit?.waistPosition ?? DEFAULT_WAIST_POSITION;
  const [showGrid, setShowGrid] = useState(false); //toggle grid visibility
  const [photoLayersOverride, setPhotoLayersOverride] = useState<boolean | null>(null);
  const person = personAsset?.image ?? null;
  const garment = garmentAsset?.image ?? null;
  // The part-by-part swap (photoGarmentSwap): the person's clothes taken off and the garment's parts put on the
  // matching parts of the body, for the person and garment it was made from
  // (Two ways: fitted to the body, or the garment as it is, only placed and sized)
  const [swap, setSwap] = useState<{ person: HTMLImageElement; garment: HTMLImageElement; fit: boolean; status: "working" | "done" | "failed"; url?: string; error?: string } | null>(null);
  const currentSwap = swap && swap.person === person && swap.garment === garment ? swap : null;
  const runSwap = (fit: boolean) => {
    if (!person || !garment || currentSwap?.status === "working") return;
    const request = { person, garment, fit };
    setSwap({ ...request, status: "working" });
    const same = (s: typeof swap) => s?.person === person && s.garment === garment && s.fit === fit;
    void swapGarmentOnPhoto(toParseCanvas(person), garment.src, { fit })
      .then(({ canvas, report }) => {
        console.info("[Swap part by part]", fit ? "fit" : "as is", report);
        setSwap((s) => (same(s) ? { ...request, status: "done", url: canvas.toDataURL("image/jpeg", 0.92) } : s));
      })
      .catch((error) => {
        console.warn("[Swap part by part] failed", error);
        setSwap((s) => (same(s) ? { ...request, status: "failed", error: error instanceof Error ? error.message : String(error) } : s));
      });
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
      if (request !== shoulderJsonRequestRef.current || photoRequest !== imageRequestsRef.current.person) return;
      clearShirtLengthFit();
      setShoulderJson({ data: result.landmarks, name: "Detected from this person photo" });
      if (garmentRequest === imageRequestsRef.current.garment && maskRequest === maskRequestRef.current) {
        fitLandmarks(result.landmarks);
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
      replaceGarment({ image, name: "Design from Studio", request }, false);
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

  const fitLandmarks = (targets: ReturnType<typeof parsePersonLandmarkJson>) => {
    if (!person || !garment || isAnalyzingMask) return;
    if (targets.clamped || (targets.confidence !== null && targets.confidence < 0.3)) {
      setShoulderJsonError("These body points are cropped or low-confidence. Detect again using a clearer photo, or import reliable matching JSON.");
      return;
    }
    // The detector gives us targets on the person. The saved garment regions give us the fabric to move.
    const fit = getLandmarkShirtFit(targets, { width: W, height: H }, {
      width: garment.naturalWidth, height: garment.naturalHeight,
      shoulders: shirtShoulders, bust: measurements?.anchors.bust, rows: torsoRows, sleeves: measurements?.sleeves,
    });
    resetWarp();
    setLengthWarp(fit.lengthWarp);
    setLandmarkFit(fit);
    applyPlacement(fit.placement);
  };

  const autoAlign = () => {
    if (!person || !garment || isAnalyzingMask || isDetecting) return;
    if (landmarks) return fitLandmarks(landmarks);
    void detectAndFit();
  };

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
        if (!sleeve) continue;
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
  }, [waist, waistPosition, lengthWarp, hem, slope, sleeveStrength, sleeveStrengthOverride, sleeveSpread, showGrid, person, garment, measurements, landmarkFit, followsWrist, hideLeftSleeve, hideRightSleeve, shirtCenterX, W, H]);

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

  return (
    <div style={{ padding: 20, maxWidth: 640, margin: "0 auto" }}>
      {!embedded && <Link href="/studio">← Back to Studio</Link>}
      <h2 style={{ fontSize: 28, fontWeight: 700, marginTop: 16 }}>Photo try-on</h2>
      <ol style={{ margin: "12px 0", paddingLeft: 24, listStyle: "decimal" }}>
        <li>Upload a person photo with shoulders and hips visible.</li>
        <li>Upload a garment cutout, review its painted regions, and choose Use Garment Mask.</li>
        <li>Choose Detect and fit shirt. Check the body points and refine the sliders.</li>
      </ol>
      <p>Use a transparent garment PNG for a clean overlay. JSON import is optional. Detection runs in your browser; the first model load can take a minute.</p>
      {uploadError && <p role="alert" style={{ color: "#b91c1c" }}>{uploadError}</p>}
      <FilePicker label="Choose person photo" accept={imageTypes} loadedName={personAsset?.name} onSelect={(file) => load(file, "person")} />
      {isDetecting && <p role="status">Finding shoulders, hips, waist and visible arm joints. Please wait for the body models to load.</p>}
      <FilePicker
        label="Choose landmark JSON for this photo"
        accept=".json,application/json"
        loadedName={shoulderJson?.name}
        disabled={!person}
        onSelect={loadShoulderJson}
      />
      {landmarks && <p role="status">Body points ready. {landmarks.confidence === null ? "Confidence not supplied." : `Shoulder confidence: ${Math.round(landmarks.confidence * 100)}%.`}
        {landmarks.clamped && " Warning: a shoulder was outside the image."}</p>}
      {shoulderJsonError && <p role="alert" style={{ color: "#b91c1c" }}>{shoulderJsonError}</p>}
      {studioGarment
        ? <p role="status">Using your garment from the studio.</p>
        : <FilePicker label="Choose garment image" accept={imageTypes} loadedName={garmentAsset?.name} onSelect={(file) => (onGarmentFile ? onGarmentFile(file) : load(file, "garment"))} />}

      {/* OPEN GARMENT EDITOR */}
      {garment && (
        <button style={buttonStyle} onClick={() => setShowPartPainter(true)}>
          Edit Garment Regions
        </button>
      )}
      {isAnalyzingMask && <p role="status">Measuring garment regions…</p>}
      {maskAnalysisError && <p role="alert" style={{ color: "#b91c1c" }}>{maskAnalysisError}</p>}
      {measurements && torsoRows.length === 0 && !showPartPainter && (
        <p role="alert">The saved mask has no usable Body region. Open Edit Garment Regions, mark the main garment as Body, and choose Use Garment Mask.</p>
      )}

      <section aria-label="Image preview" style={{ margin: "20px 0" }}>
        <h2 style={{ fontSize: 22, fontWeight: 700 }}>Preview</h2>
        <label style={{ display: "block", margin: "8px 0" }}>
          <input type="checkbox" checked={showBodyPoints} disabled={!landmarks} onChange={(event) => setShowBodyPoints(event.target.checked)} /> Show body landmarks
        </label>
        <p role="status" aria-live="polite">
          Person: {person ? `${person.naturalWidth} × ${person.naturalHeight} px loaded` : "not loaded"}.
          {" "}Garment: {garment ? `${garment.naturalWidth} × ${garment.naturalHeight} px loaded` : "not loaded"}.
          {landmarks && " Detected body points loaded."}
        </p>
        <label style={{ display: "block", marginBottom: 8 }}>
          <input
            type="checkbox"
            checked={canShowPhotoLayers && showPhotoLayers}
            disabled={!canShowPhotoLayers}
            aria-describedby={!canShowPhotoLayers && !rendererError ? "photo-layers-help" : undefined}
            onChange={(event) => setPhotoLayersOverride(event.target.checked)}
          />
          {" "}Clean up original shirt and keep crossed arms in front
        </label>
        {!canShowPhotoLayers && !rendererError && (
          <p id="photo-layers-help" style={{ margin: "0 0 8px" }}>
            Upload a real person photo and load a garment to enable shirt cleanup and arm layering.
          </p>
        )}
      {rendererError && <p role="alert" style={{ color: "#b91c1c" }}>{rendererError}</p>}
      <div style={{ margin: "8px 0 16px" }}>
        <strong style={{ display: "block", marginBottom: 6 }}>Swap part by part (realistic)</strong>
        {([true, false] as const).map((fit) => (
          <button
            key={fit ? "fit" : "as-is"}
            style={{ ...buttonStyle, marginRight: 8, outline: currentSwap?.fit === fit ? "3px solid #f59e0b" : undefined }}
            onClick={() => runSwap(fit)}
            disabled={!person || !garment || currentSwap?.status === "working"}
          >
            {currentSwap?.status === "working" && currentSwap.fit === fit ? "Swapping…" : fit ? "Fit to my body" : "As is"}
          </button>
        ))}
        <p style={{ margin: "6px 0" }}>Finds the arms, neck and body in your photo and in the garment, takes your own clothes off and puts each part of the garment on the matching part of you. <b>Fit to my body</b> shapes the garment to your figure (and lets a twirled skirt hang); <b>As is</b> keeps the garment&apos;s own shape. Takes up to a minute.</p>
        {currentSwap?.status === "failed" && <p role="alert" style={{ color: "#b91c1c" }}>Swap failed: {currentSwap.error}</p>}
        {currentSwap?.status === "done" && currentSwap.url && (
          <img data-testid="swap-result" src={currentSwap.url} alt="You wearing the garment, swapped part by part" style={{ display: "block", width: "100%", maxWidth: W, borderRadius: 8 }} />
        )}
      </div>
      <div style={{ position: "relative", width: "100%", maxWidth: W, aspectRatio: person ? `${W} / ${H}` : undefined, minHeight: person ? undefined : 140, background: "#eee8e1", borderRadius: 8, overflow: "hidden" }}>
        {person && <img src={person.src} alt="Person used as the fitting background" style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%" }} />}
        {!person && <div data-testid="empty-preview" style={{ padding: 20 }}>
          <strong>Your preview will appear here.</strong>
          <p>Upload a person photo and garment above.</p>
        </div>}
        {/* The cleaned photo sits behind the Three.js shirt. Real arms go above it. */}
        {showPhotoLayers && canShowPhotoLayers && (
          <PhotoTryOnLayer key={`cleanup-${person.src}`} photo={person} kind="shirtCleanup" />
        )}
        <div data-testid="preview-canvas" ref={mountRef} style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 2 }} />
        {showPhotoLayers && canShowPhotoLayers && (
          <PhotoTryOnLayer key={`arms-${person.src}`} photo={person} kind="arms"
            coveredSleeves={sleeveStrength >= 0.85 ? coveredSleeves : undefined} />
        )}
        {showBodyPoints && landmarks && <BodyLandmarkOverlay landmarks={landmarks} width={W} height={H} />}
      </div>
      <fieldset disabled={!person || !garment || Boolean(rendererError)} style={{ border: 0, padding: 0, margin: "16px 0", opacity: !person || !garment || rendererError ? 0.5 : 1 }}>
      <legend style={{ fontWeight: 700 }}>Placement and warp controls</legend>
      {(!person || !garment) && <p>Load both images to enable these controls.</p>}
      <h4>Placement</h4>
      <button
        style={buttonStyle}
        onClick={autoAlign}
        disabled={!person || !garment || isAnalyzingMask || isDetecting}
      >
        {isDetecting ? "Detecting…" : hasExtraLandmarks ? "Fit shirt to detected landmarks" : landmarks ? "Align to detected shoulders" : "Detect and fit shirt"}
      </button>
      {hasExtraLandmarks && garment && !shirtShoulders && !isAnalyzingMask && (
        <p>Save the garment regions to enable the torso and sleeve fit. Shoulder alignment is available now.</p>
      )}
      {landmarkFit && (
        <p role="status">{[
          landmarkFit.usesShoulderEdges ? "Outer shoulders fitted" : "Shoulder joints fitted",
          landmarkFit.usesHips ? "Hem fitted" : null,
          landmarkFit.usesWaist ? "Waist fitted" : null,
          landmarkFit.leftSleeve && sleeveStrength > 0 ? "Image-left sleeve fitted" : null,
          landmarkFit.rightSleeve && sleeveStrength > 0 ? "Image-right sleeve fitted" : null,
        ].filter(Boolean).join(". ")}.</p>
      )}
       {landmarkFit?.lengthLimited && (
        <p>The shirt hem fit uses the closest length inside the slider’s range.</p>
      )}
      {slider("x", x, setX, 0, 1, 0.01, fittedPlacement?.x)}
      {slider("y", y, setY, 0, 1, 0.01, fittedPlacement?.y)}
      {slider("size", scale, setScale, 0.1, 1.5, 0.01, fittedPlacement?.scale)}
      {slider("rotation (deg)", rotation, setRotation, -45, 45, 0.5, fittedPlacement?.rotation)}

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
      {slider("hem width", hem, setHem, -0.3, 0.5, 0.01)}
      {slider("shoulder slope", slope, setSlope, -0.1, 0.25, 0.01)}
      <label style={{ display: "block", margin: "6px 0" }}>
        <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> Show grid
      </label>
      <button style={buttonStyle} onClick={resetWarp}>Reset warp</button>
      </fieldset>
      </section>
    {showPartPainter && garmentAsset && (
      <GarmentPartPainter
        key={garmentAsset.request}
        imageSrc={garmentAsset.image.src}
        onSave={handleGarmentMaskSaved}
        onContinue={() => setShowPartPainter(false)}
        onClose={() => setShowPartPainter(false)}
        continueLabel="Use Garment Mask"
      />
    )}
    </div>
  );
}
