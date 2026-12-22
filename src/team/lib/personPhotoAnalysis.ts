type Parser = typeof import("./photoTryOnParsing");
type PhotoSource = {
  canvas: HTMLCanvasElement;
  person: ReturnType<Parser["parsePersonPhoto"]>;
};

// Detection, shirt cleanup, and arm occlusion all reuse the exact same pixels and inference.
const sources = new WeakMap<HTMLImageElement, Promise<PhotoSource>>();

export function getPersonPhotoSource(photo: HTMLImageElement): Promise<PhotoSource> {
  const cached = sources.get(photo);
  if (cached) return cached;
  const source = import("./photoTryOnParsing").then((parser) => {
    const canvas = parser.toParseCanvas(photo);
    const person = parser.parsePersonPhoto(canvas).catch((error) => {
      if (sources.get(photo) === source) sources.delete(photo);
      throw error;
    });
    return { canvas, person };
  }).catch((error) => {
    if (sources.get(photo) === source) sources.delete(photo);
    throw error;
  });
  sources.set(photo, source);
  return source;
}

export async function detectPersonForFit(photo: HTMLImageElement) {
  const [{ bodyFitInput }, source] = await Promise.all([
    import("./bodyFitInput"), getPersonPhotoSource(photo),
  ]);
  return bodyFitInput(await source.person);
}
