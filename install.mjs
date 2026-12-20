#!/usr/bin/env node
// Burrow installer. Run by Claude Code (or by hand) from a fresh clone:  node install.mjs
// It builds Burrow, copies it to ~/.burrow/app (so the clone can be deleted),
// adds the hooks to ~/.claude/settings.json, starts the daemon at every login,
// and installs a small skill so any later Claude Code session can remove it.
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const major = Number(process.versions.node.split(".")[0]);
if (major < 20) { console.error(`✗ Burrow needs Node 20 or newer (you have ${process.versions.node}).`); process.exit(1); }

const home = process.env.BURROW_HOME ?? join(homedir(), ".burrow");
const app = join(home, "app");
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: ["ignore", "inherit", "inherit"] });

console.log("🦘 Installing Burrow…");
run("npm install --no-audit --no-fund --loglevel=error", here);
run("npm run build --silent", here);

// macOS: build the floating Hopper with the Command Line Tools when they are there.
if (process.platform === "darwin") {
  try {
    execSync("xcrun --find swiftc", { stdio: "ignore" });
    run("sh packages/pet-macos/build.sh build > /dev/null", here);
  } catch {
    console.log("⚠ Floating Hopper not built: install Apple's tools with `xcode-select --install`, then run the installer again.");
  }
}

// Windows and Linux: the floating Hopper runs in Electron (downloaded once, about 100 MB).
if (process.platform === "win32" || process.platform === "linux") {
  try {
    run("npm install --no-audit --no-fund --loglevel=error", join(here, "packages", "pet-electron"));
  } catch {
    console.log("⚠ Floating Hopper not installed (Electron could not be downloaded). Mission Control still works in the browser.");
  }
}

// Copy the built project to a stable place. Stop the old daemon first if this is an update.
const oldCli = join(app, "packages", "cli", "dist", "cli.js");
if (existsSync(oldCli)) { try { run(`"${process.execPath}" "${oldCli}" stop`, app); } catch { /* ignore */ } }
if (here !== app) {
  rmSync(app, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
  cpSync(here, app, { recursive: true, verbatimSymlinks: true, filter: (src) => !src.split(/[\\/]/).includes(".git") });
}
run(`"${process.execPath}" "${join(app, "packages", "cli", "dist", "cli.js")}" install`, app);
