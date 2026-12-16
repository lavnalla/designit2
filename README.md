# DesignIt team development baseline

Latest live fitting correction: [GREEN_SHIRT_FIX.md](docs/GREEN_SHIRT_FIX.md) documents product-edge cleanup, front collar detection, source seam calibration and cropped-camera behaviour.

Open **http://localhost:3000/** and choose **Live Try-On** or **Photo Try-On**. Both open the shared fitting room with their respective tab selected; the photo tab retains the original combined still-photo workflow. The live renderer now uses one continuous garment surface, conservative body layering and source-detail buffers up to 4K. See [TRYON_TABS_UPDATE.md](docs/TRYON_TABS_UPDATE.md) for the current update package, installation and validation limits.

Live garment fitting now uses OpenCV garment preparation, a versioned body/garment JSON contract and a persistent Three.js mesh. Open **http://localhost:3000/tryon** or Studio's garment camera/photo try-on. See [LIVE_TRYON.md](docs/LIVE_TRYON.md) for installation, supported garment families, calibration, video input, JSON exchange and accuracy limits. Run `npm run check:tryon` before sharing changes.

The combined CV and Three.js photo try-on demo is at **http://localhost:3000/overlay-warp**.
See [TRYON_DEMO.md](docs/TRYON_DEMO.md) for setup, the demo workflow, validation, and limitations.

This repository starts from [lavnalla/designit2](https://github.com/lavnalla/designit2) and adds the supplied standalone Three.js warp experiment and garment-mask geometry helpers. Original source history and attribution are retained.

## Local quick start

Use Node.js 24 (the version in `.nvmrc`). Start with the [Ubuntu and Windows setup guide](docs/TEAM_SETUP.md) if the tools are not installed.

Ubuntu, from the repository folder:

```bash
nvm install
nvm use
npm ci
npm run dev
```

Windows PowerShell, after installing Git and Node.js 24:

```powershell
Set-Location "$HOME/designit-team"
npm.cmd ci
npm.cmd run dev
```

Open **http://localhost:3000/overlay-warp** for the experiment or **http://localhost:3000/studio** for the existing editor. Each teammate runs these commands on their own computer; their `localhost` address refers to their own server.

## Scope of the experiment

The photo try-on page uses a textured 20-by-20 Three.js plane. **Detect and fit shirt** measures a real person's body anchors and passes them into the shoulder, torso and sleeve fitter. You can also import landmark JSON for the matching photo. A saved garment mask supplies the fabric regions and garment anchors. Original-shirt cleanup and crossed-arm layering share the person analysis. See the demo guide for the full workflow and current limits.

Local uploads accept PNG, JPEG, and WebP files up to 20 MB each. A transparent garment PNG gives the cleanest overlay.

## Checks

```bash
npm run check:overlay
npm run build
```

In PowerShell, use `npm.cmd run check:overlay` and `npm.cmd run build`.

`check:overlay` runs the new geometry tests, lint, and a strict TypeScript check for the overlay dependency tree. It does not certify the entire legacy application. The upstream Next.js configuration currently skips full-project TypeScript build errors; that behavior is recorded in the integration notes rather than silently treating a successful build as a global type check.

## Optional services

No account credentials or Python process are needed for the warp lab. `.env.example` lists optional development-only configuration for other routes. `.env.local`, `node_modules`, and `.next` stay on each developer's machine.

Photo-only cutout correction and custom placement: [workflow and same-branch update guide](docs/PHOTO_WORKFLOW.md).

Home-page and header buttons now open the new try-on workspace directly. The original canvas remains under Design Editor. See [home entry-point fix and deployment steps](docs/HOME_TRYON_ENTRY.md).
