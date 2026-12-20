import { t as tr, fontFor } from "./i18n.js";
// Burrow pixel engine: draws Hopper's office from a live StageState sent by the daemon.
// Scene: 196x150 logical pixels, drawn at 2x. Dashboard (HUD) and text are drawn natively for legibility.

const LW = 196, LH = 150;
export const M = ["........KK....KK........",".......KPTK..KTPK.......",".......KPTK..KDPK.......",".......KPTK..KDPK.......","........KTKKKKDK........",".......KLLTTTTTDK.......","......KLEWTTTTEWDK......","......KTEETTTTEEDK......","......KTTTTCCTTTDK......",".......KTTCNNCTDK.......","........KKCcCcKK........",".......KLTTTTTTDK.......","......KLKCCCCCcKDK......",".....KLTKCCCCCcKDDK.....","......KKKCCCCCcKKK......",".......KTcKKKKcDK.......",".......KTCCCCCcDK....KK.",".......KTTcCCcTDK...KTK.","......KLTTTTTTTDDK.KTDK.","......KTTTTTTTTDDKKTDK..","......KTTKKKKKKTDDDDK...",".....KTTDK....KTTDKK....","....KCKcCK...KCKcCK.....","....KKKKKK...KKKKKK....."];
export const P = { T:"#b5764a", D:"#8a5233", L:"#d39a6c", C:"#ecd5b5", c:"#d7b994", P:"#e3a18c", K:"#3b2416", N:"#2a1a12", E:"#111111", W:"#ffffff" };
export const FUR = {
  roux: { T:"#b5764a", D:"#8a5233", L:"#d39a6c", C:"#ecd5b5", c:"#d7b994", P:"#e3a18c" },
  gris: { T:"#8d8f95", D:"#66686e", L:"#b3b5ba", C:"#e7e3dc", c:"#cbc6bd", P:"#d9a3a0" },
  beige: { T:"#c9a27a", D:"#a3805c", L:"#e0c19e", C:"#f5e8d6", c:"#e2d0b8", P:"#eab3a3" },
  chocolat: { T:"#6b4a32", D:"#4e3423", L:"#8a6446", C:"#e9d8c4", c:"#cdb9a3", P:"#d99a8a" },
};
export const WALL = { prune: "#3a3550", nuit: "#1e293b", sapin: "#1f3b2d", brique: "#5b2a22", creme: "#6b5d4a" };
const DEFAULT_APPEARANCE = { layout: "full", marquee: true, showPrompt: true, agentTags: true, fur: "roux", wall: "prune", dashboard: { mission: true, subject: true, action: true, file: true, command: true, tasks: true, stats: true, log: true } };
const IC = { heart:["01010","11111","11111","01110","00100"], q:["01110","00010","00100","00000","00100"], ok:["00001","00011","10110","11100","01000"], bulb:["01110","11111","01110","00100","00100"], ex:["00100","00100","00100","00000","00100"], x:["10001","01010","00100","01010","10001"], z:["11110","00100","01000","11110","00000"], dots:["00000","00000","10101","00000","00000"] };

export const SPOTS = { SEAT:{px:104,py:76}, CAB:{px:82,py:46}, BOARD:{px:70,py:46}, TERM:{px:146,py:46}, WIN:{px:118,py:46}, MIC:{px:8,py:108}, OUT:{px:206,py:46} };

const THEMES = ["bugfix", "frontend", "backend", "tests", "deploy", "voiceover", "security", "docs", "general"];
/** Theme names in the current language: THEME_LABEL.bugfix → "Bugfix", THEME_LABEL.deploy → "Déploiement"… */
export const THEME_LABEL = new Proxy({}, { get: (_, k) => (typeof k === "string" && THEMES.includes(k) ? tr("theme." + k) : undefined) });
export const THEME_COLOR = { bugfix:"#f87171", frontend:"#f472b6", backend:"#5eead4", tests:"#a3e635", deploy:"#fbbf24", voiceover:"#c4b5fd", security:"#60a5fa", docs:"#e5e7eb", general:"#fde68a" };
const FONT = "VT323, ui-monospace, Menlo, monospace";

const base = (p) => (p ? String(p).split(/[\\/]/).pop() : "");
const cl = (k) => Math.min(1, Math.max(0, k));
const hsh = (a, b) => (((a * 73856093) ^ (b * 19349663)) >>> 0) % 100;
const isBash = (t) => t === "Bash" || t === "BashOutput" || t === "PowerShell";

export function isHoliday(d = new Date()) {
  const m = d.getMonth(), day = d.getDate();
  return (m === 11 && day >= 1) || (m === 0 && day <= 5);
}

export function actionLabel(s) {
  if (!s) return tr("act.waitingSession");
  const c = s.current || {};
  switch (s.action) {
    case "arriving": return tr("act.arriving");
    case "reading-prompt": return tr("act.readingPrompt");
    case "thinking": return tr("act.thinking");
    case "reading": return tr("act.reading", { x: base(c.file) || tr("act.aFile") });
    case "searching": return tr("act.searching", { x: c.pattern ? `« ${c.pattern} »` : base(c.file) || tr("act.theCode") });
    case "typing": return tr("act.typing", { x: base(c.file) || tr("act.someCode") });
    case "running": return tr("act.running", { x: c.command || c.tool || tr("act.aCommand") });
    case "delegating": return tr("act.delegating");
    case "browsing": return tr("act.browsing");
    case "planning": return tr("act.planning");
    case "waiting-permission": return tr("act.waitingPermission");
    case "celebrating": return tr("act.success");
    case "failed": return tr("act.failed");
    case "stuck": return tr("act.stuck");
    case "done": return tr("act.done");
    case "leaving": return tr("act.leaving");
    case "idle": return tr("act.idle");
    default: return tr("act.using", { x: c.tool || tr("act.aTool") });
  }
}

export class Stage {
  /** canvas: output canvas. opts.hud: draw marquee + dashboard (576x324); otherwise scene only (392x300). */
  constructor(canvas, opts = {}) {
    this.cv = canvas;
    this.X = canvas.getContext("2d");
    this.sceneOnly = opts.hud === false;
    this.configure(DEFAULT_APPEARANCE);
    this.o = document.createElement("canvas");
    this.o.width = LW; this.o.height = LH;
    this.g = this.o.getContext("2d");
    this.state = null;
    this.permission = null;
    this.holidayEnabled = true;
    this.hop = { px: SPOTS.OUT.px, py: SPOTS.OUT.py, flip: true, moving: false };
    this.agents = new Map();
    this.prev = { key: "", since: 0, add: 0, del: 0, floatAt: 0, floatAdd: 0, floatDel: 0, resultAt: 0, celebrateAt: 0, celebrate: "none", lastCmd: null, lastFile: null, squashAt: 0, bugsWere: 0 };
    this.last = performance.now();
  }

