#!/usr/bin/env node
import { createRequire } from "node:module";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { burrowHome, loadConfig, VERSION, TOKEN_HEADER, analyzeDiff, restore } from "@burrow/core";
import { execFileSync } from "node:child_process";
import { claudeSettingsPath, desktopConfigPath, installDesktopConnector, installHooks, installedHookCount, uninstallDesktopConnector, uninstallHooks } from "./settings.js";
import { installTools, uninstallTools } from "./tools.js";
import { installPetElectron, uninstallPetElectron, stopPetElectron, installPet, installService, stableNode, stopPet, uninstallPet, logPath, serviceInstalled, startDetached, stopService, uninstallService } from "./service.js";

const require = createRequire(import.meta.url);
/** Absolute path of the daemon entry point shipped by @burrow/core. */
function daemonJs(): string {
  return join(dirname(require.resolve("@burrow/core/package.json")), "dist", "bin.js");
}

async function health(port: number, tries = 1): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(800) });
      if (r.ok) return true;
    } catch { /* not up yet */ }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

const say = (s: string) => console.log(s);

/** Personal Claude Code skill: lets any later session check, pause or remove Burrow on request. */
function skillDir(): string {
  return join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "skills", "burrow");
}

function writeSkill() {
  const cli = join(burrowHome(), "app", "packages", "cli", "dist", "cli.js");
  const node = stableNode();
  const c = (cmd: string) => "`\"" + node + "\" \"" + cli + "\" " + cmd + "`";
  mkdirSync(skillDir(), { recursive: true });
  writeFileSync(join(skillDir(), "SKILL.md"), `---
name: burrow
description: Burrow is installed on this computer (the pixel kangaroo Hopper that shows what Claude Code is doing). Use when the user asks about Burrow or Hopper, to check it, pause it, restart it, open its screen, update it, or remove / uninstall it.
---

# Burrow

Burrow runs by itself in the background and watches Claude Code sessions through hooks. It never uses tokens. Run these commands for the user, in their words' language:

- Check it: ${c("status")}
- Open its screen: ${c("open")}
- Today's recap (tasks, time, lines, Hopper's level): ${c("recap")}; add \`--card\` to open the shareable image card
- Pause it until the next login: ${c("stop")}
- Restart it: ${c("start")}
- Remove it completely (hooks, background service, files, and this skill): ${c("uninstall")}
  Run it only when the user asks to remove or uninstall Burrow. Tell them to restart open Claude Code sessions afterwards.
- Update it: clone the Burrow repository into a temporary folder, run \`node install.mjs\` there, then delete that folder.
`);
}

async function install() {
  const cfg = loadConfig();
  const { backup, events } = installHooks(cfg);
  say(`🦘 Burrow ${VERSION}`);
  say(`✓ ${events} hooks added to ${claudeSettingsPath()} (your existing hooks are kept)`);
  if (backup) say(`✓ Backup: ${backup}`);
  let kind: string = installService(daemonJs());
  let up = await health(cfg.port, 20);
  if (!up) {
    // The system service did not come up (e.g. no systemd user session): run it as a background process.
    startDetached(daemonJs());
    kind = "process";
    up = await health(cfg.port, 20);
  }
  say(up
    ? `✓ Daemon started (${kind === "launchd" ? "launchd, starts with your macOS session" : kind === "systemd" ? "systemd, starts with your session" : "background process"})`
    : `⚠ The daemon is not answering yet. Log: ${logPath()}`);
  const appDir = join(burrowHome(), "app");
  const conn = installDesktopConnector(stableNode(), join(appDir, "packages", "cli", "dist", "mcp.js"), burrowHome());
  say(conn === "added"
    ? "✓ Connector added to Claude Desktop: Hopper also follows conversations (quit and reopen Claude Desktop once)"
    : `⚠ ${desktopConfigPath()} could not be read: Claude Desktop connector not added`);
  if (installPetElectron(join(appDir, "packages", "pet-electron"))) say("✓ Floating Hopper on: he shows in the corner while Claude works");
  if (installPet(join(appDir, "packages", "pet-macos", "build", "BurrowPet.app"))) say("✓ Floating Hopper on: he shows in the corner while the Claude app is in front");
  const tools = installTools(stableNode(), join(appDir, "packages", "cli", "dist", "relay.js"), cfg.permissions.timeoutSec);
  for (const r of tools) {
    if (r.status === "added") say(`✓ ${r.name}: Hopper follows it too${r.note === "codex-trust" ? " (in Codex, run /hooks once and trust Burrow's hooks)" : ""}`);
    else say(`⚠ ${r.name}: hooks not added (${r.status}${r.note ? `: ${r.note}` : ""})`);
  }
  writeSkill();
  say("✓ Burrow stays installed and starts with your computer until you ask Claude to remove it.");
  say("→ New Claude Code sessions are followed by Hopper. Restart the ones already open.");
}

async function uninstall() {
  const n = uninstallHooks();
  uninstallService();
  uninstallPet();
  uninstallPetElectron();
  if (uninstallDesktopConnector()) say("✓ Connector removed from Claude Desktop");
  for (const name of uninstallTools()) say(`✓ Burrow hooks removed from ${name}`);
  say(`✓ ${n} Burrow hooks removed from ${claudeSettingsPath()} (everything else is untouched)`);
  rmSync(skillDir(), { recursive: true, force: true });
  rmSync(burrowHome(), { recursive: true, force: true });
  say("✓ Daemon stopped and removed from startup.");
  say("✓ Burrow files deleted. Nothing is left. Restart open Claude Code sessions.");
}

