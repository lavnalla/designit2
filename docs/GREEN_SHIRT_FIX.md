# Product-shirt fitting correction

Repository: https://github.com/DadaQuota/designit-team

Branch: `fix/green-shirt-fit`, based on the previous home-page/Live/Photo tabs update. Nothing is pushed automatically. The home-page links and both tabs remain available.

## What the supplied files revealed

The original green product image is 800×897 pixels and fully opaque. Its checkerboard is printed into the image; it is not a transparent background. The earlier cutout retained white squares along the silhouette. Raising an output resolution limit cannot recover photographic detail beyond this source.

The saved region mask also labels the green inside/back of the collar as torso fabric. The earlier source neckline followed the top/back edge, placing its front at about source row 68. The front inner rim is around row 123. That mismatch stretched the back of the product collar toward the chin while leaving the actual front rim behind.

The old source shoulders lay inward of the red sleeve/green torso contacts. Source sleeve cuff calibration also favored the bottom corner rather than the centre of the short cuff edge. Finally, thresholding antialiased/compressed label colours could create alpha gaps at the borders between garment parts.

The supplied body JSON has reliable shoulders and neck, but its hips, elbows and wrists are cropped or too uncertain. This should produce a fitted upper garment with paused sleeve motion, rather than invented arm bends.

## Corrections

- Transparent region-mask alpha now defines the silhouette independently of exact part colour. Blended red/green boundary pixels remain fabric. Small segmentation cracks are closed for opaque painted product images; explicit painted openings are preserved.
- Light neutral background remnants are removed in a narrow boundary band for coloured/dark opaque product sources. Bright neutral garments bypass this colour heuristic, and genuine-alpha inputs bypass neutral cleanup. Review opaque white/patterned garments carefully and prefer a genuine transparent cutout.
- Transparent texture RGB is padded with adjacent fabric colours, preventing white background colours from bleeding back into the silhouette during interpolation or mipmapping. This does not change alpha or invent image detail.
- Source shoulders use sleeve/body seam contacts. Short downward sleeves use the centre of their cuff edge. Other sleeve layouts keep their existing calibration and can be edited manually.
- A closed blue collar ring provides an estimated front inner opening. Its colour evidence is fitted to a smooth round curve. The product's inner/back fabric above that curve can be cut out with the new calibration checkbox. This is optional and reversible while working from the original source.
- The target front neckline now stops at the lowest observed neck-skin row. It no longer adds a fixed width-based dip onto the person’s existing shirt. Previously exported body JSON retains its old estimate; use fresh live tracking to obtain the corrected measurement.
- The upper fabric is reparameterized from its neckline/shoulder boundary to the waist instead of applying a small displacement bump at the collar. This avoids crushing the row of fabric immediately below the neckline.
- Sleeve safety limits now fall back toward an already fitted neck/torso surface. An arm limitation no longer resets the neckline. Missing arm joints leave the sleeve with the torso fit and produce an explicit paused-motion status.
- Saved masks can be imported as PNG or WebP. Downloaded masks and cutouts reflect the current opening cutout.

## Install on Ubuntu or macOS

Stop the development server with Ctrl+C. Extract the full `designit-green-shirt-fix.zip` into `~/Downloads/designit-green-shirt-fix`. Keep the helper and bundle together.

```sh
cd "$HOME/designit-team"
git status
```

Save any unfinished work on its current branch before importing. You can commit your own reviewed files, or save a temporary backup:

```sh
git stash push -u -m "Backup before product-shirt fitting fix"
```

Then import into the existing clone:

```sh
node "$HOME/Downloads/designit-green-shirt-fix/import-green-shirt-fix.mjs" "$HOME/designit-team"
npm ci
npm run check:tryon
npm run dev
```

Use your actual clone/extraction paths if different. The helper requires Node.js 24, checks your origin and working tree, fetches origin, verifies the bundle and creates/switches the new local branch. It never automatically deletes, stashes, merges or pushes your work. Its prerequisite is the previous `fix/tryon-surface-tabs` update (`8ca93f6`); import that update first if it is missing from your clone. Keep existing stashes saved instead of applying older renderer files over the new branch.

