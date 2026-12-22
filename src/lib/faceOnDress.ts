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

const HAIR = 1, BODY_SKIN = 2, FACE = 3, CLOTHES = 4, OTHER = 5;
const LEFT_EYE = 2, RIGHT_EYE = 5, LEFT_SHOULDER = 11, RIGHT_SHOULDER = 12, LEFT_HIP = 23, RIGHT_HIP = 24;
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
/** Skin drawn where the wearer's clothes were is shaded as they were: blurred over this share of their photo,
 * this much of their lightness kept, changed at most this much */
const SHADE_BLUR = 0.02;
/** An upper arm drawn where a sleeve was is this much wider than an arm's width */
const BODY_ARM = 1.1;
/** A hand is the wearer's pixels this far from a wrist, and an arm those this far from its line (arm widths) */
const HAND_REACH = 1.6;
const ARM_REACH = 1.4;
const SHADE_STRENGTH = 0.6;
const SHADE_MOST = 0.35;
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
/** A drawn arm's elbow: a share of its length (it tapers upper arm to elbow to wrist) */
const ELBOW_AT = 0.5;
/** A drawn arm's wrist at least this share of its forearm's width */
const WRIST_PER_FORE = 0.8;
const ARM_OUTWARD = 0.08;
const ARM_SHADE = 0.3;
/** A hand's length (a share of the shoulder joints' span) and width (its wrist's widths) */
const HAND_LENGTH = 0.5;
/** An arm measured wider than this (a share of the shoulder joints' span) is against the body: not measured */
const ARM_MOST_WIDTH = 0.45;
const HAND_WIDTH = 1.1;
/** The shoulder joints' span is about this many eye spans */
const JOINTS_PER_EYES = 5;
/** A garment's middle is measured over its top this far down (a share of its shoulders' span) */
const CENTRE_BAND = 0.5;
/** A garment's shoulder seams sit this far above the shoulder joints (a share of their span) */
const SEAM_ABOVE = 0.08;
/** A garment's neck opening is looked for this far down from its shoulders (a share of their span), and is no
 * wider than this (more is a bare shoulder, not a neck) */
const NECK_SEARCH = 0.3;
const NECK_WIDEST = 0.75;
/** A head sized by a garment's neck is kept between these shares of the body's size (a neckline cut much wider or
 * narrower than a neck says nothing of the head's size) */
const HEAD_LEAST = 0.6;
const HEAD_MOST = 1.6;
/** A model's neck is looked for this far above her shoulders' line (a share of her shoulder joints' span) */
const NECK_ROWS = 0.3;
/** Gaps across them up to this wide (a share of their shoulder joints' span) are taken for their clothes missed */
const GAP_MOST = 0.8;
/** Below their hips, each row is as wide as they are this far up and down from it (a share of their shoulder
 * joints' span) */
const SPAN_NEAR = 0.35;
/** On a one-shoulder dress, the chest drawn above its edge from this far above the shoulder joints (a share of
 * their span) */
const CHEST_ABOVE = 0.1;
/** White round a garment is cleared only if white is no more of it than this; and only this deep (a share of its
 * width) */
const WHITE_ROUND_MOST = 0.15;
const WHITE_ROUND_DEPTH = 0.04;
/** A garment's shoulders are this much wider than the span between the shoulder joints */
const EDGES_PER_JOINTS = 1.25;
/** The most a skin colour is changed by, either way (a ratio) */
const MOST_TONE_CHANGE = 1.6;
/** A part of someone's bare skin at least this share of their face's size, for its tone to be gone by */
const PART_ENOUGH = 0.15;
/** Where the wearer's bust, waist and hips are looked for, as shares of the way from their shoulder joints (0) down
 * to their hip joints (1): the bust the widest of the upper torso, the waist the narrowest of the middle, the hips
 * the widest round the hip joints */
const BUST_FROM = 0.2, BUST_TO = 0.45;
const WAIST_FROM = 0.45, WAIST_TO = 0.85;
const HIPS_FROM = 0.85, HIPS_TO = 1.15;
/** The garment is made at most this much narrower or wider than it is, at any of them (a share of its width): a
 * mismeasure can't wreck it */
const FIT_LEAST = 0.75, FIT_MOST = 1.35;
/** A model's figure is made at most this much narrower or wider than it is, at any level, for the wearer's */
const FIGURE_LEAST = 0.5, FIGURE_MOST = 2;
/** Someone's hips, when not found (a photo cut off above them), guessed this many shoulder joints' spans below
 * their shoulders */
const HIPS_PER_JOINTS = 1.5;
/** A garment's width at the bust more than this many times its shoulders' span takes in its sleeves: not measured there */
const BUST_PAST_SHOULDERS = 1.1;
/** A garment's body's edges are smoothed down it over this share of its shoulders' span */
const EDGE_SMOOTH = 0.08;
/** A garment's hem is in its lowest this share of its height: a curved hem's sides rising within it */
const HEM_BAND = 0.25;
/** Bare skin this many times an arm's half-width from its line is still the arm (its width guessed small) */
const ARM_SKIN_REACH = 2;
/** Rows this near (a share of the shoulder joints' span) to one that can't be measured aren't measured either */
const UNSURE_NEAR = 0.05;
/** A waist is at least this share of the bust's width */
const WAIST_LEAST = 0.6;
/** Beside someone made narrower or wider, the background is drawn along with them over this many of their shoulder
 * joints' spans (and at least twice as far as they moved), fading out: no hole to fill, the background kept sharp */
const DRAG_REACH = 0.5;
/** How far the background's being drawn along is evened out down someone (a share of their shoulder joints' span),
 * and the band by their edge (likewise) where it follows their edge itself */
const BACK_SMOOTH = 0.6, BACK_BAND = 0.12;
/** Pose points: the mouth's corners */
const MOUTH_LEFT = 9, MOUTH_RIGHT = 10;
/** Someone's chin at most this many times their eyes' height above their mouth below it */
const CHIN_MOST = 1;
/** A one-shoulder garment's bodice, for its middle: from this far to this far below its top (shares of its
 * shoulders' span) */
const BODICE_FROM = 0.6, BODICE_TO = 1.2;
/** A gap between the wearer's neck and a garment's top edge filled with their skin only if at most this long (a
 * share of their shoulder joints' span) */
const NECK_GAP_MOST = 0.5;
/** The wearer's neck: the head's columns going down to within this much (a share of their shoulder joints' span) of
 * its lowest; and seams round it closed when what's drawn is this close (likewise) either side, this far round it */
const NECK_COLUMNS = 0.15, SEAM_REACH = 0.12, SEAM_AROUND = 0.35;
/** Shoulders' slope: measured from this far out from someone's middle (the side of their neck) to their shoulder
 * joints, their tops looked for this far above and below their joints (shares of their joints' span); at most this */
const SLOPE_NECK = 0.3, SLOPE_SEARCH = 0.6, SLOPE_MOST = 0.6;
/** Shoulders slope down at least this much (a sari, a shawl or hair over them reads them flat) */
const SLOPE_LEAST = 0.15;
/** On a one-shoulder dress's bare side, the bare chest painted down to its neckline, at most this far below the
 * shoulder's top (a share of its shoulders' span) */
const BARE_CHEST_MOST = 0.8;
/** A face is about this many times as wide as the span between the eyes */
const FACE_PER_EYES = 2.5;
/** A model's arms are made at most this much thinner, or thicker, for the wearer's */
const ARM_LEAST = 0.6, ARM_MOST = 1.8;
/** A sleeve: someone's clothes within this share of a usual arm's width (ARM_WIDTH's) of their
 * arm's line, and not more than this share of that inward of it; as wide as the wearer's arm with this much ease */
const SLEEVE_REACH = 0.7, SLEEVE_INWARD = 0.5, SLEEVE_EASE = 1.1;
/** A garment's sleeve, stretched over an arm drawn under it, covers it with this much ease either side (a share of
 * the shoulder joints' span) */
const SLEEVE_STRETCH_EASE = 0.03;
/** A garment's body's edge counts as a drape or sleeve over the arm beside it when it covers this share of the arm's
 * width already */
const SLEEVE_OVER = 0.3;
/** ...down this share of the arm's rows, at least; and is stretched below the arm's rounded top, this share of its
 * width down it */
const SLEEVE_ROWS = 0.5, SLEEVE_CAP = 0.5;
/** Someone's arms count as against their body when no more background than this share of their shoulder joints'
 * span shows between them across a row */
const ARM_GAP = 0.02;
/** Where down an arm's piece its thickness is measured */
const ARM_SAMPLES = [0.3, 0.4, 0.5, 0.6, 0.7];
/** Where someone's figure is measured, across them and their arms: shares of the way from their shoulder joints
 * down to their hip joints (their upper arms and shoulders, their bust, their waist, their hips) */
const FIGURE_LEVELS = [0.1, 0.35, 0.65, 1];
/** Row-by-row widths evened out over this share of someone's shoulders-to-hips span either side */
const ROW_EVEN = 0.08;
/** The wearer's bare skin at least this bright (a share of their face's), and a part of them bare when at least this
 * share of it is: else covered (lace, sheer sleeves), given their face's colour */
const SKIN_LIKE_FACE = 0.8, BARE_ENOUGH = 0.5;
/** Rows either side of each level, a share of that way, its median taken */
const FIGURE_BAND = 0.03;

type Point = { x: number; y: number };
/** How far the wearer is moved from where they're put, across and down (shares of their shoulder joints' span) */
export type Nudge = { x: number; y: number };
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

/** Someone's bare skin by part: 1 their neck, chest and shoulders, 2 their arms and hands, 3 their legs and feet
 * (0 not bare skin) */
const NECK_PART = 1, ARM_PART = 2, LEG_PART = 3;
function skinParts(parse: Parse): Uint8Array {
  const { width: w, height: h, human } = parse;
  const parts = new Uint8Array(human.length);
  const sl = point(parse, LEFT_SHOULDER), sr = point(parse, RIGHT_SHOULDER), hl = point(parse, LEFT_HIP), hr = point(parse, RIGHT_HIP);
  const joints = sl && sr ? Math.hypot(sr.x - sl.x, sr.y - sl.y) : 0;
  const hips = hl && hr ? (hl.y + hr.y) / 2 : Infinity;
  // (Their arms' lines, shoulder to elbow to wrist, and their hands on past)
  const arms: [Point, Point][] = [];
  for (const [a, b, c] of [[LEFT_SHOULDER, 13, 15], [RIGHT_SHOULDER, 14, 16]]) {
    const pa = point(parse, a), pb = point(parse, b), pc = point(parse, c);
    if (pa && pb) arms.push([pa, pb]);
    if (pb && pc) arms.push([pb, pc], [pc, { x: pc.x + (pc.x - pb.x) * HAND_LENGTH, y: pc.y + (pc.y - pb.y) * HAND_LENGTH }]);
  }
  const reach = joints * ARM_WIDTH * ARM_SKIN_REACH;
  const onArm = (x: number, y: number) => arms.some(([a, b]) => {
    const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
    return Math.hypot(x - a.x - dx * t, y - a.y - dy * t) <= reach;
  });
  for (let i = 0; i < human.length; i++) {
    if (human[i] !== BODY_SKIN) continue;
    const x = i % w, y = Math.floor(i / w);
    parts[i] = y < h && onArm(x, y) ? ARM_PART : y > hips ? LEG_PART : NECK_PART;
  }
  return parts;
}

/** For each part of the model's bare skin, how much each colour is to be scaled for it to be the wearer's: the same
 * part of theirs, when their photo shows enough of it; else their nearest part that it does (their arms for their
 * legs, their neck and chest for their arms...), else their face. Each against that part of the model's own skin
 * (else all of it). Indexed by part; null when there's nothing to compare. */
/** Someone's part's bare skin's colour (NECK_PART, ARM_PART, LEG_PART, as skinParts marks them): its pixels only
 * as bright as skin can be, near their face's (not lace or sheer sleeves over it, or a shadow); null when too little
 * of it is (covered), or too little shows, or no face */
function bareTone(image: Img, parse: Parse, parts: Uint8Array, part: number): number[] | null {
  const face = meanOf(image, parse, FACE);
  if (!face) return null;
  let faceSize = 0;
  for (const kind of parse.human) if (kind === FACE) faceSize++;
  const light = (face[0] + face[1] + face[2]) / 3, least = Math.max(1, faceSize * PART_ENOUGH);
  const sum = [0, 0, 0];
  let n = 0, all = 0;
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== part) continue;
    all++;
    const r = image.data[i * 4], g = image.data[i * 4 + 1], b = image.data[i * 4 + 2];
    if ((r + g + b) / 3 < light * SKIN_LIKE_FACE) continue;
    sum[0] += r; sum[1] += g; sum[2] += b;
    n++;
  }
  return n >= least && n >= all * BARE_ENOUGH ? sum.map((v) => v / n) : null;
}

function skinGains(target: Img, targetParse: Parse, parts: Uint8Array, user: Img, userParse: Parse): (number[] | null)[] | null {
  const userParts = skinParts(userParse);
  const faceSize = (parse: Parse) => { let n = 0; for (const kind of parse.human) if (kind === FACE) n++; return n; };
  const toneOf = (image: Img, of: Uint8Array, part: number, least: number) => {
    const sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < of.length; i++) {
      if (of[i] !== part) continue;
      sum[0] += image.data[i * 4]; sum[1] += image.data[i * 4 + 1]; sum[2] += image.data[i * 4 + 2];
      n++;
    }
    return n && n >= least ? sum.map((v) => v / n) : null;
  };
  const userLeast = Math.max(1, faceSize(userParse) * PART_ENOUGH), modelLeast = Math.max(1, faceSize(targetParse) * PART_ENOUGH);
  const userFace = meanOf(user, userParse, FACE);
  const modelAll = meanOf(target, targetParse, BODY_SKIN);
  const gains: (number[] | null)[] = [null, null, null, null];
  let any = false;
  for (const part of [NECK_PART, ARM_PART, LEG_PART]) {
    // (The wearer's same part's colour when their photo shows it bare; covered (full sleeves, lace, a long skirt),
    // their face's)
    const want = (userFace ? bareTone(user, userParse, userParts, part) : toneOf(user, userParts, part, userLeast)) ?? userFace;
    const own = toneOf(target, parts, part, modelLeast) ?? modelAll;
    if (!want || !own) continue;
    gains[part] = want.map((v, c) => Math.max(1 / MOST_TONE_CHANGE, Math.min(MOST_TONE_CHANGE, v / Math.max(1, own[c]))));
    any = true;
  }
  return any ? gains : null;
}

/** The mean colour of a parse class's pixels in an image */
/** The middle of a shape across, over some rows: each row's middle, between its first and last pixel in it, the
 * rows' median; null if none of them has any */
/** The ends of a garment's neck opening, where it starts at its top: the first row, down from its shoulders' level,
 * with a gap round its middle closed on both sides; null with no neck opening there (a high neck), or one too
 * wide to be a neck's (a bare shoulder's) */
function neckEnds(garment: Img, layout: NonNullable<ReturnType<typeof garmentLayout>>): { left: number; right: number; y: number } | null {
  const { corners, at, neckBase, shoulderSpan } = layout;
  const { width, height, data } = garment;
  const opaque = (x: number, y: number) => data[(y * width + x) * 4 + 3] >= 128;
  const from = Math.max(0, Math.round(corners ? Math.min(corners.left.y, corners.right.y) : at.top)), cx = Math.round(neckBase.x);
  if (cx < 0 || cx >= width) return null;
  for (let y = from; y < Math.min(height, from + shoulderSpan * NECK_SEARCH); y++) {
    if (opaque(cx, y)) continue;
    let left = cx, right = cx;
    while (left > 0 && !opaque(left - 1, y)) left--;
    while (right < width - 1 && !opaque(right + 1, y)) right++;
    if (left === 0 || right === width - 1) continue;
    return right - left + 1 > shoulderSpan * NECK_WIDEST ? null : { left, right, y };
  }
  return null;
}

