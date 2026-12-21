// Auto-fix: when a shell command run by a coding agent has been silent far past what is normal for
// it, Burrow stops that command (and what it started). The agent gets an error back and carries on
// by itself, with no one at the keyboard. Only processes launched by a coding agent are touched.
import { execFile } from "node:child_process";

interface Proc { pid: number; ppid: number; name: string; args: string }

const AGENTS = /^(claude|codex|cursor|Cursor Helper.*|gemini|opencode|windsurf|Windsurf Helper.*|copilot|Code Helper.*)(\.exe)?$/i;
const AGENT_ARGS = /claude-code|@anthropic-ai|@openai\/codex|@google\/gemini-cli|opencode|[\/\\]claude( |$)|[\/\\]codex( |$)/i;
const base = (s: string) => s.split(/[\/\\]/).pop() ?? s;

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => execFile(cmd, args, { maxBuffer: 16_000_000, timeout: 8000, windowsHide: true }, (_e, out) => resolve(String(out ?? ""))));
}

async function processes(): Promise<Proc[]> {
  if (process.platform === "win32") {
    const out = await run("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress"]);
    try {
      const list = JSON.parse(out) as Array<Record<string, unknown>>;
      return list.map((p) => ({ pid: Number(p.ProcessId), ppid: Number(p.ParentProcessId), name: String(p.Name ?? ""), args: String(p.CommandLine ?? "") }));
    } catch { return []; }
  }
  const out = await run("ps", ["-axo", "pid=,ppid=,comm=,args="]);
  const list: Proc[] = [];
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (m) list.push({ pid: Number(m[1]), ppid: Number(m[2]), name: m[3], args: m[4] });
  }
  return list;
}

/** The processes running `command` under a coding agent, and everything they started. */
export function pickTargets(list: Proc[], command: string, self = process.pid): number[] {
  const key = command.trim().slice(0, 120);
  if (key.length < 3) return [];
  const byPid = new Map(list.map((p) => [p.pid, p]));
  const underAgent = (p: Proc) => {
    for (let q = byPid.get(p.ppid), n = 0; q && n < 30; q = byPid.get(q.ppid), n++) if (AGENTS.test(base(q.name)) || AGENT_ARGS.test(q.args)) return true;
    return false;
  };
  const roots = list.filter((p) => p.pid !== self && p.args.includes(key) && !AGENTS.test(base(p.name)) && !AGENT_ARGS.test(p.args) && underAgent(p));
  // keep the outermost: a shell running the command, not each of its children separately
  const rootSet = new Set(roots.map((p) => p.pid));
  const top = roots.filter((p) => !rootSet.has(p.ppid));
  const out = new Set<number>();
  const kids = (pid: number) => { for (const c of list) if (c.ppid === pid && !out.has(c.pid)) { out.add(c.pid); kids(c.pid); } };
  for (const p of top) { out.add(p.pid); kids(p.pid); }
  out.delete(self);
  return [...out];
}

/** Stops the hung command. Returns how many processes were stopped. */
export async function stopCommand(command: string): Promise<number> {
  const targets = pickTargets(await processes(), command);
  if (!targets.length) return 0;
  if (process.platform === "win32") {
    for (const pid of targets) await run("taskkill", ["/PID", String(pid), "/T", "/F"]);
    return targets.length;
  }
  for (const pid of targets) { try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ } }
  setTimeout(() => { for (const pid of targets) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } } }, 3000).unref();
  return targets.length;
}
