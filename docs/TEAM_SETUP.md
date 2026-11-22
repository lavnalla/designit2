# Shared repository and local development

## The arrangement

- `upstream`: the original `https://github.com/lavnalla/designit2` repository.
- `origin`: your new team repository, for example `https://github.com/YOUR-OWNER/designit-team`.
- `main`: the team's reviewed shared code.
- A feature branch: one teammate's change, for example `feature/ada-warp-controls`.
- A local development server: a separate `npm run dev` process on each teammate's computer.

`YOUR-OWNER` below means the GitHub username or organization that owns the new repository. Replace it everywhere; do not paste the placeholder literally.

Use the same shared repository with collaborator access. A separate fork for every teammate is unnecessary for this workflow.

## 1. Install tools for your operating system

Everyone needs Git, Node.js **24.x**, a GitHub account, and an editor. The warp lab does not need a Python server, paid hosting, or account credentials. Use Node 24 even if the download website offers a newer major version; `.nvmrc` and `package.json` define the team baseline.

| Task | Ubuntu | Windows 10/11 |
| --- | --- | --- |
| Terminal | Bash in Terminal | PowerShell in Windows Terminal |
| Project folder in this guide | `~/designit-team` | `$HOME/designit-team`, usually `C:\Users\YOUR-NAME\designit-team` |
| Git installation | `apt` | Git for Windows installer |
| Node installation | nvm for Bash, Node 24 | Official Node 24 Windows `.msi` |
| npm entry point | `npm` | `npm.cmd`; temporary alias below lets shared commands use `npm` |
| Extract the update ZIP | `unzip` | `Expand-Archive` |

Only the repository owner performs sections 2–4 to establish the shared repository. Teammates install the tools here, then start at section 5. Do not paste terminal prompts, command output, or Markdown fence markers into the terminal.

### Ubuntu: Bash

Install the base tools:

```bash
sudo apt update
sudo apt install -y git curl ca-certificates unzip
```

If `apt` reports an unexpected file size/hash, stop that installation and refresh package lists with `sudo apt update`. If it persists, use Ubuntu's **Software & Updates → Download from** to choose another official mirror, refresh, and retry. Do not disable package verification.

