import { sanitizeRules, type Rules } from "./rules.js";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type ChatCards = "off" | "summary" | "all";

export interface BurrowConfig {
  port: number;
  /** Shared secret sent by Claude Code hooks and by the app. Never leaves this computer. */
  token: string;
  display: {
    /** Open Mission Control automatically when a session reaches tier 3. */
    autoOpen: boolean;
    /** Tool calls in one prompt before tier 3. */
    toolsForMission: number;
    /** Seconds of work in one prompt before tier 3. */
    secondsForMission: number;
  };
  /** One-line cards that Burrow adds to the Claude Code chat (shown to you, not sent to the model). */
  chatCards: ChatCards;
  sounds: boolean;
  /** "auto" reads the system locale and time zone. */
  locale: string;
  holidays: { country: string; disabled: string[] };
  permissions: {
    /** Let you answer Claude's permission requests from the app or Mission Control. */
    enabled: boolean;
    /** How long Burrow waits for your click before handing back to Claude Code's own dialog. */
    timeoutSec: number;
  };
  stuck: { failures: number };
  keywords: Record<string, string[]>;
  /** What Mission Control and the app show. Changed live from the app's "Personnaliser" tab. */
  appearance: Appearance;
  /** Floating Hopper: when it shows ("claude-front": the Claude app is in front, "working": Claude is busy, "always"), and which apps count as Claude. */
  pet: {
    mode: "claude-front" | "working" | "always" | "auto"; showIn: string[];
    /** Focus mode: Hopper only shows when something needs you (permission, failure, stall, done). */
    focus: boolean;
    /** Which companion: the kangaroo, or one of his Australian friends. */
    animal: (typeof ANIMALS)[number];
    /** Wear the outfits unlocked with levels. */
    outfit: boolean;
    /** Ctrl+Alt+Y / Ctrl+Alt+N answer the waiting permission request. */
    hotkeys: boolean;
  };
  /** Desktop notification when a task ends: "long" = only for tasks over 45 s. */
  notify: "long" | "always" | "off";
  /** "warn": show unproven or tampered "done"; "enforce": also send Claude Code back once to prove it (costs tokens); "off". */
  proofGate: "off" | "warn" | "enforce";
  /** Save a restore point of the project (git, untouched index) before each task, for one-click undo. */
  checkpoints: boolean;
  /** Warn when one task uses more tokens than this (0 = never). */
  costAlert: number;
  /** Your permission rules: Hopper answers by himself what they cover, and asks you the rest. */
  rules: Rules;
  /** Unstick agents with no one at the keyboard: stop a hung command, then tell the agent to carry on. */
  autofix: "on" | "off";
  /** City skyline under the winter night: "auto" changes every day. */
  scene: (typeof SCENES)[number];
  /** Snowstorm over the Claude window (macOS): "auto" = December to February. */
  snow: "auto" | "on" | "off";
}

export type DashboardRow = "mission" | "subject" | "action" | "file" | "command" | "tasks" | "stats" | "log";
export const DASHBOARD_ROWS: DashboardRow[] = ["mission", "subject", "action", "file", "command", "tasks", "stats", "log"];
export const ANIMALS = ["kangaroo", "koala", "wombat", "cat"] as const;
export const SCENES = ["auto", "none", "paris", "newyork", "tokyo"] as const;
export const FURS = ["roux", "gris", "beige", "chocolat"] as const;
export const WALLS = ["prune", "nuit", "sapin", "brique", "creme"] as const;

export interface Appearance {
  /** "full": scene + dashboard; "scene": the scene alone. */
  layout: "full" | "scene";
  /** Banner at the top with the text of your request. */
  marquee: boolean;
  /** Show the words of your request (turn off when sharing your screen). */
  showPrompt: boolean;
  dashboard: Record<DashboardRow, boolean>;
  fur: (typeof FURS)[number];
  wall: (typeof WALLS)[number];
  /** Name tags above sub-agents. */
  agentTags: boolean;
}

export function defaultAppearance(): Appearance {
  return {
    layout: "full",
    marquee: true,
    showPrompt: true,
    dashboard: Object.fromEntries(DASHBOARD_ROWS.map((r) => [r, true])) as Record<DashboardRow, boolean>,
    fur: "roux",
    wall: "prune",
    agentTags: true,
  };
}

export const DEFAULT_PORT = 47823;

export function defaults(): BurrowConfig {
  return {
    port: DEFAULT_PORT,
    token: randomBytes(24).toString("hex"),
    display: { autoOpen: false, toolsForMission: 4, secondsForMission: 90 },
    chatCards: "summary",
    sounds: true,
    locale: "auto",
    holidays: { country: "auto", disabled: [] },
    permissions: { enabled: true, timeoutSec: 25 },
    stuck: { failures: 3 },
    keywords: {},
    appearance: defaultAppearance(),
    pet: { mode: "auto", showIn: [], focus: false, animal: "kangaroo", outfit: true, hotkeys: true },
    notify: "long",
    autofix: "on",
    rules: { allow: [], deny: [] },
    costAlert: 2_000_000,
    proofGate: "warn",
    checkpoints: true,
    scene: "none",
    snow: "auto",
  };
}

export function burrowHome(): string {
  return process.env.BURROW_HOME || join(homedir(), ".burrow");
}

export function configPath(home = burrowHome()): string {
  return join(home, "config.json");
}

