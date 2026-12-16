# Garment-photo workflow update

Repository: https://github.com/DadaQuota/designit-team

Branch: `fix/tryon-surface-tabs`. Continue on this branch; do not create a replacement branch or push to `upstream`.

## What this update changes

- Keeps the Live and original Photo try-on tabs and the matching home-page buttons.
- Adds a separate cutout editor to Live: remove background/openings, restore original fabric, undo, and apply. Keyboard users can enter a normalized brush position and apply a brush stroke.
- Keeps alpha coverage separate from colored part labels. A corrected alpha mask overrides inferred background removal and guessed opening cuts. Original transparency is an upper limit: pixels missing from the original transparent source cannot be reconstructed.
- Makes light neutral edge cleanup optional and off by default. It can help the supplied dark/colored product photo with pale checkerboard remnants, but can also remove pale trim. Review it before accepting.
- Adds Custom silhouette placement at shoulders or waist/hips. It retains the photo outline instead of assuming every garment has a crew collar and two sleeves. This is proportional placement; use the existing garment family for articulation when appropriate.
- Retains original image color and alpha up to a 4096px longest side, with separate lower-resolution CV analysis. The preview uses up to 3840px source detail, depending on camera and GPU. A small input photo cannot become genuinely sharper through a larger canvas.

This remains a photo-based visual preview. It does not guarantee correct 3D drape, hidden surfaces, physical sizing or accurate fit for every garment/person. Custom mode does not synthesize folds or a new collar view.

## 1. Prepare your local repository

Use Node.js 24, npm included with Node, and Git. Open a terminal in your existing cloned repository, not the extracted update folder. Stop any running development server with Ctrl+C.

Ubuntu / macOS:

```sh
cd "$HOME/designit-team"
node --version
git status
git remote -v
```

Windows PowerShell (adjust the path if your clone is elsewhere):

```powershell
cd "$HOME\designit-team"
node --version
git status
git remote -v
```

Origin must point to `https://github.com/DadaQuota/designit-team.git` or its SSH equivalent. The original `lavnalla/designit2` repository may remain as upstream. These steps do not write to it.

If `git status` shows unfinished changes, save them before importing. Commit intentional changes on their current branch, or save a temporary backup including untracked files:

```sh
git stash push -u -m "Before photo workflow update"
```

This does not include ignored files. Retain any separate local configuration/private files. Do not delete your work or use a hard reset. Keep this ZIP and extracted update outside the clone.

## 2. Import into the same existing branch

Extract `designit-photo-workflow-update.zip` completely. Its top-level folder is `designit-photo-workflow-update`. The bundle and importer must stay beside each other. Do not run the importer directly inside the compressed ZIP.

Ubuntu / macOS:

```sh
node "$HOME/Downloads/designit-photo-workflow-update/import-photo-workflow.mjs" "$HOME/designit-team"
```

Windows PowerShell:

```powershell
node "$HOME\Downloads\designit-photo-workflow-update\import-photo-workflow.mjs" "$HOME\designit-team"
```

Adjust the extracted folder path if your archive app adds an extra parent folder. If Node says MODULE_NOT_FOUND, locate the actual importer file in your file manager and use that exact path. The final argument is your existing Git clone.

The importer verifies your repository and bundle, fetches origin, and switches to `fix/tryon-surface-tabs`. If your local branch is an ancestor of the update, it fast-forwards that same branch. If it already contains this update, it keeps its newer commits. If the same branch exists only on origin, it checks that history before creating a local tracking copy. If work has diverged, it stops without resetting, force-pushing, deleting or stashing anything. Bundle objects may have been fetched, but your working branch remains unchanged on that stop.

This incremental bundle requires the earlier tabs update commit `8ca93f61ada97a07d958e4035853a9191e643454` and its ancestors already present. The importer fetches origin for missing shared history. If bundle verification still reports missing prerequisites, obtain the earlier tabs update or fetch the branch that contains it; a source ZIP is not a substitute for Git history.

Optional `--offline` skips fetching origin when all prerequisites are already local. It is not a workaround for missing prerequisite commits.

## 3. Install, verify, run

Run these inside the clone after the importer succeeds:

```sh
git branch --show-current
npm ci
npm run check:tryon
npm run dev
```

The branch should be `fix/tryon-surface-tabs`. On Windows, if PowerShell blocks npm.ps1, use `npm.cmd ci`, `npm.cmd run check:tryon`, and `npm.cmd run dev`. Do not change system execution policy just to run npm.

Open http://localhost:3000. Choose Live Try-On or Photo Try-On on the home page. Direct links remain http://localhost:3000/tryon?mode=live and http://localhost:3000/tryon?mode=photo. Switching tabs releases the live camera and clears unsaved session inputs.

An optional production check is `npm run build -- --webpack`. The repository's current Turbopack/font setup can fail independently; Webpack was used to validate this update.

## 4. Prepare a garment photo

