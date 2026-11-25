# DesignIt team development baseline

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

The standalone warp lab uses a textured 20-by-20 Three.js plane and fixed demo body points. **Align to demo shoulders** can use garment shoulder points from a saved mask. The mask also helps keep waist, hem, and shoulder adjustments in the intended regions. **Fit Pants** uses the saved measurements or the visible edges of a transparent cutout, and the length slider moves the cuffs around the waistband. The waist position sets the height of the dress waist and moves the start of the hem flare below it.

Use **Load illustrated demo pair** to inspect the mesh without uploading photos. Local uploads accept PNG, JPEG, and WebP files up to 20 MB each. A transparent garment PNG gives the cleanest overlay.

## Checks

```bash
npm run check:overlay
npm run build
```

In PowerShell, use `npm.cmd run check:overlay` and `npm.cmd run build`.

`check:overlay` runs the new geometry tests, lint, and a strict TypeScript check for the overlay dependency tree. It does not certify the entire legacy application. The upstream Next.js configuration currently skips full-project TypeScript build errors; that behavior is recorded in the integration notes rather than silently treating a successful build as a global type check.

## Optional services

No account credentials or Python process are needed for the warp lab. `.env.example` lists optional development-only configuration for other routes. `.env.local`, `node_modules`, and `.next` stay on each developer's machine.
