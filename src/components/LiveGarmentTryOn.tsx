"use client";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import GarmentCutoutEditor from "./GarmentCutoutEditor";
import GarmentPartPainter from "./GarmentPartPainter";
import GarmentAnchorEditor from "./GarmentAnchorEditor";
import PhotoTryOnLayer from "./PhotoTryOnLayer";
import { BodyTracker } from "../tryon/tracker";
import { GarmentMeshRenderer } from "../tryon/meshRenderer";
import { downloadJson, downloadPixels, loadImage, prepareGarmentAsset } from "../tryon/garmentAsset";
import { DEFAULT_FIT, defaultHem, readBodyJson, readGarmentProfile, type BodyFrame, type FitSettings, type GarmentKind, type GarmentProfile, type HemTarget } from "../tryon/schema";
import type { PreparedGarment } from "../tryon/garmentCv";
import { captureDisplayFrame, composeForeground, type DisplayFrame } from "../tryon/frameComposite";
import type { OcclusionMode } from "../tryon/occlusion";
import { applyNeckOpening } from "../tryon/neck";

type Source = "webcam" | "photo" | "video";
type Asset = { src: string; name: string };
const action = "min-h-11 rounded-lg border border-stone-400 bg-white px-3 py-2 text-stone-900 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900";
const primary = `${action} !border-stone-900 !bg-stone-900 !text-white hover:!bg-stone-700`;
const imageTypes = "image/png,image/jpeg,image/webp";
function sameAspect(width: number, height: number, reference: { width: number; height: number }) {
  return Math.abs(height - reference.height * width / reference.width) <= Math.max(1, width / reference.width);
}
// A phone or tablet: a touch screen as its main pointer
function onPhone() { return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches; }
function clearCanvas(canvas: HTMLCanvasElement | null) { canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height); }

