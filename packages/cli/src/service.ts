import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { burrowHome } from "@burrow/core";

/**
 * Keeps the daemon running in the background and starts it at login:
 * launchd on macOS, a systemd user unit on Linux, a detached process elsewhere.
 */

const LABEL = "dev.burrow.daemon";

function plistPath() { return join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`); }
function unitPath() { return join(homedir(), ".config", "systemd", "user", "burrow.service"); }
function pidPath() { return join(burrowHome(), "daemon.pid"); }
/**
 * The computer's language, read once at install time from the user's own shell, because a
 * background service started by launchd or systemd usually gets no LANG of its own.
 */
export function systemLocale(): string {
  if (process.platform === "darwin") {
    try {
      const out = execFileSync("defaults", ["read", "-g", "AppleLanguages"], { encoding: "utf8", timeout: 2000 });
      const first = out.match(/"?([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)*)"?/g)?.map((x) => x.replace(/"/g, "")).find((x) => /^[a-z]{2,3}/i.test(x));
      if (first) return first;
    } catch { /* fall through */ }
  }
  if (process.platform === "win32") {
    try { return Intl.DateTimeFormat().resolvedOptions().locale; } catch { /* fall through */ }
  }
  return process.env.LC_ALL || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || "en";
}

/**
 * A Node path that survives upgrades. Homebrew and version managers put Node in a
 * versioned folder (…/Cellar/node/26.1/bin/node) that disappears on update, so we
 * prefer the stable link that points to the current version when there is one.
 */
export function stableNode(): string {
  const exec = process.execPath;
  if (!/[\\/](Cellar|\.nvm|\.volta|fnm|\.asdf)[\\/]/.test(exec)) return exec;
  for (const p of ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"]) {
    if (existsSync(p)) return p;
  }
  return exec;
}

export function logPath() { return join(burrowHome(), "daemon.log"); }

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function run(cmd: string, args: string[]): boolean {
  try { execFileSync(cmd, args, { stdio: "ignore" }); return true; } catch { return false; }
}

export type ServiceKind = "launchd" | "systemd" | "windows" | "process";

export function serviceKind(): ServiceKind {
  if (process.platform === "darwin") return "launchd";
  if (process.platform === "linux" && run("systemctl", ["--user", "--version"])) return "systemd";
  if (process.platform === "win32") return "windows";
  return "process";
}

/** Registers and starts the daemon. `daemonJs` is the absolute path of core's dist/bin.js. */
export function installService(daemonJs: string): ServiceKind {
  const home = burrowHome();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const kind = serviceKind();
  if (kind === "launchd") {
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(stableNode())}</string><string>${xml(daemonJs)}</string></array>
  <key>EnvironmentVariables</key><dict><key>BURROW_HOME</key><string>${xml(home)}</string><key>BURROW_LANG</key><string>${xml(systemLocale())}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${xml(logPath())}</string>
  <key>StandardErrorPath</key><string>${xml(logPath())}</string>
</dict>
</plist>
`;
    mkdirSync(join(homedir(), "Library", "LaunchAgents"), { recursive: true });
    const uid = String(process.getuid?.() ?? "");
    run("launchctl", ["bootout", `gui/${uid}/${LABEL}`]);
    writeFileSync(plistPath(), plist);
    if (!run("launchctl", ["bootstrap", `gui/${uid}`, plistPath()])) run("launchctl", ["load", "-w", plistPath()]);
    run("launchctl", ["kickstart", "-k", `gui/${uid}/${LABEL}`]);
    return kind;
  }
  if (kind === "systemd") {
    mkdirSync(join(homedir(), ".config", "systemd", "user"), { recursive: true });
    writeFileSync(unitPath(), `[Unit]\nDescription=Burrow, a pixel-art companion for Claude\n\n[Service]\nExecStart="${stableNode()}" "${daemonJs}"\nEnvironment=BURROW_HOME=${home}\nEnvironment=BURROW_LANG=${systemLocale()}\nRestart=on-failure\n\n[Install]\nWantedBy=default.target\n`);
    run("systemctl", ["--user", "daemon-reload"]);
    run("systemctl", ["--user", "enable", "--now", "burrow.service"]);
    run("systemctl", ["--user", "restart", "burrow.service"]);
    return kind;
  }
  if (kind === "windows") {
    // Windows: a hidden launcher in the user's "Run" key starts Burrow at every login.
    const vbs = writeHiddenLauncher("start-daemon.vbs", stableNode(), [daemonJs], { BURROW_HOME: home, BURROW_LANG: systemLocale() });
    run("reg", ["add", RUN_KEY, "/v", "BurrowDaemon", "/t", "REG_SZ", "/d", `wscript.exe "${vbs}"`, "/f"]);
    stopService();
    run("wscript.exe", [vbs]);
    return kind;
  }
  startDetached(daemonJs);
  writeXdgAutostart("burrow-daemon", "Burrow", stableNode(), [daemonJs]);
  return kind;
}

