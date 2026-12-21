// Burrow floating Hopper for Windows and Linux. A transparent, frameless, always-on-top window in
// the corner of the screen showing the /pet page of the local daemon. Clicks pass through it
// except on the zones the page reports (Hopper, buttons, cards), like the macOS version.
// Windows: shown while the Claude app is in front. Linux: shown while Claude is working
// (Linux has no Claude desktop app). Set "pet.showIn" in ~/.burrow/config.json to change it.
// In winter (December to February, "snow" in config.json), a second transparent window lays a
// night sky with snow, shooting stars and Santa over the window of the coding app in front
// (Windows, and Linux on X11 with xdotool). Clicks always go through it.
const { app, BrowserWindow, screen, ipcMain, shell, globalShortcut } = require("electron");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { spawn } = require("node:child_process");
const os = require("node:os");

const W = 440, H = 320;
const home = process.env.BURROW_HOME || join(os.homedir(), ".burrow");
let win = null, zones = [], active = false, claudeFront = false, ignoring = true;
let snowWin = null, snowRect = null, snowOn = false;

// Coding apps by process name: the Claude app, terminals (Claude Code, Codex, Gemini…), editors.
const CODING_APPS = ["claude", "windowsterminal", "powershell", "pwsh", "cmd", "conhost", "wezterm-gui", "alacritty", "ghostty", "kitty",
  "cursor", "code", "code-insiders", "windsurf", "zed", "codex", "gnome-terminal-server", "konsole", "xfce4-terminal", "tilix", "terminator", "warp", "warp-terminal"];

function config() {
  try {
    const c = JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
    const mode = c.pet?.mode && c.pet.mode !== "auto" ? c.pet.mode : process.platform === "win32" ? "claude-front" : "working";
    const showIn = c.pet?.showIn?.length ? c.pet.showIn : CODING_APPS;
    const m = new Date().getMonth();
    const snow = c.snow === "on" || ((c.snow ?? "auto") === "auto" && (m === 11 || m <= 1));
    const scene = typeof c.scene === "string" ? c.scene : "auto", hotkeys = c.pet?.hotkeys !== false;
    return { port: c.port || 47823, token: c.token, mode, showIn, snow, scene, hotkeys };
  } catch { return null; }
}

function place() {
  if (!win) return;
  const wa = screen.getPrimaryDisplay().workArea;
  win.setBounds({ x: wa.x + wa.width - W - 8, y: wa.y + wa.height - H - 4, width: W, height: H });
}

function updateVisibility() {
  const c = config();
  const show = c?.mode === "always" || (c?.mode === "claude-front" ? claudeFront : active);
  if (!win) return;
  if (show && !win.isVisible()) { place(); win.showInactive(); }
  else if (!show && win.isVisible()) { win.hide(); }
}

function load() {
  const c = config();
  if (!c || !c.token) return setTimeout(load, 5000);
  win.loadURL(`http://127.0.0.1:${c.port}/pet#t=${c.token}`).catch(() => setTimeout(load, 5000));
}

const listed = (name) => (config()?.showIn || []).map((x) => x.toLowerCase().replace(/\.exe$/, "")).includes(String(name).toLowerCase());

/** The app in front changed, or its window moved: { name, rect } (rect in screen DIPs, or null). */
function onFront(name, rect) {
  const isListed = listed(name);
  if (isListed !== claudeFront) { claudeFront = isListed; updateVisibility(); }
  placeSnow(isListed ? rect : null);
}

// Windows: which app is in front and where its window is (a small PowerShell loop, no extra
// dependency). The process is made DPI-aware so the rectangle is in real pixels.
function watchForegroundWindows() {
  const ps = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class FG { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
[DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s); }
"@
[void][FG]::SetProcessDPIAware()
$last = ""
while ($true) {
  $h = [FG]::GetForegroundWindow(); $p = 0; [void][FG]::GetWindowThreadProcessId($h, [ref]$p)
  try { $n = (Get-Process -Id $p -ErrorAction Stop).ProcessName } catch { $n = "" }
  $r = New-Object FG+RECT; $ok = [FG]::DwmGetWindowAttribute($h, 9, [ref]$r, 16)
  if ($ok -eq 0 -and -not [FG]::IsIconic($h)) { $line = "$n|$($r.L)|$($r.T)|$($r.R)|$($r.B)" } else { $line = "$n|" }
  if ($line -ne $last) { [Console]::Out.WriteLine($line); [Console]::Out.Flush(); $last = $line }
  Start-Sleep -Milliseconds 120
}`;
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps], { windowsHide: true });
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d; let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const [name, l, t, r, b] = buf.slice(0, i).trim().split("|"); buf = buf.slice(i + 1);
      let rect = null;
      if (b !== undefined) {
        const px = { x: +l, y: +t, width: +r - +l, height: +b - +t };
        try { rect = screen.screenToDipRect(null, px); } catch { rect = px; }
      }
      onFront(name, rect);
    }
  });
  app.on("before-quit", () => child.kill());
}

// Linux (X11): the active window and its process, through xdotool when it is installed.
// Wayland does not let apps see other windows: there, no snow (Hopper still works).
function watchForegroundLinux() {
  const { execFile } = require("node:child_process");
  let busy = false;
  const tick = () => {
    if (busy || !config()?.snow) return;
    busy = true;
    execFile("xdotool", ["getactivewindow", "getwindowpid", "getwindowgeometry", "--shell"], { timeout: 800 }, (err, out) => {
      busy = false;
      if (err) { if (err.code === "ENOENT") clearInterval(timer); return; }
      const lines = String(out).trim().split("\n"), pid = parseInt(lines[0], 10);
      const v = Object.fromEntries(lines.slice(1).map((x) => x.split("=")));
      let name = "";
      try { name = readFileSync(`/proc/${pid}/comm`, "utf8").trim(); } catch { /* gone */ }
      const rect = v.WIDTH ? { x: +v.X, y: +v.Y, width: +v.WIDTH, height: +v.HEIGHT } : null;
      if (!listed(name)) return placeSnow(null);   // Hopper's own visibility follows Claude's work on Linux
      placeSnow(rect);
    });
  };
  const timer = setInterval(tick, 150);
}

// ---------- the winter night window ----------
function makeSnow() {
  const c = config();
  if (!c?.snow || snowWin) return;
  snowWin = new BrowserWindow({
    width: 400, height: 300, frame: false, transparent: true, resizable: false, movable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, show: false, alwaysOnTop: true,
    backgroundColor: "#00000000",
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  snowWin.setAlwaysOnTop(true, "floating");            // under Hopper, over the app
  snowWin.setIgnoreMouseEvents(true);                   // every click goes to the app below
  snowWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  snowWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  snowWin.loadURL(`http://127.0.0.1:${c.port}/snow?scene=${encodeURIComponent(c.scene)}`).catch(() => { snowWin.destroy(); snowWin = null; setTimeout(makeSnow, 5000); });
  setInterval(() => {
    if (!snowWin || !snowWin.isVisible()) return;
    const p = screen.getCursorScreenPoint(), b = snowWin.getBounds();
    if (p.x < b.x - 60 || p.y < b.y - 60 || p.x > b.x + b.width + 60 || p.y > b.y + b.height + 60) return;
    snowWin.webContents.executeJavaScript(`window.snow && window.snow.cursor(${p.x - b.x}, ${p.y - b.y})`).catch(() => {});
  }, 33);
}

