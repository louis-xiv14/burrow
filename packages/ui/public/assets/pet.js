// Floating Hopper: a transparent, always-on-top corner of the screen where Hopper acts out what
// Claude is doing, in any app. One kangaroo per active session, helpers beside him, his level and
// unlocked items, the task list, permission buttons, sounds when Claude finishes or waits, and the
// daily recap. The native helper lets clicks through everywhere except the zones reported here.
import { getToken, connect, api, sounds } from "./client.js";
import { t as tr, setLocale, fontFor } from "./i18n.js";
import { M, P, FUR, THEME_COLOR, actionLabel, isHoliday } from "./engine.js";
import { ITEM_SPRITES, drawSprite, spriteSize } from "./sprites.js";

const W = 440, H = 320;
const cv = document.getElementById("c");
let X = cv.getContext("2d");
const dpr = window.devicePixelRatio || 1;
cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
X.scale(dpr, dpr); X.imageSmoothingEnabled = false;
const FONT = "VT323, ui-monospace, Menlo, monospace";
const native = window.webkit?.messageHandlers?.burrow ?? window.burrowNative;
window.addEventListener("error", (e) => native?.postMessage({ type: "log", text: String(e.message) }));

const token = getToken();
const sfx = sounds();
const sessions = new Map();
let permissions = [];
let progress = null, today = null, cfg = null;
let levelUp = null;          // { level, items, at }
let trophy = null;           // { ids, at }: achievements just unlocked
const doneAt = new Map();    // sessionId -> time Claude finished
const jumpAt = new Map();    // sessionId -> time of the last "look at me" jump
let recapShownDay = null, recapDismissed = null;
let hits = [];               // clickable zones for this frame: { x, y, w, h, on }
let lastHitsKey = "";

const ACTIVE_FOR = 25000, OPEN_FOR = 15 * 60_000, DONE_FOR = 8000, LEVEL_FOR = 5000;

// ---------- what to show ----------
function visibleSessions(now) {
  const out = [];
  for (const s of sessions.values()) {
    if (s.action === "leaving" || s.action === "idle") continue;
    const waiting = s.action === "waiting-permission" || permissions.some((p) => p.sessionId === s.sessionId);
    if (s.action === "done") { if (now - (doneAt.get(s.sessionId) ?? 0) < DONE_FOR) out.push(s); continue; }
    // A task that is still open stays on screen even when nothing is reported for a while
    // (a long command, a long answer being written): Hopper only leaves when it is finished.
    const open = s.stats?.promptAt != null && now - s.updatedAt < OPEN_FOR;
    // Focus mode: only what needs you (a permission, a failure, a stall); "done" is handled above.
    if (cfg?.pet?.focus) { if (waiting || s.stall || s.action === "failed" || s.action === "stuck") out.push(s); continue; }
    if (waiting || open || now - s.updatedAt < ACTIVE_FOR) out.push(s);
  }
  return out.sort((a, b) => {
    const wa = permissions.some((p) => p.sessionId === a.sessionId), wb = permissions.some((p) => p.sessionId === b.sessionId);
    return wa !== wb ? (wa ? -1 : 1) : b.updatedAt - a.updatedAt;
  }).slice(0, 4);
}

function recapDue(now) {
  if (!today || !today.tasks) return false;
  const d = new Date(now);
  return d.getHours() >= 18 && recapDismissed !== today.date;
}

// ---------- drawing primitives ----------
const R = (x, y, w, h, c) => { X.fillStyle = c; X.fillRect(Math.round(x), Math.round(y), w, h); };
function text(s, x, y, c, sz, al = "left") { X.font = fontFor(s, sz); X.fillStyle = c; X.textBaseline = "middle"; X.textAlign = al; X.fillText(s, Math.round(x), Math.round(y)); X.textAlign = "left"; }
function fit(s, sz, w) { s = String(s ?? ""); X.font = fontFor(s, sz); if (X.measureText(s).width <= w) return s; while (s.length > 1 && X.measureText(s + "…").width > w) s = s.slice(0, -1); return s + "…"; }
const tw = (s, sz) => { X.font = fontFor(s, sz); return X.measureText(s).width; };
function box(x, y, w, h, bg = "#141b33") { R(x, y + 3, w, h, "rgba(0,0,0,.25)"); R(x, y, w, h, "#0b1020"); R(x + 2, y + 2, w - 4, h - 4, bg); }
function hit(x, y, w, h, on) { hits.push({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), on }); }

// Santa hat from 1 December to 5 January: rows above the sprite are negative, columns as in M.
const HOLIDAY = isHoliday();
const HAT = [[-4, 17, 18, "W"], [-3, 17, 17, "W"], [-3, 18, 18, "w"], [-3, 15, 16, "R"], [-2, 13, 16, "R"], [-1, 12, 15, "R"], [0, 11, 15, "R"],
  [1, 10, 14, "R"], [2, 9, 14, "R"], [3, 8, 15, "W"], [4, 8, 15, "W"]];
const HAT_C = { R: "#d62828", r: "#a31b1b", W: "#ffffff", w: "#dfe6ee" };
function hat(ox, oy, S, flip) {
  for (const [i, a, b, c] of HAT) for (let j = a; j <= b; j++) {
    const shade = c === "R" && j === b ? "r" : c === "W" && i >= 3 && (j + i) % 3 === 0 ? "w" : c;
    R(ox + (flip ? 23 - j : j) * S, oy + i * S, S, S, HAT_C[shade]);
  }
}

