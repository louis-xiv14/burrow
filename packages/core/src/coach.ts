// Hopper the coach: follows each task step by step and turns it into useful signals.
// Everything is local and costs zero tokens.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";
import type { BurrowEvent } from "./events.js";
import type { StageState } from "./session.js";
import { loops, offTopic, receipt, receiptJson, repeated, skillFor, verify, type Evidence, type Step, type Verdict } from "./insights.js";
import { sanitizeRules, type Rules } from "./rules.js";
import { analyzeToolCall, isTestFile, type Tamper } from "./tamper.js";
import { statSync } from "node:fs";

export interface Tip { key: string; text: string; at: number; tone: "info" | "warn" }
export interface Offer { kind: "rule" | "team" | "skill"; label: string; value: string }
interface Trace { steps: Step[]; evidence: Evidence[]; tampered: Tamper[]; offTopic?: boolean; changedFiles?: number; diffFiles?: string[]; cleanStreak: number; stallOpen?: { at: number; tool: string; limit: number; leeway: number; worst: "slow" | "stuck" }; tipped: Set<string> }
export interface Counters { tampered: number; autoAllowed: number; autoDenied: number; autofixed: number; stalls: number; falseAlarms: number; loops: number; unverified: number; proved: number }
const zero = (): Counters => ({ tampered: 0, autoAllowed: 0, autoDenied: 0, autofixed: 0, stalls: 0, falseAlarms: 0, loops: 0, unverified: 0, proved: 0 });
const day = (t = Date.now()) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export class Coach {
  private traces = new Map<string, Trace>();
  private prompts: string[] = [];
  private days: Record<string, Counters> = {};
  private dir: string | null;
  lastUserAt = Date.now();
  private away: { at: number; kind: keyof Counters | "done" | "waiting" | "failed" }[] = [];
  paused = false;

  constructor(home: string | null) {
    this.dir = home;   // Burrow's own folder (~/.burrow)
    if (this.dir) { try { this.days = JSON.parse(readFileSync(join(this.dir, "coach.json"), "utf8")).days ?? {}; } catch { /* first run */ } }
  }
  private save() { if (this.dir) { try { mkdirSync(this.dir, { recursive: true }); writeFileSync(join(this.dir, "coach.json"), JSON.stringify({ days: this.days })); } catch { /* read-only */ } } }
  bump(k: keyof Counters, n = 1) {
    const d = (this.days[day()] ??= zero()); d[k] += n; this.save();
    this.away.push({ at: Date.now(), kind: k });
  }
  private trace(id: string): Trace {
    let t = this.traces.get(id);
    if (!t) { t = { steps: [], evidence: [], tampered: [], cleanStreak: 0, tipped: new Set() }; this.traces.set(id, t); }
    return t;
  }
  private tip(st: StageState & { tip?: Tip }, t: Trace, key: string, text: string, tone: Tip["tone"] = "warn") {
    if (t.tipped.has(key)) return;
    t.tipped.add(key);
    st.tip = { key, text, at: Date.now(), tone };
  }

  /** Every hook event, after the session state was updated. */
  onEvent(ev: BurrowEvent, st: StageState & { tip?: Tip; leeway?: number; loop?: string; verdict?: Verdict }, extra: { installedSkills: () => Set<string> }) {
    const t = this.trace(ev.sessionId);
    if (ev.hook === "UserPromptSubmit") {
      t.steps = []; t.evidence = []; t.tampered = []; t.offTopic = false; t.changedFiles = 0; t.diffFiles = []; t.tipped.clear(); st.verdict = undefined; st.loop = undefined; st.tip = undefined;
      if (ev.prompt) {
        this.prompts = [...this.prompts, ev.prompt].slice(-60);
        const skill = skillFor(this.prompts, extra.installedSkills());
        if (skill) this.tip(st, t, "skill:" + skill, `You often ask for this: the "${skill}" skill would help`, "info");
        const rep = repeated(this.prompts);
        if (rep) this.tip(st, t, "repeat:" + rep, `"${rep}…" again: worth turning into a skill`, "info");
      }
    }
    if (ev.hook === "PreToolUse" && ev.tool) {
      t.steps.push({ at: ev.at, tool: ev.tool, command: ev.command, file: ev.file });
      // test tampering, seen in the edit itself (for a full rewrite, against the file as it is now)
      let previous: string | undefined;
      if (/^(Write|write_file)$/i.test(ev.tool) && ev.file && isTestFile(ev.file)) {
        try { if (statSync(ev.file).size < 400_000) previous = readFileSync(ev.file, "utf8"); } catch { previous = ""; }
      }
      const found = analyzeToolCall(ev.tool, ev.input, previous);
      if (found.length) {
        t.tampered = [...t.tampered, ...found].slice(-20);
        this.bump("tampered");
        this.tip(st, t, "tamper:" + found[0].kind + found[0].file, `Test tampering? ${found[0].detail}`);
      }
    }
    if ((ev.hook === "PostToolUse" || ev.hook === "PostToolUseFailure") && ev.tool) {
      const ok = ev.hook === "PostToolUse" && ev.ok !== false;
      const open = [...t.steps].reverse().find((s) => s.ok === undefined && s.tool === ev.tool);
      if (open) { open.ok = ok; open.error = ev.error; } else t.steps.push({ at: ev.at, tool: ev.tool, command: ev.command, file: ev.file, ok, error: ev.error });
      // leeway: less patience right after a failure, a bit more after several clean steps (capped)
      t.cleanStreak = ok ? t.cleanStreak + 1 : 0;
      st.leeway = ok ? Math.min(1.4, 1 + 0.04 * t.cleanStreak) : 0.6;
      const lp = loops(t.steps);
      if (lp && st.loop !== lp) { st.loop = lp; this.bump("loops"); this.tip(st, t, "loop", `Going in circles: ${lp}`); }
      const ot = offTopic(t.steps, st.prompt);
      if (ot) { t.offTopic = true; this.tip(st, t, "off:" + ot, `Heads up: ${ot}`); }
    }
    if (t.steps.length > 400) t.steps = t.steps.slice(-300);
  }

  /** Tampering and changes found by comparing the project with the task's restore point (shell edits included). */
  addFromDiff(sessionId: string, found: Tamper[], files: string[]) {
    const t = this.trace(sessionId);
    const key = (x: Tamper) => x.kind + x.file.split(/[\/\\]/).pop();
    const seen = new Set(t.tampered.map(key));
    for (const f of found) if (!seen.has(key(f))) { t.tampered.push(f); this.bump("tampered"); }
    t.changedFiles = files.length;
    t.diffFiles = files;
  }

  markAuto(sessionId: string) { const s = this.trace(sessionId).steps; const last = s[s.length - 1]; if (last) last.auto = true; }

  /** The context window filling up, or a task getting expensive. */
  usage(st: StageState & { tip?: Tip }, contextTokens: number, taskTokens: number, alertAt: number) {
    const t = this.trace(st.sessionId);
    if (contextTokens > 150_000) this.tip(st, t, "compact", `Context is ${Math.round(contextTokens / 1000)}k tokens: /compact or a fresh session keeps the agent sharp`, "info");
    if (alertAt > 0 && taskTokens > alertAt) this.tip(st, t, "cost", `This task used ${Math.round(taskTokens / 1000)}k tokens so far`, "warn");
  }

  /** The task ended: was "done" proven? Writes a receipt you can paste in a pull request. */
  onStop(ev: BurrowEvent, st: StageState & { verdict?: Verdict; receipt?: string; tip?: Tip; loop?: string; checkpoint?: { sha: string } }) {
    const t = this.trace(ev.sessionId);
    const v = verify(t.steps, ev.lastMessage, t.evidence, t.tampered, { loop: !!st.loop, offTopic: t.offTopic, changedFiles: t.changedFiles });
    st.verdict = v;
    if (v.status === "unverified") this.bump("unverified");
    if (v.status === "proved") this.bump("proved");
    if (v.warnings.length) this.tip(st, t, "verify", `Check this: ${v.warnings[0]}`);
    if (this.dir && (v.edits || t.steps.length)) {
      try {
        const dir = join(this.dir, "receipts"); mkdirSync(dir, { recursive: true });
        const file = join(dir, `${day()}-${st.project.replace(/[^\w.-]/g, "_")}-${new Date().toTimeString().slice(0, 8).replace(/:/g, "")}.md`);
        // files changed by shell commands appear in the receipt too (as edits seen in the diff)
        const seenFiles = new Set(t.steps.map((s) => s.file).filter(Boolean));
        const fromDiff: Step[] = (t.diffFiles ?? []).filter((f) => !seenFiles.has(f)).map((f) => ({ at: Date.now(), tool: "Write", file: f, ok: true }));
        const base = { project: st.project, prompt: st.prompt, steps: [...t.steps, ...fromDiff], verdict: v, ms: st.stats.promptAt ? Date.now() - st.stats.promptAt : 0, tokens: st.tokens, evidence: t.evidence, checkpoint: st.checkpoint?.sha };
        writeFileSync(file, receipt(base));
        const hashes: Record<string, string> = {};
        for (const s of t.steps) if (s.file && !(s.file in hashes)) { try { hashes[s.file] = createHash("sha256").update(readFileSync(s.file)).digest("hex"); } catch { /* deleted */ } }
        writeFileSync(file.replace(/\.md$/, ".json"), JSON.stringify(receiptJson({ ...base, agent: st.source ?? "claude-code", hashes }), null, 2));
        st.receipt = file;
      } catch { /* read-only home */ }
    }
    this.away.push({ at: Date.now(), kind: "done" });
    return v;
  }

  /** Evidence from another tool (POST /api/evidence), e.g. a verifier like Ailin. */
  evidence(sessionId: string, e: Evidence) { const t = this.trace(sessionId); t.evidence = [...t.evidence, e].slice(-20); }

  // ── stall journal: every quiet stretch, how long, the window in place, and how it ended ──
  stallChange(st: StageState & { leeway?: number }, stall: "slow" | "stuck" | undefined, limit: number) {
    const t = this.trace(st.sessionId);
    if (stall && !t.stallOpen) { t.stallOpen = { at: st.updatedAt, tool: st.current.tool ?? "(thinking)", limit, leeway: st.leeway ?? 1, worst: stall }; this.bump("stalls"); }
    else if (stall && t.stallOpen && stall === "stuck") t.stallOpen.worst = "stuck";
  }
  /** Something happened: close the open quiet stretch. `how` = what ended it. */
  stallEnd(sessionId: string, how: "resumed" | "user" | "autofix") {
    const t = this.traces.get(sessionId);
    if (!t?.stallOpen) return;
    const o = t.stallOpen; t.stallOpen = undefined;
    if (how === "resumed") this.bump("falseAlarms");
    if (this.dir) { try { appendFileSync(join(this.dir, "stalls.jsonl"), JSON.stringify({ ...o, quietSec: Math.round((Date.now() - o.at) / 1000), how }) + "\n"); } catch { /* ignore */ } }
  }
  stallReport(): { tool: string; stalls: number; falseAlarmRate: number }[] {
    if (!this.dir) return [];
    let rows: { tool: string; how: string }[] = [];
    try { rows = readFileSync(join(this.dir, "stalls.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
    const by = new Map<string, { n: number; f: number }>();
    for (const r of rows) { const b = by.get(r.tool) ?? { n: 0, f: 0 }; b.n++; if (r.how === "resumed") b.f++; by.set(r.tool, b); }
    return [...by].map(([tool, b]) => ({ tool, stalls: b.n, falseAlarmRate: Math.round((b.f / b.n) * 100) / 100 })).sort((a, b) => b.stalls - a.stalls);
  }

  // ── welcome back: what happened while you were away ──
  userSeen(now = Date.now()): string | null {
    const gap = now - this.lastUserAt, since = this.lastUserAt;
    this.lastUserAt = now;
    const ev = this.away.filter((a) => a.at >= since);
    this.away = [];
    if (gap < 10 * 60_000 || !ev.length) return null;
    const n = (k: string) => ev.filter((a) => a.kind === k).length;
    const parts = [
      n("done") && `${n("done")} task${n("done") > 1 ? "s" : ""} done`,
      n("autoAllowed") && `${n("autoAllowed")} approved by your rules`,
      n("autofixed") && `${n("autofixed")} hung command${n("autofixed") > 1 ? "s" : ""} unstuck`,
      n("unverified") && `${n("unverified")} not verified`,
      n("loops") && `${n("loops")} loop${n("loops") > 1 ? "s" : ""} spotted`,
      n("tampered") && `${n("tampered")} test change${n("tampered") > 1 ? "s" : ""} to check`,
    ].filter(Boolean);
    return parts.length ? `While you were away (${Math.round(gap / 60000)} min): ${parts.join(" · ")}` : null;
  }

  week(): Counters & { days: number } {
    const out = zero(); let days = 0;
    for (let i = 0; i < 7; i++) { const d = this.days[day(Date.now() - i * 86400000)]; if (d) { days++; for (const k of Object.keys(out) as (keyof Counters)[]) out[k] += d[k] ?? 0; } }
    return { ...out, days };
  }
}

// ── team rules: <project>/.burrow/rules.json, shared in the repo ──
export function teamRules(cwd: string | null): { rules: Rules; hash: string } | null {
  if (!cwd) return null;
  const f = join(cwd, ".burrow", "rules.json");
  if (!existsSync(f)) return null;
  try {
    const raw = readFileSync(f, "utf8");
    return { rules: sanitizeRules(JSON.parse(raw)), hash: createHash("sha256").update(raw).digest("hex").slice(0, 16) };
  } catch { return null; }
}

export function installedSkills(burrowDir: string | null): Set<string> {
  if (!burrowDir) return new Set();
  const out = new Set<string>();
  for (const d of [join(homedir(), ".claude", "skills")]) { try { for (const n of readdirSync(d)) out.add(n); } catch { /* none */ } }
  return out;
}
