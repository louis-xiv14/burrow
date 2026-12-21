// Your permission rules. Hopper answers the agent's permission requests by himself when one of
// your rules says so, and asks you otherwise. Rules look like Claude Code's own:
//   "Bash(npm test*)"   a command (each part of a chained command must match)
//   "Read" / "Grep"     a whole tool
//   "Edit(src/**)"      a file, relative to the project
// Some commands are never allowed by a rule, whatever you wrote: Hopper always asks you for those.
import { posix, win32 } from "node:path";
import { homedir } from "node:os";

export interface RuleSet { allow: string[]; deny: string[] }
export interface Rules extends RuleSet {
  /** careful: ask everything (deny rules still apply) · normal: your rules · trust: also read-only tools, edits inside the project and common dev commands. */
  profile?: "careful" | "normal" | "trust";
  /** Rules for one project, by folder path. */
  projects?: Record<string, RuleSet>;
  /** Team rule files (.burrow/rules.json in a repo) you accepted, by content hash. */
  trustedTeams?: string[];
}

/** What "trust" adds: reading, editing inside the project, and everyday dev commands. Guards still apply. */
export const TRUST: string[] = ["Read", "Grep", "Glob", "LS", "WebSearch", "Edit(**)", "MultiEdit(**)", "Write(**)",
  "Bash(ls*)", "Bash(pwd*)", "Bash(cat *)", "Bash(head *)", "Bash(tail *)", "Bash(wc *)", "Bash(grep *)", "Bash(rg *)", "Bash(find *)",
  "Bash(git status*)", "Bash(git diff*)", "Bash(git log*)", "Bash(git show*)", "Bash(git add*)", "Bash(git commit*)", "Bash(git checkout -b*)",
  "Bash(npm test*)", "Bash(npm run *)", "Bash(pnpm test*)", "Bash(pnpm run *)", "Bash(yarn test*)", "Bash(npx tsc*)", "Bash(npx vitest*)", "Bash(npx jest*)",
  "Bash(pytest*)", "Bash(python -m pytest*)", "Bash(cargo test*)", "Bash(cargo build*)", "Bash(cargo check*)", "Bash(go test*)", "Bash(go build*)", "Bash(make*)"];

/** The rules that apply in this folder: yours, the project's, a trusted team file, and the profile. */
export function effective(rules: Rules, cwd: string | undefined, team?: { rules: RuleSet; hash: string } | null): RuleSet {
  const allow = [...rules.allow], deny = [...rules.deny];
  for (const [dir, r] of Object.entries(rules.projects ?? {})) if (cwd && (cwd === dir || cwd.startsWith(dir.replace(/\/$/, "") + "/"))) { allow.push(...r.allow); deny.push(...r.deny); }
  if (team) { deny.push(...team.rules.deny); if (rules.trustedTeams?.includes(team.hash)) allow.push(...team.rules.allow); }
  if (rules.profile === "trust") allow.push(...TRUST);
  return { allow: rules.profile === "careful" ? [] : allow, deny };
}
export type Verdict = { behavior: "allow" | "deny"; rule: string } | { behavior: "ask"; guard?: string };

const parse = (r: string) => {
  const m = /^\s*([A-Za-z_][\w.-]*)\s*(?:\((.*)\))?\s*$/.exec(r);
  return m ? { tool: m[1].toLowerCase(), pat: m[2]?.trim() } : null;
};
// Paths are compared with the right flavour (Windows or POSIX), always written with "/" afterwards.
const flavour = (...p: string[]) => (p.some((x) => /^[A-Za-z]:[\\/]|\\/.test(x)) ? win32 : posix);
const isAbsolute = (p: string) => posix.isAbsolute(p) || win32.isAbsolute(p);
const resolve = (base: string, p: string) => flavour(base, p).resolve(base, p);
const relative = (from: string, to: string) => flavour(from, to).relative(from, to).replace(/\\/g, "/");

/** "*" is anything in a command; in a file path it stops at "/", and "**" crosses folders. */
const glob = (pat: string, s: string, file = false) => {
  const re = "^" + pat.split(/(\*\*\/?|\*)/).map((p) => (p.startsWith("**") ? "(?:.*/)?" + (p.endsWith("/") ? "" : ".*") : p === "*" ? (file ? "[^/]*" : ".*") : p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))).join("") + "$";
  return new RegExp(re).test(s);
};

