import { Stage, THEME_LABEL, actionLabel } from "./engine.js";
import { getToken, api, connect } from "./client.js";
import { t, setLocale, onLocale, LANGS, LANG_NAMES, applyI18n } from "./i18n.js";

const $ = (id) => document.getElementById(id);
const token = getToken();
const native = window.webkit?.messageHandlers?.burrow;
const stage = new Stage($("mini"), { hud: false });
const preview = new Stage($("preview"), { hud: false });
const sessions = new Map();
let pending = [], config = null, conn = null;

// ---------- tabs ----------
const tabs = [["t-home", "home"], ["t-look", "look"], ["t-set", "set"]];
let tab = "t-home";
function showTab(id) {
  tab = id;
  for (const [t, p] of tabs) { $(t).setAttribute("aria-selected", String(t === id)); $(p).hidden = t !== id; }
}
for (const [t] of tabs) $(t).onclick = () => showTab(t);

// ---------- connection ----------
function setStatus(st) {
  $("dot").className = "dot " + (st === "online" ? "on" : "off");
  $("conn").textContent = st === "online" ? t("app.active") : t("app.daemonOff");
}
if (!token) { setStatus("offline"); $("conn").textContent = t("app.noToken"); }
else conn = connect(token, "app", onMessage, setStatus);

function latest() { return [...sessions.values()].filter((s) => s.action !== "leaving").sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null; }

function renderHome() {
  const s = latest();
  stage.setState(s);
  preview.setState(s ?? demoState());
  stage.setPermission(pending.find((p) => p.sessionId === s?.sessionId) ?? null);
  const now = $("now");
  now.replaceChildren();
  if (!s) { const m = document.createElement("span"); m.className = "muted"; m.textContent = t("app.noSession"); now.append(m); }
  else {
    const hide = config && !config.appearance.showPrompt;
    const t = document.createElement("div"); t.textContent = `${s.project} · ${THEME_LABEL[s.theme] || t("theme.general")}${s.subject && !hide ? " · " + s.subject : ""}`;
    const a = document.createElement("div"); a.style.color = "#fde68a"; a.textContent = actionLabel(s);
    const d = s.tasks.filter((x) => x.status === "completed").length;
    const st = document.createElement("div"); st.className = "muted"; st.textContent = `${t("app.actions", { n: s.stats.tools })} · ✓ ${s.stats.ok} ✗ ${s.stats.fail}${s.tasks.length ? ` · ${t("app.tasks", { d, n: s.tasks.length })}` : ""}`;
    now.append(t, a, st);
  }
  const box = $("perms");
  box.replaceChildren();
  for (const p of pending) {
    const c = document.createElement("div"); c.className = "card perm";
    const h = document.createElement("div"); h.textContent = t("app.asks", { p: sessions.get(p.sessionId)?.project ?? "" });
    const cmd = document.createElement("div"); cmd.className = "cmd"; cmd.textContent = p.command ? `$ ${p.command}` : p.summary;
    const row = document.createElement("div"); row.className = "row";
    const mk = (label, cls, behavior, remember) => { const b = document.createElement("button"); b.className = "btn " + cls; b.textContent = label; b.onclick = () => conn?.send({ type: "permission.answer", id: p.id, behavior, remember }); return b; };
    row.append(mk(t("pet.allow"), "ok", "allow", false));
    if (p.canRemember) row.append(mk(t("pet.always"), "ok", "allow", true));
    row.append(mk(t("pet.deny"), "bad", "deny", false));
    c.append(h, cmd, row); box.append(c);
  }
  if (pending.length && native) native.postMessage({ type: "attention" });
}

/** A sample scene so the preview shows something even with no session running. */
function demoState() {
  const now = Date.now();
  return { sessionId: "preview", project: t("app.demoProject"), cwd: null, prompt: t("app.demoPrompt"), theme: "bugfix", subject: "login", tier: 3, action: "typing",
    current: { tool: "Edit", file: "src/login.ts" }, lastResult: null,
    tasks: [{ id: "1", subject: "Reproduire", status: "completed" }, { id: "2", subject: "Corriger", status: "in_progress" }, { id: "3", subject: "Tester", status: "pending" }],
    agents: [], stats: { tools: 5, ok: 4, fail: 1, filesRead: 2, filesEdited: 1, add: 12, del: 3, startedAt: now, promptAt: now }, stuck: null, celebrate: "none", log: [], updatedAt: now };
}

