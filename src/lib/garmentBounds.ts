import type {GarmentPart} from "../components/GarmentPartPainter";

//information about a detected garment region
export type GarmentPartBounds = {
  part: GarmentPart;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  pixelCount: number;
  //positions relative to the full garment image
  leftPercent: number;
  topPercent: number;
  widthPercent: number;
  heightPercent: number;
};

//measurements of the garment at one horizontal row
export type GarmentRowBoundary = {
  y: number;
  //left and right edges of the garment
  leftX: number;
  rightX: number;
  //width and centre of this row
  width: number;
  centerX: number;
  //original image coordinates as percentages
  yPercent: number;
  leftPercent: number;
  rightPercent: number;
};

//a single point on the garment image
export type GarmentPoint = {x: number; y: number;};

// (width: the sleeve's average width, its area over its length: a long sleeve is a narrow tube, a cape sleeve wide)
export type GarmentSleeve = { shoulder: GarmentPoint; cuff: GarmentPoint; width?: number };

export type GarmentAnchorPoints = { //important points on the garment
  neckline: {
    left: GarmentPoint;
    right: GarmentPoint;
  } | null;
  shoulders: {
    left: GarmentPoint;
    right: GarmentPoint;
  } | null;
  /** A halter's bust line (its bodice's widest row near the top): where it's fitted to the wearer's chest, as it has
   * no shoulders. Absent for garments with shoulders. */
  bust?: {
    left: GarmentPoint;
    right: GarmentPoint;
  } | null;
};
export type GarmentShapeProfiles = { //multiple points describing the actual garment curves
  neckline: GarmentPoint[]; //curved outline of the neckline opening
  shoulders: {left: GarmentPoint[]; right: GarmentPoint[];}; //upper outer boundaries of the torso
};

export type GarmentMask = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
};

export type GarmentMeasurements = {
  mask: GarmentMask;
  bounds: GarmentPartBounds[];
  rows: GarmentRowBoundary[];
  anchors: GarmentAnchorPoints;
  profiles: GarmentShapeProfiles;
  sleeves?: { left: GarmentSleeve | null; right: GarmentSleeve | null };
};

//these colours match GarmentPartPainter.tsx
const PART_RGB: Record<GarmentPart, [number, number, number]> = {
  arm: [255, 0, 0],
  body: [0, 255, 0],
  neck: [0, 0, 255],
  shoulders: [255, 255, 0],
};

//display information for each region
export const GARMENT_PART_INFO: Record<
  GarmentPart,
  { label: string; color: string }
> = {
  arm: { label: "Sleeves", color: "#ff0000" },
  body: { label: "Main garment", color: "#00cc00" },
  neck: { label: "Neckline", color: "#0000ff" },
  shoulders: { label: "Shoulder details", color: "#d6ad00" },
};

const PARTS: GarmentPart[] = ["arm", "body", "neck", "shoulders"];
const MIN_ALPHA = 64;
// Allow variation around the exact painter colours at blended edges.
const MAX_COLOR_DISTANCE_SQUARED = 110 * 110;

// Legacy magenta paint marks an opening. Blue marks where the garment's collar was detected.
export const NECK_OPENING_COLOR = "#ff00ff";

function neckOpeningOpacity(data: Uint8ClampedArray, index: number): number {
  const red = data[index];
  const green = data[index + 1];
  const blue = data[index + 2];
  return red >= 225 && green <= 30 && blue >= 225 ? data[index + 3] : 0;
}

function makeNeckOpeningTexture(image: HTMLImageElement, erase: (pixels: Uint8ClampedArray) => void) {
  const { naturalWidth: width, naturalHeight: height } = image;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0);

  const pixels = context.getImageData(0, 0, width, height);
  erase(pixels.data);
  context.putImageData(pixels, 0, 0);
  return canvas;
}

function maskMatchesImage(image: HTMLImageElement, { width, height, data }: GarmentMask) {
  return width === image.naturalWidth && height === image.naturalHeight && data.length === width * height * 4;
}

function firstNeckOpeningMark(data: Uint8ClampedArray): number {
  let index = 0;
  while (index < data.length && !neckOpeningOpacity(data, index)) index += 4;
  return index;
}

function erasePaintedNeckOpening(pixels: Uint8ClampedArray, mask: GarmentMask, firstMark: number) {
  // An opening has fabric beyond it (the back collar above): marks along the garment's top edge, with nothing
  // above them (a one-shoulder or strapless neckline's lining), are its edge, not an opening, and stay. (Each
  // column's highest fabric that isn't marked)
  // An opening also has fabric either side of it (the shoulders): marks with none on one side, tucked under a
  // strap, are its edge too. (Each row's outermost fabric that isn't marked)
  const { width, height } = mask;
  const highestFabric = new Int32Array(width).fill(-1);
  const leftFabric = new Int32Array(height).fill(width), rightFabric = new Int32Array(height).fill(-1);
  for (let index = 0; index < mask.data.length; index += 4) {
    if (pixels[index + 3] < MIN_ALPHA || neckOpeningOpacity(mask.data, index)) continue;
    const x = (index / 4) % width, y = Math.floor(index / 4 / width);
    if (highestFabric[x] < 0) highestFabric[x] = y;
    leftFabric[y] = Math.min(leftFabric[y], x);
    rightFabric[y] = Math.max(rightFabric[y], x);
  }
  for (let index = firstMark; index < mask.data.length; index += 4) {
    // The fully painted opening is clear, with a soft edge at partly painted pixels.
    const opacity = neckOpeningOpacity(mask.data, index);
    if (!opacity) continue;
    const x = (index / 4) % width, y = Math.floor(index / 4 / width);
    if (highestFabric[x] < 0 || highestFabric[x] > y || x <= leftFabric[y] || x >= rightFabric[y]) continue;
    pixels[index + 3] *= (255 - opacity) / 255;
  }
}

export function cutOutMarkedNeckOpening(image: HTMLImageElement, mask: GarmentMask): HTMLCanvasElement | null {
  if (!maskMatchesImage(image, mask)) return null;
  const firstMark = firstNeckOpeningMark(mask.data);
  return firstMark < mask.data.length
    ? makeNeckOpeningTexture(image, (pixels) => erasePaintedNeckOpening(pixels, mask, firstMark))
    : null;
}

type GarmentTextureSource = HTMLImageElement | HTMLCanvasElement;

function getTextureSize(image: GarmentTextureSource) {
  return "naturalWidth" in image
    ? { width: image.naturalWidth, height: image.naturalHeight }
    : { width: image.width, height: image.height };
}

function readImagePixels(image: GarmentTextureSource): GarmentMask {
  const { width, height } = getTextureSize(image);
  const isImage = "naturalWidth" in image;
  const canvas = isImage ? document.createElement("canvas") : image;
  if (isImage) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d", {willReadFrequently: true,});
  if (!ctx) {
    throw new Error("Could not create canvas context.");
  }
  if (isImage) ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  return { data, width, height };
}

/** Keep the mesh triangles that can draw visible garment fabric. */
export function getVisibleGarmentTriangles(
  image: GarmentTextureSource,
  uvCoordinates: ArrayLike<number>,
  triangles: ArrayLike<number>,
): number[] {
  const allTriangles = Array.from(triangles);
  const { width, height } = getTextureSize(image);
  if (!width || !height || !allTriangles.length || allTriangles.length % 3 !== 0) {
    return allTriangles;
  }

  try {
    const { data, width, height } = readImagePixels(image);
    if (data.length !== width * height * 4) return allTriangles;

    const containsFabric = (left: number, top: number, right: number, bottom: number) => {
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          if (data[(y * width + x) * 4 + 3] >= 8) return true;
        }
      }
      return false;
    };

    const visible: number[] = [];
    for (let i = 0; i < allTriangles.length; i += 3) {
      const a = allTriangles[i] * 2;
      const b = allTriangles[i + 1] * 2;
      const c = allTriangles[i + 2] * 2;
      const u = [uvCoordinates[a], uvCoordinates[b], uvCoordinates[c]];
      const v = [uvCoordinates[a + 1], uvCoordinates[b + 1], uvCoordinates[c + 1]];
      if (![...u, ...v].every((coordinate) => coordinate >= 0 && coordinate <= 1)) return allTriangles;

      // Three.js UVs start at the bottom. Invert V for canvas pixels and
      // include a one-pixel margin for the texture filter at triangle edges.
      const left = Math.max(0, Math.floor(Math.min(...u) * width - 1));
      const right = Math.min(width - 1, Math.ceil(Math.max(...u) * width + 1) - 1);
      const top = Math.max(0, Math.floor((1 - Math.max(...v)) * height - 1));
      const bottom = Math.min(height - 1, Math.ceil((1 - Math.min(...v)) * height + 1) - 1);
      if (containsFabric(left, top, right, bottom)) visible.push(allTriangles[i], allTriangles[i + 1], allTriangles[i + 2]);
    }
    return visible;
  } catch {
    // A blocked or unavailable canvas read must not disable fold protection.
    return allTriangles;
  }
}

