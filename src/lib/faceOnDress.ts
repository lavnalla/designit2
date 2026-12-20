/**
 * The wearer's head (hair, face and neck) put on a garment photo, in place of the person in it: a model's head
 * taken away (filled from what's around it) and the wearer's put there, the same size, matched by their eyes;
 * the model's skin (arms, neck) given the wearer's skin tone. With no one in the photo (a garment on its own),
 * the head goes above the garment's neckline, sized to its shoulders. Never drawn over the garment: the neck
 * goes into it.
 */

/** RGBA pixels */
export type Img = { width: number; height: number; data: Uint8ClampedArray };
/** A person parse of a photo, at its pixels: the class of each pixel and the pose's points (0-1), if found */
export type Parse = { width: number; height: number; human: Uint8Array; pose: { x: number; y: number; visibility?: number }[] | null };

const HAIR = 1, BODY_SKIN = 2, FACE = 3, CLOTHES = 4;
const LEFT_EYE = 2, RIGHT_EYE = 5, LEFT_SHOULDER = 11, RIGHT_SHOULDER = 12;
/** Fewer face pixels than this share of the photo: no one's face in it */
const LEAST_FACE = 0.0015;
/** How far out from the face, either side (a share of its width), the neck's skin is taken */
const NECK_SIDE = 0.35;
/** With no shoulders found, how far below the face the neck is cut (a share of the face's height) */
const NECK_BELOW_FACE = 0.6;
/** The model's face and hair taken away this much further out (pixels), their edge with it */
const ERASE_MARGIN = 3;
/** Long hair (over the garment, often taken for it) is the hair's colour this close (red, green and blue summed)
 * and joined to it, within this many face widths either side of the face and face heights below it */
const HAIR_COLOUR = 70;
const HAIR_SIDE = 2.5;
const HAIR_BELOW = 3.5;
/** A garment's neck opening starts within this share of its shoulders' span from its top, and is looked for this
 * far down */
const OPENING_STARTS = 0.15;
const OPENING_DEPTH = 0.5;
/** The wearer's shoulder line goes this share of the way down the neck opening (its bottom is the front neckline,
 * a little below the shoulders) */
const SHOULDERS_IN_OPENING = 0.7;
/** The garment's torso: this share of its shoulders' span either side of its middle (its sleeves are further out) */
const TORSO_HALF = 0.3;
/** A gap in a garment is at least this wide (a share of its shoulders' span): narrower is a white dot of its print */
const LEAST_GAP = 0.06;
/** A garment's top corners are looked for this far below its top (a share of its top's width), a point lower down
 * counting as this much less far out (pixels per row): the sides of a skirt or a hanging drape aren't its corners */
const CORNER_ROWS = 0.35;
const CORNER_SLANT = 0.7;
/** The shoulders' ends: the corners with a point lower down counting as this much less far out (a sleeve's tip
 * lower down isn't the shoulder's end) */
const TOP_CORNER_SLANT = 2;
/** The neck's half-width (a share of the face's width), and how far the shoulders rise to meet it above the
 * shoulder line (a share of the shoulders' span) */
const NECK_HALF = 0.32;
const SHOULDER_RISE = 0.08;
/** A body in a photo: its shoulders this far apart at least (a share of its width), and its clothes and skin
 * this share of it */
const LEAST_BODY_SHOULDERS = 0.1;
const LEAST_BODY = 0.1;
/** The room added above a photo takes its colours from this many of its top rows, blurred across this share of
 * its width, blended into it over this many rows */
const PAD_FROM_ROWS = 12;
/** The wearer's neck fades into the model's over this much above their shoulders (a share of their span) */
const NECK_FADE = 0.12;
/** A garment is the same on both sides when this share of it matches its mirror image */
const MIRROR_SAME = 0.65;
const PAD_BLUR = 0.08;
const PAD_BLEND = 10;
/** The neck alone, from the wearer's photo, on a garment on its own (the shoulders' skin is drawn shaped) */
const NECK_ALONE = -0.12;
/** The shoulder joints are this much below the shoulders' tops (a share of their span) */
const SHOULDER_TOP = 0.12;
/** The shoulders' skin, under the garment, is drawn this far down from their top (a share of their span) */
const SHOULDER_DEPTH = 0.3;
/** A bare shoulder's outer end is this much further from the strap's than the garment's corner at the armpit is */
const BARE_SPAN = 1.25;
/** A bare shoulder's end is this much below the neck's base (a share of the shoulders' span) */
const BARE_SLOPE = 0.1;
/** A strap: the garment's top this far off its corners' middle (a share of their span) */
const STRAP_OFF = 0.2;
/** A shoulder is bare (its arm drawn) when the garment's corner on its side is this much lower than the other's
 * (a share of the shoulders' span) */
const BARE_DROP = 0.08;
/** An arm's length to the wrist, its width at the top, its width at the wrist (shares of the shoulder joints' span
 * and its top's width), how far out it hangs (a share of its length), and how much darker its sides are */
const ARM_LENGTH = 1.75;
const ARM_WIDTH = 0.32;
const WRIST_WIDTH = 0.6;
const ARM_OUTWARD = 0.08;
const ARM_SHADE = 0.3;
/** A garment's shoulders are this much wider than the span between the shoulder joints */
const EDGES_PER_JOINTS = 1.3;
/** The most a skin colour is changed by, either way (a ratio) */
const MOST_TONE_CHANGE = 1.6;

type Point = { x: number; y: number };
type Frame = { eyes: Point; span: number };