async function status() {
  const cfg = loadConfig();
  const up = await health(cfg.port);
  const hooks = installedHookCount();
  say(`🦘 Burrow ${VERSION}`);
  say(`Daemon     : ${up ? `running on http://127.0.0.1:${cfg.port}` : "stopped"}`);
  say(`Startup    : ${serviceInstalled() ? "automatic" : "manual"}`);
  say(`Hooks      : ${hooks < 0 ? "settings.json unreadable" : hooks === 0 ? "not installed" : `${hooks} installed`}`);
  if (up) {
    try {
      const r = await fetch(`http://127.0.0.1:${cfg.port}/api/state`, { headers: { [TOKEN_HEADER]: cfg.token } });
      const s = await r.json() as { sessions: Array<{ project: string; theme: string; subject: string | null; action: string; tier: number }> };
      if (!s.sessions.length) say("Sessions   : none yet");
      for (const x of s.sessions.slice(0, 5)) say(`Session    : ${x.project} · ${x.theme}${x.subject ? ` · ${x.subject}` : ""} · ${x.action} · tier ${x.tier}`);
    } catch { /* ignore */ }
  }
}

async function start() {
  const cfg = loadConfig();
  installPet(join(burrowHome(), "app", "packages", "pet-macos", "build", "BurrowPet.app"));
  if (await health(cfg.port)) return say("Burrow is already running.");
  installService(daemonJs());
  if (!(await health(cfg.port, 20))) startDetached(daemonJs());
  say((await health(cfg.port, 20)) ? "✓ Burrow started." : `⚠ No answer. Log: ${logPath()}`);
}

async function stop() {
  stopService();
  stopPet();
  stopPetElectron();
  say("✓ Burrow stopped until the next login (or `burrow start`).");
}

async function open() {
  const cfg = loadConfig();
  if (!(await health(cfg.port))) return say("Burrow is stopped: run `burrow start` first.");
  await fetch(`http://127.0.0.1:${cfg.port}/api/open`, { method: "POST", headers: { [TOKEN_HEADER]: cfg.token, "Content-Type": "application/json" }, body: "{}" });
  say("✓ Mission Control is opening in your browser.");
}

async function recap() {
  const cfg = loadConfig();
  if (!(await health(cfg.port))) return say("Burrow is stopped: run `burrow start` first.");
  const r = await fetch(`http://127.0.0.1:${cfg.port}/api/recap`, { headers: { [TOKEN_HEADER]: cfg.token } });
  const d = await r.json() as { text: string | null; progress: { level: number; xp: number; totalTasks: number } };
  say(`🦘 Today: ${d.text ?? "no task yet today."}`);
  say(`Hopper: level ${d.progress.level}, ${d.progress.xp} XP, ${d.progress.totalTasks} tasks in total.`);
  if (process.argv.includes("--card")) {
    await fetch(`http://127.0.0.1:${cfg.port}/api/open`, { method: "POST", headers: { [TOKEN_HEADER]: cfg.token, "Content-Type": "application/json" }, body: JSON.stringify({ page: "recap" }) });
    say("✓ The recap card is opening in your browser (download or copy it).");
  }
}

/** burrow verify [base]: tests skipped, deleted or weakened in this branch (what the GitHub Action checks). */
async function verify() {
  const base = process.argv[3] ?? "origin/main";
  let diff = "";
  try { diff = execFileSync("git", ["diff", "--no-color", "-M", `${base}...HEAD`], { encoding: "utf8", maxBuffer: 256_000_000, stdio: ["ignore", "pipe", "pipe"] }); }
  catch { throw new Error(`can't compare with "${base}". Give the branch to compare with: burrow verify main`); }
  const found = analyzeDiff(diff);
  if (!found.length) { say(`✓ No test tampering against ${base}: no skipped, deleted or weakened tests.`); return; }
  say(`✗ ${found.length} test change(s) to check against ${base}:`);
  for (const t of found) say(`  - [${t.kind}] ${t.detail}`);
  process.exitCode = 1;
}

/** burrow undo <checkpoint>: put the project back as it was at a Burrow restore point. */
async function undo() {
  const sha = process.argv[3];
  if (!sha) {
    const refs = execFileSync("git", ["for-each-ref", "--format=%(objectname:short) %(creatordate:relative)  %(subject)", "--sort=-refname", "--count=10", "refs/burrow/checkpoints/"], { encoding: "utf8" }).trim();
    say(refs ? `Restore points (newest first):\n${refs}\n\nburrow undo <id>  puts the project back (the current state is saved first).` : "No Burrow restore point in this repository.");
    return;
  }
  const full = execFileSync("git", ["rev-parse", "--verify", `${sha}^{commit}`], { encoding: "utf8" }).trim();
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const r = await restore(root, full);
  say(`✓ Restored. ${r.removed.length} file(s) created since were removed. The state before this undo is saved: burrow undo ${r.safety?.sha.slice(0, 10) ?? "?"}`);
}

const commands: Record<string, () => Promise<void>> = { install, uninstall, status, start, stop, open, recap, verify, undo };
const cmd = process.argv[2] ?? "status";
if (!commands[cmd]) {
  say("Usage: burrow <install | uninstall | status | start | stop | open | recap [--card] | verify [base] | undo [id]>");
  process.exit(cmd === "help" || cmd === "--help" ? 0 : 1);
}
commands[cmd]().catch((e: Error) => { console.error(`✗ ${e.message}`); process.exit(1); });