async function readGarmentMask(maskDataUrl: string): Promise<GarmentMask> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load garment mask."));
    img.src = maskDataUrl;
  });
  return readImagePixels(image);
}

function closestGarmentPart(data: Uint8ClampedArray, index: number): GarmentPart | null {
  if (data[index + 3] < MIN_ALPHA) return null;
  const r = data[index];
  const g = data[index + 1];
  const b = data[index + 2];
  let closestPart: GarmentPart | null = null;
  let closestDistance = Infinity;

  for (const part of PARTS) {
    const [targetR, targetG, targetB] = PART_RGB[part];
    const dr = r - targetR;
    const dg = g - targetG;
    const db = b - targetB;
    const distance = dr * dr + dg * dg + db * db;
    if (distance < closestDistance) {
      closestDistance = distance;
      closestPart = part;
    }
  }
  return closestDistance <= MAX_COLOR_DISTANCE_SQUARED ? closestPart : null;
}

function isSleevePixel(mask: Uint8ClampedArray, index: number, textureAlpha: number) {
  // Accept red blends while leaving blue collars, magenta openings and
  // yellow shoulder details with the torso texture. Keep the red-claimed
  // feathered edge when the original fabric is also semi-transparent.
  return textureAlpha > 0 && mask[index + 3] >= Math.min(MIN_ALPHA, textureAlpha) &&
    mask[index] >= 128 && mask[index + 1] < 128 && mask[index + 2] < 128;
}

function makeTextureLayer(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  return context ? { canvas, context, pixels: context.createImageData(width, height) } : null;
}

/** Separate moving sleeves from the torso while retaining the original texture coordinates. */
export function splitSleeveTextures(
  image: GarmentTextureSource,
  mask: GarmentMask,
  centerX: number,
  sleeves: { left: boolean; right: boolean },
): { body: HTMLCanvasElement; left?: HTMLCanvasElement; right?: HTMLCanvasElement } | null {
  const { width, height } = getTextureSize(image);
  if (!(width > 0 && height > 0 && centerX > 0 && centerX < width) || !(sleeves.left || sleeves.right) ||
      mask.width !== width || mask.height !== height || mask.data.length !== width * height * 4) return null;

  try {
    const { data } = readImagePixels(image);
    if (data.length !== mask.data.length) return null;
    const body = makeTextureLayer(width, height);
    const left = sleeves.left ? makeTextureLayer(width, height) : null;
    const right = sleeves.right ? makeTextureLayer(width, height) : null;
    if (!body || (sleeves.left && !left) || (sleeves.right && !right)) return null;
    body.pixels.data.set(data);

    const hasFabric = { left: false, right: false };
    const middle = Math.ceil(centerX);
    const hasSleeve = (index: number) => isSleevePixel(mask.data, index, data[index + 3]);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = (y * width + x) * 4;
        if (data[index + 3] === 0) continue;
        const side = x < middle ? "left" : "right";
        const layer = side === "left" ? left : right;
        if (!layer) continue;

        const isSleeve = hasSleeve(index);
        if (!isSleeve) {
          const hasSleeveNeighbor = (x > (side === "left" ? 0 : middle) && hasSleeve(index - 4)) ||
            (x + 1 < (side === "left" ? middle : width) && hasSleeve(index + 4)) ||
            (y > 0 && hasSleeve(index - width * 4)) || (y + 1 < height && hasSleeve(index + width * 4));
          if (!hasSleeveNeighbor) continue;
          const part = closestGarmentPart(mask.data, index);
          if (part !== "body" && part !== "shoulders") continue;
        }

        layer.pixels.data.set(data.subarray(index, index + 4), index);
        if (isSleeve) {
          // Move all of this pixel's opacity, so the sleeve's old outline cannot show through.
          body.pixels.data[index + 3] = 0;
          hasFabric[side] = true;
        } else {
          // A one-pixel underlap of body fabric softens the split at the shoulder seam.
          layer.pixels.data[index + 3] *= 0.5;
        }
      }
    }

    if (!hasFabric.left && !hasFabric.right) return null;
    body.context.putImageData(body.pixels, 0, 0);
    if (left && hasFabric.left) left.context.putImageData(left.pixels, 0, 0);
    if (right && hasFabric.right) right.context.putImageData(right.pixels, 0, 0);
    return { body: body.canvas, left: hasFabric.left ? left?.canvas : undefined, right: hasFabric.right ? right?.canvas : undefined };
  } catch {
    // Keep the complete original texture when the browser cannot read or split it.
    return null;
  }
}

export function extractGarmentVertexParts(
  { data, width, height }: GarmentMask,
  uvCoordinates: ArrayLike<number>
): (GarmentPart | null)[] {
  const parts: (GarmentPart | null)[] = [];
  for (let i = 0; i + 1 < uvCoordinates.length; i += 2) {
    const u = Math.max(0, Math.min(1, uvCoordinates[i]));
    const v = Math.max(0, Math.min(1, uvCoordinates[i + 1]));
    const x = Math.round(u * (width - 1));
    // Three.js UVs start at the bottom. Image pixels start at the top.
    const y = Math.round((1 - v) * (height - 1));
    parts.push(closestGarmentPart(data, (y * width + x) * 4));
  }
  return parts;
}

function measureBounds({ data, width, height }: GarmentMask): GarmentPartBounds[] {
  //store the boundaries as we discover pixels
  const found = new Map<
    GarmentPart,
    {
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      pixelCount: number;
    }
  >();

  //examine every pixel in the mask
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const closestPart = closestGarmentPart(data, (y * width + x) * 4);
      if (closestPart === null) continue;

      //get or create this category's bounding box
      let bounds = found.get(closestPart);
      if (!bounds) {
        bounds = {minX: x, minY: y, maxX: x, maxY: y, pixelCount: 0,};
        found.set(closestPart, bounds);
      }
      //expand the boundaries to include this pixel
      bounds.minX = Math.min(bounds.minX, x);
      bounds.minY = Math.min(bounds.minY, y);
      bounds.maxX = Math.max(bounds.maxX, x);
      bounds.maxY = Math.max(bounds.maxY, y);
      bounds.pixelCount++;
    }
  }

  const results: GarmentPartBounds[] = []; //convert the detected regions into usable measurements

  for(const part of PARTS) {
    const bounds = found.get(part);
    if (!bounds) continue;
    const boxWidth = bounds.maxX - bounds.minX + 1;
    const boxHeight = bounds.maxY - bounds.minY + 1;
    results.push({
      part,
      ...bounds,

      width: boxWidth,
      height: boxHeight,

      leftPercent: (bounds.minX / width) * 100,
      topPercent: (bounds.minY / height) * 100,
      widthPercent: (boxWidth / width) * 100,
      heightPercent: (boxHeight / height) * 100,
    });
  }
  return results;
}

export async function extractGarmentBounds(maskDataUrl: string): Promise<GarmentPartBounds[]> {
  return measureBounds(await readGarmentMask(maskDataUrl));
}