const point = (parse: Parse, index: number): Point | null => {
  const p = parse.pose?.[index];
  return p && (p.visibility ?? 1) >= 0.3 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
    ? { x: p.x * parse.width, y: p.y * parse.height } : null;
};

function faceBox(parse: Parse) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, count = 0;
  for (let i = 0; i < parse.human.length; i++) {
    if (parse.human[i] !== FACE) continue;
    const x = i % parse.width, y = Math.floor(i / parse.width);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    count++;
  }
  return count ? { left, right, top, bottom, count } : null;
}

/** Whether the photo has someone's face in it */
export function hasPerson(parse: Parse) {
  const box = faceBox(parse);
  return Boolean(box && box.count >= parse.width * parse.height * LEAST_FACE);
}

/** The line across the neck where the head is cut off: the shoulders' level, or a little below the face */
function neckCut(parse: Parse, box: NonNullable<ReturnType<typeof faceBox>>) {
  const left = point(parse, LEFT_SHOULDER), right = point(parse, RIGHT_SHOULDER);
  return left && right ? (left.y + right.y) / 2 : box.bottom + (box.bottom - box.top) * NECK_BELOW_FACE;
}

/** The head: its hair and face, and its neck's skin down to the shoulders, joined to the face; 1 where it is.
 * neckSide: how far out from the face, either side, its skin is taken (a share of its width; less than 0, inside
 * the face's sides: the neck alone, not the shoulders' tops) */
export function headMask(parse: Parse, neckSide = NECK_SIDE): Uint8Array {
  const mask = new Uint8Array(parse.human.length);
  const box = faceBox(parse);
  if (!box) return mask;
  const cut = neckCut(parse, box);
  const side = (box.right - box.left) * neckSide;
  const allowed = (i: number) => {
    const kind = parse.human[i];
    if (kind === HAIR || kind === FACE) return true;
    if (kind !== BODY_SKIN) return false;
    const x = i % parse.width, y = Math.floor(i / parse.width);
    return y <= cut && x >= box.left - side && x <= box.right + side;
  };
  const queue: number[] = [];
  for (let i = 0; i < parse.human.length; i++) if (parse.human[i] === FACE) { mask[i] = 1; queue.push(i); }
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % parse.width;
    for (const n of [i - parse.width, i + parse.width, x > 0 ? i - 1 : -1, x < parse.width - 1 ? i + 1 : -1]) {
      if (n < 0 || n >= mask.length || mask[n] || !allowed(n)) continue;
      mask[n] = 1;
      queue.push(n);
    }
  }
  return mask;
}

/** Where the face is and how big: its eyes' middle and the span between them (from the face's width if the eyes
 * weren't found) */
function faceFrame(parse: Parse): Frame | null {
  const left = point(parse, LEFT_EYE), right = point(parse, RIGHT_EYE);
  if (left && right && Math.hypot(right.x - left.x, right.y - left.y) > 2) {
    return { eyes: { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }, span: Math.hypot(right.x - left.x, right.y - left.y) };
  }
  const box = faceBox(parse);
  if (!box) return null;
  const width = box.right - box.left + 1;
  return { eyes: { x: (box.left + box.right) / 2, y: box.top + (box.bottom - box.top) * 0.42 }, span: width * 0.42 };
}

/** The mean colour of a parse class's pixels in an image */
function meanOf(image: Img, parse: Parse, kind: number) {
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < parse.human.length; i++) {
    if (parse.human[i] !== kind) continue;
    sum[0] += image.data[i * 4]; sum[1] += image.data[i * 4 + 1]; sum[2] += image.data[i * 4 + 2];
    n++;
  }
  return n ? sum.map((v) => v / n) : null;
}

/** The value of a 0/1 mask between its pixels (bilinear): soft edges */
function maskAt(mask: Uint8Array, width: number, height: number, x: number, y: number) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (px: number, py: number) => (px < 0 || py < 0 || px >= width || py >= height ? 0 : mask[py * width + px]);
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

