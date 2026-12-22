// The team's shirt fitting (DadaQuota/designit-riipen-fall2026, commit fee324e: PhotoGarmentTryOn), as one
// function: a top or shirt photographed on its own, fitted onto the wearer's photo the way the team's photo try-on
// does it with its fitted defaults (no sliders): the wearer's body points detected, the shirt's parts measured from
// its painted part mask, the shirt's mesh placed and warped to the body (its sleeves along the arms, separately when
// they cross the body), its collar opening cut out; drawn over the photo with the photo's original shirt cleaned up
// under it and the wearer's own arms over it where they cross it.

import * as THREE from "three";
import { DEFAULT_WAIST_POSITION, makeWarpWeights, warpGridVertex } from "./lib/overlayWarp";
import { getLandmarkShirtFit, keepWarpTrianglesOpen, makeSleeveWeights, warpSeparateSleeveMesh, warpSleeveMesh } from "./lib/shirtLandmarkFit";
import { getLandmarkWaistWeight } from "./lib/shirtLandmarkTorso";
import { cutOutNeckOpening, extractGarmentVertexParts, getVisibleGarmentTriangles, measureGarmentMask, splitSleeveTextures } from "./lib/garmentBounds";
import { detectPersonForFit, getPersonPhotoSource } from "./lib/personPhotoAnalysis";
import type { CoveredSleeves, RGBAImage } from "./lib/photoTryOn";

// The team's defaults (PhotoGarmentTryOn)
const DEFAULT_SLEEVE_STRENGTH = 0.65;
const DEFAULT_SLEEVE_SPREAD = 0.75;
const SLEEVE_SIDES = ["left", "right"] as const;
type SleeveSide = (typeof SLEEVE_SIDES)[number];
type GarmentMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

// The garment classes (the clothing model's) the team's shirt fitting is for
const TOP_LABELS = new Set(["Shirt", "Top", "Sweater", "Cardigan", "Jacket", "Vest"]);
// (A garment the clothing model couldn't name, "Item 1" and so on, is tried too: the fitting gives up, and the
// garment goes the usual way, when it finds no shoulders on it)
// (Repeated names are numbered, "Top 1", "Top 2": the number isn't part of the name)
export const isTopLabel = (label: string | null | undefined) => {
  const name = label?.replace(/ \d+$/, "");
  return !!name && (TOP_LABELS.has(name) || name === "Item");
};

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("The image could not be loaded."));
  image.src = src;
});

/** The shirt fitted onto the wearer's photo, as the team's photo try-on draws it; null when the team's fitting can't
 * (the body points cropped or unsure, no shoulders found on the shirt, no WebGL) */
