import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pickTargets, stopCommand } from "../autofix.js";

test("only the hung command under a coding agent is picked, with its children", () => {
  const ps = [
    { pid: 10, ppid: 1, name: "claude", args: "claude" },
    { pid: 11, ppid: 10, name: "zsh", args: "/bin/zsh -c npm test -- --watch" },
    { pid: 12, ppid: 11, name: "node", args: "node jest --watch" },
    { pid: 20, ppid: 1, name: "zsh", args: "/bin/zsh -c npm test -- --watch" },   // same command in your own terminal
    { pid: 30, ppid: 10, name: "zsh", args: "/bin/zsh -c ls" },
  ];
  assert.deepEqual(pickTargets(ps, "npm test -- --watch", 999).sort(), [11, 12]);
  assert.deepEqual(pickTargets(ps, "x", 999), [], "too short to be sure");
});

test("a real hung command under an agent is stopped", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "burrow-fix-"));
  const fake = join(dir, "claude");
  symlinkSync(process.execPath, fake);
  const cmd = "sleep 300; echo burrow-autofix-test";
  const agent = spawn(fake, ["-e", `require("child_process").spawn("sh", ["-c", ${JSON.stringify(cmd)}], { stdio: "ignore" }); setTimeout(() => {}, 60000);`], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const n = await stopCommand(cmd);
  assert.ok(n >= 1, "the command was found and stopped");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await stopCommand(cmd), 0, "nothing left to stop");
  agent.kill("SIGKILL");
});