  setState(s) {
    const p = this.prev, now = performance.now();
    if (s) {
      const key = `${s.sessionId}|${s.action}|${s.current?.tool}|${s.current?.file}|${s.current?.command}`;
      if (key !== p.key) { p.key = key; p.since = now; }
      if (this.state && this.state.sessionId === s.sessionId && (s.stats.add > p.add || s.stats.del > p.del)) {
        p.floatAdd = s.stats.add - p.add; p.floatDel = s.stats.del - p.del; p.floatAt = now;
      }
      p.add = s.stats.add; p.del = s.stats.del;
      if (s.lastResult && (!this.state || !this.state.lastResult || this.state.lastResult.at !== s.lastResult.at)) p.resultAt = now;
      if (s.celebrate !== p.celebrate) { p.celebrate = s.celebrate; p.celebrateAt = now; }
      if (s.current?.command) p.lastCmd = s.current.command;
      if (s.current?.file) p.lastFile = s.current.file;
      if (!this.state || this.state.sessionId !== s.sessionId) {
        this.agents.clear();
        if (!this.state) { this.hop = s.action === "leaving" ? { ...SPOTS.OUT, flip: true } : { ...SPOTS.SEAT, flip: false }; }
      }
    }
    this.state = s;
  }

  setPermission(p) { this.permission = p; }

  /** Applies the "Personnaliser" settings: layout, banner, colors, what the dashboard shows. */
  configure(a) {
    this.ap = { ...DEFAULT_APPEARANCE, ...(a || {}), dashboard: { ...DEFAULT_APPEARANCE.dashboard, ...((a && a.dashboard) || {}) } };
    this.hud = !this.sceneOnly && this.ap.layout === "full";
    this.marq = !this.sceneOnly && this.ap.marquee;
    this.OY = this.marq ? 24 : 0;
    const w = this.hud ? 576 : 392, h = this.OY + 300;
    if (this.cv.width !== w) this.cv.width = w;
    if (this.cv.height !== h) this.cv.height = h;
    Object.assign(P, FUR[this.ap.fur] || FUR.roux);
    this.wall = WALL[this.ap.wall] || WALL.prune;
  }

  promptText(s) { return this.ap.showPrompt ? s.prompt.replace(/\s+/g, " ") : tr("hud.promptHidden"); }

  // ---------- primitives ----------
  R(a, b, w, h, c) { this.g.fillStyle = c; this.g.fillRect(Math.round(a), Math.round(b), w, h); }
  roo(px, py, f = {}) {
    px = Math.round(px); py = Math.round(py);
    for (let i = 0; i < 24; i++) {
      if (f.cut != null && py + i >= f.cut) break;
      if (py + i >= LH) break;
      for (let j = 0; j < 24; j++) {
        let ch = M[i][f.flip ? 23 - j : j];
        if (ch === ".") continue;
        if (f.up && (i === 12 || i === 13) && (j < 8 || j > 15)) continue;
        if (f.noArm && (i === 12 || i === 13) && (f.noArm === "R" ? j > 15 : j < 8)) continue;
        if (f.blink && (ch === "E" || ch === "W")) ch = "K";
        if (f.mouth && i === 10 && (j === 11 || j === 12)) ch = "K";
        this.R(px + j, py + i + ((f.arm && (i === 12 || i === 13)) ? f.arm : 0), 1, 1, P[ch]);
      }
    }
    if (f.up) { this.R(px+3,py+5,3,8,P.K); this.R(px+4,py+6,1,6,P.L); this.R(px+18,py+5,3,8,P.K); this.R(px+19,py+6,1,6,P.D); }
  }
  line(sx, sy, tx, ty, c, w) { const n = Math.max(Math.abs(tx - sx), Math.abs(ty - sy)) || 1; for (let s = 0; s <= n; s++) this.R(Math.round(sx + (tx - sx) * s / n) - (w > 1 ? 1 : 0), Math.round(sy + (ty - sy) * s / n) - (w > 1 ? 1 : 0), w, w, c); }
  armTo(sx, sy, tx, ty) { this.line(sx, sy, tx, ty, P.K, 3); this.line(sx, sy, tx, ty, P.T, 1); this.R(tx - 1, ty - 1, 2, 2, P.L); }
  emo(a, b, k, c) { a = Math.round(a); b = Math.round(b); this.R(a,b,9,8,"#2b2233"); this.R(a+1,b+1,7,6,"#fff"); this.R(a+3,b+7,2,1,"#fff"); this.R(a+3,b+8,2,1,"#2b2233"); IC[k].forEach((row, i) => { for (let j = 0; j < 5; j++) if (row[j] === "1") this.R(a+2+j,b+1+i,1,1,c); }); }
  spark(cx, cy, t) { for (let k = 0; k < 6; k++) { const a = k*1.047 + t/300, rr = 9 + ((t/80 + k) % 4 | 0), sx = cx + Math.cos(a)*rr, sy = cy + Math.sin(a)*rr*0.6; if ((k + (t/120 | 0)) % 2) { this.R(sx,sy,1,1,"#fde047"); this.R(sx-1,sy,1,1,"#fef9c3"); this.R(sx+1,sy,1,1,"#fef9c3"); } } }
  note(a, b, c) { this.R(a,b+4,3,2,c); this.R(a+2,b,1,5,c); this.R(a+2,b,3,1,c); }
  // native text
  TN(s, x, y, c, sz, al) { const X = this.X; X.font = fontFor(s, sz); X.fillStyle = c; X.textBaseline = "top"; X.textAlign = al || "left"; X.fillText(s, Math.round(x), Math.round(y)); X.textAlign = "left"; }
  T(s, lx, ly, c, sz, al) { this.TN(s, lx * 2, this.OY + ly * 2, c, sz, al); }
  TW(s, sz) { this.X.font = fontFor(s, sz); return this.X.measureText(s).width; }
  fit(s, sz, w) { s = String(s ?? ""); if (this.TW(s, sz) <= w) return s; while (s.length > 1 && this.TW(s + "…", sz) > w) s = s.slice(0, -1); return s + "…"; }
  NR(x, y, w, h, c) { this.X.fillStyle = c; this.X.fillRect(Math.round(x), Math.round(y), w, h); }
  tag(s, lx, ly, bg, fg, sz) { const w = this.TW(s, sz) + 8, x = Math.max(2, Math.min(390 - w, lx * 2 - w / 2)), y = this.OY + ly * 2; this.NR(x, y, w, sz + 4, bg); this.NR(x, y + sz + 4, w, 2, "rgba(0,0,0,0.35)"); this.TN(s, x + 4, y + 2, fg, sz); }

  // ---------- frame ----------
  frame(t) {
    const dt = Math.min(0.1, (t - this.last) / 1000); this.last = t;
    this.t = t;
    const s = this.state;
    this.holiday = this.holidayEnabled && isHoliday();
    this.move(dt);
    this.room(t);
    this.backActors(t);
    this.desk(t);
    this.themeFront(t);
    if (this.holiday) this.treeFront(t); else this.plantFront(t);
    this.frontActors(t);
    this.overlays(t);
    const X = this.X;
    X.clearRect(0, 0, this.cv.width, this.cv.height);
    X.imageSmoothingEnabled = false;
    X.drawImage(this.o, 0, this.OY, 392, 300);
    this.nativeScene(t);
    if (this.marq) this.marquee(t);
    if (this.hud) this.dashboard(t);
  }

