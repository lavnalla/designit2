import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const branch = "fix/tryon-surface-tabs";
if (process.argv.includes("--help")) {
  console.log("Usage: node import-photo-workflow.mjs [path/to/designit-team] [--offline]\nKeep designit-photo-workflow.bundle beside the script. Existing ancestor branches are fast-forwarded; divergent work is retained. Nothing is pushed.");
  process.exit(0);
}
try {
  if (Number(process.versions.node.split(".")[0]) !== 24) throw new Error("Use Node.js 24 to match this project's .nvmrc.");
  const bundle = join(dirname(fileURLToPath(import.meta.url)), "designit-photo-workflow.bundle");
  if (!existsSync(bundle)) throw new Error("Extract the entire ZIP first and keep the bundle beside this script.");
  const arg = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const current = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  const candidate = arg ? resolve(arg) : current.status === 0 ? current.stdout.trim() : join(homedir(), "designit-team");
  const git = (args, inherit = false) => execFileSync("git", args, { cwd: candidate, encoding: "utf8", stdio: inherit ? "inherit" : "pipe" });
  const succeeds = (args) => spawnSync("git", args, { cwd: candidate, encoding: "utf8" }).status === 0;
  let root;
  try { root = git(["rev-parse", "--show-toplevel"]).trim(); }
  catch { throw new Error("Pass the path to your cloned designit-team repository. A downloaded source ZIP has no Git history."); }
  const origin = git(["remote", "get-url", "origin"]).trim();
  if (!/github\.com[:/]DadaQuota\/designit-team(?:\.git)?\/?$/i.test(origin)) throw new Error(`Choose your DadaQuota/designit-team clone. This origin is ${origin}.`);
  if (git(["status", "--porcelain"]).trim()) throw new Error("Your repository has unfinished changes. Commit them, or save them with git stash push -u -m \"Before photo workflow update\", then retry. Keep the extracted update outside the repository.");
  if (!process.argv.includes("--offline")) git(["fetch", "origin"], true);
  git(["bundle", "verify", bundle], true);
  const head = git(["bundle", "list-heads", bundle, `refs/heads/${branch}`]).trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error("The bundle does not contain the expected branch.");
  // Fetch objects without moving any existing branch or requiring a force update of a tracking ref.
  git(["fetch", bundle, `refs/heads/${branch}`], true);
  const local = `refs/heads/${branch}`, remote = `refs/remotes/origin/${branch}`;
  const exists = succeeds(["show-ref", "--verify", "--quiet", local]);
  const start = exists ? local : succeeds(["show-ref", "--verify", "--quiet", remote]) ? remote : head;
  if (!succeeds(["merge-base", "--is-ancestor", start, head]) && !succeeds(["merge-base", "--is-ancestor", head, start])) {
    throw new Error(`Your ${exists ? "local" : "remote"} ${branch} has divergent commits. The bundle objects are available locally, but no working branch was changed. Review git log --graph --oneline --all and merge deliberately; do not reset or force-push.`);
  }
  git(exists ? ["switch", branch] : ["switch", "-c", branch, start], true);
  if (succeeds(["merge-base", "--is-ancestor", start, head])) git(["merge", "--ff-only", head], true);
  else console.log("Your existing branch already contains this update. Keeping its newer commits.");
  console.log(`\nUpdated locally in ${root}. Nothing was pushed.\nNext:\n  npm ci\n  npm run check:tryon\n  npm run dev\nOpen http://localhost:3000 and choose Live Try-On or Photo Try-On.\nAfter reviewing:\n  git push -u origin ${branch}\nAny saved stash remains saved; review it before reapplying.`);
} catch (error) {
  console.error(`\nImport stopped: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