Install nvm with the versioned installer from its [official instructions](https://github.com/nvm-sh/nvm#installing-and-updating):

```bash
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh -o /tmp/designit-nvm-install.sh
bash /tmp/designit-nvm-install.sh
```

Close and reopen Terminal so nvm is loaded, then:

```bash
nvm install 24
nvm use 24
node --version
npm --version
git --version
```

`node --version` should start with `v24.`. Do not use `sudo npm`. In a new terminal, run `nvm use` from the project folder to read `.nvmrc`.

### Windows: native PowerShell

1. Install [Git for Windows](https://git-scm.com/install/windows). Keep the option that makes Git available from the command line and third-party software.
2. Open the [official Node.js download page](https://nodejs.org/en/download), choose **24.x**, **Windows**, and the architecture matching your computer (usually x64), then download/run the **Windows Installer (.msi)**. Keep npm and PATH support enabled. Do not select a newer major version just because it is the default download.
3. Close and reopen Windows Terminal/PowerShell after installing, including any terminal embedded in your editor.
4. Check the tools:

```powershell
git --version
node --version
npm.cmd --version
```

`node --version` should start with `v24.`. The Bash version of nvm is not a native PowerShell command; Windows users following this path do not run `nvm install` or `nvm use`.

PowerShell may choose `npm.ps1` when you type `npm`, and script policy can block it. Use the installed `npm.cmd` directly. To copy the common `npm` commands in the rest of this guide unchanged, create this **current-terminal-only** alias:

```powershell
Set-Alias -Name npm -Value npm.cmd
npm --version
```

Repeat the alias when opening a new PowerShell terminal, or substitute `npm.cmd` for `npm` in every command below. No execution-policy change is necessary. Run the project from a normal terminal, not an Administrator terminal. Keep the checkout in your user folder rather than a cloud-synced Documents/Desktop folder.

**Optional WSL route:** if your team deliberately uses Ubuntu under WSL, follow the Ubuntu instructions entirely inside WSL and clone into its Linux home folder. Install Node/Git inside that environment. Keep native Windows and WSL checkouts/dependencies separate; do not reuse the same `node_modules` between them.

## 2. Owner: establish the integrated baseline

If you already have a folder containing the integrated files, use that folder and skip the clone/extraction commands. Keep unrelated uncommitted work in your original working folder. Use a new `designit-team` folder for the recipe below; if it exists already, choose another name and adjust subsequent paths.

Download `designit-team-update.zip` from the supplied files into your Downloads folder. The archive contains only added/changed files; it must be extracted **into a clone of the original repository**, not used as a standalone application. This baseline is pinned to upstream commit `9c0b24c42a1385062327b61a3dc1082d32556be4` so later upstream edits are not silently overwritten.

### Ubuntu extraction

```bash
cd ~
git clone https://github.com/lavnalla/designit2.git designit-team
cd ~/designit-team
git remote rename origin upstream
git switch -c main 9c0b24c42a1385062327b61a3dc1082d32556be4
unzip ~/Downloads/designit-team-update.zip -d .
nvm install
nvm use
```

### Windows extraction

Use PowerShell, with the alias from section 1 set in this terminal:

```powershell
Set-Location $HOME
git clone https://github.com/lavnalla/designit2.git designit-team
Set-Location "$HOME/designit-team"
git remote rename origin upstream
git switch -c main 9c0b24c42a1385062327b61a3dc1082d32556be4
Expand-Archive -LiteralPath "$HOME/Downloads/designit-team-update.zip" -DestinationPath . -Force
```

If Downloads is redirected elsewhere, substitute the actual ZIP path. Verify the extraction put the file at `designit-team/app/overlay-warp/page.tsx`, not inside a second nested `designit-team` folder. The ZIP includes configuration files beginning with a dot; extract the entire archive.

### Install and run: both operating systems

All commands from here run **inside the repository folder**. On Windows use the npm alias or `npm.cmd` as explained above.

```sh
node --version
npm ci
npm run check:overlay
npm run dev
```

Open http://localhost:3000/overlay-warp and press **Load illustrated demo pair**. Try the grid and warp sliders, then use the browser checklist in `OVERLAY_WARP.md`. Press Ctrl+C in the terminal to stop the server, then check the production build:

```sh
npm run build
```

The first install downloads many dependencies and may take time. If it seems stuck, stop it with Ctrl+C and run `npm ci --foreground-scripts --loglevel verbose` to identify the waiting download. Avoid starting another install in the same folder while one is running. When an FFmpeg binary download is blocked, frontend-only work can use `npm ci --ignore-scripts`; this skips package installers, so routes that need downloaded binaries are not validated by that fallback.

Commit the integrated baseline. Set your Git identity if Git asks for it:

```bash
git config user.name "Your Name"
git config user.email "YOUR-VERIFIED-GITHUB-EMAIL"
git status
git add .
git commit -m "Integrate standalone overlay warp lab and team workflow"
```

The fresh-clone recipe deliberately preserves the original history. Do not delete `.git` or reinitialize it.

## 3. Owner: create the new repository on GitHub

1. Sign in to GitHub and choose **New repository**: https://github.com/new.
2. Select the correct personal account or organization as owner.
3. Name it `designit-team` (or your agreed team name).
4. Choose **Private** unless the project owner intends the team copy to be public.
5. Leave **README**, **.gitignore**, and **license** initialization unchecked. You already have files and history locally.
6. Choose **Create repository**.

Copy the HTTPS URL GitHub displays. Connect and push your local branch:

```bash
cd ~/designit-team
git remote add origin https://github.com/YOUR-OWNER/designit-team.git
git remote -v
git push -u origin main
```

Expected remotes: `origin` points to YOUR new repository; `upstream` points to `lavnalla/designit2`. Your push goes to `origin`. Confirm on GitHub that `main` contains `app/overlay-warp/page.tsx`, `src/lib/garmentBounds.ts`, and this guide.

If Git asks for authentication, use GitHub's supported credential flow. A GitHub account password is not accepted as an HTTPS Git password. GitHub CLI is an optional convenient route:

```bash
gh auth login
gh auth setup-git
git push -u origin main
```

Choose GitHub.com, HTTPS, and the browser sign-in method when prompted. Authentication happens on your own computer; do not put credentials into tracked files or chat.

## 4. Owner: give teammates access and configure reviews

On the new repository, open **Settings → Collaborators** (or the organization's repository access settings). Add each teammate by their exact GitHub username with write access so they can push their own feature branches. Each person must accept their invitation before pushing to a private repository.

Check that `main` is the default branch in repository settings. Where your GitHub plan supports branch protection/rulesets, require:

- A pull request before changes reach `main`.
- At least one approval from another teammate.
- Successful **Overlay checks** and **Next.js build** status checks.
- Resolution of review conversations.
- No force pushes or branch deletion for `main`.

Run the included workflow at least once before selecting its status checks. Private-repository branch protection is not included in every free GitHub plan. On a free private repository without that feature, pull requests and reviews still work, but the team must follow the policy voluntarily or use a plan that enforces it. Do not make the project public just to obtain protection without the owner's agreement.

## 5. Teammates: first-time setup after the owner publishes

Accept your GitHub invitation and install the tools in section 1. Clone the **team** repository, which already includes the integration; teammates do not download/extract the update ZIP or clone the original repository.

### Ubuntu

```bash
cd ~
git clone https://github.com/YOUR-OWNER/designit-team.git
cd ~/designit-team
nvm install
nvm use
npm ci
git switch -c feature/YOUR-NAME-first-task
npm run dev
```

### Windows PowerShell

```powershell
Set-Alias -Name npm -Value npm.cmd
Set-Location $HOME
git clone https://github.com/YOUR-OWNER/designit-team.git
Set-Location "$HOME/designit-team"
node --version
npm ci
git switch -c feature/YOUR-NAME-first-task
npm run dev
```

Both operating systems use the same Git branches, lockfile, and review workflow. Do not create a separate Windows repository or commit `node_modules` from either platform.

For example, Ada can use `feature/ada-warp-controls`; the vision teammate can use `feature/body-anchors`; the graphics teammate can use `feature/profile-mesh-warp`.

Open http://localhost:3000/overlay-warp. Each developer uses their own `localhost:3000`; that does not conflict with teammates using the same port on other computers. To run a second server on one computer, use `npm run dev -- --port 3001` and open http://localhost:3001/overlay-warp.

The warp lab needs no `.env.local`. If someone works on optional database/email/Python features, copy `.env.example` to `.env.local`, fill in development configuration, and restart the server. Use a development database for local writes; local server processes do not automatically provide separate databases.

## 6. Everyone: create a new branch for each task

Start from an up-to-date `main` with a clean working tree:

```bash
cd ~/designit-team
git switch main
git pull --ff-only origin main
npm ci
git switch -c feature/YOUR-NAME-short-task-name
```

If Git refuses to switch because you have local edits, commit them on their current feature branch first. Do not discard work to get past the message.

Edit files in your editor, then inspect and validate:

```bash
git status
git diff
npm run check:overlay
npm run build
```

Run the relevant browser checks in `OVERLAY_WARP.md`. Stage only the files belonging to your task; for example:

```bash
git add app/overlay-warp/page.tsx src/lib/garmentBounds.ts
git commit -m "Describe the change and its resulting behavior"
git push -u origin feature/YOUR-NAME-short-task-name
```

If you changed dependencies, include both `package.json` and `package-lock.json`. Your personal photos, `.env.local`, `node_modules`, and `.next` are not part of a code change.

## 7. Everyone: open and merge a pull request

1. Open the team repository on GitHub.
2. Choose **Compare & pull request**, or **Pull requests → New pull request**.
3. Set **base** to `main` and **compare** to your feature branch.
4. Fill in the included template: what changed, how to test it, and any limitations.
5. Request review from the teammate who owns the affected area.
6. Address review comments by committing and pushing again to the same branch. The PR updates automatically.
7. After review and checks pass, the maintainer uses **Squash and merge** or the team's agreed merge method.

Every teammate should then update their local `main`:

```bash
git switch main
git pull --ff-only origin main
npm ci
```

Their next task starts on a NEW feature branch. A merge on GitHub does not update a running local server or a teammate's checkout automatically.

## 8. Everyone: bring newer main changes into an active branch

Commit your current changes, stay on your feature branch, then:

```bash
git fetch origin
git merge origin/main
```

If Git reports conflicts, open each affected file, choose the intended final code, and remove the conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`). Then stage the resolved files and complete the merge:

```bash
git add PATH-TO-EACH-RESOLVED-FILE
git commit
npm ci
npm run check:overlay
git push
```

If you want to abandon the in-progress merge and return to the committed feature branch, use `git merge --abort` before making unrelated edits. Ask the relevant owner to help resolve coordinate or mask semantics rather than choosing one side blindly.

## 9. Maintainer: keep original-project updates deliberate

The new team repository is independent. Updates from the original repository do not arrive automatically. A maintainer can add/fetch the original remote and review updates on a dedicated branch:

```bash
git remote add upstream https://github.com/lavnalla/designit2.git
git fetch upstream
git switch main
git pull --ff-only origin main
git switch -c chore/review-upstream-updates
git merge upstream/master
```

Skip `git remote add upstream` if `git remote -v` already lists it. Resolve conflicts, run checks, and open a PR against the TEAM repository's `main`. The original repository's default branch at integration time was `master`; check that name if it changes later.

## 10. Troubleshooting on either platform

| Symptom | Action |
| --- | --- |
| `ENOENT` / missing `package.json` | You are in the wrong folder. Run `cd ~/designit-team` in Bash or `Set-Location "$HOME/designit-team"` in PowerShell, then retry. |
| `npm` / `node` / `git` not found | Reopen your terminal after installation; verify the tools in section 1. Ubuntu users may need `nvm use` in the project folder. |
| Windows: `npm.ps1 cannot be loaded` | Use `npm.cmd ci` / `npm.cmd run dev`, or set the temporary npm alias from section 1. |
| Windows: `EPERM`, locked files, or install cleanup errors | Stop the dev server and other installs, close programs locking project files, and retry `npm ci` in a local user folder. If necessary, close the editor or reboot. Do not run parallel installs. |
| Install appears stuck | Run the verbose install above; inspect the last download/installer and network connectivity before choosing a fix. |
| Lockfile mismatch during `npm ci` | Pull the matching committed `package.json` and `package-lock.json`. Whoever intentionally changes a dependency runs `npm install` and commits both files; do not delete the shared lockfile as a workaround. |
| Git shows CRLF/LF messages | The included `.gitattributes` normalizes source line endings. Inspect `git diff` before committing; avoid an unrelated whole-repository formatting change. |
| `Address already in use` / port 3000 occupied | Stop the other local server, or use `npm run dev -- --port 3001`. |
| Private repo clone/push says not found or permission denied | Verify the URL, GitHub account, accepted invitation, and authentication. A private repository may appear missing to an unauthorized account. |
| Changing branches makes the server behave unexpectedly | Stop the server, switch/pull the intended branch, run `npm ci` if dependencies changed, then restart `npm run dev`. |

Copying optional configuration: Ubuntu uses `cp .env.example .env.local`; PowerShell uses `Copy-Item .env.example .env.local`. Do this only when creating that local configuration file, so you do not overwrite existing settings.

The preparation checks were run on Linux. Native Windows installation and browser/GPU behavior still need to be checked on a teammate's Windows computer using the same checklist; this guide does not claim a completed Windows smoke test.

## Working agreements

The frontend owner handles uploads, UI, viewport sizing, and manual controls. The vision owner handles masks and body/garment reference points. The graphics owner handles mesh deformation, coordinate conversion, and rendering. Agree on the image dimensions, origin, y direction, mirroring, and units at every handoff. Prefer small PRs that change one responsibility and preserve the working standalone lab.

## Official references

- [Git for Windows](https://git-scm.com/install/windows)
- [Node.js downloads: select version 24.x](https://nodejs.org/en/download)
- [nvm for Ubuntu/Bash](https://github.com/nvm-sh/nvm#installing-and-updating)
- [Duplicating a GitHub repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/duplicating-a-repository)
- [Pull requests](https://docs.github.com/en/pull-requests)
- [Protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches)
