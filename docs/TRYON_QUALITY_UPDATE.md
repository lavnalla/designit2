# Try-on quality and collar update

Superseded by [TRYON_TABS_UPDATE.md](TRYON_TABS_UPDATE.md), which replaces the multi-panel renderer and adds home-page buttons and Live/Photo tabs. The instructions below describe the earlier quality package.

Repository: https://github.com/DadaQuota/designit-team

New local branch: `fix/tryon-quality-collar`, based on `feature/live-mesh-tryon`. Nothing has been pushed automatically. This update includes the previous live implementation and the combined photo-demo history.

## What changed

- The preview keeps source detail up to a 1920-pixel long side. Render textures keep original garment detail up to 2048 pixels. These limits do not invent detail in a small input image.
- The person image, garment fit and foreground mask now use the same captured frame. Previously a small, older RGB body layer was drawn over current video, producing softness and ghosting.
- Body segmentation transfers confidence-qualified semantic labels instead of low-resolution RGB. The compositor restores original-resolution face, hair and hands. New sleeve regions cover forearms; front collar fabric can cover neck pixels below the opening. Relative pose depth suppresses limbs detected behind the torso. The result remains an approximate segmentation/depth composite.
- Torso, sleeves and collar use independent mesh panels. A sleeve fold limit no longer cancels the entire torso/neck warp. Fabric panels share a pinned seam neighborhood, have depth testing and depth writes, and use surface normals for mild lighting.
- Source neckline points and an actual sampled source curve are included in garment JSON. Visible neck skin provides a target opening independently from the shoulder pins. Local collar geometry receives curvature/depth. The neckline editor can correct the source curve or preserve a deep V/scoop opening.
- Collar/shoulder painted parts contribute to upper garment geometry. Resting arms are excluded from waist width estimates where possible. Crossed or unreliable waist observations are dropped.

## Install on Ubuntu, macOS or Windows

1. Stop the running server with Ctrl+C. Keep your existing clone; do not run Git commands inside an extracted source ZIP.
2. Extract the complete `designit-tryon-quality-update.zip` into a folder named `designit-tryon-quality-update` in Downloads. Keep the helper and bundle together. Node.js 24 and Git must be installed.
3. Open a terminal in your cloned repository and inspect your work:

```sh
cd ~/designit-team
git status
```

Windows PowerShell uses `cd "$HOME\designit-team"`. Substitute your actual clone path on any operating system.

4. If there are unfinished changes, commit them on their current branch, or save them safely before switching:

```sh
git stash push -u -m "Backup before try-on quality update"
```

Do not run a restore/reset command to clear the work. The stash stays saved; do not immediately reapply an older renderer over this update.

5. Import the prepared branch. Ubuntu/macOS:

```sh
node "$HOME/Downloads/designit-tryon-quality-update/import-quality-update.mjs" "$HOME/designit-team"
```

Windows PowerShell:

```powershell
node "$HOME\Downloads\designit-tryon-quality-update\import-quality-update.mjs" "$HOME\designit-team"
```

The helper checks the clone's origin, requires a clean working tree, fetches origin, verifies the bundle and creates/switches the local quality branch. It never deletes, stashes, merges your own changes or pushes. If the same branch already has different work, it stops; retain that work and choose another branch name for a manual import. A missing prerequisite means the required team integration history has not been fetched. Check your origin and network, then run `git fetch origin` and retry.

6. In the repository, install and check:

```sh
npm ci
npm run check:tryon
npm run dev
```

PowerShell: if `npm.ps1` is blocked, use `npm.cmd` for these commands. Open http://localhost:3000/tryon. Studio's garment try-on uses the same component.

## Check the improved preview

