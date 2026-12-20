/**
 * Heights down a body, in body terms rather than pixels: 0 at the shoulders, 1 at the hips, 2 at the knees, 3 at
 * the ankles, in between along each stretch (further out beyond either end). A garment's hem on the person it was
 * photographed on, put this way, goes to the same place on the wearer, whatever their build or height: a top that
 * ends just below the model's hips ends just below the wearer's, a midi dress at mid-calf stays at mid-calf.
 */

/** Where a body's levels are, as heights (any unit, down the photo); knees and ankles when they're seen */
export type BodyLevels = { shoulders: number; hips: number; knees?: number | null; ankles?: number | null };

/** The hips to the knees, and the knees to the ankles, as shares of the shoulders to the hips (a typical adult's
 * build), for levels out of the photo */
const THIGH_PER_TORSO = 0.9;
const SHIN_PER_TORSO = 0.9;

/** The four levels, those out of the photo estimated from the ones in it; null without a torso */
function allLevels({ shoulders, hips, knees, ankles }: BodyLevels): [number, number, number, number] | null {
  const torso = hips - shoulders;
  if (!(torso > 0)) return null;
  const kneeY = knees != null && knees > hips ? knees : hips + torso * THIGH_PER_TORSO;
  const ankleY = ankles != null && ankles > kneeY ? ankles : kneeY + torso * SHIN_PER_TORSO;
  return [shoulders, hips, kneeY, ankleY];
}

/** A height down the photo as a place on the body (see above); null without a torso */
export function bodyPosition(y: number, body: BodyLevels): number | null {
  const levels = allLevels(body);
  if (!levels) return null;
  if (y <= levels[1]) return (y - levels[0]) / (levels[1] - levels[0]);
  if (y <= levels[2]) return 1 + (y - levels[1]) / (levels[2] - levels[1]);
  return 2 + (y - levels[2]) / (levels[3] - levels[2]);
}

/** A place on the body (see above) as a height down the photo; null without a torso */
export function heightOnBody(position: number, body: BodyLevels): number | null {
  const levels = allLevels(body);
  if (!levels) return null;
  const segment = Math.max(0, Math.min(2, Math.floor(position)));
  return levels[segment] + (position - segment) * (levels[segment + 1] - levels[segment]);
}

/** A length down from the shoulders, in torsos (shoulders to hips), as a place on a typical build's body */
export function placeOfLength(torsos: number): number | null {
  return bodyPosition(torsos, { shoulders: 0, hips: 1 });
}