/** A colour of an image between its pixels (bilinear) */
function colourAt(image: Img, x: number, y: number, channel: number) {
  const x0 = Math.max(0, Math.min(image.width - 2, Math.floor(x))), y0 = Math.max(0, Math.min(image.height - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const at = (px: number, py: number) => image.data[(py * image.width + px) * 4 + channel];
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

/**
 * The wearer's head drawn into out (the target's pixels), mapped by scale and offset from the wearer's photo
 * (target = wearer * scale + offset); where (target pixel index) says whether it may be drawn on.
 */
function pasteHead(
  out: Img, user: Img, userParse: Parse, userHead: Uint8Array, scale: number, offset: Point, where: (i: number) => boolean,
  fade?: { from: number; to: number },
) {
  // (The head's extent, mapped)
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let i = 0; i < userHead.length; i++) {
    if (!userHead[i]) continue;
    const x = i % userParse.width, y = Math.floor(i / userParse.width);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (left > right) return 0;
  const x0 = Math.max(0, Math.floor(left * scale + offset.x) - 1), x1 = Math.min(out.width - 1, Math.ceil(right * scale + offset.x) + 1);
  const y0 = Math.max(0, Math.floor(top * scale + offset.y) - 1), y1 = Math.min(out.height - 1, Math.ceil(bottom * scale + offset.y) + 1);
  let drawn = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * out.width + x;
      if (!where(i)) continue;
      const ux = (x - offset.x) / scale, uy = (y - offset.y) / scale;
      // (Faded out at the bottom of the neck, given where (in the wearer's photo): no line where it ends)
      const fading = fade && uy > fade.from ? Math.max(0, 1 - (uy - fade.from) / Math.max(1, fade.to - fade.from)) : 1;
      const alpha = maskAt(userHead, userParse.width, userParse.height, ux, uy) * fading;
      if (alpha <= 0.02) continue;
      for (let c = 0; c < 3; c++) out.data[i * 4 + c] = out.data[i * 4 + c] * (1 - alpha) + colourAt(user, ux, uy, c) * alpha;
      out.data[i * 4 + 3] = Math.max(out.data[i * 4 + 3], Math.round(alpha * 255));
      drawn++;
    }
  }
  return drawn;
}

/**
 * A photo of a model wearing the garment, with the wearer's head in place of the model's. target, user: the
 * photos' pixels (their parses' size); null when either face isn't found.
 */
export function replaceModelHead(target: Img, targetParse: Parse, user: Img, userParse: Parse): Img | null {
  const to = faceFrame(targetParse), from = faceFrame(userParse);
  if (!to || !from) return null;
  const out: Img = { width: target.width, height: target.height, data: new Uint8ClampedArray(target.data) };
  const count = target.width * target.height;
  // The model's skin given the wearer's tone (their faces' colours compared)
  const userTone = meanOf(user, userParse, FACE), modelTone = meanOf(target, targetParse, FACE);
  if (userTone && modelTone) {
    const gain = userTone.map((v, c) => Math.max(1 / MOST_TONE_CHANGE, Math.min(MOST_TONE_CHANGE, v / Math.max(1, modelTone[c]))));
    for (let i = 0; i < count; i++) {
      if (targetParse.human[i] !== BODY_SKIN) continue;
      for (let c = 0; c < 3; c++) out.data[i * 4 + c] = out.data[i * 4 + c] * gain[c];
    }
  }
  // The model's face and hair taken away, filled from around them; their long hair too, wherever it's taken for
  const hair = modelHair(target, targetParse);
  const holes = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const kind = targetParse.human[i];
    if (hair[i]) holes[i] = 1;
    if (kind !== FACE && kind !== HAIR) continue;
    const x = i % target.width, y = Math.floor(i / target.width);
    for (let dy = -ERASE_MARGIN; dy <= ERASE_MARGIN; dy++) {
      for (let dx = -ERASE_MARGIN; dx <= ERASE_MARGIN; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= target.width || ny >= target.height) continue;
        const n = ny * target.width + nx;
        if (targetParse.human[n] !== CLOTHES) holes[n] = 1;
      }
    }
  }
  fillRows(out, holes);
  // The wearer's head, matched by the eyes, never over the garment
  const scale = to.span / from.span;
  const offset = { x: to.eyes.x - from.eyes.x * scale, y: to.eyes.y - from.eyes.y * scale };
  pasteHead(out, user, userParse, headMask(userParse), scale, offset, (i) => targetParse.human[i] !== CLOTHES);
  return out;
}

/** Whether a photo shows someone's body, though not their face (cropped off): their shoulders found, well apart,
 * and much of the photo their clothes and skin */
export function hasBody(parse: Parse) {
  const left = point(parse, LEFT_SHOULDER), right = point(parse, RIGHT_SHOULDER);
  if (!left || !right || Math.abs(right.x - left.x) < parse.width * LEAST_BODY_SHOULDERS) return false;
  let n = 0;
  for (const kind of parse.human) if (kind === CLOTHES || kind === BODY_SKIN) n++;
  return n > parse.human.length * LEAST_BODY;
}

/**
 * A photo of a model wearing the garment with their face cropped off, with the wearer's head on the model's neck:
 * sized and placed by the shoulders (the wearer's on the model's), the photo made taller at the top for it, the
 * model's hair and neck taken away, their skin given the wearer's tone. Null without both people's shoulders.
 */
