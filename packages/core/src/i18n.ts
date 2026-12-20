// Translations for the few texts the daemon writes itself (chat summary card, log lines,
// permission answers). The strings live in the UI's locales.json; English is built in.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Dict = Record<string, string>;
const EN: Dict = {
  "theme.bugfix": "Bugfix", "theme.frontend": "Frontend", "theme.backend": "Backend", "theme.tests": "Tests & perf",
  "theme.deploy": "Deployment", "theme.voiceover": "Voice-over", "theme.security": "Security", "theme.docs": "Docs", "theme.general": "Mission",
  "act.done": "Mission complete", "act.leaving": "Session closed",
  "msg.waiting": "Claude is waiting for you", "msg.compaction": "Compacting the context", "msg.subagentDone": "Sub-agent {x} done",
  "msg.task": "Task: {x}", "msg.allowed": "Allowed from Burrow", "msg.denied": "Denied from Burrow",
};
let strings: Record<string, Dict> = { en: EN };

/** Loads every language from the UI folder (packages/ui/public/assets/locales.json). */
export function loadLocales(uiDir?: string | null) {
  if (!uiDir) return;
  const file = join(uiDir, "assets", "locales.json");
  if (!existsSync(file)) return;
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as { strings?: Record<string, Dict> };
    if (data.strings) strings = { ...data.strings, en: { ...EN, ...data.strings.en } };
  } catch { /* keep English */ }
}

/** The language to write in: the "locale" setting, else the system's (BURROW_LANG, LANG, Intl). */
export function resolveLang(setting?: string): string {
  const candidates = [setting, process.env.BURROW_LANG, process.env.LC_ALL, process.env.LANG, Intl.DateTimeFormat().resolvedOptions().locale];
  for (const c of candidates) {
    if (!c || c === "auto" || c === "C" || c.startsWith("C.")) continue;
    const code = c.toLowerCase().split(/[-_.]/)[0];
    if (strings[code]) return code;
  }
  return "en";
}

export function tr(lang: string, key: string, vars?: Record<string, string | number>): string {
  let s = strings[lang]?.[key] ?? strings.en[key] ?? EN[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
  return s;
}