  target() {
    const s = this.state;
    if (!s) return SPOTS.SEAT;
    const c = s.current || {}, recent = s.lastResult && performance.now() - this.prev.resultAt < 3000;
    switch (s.action) {
      case "reading": case "searching": return SPOTS.CAB;
      case "running": return SPOTS.TERM;
      case "celebrating": case "failed": case "stuck": return recent && isBash(c.tool) ? SPOTS.TERM : SPOTS.SEAT;
      case "planning": return SPOTS.BOARD;
      case "browsing": return SPOTS.WIN;
      case "leaving": return SPOTS.OUT;
      case "done": return s.celebrate === "sing" ? SPOTS.MIC : SPOTS.SEAT;
      default: return SPOTS.SEAT;
    }
  }

  move(dt) {
    const tg = this.target(), h = this.hop;
    const dx = tg.px - h.px, dy = tg.py - h.py, d = Math.hypot(dx, dy);
    if (d < 0.8) { h.px = tg.px; h.py = tg.py; h.moving = false; }
    else {
      const step = Math.min(d, 95 * dt);
      h.px += dx / d * step; h.py += dy / d * step; h.moving = true;
      if (Math.abs(dx) > 0.5) h.flip = dx < 0;
    }
    // agents
    const s = this.state, list = s ? s.agents : [];
    const working = list.filter((a) => a.status === "working");
    working.forEach((a, i) => { if (!this.agents.has(a.id)) this.agents.set(a.id, { id: a.id, type: a.type, px: -26, py: 46, leaving: false, slot: i, flip: false }); });
    for (const [id, a] of this.agents) {
      const live = working.find((x) => x.id === id);
      if (!live) a.leaving = true;
      const tx = a.leaving ? -30 : 8 + (a.slot % 3) * 22, ty = 46;
      const ddx = tx - a.px, dd = Math.abs(ddx);
      if (dd < 0.8) { a.px = tx; a.moving = false; if (a.leaving) this.agents.delete(id); }
      else { a.px += Math.sign(ddx) * Math.min(dd, 70 * dt); a.moving = true; a.flip = ddx < 0; }
    }
  }

  // ---------- room ----------
  room(t) {
    const R = this.R.bind(this), s = this.state, hol = this.holiday;
    R(0,0,196,70,this.wall); for (let a = 3; a < 196; a += 6) R(a,8,1,56,"rgba(255,255,255,0.05)"); R(0,64,196,6,"rgba(0,0,0,0.4)"); R(0,63,196,1,"rgba(255,255,255,0.1)");
    if (s?.theme === "backend") { R(0,65,196,3,"#4b5563"); R(0,65,196,1,"#6b7280"); if (s.stats.ok > 0) for (let k = 0; k < 9; k++) R((k*22 + t/12) % 196,65,3,3,["#5eead4","#fbbf24","#f472b6"][k % 3]); }
    // mission screen
    R(2,6,100,51,"#1f2937"); R(3,7,98,49,"#334155"); R(4,8,96,47,"#0b1220"); R(4,8,96,17,"#111a2e"); R(4,25,96,1,"#1e3a5f"); R(62,27,1,26,"#1e3a5f"); R(48,57,8,7,"#1f2937"); R(46,63,12,1,"#374151");
    if (hol) for (let k = 0; k < 50; k++) { const per = 302, pos = k*per/50; let x, y; if (pos < 100) { x = 2+pos; y = 6; } else if (pos < 151) { x = 101; y = 6+pos-100; } else if (pos < 251) { x = 101-(pos-151); y = 56; } else { x = 2; y = 56-(pos-251); } R(x,y,1,1,["#ef4444","#fde047","#22c55e","#3b82f6"][(k + (t/300 | 0)) % 4]); }
    // cabinet
    R(104,44,16,26,"#6b7280"); R(104,44,16,1,"#9ca3af"); for (let k = 0; k < 3; k++) { R(105,46+k*8,14,7,"#4b5563"); R(110,49+k*8,4,1,"#d1d5db"); }
    if (hol) { R(114,40,1,4,"#dc2626"); R(114,41,1,1,"#fff"); R(115,39,2,1,"#dc2626"); R(117,40,1,1,"#fff"); R(117,41,1,1,"#dc2626"); }
    // window
    R(124,8,22,34,"#2b2233"); R(126,10,18,30,"#1e2a5a");
    const g = this.g; g.save(); g.beginPath(); g.rect(126,10,18,30); g.clip();
    for (let k = 0; k < 6; k++) if (((t/600 | 0) + k) % 4) R(126 + hsh(k,1) % 18, 10 + hsh(1,k) % 10, 1,1,"#e0e7ff");
    if (hol) { const sx = 118 + ((t % 14000) / 14000) * 40, sy = 15 + Math.round(Math.sin(t/400)); for (let k = 0; k < 3; k++) R(sx+7+k*4,sy,2,1,"#5b3a26"); R(sx+18,sy,1,1,(t/200 | 0) % 2 ? "#ef4444" : "#7f1d1d"); R(sx,sy,6,2,"#dc2626"); R(sx+1,sy-2,2,2,"#dc2626"); R(sx+1,sy-3,2,1,"#f8fafc"); }
    for (let a = 126, k = 0; a < 144; k++) { const w = 4 + hsh(k,2) % 4, h = 6 + hsh(2,k) % 10; R(a,40-h,w-1,h,"#151a33"); if (hol) R(a,40-h,w-1,1,"#f8fafc"); for (let yy = 42-h; yy < 39; yy += 3) for (let b = a+1; b < a+w-2; b += 2) if (hsh(b,yy) < 40) R(b,yy,1,1, hol && hsh(yy,b) < 30 ? ["#ef4444","#22c55e","#fde047"][(b + (t/500 | 0)) % 3] : "#fcd34d"); a += w; }
    if (hol) for (let k = 0; k < 10; k++) R(126 + ((k*13 + Math.sin(t/500+k)*3 + 18) % 18), 10 + ((k*7 + t/40) % 30), 1,1,"#fff");
    g.restore();
    R(134,10,2,30,"#2b2233"); R(126,24,18,2,"#2b2233"); R(122,42,26,3,hol ? "#e2e8f0" : "#5b3a26"); R(122,42,26,1,hol ? "#fff" : "#8f6440");
    if (hol) { R(124,48,22,1,"#78350f"); ["#dc2626","#16a34a"].forEach((c, i) => { const sw = Math.round(Math.sin(t/700+i)); R(128+i*9+sw,49,4,1,"#f8fafc"); R(128+i*9+sw,50,3,5,c); R(128+i*9+sw,54,5,2,c); }); }
    // terminal + server
    R(146,6,48,22,"#111827"); R(147,7,46,20,"#0b1220");
    const running = s && s.action === "running" && performance.now() - this.prev.since > 600;
    const failed = s?.lastResult && !s.lastResult.ok && performance.now() - this.prev.resultAt < 6000;
    R(172,40,22,30,"#111827");
    for (let u = 0; u < 7; u++) { R(174,42+u*4,18,3,"#374151"); const c = running ? ((hsh(u,(t/80 | 0)) % 2) ? "#22c55e" : "#f59e0b") : failed ? ((t/200 | 0) % 2 ? "#ef4444" : "#7f1d1d") : (hsh(u,(t/600 | 0)) % 5 ? "#22c55e" : "#1f2937"); R(190,43+u*4,1,1,c); R(188,43+u*4,1,1,"#16a34a"); }
    if (failed && (t/150 | 0) % 2) for (let k = 0; k < 3; k++) R(176+k*5,37-((t/90 + k*4) % 8),2,2,"rgba(156,163,175,0.6)");
    R(165,48,3,14,"#4b5563"); R(164,61,5,2,"#374151");
    // garland
    if (hol) for (let x = 0; x < 196; x++) { const yy = Math.round(Math.sin((x % 49)/49*Math.PI)*4); R(x,yy,1,3,"#15803d"); R(x,yy,1,1,"#22c55e"); if (x % 7 === 0) R(x,yy+3,2,2,["#ef4444","#fde047","#3b82f6","#22c55e","#a855f7"][(x/7 + (t/300 | 0)) % 5]); if (x % 49 === 0) { R(x-2,0,5,2,"#dc2626"); R(x-1,2,1,2,"#b91c1c"); R(x+1,2,1,2,"#b91c1c"); } }
    // floor
    R(0,70,196,80,"#9a6b45"); for (let yy = 70; yy < 150; yy += 5) { R(0,yy,196,1,"rgba(0,0,0,0.2)"); for (let a = ((yy/5 | 0) % 2)*12; a < 196; a += 24) R(a,yy+1,1,4,"rgba(0,0,0,0.2)"); } R(0,70,196,2,"rgba(0,0,0,0.18)");
    R(66,124,80,22,hol ? "#7f1d1d" : "#3730a3"); R(68,126,76,18,hol ? "#991b1b" : "#4338ca"); for (let a = 70; a < 142; a += 4) { R(a,127,2,1,"#fde047"); R(a+2,142,2,1,hol ? "#16a34a" : "#a5b4fc"); }
    const S = SPOTS.SEAT; R(S.px+3,S.py+7,18,12,"#1f2937"); R(S.px+4,S.py+8,16,10,"#374151"); R(S.px+4,S.py+8,16,1,"rgba(255,255,255,0.12)");
  }

