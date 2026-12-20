// Daily recap card: a 1200x675 pixel-art image (good size for X, LinkedIn, Discord) to download or copy.
import { getToken, api } from "./client.js";
import { t, setLocale, getLocale, fontFor } from "./i18n.js";
import { M, P, FUR, THEME_LABEL, THEME_COLOR } from "./engine.js";
import { ITEM_SPRITES, drawSprite } from "./sprites.js";

const cv = document.getElementById("card"), X = cv.getContext("2d");
X.imageSmoothingEnabled = false;
const FONT = "VT323, ui-monospace, Menlo, monospace";
const token = getToken();
const $ = (id) => document.getElementById(id);
const R = (x, y, w, h, c) => { X.fillStyle = c; X.fillRect(x, y, w, h); };
const T = (s, x, y, c, sz, al = "left") => { X.font = fontFor(s, sz); X.fillStyle = c; X.textBaseline = "alphabetic"; X.textAlign = al; X.fillText(s, x, y); };

function roo(ox, oy, S, up) {
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
    const ch = M[i][j];
    if (ch === "." || (up && (i === 12 || i === 13) && (j < 8 || j > 15))) continue;
    R(ox + j * S, oy + i * S, S, S, P[ch]);
  }
  if (up) { R(ox + 3 * S, oy + 5 * S, 3 * S, 8 * S, P.K); R(ox + 4 * S, oy + 6 * S, S, 6 * S, P.L); R(ox + 18 * S, oy + 5 * S, 3 * S, 8 * S, P.K); R(ox + 19 * S, oy + 6 * S, S, 6 * S, P.D); }
}

function card(data) {
  const { day, progress } = data;
  // background: night sky + ground
  R(0, 0, 1200, 675, "#0b1020");
  for (let i = 0; i < 90; i++) { const x = (i * 137) % 1200, y = (i * 59) % 380; R(x, y, 3, 3, i % 7 ? "#334155" : "#fde68a"); }
  R(0, 540, 1200, 135, "#3f2a1d"); R(0, 540, 1200, 10, "#5b3a1a");
  for (let x = 0; x < 1200; x += 40) R(x + 10, 570 + (x % 3) * 20, 12, 6, "#4a3222");
  // Hopper and his items
  roo(830, 540 - 24 * 10, 10, true);
  let ix = 800;
  for (const id of ["trophy", "lamp", "plant", "books", "mug", "radio", "carrot"]) {
    if (!progress.unlocked.includes(id)) continue;
    const rows = ITEM_SPRITES[id]; ix -= rows[0].length * 6 + 16;
    drawSprite(X, rows, ix, 540 - rows.length * 6, 6);
  }
  if (progress.unlocked.includes("crown")) drawSprite(X, ITEM_SPRITES.crown, 830 + 8 * 10, 540 - 24 * 10 - 30, 8);
  // title
  const d = new Date(day.date + "T12:00:00");
  T(t("recap.title"), 60, 90, "#fde047", 64);
  T(d.toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }), 60, 130, "#94a3b8", 34);
  // stats
  const min = Math.round(day.activeMs / 60000);
  const time = min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`;
  const stats = [
    [String(day.tasks), t("recap.tasks"), "#5eead4"],
    [time, t("recap.withClaude"), "#f472b6"],
    [`+${day.add}`, `−${day.del} ${t("recap.lines")}`, "#a3e635"],
    [String(day.files), t("recap.files"), "#fbbf24"],
  ];
  stats.forEach(([v, l, c], i) => {
    const x = 60 + (i % 2) * 300, y = 200 + Math.floor(i / 2) * 140;
    R(x, y, 270, 118, "#141b33"); R(x, y, 270, 6, c);
    T(v, x + 20, y + 70, "#f8fafc", 64);
    T(l, x + 20, y + 104, "#94a3b8", 30);
  });
  // themes
  const themes = Object.entries(day.themes).sort((a, b) => b[1] - a[1]).slice(0, 4);
  let tx = 60;
  for (const [th, n] of themes) {
    const s = `${THEME_LABEL[th] || th} ×${n}`; X.font = fontFor(s, 28); const w = X.measureText(s).width + 28;
    R(tx, 488, w, 36, "#141b33"); R(tx, 488, 6, 36, THEME_COLOR[th] || "#fde68a"); T(s, tx + 16, 515, "#e2e8f0", 28); tx += w + 12;
  }
  // level
  const lv = progress.level, cur = progress.xp - 25 * lv * (lv - 1), need = 50 * lv;
  R(700, 70, 440, 100, "#141b33");
  T(t("recap.level", { n: lv }), 724, 122, "#fde68a", 52);
  T(t("recap.xp", { xp: day.xp, n: progress.streak }), 1116, 122, "#cbd5e1", 30, "right");
  R(724, 140, 392, 14, "#334155"); R(724, 140, 392 * Math.min(1, cur / need), 14, "#fbbf24");
  // footer
  T("🦘 " + t("recap.footer"), 60, 640, "#fef3c7", 30);
}

async function load(date) {
  const r = await api(token, "/api/recap" + (date ? `?date=${date}` : ""));
  if (!r.ok) { $("msg").textContent = t("recap.noReply"); return; }
  const data = await r.json();
  if (data.locale) setLocale(data.locale);
  if (!data.day || !data.day.tasks) { R(0, 0, 1200, 675, "#0b1020"); T(t("recap.noTask"), 600, 340, "#94a3b8", 44, "center"); $("msg").textContent = ""; return data; }
  Object.assign(P, FUR.roux);
  card(data);
  $("msg").textContent = "";
  return data;
}

(async () => {
  if (!token) { $("msg").textContent = t("recap.openFromBurrow"); return; }
  await document.fonts.load(`20px VT323`).catch(() => {});
  const data = await load();
  const days = (data?.progress?.days || []).slice().reverse();
  $("day").innerHTML = days.map((d) => `<option value="${d.date}">${new Date(d.date + "T12:00:00").toLocaleDateString(getLocale(), { weekday: "short", day: "numeric", month: "short" })}</option>`).join("") || `<option>${t("recap.today")}</option>`;
  $("day").onchange = (e) => load(e.target.value);
})();

$("dl").onclick = () => cv.toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `burrow-recap-${$("day").value || "jour"}.png`; a.click(); });
$("copy").onclick = () => cv.toBlob(async (b) => {
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]); $("msg").textContent = t("recap.copied"); }
  catch { $("msg").textContent = t("recap.copyFail"); }
});
