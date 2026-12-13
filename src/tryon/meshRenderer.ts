import * as THREE from "three";
import { fabricVertexWeights } from "./meshFit";
import { fitGarmentSurface, visibleFabricTriangles } from "./surface";
import { DEFAULT_FIT, type BodyFrame, type FitSettings, type GarmentProfile } from "./schema";
import { applyNeckOpening } from "./neck";
import { padTransparentColors } from "./productMatte";

/** One garment, one geometry and one color draw. Painted semantic boundaries never cut fabric. */
export class GarmentMeshRenderer {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -10, 10);
  private geometry = new THREE.PlaneGeometry(1, 1, 80, 96);
  private material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, alphaTest: 0.002, depthTest: true, depthWrite: true, toneMapped: false });
  private regions = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, alphaTest: 0.002, toneMapped: false });
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.Material>;
  private colorTexture: THREE.DataTexture | null = null;
  private regionTexture: THREE.DataTexture | null = null;
  private regionCanvas = document.createElement("canvas");
  private profile: GarmentProfile | null = null;
  private parts?: Uint8ClampedArray;
  private weights: ReturnType<typeof fabricVertexWeights> | undefined;
  private triangles: number[] = [];
  private body: BodyFrame | null = null;
  private settings = DEFAULT_FIT;
  private expiresAt = 0;
  private aspect = 1;
  private target: Float32Array | null = null;
  private dirty = false;
  smoothingMs = 0;
  constructor(mount: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setClearColor(0, 0); this.canvas = this.renderer.domElement;
    Object.assign(this.canvas.style, { width: "100%", height: "100%", display: "block" }); mount.appendChild(this.canvas);
    this.mesh = new THREE.Mesh(this.geometry, this.material); this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.scene.add(this.mesh); this.camera.position.z = 2; this.resize(640, 480);
  }
  resize(width: number, height: number) {
    this.aspect = height / width; this.camera.top = this.aspect / 2; this.camera.bottom = -this.aspect / 2; this.camera.updateProjectionMatrix();
    // Source pixels, rather than CSS width or a multiplied device pixel ratio, set the detail budget.
    const scale = Math.min(1, this.renderer.capabilities.maxTextureSize / Math.max(width, height));
    this.renderer.setPixelRatio(1); this.renderer.setSize(Math.round(width * scale), Math.round(height * scale), false); this.dirty = true;
  }
  setGarment(profile: GarmentProfile, rgba: Uint8ClampedArray, parts?: Uint8ClampedArray, textureSize = profile.image) {
    this.colorTexture?.dispose(); this.regionTexture?.dispose();
    // Preserve the supplied silhouette. A guessed neck curve or missing painted label must not erase
    // source pixels. Explicit openings belong in the user's cutout, not in the rendering material.
    let pixels = profile.neckline?.cutOpening ? applyNeckOpening(rgba, textureSize.width, textureSize.height, profile.neckline) : rgba.slice(), tw = textureSize.width, th = textureSize.height;
    padTransparentColors(pixels, tw, th);
    const limit = this.renderer.capabilities.maxTextureSize;
    if (Math.max(tw, th) > limit) {
      const source = document.createElement("canvas"); source.width = tw; source.height = th;
      const ctx = source.getContext("2d")!; const image = ctx.createImageData(tw, th); image.data.set(pixels); ctx.putImageData(image, 0, 0);
      const scale = limit / Math.max(tw, th); tw = Math.round(tw * scale); th = Math.round(th * scale);
      const output = document.createElement("canvas"); output.width = tw; output.height = th;
      const out = output.getContext("2d")!; out.drawImage(source, 0, 0, tw, th); pixels = out.getImageData(0, 0, tw, th).data;
    }
    const texture = new THREE.DataTexture(pixels, tw, th, THREE.RGBAFormat);
    texture.flipY = true; texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy()); texture.needsUpdate = true;
    this.colorTexture = texture; this.material.map = texture; this.material.needsUpdate = true;
    const { width, height } = profile.image;
    const data = parts ? (profile.neckline?.cutOpening ? applyNeckOpening(parts, width, height, profile.neckline) : parts.slice()) : new Uint8ClampedArray(width * height * 4);
    if (!parts) for (let i = 0; i < width * height; i++) data.set([0, 255, 0, 255], i * 4);
    const regionTexture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
    regionTexture.flipY = true; regionTexture.minFilter = THREE.NearestFilter; regionTexture.magFilter = THREE.NearestFilter; regionTexture.needsUpdate = true;
    this.regionTexture = regionTexture; this.regions.map = regionTexture; this.regions.needsUpdate = true;
    this.profile = profile; this.parts = parts ? data : undefined;
    this.weights = fabricVertexWeights(profile, this.parts, this.geometry.attributes.uv.array);
    this.triangles = visibleFabricTriangles({ ...profile, image: { width: tw, height: th } }, pixels, this.geometry.attributes.uv.array, this.geometry.index!.array);
    if (this.body) this.setBody(this.body, this.settings, this.expiresAt); else this.clear();
  }
  clear() { this.body = null; this.expiresAt = 0; this.target = null; this.mesh.visible = false; this.dirty = true; }
  setBody(body: BodyFrame, settings: FitSettings, expiresAt: number) {
    this.body = body; this.settings = settings; this.expiresAt = expiresAt;
    if (!this.profile) return "Load and prepare a garment.";
    const fit = fitGarmentSurface(this.profile, body, this.geometry.attributes.uv.array, this.geometry.index!.array, this.parts, settings, this.weights, this.triangles);
    if ("reason" in fit) { this.clear(); return fit.reason; }
    this.target = fit.vertices; this.dirty = true; return fit.status;
  }
  set wireframe(value: boolean) { this.material.wireframe = value; this.dirty = true; }
  get hasFit() { return this.target !== null; }
  tick(timestamp: number) {
    const visible = Boolean(this.target && timestamp <= this.expiresAt), visibilityChanged = visible !== this.mesh.visible;
    this.mesh.visible = visible;
    // Matched source frames are static until inference completes. Repainting the same 4K texture at
    // 60Hz wastes fill rate and competes with CV, particularly on integrated/software GPUs.
    if (!this.dirty && !visibilityChanged) return;
    if (this.dirty && this.target) {
      const position = this.geometry.attributes.position;
      for (let i = 0; i < this.target.length; i += 3) position.setXYZ(i / 3, this.target[i] - 0.5, (0.5 - this.target[i + 1]) * this.aspect, this.target[i + 2]);
      position.needsUpdate = true; this.dirty = false;
    }
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  }
  regionImage(width: number, height: number): ImageData {
    if (this.regionCanvas.width !== width || this.regionCanvas.height !== height) { this.regionCanvas.width = width; this.regionCanvas.height = height; }
    const context = this.regionCanvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Could not compose garment occlusion regions.");
    const colorSpace = this.renderer.outputColorSpace;
    try {
      this.mesh.material = this.regions; this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; this.renderer.render(this.scene, this.camera);
      context.clearRect(0, 0, width, height); context.drawImage(this.canvas, 0, 0, width, height); return context.getImageData(0, 0, width, height);
    } finally { this.mesh.material = this.material; this.renderer.outputColorSpace = colorSpace; this.renderer.render(this.scene, this.camera); }
  }
  dispose() { this.colorTexture?.dispose(); this.regionTexture?.dispose(); this.material.dispose(); this.regions.dispose(); this.geometry.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.canvas.remove(); }
}