  lever(down) { if (down) { this.R(166,56,1,4,"#9ca3af"); this.R(165,55,3,2,"#dc2626"); } else { this.R(166,48,1,10,"#9ca3af"); this.R(165,46,3,2,"#dc2626"); } }
  drawerOpen() { this.R(102,57,20,6,"#4b5563"); this.R(102,57,20,1,"#9ca3af"); for (let k = 0; k < 5; k++) this.R(104+k*3,54,2,3,["#fef3c7","#bfdbfe","#fde68a","#f8fafc","#fbcfe8"][k]); }

  atSpot(sp) { const h = this.hop; return !h.moving && Math.abs(h.px - sp.px) < 1 && Math.abs(h.py - sp.py) < 1; }

  hopperPose(t) {
    const s = this.state, h = this.hop, el = performance.now() - this.prev.since;
    const bob = h.moving ? Math.abs(Math.sin(t/120)) * 3 : 0;
    const f = { cut: h.py + 23 < 100 ? 100 : null, flip: h.flip, blink: (t % 3100) < 140 };
    const out = { f, py: h.py - bob, extra: null };
    if (!s) { f.blink = true; out.extra = "sleep"; return out; }
    if (h.moving) return out;
    const a = s.action;
    if (this.atSpot(SPOTS.CAB)) { f.flip = false; f.noArm = "R"; out.extra = "drawer"; }
    else if (this.atSpot(SPOTS.TERM)) { f.flip = false; if (a === "running") { f.noArm = "R"; out.extra = "lever"; } else if (s.lastResult?.ok) { f.up = true; f.mouth = true; out.extra = "win"; } else { f.blink = (t/500 | 0) % 2; f.mouth = true; out.extra = "storm"; } }
    else if (this.atSpot(SPOTS.BOARD)) { f.flip = true; f.noArm = "L"; out.extra = "point"; }
    else if (this.atSpot(SPOTS.WIN)) { f.flip = false; out.extra = "web"; }
    else if (this.atSpot(SPOTS.MIC)) { f.flip = false; f.mouth = (t/240 | 0) % 2 === 0; f.up = (t/1200 | 0) % 3 === 0; out.extra = "sing"; }
    else if (this.atSpot(SPOTS.SEAT)) {
      if (a === "typing") f.arm = ((t/60 | 0) % 2) * -2;
      else if (a === "delegating") f.arm = ((t/110 | 0) % 2) * -1;
      else if (a === "waiting-permission" || this.permission) { const on = (t/250 | 0) % 2; f.up = on === 1; f.mouth = true; out.extra = "beacon"; }
      else if (a === "stuck") { f.blink = (t/400 | 0) % 2; f.mouth = true; out.extra = "stuck"; }
      else if (a === "reading-prompt") out.extra = el < 1400 ? "paper" : "think";
      else if (a === "thinking" || a === "arriving") out.extra = "think";
      else if (a === "done") {
        const ce = performance.now() - this.prev.celebrateAt;
        if (s.celebrate === "party" && ce < 2500) { f.up = true; f.mouth = true; out.extra = "party"; }
        else if (s.celebrate === "launch") { f.up = ce < 3500; f.mouth = ce < 3500; out.extra = "launchwatch"; }
        else { f.noArm = "R"; out.extra = "coffee"; }
      }
      else if (a === "idle") { f.blink = true; out.extra = "sleep"; }
    }
    return out;
  }