// ---------- companions: the kangaroo, or one of his Australian friends (and a cat) ----------
const ANIMALS = {
  koala: { rows: { 0: "....KKKK........KKKK....", 1: "...KLLLLK......KLLLLK...", 2: "...KLPPLK......KLPPLK...", 3: "...KLPPLKKKKKKKKLPPLK...", 4: "....KKKKTTTTTTTTKKKK....", 8: "......KTTTTNNTTTDK......" }, noTail: true,
    pal: { T: "#8d929c", D: "#6b7079", L: "#b9bec7", C: "#e6e8ec", c: "#cfd3da", P: "#f2d0d5", K: "#2e3038", N: "#1b1c21" } },
  wombat: { rows: { 0: "........................", 1: "........................", 2: "........................", 3: "........KK....KK........" }, noTail: true,
    pal: { T: "#7a5a3c", D: "#5b412a", L: "#9c7a56", C: "#c9a983", c: "#b08f6a", P: "#8a6a4c", K: "#2a1c12", N: "#1a110b" } },
  cat: { rows: { 0: "........................", 1: ".......K........K.......", 2: "......KPK......KPK......", 3: "......KPTK....KTPK......", 4: "......KTTKKKKKKTTK......" },
    pal: { T: "#e08a3c", D: "#b8662a", L: "#f2ae6a", C: "#fbe3c4", c: "#efcfa8", P: "#f4a6a0", K: "#3a2414", N: "#e06b7a" } },
};
let SPR = M;
function setAnimal(name) {
  const a = ANIMALS[name];
  SPR = !a ? M : M.map((row, i) => {
    let r = a.rows[i] ?? row;
    if (a.noTail && i >= 15 && i <= 20) r = [...r].map((ch, j) => (j >= 19 ? "." : ch)).join("");
    return r;
  });
  return a?.pal;
}

// Outfits unlocked with levels (drawn over Hopper, never around him): sunglasses, scarf, headphones, cap.
const OUTFITS = [
  { level: 10, cells: [[6, 7, 10, "G"], [6, 13, 16, "G"], [7, 7, 10, "G"], [7, 13, 16, "G"], [6, 11, 12, "G"], [6, 8, 8, "w"], [6, 14, 14, "w"]] },
  { level: 20, cells: [[11, 7, 16, "S"], [12, 15, 16, "S"], [13, 15, 16, "S"], [14, 16, 16, "s"]] },
  { level: 30, cells: [[3, 7, 16, "H"], [4, 6, 6, "H"], [4, 17, 17, "H"], [5, 5, 6, "h"], [6, 5, 6, "h"], [7, 5, 6, "h"], [5, 17, 18, "h"], [6, 17, 18, "h"], [7, 17, 18, "h"]], noHat: true },
  { level: 40, cells: [[3, 8, 15, "B"], [4, 7, 16, "B"], [5, 14, 19, "b"]], noHat: true },
];
const OUTFIT_C = { G: "#111827", w: "#f8fafc", S: "#dc2626", s: "#991b1b", H: "#334155", h: "#64748b", B: "#2563eb", b: "#1d4ed8" };
function outfit(ox, oy, S, flip, level) {
  for (const o of OUTFITS) {
    if (level < o.level || (o.noHat && HOLIDAY)) continue;
    for (const [i, a, b, c] of o.cells) for (let j = a; j <= b; j++) R(ox + (flip ? 23 - j : j) * S, oy + i * S, S, S, OUTFIT_C[c]);
  }
}

function roo(ox, oy, S, f = {}) {
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
    let ch = SPR[i][f.flip ? 23 - j : j];
    if (ch === ".") continue;
    if (f.up && (i === 12 || i === 13) && (j < 8 || j > 15)) continue;
    if (f.blink && (ch === "E" || ch === "W")) ch = "K";
    if (f.mouth && i === 10 && (j === 11 || j === 12)) ch = "K";
    R(ox + j * S, oy + i * S, S, S, P[ch]);
  }
  if (f.up) { R(ox + 3 * S, oy + 5 * S, 3 * S, 8 * S, P.K); R(ox + 4 * S, oy + 6 * S, S, 6 * S, P.L); R(ox + 18 * S, oy + 5 * S, 3 * S, 8 * S, P.K); R(ox + 19 * S, oy + 6 * S, S, 6 * S, P.D); }
  if (f.outfit) outfit(ox, oy, S, f.flip, f.outfit);
  if (HOLIDAY && f.hat !== false) hat(ox, oy, S, f.flip);
}
const outfitLevel = () => (cfg?.pet?.outfit !== false && progress ? progress.level : 0);

function laptop(ox, oy, S, t) {
  const x = ox + 5 * S, y = oy + 13 * S, w = 14 * S, h = 7 * S;
  R(x, y, w, h, "#1f2937"); R(x + S, y + S, w - 2 * S, h - 2 * S, "#0f172a");
  for (let k = 0; k < 3; k++) R(x + 2 * S, y + 2 * S + k * 1.5 * S, ((t / 150 + k * 3) % 6 + 3) * S * 1.1, Math.max(2, S * 0.7), ["#5eead4", "#f472b6", "#fde68a"][k]);
  R(x - S, y + h, w + 2 * S, S, "#9ca3af");
}

function sparkle(cx, cy, r0, t, c = "#fde047") {
  for (let k = 0; k < 8; k++) {
    const a = k * 0.785 + t / 300, r = r0 + ((t / 80 + k) % 4 | 0) * 3;
    if ((k + (t / 120 | 0)) % 2) R(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.6, 5, 5, c);
  }
}

/** A pixel "?" or "!" over Hopper's head when the agent has gone quiet. */
const MARKS = { "?": [".XXX.", "X...X", "...X.", "..X..", ".....", "..X.."], "!": ["..X..", "..X..", "..X..", "..X..", ".....", "..X.."] };
function mark(ch, x, y, S, t) {
  const k = Math.max(3, S - 1), dy = Math.sin(t / 220) * 2;
  // a dark outline first, so the mark reads on light and dark windows alike
  MARKS[ch].forEach((row, i) => [...row].forEach((c, j) => { if (c === "X") R(x + j * k - 2, y + i * k + dy - 2, k + 4, k + 4, "#0b1020"); }));
  MARKS[ch].forEach((row, i) => [...row].forEach((c, j) => { if (c === "X") R(x + j * k, y + i * k + dy, k, k, ch === "!" ? "#f97316" : "#e2e8f0"); }));
}

