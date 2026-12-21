// Burrow winter night: pixel stars, shooting stars, Santa's sleigh now and then, and a snowstorm,
// drawn on a transparent, click-through pane laid exactly over the window of the app in front.
// Flakes fall with gusts of wind, settle on the top edge of the window's visible boxes ("ledges"
// read by the native helper through macOS Accessibility), and the mouse cursor blows them away.
// The native side calls window.snow.geometry(...), .cursor(...), .scrolled() and .clear().
const cv = document.getElementById("c"), X = cv.getContext("2d");
const dpr = window.devicePixelRatio || 1;
let W = innerWidth, H = innerHeight;
const COL = 3;                         // settled snow is kept in 3 px columns
const MAX_DEPTH = 12;                  // px of snow a ledge can hold in its middle
const flakes = [];
const puffs = [];                      // powder bursts: when snow lands, is swept or falls off
let ledges = [];                       // { x, y, w, depth: Float32Array, bottom }
const cursor = { x: -999, y: -999, vx: 0, vy: 0, at: 0 };
let wind = 0, windTarget = 0, last = performance.now();

function resize(w, h) {
  W = w; H = h;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  cv.style.width = W + "px"; cv.style.height = H + "px";
  X.setTransform(dpr, 0, 0, dpr, 0, 0);
  X.imageSmoothingEnabled = false;
  if (typeof makeStars === "function") makeStars();
}
resize(W, H);
addEventListener("resize", () => resize(innerWidth, innerHeight));

const density = () => Math.min(700, Math.round((W * H) / 2600));
function spawn(top = false) {
  const r = Math.random();
  return { x: Math.random() * (W + 200) - 100, y: top ? -10 - Math.random() * 40 : Math.random() * H,
    r: r < 0.62 ? 1.2 + Math.random() * 0.8 : r < 0.93 ? 2 + Math.random() : 3 + Math.random() * 1.5,
    vy: 22 + Math.random() * 38, sway: Math.random() * 6.28, sw: 0.6 + Math.random() * 1.4, vx: 0, a: 0.6 + Math.random() * 0.4 };
}
for (let i = 0; i < density(); i++) flakes.push(spawn(false));

/** How deep snow can get at column i: full in the middle, rounded off towards both ends. */
function cap(l, i) {
  const n = l.depth.length, edge = Math.min(i, n - 1 - i);
  return Math.min(l.room ?? MAX_DEPTH, 1.5 + edge * 1.6);
}

/**
 * New ledges from the native side: [[x, y, w], …] in page pixels. A box that is still there (even
 * a pixel or two off) keeps its snow; one that moved or vanished drops it as a small avalanche.
 */
function setLedges(list) {
  const old = [...ledges];
  const next = [];
  for (const [x, y, w] of list) {
    if (!(w > 30) || y < 4 || y > H) continue;
    const k = old.findIndex((l) => Math.abs(l.y - y) < 3 && Math.abs(l.x - x) < 4 && Math.abs(l.w - w) < 8);
    if (k >= 0) {
      const prev = old.splice(k, 1)[0];
      if (prev.x !== x || prev.w !== w) {      // same box, slightly resized: resample its snow
        const d = new Float32Array(Math.ceil(w / COL));
        for (let i = 0; i < d.length; i++) d[i] = prev.depth[Math.min(prev.depth.length - 1, Math.round(((x - prev.x) + i * COL) / COL))] || 0;
        prev.depth = d; prev.x = x; prev.w = w;
      }
      prev.y = y;
      next.push(prev);
      continue;
    }
    next.push({ x, y, w, depth: new Float32Array(Math.ceil(w / COL)), bottom: false });
  }
  for (const l of old) shake(l, 1);
  // Tightly stacked boxes (a list of conversations in the sidebar) only hold a thin layer, so the
  // snow never hides the line of text sitting just above it.
  for (const l of next) {
    let gap = Infinity;
    for (const o of next) if (o !== l && o.y < l.y && o.x < l.x + l.w && o.x + o.w > l.x) gap = Math.min(gap, l.y - o.y);
    l.room = Math.max(3, Math.min(MAX_DEPTH, gap * 0.22));
  }
  ledges = next;
}

