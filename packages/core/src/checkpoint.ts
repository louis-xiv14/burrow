// Restore points for a project, before each task. Claude Code's own /rewind only covers files changed
// by its edit tools; a shell command (rm, mv, a redirect, a generator) is out of its reach. Burrow
// records the whole working tree in git, under refs/burrow/, with a separate index: your staged
// files, your branch and your history are never touched. Undo puts the files back as they were
// (and removes files the agent created), after saving the current state, so undo can be undone.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

export interface Checkpoint { sha: string; ref: string; root: string; at: number }

function git(args: string[], cwd: string, env: Record<string, string> = {}, timeout = 15000): Promise<string> {
  // read-only commands don't take optional locks (so they never collide with the agent's git);
  // the index refresh must write, so it does
  const locks = args[0] === "update-index" ? {} : { GIT_OPTIONAL_LOCKS: "0" };
  return new Promise((ok, fail) => execFile("git", args, { cwd, timeout, maxBuffer: 64_000_000, env: { ...process.env, ...env, ...locks }, windowsHide: true }, (e, out, err) => (e ? fail(new Error(String(err || e.message).trim())) : ok(String(out).trim()))));
}

function gitStdin(args: string[], cwd: string, env: Record<string, string>, input: string): Promise<string> {
  return new Promise((ok, fail) => {
    const p = execFile("git", args, { cwd, timeout: 60000, maxBuffer: 64_000_000, env: { ...process.env, ...env, GIT_OPTIONAL_LOCKS: "0" }, windowsHide: true }, (e, out, err) => (e ? fail(new Error(String(err || e.message).trim())) : ok(String(out).trim())));
    p.stdin?.end(input);
  });
}

export async function repoRoot(cwd: string): Promise<string | null> {
  try { return await git(["rev-parse", "--show-toplevel"], cwd); } catch { return null; }
}

/** Saves the project as it is now. null when the folder is not in a git repository. */
export async function snapshot(cwd: string, label = "task", keep = 30): Promise<Checkpoint | null> {
  const root = await repoRoot(cwd);
  if (!root) return null;
  const index = join(tmpdir(), `burrow-idx-${randomBytes(6).toString("hex")}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    let head: string | null = null;
    try { head = await git(["rev-parse", "--verify", "-q", "HEAD"], root); } catch { head = null; }
    if (head) await git(["read-tree", head], root, env);
    await git(["add", "-A", "--", "."], root, env, 30000);   // tracked + untracked, .gitignore respected
    const tree = await git(["write-tree"], root, env);
    const msg = `burrow checkpoint: ${label.replace(/\s+/g, " ").slice(0, 80)}`;
    const sha = await git(["commit-tree", tree, ...(head ? ["-p", head] : []), "-m", msg], root, { GIT_AUTHOR_NAME: "Burrow", GIT_AUTHOR_EMAIL: "burrow@localhost", GIT_COMMITTER_NAME: "Burrow", GIT_COMMITTER_EMAIL: "burrow@localhost" });
    const ref = `refs/burrow/checkpoints/${Date.now()}`;
    await git(["update-ref", ref, sha], root);
    // keep the last `keep` restore points
    const refs = (await git(["for-each-ref", "--format=%(refname)", "--sort=-refname", "refs/burrow/checkpoints/"], root)).split("\n").filter(Boolean);
    for (const old of refs.slice(keep)) await git(["update-ref", "-d", old], root).catch(() => {});
    return { sha, ref, root, at: Date.now() };
  } catch {
    return null;
  } finally {
    try { unlinkSync(index); } catch { /* not created */ }
  }
}

/** Puts the project back as it was at `sha`. Saves the current state first and returns it. */
export async function restore(root: string, sha: string): Promise<{ safety: Checkpoint | null; written: number; removed: string[] }> {
  if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Error("bad checkpoint");
  await git(["cat-file", "-e", `${sha}^{tree}`], root);
  const safety = await snapshot(root, "before undo");
  const index = join(tmpdir(), `burrow-idx-${randomBytes(6).toString("hex")}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    const wanted = new Set((await git(["ls-tree", "-r", "-z", "--name-only", sha], root)).split("\0").filter(Boolean));
    const now = (await git(["ls-files", "-z", "-co", "--exclude-standard"], root)).split("\0").filter(Boolean);
    // files the agent created since the checkpoint (never ignored files, never outside the repo)
    const removed: string[] = [];
    for (const f of now) {
      if (wanted.has(f)) continue;
      const abs = resolve(root, f);
      if (!abs.startsWith(resolve(root) + sep)) continue;
      try { rmSync(abs, { force: true }); removed.push(f); } catch { /* already gone */ }
    }
    // only rewrite what differs from the restore point (untouched files keep their bytes and dates)
    const changed = new Set((await git(["diff", "--name-only", "-z", sha, "--", "."], root)).split("\0").filter(Boolean));
    for (const f of wanted) if (!existsSync(resolve(root, f))) changed.add(f);
    const paths = [...changed].filter((f) => wanted.has(f));
    await git(["read-tree", sha], root, env);
    if (paths.length) await gitStdin(["checkout-index", "-f", "-z", "--stdin"], root, env, paths.join("\0") + "\0");
    // refresh the real index's file info only (no content change): line-ending conversion on
    // Windows would otherwise show restored files as modified
    await git(["update-index", "-q", "--refresh"], root).catch(() => {});
    return { safety, written: wanted.size, removed };
  } finally {
    try { unlinkSync(index); } catch { /* not created */ }
  }
}

/** What changed in the project since a restore point (working tree vs the checkpoint), as a unified diff.
 *  Catches edits made by shell commands (sed -i, redirects, scripts) that never went through an edit tool. */
export async function diffSince(root: string, sha: string): Promise<string> {
  if (!/^[0-9a-f]{40,64}$/.test(sha)) return "";
  try { return await git(["diff", "--no-color", "-M", sha, "--", "."], root, {}, 20000); } catch { return ""; }
}
