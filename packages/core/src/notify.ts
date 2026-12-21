// Desktop notification when a task ends, so you can look away while the agent works.
import { execFile } from "node:child_process";

export type Notifier = (title: string, body: string) => void;

export const systemNotify: Notifier = (title, body) => {
  const done = () => {};
  try {
    if (process.platform === "darwin") {
      const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      execFile("osascript", ["-e", `display notification "${esc(body)}" with title "${esc(title)}"`], done);
    } else if (process.platform === "linux") {
      execFile("notify-send", ["--app-name=Burrow", title, body], done);
    } else if (process.platform === "win32") {
      const ps = `Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; ` +
        `$n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; ` +
        `$n.ShowBalloonTip(6000, $env:BURROW_T, $env:BURROW_B, 'Info'); Start-Sleep -Seconds 7; $n.Dispose()`;
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps],
        { windowsHide: true, env: { ...process.env, BURROW_T: title, BURROW_B: body } }, done);
    }
  } catch { /* no notifier on this system */ }
};