const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";

/** A .vbs file that starts a program with no console window (Windows). */
export function writeHiddenLauncher(name: string, exe: string, args: string[], env: Record<string, string>): string {
  const q = (x: string) => `""${x.replace(/"/g, "")}""`;
  const setEnv = Object.entries(env).map(([k, v]) => `sh.Environment("Process")("${k}") = "${v.replace(/"/g, "")}"`).join("\r\n");
  const path = join(burrowHome(), name);
  writeFileSync(path, `Set sh = CreateObject("WScript.Shell")\r\n${setEnv}\r\nsh.Run "${[exe, ...args].map(q).join(" ")}", 0, False\r\n`);
  return path;
}

/** Linux without systemd: start at login through the desktop's autostart folder. */
export function writeXdgAutostart(id: string, name: string, exe: string, args: string[]) {
  if (process.platform !== "linux") return;
  const dir = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "autostart");
  mkdirSync(dir, { recursive: true });
  const quote = (x: string) => `"${x.replace(/"/g, "")}"`;
  writeFileSync(join(dir, `${id}.desktop`), `[Desktop Entry]\nType=Application\nName=${name}\nExec=env BURROW_HOME=${quote(burrowHome())} ${[exe, ...args].map(quote).join(" ")}\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\n`);
}

export function removeAutostart(id: string, regName: string) {
  if (process.platform === "win32") run("reg", ["delete", RUN_KEY, "/v", regName, "/f"]);
  if (process.platform === "linux") {
    const f = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "autostart", `${id}.desktop`);
    if (existsSync(f)) unlinkSync(f);
  }
}

export function startDetached(daemonJs: string) {
  const out = openSync(logPath(), "a");
  const child = spawn(process.execPath, [daemonJs], { detached: true, stdio: ["ignore", out, out], env: { ...process.env, BURROW_HOME: burrowHome(), BURROW_LANG: systemLocale() } });
  writeFileSync(pidPath(), String(child.pid));
  child.unref();
}

export function stopService(): void {
  const kind = serviceKind();
  if (kind === "launchd") run("launchctl", ["bootout", `gui/${process.getuid?.()}/${LABEL}`]);
  else if (kind === "windows") run("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*core*dist*bin.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"]);
  else if (kind === "systemd") run("systemctl", ["--user", "stop", "burrow.service"]);
  if (existsSync(pidPath())) {
    try { process.kill(Number(readFileSync(pidPath(), "utf8")), "SIGTERM"); } catch { /* already gone */ }
    try { unlinkSync(pidPath()); } catch { /* ignore */ }
  }
}

export function uninstallService(): void {
  stopService();
  const kind = serviceKind();
  removeAutostart("burrow-daemon", "BurrowDaemon");
  if (kind === "launchd" && existsSync(plistPath())) unlinkSync(plistPath());
  if (kind === "systemd" && existsSync(unitPath())) {
    run("systemctl", ["--user", "disable", "burrow.service"]);
    unlinkSync(unitPath());
    run("systemctl", ["--user", "daemon-reload"]);
  }
}

