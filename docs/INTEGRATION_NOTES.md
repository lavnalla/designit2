# Integration notes

## Provenance

Base project: https://github.com/lavnalla/designit2

Base revision: `9c0b24c42a1385062327b61a3dc1082d32556be4` (`master`, 2026-10-28).

User-supplied files: `page.tsx` installed at `app/overlay-warp/page.tsx`; `garmentBounds.ts` installed at `src/lib/garmentBounds.ts`. The original page source arrived during integration and was used instead of recreating the page from its description.

## Integration changes

- Added the supplied standalone route and geometry helper.
- Added exact `three` and `@types/three` versions plus the updated npm lockfile.
- Corrected the malformed garment file filter and added file validation/error messages.
- Added resource cleanup for object URLs and Three.js resources.
- Prevented stale image-load/mask-analysis results from overwriting newer selections.
- Kept image, renderer canvas, and demo markers together in a responsive viewport.
- Explicitly labelled fixed mock shoulder alignment and the current separation between geometry measurements and mesh deformation.
- Extracted the original alignment/warp formulas into a small testable helper.
- Guarded division by zero for a one-pixel-high garment mask.
- Added two optional illustrated demo assets, Node 24 setup, regression tests, a scoped strict TypeScript check, a PR template, CI, and the shared-repository guide with separate Ubuntu/Bash and Windows/PowerShell onboarding.

The existing Studio try-on path and GarmentPartPainter behavior were not replaced. The added route does not claim automatic body detection or a complete 3D clothing model.

## Validation scope

The overlay regression tests, overlay lint, scoped TypeScript check, and production build are run during preparation. Their exact results are recorded below before delivery. The scoped check follows imports into the existing painter/segmenter, but it is not a global type check of the legacy repository. Upstream `next.config.ts` skips full-project TypeScript build errors and contains an outdated `eslint` option for Next.js 16; this baseline retains that upstream configuration.

Development downloads can require access to npm, GitHub release binaries (FFmpeg), Google Fonts, and model/runtime CDNs. In the preparation environment, an FFmpeg install download was blocked, so dependency installation was completed with package lifecycle scripts disabled for frontend validation. A normal `npm ci` is the default in the team setup guide and full-build CI job.

## Remote repository

The local team baseline uses branch `main` and retains the original source as remote `upstream`. No GitHub account credentials were available when preparation began. The setup guide contains exact steps to create a new private repository and add it as `origin`; remote creation must be verified separately before claiming the repository is published.

## Validation results

- `npm run test:overlay`: passed all 13 regression tests, including the initial-page rendering checks.
- `npm run lint:overlay`: passed with no lint errors or warnings after final cleanup.
- `npm run typecheck:overlay`: passed with TypeScript strict mode enabled for the overlay dependency tree.
- `npm run build`: passed; Next.js lists `/overlay-warp` as a prerendered route.
- Package manifest and lockfile root dependency/engine sections match.
- Interactive browser smoke checks: not completed. The separate browser could not connect to the workspace's localhost server; a subsequent local Chromium attempt was blocked by the sandbox's IPC/socket restrictions; no visual rendering, upload, or GPU/model-inference success is claimed. Use the checklist in `OVERLAY_WARP.md` on your own computer.
- Existing upstream warnings: Next.js reports the outdated `eslint` configuration; Node's built-in TypeScript test runner reports automatic ES-module detection for these `.ts` files. Neither warning failed the recorded checks.
- A GitHub remote was not created or pushed because no GitHub account was connected/authenticated. The local baseline and update archive are ready for the documented creation/push steps.

## Follow-up: misleading unloaded preview

A reported screenshot matched the no-person-loaded branch of the page. The original UI also showed zero profile counts and failed-detection labels before any saved mask had been analyzed. This was misleading; it does not establish why a user image or demo might have failed to load.

The revised page places the preview first, shows explicit per-image loaded status, uses a compact empty placeholder, makes the demo/edit buttons visibly interactive, adds demo-loading feedback, disables placement/warp controls until both images are present, and shows measurement results only after mask analysis. A saved mask with no usable green Body region now gives corrective instructions. Two initial-state rendering tests prevent the premature zero/failed-detection output from returning. No change to body detection, mask geometry, or mesh fitting is claimed in this fix.