  drawHopper(t, pose) {
    const h = this.hop, s = this.state, R = this.R.bind(this);
    const px = h.px, py = pose.py, ex = pose.extra;
    if (ex === "drawer") this.drawerOpen();
    this.roo(px, py, pose.f);
    const em = (k, c) => this.emo(px + 7, py - 10, k, c);
    if (ex === "drawer") {
      const ly = Math.round(59 + Math.sin(t/250)); this.armTo(px+19, py+12, 104, ly);
      R(106,50,5,1,"#d1d5db"); R(106,54,5,1,"#d1d5db"); R(106,50,1,5,"#d1d5db"); R(110,50,1,5,"#d1d5db"); R(107,51,3,3,"rgba(186,230,253,0.5)"); R(110,54,2,2,"#78350f");
      R(112,44,9,8,"#fef3c7"); R(112,44,9,1,"#d97706");
      em(s.action === "searching" ? "q" : "ex", s.action === "searching" ? "#2563eb" : "#d97706");
    }
    if (ex === "lever") this.armTo(px+19, py+12, 166, 56);
    if (ex === "win") { this.spark(px+12, py+4, t); em("ok", "#16a34a"); }
    if (ex === "storm") { R(px+5,py-12,15,4,"#4b5563"); R(px+8,py-15,9,3,"#4b5563"); for (let k = 0; k < 4; k++) R(px+7+k*3,py-7+((t/60 + k*3) % 7),1,2,"#60a5fa"); if ((t/700 | 0) % 3 === 0) R(px+12,py-8,2,3,"#fde047"); this.emo(px+19,py-4,"x","#dc2626"); }
    if (ex === "point") {
      const tasks = s.tasks || [], i = Math.max(0, Math.min(tasks.length - 1, tasks.findIndex((x) => x.status !== "completed")));
      const ty = 28 + Math.min(i, 3) * 7 + 3, tx = 40, hx = px + 1, hy = py + 9;
      this.armTo(px+4, py+12, hx, hy); this.line(hx, hy, tx, ty, "#78350f", 1); R(tx-1, ty-1, 2, 2, "#ef4444");
    }
    if (ex === "web") { R(px+19,py+4,6,6,"#3b82f6"); R(px+20,py+5,2,2,"#22c55e"); R(px+23,py+7,1,2,"#22c55e"); em("q", "#2563eb"); }
    if (ex === "sing") { for (let k = 0; k < 4; k++) { const q = ((t/1400) + k/4) % 1; this.note(30 + Math.sin(q*6+k)*6, 106 - q*30, ["#f472b6","#fbbf24","#5eead4","#a78bfa"][k]); } }
    if (ex === "beacon") em("ex", "#d97706");
    if (ex === "stuck") { R(px+5,py-12,15,4,"#4b5563"); R(px+8,py-15,9,3,"#4b5563"); for (let k = 0; k < 4; k++) R(px+7+k*3,py-7+((t/60 + k*3) % 7),1,2,"#60a5fa"); if ((t/600 | 0) % 2) this.emo(px+19,py-4,"x","#dc2626"); }
    if (ex === "paper") { const k = cl((performance.now() - this.prev.since) / 900), y = -14 + 94 * k; R(111,y,10,13,"#fef3c7"); R(111,y,10,1,"#d6c3a1"); for (let q = 0; q < 4; q++) R(113,y+3+q*2,q === 3 ? 4 : 6,1,"#94a3b8"); }
    if (ex === "think") { em((t/1800 | 0) % 3 === 2 ? "bulb" : "q", (t/1800 | 0) % 3 === 2 ? "#eab308" : "#2563eb"); }
    if (ex === "party") { this.spark(px+12, py+2, t); em("heart", "#e11d48"); }
    if (ex === "launchwatch") em("heart", "#e11d48");
    if (ex === "coffee") {
      const c = t % 2600, lift = c < 500 ? c/500 : c < 1500 ? 1 : c < 2000 ? 1 - (c-1500)/500 : 0, my = Math.round(py + 17 - lift*9);
      this.armTo(px+19, py+12, px+16, my+2); R(px+14,my,4,5,"#dc2626"); R(px+14,my+2,4,1,"#f8fafc"); if (lift > 0.9 && (t/200 | 0) % 2) R(px+15,my-2,1,1,"rgba(255,255,255,0.7)");
      em("ok", "#16a34a");
    }
    if (ex === "sleep") { const k = (t % 2000) / 2000; R(px+18+k*4,py-2-k*10,3,1,"#e0e7ff"); R(px+18+k*4,py-k*10,3,1,"#e0e7ff"); }
  }

  backActors(t) {
    const pose = this.hopperPose(t);
    this._pose = pose;
    this.lever(pose.extra === "lever");
    for (const a of this.agents.values()) {
      const bob = a.moving ? Math.abs(Math.sin(t/130 + a.slot)) * 3 : 0;
      this.roo(a.px, 46 - bob, { cut: 100, flip: a.flip, blink: ((t + a.slot * 700) % 3300) < 140, noArm: a.moving ? null : "R" });
      if (!a.moving) { const lx = a.px + 19, ly = 49 + Math.round(Math.sin(t/300 + a.slot)); this.R(lx,ly-3,3,5,P.K); this.R(lx+1,ly-2,1,3,P.T); this.R(lx-1,ly-7,5,1,"#d1d5db"); this.R(lx-1,ly-3,5,1,"#d1d5db"); this.R(lx-1,ly-7,1,5,"#d1d5db"); this.R(lx+3,ly-7,1,5,"#d1d5db"); }
    }
    if (pose.f.cut === 100 || this.hop.py + 23 < 100) this.drawHopper(t, pose);
  }

  frontActors(t) {
    const pose = this._pose;
    if (!(pose.f.cut === 100 || this.hop.py + 23 < 100)) {
      this.drawHopper(t, pose);
      if (pose.extra === "sing") { const R = this.R.bind(this); R(28,114,3,4,"#374151"); R(29,118,1,22,"#6b7280"); R(25,139,9,1,"#374151"); }
    }
  }

  desk(t) {
    const R = this.R.bind(this), s = this.state, hol = this.holiday;
    R(70,96,70,4,"#8f6440"); R(70,96,70,1,"#a77a50"); R(70,100,70,14,"#5e3f29"); R(128,102,9,8,"#6b4a32"); R(131,105,3,1,"#d4a373"); R(71,114,2,8,"#4a3121"); R(137,114,2,8,"#4a3121"); R(70,122,70,1,"rgba(0,0,0,0.2)");
    if (hol) for (let k = 0; k < 70; k += 3) R(70+k,100+(k % 6 === 0 ? 1 : 0),2,1,["#ef4444","#22c55e","#fde047","#3b82f6"][(k/3 + (t/400 | 0)) % 4]);
    R(74,74,26,21,"#1f2937"); R(75,75,24,18,"#0b1220"); R(75,75,24,4,"#1e293b"); R(85,95,4,1,"#1f2937"); R(83,95,8,1,"#374151");
    const cols = ["#5eead4","#fbbf24","#93c5fd","#f472b6","#a3e635"], typing = s?.action === "typing", n = typing ? Math.floor((performance.now() - this.prev.since)/80) : 6;
    for (let i = 0; i < 6; i++) { const len = Math.max(0, Math.min(18, (typing ? n % 30 : n) - i*4)); if (len > 0) R(77+(i % 3)*2,81+i*2,Math.min(len,18-(i % 3)*2),1,cols[(i*2) % 5]); }
    if (s?.theme === "bugfix" && this.bugs() > 0) for (let k = 0; k < 3; k++) { const bx = 77 + ((k*7 + t/80) % 18), by = 82 + k*3; R(bx,by,3,2,"#16a34a"); R(bx+1,by,1,1,"#dc2626"); }
    R(106,93,16,3,"#6b7280"); R(106,93,16,1,"#9ca3af"); for (let k = 0; k < 7; k++) R(107+k*2,94,1,1,"#4b5563");
    if (this._pose?.extra !== "coffee") { R(126,90,4,5,hol ? "#dc2626" : "#f5f5f4"); R(126,92,4,1,hol ? "#f8fafc" : "#d6d3d1"); R(130,91,1,2,hol ? "#dc2626" : "#f5f5f4"); if ((t/300 | 0) % 2) R(127,88,1,1,"rgba(255,255,255,0.6)"); }
    if (hol) { R(70,92,4,4,"#b45309"); R(71,91,2,1,"#b45309"); R(71,93,1,1,"#fff"); R(72,93,1,1,"#fff"); R(70,95,4,1,"#f8fafc"); }
    if (this._pose?.extra === "beacon") { const on = (t/250 | 0) % 2; R(132,93,6,3,"#374151"); R(133,89,4,4,on ? "#ef4444" : "#7f1d1d"); if (on) { R(128,90,3,1,"#f87171"); R(139,90,3,1,"#f87171"); R(134,85,2,3,"#f87171"); } }
  }

