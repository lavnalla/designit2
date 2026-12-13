# Open the new fitting workspace from the home page

Repository: https://github.com/DadaQuota/designit-team

Working branch: `fix/tryon-surface-tabs`.

The earlier Studio routing fix changed the preview inside Studio. It did not change the home page's Start designing, Open the studio, Start designing free, or Make a Design buttons. Those still led to the original editor at `/studio`.

This update changes those buttons themselves. It includes the preceding Studio integration and new fitting-workspace code, so the home page does not point to a missing route when installed on team main.

## Updated destinations

| Location | Button or link | Opens |
| --- | --- | --- |
| Home hero | Start try-on | `/tryon?mode=photo` |
| Home how-it-works section | Open try-on | `/tryon?mode=photo` |
| Home final section | Try it on, free | `/tryon?mode=photo` |
| Desktop and mobile header | Try It On | `/tryon?mode=photo` |
| Home hero | Photo Try-On | `/tryon?mode=photo` |
| Home hero | Live Try-On | `/tryon?mode=live` |
| Footer | Try-On | `/tryon?mode=photo` |
| Explicit Design Editor links | Design Editor / Open design editor | `/studio` |

The primary buttons go straight to the new standalone workspace, without entering Studio or opening its region editor first. The original editor remains available for drawing and editing, clearly labelled as a separate destination. Existing colours, imagery and button styling are retained. The standalone tab selection follows the URL so header navigation cannot leave the wrong mode visible after switching tabs. Studio's embedded tabs remain independent of the surrounding page URL.

This changes how the new fitter is reached. It does not redesign the original canvas editor or replace it with a new editor implementation.

## Install the update

Use your existing `designit-team` Git clone and Node.js 24. Stop the local server with Ctrl+C. Run `git status` inside the clone and preserve unfinished changes before importing. You can commit intentional changes or save a backup with:

```sh
git stash push -u -m "Before direct home try-on update"
```

Keep the backup until you have reviewed and safely reapplied it. Do not reset your work. Extract `designit-home-entry-fix.zip` entirely into Downloads, outside the clone. Its top-level folder is `designit-home-entry-fix`; the importer and bundle must stay together.

Ubuntu / macOS:

```sh
node "$HOME/Downloads/designit-home-entry-fix/import-home-entry.mjs" "$HOME/designit-team"
```

Windows PowerShell:

```powershell
node "$HOME\Downloads\designit-home-entry-fix\import-home-entry.mjs" "$HOME\designit-team"
```

Adjust the paths if your extraction program creates another parent folder or your clone lives elsewhere. A MODULE_NOT_FOUND error means the importer path does not match its actual extracted location.

The importer fetches origin, checks the bundle, and updates the same `fix/tryon-surface-tabs` branch when history permits. It works from the preceding Studio update or the older shared branch as long as it is an ancestor. It retains newer descendant commits and stops if the branch has diverged. It does not force-push, reset files, delete work or automatically apply a stash. Team main commit `ad7c759` and its shared ancestors are required; fetching origin normally supplies them. This package is an incremental Git update, not a full repository clone.

After import, run these inside the clone:

```sh
git branch --show-current
npm ci
npm run check:tryon
npm run dev
```

Use `npm.cmd` on Windows if PowerShell blocks npm.ps1. For a production-build check, run `npm run build -- --webpack` before starting the server.

## Verify the home-page path

1. Open http://localhost:3000/.
2. Click the main gold Start try-on button. The address should become `/tryon?mode=photo`, not `/studio`.
3. Confirm that Photo Try-On is selected and Choose person photo is visible. No Studio toolbar or initial garment-parts dialog should be required to reach this page.
4. Return home and check Open try-on, Try it on free, the header Try It On button, and the footer Try-On link. Each should open the same new Photo workspace.
5. Check Live Try-On opens the Live tab. It should not start the camera until you choose Start camera.
6. From the Live workspace, use the header Try It On button. It should return to the Photo tab. Switch the in-page tabs and confirm their selected state agrees with the URL.
7. At mobile width, open Menu and choose Try It On. It should open the new Photo workspace too.
8. Use Design Editor only when you intentionally want the original drawing/editing canvas. The earlier Studio integration remains included for trying an edited garment on from there.

If the home page still shows Start designing or Make a Design as its main button, it is serving an older build. The updated labels are Start try-on and Try It On.

## Publish and deploy

After local review:

```sh
git push -u origin fix/tryon-surface-tabs
```

Open or update the team pull request from `fix/tryon-surface-tabs` into `main`, then merge after the checks pass. A push to the fix branch alone does not update a production site that deploys main.

To update the branch used by your existing contribution PR to Lavanya after the team-main merge:

```sh
git fetch origin
git remote get-url contribution
git push contribution origin/main:refs/heads/contribute/team-main
```

The contribution remote should point to `https://github.com/DadaQuota/designit-riipen-fall2026.git`. If it is missing, add it with `git remote add contribution https://github.com/DadaQuota/designit-riipen-fall2026.git`. If it exists with a different URL, use `git remote set-url contribution https://github.com/DadaQuota/designit-riipen-fall2026.git`. Do not force-push if someone has added divergent commits.

The existing upstream PR updates when its same head branch is pushed. For idesignits.com to change, the code must then be merged into whichever repository/branch that host deploys. If that is `lavnalla/designit2` main, Lavanya needs to merge the updated upstream PR and deploy that commit. If it is the team repository main, deploy the team-main merge instead.

Verify the production deployment's repository, branch and commit in the host dashboard, then test the main gold button on the actual production domain. A PR or a local ZIP does not change the live site by itself. Refreshing an old deployment cannot supply code that was never deployed.

No live production deployment or remote Git branch was changed automatically by this package.