function findEnclosedNeckOpening(mask: GarmentMask, bounds: readonly GarmentPartBounds[]) {
  const collar = bounds.find(({ part }) => part === "neck");
  const body = bounds.find(({ part }) => part === "body");
  if (!collar || !body || collar.width > body.width * 0.85 || collar.height > body.height * 0.4) return null;

  // One unblocked pixel around the collar lets us mark everything outside it.
  const left = collar.minX - 1;
  const top = collar.minY - 1;
  const width = collar.width + 2;
  const height = collar.height + 2;
  if (left < 0 || top < 0 || left + width > mask.width || top + height > mask.height) return null;

  const COLLAR = 1;
  const INSIDE_COLOR = 2;
  const VISITED = 4;
  const pixels = new Uint8Array(width * height);
  const sourcePixel = (index: number) => ((top + Math.floor(index / width)) * mask.width + left + index % width) * 4;
  for (let index = 0; index < pixels.length; index++) {
    const source = sourcePixel(index);
    const part = closestGarmentPart(mask.data, source);
    // Scaling the detector mask mixes the blue collar with its green neighbor.
    // Keep the blue side of that transition attached to the rim for this cutout.
    const blue = mask.data[source + 2];
    const blendedCollar = mask.data[source + 3] >= MIN_ALPHA &&
      blue >= 128 && blue > mask.data[source + 1] && mask.data[source] <= 32;
    if (part === "neck" || blendedCollar) pixels[index] = COLLAR;
    else if (part === "body" || neckOpeningOpacity(mask.data, source) >= MIN_ALPHA) pixels[index] = INSIDE_COLOR;
  }

  const queue = new Uint32Array(pixels.length);
  function visitRegion(first: number) {
    let count = 1;
    queue[0] = first;
    pixels[first] |= VISITED;
    for (let next = 0; next < count; next++) {
      const index = queue[next];
      const row = Math.floor(index / width);
      const column = index % width;
      // A diagonal gap also makes the opening ambiguous, so permit diagonal paths.
      for (let y = Math.max(0, row - 1); y <= Math.min(height - 1, row + 1); y++) {
        for (let x = Math.max(0, column - 1); x <= Math.min(width - 1, column + 1); x++) {
          const neighbor = y * width + x;
          if (pixels[neighbor] & (COLLAR | VISITED)) continue;
          pixels[neighbor] |= VISITED;
          queue[count++] = neighbor;
        }
      }
    }
    return count;
  }

  visitRegion(0);
  let opening: { interior: number[]; backCollar: number[] } | null = null;
  for (let index = 0; index < pixels.length; index++) {
    if (pixels[index] & (COLLAR | VISITED)) continue;
    const count = visitRegion(index);
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let interiorCount = 0;
    for (let i = 0; i < count; i++) {
      const pixel = queue[i];
      if (!(pixels[pixel] & INSIDE_COLOR)) continue;
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      interiorCount += 1;
    }

    // A small green island near the top center can be skin painted as fabric.
    // Leave the texture alone when the collar is open, off-center, or ambiguous.
    const openingWidth = maxX - minX + 1;
    const openingHeight = maxY - minY + 1;
    const center = left + (minX + maxX) / 2;
    const bodyCenter = (body.minX + body.maxX) / 2;
    if (interiorCount < Math.max(9, count * 0.85, openingWidth * openingHeight * 0.55) ||
        interiorCount > body.pixelCount * 0.18 ||
        openingWidth < 3 || openingHeight < 3 || openingWidth > body.width * 0.65 ||
        openingHeight > body.height * 0.3 || top + maxY > body.minY + body.height * 0.45 ||
        Math.abs(center - bodyCenter) > body.width * 0.18) continue;
    if (opening) return null;

    // The collar above the opening is the back of the garment. Follow each
    // inner column up only through its connected blue pixels. The front rim
    // below the opening and the fabric at the sides stay visible.
    const openingTops = new Int32Array(width).fill(height);
    for (let i = 0; i < count; i++) {
      const pixel = queue[i];
      const x = pixel % width;
      openingTops[x] = Math.min(openingTops[x], Math.floor(pixel / width));
    }
    const backCollar: number[] = [];
    for (let x = minX; x <= maxX; x++) {
      for (let y = openingTops[x] - 1; y >= 0 && (pixels[y * width + x] & COLLAR); y--) {
        backCollar.push(sourcePixel(y * width + x));
      }
    }
    // The enclosed region also contains mixed pixels at the edge of the opening.
    // Clear those with the interior so they cannot leave a strip of old fabric.
    opening = { interior: Array.from(queue.subarray(0, count), sourcePixel), backCollar };
  }
  return opening;
}

/** The back neck of an open neckline (a wide or draped collar, no closed ring): in a front photo, the neck band
 * that is the garment's top edge round its centre is the back of the neck showing above the front. Each column's
 * neck pixels from its top edge down, while they stay neck; null unless they form a band across the centre. */
/** Deepest an open back neck's middle sits below the garment's top, as a share of the garment's height */
const MAX_BACK_NECK_DIP = 0.14;
/** ... and as a share of the neck region's own height */
const MAX_BACK_NECK_DIP_IN_COLLAR = 0.3;
type OpenBackNeck = { pixels: number[]; columns: { x: number; bottom: number }[]; bodyTop: number; bodyBottom: number };
function findOpenBackNeck(mask: GarmentMask, bounds: readonly GarmentPartBounds[]): OpenBackNeck | null {
  const body = bounds.find(({ part }) => part === "body");
  if (!body) return null;
  const { data, width } = mask;
  const garmentTop = Math.min(...bounds.map((b) => b.minY));
  const bottom = body.maxY;
  const maxDepth = garmentTop + (bottom - garmentTop) * 0.3;
  // (The middle of the neck region, when there is one: a long skirt flared to one side, twirled, isn't the middle)
  const collar = bounds.find(({ part }) => part === "neck");
  const centre = collar ? (collar.minX + collar.maxX) / 2 : (body.minX + body.maxX) / 2;
  // A back neck sits about level with the shoulders, at the base of the neck. A neckline whose middle dips well
  // below them (a square or scoop neck showing skin above it) is the front neck, with no back in view
  let centreTop = garmentTop;
  while (centreTop <= bottom && data[(centreTop * width + Math.round(centre)) * 4 + 3] < MIN_ALPHA) centreTop++;
  const dip = centreTop - garmentTop;
  if (dip > (bottom - garmentTop) * MAX_BACK_NECK_DIP) return null;
  // ... and so is one whose middle dips through much of the neck region itself (a halter's or a V neck's straps
  // running up either side of an open front), however long the garment below it: a back neck runs straight across
  // the middle, at the top
  if (collar && dip > collar.height * MAX_BACK_NECK_DIP_IN_COLLAR) return null;
  const columns: { x: number; bottom: number; pixels: number[] }[] = [];
  let centreCovered = false;
  for (let x = body.minX; x <= body.maxX; x++) {
    let y = garmentTop;
    while (y <= maxDepth && data[(y * width + x) * 4 + 3] < MIN_ALPHA) y++;
    if (y > maxDepth || closestGarmentPart(data, (y * width + x) * 4) !== "neck") continue;
    const column: number[] = [];
    for (; y <= maxDepth && closestGarmentPart(data, (y * width + x) * 4) === "neck"; y++) column.push((y * width + x) * 4);
    columns.push({ x, bottom: y - 1, pixels: column });
    if (Math.abs(x - centre) <= body.width * 0.05) centreCovered = true;
  }
  return centreCovered && columns.length >= body.width * 0.2
    ? { pixels: columns.flatMap((c) => c.pixels), columns: columns.map(({ x, bottom }) => ({ x, bottom })), bodyTop: body.minY, bodyBottom: body.maxY }
    : null;
}

/** The back part of an open neckline: everything between its back neck and its front neck. The front neck is
 * traced across the opening, from one end of the back neck to the other, along the strongest change in
 * brightness below the back neck (the front edge's fold or shadow), blurred first so a print or a check pattern
 * doesn't count. A patterned fabric's direction helps it past a collar's own lower edge or a deeper fold, which
 * can be stronger edges than the front neck: the back fabric's check or stripes run differently from the front
 * folded over it (patternLikeBack). The trace is one continuous path, so it can follow a lopsided or wrapped front (a V, a draped
 * collar) rather than only a symmetrical curve. Points the user gives (0-1 of the picture, where the photo
 * misleads the trace: a necklace over the neckline) set the front neck instead: straight lines from one end of the
 * back neck, through the points, to the other. */