  bugs() {
    const s = this.state; if (!s || s.theme !== "bugfix") return 0;
    if (s.lastResult && !s.lastResult.ok) return 7;
    if (s.lastResult && s.lastResult.ok && s.stats.fail > 0) return 0;
    return s.action === "done" ? 0 : 3;
  }

  themeFront(t) {
    const R = this.R.bind(this), s = this.state; if (!s) return;
    const th = s.theme, st = s.stats;
    if (th === "bugfix") {
      const n = this.bugs();
      if (n === 0 && this.prev.bugsWere > 0) this.prev.squashAt = performance.now();
      this.prev.bugsWere = n;
      const sq = performance.now() - this.prev.squashAt;
      if (n === 0 && sq < 1800) for (let k = 0; k < 7; k++) { const bx = 6 + ((k*29) % 54), by = 118 + ((k*11) % 26); R(bx,by+2,5,1,"#65a30d"); R(bx+1,by+1,3,1,"#65a30d"); this.spark(bx+2, by, t); }
      for (let k = 0; k < n; k++) { const bx = 6 + ((k*29 + (t/45)*(k % 2 ? 1 : -1)) % 54 + 54) % 54, by = 118 + ((k*11) % 26); R(bx,by,4,3,"#16a34a"); R(bx+1,by,2,1,"#dc2626"); R(bx+3,by+1,1,1,"#111"); const f = (t/100 | 0) % 2; R(bx-1+f,by+3,1,1,"#111"); R(bx+4-f,by+3,1,1,"#111"); }
    }
    if (th === "frontend") { const paint = Math.min(12, st.filesEdited * 4 + (s.lastResult?.ok ? 2 : 0)); R(18,112,1,32,"#5b3a26"); R(42,112,1,32,"#5b3a26"); R(30,104,1,40,"#5b3a26"); R(14,104,32,24,"#d6c3a1"); R(15,105,30,22,"#fff"); for (let k = 0; k < paint; k++) R(16+(k % 4)*7,106+Math.floor(k/4)*7,6,6,["#f472b6","#5eead4","#fbbf24","#93c5fd","#a78bfa","#fb923c"][k % 6]); R(44,140,8,4,"#7c3aed"); }
    if (th === "backend") { const db = Math.min(4, st.ok); R(14,114,24,30,"#374151"); R(14,114,24,4,"#4b5563"); R(14,142,24,2,"#1f2937"); for (let k = 0; k < 4; k++) R(16,120+k*5,20,3,k < db ? "#5eead4" : "#1f2937"); }
    if (th === "tests") { R(10,138,44,3,"#5b3a26"); const c = s.lastResult ? (s.lastResult.ok ? "#a3e635" : "#f87171") : "#93c5fd"; for (let k = 0; k < 5; k++) { R(13+k*8,122,4,16,"#e5e7eb"); R(14+k*8,129,2,8,c); if ((t/300 + k) % 3 < 1) R(14+k*8,127-((t/90 + k*4) % 5),1,1,"#fff"); } }
    if (th === "deploy") {
      let ry = 100; const L = s.celebrate === "launch" ? performance.now() - this.prev.celebrateAt : -1;
      R(14,144,36,4,"#4b5563"); R(14,144,36,1,"#6b7280");
      if (L > 1800) { ry = 100 - Math.pow((L - 1800)/380, 2); for (let k = 0; k < 8; k++) R(25 + hsh(k,(t/60 | 0)) % 10, ry+40+k*3,3,3,k % 2 ? "#f97316" : "#fbbf24"); for (let k = 0; k < 6; k++) R(10+k*8,138-((t/50 + k*7) % 10),6,4,"rgba(203,213,225,0.6)"); }
      if (ry > -60) { R(26,ry,10,32,"#e5e7eb"); R(28,ry-6,6,6,"#ef4444"); R(30,ry-8,2,2,"#ef4444"); R(28,ry+8,6,6,"#3b82f6"); R(29,ry+9,4,4,"#bfdbfe"); R(22,ry+22,4,10,"#ef4444"); R(36,ry+22,4,10,"#ef4444"); }
    }
    if (th === "security") { const locks = Math.min(3, st.filesEdited + (s.lastResult?.ok ? 1 : 0)); for (let k = 0; k < 3; k++) { const x = 10+k*16, lk = k < locks; R(x,126,12,10,lk ? "#16a34a" : "#9ca3af"); R(x+5,129,2,4,"#111827"); const sh = lk ? 0 : 4; R(x+2,118-sh,1,8,"#6b7280"); R(x+9,118,1,8,"#6b7280"); R(x+2,118-sh,8,1,"#6b7280"); } }
    if (th === "docs") { const b = Math.min(12, 2 + st.filesEdited * 2 + st.filesRead); for (let k = 0; k < b; k++) R(14+(k % 2),142-k*3,24,3,["#3b82f6","#ef4444","#22c55e","#eab308","#a855f7"][k % 5]); }
    if (th === "voiceover" && this._pose?.extra !== "sing") { R(28,114,3,4,"#374151"); R(29,118,1,22,"#6b7280"); R(25,139,9,1,"#374151"); }
  }