export function headOnHeadlessModel(target: Img, targetParse: Parse, user: Img, userParse: Parse): Img | null {
  const tl = point(targetParse, LEFT_SHOULDER), tr = point(targetParse, RIGHT_SHOULDER);
  const ul = point(userParse, LEFT_SHOULDER), ur = point(userParse, RIGHT_SHOULDER);
  if (!tl || !tr || !ul || !ur) return null;
  const targetJoints = Math.hypot(tr.x - tl.x, tr.y - tl.y), userJoints = Math.hypot(ur.x - ul.x, ur.y - ul.y);
  if (targetJoints < 2 || userJoints < 2) return null;
  const scale = targetJoints / userJoints;
  const to = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 }, from = { x: (ul.x + ur.x) / 2, y: (ul.y + ur.y) / 2 };
  const head = headMask(userParse);
  let headTop = from.y;
  for (let i = 0; i < head.length; i++) if (head[i]) { headTop = Math.floor(i / userParse.width); break; }
  // (Room at the top for the head: the photo's top row carried up)
  const pad = Math.max(0, Math.ceil(-(to.y + (headTop - from.y) * scale)) + 8);
  const { width } = target, height = target.height + pad;
  const out: Img = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  for (let y = 0; y < height; y++) out.data.set(target.data.subarray(Math.max(0, y - pad) * width * 4, (Math.max(0, y - pad) + 1) * width * 4), y * width * 4);
  const human = new Uint8Array(width * height);
  human.set(targetParse.human, pad * width);
  // The model's skin given the wearer's tone (their neck's, next to it, and the model's bare skin compared)
  let userTone: number[] | null = null;
  {
    const sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < head.length; i++) {
      if (!head[i] || userParse.human[i] !== BODY_SKIN) continue;
      for (let c = 0; c < 3; c++) sum[c] += user.data[i * 4 + c];
      n++;
    }
    userTone = n ? sum.map((v) => v / n) : meanOf(user, userParse, BODY_SKIN);
  }
  const modelTone = meanOf(target, targetParse, BODY_SKIN);
  if (userTone && modelTone) {
    const gain = userTone.map((v, c) => Math.max(1 / MOST_TONE_CHANGE, Math.min(MOST_TONE_CHANGE, v / Math.max(1, modelTone[c]))));
    for (let i = 0; i < human.length; i++) {
      if (human[i] !== BODY_SKIN) continue;
      for (let c = 0; c < 3; c++) out.data[i * 4 + c] = out.data[i * 4 + c] * gain[c];
    }
  }
  // The model's hair (and what shows of their chin) taken away; their neck stays, in the wearer's tone, under the
  // wearer's
  const holes = new Uint8Array(human.length);
  for (let i = 0; i < human.length; i++) {
    const kind = human[i], x = i % width, y = Math.floor(i / width);
    if (kind !== HAIR && kind !== FACE) continue;
    for (let dy = -ERASE_MARGIN; dy <= ERASE_MARGIN; dy++) {
      for (let dx = -ERASE_MARGIN; dx <= ERASE_MARGIN; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < pad || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        if (human[n] !== CLOTHES) holes[n] = 1;
      }
    }
  }
  // A garment the same on both sides: what the hair hid of it taken from its other side, mirrored about its middle
  // (its rows' middles, below the shoulders)
  const middles: number[] = [];
  for (let y = Math.round(to.y + pad); y < Math.min(height, to.y + pad + targetJoints); y++) {
    let left = -1, right = -1;
    for (let x = 0; x < width; x++) if (human[y * width + x] === CLOTHES) { if (left < 0) left = x; right = x; }
    if (left >= 0) middles.push((left + right) / 2);
  }
  const axis = middles.length ? middles.sort((a, b) => a - b)[Math.floor(middles.length / 2)] : to.x;
  let same = 0, either = 0;
  for (let i = 0; i < human.length; i++) {
    if (holes[i]) continue;
    const x = i % width, y = Math.floor(i / width), mx = Math.round(2 * axis - x);
    if (mx < 0 || mx >= width) continue;
    const j = y * width + mx;
    if (holes[j]) continue;
    const a = human[i] === CLOTHES, b = human[j] === CLOTHES;
    if (a || b) { either++; if (a && b) same++; }
  }
  if (either && same / either >= MIRROR_SAME) {
    for (let i = 0; i < human.length; i++) {
      if (!holes[i]) continue;
      const x = i % width, y = Math.floor(i / width), mx = Math.round(2 * axis - x);
      if (mx < 0 || mx >= width) continue;
      const j = y * width + mx;
      if (holes[j] || human[j] !== CLOTHES) continue;
      out.data.set(out.data.subarray(j * 4, j * 4 + 4), i * 4);
      holes[i] = 0;
      human[i] = CLOTHES;
    }
  }
  fillRows(out, holes);
  // (The room added at the top: the photo's top rows' colours, blurred across, carried up)
  if (pad > 0) {
    const rows = Math.min(target.height, PAD_FROM_ROWS), sums = new Float64Array(width * 3);
    for (let y = pad; y < pad + rows; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) sums[x * 3 + c] += out.data[(y * width + x) * 4 + c] / rows;
    const reach = Math.max(1, Math.round(width * PAD_BLUR)), row = new Uint8ClampedArray(width * 4);
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      let n = 0;
      for (let k = Math.max(0, x - reach); k <= Math.min(width - 1, x + reach); k++) { for (let c = 0; c < 3; c++) sum[c] += sums[k * 3 + c]; n++; }
      row.set([sum[0] / n, sum[1] / n, sum[2] / n, 255], x * 4);
    }
    for (let y = 0; y < pad; y++) out.data.set(row, y * width * 4);
    // (Blended into the photo over its first rows)
    for (let y = pad; y < Math.min(height, pad + PAD_BLEND); y++) {
      const t = (y - pad) / PAD_BLEND;
      for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
        const o = (y * width + x) * 4 + c;
        out.data[o] = row[x * 4 + c] * (1 - t) + out.data[o] * t;
      }
    }
  }
  // The wearer's head on the model's shoulders, never over the garment
  const offset = { x: to.x - from.x * scale, y: to.y + pad - from.y * scale };
  pasteHead(out, user, userParse, head, scale, offset, (i) => human[i] !== CLOTHES, { from: from.y - userJoints * NECK_FADE, to: from.y });
  return out;
}

/** Rows either side a filled pixel is softened over (no streaks from one row to the next) */
const FILL_SOFTENING = 5;
/** Rounds a filled hole is evened out over */
const FILL_ROUNDS = 120;

/** Each run of marked pixels in a row coloured from what's either side of it in that row, blended across it:
 * hair over a garment becomes the garment, over the background the background; then softened up and down */
