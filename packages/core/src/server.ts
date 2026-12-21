import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join, normalize as normPath, resolve, sep } from "node:path";
import { spawn } from "node:child_process";
import { WebSocketServer, WebSocket } from "ws";
import { normalize } from "./events.js";
import { SessionStore, type StageState } from "./session.js";
import { PermissionBroker, permissionResponse, type PendingPermission } from "./permissions.js";
import { TOKEN_HEADER } from "./hooksConfig.js";
import { loadLocales, resolveLang, tr } from "./i18n.js";
import { adapt, SOURCES, SOURCE_LABEL, type Source } from "./adapters.js";
import { stallOf, stallLimits } from "./stall.js";
import { stopCommand } from "./autofix.js";
import { decide, effective, guard, ruleFor } from "./rules.js";
import { Coach, installedSkills, teamRules } from "./coach.js";
import { lastContext } from "./usage.js";
import { diffSince, restore, snapshot } from "./checkpoint.js";
import { analyzeDiff } from "./tamper.js";
import { allowedTranscript, readUsage, totalTokens } from "./usage.js";
import { systemNotify, type Notifier } from "./notify.js";
import { ITEMS, ProgressStore, recapText, type DayStats, type Progress, type ProgressEvent } from "./progress.js";
import { sanitize, saveConfig, type BurrowConfig } from "./config.js";

export const VERSION = "0.5.0";
const MAX_BODY = 2 * 1024 * 1024;

export type ViewerKind = "mc" | "app" | "pet" | "other";

/** Messages pushed to Mission Control and the app. */
export type ServerMessage =
  | { type: "hello"; version: string; sessions: StageState[]; permissions: PendingPermission[]; config: PublicConfig; progress: Progress; today: DayStats }
  | { type: "progress"; progress: Progress; today: DayStats; event: ProgressEvent | null }
  | { type: "stage"; session: StageState }
  | { type: "permissions"; pending: PendingPermission[] }
  | { type: "config"; config: PublicConfig }
  | { type: "welcome"; text: string }
  | { type: "pause"; paused: boolean }
  | { type: "open-mission-control"; sessionId: string };

/** Messages the app and Mission Control may send. */
export type ClientMessage = { type: "permission.answer"; id: string; behavior: "allow" | "deny"; remember?: boolean };

export type PublicConfig = Omit<BurrowConfig, "token">;

export interface BurrowServer {
  server: Server;
  port: number;
  store: SessionStore;
  broker: PermissionBroker;
  viewers(kind?: ViewerKind): number;
  close(): Promise<void>;
}

export interface ServerOptions {
  port?: number;
  host?: string;
  /** Folder with Mission Control and the app pages (packages/ui/public). */
  uiDir?: string | null;
  /** Where to persist config changes; null keeps them in memory (tests). */
  home?: string | null;
  /** Opens Mission Control in a browser. Default: the system's `open` command, only when no Mission Control tab is open. */
  openUrl?: (url: string) => void;
  /** Desktop notifications (default: the system's own; none when home is null, as in tests). */
  notify?: Notifier;
}

/** Shows a saved file in Finder, Explorer or the Linux file manager. */
function revealFile(file: string) {
  try {
    const [cmd, args] = process.platform === "darwin" ? ["open", ["-R", file]] : process.platform === "win32" ? ["explorer.exe", [`/select,${file}`]] : ["xdg-open", [join(file, "..")]];
    spawn(cmd as string, args as string[], { detached: true, stdio: "ignore" }).unref();
  } catch { /* no file manager */ }
}

function sameToken(a: string | undefined | null, b: string): boolean {
  if (!a) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function hostAllowed(host: string | undefined): boolean {
  return !!host && /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host);
}

/** Only local, non-browser callers or Burrow's own pages may open a WebSocket. */
function originAllowed(origin: string | undefined, port: number): boolean {
  if (!origin || origin === "null") return true;
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin);
}