function findOpenBackPart(mask: GarmentMask, image: GarmentMask, back: OpenBackNeck, through: readonly GarmentPoint[] = []): number[] {
  const { width, height } = mask;
  if (image.width !== width || image.height !== height) return [];
  const cols = [...back.columns].sort((a, b) => a.x - b.x);
  const first = cols[0], last = cols.at(-1)!;
  const span = last.x - first.x;
  if (span < 8) return [];
  const bottomAt = new Map(cols.map((c) => [c.x, c.bottom]));
  const baseline = (x: number) => first.bottom + (last.bottom - first.bottom) * (x - first.x) / span;
  const topAt = (x: number) => (bottomAt.get(x) ?? Math.round(baseline(x))) + 1;
  // (Points from the user set the front neck; no trace needed)
  if (through.length) return fillBackPart(mask, first.x, last.x, topAt, polyline(through, first, last, width, height));

  // Brightness, box-blurred over a few pixels (summed-area table)
  const radius = Math.max(2, Math.round(width * 0.012));
  const sum = new Float64Array((width + 1) * (height + 1));
  const cnt = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      const [r, g, b] = [image.data[k], image.data[k + 1], image.data[k + 2]];
      // (Grey or dark colourless pixels, like a necklace chain lying over the neckline, don't count: the fabric
      // round them stands in. Bright colourless ones, white in a print, do)
      const colourless = Math.max(r, g, b) - Math.min(r, g, b) < 28 && (r + g * 2 + b) / 4 < 200;
      const opaque = image.data[k + 3] >= MIN_ALPHA && !colourless;
      const v = opaque ? (r + g * 2 + b) / 4 : 0;
      const i = (y + 1) * (width + 1) + x + 1;
      sum[i] = v + sum[i - 1] + sum[i - width - 1] - sum[i - width - 2];
      cnt[i] = (opaque ? 1 : 0) + cnt[i - 1] + cnt[i - width - 1] - cnt[i - width - 2];
    }
  }
  const box = (table: Float64Array, x0: number, y0: number, x1: number, y1: number) =>
    table[(y1 + 1) * (width + 1) + x1 + 1] - table[y0 * (width + 1) + x1 + 1] - table[(y1 + 1) * (width + 1) + x0] + table[y0 * (width + 1) + x0];
  const blurred = (x: number, y: number) => {
    const x0 = Math.max(0, x - radius), x1 = Math.min(width - 1, x + radius);
    const y0 = Math.max(0, y - radius), y1 = Math.min(height - 1, y + radius);
    const n = box(cnt, x0, y0, x1, y1);
    return n ? box(sum, x0, y0, x1, y1) / n : NaN;
  };
  // (Compared over twice the blur on each side: a fold's shadow is a step that stays, a thin line on top of the
  // fabric, like a necklace chain, averages away)
  const reach = radius * 2;
  const edge = (x: number, y: number) => {
    const gy = blurred(x, y + reach) - blurred(x, y - reach);
    const gx = blurred(x + reach, y) - blurred(x - reach, y);
    const g = Math.hypot(gx, gy);
    return Number.isNaN(g) ? 0 : g;
  };

  // Which side of the front neck each pixel looks like, from the weave or print's direction: the back fabric
  // inside the neckline hangs straight, while the front folds round it at an angle (a collar, a flap, a drape), so
  // its check or stripes run differently. Positive like the fabric just under the back neck, negative unlike it,
  // near 0 where there is no clear pattern (plain fabric: the edges alone decide then)
  const backLike = patternLikeBack(image, cols, topAt, radius);
  const backLikeAt = (x: number, y: number) => backLike ? backLike[y * width + x] : 0;
  const band = radius * 4;
  // Each column's cost for the front neck at y: back-unlike pixels above it plus back-like pixels just under it
  const regionCost = (x: number, top: number) => {
    const costs = new Float64Array(height);
    if (!backLike) return costs;
    let unlikeAbove = 0;
    for (let y = top; y < height; y++) {
      let likeBelow = 0;
      for (let yy = y; yy < Math.min(height, y + band); yy++) likeBelow += Math.max(0, backLikeAt(x, yy));
      costs[y] = unlikeAbove + likeBelow;
      unlikeAbove += Math.max(0, -backLikeAt(x, y));
    }
    return costs;
  };
  const regionWeight = 2;

  // The trace: one row per sampled column, chosen for the strongest edges along a continuous path that starts and
  // ends at the back neck (where front and back meet at the shoulders)
  const step = Math.max(1, Math.round(span / 60));
  const xs: number[] = [];
  for (let x = first.x; x < last.x; x += step) xs.push(x);
  xs.push(last.x);
  const deepest = Math.round(back.bodyTop + (back.bodyBottom - back.bodyTop) * 0.42);
  const maxJump = Math.max(3, step * 4);
  const smoothness = 0.6;
  const endReach = radius * 3;
  let previous: Float64Array | null = null;
  const from: Int32Array[] = [];
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const cost = new Float64Array(height).fill(Infinity);
    const link = new Int32Array(height).fill(-1);
    const top = topAt(x);
    const isEnd = i === 0 || i === xs.length - 1;
    const region = regionCost(x, top);
    const lowest = isEnd ? Math.min(deepest, top + endReach) : deepest;
    for (let y = top; y <= lowest; y++) {
      const own = -edge(x, y) + regionWeight * region[y];
      if (!previous) { cost[y] = own; continue; }
      let best = Infinity, bestY = -1;
      for (let py = Math.max(0, y - maxJump); py <= Math.min(height - 1, y + maxJump); py++) {
        const c = previous[py] + smoothness * Math.abs(y - py);
        if (c < best) { best = c; bestY = py; }
      }
      if (bestY >= 0) { cost[y] = own + best; link[y] = bestY; }
    }
    from.push(link);
    previous = cost;
  }
  if (!previous) return [];
  let y = -1, bestCost = Infinity;
  for (let yy = 0; yy < height; yy++) if (previous[yy] < bestCost) { bestCost = previous[yy]; y = yy; }
  if (y < 0) return [];
  const path = new Array<number>(xs.length);
  for (let i = xs.length - 1; i >= 0; i--) { path[i] = y; y = from[i][y]; if (y < 0 && i > 0) return []; }

  return fillBackPart(mask, first.x, last.x, topAt, linear(xs.map((x, i) => ({ x, y: path[i] }))));
}

/** For each pixel, how much its fabric pattern runs the same way as the fabric just under the middle of the back
 * neck (-1 to 1, scaled by how clear the pattern is there); null where the image has no clear pattern to go by.
 * The direction is the gradients' 4-fold angle (a check's lines across and down count the same), averaged over a
 * window a few pattern repeats wide. */