/** The bottom of the wearer's neck in their photo: its ends, on its lowest rows (their median); null if not found */
function neckBottom(parse: Parse): { left: number; right: number; y: number } | null {
  const head = headMask(parse, NECK_ALONE);
  let lowest = -1;
  for (let i = head.length - 1; i >= 0; i--) if (head[i] && parse.human[i] === BODY_SKIN) { lowest = Math.floor(i / parse.width); break; }
  if (lowest < 0) return null;
  const rows: Array<{ left: number; right: number }> = [];
  for (let y = Math.max(0, lowest - 2); y <= lowest; y++) {
    let left = -1, right = -1;
    for (let x = 0; x < parse.width; x++) {
      const i = y * parse.width + x;
      if (head[i] && parse.human[i] === BODY_SKIN) { if (left < 0) left = x; right = x; }
    }
    if (left >= 0) rows.push({ left, right });
  }
  rows.sort((a, b) => (a.right - a.left) - (b.right - b.left));
  const row = rows[Math.floor(rows.length / 2)];
  return row && row.right - row.left >= 3 ? { ...row, y: lowest } : null;
}

/** The wearer's head sized and placed by a garment's neck: their neck's bottom ends on its neck opening's ends
 * (in the garment's pixels); null with none to go by (the body's size is the estimate then) */
function headByNeck(garment: Img, userParse: Parse, layout: NonNullable<ReturnType<typeof garmentLayout>>) {
  const ends = neckEnds(garment, layout), neck = neckBottom(userParse);
  if (!ends || !neck) return null;
  const scale = (ends.right - ends.left + 1) / (neck.right - neck.left + 1);
  // (Not out of all keeping with the body: a neckline cut far wider than a neck)
  if (scale < layout.scale * HEAD_LEAST || scale > layout.scale * HEAD_MOST) return null;
  return { scale, offset: { x: (ends.left + ends.right) / 2 - ((neck.left + neck.right) / 2) * scale, y: ends.y - neck.y * scale } };
}

/** The wearer's shoulders' width across, in their photo, where a garment's shoulder seams sit: just above their
 * shoulder joints (lower, their upper arms' muscle widens them), out from each joint to where their body ends
 * (their hair not counted); null if not found, or not like a body's */
function shoulderEdges(parse: Parse): number | null {
  const l = point(parse, LEFT_SHOULDER), r = point(parse, RIGHT_SHOULDER);
  if (!l || !r) return null;
  const joints = Math.hypot(r.x - l.x, r.y - l.y);
  const left = l.x < r.x ? l : r, right = l.x < r.x ? r : l;
  const body = (x: number, y: number) => {
    const k = parse.human[Math.round(y) * parse.width + x];
    return k !== 0 && k !== HAIR;
  };
  // (A few rows round the joints' row, their median: an edge's ragged pixels evened out)
  const spans: number[] = [];
  for (let d = -2; d <= 2; d++) {
    const y = Math.max(0, Math.min(parse.height - 1, (left.y + right.y) / 2 - joints * SEAM_ABOVE + d * joints * 0.02));
    let a = Math.round(left.x), b = Math.round(right.x);
    while (a > 0 && body(a - 1, y)) a--;
    while (b < parse.width - 1 && body(b + 1, y)) b++;
    spans.push(b - a + 1);
  }
  spans.sort((p, q) => p - q);
  const span = spans[2];
  return span >= joints * 0.9 && span <= joints * 1.7 ? span : null;
}

function middleAcross(width: number, from: number, to: number, inside: (x: number, y: number) => boolean): number | null {
  const middles: number[] = [];
  for (let y = Math.max(0, Math.floor(from)); y <= Math.ceil(to); y++) {
    let first = -1, last = -1;
    for (let x = 0; x < width; x++) if (inside(x, y)) { if (first < 0) first = x; last = x; }
    if (first >= 0) middles.push((first + last) / 2);
  }
  if (!middles.length) return null;
  middles.sort((a, b) => a - b);
  return middles[Math.floor(middles.length / 2)];
}

/** The middle of the wearer's face across: its pixels' mean; null without one */
function faceMiddle(parse: Parse): number | null {
  let sum = 0, n = 0;
  for (let i = 0; i < parse.human.length; i++) if (parse.human[i] === FACE) { sum += i % parse.width; n++; }
  return n ? sum / n : null;
}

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
/** Room added at the top of a photo (its first pad rows) filled: the background's colours in the photo's top
 * rows (not the model's neck or hair, nor what's been taken away), blurred across, carried up and blended in */
function fillRoomAbove(out: Img, human: Uint8Array, holes: Uint8Array, pad: number, photoHeight: number) {
  const { width, height } = out;
  const target = { height: photoHeight };
  // (Only the background there, not the model's neck or hair: a column with none takes its nearest one's)
  const rows = Math.min(target.height, PAD_FROM_ROWS * 3), sums = new Float64Array(width * 3), counts = new Float64Array(width);
  for (let y = pad; y < pad + rows; y++) {
    for (let x = 0; x < width; x++) {
      if (human[y * width + x] !== 0 || holes[y * width + x]) continue;
      for (let c = 0; c < 3; c++) sums[x * 3 + c] += out.data[(y * width + x) * 4 + c];
      counts[x]++;
    }
  }
  let known = -1;
  for (let x = 0; x < width; x++) if (counts[x]) { for (let c = 0; c < 3; c++) sums[x * 3 + c] /= counts[x]; known = x; }
  if (known < 0) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) sums[x * 3 + c] = out.data[(pad * width + x) * 4 + c];
  else {
    for (let x = 0; x < width; x++) {
      if (counts[x]) continue;
      let l = x - 1, r = x + 1;
      while (l >= 0 && !counts[l]) l--;
      while (r < width && !counts[r]) r++;
      for (let c = 0; c < 3; c++) {
        const a = l >= 0 ? sums[l * 3 + c] : sums[r * 3 + c], b = r < width ? sums[r * 3 + c] : a, t = l >= 0 && r < width ? (x - l) / (r - l) : 0;
        sums[x * 3 + c] = a * (1 - t) + b * t;
      }
    }
  }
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

/**
 * A model wearing the garment given the wearer's figure: how wide they are with their arms, edge to edge, at their
 * shoulders, bust, waist and hips (figureOf), each for the size of their face (a head is much the same size on
 * everyone: a stout figure, and full arms, are wider for it), made the wearer's; their head and neck as they are,
 * blending down to the shoulders; below the hips (a skirt there hides theirs) halfway between the waist's change and
 * the hips', on down, so a skirt keeps its flare, in proportion. Each row of them is drawn in or out about their
 * middle, the background beside them drawn along with them, fading out: nothing to fill. Null when either can't
 * be measured (no face, shoulders or hips), or there's nothing to change.
 */
export function fitModelToWearer(target: Img, targetParse: Parse, userParse: Parse, user?: Img): { image: Img; parse: Parse } | null {
  const theirs = bodyWidths(targetParse);
  const tl = point(targetParse, LEFT_SHOULDER), tr = point(targetParse, RIGHT_SHOULDER);
  if (!tl || !tr) return null;
  const modelJoints = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  // (Measured by their faces when both show one; else by their shoulders)
  const byFace = Boolean(faceBox(targetParse) && faceBox(userParse));
  const modelFigure = figureOf(targetParse, byFace), wearerFigure = figureOf(userParse, byFace);
  if (!modelFigure || !wearerFigure || modelJoints < 2) return null;
  // (Each level the wearer's photo shows, as wide as theirs; one it doesn't (cut off, out of the photo): as the
  // nearest one above it it does, or as their shoulders)
  const measured = (k: number) => {
    const want = wearerFigure.widths[k], own = modelFigure.widths[k];
    return want && own ? Math.max(FIGURE_LEAST, Math.min(FIGURE_MOST, (want / wearerFigure.unit) / (own / modelFigure.unit))) : null;
  };
  const levels: number[] = [];
  for (let k = 0; k < FIGURE_LEVELS.length; k++) {
    const own = measured(k);
    levels.push(own ?? (k > 0 ? levels[k - 1] : 1));
  }
  if (measured(0) === null) for (let k = 0; k < levels.length; k++) if (measured(k) !== null) { for (let n = 0; n < k; n++) levels[n] = levels[k]; break; }
  // (Their neck as it is, from their face's bottom; then their shoulders and arms, bust, waist; at the hips, a
  // flared skirt hides theirs: halfway between the waist's and the hips')
  const stops: { y: number; f: number }[] = [{ y: modelFigure.neck, f: 1 }];
  for (let k = 0; k < FIGURE_LEVELS.length; k++) {
    const f = k === FIGURE_LEVELS.length - 1 && measured(k) !== null ? (levels[k] + levels[k - 1]) / 2 : levels[k];
    const y = modelFigure.rows[k];
    if (y !== null && y > stops[stops.length - 1].y) stops.push({ y, f });
  }
  if (stops.length < 3) return null;
  stops.sort((a, b) => a.y - b.y);
  const { width, height } = target;
  const rows = new Float64Array(height);
  for (let y = 0; y < height; y++) {
    if (y <= stops[0].y) { rows[y] = 1; continue; }
    let f = stops[stops.length - 1].f;
    for (let k = 1; k < stops.length; k++) {
      if (y <= stops[k].y) {
        // (Eased between the measures: no sharp bend at each)
        const t = (y - stops[k - 1].y) / Math.max(1, stops[k].y - stops[k - 1].y), eased = t * t * (3 - 2 * t);
        f = stops[k - 1].f + (stops[k].f - stops[k - 1].f) * eased;
        break;
      }
    }
    rows[y] = f;
  }
  // Their bust and down to their waist, row by row, from the pixels: each row of theirs as wide (edge to edge, their
  // skin and clothes, arms and all) as the wearer's row as far down them (shoulders to hips), in their faces' sizes;
  // rows not found taken between those round them; evened out, and eased into the rest at both ends
  const mine = bodyWidths(targetParse), yours = bodyWidths(userParse);
  if (mine && yours) {
    const from = Math.round(mine.top.y + mine.span * FIGURE_LEVELS[0]), to = Math.min(height - 1, Math.round(mine.top.y + mine.span * FIGURE_LEVELS[2]));
    const fs: (number | null)[] = [];
    for (let y = from; y <= to; y++) {
      const wy = Math.round(yours.top.y + yours.span * ((y - mine.top.y) / mine.span));
      const a = outline(targetParse, y), b = outline(userParse, wy);
      fs.push(a && b && a > 2 ? Math.max(FIGURE_LEAST, Math.min(FIGURE_MOST, (b / wearerFigure.unit) / (a / modelFigure.unit))) : null);
    }
    const known = fs.map((v, k) => (v === null ? -1 : k)).filter((k) => k >= 0);
    if (known.length) {
      const filled = fs.map((v, k) => {
        if (v !== null) return v;
        let lo = -1, hi = -1;
        for (const n of known) { if (n < k) lo = n; else { hi = n; break; } }
        if (lo < 0) return fs[hi]!;
        if (hi < 0) return fs[lo]!;
        return fs[lo]! + (fs[hi]! - fs[lo]!) * ((k - lo) / (hi - lo));
      });
      const band = Math.max(2, Math.round(mine.span * FIGURE_BAND)), wide = Math.max(3, Math.round(mine.span * ROW_EVEN));
      // (A row's odd one out, an arm or a bag beside them read as them, left out: the median round it; then evened)
      const medians = filled.map((_, k) => {
        const seen = filled.slice(Math.max(0, k - wide), Math.min(filled.length, k + wide + 1)).sort((a, b) => a - b);
        return seen[Math.floor(seen.length / 2)];
      });
      for (let k = 0; k < filled.length; k++) {
        let sum = 0, n = 0;
        for (let j = Math.max(0, k - wide); j <= Math.min(filled.length - 1, k + wide); j++) { sum += medians[j]; n++; }
        const y = from + k, edge = Math.min(k, filled.length - 1 - k), t = Math.min(1, edge / band), eased = t * t * (3 - 2 * t);
        rows[y] = rows[y] + (sum / n - rows[y]) * eased;
      }
    }
  }
  if (rows.every((f) => Math.abs(f - 1) < 0.01)) return null;
  // (Their middle across each row: from between their shoulders to between their hips, and on down from there)
  const middleAt = (y: number) => {
    if (!theirs) return (tl.x + tr.x) / 2;
    const t = Math.max(0, Math.min(1, (y - theirs.top.y) / theirs.span));
    return theirs.top.x + (theirs.low.x - theirs.top.x) * t;
  };
  const moved = (x: number, y: number) => { const m = middleAt(y); return (x - m) * (rows[Math.max(0, Math.min(height - 1, Math.round(y)))] - 1); };
  // Their arms moved whole, not row by row (that would bend them): each as far as their body beside its shoulder
  // went there, and beside its wrist there, in a straight line between; as much thicker or thinner all along as
  // their shoulders and upper arms were made
  const parts = skinParts(targetParse);
  // (As thick as the wearer's own arms, for their face, when their photo shows them bare; else as their shoulders and
  // upper arms were made)
  // (The wearer's arms' thickness only when their photo shows them bare: in lace or sleeves, guessed from their
  // shoulders)
  const wearerBare = !user || bareTone(user, userParse, skinParts(userParse), ARM_PART) !== null;
  const modelArm = armThickness(targetParse), wearerArm = wearerBare ? armThickness(userParse) : null;
  // (Their sleeves, along their arms' lines, are their arms too: made as thick as the wearer's arms, with a sleeve's
  // ease, when their own arms don't show bare)
  const sleeves = sleevesOf(targetParse);
  const sleeveWidth = sleeves ? sleeves.width : null;
  const thicker = modelArm && wearerArm
    ? Math.max(ARM_LEAST, Math.min(ARM_MOST, (wearerArm / wearerFigure.unit) / (modelArm / modelFigure.unit)))
    : sleeveWidth && wearerArm
      ? Math.max(ARM_LEAST, Math.min(ARM_MOST, ((wearerArm * SLEEVE_EASE) / wearerFigure.unit) / (sleeveWidth / modelFigure.unit)))
      : levels[0];
  if (sleeves) for (let i = 0; i < parts.length; i++) if (sleeves.mask[i]) parts[i] = ARM_PART;
  const armAt: ((y: number) => number)[] = [];
  for (const [s, w] of [[LEFT_SHOULDER, 15], [RIGHT_SHOULDER, 16]]) {
    const ps = point(targetParse, s), pw = point(targetParse, w) ?? point(targetParse, s === LEFT_SHOULDER ? 13 : 14);
    if (!ps || !pw || pw.y <= ps.y) { armAt.push((y) => moved(ps ? ps.x : middleAt(y), y)); continue; }
    const top = moved(ps.x, ps.y), low = moved(pw.x, pw.y);
    // (Above the shoulder joint, its top moved only as the body there is: easing in from the neck)
    armAt.push((y) => y < ps.y ? moved(ps.x, y) : top + (low - top) * Math.min(1, (y - ps.y) / (pw.y - ps.y)));
  }
  // (Which arm is on which side of the photo: by their shoulders)
  const ls = point(targetParse, LEFT_SHOULDER), rs = point(targetParse, RIGHT_SHOULDER);
  const leftArm = ls && rs && ls.x > rs.x ? 1 : 0;
  const image: Img = { width, height, data: new Uint8ClampedArray(target.data) };
  const human = new Uint8Array(targetParse.human);
  // (The background beside them drawn along over the same reach all down them: one that changed from row to row would
  // ripple it. Far enough for the most any row's edge moves)
  let shiftMost = 0;
  for (let y = 0; y < height; y++) {
    if (rows[y] === 1) continue;
    let left = -1, right = -1;
    for (let x = 0; x < width; x++) if (targetParse.human[y * width + x]) { if (left < 0) left = x; right = x; }
    if (left < 0) continue;
    shiftMost = Math.max(shiftMost, Math.abs(moved(left, y)), Math.abs(moved(right, y)), ...armAt.map((at) => Math.abs(at(y))));
  }
  const reach = Math.max(modelJoints * DRAG_REACH, shiftMost * 2 + 1);
  // (Each row's points: where each goes, from where it was; and its outer ends, and how far they move)
  const plans: ({ points: [number, number][]; outerLeft: number; outerRight: number; leftMove: number; rightMove: number } | null)[] = [];
  for (let y = 0; y < height; y++) {
    const f = rows[y];
    const row = y * width, m = middleAt(y);
    // (The row's body, without their arms: where it ends; and their arm either side of it, beside it)
    let bodyLeft = -1, bodyRight = -1;
    for (let x = 0; x < width; x++) {
      const kind = targetParse.human[row + x];
      if ((kind === CLOTHES || kind === BODY_SKIN || kind === FACE) && parts[row + x] !== ARM_PART) { if (bodyLeft < 0) bodyLeft = x; bodyRight = x; }
    }
    if (bodyLeft < 0) { plans.push(null); continue; }
    const armRun = (from: number, to: number) => {
      let a = -1, b = -1;
      for (let x = from; x <= to; x++) if (parts[row + x] === ARM_PART) { if (a < 0) a = x; b = x; }
      return a < 0 ? null : { a, b };
    };
    const la = bodyLeft > 0 ? armRun(0, bodyLeft - 1) : null, ra = bodyRight < width - 1 ? armRun(bodyRight + 1, width - 1) : null;
    // (Where each point goes: from where it was)
    const points: [number, number][] = [];
    const arm = (run: { a: number; b: number }, d: number) => {
      const c = (run.a + run.b) / 2;
      points.push([run.a, c + (run.a - c) * thicker + d], [run.b, c + (run.b - c) * thicker + d]);
    };
    const outerLeft = la ? la.a : bodyLeft, outerRight = ra ? ra.b : bodyRight;
    if (la) arm(la, armAt[leftArm](y));
    points.push([bodyLeft, m + (bodyLeft - m) * f], [bodyRight, m + (bodyRight - m) * f]);
    if (ra) arm(ra, armAt[1 - leftArm](y));
    const goes = (x: number) => points.find((point) => point[0] === x)![1] - x;
    plans.push({ points, outerLeft, outerRight, leftMove: goes(outerLeft), rightMove: goes(outerRight) });
  }
  // (Beside them, the background drawn along by how far their edges move, evened out down them: where an arm ends
  // and a skirt's edge takes over, it doesn't break across; only right by their edge, it follows their edge)
  const even = Math.max(2, Math.round(modelJoints * BACK_SMOOTH));
  // (Rows without them count as not moving: it fades out above their shoulders and below their feet)
  const evened = (key: "outerLeft" | "outerRight" | "leftMove" | "rightMove") => plans.map((plan, y) => {
    if (!plan) return 0;
    const moves = key === "leftMove" || key === "rightMove";
    let sum = 0, n = 0;
    for (let k = Math.max(0, y - even); k <= Math.min(height - 1, y + even); k++) {
      const other = plans[k];
      if (other) { sum += other[key]; n++; } else if (moves) n++;
    }
    return n ? sum / n : 0;
  });
  const [evenLeft, evenRight, evenLeftMove, evenRightMove] = (["outerLeft", "outerRight", "leftMove", "rightMove"] as const).map(evened);
  const band = Math.max(2, modelJoints * BACK_BAND);
  for (let y = 0; y < height; y++) {
    const plan = plans[y];
    if (!plan) continue;
    const row = y * width;
    const points = plan.points.slice();
    const nearLeft = Math.min(plan.outerLeft, evenLeft[y]) - band, nearRight = Math.max(plan.outerRight, evenRight[y]) + band;
    points.push([0, 0], [nearLeft - reach, nearLeft - reach], [nearLeft, nearLeft + evenLeftMove[y]]);
    points.push([nearRight, nearRight + evenRightMove[y]], [nearRight + reach, nearRight + reach], [width - 1, width - 1]);
    // (In order, both ways: a point that would cross another left out)
    points.sort((p, q) => p[0] - q[0]);
    const knots: [number, number][] = [];
    for (const [from, to] of points) {
      if (to < 0 || to > width - 1 || from < 0 || from > width - 1) continue;
      if (knots.length && (to <= knots[knots.length - 1][0] || from <= knots[knots.length - 1][1])) continue;
      knots.push([to, from]);
    }
    if (knots.length < 2) continue;
    let k = 1;
    for (let x = 0; x < width; x++) {
      while (k < knots.length - 1 && x > knots[k][0]) k++;
      const [t0, f0] = knots[k - 1], [t1, f1] = knots[k];
      const src = Math.max(0, Math.min(width - 1, f0 + ((x - t0) * (f1 - f0)) / Math.max(1e-6, t1 - t0)));
      const x0 = Math.floor(src), x1 = Math.min(width - 1, x0 + 1), t = src - x0;
      for (let c = 0; c < 4; c++) image.data[(row + x) * 4 + c] = target.data[(row + x0) * 4 + c] * (1 - t) + target.data[(row + x1) * 4 + c] * t;
      human[row + x] = targetParse.human[row + Math.round(src)];
    }
  }
  // (Their joints moved with them: their arms' with their arms)
  const pose = targetParse.pose?.map((p, index) => {
    if (!p) return p;
    const y = p.y * height;
    const side = [11, 13, 15, 17, 19, 21].includes(index) ? 0 : [12, 14, 16, 18, 20, 22].includes(index) ? 1 : -1;
    if (side >= 0 && index > 12) return { ...p, x: (p.x * width + armAt[side](y)) / width };
    return { ...p, x: (p.x * width + moved(p.x * width, y)) / width };
  }) ?? null;
  return { image, parse: { width, height, human, pose } };
}

