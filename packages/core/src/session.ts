import { resolveLang, tr } from "./i18n.js";
import { classify, type Theme } from "./classifier.js";
import { lineDelta, readTodos, toolKind, type BurrowEvent, type ToolKind } from "./events.js";
import type { BurrowConfig } from "./config.js";
import { shortCount } from "./usage.js";
import type { Verdict } from "./insights.js";

/** 1 = mini card, 2 = small scene, 3 = full Mission Control. */
export type Tier = 1 | 2 | 3;

export type Action =
  | "arriving" | "reading-prompt" | "thinking" | ToolKind
  | "waiting-permission" | "celebrating" | "failed" | "stuck" | "done" | "leaving" | "idle";

export interface AgentActor { id: string; type: string; status: "working" | "done"; startedAt: number; lastMessage?: string }
export interface Task { id: string; subject: string; status: "pending" | "in_progress" | "completed" }
/** A log line: `key` + `vars` let each viewer show it in its own language; `text` is the daemon's rendering. */
export interface LogLine { at: number; kind: "prompt" | "tool" | "ok" | "fail" | "agent" | "task" | "permission" | "stop" | "info"; text: string; key?: string; vars?: Record<string, string | number> }

export interface StageState {
  sessionId: string;
  /** The coding tool, when it is not Claude Code: "Codex", "Cursor"… */
  source?: string;
  project: string;
  cwd: string | null;
  prompt: string | null;
  theme: Theme;
  subject: string | null;
  tier: Tier;
  action: Action;
  current: { tool?: string; file?: string; command?: string; pattern?: string };
  /** Set by the daemon's stall detector when nothing has happened for a while (see stall.ts). */
  stall?: "slow" | "stuck";
  /** A hung command Burrow stopped during this task (auto-fix), and whether it already told the agent to go on. */
  fixed?: { command: string; at: number; min: number };
  nudged?: boolean;
  /** The proof gate already sent the agent back once in this task. */
  proofNudged?: boolean;
  /** Hopper answered a permission by himself, following one of your rules. */
  auto?: { behavior: "allow" | "deny"; what: string; rule: string; at: number };
  /** Something Hopper offers: a rule after you allowed the same thing several times, or a repo's team rules. */
  offer?: { kind: "rule" | "team" | "skill"; label: string; value: string };
  /** A one-off piece of advice (a loop, an off-topic change, a full context…). */
  tip?: { key: string; text: string; at: number; tone: "info" | "warn" };
  /** Stall patience multiplier: lower right after a failure, higher after clean steps. */
  leeway?: number;
  loop?: string;
  /** Was "done" proven? Set when the task ends. */
  verdict?: Verdict;
  /** The restore point saved before this task (git, refs/burrow/…), for one-click undo. */
  checkpoint?: { sha: string; root: string; at: number };
  /** Where the task's receipt was written. */
  receipt?: string;
  /** Tokens used by the session so far, read from the agent's transcript (Claude Code). */
  tokens?: number;
  lastResult: { ok: boolean; label: string; at: number } | null;
  tasks: Task[];
  agents: AgentActor[];
  stats: { tools: number; ok: number; fail: number; filesRead: number; filesEdited: number; add: number; del: number; startedAt: number; promptAt: number | null };
  stuck: { key: string; count: number } | null;
  celebrate: "none" | "sing" | "launch" | "party";
  log: LogLine[];
  updatedAt: number;
}

const MAX_LOG = 40;

export class Session {
  readonly id: string;
  private s: StageState;
  private filesRead = new Set<string>();
  private filesEdited = new Set<string>();
  private toolsThisPrompt = 0;
  private failures = new Map<string, number>();
  private pendingTool = new Map<string, string>();

  private lang() { return resolveLang(this.cfg.locale); }

