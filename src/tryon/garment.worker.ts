import { prepareGarment, type GarmentRequest } from "./garmentCv";
type CV = typeof import("@techstark/opencv-js");
const scope = self as unknown as { cv?: CV & { then?: (callback: (cv: CV) => void) => void }; postMessage(message: unknown, transfer?: Transferable[]): void };
let runtime: Promise<{ cv: CV }> | null = null;
async function openCv() {
  if (!runtime) runtime = (async () => {
    const url = "/static-libs/opencv/opencv.js";
    await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url);
    if (!scope.cv) throw new Error("OpenCV runtime unavailable. Run npm run sync:opencv and restart the server.");
    // Emscripten's legacy thenable resolves to itself. Wrap it to avoid Promise assimilation loops.
    return new Promise<{ cv: CV }>((resolve, reject) => {
      const accept = (cv: CV) => cv.Mat ? resolve({ cv }) : reject(new Error("OpenCV did not initialize."));
      if (scope.cv!.Mat) accept(scope.cv!);
      else if (scope.cv!.then) scope.cv!.then(accept);
      else reject(new Error("OpenCV initialization hook unavailable."));
    });
  })();
  return runtime;
}
self.onmessage = async (event: MessageEvent<GarmentRequest & { id: number }>) => {
  try {
    const { cv } = await openCv();
    const result = prepareGarment(cv, event.data);
    scope.postMessage({ id: event.data.id, result }, [result.rgba.buffer, result.parts.buffer]);
  } catch (error) {
    scope.postMessage({ id: event.data.id, error: error instanceof Error ? error.message : "Garment preparation failed." });
  }
};