  treeFront(t) {
    const R = this.R.bind(this), cx = 174;
    R(cx-6,140,12,8,"#b91c1c"); R(cx-6,140,12,1,"#ef4444"); R(cx-2,137,4,3,"#5b3a26");
    [[98,12,4],[106,14,8],[116,22,12]].forEach((tr) => { for (let k = 0; k < tr[1]; k++) { const w = Math.min(36, tr[2] + Math.round(k*1.25)); R(cx-w/2,tr[0]+k,w,1,"#166534"); R(cx,tr[0]+k,Math.ceil(w/2),1,"#14532d"); if (k % 3 === 0) R(cx-w/2,tr[0]+k,1,1,"#22c55e"); } });
    for (let k = 0; k < 10; k++) { const yy = 101 + k*4, w = 4 + k*3.2; R(cx-w/2,yy+(k % 2),w,1,"#fbbf24"); }
    [[0,101],[-4,107],[4,109],[-7,115],[3,114],[8,119],[-10,124],[-3,123],[5,126],[11,129],[-13,132],[0,131],[8,134],[-6,135]].forEach((p, i) => { R(cx+p[0],p[1],3,3,["#ef4444","#3b82f6","#fde047","#a855f7","#22c55e"][i % 5]); R(cx+p[0],p[1],1,1,"rgba(255,255,255,0.6)"); });
    [[2,104],[-3,110],[6,112],[-6,118],[9,121],[-9,127],[12,131],[-13,135],[1,120],[4,129],[-2,133]].forEach((p, i) => R(cx+p[0],p[1],1,1,["#fde047","#ef4444","#3b82f6","#22c55e"][(i + (t/300 | 0)) % 4]));
    R(cx-2,93,5,5,"#fde047"); R(cx,92,1,7,"#fde047"); R(cx-3,95,7,1,"#fde047"); const tw = (t/200 | 0) % 3; if (tw) R(cx-4,95,9,1,"#fef9c3"); if (tw === 2) R(cx,90,1,11,"#fef9c3");
    [[cx-22,138,10,10,"#dc2626","#fde047"],[cx+9,140,9,8,"#16a34a","#f8fafc"],[cx-14,142,8,6,"#2563eb","#f8fafc"],[cx+14,134,8,9,"#a855f7","#fde047"]].forEach((b) => { R(b[0],b[1],b[2],b[3],b[4]); R(b[0]+Math.floor(b[2]/2)-1,b[1],2,b[3],b[5]); R(b[0],b[1]+Math.floor(b[3]/2),b[2],1,b[5]); R(b[0]+b[2]/2-3,b[1]-2,6,2,b[5]); });
    R(142,138,7,8,"#f8fafc"); R(143,132,5,6,"#f8fafc"); R(144,134,1,1,"#111"); R(146,134,1,1,"#111"); R(145,135,2,1,"#f97316"); R(143,138,5,1,"#dc2626"); R(143,130,5,2,"#111");
  }

  plantFront(t) {
    const R = this.R.bind(this), sw = Math.round(Math.sin(t/700));
    R(166,130,16,16,"#a0522d"); R(164,128,20,3,"#b8693b"); R(170+sw,104,4,24,"#4d8b3a"); R(176+sw,98,4,30,"#5ea24a"); R(162+sw,112,6,4,"#4d8b3a"); R(180+sw,110,6,4,"#3f7a2e");
  }

  overlays(t) {
    const s = this.state, R = this.R.bind(this);
    if (s?.action === "stuck" && (t/180 | 0) % 2) { R(0,0,196,2,"#ef4444"); R(0,148,196,2,"#ef4444"); R(0,0,2,150,"#ef4444"); R(194,0,2,150,"#ef4444"); R(0,0,196,150,"rgba(239,68,68,0.10)"); }
    if (this._pose?.extra === "beacon" && (t/250 | 0) % 2) R(0,0,196,150,"rgba(239,68,68,0.08)");
    if (s?.action === "leaving") R(0,0,196,150,"rgba(5,6,20,0.45)");
    if (!s) R(0,0,196,150,"rgba(5,6,20,0.35)");
  }

  // ---------- native text on top of the scene ----------
  nativeScene(t) {
    const s = this.state, OY = this.OY;
    // mission screen
    if (!s || !s.prompt) {
      this.TN(tr("hud.missionScreen"), 10, OY + 16, "#64748b", 18);
      this.TN(this.fit(s ? tr("hud.waitingReq") : tr("hud.waitingCC"), 14, 184), 10, OY + 34, "#475569", 14);
    } else {
      const label = THEME_LABEL[s.theme] || tr("theme.general");
      this.TN(label, 10, OY + 14, THEME_COLOR[s.theme], 20);
      if (s.subject && this.ap.showPrompt) this.TN(this.fit("· " + s.subject, 18, 180 - this.TW(label, 20)), 14 + this.TW(label, 20), OY + 16, "#e5e7eb", 18);
      this.TN(this.fit(this.ap.showPrompt ? "« " + this.promptText(s) + " »" : tr("hud.promptHidden"), 13, 184), 10, OY + 35, "#94a3b8", 13);
      const tasks = s.tasks || [];
      if (!tasks.length) {
        this.TN(this.fit(s.tier >= 2 ? tr("hud.noTasks") : tr("hud.direct"), 14, 110), 14, OY + 58, "#475569", 14);
      } else {
        let first = Math.max(0, tasks.findIndex((x) => x.status !== "completed"));
        if (first < 0) first = 0;
        const start = Math.max(0, Math.min(first - 1, tasks.length - 4));
        tasks.slice(start, start + 4).forEach((td, k) => {
          const y = OY + (28 + k * 7) * 2, done = td.status === "completed", cur = td.status === "in_progress" || (!done && start + k === first);
          this.NR(14, y + 1, 10, 10, done ? "#16a34a" : "#334155"); this.NR(15, y + 2, 8, 8, done ? "#16a34a" : "#0b1220");
          if (done) { this.NR(16, y + 6, 2, 2, "#fff"); this.NR(18, y + 7, 2, 2, "#fff"); this.NR(20, y + 3, 2, 4, "#fff"); }
          const txt = this.fit(td.subject, 14, 92);
          this.TN(txt, 30, y, done ? "#64748b" : cur ? "#fde68a" : "#e5e7eb", 14);
          if (done) this.NR(30, y + 6, this.TW(txt, 14), 1, "#64748b");
          if (cur && (t/500 | 0) % 2) this.NR(26, y + 3, 2, 6, "#fde68a");
        });
        const n = tasks.length, d = tasks.filter((x) => x.status === "completed").length, x0 = 130;
        this.TN(`${d}/${n}`, x0, OY + 54, d === n ? "#a3e635" : "#f8fafc", 30);
        this.TN(`${Math.round(100*d/n)} %`, x0 + this.TW(`${d}/${n}`, 30) + 6, OY + 64, "#94a3b8", 14);
        this.NR(x0, OY + 86, 64, 5, "#1f2937"); this.NR(x0, OY + 86, Math.round(64*d/n), 5, d === n ? "#a3e635" : "#5eead4");
        if (start > 0) this.TN(`+${start} au-dessus`, 30, OY + 104, "#475569", 12);
      }
      if (!tasks.length || tasks.length) {
        this.TN(tr("hud.level") + " " + s.tier + "/3", 130, OY + 96, "#64748b", 12);
      }
    }
    // terminal
    const tx = 296, c = s?.current || {};
    if (s?.action === "running" && c.command) {
      const el = performance.now() - this.prev.since, ty = Math.max(0, Math.min(c.command.length, Math.floor((el - 500)/45)));
      this.TN(this.fit("$ " + c.command.slice(0, ty) + ((t/300 | 0) % 2 && ty < c.command.length ? "_" : ""), 13, 88), tx, OY + 16, "#e5e7eb", 13);
      if (ty >= c.command.length) { this.NR(tx, OY + 44, 88, 5, "#1f2937"); const p = ((el/6) % 118) - 30, a = Math.max(0, p), b = Math.min(88, p + 30); if (b > a) this.NR(tx + a, OY + 44, b - a, 5, "#5eead4"); this.TN(".".repeat(1 + (t/300 | 0) % 3), tx, OY + 30, "#9ca3af", 15); }
    } else if (this.prev.lastCmd) {
      this.TN(this.fit("$ " + this.prev.lastCmd, 13, 88), tx, OY + 16, "#64748b", 13);
      if (s?.lastResult) this.TN(this.fit(s.lastResult.label, 15, 88), tx, OY + 30, s.lastResult.ok ? "#a3e635" : "#f87171", 15);
    } else this.TN("$ " + ((t/500 | 0) % 2 ? "_" : ""), tx, OY + 16, "#e5e7eb", 13);
    // monitor title
    this.TN(this.fit(base(c.file || this.prev.lastFile) || "—", 12, 46), 152, OY + 150, "#cbd5e1", 12);
    // labels
    const pose = this._pose;
    if (pose?.extra === "drawer") this.tag(c.pattern && s.action === "searching" ? `« ${c.pattern} »` : base(c.file) || c.tool || "fichier", 116, 30, "#fef3c7", "#1f2937", 14);
    if (this.ap.agentTags) for (const a of this.agents.values()) this.tag("agent " + a.type, a.px + 12, 36, "#f472b6", "#fff", 13);
    const fe = performance.now() - this.prev.floatAt;
    if (fe < 2600 && (this.prev.floatAdd || this.prev.floatDel)) { const y = 70 - (fe/2600)*10; if (this.prev.floatAdd) this.T("+" + this.prev.floatAdd, 102, y, "#4ade80", 16); if (this.prev.floatDel) this.T("−" + this.prev.floatDel, 116, y, "#f87171", 16); }
    if (s?.action === "done" && s.celebrate === "launch") { const L = performance.now() - this.prev.celebrateAt; if (L < 1800) this.T(String(3 - Math.floor(L/600)), 46, 92, "#fbbf24", 30); }
    if (this.permission && this.hud) {
      const p = this.permission, msg = this.fit(tr("hud.allow") + " " + p.summary + " ?", 16, 220), w = Math.max(this.TW(msg, 16), 120) + 16, x = Math.min(386 - w, 280 - w/2), y = OY + 118;
      this.NR(x, y, w, 26, "#fff"); this.NR(x, y, w, 2, "#ef4444"); this.NR(x, y + 24, w, 2, "#ef4444"); this.TN(msg, x + 8, y + 5, "#b91c1c", 16);
    }
    if (!s) this.TN(tr("hud.nap"), 196, OY + 260, "#e5e7eb", 16, "center");
  }