1. In Live Try-On, choose a garment-only photo. Prefer a sharp, front-facing product photo with genuine transparency. A visible checkerboard in a JPEG/opaque WebP is actual background pixels.
2. Select Top, Dress, Skirt or Trousers when its existing articulation model is suitable. For unfamiliar silhouettes, open/draped styles or when an articulated fit tears/looks wrong, choose Custom silhouette. Custom preserves the flat photo shape and does not infer cloth behavior.
3. Automatic OpenCV background removal is an initial estimate. It can remove real fabric or keep background/model pixels.
4. Click Correct cutout / restore fabric. Use Remove background / opening to clear unwanted pixels. Use Restore original fabric to recover lost fabric from the original upload. Set a small brush for trim/neckline detail. Undo reverses a stroke; Restore whole original starts again from the original photo. Cancel leaves the saved cutout unchanged.
5. Keyboard editing: enter Brush X and Y from 0 to 1, select action/radius, then Apply brush at position. Repeat along the desired boundary. Apply corrected cutout saves the edit and reprocesses the garment. Escape closes without applying.
6. Once corrected alpha is active, automatic background/neutral cleanup is disabled. Discard edited cutout returns to automatic processing. A transparent cutout can also be imported using Import cutout mask. Its ALPHA channel defines visibility; an opaque black/white RGB mask is not an alpha cutout.
7. Use Edit garment regions or Import region mask for sleeve/torso/collar labels. With corrected alpha active, missing or magenta region labels do not delete fabric. Correct the alpha editor itself for real openings.
8. For the supplied product photo's pale checkerboard remnants, optional Clean light neutral edge remnants can help before manual editing. Turn it off if pale garment details disappear. The editor can restore fabric from the original upload.
9. Finish cutout/category/region changes before final anchor calibration: preprocessing regenerates inferred anchors. Save the final cutout, region mask and JSON for reuse.

The editor retains a 4096px maximum longest side. Undo history is bounded by memory, so old strokes can drop off. If the original alpha already removed a section, use the original opaque product photo to restore that fabric; transparent pixels contain no recoverable detail.

## 5. Fit and review

1. Choose Live camera, Photo or Video file as the person source in Live. Allow camera permission on localhost when using the webcam. The separate Photo tab preserves the original combined still-picture workflow and its own controls.
2. For Custom silhouette, choose shoulders or waist/hips. Open Calibrate garment anchors and move the two upper anchors to source garment locations that should meet those body targets. For hip placement those are usually waistband edges. The automatic starting pair is only an estimate.
3. At Width / ease = 1 and Garment length = 1, Custom retains the photo's proportions. Overall size is uniform. Use offsets to adjust placement. Custom ignores Hem target and does not articulate sleeves/legs or reshape a collar; it follows the selected pair's location, span and in-plane roll.
4. For Top/Dress, review shoulder seams and neckline anchors. Crew collars can follow measured neck points; use Preserve lower neckline for V/scoop styles. A corrected cutout disables inferred opening cuts; enable Cut out neck opening only if intentionally needed. This explicit control can erase fabric above its curve.
5. Keep visible hands and face in front is the stable default. Bare forearm restoration is experimental and can still produce incorrect overlaps. If a foreground mask eats fabric, disable that option to diagnose the mask separately from the cutout/mesh.
6. Move back enough to show relevant body joints. Shoulder mode needs both shoulders; hip mode needs both hips. Trouser articulation needs hips, knees and ankles. Hidden joints are not replaced by demo points. Avoid extreme turns or crossed arms for the most reliable front-view preview.
7. Use full preview detail and a sharp source. Check actual camera resolution shown by the app. A camera delivering 640px and an 800px garment remain limited by those source details.
8. Download full-resolution preview and inspect the edges, openings, collar, wrists and overlap order. Do not judge only by a successful landmark detection or test pass.

Under Landmark JSON import / export, save the garment JSON, region mask and cutout PNG. Reuse the same original photo/crop/category, import its cutout and regions first, then import the calibrated garment JSON. For Custom select the matching shoulder/hip attachment before JSON import. Body JSON is for the matching person photo/crop only, never a different camera frame.

## 6. Push to the same GitHub branch

The package imports committed code. The importer does not push anything. After checking the demo:

```sh
git status
git branch --show-current
git log -5 --oneline
git push -u origin fix/tryon-surface-tabs
```

This updates https://github.com/DadaQuota/designit-team/tree/fix/tryon-surface-tabs and any open pull request for that branch. It does not merge into main or modify the original upstream repository.

If the push is rejected because teammates updated the remote branch, retain your work, run `git fetch origin`, and inspect `git log --oneline --graph --all`. Merge `origin/fix/tryon-surface-tabs` deliberately if appropriate and resolve conflicts before testing/pushing. Do not force-push over their commits.

If you saved a stash earlier, review `git stash list` and `git stash show --stat` before reapplying. Use `git stash apply` on the appropriate branch after the update is verified; resolve conflicts and test before committing. Keep the stash until you know its work is safely retained.

## 7. Teammates get the update

After you push, teammates with this branch checked out and a clean working tree use:

```sh
git fetch origin
git switch fix/tryon-surface-tabs
git pull --ff-only origin fix/tryon-surface-tabs
npm ci
npm run check:tryon
npm run dev
```

If the branch is only remote, use `git switch --track origin/fix/tryon-surface-tabs` instead of the switch command above. Each person runs their own local server; localhost refers to their own machine. For new work, branch from the updated shared branch and open a pull request back to it, then merge into main when the team approves.