export async function teamShirtOnPhoto(personSrc: string, garmentSrc: string, maskSrc: string): Promise<RGBAImage | null> {
  const [person, garment] = await Promise.all([loadImage(personSrc), loadImage(garmentSrc)]);
  const measurements = await measureGarmentMask(maskSrc);
  const shirtShoulders = measurements.anchors.shoulders;
  if (!shirtShoulders) return null;
  const { landmarks: targets } = await detectPersonForFit(person);
  if (targets.clamped || (targets.confidence !== null && targets.confidence < 0.3)) return null;

  // The team's fitting space: the photo at most 600 wide
  const W = Math.min(600, person.naturalWidth);
  const H = Math.round((W * person.naturalHeight) / person.naturalWidth);
  const fit = getLandmarkShirtFit(targets, { width: W, height: H }, {
    width: garment.naturalWidth, height: garment.naturalHeight,
    shoulders: shirtShoulders, rows: measurements.rows, sleeves: measurements.sleeves,
  });
  const { x, y, scale, rotation } = fit.placement;
  const lengthWarp = fit.lengthWarp;
  const waist = fit.waistNarrowing ?? 0;
  const waistPosition = fit.waistPosition ?? DEFAULT_WAIST_POSITION;
  const hem = 0, slope = 0, sleeveSpread = DEFAULT_SLEEVE_SPREAD;
  const followsWrist = fit.leftSleeve?.followsWrist || fit.rightSleeve?.followsWrist;
  const sleeveStrength = followsWrist ? 1 : DEFAULT_SLEEVE_STRENGTH;
  const separateLeftSleeve = Boolean(fit.leftSleeve?.overlapsTorso);
  const separateRightSleeve = Boolean(fit.rightSleeve?.overlapsTorso);
  const hideLeftSleeve = Boolean(fit.hiddenSleeves.left && sleeveStrength > 0);
  const hideRightSleeve = Boolean(fit.hiddenSleeves.right && sleeveStrength > 0);
  const shirtCenterX = (shirtShoulders.left.x + shirtShoulders.right.x) / 2;
  const hasExtraLandmarks = Boolean(
    targets.shoulderEdges.left || targets.shoulderEdges.right || targets.hipCenter ||
    targets.hips.left || targets.hips.right || targets.waist.left || targets.waist.right ||
    targets.elbows.left || targets.elbows.right || targets.wrists.left || targets.wrists.right);
  const showPhotoLayers = hasExtraLandmarks;

  // The scene: an orthographic camera over the photo, the shirt a 20 x 20 grid carrying its picture
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  const disposables: { dispose: () => void }[] = [renderer];
  try {
    const sourceScale = Math.min(1, 3840 / Math.max(person.naturalWidth, person.naturalHeight), renderer.capabilities.maxTextureSize / Math.max(person.naturalWidth, person.naturalHeight));
    const outWidth = Math.round(person.naturalWidth * sourceScale), outHeight = Math.round(person.naturalHeight * sourceScale);
    renderer.setPixelRatio(1);
    renderer.setSize(outWidth, outHeight, false);
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, -1000, 1000);
    camera.position.z = 10;

    const texture = new THREE.Texture<HTMLImageElement | HTMLCanvasElement>(garment);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    const aspect = garment.naturalHeight / garment.naturalWidth;
    const geometry = new THREE.PlaneGeometry(1, aspect, 20, 20);
    const original = (geometry.attributes.position.array as Float32Array).slice();
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });
    const mesh: GarmentMesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    disposables.push(texture, geometry, material);

    // Its collar's opening cut out; its sleeves on meshes of their own where they cross the body, or hidden
    const garmentMask = measurements.mask, partBounds = measurements.bounds;
    const image = cutOutNeckOpening(garment, garmentMask, partBounds) || garment;
    const split = separateLeftSleeve || separateRightSleeve || hideLeftSleeve || hideRightSleeve
      ? splitSleeveTextures(image, garmentMask, shirtCenterX, { left: separateLeftSleeve || hideLeftSleeve, right: separateRightSleeve || hideRightSleeve })
      : null;
    texture.image = split?.body ?? image;
    texture.needsUpdate = true;
    const separateSleeves: Partial<Record<SleeveSide, { mesh: GarmentMesh; triangles: number[] }>> = {};
    for (const side of SLEEVE_SIDES) {
      if (side === "left" ? hideLeftSleeve : hideRightSleeve) continue;
      const sleeveImage = split?.[side];
      if (!sleeveImage) continue;
      const sleeveGeometry = geometry.clone();
      const sleeveTexture = new THREE.CanvasTexture(sleeveImage);
      sleeveTexture.colorSpace = THREE.SRGBColorSpace;
      const sleeveMaterial = new THREE.MeshBasicMaterial({ map: sleeveTexture, transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
      const sleeveMesh: GarmentMesh = new THREE.Mesh(sleeveGeometry, sleeveMaterial);
      sleeveMesh.frustumCulled = false;
      sleeveMesh.renderOrder = side === "left" ? 1 : 2;
      mesh.add(sleeveMesh);
      disposables.push(sleeveGeometry, sleeveTexture, sleeveMaterial);
      separateSleeves[side] = { mesh: sleeveMesh, triangles: getVisibleGarmentTriangles(sleeveImage, sleeveGeometry.attributes.uv.array, sleeveGeometry.index?.array ?? []) };
    }
    const coveredSleeves: CoveredSleeves = { left: Boolean(separateSleeves.left), right: Boolean(separateSleeves.right) };

    // Placed: moved, sized and turned
    mesh.scale.set(W * scale, W * scale, 1);
    mesh.position.set((x - 0.5) * W, (0.5 - y) * H, 0);
    mesh.rotation.z = (-rotation * Math.PI) / 180;

    // Warped: its torso to the body, then each sleeve along its arm
    const pos = geometry.attributes.position;
    const rows = measurements.rows;
    const torsoCenter = rows.length ? rows.reduce((sum, row) => sum + row.centerX, 0) / rows.length / garment.naturalWidth - 0.5 : 0;
    const lengthAnchor = lengthWarp.anchor?.y ?? ((rows[0]?.y ?? 0) / garment.naturalHeight);
    const parts = extractGarmentVertexParts(garmentMask, geometry.attributes.uv.array);
    const columns = geometry.parameters.widthSegments + 1;
    const bodyWeights = parts && makeWarpWeights(parts, columns, (part) => part === "body");
    const shoulderWeights = parts && makeWarpWeights(parts, columns, (part) => part !== "neck");
    const sleeveWeights = parts && (sleeveStrength > 0 || sleeveSpread < 1) && (fit.leftSleeve || fit.rightSleeve) ? makeSleeveWeights(parts, columns) : null;
    const torsoVertices = original.slice();
    for (let i = 0; i < pos.count; i++) {
      const ox = original[i * 3], oy = original[i * 3 + 1];
      const waistWeight = fit.waistWidthBand ? getLandmarkWaistWeight(ox, oy, aspect, waistPosition, fit.waistWidthBand) : 1;
      const warped = warpGridVertex(ox, oy, aspect, waist, hem, slope, {
        waistPosition, torsoCenter, lengthScale: lengthWarp.scale, lengthAnchor,
        lengthAnchorSlope: lengthWarp.anchor?.shoulderLineSlope,
        bodyWeight: bodyWeights?.[i], waistWeight,
        waistFalloff: fit.waistWidthBand ? "torso" : "gaussian",
        shoulderWeight: shoulderWeights?.[i],
      });
      torsoVertices[i * 3] = warped.x;
      torsoVertices[i * 3 + 1] = warped.y;
    }
    const triangles = geometry.index?.array;
    if (triangles) keepWarpTrianglesOpen(original, torsoVertices, triangles);
    let finalVertices = torsoVertices;
    if (sleeveWeights && parts) {
      const longSleeveWeights = followsWrist ? makeSleeveWeights(parts, columns, true) : sleeveWeights;
      const visibleTriangles = followsWrist && triangles ? getVisibleGarmentTriangles(garment, geometry.attributes.uv.array, triangles) : undefined;
      const imageSize = { width: garment.naturalWidth, height: garment.naturalHeight };
      for (const side of SLEEVE_SIDES) {
        const sleeve = side === "left" ? fit.leftSleeve : fit.rightSleeve;
        if (!sleeve) continue;
        const strength = sleeve.followsWrist ? 1 : DEFAULT_SLEEVE_STRENGTH;
        const separate = separateSleeves[side];
        if (separate) {
          const sleevePositions = separate.mesh.geometry.attributes.position;
          (sleevePositions.array as Float32Array).set(warpSeparateSleeveMesh(original, torsoVertices, imageSize, sleeve, { triangles: separate.triangles, strength, spread: sleeveSpread }));
          sleevePositions.needsUpdate = true;
          continue;
        }
        finalVertices = warpSleeveMesh(original, finalVertices, imageSize, sleeve, {
          side, centerX: shirtCenterX, parts,
          weights: sleeve.followsWrist ? longSleeveWeights : sleeveWeights,
          strength, spread: sleeveSpread,
          triangles: sleeve.followsWrist ? visibleTriangles ?? triangles : triangles,
        });
      }
    }
    if (!sleeveWeights) {
      for (const { mesh: sleeveMesh } of Object.values(separateSleeves)) {
        const sleevePositions = sleeveMesh.geometry.attributes.position;
        (sleevePositions.array as Float32Array).set(torsoVertices);
        sleevePositions.needsUpdate = true;
      }
    }
    (pos.array as Float32Array).set(finalVertices);
    pos.needsUpdate = true;
    renderer.render(scene, camera);

    // Together, as the team's preview stacks them: the photo; its original shirt cleaned up; the shirt; the
    // wearer's own arms where they cross it
    const out = document.createElement("canvas");
    out.width = outWidth; out.height = outHeight;
    const context = out.getContext("2d");
    if (!context) return null;
    context.drawImage(person, 0, 0, outWidth, outHeight);
    const [cleanup, arms] = showPhotoLayers
      ? await Promise.all([shirtCleanupLayer(person).catch(() => null), armsLayer(person, sleeveStrength >= 0.85 ? coveredSleeves : undefined).catch(() => null)])
      : [null, null];
    if (cleanup) context.drawImage(cleanup, 0, 0, outWidth, outHeight);
    context.drawImage(renderer.domElement, 0, 0, outWidth, outHeight);
    if (arms) {
      const matte = document.createElement("canvas");
      matte.width = outWidth; matte.height = outHeight;
      const m = matte.getContext("2d");
      if (m) {
        m.drawImage(person, 0, 0, outWidth, outHeight);
        m.globalCompositeOperation = "destination-in";
        m.drawImage(arms, 0, 0, outWidth, outHeight);
        context.drawImage(matte, 0, 0);
      }
    }
    const pixels = context.getImageData(0, 0, outWidth, outHeight);
    return { width: outWidth, height: outHeight, data: pixels.data };
  } finally {
    for (const item of disposables) item.dispose();
  }
}

