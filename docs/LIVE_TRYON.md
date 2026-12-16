# Live OpenCV, JSON and Three.js fitting

Repository: https://github.com/DadaQuota/designit-team

Current update: see [TRYON_TABS_UPDATE.md](TRYON_TABS_UPDATE.md) for home-page entry points, Live/Photo tabs, the single-surface renderer, installation and current limits. This document describes the earlier live implementation.

Original live branch: `feature/live-mesh-tryon`, based on the team's combined `integration/tryon-demo` branch. This update changes Studio's garment fitting for both camera and photo mode. Necklace and earring fitting retain their existing renderer. The earlier `/overlay-warp` photo experiment is also retained.

## Install the prepared update

Use your cloned Git repository, not a source ZIP folder. Install Node.js 24 and Git first. Stop an existing development server with Ctrl+C.

Download and extract the complete live-try-on update package. Keep `import-live-demo.mjs` and `designit-live-tryon.bundle` together. The helper finds your existing repository, checks its origin and working tree, fetches the required history, verifies the bundle and switches to the new local branch. It never stashes, deletes or pushes your work automatically.

Ubuntu or macOS, assuming the extracted files are directly in `~/Downloads/designit-live-tryon`:

```sh
node "$HOME/Downloads/designit-live-tryon/import-live-demo.mjs" "$HOME/designit-team"
```

Windows PowerShell, with the same folder names:

```powershell
node "$HOME\Downloads\designit-live-tryon\import-live-demo.mjs" "$HOME\designit-team"
```

Use your actual paths if they differ. If the helper reports unfinished work, save that work on its own branch, or run this inside your repository before retrying:

```sh
git stash push -u -m "Backup before live try-on"
```

Keep earlier stashes saved. Do not apply restoration changes over this new branch. If you already have a local `feature/live-mesh-tryon` with different work, the helper stops rather than overwriting it.

After the helper succeeds, open a terminal inside your repository:

```sh
npm ci
npm run check:tryon
npm run dev
```

In PowerShell, use `npm.cmd` instead of `npm` if execution policy blocks `npm.ps1`. Open http://localhost:3000/tryon. You can also open http://localhost:3000/studio and choose Garment, then Test Try-On → Test on Live Webcam or Test on Photo.

`npm ci` installs the pinned OpenCV package. The root postinstall script prepares `/public/static-libs/opencv/opencv.js` and its license. If scripts were skipped, run `npm run sync:opencv`. The same preparation runs before development and production builds. The runtime has embedded WASM and is served locally; it does not download OpenCV from a CDN at runtime.

## Camera, photo and video workflow

1. Choose the garment category: Top/shirt/jacket, Dress/long coat, Skirt, or Trousers/shorts. Category is a manual choice; OpenCV does not infer garment semantics.
2. Choose a garment image, or use the garment already selected in Studio. A tightly framed transparent PNG is preferable. Local PNG/JPEG/WebP files up to 20 MB and 30 megapixels are supported. The working texture is reduced proportionally to at most 2048 pixels per side for rendering; garment analysis uses at most 1024 pixels per side.
3. Review OpenCV's cutout. For an opaque photo, it uses your painted regions if available; otherwise it attempts GrabCut background extraction. Auto extraction can keep a model or remove fabric. Correct the garment regions, import a saved colored region-mask PNG, or supply a better transparent cutout. Turning off background removal preserves an opaque image as a rectangle.
4. In Edit garment regions, mark torso/main garment green, sleeves red, shoulder details yellow, and neckline blue. Use the editor's opening controls where needed. Select Use regions in live fitting to save and close. The model wrapper now includes trousers, shorts and skirt classes in the main garment region.
5. Open Calibrate garment anchors. Upper anchors should sit on the garment's shoulder seams for tops/dresses, or waistband edges for skirts/pants. Confirm waist, hem, cuffs and, for trousers, the crotch. Select an anchor and click the correct point on the cutout, or use the numeric X/Y fields. Coordinates are normalized from 0 to 1. Left/right refers to the image, not the wearer's anatomical side.
6. Choose a person source:
   - Live camera: select Start camera and allow browser permission. Camera access requires localhost or HTTPS. No camera is opened until you select Start camera. Stop camera releases its media tracks.
   - Photo: upload a matching person image. One body analysis is performed; fit sliders and garment-anchor edits reuse that result.
   - Video file: upload a browser-decodable MP4 or WebM, up to 200 MB, and use the video controls to play or pause it. MOV support depends on the browser's codecs. Looping is enabled. Seeking and loops invalidate old results and reset the tracking graphs while retaining initialized models.
