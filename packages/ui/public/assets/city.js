// Burrow night cities: Paris, New York and Tokyo with their real landmarks, drawn in Hopper's chunky
// pixel style and filling the whole window behind your work. renderCity() paints the still picture
// once per window size; animCity() adds what moves (beacons, sparkles, torch, cars, neon).
// Heights are fractions of `sky`, the height the city may use (most of the window, or a low band).

const WIN = ["#fcd34d", "#fde68a", "#fbbf24", "#fff3c4"];

export function renderCity(B, W, H, scene, sky) {
  const u = Math.max(2, Math.round(Math.min(W, H * 1.7) / 400));
  const S = sky, base = H;
  let seed = 1 + scene.length * 7919;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const P = (x, y, w, h, c) => { B.fillStyle = c; B.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); };
  const sn = (v) => Math.round(v / u) * u;
  const info = { u, scene, twinkle: [], sparkle: [], lights: [], cars: null, water: null, beacon: null, crown: null, torch: null, skytree: null, neon: [] };

  // ── sky: dark at the top (the app shows through), a deep glow down at the horizon ──
  const glow = { paris: "rgba(70,40,90,", newyork: "rgba(40,50,110,", tokyo: "rgba(110,30,90," }[scene];
  const g = B.createLinearGradient(0, H - S * 1.05, 0, H);
  g.addColorStop(0, "rgba(6,9,30,0)"); g.addColorStop(0.45, "rgba(8,12,38,0.55)"); g.addColorStop(1, glow + "0.9)");
  B.fillStyle = g; B.fillRect(0, H - S * 1.05, W, S * 1.05);

  // ── moon ──
  const moon = (mx, my, r) => {
    for (let y = -r; y <= r; y += u) for (let x = -r; x <= r; x += u) {
      const d = Math.hypot(x, y);
      if (d <= r) P(mx + x, my + y, u, u, d > r - u * 1.2 ? "#f6e7b0" : "#fff6d6");
    }
    P(mx - r * 0.35, my - r * 0.2, u * 2, u * 2, "#eedc9e"); P(mx + r * 0.25, my + r * 0.3, u * 3, u * 2, "#eedc9e"); P(mx + r * 0.1, my - r * 0.5, u, u, "#eedc9e");
  };

  // ── lit windows on a block ──
  const windows = (x, y, w, h, opts = {}) => {
    const sx = opts.sx ?? 3 * u, sy = opts.sy ?? 3 * u, wh = opts.wh ?? u, p = opts.p ?? 0.35;
    for (let wy = y + 2 * u; wy < y + h - 2 * u; wy += sy) for (let wx = x + u; wx < x + w - u * 1.5; wx += sx) {
      if (rnd() < p) {
        const c = opts.color ?? WIN[(rnd() * WIN.length) | 0];
        P(wx, wy, u, wh, c);
        if (rnd() < 0.05) info.twinkle.push([wx, wy, u, wh, c]);
      } else if (opts.dark) P(wx, wy, u, wh, opts.dark);
    }
  };

  // ── a row of ordinary buildings across [x0, x1] ──
  const fillers = (x0, x1, lo, hi, style) => {
    for (let x = x0; x < x1;) {
      const w = sn((style === "paris" ? 14 : 8) * u + rnd() * 12 * u), h = sn(S * (lo + rnd() * (hi - lo)));
      const y = base - h;
      if (style === "paris") {
        // Haussmann block: pale stone in the night, balconies, a zinc mansard roof with lit dormers
        P(x, y, w, h, "#1d2446"); P(x, y, u, h, "#161c38");
        P(x - u, y, w + 2 * u, u, "#2f3866");
        windows(x + u, y + 4 * u, w - 2 * u, h - 4 * u, { sx: 3 * u, sy: 4 * u, wh: 2 * u, p: 0.45, dark: "#141a33" });
        for (const k of [0.3, 0.75]) P(x, y + 4 * u + (h - 4 * u) * k, w, u, "#323c6e");
        for (let r = 0; r < 4; r++) P(x + r * u, y - (r + 1) * u, w - 2 * r * u, u, "#283058");
        for (let d = x + 2 * u; d < x + w - 3 * u; d += 4 * u) if (rnd() < 0.5) P(d, y - 3 * u, u, 2 * u, WIN[1]);
        for (let c = x + 2 * u; c < x + w - 2 * u; c += 7 * u) P(c, y - 6 * u, 2 * u, 3 * u, "#3a2a2a");
      } else if (style === "newyork") {
        P(x, y, w, h, rnd() < 0.5 ? "#141a36" : "#182040");
        windows(x, y, w, h, { p: 0.38 });
        if (w > 10 * u && rnd() < 0.45) {               // a setback crown
          const w2 = sn(w * 0.6), h2 = sn(h * 0.12);
          P(x + (w - w2) / 2, y - h2, w2, h2, "#141a36"); windows(x + (w - w2) / 2, y - h2, w2, h2, { p: 0.4 });
        } else if (rnd() < 0.5) {                        // a wooden water tower on legs
          const wx = x + w * 0.3;
          P(wx, y - 5 * u, 4 * u, 3 * u, "#3b2a20"); P(wx - u / 2, y - 6 * u, 5 * u, u, "#2a1e17"); P(wx, y - 2 * u, u, 2 * u, "#2a1e17"); P(wx + 3 * u, y - 2 * u, u, 2 * u, "#2a1e17");
        }
      } else {
        P(x, y, w, h, rnd() < 0.5 ? "#141331" : "#1a1838");
        windows(x, y, w, h, { p: 0.3, color: rnd() < 0.4 ? "#e0f2fe" : undefined });
        if (rnd() < 0.55) {                              // a vertical neon sign
          const nx = x + (rnd() < 0.5 ? u : w - 3 * u), ny = y + 3 * u, nh = sn(Math.min(h * 0.5, 14 * u));
          const c = ["#f472b6", "#22d3ee", "#facc15", "#a78bfa", "#fb7185"][(rnd() * 5) | 0];
          P(nx, ny, 2 * u, nh, c);
          for (let k = ny + u; k < ny + nh - u; k += 2 * u) P(nx + (rnd() < 0.5 ? 0 : u), k, u, u, "#1a1838");
          info.neon.push([nx, ny, 2 * u, nh, c]);
        }
        if (rnd() < 0.3) { const c = rnd() < 0.5 ? "#22d3ee" : "#f472b6"; P(x, y + 2 * u, w, u, c); info.neon.push([x, y + 2 * u, w, u, c]); }
      }
      x += w + (rnd() < 0.3 ? u : 0);
    }
  };

  // ── a lattice tower (Eiffel Tower, Tokyo Tower): half-width profile q=0 top … 1 base ──
  const latticeTower = (cx, h, opts) => {
    const top = base - h, pts = [];
    for (let y = 0; y < h; y += u) {
      const q = y / h, half = Math.max(u, opts.half(q)), yy = top + y;
      const col = opts.color(q, y);
      const inner = q > opts.archFrom ? (half - Math.max(2 * u, half * 0.32)) * Math.sqrt((q - opts.archFrom) / (1 - opts.archFrom)) : 0;
      for (let x = -half; x < half; x += u) {
        const edge = x < -half + 2 * u || x >= half - 2 * u, ax = Math.abs(x);
        if (!edge && ax < inner) continue;                                   // the arch between the legs
        const lat = ((Math.round(x / u) + Math.round(y / u)) % 4 === 0) || ((Math.round(x / u) - Math.round(y / u)) % 4 === 0);
        if (edge || half < 4 * u || lat) { P(cx + x, yy, u, u, edge ? col.edge : col.fill); pts.push([cx + x, yy]); }
      }
    }
    for (const [q, extra, c] of opts.decks) {
      const half = opts.half(q) + extra * u, yy = top + q * h;
      P(cx - half, yy - u, half * 2, 2 * u, c);
      for (let x = -half + u; x < half - u; x += 2 * u) P(cx + x, yy - 2 * u, u, u, WIN[0]);
    }
    P(cx - u / 2, top - h * opts.mast, u, h * opts.mast, opts.mastColor);
    return pts;
  };

  const L = (f) => sn(W * f);

  if (scene === "paris") {
    moon(L(0.69), base - S * 0.84, 9 * u);
    // Montmartre and the Sacré-Cœur, white and floodlit, far behind
    {
      const cx = L(0.33), hy = base - S * 0.2, hw = Math.max(W * 0.16, 60 * u);
      for (let y = 0; y < S * 0.2; y += u) { const half = hw * Math.sqrt(y / (S * 0.2)) + 8 * u; P(cx - half, hy + y, half * 2, u, "#141a36"); }
      const h = S * 0.3, w = h * 0.9, by = hy - h * 0.3;
      P(cx - w / 2, by, w, h * 0.3 + u, "#c9cde0"); P(cx - w / 2, by, w, u, "#e9ebf5");
      for (let k = -2; k <= 2; k++) P(cx + k * w * 0.18 - u, by + h * 0.12, 2 * u, h * 0.14, "#8d93b3");
      const dome = (dx, dy, r, hh) => {
        for (let y = 0; y < hh; y += u) { const half = r * Math.sqrt(1 - Math.pow(1 - y / hh, 2)); P(dx - half, dy - hh + y, half * 2, u, y < u * 2 ? "#ffffff" : "#e4e7f3"); }
        P(dx - u / 2, dy - hh - 3 * u, u, 3 * u, "#e4e7f3"); P(dx - u, dy - hh - 4 * u, 2 * u, u, "#fff6d6");
      };
      P(cx - h * 0.13, by - h * 0.16, h * 0.26, h * 0.16, "#d5d9ea");
      dome(cx, by - h * 0.16, h * 0.16, h * 0.28);
      dome(cx - w * 0.33, by, h * 0.08, h * 0.13); dome(cx + w * 0.33, by, h * 0.08, h * 0.13);
      P(cx + w * 0.42, by - h * 0.5, h * 0.08, h * 0.5, "#c9cde0"); dome(cx + w * 0.42 + h * 0.04, by - h * 0.5, h * 0.05, h * 0.08);
    }
    fillers(-2 * u, W + 2 * u, 0.1, 0.2, "paris");
    // Notre-Dame: two square towers, the rose window, the new spire behind
    {
      const cx = L(0.64), h = S * 0.34, tw = h * 0.24, gap = h * 0.36, top = base - h;
      P(cx + gap / 2, top + h * 0.35, h * 0.8, h * 0.65, "#7f7562");
      for (let y = 0; y < h * 0.12; y += u) { const half = h * 0.4 - y * 0.8; P(cx + gap / 2 + h * 0.4 - half, top + h * 0.35 - y, half * 2, u, "#4b4458"); }
      P(cx + gap / 2 + h * 0.4 - u / 2, top - h * 0.25, u, h * 0.62, "#8a8070"); P(cx + gap / 2 + h * 0.4 - 2 * u, top + h * 0.1, 4 * u, u * 2, "#8a8070");
      P(cx - gap / 2 - tw, top, tw, h, "#c7b892"); P(cx + gap / 2, top, tw, h, "#c7b892");
      P(cx - gap / 2, top + h * 0.15, gap, h * 0.85, "#b8a985");
      for (const tx of [cx - gap / 2 - tw, cx + gap / 2]) { P(tx + tw * 0.3, top + h * 0.12, u * 2, h * 0.22, "#2a2440"); P(tx + tw * 0.6, top + h * 0.12, u * 2, h * 0.22, "#2a2440"); P(tx - u, top, tw + 2 * u, u, "#e6dcc0"); }
      P(cx - gap / 2 - tw, top + h * 0.42, gap + tw * 2, u * 2, "#9c8e70");
      const ry = top + h * 0.6, rr = gap * 0.3;
      for (let y = -rr; y <= rr; y += u) for (let x = -rr; x <= rr; x += u) { const d = Math.hypot(x, y); if (d <= rr) P(cx + x, ry + y, u, u, d > rr - u * 1.5 ? "#6b5f48" : ((Math.atan2(y, x) * 4 / Math.PI) | 0) % 2 ? "#3b82f6" : "#f59e0b"); }
      for (const k of [-1, 0, 1]) { const px = cx + k * gap * 0.62; P(px - gap * 0.14, base - h * 0.2, gap * 0.28, h * 0.2, "#2a2440"); P(px - gap * 0.1, base - h * 0.24, gap * 0.2, u * 2, "#2a2440"); }
    }
    // the Arc de Triomphe, floodlit gold
    {
      const cx = L(0.1), h = S * 0.3, w = h * 0.92, top = base - h;
      P(cx - w / 2, top, w, h, "#d4b98a"); P(cx - w / 2, top, w, h * 0.16, "#bfa274"); P(cx - w / 2 - u, top + h * 0.16, w + 2 * u, u * 2, "#ead7ad");
      const aw = w * 0.36, ah = h * 0.62;
      for (let y = 0; y < ah; y += u) { const q = y / ah, half = q < 0.3 ? (aw / 2) * Math.sqrt(1 - Math.pow(1 - q / 0.3, 2)) : aw / 2; P(cx - half, base - ah + y, half * 2, u, "#141128"); }
      for (const s of [-1, 1]) { P(cx + s * w * 0.31 - w * 0.08, top + h * 0.3, w * 0.16, h * 0.22, "#b89b6a"); P(cx + s * w * 0.31 - w * 0.04, base - h * 0.34, w * 0.08, h * 0.34, "#141128"); }
      for (let x = cx - w / 2; x < cx + w / 2; x += 3 * u) P(x, top + h * 0.05, u, u * 2, "#8a7452");
      const fx = cx; info.lights.push([fx - u, top - 2 * u, 2 * u, 2 * u, "#fff3c4"]);
    }
    // the Eiffel Tower, golden lattice, beacon on top
    {
      const cx = L(0.84), h = Math.min(S * 0.86, W * 0.6), hb = h * 0.2;
      const pts = latticeTower(cx, h, {
        half: (q) => h * 0.2 * Math.pow(q, 2.3) + (q > 0.65 ? h * 0.02 * (q - 0.65) / 0.35 : 0),
        archFrom: 0.86,
        color: (q) => ({ edge: "#f0b04a", fill: q > 0.83 ? "#c78a2e" : "#d99b38" }),
        decks: [[0.84, 2, "#f6c661"], [0.66, 1, "#f6c661"], [0.17, 1, "#f6c661"]],
        mast: 0.07, mastColor: "#f0b04a",
      });
      info.sparkle = pts.filter((_, i) => i % 3 === 0);
      info.beacon = [cx, base - h * 1.07, hb];
    }
    // the Seine with its reflections along the bottom
    { const sh = Math.max(4 * u, sn(S * 0.045)); P(0, base - sh, W, sh, "#0b1230"); info.water = [0, base - sh, W, sh, ["#fcd34d", "#f6c661", "#fde68a"]]; }
  }

  if (scene === "newyork") {
    moon(L(0.4), base - S * 0.88, 8 * u);
    fillers(-2 * u, W + 2 * u, 0.12, 0.4, "newyork");
    // One World Trade Center: a tapering glass prism with a spire
    {
      const cx = L(0.67), h = S * 0.78, roof = h * 0.8, top = base - roof, bw = h * 0.13;
      P(cx - bw, base - h * 0.12, bw * 2, h * 0.12, "#22305a");
      for (let y = 0; y < roof - h * 0.12; y += u) {
        const q = y / (roof - h * 0.12), half = bw * (0.55 + 0.45 * q);
        P(cx - half, top + y, half, u, "#2c3f70"); P(cx, top + y, half, u, "#1d2a52");
        P(cx - half * (1 - q), top + y, u, u, "#7aa2e8"); P(cx + half * (1 - q) - u, top + y, u, u, "#4f6fb0");
        if ((y / u) % 4 === 0) for (let x = -half + u; x < half - u; x += 3 * u) if (rnd() < 0.25) P(cx + x, top + y, u, u, "#bfdbfe");
      }
      P(cx - bw * 0.55, top - u, bw * 1.1, u * 2, "#3b5592");
      P(cx - u / 2, base - h, u, h - roof, "#cbd5e1");
      info.lights.push([cx - u, base - h - u, 2 * u, 2 * u, "#ef4444", 1]);
    }
    // the Statue of Liberty on her star fort, torch up
    {
      const cx = L(0.07), h = S * 0.56, top = base - h, ph = h * 0.42, green = "#5fae9c", shade = "#3e8576";
      P(cx - h * 0.3, base - h * 0.08, h * 0.6, h * 0.08, "#4b4a5a"); P(cx - h * 0.22, base - h * 0.12, h * 0.44, h * 0.04, "#5b5a6c");
      P(cx - h * 0.11, base - ph, h * 0.22, ph - h * 0.12, "#a8987a"); P(cx - h * 0.13, base - ph, h * 0.26, u * 2, "#c8b894");
      P(cx - h * 0.07, base - ph + h * 0.08, h * 0.14, h * 0.05, "#8a7c62");
      const sb = base - ph, sh = h - ph - h * 0.05;
      for (let y = 0; y < sh * 0.78; y += u) { const q = y / (sh * 0.78), half = h * (0.03 + 0.035 * q); P(cx - half, sb - sh * 0.78 + y, half * 2, u, (y / u) % 5 === 0 ? shade : green); P(cx + half - u, sb - sh * 0.78 + y, u, u, shade); }
      const hy = sb - sh * 0.78;
      P(cx - h * 0.025, hy - h * 0.05, h * 0.05, h * 0.05, green);
      for (let k = -3; k <= 3; k++) { const a = -Math.PI / 2 + k * 0.32, r = h * 0.05; P(cx + Math.cos(a) * r, hy - h * 0.035 + Math.sin(a) * r, u, u, "#9fe0cf"); }
      for (let y = 0; y < h * 0.22; y += u) P(cx - h * 0.035 - y * 0.18, hy - y, u * 2, u, green);
      const tx = cx - h * 0.035 - h * 0.22 * 0.18, ty = hy - h * 0.22;
      P(tx - u, ty, u * 3, u * 2, "#d4a94a");
      info.torch = [tx, ty - 3 * u];
      P(cx + h * 0.03, hy + h * 0.06, h * 0.035, h * 0.07, "#4f9c8a");
    }
    // the Brooklyn Bridge: stone towers with Gothic arches, cables, cars
    {
      const x0 = L(0.17), x1 = L(0.6), len = x1 - x0, deck = base - Math.max(5 * u, S * 0.07), th = Math.min(S * 0.32, len * 0.33);
      const towers = [x0 + len * 0.22, x0 + len * 0.78], tw = Math.max(6 * u, len * 0.06), ttop = deck - th;
      P(x0 - 10 * u, deck, len + 20 * u, 2 * u, "#2b3050");
      const cab = (xa, ya, xb, yb, sag) => {
        for (let x = xa; x <= xb; x += u) { const q = (x - xa) / (xb - xa), y = ya + (yb - ya) * q + sag * 4 * q * (1 - q); P(x, y, u, u, "#d8dee9"); if ((Math.round(x / u)) % 3 === 0) P(x, y, 1, deck - y, "rgba(203,213,225,0.45)"); }
      };
      cab(towers[0], ttop + 2 * u, towers[1], ttop + 2 * u, th * 0.85);
      cab(x0 - 10 * u, deck - u, towers[0], ttop + 2 * u, th * 0.12);
      cab(towers[1], ttop + 2 * u, x1 + 10 * u, deck - u, th * 0.12);
      for (const t of towers) {
        P(t - tw / 2, ttop, tw, base - ttop, "#a89778"); P(t - tw / 2 - u, ttop, tw + 2 * u, 2 * u, "#c4b493");
        for (const s of [-1, 1]) {
          const ax = t + s * tw * 0.2, aw = tw * 0.16, ay = ttop + th * 0.25, ah = th * 0.45;
          for (let y = 0; y < ah; y += u) { const half = y < aw ? Math.max(u / 2, aw * (y / aw)) : aw; P(ax - half, ay + y, half * 2, u, "#1a1930"); }
        }
      }
      info.cars = [x0 - 10 * u, x1 + 10 * u, deck];
    }
    // the Empire State Building, its crown lit red and green for Christmas
    {
      const cx = L(0.8), h = Math.min(S * 0.9, W * 0.62), top = base - h, c = "#1a2246";
      const tiers = [[0.0, 0.17, 0.008], [0.17, 0.21, 0.025], [0.21, 0.26, 0.04], [0.26, 0.32, 0.055], [0.32, 0.86, 0.085], [0.86, 1, 0.13]];
      for (const [a, b, half] of tiers) { P(cx - h * half, top + a * h, h * half * 2, (b - a) * h + u, c); if (half > 0.03) windows(cx - h * half, top + a * h, h * half * 2, (b - a) * h, { sx: 2 * u, sy: 3 * u, p: 0.42 }); }
      for (let y = top + 0.32 * h; y < base; y += u) if (((y - top) / u) % 2 === 0) { P(cx - h * 0.03, y, u, u, "#26305e"); P(cx + h * 0.03, y, u, u, "#26305e"); }
      info.crown = [[cx - h * 0.04, top + 0.21 * h, h * 0.08, 0.05 * h], [cx - h * 0.055, top + 0.26 * h, h * 0.11, 0.06 * h], [cx - h * 0.025, top + 0.17 * h, h * 0.05, 0.04 * h]];
      P(cx - u / 2, top - h * 0.03, u, h * 0.03, "#cbd5e1");
    }
    // the Chrysler Building: steel sunburst crown with triangle windows
    {
      const cx = L(0.95), h = Math.min(S * 0.72, W * 0.5), top = base - h, sw = h * 0.085;
      P(cx - sw, top + h * 0.3, sw * 2, h * 0.7, "#182044"); windows(cx - sw, top + h * 0.3, sw * 2, h * 0.7, { sx: 2 * u, p: 0.4 });
      for (let k = 0; k < 7; k++) {
        const q0 = 0.3 - k * 0.04, half = sw * (1 - k * 0.13), y0 = top + q0 * h;
        for (let y = 0; y < h * 0.045; y += u) { const r = half * Math.sqrt(1 - Math.pow(y / (h * 0.045), 2)); P(cx - r, y0 - y, r * 2, u, "#a7b0c6"); }
        for (let x = -half + 2 * u; x < half - 2 * u; x += 3 * u) P(cx + x, y0 - h * 0.022, u, u * 2, "#f8fafc");
      }
      P(cx - u, top, 2 * u, h * 0.03, "#cbd5e1"); P(cx - u / 2, top - h * 0.1, u, h * 0.1, "#e2e8f0");
    }
    { const sh = Math.max(4 * u, sn(S * 0.04)); P(0, base - sh, W, sh, "#0a1230"); info.water = [0, base - sh, W, sh, ["#93c5fd", "#fde68a", "#e0f2fe"]]; }
  }

  if (scene === "tokyo") {
    moon(L(0.7), base - S * 0.9, 8 * u);
    // Mount Fuji far away, snow on its top
    {
      const cx = L(0.66), fh = S * 0.42, fw = Math.max(W * 0.55, fh * 2.6), top = base - fh;
      for (let y = 0; y < fh; y += u) {
        const q = y / fh, half = (fw / 2) * (0.06 + 0.94 * Math.pow(q, 1.15));
        P(cx - half, top + y, half * 2, u, "#1f2850");
        const snow = 0.3 + 0.05 * Math.sin(y * 0.9);
        if (q < 0.34) for (let x = -half; x < half; x += u) { const jag = q < snow + 0.04 * Math.sin(x * 0.21) * Math.cos(x * 0.07); if (jag) P(cx + x, top + y, u, u, x > half * 0.2 ? "#b9c6e0" : "#e8eef9"); }
      }
    }
    fillers(-2 * u, W + 2 * u, 0.1, 0.34, "tokyo");
    // Senso-ji's five-storey pagoda
    {
      const cx = L(0.73), h = S * 0.36, top = base - h, red = "#c0262d", roof = "#232838";
      const fl = 5, fh = h * 0.72 / fl;
      for (let k = 0; k < fl; k++) {
        const w = h * (0.3 - k * 0.035), y = base - (k + 1) * fh;
        P(cx - w / 2, y + fh * 0.35, w, fh * 0.65, red);
        for (let x = -w / 2 + u; x < w / 2 - u; x += 3 * u) P(cx + x, y + fh * 0.5, u, u * 2, "#fbbf24");
        const rw = w + 8 * u;
        P(cx - rw / 2, y + fh * 0.22, rw, fh * 0.15, roof); P(cx - rw / 2 - u, y + fh * 0.18, 2 * u, u, roof); P(cx + rw / 2 - u, y + fh * 0.18, 2 * u, u, roof);
      }
      const sy = base - fl * fh;
      P(cx - u / 2, top, u, sy - top, "#d4a017");
      for (let r = 0; r < 6; r++) P(cx - 2 * u, top + h * 0.04 + r * 2 * u, 4 * u, u, "#d4a017");
      info.lights.push([cx - u, top - u, 2 * u, 2 * u, "#fde68a"]);
    }
    // Tokyo Tower, orange and white, lit warm
    {
      const cx = L(0.08), h = Math.min(S * 0.68, W * 0.48);
      latticeTower(cx, h, {
        half: (q) => h * 0.17 * Math.pow(q, 1.7),
        archFrom: 0.88,
        color: (q) => (Math.floor(q * 11) % 2 === 0 && q < 0.55 ? { edge: "#fff1e0", fill: "#fed7aa" } : { edge: "#fb923c", fill: "#ea580c" }),
        decks: [[0.55, 2, "#fff1e0"], [0.25, 1, "#fff1e0"]],
        mast: 0.12, mastColor: "#fff1e0",
      });
    }
    // the Rainbow Bridge over the bay
    {
      const x0 = L(0.2), x1 = L(0.56), len = x1 - x0, deck = base - Math.max(5 * u, S * 0.07), th = Math.min(S * 0.24, len * 0.3), ttop = deck - th;
      const towers = [x0 + len * 0.25, x0 + len * 0.75];
      P(x0 - 6 * u, deck, len + 12 * u, 2 * u, "#e2e8f0");
      const rain = ["#f87171", "#fbbf24", "#4ade80", "#38bdf8", "#a78bfa"];
      for (let x = towers[0]; x <= towers[1]; x += u) { const q = (x - towers[0]) / (towers[1] - towers[0]), y = ttop + th * 0.85 * 4 * q * (1 - q) + 2 * u; P(x, y, u, u, rain[Math.floor(q * 5) % 5]); if (Math.round(x / u) % 3 === 0) P(x, y, 1, deck - y, "rgba(226,232,240,0.4)"); }
      for (const [a, b] of [[x0 - 6 * u, towers[0]], [towers[1], x1 + 6 * u]]) for (let x = a; x <= b; x += u) { const q = (x - a) / (b - a), y = a < towers[0] ? deck - (deck - ttop - 2 * u) * q : ttop + 2 * u + (deck - ttop - 2 * u) * q; P(x, y, u, u, "#e2e8f0"); }
      for (const t of towers) { P(t - 3 * u, ttop, u * 2, base - ttop, "#f1f5f9"); P(t + u, ttop, u * 2, base - ttop, "#f1f5f9"); P(t - 3 * u, ttop + th * 0.3, 6 * u, u, "#f1f5f9"); P(t - 3 * u, ttop, 6 * u, u, "#f1f5f9"); info.lights.push([t - u, ttop - 2 * u, 2 * u, 2 * u, "#ef4444", 1]); }
      info.cars = [x0 - 6 * u, x1 + 6 * u, deck];
    }
    // Tokyo Skytree, white lattice, its lights alternating sky blue and purple
    {
      const cx = L(0.88), h = Math.min(S * 0.92, W * 0.7), top = base - h;
      for (let y = 0; y < h * 0.9; y += u) {
        const q = y / (h * 0.9), half = Math.max(u, h * (0.012 + 0.05 * Math.pow(q, 2.2)));
        P(cx - half, top + h * 0.1 + y, u, u, "#e2e8f0"); P(cx + half - u, top + h * 0.1 + y, u, u, "#e2e8f0");
        if (half > 3 * u && (y / u) % 3 === 0) for (let x = -half + 2 * u; x < half - 2 * u; x += 2 * u) P(cx + x, top + h * 0.1 + y, u, u, "#94a3b8");
        else if (half <= 3 * u) P(cx - half, top + h * 0.1 + y, half * 2, u, "#cbd5e1");
      }
      const deckAt = (q, r) => { const y = base - q * h; P(cx - r, y - 3 * u, r * 2, 4 * u, "#e2e8f0"); for (let x = -r + u; x < r - u; x += 2 * u) P(cx + x, y - 2 * u, u, u * 2, "#93c5fd"); };
      deckAt(0.55, h * 0.045); deckAt(0.71, h * 0.032);
      P(cx - u / 2, top, u, h * 0.1, "#e2e8f0");
      info.skytree = [cx, top + h * 0.1, h * 0.9, h];
      info.lights.push([cx - u, top - u, 2 * u, 2 * u, "#ef4444", 1]);
    }
    { const sh = Math.max(4 * u, sn(S * 0.04)); P(0, base - sh, W, sh, "#0b0f2a"); info.water = [0, base - sh, W, sh, ["#f472b6", "#22d3ee", "#fde68a"]]; }
  }
  return info;
}

