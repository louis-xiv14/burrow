// Connection to the local Burrow daemon. The token arrives in the URL fragment (never sent to a server),
// is kept for this tab only, and is removed from the address bar.

export function getToken() {
  const m = location.hash.match(/t=([a-f0-9]{32,})/);
  let tok = m ? m[1] : null;
  try {
    if (tok) sessionStorage.setItem("burrow.token", tok);
    else tok = sessionStorage.getItem("burrow.token");
  } catch { /* storage unavailable */ }
  if (m) history.replaceState(null, "", location.pathname + location.search);
  return tok;
}

export function api(token, path, opts = {}) {
  return fetch(path, { ...opts, headers: { "X-Burrow-Token": token, "Content-Type": "application/json", ...(opts.headers || {}) } });
}

/** Opens the WebSocket and reconnects with backoff. onStatus("online" | "offline" | "auth"). */
export function connect(token, client, onMessage, onStatus) {
  let ws = null, delay = 500, closed = false;
  const open = () => {
    if (closed) return;
    ws = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(token)}&client=${client}`);
    ws.onopen = () => { delay = 500; onStatus("online"); };
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch { /* ignore */ } };
    ws.onclose = () => { onStatus("offline"); setTimeout(open, delay); delay = Math.min(8000, delay * 1.7); };
    ws.onerror = () => { /* onclose follows */ };
  };
  open();
  return {
    send: (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); },
    close: () => { closed = true; ws && ws.close(); },
  };
}

/** Tiny 8-bit sound effects with Web Audio (no files). */
export function sounds() {
  let ctx = null, enabled = false;
  const unlock = () => { try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); } catch { ctx = null; } };
  const beep = (seq) => {
    if (!enabled || !ctx) return;
    let t = ctx.currentTime;
    for (const [f, d, type] of seq) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || "square"; o.frequency.value = f;
      g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + d);
      t += d * 0.9;
    }
  };
  return {
    unlock, setEnabled: (v) => { enabled = v; if (v) unlock(); }, get enabled() { return enabled; },
    prompt: () => beep([[660, 0.06], [880, 0.08]]),
    ok: () => beep([[523, 0.07], [659, 0.07], [784, 0.12]]),
    fail: () => beep([[330, 0.1], [262, 0.16]], "sawtooth"),
    permission: () => beep([[988, 0.08], [0.0001, 0.05], [988, 0.08]]),
    done: () => beep([[523, 0.08], [659, 0.08], [784, 0.08], [1047, 0.2]]),
    agent: () => beep([[440, 0.05], [554, 0.05], [659, 0.08]], "triangle"),
  };
}