/** Pose for a session's kangaroo. Returns { f, bob, laptop, cloud, sparks }. */
function pose(s, t, now) {
  const a = s.action, f = { blink: (t % 3100) < 140 }, o = { f, bob: Math.sin(t / 700) > 0.6 ? 1 : 0 };
  const jumped = now - (jumpAt.get(s.sessionId) ?? -1e9);
  if (jumped < 1600) o.bob += Math.abs(Math.sin(jumped / 130)) * 22 * (1 - jumped / 1600);
  const waiting = a === "waiting-permission" || permissions.some((p) => p.sessionId === s.sessionId);
  if (waiting) { f.up = (t / 260 | 0) % 2 === 1; f.mouth = true; }
  else if (s.stall) {
    // no news from the agent for a while: Hopper looks around (slow), then worries (stuck)
    f.flip = (t / 1300 | 0) % 2 === 1;
    if (s.stall === "stuck") { f.mouth = true; f.blink = (t % 900) < 120; o.bob += (t / 110 | 0) % 2; }
    o.mark = s.stall === "stuck" ? "!" : "?";
  }
  else if (a === "typing") { o.laptop = true; o.bob += (t / 90 | 0) % 2 * 2; }
  else if (a === "running" || a === "delegating" || a === "browsing") o.bob += Math.abs(Math.sin(t / 140)) * 10;
  else if ((a === "done" || a === "celebrating") && (s.verdict?.tampered?.length || s.verdict?.status === "failed")) { f.mouth = true; f.blink = (t % 900) < 120; o.mark = "!"; }   // "done", but not really
  else if ((a === "done" || a === "celebrating") && s.verdict?.status === "unverified") { f.flip = (t / 1300 | 0) % 2 === 1; o.mark = "?"; }
  else if (a === "done" || a === "celebrating") { f.up = true; f.mouth = true; o.sparks = true; }
  else if (a === "failed" || a === "stuck") { f.blink = (t / 400 | 0) % 2 === 1; f.mouth = true; o.cloud = true; }
  else if (a === "searching" || a === "reading") f.blink = (t % 2200) < 150;
  return o;
}

const shortCmd = (c) => { const t = String(c).replace(/\s+/g, " ").trim(); return t.length > 34 ? t.slice(0, 33) + "…" : t; };

function label(s) {
  if (permissions.some((p) => p.sessionId === s.sessionId)) return tr("act.waitingPermission");
  if (s.tip && Date.now() - s.tip.at < 12000 && s.action !== "done") return s.tip.text;
  if (s.action === "done") {
    const v = s.verdict?.status;
    const base = tr("pet.done", { p: s.project });
    const sc = s.verdict?.score, score = sc != null ? ` · ${sc}/100` : "";
    if (s.verdict?.tampered?.length) return `${s.project} · ${tr("pet.v.tampered")}${score}`;
    return v && v !== "none" ? `${s.project} · ${tr("pet.v." + v)}${score}` : base;
  }
  if (s.fixed && Date.now() - s.fixed.at < 30000) return tr("pet.fixed", { c: shortCmd(s.fixed.command), x: s.fixed.min });
  if (s.auto && Date.now() - s.auto.at < 6000) return tr(s.auto.behavior === "allow" ? "pet.autoAllow" : "pet.autoDeny", { c: shortCmd(s.auto.what) });
  if (s.stall) {
    // the quiet "hmm" says what is running and for how long, so you can glance and decide
    const text = tr(s.stall === "stuck" ? "pet.stuck" : "pet.slow", { x: Math.max(1, Math.floor((Date.now() - s.updatedAt) / 60000)) });
    return s.current?.command ? `${text} · ${shortCmd(s.current.command)}` : s.current?.tool ? `${text} · ${s.current.tool}` : text;
  }
  return actionLabel(s);
}

const bubbleColor = (s) => s.action === "done" && s.verdict?.tampered?.length ? "#ef4444" : s.tip && Date.now() - s.tip.at < 12000 && s.action !== "done" ? (s.tip.tone === "warn" ? "#fbbf24" : "#a78bfa") : s.action === "done" && s.verdict?.status === "unverified" ? "#fbbf24" : s.action === "done" && s.verdict?.status === "failed" ? "#ef4444" : s.auto && Date.now() - s.auto.at < 6000 ? (s.auto.behavior === "allow" ? "#4ade80" : "#f87171") : s.fixed && Date.now() - s.fixed.at < 30000 ? "#38bdf8" : s.stall === "stuck" ? "#f97316" : s.stall === "slow" ? "#94a3b8" : s.action === "waiting-permission" ? "#f59e0b" : s.action === "failed" || s.action === "stuck" ? "#ef4444" : s.action === "done" ? "#22c55e" : THEME_COLOR[s.theme] || "#fde68a";

// ---------- panels ----------
function bubble(s, right, bottom, maxW) {
  const t = fit(label(s), 20, maxW - 30), w = tw(t, 20) + 30, x = right - w, y = bottom - 32;
  box(x, y, w, 30);
  R(x + 9, y + 12, 6, 6, bubbleColor(s));
  R(right - 44, y + 30, 8, 4, "#0b1020"); R(right - 40, y + 34, 4, 4, "#0b1020");
  text(t, x + 20, y + 16, "#f1f5f9", 20);
  return y;
}

function checklist(s, right, bottom) {
  const tasks = (s.tasks || []).slice(0, 5);
  if (!tasks.length) return bottom;
  const lines = tasks.map((k) => ({ k, t: fit(k.subject, 18, 250) }));
  const w = Math.max(...lines.map((l) => tw(l.t, 18))) + 40, h = lines.length * 18 + 12, x = right - w, y = bottom - h - 4;
  box(x, y, w, h, "#10172c");
  lines.forEach((l, i) => {
    const yy = y + 12 + i * 18, st = l.k.status;
    if (st === "completed") { R(x + 9, yy - 5, 10, 10, "#22c55e"); R(x + 11, yy, 2, 2, "#0b1020"); R(x + 13, yy + 1, 2, 2, "#0b1020"); R(x + 15, yy - 2, 2, 2, "#0b1020"); }
    else if (st === "in_progress") { R(x + 9, yy - 5, 10, 10, "#f59e0b"); R(x + 12, yy - 2, 4, 4, "#0b1020"); }
    else { R(x + 9, yy - 5, 10, 10, "#475569"); R(x + 11, yy - 3, 6, 6, "#10172c"); }
    text(l.t, x + 26, yy, st === "completed" ? "#94a3b8" : "#e2e8f0", 18);
  });
  return y;
}

