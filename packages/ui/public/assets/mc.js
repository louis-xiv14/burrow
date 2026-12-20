import { Stage, THEME_LABEL } from "./engine.js";
import { getToken, connect, sounds } from "./client.js";
import { t, setLocale, onLocale } from "./i18n.js";

const token = getToken();
const $ = (id) => document.getElementById(id);
const stage = new Stage($("stage"), { hud: true });
const sfx = sounds();
const sessions = new Map();
let selected = new URLSearchParams(location.search).get("s");
let pinned = !!selected;
let pending = [];
let conn = null;

function setStatus(st) {
  $("dot").className = "dot " + (st === "online" ? "on" : "off");
  $("conn").textContent = st === "online" ? t("mc.live") : t("mc.offline");
}

if (!token) {
  setStatus("offline");
  $("conn").textContent = t("mc.noToken");
} else {
  conn = connect(token, "mc", onMessage, setStatus);
}

function current() { return selected ? sessions.get(selected) ?? null : null; }

function pickDefault() {
  if (pinned && selected && sessions.has(selected)) return;
  const live = [...sessions.values()].filter((s) => s.action !== "leaving").sort((a, b) => b.updatedAt - a.updatedAt);
  const all = [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  selected = (live[0] ?? all[0])?.sessionId ?? null;
}

function renderTabs() {
  const box = $("tabs");
  box.replaceChildren();
  const list = [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8);
  for (const s of list) {
    const b = document.createElement("button");
    b.className = "btn" + (s.sessionId === selected ? " on" : "");
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(s.sessionId === selected));
    b.textContent = `${s.source ? s.source + " · " : ""}${s.project} · ${THEME_LABEL[s.theme] || t("theme.general")}${s.action === "leaving" ? " " + t("mc.closed") : ""}`;
    b.onclick = () => { selected = s.sessionId; pinned = true; sync(); };
    box.appendChild(b);
  }
  if (!list.length) { const m = document.createElement("span"); m.className = "muted"; m.textContent = t("mc.noSession"); box.appendChild(m); }
}

function sync() {
  stage.setState(current());
  const mine = pending.filter((p) => p.sessionId === selected);
  const p = mine[0] ?? pending[0] ?? null;
  stage.setPermission(p && p.sessionId === selected ? p : null);
  showPermission(p);
  $("queue").textContent = pending.length > 1 ? t("mc.pending", { n: pending.length }) : "";
  renderTabs();
}

let shown = null;
function showPermission(p) {
  const box = $("perm");
  if (!p) { box.classList.remove("show"); shown = null; return; }
  if (shown !== p.id) {
    shown = p.id;
    const other = p.sessionId !== selected ? ` (${sessions.get(p.sessionId)?.project ?? "?"})` : "";
    $("ptitle").textContent = `${t("mc.asks")}${other}`;
    $("pcmd").textContent = p.command ? `$ ${p.command}` : p.summary;
    $("palways").hidden = !p.canRemember;
    box.classList.add("show");
    $("pallow").focus();
    sfx.permission();
  }
}

function answer(behavior, remember) {
  if (!shown) return;
  conn?.send({ type: "permission.answer", id: shown, behavior, remember });
}
$("pallow").onclick = () => answer("allow", false);
$("palways").onclick = () => answer("allow", true);
$("pdeny").onclick = () => answer("deny", false);

$("snd").onclick = () => {
  sfx.setEnabled(!sfx.enabled);
  $("snd").textContent = t("mc.sound", { v: sfx.enabled ? t("mc.on") : t("mc.off") });
  $("snd").setAttribute("aria-pressed", String(sfx.enabled));
  if (sfx.enabled) sfx.ok();
};

function onMessage(m) {
  if (m.type === "hello") {
    sessions.clear();
    for (const s of m.sessions) sessions.set(s.sessionId, s);
    pending = m.permissions;
    if (m.config?.sounds === false) $("snd").hidden = true;
    stage.holidayEnabled = !m.config?.holidays?.disabled?.includes("christmas-newyear");
    stage.configure(m.config?.appearance);
    setLocale(m.config?.locale);
    pickDefault(); sync();
  } else if (m.type === "stage") {
    const before = sessions.get(m.session.sessionId);
    sessions.set(m.session.sessionId, m.session);
    if (!pinned || !selected) pickDefault();
    if (m.session.sessionId === selected) cue(before, m.session);
    sync();
  } else if (m.type === "permissions") {
    pending = m.pending; sync();
  } else if (m.type === "open-mission-control") {
    if (!pinned) { selected = m.sessionId; sync(); }
  } else if (m.type === "config") {
    setLocale(m.config?.locale);
    $("snd").hidden = m.config.sounds === false;
    stage.holidayEnabled = !m.config.holidays.disabled.includes("christmas-newyear");
    stage.configure(m.config.appearance);
    if (m.config.sounds === false) sfx.setEnabled(false);
  }
}

function cue(a, b) {
  if (!a) return;
  if (b.prompt !== a.prompt && b.action === "reading-prompt") sfx.prompt();
  if (b.lastResult && (!a.lastResult || a.lastResult.at !== b.lastResult.at)) (b.lastResult.ok ? sfx.ok : sfx.fail)();
  if (b.action === "done" && a.action !== "done") sfx.done();
  if (b.agents.length > a.agents.length) sfx.agent();
}

function loop(t) {
  if (shown) {
    const p = pending.find((x) => x.id === shown);
    if (p) {
      const left = Math.max(0, p.expiresAt - Date.now()), total = p.expiresAt - p.createdAt;
      $("pleft").textContent = t("mc.fallback", { s: Math.ceil(left / 1000) });
      $("pbar").style.width = `${(100 * left) / total}%`;
    }
  }
  stage.frame(t);
  requestAnimationFrame(loop);
}
document.fonts?.load("18px VT323").finally(() => requestAnimationFrame(loop));

// Labels that depend on the language: set now and again when the language changes.
const soundLabel = () => { $("snd").textContent = t("mc.sound", { v: sfx.enabled ? t("mc.on") : t("mc.off") }); };
soundLabel();
onLocale(() => { soundLabel(); renderTabs(); });