function onMessage(m) {
  if (m.type === "hello") { sessions.clear(); for (const s of m.sessions) sessions.set(s.sessionId, s); pending = m.permissions; config = m.config; fillSettings(); renderHome(); version = m.version; $("ver").textContent = t("app.version", { v: m.version }); }
  else if (m.type === "stage") { sessions.set(m.session.sessionId, m.session); renderHome(); }
  else if (m.type === "permissions") { pending = m.pending; renderHome(); }
  else if (m.type === "config") { config = m.config; fillSettings(); renderHome(); }
}

$("openmc").onclick = () => api(token, "/api/open", { method: "POST", body: "{}" });

// ---------- settings ----------
const ROWS = ["mission", "subject", "action", "file", "command", "tasks", "stats", "log"].map((k) => [k, "row." + k]);
for (const [k, label] of ROWS) {
  const l = document.createElement("label"); l.className = "inline";
  const c = document.createElement("input"); c.type = "checkbox"; c.id = "d-" + k;
  c.onchange = () => saveAppearance({ dashboard: { ...config.appearance.dashboard, [k]: c.checked } });
  const sp = document.createElement("span"); sp.dataset.i18n = label; sp.textContent = t(label); l.append(c, " ", sp); $("a-dash").append(l);
}

function fillSettings() {
  if (!config) return;
  const a = config.appearance;
  $("a-layout").value = a.layout; $("a-marquee").checked = a.marquee; $("a-prompt").checked = a.showPrompt; $("a-tags").checked = a.agentTags;
  $("a-fur").value = a.fur; $("a-wall").value = a.wall;
  for (const [k] of ROWS) $("d-" + k).checked = a.dashboard[k];
  $("a-dash").disabled = a.layout !== "full";
  $("c-xmas").checked = !config.holidays.disabled.includes("christmas-newyear");
  $("c-autoOpen").checked = config.display.autoOpen;
  $("c-tools").value = config.display.toolsForMission;
  $("c-secs").value = config.display.secondsForMission;
  $("c-cards").value = config.chatCards;
  $("c-perm").checked = config.permissions.enabled;
  $("c-ptime").value = config.permissions.timeoutSec;
  $("c-sounds").checked = config.sounds;
  const pt = config.pet || {};
  $("h-animal").value = pt.animal || "kangaroo"; $("h-outfit").checked = pt.outfit !== false;
  $("h-focus").checked = !!pt.focus; $("h-hotkeys").checked = pt.hotkeys !== false;
  $("h-autofix").checked = config.autofix !== "off";
  $("h-profile").value = config.rules?.profile || "normal";
  $("h-proof").value = config.proofGate || "warn";
  $("h-checkpoints").checked = config.checkpoints !== false;
  $("h-cost").value = config.costAlert ?? 2000000;
  if (document.activeElement !== $("h-allow")) $("h-allow").value = (config.rules?.allow || []).join("\n");
  if (document.activeElement !== $("h-deny")) $("h-deny").value = (config.rules?.deny || []).join("\n");
  $("h-notify").value = config.notify || "long"; $("h-scene").value = config.scene || "auto";
  $("c-locale").value = LANGS.includes(config.locale) ? config.locale : "auto";
  setLocale(config.locale);
  for (const st of [stage, preview]) { st.configure(a); st.holidayEnabled = $("c-xmas").checked; }
}
async function save(patch, errId = "serr") {
  const e = $(errId); e.textContent = "";
  const r = await api(token, "/api/config", { method: "PUT", body: JSON.stringify(patch) }).catch(() => null);
  if (!r || !r.ok) e.textContent = t("app.saveFail");
}
const saveAppearance = (patch) => save({ appearance: { ...config.appearance, ...patch } }, "aerr");
$("a-layout").onchange = (e) => saveAppearance({ layout: e.target.value });
$("a-marquee").onchange = (e) => saveAppearance({ marquee: e.target.checked });
$("a-prompt").onchange = (e) => saveAppearance({ showPrompt: e.target.checked });
$("a-tags").onchange = (e) => saveAppearance({ agentTags: e.target.checked });
$("a-fur").onchange = (e) => saveAppearance({ fur: e.target.value });
$("a-wall").onchange = (e) => saveAppearance({ wall: e.target.value });
$("c-xmas").onchange = (e) => {
  const d = config.holidays.disabled.filter((x) => x !== "christmas-newyear");
  save({ holidays: { ...config.holidays, disabled: e.target.checked ? d : [...d, "christmas-newyear"] } }, "aerr");
};
const num = (id, min, max, apply) => $(id).addEventListener("change", () => {
  const v = Number($(id).value);
  if (!Number.isFinite(v) || v < min || v > max) { $("serr").textContent = t("app.range", { min, max }); fillSettings(); return; }
  save(apply(v));
});
$("c-autoOpen").onchange = (e) => save({ display: { ...config.display, autoOpen: e.target.checked } });
num("c-tools", 1, 50, (v) => ({ display: { ...config.display, toolsForMission: v } }));
num("c-secs", 5, 3600, (v) => ({ display: { ...config.display, secondsForMission: v } }));
$("c-cards").onchange = (e) => save({ chatCards: e.target.value });
$("c-perm").onchange = (e) => save({ permissions: { ...config.permissions, enabled: e.target.checked } });
num("c-ptime", 5, 120, (v) => ({ permissions: { ...config.permissions, timeoutSec: v } }));
$("c-sounds").onchange = (e) => save({ sounds: e.target.checked });
const savePet = (patch) => save({ pet: { ...config.pet, ...patch } });
$("h-animal").onchange = (e) => savePet({ animal: e.target.value });
$("h-outfit").onchange = (e) => savePet({ outfit: e.target.checked });
$("h-focus").onchange = (e) => savePet({ focus: e.target.checked });
$("h-hotkeys").onchange = (e) => savePet({ hotkeys: e.target.checked });
const lines = (el) => el.value.split("\n").map((s) => s.trim()).filter(Boolean);
const saveRules = () => save({ rules: { ...config.rules, allow: lines($("h-allow")), deny: lines($("h-deny")), profile: $("h-profile").value } });
$("h-profile").onchange = saveRules;
$("h-proof").onchange = (e) => save({ proofGate: e.target.value });
$("h-checkpoints").onchange = (e) => save({ checkpoints: e.target.checked });
$("h-cost").onchange = (e) => save({ costAlert: Math.max(0, Number(e.target.value) || 0) });
$("h-allow").onchange = saveRules; $("h-deny").onchange = saveRules;
$("h-autofix").onchange = (e) => save({ autofix: e.target.checked ? "on" : "off" });
$("h-notify").onchange = (e) => save({ notify: e.target.value });
$("h-scene").onchange = (e) => save({ scene: e.target.value });
// Language picker: "Automatic" follows the computer, or one of the 20 languages.
let version = "";
const fillLocales = () => {
  const sel = $("c-locale"), cur = sel.value || "auto";
  sel.innerHTML = "";
  const auto = document.createElement("option"); auto.value = "auto"; auto.textContent = t("app.langAuto"); sel.append(auto);
  for (const code of LANGS) { const o = document.createElement("option"); o.value = code; o.textContent = LANG_NAMES[code] || code; sel.append(o); }
  sel.value = cur;
};
fillLocales();
$("c-locale").onchange = (e) => { setLocale(e.target.value); save({ locale: e.target.value }); };
onLocale(() => { fillLocales(); if (version) $("ver").textContent = t("app.version", { v: version }); if (typeof renderHome === "function") renderHome(); });
if (native) {
  document.body.style.paddingTop = "36px"; // room for the window buttons
  $("login-row").hidden = false;
  $("c-login").onchange = (e) => native.postMessage({ type: "loginItem", on: e.target.checked });
  window.burrowNative = { loginItem: (on) => { $("c-login").checked = !!on; } };
  native.postMessage({ type: "ready" });
}

function loop(t) {
  if (tab === "t-home") stage.frame(t);
  if (tab === "t-look") preview.frame(t);
  requestAnimationFrame(loop);
}
document.fonts?.load("18px VT323").finally(() => requestAnimationFrame(loop));
