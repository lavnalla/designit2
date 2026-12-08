# General garment fitting: scope and implementation decision

Working branch: `fix/tryon-surface-tabs`. The previously tested correction has been fast-forwarded into this existing branch locally. No remote push or new general-purpose renderer has been performed.

## Required boundary

A dependable general pipeline and guaranteed accurate fitting of every garment from one photograph are different goals. The current application has a four-family 2D garment contract (`top`, `dress`, `skirt`, `pants`), optional neck/sleeve anchors, a textured rectangular grid, and pose/semantic observations. It does not obtain sewing patterns, hidden surfaces, dense body geometry, garment dimensions or material parameters from an upload.

The green-product correction contains no filename or green-channel-specific fitting rule, but it still has assumptions: a light neutral product background, optional closed blue collar annotation and a short downward sleeve layout. Those heuristics are not a substitute for a general garment representation. White fabric on white background, lace, open jackets, draped wraps and layered clothing require different evidence or asset preparation.

## Input decision needed before replacing the renderer

Photo uploads must remain supported:

- Keep the live workflow explicitly as an approximate preview. Use a garment alpha matte, garment-independent label/anchor definitions, configurable attachment regions, confidence-qualified body observations and visible manual correction for uncertain boundaries.
- Use different verified topology/binding presets for different families; do not force a neck or two sleeve panels onto a skirt, cape or open garment.
- Preserve genuine transparency. Treat inferred background removal/openings as editable preprocessing rather than a universal automatic colour rule.
- To seek realistic still-photo results, add a model-backed virtual try-on service behind the Photo tab. This requires selecting and running an actual model/backend, validating supported categories and preserving garment appearance. Merely adding an API interface or a placeholder response is not a working inference engine.
- A single view still cannot guarantee the true hidden geometry, exact fit or material response. Do not advertise this mode as physical sizing or accurate arbitrary-view cloth simulation.

Prepared 3D garment assets may be required:

- Accept a mesh with usable topology, UVs/textures, dimensions, garment attachment/rig information and the relevant material/deformation parameters.
- Fit a body/neck surface from tracking/calibration. Retarget motion to that surface and resolve garment/body and garment/self intersections.
- Render body/cloth depth together and combine camera foreground matting with the resulting visibility. Sparse landmark z values alone are insufficient as a dense occlusion surface.
- Use an asset adapter so renderer and collision logic are independent of a particular T-shirt texture or fixed vertex count. Unknown/invalid topology must fail clearly rather than receive fabricated fitting points.
- A well-prepared asset library can support broad categories. It still does not guarantee accuracy for every mesh, material, pose or tracking failure.

The input choice changes both the product flow and data/backend requirements. No claim is made that either replacement is implemented yet.

## Acceptance before broad coverage claims

Use a representative dataset spanning short/long sleeves, sleeveless garments, crew/V/open necks, open jackets, dresses, skirts, trousers and any explicitly supported draped/layered styles. Include white, black, patterned, reflective and translucent materials; genuine-alpha and opaque product images; cropped and full bodies; turns, raised/crossed arms, occlusion and changing lighting.

Evaluate visible garment coverage, boundary quality, neck/seam alignment, foreground ordering, folds/intersections, texture/detail retention, frame alignment, latency and camera lifecycle. Compare rendered frames to annotated examples and human visual review. A passing JSON/triangle test or zero enclosed holes is useful evidence but does not establish realistic general fitting.

Keep Live and Photo as separate tested workflows, with clear supported inputs and fallback states. Pause uncertain tracking instead of claiming a fit to missing joints. Preserve native source detail and report the actual capture/render/model sizes.

## Continue on the existing team branch

If the previous correction bundle has already been imported, and both local branches exist with a clean working tree:

```sh
cd "$HOME/designit-team"
git status
git switch fix/tryon-surface-tabs
git merge --ff-only fix/green-shirt-fit
git push -u origin fix/tryon-surface-tabs
```

The fast-forward incorporates the correction into the original shared branch without rewriting its history. If Git reports divergent branches or unfinished changes, retain the work and review the actual status rather than forcing or resetting. This publishes the existing correction; it is not a universal fitting release.

## Primary references

- MediaPipe Pose Landmarker: https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker — pose landmarks/world landmarks and optional segmentation, rather than garment geometry.
- HOOD author implementation: https://github.com/Dolorousrtur/HOOD — a broader clothing-dynamics research implementation whose inference workflow requires garment/body mesh or pose data. This is a reference for the input distinction, not a selected or integrated production dependency.
