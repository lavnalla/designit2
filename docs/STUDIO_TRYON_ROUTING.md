# Studio try-on entry point fix

Repository: https://github.com/DadaQuota/designit-team

Working branch: `fix/tryon-surface-tabs`. This update incorporates team main commit `ad7c759` and its photo-fitting improvements. It does not deploy a website or push to GitHub automatically.

## Cause and resulting behavior

Team main's standalone `/overlay-warp` page contained the new photo fitter, but Studio's Test Try-On action continued to mount `NecklaceTryOn` for garments as well as jewellery. Loading the standalone page did not change that separate entry point.

The Studio garment action now opens the shared Live/Photo workspace. Test on Photo selects Photo; Test on Live Webcam selects Live. Both receive the rendered Studio design and the saved garment region mask. The same photo component powers `/overlay-warp`, `/tryon?mode=photo`, and Studio's Photo tab. Selecting a different garment within the photo fitter still works normally. Necklace and earring actions retain the existing jewellery preview.

Embedded tab changes leave the Studio URL and canvas in place. Closing unmounts the fitting workspace and restores page scrolling; switching away from Live releases its camera. Studio's design is supplied again when switching back to Photo. Person uploads and other unsaved fitting controls reset when changing tabs, as the workspace notice explains.

The home page keeps its theme and its Live Try-On / Photo Try-On buttons. The photo fitter uses the team's latest simplified controls and overlapping-sleeve improvements, with native person-source rendering retained up to 3840px subject to GPU limits.

## Install the supplied update

1. Stop the development server with Ctrl+C.
2. In your existing clone, run `git status`. Commit intentional unfinished changes, or preserve them with `git stash push -u -m "Before Studio routing fix"`. The importer requires a clean tree. Retain the stash until you have reviewed and safely reapplied it.
3. Extract `designit-studio-routing-fix.zip` completely into Downloads. Keep the bundle and importer together, outside your Git clone. The top-level folder is `designit-studio-routing-fix`.
4. Run the importer, adjusting paths if your extraction program added an extra parent folder.

Ubuntu / macOS:

```sh
node "$HOME/Downloads/designit-studio-routing-fix/import-studio-routing.mjs" "$HOME/designit-team"
```

Windows PowerShell:

```powershell
node "$HOME\Downloads\designit-studio-routing-fix\import-studio-routing.mjs" "$HOME\designit-team"
```

Use Node.js 24. The importer checks the `DadaQuota/designit-team` origin, fetches shared history, verifies the bundle, and updates the same `fix/tryon-surface-tabs` branch. It fast-forwards ancestor branches, retains newer descendants, and stops on divergent history. It does not reset files, force-push or automatically reapply a stash. This bundle requires team main commit `ad7c759`; fetching origin normally supplies it.

After successful import, run inside the clone:

```sh
git branch --show-current
npm ci
npm run check:tryon
npm run build -- --webpack
npm run dev
```

On Windows, use `npm.cmd` instead of `npm` if PowerShell blocks npm.ps1.

## Verify through the actual Studio action

1. Open http://localhost:3000/studio.
2. Load/open a design and put the garment on the workspace. Keep Garment selected in the article selector.
3. Choose Test Try-On, then Test on Photo.
4. Review/save the garment regions and continue. The preview should show Live Try-On / Photo Try-On tabs, with Photo selected and Design from Studio already loaded. It should offer Choose person photo and Detect and fit shirt. It should not show the old Virtual Fitting Room - Live Studio Preview for garments.
5. Upload a person photo. Fit it or load matching body JSON, then review the result. The saved Studio mask should be available without asking you to paint the garment a second time.
6. Switch to Live and back. The Studio URL should stay on `/studio`; the supplied garment should be available in both modes. Unsaved person inputs reset when switching modes.
7. Close the preview. The Studio canvas should remain and page scrolling should work.
8. Repeat using Test on Live Webcam: Live should be selected initially. Start/stop the camera and verify that closing releases it.
9. Check necklace/earring photo actions still open their jewellery preview. Check the home page buttons and both standalone photo URLs.

This fixes entry-point wiring. Garment segmentation and fitting quality still depend on the input image, mask and pose; it is not a new fitting algorithm.

## Publish the fix and update the existing upstream PR

After local verification:

```sh
git push -u origin fix/tryon-surface-tabs
```

Open or update a pull request in `DadaQuota/designit-team` from `fix/tryon-surface-tabs` into `main`. Review and merge that PR when the checks pass. Pushing only to the fix branch does not change production if the deployment tracks main.

After the team-main merge, update the branch used by your existing PR to Lavanya:

```sh
git fetch origin
git remote get-url contribution
git push contribution origin/main:refs/heads/contribute/team-main
```

The contribution remote should be `https://github.com/DadaQuota/designit-riipen-fall2026.git`. If the remote is missing, add it with `git remote add contribution https://github.com/DadaQuota/designit-riipen-fall2026.git`. If it already exists but has the wrong URL, use `git remote set-url contribution https://github.com/DadaQuota/designit-riipen-fall2026.git`.

An existing upstream PR using that same head branch updates automatically after the push. If a push is rejected, fetch and examine the divergent commits; do not force-push over someone else's work.

## Production must deploy the code containing this fix

If the production website deploys `DadaQuota/designit-team` main, deploy the new team-main merge. If idesignits.com deploys `lavnalla/designit2` main, Lavanya must merge the updated upstream PR and deploy that commit. Creating a PR or deploying only the independent photo page does not replace Studio's compiled button handler.

In the deployment dashboard, verify that the repository, branch and deployed commit contain this fix. If that host automatically deploys main, check the resulting build; otherwise start a new deployment of the updated branch. Then test through Studio's actual Test on Photo action on the production domain. A hard refresh is useful after the new deployment is live, but it cannot update server code built from an older commit.

This package contains the local code fix and review/import material. The live production deployment was not changed from this session.