/** Snow falls off a ledge: clumps that keep falling, and a puff of powder. */
function shake(l, share) {
  for (let i = 0; i < l.depth.length; i++) {
    const d = l.depth[i];
    if (d < 1) continue;
    const n = Math.min(2, Math.ceil(d * share / 4));
    for (let k = 0; k < n; k++) {
      const f = spawn(false);
      f.x = l.x + i * COL + Math.random() * COL; f.y = l.y - d * Math.random(); f.vy = 30 + Math.random() * 40; f.vx = (Math.random() - 0.5) * 30;
      f.r = 2 + Math.random() * 1.5;
      if (flakes.length < 1100) flakes.push(f);
    }
    if (Math.random() < 0.25) puff(l.x + i * COL, l.y - d, 2, 0, 20);
    l.depth[i] = d * (1 - share);
  }
}

function puff(x, y, n, vx, vy) {
  for (let k = 0; k < n && puffs.length < 600; k++)
    puffs.push({ x, y, vx: vx + (Math.random() - 0.5) * 70, vy: vy - Math.random() * 50, life: 0.35 + Math.random() * 0.35 });
}

/** Where a flake moving down lands, if it crosses a ledge's snow surface. */
function landOn(f, y0, y1) {
  for (const l of ledges) {
    if (f.x < l.x || f.x >= l.x + l.w) continue;
    const i = Math.floor((f.x - l.x) / COL), top = l.y - l.depth[i];
    if (y0 <= top && y1 >= top) return { l, i };
  }
  return null;
}

/** A flake lands: it adds to the pile, or slides off when the pile is full there. */
function settle(l, i, f) {
  const room = cap(l, i) - l.depth[i];
  if (room <= 0.3) {
    // full here: it rolls to the lower side, or off the end of the box
    const j = i > 0 && (i === l.depth.length - 1 || l.depth[i - 1] < l.depth[i + 1]) ? i - 1 : i + 1;
    if (j >= 0 && j < l.depth.length && cap(l, j) - l.depth[j] > 0.3) { l.depth[j] += Math.min(f.r * 0.8, cap(l, j) - l.depth[j]); return true; }
    return false;
  }
  // the flake spreads a little over its neighbours, so a fresh layer is even, not dotted
  l.depth[i] += Math.min(room, f.r * 0.6);
  for (const j of [i - 1, i + 1]) if (j >= 0 && j < l.depth.length) l.depth[j] = Math.min(cap(l, j), l.depth[j] + f.r * 0.3);
  if (f.r >= 3 && Math.random() < 0.5) puff(f.x, l.y - l.depth[i], 2, 0, 0);
  return true;
}

/** Piles relax a little every frame, so they look soft and rounded instead of jagged. */
function relax(l, dt) {
  const d = l.depth, k = Math.min(0.5, dt * 6);
  for (let i = 1; i < d.length; i++) {
    const diff = d[i] - d[i - 1];
    if (Math.abs(diff) > 0.8) { const m = diff * k * 0.5; d[i] -= m; d[i - 1] += m; }
  }
  for (let i = 0; i < d.length; i++) { const c = cap(l, i); if (d[i] > c) d[i] = c; }
}