## Install on Windows PowerShell

```powershell
cd "$HOME\designit-team"
git status
```

Save unfinished work if necessary, then run:

```powershell
node "$HOME\Downloads\designit-green-shirt-fix\import-green-shirt-fix.mjs" "$HOME\designit-team"
npm.cmd ci
npm.cmd run check:tryon
npm.cmd run dev
```

## Reprocess this garment

1. Open http://localhost:3000 and select Live Try-On.
2. Upload the original green product image with the printed checkerboard. A previously damaged cutout cannot restore fabric that has already been erased.
3. Keep Remove opaque background enabled, then import the supplied region mask (PNG or WebP). Wait for preparation to finish before starting the camera.
4. Open Calibrate garment anchors. Check that the upper anchors sit near the sleeve seams, and that the orange neckline follows the front inner rim. Cut out neck opening should be enabled automatically for this closed collar. The calibration preview shows the area being cut. Adjust the points if the estimate does not match your source; disable the cutout for a garment that has no real opening.
5. Do not re-import the old `garment-anchors.json` as the corrected result. It contains the back-collar curve and old source anchors. Reprocess the original source, then download newly generated garment JSON, mask and cutout together.
6. Keep Body layering on Hands and head · stable initially. Experimental bare-forearm restoration can still be wrong where segmentation or depth is uncertain. Compare with foreground layering disabled to distinguish a source/mesh issue from body masking.
7. Show both shoulders. For sleeve motion, include elbows or wrists clearly in the frame. With a close bust crop, the status should explain that sleeve motion is paused and hip/waist targets are unavailable. It does not infer reliable joints outside the image.
8. Inspect a still frame and the full-resolution export before testing motion. The original source is only 800×897; the larger canvas preserves that input rather than turning it into genuine 4K fabric detail.

The original Photo Try-On tab retains its earlier workflow. You can use the corrected cutout from the Live tab there, but these source-preparation and live-surface changes are in the shared live/Studio garment component.

## Validation and remaining limits

Validation uses the supplied original image, mask and body JSON locally. The processed green cutout retains zero light-neutral background pixels under the test criterion (alpha at least 128, minimum RGB at least 180, channel spread at most 24). The opening is transparent where the old product's back fabric remained. The source front rim moves from about row 68 to about row 123, and source shoulders are corrected toward the sleeve seams.

The exported body frame is replayed against a neutral test background to inspect its geometry without claiming it is a new recording of the user's webcam. A separate real, cropped repository photo exercises actual pose/segmentation inference with a measured neck and no visible hips. Synthetic arm-pose tests verify positive triangle areas and preservation of the fitted neckline when sleeve articulation is limited. Regression tests also cover mask colour transitions, fringe cleanup, transparent RGB padding and closed/open collar detection.

The focused test suite passes 115 tests (70 overlay and 45 live/OpenCV/tracker/quality tests). Run `npm run check:tryon` and `npm run build -- --webpack` before a PR. The focused checks include strict TypeScript and ESLint; existing home-image lint warnings remain. The explicit Webpack build avoids the earlier Turbopack font-import issue. The legacy full build still skips full-project TypeScript errors, so the focused strict checks are necessary.

This is still deformation of one garment image, not a complete 3D garment or collision simulation. Original clothing can remain visible outside the new garment or inside a lower neckline. Long hair, extreme turns, hidden arms, loose layers and ambiguous white-background/white-fabric boundaries still need review. The provided JSON cannot verify live temporal tracking or per-pixel occlusion on the user's physical webcam; that needs a fresh on-device test. No claim is made that the result is physically accurate for every garment or person.

## Push the corrected branch after local review

```sh
git push -u origin fix/green-shirt-fit
```

Open https://github.com/DadaQuota/designit-team/compare/main...fix/green-shirt-fit for team review. This branch includes the previous Live/Photo tabs history. Review the full diff if earlier updates have not yet been merged. The original `lavnalla/designit2` upstream is unchanged.