  marquee(t) {
    const s = this.state, W = this.cv.width; this.NR(0, 0, W, 24, "#111827"); this.NR(0, 22, W, 2, "#d97706"); this.TN("Claude ▸", 8, 3, "#f59e0b", 18);
    const txt = s?.prompt ? (this.ap.showPrompt ? this.promptText(s) : `${THEME_LABEL[s.theme] || tr("theme.general")} · ${s.project}`) : (s ? s.project : "Burrow"), w = this.TW(txt, 18), avail = W - 90;
    const X = this.X; X.save(); X.beginPath(); X.rect(84, 0, W - 84, 24); X.clip();
    const x = w > avail ? 84 - ((t/30) % (w + 60)) + avail : 88; this.TN(txt, x, 3, "#f8fafc", 18); if (w > avail) this.TN(txt, x + w + 60, 3, "#f8fafc", 18);
    X.restore();
  }

  dashboard(t) {
    const s = this.state, x0 = 392, OY = this.OY, D = this.ap.dashboard;
    this.NR(x0, OY, 184, 300, "#0b1020"); this.NR(x0, OY, 2, 300, "#1e3a5f");
    this.NR(x0 + 10, OY + 10, 6, 6, s && s.action !== "leaving" ? ((t/500 | 0) % 2 ? "#ef4444" : "#7f1d1d") : "#334155");
    this.TN("BURROW · LIVE", x0 + 22, OY + 5, "#e5e7eb", 18); this.NR(x0 + 10, OY + 26, 164, 1, "#1e3a5f");
    let y = OY + 30;
    const big = (l, v, c) => { this.TN(l, x0 + 10, y, "#64748b", 14); this.TN(this.fit(v, 18, 164), x0 + 10, y + 11, c, 18); y += 29; };
    const c = s?.current || {};
    if (D.mission) big(tr("row.mission"), s ? (THEME_LABEL[s.theme] || tr("theme.general")) + (s.project ? " · " + s.project : "") : "—", s ? THEME_COLOR[s.theme] : "#64748b");
    if (D.subject) big(tr("row.subject"), this.ap.showPrompt ? s?.subject || "—" : "🔒", "#e5e7eb");
    if (D.action) big(tr("row.action"), actionLabel(s), "#fde68a");
    if (D.file) big(tr("row.file"), base(c.file || this.prev.lastFile) || "—", "#93c5fd");
    if (D.command) big(tr("row.command"), c.command || this.prev.lastCmd || "—", "#fbbf24");
    if (D.tasks) {
      const tasks = s?.tasks || [], d = tasks.filter((x) => x.status === "completed").length;
      this.TN(tr("hud.tasks", { d, n: tasks.length }), x0 + 10, y, "#cbd5e1", 16); this.NR(x0 + 10, y + 16, 164, 5, "#1f2937"); if (tasks.length) this.NR(x0 + 10, y + 16, Math.round(164*d/tasks.length), 5, "#a3e635"); y += 26;
    }
    if (D.stats) {
      const st = s?.stats; const since = st ? Math.max(0, Math.floor((Date.now() - (st.promptAt ?? st.startedAt))/1000)) : 0;
      this.TN(`🔧 ${st?.tools ?? 0}   ✓ ${st?.ok ?? 0}   ✗ ${st?.fail ?? 0}`, x0 + 10, y, "#cbd5e1", 16); y += 15;
      this.TN(`+${st?.add ?? 0}  −${st?.del ?? 0}   🦘 ${s?.agents?.filter((a) => a.status === "working").length ?? 0}`, x0 + 10, y, "#cbd5e1", 16); y += 15;
      this.TN(`⏱ ${String(Math.floor(since/60)).padStart(2, "0")}:${String(since % 60).padStart(2, "0")}`, x0 + 10, y, "#cbd5e1", 16); y += 19;
    }
    if (D.log) {
      this.NR(x0 + 10, y, 164, 1, "#1e3a5f"); y += 4;
      const COL = { prompt:"#fde68a", tool:"#93c5fd", ok:"#a3e635", fail:"#f87171", agent:"#f472b6", task:"#c4b5fd", permission:"#fca5a5", stop:"#a3e635", info:"#94a3b8" };
      const room = Math.max(0, Math.floor((OY + 282 - y) / 13));
      (s?.log || []).slice(0, Math.min(6, room)).forEach((l) => { this.TN(this.fit(l.kind === "prompt" && !this.ap.showPrompt ? tr("hud.received") : (l.key ? tr(l.key, l.vars) : l.text), 14, 164), x0 + 10, y, COL[l.kind] || "#cbd5e1", 14); y += 13; });
    }
    this.TN("0 token · hooks locaux", x0 + 10, OY + 286, "#475569", 13);
  }
}
