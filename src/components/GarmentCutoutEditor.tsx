"use client";
import { useEffect, useRef, useState } from "react";
import { loadImage } from "../tryon/garmentAsset";

const button = "min-h-11 rounded border border-stone-500 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2";
type Layers = { original: HTMLCanvasElement; matte: HTMLCanvasElement; history: Uint8Array[] };

/** Alpha correction is independent of region labels and always samples ORIGINAL garment color. */
export default function GarmentCutoutEditor({ source, initial, onApply, onClose }: {
  source: string; initial: string | null; onApply(mask: string): void; onClose(): void;
}) {
  const panel = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), layers = useRef<Layers | null>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [ready, setReady] = useState(false), [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"remove" | "restore">("remove"), [radius, setRadius] = useState(2);
  const [x, setX] = useState(.5), [y, setY] = useState(.5), [undos, setUndos] = useState(0);
  const redraw = () => {
    const data = layers.current, target = canvas.current, ctx = target?.getContext("2d");
    if (!data || !target || !ctx) return;
    ctx.clearRect(0, 0, target.width, target.height); ctx.drawImage(data.original, 0, 0);
    ctx.globalCompositeOperation = "destination-in"; ctx.drawImage(data.matte, 0, 0); ctx.globalCompositeOperation = "source-over";
  };
  useEffect(() => {
    const controller = new AbortController(), previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    void (async () => {
      const original = await loadImage(source, controller.signal), seed = initial ? await loadImage(initial, controller.signal) : original;
      if (controller.signal.aborted) return;
      const scale = Math.min(1, 4096 / Math.max(original.naturalWidth, original.naturalHeight));
      const width = Math.round(original.naturalWidth * scale), height = Math.round(original.naturalHeight * scale);
      const color = document.createElement("canvas"), matte = document.createElement("canvas");
      color.width = matte.width = width; color.height = matte.height = height;
      const cc = color.getContext("2d"), mc = matte.getContext("2d", { willReadFrequently: true });
      if (!cc || !mc || !canvas.current) throw new Error("A canvas is required for cutout editing.");
      cc.drawImage(original, 0, 0, width, height); mc.drawImage(seed, 0, 0, width, height);
      mc.globalCompositeOperation = "source-in"; mc.fillStyle = "white"; mc.fillRect(0, 0, width, height); mc.globalCompositeOperation = "source-over";
      canvas.current.width = width; canvas.current.height = height;
      layers.current = { original: color, matte, history: [] }; redraw(); setReady(true);
    })().catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load the cutout."); });
    return () => { controller.abort(); layers.current = null; previous?.focus(); };
  }, [source, initial]);
  const remember = () => {
    const data = layers.current, ctx = data?.matte.getContext("2d"); if (!data || !ctx) return;
    const pixels = ctx.getImageData(0, 0, data.matte.width, data.matte.height).data, alpha = new Uint8Array(pixels.length / 4);
    for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
    data.history.push(alpha);
    while (data.history.length > Math.min(12, Math.max(1, Math.floor(64_000_000 / alpha.length)))) data.history.shift();
    setUndos(data.history.length);
  };
  const stroke = (a: { x: number; y: number }, b = a) => {
    const data = layers.current, ctx = data?.matte.getContext("2d"); if (!data || !ctx) return;
    ctx.globalCompositeOperation = mode === "remove" ? "destination-out" : "source-over";
    ctx.strokeStyle = ctx.fillStyle = "white"; ctx.lineCap = "round";
    const r = radius / 100 * Math.min(data.matte.width, data.matte.height); ctx.lineWidth = r * 2;
    ctx.beginPath(); ctx.moveTo(a.x * data.matte.width, a.y * data.matte.height); ctx.lineTo(b.x * data.matte.width, b.y * data.matte.height); ctx.stroke();
    ctx.beginPath(); ctx.arc(b.x * data.matte.width, b.y * data.matte.height, r, 0, Math.PI * 2); ctx.fill(); ctx.globalCompositeOperation = "source-over"; redraw();
  };
  const undo = () => {
    const data = layers.current, alpha = data?.history.pop(), ctx = data?.matte.getContext("2d"); if (!data || !alpha || !ctx) return;
    const pixels = ctx.createImageData(data.matte.width, data.matte.height);
    for (let i = 0; i < alpha.length; i++) { pixels.data[i * 4] = pixels.data[i * 4 + 1] = pixels.data[i * 4 + 2] = 255; pixels.data[i * 4 + 3] = alpha[i]; }
    ctx.putImageData(pixels, 0, 0); setUndos(data.history.length); redraw();
  };
  return <div className="fixed inset-0 z-[100] overflow-auto bg-black/60 p-3">
    <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="cutout-title" tabIndex={-1} className="mx-auto max-w-4xl rounded-xl bg-white p-4 text-stone-900" onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
      if (event.key === "Tab") {
        const nodes = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)');
        if (!nodes?.length) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }}>
      <h3 id="cutout-title" className="text-xl font-semibold">Correct garment cutout</h3>
      <p className="my-2">Remove background and openings, or restore missing fabric from the original photo. Region labels stay separate. The checkerboard shows transparency; a checkerboard baked into the source photo must be removed.</p>
      <div className="my-3 flex flex-wrap items-center gap-3">
        <label>Brush action <select aria-label="Cutout brush action" className={button} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="remove">Remove background / opening</option><option value="restore">Restore original fabric</option></select></label>
        <label>Brush radius (%) <input aria-label="Cutout brush radius" className="w-20 rounded border p-2" type="number" min={.1} max={15} step={.1} value={radius} onChange={(e) => setRadius(Math.max(.1, Math.min(15, Number(e.target.value) || .1)))} /></label>
        <button type="button" className={button} disabled={!undos} onClick={undo}>Undo cutout stroke</button>
        <button type="button" className={button} disabled={!ready} onClick={() => {
          const data = layers.current, ctx = data?.matte.getContext("2d"); if (!data || !ctx) return;
          remember(); ctx.clearRect(0, 0, data.matte.width, data.matte.height); ctx.drawImage(data.original, 0, 0); redraw();
        }}>Restore whole original</button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>Keyboard brush position (0–1):</span>{(["X", "Y"] as const).map((axis) => <label key={axis}>{axis} <input aria-label={`Cutout brush ${axis}`} className="w-20 rounded border p-2" type="number" min={0} max={1} step={.01} value={axis === "X" ? x : y} onChange={(e) => (axis === "X" ? setX : setY)(Math.max(0, Math.min(1, Number(e.target.value) || 0)))} /></label>)}
        <button type="button" className={button} disabled={!ready} onClick={() => { remember(); stroke({ x, y }); }}>Apply brush at position</button>
      </div>
      {!ready && !error && <p role="status">Loading original photo and cutout…</p>}{error && <p role="alert">{error}</p>}
      <canvas ref={canvas} aria-label="Garment cutout painting canvas" className="mx-auto my-4 max-h-[60vh] max-w-full touch-none cursor-crosshair" style={{ backgroundColor: "#ddd", backgroundImage: "conic-gradient(#fff 25%, transparent 0 50%, #fff 0 75%, transparent 0)", backgroundSize: "20px 20px" }} onPointerDown={(e) => {
        if (!ready || drag.current) return;
        e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect();
        const p = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; remember(); drag.current = { id: e.pointerId, ...p }; stroke(p);
      }} onPointerMove={(e) => {
        const p = drag.current; if (!p || p.id !== e.pointerId) return; const r = e.currentTarget.getBoundingClientRect(), next = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
        stroke(p, next); drag.current = { id: e.pointerId, ...next };
      }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
      <div className="flex flex-wrap gap-3"><button type="button" className={`${button} bg-stone-900 text-white`} disabled={!ready} onClick={() => {
        const data = layers.current; if (!data) return;
        const pixels = data.matte.getContext("2d")!.getImageData(0, 0, data.matte.width, data.matte.height).data;
        if (!pixels.some((v, i) => i % 4 === 3 && v > 0)) { setError("The cutout is empty. Restore some fabric before applying."); return; }
        onApply(data.matte.toDataURL("image/png"));
      }}>Apply corrected cutout</button><button type="button" className={button} onClick={onClose}>Cancel cutout editing</button></div>
    </div>
  </div>;
}