export default function LiveGarmentTryOn({ selectedImageSrc, inputSource = "webcam", partMaskSrc = null, onClose, onGarmentFile, studioGarment = false, extraction }: {
  selectedImageSrc?: string; inputSource?: "webcam" | "photo"; partMaskSrc?: string | null; onClose?: () => void;
  // The garment is the Studio's design, passed on: no garment picker, and the camera starts by itself
  studioGarment?: boolean;
  // When given, a garment image chosen here goes to it (the try-on page's garment extraction and back detection)
  // instead of straight into the fitting; the garment comes back through selectedImageSrc
  onGarmentFile?: (file: File) => void;
  // The garment extraction (the try-on page's), shown under the garment picker
  extraction?: ReactNode;
}) {
  const [source, setSource] = useState<Source>(inputSource);
  const [kind, setKind] = useState<GarmentKind>("top");
  const [garment, setGarment] = useState<Asset | null>(null);
  const garmentSrc = garment?.src ?? selectedImageSrc ?? null;
  const [localMask, setLocalMask] = useState<{ garment: string; src: string } | null>(null);
  const maskSrc = localMask?.garment === garmentSrc ? localMask.src : garment ? null : partMaskSrc;
  const [alphaMask, setAlphaMask] = useState<{ garment: string; src: string } | null>(null);
  const alphaMaskSrc = alphaMask?.garment === garmentSrc ? alphaMask.src : null;
  const [cutoutEditing, setCutoutEditing] = useState(false);
  const [cleanupNeutralEdges, setCleanupNeutralEdges] = useState(false);
  const [attachment, setAttachment] = useState<"shoulders" | "hips">("shoulders");
  const [editing, setEditing] = useState(false);
  const [prepared, setPrepared] = useState<(PreparedGarment & { preview: string }) | null>(null);
  const [profile, setProfile] = useState<GarmentProfile | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [prepareEpoch, setPrepareEpoch] = useState(0);
  const [removeBackground, setRemoveBackground] = useState(true);
  const [photo, setPhoto] = useState<{ image: HTMLImageElement; name: string } | null>(null);
  const [clip, setClip] = useState<Asset | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [size, setSize] = useState({ width: 640, height: 480 });
  const [error, setError] = useState<string | null>(null);
  const [garmentError, setGarmentError] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [status, setStatus] = useState("Choose a garment and a person source to begin.");
  const [lastFrame, setLastFrame] = useState<BodyFrame | null>(null);
  const [manualFrame, setManualFrame] = useState<BodyFrame | null>(null);
  const [trackingEpoch, setTrackingEpoch] = useState(0);
  const [rendererEpoch, setRendererEpoch] = useState(0);
  // (A phone gets lighter defaults: 4K camera frames and graphics, and the most detailed tracking, run it out of
  // memory)
  const [resolution, setResolution] = useState(() => (onPhone() ? 384 : 640));
  const [renderDetail, setRenderDetail] = useState(() => (onPhone() ? 1280 : 3840));
  const [occlusionMode, setOcclusionMode] = useState<OcclusionMode>("hands");
  const [settings, setSettings] = useState<FitSettings>(DEFAULT_FIT);
  const [mirror, setMirror] = useState(inputSource === "webcam");
  const [grid, setGrid] = useState(false);
  const [points, setPoints] = useState(false);
  const [occlusion, setOcclusion] = useState(true);
  const [cleanup, setCleanup] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const [backend, setBackend] = useState<"CPU" | "GPU" | null>(null);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const matchedRef = useRef<HTMLCanvasElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const foregroundRef = useRef<HTMLCanvasElement>(null);
  const debugRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<GarmentMeshRenderer | null>(null);
  const bodyRef = useRef<BodyFrame | null>(null);
  const expiryRef = useRef(0);
  const settingsRef = useRef(settings);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestRef = useRef(0);
  const photoRequestRef = useRef(0);
  const jsonRequestRef = useRef(0);
  const mediaRevisionRef = useRef(0);
  const urlsRef = useRef(new Set<string>());
  const latestSourceRef = useRef(source);
  const profileRef = useRef(profile);
  const occlusionModeRef = useRef(occlusionMode);
  const displayFrameRef = useRef<DisplayFrame | null>(null);

  const refreshForeground = useCallback(() => {
    const display = displayFrameRef.current, renderer = rendererRef.current, canvas = foregroundRef.current, garmentProfile = profileRef.current;
    if (!display || !renderer || !canvas || !garmentProfile) { clearCanvas(canvas); return; }
    renderer.tick(performance.now());
    composeForeground(display, renderer, canvas, garmentProfile, settingsRef.current, occlusionModeRef.current);
  }, []);

  useEffect(() => { settingsRef.current = settings; }, [settings]);
  useEffect(() => { occlusionModeRef.current = occlusionMode; refreshForeground(); }, [occlusionMode, refreshForeground]);
  useEffect(() => { profileRef.current = profile; }, [profile]);
  useEffect(() => {
    latestSourceRef.current = source;
    cameraRequestRef.current++;
    if (source !== "webcam") {
      streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraActive(false); setCameraStarting(false);
    }
    jsonRequestRef.current++;
    setManualFrame(null); setError(null); setLastFrame(null); bodyRef.current = null; rendererRef.current?.clear();
    displayFrameRef.current = null; clearCanvas(matchedRef.current); clearCanvas(foregroundRef.current); clearCanvas(debugRef.current);
  }, [source]);

  useEffect(() => {
    const urls = urlsRef.current;
    const requestCounters = [cameraRequestRef, photoRequestRef, jsonRequestRef];
    return () => {
      requestCounters.forEach((counter) => counter.current++);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      urls.forEach((url) => URL.revokeObjectURL(url)); urls.clear();
    };
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let renderer: GarmentMeshRenderer;
    try { renderer = new GarmentMeshRenderer(mount); setRenderError(null); }
    catch { setRenderError("Three.js could not start WebGL. Enable browser hardware acceleration, then retry the renderer."); return; }
    rendererRef.current = renderer;
    const lost = (event: Event) => { event.preventDefault(); renderer.clear(); setRenderError("The graphics context was lost. Retry the renderer."); };
    renderer.canvas.addEventListener("webglcontextlost", lost);
    let raf = 0;
    const draw = (time: number) => { renderer.tick(time); if (time > expiryRef.current) { clearCanvas(foregroundRef.current); clearCanvas(debugRef.current); } raf = requestAnimationFrame(draw); };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); renderer.canvas.removeEventListener("webglcontextlost", lost); renderer.dispose(); if (rendererRef.current === renderer) rendererRef.current = null; };
  }, [rendererEpoch]);

  useEffect(() => {
    const resize = () => {
      // A small camera feed must not also force a sharp garment texture into a tiny canvas on a
      // larger/retina display. Person RGB stays at its captured resolution; cloth can render sharper.
      const width = Math.max(size.width, Math.min(960, window.innerWidth - 32) * Math.min(2, window.devicePixelRatio || 1));
      const height = width * size.height / size.width;
      const scale = Math.min(1, renderDetail / Math.max(width, height));
      rendererRef.current?.resize(Math.round(width * scale), Math.round(height * scale));
    };
    resize(); window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [size, rendererEpoch, renderDetail]);
  useEffect(() => { if (rendererRef.current) rendererRef.current.wireframe = grid; }, [grid, rendererEpoch]);
  useEffect(() => {
    if (!garmentSrc) return;
    const controller = new AbortController();
    jsonRequestRef.current++; // A pending JSON read must not calibrate a replacement garment/category/mask.
    setPreparing(true); setGarmentError(null); setPrepared(null); setProfile(null); rendererRef.current?.clear();
    void prepareGarmentAsset(garmentSrc, maskSrc, kind, removeBackground, controller.signal, { alphaMaskSrc, cleanupNeutralEdges, attachment }).then((result) => {
      if (controller.signal.aborted) return;
      const checked = readGarmentProfile(result.profile);
      const canvas = document.createElement("canvas"); canvas.width = result.texture?.width ?? checked.image.width; canvas.height = result.texture?.height ?? checked.image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create the cutout preview.");
      const pixels = context.createImageData(canvas.width, canvas.height); pixels.data.set(result.texture?.rgba ?? result.rgba); context.putImageData(pixels, 0, 0);
      setPrepared({ ...result, preview: canvas.toDataURL("image/png") }); setProfile(checked);
      setSettings((previous) => ({ ...previous, hemTarget: defaultHem(kind), ...(kind === "custom" ? { ease: 1 } : {}) }));
    }).catch((reason) => { if (!controller.signal.aborted) setGarmentError(reason instanceof Error ? reason.message : "Garment preparation failed."); })
      .finally(() => { if (!controller.signal.aborted) setPreparing(false); });
    return () => controller.abort();
  }, [garmentSrc, maskSrc, kind, removeBackground, prepareEpoch, alphaMaskSrc, cleanupNeutralEdges, attachment]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (renderer && prepared && profile) {
      renderer.setGarment(profile, prepared.texture?.rgba ?? prepared.rgba, prepared.parts, prepared.texture ?? profile.image);
      if (bodyRef.current) setStatus(renderer.setBody(bodyRef.current, settingsRef.current, expiryRef.current));
      refreshForeground();
    }
  }, [prepared, profile, rendererEpoch, refreshForeground]); // Settings have their own effect; they must not rebuild textures.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (renderer && bodyRef.current) setStatus(renderer.setBody(bodyRef.current, settings, expiryRef.current));
    refreshForeground();
  }, [settings, refreshForeground]);

  useEffect(() => {
    bodyRef.current = null; setLastFrame(null); setLatency(null); setBackend(null); rendererRef.current?.clear();
    clearCanvas(foregroundRef.current); clearCanvas(debugRef.current); clearCanvas(matchedRef.current); displayFrameRef.current = null;
    const media = source === "photo" ? photo?.image : videoRef.current;
    if (!media || (source === "webcam" && !cameraActive) || (source === "video" && !clip)) {
      setStatus(source === "webcam" ? "Start the camera when you are ready." : source === "photo" ? "Upload a person photo." : "Upload a video, then press Play.");
      return;
    }
    if (source === "photo" && manualFrame) {
      const snapshot = captureDisplayFrame(photo!.image, renderDetail);
      const output = matchedRef.current;
      if (output) { output.width = snapshot.width; output.height = snapshot.height; output.getContext("2d")?.drawImage(snapshot, 0, 0); }
      displayFrameRef.current = { source: snapshot, body: manualFrame, labels: null };
      bodyRef.current = manualFrame; expiryRef.current = Infinity; setLastFrame(manualFrame);
      setStatus(rendererRef.current?.setBody(manualFrame, settingsRef.current, Infinity) ?? "Body JSON loaded.");
      refreshForeground();
      return;
    }
    let alive = true, failed = false, received = false, raf = 0, lastCapture = -Infinity, lastVideoTime = -1, photoDone = false;
    let lastSubmittedRevision = mediaRevisionRef.current;
    let tracker: BodyTracker;
    try { tracker = new BodyTracker(); }
    catch { setError("This browser could not create the tracking worker. Use a current browser with WebAssembly support."); return; }
    const capture = document.createElement("canvas"), ctx = capture.getContext("2d", { willReadFrequently: true });
    if (!ctx) { tracker.dispose(); setError("A 2D canvas is required for camera tracking."); return; }
    const run = (now: number) => {
      raf = requestAnimationFrame(run);
      if (!alive || failed || document.hidden || tracker.busy || now - lastCapture < 120 || photoDone) return;
      let width: number, height: number;
      if (media instanceof HTMLVideoElement) {
        if (media.readyState < 2 || media.seeking || !media.videoWidth) return;
        if (source === "video" && media.paused && media.currentTime === lastVideoTime) return;
        if (source === "video" && media.currentTime + 0.01 < lastVideoTime) mediaRevisionRef.current++;
        width = media.videoWidth; height = media.videoHeight; lastVideoTime = media.currentTime;
      } else { width = media.naturalWidth; height = media.naturalHeight; }
      const ratio = Math.min(1, resolution / Math.max(width, height));
      capture.width = Math.max(1, Math.round(width * ratio)); capture.height = Math.max(1, Math.round(height * ratio));
      try {
        const snapshot = captureDisplayFrame(media, renderDetail);
        if (!received && !rendererRef.current?.hasFit && matchedRef.current) {
          matchedRef.current.width = snapshot.width; matchedRef.current.height = snapshot.height;
          matchedRef.current.getContext("2d")?.drawImage(snapshot, 0, 0);
        }
        ctx.drawImage(snapshot, 0, 0, capture.width, capture.height);
        const revision = mediaRevisionRef.current;
        const request = tracker.analyze(ctx.getImageData(0, 0, capture.width, capture.height), now, revision !== lastSubmittedRevision);
        if (!request) return;
        lastSubmittedRevision = revision;
        lastCapture = now;
        if (source === "photo") photoDone = true;
        if (!received) setStatus("Tracking body landmarks…");
        void request.then((result) => {
          if (!alive || revision !== mediaRevisionRef.current) return;
          setError(null); setLatency(result.elapsedMs); setBackend(result.backend);
          // The displayed person is this exact captured frame, so its matching mesh remains valid
          // until replacement. Expiring it on a slow device caused fabric to flicker between replies.
          // Tracking errors, source changes and no-person results still explicitly clear the fit.
          const expiry = Infinity;
          received = true;
          const matched = matchedRef.current;
          if (matched) {
            if (matched.width !== snapshot.width || matched.height !== snapshot.height) { matched.width = snapshot.width; matched.height = snapshot.height; }
            matched.getContext("2d")?.drawImage(snapshot, 0, 0);
          }
          displayFrameRef.current = { source: snapshot, body: result.frame, labels: result.occlusion };
          bodyRef.current = result.frame; expiryRef.current = expiry; setLastFrame(result.frame);
          const message = rendererRef.current?.setBody(result.frame, settingsRef.current, expiry) ?? "Waiting for the renderer.";
          setStatus(message);
          refreshForeground();
        }).catch((reason) => {
          if (!alive) return;
          failed = true; rendererRef.current?.clear(); clearCanvas(foregroundRef.current); clearCanvas(debugRef.current);
          setError(reason instanceof Error ? reason.message : "Tracking failed."); setStatus("Tracking stopped. Select Retry tracking.");
        });
      } catch (reason) {
        failed = true; setError(reason instanceof Error ? reason.message : "Could not read the source frame."); rendererRef.current?.clear();
      }
    };
    setStatus("Loading persistent body-tracking models…");
    raf = requestAnimationFrame(run);
    return () => { alive = false; cancelAnimationFrame(raf); tracker.dispose(); };
  }, [source, photo, clip, cameraActive, resolution, trackingEpoch, manualFrame, refreshForeground, renderDetail]);

  useEffect(() => {
    const canvas = debugRef.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    clearCanvas(canvas);
    if (!lastFrame || !points) return;
    canvas.width = lastFrame.image.width; canvas.height = lastFrame.image.height;
    ctx.strokeStyle = "#fb923c"; ctx.lineWidth = 2; ctx.fillStyle = "#15803d";
    for (const [a, b] of [[11,12],[11,23],[12,24],[23,24],[11,13],[13,15],[12,14],[14,16],[23,25],[25,27],[24,26],[26,28]]) {
      const p = lastFrame.pose[a], q = lastFrame.pose[b];
      if (!p || !q || (p.visibility ?? 0) < 0.5 || (q.visibility ?? 0) < 0.5) continue;
      ctx.beginPath(); ctx.moveTo(p.x * canvas.width, p.y * canvas.height); ctx.lineTo(q.x * canvas.width, q.y * canvas.height); ctx.stroke();
    }
    for (const p of lastFrame.pose) if ((p.visibility ?? 0) >= 0.5) { ctx.beginPath(); ctx.arc(p.x * canvas.width, p.y * canvas.height, 3, 0, Math.PI * 2); ctx.fill(); }
  }, [lastFrame, points]);

  const stopCamera = () => {
    cameraRequestRef.current++; streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false); setCameraStarting(false); rendererRef.current?.clear(); clearCanvas(foregroundRef.current);
  };
  // From the Studio, the camera starts as soon as the try-on opens (once)
  const autoStartedRef = useRef(false);
  const startCameraRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    if (!studioGarment || source !== "webcam" || autoStartedRef.current) return;
    const timer = window.setTimeout(() => { autoStartedRef.current = true; void startCameraRef.current?.(); }, 0);
    return () => window.clearTimeout(timer);
  }, [studioGarment, source]);
  const startCamera = async () => {
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) { setError("Camera access requires HTTPS or localhost and a browser that supports getUserMedia."); return; }
    const request = ++cameraRequestRef.current;
    setCameraStarting(true); setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: renderDetail }, height: { ideal: Math.round(renderDetail * 9 / 16) } } });
      if (request !== cameraRequestRef.current || latestSourceRef.current !== "webcam") { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) { stream.getTracks().forEach((track) => track.stop()); return; }
      video.srcObject = stream; await video.play();
      if (request !== cameraRequestRef.current) return;
      stream.getVideoTracks().forEach((track) => track.addEventListener("ended", () => { if (request === cameraRequestRef.current) { stopCamera(); setError("Camera disconnected. Select Start camera to reconnect."); } }, { once: true }));
      setSize({ width: video.videoWidth || 640, height: video.videoHeight || 480 }); setCameraActive(true);
    } catch (reason) {
      if (request === cameraRequestRef.current) { stopCamera(); setError(reason instanceof Error ? `Camera: ${reason.message}` : "Camera could not start. Check browser permission."); }
    } finally { if (request === cameraRequestRef.current) setCameraStarting(false); }
  };
  useEffect(() => { startCameraRef.current = startCamera; });

  const pickImage = async (file: File, target: "person" | "garment") => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 20 * 1024 * 1024) { setError("Choose a PNG, JPEG or WebP smaller than 20 MB."); return; }
    const url = URL.createObjectURL(file); urlsRef.current.add(url);
    setError(null);
    if (target === "garment") { setGarment({ src: url, name: file.name }); setLocalMask(null); return; }
    const request = ++photoRequestRef.current;
    jsonRequestRef.current++; setManualFrame(null); setLastFrame(null); bodyRef.current = null; rendererRef.current?.clear();
    try {
      const image = await loadImage(url);
      if (request !== photoRequestRef.current) return;
      setPhoto({ image, name: file.name }); setSize({ width: image.naturalWidth, height: image.naturalHeight });
    } catch (reason) { if (request === photoRequestRef.current) setError(reason instanceof Error ? reason.message : "Photo could not load."); }
  };
  const pickVideo = (file: File) => {
    if ((!file.type.startsWith("video/") && !/\.(mp4|webm|mov)$/i.test(file.name)) || file.size > 200 * 1024 * 1024) { setError("Choose a browser-playable video smaller than 200 MB (MP4 or WebM recommended)."); return; }
    const url = URL.createObjectURL(file); urlsRef.current.add(url); setClip({ src: url, name: file.name }); setError(null);
  };
  const importJson = async (file: File, target: "body" | "garment") => {
    const request = ++jsonRequestRef.current;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("Choose a JSON file smaller than 2 MB.");
      const value: unknown = JSON.parse(await file.text());
      if (request !== jsonRequestRef.current) return;
      if (target === "body") {
        if (source !== "photo" || !photo) throw new Error("Load the matching person photo before importing body JSON.");
        const frame = readBodyJson(value);
        if (!sameAspect(photo.image.naturalWidth, photo.image.naturalHeight, frame.image)) throw new Error("Body JSON proportions do not match this person photo.");
        setManualFrame(frame);
      } else {
        if (!prepared) throw new Error("Prepare the matching garment before importing its JSON.");
        const next = readGarmentProfile(value);
        if ((next.kind === "custom" && next.attachment !== attachment) || next.kind !== kind || !sameAspect(prepared.profile.image.width, prepared.profile.image.height, next.image)) throw new Error("Garment JSON category or proportions differ. Select the matching garment and category first.");
        setProfile({ ...next, image: prepared.profile.image });
      }
      setError(null);
    } catch (reason) { if (request === jsonRequestRef.current) setError(reason instanceof Error ? reason.message : "Invalid JSON."); }
  };
  const fileChange = (fn: (file: File) => void) => (event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) fn(file); };
  const input = "block max-w-full rounded border border-stone-300 bg-white p-2 text-sm";
  const update = (key: keyof FitSettings, value: number | HemTarget) => setSettings((previous) => ({ ...previous, [key]: value }));

  return (
    <section aria-label="OpenCV and Three.js garment fitting" className="mx-auto w-full max-w-5xl space-y-4 text-stone-900">
      <div className="rounded-xl border border-stone-300 bg-stone-50 p-4">
        <h2 className="text-xl font-semibold">Live garment fitting</h2>
        <p className="my-2 text-sm">Prepare the garment, then choose a camera, photo or video. The preview pairs each full-resolution person frame with its own fit and body mask. A shallow curved mesh and calibrated neckline improve the front view; this is not a reconstructed 3D garment.</p>
        <div className="flex flex-wrap items-end gap-4">
          <label>Person source<select aria-label="Person source" className={input} value={source} onChange={(event) => { photoRequestRef.current++; setSource(event.target.value as Source); }}>
            <option value="webcam">Live camera</option><option value="photo">Photo</option><option value="video">Video file</option>
          </select></label>
          <label>Garment category<select aria-label="Garment category" className={input} value={kind} onChange={(event) => setKind(event.target.value as GarmentKind)}>
            <option value="top">Top / shirt / jacket</option><option value="dress">Dress / long coat</option><option value="skirt">Skirt</option><option value="pants">Trousers / shorts</option><option value="custom">Custom silhouette · proportional placement</option>
          </select></label>
          {kind === "custom" && <label>Attach custom photo at<select aria-label="Custom attachment" className={input} value={attachment} onChange={(e) => setAttachment(e.target.value as typeof attachment)}><option value="shoulders">Shoulders</option><option value="hips">Waist / hips</option></select></label>}
          {!studioGarment && <label>Choose garment<input aria-label="Choose garment" className={input} type="file" accept={imageTypes} onChange={fileChange((file) => (onGarmentFile ? onGarmentFile(file) : void pickImage(file, "garment")))} /></label>}
        </div>
        <p className="my-2 text-sm">{studioGarment ? "Using your garment from the studio." : garment?.name ?? (selectedImageSrc ? "Using the selected Studio garment." : "No garment loaded.")}</p>
        {extraction}
        <div className="flex flex-wrap items-center gap-3">
          <button className={action} type="button" disabled={!garmentSrc || preparing} onClick={() => setCutoutEditing(true)}>Correct cutout / restore fabric</button>
          <button className={action} type="button" disabled={!garmentSrc} onClick={() => setEditing(true)}>Edit garment regions</button>
          <label><input type="checkbox" disabled={!!alphaMaskSrc} checked={removeBackground} onChange={(event) => setRemoveBackground(event.target.checked)} /> Remove opaque background</label>
          <label><input type="checkbox" disabled={!!alphaMaskSrc} checked={cleanupNeutralEdges} onChange={(e) => setCleanupNeutralEdges(e.target.checked)} /> Clean light neutral edge remnants (optional)</label>
          {alphaMaskSrc && <button type="button" className={action} onClick={() => setAlphaMask(null)}>Discard edited cutout</button>}
          <button className={action} type="button" disabled={!garmentSrc || preparing} onClick={() => setPrepareEpoch((n) => n + 1)}>Reprocess garment</button>
        </div>
        <p className="my-2 text-sm">Use a garment-only photo. Check the cutout before fitting; automatic background removal can miss white fabric, lace and open garments. Light-edge cleanup may remove pale trim. Custom silhouette keeps your outline and uses two editable placement anchors; it does not infer sleeves, collar wrapping or folds.</p>
        <label className="mt-3 block text-sm">Import corrected alpha mask / cutout (PNG / WebP)<input aria-label="Import cutout mask" className={input} type="file" accept="image/png,image/webp" disabled={!garmentSrc} onChange={fileChange((file) => {
          if (!["image/png", "image/webp"].includes(file.type) || file.size > 20 * 1024 * 1024) { setGarmentError("Choose a transparent cutout PNG or WebP smaller than 20 MB."); return; }
          const url = URL.createObjectURL(file); urlsRef.current.add(url); if (garmentSrc) setAlphaMask({ garment: garmentSrc, src: url });
        })} /></label>
        <p className="mt-1 text-xs">The alpha channel controls coverage; a black/white RGB mask without transparency is opaque. Region colors only control part labels when a corrected cutout is active.</p>
        <label className="mt-3 block text-sm">Import saved region mask (PNG / WebP)<input aria-label="Import region mask" className={input} type="file" accept="image/png,image/webp" disabled={!garmentSrc} onChange={fileChange((file) => {
          if (!["image/png", "image/webp"].includes(file.type) || file.size > 20 * 1024 * 1024) { setGarmentError("Choose a region-mask PNG or WebP smaller than 20 MB."); return; }
          const url = URL.createObjectURL(file); urlsRef.current.add(url); if (garmentSrc) setLocalMask({ garment: garmentSrc, src: url });
        })} /></label>
        {preparing && <p role="status" className="mt-2">OpenCV is preparing the cutout and garment geometry…</p>}
        {garmentError && <p role="alert" className="mt-2 text-red-800">{garmentError}</p>}
        {prepared?.warnings.map((warning) => <p key={warning} className="mt-2 text-sm text-stone-700">{warning}</p>)}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {source === "webcam" && <><button className={primary} type="button" disabled={cameraStarting || cameraActive} onClick={() => void startCamera()}>{cameraStarting ? "Requesting camera…" : "Start camera"}</button>
          <button className={action} type="button" disabled={!cameraActive && !cameraStarting} onClick={stopCamera}>Stop camera</button></>}
        {source === "photo" && <label>Choose person photo<input aria-label="Choose person photo" className={input} type="file" accept={imageTypes} onChange={fileChange((file) => void pickImage(file, "person"))} /></label>}
        {source === "video" && <label>Choose person video<input aria-label="Choose person video" className={input} type="file" accept="video/*" onChange={fileChange(pickVideo)} /></label>}
        <button className={action} type="button" onClick={() => { setManualFrame(null); setError(null); setTrackingEpoch((n) => n + 1); }}>Retry tracking</button>
        <label>Analysis size<select aria-label="Analysis size" className={input} value={resolution} onChange={(event) => setResolution(Number(event.target.value))}>
          <option value={256}>256px · faster</option><option value={384}>384px · balanced</option><option value={640}>640px · more detail</option>
        </select></label>
        <label>Preview detail<select aria-label="Preview detail" className={input} value={renderDetail} onChange={(event) => setRenderDetail(Number(event.target.value))}>
          <option value={3840}>Full · up to 4K source detail</option><option value={1920}>Balanced · up to 1080p</option><option value={1280}>Light · up to 720p (phones)</option>
        </select></label>
      </div>
      {(photo?.name && source === "photo") && <p>{photo.name}</p>}{(clip?.name && source === "video") && <p>{clip.name} · Press Play using the video controls.</p>}
      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {renderError && <div role="alert" className="rounded-lg border border-red-300 p-3"><p>{renderError}</p><button className={action} onClick={() => setRendererEpoch((n) => n + 1)}>Retry renderer</button></div>}
      <p role="status" aria-live="polite" className="rounded-lg bg-stone-100 p-3">{status}{latency !== null && ` · ${backend ?? "Body"} analysis ${Math.round(latency)}ms/frame (mesh rendering runs independently).`}</p>
      <p className="text-sm text-stone-700">Source {size.width} × {size.height}px · Preview {lastFrame && matchedRef.current ? `${matchedRef.current.width} × ${matchedRef.current.height}px` : "waiting"} · Analysis {lastFrame ? `${lastFrame.image.width} × ${lastFrame.image.height}px` : "waiting"} · Garment texture {prepared?.texture ? `${prepared.texture.width} × ${prepared.texture.height}px` : "waiting"}. Detection size controls speed independently of visible detail. Video preview updates when each matched analysis finishes. Restart the camera after changing detail to request its new capture size.</p>

      {prepared?.texture && Math.max(prepared.texture.width, prepared.texture.height) < 1000 && <p className="text-sm text-amber-900">This garment source has fewer than 1000 pixels on its long side. Upload the original higher-resolution file for sharper fabric detail.</p>}
      <div className="relative mx-auto w-full overflow-hidden rounded-xl bg-stone-200" style={{ maxWidth: 960, aspectRatio: `${size.width}/${size.height}` }}>
        <div className="absolute inset-0" style={{ transform: mirror ? "scaleX(-1)" : undefined }}>
          <canvas ref={matchedRef} data-testid="matched-source-frame" aria-label="Full-resolution person frame synchronized with the garment" className="absolute inset-0 h-full w-full" />
          <video ref={videoRef} muted={source === "webcam"} playsInline loop={source === "video"} src={source === "video" ? clip?.src : undefined}
            aria-label={source === "webcam" ? "Live camera feed" : "Uploaded person video"}
            // (Kept in the page, though not seen: a phone's browser gives no frames from a video that isn't shown)
            style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
            onLoadedMetadata={(event) => { const v = event.currentTarget; if (v.videoWidth) setSize({ width: v.videoWidth, height: v.videoHeight }); }}
            onResize={(event) => { const v = event.currentTarget; if (v.videoWidth) { setSize({ width: v.videoWidth, height: v.videoHeight }); mediaRevisionRef.current++; rendererRef.current?.clear(); } }}
            onSeeking={() => { if (source === "video") { mediaRevisionRef.current++; bodyRef.current = null; setLastFrame(null); setStatus("Seeking to a new frame…"); rendererRef.current?.clear(); clearCanvas(matchedRef.current); clearCanvas(foregroundRef.current); clearCanvas(debugRef.current); } }}
            onTimeUpdate={(event) => { if (source === "video") setVideoTime(event.currentTarget.currentTime); }}
            onDurationChange={(event) => setVideoDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
            onPlay={() => setVideoPlaying(true)}
            onPause={() => { setVideoPlaying(false); if (source === "video" && bodyRef.current) { expiryRef.current = Infinity; rendererRef.current?.setBody(bodyRef.current, settingsRef.current, Infinity); } }}
            onError={() => { if (source === "video") setError("This video could not be decoded. Try an MP4/H.264 or WebM file supported by your browser."); }} />
          {source === "photo" && photo && cleanup && <PhotoTryOnLayer photo={photo.image} kind="shirtCleanup" />}
          <div ref={mountRef} data-testid="live-garment-mesh" className="pointer-events-none absolute inset-0 z-[2]" />
          <canvas ref={foregroundRef} aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3] h-full w-full" style={{ display: occlusion ? "block" : "none" }} />
          <canvas ref={debugRef} aria-hidden="true" className="pointer-events-none absolute inset-0 z-[4] h-full w-full" style={{ display: points ? "block" : "none" }} />
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <label><input type="checkbox" checked={mirror} onChange={(event) => setMirror(event.target.checked)} /> Mirror whole preview</label>
        <label><input type="checkbox" checked={points} onChange={(event) => setPoints(event.target.checked)} /> Show body points</label>
        <label><input type="checkbox" checked={grid} onChange={(event) => setGrid(event.target.checked)} /> Show mesh</label>
        <label><input type="checkbox" checked={occlusion} onChange={(event) => setOcclusion(event.target.checked)} /> Keep visible hands and face in front</label>
        <label>Body layering<select aria-label="Body layering" className={input} value={occlusionMode} onChange={(event) => setOcclusionMode(event.target.value as OcclusionMode)}>
          <option value="hands">Hands and head · stable</option><option value="arms">Include bare forearms · experimental</option>
        </select></label>
        {source === "photo" && <label><input type="checkbox" checked={cleanup} onChange={(event) => setCleanup(event.target.checked)} /> Experimental original-shirt cleanup</label>}
      </div>
      {source === "video" && clip && <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
        <button className={action} type="button" onClick={() => {
          const video = videoRef.current; if (!video) return;
          if (video.paused) void video.play().catch(() => setError("Video playback could not start. Check its format and retry.")); else video.pause();
        }}>{videoPlaying ? "Pause video" : "Play video"}</button>
        <label className="flex-1">Video position<input aria-label="Video position" className="block w-full" type="range" min={0} max={Math.max(0.01, videoDuration)} step={0.01} value={Math.min(videoTime, Math.max(0.01, videoDuration))} onChange={(event) => { if (videoRef.current) videoRef.current.currentTime = Number(event.target.value); }} /></label>
        <span>{videoTime.toFixed(1)} / {videoDuration.toFixed(1)}s</span>
      </div>}
      <button type="button" className={action} disabled={!lastFrame || !profile} onClick={() => {
        const sourceCanvas = matchedRef.current, mesh = rendererRef.current, foreground = foregroundRef.current;
        if (!sourceCanvas || !mesh) return;
        mesh.tick(performance.now());
        const canvas = document.createElement("canvas"); canvas.width = sourceCanvas.width; canvas.height = sourceCanvas.height;
        const ctx = canvas.getContext("2d"); if (!ctx) return;
        if (mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
        ctx.drawImage(sourceCanvas, 0, 0);
        const cleanupCanvas = sourceCanvas.parentElement?.querySelector<HTMLCanvasElement>('[data-photo-layer="shirtCleanup"]');
        if (cleanupCanvas) ctx.drawImage(cleanupCanvas, 0, 0, canvas.width, canvas.height);
        ctx.drawImage(mesh.canvas, 0, 0, canvas.width, canvas.height);
        if (occlusion && foreground) ctx.drawImage(foreground, 0, 0);
        downloadPixels(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, "tryon-preview.png");
      }}>Download full-resolution preview</button>
      <fieldset className="grid gap-3 rounded-xl border border-stone-300 p-4 sm:grid-cols-2" disabled={!profile}>
        <legend className="px-2 font-semibold">Fit adjustments</legend>
        {([['scale', 'Overall size', 0.5, 1.7], ['length', 'Garment length', 0.5, 1.7], ['ease', 'Width / ease', 0.8, 1.6], ['offsetX', 'Horizontal offset', -0.3, 0.3], ['offsetY', 'Vertical offset', -0.3, 0.3]] as const).map(([key, label, min, max]) => <label key={key}>{label}: {settings[key].toFixed(2)}<input className="block w-full" type="range" min={min} max={max} step={0.01} value={settings[key]} onChange={(event) => update(key, Number(event.target.value))} /></label>)}
        <label>Hem target<select disabled={kind === "custom"} aria-label="Hem target" className={input} value={settings.hemTarget} onChange={(event) => update("hemTarget", event.target.value as HemTarget)}><option value="hip">Hips / top length</option><option value="knee">Knees</option><option value="ankle">Ankles</option></select></label>
        {(kind === "top" || kind === "dress") && <>
          <label>Neck opening ease: {(settings.neckEase ?? 1.08).toFixed(2)}<input className="block w-full" type="range" min={0.7} max={1.8} step={0.01} value={settings.neckEase ?? 1.08} onChange={(event) => update("neckEase", Number(event.target.value))} /></label>
          <label>Collar depth: {(settings.collarDepth ?? 0.65).toFixed(2)}<input className="block w-full" type="range" min={0} max={1.2} step={0.01} value={settings.collarDepth ?? 0.65} onChange={(event) => update("collarDepth", Number(event.target.value))} /></label>
        </>}
        <button className={action} type="button" onClick={() => setSettings({ ...DEFAULT_FIT, hemTarget: defaultHem(kind), ...(kind === "custom" ? { ease: 1 } : {}) })}>Reset fit adjustments</button>
      </fieldset>
      {profile && prepared && <GarmentAnchorEditor key={kind} profile={profile} preview={prepared.preview} onChange={setProfile} />}
      <details className="rounded-xl border border-stone-300 p-4"><summary className="cursor-pointer font-semibold">Landmark JSON import / export</summary>
        <p className="my-2 text-sm">The worker sends versioned body-frame JSON directly to the mesh. Downloads preserve the same unmirrored coordinates. Import only JSON from the matching photo/garment and crop.</p>
        <div className="flex flex-wrap gap-3"><button className={action} disabled={!lastFrame} onClick={() => lastFrame && downloadJson(lastFrame, "body-frame.json")}>Download body JSON</button><button className={action} disabled={!profile} onClick={() => profile && downloadJson(profile, "garment-anchors.json")}>Download garment JSON</button>
          <button className={action} disabled={!prepared} onClick={() => prepared && downloadPixels(profile?.neckline?.cutOpening ? applyNeckOpening(prepared.parts, prepared.profile.image.width, prepared.profile.image.height, profile.neckline) : prepared.parts, prepared.profile.image.width, prepared.profile.image.height, "garment-regions.png")}>Download region mask</button>
          <button className={action} disabled={!prepared} onClick={() => {
            if (!prepared || !profile) return; const texture = prepared.texture ?? { ...profile.image, rgba: prepared.rgba };
            downloadPixels(profile.neckline?.cutOpening ? applyNeckOpening(texture.rgba, texture.width, texture.height, profile.neckline) : texture.rgba, texture.width, texture.height, "garment-cutout.png");
          }}>Download cutout PNG</button>
        </div>
        <label className="my-3 block">Import body JSON (photo only)<input aria-label="Import body JSON" className={input} type="file" accept=".json,application/json" disabled={source !== "photo" || !photo} onChange={fileChange((file) => void importJson(file, "body"))} /></label>
        <label className="my-3 block">Import garment JSON<input aria-label="Import garment JSON" className={input} type="file" accept=".json,application/json" disabled={!prepared} onChange={fileChange((file) => void importJson(file, "garment"))} /></label>
      </details>
      <p className="text-sm text-stone-700">One person at a time. Trousers require visible hips, knees and ankles. Hidden or low-confidence joints are not replaced by demo points. Loose, layered, side/back-view garments and fabric physics need further models; use this as a visual preview, not a sizing measurement.</p>
      {onClose && <button className={action} onClick={onClose}>Close fitting</button>}
      {cutoutEditing && garmentSrc && <GarmentCutoutEditor key={garmentSrc} source={garmentSrc} initial={alphaMaskSrc ?? prepared?.preview ?? null} onApply={(src) => { setAlphaMask({ garment: garmentSrc, src }); setCutoutEditing(false); }} onClose={() => setCutoutEditing(false)} />}
      {editing && garmentSrc && <GarmentPartPainter imageSrc={garmentSrc} onSave={(src) => setLocalMask({ garment: garmentSrc, src })} onContinue={() => setEditing(false)} onClose={() => setEditing(false)} continueLabel="Use regions in live fitting" />}
    </section>
  );
}