function step(dt, t) {
  if (Math.random() < dt * 0.15) windTarget = (Math.random() - 0.45) * 80;
  wind += (windTarget - wind) * Math.min(1, dt * 0.6);
  const cvx = cursor.vx, cvy = cursor.vy, fresh = t - cursor.at < 120, speed = fresh ? Math.hypot(cvx, cvy) : 0;
  for (let n = flakes.length - 1; n >= 0; n--) {
    const f = flakes[n];
    f.sway += dt * f.sw;
    // The cursor parts the falling snow, and throws it along when it moves fast.
    const dx = f.x - cursor.x, dy = f.y - cursor.y, d2 = dx * dx + dy * dy, R = 70 + Math.min(60, speed * 0.05);
    if (d2 < R * R) {
      const d = Math.sqrt(d2) || 1, push = (1 - d / R) * (220 + speed * 0.7);
      f.vx += (dx / d) * push * dt * 4 + (fresh ? cvx * dt * 1.2 : 0);
      f.vy += (dy / d) * push * dt * 2 + (fresh ? cvy * dt * 1.2 : 0);
    }
    f.vx += (wind - f.vx) * dt * 0.8;
    f.vy += ((22 + f.r * 12) - f.vy) * dt * 0.6;
    const y0 = f.y;
    f.x += (f.vx + Math.sin(f.sway) * 14) * dt;
    f.y += f.vy * dt;
    const hit = f.vy > 0 ? landOn(f, y0, f.y) : null;
    if (hit && settle(hit.l, hit.i, f)) { flakes[n] = spawn(true); continue; }
    if (f.y > H + 10 || f.x < -120 || f.x > W + 120 || f.y < -120) flakes[n] = spawn(true);
  }
  while (flakes.length < density()) flakes.push(spawn(true));
  if (flakes.length > density() + 200) flakes.length = density() + 200;
  // The cursor sweeps settled snow off: it flies up in clumps and a cloud of powder.
  if (fresh && speed > 30) {
    for (const l of ledges) {
      if (cursor.y < l.y - MAX_DEPTH - 16 || cursor.y > l.y + 10 || cursor.x < l.x - 22 || cursor.x > l.x + l.w + 22) continue;
      const i0 = Math.max(0, Math.floor((cursor.x - 20 - l.x) / COL)), i1 = Math.min(l.depth.length - 1, Math.floor((cursor.x + 20 - l.x) / COL));
      for (let i = i0; i <= i1; i++) {
        const d = l.depth[i];
        if (d < 0.6) continue;
        const take = d * 0.75, n = Math.min(3, Math.ceil(take / 3));
        for (let k = 0; k < n; k++) {
          const f = spawn(false);
          f.x = l.x + i * COL; f.y = l.y - d; f.vx = cvx * 0.5 + (Math.random() - 0.5) * 90; f.vy = -60 - Math.random() * 90 + cvy * 0.3; f.r = 1.6 + Math.random() * 1.8;
          if (flakes.length < 1100) flakes.push(f);
        }
        puff(l.x + i * COL, l.y - d, 2, cvx * 0.3, -30);
        l.depth[i] = d - take;
      }
    }
  }
  for (const l of ledges) relax(l, dt);
}

// ── Night sky: twinkling pixel stars and shooting stars ─────────────────────────────────────
var stars = [];
function makeStars() {
  stars = [];
  const n = Math.round((W * H) / 6500);
  for (let i = 0; i < n; i++) {
    const big = Math.random() < 0.06;
    stars.push({ x: Math.round(Math.random() * W), y: Math.round(Math.random() * H), s: big ? 1 : Math.random() < 0.3 ? 2 : 1,
      big, ph: Math.random() * 6.28, sp: 0.6 + Math.random() * 1.8, a: 0.35 + Math.random() * 0.5 });
  }
}
const shooting = [];
let nextShooting = 2 + Math.random() * 3, nextShower = 90 + Math.random() * 90, shower = 0;
function launchStar() {
  const fromLeft = Math.random() < 0.3, speed = 480 + Math.random() * 420, ang = (18 + Math.random() * 22) * Math.PI / 180;
  shooting.push({ x: fromLeft ? W * Math.random() * 0.5 : W * (0.35 + Math.random() * 0.65), y: H * Math.random() * 0.45,
    vx: (fromLeft ? 1 : -1) * speed * Math.cos(ang), vy: speed * Math.sin(ang), life: 0.7 + Math.random() * 0.7, max: 0, len: 18 + Math.random() * 16,
    c: Math.random() < 0.2 ? "#ffe9a8" : Math.random() < 0.25 ? "#bfe3ff" : "#ffffff" });
  shooting[shooting.length - 1].max = shooting[shooting.length - 1].life;
}
function drawStars(dt, t) {
  for (const st of stars) {
    const tw = 0.55 + 0.45 * Math.sin(st.ph + t * 0.001 * st.sp);
    X.globalAlpha = st.a * tw;
    X.fillStyle = st.big ? "#fff3c4" : "#ffffff";
    if (st.big) {   // little 4-point pixel sparkle
      X.fillRect(st.x - 1, st.y - 1, 2, 2);
      X.globalAlpha *= 0.6;
      X.fillRect(st.x - 1, st.y - 4, 2, 2); X.fillRect(st.x - 1, st.y + 2, 2, 2);
      X.fillRect(st.x - 4, st.y - 1, 2, 2); X.fillRect(st.x + 2, st.y - 1, 2, 2);
    } else X.fillRect(st.x, st.y, st.s, st.s);
  }
  X.globalAlpha = 1;
  // A shooting star every few seconds, sometimes two at once, and now and then a meteor shower.
  nextShooting -= dt; nextShower -= dt;
  if (nextShower <= 0) { shower = 7; nextShower = 150 + Math.random() * 120; }
  if (shower > 0) { shower -= dt; if (Math.random() < dt * 4) launchStar(); }
  if (nextShooting <= 0) {
    launchStar(); if (Math.random() < 0.25) launchStar();
    nextShooting = 4 + Math.random() * 7;
  }
  for (let n = shooting.length - 1; n >= 0; n--) {
    const s = shooting[n];
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
    if (s.life <= 0) { shooting.splice(n, 1); continue; }
    const fade = Math.min(1, s.life / 0.3, (s.max - s.life) / 0.12 + 0.2), sp = Math.hypot(s.vx, s.vy), ux = s.vx / sp, uy = s.vy / sp;
    for (let k = 0; k < s.len; k++) {
      X.globalAlpha = fade * (1 - k / s.len) * 0.9;
      X.fillStyle = k < 3 ? "#ffffff" : s.c;
      const sz = k < 2 ? 3 : 2;
      X.fillRect(Math.round(s.x - ux * k * 3.2), Math.round(s.y - uy * k * 3.2), sz, sz);
    }
    X.globalAlpha = fade * (0.5 + 0.5 * Math.sin(t * 0.05));   // glint on the head
    X.fillStyle = "#ffffff";
    X.fillRect(Math.round(s.x) - 3, Math.round(s.y), 7, 1); X.fillRect(Math.round(s.x), Math.round(s.y) - 3, 1, 7);
    X.globalAlpha = 1;
  }
}