const toCanvas = (layer: RGBAImage) => {
  const canvas = document.createElement("canvas");
  canvas.width = layer.width; canvas.height = layer.height;
  const pixels = new ImageData(layer.width, layer.height);
  pixels.data.set(layer.data);
  canvas.getContext("2d")?.putImageData(pixels, 0, 0);
  return canvas;
};

/** The team's cleanup layer (PhotoTryOnLayer "shirtCleanup"): the photo's original shirt rebuilt away, only its
 * changed pixels */
async function shirtCleanupLayer(photo: HTMLImageElement) {
  const [parser, photoTryOn] = await Promise.all([import("./lib/photoTryOnParsing"), import("./lib/photoTryOn")]);
  const source = await getPersonPhotoSource(photo);
  const person = await parser.parsePhoto(source.canvas, source.person);
  const cleaned = photoTryOn.cleanOriginalShirt(person);
  if (!cleaned) return null;
  for (let i = 0; i < cleaned.data.length; i += 4) {
    if (cleaned.data[i] === person.image.data[i] && cleaned.data[i + 1] === person.image.data[i + 1] && cleaned.data[i + 2] === person.image.data[i + 2]) cleaned.data[i + 3] = 0;
  }
  return toCanvas(cleaned);
}

/** The team's arms layer (PhotoTryOnLayer "arms"): a matte of the wearer's forearms and hands where they cross the
 * shirt */
async function armsLayer(photo: HTMLImageElement, coveredSleeves: CoveredSleeves | undefined) {
  const photoTryOn = await import("./lib/photoTryOn");
  const source = await getPersonPhotoSource(photo);
  const person = await source.person;
  const layer = photoTryOn.getVisibleArmLayer(person, { torsoOnly: true, preserveCrossedArmEdges: true, coveredSleeves: coveredSleeves ?? {} });
  return layer ? toCanvas(layer) : null;
}