const MIN_PATTERN_CONTRAST = 6; // average brightness change per pixel (0-255)
const MIN_PATTERN_CLARITY = 0.06; // how much the gradients agree on a direction (0-1)
function patternLikeBack(
  image: GarmentMask,
  cols: readonly { x: number; bottom: number }[],
  topAt: (x: number) => number,
  radius: number,
): Float32Array | null {
  const { width, height, data } = image;
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const k = i * 4;
    lum[i] = data[k + 3] >= MIN_ALPHA ? (data[k] + data[k + 1] * 2 + data[k + 2]) / 4 : NaN;
  }
  const cos4 = new Float32Array(width * height);
  const sin4 = new Float32Array(width * height);
  const mag = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx = lum[i + 1] - lum[i - 1];
      const gy = lum[i + width] - lum[i - width];
      const m = Math.hypot(gx, gy);
      if (!Number.isFinite(m) || m === 0) continue;
      const angle = Math.atan2(gy, gx) * 4;
      cos4[i] = m * Math.cos(angle);
      sin4[i] = m * Math.sin(angle);
      mag[i] = m;
    }
  }
  const window = Math.max(3, Math.round(radius * 1.4));
  const [c, s, m] = [cos4, sin4, mag].map((values) => boxAverage(values, width, height, window));
  const angleAt = (i: number) => Math.atan2(s[i], c[i]) / 4;
  const clarity = (i: number) => (m[i] > 0 ? Math.hypot(c[i], s[i]) / m[i] : 0);

  // The reference: just under the middle of the back neck, which is the back fabric in any open neckline
  const middle = cols[Math.floor(cols.length / 2)].x;
  const refY = Math.min(height - 1, topAt(middle) + radius * 2);
  let rc = 0, rs = 0, rm = 0, n = 0;
  for (let y = Math.max(0, refY - radius); y <= Math.min(height - 1, refY + radius); y++) {
    for (let x = Math.max(0, middle - radius * 2); x <= Math.min(width - 1, middle + radius * 2); x++) {
      const i = y * width + x;
      rc += c[i]; rs += s[i]; rm += m[i]; n++;
    }
  }
  // (No pattern to go by: plain fabric, whose gradients are faint, or ones that point every way)
  const refClarity = rm ? Math.hypot(rc, rs) / rm : 0;
  if (rm / Math.max(1, n) < MIN_PATTERN_CONTRAST || refClarity < MIN_PATTERN_CLARITY) return null;
  const reference = Math.atan2(rs, rc) / 4;
  // (Within about 5 degrees counts as the same direction; a fold turns the pattern more than that)
  const same = (5 * Math.PI) / 180;
  const quarter = Math.PI / 4;
  const out = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    if (!(data[i * 4 + 3] >= MIN_ALPHA)) continue;
    const turn = Math.abs((((angleAt(i) - reference + quarter / 2) % quarter) + quarter) % quarter - quarter / 2);
    out[i] = Math.max(-1, Math.min(1, (same - turn) / same)) * Math.min(1, clarity(i) / (refClarity * 1.5));
  }
  return out;
}

// Each pixel's average over a square of the given half-width (summed-area table)
function boxAverage(values: Float32Array, width: number, height: number, half: number) {
  const table = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y + 1) * (width + 1) + x + 1;
      table[i] = values[y * width + x] + table[i - 1] + table[i - width - 1] - table[i - width - 2];
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - half), y1 = Math.min(height - 1, y + half);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - half), x1 = Math.min(width - 1, x + half);
      const sum = table[(y1 + 1) * (width + 1) + x1 + 1] - table[y0 * (width + 1) + x1 + 1] - table[(y1 + 1) * (width + 1) + x0] + table[y0 * (width + 1) + x0];
      out[y * width + x] = sum / ((x1 - x0 + 1) * (y1 - y0 + 1));
    }
  }
  return out;
}

// Straight lines between points (sorted by x), as the y at any x between the first and last
function linear(points: readonly GarmentPoint[]) {
  return (x: number) => {
    if (x <= points[0].x) return points[0].y;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (x <= b.x) return b.x === a.x ? b.y : a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
    }
    return points.at(-1)!.y;
  };
}

// The front neck set by the user: from one end of the back neck, through their points left to right, to the other
function polyline(through: readonly GarmentPoint[], first: { x: number; bottom: number }, last: { x: number; bottom: number }, width: number, height: number) {
  const inside = through
    .map((p) => ({ x: p.x * width, y: p.y * height }))
    .filter((p) => p.x > first.x && p.x < last.x)
    .sort((a, b) => a.x - b.x);
  return linear([{ x: first.x, y: first.bottom }, ...inside, { x: last.x, y: last.bottom }]);
}

// The back part: each column of the opening from just under the back neck down to the front neck
function fillBackPart(mask: GarmentMask, fromX: number, toX: number, topAt: (x: number) => number, frontAt: (x: number) => number) {
  const { width, height, data } = mask;
  const pixels: number[] = [];
  for (let x = fromX; x <= toX; x++) {
    const front = Math.min(height, Math.round(frontAt(x)));
    for (let y = topAt(x); y < front; y++) {
      const k = (y * width + x) * 4;
      if (data[k + 3] >= MIN_ALPHA) pixels.push(k);
    }
  }
  return pixels;
}

/** The back of a garment seen in a front photo, from its part mask: the back neck (the collar band above a closed
 * opening, or an open neckline's top edge) and the inside back (the back fabric showing through a closed
 * opening), each as byte offsets into the mask's RGBA pixels. Null when neither is found. A closed opening's back
 * pieces are the ones cutOutNeckOpening hides when fitting. */
export async function findBackOfNeck(maskDataUrl: string, garmentSrc?: string, frontNeckThrough: readonly GarmentPoint[] = []) {
  const mask = await readGarmentMask(maskDataUrl);
  const bounds = measureBounds(mask);
  const opening = findEnclosedNeckOpening(mask, bounds);
  if (opening) return { width: mask.width, height: mask.height, closed: true, backNeck: opening.backCollar, backInside: opening.interior };
  const backNeck = findOpenBackNeck(mask, bounds);
  if (!backNeck) return null;
  // (The back part needs the garment photo itself, to find its front neck)
  const image = garmentSrc ? await readGarmentMask(garmentSrc).catch(() => null) : null;
  const backInside = image ? findOpenBackPart(mask, image, backNeck, frontNeckThrough) : [];
  return { width: mask.width, height: mask.height, closed: false, backNeck: backNeck.pixels, backInside };
}

/** Use the opening inside a closed collar, allowing older magenta paint to control its interior. */
export function cutOutNeckOpening(
  image: HTMLImageElement,
  mask: GarmentMask,
  measuredBounds?: readonly GarmentPartBounds[],
): HTMLCanvasElement | null {
  if (!maskMatchesImage(image, mask)) return null;
  // (A halter or one-shoulder garment has no neck opening to see through: what's marked at its top edge is its
  // neckline's lining, kept)
  if (isStrapped(mask)) return null;
  const firstMark = firstNeckOpeningMark(mask.data);
  const hasPaint = firstMark < mask.data.length;
  const opening = findEnclosedNeckOpening(mask, measuredBounds ?? measureBounds(mask));
  if (!hasPaint && !opening) return null;
  return makeNeckOpeningTexture(image, (pixels) => {
    if (hasPaint) erasePaintedNeckOpening(pixels, mask, firstMark);
    else if (opening) {
      for (const index of opening.interior) pixels[index + 3] = 0;
    }
    for (const index of opening?.backCollar ?? []) pixels[index + 3] = 0;
  });
}

