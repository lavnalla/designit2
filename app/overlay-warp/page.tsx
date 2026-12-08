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
  DEMO_LEG_POINTS,
  DEMO_POSE,
  getDemoAlignment,
  getPantsAlignment,
  getShirtHemFit,
  getShoulderAlignment,
  makeWarpWeights,
  MAX_GARMENT_LENGTH,
  MIN_GARMENT_LENGTH,
  parsePersonLandmarkJson,
  warpGridVertex,
} from "../../src/lib/overlayWarp";
import {
  getLandmarkShirtFit,
  keepWarpTrianglesOpen,
  makeSleeveWeights,
  warpSeparateSleeveMesh,
  warpSleeveMesh,
} from "../../src/lib/shirtLandmarkFit";
import { getLandmarkWaistWeight, liftShirtShoulders } from "../../src/lib/shirtLandmarkTorso";
import GarmentPartPainter from "../../src/components/GarmentPartPainter";
import PhotoTryOnLayer from "../../src/components/PhotoTryOnLayer";
import BodyLandmarkOverlay from "../../src/components/BodyLandmarkOverlay";
import { detectPersonForFit } from "../../src/lib/personPhotoAnalysis";
import {
  cutOutNeckOpening,
  extractGarmentVertexParts,
  GARMENT_PART_INFO,
  getVisibleGarmentTriangles,
  measureGarmentCutout,
  measureGarmentMask,
  splitSleeveTextures,
  type GarmentMeasurements,
} from "../../src/lib/garmentBounds";

const buttonStyle: CSSProperties = {
  background: "#292524", color: "#fff", border: "1px solid #292524",
  borderRadius: 6, padding: "10px 14px", cursor: "pointer", margin: "6px 0",
};
const DEFAULT_SLEEVE_STRENGTH = 0.65;
const DEFAULT_SLEEVE_SPREAD = 0.75;
const SLEEVE_SIDES = ["left", "right"] as const;

type Placement = ReturnType<typeof getDemoAlignment>;
type SleeveSide = (typeof SLEEVE_SIDES)[number];
type GarmentMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
type SeparateSleeve = { mesh: GarmentMesh; triangles: number[] };
type LoadedImage = { image: HTMLImageElement; name: string };
type LoadedPerson = LoadedImage & { isDemo?: boolean };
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

