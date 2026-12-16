import { findGarmentNeckPoints, measureGarmentPixels } from "../lib/garmentBounds";
import type { GarmentKind, GarmentProfile, Point } from "./schema";
import { refineProductMatte } from "./productMatte";
import { frontCollarFromRegions, shoulderSeams, shortSleeveCuff } from "./garmentSeams";

type CV = typeof import("@techstark/opencv-js");
export type GarmentRequest = { width: number; height: number; rgba: Uint8ClampedArray; parts?: Uint8ClampedArray; kind: GarmentKind; removeBackground: boolean; silhouette?: Uint8Array; cleanupNeutralEdges?: boolean; attachment?: "shoulders" | "hips" };
export type PreparedGarment = { profile: GarmentProfile; rgba: Uint8ClampedArray; parts: Uint8ClampedArray; warnings: string[];
  texture?: { width: number; height: number; rgba: Uint8ClampedArray } };

/** OpenCV runs once per asset, never inside the video inference loop. Every Mat is released. */
export function prepareGarment(cv: CV, input: GarmentRequest): PreparedGarment {
  const { width: w, height: h } = input;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 16 || h < 16 || w > 1024 || h > 1024 || input.rgba.length !== w * h * 4 ||
      (input.parts && input.parts.length !== input.rgba.length) || (input.silhouette && input.silhouette.length !== w * h)) throw new Error("Invalid garment pixels; use an image at least 16 pixels wide/high.");
  const n = w * h, rgba = input.rgba.slice(), warnings: string[] = [];
  const raw = new Uint8Array(n);
  const transparent = input.rgba.some((value, index) => index % 4 === 3 && value < 64);
  const marked = (data: Uint8ClampedArray, k: number) => data[k + 3] >= 64 &&
    Math.max(data[k], data[k + 1], data[k + 2]) >= 100 &&
    Math.max(data[k], data[k + 1], data[k + 2]) - Math.min(data[k], data[k + 1], data[k + 2]) >= 60;
  const transparentParts = input.parts?.some((value, index) => index % 4 === 3 && value < 64);
  let painted = false;
  if (input.parts) for (let k = 0; k < input.parts.length && !painted; k += 4) painted = marked(input.parts, k);
  const disposable: { delete(): void }[] = [];
  const canonical = (pixels: Uint8ClampedArray, k: number): readonly number[] | null => {
    if (pixels[k + 3] < 8 || (pixels[k] > 220 && pixels[k + 1] < 40 && pixels[k + 2] > 220)) return null;
    let best: readonly number[] | null = null, distance = 210 * 210;
    for (const color of [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 0, 255]]) {
      const score = (pixels[k] - color[0]) ** 2 + (pixels[k + 1] - color[1]) ** 2 + (pixels[k + 2] - color[2]) ** 2;
      if (score < distance) { distance = score; best = color; }
    }
    return best;
  };
  const keep = <T extends { delete(): void }>(mat: T): T => { disposable.push(mat); return mat; };
  try {
    if (input.silhouette) {
      for (let i = 0; i < n; i++) raw[i] = input.silhouette[i] > 0 && rgba[i * 4 + 3] > 0 ? 255 : 0;
      warnings.push("Your edited cutout is authoritative. Automatic edge removal and opening cuts are disabled.");
    } else if (transparent || !input.removeBackground) {
      for (let i = 0; i < n; i++) raw[i] = rgba[4 * i + 3] >= 64 ? 255 : 0;
      if (!transparent) warnings.push("Background removal is off. An opaque product photo will appear as a rectangle.");
    } else if (painted) {
      for (let i = 0; i < n; i++) {
        const k = i * 4, p = input.parts!;
        const opening = p[k] > 220 && p[k + 1] < 40 && p[k + 2] > 220;
        raw[i] = p[k + 3] >= 64 && (transparentParts || marked(p, k)) && !opening ? 255 : 0;
      }
      warnings.push("The saved region mask defines the cutout. Review it for missing fabric or retained background.");
    } else {
      const source = keep(cv.matFromArray(h, w, cv.CV_8UC4, rgba));
      const rgb = keep(new cv.Mat());
      cv.cvtColor(source, rgb, cv.COLOR_RGBA2RGB);
      const mask = keep(new cv.Mat()), bg = keep(new cv.Mat()), fg = keep(new cv.Mat());
      const margin = Math.max(1, Math.round(Math.min(w, h) * 0.02));
      cv.grabCut(rgb, mask, new cv.Rect(margin, margin, w - margin * 2, h - margin * 2), bg, fg, 3, cv.GC_INIT_WITH_RECT);
      for (let i = 0; i < n; i++) raw[i] = mask.data[i] === cv.GC_FGD || mask.data[i] === cv.GC_PR_FGD ? 255 : 0;
      warnings.push("OpenCV estimated the background. Use a transparent PNG or painted regions if it removes fabric or keeps the model/background.");
    }
    // Never fill collar/leg holes. Contours remove only very small disconnected components.
    const binary = keep(cv.matFromArray(h, w, cv.CV_8UC1, raw));
    const cleaned = keep(new cv.Mat());
    if (!input.silhouette && !transparent && !painted && input.removeBackground) {
      const kernel = keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3)));
      cv.morphologyEx(binary, cleaned, cv.MORPH_OPEN, kernel);
    } else if (!input.silhouette && !transparent && painted && input.removeBackground) {
      const kernel = keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3)));
      cv.morphologyEx(binary, cleaned, cv.MORPH_CLOSE, kernel);
    } else binary.copyTo(cleaned);
    const contours = keep(new cv.MatVector()), hierarchy = keep(new cv.Mat());
    cv.findContours(cleaned, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const areas: number[] = [];
    for (let i = 0; i < contours.size(); i++) { const c = contours.get(i); try { areas.push(cv.contourArea(c)); } finally { c.delete(); } }
    const largest = Math.max(0, ...areas);
    if (largest < n * 0.002) throw new Error("No usable garment silhouette found. Use a transparent cutout or correct the garment regions.");
    const components = keep(cv.Mat.zeros(h, w, cv.CV_8UC1));
    for (let i = 0; i < areas.length; i++) if (input.silhouette || areas[i] >= Math.max(2, largest * 0.001)) cv.drawContours(components, contours, i, new cv.Scalar(255), cv.FILLED);
    const mask = new Uint8Array(n), parts = new Uint8ClampedArray(n * 4);
    let left = w, top = h, right = 0, bottom = 0, count = 0;
    for (let i = 0; i < n; i++) {
      mask[i] = cleaned.data[i] && components.data[i] ? 255 : 0;
      const p = i * 4;
      if (!input.silhouette && input.parts && input.parts[p] > 220 && input.parts[p + 1] < 40 && input.parts[p + 2] > 220 && input.parts[p + 3] >= 64) mask[i] = 0;
      if (!mask[i]) { rgba[p + 3] = 0; continue; }
      if (input.silhouette) rgba[p + 3] = Math.min(rgba[p + 3], input.silhouette[i]);
      const x = i % w, y = Math.floor(i / w);
      left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y); count++;
      let color = input.parts ? canonical(input.parts, p) : null;
      if (!color && input.parts) {
        // Resizing a transparent region mask leaves faint unlabeled fringes. Borrow nearby real labels
        // instead of inventing green torso pixels along the outer edge of a red sleeve.
        for (let radius = 1; radius <= 3 && !color; radius++) for (let dy = -radius; dy <= radius && !color; dy++) for (let dx = -radius; dx <= radius && !color; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (raw[j] && components.data[j]) color = canonical(input.parts, j * 4);
        }
      }
      parts.set(color ?? [0, 255, 0, 255], p);
    }
    if (count < n * 0.005) throw new Error("The cutout is too small. Correct the mask or use a tightly framed transparent garment image.");
    if (!input.silhouette && input.cleanupNeutralEdges !== false && input.removeBackground && !transparent) {
      const refined = refineProductMatte(rgba, w, h);
      if (refined.removed) warnings.push("Light background remnants were removed from the cutout edge. Review the result before fitting.");
      for (let i = 0; i < n; i++) if (!rgba[i * 4 + 3]) { mask[i] = 0; parts[i * 4 + 3] = 0; }
    }
    if (input.kind === "custom") {
      const dx = right - left, dy = bottom - top;
      const pairAt = (t: number) => ({ left: { x: (left + dx * .1) / w, y: (top + dy * t) / h }, right: { x: (right - dx * .1) / w, y: (top + dy * t) / h } });
      return { rgba, parts, warnings: [...warnings, "Custom placement preserves the cutout silhouette. Calibrate the two placement anchors; no garment topology is assumed."], profile: {
        schema: "designit.garment", version: 1, kind: "custom", attachment: input.attachment ?? "shoulders", image: { width: w, height: h },
        bounds: { left: left / w, right: right / w, top: top / h, bottom: bottom / h }, upper: pairAt(.1), waist: pairAt(.6), hem: pairAt(.95), sleeves: { left: null, right: null }, crotch: null, neckline: null,
      } };
    }
    const geometryParts = parts.slice();
    for (let k = 0; k < geometryParts.length; k += 4) {
      // Collar/shoulder labels are real upper-body fabric. Excluding them moves the estimated shoulder
      // seam inward toward the neck and incorrectly scales the entire garment up.
      if (geometryParts[k + 3] && (geometryParts[k + 2] > 160 || (geometryParts[k] > 160 && geometryParts[k + 1] > 160))) geometryParts.set([0, 255, 0, 255], k);
    }
    const measured = measureGarmentPixels({ data: geometryParts, width: w, height: h });
    const nx = (x: number) => x / w, ny = (y: number) => y / h;
    const row = (y: number) => {
      y = Math.max(top, Math.min(bottom, Math.round(y)));
      let a = w, b = -1;
      for (let x = left; x <= right; x++) if (mask[y * w + x]) { a = Math.min(a, x); b = Math.max(b, x); }
      if (a > b) { a = left; b = right; }
      return { left: { x: nx(a), y: ny(y) }, right: { x: nx(b), y: ny(y) } };
    };
    const height = bottom - top, lower = input.kind === "pants" || input.kind === "skirt";
    let upper = lower ? row(top + height * 0.04) : measured.anchors.shoulders;
    if (upper && !lower) upper = { left: { x: nx(upper.left.x), y: ny(upper.left.y) }, right: { x: nx(upper.right.x), y: ny(upper.right.y) } };
    if (!upper || upper.right.x - upper.left.x < 0.05) {
      const shoulderRow = row(top + height * 0.12);
      upper = shoulderRow;
      warnings.push("Garment upper anchors were estimated. Calibrate them in the garment preview before judging fit.");
    }
    const seams = !lower ? shoulderSeams(parts, w, h) : null;
    if (seams?.left && seams.right && seams.right.x - seams.left.x >= 0.12) upper = { left: seams.left, right: seams.right };
    const upperY = (upper.left.y + upper.right.y) / 2 * h;
    const hem = row(bottom - Math.max(1, height * 0.02));
    const waist = row(upperY + (bottom - upperY) * (input.kind === "dress" ? 0.38 : lower ? 0.15 : 0.8));
    const normalize = (p: Point) => ({ x: nx(p.x), y: ny(p.y) });
    let neckline: GarmentProfile["neckline"] = null;
    const silhouetteNeck = !lower ? findGarmentNeckPoints(mask, w, h) : null;
    if (silhouetteNeck) {
      const neck = silhouetteNeck;
      const center = Math.round((neck.left.x + neck.right.x) / 2);
      let front = -1;
      for (let y = Math.round(Math.min(neck.left.y, neck.right.y)); y < top + height * 0.45; y++) {
        if (mask[y * w + center]) { front = y; break; }
      }
      if (front > Math.max(neck.left.y, neck.right.y) + 1) neckline = {
        left: normalize(neck.left), right: normalize(neck.right), front: normalize({ x: center, y: front }),
        fit: (front - (neck.left.y + neck.right.y) / 2) / (neck.right.x - neck.left.x) > 0.65 ? "preserve" : "neck",
      };
      if (neckline) {
        const curve: Point[] = [];
        const step = Math.max(1, Math.ceil((neck.right.x - neck.left.x) / 48));
        const xs: number[] = [];
        for (let x = neck.left.x; x < neck.right.x; x += step) xs.push(x);
        xs.push(neck.right.x);
        for (const x of xs) {
          for (let y = top; y < top + height * 0.45; y++) if (mask[y * w + x]) { curve.push(normalize({ x, y })); break; }
        }
        if (curve.length === xs.length) neckline.curve = curve;
      }
    }
    const frontCollar = !lower ? frontCollarFromRegions(parts, w, h, rgba) : null;
    if (frontCollar) { neckline = { ...frontCollar, cutOpening: !input.silhouette }; warnings.push(input.silhouette ? "Front collar estimated; your edited opening is preserved. Enable a neckline cut only if wanted." : "A front collar opening was traced from the blue ring; its inner/back product fabric is hidden. Review the opening in calibration."); }
    const span = (upper.right.x - upper.left.x) * w;
    const sleeves = lower ? { left: null, right: null } : {
      left: measured.sleeves?.left ? { shoulder: upper.left, cuff: shortSleeveCuff(parts, w, h, "left", span) ?? normalize(measured.sleeves.left.cuff) } : null,
      right: measured.sleeves?.right ? { shoulder: upper.right, cuff: shortSleeveCuff(parts, w, h, "right", span) ?? normalize(measured.sleeves.right.cuff) } : null,
    };
    if (!lower && !sleeves.left && !sleeves.right) warnings.push("No painted sleeves found. Paint sleeve regions to make them follow arm bends.");
    let crotch: Point | null = null;
    if (input.kind === "pants") {
      const center = Math.round((left + right) / 2);
      for (let y = Math.round(top + height * 0.15); y < top + height * 0.8; y++) {
        if (mask[y * w + center]) continue;
        let l = center, r = center;
        while (l > left && !mask[y * w + l]) l--;
        while (r < right && !mask[y * w + r]) r++;
        if (mask[y * w + l] && mask[y * w + r] && r - l > (right - left) * 0.025) { crotch = { x: nx(center), y: ny(y) }; break; }
      }
      if (!crotch) warnings.push("The trouser leg split was not found. Calibrate the crotch anchor or use a flat-lay cutout with separated legs.");
    }
    return { rgba, parts, warnings, profile: {
      schema: "designit.garment", version: 1, kind: input.kind, image: { width: w, height: h },
      bounds: { left: nx(left), top: ny(top), right: nx(right), bottom: ny(bottom) },
      upper, waist, hem, sleeves, crotch, neckline,
    } };
  } finally { for (const mat of disposable.reverse()) mat.delete(); }
}