/** How wide someone is across a row of their photo, edge to edge: their bare skin and clothes (not their hair, or a
 * bag); null outside the photo, or no one there */
function outline(parse: Parse, y: number) {
  const { width: w, height: h, human } = parse;
  if (y < 0 || y >= h) return null;
  let left = -1, right = -1;
  for (let x = 0; x < w; x++) { const kind = human[y * w + x]; if (kind === BODY_SKIN || kind === CLOTHES) { if (left < 0) left = x; right = x; } }
  return left < 0 || right - left < 2 ? null : right - left + 1;
}

/** Where someone's chin is: their face's bottom, though no further below their mouth than CHIN_MOST of their eyes'
 * height above it (a face's bottom can take in the top of their neck); null without a face */
function chinOf(parse: Parse): number | null {
  const box = faceBox(parse);
  if (!box) return null;
  const le = point(parse, LEFT_EYE), re = point(parse, RIGHT_EYE), lm = point(parse, MOUTH_LEFT), rm = point(parse, MOUTH_RIGHT);
  if (!le || !re || !lm || !rm) return box.bottom;
  const eyes = (le.y + re.y) / 2, mouth = (lm.y + rm.y) / 2;
  return mouth > eyes ? Math.min(box.bottom, mouth + (mouth - eyes) * CHIN_MOST) : box.bottom;
}

/** Someone's sleeves: their clothes along their arms' lines (shoulder to elbow to wrist), within an arm's reach of
 * them and not inward of them, toward their body's middle (their torso's clothes beside them); and how wide they are
 * across, square to the arm, the median down their forearms (else upper arms). Null without their arms' joints, or
 * no sleeve found. */
function sleevesOf(parse: Parse): { mask: Uint8Array; width: number } | null {
  const sl = point(parse, LEFT_SHOULDER), sr = point(parse, RIGHT_SHOULDER);
  if (!sl || !sr) return null;
  const joints = Math.hypot(sr.x - sl.x, sr.y - sl.y);
  if (joints < 4) return null;
  const { width: w, height: h, human } = parse;
  const middle = (sl.x + sr.x) / 2, reach = joints * ARM_WIDTH * SLEEVE_REACH;
  const segments: { a: Point; b: Point; fore: boolean }[] = [];
  for (const [s, e, wr] of [[LEFT_SHOULDER, 13, 15], [RIGHT_SHOULDER, 14, 16]]) {
    const ps = point(parse, s), pe = point(parse, e), pw = point(parse, wr);
    if (ps && pe) segments.push({ a: ps, b: pe, fore: false });
    if (pe && pw) segments.push({ a: pe, b: pw, fore: true });
  }
  if (!segments.length) return null;
  const mask = new Uint8Array(human.length);
  let any = 0;
  const top = Math.min(sl.y, sr.y);
  for (let y = Math.max(0, Math.floor(top)); y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (human[i] !== CLOTHES) continue;
    for (const { a, b } of segments) {
      const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
      const px = a.x + dx * t, py = a.y + dy * t;
      // (Within reach of the line, and not well inward of it: not their torso's clothes beside their arm)
      if (Math.hypot(x - px, y - py) <= reach && Math.abs(x - middle) >= Math.abs(px - middle) - reach * SLEEVE_INWARD && t > 0.05) { mask[i] = 1; any++; break; }
    }
  }
  if (!any) return null;
  // (Its width: across it, square to the arm, at points down it; the forearms' if found, else the upper arms')
  const across = (a: Point, b: Point) => {
    const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy);
    if (n < 4) return [];
    const nx = -dy / n, ny = dx / n, seen: number[] = [];
    for (const t of ARM_SAMPLES) {
      const px = a.x + dx * t, py = a.y + dy * t;
      const on = (d: number) => { const ix = Math.round(px + nx * d), iy = Math.round(py + ny * d); return ix >= 0 && iy >= 0 && ix < w && iy < h && mask[iy * w + ix] === 1; };
      if (!on(0)) continue;
      let lo = 0, hi = 0;
      while (lo > -reach * 2 && on(lo - 1)) lo--;
      while (hi < reach * 2 && on(hi + 1)) hi++;
      seen.push(hi - lo + 1);
    }
    return seen;
  };
  const fore = segments.filter((s) => s.fore).flatMap((s) => across(s.a, s.b));
  const upper = segments.filter((s) => !s.fore).flatMap((s) => across(s.a, s.b));
  const widths = (fore.length ? fore : upper).sort((p, q) => p - q);
  return widths.length ? { mask, width: widths[Math.floor(widths.length / 2)] } : null;
}

/** A garment with its sleeves (and a drape) stretched across the arms drawn under them: in each row, each run of it
 * apart from its body's (the run at its middle) that an arm overlaps, spread out to cover the arm, with some ease
 * either side. armMask: where the arms are, in an image with the garment at (left, above) in it. */
function stretchSleeves(garment: Img, armMask: Img, left: number, above: number, middle: number, ease: number): Img {
  const { width, height, data } = garment;
  const out: Img = { width, height, data: new Uint8ClampedArray(data) };
  const solid = (x: number, y: number) => data[(y * width + x) * 4 + 3] >= 128;
  const arm = (x: number, y: number) => {
    const ax = x + left, ay = y + above;
    return ax >= 0 && ay >= 0 && ax < armMask.width && ay < armMask.height && armMask.data[(ay * armMask.width + ax) * 4] > 0;
  };
  const mid = Math.round(middle);
  // (Each side's arm across each row; and, for the whole arm, whether the garment's body's edge is a drape or sleeve
  // over it: covering much of it down most of its rows, not just here and there)
  const armRows = [-1, 1].map((side) => {
    const lo = new Float64Array(height).fill(Infinity), hi = new Float64Array(height).fill(-Infinity);
    let top = -1, rows = 0, covered = 0;
    for (let y = 0; y < height; y++) {
      for (let x = -left; x < armMask.width - left; x++) if (Math.sign(x - mid) === side && arm(x, y)) { lo[y] = Math.min(lo[y], x); hi[y] = Math.max(hi[y], x); }
      if (lo[y] > hi[y]) continue;
      if (top < 0) top = y;
      rows++;
      let a = -1, b = -1;
      if (mid >= 0 && mid < width && solid(mid, y)) { a = mid; b = mid; while (a > 0 && solid(a - 1, y)) a--; while (b < width - 1 && solid(b + 1, y)) b++; }
      if (a < 0) continue;
      const over = Math.min(b, hi[y]) - Math.max(a, lo[y]) + 1;
      if (over >= (hi[y] - lo[y] + 1) * SLEEVE_OVER) covered++;
    }
    return { lo, hi, top, draped: rows > 0 && covered >= rows * SLEEVE_ROWS };
  });
  for (let y = 0; y < height; y++) {
    // (The row's runs of the garment)
    const runs: [number, number][] = [];
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && solid(x, y);
      if (on && start < 0) start = x;
      if (!on && start >= 0) { runs.push([start, x - 1]); start = -1; }
    }
    // (Stretch the garment's run from..to in this row across from na to nb)
    const spread = (from: number, to: number, na: number, nb: number) => {
      for (let x = na; x <= nb; x++) {
        const src = from + ((x - na) / Math.max(1, nb - na)) * (to - from), x0 = Math.floor(src), x1 = Math.min(to, x0 + 1), t = src - x0;
        for (let c = 0; c < 4; c++) out.data[(y * width + x) * 4 + c] = data[(y * width + x0) * 4 + c] * (1 - t) + data[(y * width + x1) * 4 + c] * t;
      }
    };
    for (const [a, b] of runs) {
      if (a <= mid && b >= mid) {
        // (Its body's run, with a drape or sleeve joined to it: each end that already covers much of the arm beside
        // it stretched out over the rest of it; a sleeveless edge, hardly over the arm, left as it is)
        for (const [k, side] of [[0, -1], [1, 1]]) {
          const { lo: los, hi: his, top, draped } = armRows[k], lo = los[y], hi = his[y];
          if (!draped || lo > hi) continue;
          const armSpan = hi - lo + 1;
          // (Not its rounded top: the garment's shoulder stays as it is above it)
          if (y < top + armSpan * SLEEVE_CAP) continue;
          if (side < 0) {
            const over = Math.min(b, hi) - Math.max(a, lo) + 1;
            if (lo >= a || over <= 0) continue;
            const na = Math.max(0, Math.floor(lo - ease)), to = Math.min(b, hi);
            spread(a, to, na, to);
          } else {
            const over = Math.min(b, hi) - Math.max(a, lo) + 1;
            if (hi <= b || over <= 0) continue;
            const nb = Math.min(width - 1, Math.ceil(hi + ease)), from = Math.max(a, lo);
            spread(from, b, from, nb);
          }
        }
        continue;
      }
      // (The arm overlapping it, across the row: its extent near the run)
      let lo = Infinity, hi = -Infinity;
      for (let x = Math.max(-left, Math.floor(a - ease * 4)); x <= Math.min(armMask.width - left - 1, Math.ceil(b + ease * 4)); x++) if (arm(x, y)) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
      if (lo > hi || hi < a || lo > b) continue;
      // (Not over its body: on the side of the run away from its middle)
      let na = Math.max(0, Math.min(a, Math.floor(lo - ease))), nb = Math.min(width - 1, Math.max(b, Math.ceil(hi + ease)));
      const other = runs.find(([p, q]) => p <= mid && q >= mid);
      if (other) { if (b < other[0]) nb = Math.min(nb, other[0] - 1); else na = Math.max(na, other[1] + 1); }
      if (na === a && nb === b) continue;
      spread(a, b, na, nb);
    }
  }
  return out;
}

/** How thick someone's bare arms are: across their skin (only their skin: not a garment or their body beside it),
 * square to the arm, at points down each upper arm (where a full arm shows most), the skin's run nearest the arm's
 * line at each (the line may lie at the arm's edge); each arm's median, the thicker arm's. Else their forearms'.
 * Null with none bare. */
function armThickness(parse: Parse): number | null {
  const both = armThicknesses(parse);
  return both ? both.upper ?? both.fore : null;
}

/** How thick someone's bare upper arms and forearms are, as armThickness measures them (each null where none is
 * bare); null without their shoulders */