function permissionCard(p, now) {
  const x = 8, w = W - 16, h = 112, y = 6;
  hit(x, y, w, h, null); // the card catches clicks so they don't fall through (buttons, added after, win)
  box(x, y, w, h, "#1c1408");
  R(x + 2, y + 2, w - 4, 4, "#f59e0b");
  text(fit(tr("pet.wants", { tool: p.tool }), 22, w - 24), x + 12, y + 22, "#fde68a", 22);
  text(fit(p.command || p.file || p.summary || "", 18, w - 120), x + 12, y + 44, "#e2e8f0", 18);
  if (cfg?.pet?.hotkeys !== false) text("⌃⌥Y / ⌃⌥N", x + w - 12, y + 22, "#a8a29e", 15, "right");
  if (permissions.length > 1) text(`1/${permissions.length}`, x + w - 12, y + 44, "#fbbf24", 16, "right");
  const left = Math.max(0, p.expiresAt - now), total = Math.max(1, p.expiresAt - p.createdAt);
  R(x + 12, y + 58, (w - 24) * (left / total), 3, "#f59e0b");
  const btns = [[tr("pet.allow"), "#16a34a", { behavior: "allow" }]];
  if (p.canRemember) btns.push([tr("pet.always"), "#0d9488", { behavior: "allow", remember: true }]);
  btns.push([tr("pet.deny"), "#dc2626", { behavior: "deny" }]);
  const bw = (w - 24 - (btns.length - 1) * 8) / btns.length;
  btns.forEach(([t, c, ans], i) => {
    const bx = x + 12 + i * (bw + 8), by = y + 70;
    R(bx, by + 3, bw, 30, "rgba(0,0,0,.35)"); R(bx, by, bw, 30, c); R(bx, by, bw, 2, "rgba(255,255,255,.25)");
    text(t, bx + bw / 2, by + 15, "#fff", 22, "center");
    hit(bx, by, bw, 33, () => answer(p, ans));
  });
  return y + h;
}

function levelBadge(right, y) {
  if (!progress) return;
  const lv = progress.level, cur = progress.xp - 25 * lv * (lv - 1), need = 25 * (lv + 1) * lv - 25 * lv * (lv - 1);
  const lvT = tr("pet.lv", { n: lv }), w = tw(lvT, 18) + 54, x = right - w;
  box(x, y, w, 22, "#141b33");
  text(lvT, x + 8, y + 11, "#fde68a", 18);
  const bx = x + tw(lvT, 18) + 14, bw = 32;
  R(bx, y + 8, bw, 6, "#334155"); R(bx, y + 8, bw * Math.min(1, cur / need), 6, "#fbbf24");
}


// ---------- idle life ----------
const idle = { x: 0, target: 0, flip: false, mode: "stand", until: 0, lastWake: Date.now(), heartAt: -1e9, last: 0, min: -150 };
const SLEEP_AFTER = 3 * 60_000;
function idleStep(t, now) {
  const dt = Math.min(64, now - (idle.last || now)); idle.last = now;
  const lastWork = Math.max(idle.lastWake, ...[...sessions.values()].map((s) => s.updatedAt || 0));
  const breathe = Math.sin(t / 700) > 0.6 ? 1 : 0;
  const hour = new Date(now).getHours(), night = hour < 5;
  // after midnight he gets sleepy fast; in the morning he has his coffee
  if (now - lastWork > (night ? 60_000 : SLEEP_AFTER)) return { x: idle.x, bob: breathe, f: { blink: true, flip: idle.flip }, asleep: true };
  if (night && idle.mode === "stand" && (t / 7000 | 0) % 3 === 0 && (t % 7000) < 1600) return { x: idle.x, bob: 0, f: { blink: true, mouth: true, flip: idle.flip } };   // yawn
  if (now > idle.until) {
    // pick the next little activity
    const r = Math.random();
    if (r < 0.3) { idle.mode = "walk"; idle.target = Math.round(Math.random() * idle.min); idle.until = now + 4000; }
    else if (r < 0.5) { idle.mode = "look"; idle.until = now + 1500 + Math.random() * 1500; idle.flip = !idle.flip; }
    else if (r < 0.65) { idle.mode = "stretch"; idle.until = now + 1400; }
    else if (r < 0.8) { idle.mode = "hop"; idle.until = now + 900; }
    else { idle.mode = "stand"; idle.until = now + 2000 + Math.random() * 3000; }
  }
  const f = { blink: (t % 3300) < 150, flip: idle.flip };
  let bob = breathe;
  if (idle.mode === "walk") {
    const d = idle.target - idle.x;
    if (Math.abs(d) < 2) { idle.mode = "stand"; idle.until = now + 1500; }
    else { idle.flip = d > 0; f.flip = idle.flip; idle.x += Math.sign(d) * Math.min(Math.abs(d), dt * 0.06); bob = Math.abs(Math.sin(t / 110)) * 9; }
  } else if (idle.mode === "hop") bob = Math.abs(Math.sin((idle.until - now) / 900 * Math.PI)) * 22;
  else if (idle.mode === "stretch") { f.up = true; f.mouth = true; }
  return { x: idle.x, bob, f, heart: now - idle.heartAt < 1200, mug: hour >= 6 && hour < 10 && idle.mode !== "walk" && idle.mode !== "hop" };
}

/** Morning coffee: a little mug with steam. */
function mug(x, y, S, t) {
  const k = Math.max(2, S - 1);
  R(x, y, 4 * k, 4 * k, "#0b1020"); R(x + k * 0.5, y + k * 0.5, 3 * k, 3 * k, "#f8fafc"); R(x + 3.5 * k, y + k, k, 2 * k, "#0b1020");
  R(x + k * 0.5, y + k * 0.5, 3 * k, k * 0.8, "#7c4a2d");
  for (let i = 0; i < 2; i++) { const q = ((t / 900) + i / 2) % 1; X.globalAlpha = 1 - q; R(x + k + i * k * 1.4, y - k - q * 3 * k, k * 0.6, k * 0.6, "#cbd5e1"); X.globalAlpha = 1; }
}

function outlined(s, x, y, c, sz, alpha) {
  X.font = fontFor(s, sz); X.textBaseline = "middle";
  X.lineWidth = 3; X.strokeStyle = `rgba(15,23,42,${0.8 * alpha})`; X.strokeText(s, Math.round(x), Math.round(y));
  X.fillStyle = c; X.fillText(s, Math.round(x), Math.round(y));
}