/** Commands no rule can allow: they can destroy things outside the project or send your files away. */
export function guard(command: string, cwd: string): string | undefined {
  const c = command.replace(/\s+/g, " ").trim();
  if (/[`]|\$\(|<\(|>\(/.test(c)) return "runs a sub-command";
  if (/(^|[;&|]\s*|\s)(eval|exec|source|xargs)\b|\b(ba|z|da|k|fi)?sh\s+-c\b|\b(python3?|node|ruby|perl|php|deno|bun)\s+(-c|-e|--eval|-p)\b/.test(c)) return "runs code from a string";
  if (/\bfind\b.*\s-(delete|exec|execdir|ok)\b/.test(c)) return "find that deletes or runs things";
  // redirections and tee writing outside the project
  for (const m of c.matchAll(/(?:>>?|\btee(?:\s+-a)?)\s*([^\s;&|]+)/g)) {
    const p = (m[1] ?? "").replace(/^["']|["']$/g, "").replace(/^~(?=\/|$)/, homedir()).replace(/^\$HOME/, homedir());
    if (!p || p === "/dev/null" || p.startsWith("&") || /^\/dev\/std(out|err)$/.test(p)) continue;
    const rel = relative(cwd, isAbsolute(p) ? p : resolve(cwd, p));
    if (rel.startsWith("..") || isAbsolute(rel)) return "writes outside the project";
  }
  if (/(^|[;&|] *)sudo\b/.test(c)) return "uses sudo";
  if (/\b(curl|wget)\b[^|]*\|\s*(ba|z|da)?sh\b/.test(c)) return "pipes a download into a shell";
  if (/\bgit\s+push\b.*(\s-f\b|--force)/.test(c)) return "force-pushes";
  if (/\b(scp|rsync|sftp|nc|ncat|ftp)\b/.test(c) || /\bcurl\b.*(\s-T\b|--upload-file|\s-F\s*\S*@|--data(-binary)?\s*@|\s-d\s*@)/.test(c)) return "can send files off this computer";
  if (/\b(mkfs|diskutil\s+erase|shutdown|reboot)\b|\bdd\b.*\bof=\/dev\//.test(c)) return "touches the disk or the system";
  if (/\bchmod\s+(-R\s+)?777\b/.test(c)) return "opens permissions to everyone";
  if (/(\.ssh|\.aws|\.gnupg|\.config\/gh|Keychains)\b/.test(c)) return "touches your keys";
  // an agent must never be able to change its own permissions
  if (/\.burrow\b|\.claude\/settings|\.codex\/|47823|\/api\/(config|rules|permissions)/.test(c)) return "touches Burrow or agent settings";
  // an empty variable or a drive path turns a cleanup into "rm -rf /" (real incidents)
  if (/\brm\s+(-\S*[rRf]\S*\s+)+[^;&|]*(\$\{?\w|cygpath|%\w+%)/.test(c)) return "deletes a path built from a variable";
  if (/\brsync\b.*--delete/.test(c)) return "mirrors with --delete";
  if (/\bgit\s+(reset\s+--hard|clean\s+-\S*[fdx]|checkout\s+(--\s+)?\.(\s|$)|restore\s+(--\S+\s+)*\.(\s|$)|stash\s+(drop|clear)|push\s+.*--delete|branch\s+-D)/.test(c)) return "discards work that is not saved";
  if (/\b(rmdir\s+\/s|del\s+\/[sq]|Remove-Item\b.*-Recurse|format\s+[a-z]:)/i.test(c)) return "deletes recursively (Windows)";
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
const parts = (c: string) => c.split(/&&|\|\||;|\||(?<![>&])&(?![>&])|\n/).map((s) => s.trim()).filter(Boolean);

function matches(rule: string, tool: string, command: string | undefined, file: string | undefined, cwd: string, whole: boolean): boolean {
  const r = parse(rule);
  if (!r || r.tool !== tool.toLowerCase()) return false;
  if (!r.pat) return true;
  if (command !== undefined) return whole ? glob(r.pat, command.trim()) : parts(command).every((p) => glob(r.pat!, p));
  if (file) { const rel = isAbsolute(file) ? relative(cwd, file) : file; return !rel.startsWith("..") && glob(r.pat, rel, true); }
  return false;
}

export function decide(rules: RuleSet, ev: { tool?: string; command?: string; file?: string; cwd?: string }): Verdict {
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
  const out: Rules = { allow: list(o.allow), deny: list(o.deny) };
  if (o.profile === "careful" || o.profile === "normal" || o.profile === "trust") out.profile = o.profile;
  if (o.projects && typeof o.projects === "object") {
    out.projects = {};
    for (const [k, r] of Object.entries(o.projects as Record<string, unknown>).slice(0, 50)) if (typeof k === "string" && k.startsWith("/") || /^[A-Za-z]:\\/.test(k)) { const rr = (r ?? {}) as Record<string, unknown>; out.projects[k] = { allow: list(rr.allow), deny: list(rr.deny) }; }
  }
  if (Array.isArray(o.trustedTeams)) out.trustedTeams = o.trustedTeams.filter((h): h is string => typeof h === "string" && /^[0-9a-f]{16}$/.test(h)).slice(0, 100);
  return out;
}