1. Re-upload the original garment and its region mask. Regenerate its garment JSON: older JSON can contain narrower shoulder estimates and no neckline curve. Merely loading old JSON will not acquire the new source measurements.
2. Prefer a sharp transparent garment image with an empty neck opening. Inspect/correct the cutout and source region labels: green body, red sleeves, yellow shoulders, blue neckline. Incorrect labels still lead to incorrect articulation.
3. Expand Calibrate garment anchors. Check shoulders, waist, hem and cuffs. For a crew neckline, choose the neck-following fit. For a deep V/scoop, choose shape preservation to avoid forcing its design into a crew neck. Enable neckline calibration if automatic detection did not find an opening.
4. Check neckline left, right and front points. The front point lies at the lowest front opening; left/right lie where the opening meets the neck sides. Manual edits replace the traced curve with the calibrated three-point curve. Disable neckline fitting for a garment without an appropriate opening.
5. Load a clear front-facing person photo first. Show body points and mesh to inspect measurements. The neck must have visible skin and confident mouth/shoulder detection. A covered/uncertain neck pauses collar wrapping instead of inventing a target.
6. Adjust Neck opening ease to control opening width, and Collar depth to control the shallow raised surface. These are preview controls, not physical measurements. Keep the garment's overall size and offsets close to the measured fit.
7. Check the status message and actual source/analysis/texture dimensions. Increasing analysis size may improve mask boundaries at the cost of speed. It does not increase original image detail.
8. Test camera or video. Wave a bare hand in front of the torso, move an arm behind it, raise/lower elbows, and turn slightly. Confirm that new sleeves cover the intended forearm areas while hands/face remain visible. Inspect collar and sleeve seams in still frames as well as motion. Low confidence and warp-limit messages identify cases needing better source calibration or a less extreme pose.

The video preview deliberately advances when an analyzed frame is ready. This keeps the HD image and mesh aligned but can reduce apparent frame rate on a slow CPU. It is not a claim of real-time 30/60 fps. Camera resolution is requested at 1920×1080 where available; the actual device/browser can return less.

## Limits that remain

A single flat garment photo does not contain the back of the collar, thickness, hidden fabric, physical dimensions or material behavior. This update gives the visible front a curved, depth-tested 2.5D surface. It is not a reconstructed 3D garment or cloth simulation. Complex collars, strong rotations, self-intersections and overlapping body parts can still look wrong.

Accurate wraparound fitting needs a garment mesh with collar topology, a fitted body/neck surface, reliable depth/occlusion, material parameters and collision handling, or a validated learned virtual-try-on pipeline. Shoulder landmarks and JSON alone cannot supply those missing surfaces.

The person's original clothing remains visible outside the new garment's coverage, including exposed shoulders, shorter sleeves or deep necklines. Experimental photo cleanup is optional and approximate; it does not remove original clothing from live video. Low-resolution semantic boundaries can still be imperfect even though the restored RGB pixels are high resolution. Uploaded body JSON has no accompanying live segmentation and therefore cannot restore measured occlusion by itself.

## Verification scope

Chromium checks used actual MediaPipe inference on a repository person photo and a simulated camera. The detail check confirmed matching 1440×1920 person, garment and foreground canvases from a higher-resolution source, with a 1600-pixel original garment texture and 288×384 body analysis. Neck skin was measured with approximately 0.87 confidence. These are integration/detail checks, not a visual-accuracy benchmark. The reviewed illustrated-shirt preview still has an approximate collar, source clothing visible around its coverage and some local distortion. Physical cameras, hardware GPUs, mobile browsers and diverse garments/bodies need further testing.

## Review and share

Run `npm run check:tryon` and `npm run build -- --webpack` before opening a PR. The focused check passes 70 previous overlay tests and 37 live-fit/OpenCV/tracker/quality tests, plus focused ESLint and strict TypeScript. The production build passes with Webpack. The default Turbopack build encountered an existing Google-font import resolution error in this environment; use the explicit Webpack command for this review. The legacy production build skips full-project TypeScript errors; the focused strict checks remain necessary.

After checking your own demo assets and camera, push only to your team repository:

```sh
git push -u origin fix/tryon-quality-collar
```

Open https://github.com/DadaQuota/designit-team/compare/main...fix/tryon-quality-collar and review the complete diff. If the earlier live branch has not been merged, this PR includes it. If it has been merged with a squash, resolve the history carefully before merging. Do not push this branch to upstream; `lavnalla/designit2` is unaffected.