function armThicknesses(parse: Parse): { upper: number | null; fore: number | null } | null {
  const sl = point(parse, LEFT_SHOULDER), sr = point(parse, RIGHT_SHOULDER);
  if (!sl || !sr) return null;
  const search = Math.hypot(sr.x - sl.x, sr.y - sl.y) * ARM_WIDTH;
  const skin = (x: number, y: number) => {
    const ix = Math.round(x), iy = Math.round(y);
    return ix >= 0 && iy >= 0 && ix < parse.width && iy < parse.height && parse.human[iy * parse.width + ix] === BODY_SKIN;
  };
  const across = (a: Point, b: Point) => {
    const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy);
    if (n < 4) return null;
    const nx = -dy / n, ny = dx / n, seen: number[] = [];
    for (const t of ARM_SAMPLES) {
      const px = a.x + dx * t, py = a.y + dy * t;
      // (The nearest skin to the line, either way)
      let at: number | null = null;
      for (let d = 0; d <= search && at === null; d++) {
        if (skin(px + nx * d, py + ny * d)) at = d;
        else if (skin(px - nx * d, py - ny * d)) at = -d;
      }
      if (at === null) continue;
      let lo = at, hi = at;
      while (hi - lo < n && skin(px + nx * (lo - 1), py + ny * (lo - 1))) lo--;
      while (hi - lo < n && skin(px + nx * (hi + 1), py + ny * (hi + 1))) hi++;
      seen.push(hi - lo + 1);
    }
    if (!seen.length) return null;
    seen.sort((p, q) => p - q);
    return seen[Math.floor(seen.length / 2)];
  };
  const upper: number[] = [], fore: number[] = [];
  for (const [s, e, wr] of [[LEFT_SHOULDER, 13, 15], [RIGHT_SHOULDER, 14, 16]]) {
    const ps = point(parse, s), pe = point(parse, e), pw = point(parse, wr);
    if (ps && pe) { const v = across(ps, pe); if (v) upper.push(v); }
    if (pe && pw) { const v = across(pe, pw); if (v) fore.push(v); }
  }
  return { upper: upper.length ? Math.max(...upper) : null, fore: fore.length ? Math.max(...fore) : null };
}

/** Someone's figure: how wide they are with their arms, edge to edge (their bare skin and clothes; not their hair,
 * or a bag), at each of FIGURE_LEVELS, each the median of the rows round it (null where their photo doesn't show
 * them: below its bottom, or no one there); and what it's measured by: their face's size (its width, and their eyes'
 * span for it, together) with byFace, else their shoulder joints' span. Their hips, if not found (a photo cut off
 * above them), guessed below their shoulders. Null without their shoulders (or their face, byFace). */
function figureOf(parse: Parse, byFace: boolean): { unit: number; neck: number; rows: (number | null)[]; widths: (number | null)[] } | null {
  const sl = point(parse, LEFT_SHOULDER), sr = point(parse, RIGHT_SHOULDER), hl = point(parse, LEFT_HIP), hr = point(parse, RIGHT_HIP);
  if (!sl || !sr) return null;
  const joints = Math.hypot(sr.x - sl.x, sr.y - sl.y);
  if (joints < 2) return null;
  const box = faceBox(parse);
  if (byFace && !box) return null;
  let unit = joints;
  if (byFace && box) {
    const le = point(parse, LEFT_EYE), re = point(parse, RIGHT_EYE);
    const faceWidth = box.right - box.left + 1, eyes = le && re ? Math.hypot(re.x - le.x, re.y - le.y) * FACE_PER_EYES : 0;
    unit = eyes > 2 ? (faceWidth + eyes) / 2 : faceWidth;
  }
  const top = (sl.y + sr.y) / 2;
  const found = hl && hr ? (hl.y + hr.y) / 2 - top : 0;
  const span = found > 4 ? found : joints * HIPS_PER_JOINTS;
  const { width: w, height: h, human } = parse;
  const across = (y: number) => {
    if (y < 0 || y >= h) return 0;
    let left = -1, right = -1;
    for (let x = 0; x < w; x++) { const kind = human[y * w + x]; if (kind === BODY_SKIN || kind === CLOTHES) { if (left < 0) left = x; right = x; } }
    return left < 0 ? 0 : right - left + 1;
  };
  const band = Math.max(2, Math.round(span * FIGURE_BAND));
  const rows: (number | null)[] = [], widths: (number | null)[] = [];
  for (const t of FIGURE_LEVELS) {
    const y = Math.round(top + span * t);
    if (y + band >= h) { rows.push(null); widths.push(null); continue; }
    const seen: number[] = [];
    for (let k = y - band; k <= y + band; k++) seen.push(across(k));
    seen.sort((a, b) => a - b);
    const width = seen[Math.floor(seen.length / 2)];
    rows.push(y);
    widths.push(width >= 2 ? width : null);
  }
  const neck = box ? box.bottom : top - joints * SHOULDER_DEPTH;
  return { unit, neck, rows, widths };
}

export function replaceModelHead(target: Img, targetParse: Parse, user: Img, userParse: Parse, nudge: Nudge = { x: 0, y: 0 }, size = 1): Img | null {
  const to = faceFrame(targetParse), from = faceFrame(userParse);
  if (!to || !from) return null;
  const out: Img = { width: target.width, height: target.height, data: new Uint8ClampedArray(target.data) };
  const count = target.width * target.height;
  // The model's skin given the wearer's tone (their faces' colours compared)
  const parts = skinParts(targetParse), gains = skinGains(target, targetParse, parts, user, userParse);
  if (gains) {
    for (let i = 0; i < count; i++) {
      const gain = gains[parts[i]];
      if (!gain) continue;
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
  // The wearer's head, matched by the eyes (made bigger for a smaller size), never over the garment
  // (Better, by the shoulders: sized by their spans; their face's middle across on the model's body's middle,
  // between her shoulders; their shoulders' line on hers. A turned or tilted head doesn't throw it off)
  const tl = point(targetParse, LEFT_SHOULDER), tr = point(targetParse, RIGHT_SHOULDER);
  const ul = point(userParse, LEFT_SHOULDER), ur = point(userParse, RIGHT_SHOULDER);
  const targetJoints = tl && tr ? Math.hypot(tr.x - tl.x, tr.y - tl.y) : 0, userJoints = ul && ur ? Math.hypot(ur.x - ul.x, ur.y - ul.y) : 0;
  const face = faceMiddle(userParse);
  const byShoulders = tl && tr && ul && ur && face !== null && targetJoints > 2 && userJoints > 2;
  // (As big as the model's head: their face as wide as hers; else by the shoulders, else the eyes)
  const modelFace = faceBox(targetParse), userFace = faceBox(userParse);
  const byFace = modelFace && userFace ? (modelFace.right - modelFace.left + 1) / (userFace.right - userFace.left + 1) : null;
  // (Not by the faces alone: a model's face half hidden by her hair reads narrow, and her body made the wearer's
  // only so far: by their shoulders' spans and their torsos' lengths too, shoulders to hips, all together)
  const tlh = point(targetParse, LEFT_HIP), trh = point(targetParse, RIGHT_HIP), ulh = point(userParse, LEFT_HIP), urh = point(userParse, RIGHT_HIP);
  const torso = (s1: Point | null, s2: Point | null, h1: Point | null, h2: Point | null) => s1 && s2 && h1 && h2 ? (h1.y + h2.y) / 2 - (s1.y + s2.y) / 2 : 0;
  const targetTorso = torso(tl, tr, tlh, trh), userTorso = torso(ul, ur, ulh, urh);
  const byTorso = targetTorso > 2 && userTorso > 2 ? targetTorso / userTorso : null;
  const ways = [byFace, byShoulders ? targetJoints / userJoints : null, byTorso].filter((v): v is number => v !== null && v > 0);
  // (The model's face's size kept: by their faces when both found; else by the rest, together)
  const scale = (byFace ?? (ways.length ? Math.exp(ways.reduce((sum, v) => sum + Math.log(v), 0) / ways.length) : to.span / from.span)) / size;
  // (The wearer's chin where the model's is; lower, if the model's neck is longer than theirs: their neck as long as
  // their own (chin to their shoulders' top at its side), on the model's shoulders; never higher)
  const modelChin = chinOf(targetParse), wearerChin = chinOf(userParse);
  const modelNeckTop = neckSideTop(targetParse), wearerNeckTop = neckSideTop(userParse);
  const chinAt = (chin: number) => {
    if (modelNeckTop === null || wearerNeckTop === null || wearerChin === null) return chin;
    const theirNeck = Math.max(0, wearerNeckTop - wearerChin) * scale;
    return Math.max(chin, modelNeckTop - theirNeck);
  };
  // (Moved by nudge: the shoulder joints' span about this many eye spans)
  // (Her body's middle: her neck's, its bare skin's round her shoulders' line, between them; else between them)
  const neck = byShoulders ? middleAcross(target.width, (tl.y + tr.y) / 2 - targetJoints * NECK_ROWS, (tl.y + tr.y) / 2, (x, y) => {
    const lo = Math.min(tl.x, tr.x) + targetJoints * 0.15, hi = Math.max(tl.x, tr.x) - targetJoints * 0.15;
    return y < target.height && x >= lo && x <= hi && targetParse.human[y * target.width + x] === BODY_SKIN;
  }) : null;
  const offset = byShoulders ? {
    x: (neck ?? (tl.x + tr.x) / 2) - face * scale + nudge.x * targetJoints,
    y: (modelChin !== null && wearerChin !== null ? chinAt(modelChin) - wearerChin * scale : (tl.y + tr.y) / 2 - ((ul.y + ur.y) / 2) * scale) + nudge.y * targetJoints,
  } : {
    x: to.eyes.x - from.eyes.x * scale + nudge.x * to.span * JOINTS_PER_EYES,
    y: to.eyes.y - from.eyes.y * scale + nudge.y * to.span * JOINTS_PER_EYES,
  };
  // (Their neck alone, not the tops of their shoulders beside it, which could stick out over the model's sloping
  // shoulders; faded into the model's neck at its bottom)
  // (Their neck as long as the model's: ending where the model's shoulders are, wherever the wearer's own would come)
  const modelShoulders = byShoulders ? (tl.y + tr.y) / 2 : null;
  const fade = modelShoulders !== null && modelChin !== null && wearerChin !== null
    ? { from: (modelShoulders - offset.y) / scale - (targetJoints * NECK_FADE) / scale, to: (modelShoulders - offset.y) / scale }
    : ul && ur ? { from: (ul.y + ur.y) / 2 - Math.hypot(ur.x - ul.x, ur.y - ul.y) * NECK_FADE, to: (ul.y + ur.y) / 2 } : undefined;
  // (Room at the top for the head, if it would go above the photo: her face cut off by its top)
  const head = headMask(userParse, NECK_ALONE);
  let headTop = -1;
  for (let i = 0; i < head.length && headTop < 0; i++) if (head[i]) headTop = Math.floor(i / userParse.width);
  const pad = headTop < 0 ? 0 : Math.max(0, Math.ceil(-(offset.y + headTop * scale)) + 8);
  if (pad === 0) {
    pasteHead(out, user, userParse, head, scale, offset, (i) => targetParse.human[i] !== CLOTHES, fade);
    return out;
  }
  const { width } = target, height = target.height + pad;
  const room: Img = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  room.data.set(out.data, pad * width * 4);
  const human = new Uint8Array(width * height), around = new Uint8Array(width * height);
  human.set(targetParse.human, pad * width);
  around.set(holes, pad * width);
  fillRoomAbove(room, human, around, pad, target.height);
  pasteHead(room, user, userParse, head, scale, { x: offset.x, y: offset.y + pad }, (i) => human[i] !== CLOTHES, fade);
  return room;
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
export function headOnHeadlessModel(target: Img, targetParse: Parse, user: Img, userParse: Parse, nudge: Nudge = { x: 0, y: 0 }, size = 1): Img | null {
  const tl = point(targetParse, LEFT_SHOULDER), tr = point(targetParse, RIGHT_SHOULDER);
  const ul = point(userParse, LEFT_SHOULDER), ur = point(userParse, RIGHT_SHOULDER);
  if (!tl || !tr || !ul || !ur) return null;
  const targetJoints = Math.hypot(tr.x - tl.x, tr.y - tl.y), userJoints = Math.hypot(ur.x - ul.x, ur.y - ul.y);
  if (targetJoints < 2 || userJoints < 2) return null;
  const scale = targetJoints / userJoints / size;
  const to = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 }, from = { x: (ul.x + ur.x) / 2, y: (ul.y + ur.y) / 2 };
  // (Across, their face's middle on the garment's: its clothes' middle over its top, down from the shoulders)
  {
    const garmentMiddle = middleAcross(target.width, to.y, to.y + targetJoints * CENTRE_BAND,
      (x, y) => y < target.height && targetParse.human[y * target.width + x] === CLOTHES);
    const face = faceMiddle(userParse);
    if (garmentMiddle !== null) to.x = garmentMiddle;
    if (face !== null) from.x = face;
  }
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
    // (Their neck and chest the wearer's neck's tone, joining it; their arms and legs the wearer's own arms' and
    // legs', when their photo shows them, else their nearest part's)
    const parts = skinParts(targetParse), gains = skinGains(target, targetParse, parts, user, userParse);
    for (let i = 0; i < human.length; i++) {
      if (human[i] !== BODY_SKIN) continue;
      const part = i >= pad * width ? parts[i - pad * width] : NECK_PART;
      const g = part !== NECK_PART && gains?.[part] ? gains[part]! : gain;
      for (let c = 0; c < 3; c++) out.data[i * 4 + c] = out.data[i * 4 + c] * g[c];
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
  if (pad > 0) fillRoomAbove(out, human, holes, pad, target.height);
  // The wearer's head on the model's shoulders, never over the garment
  const offset = { x: to.x - from.x * scale + nudge.x * targetJoints, y: to.y + pad - from.y * scale + nudge.y * targetJoints };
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
/** A garment with the white round it, joined to the space outside it (its photo's background, left by the cut),
 * made clear; as it is if it's a white garment, its white being its own */
function withoutWhiteRound(garment: Img): Img {
  // (Only for a garment with little white of its own; and only a rim round it, not into it)
  let all = 0, whites = 0;
  for (let o = 0; o < garment.data.length; o += 16) if (garment.data[o + 3] >= 128) { all++; if (isWhite(garment.data, o)) whites++; }
  if (!all || whites / all > WHITE_ROUND_MOST) return garment;
  const { width, height } = garment, data = new Uint8ClampedArray(garment.data);
  const depth = new Uint16Array(width * height), deepest = Math.max(2, Math.round(width * WHITE_ROUND_DEPTH));
  const open = (i: number) => data[i * 4 + 3] < 128 || isWhite(data, i * 4);
  const seen = new Uint8Array(width * height), queue: number[] = [];
  for (let x = 0; x < width; x++) for (const y of [0, height - 1]) { const i = y * width + x; if (open(i) && !seen[i]) { seen[i] = 1; queue.push(i); } }
  for (let y = 0; y < height; y++) for (const x of [0, width - 1]) { const i = y * width + x; if (open(i) && !seen[i]) { seen[i] = 1; queue.push(i); } }
  for (let i = 0; i < width * height; i++) if (data[i * 4 + 3] < 128 && !seen[i]) { seen[i] = 1; queue.push(i); }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], x = i % width;
    for (const n of [i - width, i + width, x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1]) {
      if (n < 0 || n >= seen.length || seen[n] || !open(n)) continue;
      depth[n] = data[n * 4 + 3] < 128 ? 0 : depth[i] + 1;
      if (depth[n] > deepest) continue;
      seen[n] = 1;
      queue.push(n);
    }
  }
  for (let i = 0; i < seen.length; i++) if (seen[i]) data[i * 4 + 3] = 0;
  return { width, height, data };
}

/** A garment's bodice's middle across: in its rows from BODICE_FROM to BODICE_TO of its shoulders' span below its
 * top, each row's widest unbroken run of it (its body, not a drape or sash hanging apart beside it), their middles'
 * median; null if none */
function bodiceMiddle(garment: Img, top: number, span: number): number | null {
  const { width, height, data } = garment;
  const middles: number[] = [];
  for (let y = Math.max(0, Math.round(top + span * BODICE_FROM)); y <= Math.min(height - 1, Math.round(top + span * BODICE_TO)); y++) {
    let best = 0, bestMiddle = -1, start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && data[(y * width + x) * 4 + 3] >= 128;
      if (on && start < 0) start = x;
      if (!on && start >= 0) { if (x - start > best) { best = x - start; bestMiddle = (start + x - 1) / 2; } start = -1; }
    }
    if (bestMiddle >= 0) middles.push(bestMiddle);
  }
  if (!middles.length) return null;
  middles.sort((a, b) => a - b);
  return middles[Math.floor(middles.length / 2)];
}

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
  const skin = [colourAt(user, x, y, 0), colourAt(user, x, y, 1), colourAt(user, x, y, 2)];
  // (Not lace or a sheer sleeve over it, or a shadow: skin only as bright as theirs can be, near their face's)
  return (skin[0] + skin[1] + skin[2]) / 3 >= skinLeast(user, parse) ? skin : null;
}