// ── Santa's sleigh: a pixel-art sprite that crosses the sky now and then ──────────────────────
const PAL = { a: "#d9b47a", H: "#8a5a32", B: "#8a5a32", e: "#1a1010", n: "#3a2618", r: "#ff3b30", t: "#f2e6cc", L: "#5a3a20",
  R: "#d62828", W: "#ffffff", S: "#f2c9a0", K: "#1a1010", G: "#7a4e2a", D: "#b3202a", Y: "#f2c14e", g: "#2f8f4e" };
const DEER_BODY = [
  "..a.a.........",
  "...aa.........",
  "..HHH.........",
  "nHeHH.........",
  "..HHHH........",
  "...HHBBBBBBB..",
  "...BBBBBBBBBBt",
  "....BBBBBBBB..",
];
const DEER_LEGS = [["....L.L...L.L.", "...L..L..L..L."], ["....L.L...L.L.", "....L..L..L..L"]];
const SLEIGH = [
  "........W.............",
  ".......RRR............",
  "......RRRRR...........",
  ".....WWWWWWW..........",
  ".....SeSSSS...........",
  "....WWSSSWW....gGgG...",
  ".....WWWWW....GGGGGG..",
  "...RRRRRRRRR.GGGGGGGG.",
  "YYDDDDDDDDDDDDDDDDDDDY",
  ".YDDDDDDDDDDDDDDDDDDD.",
  "..YDDDDDDDDDDDDDDDDD..",
  "...YYYYYYYYYYYYYYYY...",
  "....Y..........Y......",
  "YYYYYYYYYYYYYYYYYYYYY.",
];
function sprite(rows, P, recolor = {}) {
  const c = document.createElement("canvas");
  c.width = rows[0].length * P; c.height = rows.length * P;
  const g = c.getContext("2d");
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === ".") return;
    g.fillStyle = recolor[ch] || PAL[ch]; g.fillRect(x * P, y * P, P, P);
  }));
  return c;
}
const SP = 3;
const deer = [0, 1].map((f) => sprite([...DEER_BODY, ...DEER_LEGS[f]], SP));
const rudolph = [0, 1].map((f) => sprite([...DEER_BODY, ...DEER_LEGS[f]], SP, { n: PAL.r }));
const sleigh = sprite(SLEIGH, SP);
let santa = null, nextSanta = (window.__santaIn ?? 6);            // first visit a few seconds after the pane appears
const sparkles = [];
function drawSanta(dt, t) {
  nextSanta -= dt;
  if (!santa && nextSanta <= 0) {
    santa = { x: W + 30, base: 30 + H * Math.random() * 0.1, v: 95 + Math.random() * 30, ph: Math.random() * 6 };
    nextSanta = 70 + Math.random() * 80;   // then roughly every one to two and a half minutes
  }
  if (!santa) return;
  const s = santa;
  s.x -= s.v * dt;
  const leg = Math.floor(t / 160) % 2, deerW = deer[0].width + 6;
  const yAt = (x) => s.base + Math.sin((x + s.ph * 100) / 140) * 16;
  // reindeer in single file ahead of the sleigh, Rudolph leading with his red nose
  const sleighX = s.x + 4 * deerW + 10, sleighY = yAt(sleighX) - 6;
  X.strokeStyle = "rgba(242,193,78,0.8)"; X.lineWidth = 1;
  X.beginPath(); X.moveTo(s.x + 14, yAt(s.x) + 14);
  for (let i = 1; i <= 4; i++) X.lineTo(s.x + i * deerW + 12, yAt(s.x + i * deerW) + 16);
  X.lineTo(sleighX + 4, sleighY + 26); X.stroke();
  for (let i = 0; i < 4; i++) {
    const dx = s.x + i * deerW, img = (i === 0 ? rudolph : deer)[(leg + i) % 2];
    X.drawImage(img, Math.round(dx), Math.round(yAt(dx)));
  }
  // Rudolph's nose glows
  const nx = s.x + SP / 2, ny = yAt(s.x) + 3.5 * SP, glow = X.createRadialGradient(nx, ny, 0, nx, ny, 9);
  glow.addColorStop(0, "rgba(255,80,70,0.75)"); glow.addColorStop(1, "rgba(255,80,70,0)");
  X.globalAlpha = 0.6 + 0.4 * Math.sin(t * 0.008); X.fillStyle = glow;
  X.fillRect(nx - 9, ny - 9, 18, 18); X.globalAlpha = 1;
  X.drawImage(sleigh, Math.round(sleighX), Math.round(sleighY));
  // golden sparkles trail behind the sleigh
  if (Math.random() < dt * 40) sparkles.push({ x: sleighX + sleigh.width - 4, y: sleighY + 30 + Math.random() * 10, vx: 20 + Math.random() * 30, vy: 10 + Math.random() * 25, life: 1 + Math.random() * 0.8 });
  if (s.x + 4 * deerW + sleigh.width + 20 < 0) santa = null;
}
function drawSparkles(dt) {
  for (let i = sparkles.length - 1; i >= 0; i--) {
    const p = sparkles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life <= 0) { sparkles.splice(i, 1); continue; }
    X.globalAlpha = Math.min(1, p.life);
    X.fillStyle = p.life > 1 ? "#fff6c8" : "#f2c14e";
    X.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
  }
  X.globalAlpha = 1;
}