function drawHeart(x, y, alpha) {
  X.globalAlpha = Math.max(0, alpha);
  const rows = ["01100110", "11111111", "11111111", "01111110", "00111100", "00011000"];
  rows.forEach((r, i) => { for (let j = 0; j < 8; j++) if (r[j] === "1") R(x + j * 3, y + i * 3, 3, 3, "#e11d48"); });
  X.globalAlpha = 1;
}

// ---------- family: a partner at level 100, joeys at 150, 200, 250 ----------
function family(groundY, right, t) {
  const u = progress?.unlocked || [];
  const has = (id) => u.includes(id);
  idle.min = has("partner") ? -60 : -150;
  if (!has("partner")) return;
  let x = right - 24 * 3;
  const py = groundY - 24 * 3;
  X.fillStyle = "rgba(0,0,0,.18)"; X.beginPath(); X.ellipse(x + 36, groundY - 1, 26, 3, 0, 0, 7); X.fill();
  roo(x, py, 3, { blink: (t + 900) % 3400 < 150, flip: true });
  if ((t / 4000 | 0) % 3 === 0) drawHeart(x + 30, py - 18 - ((t % 4000) / 4000) * 10, 1 - ((t % 4000) / 4000));
  ["joey1", "joey2", "joey3"].filter(has).forEach((id, i) => {
    const jx = x - 38 - i * 40, bob = Math.abs(Math.sin(t / 180 + i * 1.7)) * 8;
    X.fillStyle = "rgba(0,0,0,.18)"; X.beginPath(); X.ellipse(jx + 18, groundY - 1, 14, 2, 0, 0, 7); X.fill();
    roo(jx, groundY - 24 * 1.5 - bob, 1.5, { blink: (t + i * 500) % 2600 < 140, flip: i % 2 === 0 });
  });
}

// ---------- clicks: XP, and the recap shown right here ----------
let showRecap = false;
const floaters = [];
async function petClick(sessionId, x, y) {
  if (sessionId) jumpAt.set(sessionId, Date.now());
  floaters.push({ text: "+10 XP", x: x - 24, y: y - 6, at: Date.now() });
  if (floaters.length > 8) floaters.shift();
  sfx.ok();
  try { await api(token, "/api/pet/click", { method: "POST", body: "{}" }); } catch { /* offline */ }
}

/** Today's recap, drawn in the corner (no browser). */
function recapPanel(now) {
  const d = today, p = progress;
  const items = (d?.items || []).slice(-4).reverse();
  const w = 300, h = 172 + items.length * 18 + (week ? 18 : 0), x = 8, y = 40;
  hit(x, y, w, h, null);
  box(x, y, w, h, "#1e1b4b");
  R(x + 2, y + 2, w - 4, 4, "#a78bfa");
  text(tr("recap.title"), x + 12, y + 22, "#fde047", 22);
  const min = Math.round((d?.activeMs ?? 0) / 60000);
  const time = min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`;
  const cells = [
    [String(d?.tasks ?? 0), tr("recap.tasks"), "#5eead4"],
    [time, tr("recap.withClaude"), "#f472b6"],
    [`+${d?.add ?? 0} −${d?.del ?? 0}`, tr("recap.lines"), "#a3e635"],
    [String(d?.files ?? 0), tr("recap.files"), "#fbbf24"],
  ];
  cells.forEach(([v, l, c], i) => {
    const cx = x + 12 + (i % 2) * 142, cy = y + 40 + Math.floor(i / 2) * 44;
    R(cx, cy, 134, 38, "#141b33"); R(cx, cy, 3, 38, c);
    text(fit(v, 22, 120), cx + 9, cy + 13, "#f8fafc", 22);
    text(fit(l, 14, 120), cx + 9, cy + 30, "#94a3b8", 14);
  });
  // the day's tasks, newest first
  items.forEach((it, i) => {
    const tm = new Date(it.at), hh = `${String(tm.getHours()).padStart(2, "0")}:${String(tm.getMinutes()).padStart(2, "0")}`;
    const mins = Math.max(1, Math.round(it.ms / 60000));
    const line = `${hh}  ${it.ok ? "✓" : "✗"} ${it.project}${it.title ? " · " + it.title : ""} · ${mins} min`;
    text(fit(line, 15, w - 24), x + 12, y + 136 + i * 18, it.ok ? "#cbd5e1" : "#fca5a5", 15);
  });
  const fy = y + h - 34;
  const tok = d?.tokens ? ` · ${shortN(d.tokens)} ${tr("recap.tokens")}` : "";
  if (week) text(fit(tr("recap.week", { t: week.proved + week.unverified, a: week.autoAllowed, f: week.autofixed, l: week.loops }), 14, w - 24), x + 12, fy - 18, "#c4b5fd", 14);
  if (p) text(fit(tr("recap.level", { n: p.level }) + " · " + tr("recap.xp", { xp: d?.xp ?? 0, n: p.streak }) + tok, 15, w - 24), x + 12, fy, "#cbd5e1", 15);
  // share: a card saved as a picture, ready for X or Discord
  const sl = shareState === "saved" ? tr("recap.saved") : tr("recap.share"), sw = tw(sl, 17) + 20;
  R(x + 12, fy + 10, sw, 20, shareState === "saved" ? "#166534" : "#4c1d95"); text(sl, x + 22, fy + 20, "#f5f3ff", 17);
  hit(x + 12, fy + 10, sw, 20, () => shareCard());
  R(x + w - 22, y + 10, 12, 12, "#312e81"); text("×", x + w - 16, y + 15, "#c7d2fe", 16, "center");
  hit(x + w - 26, y + 6, 22, 22, () => { showRecap = false; recapDismissed = today?.date ?? null; });
}

const shortN = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
let shareState = null;
/** Draws the day as a 1200×630 card and saves it (Pictures/Burrow) through the daemon. */
async function shareCard() {
  const d = today, p = progress;
  if (!d) return;
  const c = document.createElement("canvas"); c.width = 1200; c.height = 630;
  const keep = X; X = c.getContext("2d");
  try {
    R(0, 0, 1200, 630, "#0D1224");
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 120; i++) R(rnd() * 1200, rnd() * 470, 3, 3, rnd() < 0.2 ? "#fff3c4" : "#e2e8f0");
    R(0, 560, 1200, 70, "#dbe6fb"); R(0, 556, 1200, 6, "#ffffff");
    roo(820, 560 - 24 * 13, 13, { up: true, mouth: true, outfit: outfitLevel() });
    sparkle(820 + 12 * 13, 560 - 16 * 13, 150, 900);
    text(tr("share.title"), 60, 80, "#fde047", 64);
    const min = Math.round((d.activeMs ?? 0) / 60000), time = min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`;
    const rows = [[String(d.tasks), tr("recap.tasks")], [time, tr("recap.withClaude")], [`+${d.add} −${d.del}`, tr("recap.lines")], [String(d.files), tr("recap.files")]];
    if (d.tokens) rows.push([shortN(d.tokens), tr("recap.tokens")]);
    rows.forEach(([v, l], i) => { text(v, 60, 170 + i * 72, "#f8fafc", 54); text(l, 60 + tw(v, 54) + 18, 176 + i * 72, "#94a3b8", 32); });
    if (p) text(tr("recap.level", { n: p.level }) + " · " + tr("recap.xp", { xp: d.xp ?? 0, n: p.streak }), 60, 530, "#cbd5e1", 30);
    text("🦘 Burrow · github.com/louis-xiv14/burrow", 60, 595, "#1e293b", 30);
  } finally { X = keep; }
  try {
    const r = await api(token, "/api/share", { method: "POST", body: JSON.stringify({ png: c.toDataURL("image/png") }) });
    shareState = r?.ok ? "saved" : null; setTimeout(() => { shareState = null; }, 4000);
  } catch { shareState = null; }
}