/** How bright someone's bare skin is at the least: SKIN_LIKE_FACE of their face's brightness (0 without a face) */
const skinLeasts = new WeakMap<Parse, number>();
function skinLeast(user: Img, parse: Parse) {
  let least = skinLeasts.get(parse);
  if (least === undefined) {
    const face = meanOf(user, parse, FACE);
    least = face ? ((face[0] + face[1] + face[2]) / 3) * SKIN_LIKE_FACE : 0;
    skinLeasts.set(parse, least);
  }
  return least;
}

/** The wearer's bare arm's colour, else their bare neck's and shoulders', else (covered) their face's */
function bareSkinTone(user: Img, parse: Parse): number[] | null {
  const parts = skinParts(parse);
  return bareTone(user, parse, parts, ARM_PART) ?? bareTone(user, parse, parts, NECK_PART) ?? faceSkinTone(user, parse);
}

/** The colour of someone's face's skin: its lighter half (their cheeks, forehead), not their eyes, brows, lips or
 * shadows; null without a face */
function faceSkinTone(user: Img, parse: Parse): number[] | null {
  const lights: number[] = [];
  for (let i = 0; i < parse.human.length; i++) if (parse.human[i] === FACE) lights.push(user.data[i * 4] + user.data[i * 4 + 1] + user.data[i * 4 + 2]);
  if (!lights.length) return null;
  const middle = lights.slice().sort((a, b) => a - b)[Math.floor(lights.length / 2)];
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < parse.human.length; i++) {
    if (parse.human[i] !== FACE || user.data[i * 4] + user.data[i * 4 + 1] + user.data[i * 4 + 2] < middle) continue;
    for (let c = 0; c < 3; c++) sum[c] += user.data[i * 4 + c];
    n++;
  }
  return n ? sum.map((v) => v / n) : null;
}

/** Where the wearer's shoulders' top is at the side of their neck: their body's (or clothes') top there, both sides'
 * median (in their photo's pixels); null without their shoulders or it */
function neckSideTop(parse: Parse): number | null {
  const sl = point(parse, LEFT_SHOULDER), sr = point(parse, RIGHT_SHOULDER);
  if (!sl || !sr) return null;
  const joints = Math.hypot(sr.x - sl.x, sr.y - sl.y);
  if (joints < 4) return null;
  const { width: w, height: h, human } = parse;
  const centre = (sl.x + sr.x) / 2, level = (sl.y + sr.y) / 2, near = joints * SLOPE_NECK, step = Math.max(1, joints * 0.02);
  const tops: number[] = [];
  for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
    const ix = Math.round(centre + side * (near + k * step));
    if (ix < 0 || ix >= w) continue;
    for (let y = Math.max(0, Math.round(level - joints * SLOPE_SEARCH)); y < Math.min(h, Math.round(level + joints * SLOPE_SEARCH)); y++) {
      const kind = human[y * w + ix];
      if (kind === BODY_SKIN || kind === CLOTHES) { tops.push(y); break; }
    }
  }
  if (!tops.length) return null;
  tops.sort((a, b) => a - b);
  return tops[Math.floor(tops.length / 2)];
}

/** How steeply the wearer's shoulders slope, down for each step out: their body's (or clothes') top from the side of
 * their neck out to their shoulder joints, the median of a few columns at each end, both sides' mean; null without
 * their shoulders or their tops */
function shoulderSlopeOf(parse: Parse): number | null {
  const sl = point(parse, LEFT_SHOULDER), sr = point(parse, RIGHT_SHOULDER);
  if (!sl || !sr) return null;
  const joints = Math.hypot(sr.x - sl.x, sr.y - sl.y);
  if (joints < 4) return null;
  const { width: w, height: h, human } = parse;
  const centre = (sl.x + sr.x) / 2, level = (sl.y + sr.y) / 2;
  const topAt = (x: number) => {
    const ix = Math.round(x);
    if (ix < 0 || ix >= w) return null;
    for (let y = Math.max(0, Math.round(level - joints * SLOPE_SEARCH)); y < Math.min(h, Math.round(level + joints * SLOPE_SEARCH)); y++) {
      const kind = human[y * w + ix];
      if (kind === BODY_SKIN || kind === CLOTHES) return y;
    }
    return null;
  };
  const median = (xs: number[]) => {
    const ys = xs.map(topAt).filter((v): v is number => v !== null).sort((a, b) => a - b);
    return ys.length ? ys[Math.floor(ys.length / 2)] : null;
  };
  const near = joints * SLOPE_NECK, far = joints / 2, step = Math.max(1, joints * 0.02);
  const slopes: number[] = [];
  for (const side of [-1, 1]) {
    const inner = median([0, 1, 2].map((k) => centre + side * (near + k * step)));
    const outer = median([0, 1, 2].map((k) => centre + side * (far - k * step)));
    if (inner !== null && outer !== null) slopes.push((outer - inner) / (far - near));
  }
  return slopes.length ? Math.max(SLOPE_LEAST, Math.min(SLOPE_MOST, slopes.reduce((a, b) => a + b, 0) / slopes.length)) : null;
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
  const measured = armWidths(parse);
  const half = measured ? measured.upper / 2 : (joints * ARM_WIDTH) / 2;
  const wristShare = measured ? Math.max(0.4, Math.min(1, measured.wrist / measured.upper)) : WRIST_WIDTH;
  return (along, across) => {
    const d = along * length;
    const [a, b, f] = d <= upper ? [s, e, d / Math.max(1, upper)] : [e, w, (d - upper) / Math.max(1, lower)];
    const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1;
    // (Across: the side away from the body, out, the outer)
    let nx = -dy / n, ny = dx / n;
    if (nx * out < 0) { nx = -nx; ny = -ny; }
    const width = half * (1 - (1 - wristShare) * along);
    return skinIn(user, parse, a.x + dx * f + nx * across * width, a.y + dy * f + ny * across * width);
  };
}

/** The colour of the wearer's hand on a side (0 their photo's pose's left, 1 its right): their bare skin near that
 * wrist; null if none shows */
function handTone(user: Img, parse: Parse, side: number): number[] | null {
  const wrist = point(parse, side ? 16 : 15), elbow = point(parse, side ? 14 : 13);
  if (!wrist) return null;
  const reach = elbow ? Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) * 0.5 : parse.width * 0.04;
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = Math.max(0, Math.floor(wrist.y - reach)); y <= Math.min(parse.height - 1, Math.ceil(wrist.y + reach)); y++) {
    for (let x = Math.max(0, Math.floor(wrist.x - reach)); x <= Math.min(parse.width - 1, Math.ceil(wrist.x + reach)); x++) {
      const i = y * parse.width + x;
      if (parse.human[i] !== BODY_SKIN || Math.hypot(x - wrist.x, y - wrist.y) > reach) continue;
      for (let c = 0; c < 3; c++) sum[c] += user.data[i * 4 + c];
      n++;
    }
  }
  return n > 4 ? sum.map((v) => v / n) : null;
}

/** The wearer's arms' widths in their photo (its pixels): their upper arms' across their middle, and their
 * forearms' near the wrist, each the narrowest of their two arms that could be measured (an arm against the body
 * can't); null if neither could */
function armWidths(parse: Parse): { upper: number; wrist: number } | null {
  const joint = (k: number) => point(parse, k);
  const shoulders = [joint(LEFT_SHOULDER), joint(RIGHT_SHOULDER)];
  if (!shoulders[0] || !shoulders[1]) return null;
  const span = Math.hypot(shoulders[1].x - shoulders[0].x, shoulders[1].y - shoulders[0].y), most = span * ARM_MOST_WIDTH;
  // (Across the arm at a point of its line: its person pixels either side, until the background)
  const across = (a: Point, b: Point, t: number) => {
    const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy);
    if (n < 2) return null;
    const nx = -dy / n, ny = dx / n, px = a.x + dx * t, py = a.y + dy * t;
    let width = 0;
    for (const sign of [-1, 1]) {
      for (let d = sign > 0 ? 0 : 1; d <= most; d++) {
        const x = Math.round(px + nx * d * sign), y = Math.round(py + ny * d * sign);
        if (x < 0 || y < 0 || x >= parse.width || y >= parse.height || !parse.human[y * parse.width + x]) break;
        width++;
      }
    }
    return width > 2 && width < most ? width : null;
  };
  const upper: number[] = [], wrist: number[] = [];
  for (const [s, e, w] of [[LEFT_SHOULDER, 13, 15], [RIGHT_SHOULDER, 14, 16]]) {
    const a = joint(s), b = joint(e), c = joint(w);
    if (a && b) { const v = across(a, b, 0.5); if (v) upper.push(v); }
    if (b && c) { const v = across(b, c, 0.85); if (v) wrist.push(v); }
  }
  if (!upper.length && !wrist.length) return null;
  const u = upper.length ? Math.min(...upper) : Math.min(...wrist) / WRIST_WIDTH;
  const w = wrist.length ? Math.min(...wrist) : u * WRIST_WIDTH;
  return { upper: u, wrist: w };
}

/** A bare arm, in the skin's tone, hanging from a shoulder's outer end (out: -1 the photo's left, 1 its right),
 * a little out from the body as it goes down, narrowing to the wrist, rounded off, shaded round its sides.
 * joints: the shoulder joints' span, in the picture's pixels */