/** What moves in the city, drawn every frame on top of the still picture. */
export function animCity(X, t, info, W, H) {
  const u = info.u;
  const P = (x, y, w, h, c) => { X.fillStyle = c; X.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); };
  // a few windows going on and off
  info.twinkle.forEach(([x, y, w, h, c], i) => { if (Math.sin(t / 1700 + i * 2.3) < -0.6) P(x, y, w, h, "#141a33"); });
  // red aircraft lights blink, warm lamps glow
  for (const [x, y, w, h, c, blink] of info.lights) if (!blink || (t / 900 | 0) % 2) P(x, y, w, h, c);
  // reflections dancing on the water
  if (info.water) {
    const [x0, y0, w, h, cols] = info.water;
    for (let k = 0; k < Math.floor(w / (6 * u)); k++) {
      const x = x0 + k * 6 * u + Math.sin(t / 700 + k) * 2 * u, y = y0 + u + ((k * 5) % Math.max(1, Math.round(h / u) - 1)) * u;
      if (Math.sin(t / 400 + k * 1.7) > 0) P(x, y, 2 * u + (k % 3) * u, u, cols[k % cols.length]);
    }
  }
  // cars crossing the bridge: white headlights one way, red tail lights the other
  if (info.cars) {
    const [a, b, y] = info.cars, len = b - a;
    for (let k = 0; k < 6; k++) {
      P(a + ((t / 18 + k * len / 6) % len), y - u, u, u, "#fef9c3");
      P(b - ((t / 22 + k * len / 6 + len / 12) % len), y - u, u, u, "#ef4444");
    }
  }
  // Eiffel Tower: the beacon sweeps over Paris, and it sparkles for a few seconds every half minute
  if (info.beacon) {
    const [bx, by] = info.beacon, a = t / 2600;
    for (const s of [0, Math.PI]) {
      const c = Math.cos(a + s), len = W * 0.9 * c, spread = 6 + 26 * Math.abs(Math.sin(a + s));
      X.globalAlpha = 0.16 * Math.abs(c);
      X.fillStyle = "#fff3c4"; X.beginPath(); X.moveTo(bx, by); X.lineTo(bx + len, by - spread); X.lineTo(bx + len, by + spread); X.closePath(); X.fill();
    }
    X.globalAlpha = 1; P(bx - u, by - u, 2 * u, 2 * u, "#fffbe8");
    if ((t / 1000) % 30 < 6) for (let k = 0; k < 90; k++) { const p = info.sparkle[(Math.random() * info.sparkle.length) | 0]; if (p) P(p[0], p[1], u, u, Math.random() < 0.7 ? "#ffffff" : "#e0f2fe"); }
  }
  // Empire State crown: red and green, swapping
  if (info.crown) info.crown.forEach(([x, y, w, h], i) => {
    P(x, y, w, h, ((t / 1400 | 0) + i) % 2 ? "#ef4444" : "#22c55e");
    for (let yy = y + u; yy < y + h - u; yy += 2 * u) P(x + u, yy, w - 2 * u, u, ((t / 1400 | 0) + i) % 2 ? "#fca5a5" : "#86efac");
  });
  // Liberty's torch flickers
  if (info.torch) {
    const [x, y] = info.torch, f = Math.sin(t / 90) > 0;
    P(x - u, y + u, 3 * u, 2 * u, "#f59e0b"); P(x, y - (f ? u : 0), u, 2 * u, "#fde68a"); P(x + (f ? u : -u), y, u, u, "#fff7cc");
    X.globalAlpha = 0.18; X.fillStyle = "#fde68a"; X.beginPath(); X.arc(x + u / 2, y + u, 7 * u, 0, Math.PI * 2); X.fill(); X.globalAlpha = 1;
  }
  // Skytree: a ring of light climbing the tower, sky blue one day and purple the next
  if (info.skytree) {
    const [cx, y0, len] = info.skytree, day = Math.floor(Date.now() / 86400000) % 2, col = day ? "#c084fc" : "#7dd3fc";
    for (let k = 0; k < 3; k++) {
      const q = ((t / 5000 + k / 3) % 1), y = y0 + len * (1 - q), half = Math.max(u, len / 0.9 * (0.012 + 0.05 * Math.pow(1 - q, 2.2)));
      P(cx - half - u, y, half * 2 + 2 * u, u, col);
    }
  }
  // Tokyo neon flickering
  info.neon.forEach(([x, y, w, h, c], i) => { if (Math.sin(t / 130 + i * 7) > 0.96) P(x, y, w, h, "#1a1838"); });
}
