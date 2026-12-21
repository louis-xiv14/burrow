// Hopper's progression: every finished task gives XP, levels unlock décor items around him,
// and each day is summed up for the daily recap. Stored in ~/.burrow/progress.json.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { StageState } from "./session.js";

export interface DayStats {
  date: string;        // YYYY-MM-DD, local time
  tasks: number;
  ok: number;          // tasks finished without a failure
  tools: number;
  add: number;
  del: number;
  files: number;
  activeMs: number;
  xp: number;
  themes: Record<string, number>;
  projects: Record<string, number>;
  /** Tokens the agents used (read from their transcripts, when available). */
  tokens?: number;
  /** The day's tasks, newest last (at most 40), for the history in the recap. */
  items?: DayItem[];
}

export interface DayItem { at: number; project: string; title: string; ok: boolean; tools: number; ms: number; tokens?: number; source?: string }

export interface Progress {
  xp: number;
  level: number;
  totalTasks: number;
  streak: number;      // consecutive days with at least one task
  lastDay: string | null;
  unlocked: string[];
  clicks?: number;     // clicks on Hopper
  days: DayStats[];    // newest last, 60 days kept
  achievements?: string[];
  totalAdd?: number;   // lines added, all time
  okRun?: number;      // tasks in a row without a failure
}

export interface ProgressEvent { gained: number; levelUp: number | null; unlocked: string[]; achievements?: string[] }

/** Achievements: a little pixel badge each, unlocked once. */
export const ACHIEVEMENTS: Array<{ id: string; check: (p: Progress, ctx: { hour: number }) => boolean }> = [
  { id: "first-task", check: (p) => p.totalTasks >= 1 },
  { id: "tasks-10", check: (p) => p.totalTasks >= 10 },
  { id: "tasks-100", check: (p) => p.totalTasks >= 100 },
  { id: "tasks-1000", check: (p) => p.totalTasks >= 1000 },
  { id: "night-owl", check: (_p, c) => c.hour >= 0 && c.hour < 5 },
  { id: "early-bird", check: (_p, c) => c.hour >= 5 && c.hour < 7 },
  { id: "streak-3", check: (p) => p.streak >= 3 },
  { id: "streak-7", check: (p) => p.streak >= 7 },
  { id: "streak-30", check: (p) => p.streak >= 30 },
  { id: "lines-1000", check: (p) => (p.totalAdd ?? 0) >= 1000 },
  { id: "flawless-10", check: (p) => (p.okRun ?? 0) >= 10 },
  { id: "clicker-500", check: (p) => (p.clicks ?? 0) >= 500 },
  { id: "level-50", check: (p) => p.level >= 50 },
];

/**
 * Milestones every 50 levels: Hopper grows, finds a partner, then has joeys.
 * (Older versions unlocked décor items; those ids are simply ignored now.)
 */
export const MILESTONES: Array<{ id: string; level: number }> = [
  { id: "grow", level: 50 },
  { id: "partner", level: 100 },
  { id: "joey1", level: 150 },
  { id: "joey2", level: 200 },
  { id: "joey3", level: 250 },
];
/** @deprecated kept so older imports keep working */
export const ITEMS = MILESTONES;

/** XP for one click on Hopper. */
export const CLICK_XP = 10;

/** Total XP needed to reach a level: 50, 150, 300, 500… */
export const xpForLevel = (level: number) => 25 * level * (level - 1);
export const levelFor = (xp: number) => { let l = 1; while (xp >= xpForLevel(l + 1)) l++; return l; };

/** Gaps between two activities up to this long count as time with Claude. */
const ACTIVE_GAP = 5 * 60_000;

export const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const emptyDay = (date: string): DayStats => ({ date, tasks: 0, ok: 0, tools: 0, add: 0, del: 0, files: 0, activeMs: 0, xp: 0, themes: {}, projects: {} });
const fresh = (): Progress => ({ xp: 0, level: 1, totalTasks: 0, streak: 0, lastDay: null, unlocked: [], days: [] });

