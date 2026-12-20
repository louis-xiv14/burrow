// Burrow's translations: 20 languages in locales.json, chosen from the computer's language
// (or the "locale" setting). Static text in the pages uses data-i18n attributes.
const data = await fetch("/assets/locales.json").then((r) => r.json()).catch(() => ({ names: {}, strings: { en: {} } }));
export const LANGS = Object.keys(data.strings);
export const LANG_NAMES = data.names;

export function pick(wanted) {
  const list = Array.isArray(wanted) ? wanted : [wanted];
  for (const w of list) {
    if (!w || w === "auto") continue;
    const code = String(w).toLowerCase().split(/[-_]/)[0];
    if (data.strings[code]) return code;
  }
  return null;
}

let lang = pick(navigator.languages ?? [navigator.language]) ?? "en";
const listeners = new Set();

export const getLocale = () => lang;
export function setLocale(setting) {
  const next = pick(setting) ?? pick(navigator.languages ?? [navigator.language]) ?? "en";
  if (next === lang && document.documentElement.lang === lang) return;
  lang = next;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  applyI18n(document);
  for (const f of listeners) f(lang);
}
export const onLocale = (f) => listeners.add(f);

/** t("act.reading", { x: "auth.ts" }) → "Reading auth.ts" in the current language, English as fallback. */
export function t(key, vars) {
  let s = data.strings[lang]?.[key] ?? data.strings.en?.[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
  return s;
}

/** Fills elements marked data-i18n (text), data-i18n-aria (aria-label) and data-i18n-title (title). */
export function applyI18n(root) {
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll("[data-i18n-aria]")) el.setAttribute("aria-label", t(el.dataset.i18nAria));
  for (const el of root.querySelectorAll("[data-i18n-title]")) el.title = t(el.dataset.i18nTitle);
  const tt = document.querySelector("title[data-i18n-doc]");
  if (tt) document.title = t(tt.dataset.i18nDoc);
}

document.documentElement.lang = lang;
document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
if (document.readyState !== "loading") applyI18n(document);
else document.addEventListener("DOMContentLoaded", () => applyI18n(document));

/**
 * Canvas font for a piece of text: the VT323 pixel font for Latin scripts, the system font
 * for others (Arabic letters must join, and CJK / Devanagari / Thai / Cyrillic are not in VT323),
 * a little smaller because VT323 is narrow.
 */
const PIXEL = "VT323, ui-monospace, Menlo, monospace";
const NON_LATIN = /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u2BFF\u{1F000}-\u{1FAFF}]/u;
export function fontFor(s, sz) {
  return NON_LATIN.test(String(s ?? "")) ? `${Math.round(sz * 0.78)}px system-ui, "Noto Sans", sans-serif` : `${sz}px ${PIXEL}`;
}