export default function OverlayWarp() {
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
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  //stores the uploaded person and garment imgs
  const [personAsset, setPerson] = useState<LoadedPerson | null>(null);
  const [garmentAsset, setGarment] = useState<LoadedGarment | null>(null);
  const [shoulderJson, setShoulderJson] = useState<{
    data: ReturnType<typeof parsePersonLandmarkJson>;
    name: string;
    json: unknown;
  } | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [showBodyPoints, setShowBodyPoints] = useState(true);
  const [useIllustratedPose, setUseIllustratedPose] = useState(false);
  const [shoulderJsonError, setShoulderJsonError] = useState<string | null>(null);
  //controls whether the garment editing window is open
  //garment segmentation
  const [showPartPainter, setShowPartPainter] = useState(false);
  const [hasSavedMask, setHasSavedMask] = useState(false);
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
  const canShowPhotoLayers = person !== null && garment !== null && !personAsset?.isDemo && !rendererError;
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
  const garmentBounds = measurements?.bounds ?? [];
  const torsoRows = measurements?.rows ?? [];
  const garmentAnchors = measurements?.anchors;
  const garmentProfiles = measurements?.profiles;
  const shirtShoulders = garmentAnchors?.shoulders;
  const shirtCenterX = shirtShoulders
    ? (shirtShoulders.left.x + shirtShoulders.right.x) / 2
    : (garment?.naturalWidth ?? 0) / 2;
  // A full detected fit turns cleanup on. Keep any explicit choice for this photo and shirt.
  const showPhotoLayers = photoLayersOverride ?? Boolean(landmarkFit && hasExtraLandmarks && shirtShoulders);
  const shirtHemRow = torsoRows.at(-1);
  const demoHipY = (DEMO_LEG_POINTS.leftHip.y + DEMO_LEG_POINTS.rightHip.y) / 2;
  const shirtFit = personAsset?.isDemo && garment && shirtShoulders && shirtHemRow && !isAnalyzingMask
    ? getShirtHemFit(
      { width: W, height: H, shoulders: { left: DEMO_POSE.leftShoulder, right: DEMO_POSE.rightShoulder } },
      {
        width: garment.naturalWidth,
        height: garment.naturalHeight,
        shoulders: shirtShoulders,
        hem: { x: shirtHemRow.centerX, y: shirtHemRow.y },
      },
      demoHipY,
    )
    : null;
  // The pants button can use cutout measurements immediately. The debug
  // outline appears after the editor has saved a mask and closed.
  const showMeasurements = hasSavedMask && !showPartPainter && !isAnalyzingMask;

  const clearShirtLengthFit = () => {
    // The fitted warp depends on the current photo and saved mask.
    setLengthWarp((previous) => previous.anchor?.shoulderLineSlope !== undefined ? { scale: 1 } : previous);
    setLandmarkFit(null);
  };

  const clearShoulderJson = () => {
    shoulderJsonRequestRef.current += 1;
    setShoulderJson(null);
    setIsDetecting(false);
    setUseIllustratedPose(false);
    setShoulderJsonError(null);
    setPhotoLayersOverride(null);
    clearShirtLengthFit();
  };

  const replaceGarment = (asset: LoadedGarment) => {
    maskRequestRef.current += 1;
    setHasSavedMask(false);
    setMeasurements(null);
    clearShirtLengthFit();
    setLengthWarp({ scale: 1 });
    setPhotoLayersOverride(null);
    setMaskAnalysisError(null);
    setIsAnalyzingMask(false);
    setGarment(asset);
    setShowPartPainter(true);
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
      setShoulderJson({ data, name: file.name, json });
      setUseIllustratedPose(false);
    } catch (error) {
      if (request !== shoulderJsonRequestRef.current) return;
      if (error instanceof SyntaxError) {
        setShoulderJsonError("That file could not be read as JSON. Choose the original .json file.");
      } else {
        setShoulderJsonError(error instanceof Error ? error.message : "Could not open the landmark JSON file.");
      }
    }
  };

  const detectBody = async (fitAfterDetection = false) => {
    if (!person || personAsset?.isDemo || isDetecting) return;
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
      setShoulderJson({ data: result.landmarks, name: "Detected from this person photo", json: result.json });
      setUseIllustratedPose(false);
      if (fitAfterDetection && garmentRequest === imageRequestsRef.current.garment && maskRequest === maskRequestRef.current) {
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

  const exportLandmarks = () => {
    if (!shoulderJson) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(shoulderJson.json, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "body-landmarks.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const loadDemo = async () => {
    setIsLoadingDemo(true);
    const personRequest = ++imageRequestsRef.current.person;
    const garmentRequest = ++imageRequestsRef.current.garment;
    setUploadError(null);
    const read = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not load the demo images."));
      image.src = src;
    });
    try {
      const [demoPerson, demoGarment] = await Promise.all([
        read("/overlay-warp/person.svg"), read("/overlay-warp/garment.svg"),
      ]);
      if (personRequest !== imageRequestsRef.current.person || garmentRequest !== imageRequestsRef.current.garment) return;
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrlsRef.current.clear();
      clearShoulderJson();
      setPerson({ image: demoPerson, name: "Illustrated demo person", isDemo: true });
      replaceGarment({ image: demoGarment, name: "Illustrated demo garment", request: garmentRequest });
    } catch (error) {
      if (personRequest === imageRequestsRef.current.person && garmentRequest === imageRequestsRef.current.garment) {
        setUploadError(error instanceof Error ? error.message : "Could not load the demo.");
      }
    } finally {
      setIsLoadingDemo(false);
    }
  };

  const handleGarmentMaskSaved = async (maskDataUrl: string) => {
    const request = ++maskRequestRef.current;
    clearShirtLengthFit();
    setHasSavedMask(true);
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

  const fitLandmarks = (targets: ReturnType<typeof parsePersonLandmarkJson>, shouldersOnly = false) => {
    if (!person || !garment || isAnalyzingMask) return;
    if (targets.clamped || (targets.confidence !== null && targets.confidence < 0.3)) {
      setShoulderJsonError("These body points are cropped or low-confidence. Detect again using a clearer photo, or import reliable matching JSON.");
      return;
    }
    if (shouldersOnly) {
      resetWarp();
      setUseIllustratedPose(false);
      const shoulders = liftShirtShoulders(targets.shoulders, { width: W, height: H });
      applyPlacement(getShoulderAlignment(W, H, garment.naturalWidth, garment.naturalHeight, shoulders, shirtShoulders));
      return;
    }

    // The detector gives us targets on the person. The saved garment regions give us the fabric to move.
    const fit = getLandmarkShirtFit(targets, { width: W, height: H }, {
      width: garment.naturalWidth, height: garment.naturalHeight,
      shoulders: shirtShoulders, rows: torsoRows, sleeves: measurements?.sleeves,
    });
    setUseIllustratedPose(false);
    resetWarp();
    setLengthWarp(fit.lengthWarp);
    setLandmarkFit(fit);
    applyPlacement(fit.placement);
  };

  const autoAlign = (shouldersOnly = false) => {
    if (!person || !garment || isAnalyzingMask || isDetecting) return;
    if (landmarks) return fitLandmarks(landmarks, shouldersOnly);
    if (personAsset?.isDemo) {
      resetWarp();
      applyPlacement(getDemoAlignment(W, H, garment.naturalWidth, garment.naturalHeight, shirtShoulders));
    } else {
      void detectBody(true);
    }
  };

  const fitShirt = () => {
    if (!shirtFit) return;
    setUseIllustratedPose(true);
    resetWarp();
    applyPlacement(shirtFit);
    setLengthWarp({
      scale: shirtFit.lengthScale,
      anchor: { y: shirtFit.lengthAnchor, shoulderLineSlope: shirtFit.lengthAnchorSlope },
    });
  };

  const fitPants = () => {
    if (!person || !garment || isAnalyzingMask) return;

    // Start with the saved rows, or measure an already-transparent cutout.
    // Both inputs provide garment pixels in the same coordinate system.
    let fitRows = torsoRows;
    if (fitRows.length === 0) {
      try {
        // Keep these fallback rows separate from the painted mask preview.
        fitRows = measureGarmentCutout(garment)?.rows ?? [];
      } catch (error) {
        console.error("Could not measure the garment cutout:", error);
        setMaskAnalysisError("Could not measure the cutout. Fitting using the full image size.");
      }
    }

    const fit = getPantsAlignment(W, H, garment.naturalWidth, garment.naturalHeight, fitRows);
    resetWarp();
    applyPlacement(fit);
    setLengthWarp({ scale: fit.lengthScale, anchor: { y: fit.lengthAnchor } });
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H);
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

  return ( //A LOT OF FRONTEND CODE BELOW, SHOULD LATER BE REMOVED
    <div style={{ padding: 20, maxWidth: 640, margin: "0 auto" }}>
      <Link href="/studio">← Back to Studio</Link>
      <h1 style={{ fontSize: 28, fontWeight: 700, marginTop: 16 }}>Photo try-on demo</h1>
      <ol style={{ margin: "12px 0", paddingLeft: 24, listStyle: "decimal" }}>
        <li>Upload a person photo with shoulders and hips visible.</li>
        <li>Upload a garment cutout, review its painted regions, and choose Use Garment Mask.</li>
        <li>Choose Detect and fit shirt. Check the body points and refine the sliders.</li>
      </ol>
      <p>Use a transparent garment PNG for a clean overlay. JSON import is optional. Detection runs in your browser; the first model load can take a minute.</p>
      <button style={buttonStyle} type="button" disabled={isLoadingDemo} onClick={() => void loadDemo()}>{isLoadingDemo ? "Loading demo images…" : "Load illustrated demo pair"}</button>
      {uploadError && <p role="alert" style={{ color: "#b91c1c" }}>{uploadError}</p>}
      <FilePicker label="Choose person photo" accept={imageTypes} loadedName={personAsset?.name} onSelect={(file) => load(file, "person")} />
      <button type="button" style={buttonStyle} disabled={!person || Boolean(personAsset?.isDemo) || isDetecting}
        onClick={() => void detectBody()}>
        {isDetecting ? "Detecting body landmarks…" : "Detect body landmarks"}
      </button>
      {isDetecting && <p role="status">Finding shoulders, hips, waist and visible arm joints. Please wait for the body models to load.</p>}
      <FilePicker
        label="Choose landmark JSON for this photo"
        accept=".json,application/json"
        loadedName={shoulderJson?.name}
        disabled={!person}
        onSelect={loadShoulderJson}
      />
      <button type="button" style={{ ...buttonStyle, marginLeft: 8 }} disabled={!shoulderJson || isDetecting} onClick={exportLandmarks}>
        Download landmark JSON
      </button>
      {landmarks && <p role="status">Body points ready. {landmarks.confidence === null ? "Confidence not supplied." : `Shoulder confidence: ${Math.round(landmarks.confidence * 100)}%.`}
        {landmarks.clamped && " Warning: a shoulder was outside the image."}</p>}
      {shoulderJsonError && <p role="alert" style={{ color: "#b91c1c" }}>{shoulderJsonError}</p>}
      <FilePicker label="Choose garment image" accept={imageTypes} loadedName={garmentAsset?.name} onSelect={(file) => load(file, "garment")} />

      {/* OPEN GARMENT EDITOR */}
      {garment && (
        <button style={buttonStyle} onClick={() => setShowPartPainter(true)}>
          Edit Garment Regions
        </button>
      )}

      <section aria-label="Image preview" style={{ margin: "20px 0" }}>
        <h2 style={{ fontSize: 22, fontWeight: 700 }}>Preview</h2>
        <label style={{ display: "block", margin: "8px 0" }}>
          <input type="checkbox" checked={showBodyPoints} disabled={!landmarks} onChange={(event) => setShowBodyPoints(event.target.checked)} /> Show body landmarks
        </label>
        <p role="status" aria-live="polite">
          Person: {person ? `${person.naturalWidth} × ${person.naturalHeight} px loaded` : "not loaded"}.
          {" "}Garment: {garment ? `${garment.naturalWidth} × ${garment.naturalHeight} px loaded` : "not loaded"}.
          {useIllustratedPose ? " Using the illustrated shoulder and hip points." : landmarks && " Detected body points loaded."}
          {isLoadingDemo && " Loading demo images…"}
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
      <div style={{ position: "relative", width: "100%", maxWidth: W, aspectRatio: person ? `${W} / ${H}` : undefined, minHeight: person ? undefined : 140, background: "#eee8e1", borderRadius: 8, overflow: "hidden" }}>
        {person && <img src={person.src} alt="Person used as the fitting background" style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%" }} />}
        {!person && <div data-testid="empty-preview" style={{ padding: 20 }}>
          <strong>Your preview will appear here.</strong>
          <p>Start with the demo images using the button below, or upload a person photo and garment above.</p>
          <button
            type="button"
            style={{ ...buttonStyle, display: "inline-flex", alignItems: "center", minHeight: 44, opacity: isLoadingDemo ? 0.6 : 1 }}
            disabled={isLoadingDemo}
            onClick={() => void loadDemo()}
          >
            {isLoadingDemo ? "Loading demo images…" : "Try demo images"}
          </button>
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
        onClick={() => autoAlign()}
        disabled={!person || !garment || isAnalyzingMask || isDetecting}
      >
        {isDetecting ? "Detecting…" : hasExtraLandmarks ? "Fit shirt to detected landmarks" : landmarks ? "Align to detected shoulders" : personAsset?.isDemo ? "Align to demo shoulders" : "Detect and fit shirt"}
      </button>
      {" "}
      {hasExtraLandmarks && (
        <button style={buttonStyle} onClick={() => autoAlign(true)} disabled={!person || !garment || isAnalyzingMask || isDetecting}>
          Align to shoulders only
        </button>
      )}
      {" "}
      {personAsset?.isDemo && (
        <>
          <button type="button" style={buttonStyle} onClick={fitShirt} disabled={!shirtFit}>
            Fit shirt to illustrated pose
          </button>
          {" "}
        </>
      )}
      {personAsset?.isDemo && <button style={buttonStyle} onClick={fitPants} disabled={!person || !garment || isAnalyzingMask}>
        Fit Pants (illustrated demo only)
      </button>}
      {personAsset?.isDemo && garment && !shirtFit && !isAnalyzingMask && (
        <p>Save a garment mask that shows both shirt shoulders and the hem to enable the demo shirt fit.</p>
      )}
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
      {(landmarkFit?.lengthLimited || (useIllustratedPose && shirtFit?.lengthLimited)) && (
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
      <h2 style={{ fontSize: 22, fontWeight: 700 }}>Garment analysis</h2>
      {!hasSavedMask && <p>{garment
        ? "No mask analyzed yet. Choose Edit Garment Regions, mark the main garment as Body (green), then choose Use Garment Mask. Image uploads alone do not produce profile measurements."
        : "Load a garment first. Profile measurements appear after you edit and save its garment regions."}</p>}
      {showMeasurements && garmentProfiles && torsoRows.length === 0 && (
        <p role="alert">The saved mask has no usable green Body region. Open Edit Garment Regions, paint the main garment as Body (green), and choose Use Garment Mask again.</p>
      )}
      {/* GARMENT BOUNDARY RESULTS */}
      {isAnalyzingMask && <p>Analyzing garment...</p>}
      {maskAnalysisError && (
        <p role="alert" style={{ color: "#b91c1c" }}>
          {maskAnalysisError}
        </p>
      )}

{/* ROW-BY-ROW TORSO BOUNDARIES */}

{garment && showMeasurements && torsoRows.length > 0 && (
  <div style={{ marginTop: 25 }}>
    <h3>Torso Row-by-Row Analysis</h3>
    <p>
      Each horizontal line represents the detected
      width of the main garment at that height.
    </p>
    {/*garment image with row measurements */}
    <div style={{
      position: "relative",
      width: "100%",
      maxWidth: 400
    }}>
      {/* Original shirt */}
      <img
        src={garment.src}
        alt="Torso row analysis"
        style={{
          display: "block",
          width: "100%",
          height: "auto"
        }}
      />
      {/*SVG overlay containing the measurements */}
      <svg
        viewBox={`0 0 ${garment.naturalWidth} ${garment.naturalHeight}`}
        preserveAspectRatio="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none"
        }}
      >
        {/* Draw horizontal width measurements */}
        {torsoRows
          .filter((_, index) =>
            index % Math.max(
              1,
              Math.ceil(torsoRows.length / 30)
            ) === 0
          )
          .map((row) => (
            <line
              key={row.y}
              x1={row.leftX}
              y1={row.y}
              x2={row.rightX}
              y2={row.y}
              stroke="#06b6d4"
              strokeWidth={2}
              opacity={0.65}
            />
          ))}

        {/*connect the left boundary points */}
        <polyline
          points={torsoRows
            .map((row) => `${row.leftX},${row.y}`)
            .join(" ")}
          fill="none"
          stroke="#ef4444"
          strokeWidth={3}
        />

        {/*connect the right boundary points */}
        <polyline
          points={torsoRows
            .map((row) => `${row.rightX},${row.y}`)
            .join(" ")}
          fill="none"
          stroke="#2563eb"
          strokeWidth={3}
        />
        {/* NECKLINE PROFILE */}
        {garmentProfiles && garmentProfiles.neckline.length >= 2 && (
          <polyline
            points={garmentProfiles.neckline
              .map((point) => `${point.x},${point.y}`)
              .join(" ")}
            fill="none"
            stroke="#a855f7"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* LEFT SHOULDER PROFILE */}
        {garmentProfiles && garmentProfiles.shoulders.left.length >= 2 && (
          <polyline
            points={garmentProfiles.shoulders.left
              .map((point) => `${point.x},${point.y}`)
              .join(" ")}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* RIGHT SHOULDER PROFILE */}
        {garmentProfiles && garmentProfiles.shoulders.right.length >= 2 && (
          <polyline
            points={garmentProfiles.shoulders.right
              .map((point) => `${point.x},${point.y}`)
              .join(" ")}
            fill="none"
            stroke="#d97706"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* NECKLINE ANCHOR POINTS */}
        {garmentAnchors?.neckline && (
          <g>
            {/* Left neckline */}
            <circle
              cx={garmentAnchors.neckline.left.x}
              cy={garmentAnchors.neckline.left.y}
              r={Math.max(5, garment.naturalWidth * 0.01)}
              fill="#2563eb"
              stroke="white"
              strokeWidth={2}
            />
            {/* Right neckline */}
            <circle
              cx={garmentAnchors.neckline.right.x}
              cy={garmentAnchors.neckline.right.y}
              r={Math.max(5, garment.naturalWidth * 0.01)}
              fill="#2563eb"
              stroke="white"
              strokeWidth={2}
            />
            <text
              x={garmentAnchors.neckline.left.x}
              y={garmentAnchors.neckline.left.y < 25 ? garmentAnchors.neckline.left.y + 20:
              garmentAnchors.neckline.left.y - 10 //prevents cutoff
              }
              fill="#2563eb"
              fontSize={Math.max(10, garment.naturalWidth * 0.025)}
            >
              N-L
            </text>
            <text
              x={garmentAnchors.neckline.right.x}
              y={garmentAnchors.neckline.right.y < 25 ? garmentAnchors.neckline.right.y + 20:
              garmentAnchors.neckline.right.y - 10} //prevents cutoff
              fill="#2563eb"
              fontSize={Math.max(10, garment.naturalWidth * 0.025)}
            >
              N-R
            </text>
          </g>
        )}

        {/* SHOULDER ANCHOR POINTS */}
        {garmentAnchors?.shoulders && (
          <g>
            {/* Left shoulder */}
            <circle
              cx={garmentAnchors.shoulders.left.x}
              cy={garmentAnchors.shoulders.left.y}
              r={Math.max(5, garment.naturalWidth * 0.01)}
              fill="#facc15"
              stroke="#222"
              strokeWidth={2}
            />
            {/* Right shoulder */}
            <circle
              cx={garmentAnchors.shoulders.right.x}
              cy={garmentAnchors.shoulders.right.y}
              r={Math.max(5, garment.naturalWidth * 0.01)}
              fill="#facc15"
              stroke="#222"
              strokeWidth={2}
            />
            <text
              x={garmentAnchors.shoulders.left.x}
              y={garmentAnchors.shoulders.left.y - 10}
              fill="#b45309"
              fontSize={Math.max(10, garment.naturalWidth * 0.025)}
            >
              S-L
            </text>
            <text
              x={garmentAnchors.shoulders.right.x}
              y={garmentAnchors.shoulders.right.y - 10}
              fill="#b45309"
              fontSize={Math.max(10, garment.naturalWidth * 0.025)}
            >
              S-R
            </text>
          </g>
        )}
      </svg>
    </div>

    {/* Numerical summary */}
    <h4>Torso Measurements</h4>
    <p>
      Number of measured rows: {torsoRows.length}
    </p>
    <p>
      Top of measured region: {torsoRows[0].y} px
    </p>
    <p>
      Bottom of measured region: {torsoRows[torsoRows.length - 1].y} px
    </p>
    <p>
      Narrowest measured width: {
        Math.min(...torsoRows.map((row) => row.width)).toFixed(1)
      } px
    </p>
    <p>
      Widest measured width: {
        Math.max(...torsoRows.map((row) => row.width)).toFixed(1)
      } px
    </p>
  </div>
)}
      {garment && showMeasurements &&
        !maskAnalysisError && garmentBounds.length === 0 && (
          <p>No garment regions were detected.</p>
        )}

      {garment && showMeasurements && garmentBounds.length > 0 && (
        <div style={{ margin: "20px 0" }}>
          <h3>Garment Boundaries</h3>
          {/* Original shirt with bounding boxes */}
          <div style={{
            position: "relative",
            width: "100%",
            maxWidth: 400
          }}>
            <img
              src={garment.src}
              alt="Garment"
              style={{
                display: "block",
                width: "100%",
                height: "auto"
              }}
            />
            {garmentBounds.map((region) => (
              <div
                key={region.part}
                style={{
                  position: "absolute",
                  left: `${region.leftPercent}%`,
                  top: `${region.topPercent}%`,
                  width: `${region.widthPercent}%`,
                  height: `${region.heightPercent}%`,
                  border: `2px solid ${GARMENT_PART_INFO[region.part].color}`,
                  boxSizing: "border-box",
                  pointerEvents: "none"
                }}
              >
                <span style={{
                  background: GARMENT_PART_INFO[region.part].color,
                  color: "#fff",
                  fontSize: 10
                }}>
                  {GARMENT_PART_INFO[region.part].label}
                </span>
              </div>
            ))}
          </div>

          {/* Numerical measurements */}
          <h4>Measurements</h4>
          {garmentBounds.map((region) => (
            <p key={region.part}>
              <strong>
                {GARMENT_PART_INFO[region.part].label}
              </strong>
              {" — "}
              {region.width} × {region.height} px
              {" ("}
              {region.pixelCount.toLocaleString()} pixels
              {")"}
            </p>
          ))}
        </div>
      )}
      {showMeasurements && garmentProfiles && <>
      <h4>Garment Anchor Points</h4>
      {/* Neckline coordinates */}
      {garmentAnchors?.neckline ? (
        <div>
          <strong>Neckline</strong>
          <p>
            Left: (
            {garmentAnchors.neckline.left.x},
            {garmentAnchors.neckline.left.y}
            )
          </p>
          <p>
            Right:(
            {garmentAnchors.neckline.right.x},
            {garmentAnchors.neckline.right.y}
            )
          </p>
        </div>
      ) : (
        <p>Neckline opening not detected.</p>
      )}
      {/* Shoulder coordinates */}
      {garmentAnchors?.shoulders ? (
        <div>
          <strong>Shoulders</strong>
          <p>
            Left: (
            {garmentAnchors.shoulders.left.x},
            {garmentAnchors.shoulders.left.y}
            )
          </p>
          <p>
            Right: (
            {garmentAnchors.shoulders.right.x},
            {garmentAnchors.shoulders.right.y}
            )
          </p>
        </div>
      ) : (
        <p>Garment shoulder points not detected.</p>
      )}
      <h4>Garment Shape Profiles</h4>
      <p>
        Neckline profile points:{" "}
        {garmentProfiles?.neckline.length ?? 0}
      </p>
      <p>
        Left shoulder profile points:{" "}
        {garmentProfiles?.shoulders.left.length ?? 0}
      </p>
      <p>
        Right shoulder profile points:{" "}
        {garmentProfiles?.shoulders.right.length ?? 0}
      </p>
      </>}


    {/* Open the existing garment segmentation editor */}

    {/* EXISTING AUTOMATIC GARMENT SEGMENTATION EDITOR */}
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