function fillRows(image: Img, holes: Uint8Array) {
  const { width, height, data } = image;
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      if (!holes[y * width + x]) { x++; continue; }
      const start = x;
      while (x < width && holes[y * width + x]) x++;
      const left = start > 0 ? (y * width + start - 1) * 4 : -1, right = x < width ? (y * width + x) * 4 : -1;
      if (left < 0 && right < 0) continue;
      for (let k = start; k < x; k++) {
        const t = left < 0 ? 1 : right < 0 ? 0 : (k - start + 1) / (x - start + 1);
        const o = (y * width + k) * 4;
        for (let c = 0; c < 3; c++) {
          const a = left < 0 ? data[right + c] : data[left + c], b = right < 0 ? data[left + c] : data[right + c];
          data[o + c] = a * (1 - t) + b * t;
        }
        data[o + 3] = 255;
      }
    }
  }
  // (Then evened out in every direction: each filled pixel, over and over, the mean of its four neighbours, so
  // nothing streaks)
  for (let round = 0; round < FILL_ROUNDS; round++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (!holes[i]) continue;
        for (let c = 0; c < 3; c++) {
          let sum = 0, n = 0;
          if (x > 0) { sum += data[(i - 1) * 4 + c]; n++; }
          if (x < width - 1) { sum += data[(i + 1) * 4 + c]; n++; }
          if (y > 0) { sum += data[(i - width) * 4 + c]; n++; }
          if (y < height - 1) { sum += data[(i + width) * 4 + c]; n++; }
          data[i * 4 + c] = sum / n;
        }
      }
    }
  }
  // (Up and down: the filled pixels averaged with those above and below)
  const copy = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!holes[i]) continue;
      const sum = [0, 0, 0];
      let n = 0;
      for (let dy = -FILL_SOFTENING; dy <= FILL_SOFTENING; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let c = 0; c < 3; c++) sum[c] += copy[(ny * width + x) * 4 + c];
        n++;
      }
      for (let c = 0; c < 3; c++) data[i * 4 + c] = sum[c] / n;
    }
  }
}

/** The model's hair: what's taken for it, and what's joined to it in its colour near the head (long hair over the
 * garment, often taken for the garment); 1 where it is */
function modelHair(image: Img, parse: Parse): Uint8Array {
  const hair = new Uint8Array(parse.human.length);
  const box = faceBox(parse), mean = meanOf(image, parse, HAIR);
  if (!box || !mean) return hair;
  const faceWidth = box.right - box.left + 1, faceHeight = box.bottom - box.top + 1;
  const minX = box.left - faceWidth * HAIR_SIDE, maxX = box.right + faceWidth * HAIR_SIDE;
  const maxY = box.bottom + faceHeight * HAIR_BELOW;
  const near = (i: number) => {
    const x = i % parse.width, y = Math.floor(i / parse.width);
    if (x < minX || x > maxX || y > maxY || parse.human[i] === FACE || parse.human[i] === BODY_SKIN) return false;
    return Math.abs(image.data[i * 4] - mean[0]) + Math.abs(image.data[i * 4 + 1] - mean[1]) + Math.abs(image.data[i * 4 + 2] - mean[2]) <= HAIR_COLOUR;
  };
  const queue: number[] = [];
  for (let i = 0; i < hair.length; i++) if (parse.human[i] === HAIR) { hair[i] = 1; queue.push(i); }
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % parse.width;
    for (const n of [i - parse.width, i + parse.width, x > 0 ? i - 1 : -1, x < parse.width - 1 ? i + 1 : -1]) {
      if (n < 0 || n >= hair.length || hair[n] || !near(n)) continue;
      hair[n] = 1;
      queue.push(n);
    }
  }
  return hair;
}

const isWhite = (data: Uint8ClampedArray, o: number) => data[o] > 235 && data[o + 1] > 235 && data[o + 2] > 235;

/** Whether a garment is white itself (white in it isn't the photo's background showing through) */
function isWhiteGarment(garment: Img) {
  let whites = 0, all = 0;
  for (let o = 0; o < garment.data.length; o += 16) if (garment.data[o + 3] >= 128) { all++; if (isWhite(garment.data, o)) whites++; }
  return whites > all * 0.3;
}

/** The wearer's body's skin colour: their bare skin's below the face (arms, neck, shoulders), what's drawn of
 * their body matching what's taken of it from their photo; else their face's a little darker */
function neckTone(user: Img, parse: Parse, head: Uint8Array) {
  const body = meanOf(user, parse, BODY_SKIN);
  if (body) return body;
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < head.length; i++) {
    if (!head[i] || parse.human[i] !== BODY_SKIN) continue;
    for (let c = 0; c < 3; c++) sum[c] += user.data[i * 4 + c];
    n++;
  }
  return n ? sum.map((v) => v / n) : (meanOf(user, parse, FACE) ?? [200, 160, 130]).map((v) => v * 0.95);
}

/** The garment's top: its first opaque row, its middle there, and its shoulders' width (the widest of its rows
 * near the top) */
function garmentTop(garment: Img) {
  const opaque = (x: number, y: number) => garment.data[(y * garment.width + x) * 4 + 3] >= 128;
  let top = -1;
  for (let y = 0; y < garment.height && top < 0; y++) {
    let n = 0;
    for (let x = 0; x < garment.width; x++) if (opaque(x, y)) n++;
    if (n > 2) top = y;
  }
  if (top < 0) return null;
  let span = 0, middle = garment.width / 2;
  const band = Math.max(2, Math.round(garment.height * 0.12));
  const middles: number[] = [];
  for (let y = top; y < Math.min(garment.height, top + band); y++) {
    let left = -1, right = -1;
    for (let x = 0; x < garment.width; x++) if (opaque(x, y)) { if (left < 0) left = x; right = x; }
    if (left < 0) continue;
    span = Math.max(span, right - left + 1);
    middles.push((left + right) / 2);
  }
  if (middles.length) middle = middles.sort((a, b) => a - b)[Math.floor(middles.length / 2)];
  const whiteGarment = isWhiteGarment(garment);
  return { top, middle, span, whiteGarment, opening: neckOpening(garment, top, middle, span, whiteGarment) };
}

/** Which side a one-shoulder garment's strap is on: its top (its first rows) off to one side of its corners'
 * middle, by a share of their span, and that corner the higher; -1 the photo's left, 1 its right, 0 neither */