// ── Pixel snowflakes, same chunky style as Hopper ───────────────────────────────────────────
const FLAKE_BIG = ["x.x.x", ".xxx.", "xx.xx", ".xxx.", "x.x.x"];
const flakeImg = { big: sprite(FLAKE_BIG, 2, { x: "#ffffff" }), plus: sprite([".x.", "xxx", ".x."], 2, { x: "#ffffff" }) };
PAL.x = "#ffffff";

const R = (x, y, w, h, c) => { X.fillStyle = c; X.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h)); };

// ── City skyline along the bottom of the window (Paris, New York, Tokyo) ───────────────────────
// ?scene=auto changes city every day; drawn as dark pixel silhouettes with warm lit windows,
// low enough not to hide what you are working on.
const SCENE = (() => {
  const q = new URLSearchParams(location.search).get("scene") || "auto";
  if (q !== "auto") return q;
  const day = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 1)) / 86400000);
  return ["paris", "newyork", "tokyo"][day % 3];
})();
function skyline(t) {
  if (!["paris", "newyork", "tokyo"].includes(SCENE)) return;
  const u = Math.max(3, Math.round(H / 260)), base = H, top = Math.min(120, H * 0.15);
  let seed = SCENE.length * 977; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // never in front of the boxes near the bottom (the message bar, an editor's panel): the city
  // only fills the free space beside them
  const blocked = ledges.filter((l) => l.y > H * 0.55 && l.w < W * 0.97).map((l) => [l.x - 10, l.x + l.w + 10]);
  const free = (a, b) => !blocked.some(([p, q]) => a < q && b > p);
  let gaps = [], g0 = 0;
  for (const [p, q] of [...blocked].sort((a, b) => a[0] - b[0])) { if (p > g0) gaps.push([g0, p]); g0 = Math.max(g0, q); }
  if (g0 < W) gaps.push([g0, W]);
  gaps = gaps.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
  X.globalAlpha = 0.85;
  // rows of buildings
  for (let x = 0; x < W;) {
    const w = (8 + Math.floor(rnd() * 14)) * u, h = (0.25 + rnd() * 0.55) * top;
    if (!free(x, x + w)) { x += w; continue; }
    R(x, base - h, w - u, h, SCENE === "tokyo" ? "#0b1226" : "#0a0f22");
    for (let wy = base - h + 2 * u; wy < base - 2 * u; wy += 3 * u) for (let wx = x + u; wx < x + w - 2 * u; wx += 3 * u) {
      const on = rnd() < 0.32, tw = Math.sin(t / 900 + wx * 0.7 + wy) > -0.8;
      if (on && tw) R(wx, wy, u, u, SCENE === "tokyo" && rnd() < 0.3 ? "#f472b6" : "#fcd34d");
    }
    x += w;
  }
  // the landmark stands in the widest free gap, scaled to fit it
  const gap = gaps[0] ?? [0, W], gw = gap[1] - gap[0];
  if (gw < 60) { X.globalAlpha = 1; return; }
  const cx = Math.round(gap[0] + gw * 0.55), room = Math.min(1, gw / 260);
  if (SCENE === "paris") {
    // the Eiffel Tower, sparkling on and off
    const h = Math.min(H * 0.3, 240) * room, w = h * 0.42, x0 = cx - w / 2, y0 = base - h;
    for (let y = 0; y < h; y += u) {
      const q = y / h, half = (w / 2) * Math.pow(q, 1.6) + u;
      R(cx - half, y0 + y, u, u, "#1c2340"); R(cx + half - u, y0 + y, u, u, "#1c2340");
      if (Math.abs(q - 0.42) < 0.02 || Math.abs(q - 0.7) < 0.02) R(cx - half, y0 + y, half * 2, u, "#1c2340");
      if (q > 0.72) R(cx - half + 2 * u, y0 + y, half * 2 - 4 * u, u, (y / u) % 2 ? "#1c2340" : "#0a0f22");
    }
    R(cx - u / 2, y0 - 6 * u, u, 6 * u, "#1c2340");
    if ((t / 3000 | 0) % 3 === 0) for (let k = 0; k < 40; k++) { if (Math.random() < 0.5) continue; const q = Math.random(), half = (w / 2) * Math.pow(q, 1.6); R(cx + (Math.random() * 2 - 1) * half, y0 + q * h, u, u, "#fff7cc"); }
    void x0;
  } else if (SCENE === "newyork") {
    // the Empire State Building, its top lit red and green for Christmas
    const h = Math.min(H * 0.3, 250) * room, y0 = base - h;
    const tiers = [[0.0, 2], [0.06, 4], [0.14, 8], [0.3, 14], [0.55, 22]];
    tiers.forEach(([q, half], i) => { const yy = y0 + q * h, nx = tiers[i + 1] ? tiers[i + 1][0] : 1; R(cx - half * u, yy, half * 2 * u, (nx - q) * h, "#141a33"); });
    R(cx - u / 2, y0 - 10 * u, u, 10 * u, "#141a33");
    R(cx - 4 * u, y0 + 0.06 * h, 8 * u, 2 * u, (t / 1200 | 0) % 2 ? "#ef4444" : "#22c55e");
    R(cx - 8 * u, y0 + 0.14 * h, 16 * u, 2 * u, (t / 1200 | 0) % 2 ? "#22c55e" : "#ef4444");
  } else if (SCENE === "tokyo") {
    // Mount Fuji far away, and Tokyo Tower in red and white
    const fh = Math.min(H * 0.16, 130) * room, fx = Math.round(gap[0] + Math.min(gw * 0.25, fh * 1.6));
    for (let y = 0; y < fh; y += u) { const half = (y / fh) * fh * 1.6; if (!free(fx - half, fx + half)) continue; R(fx - half, base - fh + y, half * 2, u, y < fh * 0.25 ? "#e2e8f0" : "#1b2340"); }
    const h = Math.min(H * 0.28, 230) * room, y0 = base - h;
    for (let y = 0; y < h; y += u) {
      const q = y / h, half = (h * 0.2) * Math.pow(q, 1.3) + u, band = Math.floor(q * 8) % 2 ? "#dc2626" : "#f1f5f9";
      R(cx - half, y0 + y, u, u, band); R(cx + half - u, y0 + y, u, u, band);
      if (Math.abs(q - 0.5) < 0.02 || Math.abs(q - 0.75) < 0.02) R(cx - half, y0 + y, half * 2, 2 * u, "#f1f5f9");
    }
    R(cx - u / 2, y0 - 8 * u, u, 8 * u, "#f1f5f9");
  }
  X.globalAlpha = 1;
}

