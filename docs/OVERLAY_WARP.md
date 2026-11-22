# Overlay warp lab

Open `http://localhost:3000/overlay-warp` after `npm run dev`. The page is independent of Studio's existing try-on renderer.

## Use the experiment

1. Load the illustrated demo pair, or choose a person photo and a garment image (PNG, JPEG, or WebP, at most 20 MB per file).
2. Use a transparent garment PNG to avoid putting a rectangular photo background over the person.
3. Choose **Edit Garment Regions** to open the existing GarmentPartPainter. Its initial auto-detection can download/run the clothing model. Correct the mask and choose **Use Garment Mask**.
4. Inspect the displayed part bounding boxes, torso rows, neckline/shoulder anchors, and curves. These coordinates are in the ORIGINAL garment image, while the overlaid SVG scales them for display.
5. Use **Align to demo shoulders** to exercise the original mock-pose placement formula. Red markers are fixed fractions of the person image, not detected joints.
6. Change placement and warp sliders. **Show grid** switches the material to wireframe so its triangles are visible. **Reset warp** resets waist, hem, and slope while keeping placement.

The demo assets are illustrations, not a real person scan or a fitting benchmark. They allow basic rendering checks without uploading personal photos or waiting for a vision model.

## Current architecture

- `app/overlay-warp/page.tsx`: original supplied prototype, integrated with upload/resource/error handling.
- `src/lib/garmentBounds.ts`: supplied helper, including a guard for a one-pixel-high mask's percentages.
- `src/lib/overlayWarp.ts`: extracted pure versions of the prototype's mock alignment and vertex-warp formulas, used by the page and regression tests.
- `src/components/GarmentPartPainter.tsx`: reused without changing its existing Studio callers.
- Three.js is the only added runtime dependency. `@types/three` is a development dependency. Both exact versions are in the lockfile.

The renderer uses an orthographic camera and a 20-by-20 subdivided plane with the garment image as a texture. Uploaded image URLs remain alive while the painter needs them, and are released when replaced or when the page unmounts. Geometry, material, texture, and renderer are disposed on scene replacement.

## Coordinates and limitations

The preview caps its logical width at 600 pixels and preserves the person's aspect ratio. CSS scales the photo, canvas, and mock markers together. The plane uses y-up Three.js coordinates; placement sliders and mock pose use y-down image coordinates, so the rotation sign is inverted when applied to the mesh.

`x`/`y` are normalized preview placement. `scale` is garment width relative to preview width, not centimeters. Garment helper coordinates are original garment pixels. Its `*Percent` values are 0–100.

The helper's row profiles and curves are currently visualized ONLY. They do not drive the mesh. The original broad waist/hem/slope functions still move a rectangular grid; there is no body detector, occlusion solution, calibrated sizing, cloth simulation, or integrated Studio try-on replacement in this route. The helper's green torso mask does not include all neckline/shoulder label pixels, and its geometric anchor rules remain heuristics adapted from the original project.

## Browser smoke checks

1. Open the route with no images: it should show explicit not-loaded status, a compact placeholder, and disabled placement/warp controls. It must not show zero profiles or failed-detection labels before a mask is saved.
2. Load the demo pair: the button should show loading feedback, then the person and textured garment should appear. Garment analysis remains pending until a mask is saved; loading photos alone does not run it.
3. Move all placement sliders: the garment should move independently over the person.
4. Change each warp slider, toggle wireframe, and reset: the geometry should update, and reset should restore the original geometry without accumulated distortion.
5. Change window width, including a phone-sized viewport: the photo, canvas, and red markers should stay aligned and the preview should fit its container.
6. Upload a different image pair: no geometry or labels from the previous garment should reappear.
7. Mark/save garment parts, then immediately load a different garment: late analysis results must not attach to the new garment.
8. Try an invalid or oversized file: a readable error should appear, with the previous valid image retained.
9. Navigate away and back repeatedly: no duplicate WebGL canvases should accumulate.

`npm run test:overlay` covers mask measurements, anchor extraction, empty/failed masks, one-row percentages, neutral warp, waist/hem/slope behavior, and scale-independent normalized demo placement. It also server-renders the real page to check its unloaded state and disabled control group. These checks do not download model files or assert visual fitting quality.

## Next integration milestone

Agree on typed body anchors from the vision owner, explicitly recording image ID, dimensions, origin, y direction, and mirroring. Replace mockPose through that interface. The graphics owner can then use the measured garment rows/profiles to deform the mesh and fit corresponding garment/body anchors. Keep that change separate from this baseline so its effects can be reviewed and tested.
