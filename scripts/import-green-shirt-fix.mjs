import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const branch = "fix/green-shirt-fit";
if (process.argv.includes("--help")) {
  console.log("Usage: node import-green-shirt-fix.mjs [path/to/designit-team]\nKeep designit-green-shirt-fix.bundle beside this script. No changes are pushed to GitHub.");
  process.exit(0);
}
try {
  if (Number(process.versions.node.split(".")[0]) !== 24) throw new Error("Use Node.js 24 to match this project's .nvmrc.");
  const bundle = join(dirname(fileURLToPath(import.meta.url)), "designit-green-shirt-fix.bundle");
  if (!existsSync(bundle)) throw new Error("Extract the entire update ZIP first. Keep the bundle and this script in the same folder.");
  const currentIsRepo = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  const candidate = process.argv[2] ? resolve(process.argv[2]) : currentIsRepo.status === 0 ? process.cwd() : join(homedir(), "designit-team");
  const git = (args, inherit = false) => execFileSync("git", args, { cwd: candidate, encoding: "utf8", stdio: inherit ? "inherit" : "pipe" });
  let root;
  try { root = git(["rev-parse", "--show-toplevel"]).trim(); }
  catch { throw new Error("A cloned designit-team repository was not found. Pass its path as the final argument; a downloaded source folder has no Git history."); }
  const origin = git(["remote", "get-url", "origin"]).trim();
  if (!/github\.com[:/]DadaQuota\/designit-team(?:\.git)?\/?$/i.test(origin)) throw new Error(`This folder's origin is ${origin}. Choose your DadaQuota/designit-team clone.`);
  if (git(["status", "--porcelain"]).trim()) throw new Error("Your repository has unfinished changes. Commit them or run git stash push -u -m \"Backup before green shirt fitting update\" inside the repository, then retry. Keep the update files outside the repository.");
  console.log(`Importing the green shirt fitting update into ${root}`);
  git(["fetch", "origin"], true);
  git(["bundle", "verify", bundle], true);
  const head = git(["bundle", "list-heads", bundle, `refs/heads/${branch}`]).trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error("The bundle does not contain the expected green shirt fitting branch.");
  const existing = spawnSync("git", ["rev-parse", "--verify", `refs/heads/${branch}`], { cwd: candidate, encoding: "utf8" });
  if (existing.status === 0 && existing.stdout.trim() !== head) throw new Error(`Your local ${branch} already has different work. Keep it and import the bundle manually into a new branch name.`);
  git(["fetch", bundle, `refs/heads/${branch}:refs/remotes/demo-bundle/green-shirt`], true);
  git(existing.status === 0 ? ["switch", branch] : ["switch", "-c", branch, "refs/remotes/demo-bundle/green-shirt"], true);
  console.log(`\nImported locally. Nothing was pushed.\nNext, open a terminal in ${root} and run:\n  npm ci\n  npm run check:tryon\n  npm run dev\nOpen http://localhost:3000/tryon\nYour earlier stash remains saved.`);
} catch (error) {
  console.error(`\nImport stopped: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