function draw(dt, t) {
  X.clearRect(0, 0, W, H);
  drawStars(dt, t);
  skyline(t);
  drawSanta(dt, t);
  drawSparkles(dt);
  // settled snow: soft rounded piles in chunky pixels, bright top, cool shade underneath, glints
  for (const l of ledges) {
    for (let i = 0; i < l.depth.length; i++) {
      const d = Math.round(l.depth[i]);
      if (d < 1) continue;
      const x = Math.round(l.x + i * COL);
      X.fillStyle = "#dbe6fb"; X.fillRect(x, l.y - d, COL, d);
      X.fillStyle = "#ffffff"; X.fillRect(x, l.y - d, COL, Math.min(2, d));
      if (d >= 5) { X.fillStyle = "#b7c8ec"; X.fillRect(x, l.y - Math.ceil(d * 0.3), COL, Math.ceil(d * 0.3)); }
      if (d >= 4 && ((i * 7919 + (t / 600 | 0)) % 97) === 0) { X.fillStyle = "#fff8d0"; X.fillRect(x + 1, l.y - d - 1, 1, 1); X.fillRect(x, l.y - d, 3, 1); }
    }
  }
  // powder puffs
  for (let n = puffs.length - 1; n >= 0; n--) {
    const p = puffs[n];
    p.vy += 120 * dt; p.vx *= 1 - dt * 3; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life <= 0) { puffs.splice(n, 1); continue; }
    X.globalAlpha = Math.min(1, p.life * 2.5) * 0.8; X.fillStyle = "#ffffff";
    X.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
  // falling flakes: 2 px squares, little crosses and a few big pixel crystals
  for (const f of flakes) {
    X.globalAlpha = f.a;
    const x = Math.round(f.x), y = Math.round(f.y);
    if (f.r >= 3) X.drawImage(flakeImg.big, x - 5, y - 5);
    else if (f.r >= 2) X.drawImage(flakeImg.plus, x - 3, y - 3);
    else { X.fillStyle = "#ffffff"; X.fillRect(x, y, 2, 2); }
  }
  X.globalAlpha = 1;
}

function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  step(dt, t); draw(dt, t);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.snow = {
  geometry(g) { if (g.w && g.h && (Math.abs(g.w - W) > 0.5 || Math.abs(g.h - H) > 0.5)) resize(g.w, g.h); setLedges([...(g.ledges || []), [0, H - 1, W]]); },
  /** The page scrolled under the snow: every box's snow slides off at once (not the window's bottom). */
  scrolled() { for (const l of ledges) if (l.y < H - 2) shake(l, 1); ledges = ledges.filter((l) => l.y >= H - 2); },
  cursor(x, y) {
    const t = performance.now(), dt = Math.max(16, t - cursor.at) / 1000;
    if (cursor.x > -900) { cursor.vx = (x - cursor.x) / dt; cursor.vy = (y - cursor.y) / dt; }
    cursor.x = x; cursor.y = y; cursor.at = t;
  },
  clear() { ledges = []; puffs.length = 0; setLedges([[0, H - 1, W]]); },
};
makeStars();
// Until the native side sends sections, snow piles up on the window's bottom edge.
setLedges([[0, H - 1, W]]);