export function serviceInstalled(): boolean {
  const kind = serviceKind();
  if (kind === "launchd") return existsSync(plistPath());
  if (kind === "systemd") return existsSync(unitPath());
  if (kind === "windows") return run("reg", ["query", RUN_KEY, "/v", "BurrowDaemon"]);
  return existsSync(pidPath());
}

// ---------- floating Hopper (macOS helper) ----------
const PET_LABEL = "dev.burrow.pet";
const petPlistPath = () => join(homedir(), "Library", "LaunchAgents", `${PET_LABEL}.plist`);

/** Starts the floating Hopper at every login. Returns false when there is no helper for this system. */
export function installPet(petApp: string): boolean {
  const bin = join(petApp, "Contents", "MacOS", "BurrowPet");
  if (process.platform !== "darwin" || !existsSync(bin)) return false;
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${PET_LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(bin)}</string></array>
  <key>EnvironmentVariables</key><dict><key>BURROW_HOME</key><string>${xml(burrowHome())}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
  <key>ProcessType</key><string>Interactive</string>
</dict>
</plist>
`;
  const uid = String(process.getuid?.() ?? "");
  run("launchctl", ["bootout", `gui/${uid}/${PET_LABEL}`]);
  mkdirSync(join(homedir(), "Library", "LaunchAgents"), { recursive: true });
  writeFileSync(petPlistPath(), plist);
  if (!run("launchctl", ["bootstrap", `gui/${uid}`, petPlistPath()])) run("launchctl", ["load", "-w", petPlistPath()]);
  return true;
}

export function stopPet(): void {
  if (process.platform === "darwin") run("launchctl", ["bootout", `gui/${process.getuid?.()}/${PET_LABEL}`]);
}

export function uninstallPet(): void {
  stopPet();
  if (process.platform === "darwin" && existsSync(petPlistPath())) unlinkSync(petPlistPath());
}

// ---------- floating Hopper (Windows and Linux, Electron) ----------
function electronExe(dir: string): string | null {
  const exe = process.platform === "win32"
    ? join(dir, "node_modules", "electron", "dist", "electron.exe")
    : join(dir, "node_modules", "electron", "dist", "electron");
  return existsSync(exe) ? exe : null;
}

/** Starts the Electron floating Hopper now and at every login. Returns false if it is not built. */
export function installPetElectron(dir: string): boolean {
  if (process.platform === "darwin") return false;
  const exe = electronExe(dir), main = join(dir, "main.cjs");
  if (!exe) return false;
  stopPetElectron();
  if (process.platform === "win32") {
    const vbs = writeHiddenLauncher("start-hopper.vbs", exe, [main], { BURROW_HOME: burrowHome() });
    run("reg", ["add", RUN_KEY, "/v", "BurrowHopper", "/t", "REG_SZ", "/d", `wscript.exe "${vbs}"`, "/f"]);
    run("wscript.exe", [vbs]);
  } else {
    writeXdgAutostart("burrow-hopper", "Burrow Hopper", exe, [main]);
    if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
      const child = spawn(exe, [main], { detached: true, stdio: "ignore", env: { ...process.env, BURROW_HOME: burrowHome() } });
      writeFileSync(join(burrowHome(), "hopper.pid"), String(child.pid));
      child.unref();
    }
  }
  return true;
}

export function stopPetElectron(): void {
  if (process.platform === "win32") {
    run("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" | Where-Object { $_.CommandLine -like '*pet-electron*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"]);
  } else if (process.platform === "linux") {
    const pid = join(burrowHome(), "hopper.pid");
    if (existsSync(pid)) { try { process.kill(Number(readFileSync(pid, "utf8")), "SIGTERM"); } catch { /* gone */ } try { unlinkSync(pid); } catch { /* ignore */ } }
  }
}

export function uninstallPetElectron(): void {
  stopPetElectron();
  removeAutostart("burrow-hopper", "BurrowHopper");
}
