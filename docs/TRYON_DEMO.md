# Combined photo try-on demo

Team repository: https://github.com/DadaQuota/designit-team

This integration combines `feature/json-shoulder-fit` at `a5627886f1a5fc4008931243c5ffb3da2f5cd3e4` and `niya-cv-code` at `a1be2c1421fd05e71c5961aa804e94e0f57a11ba`. It retains both histories in a merge commit. Neither source branch needs to be rewritten.

## What is connected

The person photo is resized proportionally to at most 1024 pixels on its long side. The existing browser worker runs human segmentation and MediaPipe pose detection. Niya's `detectBodyAnchors` extracts shoulder joints, outer shoulder edges, hips, waist edges, and visible elbows and wrists. `buildAnchorsJson` produces the shared contract, and `parsePersonLandmarkJson` passes those same normalized points into the shirt fitter. No JSON download and re-upload is required.

The Three.js fitter uses the painted garment shoulders, torso rows and sleeves to place and deform the garment. Hips guide the hem, waist edges guide gentle torso shaping, and available elbows and wrists guide the sleeves. A green/orange overlay shows the body targets for inspection. JSON import and export remain available for repeatable comparisons and collaboration.

Detection, original-shirt cleanup and arm occlusion share the same cached photo analysis. Niya's silhouette-based shoulder-width measurements and Studio debug overlay are also retained in the older photo try-on flow.

## Local setup on Ubuntu, macOS or Windows

Install Git and Node.js 24, including npm. A Python server is not required for this browser-based demo. Other Studio tools may have their own Python requirements.

To import the prepared integration before it is pushed to GitHub, download `designit-tryon-demo.bundle` into your Downloads folder. Open a terminal in your existing `designit-team` repository. Run `git status` and commit or stash your unfinished work first. Then run these commands, which work in Bash, macOS Terminal and PowerShell:

```sh
git fetch origin
git bundle verify "$HOME/Downloads/designit-tryon-demo.bundle"
git fetch "$HOME/Downloads/designit-tryon-demo.bundle" integration/tryon-demo
git switch -c integration/tryon-demo FETCH_HEAD
npm ci
npm run check:overlay
npm run dev
```

Use the actual download path if your browser saved the bundle somewhere else. If `integration/tryon-demo` already exists locally, choose a different new name in `git switch -c`; do not delete your existing work. A bundle is a Git package: this small bundle adds the integration commit and reuses both branches fetched from GitHub. It is not a standalone source ZIP. A fresh local clone works too, provided you clone normally rather than with `--depth` or `--single-branch`.

Once you have reviewed the local demo, stop the server with Ctrl+C and publish the integration branch:

```sh
git push -u origin integration/tryon-demo
```

Open a pull request at https://github.com/DadaQuota/designit-team/compare/main...integration/tryon-demo with `main` as the base. If you used another local branch name, use that name in the push and compare URL. Review the PR and merge it when the team is satisfied. This integration has not been pushed on your behalf.

Open Terminal on Ubuntu/macOS, or PowerShell on Windows. From your local repository, switch to the integration branch after importing it as described in the accompanying installation instructions. Once that branch has been pushed to GitHub, a teammate can use:

```sh
git clone https://github.com/DadaQuota/designit-team.git
cd designit-team
git switch --track origin/integration/tryon-demo
node --version
npm ci
npm run check:overlay
npm run dev
```

If PowerShell blocks `npm.ps1`, use `npm.cmd` in place of `npm`. For example, `npm.cmd ci` and `npm.cmd run dev`.

Open http://localhost:3000/overlay-warp. Each teammate runs their own server. Their localhost address points to their own computer. If Next selects another port because 3000 is busy, use the port printed in the terminal.

No API key, advertising ID, database, or `.env.local` is needed for this page. The garment segmenter's ONNX runtime loads WASM from jsDelivr, so allow network access on first use. Human and pose models are served from the repository's `public/static-libs` directory, and the garment model is in `public/models/garment-segformer`.

## Demonstrating the connected workflow

