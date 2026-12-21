// Your permission rules. Hopper answers the agent's permission requests by himself when one of
// your rules says so, and asks you otherwise. Rules look like Claude Code's own:
//   "Bash(npm test*)"   a command (each part of a chained command must match)
//   "Read" / "Grep"     a whole tool
//   "Edit(src/**)"      a file, relative to the project
// Some commands are never allowed by a rule, whatever you wrote: Hopper always asks you for those.
import { isAbsolute, relative, resolve } from "node:path";
import { homedir } from "node:os";

export interface Rules { allow: string[]; deny: string[] }
export type Verdict = { behavior: "allow" | "deny"; rule: string } | { behavior: "ask"; guard?: string };

const parse = (r: string) => {
  const m = /^\s*([A-Za-z_][\w.-]*)\s*(?:\((.*)\))?\s*$/.exec(r);
  return m ? { tool: m[1].toLowerCase(), pat: m[2]?.trim() } : null;
};
/** "*" is anything in a command; in a file path it stops at "/", and "**" crosses folders. */
const glob = (pat: string, s: string, file = false) => {
  const re = "^" + pat.split(/(\*\*\/?|\*)/).map((p) => (p.startsWith("**") ? "(?:.*/)?" + (p.endsWith("/") ? "" : ".*") : p === "*" ? (file ? "[^/]*" : ".*") : p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))).join("") + "$";
  return new RegExp(re).test(s);
};

/** Commands no rule can allow: they can destroy things outside the project or send your files away. */
export function guard(command: string, cwd: string): string | undefined {
  const c = command.replace(/\s+/g, " ").trim();
  if (/[`]|\$\(/.test(c)) return "runs a sub-command";
  if (/(^|[;&|] *)sudo\b/.test(c)) return "uses sudo";
  if (/\b(curl|wget)\b[^|]*\|\s*(ba|z|da)?sh\b/.test(c)) return "pipes a download into a shell";
  if (/\bgit\s+push\b.*(\s-f\b|--force)/.test(c)) return "force-pushes";
  if (/\b(scp|rsync|sftp|nc|ncat|ftp)\b/.test(c) || /\bcurl\b.*(\s-T\b|--upload-file|\s-F\s*\S*@|--data(-binary)?\s*@|\s-d\s*@)/.test(c)) return "can send files off this computer";
  if (/\b(mkfs|diskutil\s+erase|shutdown|reboot)\b|\bdd\b.*\bof=\/dev\//.test(c)) return "touches the disk or the system";
  if (/\bchmod\s+(-R\s+)?777\b/.test(c)) return "opens permissions to everyone";
  if (/(\.ssh|\.aws|\.gnupg|\.config\/gh|Keychains)\b/.test(c)) return "touches your keys";
  // an agent must never be able to change its own permissions
  if (/\.burrow\b|\.claude\/settings|\.codex\/|47823|\/api\/(config|rules|permissions)/.test(c)) return "touches Burrow or agent settings";
  for (const m of c.matchAll(/\brm\s+((?:-\S+\s+)*)(.*?)(?=[;&|]|$)/g)) {
    if (!/-\S*[rRf]/.test(m[1] ?? "")) continue;
    for (const t of (m[2] ?? "").split(" ").filter(Boolean)) {
      const p = t.replace(/^["']|["']$/g, "").replace(/^~(?=\/|$)/, homedir()).replace(/^\$HOME/, homedir());
      const abs = isAbsolute(p) ? p : resolve(cwd, p);
      const rel = relative(cwd, abs);
      if (p === "/" || p === "*" || rel === "" || rel.startsWith("..") || isAbsolute(rel)) return "deletes outside the project";
    }
  }
  return undefined;
}

/** Splits a chained command into its parts (&&, ||, ;, |). */
const parts = (c: string) => c.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean);

function matches(rule: string, tool: string, command: string | undefined, file: string | undefined, cwd: string, whole: boolean): boolean {
  const r = parse(rule);
  if (!r || r.tool !== tool.toLowerCase()) return false;
  if (!r.pat) return true;
  if (command !== undefined) return whole ? glob(r.pat, command.trim()) : parts(command).every((p) => glob(r.pat!, p));
  if (file) { const rel = isAbsolute(file) ? relative(cwd, file) : file; return !rel.startsWith("..") && glob(r.pat, rel, true); }
  return false;
}

export function decide(rules: Rules, ev: { tool?: string; command?: string; file?: string; cwd?: string }): Verdict {
  const tool = ev.tool ?? "", cwd = ev.cwd ?? process.cwd();
  // deny: any part of the command, or the file, matching a deny rule
  for (const r of rules.deny) {
    const hit = ev.command !== undefined ? parts(ev.command).some((p) => matches(r, tool, p, undefined, cwd, true)) : matches(r, tool, undefined, ev.file, cwd, true);
    if (hit) return { behavior: "deny", rule: r };
  }
  if (ev.command !== undefined) { const g = guard(ev.command, cwd); if (g) return { behavior: "ask", guard: g }; }
  if (ev.file) {
    const rel = isAbsolute(ev.file) ? relative(cwd, ev.file) : ev.file;
    const isWrite = /^(edit|write|multiedit|notebookedit)$/i.test(tool);
    if (isWrite && (rel.startsWith("..") || isAbsolute(rel))) return { behavior: "ask", guard: "writes outside the project" };
    if (/(^|\/)(\.burrow|\.claude|\.codex|\.ssh|\.aws)(\/|$)|(^|\/)\.env(\.|$)/.test(rel)) return { behavior: "ask", guard: "touches settings or secrets" };
  }
  // allow: every part of a chained command must be covered by some allow rule
  if (ev.command !== undefined) {
    const ps = parts(ev.command);
    const ok = ps.length > 0 && ps.every((p) => rules.allow.some((r) => matches(r, tool, p, undefined, cwd, true)));
    const rule = rules.allow.find((r) => matches(r, tool, ps[0] ?? "", undefined, cwd, true));
    return ok && rule ? { behavior: "allow", rule } : { behavior: "ask" };
  }
  const rule = rules.allow.find((r) => matches(r, tool, undefined, ev.file, cwd, true));
  return rule ? { behavior: "allow", rule } : { behavior: "ask" };
}

/** The rule Hopper offers after you allowed the same thing a few times: "npm test --watch" → "Bash(npm test*)". */
export function ruleFor(ev: { tool?: string; command?: string; file?: string }): string | undefined {
  const tool = ev.tool ?? "";
  if (!tool) return undefined;
  if (ev.command !== undefined) {
    const p = parts(ev.command);
    if (p.length !== 1) return undefined;
    const words = p[0].split(" ").filter(Boolean);
    const head = /^(npm|pnpm|yarn|bun|npx|git|cargo|go|python3?|pip3?|make|docker|uv|poetry)$/.test(words[0] ?? "") ? words.slice(0, 2) : words.slice(0, 1);
    if (!head.length || head.join(" ").length < 2) return undefined;
    return `${tool}(${head.join(" ")}*)`;
  }
  return /^(read|grep|glob|ls|webfetch|websearch)$/i.test(tool) ? tool : undefined;
}

export function sanitizeRules(v: unknown): Rules {
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && !!parse(s) && s.length <= 200).slice(0, 200) : []);
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { allow: list(o.allow), deny: list(o.deny) };
}