  constructor(id: string, cwd: string | undefined, now: number, private cfg: BurrowConfig) {
    this.id = id;
    this.s = {
      sessionId: id,
      project: projectName(cwd),
      cwd: cwd ?? null,
      prompt: null,
      theme: "general",
      subject: null,
      tier: 1,
      action: "arriving",
      current: {},
      lastResult: null,
      tasks: [],
      agents: [],
      stats: { tools: 0, ok: 0, fail: 0, filesRead: 0, filesEdited: 0, add: 0, del: 0, startedAt: now, promptAt: null },
      stuck: null,
      celebrate: "none",
      log: [],
      updatedAt: now,
    };
  }

  get state(): StageState { return this.s; }

  private log(at: number, kind: LogLine["kind"], text: string, key?: string, vars?: Record<string, string | number>) {
    const line: LogLine = { at, kind, text: (key ? tr(this.lang(), key, vars) : text).slice(0, 120) };
    if (key) { line.key = key; if (vars) line.vars = vars; }
    this.s.log.unshift(line);
    if (this.s.log.length > MAX_LOG) this.s.log.length = MAX_LOG;
  }

  private raise(t: Tier) { if (t > this.s.tier) this.s.tier = t; }

  /** Re-evaluates the tier from what Claude is actually doing in this prompt. */
  private reTier(now: number) {
    if (this.toolsThisPrompt >= 1) this.raise(2);
    const working = this.s.stats.promptAt != null ? (now - this.s.stats.promptAt) / 1000 : 0;
    if (
      this.toolsThisPrompt >= this.cfg.display.toolsForMission ||
      this.s.tasks.length > 0 ||
      this.s.agents.some((a) => a.status === "working") ||
      working >= this.cfg.display.secondsForMission
    ) this.raise(3);
  }