// For the replay script and debugging: open the recap, or make the share card, from the console.
window.burrowRecap = () => { showRecap = true; };
window.burrowShare = () => shareCard();

// ---------- frame ----------
function draw(t) {
  const now = Date.now();
  hits = [];
  X.clearRect(0, 0, W, H);
  const list = visibleSessions(now);
  const lvl = levelUp && now - levelUp.at < LEVEL_FOR ? levelUp : null;
  const groundY = H - 4;
  const perm = permissions[0];
  let topY = H;

  {
    const main = list[0];
    const grown = !!progress?.unlocked.includes("grow");
    const S = grown ? 5 : 4, mx = W - 24 * S - 8;
    let badgeY = 0;
    if (main) {
      const po = pose(main, t, now), oy = groundY - 24 * S - po.bob;
      X.fillStyle = "rgba(0,0,0,.22)"; X.beginPath(); X.ellipse(mx + 12 * S, groundY - 1, 34 - po.bob / 2, 4, 0, 0, 7); X.fill();
      roo(mx, oy, S, { ...po.f, outfit: outfitLevel() });
      if (po.laptop) laptop(mx, oy, S, t);
      if (po.sparks || lvl) sparkle(mx + 12 * S, oy + 8 * S, 48, t);
      if (po.mark) mark(po.mark, mx + 2 * S, oy - 6 * S, S, t);
      if (po.cloud) { R(mx + 30, oy - 4, 40, 10, "#4b5563"); R(mx + 38, oy - 10, 24, 8, "#4b5563"); for (let k = 0; k < 4; k++) R(mx + 34 + k * 9, oy + 8 + ((t / 60 + k * 3) % 10), 2, 5, "#60a5fa"); }
      hit(mx, oy, 24 * S, 24 * S, () => petClick(main.sessionId, mx + 12 * S, oy));

      // helpers (sub-agents) next to Hopper
      const helpers = (main.agents || []).filter((a) => a.status === "working").slice(0, 3);
      let hx = mx - 8;
      helpers.forEach((a, i) => {
        hx -= 24 * 2 + 6;
        roo(hx, groundY - 48 - Math.abs(Math.sin(t / 160 + i)) * 6, 2, { blink: (t + i * 700) % 2900 < 140 });
        const nm = fit(a.type, 14, 70), nw = tw(nm, 14) + 10;
        box(hx + 24 - nw / 2, groundY - 72, nw, 16, "#141b33");
        text(nm, hx + 24, groundY - 64, "#cbd5e1", 14, "center");
      });

      // other sessions: smaller kangaroos with their project name
      let ox = Math.min(hx, mx) - 10;
      for (const s of list.slice(1)) {
        const S2 = 3, w2 = 24 * S2, po2 = pose(s, t, now);
        ox -= w2 + 14;
        if (ox < 4) break;
        const oy2 = groundY - 24 * S2 - po2.bob;
        roo(ox, oy2, S2, po2.f);
        if (po2.laptop) laptop(ox, oy2, S2, t);
        const tag = fit((s.source ? s.source + " · " : "") + s.project, 15, w2 + 50), tagW = tw(tag, 15) + 12;
        box(ox + w2 / 2 - tagW / 2, oy2 - 22, tagW, 18, "#141b33");
        R(ox + w2 / 2 - tagW / 2 + 4, oy2 - 15, 4, 4, bubbleColor(s));
        text(tag, ox + w2 / 2 - tagW / 2 + 10, oy2 - 13, "#e2e8f0", 15);
        hit(ox, oy2 - 22, w2, 24 * S2 + 22, () => petClick(s.sessionId, ox + w2 / 2, oy2));
      }
      if (!helpers.length && list.length === 1) family(groundY, mx - 12, t);

      // bubble, task list, level badge stacked above Hopper
      let y = bubble(main, W - 4, groundY - 24 * S - 18 - (HOLIDAY ? 5 * S : 0), W - 20);
      y = checklist(main, W - 4, y);
      badgeY = y - 28;
      levelBadge(W - 4, badgeY);
      topY = badgeY;
    }
    if (!main && !cfg?.pet?.focus) {
      // Nothing running: Hopper lives his life in the corner (wanders, looks around, stretches,
      // hops), then falls asleep after a few quiet minutes. A click wakes him up.
      const st = idleStep(t, now);
      const x = mx + st.x, oy = groundY - 24 * S - st.bob;
      X.fillStyle = "rgba(0,0,0,.22)"; X.beginPath(); X.ellipse(x + 12 * S, groundY - 1, 34 - st.bob / 2, 4, 0, 0, 7); X.fill();
      roo(x, oy, S, { ...st.f, outfit: outfitLevel() });
      if (st.mug) mug(x + (st.f.flip ? 2 : 17) * S, oy + 12 * S, S, t);
      if (st.asleep) {
        for (let k = 0; k < 3; k++) {
          const q = ((t / 2400) + k / 3) % 1;
          outlined("z", x + 78 + q * 14, oy + 30 - q * 36, `rgba(224,231,255,${1 - q})`, 16 + k * 4, 1 - q);
        }
      }
      if (st.heart) { const q = Math.min(1, (now - idle.heartAt) / 1200); drawHeart(x + 40, oy - 14 - q * 20, 1 - q); }
      family(groundY, mx + idle.min - 12, t);
      badgeY = groundY - 24 * S - 44;
      levelBadge(W - 4, badgeY);
      hit(x, oy, 24 * S, 24 * S, () => { idle.lastWake = now; idle.heartAt = now; idle.mode = "hop"; idle.until = now + 900; petClick(null, x + 12 * S, oy); });
    }
    if (lvl) {
      const t1 = tr("pet.levelUp", { n: lvl.level }), t2 = lvl.items.length ? lvl.items.join(" · ") : tr("pet.grows");
      const w = Math.max(tw(t1, 30), tw(t2, 18)) + 30;
      const x = main ? 8 : W - 8 - w, y = main ? (perm ? 126 : Math.max(8, topY - 64)) : 60;
      box(x, y, w, 56, "#2a1d05");
      text(t1, x + w / 2, y + 19, "#fde047", 30, "center");
      text(t2, x + w / 2, y + 41, "#fef3c7", 18, "center");
    }
    if (trophy && now - trophy.at < 6000 && !lvl) {
      const name = trophy.ids.map((id) => tr("ach." + id)).join(" · "), t1 = tr("pet.achievement");
      const w = Math.min(W - 16, Math.max(tw(t1, 18), tw(name, 24)) + 64), x = 8, y = perm ? 126 : 8;
      box(x, y, w, 54, "#2a1d05");
      // a little pixel trophy
      R(x + 12, y + 12, 18, 12, "#fbbf24"); R(x + 8, y + 14, 4, 6, "#fbbf24"); R(x + 30, y + 14, 4, 6, "#fbbf24"); R(x + 18, y + 24, 6, 6, "#f59e0b"); R(x + 14, y + 30, 14, 4, "#b45309");
      text(t1, x + 44, y + 16, "#fde68a", 18);
      text(fit(name, 24, w - 56), x + 44, y + 37, "#fff7ed", 24);
    }
    overlays(now, main, groundY, S);
    if (perm) permissionCard(perm, now);
    else { const o = list.find((x) => x.offer); if (o) offerCard(o); }
    window.__badgeY = badgeY;
  }

  if (showRecap && !perm) recapPanel(now);
  const recapY = Math.max(4, (typeof window.__badgeY === "number" ? window.__badgeY : 40) - 34);
  for (const f of floaters) if (now - f.at < 1100) { const q = (now - f.at) / 1100; outlined(f.text, f.x, f.y - q * 34, `rgba(253,224,71,${1 - q})`, 22, 1 - q); }
  if ((recapDue(now) || showRecap) && !perm) {
    const label1 = tr("pet.recap"), w = tw(label1, 18) + 54, x = W - 4 - w, y = recapY;
    box(x, y, w, 28, "#1e1b4b");
    R(x + 9, y + 16, 3, 6, "#a78bfa"); R(x + 14, y + 11, 3, 11, "#f472b6"); R(x + 19, y + 7, 3, 15, "#5eead4");
    text(label1, x + 28, y + 15, "#ede9fe", 18);
    hit(x, y, w - 18, 28, () => { showRecap = !showRecap; if (showRecap) loadWeek(); });
    R(x + w - 16, y + 9, 10, 10, "#312e81"); text("×", x + w - 11, y + 14, "#c7d2fe", 16, "center");
    hit(x + w - 18, y, 18, 28, () => { recapDismissed = today.date; });
  }

  sendHits();
  sendActivity(list.length > 0 || !!perm || !!lvl);
  requestAnimationFrame(draw);
}

