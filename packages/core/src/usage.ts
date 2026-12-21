// Token count from Claude Code's own session transcript (a local JSONL file). Burrow reads it on
// disk: no model call, no token spent. Each assistant message carries a `usage` block; a message
// can be written on several lines, so lines are counted once per message id.
import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, sep } from "node:path";

export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number }
export const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
export const totalTokens = (u: Usage) => u.input + u.output + u.cacheRead + u.cacheWrite;

interface Cursor { offset: number; seen: Set<string>; usage: Usage; rest: string }
const cursors = new Map<string, Cursor>();
const MAX_READ = 32 * 1024 * 1024;

/** Only transcripts inside the user's home folder, ending in .jsonl. */
export function allowedTranscript(path: string | undefined, home = homedir()): string | null {
  if (!path || !path.endsWith(".jsonl")) return null;
  const abs = resolve(path), root = resolve(home);
  return abs.startsWith(root + sep) && existsSync(abs) ? abs : null;
}

/** Adds what was written to the transcript since the last call, and returns the session's total. */
export function readUsage(path: string): Usage {
  let c = cursors.get(path);
  if (!c) { c = { offset: 0, seen: new Set(), usage: emptyUsage(), rest: "" }; cursors.set(path, c); }
  let size = 0;
  try { size = statSync(path).size; } catch { return c.usage; }
  if (size < c.offset) { c.offset = 0; c.seen.clear(); c.usage = emptyUsage(); c.rest = ""; }   // rewritten
  const len = Math.min(size - c.offset, MAX_READ);
  if (len <= 0) return c.usage;
  const buf = Buffer.alloc(len);
  const fd = openSync(path, "r");
  try { readSync(fd, buf, 0, len, c.offset); } finally { closeSync(fd); }
  c.offset += len;
  const lines = (c.rest + buf.toString("utf8")).split("\n");
  c.rest = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.includes("\"usage\"")) continue;
    try {
      const j = JSON.parse(line);
      const m = j.message ?? j, u = m?.usage;
      if (!u || typeof u !== "object") continue;
      const id = String(m.id ?? j.uuid ?? line.length + ":" + c.offset);
      if (c.seen.has(id)) continue;
      c.seen.add(id);
      c.usage.input += Number(u.input_tokens) || 0;
      c.usage.output += Number(u.output_tokens) || 0;
      c.usage.cacheRead += Number(u.cache_read_input_tokens) || 0;
      c.usage.cacheWrite += Number(u.cache_creation_input_tokens) || 0;
    } catch { /* a partial or foreign line */ }
  }
  return c.usage;
}

/** "12.3k" */
export function shortCount(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
}

/** How full the context is: the input size of the last model call (input + cache), from the transcript's tail. */
export function lastContext(path: string): number {
  try {
    const size = statSync(path).size, len = Math.min(size, 512 * 1024);
    const buf = Buffer.alloc(len), fd = openSync(path, "r");
    try { readSync(fd, buf, 0, len, size - len); } finally { closeSync(fd); }
    const lines = buf.toString("utf8").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes("\"usage\"")) continue;
      try {
        const u = JSON.parse(lines[i])?.message?.usage;
        if (u) return (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      } catch { /* partial line */ }
    }
  } catch { /* unreadable */ }
  return 0;
}