function readBody(req: IncomingMessage, max = MAX_BODY): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) { reject(new Error("too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJson(req: IncomingMessage, max = MAX_BODY): Promise<any> {
  try { return JSON.parse(await readBody(req, max)); } catch { return undefined; }
}

function send(res: ServerResponse, status: number, body?: unknown) {
  if (body === undefined) { res.writeHead(status, { "Cache-Control": "no-store" }); res.end(); return; }
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json",
};

function serveStatic(res: ServerResponse, uiDir: string, rel: string, port: number): boolean {
  const root = resolve(uiDir);
  const file = resolve(join(root, normPath(rel)));
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) return false;
  const csp = [
    "default-src 'self'",
    `connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port}`,
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "script-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  res.writeHead(200, {
    "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
    "Cache-Control": "no-cache",
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  res.end(readFileSync(file));
  return true;
}

export function systemOpen(url: string) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args as string[], { stdio: "ignore", detached: true });
    child.on("error", () => { /* no browser available */ });
    child.unref();
  } catch { /* no browser */ }
}

export function startServer(initial: BurrowConfig, opts: ServerOptions = {}): Promise<BurrowServer> {
  let cfg = initial;
  loadLocales(opts.uiDir);
  const store = new SessionStore(cfg);
  const sockets = new Map<WebSocket, ViewerKind>();
  const opened = new Set<string>();
  let boundPort = opts.port ?? cfg.port;

  const publicConfig = (): PublicConfig => { const { token: _t, ...rest } = cfg; return rest; };
  const broadcast = (msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    for (const ws of sockets.keys()) if (ws.readyState === WebSocket.OPEN) ws.send(data);
  };
  // Every viewer, the floating Hopper included, can answer a permission.
  const canClick = () => sockets.size > 0;
  const countViewers = (kind?: ViewerKind) => [...sockets.values()].filter((k) => !kind || k === kind).length;
  const missionUrl = (sessionId?: string) => `http://127.0.0.1:${boundPort}/${sessionId ? `?s=${encodeURIComponent(sessionId)}` : ""}#t=${cfg.token}`;
  const openMission = (sessionId?: string) => (opts.openUrl ?? systemOpen)(missionUrl(sessionId));

  const progress = new ProgressStore(opts.home ?? undefined);
  const notifier: Notifier = opts.notify ?? (opts.home === null ? () => {} : systemNotify);
  const liveToday = () => progress.live(store.all());
  const pushProgress = (event: ProgressEvent | null) => broadcast({ type: "progress", progress: progress.get(), today: liveToday(), event });
  // The recap follows the work as it happens (not only when a task ends), and rolls over at midnight.
  let progressDirty = false;
  const progressTimer = setInterval(() => {
    if (progressDirty || new Date().getSeconds() < 5) { progressDirty = false; pushProgress(null); }
    // Hooks send nothing while a tool runs: check every session for a silence too long for what it is doing.
    const now = Date.now();
    for (const st of store.all()) {
      const stall = stallOf(st, now);
      if (stall !== st.stall) { st.stall = stall; coach.stallChange(st, stall, stallLimits(st)[0]); broadcast({ type: "stage", session: st }); }
      // Auto-fix: a shell command silent a minute past "stuck" is stopped; the agent gets an error and goes on.
      const cmd = st.current.command;
      if (cfg.autofix === "on" && stall === "stuck" && cmd && SHELL.test(st.current.tool ?? "") && !fixing.has(st.sessionId)
          && (now - st.updatedAt) / 1000 >= stallLimits(st)[1] + 60 && st.fixed?.command !== cmd) {
        fixing.add(st.sessionId);
        const quietMin = Math.max(1, Math.round((now - st.updatedAt) / 60000));
        stopCommand(cmd).then((n) => {
          if (n > 0) {
            coach.bump("autofixed"); coach.stallEnd(st.sessionId, "autofix");
            st.fixed = { command: cmd, at: Date.now(), min: quietMin };
            st.log.unshift({ at: Date.now(), kind: "info", text: `Burrow stopped a hung command: ${cmd.slice(0, 80)}`, key: "log.fixed", vars: { c: cmd.slice(0, 80), x: quietMin } });
            broadcast({ type: "stage", session: st });
          }
        }).catch(() => {}).finally(() => fixing.delete(st.sessionId));
      }
    }
  }, 5000);
  progressTimer.unref?.();
  const fixing = new Set<string>();
  const allowCounts = new Map<string, number>(), declined = new Set<string>();
  const coach = new Coach(opts.home ?? null);
  const skillsCache = { at: 0, set: new Set<string>() };
  const skills = () => { if (Date.now() - skillsCache.at > 60_000) { skillsCache.set = installedSkills(opts.home ?? null); skillsCache.at = Date.now(); } return skillsCache.set; };
  const lastTotal = new Map<string, number>();
  const userSeen = () => { const w = coach.userSeen(); if (w) broadcast({ type: "welcome", text: w }); };
  const SHELL = /^(Bash|Shell|run_terminal_cmd|run_shell_command|exec_command|shell|bash)$/i;

  const broker = new PermissionBroker((pending) => broadcast({ type: "permissions", pending }));

  const pushStage = (st: StageState) => {
    broadcast({ type: "stage", session: st });
    if (st.tier === 3 && cfg.display.autoOpen && !opened.has(st.sessionId)) {
      opened.add(st.sessionId);
      broadcast({ type: "open-mission-control", sessionId: st.sessionId });
      // The floating Hopper already shows the session: only open the browser when nothing else does.
      if (countViewers("mc") === 0 && countViewers("pet") === 0) openMission(st.sessionId);
    }
    if (st.action === "leaving") opened.delete(st.sessionId);
  };

  /** Runs one Claude-format event through Burrow. Returns the hook's JSON answer, if any. */
  const processEvent = async (raw: unknown, source: Source): Promise<Record<string, unknown> | null> => {
    const ev = normalize(raw);
    // Unknown events get no answer: never block the coding tool.
    if (!ev) return null;

    const sess = store.apply(ev);
    if (source !== "claude") sess.state.source = SOURCE_LABEL[source];
    // the coach: verification, loops, off-topic changes, leeway, tips (zero tokens)
    coach.stallEnd(ev.sessionId, ev.hook === "UserPromptSubmit" ? "user" : "resumed");
    coach.onEvent(ev, sess.state, { installedSkills: skills });
    if (ev.hook === "UserPromptSubmit") {
      userSeen();
      // a restore point of the whole project before the agent starts (not awaited: the hook answers at once)
      if (cfg.checkpoints && ev.cwd && opts.home !== null) {
        const st = sess.state;
        snapshot(ev.cwd, ev.prompt ?? "task").then((cp) => { if (cp) { st.checkpoint = { sha: cp.sha, root: cp.root, at: cp.at }; pushStage(st); } }).catch(() => {});
      }
      const team = teamRules(ev.cwd ?? null);
      if (team && team.rules.allow.length && !cfg.rules.trustedTeams?.includes(team.hash) && !declined.has("team:" + team.hash))
        sess.state.offer = { kind: "team", label: `${team.rules.allow.length} team rules in this repo`, value: team.hash };
    }
    if (ev.hook === "PostToolUse" && sess.state.stats.tools % 10 === 0) {
      const tp = allowedTranscript(ev.transcriptPath);
      if (tp) coach.usage(sess.state, lastContext(tp), 0, 0);
    }
    // the emergency pause: every tool call is refused until you resume (Claude Code)
    if (coach.paused && source === "claude" && ev.hook === "PreToolUse") {
      pushStage(sess.state);
      return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "The user paused all agents in Burrow. Stop here and wait: do not retry tools until the user says to continue." } };
    }
    pushStage(sess.state);
    progress.touch();
    progressDirty = true;
    if (ev.hook === "UserPromptSubmit") progress.begin(sess.state);
    if (ev.hook === "Stop" && source === "claude" && cfg.autofix === "on") {
      // Auto-fix, second half: the agent stopped after Burrow had to cut a hung command. Once per
      // task, send it back to work (Claude Code runs on when a Stop hook answers "block").
      const st = sess.state;
      if (st.fixed && !st.nudged && !ev.stopHookActive) {
        st.nudged = true;
        st.action = "thinking";
        pushStage(st);
        return {
          decision: "block",
          reason: `Burrow stopped the command \`${st.fixed.command.slice(0, 200)}\` because it had been hanging with no output for about ${st.fixed.min} minutes. If the task is not finished, carry on: try another way (a shorter or non-interactive command, a timeout, or running it in the background) instead of running the same command again. If the task is already done, just say so.`,
        };
      }
    }
    if (ev.hook === "Stop") {
      const st = sess.state;
      const tpath = allowedTranscript(ev.transcriptPath);
      if (tpath) { try { st.tokens = totalTokens(readUsage(tpath)); } catch { /* unreadable transcript */ } }
      const taskTokens = (st.tokens ?? 0) - (lastTotal.get(st.sessionId) ?? 0);
      lastTotal.set(st.sessionId, st.tokens ?? 0);
      if (tpath) coach.usage(st, lastContext(tpath), taskTokens, cfg.costAlert);
      // compare with the restore point: catches test changes made through the shell (sed -i, scripts)
      if (st.checkpoint) {
        const diff = await diffSince(st.checkpoint.root, st.checkpoint.sha);
        const files = [...diff.matchAll(/^diff --git a\/(\S+) b\/(\S+)/gm)].map((m) => join(st.checkpoint!.root, m[2]));
        coach.addFromDiff(st.sessionId, analyzeDiff(diff), files);
      }
      const verdict = coach.onStop(ev, st);
      pushStage(st);
      // Proof gate (opt-in): "done" with nothing behind it, or with tests weakened, goes back once.
      const unproven = verdict.tampered.length > 0 || verdict.warnings.some((w) => /^claims /.test(w));
      if (cfg.proofGate === "enforce" && source === "claude" && unproven && !st.proofNudged && !ev.stopHookActive) {
        st.proofNudged = true;
        st.action = "thinking";
        pushStage(st);
        return {
          decision: "block",
          reason: `Burrow checked this task against what actually ran and found: ${verdict.warnings.slice(0, 3).join("; ")}. Before saying it is done: ${verdict.tampered.length ? "restore the tests you skipped, removed or loosened (or explain clearly why the test itself was wrong), then " : ""}run the relevant tests after your last change and quote the command and its result. If you cannot, say plainly what is not verified.`,
        };
      }
      const startedAt = st.stats.promptAt;
      const title = cfg.appearance.showPrompt ? (st.subject ?? st.prompt ?? "").replace(/\s+/g, " ").trim() : "";
      const pe = progress.finish(st, Date.now(), { title: title || undefined });
      if (pe) pushProgress(pe);
      // A desktop notification, so you can look away while the agent works.
      const long = startedAt != null && Date.now() - startedAt > 45_000;
      if (pe && (cfg.notify === "always" || (cfg.notify === "long" && long))) {
        const name = st.source ? `${st.project} (${st.source})` : st.project;
        const msg = tr(resolveLang(cfg.locale), "notify.done", { p: name });
        const proof = verdict.status === "proved" ? " · tests passed ✓" : verdict.status === "unverified" ? " · not verified ⚠" : verdict.status === "failed" ? " · tests failing ✗" : "";
        notifier("Hopper 🦘", (msg === "notify.done" ? `${name} is done ✓` : msg) + proof);
      }
    }

    if (ev.hook === "PermissionRequest") {
      // 1. your rules: Hopper answers by himself what they cover
      if (coach.paused) return permissionResponse({ behavior: "deny" }, undefined, "The user paused all agents in Burrow. Wait for them to resume.");
      const verdict = decide(effective(cfg.rules, ev.cwd, teamRules(ev.cwd ?? null)), { tool: ev.tool, command: ev.command, file: ev.file, cwd: ev.cwd });
      if (verdict.behavior !== "ask") {
        const st = sess.state, what = ev.command ?? ev.file ?? ev.tool ?? "";
        st.auto = { behavior: verdict.behavior, what: what.slice(0, 120), rule: verdict.rule, at: Date.now() };
        st.log.unshift({ at: Date.now(), kind: "permission", text: `${verdict.behavior === "allow" ? "Allowed" : "Denied"} by your rule ${verdict.rule}: ${what.slice(0, 80)}`, key: verdict.behavior === "allow" ? "log.autoAllow" : "log.autoDeny", vars: { r: verdict.rule, c: what.slice(0, 80) } });
        if (st.action === "waiting-permission") st.action = "thinking";
        coach.bump(verdict.behavior === "allow" ? "autoAllowed" : "autoDenied"); coach.markAuto(ev.sessionId);
        pushStage(st);
        return permissionResponse({ behavior: verdict.behavior }, undefined, `Denied by the user's Burrow rule "${verdict.rule}". Do not retry this; find another way or ask the user.`);
      }
      // 2. otherwise you answer, as before
      const { answer, suggestions } = await broker.request(ev, {
        enabled: cfg.permissions.enabled,
        hasViewers: canClick(),
        timeoutMs: cfg.permissions.timeoutSec * 1000,
      });
      const body = permissionResponse(answer, suggestions);
      if (answer) userSeen();
      // after the same thing was allowed by hand 3 times, Hopper offers a rule for it
      if (answer?.behavior === "allow" && !answer.remember) {
        const key = ruleFor(ev);
        if (key && !(ev.command && guard(ev.command, ev.cwd ?? "/")) && !cfg.rules.allow.includes(key) && !declined.has(key)) {
          const n = (allowCounts.get(key) ?? 0) + 1;
          allowCounts.set(key, n);
          if (n >= 3) sess.state.offer = { kind: "rule", label: key.replace(/^Bash\((.*?)\*?\)$/, "$1 …"), value: key };
        }
      }
      if (answer) {
        const key = answer.behavior === "allow" ? "msg.allowed" : "msg.denied";
        sess.state.log.unshift({ at: Date.now(), kind: "permission", text: tr(resolveLang(cfg.locale), key), key });
        if (sess.state.action === "waiting-permission") sess.state.action = "thinking";
        pushStage(sess.state);
      }
      return body;
    }

    // The summary card is a Claude Code chat feature.
    if (source !== "claude") return null;
    const card =
      (ev.hook === "Stop" && cfg.chatCards !== "off") ? sess.summary(Date.now()) :
      (ev.hook === "UserPromptSubmit" && cfg.chatCards === "all") ? `🦘 Burrow · ${tr(resolveLang(cfg.locale), "theme." + sess.state.theme)}${sess.state.subject ? ` · ${sess.state.subject}` : ""}` :
      null;
    const proofLine = ev.hook === "Stop" && sess.state.verdict && sess.state.verdict.status !== "none"
      ? "\n" + (sess.state.verdict.tampered.length ? "✗ Tests passed, but tests were changed to make them pass: check them" : ({ proved: "✓ Verified: tests ran after the last change and passed", unverified: "⚠ Not verified: no test ran after the last change", failed: "✗ The last test run failed" } as Record<string, string>)[sess.state.verdict.status])
        + (sess.state.verdict.score != null ? ` · trust ${sess.state.verdict.score}/100` : "")
        + (sess.state.verdict.warnings.length ? `\n⚠ ${sess.state.verdict.warnings[0]}` : "") : "";
    return card ? { systemMessage: card + proofLine } : null;
  };

  const handleHook = async (req: IncomingMessage, res: ServerResponse, source: Source) => {
    if (!sameToken(req.headers[TOKEN_HEADER.toLowerCase()] as string | undefined, cfg.token)) return send(res, 401, { error: "bad token" });
    const raw = await readJson(req);
    if (raw === undefined || !raw || typeof raw !== "object") return send(res, 400, { error: "bad json" });
    let answer: Record<string, unknown> | null = null;
    for (const one of adapt(source, raw as Record<string, unknown>)) answer = (await processEvent(one, source)) ?? answer;
    return answer ? send(res, 200, answer) : send(res, 204);
  };

  const handleApi = async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const p = url.pathname;
    if (req.method === "POST" && p === "/api/share") {
      // A recap card drawn by the page: saved as a PNG in Pictures/Burrow, then shown in the file manager.
      const body = await readJson(req, 6_000_000) as { png?: unknown } | undefined;
      const m = typeof body?.png === "string" ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(body.png) : null;
      if (!m) return send(res, 400, { error: "bad image" });
      const png = Buffer.from(m[1], "base64");
      if (png.length > 5_000_000 || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return send(res, 400, { error: "bad image" });
      const dir = join(homedir(), existsSync(join(homedir(), "Pictures")) ? "Pictures" : "", "Burrow");
      mkdirSync(dir, { recursive: true });
      const d = new Date(), pad = (n: number) => String(n).padStart(2, "0");
      const file = join(dir, `burrow-recap-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.png`);
      writeFileSync(file, png);
      if (opts.home !== null) revealFile(file);
      return send(res, 200, { ok: true, file });
    }
    if (req.method === "GET" && p === "/api/state") return send(res, 200, { sessions: store.all(), permissions: broker.list() });
    if (req.method === "GET" && p === "/api/config") return send(res, 200, publicConfig());
    if (req.method === "PUT" && p === "/api/config") {
      const body = await readJson(req);
      if (!body || typeof body !== "object") return send(res, 400, { error: "bad json" });
      // Port and token cannot be changed from the network API.
      const next = sanitize({ ...cfg, ...body, port: cfg.port, token: cfg.token }, cfg);
      cfg = next;
      store.setConfig(cfg);
      if (opts.home) saveConfig(cfg, opts.home);
      broadcast({ type: "config", config: publicConfig() });
      return send(res, 200, publicConfig());
    }
    if (req.method === "POST" && p === "/api/rules/offer") {
      // the user's answer to Hopper's "always allow …?" card
      const body = await readJson(req) as { sessionId?: unknown; accept?: unknown } | undefined;
      const st = store.all().find((s) => s.sessionId === body?.sessionId);
      const offer = st?.offer;
      if (!st || !offer) return send(res, 404, { error: "no offer" });
      st.offer = undefined;
      const key = offer.kind === "team" ? "team:" + offer.value : offer.value;
      allowCounts.delete(key);
      userSeen();
      if (body?.accept === true && offer.kind !== "skill") {
        const rules = offer.kind === "team" ? { ...cfg.rules, trustedTeams: [...(cfg.rules.trustedTeams ?? []), offer.value] } : { ...cfg.rules, allow: [...cfg.rules.allow, offer.value] };
        cfg = sanitize({ ...cfg, rules }, cfg);
        store.setConfig(cfg);
        if (opts.home) saveConfig(cfg, opts.home);
        broadcast({ type: "config", config: publicConfig() });
      } else declined.add(key);
      pushStage(st);
      return send(res, 200, { rules: cfg.rules });
    }
    if (req.method === "POST" && p === "/api/pause") {
      const body = await readJson(req) as { paused?: unknown } | undefined;
      coach.paused = typeof body?.paused === "boolean" ? body.paused : !coach.paused;
      broadcast({ type: "pause", paused: coach.paused });
      return send(res, 200, { paused: coach.paused });
    }
    if (req.method === "GET" && p === "/api/week") return send(res, 200, { week: coach.week(), stalls: coach.stallReport(), paused: coach.paused });
    if (req.method === "POST" && p === "/api/evidence") {
      // Another tool (a verifier, CI, Ailin…) adds a proof to the current task of a session or a folder.
      const b = await readJson(req) as { sessionId?: unknown; cwd?: unknown; source?: unknown; text?: unknown; ok?: unknown } | undefined;
      if (typeof b?.text !== "string" || typeof b?.ok !== "boolean") return send(res, 400, { error: "need text and ok" });
      const st = store.all().filter((s) => s.sessionId === b.sessionId || (typeof b.cwd === "string" && s.cwd === b.cwd)).sort((x, y) => y.updatedAt - x.updatedAt)[0];
      if (!st) return send(res, 404, { error: "no such session" });
      coach.evidence(st.sessionId, { at: Date.now(), source: String(b.source ?? "external").slice(0, 40), text: b.text.slice(0, 200), ok: b.ok });
      st.tip = { key: "evidence:" + Date.now(), text: `${b.ok ? "✓" : "✗"} ${String(b.source ?? "proof").slice(0, 20)}: ${b.text.slice(0, 80)}`, at: Date.now(), tone: b.ok ? "info" : "warn" };
      pushStage(st);
      return send(res, 200, { ok: true });
    }
    if (req.method === "POST" && p === "/api/undo") {
      // Puts the project back as it was before the task. The current state is saved first.
      const b = await readJson(req) as { sessionId?: unknown; confirm?: unknown } | undefined;
      const st = store.all().find((s) => s.sessionId === b?.sessionId);
      if (!st?.checkpoint) return send(res, 404, { error: "no restore point" });
      if (b?.confirm !== true) return send(res, 400, { error: "confirm required" });
      try {
        const r = await restore(st.checkpoint.root, st.checkpoint.sha);
        st.log.unshift({ at: Date.now(), kind: "info", text: `Undone: project restored to before the task (${r.removed.length} new file(s) removed). Saved first as ${r.safety?.ref ?? "?"}.`, key: "log.undone" });
        st.tip = { key: "undo:" + Date.now(), text: `Undone. To undo the undo: git checkout ${r.safety?.sha.slice(0, 10) ?? "?"} -- .`, at: Date.now(), tone: "info" };
        if (r.safety) st.checkpoint = { sha: r.safety.sha, root: r.safety.root, at: r.safety.at };
        pushStage(st);
        return send(res, 200, { ok: true, removed: r.removed, safety: r.safety?.ref });
      } catch (e) { return send(res, 500, { error: String((e as Error).message).slice(0, 200) }); }
    }
    if (req.method === "POST" && p === "/api/receipt/open") {
      const b = await readJson(req) as { sessionId?: unknown } | undefined;
      const st = store.all().find((s) => s.sessionId === b?.sessionId);
      if (!st?.receipt) return send(res, 404, { error: "no receipt" });
      if (opts.home !== null) revealFile(st.receipt);
      return send(res, 200, { file: st.receipt });
    }
    if (req.method === "POST" && p === "/api/pet/click") {
      userSeen();
      const pe = progress.click();
      if (pe) pushProgress(pe);
      return send(res, 200, { event: pe, progress: progress.get() });
    }
    if (req.method === "GET" && p === "/api/recap") {
      const date = url.searchParams.get("date");
      const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? progress.day(date) : liveToday();
      return send(res, 200, { day, progress: progress.get(), text: day ? recapText(day, progress.get()) : null, items: ITEMS, locale: cfg.locale });
    }
    if (req.method === "POST" && p === "/api/open") {
      const body = await readJson(req);
      if (body?.page === "recap") (opts.openUrl ?? systemOpen)(`http://127.0.0.1:${boundPort}/recap#t=${cfg.token}`);
      else openMission(typeof body?.sessionId === "string" ? body.sessionId : undefined);
      return send(res, 204);
    }
    const m = p.match(/^\/api\/permissions\/([0-9a-f-]{36})$/);
    if (req.method === "POST" && m) {
      const body = await readJson(req);
      return broker.answer(m[1], { behavior: body?.behavior, remember: body?.remember }) ? send(res, 204) : send(res, 404, { error: "unknown or expired" });
    }
    return send(res, 404, { error: "not found" });
  };

  const server = createServer(async (req, res) => {
    try {
      // Defence against DNS rebinding: only answer requests addressed to this machine.
      if (!hostAllowed(req.headers.host)) return send(res, 421, { error: "bad host" });
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true, version: VERSION });
      if (req.method === "POST" && url.pathname === "/hook") return await handleHook(req, res, "claude");
      const m = url.pathname.match(/^\/hook\/([a-z]+)$/);
      if (req.method === "POST" && m && (SOURCES as readonly string[]).includes(m[1])) return await handleHook(req, res, m[1] as Source);
      if (url.pathname.startsWith("/api/")) {
        if (!sameToken(req.headers[TOKEN_HEADER.toLowerCase()] as string | undefined, cfg.token)) return send(res, 401, { error: "bad token" });
        return await handleApi(req, res, url);
      }
      // Pages hold no secret: they read the token from the URL fragment, which browsers never send to the server.
      if (req.method === "GET" && opts.uiDir) {
        const rel = url.pathname === "/" ? "index.html" : url.pathname === "/app" ? "app.html" : url.pathname === "/pet" ? "pet.html" : url.pathname === "/snow" ? "snow.html" : url.pathname === "/recap" ? "recap.html" : url.pathname === "/favicon.ico" ? "assets/icon.svg" : url.pathname.slice(1);
        if (serveStatic(res, opts.uiDir, rel, boundPort)) return;
      }
      return send(res, 404, { error: "not found" });
    } catch {
      if (!res.headersSent) send(res, 500, { error: "internal" });
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/ws" || !hostAllowed(req.headers.host) || !sameToken(url.searchParams.get("token"), cfg.token) || !originAllowed(req.headers.origin, boundPort)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    const kindParam = url.searchParams.get("client");
    const kind: ViewerKind = kindParam === "mc" || kindParam === "app" || kindParam === "pet" ? kindParam : "other";
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.set(ws, kind);
      ws.send(JSON.stringify({ type: "hello", version: VERSION, sessions: store.all(), permissions: broker.list(), config: publicConfig(), progress: progress.get(), today: liveToday() } satisfies ServerMessage));
      ws.on("message", (data) => {
        let msg: ClientMessage;
        try { msg = JSON.parse(String(data)); } catch { return; }
        if (msg?.type === "permission.answer" && typeof msg.id === "string") { broker.answer(msg.id, { behavior: msg.behavior, remember: msg.remember }); userSeen(); }
      });
      ws.on("close", () => {
        sockets.delete(ws);
        // Nobody left to click: hand pending requests back to Claude Code right away.
        if (!canClick()) broker.releaseAll();
      });
    });
  });

  const ticker = setInterval(() => {
    const now = Date.now();
    for (const s of store.tick(now)) pushStage(s.state);
    store.prune(now);
  }, 5000);
  ticker.unref();

  return new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? cfg.port, opts.host ?? "127.0.0.1", () => {
      boundPort = (server.address() as { port: number }).port;
      resolvePromise({
        server, port: boundPort, store, broker,
        viewers: countViewers,
        close: () => new Promise<void>((done) => {
          clearInterval(ticker);
          broker.releaseAll();
          for (const ws of sockets.keys()) ws.terminate();
          clearInterval(progressTimer);
          wss.close();
          server.close(() => done());
          server.closeAllConnections?.();
        }),
      });
    });
  });
}
