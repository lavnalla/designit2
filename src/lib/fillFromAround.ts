/**
 * Colours in the marked pixels of an image from what's around them, from the edge inward: each round, every
 * marked pixel touching unmarked ones (that are kept) takes their average colour and is then kept itself. A hole
 * filled this way has no streaks: it blends the colours on all its sides, not just a row's two ends.
 *
 * Each hole takes the colour most of the fabric round it is, and blends only colours close to it: a hole in red
 * fabric beside a gold border is filled red, not red and gold mixed to pink.
 *
 * holes: 1 for a pixel to colour in. kept(i): whether pixel i (unmarked) is part of the picture to take colour
 * from. Returns how many were coloured in (a hole touching nothing kept stays as it is).
 */
export function fillFromAround(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  holes: Uint8Array,
  kept: (i: number) => boolean,
): number {
  const hole = new Uint8Array(holes);
  const base = holeColours(data, width, height, holes, kept);
  // (A pixel's colour close enough to its hole's to be blended in)
  const close = (j: number, i: number) => {
    const c = base.colours[base.of[i]];
    if (!c) return true;
    return Math.abs(data[j * 4] - c[0]) + Math.abs(data[j * 4 + 1] - c[1]) + Math.abs(data[j * 4 + 2] - c[2]) <= CLOSE_COLOUR;
  };
  let left = 0;
  for (let i = 0; i < hole.length; i++) if (hole[i]) left++;
  const total = left;
  // (Only the pixels next to what's been coloured so far are looked at, each round)
  let edge: number[] = [];
  for (let i = 0; i < hole.length; i++) if (hole[i]) edge.push(i);
  while (left > 0 && edge.length) {
    const next: number[] = [];
    for (const i of edge) {
      if (!hole[i]) continue;
      const x = i % width, y = (i - x) / width;
      let r = 0, g = 0, b = 0, n = 0, touches = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const j = ny * width + nx;
          if (hole[j] || !kept(j)) continue;
          touches = true;
          if (!close(j, i)) continue;
          r += data[j * 4]; g += data[j * 4 + 1]; b += data[j * 4 + 2]; n++;
        }
      }
      const c = base.colours[base.of[i]];
      if (n) next.push(i, r / n, g / n, b / n);
      else if (touches && c) next.push(i, c[0], c[1], c[2]);
    }
    if (!next.length) break;
    const around = new Set<number>();
    for (let k = 0; k < next.length; k += 4) {
      const i = next[k];
      data[i * 4] = next[k + 1]; data[i * 4 + 1] = next[k + 2]; data[i * 4 + 2] = next[k + 3]; data[i * 4 + 3] = 255;
      hole[i] = 0;
      left--;
    }
    // (Their neighbours still to colour in, next round)
    for (let k = 0; k < next.length; k += 4) {
      const i = next[k], x = i % width, y = (i - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const j = ny * width + nx;
          if (hole[j]) around.add(j);
        }
      }
    }
    edge = [...around];
  }
  smoothFilled(data, width, height, holes, hole, (j, i) => kept(j) && close(j, i));
  return total - left;
}

/** How far (summed over red, green and blue) a colour is from a hole's to be blended into it */
const CLOSE_COLOUR = 90;
/** Colours are grouped in steps this wide to find the most common round a hole */
const COLOUR_STEP = 32;

/** Each hole (8-connected) and the colour most of the kept pixels touching it are: of[i], the hole pixel i's
 * number; colours[number], its colour (null when nothing kept touches it) */
function holeColours(data: Uint8ClampedArray, width: number, height: number, holes: Uint8Array, kept: (i: number) => boolean) {
  const of = new Int32Array(holes.length).fill(-1);
  const colours: ([number, number, number] | null)[] = [];
  for (let start = 0; start < holes.length; start++) {
    if (!holes[start] || of[start] >= 0) continue;
    const id = colours.length;
    const stack = [start];
    of[start] = id;
    const bins = new Map<number, [number, number, number, number]>();
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width, y = (i - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const j = ny * width + nx;
          if (holes[j]) {
            if (of[j] < 0) { of[j] = id; stack.push(j); }
          } else if (kept(j)) {
            const r = data[j * 4], g = data[j * 4 + 1], b = data[j * 4 + 2];
            const key = ((r / COLOUR_STEP) | 0) * 64 + ((g / COLOUR_STEP) | 0) * 8 + ((b / COLOUR_STEP) | 0);
            const bin = bins.get(key) ?? [0, 0, 0, 0];
            bin[0] += r; bin[1] += g; bin[2] += b; bin[3]++;
            bins.set(key, bin);
          }
        }
      }
    }
    let best: [number, number, number, number] | null = null;
    for (const bin of bins.values()) if (!best || bin[3] > best[3]) best = bin;
    colours.push(best ? [best[0] / best[3], best[1] / best[3], best[2] / best[3]] : null);
  }
  return { of, colours };
}

/** Rounds of smoothing over what was coloured in, and how far each reaches: the streaks the edge-inward
 * colouring leaves on a bigger hole blurred away */
const SMOOTHING_ROUNDS = 4;
const SMOOTHING_REACH = 2;

function smoothFilled(
  data: Uint8ClampedArray, width: number, height: number, holes: Uint8Array, unfilled: Uint8Array,
  kept: (j: number, i: number) => boolean,
) {
  const filled: number[] = [];
  for (let i = 0; i < holes.length; i++) if (holes[i] && !unfilled[i]) filled.push(i);
  if (!filled.length) return;
  const isFilled = (j: number) => holes[j] === 1 && !unfilled[j];
  const next = new Float32Array(filled.length * 3);
  for (let round = 0; round < SMOOTHING_ROUNDS; round++) {
    filled.forEach((i, n) => {
      const x = i % width, y = (i - x) / width;
      let r = 0, g = 0, b = 0, count = 0;
      for (let dy = -SMOOTHING_REACH; dy <= SMOOTHING_REACH; dy++) {
        for (let dx = -SMOOTHING_REACH; dx <= SMOOTHING_REACH; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const j = ny * width + nx;
          if (!isFilled(j) && !(holes[j] === 0 && kept(j, i))) continue;
          r += data[j * 4]; g += data[j * 4 + 1]; b += data[j * 4 + 2]; count++;
        }
      }
      next[n * 3] = r / count; next[n * 3 + 1] = g / count; next[n * 3 + 2] = b / count;
    });
    filled.forEach((i, n) => {
      data[i * 4] = next[n * 3]; data[i * 4 + 1] = next[n * 3 + 1]; data[i * 4 + 2] = next[n * 3 + 2];
    });
  }
}