7. Stand or select footage with one person facing the camera. Show the relevant joints. Tops require both shoulders. Skirts require hips. Full trousers require hips, knees and ankles. Choose a knee hem for shorts; shorts do not require visible ankles.
8. Show body points to check detection. Show mesh reveals deformation. Mirror whole preview flips the person, garment and overlays together; JSON remains unmirrored. Video playback controls remain outside the mirrored preview.
9. Adjust overall size, length, width/ease, horizontal/vertical offset and hem target. Reset fit adjustments restores category defaults. Missing optional targets preserve garment proportions with an explicit partial-fit message; the fitter does not substitute illustrated demo points.
10. Keep visible hands and face in front restores recognized bare forearms/hands, face and hair over the garment. It is an approximate occlusion layer. Original-shirt cleanup is an optional, experimental photo-only reconstruction; it is disabled by default and is not applied to live video.

If tracking fails, read the error, choose a clearer source or reduce analysis size to 256 pixels, then select Retry tracking. The status shows the actual CPU/GPU analysis time. This includes model setup for the first frame. Hardware GPU inference is attempted where worker WebGL2 is available, with CPU fallback; software-rendered GPU contexts use CPU. Device speed determines analysis frequency. The mesh has its own animation loop and does not recreate geometry or textures for every camera frame.

## Sharing and editing JSON

The worker serializes each body result as JSON before the renderer consumes it. Binary image layers are transferred separately rather than encoded as large JSON arrays.

`body-frame.json` contains `schema: "designit.body-frame"`, `version: 1`, a sequence and monotonic capture timestamp, parsed image dimensions, `coordinateSpace: "normalized-image-top-left"`, `mirrored: false`, MediaPipe's normalized pose joints and visibility, Niya's measured body anchors, optional shoulder-surface points traced from skin/clothing above the joints, relative pose depth (`z`, not metric depth), and a confidence-qualified neck opening measured from visible skin. Shoulder/hip/arm labels in `anchors` are ordered by image side; `pose` retains MediaPipe's anatomical landmark indices.

`garment-anchors.json` contains `schema: "designit.garment"`, `version: 1`, category, processed image dimensions and bounds, source upper/waist/hem pairs, optional sleeve shoulder/cuff pairs a crotch point for trousers, and an optional calibrated neckline with left/right/front points, a traced source curve and a neck-following or shape-preserving fit mode. All points use the garment image's normalized coordinates.

Download the body JSON, garment JSON, region-mask PNG and processed cutout PNG from the JSON panel. Preserve all four files with the original matching person image/crop for repeatable comparisons. Garment JSON alone does not contain a texture or colored region mask. You can import corrected garment JSON after preparing the same category and matching cutout. Import body JSON only with a matching photo; live video gets fresh detections. The earlier Niya `image` + `anchors` JSON format remains supported for photos. It cannot articulate trousers without knee/ankle data, which that older export does not contain.

JSON readers validate schema/version, dimensions, finite points, confidence, coordinate conventions and anchor ordering. Aspect-ratio checks catch incompatible crops but cannot prove that two identically shaped images show the same person or garment. Do not reuse body JSON from a different image just because its proportions match.

## Implementation map