function placeSnow(rect) {
  if (!snowWin) return;
  if (!rect || rect.width < 200 || rect.height < 150) { snowRect = null; if (snowWin.isVisible()) snowWin.hide(); return; }
  const same = snowRect && snowRect.x === rect.x && snowRect.y === rect.y && snowRect.width === rect.width && snowRect.height === rect.height;
  if (!same) {
    const resized = snowRect && (snowRect.width !== rect.width || snowRect.height !== rect.height);
    snowRect = rect;
    snowWin.setBounds({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
    const js = `window.snow && window.snow.geometry({ w: ${Math.round(rect.width)}, h: ${Math.round(rect.height)}, ledges: [] })` + (resized ? "; window.snow.scrolled()" : "");
    snowWin.webContents.executeJavaScript(js).catch(() => {});
  }
  if (!snowWin.isVisible()) {
    snowWin.showInactive();
    if (process.env.BURROW_DEBUG) setTimeout(() => snowWin.webContents.capturePage().then((img) => require("node:fs").writeFileSync(process.env.BURROW_DEBUG_SNOW || "/tmp/burrow-snow.png", img.toPNG())), 9000);
  }
  if (win && win.isVisible()) win.moveTop();         // Hopper stays above the snow
}

app.whenReady().then(() => {
  // Ctrl+Alt+Y / Ctrl+Alt+N answer a waiting permission request from any app.
  if (config()?.hotkeys) for (const [keys, kind] of [["Control+Alt+Y", "allow"], ["Control+Alt+N", "deny"], ["Control+Alt+P", "pause"]]) {
    try { globalShortcut.register(keys, () => win?.webContents.executeJavaScript(`window.burrowHotkey && window.burrowHotkey('${kind}')`).catch(() => {})); } catch { /* taken by another app */ }
  }
  app.on("will-quit", () => globalShortcut.unregisterAll());
  win = new BrowserWindow({
    width: W, height: H, frame: false, transparent: true, resizable: false, movable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, show: false, alwaysOnTop: true,
    backgroundColor: "#00000000",
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  // Links opened from Hopper (dashboard, recap) go to the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("did-fail-load", (_e, code, desc) => { if (process.env.BURROW_DEBUG) console.log("fail", code, desc); setTimeout(load, 5000); });
  if (process.env.BURROW_DEBUG) { win.webContents.on("did-finish-load", () => console.log("loaded", win.webContents.getURL().split("#")[0])); win.webContents.on("console-message", (_e, l, m) => console.log("page:", m)); win.on("show", () => { console.log("shown", JSON.stringify(win.getBounds())); setTimeout(() => win.webContents.capturePage().then((img) => require("node:fs").writeFileSync(process.env.BURROW_DEBUG_SHOT || "/tmp/burrow-pet.png", img.toPNG())), 2500); }); }
  win.webContents.on("render-process-gone", () => setTimeout(load, 1000));
  place();
  load();
  screen.on("display-metrics-changed", place);

  // Clicks: only over the zones the page drew.
  setInterval(() => {
    if (!win || !win.isVisible()) return;
    const p = screen.getCursorScreenPoint(), b = win.getBounds();
    const x = p.x - b.x, y = p.y - b.y;
    const over = zones.some(([zx, zy, zw, zh]) => x >= zx && x < zx + zw && y >= zy && y < zy + zh);
    if (over === ignoring) { ignoring = !over; win.setIgnoreMouseEvents(ignoring, { forward: true }); }
  }, 33);

  ipcMain.on("burrow", (_e, msg) => {
    if (process.env.BURROW_DEBUG) console.log("ipc", JSON.stringify(msg).slice(0, 120));
    if (msg?.type === "hits" && Array.isArray(msg.rects)) zones = msg.rects;
    else if (msg?.type === "activity") { active = !!msg.on; updateVisibility(); }
  });

  makeSnow();
  if (process.platform === "win32") watchForegroundWindows();
  else if (process.platform === "linux") watchForegroundLinux();
  updateVisibility();
});

app.on("window-all-closed", (e) => e.preventDefault());
if (!app.requestSingleInstanceLock()) app.quit();