function strapSide(garment: Img, top: number, corners: { left: Point; right: Point }) {
  const xs: number[] = [];
  for (let y = top; y < Math.min(garment.height, top + 3); y++) {
    for (let x = 0; x < garment.width; x++) if (garment.data[(y * garment.width + x) * 4 + 3] >= 128) xs.push(x);
  }
  if (!xs.length) return 0;
  xs.sort((a, b) => a - b);
  const span = corners.right.x - corners.left.x, off = xs[Math.floor(xs.length / 2)] - (corners.left.x + corners.right.x) / 2;
  if (off < -span * STRAP_OFF && corners.left.y < corners.right.y) return -1;
  if (off > span * STRAP_OFF && corners.right.y < corners.left.y) return 1;
  return 0;
}

/** The wearer's skin at a point of their photo (their parse's), if it's bare skin there; null if not */
function skinIn(user: Img, parse: Parse, x: number, y: number): number[] | null {
  const px = Math.round(x), py = Math.round(y);
  if (px < 0 || py < 0 || px >= parse.width || py >= parse.height) return null;
  const i = py * parse.width + px;
  if (parse.human[i] !== BODY_SKIN) return null;
  return [colourAt(user, x, y, 0), colourAt(user, x, y, 1), colourAt(user, x, y, 2)];
}

/** The wearer's own arm's skin at a place along it (0 the shoulder, 1 the wrist) and across it (-1 its inner side,
 * 1 its outer), from their photo; null where it isn't bare there */
type ArmSkin = (along: number, across: number) => number[] | null;

/** The wearer's arm on a side of the photo (out: -1 its left, 1 its right), from their photo: along its shoulder,
 * elbow and wrist, as wide as an arm; null without those points */
function armSkin(user: Img, parse: Parse, out: number, joints: number): ArmSkin | null {
  const sides = [[LEFT_SHOULDER, 13, 15], [RIGHT_SHOULDER, 14, 16]].map((ids) => ids.map((k) => point(parse, k)));
  const side = sides.find(([s, e, w]) => s && e && w && sides.every(([other]) => !other || other === s || (s.x - other.x) * out > 0));
  if (!side) return null;
  const [s, e, w] = side as Point[];
  const upper = Math.hypot(e.x - s.x, e.y - s.y), lower = Math.hypot(w.x - e.x, w.y - e.y), length = upper + lower;
  if (length < 2) return null;
  const half = (joints * ARM_WIDTH) / 2;
  return (along, across) => {
    const d = along * length;
    const [a, b, f] = d <= upper ? [s, e, d / Math.max(1, upper)] : [e, w, (d - upper) / Math.max(1, lower)];
    const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1;
    // (Across: the side away from the body, out, the outer)
    let nx = -dy / n, ny = dx / n;
    if (nx * out < 0) { nx = -nx; ny = -ny; }
    const width = half * (1 - (1 - WRIST_WIDTH) * along);
    return skinIn(user, parse, a.x + dx * f + nx * across * width, a.y + dy * f + ny * across * width);
  };
}

/** A bare arm, in the skin's tone, hanging from a shoulder's outer end (out: -1 the photo's left, 1 its right),
 * a little out from the body as it goes down, narrowing to the wrist, rounded off, shaded round its sides.
 * joints: the shoulder joints' span, in the picture's pixels */
function paintArm(image: Img, shoulder: Point, out: number, joints: number, tone: number[], own: ArmSkin | null) {
  const length = joints * ARM_LENGTH, half = (joints * ARM_WIDTH) / 2;
  const startX = shoulder.x - out * half, startY = shoulder.y + half;
  for (let y = Math.max(0, Math.floor(startY - half)); y <= Math.min(image.height - 1, Math.ceil(startY + length + half)); y++) {
    const t = Math.max(0, Math.min(1, (y - startY) / length));
    const cx = startX + out * length * ARM_OUTWARD * t, w = half * (1 - (1 - WRIST_WIDTH) * t);
    for (let x = Math.max(0, Math.floor(cx - w - 1)); x <= Math.min(image.width - 1, Math.ceil(cx + w + 1)); x++) {
      // (Its ends rounded: inside a circle of its width there)
      const ey = y < startY ? startY - y : y > startY + length ? y - startY - length : 0;
      const d = Math.hypot(x - cx, ey);
      const alpha = Math.max(0, Math.min(1, w - d + 0.5));
      if (alpha <= 0) continue;
      const shade = 1 - ARM_SHADE * Math.pow(Math.min(1, Math.abs(x - cx) / w), 2);
      const o = (y * image.width + x) * 4;
      // (The wearer's own arm where their photo shows it bare, at the same place along it and across it)
      const real = own?.(t, Math.max(-1, Math.min(1, ((x - cx) * out) / w)));
      for (let c = 0; c < 3; c++) image.data[o + c] = image.data[o + c] * (1 - alpha) + (real ? real[c] : tone[c] * shade) * alpha;
    }
  }
}

/** The garment's top corners, left and right: where its top edge turns down its sides (its shoulders' outer
 * ends, the strap's on a one-shoulder dress), looked for near its top; null if they're too close together */
function garmentCorners(garment: Img, top: number, span: number, slant: number) {
  const { width, data } = garment;
  const last = Math.min(garment.height - 1, top + span * CORNER_ROWS);
  let left: Point | null = null, right: Point | null = null, bestLeft = -Infinity, bestRight = -Infinity;
  for (let y = top; y <= last; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 128) continue;
      const lower = (y - top) * slant;
      if (-x - lower > bestLeft) { bestLeft = -x - lower; left = { x, y }; }
      if (x - lower > bestRight) { bestRight = x - lower; right = { x, y }; }
    }
  }
  return left && right && right.x - left.x >= span * 0.4 ? { left, right } : null;
}