//extract the left and right boundaries of the main garment
//at every horizontal row of the segmentation mask.
function measureRows({ data, width, height }: GarmentMask): GarmentRowBoundary[] {
  //get the green colour representing the main garment
  const [targetR, targetG, targetB] = PART_RGB.body;
  //store the measurements for each row
  const rawRows: {y: number; leftX: number; rightX: number;}[] = [];

  //scan the image one horizontal row at a time
  for (let y = 0; y < height; y++) {
    let leftX = width;
    let rightX = -1;
    let pixelCount = 0;

    for (let x = 0; x < width; x++) {
      //find the pixel's position in the data array
      const i = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];

      if (a < MIN_ALPHA) continue; //ignore transparent pixels

      //compare this pixel with the main garment green
      const dr = r - targetR;
      const dg = g - targetG;
      const db = b - targetB;
      const distance =dr * dr + dg * dg + db * db;

      //only count pixels belonging to the main garment
      if (distance > MAX_COLOR_DISTANCE_SQUARED) continue;
      // Update the left and right boundaries
      leftX = Math.min(leftX, x);
      rightX = Math.max(rightX, x);
      pixelCount++;
    }

    if (pixelCount < 3) continue; //ignore rows containing only a few isolated pixels

    rawRows.push({y,leftX,rightX}); //save this row's measurements
  }

  if (rawRows.length === 0) { //stop if the main garment wasn't detected
    return [];
  }

  const filledRows: typeof rawRows = [];  //fill small gaps between detected rows, prevents tiny missing sections from breaking the profile.

  for (let i = 0; i < rawRows.length; i++) {
    const current = rawRows[i];
    filledRows.push(current);
    const next = rawRows[i + 1];
    if (!next) continue;
    const gap = next.y - current.y - 1;

    if (gap > 0 && gap <= 5) { //only fill gaps of up to 5 pixels
      for (let step = 1; step <= gap; step++) {
        const ratio = step / (gap + 1);
        const interpolatedLeft = current.leftX + (next.leftX - current.leftX) * ratio;
        const interpolatedRight = current.rightX + (next.rightX - current.rightX) * ratio;
        filledRows.push({y: current.y + step, leftX: interpolatedLeft, rightX: interpolatedRight});
      }
    }
  }

  //smooth the boundaries slightly
  //segmentation pixels can have jagged edges, so use nearby rows to reduce small irregularities.
  const smoothRadius = 2;
  const smoothedRows = filledRows.map((row, index) => {
    let leftTotal = 0;
    let rightTotal = 0;
    let count = 0;
    const start = Math.max(0, index - smoothRadius);
    const end = Math.min(filledRows.length - 1,index + smoothRadius);
    for (let j = start; j <= end; j++) {
      leftTotal += filledRows[j].leftX;
      rightTotal += filledRows[j].rightX;
      count++;
    }
    const leftX = leftTotal / count;
    const rightX = rightTotal / count;
    return {y: row.y, leftX,rightX};
  });

  //convert each row into a complete measurement object
  return smoothedRows.map((row) => {
    const widthOfRow = row.rightX - row.leftX + 1;
    const centerX = (row.leftX + row.rightX) / 2;
    return {
      y: row.y,
      leftX: row.leftX,
      rightX: row.rightX,
      width: widthOfRow,
      centerX,
      //coordinates relative to the full garment image
      yPercent: (row.y / Math.max(1, height - 1)) * 100,
      leftPercent: (row.leftX / width) * 100,
      rightPercent: (row.rightX / width) * 100
    };
  });
}

export async function extractTorsoRowBoundaries(maskDataUrl: string): Promise<GarmentRowBoundary[]> {
  return measureRows(await readGarmentMask(maskDataUrl));
}