type Snap = { tools: number; fail: number; add: number; del: number; filesEdited: number; tokens?: number; at?: number };

export class ProgressStore {
  private p: Progress;
  private snaps = new Map<string, Snap>();
  private file: string | null;

  constructor(home?: string) {
    this.file = home ? join(home, "progress.json") : null;
    this.p = fresh();
    if (this.file && existsSync(this.file)) {
      try { this.p = { ...fresh(), ...JSON.parse(readFileSync(this.file, "utf8")) }; } catch { /* corrupt: start again */ }
    }
  }

  get(): Progress { return this.p; }
  today(now = Date.now()): DayStats { return this.p.days.find((d) => d.date === dayKey(now)) ?? emptyDay(dayKey(now)); }
  day(date: string): DayStats | null { return this.p.days.find((d) => d.date === date) ?? null; }

  /** Today's entry, created (and the streak updated) the first time something happens today. */
  private dayFor(now: number): DayStats {
    const key = dayKey(now);
    let d = this.p.days.find((x) => x.date === key);
    if (!d) {
      d = emptyDay(key);
      this.p.days.push(d);
      if (this.p.days.length > 60) this.p.days.splice(0, this.p.days.length - 60);
      const yesterday = dayKey(now - 86_400_000);
      this.p.streak = this.p.lastDay === yesterday ? this.p.streak + 1 : 1;
      this.p.lastDay = key;
    }
    return d;
  }

  /**
   * Any activity from a coding agent or a chat: the time since the previous activity counts as
   * time spent with Claude when the gap is short (so a long break is not counted).
   */
  touch(now = Date.now()): boolean {
    const gap = now - this.lastTouch;
    this.lastTouch = now;
    if (gap <= 0 || gap > ACTIVE_GAP) return false;
    this.dayFor(now).activeMs += gap;
    if (now - this.lastSave > 30_000) { this.lastSave = now; this.save(); }
    return true;
  }
  private lastTouch = 0;
  private lastSave = 0;

  /** Today, plus what the tasks still running have done so far, so the recap is always up to date. */
  live(states: StageState[], now = Date.now()): DayStats {
    const t = this.today(now);
    const d = { ...t, themes: { ...t.themes }, projects: { ...t.projects } };
    for (const s of states) {
      const b = this.snaps.get(s.sessionId);
      if (!b) continue;
      d.tools += Math.max(0, s.stats.tools - b.tools);
      d.add += Math.max(0, s.stats.add - b.add); d.del += Math.max(0, s.stats.del - b.del);
      d.files += Math.max(0, s.stats.filesEdited - b.filesEdited);
    }
    return d;
  }

  /** A new prompt starts: remember where the session's counters were. */
  begin(s: StageState) {
    this.snaps.set(s.sessionId, { tools: s.stats.tools, fail: s.stats.fail, add: s.stats.add, del: s.stats.del, filesEdited: s.stats.filesEdited, tokens: s.tokens ?? 0, at: Date.now() });
  }