/** The bottom row of the garment's neck opening: the run of rows near its top where its middle is see-through (or
 * white, the photo's background, on a garment that isn't) with the garment either side; null if it has none */
function neckOpening(garment: Img, top: number, middle: number, span: number, whiteGarment: boolean) {
  const { width, height, data } = garment;
  const at = (x: number, y: number) => (y * width + Math.round(x)) * 4;
  const white = (o: number) => isWhite(data, o);
  const open = (x: number, y: number) => {
    const o = at(x, y);
    return data[o + 3] < 128 || (!whiteGarment && white(o));
  };
  const closed = (x: number, y: number) => !open(x, y);
  const hole = (y: number) => {
    if (!open(middle, y)) return false;
    // (As wide as a gap, not a white dot of the print)
    let a = Math.round(middle), b = a;
    while (a > 0 && open(a - 1, y)) a--;
    while (b < width - 1 && open(b + 1, y)) b++;
    if (b - a + 1 < span * LEAST_GAP) return false;
    let left = false, right = false;
    for (let x = Math.round(middle); x >= Math.max(0, middle - span / 2) && !left; x--) left = closed(x, y);
    for (let x = Math.round(middle); x <= Math.min(width - 1, middle + span / 2) && !right; x++) right = closed(x, y);
    return left && right;
  };
  const last = Math.min(height - 1, top + span * OPENING_DEPTH);
  let y = top;
  while (y <= Math.min(last, top + span * OPENING_STARTS) && !hole(y)) y++;
  if (!hole(y)) return null;
  while (y + 1 <= last && hole(y + 1)) y++;
  return y;
}

/**
 * The garment on its own (no one wearing it), on white, with the wearer's head above its neckline: their neck
 * going into it, sized to its shoulders. garment: its cut-out (transparent around it). Null when the wearer's
 * face or the garment isn't found.
 */