- `src/components/LiveGarmentTryOn.tsx`: shared Studio/standalone UI, camera lifecycle, photo/video uploads, frame scheduling, JSON actions and preview layers.
- `src/components/GarmentAnchorEditor.tsx`: source-anchor calibration by click or numeric fields.
- `src/tryon/schema.ts`: versioned contracts, validation, legacy JSON adaptation and shoulder-surface measurement.
- `src/tryon/garmentCv.ts` and `garment.worker.ts`: OpenCV alpha/mask handling, GrabCut, morphology, contours and source geometry. OpenCV is used for garment preparation; MediaPipe is the learned person detector.
- `src/tryon/tracking.worker.ts`: persistent VIDEO-mode pose and human segmentation models, monotonic timestamps, graph reset after discontinuities and confidence-filtered semantic occlusion labels. Original-resolution person pixels are restored by the main-thread compositor.
- `src/tryon/tracker.ts` and `frameGate.ts`: one in-flight frame, timeout/error handling, response validation and source disposal.
- `src/tryon/meshFit.ts`: category-aware shoulder/waist/hem placement, sleeves, independent trouser legs, adjustments and fold protection. Empty texture gaps do not veto valid fabric-panel deformation. Waist estimates are bounded when a person mask merges arms into the torso.
- `src/tryon/meshRenderer.ts`: persistent Three.js torso, sleeve and collar panels, high-resolution textures, depth-tested surfaces and expiration of stale fits.
- `scripts/sync-opencv.mjs`: local runtime and license preparation from the pinned OpenCV dependency. A small UMD-root shim supports ES module workers; the algorithms and embedded WASM remain unchanged.

The old TensorFlow/BodyPix scripts now load only when the legacy Body Silhouette view is mounted, rather than blocking every page before hydration. That separate legacy view keeps its own implementation. Ads and analytics, if enabled elsewhere in the app, are independent of the new local CV pipeline.

## Checks and team workflow

```sh
npm run check:tryon
npm run build
```

`check:tryon` runs 70 previous overlay regression tests plus 37 live-fit/OpenCV/tracker/quality tests, focused ESLint and strict TypeScript checks including the worker sources. CI runs it for pull requests into main. The production build still inherits the legacy `ignoreBuildErrors` setting; a passing build is not a full-project strict type check.

The local implementation was checked in Chromium with real MediaPipe inference on one public repository photo, a simulated camera stream using that photo, and a generated moving video. Checks exercised photo/camera rendering, camera track release, video playback/seeking/source changes, trouser fitting and hiding the mesh when no person was detected. These are integration checks, not proof of visual accuracy across a garment/body dataset. Physical webcams, Windows/macOS devices, hardware GPU inference and mobile browsers still need team testing.

Once you have reviewed it on your own device, push the new branch:

```sh
git push -u origin feature/live-mesh-tryon
```

Open https://github.com/DadaQuota/designit-team/compare/main...feature/live-mesh-tryon and create a pull request into main. Nothing has been pushed on your behalf. If the earlier photo integration was not merged yet, this branch includes that history too. Review the complete PR diff. The upstream `lavnalla/designit2` repository is unaffected.

## Accuracy limits

This implements a single-person 2D preview for the listed garment families. It cannot guarantee accurate fitting for every garment, body, pose or feed. A single garment image does not reveal hidden surfaces, physical dimensions, material behavior or the back of the garment. Wrap garments, complex layering, side/back views, strong perspective, crossed limbs, occluded joints and unusual silhouettes require additional segmentation, correspondence/depth models, garment topology and validation data. It does not provide clothing-size or body-measurement estimates.

Use the actual assets and devices intended for your demonstration, calibrate source anchors, and compare stills and motion. Treat low confidence, reduced warps and partial-fit messages as limitations to resolve rather than evidence of an accurate fit.

Primary API references: https://docs.opencv.org/4.10.0/d5/daa/tutorial_js_contours_begin.html, https://docs.opencv.org/4.13.0/d4/d76/tutorial_js_morphological_ops.html, and https://developers.google.com/edge/api/mediapipe/js/tasks-vision.poselandmarker.