1. Choose a real person photo. Prefer one person facing forward, shoulders and hips visible, and a plain background. A PNG, JPEG or WebP under 20 MB is supported.
2. Choose a garment image. A transparent PNG cutout gives the cleanest overlay. Loading an ordinary product photo does not automatically remove its background in this page.
3. In Edit Garment Regions, review the automatic result and correct it. Paint the torso green, sleeves red, and shoulders yellow. Use the existing neck/collar controls for the opening. Select Use Garment Mask to save and close the painter. Wait for garment analysis to finish.
4. Select Detect and fit shirt. This runs body detection and immediately passes its result to the mesh fitter. If you already selected Detect body landmarks, the main button instead uses those loaded points.
5. Check the landmark overlay. Shoulders and other paired torso points are connected in green; arm chains are orange. Turn Show body landmarks off for a clear view of the garment.
6. Check the fit status below the placement buttons. It reports which available shoulder, hem, waist and sleeve targets were used. Missing optional body points reduce the fit to the information available.
7. Refine position, size, rotation, waist, hem, length and sleeve controls as needed. Show grid reveals the deformation. Align to shoulders only gives a simpler comparison when expanded landmarks are present.
8. Original-shirt cleanup and crossed-arm layering turn on automatically for a full landmark fit with painted garment shoulders. The checkbox lets you disable them. Cleanup reconstructs pixels heuristically and can look artificial; compare with it off if it distorts the photo.
9. Download landmark JSON to preserve the measured anchors. It includes parsed image dimensions, normalized anchors, pixel measurements and placement metadata. To reproduce a fit, load the same person photo, import the JSON, load the same garment and save the same mask.

Use Load illustrated demo pair for an illustration-only experiment. Its shoulder and leg targets are deliberately fixed. It is not evidence that real-person CV detection succeeded. Pants fitting remains an illustrated experiment and is hidden for real person photos.

## Quality and failure handling

Both shoulders are required. Low-confidence, non-finite or cropped-out shoulder detections are rejected with an explanation. Optional hips, waist and arm joints can be absent. A stalled body worker times out after two minutes, clears pending work and allows another attempt.

Replacing a person invalidates its old points and fit. A delayed detection result cannot attach to a different person. If the garment or saved mask changes during detection, body points are retained but the pending automatic fit is skipped; select the fit button again once the new garment is ready.

JSON proportions must match the person photo, allowing rounding from proportional resizing. This check cannot identify a different photo with the same proportions. Use JSON measured from the exact same image and crop. Coordinates use top-left origin and downward Y; side names follow the image. The renderer handles the conversion to Three.js Y-up coordinates.

## Team development

After the integration branch is merged into main, begin new work from main:

```sh
git switch main
git pull --ff-only origin main
git switch -c feature/your-change
```

Make your changes, run the checks, commit and push your own branch:

```sh
npm run check:overlay
npm run build
git add path/to/changed-file
git commit -m "Describe the change"
git push -u origin feature/your-change
```

Open a pull request into `DadaQuota/designit-team` main. Teammates review and merge there. The upstream `lavnalla/designit2` repository is unaffected. Avoid committing `.env.local`, model caches, `node_modules` or `.next`.

## Validation and remaining limits

The integration passes 70 automated tests, scoped ESLint and strict TypeScript checks, and the Next.js production build. Tests cover the CV-to-mesh data contract, torso and sleeve math, invalid detections, timeout/retry, shared analysis, direct page detection-to-fit actions, and stale results after photo or garment replacement. A local production HTTP smoke check confirms the page, demo images and required model/WASM routes return 200.

A full graphical browser test of real-photo inference and visual fit could not be completed in the build environment. Browser execution was unavailable there. Before a presentation, run the workflow above on the exact laptop/browser and photos you plan to show, including cleanup on/off and one deliberately failed detection. The whole legacy project still has `typescript.ignoreBuildErrors` enabled; the separate strict check covers the overlay dependency tree, and a successful production build does not certify all legacy routes.

This is a 2D photo-overlay demo with heuristic deformation. It does not simulate fabric physics, recover true body measurements or guarantee sizing. Segmentation can be wrong around crossed arms, loose garments, hair, accessories and cropped bodies. Manual region correction and the sliders remain part of the workflow.