export function headOnGarment(garment: Img, user: Img, userParse: Parse): Img | null {
  const box = faceBox(userParse), at = garmentTop(garment);
  if (!box || !at) return null;
  const left = point(userParse, LEFT_SHOULDER), right = point(userParse, RIGHT_SHOULDER);
  const faceWidth = box.right - box.left + 1;
  // (The wearer's neck's base, and their shoulders' span: from their shoulders, or guessed from their face)
  const base = left && right
    ? { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }
    : { x: (box.left + box.right) / 2, y: box.bottom + (box.bottom - box.top) * NECK_BELOW_FACE };
  const joints = left && right ? Math.hypot(right.x - left.x, right.y - left.y) : faceWidth * 2.4;
  // (The garment's shoulders: its top corners, the wearer's shoulders' outer edges go there)
  // (Its corners nearest its top, its shoulders' ends; and allowing for lower ones, to tell a one-shoulder dress by:
  // its corner at the armpit, on the bare side)
  const wide = garmentCorners(garment, at.top, at.span, CORNER_SLANT);
  const corners = wide && Math.abs(wide.left.y - wide.right.y) > (wide.right.x - wide.left.x) * BARE_DROP && strapSide(garment, at.top, wide) !== 0
    ? wide : garmentCorners(garment, at.top, at.span, TOP_CORNER_SLANT);
  // A bare shoulder (a one-shoulder dress: the garment's corner on that side well below the other, at the armpit,
  // inside the shoulder): the shoulder as high as the other, and out past the armpit, where a body's would be
  let bare: { shoulder: Point; out: number; edge: number } | null = null;
  if (corners && Math.abs(corners.left.y - corners.right.y) > (corners.right.x - corners.left.x) * BARE_DROP && strapSide(garment, at.top, corners) !== 0) {
    const onLeft = strapSide(garment, at.top, corners) > 0, low = onLeft ? corners.left : corners.right, high = onLeft ? corners.right : corners.left;
    const out = onLeft ? -1 : 1;
    const shoulder = { x: high.x + out * Math.abs(low.x - high.x) * BARE_SPAN, y: high.y };
    bare = { shoulder, out, edge: low.x };
    if (onLeft) corners.left = shoulder;
    else corners.right = shoulder;
  }
  // (The head sized to the shoulders: the body the garment is on)
  const shoulderSpan = corners ? corners.right.x - corners.left.x : at.span;
  const scale = shoulderSpan / (joints * EDGES_PER_JOINTS);
  const head = headMask(userParse, NECK_ALONE);
  let headTop = base.y;
  for (let i = 0; i < head.length; i++) if (head[i]) { headTop = Math.floor(i / userParse.width); break; }
  // (Room above the garment for the head)
  // (Their shoulders down in the garment's neck opening, or just below its top without one)
  // (Between the corners, at their level; or down in the neck opening, if lower)
  const middle = corners ? (corners.left.x + corners.right.x) / 2 : at.middle;
  const level = corners ? (corners.left.y + corners.right.y) / 2 : at.top + at.span * 0.05;
  // (The shoulder joints a little below the garment's top: it covers the shoulders' tops, above the joints)
  const neckBase = { x: middle, y: Math.max(level + joints * scale * SHOULDER_TOP, at.opening !== null ? at.top + (at.opening - at.top) * SHOULDERS_IN_OPENING : level) };
  const above = Math.max(0, Math.ceil((base.y - headTop) * scale - neckBase.y) + 8);
  const width = garment.width, height = garment.height + above;
  const out: Img = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
  const offset = { x: neckBase.x - base.x * scale, y: neckBase.y + above - base.y * scale };
  // What the garment's torso shows of the body (its neck opening, cut-outs, gaps), below the neck: the wearer's
  // skin, in their neck's tone (their body is under their clothes in their photo)
  const tone = neckTone(user, userParse, head);
  // (The wearer's own skin there, in their photo, through the head's mapping, if their photo shows it bare)
  const ownSkin = (x: number, y: number) => skinIn(user, userParse, (x - offset.x) / scale, (y - offset.y) / scale);
  // The wearer's shoulders, under the garment: from their neck sloping down to the garment's corners (bare where
  // it doesn't cover them, a one-shoulder dress's other shoulder)
  if (corners) {
    const neckHalf = faceWidth * NECK_HALF * scale, rise = shoulderSpan * SHOULDER_RISE;
    // (A bare shoulder slopes down from the neck; its end rounded as wide as its arm)
    const armHalf = (joints * scale * ARM_WIDTH) / 2;
    if (bare) bare.shoulder.y = Math.max(bare.shoulder.y, neckBase.y - rise + shoulderSpan * BARE_SLOPE);
    // (Only down to the shoulders: lower, the garment covers the body, or a hole in it isn't the body showing)
    const depth = shoulderSpan * SHOULDER_DEPTH;
    for (let x = Math.max(0, Math.floor(corners.left.x)); x <= Math.min(width - 1, Math.ceil(corners.right.x)); x++) {
      const d = x - neckBase.x, corner = d < 0 ? corners.left : corners.right, reach = Math.abs(corner.x - neckBase.x);
      // (The shoulder's top: at the neck a little above the shoulder line, curving down to the corner, rounded off
      // at the very end)
      const t = Math.max(0, Math.min(1, (Math.abs(d) - neckHalf) / Math.max(1, reach - neckHalf)));
      let topY = neckBase.y - rise + (corner.y - (neckBase.y - rise)) * Math.sqrt(t);
      const round = bare && corner === bare.shoulder ? armHalf : rise;
      const end = Math.abs(d) - (reach - round);
      if (end > 0) topY += round - Math.sqrt(Math.max(0, round * round - end * end));
      // (Past the garment's side on a bare shoulder, only the shoulder's top: the arm is drawn below it)
      const beyond = bare !== null && (x - bare.edge) * bare.out > 0;
      // (Elsewhere only down to just under the garment's top edge there: below, the garment covers it, or a gap
      // under a sleeve isn't the shoulder)
      let edgeTop = topY;
      while (edgeTop < garment.height && garment.data[(Math.round(edgeTop) * width + x) * 4 + 3] < 128 && edgeTop < topY + depth) edgeTop++;
      const lowest = beyond ? topY + joints * scale * ARM_WIDTH : Math.min(topY + depth, edgeTop + shoulderSpan * 0.03);
      for (let y = Math.max(0, Math.floor(topY)); y <= Math.min(garment.height - 1, lowest); y++) {
        const alpha = Math.max(0, Math.min(1, y - topY + 0.5));
        const o = ((y + above) * width + x) * 4, skin = ownSkin(x, y + above) ?? tone;
        for (let c = 0; c < 3; c++) out.data[o + c] = out.data[o + c] * (1 - alpha) + skin[c] * alpha;
      }
    }
  }
  const opened = (x: number, y: number) => garment.data[(y * width + x) * 4 + 3] < 128 || (!at.whiteGarment && isWhite(garment.data, (y * width + x) * 4));
  const torsoLeft = Math.max(0, Math.round(at.middle - at.span * TORSO_HALF)), torsoRight = Math.min(width - 1, Math.round(at.middle + at.span * TORSO_HALF));
  for (let y = Math.max(0, Math.floor(neckBase.y - at.span * 0.05)); y < garment.height; y++) {
    // (Only with the garment either side in the row, not the open air beside its shoulders or below its hem)
    let first = -1, last = -1;
    for (let x = 0; x < width; x++) if (!opened(x, y)) { if (first < 0) first = x; last = x; }
    if (first < 0) continue;
    // (Each gap as wide as a gap, not a white dot of the print)
    let x = Math.max(torsoLeft, first + 1);
    const end = Math.min(torsoRight, last - 1);
    while (x <= end) {
      if (!opened(x, y)) { x++; continue; }
      let to = x;
      while (to < last - 1 && opened(to + 1, y)) to++;
      if (to - x + 1 >= at.span * LEAST_GAP) {
        for (let k = x; k <= Math.min(to, end); k++) {
          const c = ownSkin(k, y + above) ?? tone;
          out.data.set([c[0], c[1], c[2], 255], ((y + above) * width + k) * 4);
        }
      }
      x = to + 1;
    }
  }
  // The bare shoulder's arm, hanging down beside the garment
  if (bare) paintArm(out, { x: bare.shoulder.x, y: bare.shoulder.y + above }, bare.out, joints * scale, tone, armSkin(user, userParse, bare.out, joints));
  // The head over it, the garment over both: the neck goes into the garment
  pasteHead(out, user, userParse, head, scale, offset, () => true);
  for (let y = 0; y < garment.height; y++) {
    for (let x = 0; x < width; x++) {
      const g = (y * width + x) * 4, o = ((y + above) * width + x) * 4, a = garment.data[g + 3] / 255;
      for (let c = 0; c < 3; c++) out.data[o + c] = out.data[o + c] * (1 - a) + garment.data[g + c] * a;
    }
  }
  return out;
}
