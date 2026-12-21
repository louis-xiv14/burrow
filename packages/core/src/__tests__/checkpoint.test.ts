import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { restore, snapshot } from "../checkpoint.js";

const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();

test("undo puts everything back, including shell changes, and never touches your index or ignored files", async () => {
  const d = mkdtempSync(join(tmpdir(), "cp-"));
  g(d, "init", "-q");
  writeFileSync(join(d, ".gitignore"), "node_modules/\n");
  writeFileSync(join(d, "a.txt"), "original");
  g(d, "add", "."); g(d, "commit", "-qm", "init");
  writeFileSync(join(d, "b.txt"), "untracked but mine");
  writeFileSync(join(d, "staged.txt"), "staged"); g(d, "add", "staged.txt");
  const statusBefore = g(d, "status", "--porcelain");
  const cp = await snapshot(d, "fix it");
  assert.ok(cp && cp.ref.startsWith("refs/burrow/checkpoints/"));
  assert.equal(g(d, "status", "--porcelain"), statusBefore, "snapshot leaves the index alone");
  // the agent: edits, deletes with the shell, creates files, fills node_modules
  writeFileSync(join(d, "a.txt"), "broken by agent");
  unlinkSync(join(d, "b.txt"));
  writeFileSync(join(d, "c.txt"), "new from agent");
  mkdirSync(join(d, "node_modules")); writeFileSync(join(d, "node_modules", "x.js"), "dep");
  const r = await restore(d, cp!.sha);
  assert.equal(readFileSync(join(d, "a.txt"), "utf8"), "original");
  assert.equal(readFileSync(join(d, "b.txt"), "utf8"), "untracked but mine");
  assert.equal(existsSync(join(d, "c.txt")), false);
  assert.ok(r.removed.includes("c.txt"));
  assert.equal(existsSync(join(d, "node_modules", "x.js")), true, "ignored files untouched");
  assert.equal(g(d, "status", "--porcelain"), statusBefore, "index and status as before the task");
  // the undo can itself be undone
  await restore(d, r.safety!.sha);
  assert.equal(readFileSync(join(d, "a.txt"), "utf8"), "broken by agent");
  assert.equal(existsSync(join(d, "c.txt")), true);
});

test("no git repository: no restore point, no error", async () => {
  assert.equal(await snapshot(mkdtempSync(join(tmpdir(), "nogit-"))), null);
});