  apply(ev: BurrowEvent): void {
    const now = ev.at;
    const s = this.s;
    s.updatedAt = now;
    s.stall = undefined;   // any news from the agent means it is alive
    if (ev.cwd && s.project === "project") s.project = projectName(ev.cwd);
    if (ev.cwd && !s.cwd) s.cwd = ev.cwd;
    // Work reported for a task Burrow never saw start (Burrow restarted in the middle of it, or
    // the tool skipped the prompt event): it is a task in progress all the same.
    const WORK = ["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "SubagentStart", "TaskCreated"];
    if (s.stats.promptAt == null && WORK.includes(ev.hook)) s.stats.promptAt = now;

    switch (ev.hook) {
      case "SessionStart":
        s.action = "arriving";
        this.log(now, "info", "", ev.source === "resume" ? "msg.resumed" : "msg.opened");
        break;

      case "UserPromptSubmit": {
        const c = classify(ev.prompt ?? "", this.cfg.keywords as never);
        s.prompt = ev.prompt ?? null;
        s.fixed = undefined; s.nudged = false; s.proofNudged = false;
        s.theme = c.theme;
        s.subject = c.subject;
        s.tier = 1;
        s.action = "reading-prompt";
        s.current = {};
        s.lastResult = null;
        s.celebrate = "none";
        s.stuck = null;
        s.stats.promptAt = now;
        this.toolsThisPrompt = 0;
        this.failures.clear();
        this.log(now, "prompt", ev.prompt ?? "");
        break;
      }

      case "PreToolUse": {
        const kind = toolKind(ev.tool);
        s.action = kind;
        s.current = { tool: ev.tool, file: ev.file, command: ev.command, pattern: ev.pattern };
        if (ev.toolUseId && ev.tool) this.pendingTool.set(ev.toolUseId, ev.tool);
        this.toolsThisPrompt++;
        s.stats.tools++;
        if (kind === "planning") {
          const todos = readTodos(ev.input);
          if (todos) s.tasks = todos.map((t, i) => ({ id: String(i + 1), subject: t.content, status: t.status }));
        }
        this.log(now, "tool", describe(ev));
        break;
      }

      case "PostToolUse":
      case "PostToolUseFailure": {
        const ok = ev.hook === "PostToolUse";
        const kind = toolKind(ev.tool);
        if (ev.toolUseId) this.pendingTool.delete(ev.toolUseId);
        if (ok) s.stats.ok++; else s.stats.fail++;
        if (kind === "reading" && ev.file && !this.filesRead.has(ev.file)) { this.filesRead.add(ev.file); s.stats.filesRead = this.filesRead.size; }
        if (kind === "typing" && ok) {
          if (ev.file) { this.filesEdited.add(ev.file); s.stats.filesEdited = this.filesEdited.size; }
          const d = lineDelta(ev.tool, ev.input);
          s.stats.add += d.add;
          s.stats.del += d.del;
        }
        const key = stuckKey(ev);
        if (!ok && !ev.error?.includes("interrupt")) {
          const n = (this.failures.get(key) ?? 0) + 1;
          this.failures.set(key, n);
          if (n >= this.cfg.stuck.failures) s.stuck = { key, count: n };
        } else if (ok) {
          this.failures.delete(key);
          if (s.stuck?.key === key) s.stuck = null;
        }
        const label = ok ? (kind === "running" ? `${ev.command ?? ev.tool} ✓` : `${ev.tool} ✓`) : firstLine(ev.error) ?? `${ev.tool} ✗`;
        s.lastResult = { ok, label, at: now };
        s.action = s.stuck ? "stuck" : ok ? (kind === "running" ? "celebrating" : "thinking") : "failed";
        this.log(now, ok ? "ok" : "fail", label);
        break;
      }

      case "PermissionRequest":
        s.action = "waiting-permission";
        s.current = { tool: ev.tool, file: ev.file, command: ev.command, pattern: ev.pattern };
        this.log(now, "permission", "", "hud.allow.x", { x: describe(ev) });
        break;

      case "Notification":
        if (ev.notificationType === "permission_prompt" || ev.notificationType === "agent_needs_input" || ev.notificationType === "elicitation_dialog") {
          s.action = "waiting-permission";
          if (ev.message) this.log(now, "permission", ev.message); else this.log(now, "permission", "", "msg.waiting");
        } else if (ev.notificationType === "idle_prompt") {
          s.action = "idle";
        }
        break;

      case "SubagentStart":
        if (ev.agentId && !s.agents.some((a) => a.id === ev.agentId)) {
          s.agents.push({ id: ev.agentId, type: ev.agentType ?? "agent", status: "working", startedAt: now });
          if (s.action !== "waiting-permission") s.action = "delegating";
          this.log(now, "agent", "", "msg.subagentStart", { x: ev.agentType ?? "" });
        }
        break;

      case "SubagentStop": {
        const a = s.agents.find((x) => x.id === ev.agentId);
        if (a) { a.status = "done"; a.lastMessage = ev.lastMessage?.slice(0, 200); }
        this.log(now, "agent", "", "msg.subagentDone", { x: ev.agentType ?? "" });
        break;
      }

      case "TaskCreated":
        if (ev.taskId && ev.taskSubject && !s.tasks.some((t) => t.id === ev.taskId)) {
          s.tasks.push({ id: ev.taskId, subject: ev.taskSubject, status: "pending" });
          this.log(now, "task", "", "msg.task", { x: ev.taskSubject ?? "" });
        }
        break;

      case "TaskCompleted": {
        const t = s.tasks.find((x) => x.id === ev.taskId) ?? s.tasks.find((x) => x.subject === ev.taskSubject);
        if (t) t.status = "completed";
        this.log(now, "task", `✓ ${ev.taskSubject ?? t?.subject ?? ""}`);
        break;
      }

      case "Stop":
        s.action = "done";
        s.current = {};
        s.agents = s.agents.filter((a) => a.status === "working");
        s.celebrate = s.theme === "voiceover" ? "sing" : s.theme === "deploy" && s.stats.fail === 0 ? "launch" : s.stats.fail === 0 && s.stats.tools > 0 ? "party" : "none";
        this.log(now, "stop", "", "act.done");
        break;

      case "PreCompact":
        this.log(now, "info", "", "msg.compaction");
        break;

      case "SessionEnd":
        s.action = "leaving";
        this.log(now, "info", "", "act.leaving");
        break;
    }
    this.reTier(now);
  }

  /** Called on a timer: a long-running prompt reaches tier 3 even without new events. Returns true if the tier changed. */
  tick(now: number): boolean {
    const a = this.s.action;
    if (a === "done" || a === "leaving" || a === "idle" || this.s.stats.promptAt == null) return false;
    const before = this.s.tier;
    this.reTier(now);
    // (no updatedAt bump: it means "last news from the agent", which the stall detector relies on)
    return this.s.tier !== before;
  }

  /** One-line summary for the chat card at Stop. */
  summary(now: number): string {
    const s = this.s;
    const secs = Math.max(0, Math.round((now - (s.stats.promptAt ?? s.stats.startedAt)) / 1000));
    const dur = secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : `${secs} s`;
    const done = s.tasks.filter((t) => t.status === "completed").length;
    // Language-neutral symbols, plus the theme in the user's language.
    const parts = [`🦘 Burrow · ${tr(this.lang(), "theme." + s.theme)}${s.subject ? ` · ${s.subject}` : ""}`, `🔧 ${s.stats.tools}`];
    if (s.tasks.length) parts.push(`✅ ${done}/${s.tasks.length}`);
    if (s.stats.add || s.stats.del) parts.push(`+${s.stats.add} −${s.stats.del}`);
    if (s.stats.fail) parts.push(`❌ ${s.stats.fail}`);
    if (s.tokens) parts.push(`🪙 ${shortCount(s.tokens)}`);
    parts.push(`⏱ ${dur}`);
    return parts.join(" · ");
  }
}

/** English theme names (each viewer translates them with the "theme.*" keys). */
export const THEME_LABEL: Record<Theme, string> = {
  bugfix: "Bugfix", frontend: "Frontend", backend: "Backend", tests: "Tests & perf", deploy: "Deployment",
  voiceover: "Voice-over", security: "Security", docs: "Docs", general: "Mission",
};

function projectName(cwd?: string): string {
  if (!cwd) return "project";
  const parts = cwd.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? "project";
}

/** The most telling line of an error: skips "Exit code 1" in favour of e.g. "FAIL tests/login.test.ts". */
function firstLine(s?: string): string | undefined {
  const lines = (s ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const pick = lines.find((l) => !/^exit code \d+$/i.test(l)) ?? lines[0];
  return pick?.slice(0, 120);
}

function stuckKey(ev: BurrowEvent): string {
  return `${ev.tool ?? "?"}:${ev.command ?? ev.file ?? ev.pattern ?? ""}`;
}

export function describe(ev: BurrowEvent): string {
  const base = (p?: string) => (p ? p.split(/[\\/]/).pop() : undefined);
  if (ev.command) return `${ev.tool} ${ev.command}`;
  if (ev.file) return `${ev.tool} ${base(ev.file)}`;
  if (ev.pattern) return `${ev.tool} "${ev.pattern}"`;
  return ev.tool ?? ev.hook;
}

export class SessionStore {
  private sessions = new Map<string, Session>();
  constructor(private cfg: BurrowConfig) {}

  setConfig(cfg: BurrowConfig) { this.cfg = cfg; }

  apply(ev: BurrowEvent): Session {
    let sess = this.sessions.get(ev.sessionId);
    if (!sess) {
      sess = new Session(ev.sessionId, ev.cwd, ev.at, this.cfg);
      this.sessions.set(ev.sessionId, sess);
    }
    sess.apply(ev);
    return sess;
  }

  get(id: string) { return this.sessions.get(id); }

  /** Sessions whose tier changed on this tick. */
  tick(now: number): Session[] {
    return [...this.sessions.values()].filter((s) => s.tick(now));
  }

  all(): StageState[] {
    return [...this.sessions.values()].map((s) => s.state).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Forgets sessions that ended or went quiet for a long time. */
  prune(now: number, maxIdleMs = 6 * 60 * 60 * 1000) {
    for (const [id, s] of this.sessions) {
      const st = s.state;
      if ((st.action === "leaving" && now - st.updatedAt > 60_000) || now - st.updatedAt > maxIdleMs) this.sessions.delete(id);
    }
  }
}
