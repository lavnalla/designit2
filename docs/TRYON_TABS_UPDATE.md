# Try-on tabs and continuous-surface update

Repository: https://github.com/DadaQuota/designit-team

Branch: `fix/tryon-surface-tabs`. This is a local update based on the previous quality branch. Nothing has been pushed automatically. It includes the earlier live fitting and photo integration work.

## What you can open

- Home page: the new Live Try-On and Photo Try-On buttons sit beside the existing hero actions, in the same navy, white and gold styling. Other home sections retain their existing design.
- `/tryon?mode=live`: Live Try-On tab, with camera/video and the existing live-component photo source.
- `/tryon?mode=photo`: Photo Try-On tab, containing the original combined Three.js/OpenCV still-photo workflow. It has the original garment region painter, body detection, landmark JSON import/export, fit actions and manual warp controls. It is not simply the live camera component set to photo mode.
- `/overlay-warp`: retained as a standalone route to that same original photo component.

The tabs support mouse/touch, Left/Right arrows and Home/End keys. Switching tabs releases an active camera and unmounts that mode. Save an image or JSON before switching: unsaved uploads and preview adjustments are cleared.

## Install the prepared update

1. Stop the development server with Ctrl+C. Install/use Node.js 24 and Git.
2. Extract the entire `designit-tryon-tabs-update.zip` into `Downloads/designit-tryon-tabs-update`. Keep the helper and bundle beside one another. The ZIP is an update package; it is not the folder in which to run npm or Git.
3. Open your actual cloned repository, usually `~/designit-team`, and inspect your work.

Ubuntu or macOS:

```sh
cd "$HOME/designit-team"
git status
git remote -v
```

Windows PowerShell:

```powershell
cd "$HOME\designit-team"
git status
git remote -v
```

Origin should point to `DadaQuota/designit-team`. Upstream, if configured, can continue to point to `lavnalla/designit2`.

4. If you have unfinished changes, commit them on their current branch or save a backup before switching:

```sh
git stash push -u -m "Backup before try-on tabs update"
```

Do not discard files with a reset/restore command. Keep your stash saved. Do not immediately reapply old renderer files over the update; inspect and merge your own changes afterward.

5. Import the update. Ubuntu/macOS:

```sh
node "$HOME/Downloads/designit-tryon-tabs-update/import-surface-tabs.mjs" "$HOME/designit-team"
```

Windows PowerShell:

```powershell
node "$HOME\Downloads\designit-tryon-tabs-update\import-surface-tabs.mjs" "$HOME\designit-team"
```

Substitute your actual paths. The helper checks the clone's origin and clean working tree, fetches origin, verifies the bundle and switches to the new local branch. It does not delete, stash, merge or push work. If that branch already contains different local work, it stops instead of overwriting it. If a bundle prerequisite is missing, check your origin/network, run `git fetch origin`, then retry. The prerequisite is the team's earlier `integration/tryon-demo` commit.

6. In the cloned repository:

```sh
npm ci
npm run check:tryon
npm run dev
```

On PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`.

7. Open http://localhost:3000 and use either new hero button. No special URL entry is required. Camera permission is requested only after Start camera. Localhost or HTTPS is required for camera access.

## Test live fitting

1. Upload the original, highest-resolution garment image. Do not reuse an older exported cutout if the old version already deleted fabric or reduced the image: those pixels cannot be recovered from that file.
2. A transparent PNG with a correct cutout is preferable. It now keeps its original alpha edges and detached details up to a 4096-pixel long side. A painted magenta opening is still an explicit instruction to remove pixels. Opaque photos still need background extraction or a correct painted cutout; review those masks for missing fabric.
3. Import/repaint the garment regions and regenerate garment JSON. Region colors drive fit proposals and layering. They no longer split the visible garment into separately masked render meshes.
4. Check upper, waist, hem, sleeve and neckline anchors in the calibration editor. Choose the appropriate category and hem target.
5. Keep Preview detail at Full to retain up to a 3840-pixel person-source long side. Detection uses a separate 640-pixel analysis input by default. Balanced preview detail uses up to 1920 pixels if GPU/memory performance is poor. Analysis size controls detection cost, not the RGB detail limit.
6. Restart the camera after changing Preview detail. The browser requests a capture size based on that choice, but the camera can supply less. Read Source, Preview, Analysis and Garment texture dimensions in the UI.
7. A small camera feed no longer forces the garment itself into a tiny on-page canvas: cloth rendering also accounts for display size and pixel density within the detail budget. The person image and export still retain only the detail actually captured.

The stable default restores measured hands/head and does not restore approximate forearm or neck masks over fabric. Body layering offers experimental bare-forearm restoration if needed for crossed arms. You can disable the foreground layer entirely to compare the mesh. Low-confidence regions or segmentation errors can still require a better image/pose.
8. Use Download full-resolution preview to inspect the actual output instead of judging only the smaller on-page preview. It exports the matched source, garment and enabled foreground/cleanup layers at the preview buffer dimensions, without debug points or mesh lines. The live mesh wireframe is included if Show mesh is on: turn it off for a clean export.

The renderer redraws only when a matched frame, fit, view size or debug setting changes; it does not repaint an unchanged 4K image at 60 Hz. A saved-mask import also copies explicit openings before transferring the mask to the worker.

The video preview advances when a matched analyzed frame is ready. The garment now stays with that frame until its replacement, rather than vanishing on an arbitrary timeout between replies. No-person results, errors, stops and source changes still clear the fit. This approach prioritizes alignment; slow devices may show a low frame rate. 4K increases memory and compositing cost.

## Test the original photo workflow

1. From Home, choose Photo Try-On. You can also switch to that tab within the fitting room.
2. Upload a person photo and a garment, or load the illustrated pair to check basic controls. The garment editor opens as in the earlier workflow. Review the regions, save/use the mask, or cancel the editor to inspect an already-transparent cutout.
3. Choose Detect and fit shirt for a real photo. The illustrated pair uses its explicitly labeled demo alignment instead. Importing the matching body JSON is optional.
4. Review body points and refine the original fit and warp sliders. The photo renderer now uses an 80×96 grid and a drawing buffer based on the source photo, up to a 3840-pixel long side. Layout coordinates remain 600 pixels wide, preserving the original fitting math.
5. Experimental shirt cleanup and crossed-arm layering are off by default. They can alter the source and may introduce occlusion errors. Enable them only when their result improves your particular still photo. Restored arm RGB now comes from the original person image, rather than enlarging a small captured RGB layer.
6. Download photo preview at source detail exports the composited still without UI/debug markers. Save matching JSON/masks separately for team reproduction.

## What changed in the renderer

The old implementation drew four overlapping, alpha-masked copies of the same garment grid. The new live renderer uses one continuous geometry and one color surface. Semantic part masks never become material cutout boundaries. The assembled warp is checked after torso, sleeves and collar proposals are joined, so a seam cannot introduce an unchecked inverted triangle. Unsafe articulation is reduced with a visible status message.

Automatic neckline estimation no longer removes source texture pixels. The source silhouette or an explicitly painted opening defines transparent fabric. The color pass preserves the source image's colors instead of adding a second lighting pass to an already photographed garment.

Body occlusion is also conservative: head/hair labels must fall in the head area, hand restoration uses a smaller wrist neighborhood, and optional forearms need higher confidence. Broad neck masks cannot punch through covered fabric. These changes reduce false cutouts; they do not create true per-pixel 3D depth.

## Checks and limits

`npm run check:tryon` passes 70 overlay tests and 40 live/OpenCV/tracker/quality tests. It covers overlay regressions, live/OpenCV/tracker tests, post-assembly triangle checks, stable foreground behavior, focused lint and strict TypeScript. Production validation uses `npm run build -- --webpack`; the existing default Turbopack Google-font import issue is avoided with that explicit flag. The homepage retains its existing image optimization lint warnings. The legacy build still skips full-project TypeScript errors, so keep the focused strict checks.

The browser validation exercises both home links, keyboard tabs, the original illustrated photo flow, real body inference, a simulated camera and release on tab switch. A 3000×4000 test photo produces matched 2880×3840 source/mesh/foreground buffers; a vector-rasterized 4096-pixel garment tests the larger texture budget. The high-resolution person fixture is a resampled repository photo, so this checks the pixel budget rather than inventing new photographic detail. The rendered garment layer had zero enclosed transparent holes in that test. Production checks also exercised video playback/seeking, trouser fitting, hiding the mesh when no person was detected, mobile home navigation and the original photo export. These checks are not proof of accuracy across all garments, bodies or devices.

A small source image or low-resolution camera cannot acquire genuine extra detail through an export setting. A single flat garment photo still does not supply hidden fabric, a complete 3D collar or cloth collision behavior. Collar fitting remains approximate and extreme poses can be limited to preserve a continuous surface. Original clothing remains visible outside the new garment's coverage. Physical webcams, hardware GPUs, mobile devices, side/back views and diverse body/garment combinations still need team validation.

## Share after reviewing locally

```sh
git push -u origin fix/tryon-surface-tabs
```

Open https://github.com/DadaQuota/designit-team/compare/main...fix/tryon-surface-tabs and review the full PR. This branch includes earlier unmerged live/quality work. If your main branch contains squash merges of that work, resolve the history before merging. Push only to origin. The original `lavnalla/designit2` upstream is unchanged.