/** Deep-merges a partial config over defaults, ignoring unknown or wrongly typed values. */
export function sanitize(input: unknown, base = defaults()): BurrowConfig {
  const out = structuredClone(base);
  if (!input || typeof input !== "object") return out;
  const i = input as Record<string, any>;
  if (Number.isInteger(i.port) && i.port > 1023 && i.port < 65536) out.port = i.port;
  if (typeof i.token === "string" && /^[a-f0-9]{32,}$/.test(i.token)) out.token = i.token;
  if (i.display && typeof i.display === "object") {
    if (typeof i.display.autoOpen === "boolean") out.display.autoOpen = i.display.autoOpen;
    if (Number.isInteger(i.display.toolsForMission) && i.display.toolsForMission >= 1) out.display.toolsForMission = i.display.toolsForMission;
    if (typeof i.display.secondsForMission === "number" && i.display.secondsForMission >= 5) out.display.secondsForMission = i.display.secondsForMission;
  }
  if (i.chatCards === "off" || i.chatCards === "summary" || i.chatCards === "all") out.chatCards = i.chatCards;
  if (typeof i.sounds === "boolean") out.sounds = i.sounds;
  if (typeof i.locale === "string" && i.locale.length <= 20) out.locale = i.locale;
  if (i.holidays && typeof i.holidays === "object") {
    if (typeof i.holidays.country === "string" && /^(auto|[A-Z]{2})$/.test(i.holidays.country)) out.holidays.country = i.holidays.country;
    if (Array.isArray(i.holidays.disabled)) out.holidays.disabled = i.holidays.disabled.filter((x: unknown) => typeof x === "string");
  }
  if (i.permissions && typeof i.permissions === "object") {
    if (typeof i.permissions.enabled === "boolean") out.permissions.enabled = i.permissions.enabled;
    if (typeof i.permissions.timeoutSec === "number" && i.permissions.timeoutSec >= 5 && i.permissions.timeoutSec <= 120) out.permissions.timeoutSec = i.permissions.timeoutSec;
  }
  if (i.stuck && Number.isInteger(i.stuck.failures) && i.stuck.failures >= 2) out.stuck.failures = i.stuck.failures;
  if (i.keywords && typeof i.keywords === "object") {
    for (const [k, v] of Object.entries(i.keywords)) if (Array.isArray(v)) out.keywords[k] = v.filter((x) => typeof x === "string").slice(0, 50);
  }
  if (i.snow === "auto" || i.snow === "on" || i.snow === "off") out.snow = i.snow;
  if (i.notify === "long" || i.notify === "always" || i.notify === "off") out.notify = i.notify;
  if (i.autofix === "on" || i.autofix === "off") out.autofix = i.autofix;
  if (i.rules !== undefined) out.rules = sanitizeRules(i.rules);
  if (i.proofGate === "off" || i.proofGate === "warn" || i.proofGate === "enforce") out.proofGate = i.proofGate;
  if (typeof i.checkpoints === "boolean") out.checkpoints = i.checkpoints;
  if (typeof i.costAlert === "number" && i.costAlert >= 0 && i.costAlert <= 1e9) out.costAlert = Math.round(i.costAlert);
  if ((SCENES as readonly string[]).includes(i.scene)) out.scene = i.scene;
  if (i.pet && typeof i.pet === "object") {
    const pt = i.pet as Record<string, unknown>;
    if (["claude-front", "working", "always", "auto"].includes(pt.mode as string)) out.pet.mode = pt.mode as BurrowConfig["pet"]["mode"];
    for (const k of ["focus", "outfit", "hotkeys"] as const) if (typeof pt[k] === "boolean") out.pet[k] = pt[k] as boolean;
    if ((ANIMALS as readonly string[]).includes(pt.animal as string)) out.pet.animal = pt.animal as BurrowConfig["pet"]["animal"];
    if (Array.isArray(pt.showIn)) out.pet.showIn = pt.showIn.filter((x): x is string => typeof x === "string" && x.length <= 120).slice(0, 20);
  }
  if (i.appearance && typeof i.appearance === "object") {
    const a = i.appearance, o = out.appearance;
    if (a.layout === "full" || a.layout === "scene") o.layout = a.layout;
    for (const k of ["marquee", "showPrompt", "agentTags"] as const) if (typeof a[k] === "boolean") o[k] = a[k];
    if (a.dashboard && typeof a.dashboard === "object") for (const r of DASHBOARD_ROWS) if (typeof a.dashboard[r] === "boolean") o.dashboard[r] = a.dashboard[r];
    if ((FURS as readonly string[]).includes(a.fur)) o.fur = a.fur;
    if ((WALLS as readonly string[]).includes(a.wall)) o.wall = a.wall;
  }
  return out;
}

/** Loads ~/.burrow/config.json, creating it (owner-only) with a fresh token on first run. */
export function loadConfig(home = burrowHome()): BurrowConfig {
  const path = configPath(home);
  if (!existsSync(home)) mkdirSync(home, { recursive: true, mode: 0o700 });
  let parsed: unknown = null;
  if (existsSync(path)) {
    try { parsed = JSON.parse(readFileSync(path, "utf8")); } catch { parsed = null; }
  }
  const cfg = sanitize(parsed);
  if (!parsed || JSON.stringify(sanitize(parsed, cfg)) !== JSON.stringify(parsed)) saveConfig(cfg, home);
  return cfg;
}

export function saveConfig(cfg: BurrowConfig, home = burrowHome()): void {
  if (!existsSync(home)) mkdirSync(home, { recursive: true, mode: 0o700 });
  const path = configPath(home);
  writeFileSync(path, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  try { chmodSync(path, 0o600); } catch { /* Windows */ }
}