// Tell the native window whether Claude is busy (Linux shows Hopper only then).
let lastActive = null;
function sendActivity(on) { if (on !== lastActive) { lastActive = on; native?.postMessage({ type: "activity", on }); } }

function sendHits() {
  const key = hits.map((h) => `${h.x},${h.y},${h.w},${h.h}`).join(";");
  if (key === lastHitsKey) return;
  lastHitsKey = key;
  native?.postMessage({ type: "hits", rects: hits.map(({ x, y, w, h }) => [x, y, w, h]) });
}

// Clicks arrive here only inside the zones above (the native window lets the rest through).
cv.addEventListener("mousedown", (e) => {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  sfx.unlock();
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) { if (h.on) h.on(); return; }
  }
});

// "Always allow npm test?": offered after you allowed the same thing by hand 3 times.
function offerCard(s) {
  const t1 = tr(s.offer.kind === "team" ? "pet.offerTeam" : "pet.offer"), cmd = fit(s.offer.label, 18, W - 40);
  const w = Math.min(W - 16, Math.max(tw(t1, 22), tw(cmd, 18)) + 32, 420), h = 96, x = W - 8 - w, y = 8;
  box(x, y, w, h, "#10213a");
  text(t1, x + 14, y + 20, "#bae6fd", 22);
  text(cmd, x + 14, y + 44, "#e2e8f0", 18);
  const bw = (w - 38) / 2;
  box(x + 14, y + 60, bw, 26, "#166534"); text(tr("pet.offerYes"), x + 14 + bw / 2, y + 74, "#fff", 18, "center");
  box(x + 24 + bw, y + 60, bw, 26, "#3f1d2b"); text(tr("pet.offerNo"), x + 24 + bw + bw / 2, y + 74, "#fecaca", 18, "center");
  const reply = (accept) => { s.offer = undefined; api(token, "/api/rules/offer", { method: "POST", body: JSON.stringify({ sessionId: s.sessionId, accept }) }).catch(() => {}); if (accept) sfx.ok(); };
  hit(x + 14, y + 60, bw, 26, () => reply(true));
  hit(x + 24 + bw, y + 60, bw, 26, () => reply(false));
}