//convert the coloured segmentation image into a binary torso mask
//1 = main garment pixel
//0 = everything else
function createTorsoMask({ data, width, height }: GarmentMask): Uint8Array {
  //main garment is represented by green
  const [targetR, targetG, targetB] = PART_RGB.body;
  //create an array with one entry for every image pixel
  const mask = new Uint8Array(width * height);

  //examine every pixel
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    if (a < MIN_ALPHA) continue; //ignore transparent pixels
    const dr = r - targetR;
    const dg = g - targetG;
    const db = b - targetB;
    const distance = dr * dr + dg * dg + db * db;
    if (distance <= MAX_COLOR_DISTANCE_SQUARED) { //mark this pixel if it belongs to the main garment
      mask[p] = 1;
    }
  }
  return mask;
}
//adapted from garmentNeckPoints() in photoTryOn.ts
//finds the left and right edges of the neckline opening.
export function findGarmentNeckPoints(torso: Uint8Array, w: number, h: number): GarmentAnchorPoints["neckline"] {
  let top = h;
  let bottom = -1;
  let minX = w;
  let maxX = -1;

  //find the outer boundaries of the torso
  for (let p = 0; p < torso.length; p++) {
    if (!torso[p]) continue;
    const x = p % w;
    const y = Math.floor(p / w);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }

  if (bottom < 0) return null;
  const centre = Math.round((minX + maxX) / 2); //find the horizontal centre of the torso
  const columnTop = (x: number) => { //find the first garment pixel in a particular column
    for (let y = top; y <= bottom; y++) {
      if (torso[y * w + x]) return y;
    }
    return top;
  };

  const lastRow = top + Math.max(2, Math.round((bottom - top) * 0.12)); //only inspect the upper 12% of the torso

  for(let y = top; y <= lastRow; y++) {
    const row = y * w;
    if (torso[row + centre]) continue; //if the centre is occupied, there is no opening at this row
    let left = centre;
    let right = centre;

    while (left > minX && !torso[row + left - 1]) { //search left until we reach garment pixels
      left--;
    }
    while (right < maxX && !torso[row + right + 1]){ //search right until we reach garment pixels
      right++;
    }

    if (left <= minX || right >= maxX) continue; //check that garment pixels exist on BOTH sides

    const openingWidth = right - left + 1;
    const torsoWidth = maxX - minX;

    if (openingWidth < torsoWidth * 0.08 || openingWidth > torsoWidth * 0.8){ //reject openings that are too narrow or too wide
      continue;
    }

    return {left: {x: left - 1, y: columnTop(left - 1)}, right: {x: right + 1, y: columnTop(right + 1)}}; //return the two neckline anchor points
  }
  return null; //no neckline opening was found
}
//adapted from garmentShoulderPoints() in photoTryOn.ts
//finds the approximate left and right shoulder tips.
function findGarmentShoulderPoints(
  torso: Uint8Array,
  w: number,
  h: number
): GarmentAnchorPoints["shoulders"] {
  let top = h;
  let bottom = -1;

  //find the vertical extent of the garment
  for (let p = 0; p < torso.length; p++) {
    if (!torso[p]) continue;
    const y = Math.floor(p / w);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }

  if (bottom < 0) return null;
  const bandEnd = top + Math.max(2, Math.round((bottom - top) * 0.08)); //only inspect the upper 8% of the torso

  let left = w;
  let right = -1;

  for (let y = top; y <= bandEnd; y++) { //find the outermost garment pixels in the upper region
    for (let x = 0; x < w; x++) {
      if (!torso[y * w + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }

  //make sure the detected points are sufficiently separated
  if (right - left < 4) return null;

  // A garment without shoulders (a halter, straps, strapless) has only its neck strap or straps up there, much
  // narrower than its bodice: its shoulders are put where they would be above its bust instead
  const bodice = findBodiceRow(torso, w, top, bottom);
  if (bodice && (right - left < bodice.width * STRAP_SHARE_OF_BODICE || isHalterTop(torso, w, top, bottom, bodice))) {
    return shouldersAboveBodice(bodice, w, h);
  }

  //find the highest garment pixel in a particular column
  const columnTop = (x: number) => {
    for (let y = top; y <= bottom; y++) {
      if (torso[y * w + x]) return y;
    }
    return top;
  };
  return {left:{x: left, y: columnTop(left)}, right:{x: right, y: columnTop(right)}};
}

/** Top band narrower than this share of the bodice: straps or a halter, not shoulders */
const STRAP_SHARE_OF_BODICE = 0.6;
/** A halter's top (its strap ends, the top 2% of the garment) is narrower than this share of its bodice */
const HALTER_TOP_SHARE = 0.65;
/** A bust is about this share of the shoulders' width (edge to edge)... */
const BUST_SHARE_OF_SHOULDERS = 0.7;
/** ...and sits about this share of the shoulders' width below their tops */
const BUST_BELOW_SHOULDERS = 0.35;

/** A halter or one-shoulder garment: its very top is narrow, its straps' ends going up round the neck or its one
 * strap over a shoulder (a garment with shoulders tops out at its shoulders, either side, about as wide as its
 * bodice) */
function isHalterTop(
  torso: Uint8Array, w: number, top: number, bottom: number,
  bodice: { left: number; right: number; width: number },
) {
  return halterOrOneShoulder(torso, w, top, bottom, bodice) !== null;
}

/** "halter": the garment's very top narrow in the middle (its straps round the neck); "oneShoulder": narrow to
 * one side and staying narrow a while down (a one-shoulder strap); null: neither */
function halterOrOneShoulder(
  torso: Uint8Array, w: number, top: number, bottom: number,
  bodice: { left: number; right: number; width: number },
): "halter" | "oneShoulder" | null {
  const last = top + Math.max(1, Math.round((bottom - top) * 0.02));
  let left = w, right = -1;
  for (let y = top; y <= last; y++) {
    for (let x = 0; x < w; x++) {
      if (!torso[y * w + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  if (right < 0 || bodice.width < 4) return null;
  if (right - left >= bodice.width * HALTER_TOP_SHARE) return null;
  // (Narrow at the very top, in the middle: a halter's straps round the neck)
  const middle = (bodice.left + bodice.right) / 2;
  if (Math.abs((left + right) / 2 - middle) < bodice.width * 0.15) return "halter";
  // (Narrow at the very top to one side: a one-shoulder dress's strap if it stays narrow a while down, as a
  // strap does; not a high collar's edge or a shoulder seen first, with the garment's full width just below)
  const strapEnd = top + Math.max(2, Math.round((bottom - top) * ONE_SHOULDER_STRAP_LENGTH));
  for (let y = last + 1; y <= strapEnd; y++) {
    for (let x = 0; x < w; x++) {
      if (!torso[y * w + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  return right - left < bodice.width * HALTER_TOP_SHARE ? "oneShoulder" : null;
}
/** A halter or one-shoulder garment (see halterOrOneShoulder), from its parts */
function isStrapped(mask: GarmentMask) {
  const torso = createTorsoMask(mask);
  const w = mask.width;
  let top = mask.height, bottom = -1;
  for (let p = 0; p < torso.length; p++) {
    if (!torso[p]) continue;
    const y = Math.floor(p / w);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (bottom < 0) return false;
  const bodice = findBodiceRow(torso, w, top, bottom);
  return bodice !== null && halterOrOneShoulder(torso, w, top, bottom, bodice) !== null;
}

/** A one-shoulder strap stays narrow this far down the garment (a share of its height) */
const ONE_SHOULDER_STRAP_LENGTH = 0.04;

/** A halter's (or strapped or strapless garment's) bust line: its bodice row; null for a garment with shoulders */
export function findGarmentBust(torso: Uint8Array, w: number, h: number): GarmentAnchorPoints["bust"] {
  let top = h, bottom = -1;
  for (let p = 0; p < torso.length; p++) {
    if (!torso[p]) continue;
    const y = Math.floor(p / w);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (bottom < 0) return null;
  const bodice = findBodiceRow(torso, w, top, bottom);
  if (!bodice) return null;
  const bandEnd = top + Math.max(2, Math.round((bottom - top) * 0.08));
  let left = w, right = -1;
  for (let y = top; y <= bandEnd; y++) {
    for (let x = 0; x < w; x++) {
      if (!torso[y * w + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  const top2 = halterOrOneShoulder(torso, w, top, bottom, bodice);
  const strapped = right - left < bodice.width * STRAP_SHARE_OF_BODICE || top2 !== null;
  if (!strapped) return null;
  // (A drape or a sash hanging from a one-shoulder dress's strap widens the bust row on that side only: the
  // bodice is taken as wide as its other side, either side of the skirt's middle, the garment's lower part)
  const centre = top2 === "oneShoulder" ? lowerMiddle(torso, w, top, bottom) : null;
  let { left: bustLeft, right: bustRight } = bodice;
  if (centre !== null && centre > bustLeft && centre < bustRight) {
    const half = Math.min(centre - bustLeft, bustRight - centre);
    if (Math.max(centre - bustLeft, bustRight - centre) > half * ONE_SIDED_DRAPE) {
      bustLeft = Math.round(centre - half);
      bustRight = Math.round(centre + half);
    }
  }
  return { left: { x: bustLeft, y: bodice.y }, right: { x: bustRight, y: bodice.y } };
}

/** A bust row this much wider one side of the garment's middle than the other: a drape on that side */
const ONE_SIDED_DRAPE = 1.25;

/** The middle of the garment's lower part (its bottom 30%: a skirt hangs evenly about the body's middle) */
function lowerMiddle(torso: Uint8Array, w: number, top: number, bottom: number) {
  let sum = 0;
  let rows = 0;
  for (let y = Math.round(bottom - (bottom - top) * 0.3); y <= bottom; y++) {
    let left = w, right = -1;
    for (let x = 0; x < w; x++) {
      if (!torso[y * w + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    if (right < left) continue;
    sum += (left + right) / 2;
    rows += 1;
  }
  return rows ? sum / rows : null;
}

/** The bodice: the widest row in the top fifth of the garment (the bust of a dress or top, under its straps) */
function findBodiceRow(torso: Uint8Array, w: number, top: number, bottom: number) {
  let best: { y: number; left: number; right: number; width: number } | null = null;
  const last = top + Math.round((bottom - top) * 0.2);
  for (let y = top; y <= last; y++) {
    let left = w, right = -1;
    for (let x = 0; x < w; x++) {
      if (!torso[y * w + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    if (right >= left && (!best || right - left > best.width)) best = { y, left, right, width: right - left };
  }
  return best;
}

/** Where a shouldered garment's shoulders would be, above a bodice row: kept inside the image */
function shouldersAboveBodice(bodice: { y: number; left: number; right: number; width: number }, w: number, h: number) {
  const centre = (bodice.left + bodice.right) / 2;
  const half = bodice.width / BUST_SHARE_OF_SHOULDERS / 2;
  const y = Math.max(0, Math.min(h - 1, Math.round(bodice.y - BUST_BELOW_SHOULDERS * half * 2)));
  return {
    left: { x: Math.max(0, Math.round(centre - half)), y },
    right: { x: Math.min(w - 1, Math.round(centre + half)), y },
  };
}
function measureAnchors(mask: Uint8Array, width: number, height: number): GarmentAnchorPoints {
  const neckline = findGarmentNeckPoints(mask,width,height); //reuse the original project's geometric algorithms
  const shoulders = findGarmentShoulderPoints(mask,width,height);
  const bust = findGarmentBust(mask, width, height);
  return bust ? { neckline, shoulders, bust } : { neckline, shoulders };
}

function measureSleeve(
  pixels: readonly number[],
  imageWidth: number,
  shoulder: GarmentPoint,
  shoulderWidth: number,
): GarmentSleeve | null {
  if (pixels.length < 6) return null;

  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  let nearest = Infinity;
  for (const pixel of pixels) {
    const x = pixel % imageWidth - shoulder.x;
    const y = Math.floor(pixel / imageWidth) - shoulder.y;
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumYY += y * y;
    sumXY += x * y;
    nearest = Math.min(nearest, x * x + y * y);
  }
  // Discard red regions far from the seam, such as isolated paint marks.
  if (Math.sqrt(nearest) > Math.max(3, shoulderWidth * 0.4)) return null;
  const meanX = sumX / pixels.length;
  const meanY = sumY / pixels.length;
  const reach = Math.hypot(meanX, meanY);
  if (reach < 2) return null;

  // Look along the longest direction of the sleeve pixels. For a roughly
  // round region, use the direction from the shoulder to its center instead.
  const spreadX = sumXX / pixels.length - meanX * meanX;
  const spreadY = sumYY / pixels.length - meanY * meanY;
  const crossSpread = sumXY / pixels.length - meanX * meanY;
  const angle = Math.atan2(2 * crossSpread, spreadX - spreadY) / 2;
  const along = meanX * Math.cos(angle) + meanY * Math.sin(angle);
  const elongated = Math.hypot(spreadX - spreadY, 2 * crossSpread) > 0.2 * (spreadX + spreadY);
  const useLongAxis = elongated && Math.abs(along) > reach * 0.35;
  const directionX = useLongAxis ? Math.cos(angle) * Math.sign(along) : meanX / reach;
  const directionY = useLongAxis ? Math.sin(angle) * Math.sign(along) : meanY / reach;

  // Group pixels by distance along the sleeve. Averaging the last bands
  // estimates the middle of the opening instead of using one cuff corner.
  const bands: ({ x: number; y: number; count: number } | undefined)[] = [];
  for (const pixel of pixels) {
    const x = pixel % imageWidth;
    const y = Math.floor(pixel / imageWidth);
    const distance = Math.round((x - shoulder.x) * directionX + (y - shoulder.y) * directionY);
    if (distance <= 0) continue;
    const band = bands[distance] ?? (bands[distance] = { x: 0, y: 0, count: 0 });
    band.x += x;
    band.y += y;
    band.count += 1;
  }

  // Trim a small fraction at the very tip so stray pixels don't move the cuff.
  let end = bands.length - 1;
  let trimmed = 0;
  while (end > 0 && trimmed + (bands[end]?.count ?? 0) <= pixels.length * 0.02) {
    trimmed += bands[end]?.count ?? 0;
    end -= 1;
  }
  if (end < Math.max(3, shoulderWidth * 0.05)) return null;
  const start = Math.max(1, end - Math.max(1, Math.round(end * 0.06)));
  let cuffX = 0;
  let cuffY = 0;
  let cuffPixels = 0;
  for (let index = start; index <= end; index++) {
    const band = bands[index];
    if (!band) continue;
    cuffX += band.x;
    cuffY += band.y;
    cuffPixels += band.count;
  }
  if (!cuffPixels) return null;
  const cuff = { x: cuffX / cuffPixels, y: cuffY / cuffPixels };
  const length = Math.max(1, Math.hypot(cuff.x - shoulder.x, cuff.y - shoulder.y));
  return { shoulder, cuff, width: pixels.length / length };
}

function measureSleeves(
  { data, width }: GarmentMask,
  armBounds: GarmentPartBounds,
  shoulders: NonNullable<GarmentAnchorPoints["shoulders"]>,
): NonNullable<GarmentMeasurements["sleeves"]> {
  const pixels = { left: [] as number[], right: [] as number[] };
  const middle = (shoulders.left.x + shoulders.right.x) / 2;
  // The saved mask paints both sleeves red. Split them by the shirt's own
  // center, which can be offset inside a padded image.
  for (let y = armBounds.minY; y <= armBounds.maxY; y++) {
    for (let x = armBounds.minX; x <= armBounds.maxX; x++) {
      const index = y * width + x;
      if (closestGarmentPart(data, index * 4) === "arm") {
        pixels[x < middle ? "left" : "right"].push(index);
      }
    }
  }
  const shoulderWidth = shoulders.right.x - shoulders.left.x;
  return {
    left: measureSleeve(pixels.left, width, shoulders.left, shoulderWidth),
    right: measureSleeve(pixels.right, width, shoulders.right, shoulderWidth),
  };
}

export async function extractGarmentAnchorPoints(maskDataUrl: string): Promise<GarmentAnchorPoints> {
  const mask = await readGarmentMask(maskDataUrl);
  return measureAnchors(createTorsoMask(mask), mask.width, mask.height);
}

//extract the neckline and shoulder profiles.
//adapted from the existing garment anchor-point algorithms with additional column scanning to obtain multiple points.
function measureProfiles(
  mask: Uint8Array,
  width: number,
  height: number,
  anchors?: GarmentAnchorPoints
): GarmentShapeProfiles {
  //find the overall torso boundaries
  let top = height;
  let bottom = -1;
  let minX = width;
  let maxX = -1;

  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const x = p % width;
    const y = Math.floor(p / width);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }

  if (bottom < 0) {
    return {neckline: [],shoulders: {left: [],right: []}}; //return empty profiles if no torso was detected
  }
  //reuse the original garment anchor algorithms
  const { neckline: necklineAnchors, shoulders: shoulderAnchors } = anchors ?? measureAnchors(mask, width, height);
  const torsoHeight = bottom - top;

  //inspect the same approximate regions used by the original anchor-point algorithms
  const necklineBandEnd = top + Math.max(2, Math.round(torsoHeight * 0.12));
  const shoulderBandEnd = top + Math.max(2, Math.round(torsoHeight * 0.08));

  //helper function to find the first garment pixel in a vertical column
  const findFirstGarmentPixel = (
    x: number,
    endY: number
  ): number | null => {
    for (let y = top; y <= Math.min(bottom, endY); y++){
      if (mask[y * width + x]) {
        return y;
      }
    }
    return null;
  };

  //5. helper function: trace the upper boundary between two x coordinates
  const traceUpperBoundary = (xStart: number, xEnd: number,endY: number): GarmentPoint[] => {
    const startX = Math.max(minX, Math.min(xStart, xEnd));
    const finishX = Math.min(maxX, Math.max(xStart, xEnd));
    if (finishX < startX) return [];
    //limit the number of samples so the profile
    //doesn't contain unnecessarily many points
    const sampleStep = Math.max(1, Math.ceil((finishX - startX) / 100));
    const sampleXs: number[] = [];
    for (let x = startX; x <= finishX; x += sampleStep){
      sampleXs.push(x);
    }
    // Always include the final endpoint
    if (sampleXs[sampleXs.length - 1] !== finishX) {
      sampleXs.push(finishX);
    }
    const points: GarmentPoint[] = [];
    // Scan each selected column
    for (const x of sampleXs) {
      const y = findFirstGarmentPixel(x, endY);
      // Skip columns with no garment pixels
      if (y === null) continue;
      points.push({ x, y });
    }
    return points;
  };

  //extract the neckline profile
  //scan vertically across the neckline opening, the first torso pixel in each column tracesthe approximate inner neckline boundary.
  let neckline: GarmentPoint[] = [];
  if (necklineAnchors) {
    neckline = traceUpperBoundary(necklineAnchors.left.x, necklineAnchors.right.x, necklineBandEnd);
  }
  //determine where the shoulder profiles should end.
  //stop at the corresponding neckline points so the shoulder lines don't run through the neck opening.
  const centreX = (minX + maxX) / 2;
  const fallbackGap = (maxX - minX) * 0.08;
  const leftNeckEnd = necklineAnchors ? necklineAnchors.left.x : centreX - fallbackGap;
  const rightNeckStart = necklineAnchors ? necklineAnchors.right.x : centreX + fallbackGap;
  //extracting the left and right shoulder profiles
  const leftShoulderStart = shoulderAnchors?.left.x ?? minX;
  const rightShoulderEnd = shoulderAnchors?.right.x ?? maxX;
  const leftShoulderProfile = traceUpperBoundary(leftShoulderStart, leftNeckEnd, shoulderBandEnd);
  const rightShoulderProfile = traceUpperBoundary(rightNeckStart, rightShoulderEnd,shoulderBandEnd);
  //return all three profiles
  return {neckline, shoulders: {left: leftShoulderProfile, right: rightShoulderProfile}};
}

export async function extractGarmentShapeProfiles(maskDataUrl: string): Promise<GarmentShapeProfiles> {
  const mask = await readGarmentMask(maskDataUrl);
  return measureProfiles(createTorsoMask(mask), mask.width, mask.height);
}

/** Decode the editor's saved mask once for measurement and mesh sampling. */
export async function measureGarmentMask(maskDataUrl: string): Promise<GarmentMeasurements> {
  const mask = await readGarmentMask(maskDataUrl);
  return measureGarmentPixels(mask);
}

/** Shared with the OpenCV worker; no DOM or repeated PNG decoding required. */
export function measureGarmentPixels(mask: GarmentMask): GarmentMeasurements {
  const torso = createTorsoMask(mask);
  const anchors = measureAnchors(torso, mask.width, mask.height);
  const bounds = measureBounds(mask);
  const armBounds = bounds.find(({ part }) => part === "arm");
  return {
    mask,
    bounds,
    rows: measureRows(mask),
    anchors,
    profiles: measureProfiles(torso, mask.width, mask.height, anchors),
    sleeves: armBounds && anchors.shoulders ? measureSleeves(mask, armBounds, anchors.shoulders) : undefined,
  };
}

/** Use a preexisting cutout's alpha to measure its silhouette as the main garment. */
export function measureGarmentCutout(image: HTMLImageElement): GarmentMeasurements | null {
  if (!image.naturalWidth || !image.naturalHeight) return null;
  const mask = readImagePixels(image);
  const { data } = mask;
  const [r, g, b] = PART_RGB.body;
  let hasTransparentPixels = false;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < MIN_ALPHA) {
      hasTransparentPixels = true;
      data[i + 3] = 0;
      continue;
    }
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }

  // An opaque photo supplies no silhouette. Leave its background untouched.
  if (!hasTransparentPixels) return null;
  const rows = measureRows(mask);
  if (rows.length === 0) return null;
  return {
    mask,
    bounds: measureBounds(mask),
    rows,
    anchors: { neckline: null, shoulders: null },
    profiles: { neckline: [], shoulders: { left: [], right: [] } },
  };
}