  /** A task finished: count what it did since its prompt. Returns null when there was nothing to count. */
  finish(s: StageState, now = Date.now(), opts: { title?: string } = {}): ProgressEvent | null {
    const b = this.snaps.get(s.sessionId) ?? { tools: 0, fail: 0, add: 0, del: 0, filesEdited: 0, tokens: 0, at: s.stats.promptAt ?? now };
    this.snaps.delete(s.sessionId);
    const tools = s.stats.tools - b.tools, fail = s.stats.fail - b.fail;
    if (!s.prompt && tools <= 0) return null;
    const files = Math.max(0, s.stats.filesEdited - b.filesEdited);
    const gained = 10 + Math.min(tools, 20) + Math.min(files, 10) * 2 + (fail === 0 ? 5 : 0);
    const d = this.dayFor(now);
    d.tasks++; if (fail === 0) d.ok++;
    d.tools += tools; d.add += Math.max(0, s.stats.add - b.add); d.del += Math.max(0, s.stats.del - b.del); d.files += files;
    d.xp += gained;
    d.themes[s.theme] = (d.themes[s.theme] ?? 0) + 1;
    d.projects[s.project] = (d.projects[s.project] ?? 0) + 1;
    const tokens = Math.max(0, (s.tokens ?? 0) - (b.tokens ?? 0));
    if (tokens) d.tokens = (d.tokens ?? 0) + tokens;
    (d.items ??= []).push({ at: now, project: s.project, title: (opts.title ?? s.subject ?? s.theme ?? "").slice(0, 60), ok: fail === 0, tools, ms: Math.max(0, now - (b.at ?? now)), tokens: tokens || undefined, source: s.source });
    if (d.items.length > 40) d.items.splice(0, d.items.length - 40);
    this.p.totalAdd = (this.p.totalAdd ?? 0) + Math.max(0, s.stats.add - b.add);
    this.p.okRun = fail === 0 ? (this.p.okRun ?? 0) + 1 : 0;

    const before = this.p.level;
    this.p.xp += gained;
    this.p.totalTasks++;
    this.p.level = levelFor(this.p.xp);
    const unlocked = MILESTONES.filter((i) => i.level <= this.p.level && !this.p.unlocked.includes(i.id)).map((i) => i.id);
    this.p.unlocked.push(...unlocked);
    const achievements = this.checkAchievements(now);
    this.save();
    return { gained, levelUp: this.p.level > before ? this.p.level : null, unlocked, achievements };
  }

  private checkAchievements(now: number, only?: string[]): string[] {
    const have = (this.p.achievements ??= []), ctx = { hour: new Date(now).getHours() };
    const fresh = ACHIEVEMENTS.filter((a) => (!only || only.includes(a.id)) && !have.includes(a.id) && a.check(this.p, ctx)).map((a) => a.id);
    have.push(...fresh);
    return fresh;
  }

  /** A click on Hopper: a little XP each time (at most 4 clicks a second count). */
  click(now = Date.now()): ProgressEvent | null {
    if (now - this.lastClick < 250) return null;
    this.lastClick = now;
    const gained = CLICK_XP;
    const before = this.p.level;
    this.p.xp += gained;
    this.p.clicks = (this.p.clicks ?? 0) + 1;
    this.dayFor(now).xp += gained;   // the day's XP matches the level badge
    this.p.level = levelFor(this.p.xp);
    const unlocked = MILESTONES.filter((i) => i.level <= this.p.level && !this.p.unlocked.includes(i.id)).map((i) => i.id);
    this.p.unlocked.push(...unlocked);
    const achievements = this.checkAchievements(now, ["clicker-500", "level-50"]);
    this.save();
    return { gained, levelUp: this.p.level > before ? this.p.level : null, unlocked, achievements };
  }
  private lastClick = 0;

  private save() {
    if (!this.file) return;
    try {
      const tmp = this.file + ".tmp";
      writeFileSync(tmp, JSON.stringify(this.p), { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch { /* best effort */ }
  }
}

/** One-line English summary of a day, for the CLI (Claude reads it and answers in the user's language). */
export function recapText(d: DayStats, p: Progress): string {
  if (!d.tasks) return "No task yet today.";
  const min = Math.round(d.activeMs / 60000);
  const time = min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`;
  const topProject = Object.entries(d.projects).sort((a, b) => b[1] - a[1])[0]?.[0];
  return `${d.tasks} task${d.tasks > 1 ? "s" : ""} (${d.ok} without a failure) · ${time} of work · +${d.add} −${d.del} lines · ${d.files} file${d.files > 1 ? "s" : ""} changed` +
    `${topProject ? ` · mostly ${topProject}` : ""} · +${d.xp} XP · level ${p.level} · ${p.streak}-day streak`;
}