function paintArm(
  image: Img, shoulder: Point, out: number, joints: number, tone: number[], own: ArmSkin | null, hand = false,
  widths?: { upper: number; wrist: number; fore?: number } | null,
) {
  // (As wide as their arm, given its widths, at its top and its wrist (the picture's pixels); else a usual arm's)
  const length = joints * ARM_LENGTH, half = widths ? widths.upper / 2 : (joints * ARM_WIDTH) / 2;
  const wristShare = widths ? Math.max(0.4, Math.min(1, widths.wrist / widths.upper)) : WRIST_WIDTH;
  const startX = shoulder.x - out * half, startY = shoulder.y + half;
  // (Its hand: below the wrist, a little wider than it, rounded)
  if (hand) {
    const wristX = startX + out * length * ARM_OUTWARD, wristY = startY + length, handLength = joints * HAND_LENGTH;
    const rx = half * wristShare * HAND_WIDTH, ry = handLength / 2, cy = wristY + ry * 0.9;
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(image.height - 1, Math.ceil(cy + ry)); y++) {
      for (let x = Math.max(0, Math.floor(wristX - rx - 1)); x <= Math.min(image.width - 1, Math.ceil(wristX + rx + 1)); x++) {
        // (Narrowing toward the fingertips)
        const taper = 1 - 0.35 * Math.max(0, (y - cy) / ry);
        const d = Math.hypot((x - wristX) / (rx * taper), (y - cy) / ry);
        const alpha = Math.max(0, Math.min(1, (1 - d) * rx + 0.5));
        if (alpha <= 0) continue;
        const shade = 1 - ARM_SHADE * Math.pow(Math.min(1, Math.abs(x - wristX) / rx), 2);
        const o = (y * image.width + x) * 4;
        for (let c = 0; c < 3; c++) image.data[o + c] = image.data[o + c] * (1 - alpha) + tone[c] * shade * alpha;
      }
    }
  }
  for (let y = Math.max(0, Math.floor(startY - half)); y <= Math.min(image.height - 1, Math.ceil(startY + length + half)); y++) {
    const t = Math.max(0, Math.min(1, (y - startY) / length));
    // (Its upper arm down to the elbow, its forearm, then narrowing to the wrist; else narrowing all the way)
    const foreShare = widths?.fore ? Math.max(wristShare, Math.min(1, widths.fore / widths.upper)) : null;
    const share = foreShare === null ? 1 - (1 - wristShare) * t
      : t < ELBOW_AT ? 1 - (1 - foreShare) * (t / ELBOW_AT)
      : foreShare - (foreShare - wristShare) * ((t - ELBOW_AT) / (1 - ELBOW_AT));
    const cx = startX + out * length * ARM_OUTWARD * t, w = half * share;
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

/** Where the wearer goes on a garment on its own: their shoulders on its shoulders (its top corners), their
 * scale, and their head; null when their face or the garment isn't found */
function garmentLayout(garment: Img, userParse: Parse, size = 1, nudge: Nudge = { x: 0, y: 0 }) {
  const box = faceBox(userParse), at = garmentTop(garment);
  if (!box || !at) return null;
  const left = point(userParse, LEFT_SHOULDER), right = point(userParse, RIGHT_SHOULDER);
  const faceWidth = box.right - box.left + 1;
  // (The wearer's neck's base, and their shoulders' span: from their shoulders, or guessed from their face)
  // (Across, their face's middle: it goes on the garment's middle)
  const base = left && right
    ? { x: faceMiddle(userParse) ?? (left.x + right.x) / 2, y: (left.y + right.y) / 2 }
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
  let bare: { shoulder: Point; out: number; edge: number; edgeY: number } | null = null;
  if (corners && Math.abs(corners.left.y - corners.right.y) > (corners.right.x - corners.left.x) * BARE_DROP && strapSide(garment, at.top, corners) !== 0) {
    const onLeft = strapSide(garment, at.top, corners) > 0, low = onLeft ? corners.left : corners.right, high = onLeft ? corners.right : corners.left;
    const out = onLeft ? -1 : 1;
    const shoulder = { x: high.x + out * Math.abs(low.x - high.x) * BARE_SPAN, y: high.y };
    bare = { shoulder, out, edge: low.x, edgeY: low.y };
    if (onLeft) corners.left = shoulder;
    else corners.right = shoulder;
  }
  // (The head sized to the shoulders: the body the garment is on)
  const shoulderSpan = corners ? corners.right.x - corners.left.x : at.span;
  // (size: the garment's size on them, 1 as measured; smaller, they're drawn bigger for it)
  // (Their shoulders' edges on its shoulders' corners: as measured in their photo, else guessed from their joints)
  const scale = shoulderSpan / (shoulderEdges(userParse) ?? joints * EDGES_PER_JOINTS) / size;
  const head = headMask(userParse, NECK_ALONE);
  let headTop = base.y;
  for (let i = 0; i < head.length; i++) if (head[i]) { headTop = Math.floor(i / userParse.width); break; }
  // (Room above the garment for the head)
  // (Their shoulders down in the garment's neck opening, or just below its top without one)
  // (Between the corners, at their level; or down in the neck opening, if lower)
  // (On a one-shoulder dress, between its own corners, the strap's and the armpit's: where a dress form's neck is)
  // (Else the garment's own middle across its top part)
  // (A one-shoulder dress: its bodice's middle, its body's, without a drape or sash hanging beside it)
  const middle = bare && corners ? (bodiceMiddle(garment, at.top, at.span) ?? ((bare.out > 0 ? corners.left.x : corners.right.x) + bare.edge) / 2)
    : middleAcross(garment.width, at.top, at.top + at.span * CENTRE_BAND, (x, y) => y < garment.height && garment.data[(y * garment.width + x) * 4 + 3] > 128)
      ?? (corners ? (corners.left.x + corners.right.x) / 2 : at.middle);
  const level = corners ? (corners.left.y + corners.right.y) / 2 : at.top + at.span * 0.05;
  // (The shoulder joints a little below the garment's top: it covers the shoulders' tops, above the joints)
  const neckBase = { x: middle + nudge.x * joints * scale, y: nudge.y * joints * scale + Math.max(level + joints * scale * SHOULDER_TOP, at.opening !== null ? at.top + (at.opening - at.top) * SHOULDERS_IN_OPENING : level) };
  return { box, at, corners, bare, scale, joints, faceWidth, shoulderSpan, base, neckBase, head, headTop };
}

/** How light or dark the wearer's own clothes are at each pixel of their photo against their mean, blurred (their
 * light and shade, not their print), softened: their skin drawn there is shaded the same */
function clothesShading(user: Img, parse: Parse): Float32Array {
  const { width, height } = parse;
  const light = new Float32Array(width * height), on = new Uint8Array(width * height);
  let sum = 0, n = 0;
  for (let i = 0; i < light.length; i++) {
    if (parse.human[i] !== CLOTHES && parse.human[i] !== OTHER) continue;
    light[i] = 0.3 * user.data[i * 4] + 0.59 * user.data[i * 4 + 1] + 0.11 * user.data[i * 4 + 2];
    on[i] = 1; sum += light[i]; n++;
  }
  const shade = new Float32Array(width * height).fill(1);
  if (!n) return shade;
  const mean = sum / n, r = Math.max(2, Math.round(Math.min(width, height) * SHADE_BLUR));
  // (Blurred across, then down, over the clothes only)
  const across = new Float32Array(light.length), count = new Float32Array(light.length);
  for (let y = 0; y < height; y++) {
    let s = 0, c = 0;
    for (let x = -r; x < width; x++) {
      const add = x + r, drop = x - r - 1;
      if (add < width && on[y * width + add]) { s += light[y * width + add]; c++; }
      if (drop >= 0 && on[y * width + drop]) { s -= light[y * width + drop]; c--; }
      if (x >= 0) { across[y * width + x] = s; count[y * width + x] = c; }
    }
  }
  for (let x = 0; x < width; x++) {
    let s = 0, c = 0;
    for (let y = -r; y < height; y++) {
      const add = y + r, drop = y - r - 1;
      if (add < height) { s += across[add * width + x]; c += count[add * width + x]; }
      if (drop >= 0) { s -= across[drop * width + x]; c -= count[drop * width + x]; }
      if (y >= 0 && on[y * width + x] && c > 0) shade[y * width + x] = Math.max(1 - SHADE_MOST, Math.min(1 + SHADE_MOST, 1 + ((s / c) / mean - 1) * SHADE_STRENGTH));
    }
  }
  return shade;
}

/**
 * The garment on its own, on white, on the whole wearer, as their photo shows them: their head, arms, hands, body
 * and legs, their shoulders on its shoulders, at their size for it; the picture made bigger wherever they reach out
 * past it. Their own clothes above their hips (their top, its sleeves, under the garment) are made their skin,
 * where the garment doesn't cover them; below, their own clothes (trousers, a skirt) stay.
 */
function bodyOnGarment(garment: Img, user: Img, userParse: Parse, layout: NonNullable<ReturnType<typeof garmentLayout>>): Img {
  const { scale, base, neckBase, head, bare } = layout;
  const person = new Uint8Array(userParse.human.length);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let i = 0; i < person.length; i++) {
    if (!userParse.human[i]) continue;
    person[i] = 1;
    const x = i % userParse.width, y = Math.floor(i / userParse.width);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  // (Holes in them, the parse's misses inside their outline, not joined to the photo's edges: them too)
  {
    const { width: w, height: h } = userParse, outside = new Uint8Array(person.length), queue: number[] = [];
    for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = y * w + x; if (!person[i] && !outside[i]) { outside[i] = 1; queue.push(i); } }
    for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = y * w + x; if (!person[i] && !outside[i]) { outside[i] = 1; queue.push(i); } }
    while (queue.length) {
      const i = queue.pop()!, x = i % w;
      for (const n of [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) {
        if (n < 0 || n >= person.length || person[n] || outside[n]) continue;
        outside[n] = 1;
        queue.push(n);
      }
    }
    // (Not between an arm and their side, above their hips: there the background shows through)
    const sl = point(userParse, LEFT_SHOULDER), sr = point(userParse, RIGHT_SHOULDER), hl = point(userParse, LEFT_HIP), hr = point(userParse, RIGHT_HIP);
    const hipY = hl && hr ? (hl.y + hr.y) / 2 : -1, lo = sl && sr ? Math.min(sl.x, sr.x) : -Infinity, hi = sl && sr ? Math.max(sl.x, sr.x) : Infinity;
    for (let i = 0; i < person.length; i++) {
      if (person[i] || outside[i]) continue;
      const x = i % w, y = Math.floor(i / w);
      if (y < hipY && (x < lo || x > hi)) continue;
      person[i] = 1;
    }
  }
  // (Gaps across them the parse missed (their clothes near the background's colour), from their shoulders down:
  // inside their outline only, never out past it; in their torso only between their shoulders, not between an
  // arm and their side; below their hips across all of them. Each filled from its two ends' colours, as their
  // clothes)
  const filled: Img = { width: user.width, height: user.height, data: new Uint8ClampedArray(user.data) };
  const kinds = new Uint8Array(userParse.human);
  {
    const { width: w, height: h } = userParse;
    const sl = point(userParse, LEFT_SHOULDER), sr = point(userParse, RIGHT_SHOULDER), hl = point(userParse, LEFT_HIP), hr = point(userParse, RIGHT_HIP);
    if (sl && sr && hl && hr) {
      const joints = Math.hypot(sr.x - sl.x, sr.y - sl.y), most = joints * GAP_MOST;
      const hipY = Math.round((hl.y + hr.y) / 2), holes = new Uint8Array(person.length), inner = new Uint8Array(person.length);
      // (A pale hand in a pale photo is often taken for clothes: what's within a hand's reach of a wrist isn't
      // their clothes' width, nor filled as them)
      const handWrists = [point(userParse, 15), point(userParse, 16)].filter((p): p is Point => Boolean(p));
      const handReach = joints * ARM_WIDTH * HAND_REACH;
      const byHand = (x: number, y: number) => handWrists.some((p) => Math.hypot(x - p.x, y - p.y) <= handReach);
      // (Their torso: gaps between their shoulders)
      for (let y = Math.max(0, Math.round(Math.max(sl.y, sr.y))); y < Math.min(h, hipY); y++) {
        const lo = Math.max(0, Math.round(Math.min(sl.x, sr.x))), hi = Math.min(w - 1, Math.round(Math.max(sl.x, sr.x)));
        let last = -1;
        for (let x = lo; x <= hi; x++) {
          if (!person[y * w + x]) continue;
          if (last >= 0 && x - last > 1 && x - last - 1 <= most) for (let g = last + 1; g < x; g++) inner[y * w + g] = 1;
          last = x;
        }
      }
      // (Below their hips: each row as wide as they are in the rows round it, their outer edges' furthest there)
      const firsts = new Int32Array(h).fill(-1), lasts = new Int32Array(h).fill(-1);
      let lowest = -1;
      for (let y = Math.max(0, hipY); y < h; y++) {
        // (Their clothes' width, not their hands' beside them)
        // (Nor a hand's, taken for clothes: a hand's reach round each wrist)
        // (Their clothes only: not their shoes, or a bag)
        for (let x = 0; x < w; x++) if (person[y * w + x] && userParse.human[y * w + x] === CLOTHES && !byHand(x, y)) { if (firsts[y] < 0) firsts[y] = x; lasts[y] = x; }
        if (firsts[y] >= 0) lowest = y;
      }
      const near = Math.max(1, Math.round(joints * SPAN_NEAR));
      for (let y = Math.max(0, hipY); y <= lowest; y++) {
        // (Only rows with their clothes in them: below a skirt's hem, their legs apart, nothing between them)
        if (firsts[y] < 0) continue;
        let left = Infinity, right = -Infinity;
        for (let k = Math.max(hipY, y - near); k <= Math.min(lowest, y + near); k++) {
          if (firsts[k] < 0) continue;
          left = Math.min(left, firsts[k]);
          right = Math.max(right, lasts[k]);
        }
        if (!(right >= left)) continue;
        for (let x = left; x <= right; x++) if (!person[y * w + x] && !byHand(x, y)) inner[y * w + x] = 1;
      }
      // (Filled from them alone: everything of the photo that isn't them, from their shoulders down, taken away and
      // filled from what's around it)
      const from = Math.max(0, Math.round(Math.min(sl.y, sr.y)));
      for (let i = from * w; i < person.length; i++) if (!person[i]) holes[i] = 1;
      fillRows(filled, holes);
      for (let i = 0; i < person.length; i++) {
        if (!inner[i]) continue;
        person[i] = 1;
        kinds[i] = CLOTHES;
      }
    }
  }
  // (Where they go, in the garment's pixels, and the room needed round it for them)
  const mapped = { x: neckBase.x - base.x * scale, y: neckBase.y - base.y * scale };
  const padLeft = Math.max(0, Math.ceil(-(left * scale + mapped.x)) + 4);
  // (Their head sized by the garment's neck, if it has one: its top may need more room)
  const headFit = headByNeck(garment, userParse, layout);
  let headTopRow = top;
  if (headFit) {
    const mask = headMask(userParse, NECK_ALONE);
    for (let i = 0; i < mask.length; i++) if (mask[i]) { headTopRow = Math.floor(i / userParse.width); break; }
  }
  const padTop = Math.max(0, Math.ceil(-(top * scale + mapped.y)) + 8, headFit ? Math.ceil(-(headTopRow * headFit.scale + headFit.offset.y)) + 8 : 0);
  const padRight = Math.max(0, Math.ceil(right * scale + mapped.x - garment.width) + 4);
  const padBottom = Math.max(0, Math.ceil(bottom * scale + mapped.y - garment.height) + 4);
  const width = garment.width + padLeft + padRight, height = garment.height + padTop + padBottom;
  const out: Img = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
  const offset = { x: mapped.x + padLeft, y: mapped.y + padTop };
  // (Their hips' level: above it, their own clothes become skin)
  const hipLeft = point(userParse, LEFT_HIP), hipRight = point(userParse, RIGHT_HIP);
  const hips = hipLeft && hipRight ? (hipLeft.y + hipRight.y) / 2 : bottom;
  const tone = neckTone(user, userParse, head);
  const shade = clothesShading(user, userParse);
  const wristPoints = [point(userParse, 15), point(userParse, 16)].filter((p): p is Point => Boolean(p));
  const nearWrist = (x: number, y: number) => wristPoints.some((p) => Math.hypot(x - p.x, y - p.y) <= layout.joints * ARM_WIDTH * HAND_REACH);
  // (Where their clothes are made skin, only their body's shape: their torso, between their shoulders, and an
  // arm's width round their upper arms, not a loose sleeve's)
  const shoulders = [point(userParse, LEFT_SHOULDER), point(userParse, RIGHT_SHOULDER)];
  const elbows = [point(userParse, 13), point(userParse, 14)];
  const { joints } = layout;
  const armHalf = (joints * ARM_WIDTH) / 2 * BODY_ARM;
  const torsoLeft = Math.min(...shoulders.map((p) => p?.x ?? Infinity)), torsoRight = Math.max(...shoulders.map((p) => p?.x ?? -Infinity));
  const shoulderY = Math.min(...shoulders.map((p) => p?.y ?? Infinity));
  // Which of their parts the garment doesn't have of its own: only those are drawn. Each arm's upper arm and
  // forearm, unless the garment covers its middle (a sleeve, a drape); their hands; their body, in the rows the
  // garment reaches, only inside it (its neckline, a cut-out), never peeking out beside it; below its hem, all
  const wrists = [point(userParse, 15), point(userParse, 16)];
  const rowsOf = new Int32Array(garment.height * 2).fill(-1);
  let hem = -1;
  for (let y = 0; y < garment.height; y++) {
    for (let x = 0; x < garment.width; x++) {
      if (garment.data[(y * garment.width + x) * 4 + 3] < 128) continue;
      if (rowsOf[y * 2] < 0) rowsOf[y * 2] = x;
      rowsOf[y * 2 + 1] = x;
      hem = y;
    }
  }
  // (Each column's top: where the garment starts in it)
  const topOf = new Int32Array(garment.width).fill(garment.height);
  for (let x = 0; x < garment.width; x++) {
    for (let y = 0; y < garment.height; y++) if (garment.data[(y * garment.width + x) * 4 + 3] >= 128) { topOf[x] = y; break; }
  }
  // (Each column's bottom; and where its hem starts, the highest a hem's sides rise (a curved hem): below the garment
  // there, they're drawn too, not only below its lowest row)
  const bottomOf = new Int32Array(garment.width).fill(-1);
  let garmentTop = garment.height;
  for (let x = 0; x < garment.width; x++) {
    garmentTop = Math.min(garmentTop, topOf[x]);
    for (let y = garment.height - 1; y >= 0; y--) if (garment.data[(y * garment.width + x) * 4 + 3] >= 128) { bottomOf[x] = y; break; }
  }
  const hemBand = hem - (hem - garmentTop) * HEM_BAND;
  let hemRise = hem;
  for (let x = 0; x < garment.width; x++) if (bottomOf[x] >= hemBand) hemRise = Math.min(hemRise, bottomOf[x]);
  const toGarment = (p: Point) => ({ x: p.x * scale + mapped.x, y: p.y * scale + mapped.y });
  const garmentAt = (p: Point) => {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = Math.round(p.x) + dx, y = Math.round(p.y) + dy;
      if (x >= 0 && y >= 0 && x < garment.width && y < garment.height && garment.data[(y * garment.width + x) * 4 + 3] >= 128) return true;
    }
    return false;
  };
  const middleOf = (a: Point, b: Point) => toGarment({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  // (Per arm: its pieces, shoulder to elbow and elbow to wrist)
  const pieces = [0, 1].flatMap((k) => {
    const a = shoulders[k], b = elbows[k], c = wrists[k];
    const list: Array<{ a: Point; b: Point; side: number }> = [];
    if (a && b) list.push({ a, b, side: k });
    if (b && c) list.push({ a: b, b: c, side: k });
    return list;
  });
  const near = (ux: number, uy: number, a: Point, b: Point) => {
    const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((ux - a.x) * dx + (uy - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
    return Math.hypot(ux - a.x - dx * t, uy - a.y - dy * t);
  };
  const userHead = headMask(userParse, NECK_ALONE);
  // (An arm whose forearm the garment covers, or whose wrist is under it or not found: drawn out from under its
  // sleeve, hanging down, with its hand, in their skin's tone, in place of their own hand)

  // (A one-shoulder dress's bare side: its shoulder and arm drawn as with no body in the photo, never their own)
  const bareSide = (k: number) => {
    const a = shoulders[k];
    return Boolean(bare && a && (toGarment(a).x - (mapped.x + base.x * scale)) * bare.out > 0);
  };
  const painted = [0, 1].map((k) => {
    const a = shoulders[k], b = elbows[k], c = wrists[k];
    if (!a) return false;
    if (bareSide(k)) return true;
    // (Its other side's arm, under its strap and drape: drawn too, hanging, the garment over it; it shows where the
    // drape doesn't cover it)
    if (bare) return true;
    if (!b || !c) return true;
    // (Not for a wrist under the garment's body, a hand on the hip: their own arm goes there, under it)
    return garmentAt(middleOf(b, c));
  });
  /** Whether the wearer's pixel at (ux, uy), landing at (gx, gy) of the garment, is drawn */
  const drawn = (ux: number, uy: number, gx: number, gy: number) => {
    const px = Math.round(ux), py = Math.round(uy);
    if (userHead[py * userParse.width + px]) return !headFit;
    // (A hand: near a wrist)
    if (wrists.some((w, k) => w && !painted[k] && !(bare && !bareSide(k)) && Math.hypot(ux - w.x, uy - w.y) <= armHalf * HAND_REACH)) return true;
    // (An arm: near an arm's piece, out past the torso's middle)
    const outside = ux <= torsoLeft + armHalf || ux >= torsoRight - armHalf;
    if (outside) {
      let best = Infinity, side = 0;
      for (const piece of pieces) {
        const d = near(ux, uy, piece.a, piece.b);
        if (d < best) { best = d; side = piece.side; }
      }
      // (One arm a side: where one's drawn for them, none of their own. Under a sleeve too: the garment is drawn
      // over it, so it shows only where it comes out, below a flared sleeve or bent out past one)
      if (best <= armHalf * ARM_REACH) return !painted[side] && !(bare && !bareSide(side));
    }
    // (Their chest above its top edge, between their shoulders: no gap left between their neck and its neckline or
    // strap)
    const column = Math.round(gx);
    // (Not on a one-shoulder dress's bare side: its shoulder is drawn for them)
    if (ux >= torsoLeft && ux <= torsoRight && uy >= shoulderY - joints * CHEST_ABOVE
      && column >= 0 && column < garment.width && gy < topOf[column] && !(bare && (gx - neckBase.x) * bare.out > 0)) return true;
    // (The body: inside the garment's rows, or below its hem)
    const row = Math.round(gy);
    if (row > hem || row < 0) return row > hem;
    const col = Math.round(gx);
    if (row > hemRise && (col < 0 || col >= garment.width || row > bottomOf[col])) return true;
    const first = rowsOf[row * 2], last = rowsOf[row * 2 + 1];
    return first >= 0 && gx >= first && gx <= last;
  };
  const onBody = (ux: number, uy: number) => {
    // (The torso from the shoulder joints down; above them only the shoulders' rounded tops, round the joints)
    if (ux >= torsoLeft && ux <= torsoRight && uy >= shoulderY) return true;
    for (let k = 0; k < 2; k++) {
      const a = shoulders[k], b = elbows[k];
      if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((ux - a.x) * dx + (uy - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
      if (Math.hypot(ux - a.x - dx * t, uy - a.y - dy * t) <= armHalf) return true;
    }
    return false;
  };
  const x0 = Math.max(0, Math.floor(left * scale + offset.x) - 1), x1 = Math.min(width - 1, Math.ceil(right * scale + offset.x) + 1);
  const y0 = Math.max(0, Math.floor(top * scale + offset.y) - 1), y1 = Math.min(height - 1, Math.ceil(bottom * scale + offset.y) + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const ux = (x - offset.x) / scale, uy = (y - offset.y) / scale;
      const alpha = maskAt(person, userParse.width, userParse.height, ux, uy);
      if (alpha <= 0.02) continue;
      const px = Math.max(0, Math.min(userParse.width - 1, Math.round(ux))), py = Math.max(0, Math.min(userParse.height - 1, Math.round(uy)));
      const kind = kinds[py * userParse.width + px];
      // (A hand taken for clothes, within its reach of a wrist, is drawn as it is: a hand on the hip stays there)
      const covered = (kind === CLOTHES || kind === OTHER) && uy < hips && !nearWrist(ux, uy);
      if (covered && !onBody(ux, uy)) continue;
      if (!drawn(ux, uy, x - padLeft, y - padTop)) continue;
      const o = (y * width + x) * 4, light = covered ? shade[py * userParse.width + px] : 1;
      for (let c = 0; c < 3; c++) out.data[o + c] = out.data[o + c] * (1 - alpha) + (covered ? tone[c] * light : colourAt(filled, ux, uy, c)) * alpha;
    }
  }
  // (Their bare skin's colour: covered, their face's)
  const bareSkin = bareSkinTone(user, userParse) ?? tone;
  // (Where arms are drawn for them, for the garment's sleeves over them)
  const armMask: Img = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  // (As wide as their own arms: their upper arm's bare skin across it, when that's wider (an arm against their side
  // is measured short across to the background))
  const own = armWidths(userParse), skinAcross = armThicknesses(userParse);
  const upper = own ? Math.max(own.upper, skinAcross?.upper ?? skinAcross?.fore ?? 0) : skinAcross?.upper ?? skinAcross?.fore ?? null;
  // (Their forearm too: as thick as theirs is, down to near their wrist)
  const fore = skinAcross?.fore && upper ? Math.min(upper, skinAcross.fore) : null;
  const measured = upper ? {
    upper: upper * scale,
    wrist: Math.max(own ? own.wrist : 0, upper * WRIST_WIDTH, fore ? fore * WRIST_PER_FORE : 0) * scale,
    fore: fore ? fore * scale : undefined,
  } : null;
  const drawArm = (k: number) => {
    const a = shoulders[k];
    if (!painted[k] || !a) return;
    // (Hanging from their shoulder joint, out to its side)
    const at = toGarment(a), side = Math.sign(at.x - (mapped.x + base.x * scale)) || (k ? 1 : -1);
    const half = measured ? measured.upper / 2 : (joints * scale * ARM_WIDTH) / 2;
    // (Its rounded top at the shoulder joint, under the garment's shoulder, not above it)
    // (On a one-shoulder dress, as its bare arm is: in their bare skin's colour)
    paintArm(out, { x: at.x + padLeft + side * half, y: at.y + padTop }, side, joints * scale, bare ? bareSkin : handTone(user, userParse, k) ?? tone,
      bare ? null : armSkin(user, userParse, side, joints), true, measured);
    paintArm(armMask, { x: at.x + padLeft + side * half, y: at.y + padTop }, side, joints * scale, [255, 255, 255], null, false, measured);
  };
  for (let k = 0; k < 2; k++) if (!bareSide(k)) drawArm(k);
  if (bare) {
    // (Its bare shoulder and arm the wearer's: their bare skin's colour, their shoulders' slope, their arms' width)
    // (In one colour with its arm: not their photo's own skin there, which isn't where their shoulder is)
    // (Their neck as long as theirs: their shoulders' top where theirs is below their head, as their head's placed)
    const topAt = neckSideTop(userParse);
    const neckTop = topAt === null ? null : headFit ? headFit.offset.y + topAt * headFit.scale : topAt * scale + offset.y - padTop;
    paintShoulders(out, garment, layout, padLeft, padTop, () => bareSkin, true, shoulderSlopeOf(userParse), neckTop);
    paintArm(out, { x: bare.shoulder.x + padLeft, y: bare.shoulder.y + padTop }, bare.out, joints * scale, bareSkin, null, true, measured);
  }
  // (Between their neck's bottom and the garment's top edge, under it, nothing of them drawn (their neck covered in
  // their photo, a high collar): their skin, so no gap shows; only a short gap, across their neck)
  let neckSpot: { left: number; right: number; bottom: number; below: number } | null = null;
  {
    const hs = headFit ? headFit.scale : scale, hx = headFit ? headFit.offset.x + padLeft : offset.x, hy = headFit ? headFit.offset.y + padTop : offset.y;
    const most = joints * scale * NECK_GAP_MOST, uw = userParse.width;
    const lows = new Int32Array(uw).fill(-1);
    for (let ux = 0; ux < uw; ux++) for (let uy = userParse.height - 1; uy >= 0 && lows[ux] < 0; uy--) if (userHead[uy * uw + ux]) lows[ux] = uy;
    // (Only their neck's columns: those going down nearly as far as its lowest; not their cheeks' beside it)
    let lowest = -1;
    for (const low of lows) lowest = Math.max(lowest, low);
    const neckLeast = lowest - joints * NECK_COLUMNS;
    let neckLeft = Infinity, neckRight = -Infinity, neckBottom = -Infinity;
    for (let ux = 0; ux < uw; ux++) {
      const low = lows[ux];
      if (low < 0 || low < neckLeast) continue;
      neckLeft = Math.min(neckLeft, ux * hs + hx); neckRight = Math.max(neckRight, (ux + 1) * hs + hx); neckBottom = Math.max(neckBottom, (low + 1) * hs + hy);
      const from = Math.round((low + 1) * hs + hy);
      for (let x = Math.floor(ux * hs + hx); x < Math.ceil((ux + 1) * hs + hx); x++) {
        const gx = x - padLeft;
        if (x < 0 || x >= width || gx < 0 || gx >= garment.width || topOf[gx] >= garment.height) continue;
        const to = topOf[gx] + padTop + 2;
        if (to - from > most) continue;
        for (let y = Math.max(0, from - 1); y <= Math.min(height - 1, to); y++) {
          const o = (y * width + x) * 4;
          if (out.data[o] === 255 && out.data[o + 1] === 255 && out.data[o + 2] === 255) for (let c = 0; c < 3; c++) out.data[o + c] = bareSkin[c];
        }
      }
    }
    if (neckRight > neckLeft) {
      // (Down to the garment's top beside their neck: the lowest of it there)
      let below = neckBottom;
      for (let x = Math.floor(neckLeft - joints * scale * SEAM_AROUND); x <= Math.ceil(neckRight + joints * scale * SEAM_AROUND); x++) {
        const gx = x - padLeft;
        if (gx >= 0 && gx < garment.width && topOf[gx] < garment.height && topOf[gx] + padTop - neckBottom <= most) below = Math.max(below, topOf[gx] + padTop);
      }
      neckSpot = { left: neckLeft, right: neckRight, bottom: neckBottom, below };
    }
  }
  // (Their head on the garment's neck)
  if (headFit) pasteHead(out, user, userParse, userHead, headFit.scale, { x: headFit.offset.x + padLeft, y: headFit.offset.y + padTop }, () => true);
  // The garment over them; its sleeves (and a drape) stretched across the arms drawn under them
  const worn = stretchSleeves(garment, armMask, padLeft, padTop, neckBase.x, joints * scale * SLEEVE_STRETCH_EASE);
  for (let y = 0; y < worn.height; y++) {
    for (let x = 0; x < worn.width; x++) {
      const g = (y * worn.width + x) * 4, o = ((y + padTop) * width + x + padLeft) * 4, a = worn.data[g + 3] / 255;
      for (let c = 0; c < 3; c++) out.data[o + c] = out.data[o + c] * (1 - a) + worn.data[g + c] * a;
    }
  }
  // (Round their neck, down to the garment's top: a blank pixel with them or the garment close on both sides of it,
  // across or up and down, a seam left between what's drawn, filled with their skin)
  if (neckSpot) {
    const reach = Math.max(2, Math.round(joints * scale * SEAM_REACH)), pad = joints * scale * SEAM_AROUND;
    const blank = (x: number, y: number) => {
      const o = (y * width + x) * 4;
      return out.data[o] === 255 && out.data[o + 1] === 255 && out.data[o + 2] === 255;
    };
    const fills: number[] = [];
    const x0 = Math.max(0, Math.floor(neckSpot.left - pad)), x1 = Math.min(width - 1, Math.ceil(neckSpot.right + pad));
    const y0 = Math.max(0, Math.floor(neckSpot.bottom - pad)), y1 = Math.min(height - 1, Math.ceil(neckSpot.below + 2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!blank(x, y)) continue;
      const hit = (dx: number, dy: number) => { for (let d = 1; d <= reach; d++) { const nx = x + dx * d, ny = y + dy * d; if (nx < 0 || ny < 0 || nx >= width || ny >= height) return false; if (!blank(nx, ny)) return true; } return false; };
      if ((hit(-1, 0) && hit(1, 0)) || (hit(0, -1) && hit(0, 1))) fills.push(y * width + x);
    }
    for (const i of fills) for (let c = 0; c < 3; c++) out.data[i * 4 + c] = bareSkin[c];
  }
  return out;
}

/**
 * The garment on its own (no one wearing it), on white, with the wearer's head above its neckline: their neck
 * going into it, sized to its shoulders. garment: its cut-out (transparent around it). Null when the wearer's
 * face or the garment isn't found.
 */
/** The wearer's shoulders, under a garment on its own: from their neck sloping down to the garment's corners (bare
 * where it doesn't cover them, a one-shoulder dress's other shoulder); in an image with the garment at (left, above)
 * in it, in the skin given for each of its pixels */
function paintShoulders(out: Img, garment: Img, layout: NonNullable<ReturnType<typeof garmentLayout>>, left: number, above: number,
  skinAt: (x: number, y: number) => number[], bareOnly = false, slope: number | null = null, neckTop: number | null = null) {
  const { corners, bare, scale, joints, faceWidth, shoulderSpan, neckBase } = layout;
  const width = garment.width;
  if (corners) {
    const neckHalf = faceWidth * NECK_HALF * scale, rise = shoulderSpan * SHOULDER_RISE;
    // (A bare shoulder slopes down from the neck; its end rounded as wide as its arm)
    const armHalf = (joints * scale * ARM_WIDTH) / 2;
    // (A bare shoulder's top at the neck: where the wearer's is, their neck as long as theirs; else the usual)
    const bareTop = neckTop ?? neckBase.y - rise;
    // (The wearer's own slope, when it's known: from their neck's side out to the shoulder's end)
    if (bare) bare.shoulder.y = slope !== null
      ? bareTop + slope * Math.max(0, Math.abs(bare.shoulder.x - neckBase.x) - neckHalf)
      : Math.max(bare.shoulder.y, bareTop + shoulderSpan * BARE_SLOPE);
    // (Only down to the shoulders: lower, the garment covers the body, or a hole in it isn't the body showing)
    const depth = shoulderSpan * SHOULDER_DEPTH;
    for (let x = Math.max(-left, Math.floor(corners.left.x)); x <= Math.min(out.width - left - 1, Math.ceil(corners.right.x)); x++) {
      const d = x - neckBase.x, corner = d < 0 ? corners.left : corners.right, reach = Math.abs(corner.x - neckBase.x);
      // (Only the bare one, if asked: the other is theirs)
      if (bareOnly && (!bare || d * bare.out <= 0)) continue;
      // (The shoulder's top: at the neck a little above the shoulder line, curving down to the corner, rounded off
      // at the very end)
      const t = Math.max(0, Math.min(1, (Math.abs(d) - neckHalf) / Math.max(1, reach - neckHalf)));
      const from = bare && d * bare.out > 0 ? bareTop : neckBase.y - rise;
      let topY = from + (corner.y - from) * Math.sqrt(t);
      const round = bare && corner === bare.shoulder ? armHalf : rise;
      const end = Math.abs(d) - (reach - round);
      if (end > 0) topY += round - Math.sqrt(Math.max(0, round * round - end * end));
      // (Past the garment's side on a bare shoulder, only the shoulder's top: the arm is drawn below it)
      const beyond = bare !== null && (x - bare.edge) * bare.out > 0;
      // (Elsewhere only down to just under the garment's top edge there: below, the garment covers it, or a gap
      // under a sleeve isn't the shoulder)
      // (On a one-shoulder dress's bare side, all the way down to its neckline: their bare chest above it)
      const bareChest = bare !== null && d * bare.out > 0 && !beyond;
      const reachDown = bareChest ? shoulderSpan * BARE_CHEST_MOST : depth;
      let edgeTop = topY;
      while (x >= 0 && x < width && edgeTop >= 0 && edgeTop < garment.height && garment.data[(Math.round(edgeTop) * width + x) * 4 + 3] < 128 && edgeTop < topY + reachDown) edgeTop++;
      const lowest = beyond ? topY + joints * scale * ARM_WIDTH : Math.min(topY + reachDown, edgeTop + shoulderSpan * 0.03);
      for (let y = Math.max(-above, Math.floor(topY)); y <= Math.min(out.height - above - 1, lowest); y++) {
        const alpha = Math.max(0, Math.min(1, y - topY + 0.5));
        const o = ((y + above) * out.width + x + left) * 4, skin = skinAt(x + left, y + above);
        for (let c = 0; c < 3; c++) out.data[o + c] = out.data[o + c] * (1 - alpha) + skin[c] * alpha;
      }
    }
  }
}

/** The wearer's bust, waist and hips in their photo: for each, the row (in the photo's pixels) and the width across
 * their body there. Measured out from their middle to the background, their arms and hands stepped over (bare skin
 * near their arms' lines, or out past their clothes); a side with an arm across it, in front of them, not trusted:
 * the other side's, twice. Rows near one that can't be measured are skipped. Null without their shoulders and hips. */
export function bodyMeasurements(parse: Parse): { bust: { y: number; width: number } | null; waist: { y: number; width: number } | null; hips: { y: number; width: number } | null } | null {
  const body = bodyWidths(parse);
  if (!body) return null;
  const { top, span, widthAt, joints } = body;
  // (Rows near one that can't be measured (an arm across them) not trusted either: the arm's edge)
  const near = Math.max(1, Math.round(joints * UNSURE_NEAR));
  const sure = (y: number, clear: boolean) => {
    for (let k = y - near; k <= y + near; k++) if (widthAt(k, clear) === null) return null;
    return widthAt(y, clear);
  };
  const pick = (from: number, to: number, widest: boolean, least = 0) => {
    let best: { y: number; width: number } | null = null;
    for (let y = Math.round(top.y + span * from); y <= Math.round(top.y + span * to); y++) {
      // (The waist only where no arm touches it: an arm beside it or across it makes it look narrower)
      const width = sure(y, !widest);
      if (width === null || width < least) continue;
      if (!best || (widest ? width > best.width : width < best.width)) best = { y, width };
    }
    return best;
  };
  // (A waist far narrower than the bust is an arm across it, mismeasured)
  const bust = pick(BUST_FROM, BUST_TO, true);
  return { bust, waist: pick(WAIST_FROM, WAIST_TO, false, bust ? bust.width * WAIST_LEAST : 0), hips: pick(HIPS_FROM, HIPS_TO, true) };
}

/** The wearer's width across their body at any row of their photo (null where their middle isn't them: between
 * their legs, below their feet), measured as for bodyMeasurements; with their shoulders' and hips' middles */
function bodyWidths(parse: Parse) {
  const sl = point(parse, LEFT_SHOULDER), sr = point(parse, RIGHT_SHOULDER), hl = point(parse, LEFT_HIP), hr = point(parse, RIGHT_HIP);
  if (!sl || !sr || !hl || !hr) return null;
  const { width: w, height: h, human } = parse;
  const top = { x: (sl.x + sr.x) / 2, y: (sl.y + sr.y) / 2 }, low = { x: (hl.x + hr.x) / 2, y: (hl.y + hr.y) / 2 };
  const span = low.y - top.y;
  if (span <= 4) return null;
  const joints = Math.hypot(sr.x - sl.x, sr.y - sl.y);
  const own = armWidths(parse);
  const armHalf = (own ? own.upper : joints * ARM_WIDTH) / 2;
  // (Their arms: shoulder to elbow, elbow to wrist)
  const arms: [Point, Point][] = [];
  for (const [a, b, c] of [[LEFT_SHOULDER, 13, 15], [RIGHT_SHOULDER, 14, 16]]) {
    const pa = point(parse, a), pb = point(parse, b), pc = point(parse, c);
    if (pa && pb) arms.push([pa, pb]);
    if (pb && pc) {
      arms.push([pb, pc]);
      // (The hand, on past the wrist)
      arms.push([pc, { x: pc.x + (pc.x - pb.x) * HAND_LENGTH, y: pc.y + (pc.y - pb.y) * HAND_LENGTH }]);
    }
  }
  const wrists = [point(parse, 15), point(parse, 16)].filter((p): p is Point => Boolean(p));
  // (Bare skin near their arm's line: their arm's, not their body's. Clothes never: a garment's side beside a
  // hanging arm is its body)
  const onArm = (x: number, y: number) => {
    if (human[y * w + x] !== BODY_SKIN) return false;
    const reach = armHalf * ARM_SKIN_REACH;
    if (wrists.some((p) => Math.hypot(x - p.x, y - p.y) <= joints * ARM_WIDTH * HAND_REACH)) return true;
    return arms.some(([a, b]) => {
      const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
      return Math.hypot(x - a.x - dx * t, y - a.y - dy * t) <= reach;
    });
  };
  // (clear: only where no arm or hand touches them, either side)
  const widthAt = (y: number, clear = false) => {
    const t = (y - top.y) / span, middle = Math.round(top.x + (low.x - top.x) * Math.max(0, Math.min(1, t)));
    if (y < 0 || y >= h || middle < 0 || middle >= w) return null;
    // (Out from the middle over them, to the background: their arms and hands, in front of them or beside them,
    // stepped over, not counted; their edge the last of them that isn't arm)
    // (A side with their arm across it, in front of them, isn't measured: who knows what's under it)
    // (Bare skin out past their clothes, on a side: their arm or hand beside them too)
    if (!human[y * w + middle]) return null;
    const side = (step: number) => {
      let edge = 0, crossed = false, onIt = false, clothed = false;
      for (let d = 1, x = middle + step; x >= 0 && x < w; d++, x += step) {
        const kind = human[y * w + x];
        if (!kind) break;
        if (onArm(x, y) || (clothed && kind === BODY_SKIN)) { onIt = true; continue; }
        if (onIt) crossed = true;
        if (kind === CLOTHES) clothed = true;
        edge = d;
      }
      if (clear && onIt) return -1;
      return crossed || onArm(middle, y) ? 0 : edge;
    };
    // (Both sides seen: across them; one hidden: the other, twice)
    const left = side(-1), right = side(1);
    if (left < 0 || right < 0) return null;
    if (left > 0 && right > 0) return left + right + 1;
    const half = Math.max(left, right);
    return half > 0 ? 2 * half + 1 : null;
  };
  return { top, low, span, joints, widthAt, middleOf: (y: number) => Math.round(top.x + (low.x - top.x) * Math.max(0, Math.min(1, (y - top.y) / span))) };
}

/**
 * The garment fitted to the wearer's body: its own body made as wide as theirs at their bust, waist and hips (in
 * its pixels, as they'll be drawn on it), its shoulders as they are, blending between; below their hips, as
 * much wider or narrower as at the hips, so a skirt keeps its flare. Each row's garment, from its middle out to
 * its edges, is stretched or squeezed, and what's beyond its edges (a sleeve) moved with them. On a wider image,
 * with room either side. Null when they or it can't be measured.
 */
function fitToBody(garment: Img, userParse: Parse, layout: NonNullable<ReturnType<typeof garmentLayout>>): Img | null {
  const measuredSizes = bodyMeasurements(userParse);
  if (!measuredSizes) return null;
  const sizes = { ...measuredSizes };
  // (Arms against their sides hide their body's edges: at the least, their outline less their two arms; and a waist
  // or hips their hands or arms keep from being measured, their outline there less their arms beside it)
  {
    const arms = armWidths(userParse), ls = point(userParse, LEFT_SHOULDER), rs = point(userParse, RIGHT_SHOULDER), lh = point(userParse, LEFT_HIP), rh = point(userParse, RIGHT_HIP);
    if (ls && rs && lh && rh) {
      const top = (ls.y + rs.y) / 2, span = (lh.y + rh.y) / 2 - top;
      const wrists = [point(userParse, 15), point(userParse, 16)];
      const beside = (y: number) => {
        // (An arm beside them at a row: its wrist below the row, out past their hips' joints)
        let n = 0;
        for (const wr of wrists) if (wr && wr.y > y && (wr.x < Math.min(lh.x, rh.x) || wr.x > Math.max(lh.x, rh.x))) n++;
        return n;
      };
      // (Only where their arms are against their body: no background between them, across the row)
      const pressed = (y: number) => {
        const row = Math.round(y) * userParse.width, gapMost = Math.max(2, joints * ARM_GAP);
        let first = -1, last = -1;
        for (let x = 0; x < userParse.width; x++) if (userParse.human[row + x]) { if (first < 0) first = x; last = x; }
        if (first < 0) return false;
        let gap = 0;
        for (let x = first; x <= last; x++) {
          gap = userParse.human[row + x] ? 0 : gap + 1;
          if (gap > gapMost) return false;
        }
        return true;
      };
      const joints = Math.hypot(rs.x - ls.x, rs.y - ls.y);
      const less = (y: number, armWidth: number) => {
        if (y < 0 || y >= userParse.height || !pressed(y)) return null;
        const across = outline(userParse, Math.round(y));
        return across === null ? null : across - beside(y) * armWidth;
      };
      // (Their bust too, when their arms hid their waist or hips: arms held against them, their bust's edges under them)
      if (sizes.bust && arms && (!measuredSizes.waist || !measuredSizes.hips)) {
        const fuller = less(sizes.bust.y, arms.upper);
        if (fuller !== null && fuller > sizes.bust.width) sizes.bust = { y: sizes.bust.y, width: fuller };
      }
      for (const [key, t, armWidth] of [["waist", (WAIST_FROM + WAIST_TO) / 2, arms ? arms.upper : 0], ["hips", 1, arms ? arms.wrist : 0]] as const) {
        if (sizes[key]) continue;
        const y = top + span * t, width = less(y, armWidth);
        if (width !== null && width > 2) sizes[key] = { y: Math.round(y), width };
      }
    }
  }
  const { scale, base, neckBase, shoulderSpan } = layout;
  const mapped = { x: neckBase.x - base.x * scale, y: neckBase.y - base.y * scale };
  const solid = (x: number, y: number) => garment.data[(y * garment.width + x) * 4 + 3] >= 128;
  const middle = Math.round(neckBase.x);
  // (The garment's body across a row: out from its middle, either way, to where it ends)
  const runAt = (y: number) => {
    if (y < 0 || y >= garment.height || middle < 0 || middle >= garment.width || !solid(middle, y)) return null;
    let left = middle, right = middle;
    while (left > 0 && solid(left - 1, y)) left--;
    while (right < garment.width - 1 && solid(right + 1, y)) right++;
    return { left, right };
  };
  // (Each measure: where it is in the garment, and how much wider or narrower the garment's body is to be there)
  const stops: { y: number; f: number }[] = [];
  const shoulders = point(userParse, LEFT_SHOULDER), other = point(userParse, RIGHT_SHOULDER);
  if (!shoulders || !other) return null;
  stops.push({ y: ((shoulders.y + other.y) / 2) * scale + mapped.y, f: 1 });
  for (const [name, size] of [["bust", sizes.bust], ["waist", sizes.waist], ["hips", sizes.hips]] as const) {
    if (!size) continue;
    const gy = Math.round(size.y * scale + mapped.y), run = runAt(gy);
    if (!run) continue;
    const own = run.right - run.left + 1;
    // (At the bust, a garment wider than its shoulders there has its sleeves in it: not its body)
    if (name === "bust" && own > shoulderSpan * BUST_PAST_SHOULDERS) continue;
    stops.push({ y: gy, f: Math.max(FIT_LEAST, Math.min(FIT_MOST, (size.width * scale) / own)) });
  }
  if (stops.length < 2) return null;
  stops.sort((a, b) => a.y - b.y);
  // (Each row's stretch: between the measures, blended; above the shoulders, none; below the last, as at it)
  const stretch = (y: number) => {
    if (y <= stops[0].y) return 1;
    for (let k = 1; k < stops.length; k++) {
      if (y <= stops[k].y) {
        const t = (y - stops[k - 1].y) / Math.max(1, stops[k].y - stops[k - 1].y);
        return stops[k - 1].f + (stops[k].f - stops[k - 1].f) * t;
      }
    }
    return stops[stops.length - 1].f;
  };
  // (Each row's stretch, blended between the measures; below the hips, as at the hips: a flare stays a flare,
  // in proportion)
  const rows = new Float64Array(garment.height);
  for (let y = 0; y < garment.height; y++) rows[y] = stretch(y);
  const most = Math.max(...Array.from(rows));
  const pad = Math.max(0, Math.ceil((garment.width / 2) * (most - 1))) + 2;
  const width = garment.width + pad * 2;
  const out: Img = { width, height: garment.height, data: new Uint8ClampedArray(width * garment.height * 4) };
  // (Its body's edges either side, smoothed down it: a sleeve joined to it in some rows and not the next doesn't
  // make its edge jump, and the rows break into blocks. The narrowest round each row, then evened out)
  const near = Math.max(2, Math.round(shoulderSpan * EDGE_SMOOTH));
  const halves = [new Float64Array(garment.height).fill(NaN), new Float64Array(garment.height).fill(NaN)];
  for (let y = 0; y < garment.height; y++) {
    const run = runAt(y);
    if (run) { halves[0][y] = middle - run.left; halves[1][y] = run.right - middle; }
  }
  const smooth = (raw: Float64Array) => {
    const least = raw.map((_, y) => {
      if (Number.isNaN(raw[y])) return NaN;
      let m = Infinity;
      for (let k = Math.max(0, y - near); k <= Math.min(raw.length - 1, y + near); k++) if (!Number.isNaN(raw[k])) m = Math.min(m, raw[k]);
      return m;
    });
    return least.map((_, y) => {
      if (Number.isNaN(least[y])) return NaN;
      let sum = 0, n = 0;
      for (let k = Math.max(0, y - near); k <= Math.min(least.length - 1, y + near); k++) if (!Number.isNaN(least[k])) { sum += least[k]; n++; }
      return sum / n;
    });
  };
  const edges = halves.map(smooth);
  for (let y = 0; y < garment.height; y++) {
    const f = rows[y];
    const run = Number.isNaN(edges[0][y]) ? null : { left: middle - edges[0][y], right: middle + edges[1][y] };
    const row = y * garment.width;
    for (let x = 0; x < width; x++) {
      // (Where in the garment this pixel comes from)
      const gx = x - pad;
      let from: number;
      if (!run || f === 1) from = gx;
      else {
        const left = middle + (run.left - middle) * f, right = middle + (run.right - middle) * f;
        if (gx < left) from = gx - (left - run.left);
        else if (gx > right) from = gx - (right - run.right);
        else from = middle + (gx - middle) / f;
      }
      if (from < 0 || from > garment.width - 1) continue;
      const x0 = Math.floor(from), x1 = Math.min(garment.width - 1, x0 + 1), t = from - x0;
      const o = (y * width + x) * 4, a = (row + x0) * 4, b = (row + x1) * 4;
      for (let c = 0; c < 4; c++) out.data[o + c] = garment.data[a + c] * (1 - t) + garment.data[b + c] * t;
    }
  }
  return out;
}

export function headOnGarment(shopGarment: Img, user: Img, userParse: Parse, size = 1, nudge?: Nudge): Img | null {
  // (Only the garment: white round it that isn't its own counts for nothing)
  const garment = withoutWhiteRound(shopGarment);
  const layout = garmentLayout(garment, userParse, size, nudge);
  if (!layout) return null;
  const { at, bare, scale, joints, base, neckBase, head, headTop } = layout;
  // A photo of the wearer that shows their body: all of them under the garment
  if (point(userParse, LEFT_HIP) && point(userParse, RIGHT_HIP) && point(userParse, LEFT_SHOULDER) && point(userParse, RIGHT_SHOULDER)) {
    // (The garment made their size at the bust, waist and hips first, then placed again on its new shape)
    const fitted = fitToBody(garment, userParse, layout);
    const fittedLayout = fitted ? garmentLayout(fitted, userParse, size, nudge) : null;
    return fitted && fittedLayout ? bodyOnGarment(fitted, user, userParse, fittedLayout) : bodyOnGarment(garment, user, userParse, layout);
  }
  const headFit = headByNeck(garment, userParse, layout);
  const above = Math.max(0, Math.ceil((base.y - headTop) * scale - neckBase.y) + 8, headFit ? Math.ceil(-(headTop * headFit.scale + headFit.offset.y)) + 8 : 0);
  const width = garment.width, height = garment.height + above;
  const out: Img = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
  const offset = { x: neckBase.x - base.x * scale, y: neckBase.y + above - base.y * scale };
  // What the garment's torso shows of the body (its neck opening, cut-outs, gaps), below the neck: the wearer's
  // skin, in their neck's tone (their body is under their clothes in their photo)
  const tone = neckTone(user, userParse, head);
  // (The wearer's own skin there, in their photo, through the head's mapping, if their photo shows it bare)
  const ownSkin = (x: number, y: number) => skinIn(user, userParse, (x - offset.x) / scale, (y - offset.y) / scale);
  paintShoulders(out, garment, layout, 0, above, (x, y) => ownSkin(x, y) ?? tone);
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
  if (bare) {
    const own = armWidths(userParse);
    paintArm(out, { x: bare.shoulder.x, y: bare.shoulder.y + above }, bare.out, joints * scale, tone, armSkin(user, userParse, bare.out, joints), false,
      own ? { upper: own.upper * scale, wrist: own.wrist * scale } : null);
  }
  // The head over it, the garment over both: the neck goes into the garment
  // (Sized by the garment's neck, if it has one)
  if (headFit) pasteHead(out, user, userParse, head, headFit.scale, { x: headFit.offset.x, y: headFit.offset.y + above }, () => true);
  else pasteHead(out, user, userParse, head, scale, offset, () => true);
  for (let y = 0; y < garment.height; y++) {
    for (let x = 0; x < width; x++) {
      const g = (y * width + x) * 4, o = ((y + above) * width + x) * 4, a = garment.data[g + 3] / 255;
      for (let c = 0; c < 3; c++) out.data[o + c] = out.data[o + c] * (1 - a) + garment.data[g + c] * a;
    }
  }
  return out;
}