let paused = false, welcome = null, week = null, undoArm = null;
const loadWeek = () => api(token, "/api/week").then((r) => r.json()).then((j) => { week = j.week; paused = !!j.paused; }).catch(() => {});
function setPause(v) { api(token, "/api/pause", { method: "POST", body: JSON.stringify(v === undefined ? {} : { paused: v }) }).then((r) => r.json()).then((j) => { paused = j.paused; }).catch(() => {}); }
function overlays(now, main, groundY, S) {
  if (paused) {
    const t1 = tr("pet.paused"), w = Math.min(W - 16, tw(t1, 20) + 28), x = 8, y = welcome && now - welcome.at < 20000 ? 84 : 8;
    box(x, y, w, 30, "#450a0a"); text(t1, x + 12, y + 16, "#fecaca", 20);
    hit(x, y, w, 30, () => setPause(false));
  }
  if (welcome && now - welcome.at < 20000) {
    const w = W - 16, lines = wrap(welcome.text, 17, w - 24).slice(0, 3), h = 18 + lines.length * 20, x = 8, y = 8;
    box(x, y, w, h, "#0f2a2a"); R(x + 2, y + 2, w - 4, 3, "#5eead4");
    lines.forEach((l, i) => text(l, x + 12, y + 18 + i * 20, "#ccfbf1", 17));
    hit(x, y, w, h, () => { welcome = null; });
  }
  let bx = W - 24 * S - 8 - 6;
  if (main?.action === "done" && main.receipt) {
    const t1 = tr("pet.receipt"), w = tw(t1, 16) + 16; bx -= w;
    const x = bx, y = groundY - 26;
    box(x, y, w, 22, "#1f2937"); text(t1, x + 8, y + 12, "#e5e7eb", 16);
    hit(x, y, w, 22, () => api(token, "/api/receipt/open", { method: "POST", body: JSON.stringify({ sessionId: main.sessionId }) }).catch(() => {}));
    bx -= 6;
  }
  // undo everything the agent did in this task (two clicks: the second one confirms)
  if (main && main.checkpoint && (main.action === "done" || main.verdict)) {
    const arm = undoArm && undoArm.id === main.sessionId && now - undoArm.at < 4000;
    const t1 = arm ? tr("pet.undoSure") : tr("pet.undo"), w = tw(t1, 16) + 16; bx -= w;
    const x = bx, y = groundY - 26;
    box(x, y, w, 22, arm ? "#7f1d1d" : "#1f2937"); text(t1, x + 8, y + 12, arm ? "#fecaca" : "#e5e7eb", 16);
    hit(x, y, w, 22, () => {
      if (!arm) { undoArm = { id: main.sessionId, at: Date.now() }; return; }
      undoArm = null;
      api(token, "/api/undo", { method: "POST", body: JSON.stringify({ sessionId: main.sessionId, confirm: true }) }).then(() => sfx.ok()).catch(() => {});
    });
  }
}
function wrap(t, size, max) {
  const out = []; let line = "";
  for (const w of String(t).split(" ")) { const n = line ? line + " " + w : w; if (tw(n, size) > max && line) { out.push(line); line = w; } else line = n; }
  if (line) out.push(line); return out;
}

let link = null;
function answer(p, ans) {
  link?.send({ type: "permission.answer", id: p.id, behavior: ans.behavior, remember: ans.remember === true });
  permissions = permissions.filter((x) => x.id !== p.id);
}

// Ctrl+Alt+Y / Ctrl+Alt+N (sent by the native window) answer the oldest waiting permission request.
window.burrowHotkey = (kind) => {
  if (cfg?.pet?.hotkeys === false) return false;
  if (kind === "pause") { setPause(); return true; }
  const p = permissions[0];
  if (!p) return false;
  answer(p, { behavior: kind === "allow" ? "allow" : "deny" });
  sfx.ok();
  return true;
};

function applyConfig(c) {
  cfg = c; setLocale(c?.locale);
  Object.assign(P, FUR[c?.appearance?.fur] || FUR.roux);
  const pal = setAnimal(c?.pet?.animal);
  if (pal) Object.assign(P, pal);
  sfx.setEnabled(c?.sounds !== false);
}

function onStage(s) {
  const prev = sessions.get(s.sessionId);
  sessions.set(s.sessionId, s);
  if (s.action !== prev?.action) {
    if (s.action === "done") { doneAt.set(s.sessionId, Date.now()); jumpAt.set(s.sessionId, Date.now()); if (s.stats?.fail) sfx.fail(); else sfx.done(); }
    if (s.action === "waiting-permission") { jumpAt.set(s.sessionId, Date.now()); sfx.permission(); }
    if (s.action === "reading-prompt" && prev?.action !== "reading-prompt") sfx.prompt();
  }
  if (s.action === "leaving") setTimeout(() => { if (sessions.get(s.sessionId)?.action === "leaving") sessions.delete(s.sessionId); }, 1500);
}

if (token) {
  link = connect(token, "pet", (m) => {
    if (m.type === "hello") {
      sessions.clear();
      for (const s of m.sessions) sessions.set(s.sessionId, s);
      permissions = m.permissions || [];
      progress = m.progress || null; today = m.today || null;
      applyConfig(m.config);
    } else if (m.type === "stage") onStage(m.session);
    else if (m.type === "permissions") {
      const fresh = (m.pending || []).filter((p) => !permissions.some((q) => q.id === p.id));
      permissions = m.pending || [];
      if (fresh.length) { sfx.permission(); for (const p of fresh) jumpAt.set(p.sessionId, Date.now()); }
    } else if (m.type === "progress") {
      progress = m.progress; today = m.today;
      if (m.event?.achievements?.length) { trophy = { ids: m.event.achievements, at: Date.now() }; setTimeout(() => sfx.done(), 200); }
      if (m.event?.levelUp) {
        levelUp = { level: m.event.levelUp, items: (m.event.unlocked || []).map(milestoneText).filter(Boolean), at: Date.now() };
        sfx.ok(); setTimeout(() => sfx.done(), 350);
      }
    } else if (m.type === "config") applyConfig(m.config);
    else if (m.type === "welcome") { welcome = { text: m.text, at: Date.now() }; sfx.ok?.(); }
    else if (m.type === "pause") paused = !!m.paused;
  }, () => {});
}

const milestoneText = (id) => id === "grow" ? tr("pet.grew") : id === "partner" ? tr("pet.partner") : id.startsWith("joey") ? tr("pet.joey") : "";

requestAnimationFrame(draw);
